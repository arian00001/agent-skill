#!/usr/bin/env node
/**
 * cli.mjs — one entry point for the whole system.
 *
 *   node cli.mjs doctor                 what is real in this environment
 *   node cli.mjs providers              adapters, capability, availability
 *   node cli.mjs run "<request>"        the five-phase workflow
 *   node cli.mjs plan "<request>"       plan only, nothing executed
 *   node cli.mjs verify [workspace/path] run detected Java, Python, JS/TS and shell gates
 *   node cli.mjs agents                 the thirteen role contracts
 *   node cli.mjs skills                 registry + validation
 *   node cli.mjs connectors             connector status
 *   node cli.mjs memory [query]         recall, or stats
 *   node cli.mjs dashboard              generate and report the dashboard
 *   node cli.mjs trace                  recent traces and metrics
 */
import { readFileSync, existsSync } from "node:fs";
import { Tracer } from "./observability/trace.mjs";
import { ProviderRegistry } from "./core/providers/index.mjs";
import { Orchestrator } from "./core/orchestrator.mjs";
import { AgentRunner } from "./agents/runner.mjs";
import { ROLES, ROLE_IDS } from "./agents/registry.mjs";
import { TerminalEngine } from "./engines/terminal.mjs";
import { BrowserEngine } from "./engines/browser.mjs";
import { LazyBrowserEngine } from "./engines/lazy-browser.mjs";
import { Sandbox } from "./engines/sandbox.mjs";
import { ProjectMemory } from "./memory/store.mjs";
import { SkillRegistry } from "./skills/registry.mjs";
import { ConnectorRunner } from "./connectors/runner.mjs";
import { TestRunner } from "./testing/runner.mjs";
import { analyzeProject } from "./project/intelligence.mjs";
import { buildTools } from "./tools.mjs";
import { buildDashboard } from "./dashboard/build.mjs";
import { publishProject } from "./release/publish.mjs";

const CONFIG_PATH = process.env.OP_CONFIG || "config/default.json";
const config = JSON.parse(readFileSync(CONFIG_PATH, "utf8"));
const argv = process.argv.slice(2);
const cmd = argv[0] || "doctor";

const tracer = new Tracer({ dir: config.observability?.dir || ".trace" });
const sandbox = new Sandbox({ root: config.security?.workspace_root || "./workspace" });
const terminal = new TerminalEngine({ policy: config.security, tracer, cwd: sandbox.root, approve: argv.includes("--approve"), shell: config.terminal?.shell || process.env.OP_SHELL || "/bin/bash" });
const memory = new ProjectMemory();
const skills = new SkillRegistry({ roots: ["skills"] }).discover();
const connectors = new ConnectorRunner().load();

function buildRunner(browser) {
  const tools = buildTools({ sandbox, terminal, browser, memory, skills });
  return { tools, runner: new AgentRunner({ registry: null, tools, tracer, traceId: "cli", limits: config.limits }) };
}

if (cmd === "doctor") {
  const registry = new ProviderRegistry(config.providers, { tracer });
  const providers = await registry.detectAll();
  const chrome = BrowserEngine.isAvailable(config.browser?.executable || process.env.CHROME_BIN || "google-chrome");
  console.log(`\n  ONE PIECE ULTIMATE ${JSON.parse(readFileSync("package.json", "utf8")).version}\n`);
  const line = (ok, name, detail) => console.log(`  ${ok ? "OK  " : "----"}  ${name.padEnd(20)} ${detail}`);
  line(true, "node", process.version);
  line(true, "terminal engine", `${terminal.maxSessions} sessions, policy ${config.security?.deny?.length || 0} deny rules`);
  line(chrome, "browser engine", chrome ? "Chrome/Chromium executable found (starts on demand)" : "not installed; non-browser tasks still work");
  line(true, "sandbox", sandbox.root);
  line(true, "memory", `${memory.stats().entries} entries`);
  const v = skills.validate();
  line(v.ok, "skills", `${skills.list().length} registered, ${v.problems.length} problem(s)`);
  const conns = connectors.list();
  line(true, "connectors", `${conns.filter((c) => c.status === "configured").length}/${conns.length} configured`);
  for (const [id, d] of Object.entries(providers)) line(d.available, `provider:${id}`, d.available ? (d.models ? `${d.models.length} model(s)` : "available") : d.reason);
  console.log("");
  process.exit(0);
}

