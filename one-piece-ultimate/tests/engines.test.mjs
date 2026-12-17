import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, existsSync, statSync, symlinkSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { TerminalEngine } from "../engines/terminal.mjs";
import { BrowserEngine } from "../engines/browser.mjs";
import { Sandbox } from "../engines/sandbox.mjs";
import { LazyBrowserEngine } from "../engines/lazy-browser.mjs";

const tmp = () => mkdtempSync(join(tmpdir(), "op-eng-"));

function serve(html, port) {
  const server = createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(html);
  });
  return new Promise((r) => server.listen(port, "127.0.0.1", () => r(server)));
}

test("terminal: state persists, exit codes are real, timeout keeps the session", async () => {
  const te = new TerminalEngine({ cwd: tmp() });
  const a = await te.run("main", "export OP_TEST=hello && cd /tmp");
  assert.equal(a.exit_code, 0);
  const b = await te.run("main", "pwd; echo $OP_TEST");
  assert.match(b.stdout, /\/tmp/);
  assert.match(b.stdout, /hello/);

  const c = await te.run("main", "false");
  assert.equal(c.exit_code, 1);
  const d = await te.run("main", "sleep 3", { timeout: 400 });
  assert.equal(d.exit_code, 124);
  assert.equal(d.timedOut, true);
  const e = await te.run("main", "echo alive");
  assert.match(e.stdout, /alive/);

  process.env.OP_PRIVATE_TEST_SECRET = "do-not-pass-to-agent-shell";
  const envCheck = await te.run("main", 'printenv OP_PRIVATE_TEST_SECRET || echo not-inherited');
  assert.match(envCheck.stdout, /not-inherited/);
  delete process.env.OP_PRIVATE_TEST_SECRET;

  const sessions = te.list();
  assert.equal(sessions.length, 1);
  assert.ok(sessions[0].commands >= 5);
  te.closeAll();
});

test("terminal: a command needing approval is refused without approval", async () => {
  const te = new TerminalEngine({ cwd: tmp(), policy: { require_approval: ["git push"] } });
  await assert.rejects(() => te.run("main", "git push origin main"), /approval/);
  const ok = new TerminalEngine({ cwd: tmp(), policy: { require_approval: ["git push"] }, approve: true });
  const r = await ok.run("main", "echo approved-path");
  assert.equal(r.exit_code, 0);
  ok.closeAll();
  te.closeAll();
});

test("sandbox: reads and writes stay inside the workspace", () => {
  const root = tmp();
  const sb = new Sandbox({ root });
  sb.write("src/a.txt", "hello");
  assert.equal(sb.read("src/a.txt").content, "hello");
  assert.throws(() => sb.read("../../etc/passwd"), /escapes/);
  assert.throws(() => sb.write("/etc/passwd", "x"), /escapes/);
  assert.ok(sb.list(".", { depth: 2 }).some((f) => f.path.includes("src/a.txt")));
  const hits = sb.search("hello");
  assert.equal(hits.length, 1);

  const outside = join(tmp(), "outside-secret.txt");
  writeFileSync(outside, "outside");
  symlinkSync(outside, join(root, "escape-link"));
  assert.throws(() => sb.read("escape-link"), /symlink/);
  assert.throws(() => sb.write("escape-link", "overwrite"), /symlink/);
  assert.equal(readFileSync(outside, "utf8"), "outside");
  assert.ok(!sb.list(".").some((f) => f.path === "escape-link"));
  assert.throws(() => sb.append("large.txt", "x".repeat(400001)), /append too large/);
});

test("browser: navigates, reads the DOM, clicks, walks the a11y tree, screenshots", { skip: !BrowserEngine.isAvailable() ? "Chrome/Chromium is not installed; set CHROME_BIN to enable the live CDP test" : false }, async () => {
  const port = 8900 + Math.floor(Math.random() * 80);
  const server = await serve(`<!doctype html><html><body>
    <h1 id="t">Ultimate</h1><p class="card">one</p><p class="card">two</p>
    <button id="b" onclick="document.getElementById('t').textContent='clicked'">go</button>
    <img src="/missing.png" alt="x">
  </body></html>`, port);

  const b = await BrowserEngine.launch({ allowPrivate: true });
  try {
    await b.goto(`http://127.0.0.1:${port}/`);
    assert.equal(await b.text("#t"), "Ultimate");
    assert.equal(await b.count(".card"), 2);
    assert.equal(await b.click("#b"), true);
    assert.equal(await b.text("#t"), "clicked");
    const ax = await b.accessibility();
    assert.ok(ax.some((n) => n.role === "heading"), "accessibility tree should expose a heading");
    const png = join(tmp(), "shot.png");
    await b.screenshot(png, { fullPage: true });
    assert.ok(existsSync(png) && statSync(png).size > 1000);
    const tabs = await b.tabs();
    assert.ok(tabs.length >= 1);
    await assert.rejects(() => b.goto("http://127.0.0.1:1/"), /blocked|not allowed/);
  } finally {
    await b.close();
    server.close();
  }
});


test("browser: missing executable fails cleanly with setup guidance", async () => {
  await assert.rejects(
    () => BrowserEngine.launch({ executable: "one-piece-browser-binary-that-does-not-exist" }),
    /Browser executable unavailable.*Install Chrome\/Chromium or set CHROME_BIN/
  );
});


test("browser: lazy adapter does not require Chrome for non-browser work", async () => {
  const b = new LazyBrowserEngine({ executable: "one-piece-browser-binary-that-does-not-exist" });
  assert.equal(b.started, false);
  await assert.rejects(() => b.goto("https://example.com"), /Browser executable unavailable/);
  assert.equal(b.started, false);
  await b.close();
});
