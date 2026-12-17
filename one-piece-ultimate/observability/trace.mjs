/**
 * trace.mjs — structured, append-only execution history.
 *
 * A span carries: trace id, span id, parent, name, start, end, duration, status, attributes, error.
 * Redaction happens on write, so a trace file never holds a credential.
 */
import { appendFileSync, mkdirSync, readFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { redact } from "../security/policy.mjs";

export class Tracer {
  constructor({ dir = ".trace", redactSecrets = true } = {}) {
    this.dir = dir;
    this.redactSecrets = redactSecrets;
    mkdirSync(dir, { recursive: true });
    this.spans = [];
    this.metrics = { tool_calls: 0, errors: 0, provider_calls: 0, tokens_in: 0, tokens_out: 0, commands: 0 };
  }

  file(traceId) { return join(this.dir, `${traceId}.jsonl`); }

  start(traceId, name, parent = null, attributes = {}) {
    const span = {
      trace_id: traceId, span_id: randomUUID().slice(0, 12), parent, name,
      start: new Date().toISOString(), end: null, duration_ms: null,
      status: "running", attributes: this.#clean(attributes), error: null,
    };
    this.spans.push(span);
    this.#write(traceId, { type: "span.start", ...span });
    return span;
  }

  end(span, status = "ok", attributes = {}, error = null) {
    span.end = new Date().toISOString();
    span.duration_ms = Date.now() - new Date(span.start).getTime();
    span.status = status;
    span.attributes = { ...span.attributes, ...this.#clean(attributes) };
    if (error) { span.error = this.#clean({ message: String(error.message || error), name: error.name }); this.metrics.errors++; }
    this.#write(span.trace_id, { type: "span.end", ...span });
    return span;
  }

  event(traceId, name, attributes = {}) {
    this.#write(traceId, { type: "event", name, at: new Date().toISOString(), attributes: this.#clean(attributes) });
  }

  metric(name, value = 1) { this.metrics[name] = (this.metrics[name] || 0) + value; }

  #clean(obj) {
    if (!this.redactSecrets) return obj;
    const walk = (v) => {
      if (typeof v === "string") return redact(v);
      if (Array.isArray(v)) return v.map(walk);
      if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
      return v;
    };
    return walk(obj);
  }

  #write(traceId, record) { appendFileSync(this.file(traceId), JSON.stringify(record) + "\n"); }

  summary() {
    const byName = {};
    for (const s of this.spans) {
      const k = s.name;
      byName[k] = byName[k] || { count: 0, ms: 0, errors: 0 };
      byName[k].count++;
      byName[k].ms += s.duration_ms || 0;
      if (s.status !== "ok") byName[k].errors++;
    }
    return { spans: this.spans.length, metrics: this.metrics, byName };
  }

  static listTraces(dir = ".trace") {
    if (!existsSync(dir)) return [];
    return readdirSync(dir).filter((f) => f.endsWith(".jsonl")).map((f) => {
      const lines = readFileSync(join(dir, f), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
      const ends = lines.filter((l) => l.type === "span.end");
      return {
        id: f.replace(".jsonl", ""),
        spans: ends.length,
        errors: ends.filter((s) => s.status !== "ok").length,
        ms: ends.reduce((n, s) => n + (s.duration_ms || 0), 0),
        started: lines[0]?.start || null,
      };
    }).sort((a, b) => String(b.started).localeCompare(String(a.started)));
  }

  static auditLog(dir = ".trace") {
    if (!existsSync(dir)) return [];
    const out = [];
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".jsonl"))) {
      for (const line of readFileSync(join(dir, f), "utf8").split("\n")) {
        if (!line.trim()) continue;
        const r = JSON.parse(line);
        if (r.type === "event" && /approval|denied|policy|command/.test(r.name)) out.push({ trace: f.replace(".jsonl", ""), ...r });
      }
    }
    return out;
  }
}
