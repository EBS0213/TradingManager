#!/bin/bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
# An update that was cut off is undone before anything starts.
if [ -f "$ROOT/.update/journal.json" ]; then
  "$(command -v python3)" "$ROOT/.update/run/updater.py" recover --root "$ROOT"
fi
exec node "$ROOT/desktop/start.mjs"
