# Antigravity — Winter Night Theme

A very dark winter theme for Antigravity (`#030304` / `#111115` / `#17171c`) with falling snow, sculpted top-edge snow cover, subtle corner frost, an interactive flat-vector Christmas scene on the message box, and a persistent settings panel (`❄` in the bottom-right corner).

## Quick Install (macOS)

### Option 1: Bash (no Node.js required)
Uses `node` if installed, or automatically falls back to Antigravity's own bundled Electron runtime.

**Install:**
```bash
curl -fsSL https://raw.githubusercontent.com/IttsMichael/antigravity-winter-night/main/install-macos.sh | bash
```

**Full undo:**
```bash
curl -fsSL https://raw.githubusercontent.com/IttsMichael/antigravity-winter-night/main/install-macos.sh | bash -s -- undo
```

### Option 2: Node.js directly

**Install:**
```bash
curl -fsSL https://raw.githubusercontent.com/IttsMichael/antigravity-winter-night/main/install-macos.js | node
```

**Full undo:**
```bash
curl -fsSL https://raw.githubusercontent.com/IttsMichael/antigravity-winter-night/main/install-macos.js | node - undo
```

> **Note:** If `/Applications/Antigravity.app` requires admin permissions, prefix `bash` or `node` with `sudo` (e.g., `| sudo bash` or `| sudo node`). The installer automatically preserves your real user home directory and file ownership.

After Antigravity relaunches, select **Winter Night** under **Settings > Appearance > Preset**.

## Features
- **Colors:** Official Antigravity theme plugin (`~/.gemini/config/plugins/winter-night/`)
- **Snow & frost:** ~60 slow, soft snowflakes, sculpted uneven snow along the top of the message box, subtle corner frost
- **Christmas scene:** ~17px snowdrift, 5-tier dark-green tree with snow caps, glowing gold star, ornaments, twinkling light strings, red & blue gifts
- **Interactions:** Click the tree to shake off snow and flash the lights; click either gift to make it hop; full click-through everywhere else
- **Settings (`❄` button, saved across restarts):** Show/hide scene, light colors (warm/colorful/icy/off), light effect (twinkle/running/steady), size (small/medium/large), side (left/right), snow on tree (none/light/normal/heavy)
