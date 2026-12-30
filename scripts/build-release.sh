#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
EXT_DIR="$ROOT/extension"
LINUX_DIR="$ROOT/linux-gnome"
UUID="tabthumb-switcher@arnyclaire"
RELEASE_DIR="$ROOT/release"

# 1. Read version & validate manifest + _locales Store length limits
VERSION=$(python3 - "$EXT_DIR" <<'PYEOF'
import json, os, sys
ext_dir = sys.argv[1]
with open(os.path.join(ext_dir, 'manifest.json'), encoding='utf-8') as f:
    mf = json.load(f)
ver = (mf.get('version') or '').strip()
if not ver:
    raise SystemExit('manifest.json is missing version')

locales_dir = os.path.join(ext_dir, '_locales')
for lang in sorted(os.listdir(locales_dir)):
    p = os.path.join(locales_dir, lang, 'messages.json')
    if not os.path.isfile(p):
        continue
    with open(p, encoding='utf-8') as lf:
        loc = json.load(lf)
    name = loc.get('extName', {}).get('message', '')
    desc = loc.get('extDescription', {}).get('message', '')
    if len(name) > 45:
        raise SystemExit(f'extName > 45 chars ({len(name)}) in {p}')
    if len(desc) > 132:
        raise SystemExit(f'extDescription > 132 chars ({len(desc)}) in {p}')
print(ver)
PYEOF
)

echo "=== Building TabThumb Switcher v${VERSION} (Extension + Linux GNOME Companion) ==="
echo "[OK] manifest.json & _locales JSON valid (within Store length limits)"

# 2. Validate JS syntax if Node.js is available
if command -v node >/dev/null 2>&1; then
  node --check "$EXT_DIR/background.js"
  node --check "$EXT_DIR/popup.js"
  for f in "$LINUX_DIR/$UUID"/*.js; do
    node --check "$f"
  done
  echo "[OK] Extension & Linux GNOME Companion JS syntax valid"
fi

# 3. Validate bash script syntax
bash -n "$LINUX_DIR/install.sh"
bash -n "$LINUX_DIR/uninstall.sh"
echo "[OK] Linux installer shell scripts syntax valid"

# 4. Stage & compile Linux GNOME Companion schema
STAGE_DIR=$(mktemp -d /tmp/tabthumb-linux-stage.XXXXXX)
trap 'rm -rf "$STAGE_DIR"' EXIT

cp -r "$LINUX_DIR"/* "$STAGE_DIR/"
chmod +x "$STAGE_DIR/install.sh" "$STAGE_DIR/uninstall.sh"

if command -v glib-compile-schemas >/dev/null 2>&1; then
  glib-compile-schemas --strict "$STAGE_DIR/$UUID/schemas"
  echo "[OK] Compiled GSettings schema into Linux Companion package"
else
  echo "[WARN] glib-compile-schemas not found; install.sh will compile schema on target machine"
fi

# 5. Build clean POSIX ZIP artifacts in release/
mkdir -p "$RELEASE_DIR"
EXT_ZIP="$RELEASE_DIR/TabThumbSwitcher-extension-v${VERSION}.zip"
LINUX_ZIP="$RELEASE_DIR/TabThumbSwitcher-linux-gnome-v${VERSION}.zip"

python3 - "$EXT_DIR" "$EXT_ZIP" "$STAGE_DIR" "$LINUX_ZIP" <<'PYEOF'
import os, stat, sys, zipfile

def build_zip(src_dir, dst_zip):
    if os.path.exists(dst_zip):
        os.remove(dst_zip)
    with zipfile.ZipFile(dst_zip, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for root, dirs, files in os.walk(src_dir):
            dirs.sort()
            for fname in sorted(files):
                full = os.path.join(root, fname)
                rel = os.path.relpath(full, src_dir).replace(os.sep, '/')
                st = os.stat(full)
                zi = zipfile.ZipInfo(rel)
                zi.compress_type = zipfile.ZIP_DEFLATED
                # Preserve executable permissions on POSIX (.sh scripts)
                mode = stat.S_IMODE(st.st_mode)
                zi.external_attr = (stat.S_IFREG | mode) << 16
                with open(full, 'rb') as f:
                    zf.writestr(zi, f.read())

build_zip(sys.argv[1], sys.argv[2])
build_zip(sys.argv[3], sys.argv[4])
PYEOF

echo "[OK] Extension Store ZIP:    $EXT_ZIP"
echo "[OK] Linux Companion ZIP:    $LINUX_ZIP"
echo ""
ls -lh "$EXT_ZIP" "$LINUX_ZIP"
