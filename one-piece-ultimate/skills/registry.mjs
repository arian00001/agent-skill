/**
 * registry.mjs — dynamic skill registry.
 *
 * A skill is a manifest, not a folder name. The registry validates the manifest, resolves
 * dependencies, rejects cycles, resolves version conflicts, and runs a skill through its
 * declared entrypoint. Chaining is explicit: a skill names the skills it may call.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const REQUIRED = ["id", "name", "version", "description", "capabilities", "entrypoint"];

export class SkillRegistry {
  constructor({ roots = ["skills"] } = {}) {
    this.roots = roots;
    this.skills = new Map();
    this.errors = [];
  }

  discover() {
    for (const root of this.roots) {
      if (!existsSync(root)) continue;
      for (const entry of readdirSync(root)) {
        const dir = join(root, entry);
        const manifest = join(dir, "skill.json");
        if (!existsSync(manifest)) continue;
        try {
          const s = JSON.parse(readFileSync(manifest, "utf8"));
          this.register({ ...s, dir });
        } catch (e) { this.errors.push({ dir, error: String(e.message || e) }); }
      }
    }
    return this;
  }

  register(skill) {
    const missing = REQUIRED.filter((k) => skill[k] == null);
    if (missing.length) throw new Error(`skill "${skill.id || skill.dir}" missing: ${missing.join(", ")}`);
    if (!/^\d+\.\d+\.\d+$/.test(skill.version)) throw new Error(`skill "${skill.id}" has an invalid version: ${skill.version}`);
    if (this.skills.has(skill.id)) {
      const prev = this.skills.get(skill.id);
      if (compareVersions(skill.version, prev.version) <= 0) return prev;
    }
    this.skills.set(skill.id, { inputs: {}, outputs: {}, permissions: [], depends_on: [], chainable: [], ...skill });
    return this.skills.get(skill.id);
  }

  resolve(id, seen = new Set()) {
    const s = this.skills.get(id);
    if (!s) throw new Error(`unknown skill: ${id}`);
    if (seen.has(id)) throw new Error(`skill dependency cycle at "${id}"`);
    seen.add(id);
    const deps = [];
    for (const d of s.depends_on) deps.push(...this.resolve(d, seen));
    return [...deps.filter((x) => x !== s), s];
  }

  list() { return [...this.skills.values()].map(({ dir, ...s }) => s); }

  validate() {
    const problems = [];
    for (const s of this.skills.values()) {
      for (const d of s.depends_on) if (!this.skills.has(d)) problems.push({ skill: s.id, problem: "missing dependency: " + d });
      for (const c of s.chainable) if (!this.skills.has(c)) problems.push({ skill: s.id, problem: "chainable target not registered: " + c });
      if (!s.capabilities || !s.capabilities.length) problems.push({ skill: s.id, problem: "no capabilities declared" });
      if (s.tests && !existsSync(join(s.dir, s.tests))) problems.push({ skill: s.id, problem: "declared test file missing: " + s.tests });
    }
    return { ok: problems.length === 0, problems };
  }

  async run(id, input = {}, ctx = {}) {
    const chain = this.resolve(id);
    const results = [];
    let current = input;
    for (const s of chain) {
      const mod = await import("file://" + join(process.cwd(), s.dir, s.entrypoint));
      if (typeof mod.run !== "function") throw new Error('skill "' + s.id + '" entrypoint has no run() export');
      const out = await mod.run(current, { ...ctx, skill: s });
      results.push({ id: s.id, version: s.version, output: out });
      current = { ...current, previous: out };
    }
    return { chain: results.map((r) => r.id), result: results.at(-1)?.output, steps: results };
  }
}

function compareVersions(a, b) {
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
}
