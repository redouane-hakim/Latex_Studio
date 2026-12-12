#!/usr/bin/env bash
set -euo pipefail
[[ $# -eq 1 && -f "$1" ]] || { echo 'Usage : bash scripts/plugin.sh module.wasm < texte.txt' >&2; exit 2; }
export PATH="$(cd "$(dirname "$0")/../.tools" 2>/dev/null && pwd || true):$PATH"
wasmtime run -W fuel=100000000 "$1"
