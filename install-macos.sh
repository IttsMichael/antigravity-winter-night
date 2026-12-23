#!/usr/bin/env bash
set -euo pipefail

RAW_JS="https://raw.githubusercontent.com/IttsMichael/antigravity-winter-night/main/install-macos.js"
TMP_JS="$(mktemp /tmp/winter-night-macos.XXXXXX.js)"
trap 'rm -f "$TMP_JS"' EXIT

curl -fsSL "$RAW_JS" -o "$TMP_JS"

# 1. Use system node if installed
if command -v node >/dev/null 2>&1; then
  node "$TMP_JS" "$@"
  exit $?
fi

# 2. Otherwise use Antigravity's own bundled Electron Node runtime (no Node.js install needed)
for APP in "/Applications/Antigravity.app" "$HOME/Applications/Antigravity.app"; do
  BIN="$APP/Contents/MacOS/Antigravity"
  if [ -x "$BIN" ]; then
    ELECTRON_RUN_AS_NODE=1 "$BIN" "$TMP_JS" "$@"
    exit $?
  fi
done

echo "Could not find node or Antigravity.app in /Applications or ~/Applications." >&2
exit 1
