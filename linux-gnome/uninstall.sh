#!/usr/bin/env bash
set -euo pipefail

UUID="tabthumb-switcher@arnyclaire"
DEST_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$UUID"

echo "=== TabThumb Switcher — Linux (GNOME) Companion Uninstaller ==="

if command -v gnome-extensions >/dev/null 2>&1; then
  gnome-extensions disable "$UUID" >/dev/null 2>&1 || true
fi

if command -v gsettings >/dev/null 2>&1 && command -v python3 >/dev/null 2>&1; then
  python3 - "$UUID" <<'PYEOF'
import ast, subprocess, sys
uuid = sys.argv[1]
try:
    cur = subprocess.check_output(['gsettings', 'get', 'org.gnome.shell', 'enabled-extensions'], text=True).strip()
    if not cur.startswith('@as '):
        exts = ast.literal_eval(cur)
        if uuid in exts:
            exts = [x for x in exts if x != uuid]
            subprocess.check_call(['gsettings', 'set', 'org.gnome.shell', 'enabled-extensions', repr(exts)])
except Exception:
    pass
PYEOF
fi

if [ -d "$DEST_DIR" ]; then
  rm -rf "$DEST_DIR"
  echo "[OK] Removed $DEST_DIR"
else
  echo "[INFO] Extension directory was not present."
fi

echo "[OK] TabThumb Switcher Linux Companion uninstalled."
