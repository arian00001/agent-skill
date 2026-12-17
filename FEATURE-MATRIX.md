# Feature matrix — ONE PIECE ULTIMATE v2.5.0

`npm test` → **41 pass, 0 fail, 1 skip** (42 discovered). The only skipped test is live Chrome/CDP because Chrome/Chromium is not installed. Tests prove implemented behavior; a file or prompt alone is not evidence.

## AI / MULTI-AGENT

| Capability | Status | Evidence |
|---|---|---|
| Provider adapters and fallback | IMPLEMENTED | OpenAI, Anthropic, Gemini, Ollama adapters and fallback tests |
| Tool calling and bounded agent loop | IMPLEMENTED | Agent runner tool calls, step cap and duplicate-call rejection |
| Multi-agent DAG / parallel tasks | IMPLEMENTED | Task engine validates dependencies, cycles, retries and concurrency |
| Specialist app developer | IMPLEMENTED | `agents/registry.mjs`, app skill and role tests |
| Self-repair loop | IMPLEMENTED | Up to configured two debugger repair cycles after failed project verification; no guarantee every issue is repairable |
| Long-term memory | IMPLEMENTED | JSONL memory, dedupe, versioning and TF-IDF search; not vector embeddings |
| Knowledge graph / learned model updates | NOT IMPLEMENTED | No graph database or model training |

## WEB / APP DEVELOPMENT

| Capability | Status | Evidence |
|---|---|---|
| Award-level art direction / anti-generic guidance | IMPLEMENTED | `skills/award-web-design`, design brief tests |
| Next.js / React + Vite selection | IMPLEMENTED | explicit choice honored, existing project detected, new-project heuristics tested |
| Mobile / desktop app planning | IMPLEMENTED | `app-development` skill and `app_developer` role |
| Java / Python / JavaScript / TypeScript / shell / batch project guidance | IMPLEMENTED | language-aware project analysis, app-development guidance and polyglot engineer role; native toolchains remain host-provided |
| Expo / React Native and Tauri defaults | IMPLEMENTED | project intelligence rules; actual builds depend on host SDKs |
| Flutter / Electron explicit choices | PARTIAL | selection guidance; no bundled native starter templates |
| Framework starter templates | PARTIAL | agents generate files in workspace; no complete curated starter-kit library |
| Responsive browser viewport tools | IMPLEMENTED | 390 / 768 / 1440 viewport support and overflow metrics |
| Live visual screenshot QA | PARTIAL | implemented through CDP tools; requires Chrome/Chromium and a running target app |
| 3D / WebGL | PARTIAL | design guidance only; runtime/library availability depends on generated project dependencies |

## TESTING / EXECUTION

| Capability | Status | Evidence |
|---|---|---|
| Project test/lint/typecheck/build scripts | IMPLEMENTED | project runner executes declared package scripts, honoring npm/pnpm/yarn/bun lockfiles |
| One-command project verification | IMPLEMENTED | `node cli.mjs verify` and `npm run verify:project`; constrained to configured workspace |
| Java Maven / Gradle tests | PARTIAL | wrapper-first test commands; JDK and build tool availability depend on host |
| Python pytest / unittest / syntax | PARTIAL | local virtual environment preference and syntax-only fallback; dependencies depend on host |
| TypeScript type checking | PARTIAL | `tsc --noEmit` for `tsconfig.json`; compiler and project config required |
| JavaScript / Bash syntax | IMPLEMENTED | Node parser and `bash -n` run without executing source scripts |
| Windows batch checks | PARTIAL | detected and reported; reviewed project commands must run on Windows `cmd.exe` |
| Flutter / Rust tests | PARTIAL | command detection; host SDK/toolchain required |
| Automatic repair and retest | IMPLEMENTED | bounded debugger cycles followed by fresh verification |
| API and browser E2E helpers | IMPLEMENTED | `testing/runner.mjs`; live browser requires Chrome |
| Accessibility audit | PARTIAL | browser AX tree only; no axe/WCAG rules engine |
| Terminal / workspace sandbox | IMPLEMENTED | command policy, timeouts, symlink and path checks; not an OS sandbox |

## RELEASE / CONNECTORS

| Capability | Status | Evidence |
|---|---|---|
| Git local status / branch / commit | IMPLEMENTED | Git CLI wrapper and tests |
| GitHub push | IMPLEMENTED | `publish --github --approve`; needs origin and Git credentials |
| Vercel production deploy | IMPLEMENTED | `publish --vercel --approve`; needs Vercel CLI, login and linked project |
| GitHub Issues / PR / Releases API | NOT IMPLEMENTED | no GitHub API integration in this build |
| OAuth connector flows | NOT IMPLEMENTED | explicitly reported unavailable |
| Other cloud providers live deploy | NOT IMPLEMENTED | deployment artifacts may be generated, but live publish not wired |
| Automatic publish without user approval | PROHIBITED | publishing workflow blocks unless explicit approval is supplied |

## PRODUCT / OPERATIONS

| Capability | Status | Evidence |
|---|---|---|
| Static responsive dashboard | PARTIAL | generated HTML; no live dashboard server |
| Traces and metrics | IMPLEMENTED | JSONL spans and basic counters |
| CI / Docker artefact generation | IMPLEMENTED | generated configuration; actual Docker build depends on host |
| Resource quotas / cgroups | NOT IMPLEMENTED | host/container responsibility |
