/**
 * tools.mjs — the only surface an agent can touch.
 *
 * Every tool is a thin, policy-checked wrapper over an engine. A role receives only the tools
 * named in its contract, so a reviewer cannot write a file and a researcher cannot run a
 * destructive command.
 */
export function buildTools({ sandbox, terminal, browser, memory, skills }) {
  const t = [];
  const add = (name, description, parameters, handler) => t.push({ name, description, parameters, handler });

  add("fs_read", "Read a file inside the workspace.", { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
    ({ path }) => sandbox.read(path));

  add("fs_write", "Write a file inside the workspace. Creates directories.", { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] },
    ({ path, content }) => sandbox.write(path, content));

  add("fs_list", "List files in the workspace.", { type: "object", properties: { dir: { type: "string" }, depth: { type: "number" } } },
    ({ dir = ".", depth = 2 }) => ({ entries: sandbox.list(dir, { depth }) }));

  add("search_code", "Regex search across workspace source files.", { type: "object", properties: { pattern: { type: "string" }, dir: { type: "string" } }, required: ["pattern"] },
    ({ pattern, dir = "." }) => ({ hits: sandbox.search(pattern, { dir }) }));

  add("terminal_run", "Run a shell command in a persistent session; returns stdout, stderr and the real exit code.", {
    type: "object", properties: { command: { type: "string" }, session: { type: "string" }, timeout: { type: "number" } }, required: ["command"],
  }, async ({ command, session = "main", timeout = 60000 }) => {
    const r = await terminal.run(session, command, { timeout });
    return { stdout: r.stdout, stderr: r.stderr, exit_code: r.exit_code, timedOut: r.timedOut };
  });

  add("terminal_sessions", "List open terminal sessions with their working directory.", { type: "object", properties: {} },
    () => ({ sessions: terminal.list() }));

  add("browser_set_viewport", "Set browser viewport for mobile or desktop responsive inspection.", { type: "object", properties: { width: { type: "number" }, height: { type: "number" }, mobile: { type: "boolean" } }, required: ["width", "height"] },
    async ({ width, height, mobile = false }) => browser.setViewport({ width, height, mobile }));

  add("browser_layout_metrics", "Read safe responsive layout metrics for the current page.", { type: "object", properties: {} },
    async () => browser.evaluate(`({viewportWidth:document.documentElement.clientWidth,documentWidth:document.documentElement.scrollWidth,bodyWidth:document.body.scrollWidth,viewportHeight:document.documentElement.clientHeight,documentHeight:document.documentElement.scrollHeight,horizontalOverflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2||document.body.scrollWidth>document.documentElement.clientWidth+2})`));

  add("browser_navigate", "Open a URL in the browser and return the final URL.", { type: "object", properties: { url: { type: "string" } }, required: ["url"] },
    async ({ url }) => ({ url: await browser.goto(url) }));

  add("browser_text", "Read the text of a selector on the current page.", { type: "object", properties: { selector: { type: "string" } }, required: ["selector"] },
    async ({ selector }) => ({ text: await browser.text(selector), count: await browser.count(selector) }));

  add("browser_click", "Click the first element matching a selector.", { type: "object", properties: { selector: { type: "string" } }, required: ["selector"] },
    async ({ selector }) => ({ clicked: await browser.click(selector) }));

  add("browser_accessibility", "Return the accessibility tree of the current page.", { type: "object", properties: {} },
    async () => ({ nodes: await browser.accessibility() }));

  add("browser_screenshot", "Capture a PNG of the current page.", { type: "object", properties: { path: { type: "string" }, full_page: { type: "boolean" } }, required: ["path"] },
    async ({ path, full_page = false }) => browser.screenshot(path, { fullPage: full_page }));

  add("memory_save", "Store a durable project fact.", { type: "object", properties: { text: { type: "string" }, category: { type: "string" }, tags: { type: "array", items: { type: "string" } } }, required: ["text"] },
    ({ text, category = "general", tags = [] }) => memory.save({ text, category, tags }));

  add("memory_search", "Search project memory.", { type: "object", properties: { query: { type: "string" }, limit: { type: "number" } }, required: ["query"] },
    ({ query, limit = 5 }) => ({ results: memory.search(query, { limit }) }));

  add("skill_run", "Run a registered skill by id with JSON input.", { type: "object", properties: { id: { type: "string" }, input: { type: "object" } }, required: ["id"] },
    async ({ id, input = {} }) => skills.run(id, input));

  add("skill_list", "List registered skills and their capabilities.", { type: "object", properties: {} },
    () => ({ skills: skills.list().map((s) => ({ id: s.id, name: s.name, version: s.version, capabilities: s.capabilities })) }));

  return {
    all: t,
    forRole(allowed = []) { return t.filter((x) => allowed.includes(x.name)); },
    get(name) { return t.find((x) => x.name === name); },
    names: t.map((x) => x.name),
  };
}
