/**
 * browser.mjs — our own browser engine over the Chrome DevTools Protocol.
 *
 * No Playwright, no npm install: one Chrome, tabs, navigation, DOM, the accessibility tree,
 * console output, network failures, downloads and screenshots, all over one WebSocket.
 * Every navigation passes guardUrl, so an agent cannot be steered at internal services.
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { guardUrl } from "../security/policy.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class BrowserEngine {
  constructor({ port = 9300 + Math.floor(Math.random() * 400), width = 1280, height = 900, headless = true, allowPrivate = false, downloadsDir, executable = process.env.CHROME_BIN || "google-chrome", noSandbox = false } = {}) {
    this.port = port;
    this.executable = executable;
    this.noSandbox = noSandbox;
    this.width = width;
    this.height = height;
    this.headless = headless;
    this.allowPrivate = allowPrivate;
    this.downloadsDir = downloadsDir || join(tmpdir(), `op-downloads-${port}`);
    this.proc = null;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.sessionId = null;
    this.targetId = null;
    this.events = { console: [], failed: [], responses: [] };
  }

  static isAvailable(executable = process.env.CHROME_BIN || "google-chrome") {
    if (!executable) return false;
    const result = spawnSync(executable, ["--version"], { encoding: "utf8", timeout: 3000, windowsHide: true });
    return !result.error && result.status === 0;
  }

  static async launch(opts = {}) {
    const b = new BrowserEngine(opts);
    try {
      await b.#start();
      return b;
    } catch (error) {
      await b.close();
      throw error;
    }
  }

  async #start() {
    mkdirSync(this.downloadsDir, { recursive: true });
    const profile = join(tmpdir(), `op-chrome-${this.port}`);
    const args = [
      "--headless=new", `--remote-debugging-port=${this.port}`, `--user-data-dir=${profile}`,
      "--no-first-run", "--no-default-browser-check", "--disable-gpu",
      ...(this.noSandbox ? ["--no-sandbox"] : []),
      `--window-size=${this.width},${this.height}`, "about:blank",
    ];
    this.proc = spawn(this.executable, args, { stdio: "ignore", detached: false, windowsHide: true });
    const spawnFailure = new Promise((_, reject) => {
      this.proc.once("error", (error) => reject(new Error(`Browser executable unavailable (${this.executable}): ${error.message}. Install Chrome/Chromium or set CHROME_BIN to its executable path.`)));
    });

    const waitForEndpoint = async () => {
      let version = null;
      for (let i = 0; i < 60; i++) {
        if (this.proc.exitCode !== null) break;
        await sleep(120);
        try {
          const r = await fetch(`http://127.0.0.1:${this.port}/json/version`);
          if (r.ok) { version = await r.json(); break; }
        } catch {}
      }
      if (!version) throw new Error(`Chrome/Chromium did not expose CDP on 127.0.0.1:${this.port}. Check the browser installation and port availability.`);
      return version;
    };
    const version = await Promise.race([waitForEndpoint(), spawnFailure]);

    this.ws = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      this.ws.onopen = res;
      this.ws.onerror = () => rej(new Error("cdp socket failed"));
    });
    this.ws.onmessage = (ev) => this.#onMessage(ev.data);

    const { targetId } = await this.send("Target.createTarget", { url: "about:blank" });
    this.targetId = targetId;
    const att = await this.send("Target.attachToTarget", { targetId, flatten: true });
    this.sessionId = att.sessionId;

    await this.#cmd("Page.enable");
    await this.#cmd("Runtime.enable");
    await this.#cmd("Log.enable");
    await this.#cmd("Network.enable");
    await this.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: this.downloadsDir }).catch(() => {});
    await this.#cmd("Emulation.setDeviceMetricsOverride", { width: this.width, height: this.height, deviceScaleFactor: 1, mobile: false });
    return this;
  }

  #onMessage(raw) {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    if (msg.id && this.pending.has(msg.id)) {
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
      return;
    }
    if (msg.method === "Runtime.consoleAPICalled") {
      this.events.console.push({ type: msg.params.type, text: (msg.params.args || []).map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 500) });
    }
    if (msg.method === "Log.entryAdded") {
      this.events.console.push({ type: msg.params.entry.level, text: String(msg.params.entry.text).slice(0, 500) });
    }
    if (msg.method === "Network.loadingFailed") {
      this.events.failed.push({ error: msg.params.errorText, type: msg.params.type });
    }
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const scoped = this.sessionId && !method.startsWith("Target.") && !method.startsWith("Browser.");
      this.ws.send(JSON.stringify({ id, method, params, ...(scoped ? { sessionId: this.sessionId } : {}) }));
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); reject(new Error(`cdp timeout: ${method}`)); } }, 20000);
    });
  }

  #cmd(method, params = {}) { return this.send(method, params); }

  async setViewport({ width = 1280, height = 900, mobile = false, deviceScaleFactor = 1 } = {}) {
    this.width = Math.max(320, Math.min(3840, Number(width) || 1280));
    this.height = Math.max(480, Math.min(3000, Number(height) || 900));
    await this.#cmd("Emulation.setDeviceMetricsOverride", { width: this.width, height: this.height, deviceScaleFactor, mobile: Boolean(mobile) });
    return { width: this.width, height: this.height, mobile: Boolean(mobile) };
  }

  async goto(url, { settle = 350 } = {}) {
    const u = guardUrl(url, { allowPrivate: this.allowPrivate });
    this.events = { console: [], failed: [], responses: [] };
    await this.#cmd("Page.navigate", { url: u.href });
    await sleep(settle);
    return u.href;
  }

  async evaluate(expression) {
    const r = await this.#cmd("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text || "evaluate failed");
    return r.result?.value;
  }

  async text(selector) { return this.evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); return e ? e.textContent.trim() : null; })()`); }
  async count(selector) { return this.evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`); }
  async click(selector) {
    return this.evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return false; e.click(); return true; })()`);
  }
  async type(selector, value) {
    return this.evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return false; e.focus(); e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event('input', {bubbles:true})); e.dispatchEvent(new Event('change', {bubbles:true})); return true; })()`);
  }
  async scroll(y = 800) { await this.evaluate(`window.scrollTo(0, ${Number(y)}); true`); return y; }

  async accessibility({ interestingOnly = true } = {}) {
    const { nodes } = await this.#cmd("Accessibility.getFullAXTree");
    const out = [];
    for (const n of nodes || []) {
      const role = n.role?.value, name = n.name?.value;
      if (!role) continue;
      if (interestingOnly && !["heading", "link", "button", "textbox", "image", "checkbox", "list", "listitem", "form", "navigation", "main", "dialog"].includes(role)) continue;
      out.push({ role, name: name || "", ignored: n.ignored });
      if (out.length >= 120) break;
    }
    return out;
  }

  async screenshot(path, { fullPage = false } = {}) {
    const params = { format: "png" };
    if (fullPage) {
      const m = await this.#cmd("Page.getLayoutMetrics");
      const h = Math.min(6000, Math.ceil(m.cssContentSize.height));
      params.clip = { x: 0, y: 0, width: Math.ceil(m.cssContentSize.width), height: h, scale: 1 };
      params.captureBeyondViewport = true;
    }
    const { data } = await this.#cmd("Page.captureScreenshot", params);
    writeFileSync(path, Buffer.from(data, "base64"));
    return { path, bytes: Buffer.from(data, "base64").length };
  }

  consoleErrors() { return this.events.console.filter((e) => ["error", "warning"].includes(e.type)); }
  networkFailures() { return this.events.failed; }
  downloads() { try { return readdirSync(this.downloadsDir); } catch { return []; } }

  async newTab(url = "about:blank") {
    const u = url === "about:blank" ? null : guardUrl(url, { allowPrivate: this.allowPrivate });
    const { targetId } = await this.send("Target.createTarget", { url: u ? u.href : "about:blank" });
    const att = await this.send("Target.attachToTarget", { targetId, flatten: true });
    return { targetId, sessionId: att.sessionId };
  }

  async tabs() {
    const { targetInfos } = await this.send("Target.getTargets");
    return targetInfos.filter((t) => t.type === "page").map((t) => ({ id: t.targetId, url: t.url, title: t.title }));
  }

  async close() {
    try { this.ws?.close(); } catch {}
    try { if (this.proc && this.proc.exitCode === null && !this.proc.killed) this.proc.kill("SIGTERM"); } catch {}
    try { rmSync(join(tmpdir(), `op-chrome-${this.port}`), { recursive: true, force: true }); } catch {}
  }
}
