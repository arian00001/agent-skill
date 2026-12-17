/**
 * anthropic.mjs — Messages API. Tool calls arrive as tool_use blocks and are returned in the same
 * canonical shape the OpenAI adapter produces, so the orchestrator never branches on provider.
 */
export const id = "anthropic";
export const capabilities = { streaming: true, tools: true, json: false, vision: true };

export function create(cfg = {}, { fetchImpl = globalThis.fetch } = {}) {
  const base = (cfg.base_url || "https://api.anthropic.com/v1").replace(/\/$/, "");
  const model = cfg.model || "claude-sonnet-4-20250514";
  const keyEnv = cfg.key_env || "ANTHROPIC_API_KEY";

  const headers = () => ({
    "content-type": "application/json",
    "anthropic-version": "2023-06-01",
    ...(process.env[keyEnv] ? { "x-api-key": process.env[keyEnv] } : {}),
  });

  function toWire(messages) {
    const out = [];
    for (const m of messages) {
      if (m.role === "system") continue;
      if (m.role === "tool") {
        out.push({ role: "user", content: [{ type: "tool_result", tool_use_id: m.tool_call_id, content: String(m.content ?? "") }] });
        continue;
      }
      if (m.role === "assistant" && m.tool_calls?.length) {
        out.push({
          role: "assistant",
          content: [
            ...(m.content ? [{ type: "text", text: String(m.content) }] : []),
            ...m.tool_calls.map((t) => ({ type: "tool_use", id: t.id, name: t.name, input: t.arguments ?? {} })),
          ],
        });
        continue;
      }
      out.push({ role: m.role, content: String(m.content ?? "") });
    }
    return out;
  }

  async function chat({ messages, tools, temperature = 0.2, max_tokens = 1500, signal } = {}) {
    const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
    const body = {
      model, max_tokens, temperature,
      messages: toWire(messages),
      ...(system ? { system } : {}),
      ...(tools?.length ? { tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters || { type: "object", properties: {} } })) } : {}),
    };
    const res = await fetchImpl(`${base}/messages`, { method: "POST", headers: headers(), body: JSON.stringify(body), signal });
    if (!res.ok) throw new Error(`anthropic ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = await res.json();
    const text = (data.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
    const toolCalls = (data.content || []).filter((b) => b.type === "tool_use").map((b) => ({ id: b.id, name: b.name, arguments: b.input || {} }));
    return {
      text, toolCalls,
      usage: { in: data.usage?.input_tokens ?? 0, out: data.usage?.output_tokens ?? 0 },
      finishReason: data.stop_reason || "stop", model: data.model || model, provider: "anthropic",
    };
  }

  async function detect() {
    if (!process.env[keyEnv]) return { available: false, reason: `missing ${keyEnv}` };
    return { available: true, capabilities };
  }

  return { id, model, capabilities, chat, detect, configured: Boolean(process.env[keyEnv]) };
}