if (cmd === "providers") {
  const registry = new ProviderRegistry(config.providers, { tracer });
  const det = await registry.detectAll();
  console.log("\n  adapter     model                      available  capabilities");
  console.log("  " + "-".repeat(92));
  for (const [id, d] of Object.entries(det)) {
    const p = registry.get(id);
    console.log(`  ${id.padEnd(12)}${String(p.model).padEnd(27)}${String(d.available).padEnd(11)}${Object.entries(p.capabilities).filter(([, v]) => v).map(([k]) => k).join(",")}`);
  }
  console.log("");
  process.exit(0);
}

if (cmd === "agents") {
  console.log("\n  role            produces                            may write");
  console.log("  " + "-".repeat(88));
  for (const id of ROLE_IDS) console.log(`  ${id.padEnd(16)}${ROLES[id].produces.padEnd(36)}${ROLES[id].mayWrite.length ? ROLES[id].mayWrite.join(",") : "nothing"}`);
  console.log(`\n  ${ROLE_IDS.length} roles\n`);
  process.exit(0);
}

if (cmd === "skills") {
  const v = skills.validate();
  console.log("\n  id                     version   capabilities");
  console.log("  " + "-".repeat(80));
  for (const s of skills.list()) console.log(`  ${s.id.padEnd(23)}${s.version.padEnd(10)}${(s.capabilities || []).join(",")}`);
  console.log(`\n  validation: ${v.ok ? "ok" : v.problems.map((p) => `${p.skill}: ${p.problem}`).join("; ")}\n`);
  process.exit(v.ok ? 0 : 1);
}

if (cmd === "verify") {
  let target;
  try { target = argv[1] ? sandbox.resolve(argv[1]) : sandbox.root; }
  catch (error) { console.error(`  invalid workspace path: ${error.message}`); process.exit(2); }
  const analysis = analyzeProject("", target);
  const result = await new TestRunner({ cwd: target }).project();
  console.log(`\n  project: ${target}`);
  console.log(`  languages: ${analysis.detected_languages.join(", ") || "not detected"}`);
  for (const gate of result.gates || []) {
    console.log(`  ${gate.ok ? "PASS" : "FAIL"}  ${gate.gate}: ${gate.command} -> exit ${gate.exit_code} (${gate.ms}ms)`);
    if (!gate.ok && gate.stderr) console.log(`        ${gate.stderr.trim().split(/\r?\n/).slice(-3).join("\n        ")}`);
  }
  for (const item of result.unsupported || []) console.log(`  SKIP  ${item.language}: ${item.reason}`);
  if (result.reason) console.log(`  note: ${result.reason}`);
  console.log(`  result: ${result.ok ? "passed" : "failed / incomplete"} (exit ${result.exit_code})\n`);
  process.exit(result.exit_code);
}

if (cmd === "connectors") {
  console.log("\n  id            auth      status");
  console.log("  " + "-".repeat(70));
  for (const c of connectors.list()) console.log(`  ${c.id.padEnd(14)}${c.auth.padEnd(10)}${c.status}${c.reason ? ` — ${c.reason}` : ""}`);
  console.log("");
  process.exit(0);
}

if (cmd === "memory") {
  const q = argv.slice(1).join(" ");
  if (q) {
    const hits = memory.search(q, { limit: 5 });
    console.log(`\n  ${hits.length} hit(s) for "${q}"\n`);
    for (const h of hits) console.log(`  ${h.id}  [${h.category}]  ${h.score}  ${h.text.slice(0, 110)}`);
    console.log("");
  } else {
    const s = memory.stats();
    console.log(`\n  ${s.entries} entries in ${s.file}`);
    for (const [k, v] of Object.entries(s.byCategory)) console.log(`    ${k}: ${v}`);
    console.log("");
  }
  process.exit(0);
}

