#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ "$OSTYPE" == msys* || "$OSTYPE" == cygwin* ]]; then
  exec ./runtime/node.exe studio/server.mjs "$@"
fi
exec node studio/server.mjs "$@"
