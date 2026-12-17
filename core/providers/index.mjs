/**
 * index.mjs — provider registry, capability detection, selection and fallback.
 *
 * select()  picks a configured provider, probing capability first
 * chat()    calls it, and on failure walks the fallback order, recording every attempt
 */
import * as openai from "./openai.mjs";
import * as anthropic from "./anthropic.mjs";
import * as gemini from "./gemini.mjs";
import * as ollama from "./ollama.mjs";
import * as offline from "./offline.mjs";

const ADAPTERS = { openai, anthropic, gemini, ollama, offline };

export class ProviderRegistry {
  constructor(config = {}, { fetchImpl, tracer, traceId } = {}) {
    this.config = config;
    this.fetchImpl = fetchImpl;
    this.tracer = tracer;
    this.traceId = traceId;
    this.order = [...(config.order || []), "offline"];
    this.instances = new Map();
    this.attempts = [];
  }

  get(id) {
    if (!this.instances.has(id)) {
      const adapter = ADAPTERS[id];
      if (!adapter) throw new Error(`unknown provider: ${id}`);
      this.instances.set(id, adapter.create(this.config[id] || {}, { fetchImpl: this.fetchImpl }));
    }
    return this.instances.get(id);
  }

  available() {
    return this.order.map((id) => {
      const p = this.get(id);
      return { id, model: p.model, configured: p.configured, capabilities: p.capabilities };
    });
  }

  async detectAll() {
    const out = {};
    for (const id of this.order) {
      try { out[id] = await this.get(id).detect(); }
      catch (e) { out[id] = { available: false, reason: String(e.message || e) }; }
    }
    return out;
  }

  /** first provider that is configured and whose detect() says available; falls back to offline */
  async select({ require = [] } = {}) {
    for (const id of this.order) {
      const p = this.get(id);
      if (id === "offline") return { id, provider: p, fallback: this.attempts.length > 0 };
      if (!p.configured) continue;
      const d = await p.detect().catch(() => ({ available: false }));
      if (!d.available) continue;
      if (require.every((c) => p.capabilities[c])) return { id, provider: p, fallback: this.attempts.length > 0 };
    }
    return { id: "offline", provider: this.get("offline"), fallback: true };
  }

  /** call with fallback; returns the response plus which provider actually answered */
  async chat(args, { require = [] } = {}) {
    const errors = [];
    for (const id of this.order) {
      const p = this.get(id);
      if (id !== "offline" && !p.configured) continue;
      if (id !== "offline" && !require.every((capability) => p.capabilities?.[capability])) continue;
      try {
        const t0 = Date.now();
        const r = await p.chat(args);
        this.attempts.push({ provider: id, ok: true, ms: Date.now() - t0 });
        this.tracer?.metric("provider_calls");
        this.tracer?.metric("tokens_in", r.usage?.in || 0);
        this.tracer?.metric("tokens_out", r.usage?.out || 0);
        return { ...r, answered_by: id, fallbacks: errors };
      } catch (e) {
        const msg = String(e.message || e);
        errors.push({ provider: id, error: msg });
        this.attempts.push({ provider: id, ok: false, error: msg });
        this.tracer?.event(this.traceId || "trace", "provider.failed", { provider: id, error: msg });
        if (id === "offline") throw new Error(`every provider failed: ${errors.map((x) => `${x.provider}: ${x.error}`).join(" | ")}`);
      }
    }
    throw new Error(`no provider answered: ${errors.map((x) => x.provider).join(", ")}`);
  }
}

export function createRegistry(config, opts) { return new ProviderRegistry(config, opts); }
export { ADAPTERS };
