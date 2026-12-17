/**
 * store.mjs — persistent project memory.
 *
 * Append-only JSONL with versions, tags, categories, duplicate detection and a TF-IDF-ish
 * scoring search. Deleting writes a tombstone, so a deletion is auditable instead of silent.
 * Credentials are refused at the door.
 */
import { existsSync, mkdirSync, readFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { containsSecret, redact } from "../security/policy.mjs";

export class ProjectMemory {
  constructor({ dir = ".memory", file = "project.jsonl" } = {}) {
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
    this.file = join(dir, file);
    this.cache = null;
  }

  #load() {
    if (this.cache) return this.cache;
    if (!existsSync(this.file)) return (this.cache = []);
    const rows = readFileSync(this.file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
    const byId = new Map();
    for (const r of rows) {
      if (r.op === "delete") { byId.delete(r.id); continue; }
      byId.set(r.id, { ...byId.get(r.id), ...r, version: (byId.get(r.id)?.version || 0) + 1 });
    }
    return (this.cache = [...byId.values()]);
  }

  save({ text, category = "general", tags = [], source = "agent" }) {
    if (!text || !String(text).trim()) throw new Error("memory text is empty");
    if (containsSecret(text)) throw new Error("refusing to store a credential in project memory");
    const body = redact(String(text).trim()).slice(0, 2000);
    const existing = this.#load().find((m) => m.text === body);
    if (existing) return { id: existing.id, deduped: true, version: existing.version };
    const rec = { op: "put", id: randomUUID().slice(0, 10), text: body, category, tags, source, at: new Date().toISOString() };
    appendFileSync(this.file, JSON.stringify(rec) + "\n");
    this.cache = null;
    return { id: rec.id, stored: true, category, tags };
  }

  all() { return this.#load(); }

  search(query, { limit = 5, category } = {}) {
    const q = String(query || "").toLowerCase().split(/\W+/).filter((w) => w.length > 2);
    const docs = this.#load().filter((m) => !category || m.category === category);
    if (!q.length) return docs.slice(0, limit);
    const df = new Map();
    for (const d of docs) for (const w of new Set(d.text.toLowerCase().split(/\W+/))) df.set(w, (df.get(w) || 0) + 1);
    const scored = docs.map((d) => {
      const words = d.text.toLowerCase().split(/\W+/);
      let score = 0;
      for (const term of q) {
        const tf = words.filter((w) => w === term).length;
        if (tf) score += (tf / words.length) * Math.log(1 + docs.length / (1 + (df.get(term) || 0)));
        if (d.tags?.includes(term) || d.category === term) score += 0.15;
      }
      return { ...d, score: Number(score.toFixed(4)) };
    }).filter((d) => d.score > 0).sort((a, b) => b.score - a.score);
    return scored.slice(0, limit);
  }

  delete(id) {
    const exists = this.#load().some((m) => m.id === id);
    if (!exists) return { deleted: false, id };
    appendFileSync(this.file, JSON.stringify({ op: "delete", id, at: new Date().toISOString() }) + "\n");
    this.cache = null;
    return { deleted: true, id };
  }

  stats() {
    const all = this.#load();
    const byCategory = {};
    for (const m of all) byCategory[m.category] = (byCategory[m.category] || 0) + 1;
    return { entries: all.length, byCategory, file: this.file };
  }
}
