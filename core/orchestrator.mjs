/**
 * orchestrator.mjs — the five-phase workflow, with a hard ceiling on everything.
 *
 *   understand → plan → execute → verify → deliver
 *
 * Every phase is a span. The plan is a validated DAG, so execution is bounded and reproducible.
 * Verification runs a real command. Delivery lists what was not verified instead of implying it was.
 */
import { randomUUID } from "node:crypto";
import { TaskEngine } from "./task-engine/engine.mjs";
import { classify as offlineClassify } from "./providers/offline.mjs";
import { analyzeProject } from "../project/intelligence.mjs";
import { GitRepo } from "../github/git.mjs";
import { existsSync } from "node:fs";
import { join } from "node:path";

export class Orchestrator {
  constructor({ config = {}, registry, runner, tracer, memory, skills, sandbox, testRunner, connectors, roles }) {
    this.config = config;
    this.registry = registry;
    this.runner = runner;
    this.tracer = tracer;
    this.memory = memory;
    this.skills = skills;
    this.sandbox = sandbox;
    this.testRunner = testRunner;
    this.connectors = connectors;
    this.roles = roles;
    this.limits = config.limits || {};
  }

  async run(request, { approve = false, planOnly = false, traceId } = {}) {
    const id = traceId || `run-${randomUUID().slice(0, 8)}`;
    const root = this.tracer?.start(id, "run", null, { request: String(request).slice(0, 300) });
    const phases = {};

    try {
      /* ------------------------------------------------ 1 understand */
      const s1 = this.tracer?.start(id, "phase:understand", root?.span_id);
      const kinds = offlineClassify(request);
      const recalled = this.memory ? this.memory.search(request, { limit: 3 }) : [];
      const constraints = {
        max_tasks: this.limits.max_tasks ?? 24,
        max_steps: this.limits.max_agent_steps ?? 8,
        approve,
      };
      const project = analyzeProject(request, this.sandbox?.root || process.cwd());
      phases.understand = { project, kinds, recalled: recalled.map((r) => ({ id: r.id, text: r.text.slice(0, 120), score: r.score })), constraints };
      this.tracer?.end(s1, "ok", { kinds, recalled: recalled.length });

      /* ------------------------------------------------ 2 plan */
      const s2 = this.tracer?.start(id, "phase:plan", root?.span_id);
      const plan = await this.#plan(request, kinds, recalled);
      this.tracer?.end(s2, plan.tasks.length ? "ok" : "error", { tasks: plan.tasks.length, source: plan.source });
      phases.plan = plan;
      if (planOnly) {
        this.tracer?.end(root, "ok", { plan_only: true });
        return { traceId: id, phases, plan, delivered: false };
      }

      /* ------------------------------------------------ 3 execute */
      const s3 = this.tracer?.start(id, "phase:execute", root?.span_id);
      const engine = new TaskEngine({
        concurrency: this.limits.max_concurrency ?? 4,
        maxTasks: this.limits.max_tasks ?? 24,
        timeoutMs: this.limits.task_timeout_ms ?? 120000,
        retries: this.limits.max_retries ?? 1,
        tracer: this.tracer, traceId: id,
      });
      for (const t of plan.tasks) engine.add(t);

      const exec = await engine.run(async (task) => {
        const res = await this.runner.run(task.role, task, { context: this.#contextBlock(phases.understand), files: task.files || [] });
        return { ...res, role: task.role };
      });
      phases.execute = {
        order: exec.order,
        tasks: Object.fromEntries([...exec.results.entries()].map(([k, v]) => [k, { ok: v.ok, role: v.role, steps: v.steps, verdict: v.verdict, error: v.error }])),
        blocked: exec.blocked,
        ok: exec.ok,
      };
      this.tracer?.end(s3, exec.ok ? "ok" : "error", { tasks: exec.order.length, blocked: exec.blocked.length });

      /* ------------------------------------------------ 4 verify */
      const s4 = this.tracer?.start(id, "phase:verify", root?.span_id);
      let verification = await this.#verify();
      const repairs = [];
      const repairLimit = Math.max(0, Math.min(3, Number(this.limits.max_repair_cycles ?? 2)));
      for (let cycle = 1; !verification.ok && cycle <= repairLimit; cycle++) {
        const repairTask = { id: `repair-${cycle}`, prompt: `Repair the project based on this failed verification. Diagnose the root cause, make the smallest safe code change, and run the relevant failing check. Do not hide or weaken tests.
Failed verification:
${JSON.stringify(verification)}`, accept: "gate" };
        const repair = await this.runner.run("debugger", repairTask, { context: this.#contextBlock(phases.understand), files: [] });
        repairs.push({ cycle, ok: repair.ok, verdict: repair.verdict, error: repair.error });
        verification = await this.#verify();
        if (!repair.ok && !verification.ok) continue;
      }
      verification.repairs = repairs;
      this.tracer?.end(s4, verification.ok ? "ok" : "error", { command: verification.command, exit_code: verification.exit_code, repairs: repairs.length });

      /* ------------------------------------------------ 5 deliver */
      const s5 = this.tracer?.start(id, "phase:deliver", root?.span_id);
      const files = this.sandbox ? this.sandbox.list(".", { depth: 3 }).filter((f) => !f.dir).map((f) => f.path) : [];
      const git = this.sandbox ? new GitRepo({ cwd: this.sandbox.root }) : null;
      const release = {
        github: { repository: Boolean(git?.isRepo()), origin_configured: Boolean(git?.isRepo() && git.remotes().some((r) => /origin\s/.test(r))) },
        vercel: { project_linked: Boolean(this.sandbox && existsSync(join(this.sandbox.root, ".vercel", "project.json"))), approval_required: true },
        next_step: "Review the diff and test report. Ask the user before staging/committing/pushing to GitHub or deploying to production."
      };
      const report = {
        traceId: id,
        goal: plan.goal,
        plan_source: plan.source,
        tasks: phases.execute.tasks,
        verification,
        files,
        skills: this.skills ? this.skills.list().map((s) => s.id) : [],
        connectors: this.connectors ? this.connectors.list() : [],
        release,
        metrics: this.tracer?.summary().metrics,
        limitations: this.#limitations(plan, verification, phases.execute),
        ok: exec.ok && verification.ok,
      };
      if (this.memory) {
        try {
          this.memory.save({ text: `run ${id}: ${plan.goal} — ${report.ok ? "verified" : "not verified"} (${Object.keys(report.tasks).length} tasks)`, category: "run", tags: ["run", report.ok ? "ok" : "failed"] });
        } catch {}
      }
      this.tracer?.end(s5, "ok", { ok: report.ok });
      this.tracer?.end(root, report.ok ? "ok" : "error", { ok: report.ok });
      phases.deliver = report;
      return { traceId: id, phases, plan, report };
    } catch (e) {
      this.tracer?.end(root, "error", {}, e);
      return { traceId: id, phases, error: String(e.message || e), report: { ok: false, error: String(e.message || e) } };
    }
  }

  async #plan(request, kinds, recalled) {
    const roles = this.roles || {};
    const wanted = kinds.flatMap((k) => this.config.routing?.classify?.[k] || []);
    const agentIds = [...new Set(wanted.length ? wanted : ["frontend"])].slice(0, 4);

    const ask = [
      "Decompose this request into a task graph. Reply with JSON only:",
      '{"goal":"...","tasks":[{"id":"...","role":"orchestrator|planner|frontend|backend|tester|reviewer|debugger|security|documentation|database|designer|researcher|deployment","prompt":"...","depends_on":[],"accept":"..."}],"risks":["..."],"acceptance":["..."]}',
      `Request: ${request}`,
      `Project selection: ${JSON.stringify(analyzeProject(request, this.sandbox?.root || process.cwd()))}`,
      recalled.length ? `Project memory: ${recalled.map((r) => r.text).join(" | ")}` : "",
    ].filter(Boolean).join("\n\n");

    try {
      const websiteIntent = /\b(website|web site|webpage|landing page|portfolio|homepage|web app|site|mobile app|android|ios|desktop app)\b/i.test(String(request));
      const plannerSystem = websiteIntent
        ? "You are a senior software product planner. Reply with JSON only. For web work, create distinct dependent phases: researcher inspects existing code, assets, audience and references; designer creates a unique project-fit art direction and design tokens; frontend implements from those tokens; tester checks responsive behavior/accessibility and browser screenshots when available; reviewer checks originality, polish, performance and regressions. For mobile or desktop app requests, assign app_developer and include platform build/test tasks. Preserve existing frameworks; when unspecified follow the project selection brief. Never collapse design and implementation into one generic task. Explicitly avoid repetitive AI-template aesthetics."
        : "You plan. You reply with JSON only.";
      const res = await this.registry.chat({ messages: [{ role: "system", content: plannerSystem }, { role: "user", content: ask }], temperature: 0 });
      const parsed = extractJson(res.text);
      if (parsed?.tasks?.length) {
        const tasks = parsed.tasks.slice(0, this.limits.max_tasks ?? 24).map((t, i) => ({
          id: String(t.id || `t${i + 1}`),
          role: normalizeRole(t.role, roles, kinds),
          prompt: String(t.prompt || request).slice(0, 2000),
          depends_on: Array.isArray(t.depends_on) ? t.depends_on.map(String) : [],
          accept: t.accept || undefined,
        }));
        return { goal: parsed.goal || String(request).slice(0, 160), tasks, risks: parsed.risks || [], acceptance: parsed.acceptance || [], source: res.answered_by || "provider" };
      }
    } catch (e) {
      this.tracer?.event("plan", "plan.provider_failed", { error: String(e.message || e) });
    }

    const tasks = agentIds.map((role, i) => ({
      id: `${role}-${i + 1}`, role, prompt: String(request).slice(0, 2000),
      depends_on: i === 0 ? [] : [`${agentIds[0]}-1`],
    }));
    return { goal: String(request).slice(0, 160), tasks, risks: ["planner fell back to a fixed shape"], acceptance: ["verification command exits 0"], source: "fallback" };
  }

  async #verify() {
    if (!this.testRunner) return { ok: false, command: null, reason: "no test runner attached" };
    const r = typeof this.testRunner.project === "function" ? await this.testRunner.project() : await this.testRunner.unit();
    return {
      ok: r.ok, command: r.command, exit_code: r.exit_code, ms: r.ms,
      passed: countMatches(r.stdout, /^# pass (\d+)/m) ?? countMatches(r.stdout, /pass (\d+)/i),
      failed: countMatches(r.stdout, /^# fail (\d+)/m) ?? 0,
      output: (r.stdout || r.stderr || r.reason || "").slice(-1200),
      gates: r.gates || [],
    };
  }

  #contextBlock(u) {
    const bits = [`classified as: ${u.kinds.join(", ")}`, `project selection: ${JSON.stringify(u.project || {})}`];
    if (u.recalled.length) bits.push(`recalled memory: ${u.recalled.map((r) => r.text).join(" | ")}`);
    return bits.join("\n");
  }

  #limitations(plan, verification, execute) {
    const out = [];
    if (plan.source === "fallback") out.push("the plan came from the fallback shape, not a model");
    if (!verification.ok) out.push("the verification command did not exit 0");
    if (execute.blocked.length) out.push(`${execute.blocked.length} task(s) were blocked by a failed dependency`);
    if (plan.source === "offline") out.push("no model provider was configured: agents ran deterministically without an LLM");
    out.push("no deployment was performed during this run; production publishing requires explicit user approval");
    return out;
  }
}

function normalizeRole(input, roles, kinds = []) {
  const aliases = {
    coder: kinds.includes("data") ? "backend" : "frontend",
    "frontend-developer": "frontend",
    "backend-developer": "backend",
    qa: "tester",
    test: "tester",
    security_auditor: "security",
    docs: "documentation",
    researcher: "researcher",
  };
  const candidate = aliases[String(input || "").toLowerCase()] || String(input || "").toLowerCase();
  if (roles[candidate]) return candidate;
  if (roles.frontend) return "frontend";
  return Object.keys(roles)[0];
}

function extractJson(text) {
  if (!text) return null;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1) return null;
  try { return JSON.parse(candidate.slice(start, end + 1)); } catch { return null; }
}

function countMatches(text, re) {
  const m = String(text || "").match(re);
  return m ? Number(m[1]) : null;
}
