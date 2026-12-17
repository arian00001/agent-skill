# Changelog

## 2.8.0

- Added an integrated polyglot starter: TypeScript browser UI, JavaScript HTTP gateway, interchangeable Java and Python workers, plus POSIX shell and Windows batch launchers.
- The demo uses a bounded localhost API and a shared JSON contract so each language has a real, runnable role rather than appearing only in documentation.
- App-development guidance now points to the starter as an adaptable reference for new multi-language demo requests.

## 2.7.0

- Added `node cli.mjs verify` and `npm run verify:project` to run the detected gates inside the configured workspace; added Unix shell and Windows batch launchers.
- Added automatic Maven/Gradle, Python, TypeScript and package-manager-aware JavaScript checks, plus safe JavaScript/Python/Bash syntax checks where project test gates are absent.
- Verification now reports unsupported Windows batch and Java/TypeScript projects without suitable build metadata instead of silently passing them.
- Added local Python virtual-environment selection, declared package-manager precedence and Windows command-wrapper handling.

## 2.6.0

- Expanded project intelligence and app-development guidance for Java, Python, JavaScript, TypeScript, shell and Windows batch while preserving explicit and existing stacks.
- Added polyglot engineer role and detailed language-specific build, test, security and delivery guidance.
- Project verification now honors npm, pnpm, yarn and bun lockfiles, and detects Maven, Gradle and Python test gates alongside existing package, Flutter and Rust checks.
- Windows batch execution is reported as platform-dependent; unknown shell scripts are syntax-checked without being run.

## 2.5.0

- Added project type and framework intelligence: honors explicit framework choices, preserves existing stacks, and selects Next.js or React + Vite for new web projects based on requirements.
- Added cross-platform app development role and app-development skill for mobile and desktop projects; Expo/React Native and Tauri are defaults when suitable, with Flutter/Electron choices respected.
- Added bounded self-repair: failed project verification can trigger up to two debugger repair cycles followed by a fresh verification run.
- Project verification now runs available test, lint, typecheck and build scripts, plus supported Flutter/Rust test commands.
- Added browser viewport and layout metrics tools for mobile, tablet and desktop QA.
- Added explicit-approval GitHub push and Vercel production deployment commands; ordinary runs never publish.
- Added release-readiness reporting and regression tests for framework selection, project gates and approval requirements.


## 2.4.0

- Added the award-web-design skill: context-sensitive art direction, alternative directions, curated reference sources, design-system guidance and visual quality gates.
- Designer and frontend agents now receive anti-template instructions to avoid repetitive green gradients, generic hero/card layouts, default glassmorphism and purposeless 3D.
- Offline website planning now separates workspace research, art direction, frontend implementation, visual QA and review.
- Added tests for project-fit direction selection, recent-direction avoidance, 3D restraint and reference coverage.


## 2.3.0

- Browser now starts lazily; non-browser tasks no longer require Chrome/Chromium.
- `doctor` probes browser availability without launching a browser process.
- Terminal inherits a minimal environment allowlist rather than every host variable; command history and trace events redact credential-like values.
- Workspace sandbox rejects symlink traversal and enforces append size limits.
- Fixed offline planner role aliases and short-keyword matching so generated plans use the intended registered agent roles.
- Provider selection now respects requested capabilities for tool-calling agent steps.
- CLI closes lazy browser and terminal sessions after each run.
- Added regression tests for lazy browser behavior, symlink protection, environment isolation and valid offline plan roles.

## 2.2.0

- Configurable Chrome/Chromium executable and explicit missing-browser errors.
- Added the verification entry point and honest browser-test skip reporting.
