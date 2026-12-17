/**
 * gemini.mjs — generateContent with function declarations.
 */
export const id = "gemini";
export const capabilities = { streaming: false, tools: true, json: true, vision: true };

export function create(cfg = {}, { fetchImpl = globalThis.fetch } = {}) {
  const base = (cfg.base_url || "https://generativelanguage.googleapis.com/v1beta").replace(/\/$/, "");
  const model = cfg.model || "gemini-2.0-flash";
  const keyEnv = cfg.key_env || "GEMINI_API_KEY";

  function toWire(messages) {
    const contents = [];
    for (const m of messages) {
      if (m.role === "system") continue;
      if (m.role === "tool") {
        contents.push({ role: "user", parts: [{ functionResponse: { name: m.name || "tool", response: { content: String(m.content ?? "") } } }] });
        continue;
      }
      if (m.role === "assistant" && m.tool_calls?.length) {
        contents.push({ role: "model", parts: m.tool_calls.map((t) => ({ functionCall: { name: t.name, args: t.arguments ?? {} } })) });
        continue;
      }
      contents.push({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: String(m.content ?? "") }] });
    }
    return contents;
  }

  async function chat({ messages, tools, temperature = 0.2, signal } = {}) {
    const key = process.env[keyEnv];
    const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
    const body = {
      contents: toWire(messages),
      generationConfig: { temperature },
      ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
      ...(tools?.length ? { tools: [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters || { type: "object", properties: {} } })) }] } : {}),
    };
    const res = await fetchImpl(`${base}/models/${model}:generateContent?key=${encodeURIComponent(key || "")}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal,
    });
    if (!res.ok) throw new Error(`gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = await res.json();
    const parts = data.candidates?.[0]?.content?.parts || [];
    return {
      text: parts.filter((p) => p.text).map((p) => p.text).join(""),
      toolCalls: parts.filter((p) => p.functionCall).map((p, i) => ({ id: `gem_${i}`, name: p.functionCall.name, arguments: p.functionCall.args || {} })),
      usage: { in: data.usageMetadata?.promptTokenCount ?? 0, out: data.usageMetadata?.candidatesTokenCount ?? 0 },
      finishReason: data.candidates?.[0]?.finishReason || "stop", model, provider: "gemini",
    };
  }

  async function detect() {
    if (!process.env[keyEnv]) return { available: false, reason: `missing ${keyEnv}` };
    return { available: true, capabilities };
  }

  return { id, model, capabilities, chat, detect, configured: Boolean(process.env[keyEnv]) };
}
