import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "./index.mjs";

test("repo-stats counts this repository", async () => {
  const r = await run({ dir: process.cwd(), depth: 2 });
  assert.ok(r.files > 10, "should find files");
  assert.ok(r.byExtension[".mjs"] > 5, "should count module files");
  assert.ok(r.lines > 100, "should count lines");
});
