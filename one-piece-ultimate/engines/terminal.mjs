/**
 * terminal.mjs — persistent, isolated shell sessions.
 *
 * One long-lived bash per session, so cwd, exports and shell functions survive between calls.
 * Every command is closed by a sentinel carrying the real exit code. A timeout kills the
 * children and keeps the session alive. Every command passes the policy first.
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { guardCommand, PolicyError, redact } from "../security/policy.mjs";

export class TerminalSession {
  constructor({ cwd = process.cwd(), env = {}, id, shell = process.env.OP_SHELL || "/bin/bash" } = {}) {
    this.id = id || randomUUID().slice(0, 8);
    this.cwd = cwd;
    const inherited = {};
    for (const key of ["PATH", "HOME", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "TMPDIR", "TEMP", "TMP", "TERM", "SystemRoot", "WINDIR", "PATHEXT", "COMSPEC"]) {
      if (process.env[key] !== undefined) inherited[key] = process.env[key];
    }
    this.env = { ...inherited, ...env, PS1: "", TERM: "dumb" };
    this.shell = shell;
    this.history = [];
    this.buffer = "";
    this.closed = false;
    this.proc = null;
    this.#activeFinish = null;
  }

  #activeFinish = null;

  start() {
    this.proc = spawn(this.shell, ["-s"], { cwd: this.cwd, env: this.env, stdio: ["pipe", "pipe", "pipe"] });
    this.proc.stdout.setEncoding("utf8");
    this.proc.stderr.setEncoding("utf8");
    this.proc.on("exit", (code) => { this.closed = true; this.#activeFinish?.(typeof code === "number" ? code : 1); });
    return this;
  }

  run(command, { timeout = 30000, maxOutputBytes = 200000 } = {}) {
    if (this.closed) return Promise.reject(new Error(`session ${this.id} is closed`));
    const id = randomUUID().slice(0, 8);
    const marker = `__OP_${id}__`;
    this.history.push({ command: redact(command), at: new Date().toISOString() });

    return new Promise((resolve) => {
      let stdout = "", stderr = "", done = false;
      let timer = null;

      const finish = (code, timedOut = false) => {
        if (done) return;
        done = true;
        this.#activeFinish = null;
        clearTimeout(timer);
        this.proc.stdout.off("data", onOut);
        this.proc.stderr.off("data", onErr);
        this.buffer = "";
        resolve({ stdout: stdout.slice(0, maxOutputBytes), stderr: stderr.slice(0, maxOutputBytes), exit_code: code, timedOut, command });
      };

      const onOut = (chunk) => {
        stdout += chunk;
        if (stdout.includes(marker)) {
          const m = stdout.match(new RegExp(`${marker}:(\\d+)`));
          const code = m ? Number(m[1]) : 0;
          stdout = stdout.replace(new RegExp(`\\n?${marker}:\\d+\\n?`), "").replace(new RegExp(`__OP_[A-Za-z0-9]*__:?\\d*`, "g"), "");
          finish(code, false);
        }
      };
      const onErr = (chunk) => { stderr += chunk; };

      this.#activeFinish = (code) => finish(code, false);
      this.proc.stdout.on("data", onOut);
      this.proc.stderr.on("data", onErr);

      timer = setTimeout(() => {
        try { spawn("bash", ["-c", `pkill -TERM -P ${this.proc.pid} 2>/dev/null; true`]); } catch {}
        finish(124, true);
      }, timeout);

      this.proc.stdin.write(`${command}\necho "${marker}:$?"\n`);
    });
  }

  close() {
    if (this.closed) return;
    try { this.proc.stdin.end(); } catch {}
    try { this.proc.kill("SIGTERM"); } catch {}
    this.closed = true;
  }
}

export class TerminalEngine {
  constructor({ maxSessions = 8, policy = {}, tracer, traceId, approve = false, cwd, shell = process.env.OP_SHELL || "/bin/bash", env = {} } = {}) {
    this.sessions = new Map();
    this.maxSessions = maxSessions;
    this.policy = policy;
    this.tracer = tracer;
    this.traceId = traceId || "trace";
    this.approve = approve;
    this.defaultCwd = cwd || process.cwd();
    this.shell = shell;
    this.env = env;
    this.commandsRun = 0;
  }

  open(id, opts = {}) {
    if (this.sessions.has(id)) return this.sessions.get(id);
    if (this.sessions.size >= this.maxSessions) throw new Error(`session limit reached (${this.maxSessions})`);
    const s = new TerminalSession({ shell: this.shell, env: this.env, ...opts, cwd: opts.cwd || this.defaultCwd, id }).start();
    this.sessions.set(id, s);
    return s;
  }

  async run(id, command, opts = {}) {
    const verdict = guardCommand(command, this.policy);
    this.tracer?.event(this.traceId, "command", { command: redact(command), needsApproval: verdict.needsApproval, reason: verdict.reason });
    if (verdict.needsApproval && !this.approve) {
      this.tracer?.event(this.traceId, "command.denied", { command: redact(command), reason: verdict.reason });
      throw new PolicyError(`command requires explicit approval (${verdict.reason}): ${redact(command)}`);
    }
    const s = this.open(id, opts);
    this.commandsRun++;
    this.tracer?.metric("commands");
    const r = await s.run(command, opts);
    if (opts.cwd !== false) {
      const pwd = await s.run("pwd", { timeout: 5000 }).catch(() => null);
      if (pwd?.stdout) s.cwd = pwd.stdout.trim();
    }
    return r;
  }

  list() {
    return [...this.sessions.values()].map((s) => ({
      id: s.id, cwd: s.cwd, closed: s.closed, commands: s.history.length,
      last: s.history.at(-1)?.command || null,
    }));
  }

  history(id) { return this.sessions.get(id)?.history || []; }

  async monitor(id) {
    const s = this.sessions.get(id);
    if (!s || s.closed) return { alive: false, children: 0 };
    const r = await s.run(`pgrep -P ${s.proc.pid} | wc -l`, { timeout: 5000 }).catch(() => null);
    return { alive: !s.closed, children: Number(r?.stdout?.trim() || 0) };
  }

  async close(id) {
    const s = this.sessions.get(id);
    if (!s) return false;
    s.close();
    this.sessions.delete(id);
    return true;
  }

  closeAll() { for (const id of [...this.sessions.keys()]) this.close(id); }
}
