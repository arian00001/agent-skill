/**
 * runner.mjs — connector framework: one JSON file per service, five auth shapes, a real
 * connection test, rate-limit handling and redacted errors.
 *
 * OAuth is declared but not performed here: a redirect flow needs a registered app and a
 * callback, which this runtime does not own. A connector with "type": "oauth" is reported as
 * NOT CONNECTED with the exact reason, never as working.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { redact } from "../security/policy.mjs";

const AUTH_TYPES = ["bearer", "header", "basic", "query", "none", "oauth"];

export class ConnectorRunner {
  constructor({ dir = "connectors", fetchImpl = globalThis.fetch } = {}) {
    this.dir = dir;
    this.fetchImpl = fetchImpl;
    this.connectors = new Map();
  }

  load() {
    if (!existsSync(this.dir)) return this;
    for (const f of readdirSync(this.dir).filter((x) => x.endsWith(".json") && !x.includes("example"))) {
      try {
        const c = JSON.parse(readFileSync(join(this.dir, f), "utf8"));
        this.connectors.set(c.id || f.replace(".json", ""), { ...c, file: join(this.dir, f) });
      } catch {}
    }
    return this;
  }

  list() {
    return [...this.connectors.values()].map((c) => {
      const type = c.auth?.type || "none";
      const env = c.auth?.token_env;
      const configured = type === "none" || (type !== "oauth" && env && Boolean(process.env[env]));
      return {
        id: c.id, base: c.base, auth: type,
        status: type === "oauth" ? "not_connected" : configured ? "configured" : "missing_credential",
        reason: type === "oauth" ? "OAuth needs a registered app and a callback; not performed by this runtime"
          : configured ? null : `set ${env} in the environment`,
      };
    });
  }

  #authHeaders(c) {
    const t = c.auth || { type: "none" };
    const token = t.token_env ? process.env[t.token_env] : null;
    switch (t.type) {
      case "bearer": return { headers: { authorization: `Bearer ${token}` }, query: "" };
      case "header": return { headers: { [t.header_name || "x-api-key"]: token }, query: "" };
      case "basic": return { headers: { authorization: `Basic ${Buffer.from(`${t.username || "user"}:${token}`).toString("base64")}` }, query: "" };
      case "query": return { headers: {}, query: `${t.param || "api_key"}=${encodeURIComponent(token)}` };
      default: return { headers: {}, query: "" };
    }
  }

  async call(id, path = "/", { method = "GET", body } = {}) {
    const c = this.connectors.get(id);
    if (!c) throw new Error(`unknown connector: ${id}`);
    if (c.auth?.type === "oauth") throw new Error("connector uses OAuth, which this runtime does not perform");
    const { headers, query } = this.#authHeaders(c);
    const url = new URL(path, c.base);
    if (query) url.search = url.search ? `${url.search}&${query}` : query;
    const h = { ...(c.headers || {}), ...headers };
    if (body) h["content-type"] = "application/json";

    const attempt = async (n) => {
      const t0 = Date.now();
      try {
        const r = await this.fetchImpl(url.href, { method, headers: h, body, signal: AbortSignal.timeout(Number(c.timeout_ms || 12000)) });
        const text = redact((await r.text()).slice(0, 4000));
        if (r.status === 429 && n < (c.max_retries ?? 2)) {
          const wait = Number(r.headers.get("retry-after") || 1) * 1000;
          await new Promise((res) => setTimeout(res, Math.min(wait, 2000)));
          return attempt(n + 1);
        }
        return { status: r.status, ms: Date.now() - t0, ok: r.ok, text, attempts: n + 1 };
      } catch (e) {
        if (n < (c.max_retries ?? 2)) return attempt(n + 1);
        return { status: 0, ms: Date.now() - t0, ok: false, text: redact(String(e.message || e)), attempts: n + 1 };
      }
    };
    return attempt(0);
  }

  async test(id) {
    const c = this.connectors.get(id);
    if (!c) throw new Error(`unknown connector: ${id}`);
    if (c.auth?.type === "oauth") return { id, connected: false, reason: "OAuth not performed by this runtime" };
    const env = c.auth?.token_env;
    if (env && !process.env[env]) return { id, connected: false, reason: `missing ${env}` };
    const probe = c.probe || { path: "/" };
    const r = await this.call(id, probe.path, { method: probe.method || "GET" });
    const expected = probe.expect || [200];
    return { id, connected: expected.includes(r.status), status: r.status, ms: r.ms, attempts: r.attempts, body: r.text.slice(0, 200) };
  }
}
