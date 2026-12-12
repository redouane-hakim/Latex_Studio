#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ -f .tools/tectonic.exe && -d node_modules ]] || { echo 'Exécutez bash scripts/install-tauri-windows.sh'; exit 1; }
export PATH="$HOME/.cargo/bin:/c/Program Files/nodejs:$PATH"
export RUSTUP_TOOLCHAIN=1.95.0-x86_64-pc-windows-msvc
npm run build -- --bundles nsis --config scripts/windows-bundle.json
