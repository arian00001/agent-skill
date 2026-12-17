/**
 * runner.mjs — test execution that reports what actually happened.
 *
 * Supported here: the project's own test command, a Node test-file runner, an HTTP API probe,
 * and end-to-end checks through our own browser engine. Playwright and Lighthouse are not
 * installed in this runtime, and the report says so instead of pretending.
 */
import { execFile } from "node:child_process";

const run = (cmd, args, opts = {}) => new Promise((resolve) => {
  const t0 = Date.now();
  execFile(cmd, args, { timeout: opts.timeout ?? 120000, maxBuffer: 8 * 1024 * 1024, env: cleanEnv(), ...opts }, (err, stdout, stderr) => {
    resolve({
      ok: !err, exit_code: err ? (typeof err.code === "number" ? err.code : 1) : 0,
      stdout: String(stdout || "").slice(-6000), stderr: String(stderr || "").slice(-4000),
      ms: Date.now() - t0, command: [cmd, ...args].join(" "),
    });
  });
});

function cleanEnv() {
  const e = { ...process.env };
  delete e.NODE_TEST_CONTEXT;
  return e;
}

export class TestRunner {
  constructor({ cwd = process.cwd(), browser } = {}) { this.cwd = cwd; this.browser = browser; }

  unit() { return run("node", ["--test", "--test-force-exit"], { cwd: this.cwd }); }

  async project() {
    const { existsSync, readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const pkgFile = join(this.cwd, "package.json");
    if (existsSync(pkgFile)) {
      let pkg = {}; try { pkg = JSON.parse(readFileSync(pkgFile, "utf8")); } catch (e) { return { ok: false, exit_code: 1, command: "read package.json", stderr: String(e.message), gates: [] }; }
      const scripts = pkg.scripts || {};
      const gates = ["test", "lint", "typecheck", "build"].filter((name) => scripts[name]);
      if (!gates.length) return { ok: false, exit_code: 2, command: "project gates", reason: "package.json has no test, lint, typecheck or build scripts", gates: [] };
      const results = [];
      for (const name of gates) {
        const r = await run("npm", ["run", name], { cwd: this.cwd, timeout: 180000 });
        results.push({ gate: name, ...r });
        if (!r.ok) break;
      }
      return { ok: results.length === gates.length && results.every((x) => x.ok), exit_code: results.at(-1)?.exit_code ?? 1, command: gates.map((x) => `npm run ${x}`).join(" && "), gates: results, stdout: results.map((x) => x.stdout).join("\n").slice(-6000), stderr: results.map((x) => x.stderr).join("\n").slice(-4000) };
    }
    if (existsSync(join(this.cwd, "pubspec.yaml"))) return run("flutter", ["test"], { cwd: this.cwd, timeout: 180000 });
    if (existsSync(join(this.cwd, "Cargo.toml"))) return run("cargo", ["test"], { cwd: this.cwd, timeout: 180000 });
    if (existsSync(join(this.cwd, "src-tauri", "Cargo.toml"))) return run("cargo", ["test", "--manifest-path", "src-tauri/Cargo.toml"], { cwd: this.cwd, timeout: 180000 });
    if (existsSync(join(this.cwd, "gradlew"))) return run("./gradlew", ["test"], { cwd: this.cwd, timeout: 240000 });
    return { ok: false, exit_code: 2, command: "project gates", reason: "No supported project manifest or test/build command was found." };
  }
  command(cmd) { const [c, ...a] = cmd.split(" "); return run(c, a, { cwd: this.cwd }); }

  async api({ url, method = "GET", expect = [200], headers = {}, body } = {}) {
    const t0 = Date.now();
    try {
      const r = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(10000) });
      const text = (await r.text()).slice(0, 2000);
      return { ok: expect.includes(r.status), status: r.status, ms: Date.now() - t0, text, url };
    } catch (e) { return { ok: false, status: 0, error: String(e.message || e), ms: Date.now() - t0, url }; }
  }

  /** end-to-end through our own CDP browser: navigate, read, click, screenshot, collect errors */
  async e2e({ url, checks = [], screenshotPath } = {}) {
    if (!this.browser) return { ok: false, error: "no browser engine attached" };
    const results = [];
    try {
      await this.browser.goto(url);
      for (const c of checks) {
        if (c.selector) {
          const text = await this.browser.text(c.selector);
          const count = await this.browser.count(c.selector);
          results.push({ check: c.name || c.selector, ok: c.min ? count >= c.min : text != null, count, text: text?.slice(0, 120) });
        }
        if (c.click) {
          const clicked = await this.browser.click(c.click);
          results.push({ check: `click ${c.click}`, ok: Boolean(clicked) });
        }
      }
      if (screenshotPath) await this.browser.screenshot(screenshotPath, { fullPage: true });
      const errors = this.browser.consoleErrors();
      const failed = this.browser.networkFailures();
      return {
        ok: results.every((r) => r.ok) && errors.length === 0 && failed.length === 0,
        results, console_errors: errors, network_failures: failed, screenshot: screenshotPath || null,
      };
    } catch (e) { return { ok: false, error: String(e.message || e), results }; }
  }

  async responsiveAudit(url, { screenshotDir = null } = {}) {
    if (!this.browser) return { ok: false, available: false, reason: "no browser engine attached" };
    const checks = [];
    for (const viewport of [{ name: "mobile", width: 390, height: 844, mobile: true }, { name: "tablet", width: 768, height: 1024, mobile: false }, { name: "desktop", width: 1440, height: 900, mobile: false }]) {
      try {
        await this.browser.setViewport(viewport);
        await this.browser.goto(url);
        const metrics = await this.browser.evaluate(`({width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,bodyWidth:document.body.scrollWidth,height:document.documentElement.scrollHeight})`);
        const overflow = metrics.scrollWidth > metrics.width + 2 || metrics.bodyWidth > metrics.width + 2;
        let screenshot = null;
        if (screenshotDir) {
          const { mkdirSync } = await import("node:fs");
          const { join } = await import("node:path");
          mkdirSync(screenshotDir, { recursive: true });
          screenshot = join(screenshotDir, `${viewport.name}.png`);
          await this.browser.screenshot(screenshot, { fullPage: true });
        }
        checks.push({ viewport: viewport.name, ...metrics, horizontal_overflow: overflow, screenshot, ok: !overflow });
      } catch (e) { checks.push({ viewport: viewport.name, ok: false, error: String(e.message || e) }); }
    }
    await this.browser.setViewport({ width: 1280, height: 900, mobile: false });
    return { available: true, ok: checks.every((x) => x.ok), checks };
  }

  accessibility() { return { available: false, reason: "axe-core / Lighthouse are not installed in this runtime; browser_accessibility covers roles and names only" }; }
  lighthouse() { return { available: false, reason: "Lighthouse is not installed in this runtime" }; }
}
