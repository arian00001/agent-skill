import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { jail, guardUrl, guardCommand, redact, containsSecret, PolicyError } from "../security/policy.mjs";
import { ContextManager, estimateTokens } from "../core/context/manager.mjs";
import { TaskEngine } from "../core/task-engine/engine.mjs";
import { ProjectMemory } from "../memory/store.mjs";
import { SkillRegistry } from "../skills/registry.mjs";

const tmp = () => mkdtempSync(join(tmpdir(), "op-test-"));

test("policy: jail refuses traversal and absolute escapes", () => {
  const root = tmp();
  assert.ok(jail(root, "a/b.txt").startsWith(root));
  assert.throws(() => jail(root, "../../etc/passwd"), PolicyError);
  assert.throws(() => jail(root, "/etc/passwd"), PolicyError);
  assert.throws(() => jail(root, "a\0b"), PolicyError);
});

test("policy: SSRF guard blocks private ranges and bad schemes", () => {
  assert.throws(() => guardUrl("http://127.0.0.1/"), PolicyError);
  assert.throws(() => guardUrl("http://169.254.169.254/latest/meta-data/"), PolicyError);
  assert.throws(() => guardUrl("http://10.0.0.5/"), PolicyError);
  assert.throws(() => guardUrl("file:///etc/passwd"), PolicyError);
  assert.throws(() => guardUrl("http://localhost:8080/"), PolicyError);
  assert.equal(guardUrl("https://example.com/").hostname, "example.com");
  assert.equal(guardUrl("http://127.0.0.1:8091/", { allowPrivate: true }).hostname, "127.0.0.1");
});

test("policy: destructive commands require approval, deny-list is absolute", () => {
  const cfg = { require_approval: ["git push"], deny: ["dd if="] };
  assert.equal(guardCommand("echo hi", cfg).needsApproval, false);
  assert.equal(guardCommand("git push origin main", cfg).needsApproval, true);
  assert.equal(guardCommand("npm publish", cfg).needsApproval, true);
  assert.throws(() => guardCommand("dd if=/dev/zero", cfg), PolicyError);
  assert.throws(() => guardCommand("", cfg), PolicyError);
});

test("policy: redaction catches credentials and keeps the shape", () => {
  const dirty = "key sk-abcdefghijklmnopqrstuvwx and ghp_ABCDEFGHIJKLMNOPQRSTUV and postgres://u:p@h/db";
  const clean = redact(dirty);
  assert.ok(!clean.includes("sk-abcdefghij"));
  assert.ok(!clean.includes("ghp_ABCDEF"));
  assert.ok(clean.includes("«redacted»"));
  assert.equal(containsSecret("token sk-abcdefghijklmnopqrstuvwx"), true);
  assert.equal(containsSecret("nothing here"), false);
});

test("context: trims to budget but keeps system and recent turns", () => {
  const cm = new ContextManager({ budgetTokens: 200, keepRecent: 2 });
  cm.add("system", "you are a system message that must survive");
  for (let i = 0; i < 40; i++) cm.add("user", `message number ${i} with some padding text to consume tokens`);
  const built = cm.build();
  assert.ok(built.messages[0].role === "system");
  assert.ok(built.dropped > 0, "should have trimmed");
  assert.ok(estimateTokens(built.messages.at(-1).content) > 0);
  assert.ok(built.tokens <= 200 + 400, "budget respected within the recent-window allowance");
});

test("task-engine: stable order, cycle detection, blocked dependents", async () => {
  const te = new TaskEngine({ concurrency: 2, retries: 0 });
  te.add({ id: "a" }).add({ id: "b", depends_on: ["a"] }).add({ id: "c", depends_on: ["a"] });
  assert.deepEqual(te.order().map((t) => t.id), ["a", "b", "c"]);
  const out = await te.run(async (t) => ({ ok: true, value: t.id }));
  assert.equal(out.ok, true);
  assert.equal(out.results.get("b").value, "b");

  const te2 = new TaskEngine({ retries: 0 });
  te2.add({ id: "x", depends_on: ["y"] }).add({ id: "y", depends_on: ["x"] });
  assert.throws(() => te2.order(), /cycle|unresolved/i);

  const te3 = new TaskEngine({ retries: 0 });
  te3.add({ id: "fail" }).add({ id: "after", depends_on: ["fail"] });
  const r3 = await te3.run(async (t) => { if (t.id === "fail") throw new Error("boom"); return { ok: true }; });
  assert.equal(r3.ok, false);
  assert.equal(r3.results.get("after").blocked_by[0], "fail");
  assert.equal(r3.blocked.length, 1);
});

test("task-engine: a hung task times out instead of hanging the run", async () => {
  const te = new TaskEngine({ timeoutMs: 120, retries: 0 });
  te.add({ id: "slow" });
  const out = await te.run(() => new Promise(() => {}));
  assert.equal(out.ok, false);
  assert.match(out.results.get("slow").error, /timed out/);
});

test("memory: stores, dedupes, searches, deletes and refuses secrets", () => {
  const mem = new ProjectMemory({ dir: tmp() });
  const a = mem.save({ text: "The pricing page uses a 68ch measure and an 8px spacing base", category: "design", tags: ["layout", "spacing"] });
  assert.ok(a.stored);
  const dup = mem.save({ text: "The pricing page uses a 68ch measure and an 8px spacing base", category: "design" });
  assert.equal(dup.deduped, true);
  assert.throws(() => mem.save({ text: "token sk-abcdefghijklmnopqrstuvwx" }), /credential/);
  const hits = mem.search("spacing base measure");
  assert.ok(hits.length >= 1);
  assert.ok(hits[0].score > 0);
  assert.equal(mem.delete(a.id).deleted, true);
  assert.equal(mem.all().length, 0);
  assert.equal(mem.stats().entries, 0);
});

test("skills: discovery, manifest validation, dependency resolution and execution", async () => {
  const reg = new SkillRegistry({ roots: ["skills"] }).discover();
  const v = reg.validate();
  assert.equal(v.ok, true, JSON.stringify(v.problems));
  assert.ok(reg.list().some((s) => s.id === "repo-stats"));
  assert.throws(() => reg.register({ id: "bad", name: "x", version: "1.0", description: "d", capabilities: ["c"], entrypoint: "i.mjs" }), /version/);
  const out = await reg.run("repo-stats", { dir: process.cwd(), depth: 1 });
  assert.ok(out.result.files > 5);
  assert.equal(out.chain[0], "repo-stats");
});


test("task-engine: concurrency one schedules ready siblings without spinning", async () => {
  const engine = new TaskEngine({ concurrency: 1, maxTasks: 5, retries: 0 });
  engine.add({ id: "a", depends_on: [] });
  engine.add({ id: "b", depends_on: ["a"] });
  engine.add({ id: "c", depends_on: ["a"] });
  const out = await engine.run(async (task) => ({ output: task.id }));
  assert.equal(out.ok, true);
  assert.deepEqual(out.order, ["a", "b", "c"]);
});
