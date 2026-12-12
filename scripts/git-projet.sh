#!/usr/bin/env bash
set -euo pipefail
[[ $# -eq 2 ]] || { echo 'Usage : bash scripts/git-projet.sh DOSSIER etat|diff|historique';exit 2; }
case "$2" in
  etat) git -C "$1" status --short;;
  diff) git -C "$1" diff --;;
  historique) git -C "$1" log -20 --oneline;;
  *) exit 2;;
esac
