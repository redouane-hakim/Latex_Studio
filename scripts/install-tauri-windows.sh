#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
case "$(uname -s)" in MINGW*|MSYS*) ;; *) echo "Ouvrez Git Bash sous Windows x64."; exit 2;; esac
command -v winget.exe >/dev/null || { echo "Installez Programme d’installation d’application (App Installer) depuis le Microsoft Store."; exit 2; }
install_package() {
  MSYS2_ARG_CONV_EXCL='*' winget.exe install --exact --source winget --id "$1" --accept-package-agreements --accept-source-agreements "${@:2}"
}
vswhere='/c/Program Files (x86)/Microsoft Visual Studio/Installer/vswhere.exe'
has_msvc() {
  [[ -x "$vswhere" ]] && "$vswhere" -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath | tr -d '\r' | grep -q .
}
if ! has_msvc; then
  install_package Microsoft.VisualStudio.2022.BuildTools --override '--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended'
  has_msvc || { echo "Dans Visual Studio Installer, ajoutez Développement Desktop en C++ avec un SDK Windows. Relancez ce script."; exit 1; }
fi
webview_ready() {
  powershell.exe -NoProfile -Command 'if (Get-ItemProperty "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\*","HKCU:\Software\Microsoft\EdgeUpdate\Clients\*" -ErrorAction SilentlyContinue | Where-Object { $_.name -match "WebView2" -and $_.pv -and $_.pv -ne "0.0.0.0" }) { exit 0 }; exit 1'
}
webview_ready || install_package Microsoft.EdgeWebView2Runtime
export PATH="$HOME/.cargo/bin:/c/Program Files/nodejs:$PATH"
node_ready() { node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>=24 || (a===22 && b>=13)?0:1)' >/dev/null 2>&1; }
node_ready || install_package OpenJS.NodeJS.LTS
command -v rustup >/dev/null || install_package Rustlang.Rustup
hash -r
if ! node_ready || ! command -v rustup >/dev/null; then
  echo 'Fermez Git Bash, rouvrez-le dans ce dossier et relancez le script pour terminer.'; exit 1
fi
rustup toolchain install 1.95.0-x86_64-pc-windows-msvc --profile minimal --component clippy --component rustfmt
export RUSTUP_TOOLCHAIN=1.95.0-x86_64-pc-windows-msvc
if [[ "${1:-}" == "--avec-pandoc" || "${1:-}" == "--complet" ]] && ! command -v pandoc >/dev/null; then install_package JohnMacFarlane.Pandoc; fi
mkdir -p .tools
if [[ ! -x .tools/tectonic.exe ]]; then
  stage=$(mktemp -d)
  trap 'rm -rf "$stage"' EXIT
  curl --fail --location --retry 3 'https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%400.15.0/tectonic-0.15.0-x86_64-pc-windows-msvc.zip' -o "$stage/tectonic.zip"
  (cd "$stage" && echo '1d6bb76f049c8a3774f6e9d66e4b04e1a8c3dcb37527b6b41b7e894328e7bf29  tectonic.zip' | sha256sum -c -)
  LATEXED_ZIP="$(cygpath -aw "$stage/tectonic.zip")" LATEXED_OUT="$(cygpath -aw "$stage/out")" powershell.exe -NoProfile -Command '$ErrorActionPreference="Stop"; Expand-Archive -LiteralPath $env:LATEXED_ZIP -DestinationPath $env:LATEXED_OUT'
  mv "$stage/out/tectonic.exe" .tools/
fi
.tools/tectonic.exe --version
mkdir -p .tools/test-pdf
export TECTONIC_CACHE_DIR="$(cygpath -aw "$(cygpath -u "$LOCALAPPDATA")/org.latexed.app/cache/tectonic")"
mkdir -p "$(cygpath -u "$TECTONIC_CACHE_DIR")"
.tools/tectonic.exe -X compile --untrusted --outdir .tools/test-pdf samples/bonjour.tex
npm ci
cargo fetch --locked
if [[ "${1:-}" == "--complet" ]]; then bash scripts/install-extensions.sh; fi
echo 'Installation terminée. Lancez bash scripts/start-tauri-windows.sh'
