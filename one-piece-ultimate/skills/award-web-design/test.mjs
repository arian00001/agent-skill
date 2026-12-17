import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "./index.mjs";

test("award-web-design selects context-relevant direction and reference set", () => {
  const result = run({ request: "Create an immersive 3D automotive product launch website with WebGL" });
  assert.ok(result.direction.id);
  assert.match(result.direction.name, /Immersive|Editorial|Modernist|Gallery|Kinetic|Precision|Brutalist|Organic/);
  assert.ok(result.reference_research.some((r) => r.name === "Three.js Examples"));
  assert.ok(result.quality_gates.some((g) => /reduced-motion/.test(g)));
});

test("award-web-design avoids recent direction when alternatives exist", () => {
  const first = run({ request: "Build a premium luxury fashion brand website" });
  const next = run({ request: "Build a premium luxury fashion brand website", recent_directions: [first.direction.id] });
  assert.notEqual(next.direction.id, first.direction.id);
});

test("award-web-design does not force 3D on ordinary websites", () => {
  const result = run({ request: "Build a clean portfolio website" });
  assert.match(result.direction["3d_strategy"], /Do not add 3D by default/);
});
