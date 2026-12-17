/**
 * runner.mjs — test execution that reports what actually happened.
 *
 * Supported here: the project's own test command, a Node test-file runner, an HTTP API probe,
 * and end-to-end checks through our own browser engine. Playwright and Lighthouse are not
 * installed in this runtime, and the report says so instead of pretending.
 */
import { execFile } from "node:child_process";
import { analyzeProject } from "../project/intelligence.mjs";

const run = (cmd, args, opts = {}) => new Promise((resolve) => {
  const t0 = Date.now();
  const windowsScript = process.platform === "win32" && (cmd.endsWith(".cmd") || cmd.endsWith(".bat") || ["npm", "pnpm", "yarn", "bun", "tsc"].includes(cmd));
  const actualCmd = windowsScript ? "cmd.exe" : cmd;
  const actualArgs = windowsScript ? ["/d", "/s", "/c", [cmd, ...args].map((part) => `"${String(part).replaceAll('"', '""')}"`).join(" ")] : args;
  execFile(actualCmd, actualArgs, { timeout: opts.timeout ?? 120000, maxBuffer: 8 * 1024 * 1024, env: cleanEnv(), ...opts }, (err, stdout, stderr) => {
    resolve({
      ok: !err, exit_code: err ? (typeof err.code === "number" ? err.code : 1) : 0,
      stdout: String(stdout || "").slice(-6000), stderr: String(stderr || (err ? err.message : "")).slice(-4000),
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
    const { existsSync, readFileSync, readdirSync } = await import("node:fs");
    const { join } = await import("node:path");
    const pkgFile = join(this.cwd, "package.json");
    const analysis = analyzeProject("", this.cwd);
    const jobs = [];
    const pythonCandidates = process.platform === "win32" ? [".venv/Scripts/python.exe", "venv/Scripts/python.exe"] : [".venv/bin/python", "venv/bin/python", "env/bin/python"];
    const pythonCmd = pythonCandidates.find((candidate) => existsSync(join(this.cwd, candidate))) || (process.platform === "win32" ? "py" : "python");
    const pythonPrefix = pythonCmd === "py" ? ["-3"] : [];
    const ignoredDirs = new Set([".git", "node_modules", "vendor", "target", "build", "dist", ".venv", "venv", "coverage", ".next", "examples"]);
    const files = [];
    const walk = (dir, depth = 0) => {
      if (depth > 5) return;
      let entries = []; try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const entry of entries) {
        if (ignoredDirs.has(entry.name)) continue;
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path, depth + 1);
        else files.push(path);
      }
    };
    walk(this.cwd);
    if (existsSync(pkgFile)) {
      let pkg = {}; try { pkg = JSON.parse(readFileSync(pkgFile, "utf8")); } catch (e) { return { ok: false, exit_code: 1, command: "read package.json", stderr: String(e.message), gates: [] }; }
      const scripts = pkg.scripts || {};
      const lock = ["pnpm-lock.yaml", "yarn.lock", "bun.lockb", "bun.lock"].find((name) => existsSync(join(this.cwd, name)));
      const declaredManager = String(pkg.packageManager || "").split("@")[0];
      const manager = ["npm", "pnpm", "yarn", "bun"].includes(declaredManager) ? declaredManager : lock?.startsWith("pnpm") ? "pnpm" : lock?.startsWith("yarn") ? "yarn" : lock?.startsWith("bun") ? "bun" : "npm";
      for (const name of ["test", "lint", "typecheck", "build"]) if (scripts[name]) jobs.push({ gate: name, cmd: manager, args: manager === "yarn" ? [name] : ["run", name], timeout: 180000 });
    }
    if (existsSync(join(this.cwd, "tsconfig.json")) && !jobs.some((job) => job.gate === "typecheck")) jobs.push({ gate: "TypeScript typecheck", cmd: process.platform === "win32" ? "tsc.cmd" : "tsc", args: ["--noEmit", "-p", "tsconfig.json"], timeout: 180000 });
    if (existsSync(join(this.cwd, "pubspec.yaml"))) jobs.push({ gate: "flutter test", cmd: "flutter", args: ["test"], timeout: 240000 });
    if (existsSync(join(this.cwd, "Cargo.toml"))) jobs.push({ gate: "cargo test", cmd: "cargo", args: ["test"], timeout: 240000 });
    if (existsSync(join(this.cwd, "src-tauri", "Cargo.toml"))) jobs.push({ gate: "tauri cargo test", cmd: "cargo", args: ["test", "--manifest-path", "src-tauri/Cargo.toml"], timeout: 240000 });
    if (existsSync(join(this.cwd, "gradlew"))) jobs.push({ gate: "Gradle tests", cmd: process.platform === "win32" ? "gradlew.bat" : "./gradlew", args: ["test"], timeout: 300000 });
    else if (existsSync(join(this.cwd, "build.gradle")) || existsSync(join(this.cwd, "build.gradle.kts"))) jobs.push({ gate: "Gradle tests", cmd: "gradle", args: ["test"], timeout: 300000 });
    if (existsSync(join(this.cwd, "mvnw"))) jobs.push({ gate: "Maven tests", cmd: process.platform === "win32" ? "mvnw.cmd" : "./mvnw", args: ["test"], timeout: 300000 });
    else if (existsSync(join(this.cwd, "pom.xml"))) jobs.push({ gate: "Maven tests", cmd: "mvn", args: ["test"], timeout: 300000 });
    if (["pyproject.toml", "pytest.ini", "setup.py", "requirements.txt"].some((name) => existsSync(join(this.cwd, name)))) {
      const pythonConfig = ["pyproject.toml", "requirements.txt"].filter((name) => existsSync(join(this.cwd, name))).map((name) => readFileSync(join(this.cwd, name), "utf8")).join("\n");
      const pytestConfigured = existsSync(join(this.cwd, "pytest.ini")) || /pytest/i.test(pythonConfig);
      jobs.push({ gate: pytestConfigured ? "Python pytest" : "Python unittest", cmd: pythonCmd, args: [...pythonPrefix, "-m", pytestConfigured ? "pytest" : "unittest", ...(pytestConfigured ? ["-q"] : ["discover"])], timeout: 240000 });
    }
    const unsupported = [];
    const projectSources = files.filter((file) => !/(^|[\\/])(fixtures?|examples?|node_modules|vendor|target|build|dist)([\\/]|$)/i.test(file));
    const jsSources = projectSources.filter((file) => /\.(?:js|mjs|cjs|jsx)$/.test(file));
    const tsSources = projectSources.some((file) => /\.tsx?$/.test(file));
    const hasDeclaredJsChecks = jobs.some((job) => ["test", "lint", "typecheck", "build"].includes(job.gate));
    if (jsSources.length && !hasDeclaredJsChecks) for (const file of jsSources) jobs.push({ gate: `JavaScript syntax: ${file.slice(this.cwd.length + 1)}`, cmd: process.execPath, args: ["--check", file], timeout: 30000 });
    const pythonSources = projectSources.filter((file) => /\.py$/.test(file));
    const hasPythonTests = jobs.some((job) => /Python (pytest|unittest)/.test(job.gate));
    if (pythonSources.length && !hasPythonTests) {
      const parser = "import ast,pathlib,sys; [ast.parse(pathlib.Path(p).read_text(encoding='utf-8'), filename=p) for p in sys.argv[1:]]";
      jobs.push({ gate: "Python syntax", cmd: pythonCmd, args: [...pythonPrefix, "-c", parser, ...pythonSources], timeout: 60000 });
    }
    if (tsSources && !existsSync(join(this.cwd, "tsconfig.json")) && !jobs.some((job) => job.gate === "typecheck")) unsupported.push({ language: "typescript", available: false, reason: "TypeScript sources were found without tsconfig.json, and no project typecheck script was declared." });
    const shellFiles = files.filter((file) => /\.(?:sh|bash)$/.test(file));
    for (const file of shellFiles) jobs.push({ gate: `Bash syntax: ${file.slice(this.cwd.length + 1)}`, cmd: "bash", args: ["-n", file], timeout: 30000 });
    const batchFiles = files.filter((file) => /\.(?:bat|cmd)$/i.test(file)).map((file) => file.slice(this.cwd.length + 1));
    if (batchFiles.length) unsupported.push({ language: "batch", available: false, files: batchFiles, reason: process.platform === "win32" ? "Batch files are detected but are not auto-executed; invoke a reviewed project-defined command on Windows." : "Windows cmd.exe is unavailable on this host; no batch file was executed." });
    if (projectSources.some((file) => /\.java$/.test(file)) && !["pom.xml", "build.gradle", "build.gradle.kts", "mvnw", "gradlew"].some((name) => existsSync(join(this.cwd, name)))) unsupported.push({ language: "java", available: false, reason: "Java sources were found without a Maven or Gradle build definition; no ad hoc javac build was attempted." });
    if (!jobs.length) return { ok: false, exit_code: 2, command: "project gates", reason: "No supported project manifest or declared test/build command was found.", gates: [], unsupported, detected_languages: analysis.detected_languages };
    const results = [];
    for (const job of jobs) {
      const r = await run(job.cmd, job.args, { cwd: this.cwd, timeout: job.timeout });
      results.push({ gate: job.gate, ...r });
      if (!r.ok) break;
    }
    const ok = results.length === jobs.length && results.every((x) => x.ok);
    return { ok, exit_code: results.at(-1)?.exit_code ?? 1, command: jobs.map((x) => [x.cmd, ...x.args].join(" ")).join(" && "), gates: results, detected_gates: jobs.map((x) => x.gate), detected_languages: analysis.detected_languages, unsupported, stdout: results.map((x) => x.stdout).join("\n").slice(-6000), stderr: results.map((x) => x.stderr).join("\n").slice(-4000) };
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
