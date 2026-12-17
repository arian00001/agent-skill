#!/usr/bin/env sh
set -eu
tool_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
project_root=$(CDPATH= cd -- "$tool_dir/.." && pwd)
cd "$project_root"
exec node cli.mjs verify "$@"
