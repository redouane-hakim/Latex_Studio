#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir -p .tools
portable() {
  local exe="$1" url="$2" digest="$3" zip="$stage/$1.zip" dest="$stage/$1"
  curl --fail --location --retry 3 "$url" -o "$zip"
  (cd "$stage" && echo "$digest  $exe.zip" | sha256sum -c -)
  LATEXED_ZIP="$(cygpath -aw "$zip")" LATEXED_OUT="$(cygpath -aw "$dest")" powershell.exe -NoProfile -Command '$ErrorActionPreference="Stop"; Expand-Archive -LiteralPath $env:LATEXED_ZIP -DestinationPath $env:LATEXED_OUT'
  local bin
  bin=$(find "$dest" -type f -iname "$exe.exe" -print -quit)
  [[ -f "$bin" ]] || { echo "Archive invalide : $exe manquant"; exit 1; }
  cp "$bin" ".tools/$exe.exe"
  ".tools/$exe.exe" --version
}
portable texlab 'https://github.com/latex-lsp/texlab/releases/download/v5.26.0/texlab-x86_64-windows.zip' cb028d44c3d2b85d36a2ed52d41a0ff43a341b1f04c500c56c4524c4eb72b316
portable wasmtime 'https://github.com/bytecodealliance/wasmtime/releases/download/v48.0.11/wasmtime-v48.0.11-x86_64-windows.zip' b4bc72cdbf04e8feee4ea0c16f4bd83fc46ce2136b7c77c99a7c6534b771d12a
