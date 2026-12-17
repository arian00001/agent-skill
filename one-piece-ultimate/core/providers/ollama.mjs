/**
 * ollama.mjs — a local model server, no key. Useful when the machine has a model and no cloud.
 */
export const id = "ollama";
export const capabilities = { streaming: false, tools: true, json: true, vision: false };

export function create(cfg = {}, { fetchImpl = globalThis.fetch } = {}) {
  const base = (cfg.base_url || "http://127.0.0.1:11434").replace(/\/$/, "");
  const model = cfg.model || "llama3.1";

  async function chat({ messages, tools, temperature = 0.2, signal } = {}) {
    const body = {
      model, stream: false, options: { temperature },
      messages: messages.map((m) => ({
        role: m.role,
        content: String(m.content ?? ""),
        ...(m.tool_calls?.length ? { tool_calls: m.tool_calls.map((t) => ({ function: { name: t.name, arguments: t.arguments ?? {} } })) } : {}),
      })),
      ...(tools?.length ? { tools: tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } })) } : {}),
    };
    const res = await fetchImpl(`${base}/api/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal });
    if (!res.ok) throw new Error(`ollama ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = await res.json();
    const msg = data.message || {};
    return {
      text: msg.content || "",
      toolCalls: (msg.tool_calls || []).map((t, i) => ({ id: `ol_${i}`, name: t.function?.name, arguments: t.function?.arguments || {} })),
      usage: { in: data.prompt_eval_count ?? 0, out: data.eval_count ?? 0 },
      finishReason: data.done ? "stop" : "length", model: data.model || model, provider: "ollama",
    };
  }

  async function detect() {
    try {
      const r = await fetchImpl(`${base}/api/tags`, { signal: AbortSignal.timeout(3000) });
      if (!r.ok) return { available: false, reason: `tags ${r.status}` };
      const d = await r.json();
      return { available: true, models: (d.models || []).map((m) => m.name), capabilities };
    } catch (e) { return { available: false, reason: "server not reachable" }; }
  }

  return { id, model, capabilities, chat, detect, configured: true };
}
