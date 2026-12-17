# ONE PIECE ULTIMATE v2.8.0

A modular AI engineering runtime with award-level web design intelligence, platform-aware web/mobile/desktop app development, bounded self-repair, real provider adapters, bounded multi-agent orchestration,
a persistent developer terminal, an optional Chrome DevTools Protocol browser, a workspace file jail,
project memory, a validated skill registry, connector adapters, local Git helpers, deployment artefact
generation, tests, traces and a static dashboard.

The project is designed to fail honestly: missing credentials, browser runtimes, OAuth flows and cloud
publishing are reported as unavailable instead of being simulated.

## Requirements

- Node.js 22 or newer
- Bash (Linux, macOS or Termux)
- Chrome/Chromium only for browser automation; normal planning, coding and terminal tasks do not need it
- An API key for a real LLM provider, unless you are only checking the offline planning/runtime paths

There are no npm runtime dependencies.

## Quick start

```bash
unzip one-piece-ultimate-v2.5.0.zip
cd one-piece-ultimate
npm test
npm run verify
node cli.mjs doctor
node cli.mjs providers
node cli.mjs plan "Build a responsive portfolio website"
```

### Connect a model provider

Choose one provider and set its key in your shell. Example for OpenAI:

```bash
export OPENAI_API_KEY="your-key"
node cli.mjs doctor
node cli.mjs run "Build a responsive portfolio website with a contact form"
```

Other supported environment variables are `ANTHROPIC_API_KEY` and `GEMINI_API_KEY`. Ollama can be
used locally when its service is running. Provider order and model names are configured in
`config/default.json`. Never commit API keys or put them in project files.

### Termux (Android)

```bash
pkg update
pkg install nodejs-lts bash git unzip
unzip one-piece-ultimate-v2.5.0.zip
cd one-piece-ultimate
npm test
```

Set `OP_SHELL` if Bash is installed at a non-default path, or change `terminal.shell` in the config.
The browser engine is optional and generally requires a desktop Chrome/Chromium installation; its
absence does not block ordinary tasks.

## Main commands

| Command | Purpose |
|---|---|
| `node cli.mjs doctor` | Check Node, shell, browser availability, skills and providers |
| `node cli.mjs verify` | Run detected project tests, type checks and safe source syntax checks in `workspace/` |
| `npm run verify:project -- path/to/project` | Verify a project subdirectory inside `workspace/` |
| `node cli.mjs providers` | Show provider adapters and capabilities |
| `node cli.mjs agents` | List specialist agent contracts |
| `node cli.mjs skills` | Discover and validate skills |
| `node cli.mjs connectors` | Show connector configuration status |
| `node cli.mjs plan "..."` | Plan without executing tasks |
| `node cli.mjs run "..."` | Execute the bounded agent workflow |
| `node cli.mjs memory "..."` | Search project memory |
| `node cli.mjs dashboard` | Generate `dashboard/index.html` |
| `node cli.mjs trace` | Inspect recent traces |
| `node cli.mjs publish --github --approve` | Push current branch to origin after explicit approval |
| `node cli.mjs publish --vercel --approve` | Deploy linked Vercel project to production after explicit approval |
| `npm test` | Run automated tests |
| `npm run verify` | Run the verification suite |

Pass `--approve` only after reviewing the requested external action. GitHub push and Vercel production deploy are separate, explicit publish actions; neither runs during ordinary task execution.

## Capability boundaries

| Area | Current implementation |
|---|---|
| Providers | OpenAI-compatible, Anthropic, Gemini and Ollama adapters; offline planner is deterministic and is not an LLM. |
| Orchestration | Five phases, validated task DAG, bounded concurrency, retries, timeouts and role contracts. |
| Agents | Specialist roles including cross-platform app developer, with tool allowlists and acceptance checks. |
| Terminal | Persistent Bash sessions, real exit codes, timeouts and approval policy. Only a small allowlist of host environment variables is inherited; this is not an OS sandbox. |
| Browser | Lazy-started CDP Chrome/Chromium. It starts only when a browser tool is called. Requires a local browser executable. |
| Workspace | Path jail, size limits and symlink rejection for agent file operations. This is not a complete OS-level isolation boundary. |
| Memory | Append-only JSONL, deduplication, versions, audited deletion and TF-IDF search (not vector embeddings). |
| Skills | Manifest validation, dependency resolution, cycle detection and execution. |
| Connectors | Configurable auth adapters and connection tests. OAuth is not implemented and is reported honestly. |
| Git | Local repository operations plus explicit-approval Git push. GitHub API issue/PR/release management still needs an API integration. |
| Deployment | Generates artefacts; Vercel CLI production deployment is available only after explicit approval and requires an authenticated, linked project. Other cloud providers are not wired for live publishing. |
| Testing | Unit, API and browser-based test helpers. Live browser E2E requires Chrome/Chromium. |
| Observability | JSONL traces, audit events, basic metrics and a generated static dashboard. |

