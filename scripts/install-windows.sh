#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) ;; *) echo "Exécutez ce script depuis Git Bash sous Windows x64."; exit 2;; esac
[[ -f frontend/dist/index.html && -f runtime/node.exe && -f runtime/tectonic.exe ]] || { echo "Extrayez l’archive complète de LaTeXed Studio.";exit 1; }
sha256sum -c runtime/SHA256SUMS
runtime/node.exe --version
runtime/tectonic.exe --version
runtime/chktex/chktex.exe -W
if [[ "${1:-}" == "--complet" ]]; then
  bash scripts/install-extensions.sh
  if ! command -v pandoc >/dev/null;then
    command -v winget.exe >/dev/null || { echo 'Pour Pandoc, installez App Installer (WinGet) puis relancez cette commande.';exit 1; }
    MSYS2_ARG_CONV_EXCL='*' winget.exe install --exact --source winget --id JohnMacFarlane.Pandoc --accept-package-agreements --accept-source-agreements
  fi
fi
echo 'Studio prêt. Exécutez bash scripts/start-windows.sh'
