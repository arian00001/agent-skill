# ONE PIECE Polyglot Starter

A runnable example where Java, Python, TypeScript, JavaScript, POSIX shell and Windows batch have separate jobs and work together:

```text
TypeScript browser UI ──HTTP──> JavaScript Node gateway ──spawn──> Java worker
                                                     └──────────> Python worker
run.sh / run.bat ──> compile UI, optionally compile Java, start gateway
```

The UI sends text to the Node gateway. Choose either the Java worker or Python worker in the page; both return the same JSON contract. The gateway only listens on `127.0.0.1`, caps request size, uses argument arrays instead of shell interpolation, and starts the selected worker with a timeout.

## Requirements

- Node.js 22+ and npm
- Python 3 for the default Python worker
- A JDK with `javac` for the Java worker
- Internet access on first run so npm can install the TypeScript compiler

## Run

On Linux, macOS or Termux:

```sh
./run.sh python
```

Or select Java:

```sh
./run.sh java
```

On Windows Command Prompt:

```bat
run.bat python
```

Or:

```bat
run.bat java
```

Open `http://127.0.0.1:5179`. The TypeScript UI is compiled with strict checking before the server starts. The shell and batch launchers use each platform's native command interpreter; generated compiler output and dependencies are ignored by Git.

## Project files

- `gateway/server.mjs` — bounded local HTTP API and process bridge.
- `client/src/main.ts` — strict TypeScript UI and typed response handling.
- `java/src/Main.java` — standard-library Java implementation of Unicode normalization and JSON output.
- `python/worker.py` — standard-library Python implementation of the same worker contract.
- `run.sh`, `run.bat` — platform-specific build and start commands.

This is a learning starter, not a production deployment template. It has no authentication and is intentionally bound to localhost.
