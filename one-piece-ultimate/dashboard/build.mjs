/**
 * build.mjs — a single self-contained HTML dashboard generated from real state.
 *
 * No framework, no server, no build step: it reads traces, memory, skills and connectors and
 * writes one file that opens in any browser (including our own engine, for a screenshot).
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { Tracer } from "../observability/trace.mjs";

export function buildDashboard({ out = "dashboard/index.html", traceDir = ".trace", memory, skills, connectors, agents = [] } = {}) {
  const traces = Tracer.listTraces(traceDir).slice(0, 12);
  const audit = Tracer.auditLog(traceDir).slice(-20);
  const mem = memory ? memory.stats() : { entries: 0, byCategory: {} };
  const skillList = skills ? skills.list() : [];
  const connList = connectors ? connectors.list() : [];

  const row = (cells) => `<tr>${cells.map((c) => `<td>${escapeHtml(String(c ?? ""))}</td>`).join("")}</tr>`;

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ONE PIECE ULTIMATE — dashboard</title>
<style>
  :root{--paper:#f7f6f4;--ink:#161412;--muted:#6b6560;--line:#e2ded9;--accent:#b23a26;--ok:#2f6f4f;--bad:#a8321f}
  *{box-sizing:border-box}
  body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.55 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
  header{padding:40px 32px 24px;border-bottom:1px solid var(--line)}
  h1{margin:0;font-size:clamp(28px,4vw,44px);letter-spacing:-.02em;font-weight:650}
  .sub{color:var(--muted);margin-top:6px}
  main{padding:28px 32px 64px;display:grid;gap:28px;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));max-width:1400px}
  section{background:#fff;border:1px solid var(--line);border-radius:12px;padding:20px}
  h2{font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin:0 0 14px}
  .stat{font-size:34px;font-weight:650;letter-spacing:-.02em}
  table{width:100%;border-collapse:collapse;font-size:14px}
  th,td{text-align:left;padding:7px 6px;border-bottom:1px solid var(--line);vertical-align:top}
  th{font-weight:600;color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.08em}
  .ok{color:var(--ok);font-weight:600}.bad{color:var(--bad);font-weight:600}
  code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;background:#f2efec;padding:1px 5px;border-radius:4px}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:12px}
  .k{color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.08em}
  @media(max-width:640px){header,main{padding-left:16px;padding-right:16px}}
</style></head><body>
<header>
  <h1>ONE PIECE ULTIMATE</h1>
  <div class="sub">Generated ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC · ${traces.length} trace(s) · ${mem.entries} memory entr${mem.entries === 1 ? "y" : "ies"} · ${skillList.length} skill(s)</div>
</header>
<main>
  <section><h2>Execution</h2><div class="grid">
    <div><div class="k">traces</div><div class="stat">${traces.length}</div></div>
    <div><div class="k">spans</div><div class="stat">${traces.reduce((n, t) => n + t.spans, 0)}</div></div>
    <div><div class="k">errors</div><div class="stat ${traces.some((t) => t.errors) ? "bad" : "ok"}">${traces.reduce((n, t) => n + t.errors, 0)}</div></div>
  </div>
  <table><thead><tr><th>trace</th><th>spans</th><th>errors</th><th>ms</th></tr></thead><tbody>
  ${traces.map((t) => row([`<code>${t.id}</code>`, t.spans, t.errors, t.ms])).join("") || row(["no traces yet", "", "", ""])}
  </tbody></table></section>

  <section><h2>Agents</h2>
  <table><thead><tr><th>role</th><th>produces</th><th>may write</th></tr></thead><tbody>
  ${agents.map((a) => row([a.id, a.produces, a.mayWrite.length ? a.mayWrite.join(", ") : "nothing"])).join("")}
  </tbody></table></section>

  <section><h2>Memory</h2><div class="stat">${mem.entries}</div>
  <table><thead><tr><th>category</th><th>entries</th></tr></thead><tbody>
  ${Object.entries(mem.byCategory || {}).map(([k, v]) => row([k, v])).join("") || row(["empty", 0])}
  </tbody></table></section>

  <section><h2>Skills</h2>
  <table><thead><tr><th>id</th><th>version</th><th>capabilities</th></tr></thead><tbody>
  ${skillList.map((s) => row([s.id, s.version, (s.capabilities || []).join(", ")])).join("") || row(["none registered", "", ""])}
  </tbody></table></section>

  <section><h2>Connectors</h2>
  <table><thead><tr><th>id</th><th>auth</th><th>status</th></tr></thead><tbody>
  ${connList.map((c) => row([c.id, c.auth, `<span class="${c.status === "configured" ? "ok" : "bad"}">${c.status}</span>`])).join("") || row(["none configured", "", ""])}
  </tbody></table></section>

  <section><h2>Audit trail</h2>
  <table><thead><tr><th>at</th><th>event</th><th>detail</th></tr></thead><tbody>
  ${audit.map((a) => row([String(a.at || "").slice(11, 19), a.name, JSON.stringify(a.attributes).slice(0, 90)])).join("") || row(["no events", "", ""])}
  </tbody></table></section>
</main></body></html>`;

  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
  return { path: out, bytes: Buffer.byteLength(html), sections: 6, traces: traces.length };
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
