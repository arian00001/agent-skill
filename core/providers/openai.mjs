/**
 * openai.mjs — OpenAI-compatible chat completions (OpenAI, Azure-style gateways, vLLM, LM Studio,
 * and any local server that speaks the same shape).
 *
 * Canonical in:  messages [{role, content, tool_calls?, tool_call_id?}], tools [{name, description, parameters}]
 * Canonical out: { text, toolCalls: [{id, name, arguments}], usage, finishReason }
 */
export const id = "openai";
export const capabilities = { streaming: true, tools: true, json: true, vision: true };

export function create(cfg = {}, { fetchImpl = globalThis.fetch } = {}) {
  const base = (cfg.base_url || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = cfg.model || "gpt-4o-mini";
  const keyEnv = cfg.key_env || "OPENAI_API_KEY";

  const headers = () => {
    const h = { "content-type": "application/json" };
    const k = process.env[keyEnv];
    if (k) h.authorization = `Bearer ${k}`;
    return h;
  };

  const toWire = (m) => {
    if (m.role === "tool") return { role: "tool", tool_call_id: m.tool_call_id, content: String(m.content ?? "") };
    if (m.role === "assistant" && m.tool_calls?.length) {
      return {
        role: "assistant",
        content: m.content || null,
        tool_calls: m.tool_calls.map((t) => ({ id: t.id, type: "function", function: { name: t.name, arguments: JSON.stringify(t.arguments ?? {}) } })),
      };
    }
    return { role: m.role, content: String(m.content ?? "") };
  };

  const toWireTools = (tools) => (tools || []).map((t) => ({
    type: "function",
    function: { name: t.name, description: t.description, parameters: t.parameters || { type: "object", properties: {} } },
  }));

  async function chat({ messages, tools, temperature = 0.2, max_tokens = 1500, stream = false, signal, response_format } = {}) {
    const body = { model, messages: messages.map(toWire), temperature, max_tokens };
    if (tools?.length) { body.tools = toWireTools(tools); body.tool_choice = "auto"; }
    if (response_format) body.response_format = response_format;
    if (stream) body.stream = true;

    const res = await fetchImpl(`${base}/chat/completions`, {
      method: "POST", headers: headers(), body: JSON.stringify(body), signal,
    });
    if (!res.ok) throw new Error(`openai ${res.status}: ${(await res.text()).slice(0, 300)}`);

    if (stream) return readStream(res, model);

    const data = await res.json();
    const choice = data.choices?.[0] || {};
    const msg = choice.message || {};
    return {
      text: msg.content || "",
      toolCalls: (msg.tool_calls || []).map((t) => ({
        id: t.id, name: t.function?.name, arguments: safeJson(t.function?.arguments),
      })),
      usage: { in: data.usage?.prompt_tokens ?? 0, out: data.usage?.completion_tokens ?? 0 },
      finishReason: choice.finish_reason || "stop",
      model: data.model || model,
      provider: "openai",
    };
  }

  async function readStream(res, usedModel) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "", text = "", finishReason = "stop";
    const calls = new Map();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() || "";
      for (const line of lines) {
        const s = line.trim();
        if (!s.startsWith("data:")) continue;
        const payload = s.slice(5).trim();
        if (payload === "[DONE]") continue;
        let ev; try { ev = JSON.parse(payload); } catch { continue; }
        const ch = ev.choices?.[0];
        if (!ch) continue;
        if (ch.delta?.content) text += ch.delta.content;
        for (const tc of ch.delta?.tool_calls || []) {
          const k = tc.index ?? 0;
          const cur = calls.get(k) || { id: tc.id || `call_${k}`, name: "", args: "" };
          if (tc.id) cur.id = tc.id;
          if (tc.function?.name) cur.name = tc.function.name;
          if (tc.function?.arguments) cur.args += tc.function.arguments;
          calls.set(k, cur);
        }
        if (ch.finish_reason) finishReason = ch.finish_reason;
      }
    }
    return {
      text,
      toolCalls: [...calls.values()].map((c) => ({ id: c.id, name: c.name, arguments: safeJson(c.args) })),
      usage: { in: 0, out: 0 },
      finishReason,
      model: usedModel,
      provider: "openai",
      streamed: true,
    };
  }

  async function detect() {
    if (!process.env[keyEnv]) return { available: false, reason: `missing ${keyEnv}` };
    try {
      const r = await fetchImpl(`${base}/models`, { headers: headers(), signal: AbortSignal.timeout(8000) });
      if (!r.ok) return { available: false, reason: `models ${r.status}` };
      const d = await r.json();
      return { available: true, models: (d.data || []).map((m) => m.id).slice(0, 40), capabilities };
    } catch (e) { return { available: false, reason: String(e.message || e) }; }
  }

  return { id, model, capabilities, chat, detect, configured: Boolean(process.env[keyEnv]) };
}

function safeJson(s) {
  if (s == null) return {};
  if (typeof s === "object") return s;
  try { return JSON.parse(s); } catch { return { _raw: String(s) }; }
}
