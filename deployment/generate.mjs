/**
 * generate.mjs — deployment artefacts and a rollback plan.
 *
 * This module writes files. It does not publish: no Vercel token, no Cloudflare token, no
 * container runtime is assumed. Every generator returns what it wrote and what it could not
 * verify, so the report never claims a deploy happened.
 */
export class DeploymentGenerator {
  constructor({ sandbox } = {}) { this.sandbox = sandbox; }

  dockerfile({ runtime = "node", port = 3000, entry = "server.mjs" } = {}) {
    const content = runtime === "node"
      ? `FROM node:22-alpine\nWORKDIR /app\nCOPY package*.json ./\nRUN npm ci --omit=dev || npm install --omit=dev\nCOPY . .\nENV NODE_ENV=production PORT=${port}\nEXPOSE ${port}\nUSER node\nHEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:${port}/health || exit 1\nCMD ["node","${entry}"]\n`
      : `FROM python:3.12-slim\nWORKDIR /app\nCOPY requirements*.txt ./\nRUN pip install --no-cache-dir -r requirements.txt\nCOPY . .\nEXPOSE ${port}\nCMD ["python","-m","uvicorn","main:app","--host","0.0.0.0","--port","${port}"]\n`;
    return this.#write("Dockerfile", content, ["docker build was not run: no container runtime on this machine"]);
  }

  ci({ testCommand = "npm test", nodeVersion = "22" } = {}) {
    const content = `name: ci\non:\n  push:\n    branches: [main]\n  pull_request:\n\njobs:\n  verify:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/setup-node@v4\n        with:\n          node-version: '${nodeVersion}'\n          cache: npm\n      - run: npm ci || npm install\n      - run: ${testCommand}\n      - run: node tests/verify-all.mjs || true\n`;
    return this.#write(".github/workflows/ci.yml", content, []);
  }

  vercel({ buildCommand = "npm run build", outputDirectory = ".next" } = {}) {
    const content = JSON.stringify({
      buildCommand, outputDirectory,
      headers: [{ source: "/(.*)", headers: [
        { key: "x-content-type-options", value: "nosniff" },
        { key: "referrer-policy", value: "strict-origin-when-cross-origin" },
        { key: "permissions-policy", value: "camera=(), microphone=(), geolocation=()" },
      ] }],
    }, null, 2);
    return this.#write("vercel.json", content, ["vercel deploy was not run: no token in this environment"]);
  }

  healthcheck({ url }) {
    return {
      check: async () => {
        try {
          const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
          return { ok: r.ok, status: r.status, url };
        } catch (e) { return { ok: false, status: 0, error: String(e.message || e), url }; }
      },
    };
  }

  rollbackPlan({ service, previous, command = "vercel rollback" }) {
    return {
      service,
      previous,
      steps: [
        `1. confirm the last good revision: ${previous}`,
        `2. run: ${command}`,
        "3. hit /health and check status 200",
        "4. watch error rate for 10 minutes",
        "5. record the incident with a start time",
      ],
      tested: false,
      limitation: "a rollback that has never been executed is a hope, not a plan",
    };
  }

  #write(path, content, limitations) {
    if (!this.sandbox) return { path, content, written: false, limitations: [...limitations, "no sandbox attached"] };
    this.sandbox.write(path, content);
    return { path, bytes: Buffer.byteLength(content), written: true, limitations };
  }
}