if (cmd === "trace") {
  const traces = Tracer.listTraces(config.observability?.dir || ".trace");
  console.log(`\n  ${traces.length} trace(s)\n`);
  for (const t of traces.slice(0, 10)) console.log(`  ${t.id}  spans ${String(t.spans).padStart(3)}  errors ${t.errors}  ${t.ms}ms`);
  console.log("");
  process.exit(0);
}

if (cmd === "publish") {
  const github = argv.includes("--github");
  const vercel = argv.includes("--vercel");
  const approved = argv.includes("--approve");
  if (!github && !vercel) { console.error("usage: node cli.mjs publish --github|--vercel [--approve]"); process.exit(2); }
  const result = await publishProject({ cwd: sandbox.root, github, vercel, approved });
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.ok ? 0 : 1);
}

if (cmd === "dashboard") {
  const r = buildDashboard({ out: "dashboard/index.html", traceDir: config.observability?.dir || ".trace", memory, skills, connectors, agents: ROLE_IDS.map((id) => ({ id, ...ROLES[id] })) });
  console.log(`\n  dashboard written: ${r.path} (${r.bytes} bytes, ${r.traces} traces)\n`);
  process.exit(0);
}

if (cmd === "run" || cmd === "plan") {
  const request = argv.slice(1).filter((a) => !a.startsWith("--")).join(" ");
  if (!request) { console.error("  usage: node cli.mjs run \"<request>\""); process.exit(2); }
  let runOk = true;
  const browser = new LazyBrowserEngine({ allowPrivate: Boolean(config.security?.allow_private_network), executable: process.env.CHROME_BIN || config.browser?.executable || "google-chrome", noSandbox: Boolean(config.browser?.no_sandbox) });
  try {
    const tools = buildTools({ sandbox, terminal, browser, memory, skills });
    const registry = new ProviderRegistry(config.providers, { tracer });
    const runner = new AgentRunner({ registry, tools, tracer, traceId: "cli", limits: config.limits });
    const testRunner = new TestRunner({ cwd: sandbox.root, browser });
    const orchestrator = new Orchestrator({ config, registry, runner, tracer, memory, skills, sandbox, testRunner, connectors, roles: ROLES });
    const out = await orchestrator.run(request, { approve: argv.includes("--approve"), planOnly: cmd === "plan" });
    console.log(`\n  trace ${out.traceId}`);
    if (cmd === "plan") {
      console.log(`  goal: ${out.plan.goal}  (source: ${out.plan.source})`);
      if (out.phases?.understand?.project) console.log(`  project: ${out.phases.understand.project.project_type} / ${out.phases.understand.project.framework} — ${out.phases.understand.project.reason}`);
      for (const t of out.plan.tasks) console.log(`    ${t.id.padEnd(14)} ${t.role.padEnd(14)} deps: ${t.depends_on.join(",") || "-"}`);
      console.log("");
    } else {
      const r = out.report;
      runOk = Boolean(r?.ok);
      console.log(`  ok: ${r?.ok}`);
      for (const [id, t] of Object.entries(r?.tasks || {})) console.log(`    ${id.padEnd(16)} ${t.ok ? "ok" : "FAIL"}  ${t.role}${t.verdict ? ` — ${t.verdict}` : ""}`);
      console.log(`  verify: ${r?.verification?.command} -> exit ${r?.verification?.exit_code}`);
      if (r?.release) {
        console.log(`  GitHub: ${r.release.github.repository ? (r.release.github.origin_configured ? "repository + origin ready" : "repository found; origin missing") : "not a Git repository"}`);
        console.log(`  Vercel: ${r.release.vercel.project_linked ? "project linked (login still needs verification)" : "project not linked"}`);
        console.log("  publish: requires your explicit approval; use `publish --github --approve` or `publish --vercel --approve`");
      }
      if (r?.limitations?.length) { console.log("  limitations:"); for (const l of r.limitations) console.log(`    - ${l}`); }
      console.log("");
    }
  } finally {
    await browser.close();
    terminal.closeAll();
  }
  process.exit(cmd === "plan" || runOk ? 0 : 1);
}

console.log("  unknown command. try: doctor | providers | run | plan | verify | agents | skills | connectors | memory | dashboard | trace | publish");
process.exit(2);
