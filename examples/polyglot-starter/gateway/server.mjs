import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.PORT || 5179);
const defaultWorker = process.env.POLYGLOT_WORKER === "java" ? "java" : "python";

function send(res, status, payload, contentType = "application/json; charset=utf-8") {
  res.writeHead(status, {
    "content-type": contentType,
    "x-content-type-options": "nosniff",
    "cache-control": "no-store",
  });
  res.end(payload);
}

function reply(res, status, payload) {
  send(res, status, JSON.stringify(payload));
}

async function bodyJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 4096) throw new Error("Request body exceeds 4 KB.");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function runWorker(worker, text) {
  let command;
  let args;
  if (worker === "java") {
    command = "java";
    args = ["-cp", join(root, "build"), "Main", text];
  } else {
    const script = join(root, "python", "worker.py");
    const python = process.platform === "win32" ? "py" : (process.env.PYTHON || "python3");
    command = python;
    args = process.platform === "win32" && python === "py" ? ["-3", script, text] : [script, text];
  }
  let result = spawnSync(command, args, { cwd: root, encoding: "utf8", timeout: 5000, maxBuffer: 1024 * 1024, windowsHide: true });
  if (worker === "python" && result.error?.code === "ENOENT" && command === "python3") {
    result = spawnSync("python", [join(root, "python", "worker.py"), text], { cwd: root, encoding: "utf8", timeout: 5000, maxBuffer: 1024 * 1024, windowsHide: true });
  }
  if (result.error) throw new Error(`${command} could not start: ${result.error.message}`);
  if (result.status !== 0) throw new Error(String(result.stderr || `${command} exited with ${result.status}`).trim());
  try { return JSON.parse(result.stdout); }
  catch { throw new Error(`${worker} worker returned invalid JSON.`); }
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    if (req.method === "GET" && url.pathname === "/health") return reply(res, 200, { ok: true, worker: defaultWorker });
    if (req.method === "GET" && url.pathname === "/") {
      const html = await readFile(join(root, "client", "index.html"));
      return send(res, 200, html, "text/html; charset=utf-8");
    }
    if (req.method === "GET" && url.pathname === "/main.js") {
      const js = await readFile(join(root, "client", "dist", "main.js"));
      return send(res, 200, js, "text/javascript; charset=utf-8");
    }
    if (req.method === "POST" && url.pathname === "/api/normalize") {
      const body = await bodyJson(req);
      const text = typeof body.text === "string" ? body.text : "";
      const worker = body.worker === "java" || body.worker === "python" ? body.worker : defaultWorker;
      if (text.length > 2000) return reply(res, 413, { ok: false, error: "Text must be 2,000 characters or less." });
      try { return reply(res, 200, runWorker(worker, text)); }
      catch (error) { return reply(res, 503, { ok: false, error: error instanceof Error ? error.message : "Worker unavailable." }); }
    }
    return reply(res, 404, { ok: false, error: "Route not found." });
  } catch (error) {
    return reply(res, 400, { ok: false, error: error instanceof Error ? error.message : "Request failed." });
  }
});

server.listen(port, "127.0.0.1", () => console.log(`Polyglot starter ready at http://127.0.0.1:${port} (default worker: ${defaultWorker})`));
