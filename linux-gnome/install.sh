#!/usr/bin/env bash
set -euo pipefail

UUID="tabthumb-switcher@arnyclaire"
REPO="ArnyClaire/TabThumbSwitcher"
DEST_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$UUID"

echo "=== TabThumb Switcher — Linux (GNOME) Companion Installer ==="

# 1. Check desktop environment
if ! command -v gnome-shell >/dev/null 2>&1; then
  echo "[ERROR] GNOME Shell was not found on this system."
  echo "        The Linux companion currently supports GNOME Shell 46–51 (Ubuntu, Fedora, Arch, etc.)."
  exit 1
fi

SHELL_VER=$(gnome-shell --version 2>/dev/null || echo "GNOME Shell")
echo "[INFO] Detected: $SHELL_VER (${XDG_SESSION_TYPE:-unknown} session)"

# 2. Locate extension source (local folder next to script OR download latest release ZIP)
SCRIPT_DIR=""
if [ -n "${BASH_SOURCE[0]:-}" ] && [ -f "${BASH_SOURCE[0]}" ]; then
  SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fi

TMP_DIR=""
cleanup() {
  if [ -n "$TMP_DIR" ] && [ -d "$TMP_DIR" ]; then
    rm -rf "$TMP_DIR"
  fi
}
trap cleanup EXIT

if [ -n "$SCRIPT_DIR" ] && [ -d "$SCRIPT_DIR/$UUID" ]; then
  SRC_DIR="$SCRIPT_DIR/$UUID"
  echo "[INFO] Installing from local folder: $SRC_DIR"
else
  echo "[INFO] Downloading latest Linux Companion release from GitHub..."
  TMP_DIR=$(mktemp -d /tmp/tabthumb-install.XXXXXX)

  if ! command -v curl >/dev/null 2>&1; then
    echo "[ERROR] 'curl' is required for remote installation."
    exit 1
  fi
  if ! command -v unzip >/dev/null 2>&1 && ! command -v python3 >/dev/null 2>&1; then
    echo "[ERROR] 'unzip' or 'python3' is required to extract the release archive."
    exit 1
  fi

  RELEASE_JSON=$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest")
  ASSET_URL=$(printf '%s' "$RELEASE_JSON" | grep -oE 'https://[^"]+TabThumbSwitcher-linux-gnome[^"]+\.zip' | head -n 1 || true)
  if [ -z "$ASSET_URL" ]; then
    echo "[ERROR] Could not find a Linux Companion release ZIP in the latest GitHub Release."
    echo "        Please download manually from: https://github.com/$REPO/releases/latest"
    exit 1
  fi

  ZIP_PATH="$TMP_DIR/linux-companion.zip"
  curl -fsSL "$ASSET_URL" -o "$ZIP_PATH"
  if command -v unzip >/dev/null 2>&1; then
    unzip -q "$ZIP_PATH" -d "$TMP_DIR/extracted"
  else
    python3 -c "import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])" "$ZIP_PATH" "$TMP_DIR/extracted"
  fi

  SRC_DIR=$(find "$TMP_DIR/extracted" -maxdepth 3 -type d -name "$UUID" | head -n 1 || true)
  if [ -z "$SRC_DIR" ] || [ ! -f "$SRC_DIR/metadata.json" ]; then
    echo "[ERROR] Downloaded archive does not contain $UUID."
    exit 1
  fi
fi

# 3. Copy files to user GNOME Shell extensions directory
mkdir -p "$(dirname "$DEST_DIR")"
rm -rf "$DEST_DIR"
cp -r "$SRC_DIR" "$DEST_DIR"
echo "[OK] Installed extension files to $DEST_DIR"

# 4. Compile GSettings schema
if command -v glib-compile-schemas >/dev/null 2>&1; then
  glib-compile-schemas --strict "$DEST_DIR/schemas"
  echo "[OK] Compiled GSettings schema"
elif [ -f "$DEST_DIR/schemas/gschemas.compiled" ]; then
  echo "[OK] Using pre-compiled GSettings schema"
else
  echo "[WARN] 'glib-compile-schemas' not found. Install 'libglib2.0-bin' (Ubuntu/Debian) or 'glib2' (Fedora/Arch) and re-run."
  exit 1
fi

# 5. Enable extension (works immediately if GNOME Shell knows UUID, and persists for next login on Wayland)
NEED_RELOGIN=false
if command -v gnome-extensions >/dev/null 2>&1; then
  if gnome-extensions info "$UUID" >/dev/null 2>&1; then
    gnome-extensions enable "$UUID" && echo "[OK] Extension enabled immediately!"
  else
    NEED_RELOGIN=true
  fi
else
  NEED_RELOGIN=true
fi

# Ensure UUID is registered in org.gnome.shell enabled-extensions via gsettings
if command -v gsettings >/dev/null 2>&1 && command -v python3 >/dev/null 2>&1; then
  python3 - "$UUID" <<'PYEOF'
import ast, subprocess, sys
uuid = sys.argv[1]
try:
    cur = subprocess.check_output(['gsettings', 'get', 'org.gnome.shell', 'enabled-extensions'], text=True).strip()
    if cur.startswith('@as '):
        exts = []
    else:
        exts = ast.literal_eval(cur)
    if uuid not in exts:
        exts.append(uuid)
        subprocess.check_call(['gsettings', 'set', 'org.gnome.shell', 'enabled-extensions', repr(exts)])
except Exception as e:
    print(f"[WARN] Could not update gsettings enabled-extensions automatically: {e}")
PYEOF
  echo "[OK] Registered $UUID in GNOME enabled extensions"
fi

echo ""
if [ "$NEED_RELOGIN" = true ]; then
  if [ "${XDG_SESSION_TYPE:-}" = "x11" ]; then
    echo ">>> Almost done! Press Alt+F2, type 'r', and press Enter (or log out and log back in) to activate."
  else
    echo ">>> Almost done! On GNOME Wayland, please log out and log back in once to activate TabThumb Switcher."
  fi
else
  echo ">>> TabThumb Switcher is active! Hold Ctrl+Tab in Microsoft Edge or Google Chrome to try it."
fi
echo "    Open settings anytime with: gnome-extensions prefs $UUID"
