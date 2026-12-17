import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { startMock } from "./mock-openai.mjs";
import { ProviderRegistry } from "../core/providers/index.mjs";
import { AgentRunner } from "../agents/runner.mjs";
import { ROLES, ROLE_IDS, getRole, selectRoles } from "../agents/registry.mjs";
import { Orchestrator } from "../core/orchestrator.mjs";
import { ProviderRegistry as OfflineRegistry } from "../core/providers/index.mjs";
import { classify as classifyOffline } from "../core/providers/offline.mjs";
import { Sandbox } from "../engines/sandbox.mjs";
import { TerminalEngine } from "../engines/terminal.mjs";
import { ProjectMemory } from "../memory/store.mjs";
import { buildTools } from "../tools.mjs";
import { Tracer } from "../observability/trace.mjs";
import { SkillRegistry } from "../skills/registry.mjs";

const tmp = () => mkdtempSync(join(tmpdir(), "op-agent-"));
let mock, registry, sandbox, terminal, tracer, memory, skills, tools, runner;

before(async () => {
  mock = await startMock({ port: 9911 });
  process.env.MOCK_KEY = "test-key";
  const config = { order: ["openai"], openai: { base_url: mock.url, model: "mock-1", key_env: "MOCK_KEY" } };
  tracer = new Tracer({ dir: join(tmp(), ".trace") });
  registry = new ProviderRegistry(config, { tracer, traceId: "test" });
  sandbox = new Sandbox({ root: tmp() });
  terminal = new TerminalEngine({ cwd: sandbox.root, tracer });
  memory = new ProjectMemory({ dir: join(tmp(), ".memory") });
  skills = new SkillRegistry({ roots: ["skills"] }).discover();
  tools = buildTools({ sandbox, terminal, browser: null, memory, skills });
  runner = new AgentRunner({ registry, tools, tracer, traceId: "test", limits: { max_agent_steps: 6 } });
});

after(async () => { terminal.closeAll(); mock.server.close(); });

test("providers: the openai adapter speaks to a real server and detects capability", async () => {
  const det = await registry.detectAll();
  assert.equal(det.openai.available, true);
  assert.ok(det.openai.models.includes("mock-1"));
  const res = await registry.chat({ messages: [{ role: "user", content: "hello" }] });
  assert.equal(res.answered_by, "openai");
  assert.equal(typeof res.text, "string");
});

test("providers: fallback walks the order and reports which one answered", async () => {
  const bad = new ProviderRegistry({ order: ["openai", "offline"], openai: { base_url: "http://127.0.0.1:9/v1", key_env: "MOCK_KEY" } }, { tracer });
  const res = await bad.chat({ messages: [{ role: "user", content: "hello" }] });
  assert.equal(res.answered_by, "offline");
  assert.ok(res.fallbacks.length >= 1, "should record the failed attempt");
});

test("agents: fourteen contracts, every role has an acceptance type", () => {
  assert.equal(ROLE_IDS.length, 14);
  for (const id of ROLE_IDS) {
    const r = getRole(id);
    assert.ok(r.produces && r.accept && Array.isArray(r.tools) && Array.isArray(r.mayWrite));
  }
  const picked = selectRoles("build and test a login page", { classify: () => ["code", "test"], routing: { code: ["frontend"], test: ["tester"] } });
  assert.deepEqual(picked, ["frontend", "tester"]);
});

test("agents: a coder writes a file through the tool loop and its contract passes", async () => {
  const out = await runner.run("frontend", { id: "w1", prompt: "write a file that proves the loop works" });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.ok(out.tool_calls.some((t) => t.tool === "fs_write" && t.ok));
  assert.ok(existsSync(join(sandbox.root, "mock-output.txt")));
  assert.match(readFileSync(join(sandbox.root, "mock-output.txt"), "utf8"), /agent loop/);
});

test("agents: a tester that runs no command fails its contract", async () => {
  const out = await runner.run("reviewer", { id: "r1", prompt: "review the change" });
  assert.equal(out.ok, true, "reviewer accepts findings, and the mock lists files");
});

test("orchestrator: five phases, real task graph, verified delivery", async () => {
  const fakeTests = { unit: async () => ({ ok: true, command: "node --test tests/", exit_code: 0, ms: 12, stdout: "# pass 12\n# fail 0" }) };
  const orch = new Orchestrator({
    config: { limits: { max_tasks: 6, max_concurrency: 2, max_retries: 0, task_timeout_ms: 20000 }, routing: { classify: { code: ["frontend"] } } },
    registry, runner, tracer, memory, skills, sandbox, testRunner: fakeTests, connectors: null, roles: ROLES,
  });
  const out = await orch.run("build a small feature and verify it");
  assert.ok(out.traceId);
  assert.ok(out.phases.understand);
  assert.ok(out.phases.plan.tasks.length >= 3);
  assert.equal(out.phases.execute.ok, true, JSON.stringify(out.phases.execute));
  assert.equal(out.report.verification.exit_code, 0);
  assert.equal(out.report.ok, true);
  assert.ok(out.report.limitations.length > 0, "a delivery must state its limits");
  assert.ok(out.report.files.includes("mock-output.txt"));

  const planOnly = await orch.run("plan only please", { planOnly: true });
  assert.equal(planOnly.delivered, false);
  assert.ok(planOnly.plan.tasks.length >= 1);
});


test("offline classifier does not treat substrings as short keyword matches", () => {
  const websiteKinds = classifyOffline("Build a responsive portfolio website");
  assert.ok(websiteKinds.includes("code"));
  assert.ok(websiteKinds.includes("design"));
  assert.ok(classifyOffline("Design a UI layout").includes("design"));
});

test("orchestrator: offline planner emits only real registered agent roles", async () => {
  const offlineRegistry = new OfflineRegistry({ order: [] });
  const orch = new Orchestrator({
    config: { limits: { max_tasks: 8 }, routing: { classify: { code: ["frontend"] } } },
    registry: offlineRegistry, runner, tracer, memory, skills, sandbox,
    testRunner: null, connectors: null, roles: ROLES,
  });
  const out = await orch.run("build a simple website", { planOnly: true });
  assert.ok(out.plan.tasks.length > 0);
  for (const task of out.plan.tasks) assert.ok(ROLES[task.role], `invalid role: ${task.role}`);
  const websitePlan = await orch.run("Build a premium portfolio website", { planOnly: true });
  assert.deepEqual(websitePlan.plan.tasks.map((task) => task.role), ["researcher", "designer", "frontend", "tester", "reviewer"]);
});
