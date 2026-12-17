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

The project test runner finds declared JavaScript package scripts and known Maven, Gradle, Flutter, Rust and Python project manifests. It runs detected gates sequentially, stops at the first failure and returns the actual exit code. A project with multiple detected toolchains receives multiple gates. Shell syntax checks can be run explicitly with Bash; batch files are never silently treated as tested on a non-Windows host.

## Delivery report

For each change, report:

- Files and behavior changed.
- Language, runtime and build tool detected, including any ambiguity.
- Exact commands attempted and each real exit code.
- Checks that could not run, with the missing tool or platform.
- Remaining risks, migration steps and how to run the project locally.

Never describe a language as "fully supported" when its compiler or operating system was unavailable. Do not replace one language with another to make an unsupported check look green.
