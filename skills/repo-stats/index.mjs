/**
 * repo-stats — a real skill: reads the workspace, counts what is there, returns a summary.
 * The registry validates the manifest and resolves dependencies before this runs.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, extname } from "node:path";

export async function run(input = {}, ctx = {}) {
  const dir = input.dir || (ctx.sandbox ? ctx.sandbox.root : ".");
  const depth = Number(input.depth ?? 3);
  const byExtension = {};
  let files = 0, lines = 0, bytes = 0;

  const walk = (d, level) => {
    if (level > depth) return;
    let entries;
    try { entries = readdirSync(d); } catch { return; }
    for (const name of entries) {
      if (["node_modules", ".git", ".trace", ".memory", "workspace"].includes(name)) continue;
      const full = join(d, name);
      let st;
      try { st = statSync(full); } catch { continue; }
      if (st.isDirectory()) { walk(full, level + 1); continue; }
      const ext = extname(name) || "(none)";
      byExtension[ext] = (byExtension[ext] || 0) + 1;
      files++;
      bytes += st.size;
      if (st.size < 500000 && /\.(mjs|js|ts|tsx|jsx|md|json|css|html|py|sql)$/.test(name)) {
        try { lines += readFileSync(full, "utf8").split("\n").length; } catch {}
      }
    }
  };
  walk(dir, 0);
  return { dir, depth, files, lines, bytes, byExtension };
}
