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

# 2. Resolve real user's home if invoked under sudo
USER_HOME="$HOME"
if [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != "root" ] && [ -d "/Users/$SUDO_USER" ]; then
  USER_HOME="/Users/$SUDO_USER"
fi

# 3. Use Antigravity's own bundled Electron runtime (no Node.js install needed)
for APP in "/Applications/Antigravity.app" "$USER_HOME/Applications/Antigravity.app"; do
  MACOS_DIR="$APP/Contents/MacOS"
  if [ -x "$MACOS_DIR/Antigravity" ]; then
    ELECTRON_RUN_AS_NODE=1 "$MACOS_DIR/Antigravity" "$TMP_JS" "$@"
    exit $?
  elif [ -d "$MACOS_DIR" ]; then
    for CANDIDATE in "$MACOS_DIR"/*; do
      if [ -f "$CANDIDATE" ] && [ -x "$CANDIDATE" ]; then
        ELECTRON_RUN_AS_NODE=1 "$CANDIDATE" "$TMP_JS" "$@"
        exit $?
      fi
    done
  fi
done

echo "Could not find node or Antigravity.app in /Applications or $USER_HOME/Applications." >&2
exit 1