## Framework and app selection

The project analyzer preserves an existing framework and honors an explicit user choice. For new web projects it selects Next.js when server rendering, SEO or full-stack routing is central; otherwise it selects React + Vite for focused client-side apps. New mobile app requests default to Expo + React Native; desktop app requests default to Tauri. Flutter, Electron and other explicit stacks are respected when requested. The agent must create an actual platform project and report SDK/build limitations instead of calling a responsive website a native app.

### Java and other language projects

The runtime remains JavaScript, while project work can use the repository's actual toolchain: Java (Maven/Gradle), Python, JavaScript, TypeScript, shell and Windows batch. Project analysis detects common manifests and returns language-specific verification guidance. `node cli.mjs verify` runs declared package scripts and recognized Maven, Gradle and Python test gates, TypeScript `tsc --noEmit`, plus safe JavaScript/Python/Bash syntax checks, alongside existing Flutter and Rust support. Native shell and batch launchers are in `tools/verify.sh` and `tools/verify.bat`. Batch files are reported for manual review and are never auto-executed. The [polyglot starter](examples/polyglot-starter) is a real small app with a TypeScript UI, JavaScript gateway, Java/Python workers, and Unix/Windows launchers. Toolchains are not bundled: unavailable compilers or operating systems are reported as unverified. See [Multi-language workflow](docs/MULTI-LANGUAGE.md) for conventions and reporting details.

## Self-test and bounded repair

After implementation, the verifier runs project scripts found in `package.json` (`test`, `lint`, `typecheck`, `build`) or supported Flutter/Rust test commands. If verification fails, a debugger agent may attempt up to two repair cycles (configurable with `limits.max_repair_cycles`) and the verifier runs again. This is bounded repair, not a guarantee that every defect can be fixed. Web QA agents can inspect 390px, 768px and 1440px layouts with browser viewport and overflow tools; live visual checks require Chrome/Chromium.

## Approval-gated publishing

A completed run reports GitHub and Vercel readiness. Publishing is never automatic during a build. After reviewing changes, run `node cli.mjs publish --github --approve` to stage and commit reviewed changes (after a common credential-pattern scan), then push the current branch to `origin`, or `node cli.mjs publish --vercel --approve` to deploy a linked Vercel project. The Git remote, Git credentials, Vercel CLI and Vercel authentication/link must already be configured. A push/deploy can fail and the command reports the real result.

## Award-level website creation

The bundled `award-web-design` skill creates a project-specific art direction, alternatives, reference research list and visual quality gates. For website requests, the designer and frontend agents receive explicit guidance to avoid repetitive AI-template output. The system does not force green palettes, glassmorphism, dark mode, a particular font or 3D. It selects a direction from the project context and expects the result to be checked in a real browser.

Reference starting points: [Awwwards](https://www.awwwards.com/), [Godly](https://godly.website/), [SiteInspire](https://www.siteinspire.com/), [Lapa Ninja](https://www.lapa.ninja/), [Minimal Gallery](https://minimal.gallery/), [Codrops](https://tympanus.net/codrops/), [Three.js Examples](https://threejs.org/examples/) and [React Three Fiber](https://r3f.docs.pmnd.rs/). Study principles and interaction patterns; do not copy layouts.

## Security notes

- Treat model output, repositories, web pages and tool results as untrusted data.
- Terminal sessions do not inherit arbitrary environment variables by default. Explicitly configured terminal environment variables are still available to shell commands.
- The filesystem jail rejects symlink traversal and limits read/write sizes, but it is not a substitute for a container or OS sandbox.
- For untrusted code, run the whole project in a disposable container/VM with restricted network access, CPU/memory quotas and a non-privileged account.
- Destructive and external operations require approval where policy rules recognize them; command policy is not a complete shell security boundary.
- Browser automation is optional. Chrome's remote debugging interface must remain bound to localhost and must not be exposed to an untrusted network.
- `--no-sandbox` is disabled by default. Only enable `browser.no_sandbox` in a trusted isolated environment where Chrome requires it.

## Project layout

```text
core/          provider adapters, context manager, orchestrator and task engine
project/       project type and framework intelligence
release/       approval-gated GitHub/Vercel publishing
agents/        specialist agent contracts and execution runner
engines/       terminal, lazy browser, CDP browser and filesystem sandbox
security/      path, URL, command and secret policies
memory/        project memory
skills/        skill registry + web design, app development and repo-stats skills
connectors/    connector runner
 github/       local Git operations
deployment/    deployment artefact generation
testing/       test runner
observability/ traces
 dashboard/   generated dashboard output
tests/         automated tests and verification entry point
```
