/**
 * mock-openai.mjs — a real HTTP server that speaks the OpenAI chat-completions shape,
 * including tool calls. It is a deterministic scripted model, not a language model: it exists
 * so the provider adapter, the agent loop and the orchestrator can be verified end to end with
 * no credentials and no network.
 */
import { createServer } from "node:http";

export function startMock({ port = 9911 } = {}) {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (req.url?.startsWith("/v1/models")) {
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify({ data: [{ id: "mock-1" }] }));
      }
      if (!req.url?.startsWith("/v1/chat/completions")) { res.writeHead(404); return res.end("{}"); }

      const payload = JSON.parse(body || "{}");
      const messages = payload.messages || [];
      const last = messages[messages.length - 1] || {};
      const toolNames = (payload.tools || []).map((t) => t.function?.name);
      const lastUser = (payload.messages || []).filter((m) => m.role === "user").pop();
      const declaredRole = (/ROLE:\s*([a-z_]+)/i.exec(String(lastUser?.content || "")) || [])[1]?.toLowerCase() || "";
      const userText = messages.filter((m) => m.role === "user").map((m) => m.content).join("\n");
      const toolTurns = messages.filter((m) => m.role === "tool").length;

      const reply = (content, tool_calls) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({
          model: "mock-1",
          choices: [{ message: { role: "assistant", content, ...(tool_calls ? { tool_calls } : {}) }, finish_reason: tool_calls ? "tool_calls" : "stop" }],
          usage: { prompt_tokens: 20, completion_tokens: 10 },
        }));
      };

      // the planner prompt
      if (/decompose this request/i.test(userText)) {
        return reply(JSON.stringify({
          goal: "mock plan",
          tasks: [
            { id: "inspect", role: "researcher", prompt: "inspect the workspace", depends_on: [] },
            { id: "build", role: "frontend", prompt: "write a file that proves the loop works", depends_on: ["inspect"] },
            { id: "verify", role: "tester", prompt: "run a command and report the exit code", depends_on: ["build"] },
          ],
          risks: ["mock"], acceptance: ["tests pass"],
        }));
      }

      // after a tool result, finish
      if (toolTurns > 0) return reply(`done after ${toolTurns} tool call(s)`);

      // a tester must run something, otherwise its own contract fails
      const isTester = messages.some((m) => m.role === "system" && /tester/i.test(m.content || ""));
      if (["tester", "researcher", "debugger", "security"].includes(declaredRole) && toolNames.includes("terminal_run")) {
        return reply(null, [{ id: "call_r", type: "function", function: { name: "terminal_run", arguments: JSON.stringify({ command: "echo gate-ok" }) } }]);
      }
      if (["frontend", "backend", "documentation"].includes(declaredRole) && toolNames.includes("fs_write")) {
        return reply(null, [{ id: "call_w", type: "function", function: { name: "fs_write", arguments: JSON.stringify({ path: "mock-output.txt", content: "written by the agent loop (" + declaredRole + "\n" }) } }]);
      }
      if (isTester && toolNames.includes("terminal_run")) {
        return reply(null, [{ id: "call_t", type: "function", function: { name: "terminal_run", arguments: JSON.stringify({ command: "echo gate-ok" }) } }]);
      }

      if (!toolNames.includes("fs_write") && toolNames.includes("terminal_run")) {
        return reply(null, [{ id: "call_v", type: "function", function: { name: "terminal_run", arguments: JSON.stringify({ command: "echo gate-ok" }) } }]);
      }

      // first turn: call a tool the role actually has
      if (toolNames.includes("fs_write")) {
        return reply(null, [{ id: "call_1", type: "function", function: { name: "fs_write", arguments: JSON.stringify({ path: "mock-output.txt", content: "written by the agent loop\n" }) } }]);
      }
      if (toolNames.includes("terminal_run")) {
        return reply(null, [{ id: "call_1", type: "function", function: { name: "terminal_run", arguments: JSON.stringify({ command: "echo mock-ok" }) } }]);
      }
      if (toolNames.includes("fs_list")) {
        return reply(null, [{ id: "call_1", type: "function", function: { name: "fs_list", arguments: JSON.stringify({ dir: "." }) } }]);
      }
      return reply("no tool available; answering in prose");
    });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ server, port, url: `http://127.0.0.1:${port}/v1` })));
}
