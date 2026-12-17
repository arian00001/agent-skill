/**
 * offline.mjs — NOT a language model. A deterministic planner that lets the system run with no
 * credentials at all: it classifies a request by keyword and returns a structured plan or a
 * structured result. It exists so the orchestration, tooling and verification paths can be
 * exercised and tested end to end without a model, and it says so in its own capabilities.
 */
export const id = "offline";
export const capabilities = { streaming: false, tools: false, json: true, vision: false, deterministic: true, is_model: false };

const KEYWORDS = {
  code: ["build", "implement", "create", "component", "api", "function", "page", "feature", "refactor"],
  app: ["app", "apps", "application", "applications", "mobile app", "android app", "ios app", "desktop app", "flutter", "expo", "react native"],
  test: ["test", "qa", "verify", "coverage", "regression"],
  security: ["security", "vulnerab", "audit", "cve", "xss", "csrf", "injection"],
  review: ["review", "critique", "improve", "quality"],
  docs: ["document", "readme", "explain", "guide"],
  deploy: ["deploy", "release", "ship", "ci", "pipeline"],
  design: ["design", "ui", "ux", "layout", "style", "motion", "website", "landing page", "portfolio", "web design", "webpage", "homepage"],
  data: ["database", "schema", "migration", "query", "sql", "index"],
};

export function classify(text = "") {
  const t = String(text).toLowerCase();
  const hits = [];
  for (const [kind, words] of Object.entries(KEYWORDS)) {
    if (words.some((w) => w.length <= 3 ? new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(t) : t.includes(w))) hits.push(kind);
  }
  return hits.length ? hits : ["code"];
}

export function create() {
  async function chat({ messages = [] } = {}) {
    const raw = [...messages].reverse().find((m) => m.role === "user")?.content || "";
    const requestMatch = raw.match(/(?:^|\n)Request:\s*([\s\S]*?)(?:\n\nProject selection:|\n\nProject memory:|$)/);
    const last = requestMatch?.[1]?.trim() || raw;
    const wantsPlan = /plan|decompose|break down/i.test(raw);
    if (wantsPlan) {
      const kinds = classify(last);
      const websiteIntent = /\b(website|web site|webpage|landing page|portfolio|homepage|web app|site)\b/i.test(last);
      const appIntent = /\b(android|ios|mobile app|desktop app|flutter|expo|react native|apps?|applications?)\b/i.test(last) && !websiteIntent;
      const tasks = websiteIntent ? [
        { id: "inspect", role: "researcher", prompt: `Inspect the workspace, brand, audience, assets and framework before designing: ${last.slice(0, 160)}`, depends_on: [] },
        { id: "art-direction", role: "designer", prompt: `Create a distinctive award-level art direction, design tokens and layout system for: ${last.slice(0, 180)}. Avoid generic AI templates.`, depends_on: ["inspect"] },
        { id: "implementation", role: "frontend", prompt: `Implement the website using the design tokens and art direction created by the designer: ${last.slice(0, 180)}. Make it visually distinctive and responsive.`, depends_on: ["art-direction"] },
        { id: "visual-qa", role: "tester", prompt: "Run checks and inspect mobile/desktop screenshots if browser tools are available. Report skipped visual checks honestly.", depends_on: ["implementation"] },
        { id: "review", role: "reviewer", prompt: "Review visual consistency, accessibility, responsiveness, performance and code quality. Report evidence and remaining issues.", depends_on: ["implementation"] },
      ] : appIntent ? [
        { id: "inspect", role: "researcher", prompt: `Inspect existing project, platform requirements and framework for: ${last.slice(0, 160)}`, depends_on: [] },
        { id: "app-build", role: "app_developer", prompt: `Build a real app for the requested target platforms. Use the app-development skill and preserve existing framework: ${last.slice(0, 180)}`, depends_on: ["inspect"] },
        { id: "app-test", role: "tester", prompt: "Run app tests and platform build checks; report unavailable SDKs honestly.", depends_on: ["app-build"] },
        { id: "app-review", role: "reviewer", prompt: "Review app UX, platform behavior, accessibility, performance and security.", depends_on: ["app-build"] },
      ] : [
        { id: "inspect", role: "researcher", prompt: `Inspect the workspace for what "${last.slice(0, 120)}" needs.`, depends_on: [] },
        { id: "implement", role: kinds.includes("design") ? "designer" : "coder", prompt: `Implement: ${last.slice(0, 200)}`, depends_on: ["inspect"] },
        { id: "verify", role: "tester", prompt: "Run the test suite and report the real result.", depends_on: ["implement"] },
        { id: "review", role: "reviewer", prompt: "Review the change for correctness and risk.", depends_on: ["implement"] },
      ];
      return {
        text: JSON.stringify({ goal: last.slice(0, 200), tasks, risks: ["offline planner: no model was called"], acceptance: ["tests pass", "no regression"] }),
        toolCalls: [], usage: { in: 0, out: 0 }, finishReason: "stop", model: "offline", provider: "offline",
      };
    }
    return {
      text: JSON.stringify({ ok: true, note: "offline deterministic provider produced no prose", kinds: classify(last) }),
      toolCalls: [], usage: { in: 0, out: 0 }, finishReason: "stop", model: "offline", provider: "offline",
    };
  }
  async function detect() { return { available: true, capabilities, note: "deterministic, not a model" }; }
  return { id, model: "offline", capabilities, chat, detect, configured: true };
}
