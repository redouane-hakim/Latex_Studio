#!/usr/bin/env bash
set -euo pipefail
[[ $# -eq 2 ]] || { echo 'Usage : bash scripts/snapshot.sh DOSSIER_PROJET DOSSIER_DES_COPIES'; exit 2; }
project=$(cd "$1" && pwd)
mkdir -p "$2"
dest=$(cd "$2" && pwd)
cd "$(dirname "$0")/.."
cargo run --quiet -p latexed-cli -- pack "$project" "$dest/$(basename "$project")-$(date +%Y%m%d-%H%M%S).zip"
