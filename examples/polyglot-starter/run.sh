#!/usr/bin/env sh
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
worker=${1:-${POLYGLOT_WORKER:-python}}
case "$worker" in
  python|java) ;;
  *) echo "usage: ./run.sh [python|java]" >&2; exit 2 ;;
esac
cd "$root"
command -v node >/dev/null 2>&1 || { echo "Node.js is required." >&2; exit 1; }
command -v npm >/dev/null 2>&1 || { echo "npm is required to install the TypeScript compiler." >&2; exit 1; }
npm install --no-audit --no-fund
if [ "$worker" = java ]; then
  command -v javac >/dev/null 2>&1 || { echo "A JDK with javac is required for the Java worker." >&2; exit 1; }
  mkdir -p build
  javac -d build java/src/Main.java
else
  if ! command -v python3 >/dev/null 2>&1 && ! command -v python >/dev/null 2>&1; then
    echo "Python 3 is required for the Python worker." >&2
    exit 1
  fi
fi
npm run build
POLYGLOT_WORKER="$worker" npm start
