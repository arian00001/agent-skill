import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ConnectorRunner } from "../connectors/runner.mjs";
import { GitRepo } from "../github/git.mjs";
import { DeploymentGenerator } from "../deployment/generate.mjs";
import { buildDashboard } from "../dashboard/build.mjs";
import { Tracer } from "../observability/trace.mjs";
import { Sandbox } from "../engines/sandbox.mjs";
import { ProjectMemory } from "../memory/store.mjs";
import { SkillRegistry } from "../skills/registry.mjs";
import { TestRunner } from "../testing/runner.mjs";

const tmp = () => mkdtempSync(join(tmpdir(), "op-ops-"));

test("connectors: bearer auth reaches a real server, status is honest, oauth is refused", async () => {
  const server = createServer((req, res) => {
    if (req.url === "/v1/models" && req.headers.authorization === "Bearer test-token-123") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ data: [{ id: "m1" }] }));
    }
    res.writeHead(401, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "unauthorized" }));
  });
  await new Promise((r) => server.listen(9912, "127.0.0.1", r));

  const dir = tmp();
  writeFileSync(join(dir, "svc.json"), JSON.stringify({ id: "svc", base: "http://127.0.0.1:9912", auth: { type: "bearer", token_env: "SVC_TOKEN" }, probe: { path: "/v1/models", expect: [200] } }));
  writeFileSync(join(dir, "oauth.json"), JSON.stringify({ id: "gh", base: "https://api.github.com", auth: { type: "oauth" }, probe: { path: "/user" } }));

  const cr = new ConnectorRunner({ dir }).load();
  const list = cr.list();
  assert.equal(list.find((c) => c.id === "svc").status, "missing_credential");
  assert.equal(list.find((c) => c.id === "gh").status, "not_connected");

  process.env.SVC_TOKEN = "test-token-123";
  const ok = await cr.test("svc");
  assert.equal(ok.connected, true);
  assert.equal(ok.status, 200);
  const oauth = await cr.test("gh");
  assert.equal(oauth.connected, false);
  assert.match(oauth.reason, /OAuth/);
  delete process.env.SVC_TOKEN;
  server.close();
});

test("git: real repository operations, and publish is refused by name", () => {
  const dir = tmp();
  const repo = new GitRepo({ cwd: dir });
  execFileSync("git", ["init", "-q"], { cwd: dir });
  execFileSync("git", ["config", "user.email", "t@example.com"], { cwd: dir });
  execFileSync("git", ["config", "user.name", "t"], { cwd: dir });
  writeFileSync(join(dir, "a.txt"), "one");
  repo.stage();
  const c = repo.commit("first");
  assert.ok(c.commit);
  assert.equal(repo.isRepo(), true);
  assert.equal(repo.branch().length > 0, true);
  assert.ok(repo.log(5)[0].subject.includes("first"));
  writeFileSync(join(dir, "a.txt"), "two");
  assert.ok(repo.status().some((s) => s.path === "a.txt"));
  const pr = repo.preparePullRequest({ title: "T", body: "B" });
  assert.equal(pr.created, false);
  assert.match(pr.limitation, /token/);
  assert.throws(() => repo.push(), /approval/);
  assert.throws(() => repo.forcePush(), /refused/);
});

test("deployment: writes real artefacts and states what it could not verify", () => {
  const sb = new Sandbox({ root: tmp() });
  const gen = new DeploymentGenerator({ sandbox: sb });
  const d = gen.dockerfile();
  assert.equal(d.written, true);
  assert.ok(readFileSync(sb.resolve("Dockerfile"), "utf8").includes("FROM node:22"));
  assert.ok(d.limitations.some((l) => /docker build was not run/.test(l)));
  const ci = gen.ci();
  assert.ok(existsSync(sb.resolve(".github/workflows/ci.yml")));
  const v = gen.vercel();
  assert.ok(v.limitations.some((l) => /not run/.test(l)));
  const rb = gen.rollbackPlan({ service: "web", previous: "abc123" });
  assert.equal(rb.tested, false);
});

test("testing: the unit runner runs a real suite and reports the real exit code", async () => {
  const dir = tmp();
  writeFileSync(join(dir, "ok.test.mjs"), 'import { test } from "node:test";\nimport assert from "node:assert";\ntest("ok", () => assert.equal(1, 1));\n');
  const r = await new TestRunner({ cwd: dir }).unit();
  assert.equal(r.exit_code, 0);
  assert.match(r.stdout + r.stderr, /pass 1/);
  const bad = tmp();
  writeFileSync(join(bad, "bad.test.mjs"), 'import { test } from "node:test";\nimport assert from "node:assert";\ntest("bad", () => assert.equal(1, 2));\n');
  const r2 = await new TestRunner({ cwd: bad }).unit();
  assert.notEqual(r2.exit_code, 0);
  assert.equal(new TestRunner({}).lighthouse().available, false);
});

test("dashboard: generates one self-contained file from real state", () => {
  const dir = tmp();
  const tracer = new Tracer({ dir: join(dir, ".trace") });
  const s = tracer.start("t1", "run", null, { x: 1 });
  tracer.end(s, "ok");
  const out = join(dir, "dashboard/index.html");
  const r = buildDashboard({ out, traceDir: join(dir, ".trace"), memory: new ProjectMemory({ dir: join(dir, ".memory") }), skills: new SkillRegistry({ roots: ["skills"] }).discover(), connectors: new ConnectorRunner({ dir: join(dir, "none") }), agents: [] });
  assert.ok(r.bytes > 1500);
  const html = readFileSync(out, "utf8");
  assert.ok(html.includes("ONE PIECE ULTIMATE"));
  assert.ok(html.includes("t1"));
  assert.ok(html.includes("viewport"), "responsive meta tag");
});
