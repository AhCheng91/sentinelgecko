#!/usr/bin/env bash
# One-command start for this workspace. Falls back to the bundled Node build
# when `node` is not on PATH (rootless image), installs deps and builds the
# console if they are missing, then serves API + console on ${PORT:-8787}.
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  export PATH="/workspace/.local/node-v22.18.0-linux-x64/bin:$PATH"
fi

[ -d node_modules ] || npm install --no-audit --no-fund
[ -f web/dist/index.html ] || npm run build
exec npm start
