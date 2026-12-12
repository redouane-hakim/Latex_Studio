#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$PWD/.tools:$HOME/.cargo/bin:/c/Program Files/nodejs:$PATH"
export RUSTUP_TOOLCHAIN=1.95.0-x86_64-pc-windows-msvc
export LATEXED_TECTONIC="$(cygpath -aw .tools/tectonic.exe)"
[[ -f .tools/tectonic.exe && -d node_modules ]] || { echo 'Exécutez bash scripts/install-tauri-windows.sh'; exit 1; }
exec npm run dev
