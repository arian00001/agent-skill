# Multi-language project workflow

ONE PIECE can work in existing Java, Python, JavaScript, TypeScript, shell and Windows batch repositories. It keeps its own runtime in JavaScript, and uses each project's installed toolchain for project commands. It does not bundle JDKs, Python, Node, Bash, Windows or their package managers.

## Before editing

1. Read the repository instructions, source tree, manifests, lockfiles, CI workflows and existing scripts.
2. Identify the language, runtime version, build system, package manager, test layout and platform from actual files. Treat explicit user choices as binding; preserve an existing stack when no migration was requested.
3. Check which required tools are available. Prefer checked-in wrappers such as `./mvnw`, `./gradlew` and the package manager named by the lockfile.
4. Make a small plan that names files, behavior, risks and exact verification commands. Ask before a destructive migration or an external release.

## Supported conventions

| Language | Project signals | Preferred checks | Notes |
|---|---|---|---|
| Java | `pom.xml`, `mvnw`, `build.gradle`, `gradlew`, `src/main/java` | `./mvnw test`, then `./gradlew test`; system Maven/Gradle only when no wrapper exists | Preserve JDK target, package names, framework and wrapper. Keep secrets out of committed config. |
| Python | `pyproject.toml`, `requirements.txt`, `setup.py`, `pytest.ini` | `python -m pytest -q`; use `python -m unittest discover` for a unittest-only project | Use the project's virtual environment and declared dependencies. Do not install packages globally. |
| JavaScript | `package.json`, `.js`, `.mjs`, `.cjs` | Existing `test`, `lint`, `build` scripts through npm, pnpm, yarn or bun as indicated by lockfiles | Keep module type and supported Node version intact. |
| TypeScript | `tsconfig.json`, `.ts`, `.tsx` | Existing `typecheck`, `test`, `lint`, `build` scripts | Prefer project scripts so the local compiler and flags are respected. |
| Shell | `*.sh`, `*.bash`, `Makefile` | `bash -n path/to/script.sh`; ShellCheck when installed | Syntax checks do not run the script. Quote variable expansions and handle errors and signals deliberately. |
| Windows batch | `*.bat`, `*.cmd` | Windows `cmd.exe` in a Windows environment | Batch execution cannot be verified on Linux/Android; report it as unavailable, not passed. |

Run `node cli.mjs verify` (or `npm run verify:project`) to inspect the configured workspace. Pass a relative workspace subdirectory to target a nested project. `tools/verify.sh` and `tools/verify.bat` are native launchers for Unix-like shells and Windows command prompt.

The project test runner finds declared JavaScript package scripts and known Maven, Gradle, Flutter, Rust and Python project manifests. It honors `packageManager` and lockfiles, uses local Python virtual environments when present, type-checks TypeScript through `tsc --noEmit` when a `tsconfig.json` exists, and syntax-checks standalone JavaScript, Python and Bash sources when no stronger project gate covers them. It stops at the first failing command and returns the real exit code. Java without Maven/Gradle metadata and TypeScript without a project typecheck are reported as incomplete. Batch files are never silently treated as tested; a reviewed package-defined command must run them on Windows.

## Integrated example

`examples/polyglot-starter/` demonstrates a small app where each language does useful work: TypeScript provides the typed browser interface, JavaScript routes HTTP requests, Java and Python implement the same interchangeable worker contract, and shell/batch scripts build and launch the app on their native platforms. The Java and Python workers use only their standard libraries. The TypeScript compiler is a dev dependency of the example. Start it with `./run.sh python` / `./run.sh java` or `run.bat python` / `run.bat java`.

## Delivery report

For each change, report:

- Files and behavior changed.
- Language, runtime and build tool detected, including any ambiguity.
- Exact commands attempted and each real exit code.
- Checks that could not run, with the missing tool or platform.
- Remaining risks, migration steps and how to run the project locally.

Never describe a language as "fully supported" when its compiler or operating system was unavailable. Do not replace one language with another to make an unsupported check look green.
