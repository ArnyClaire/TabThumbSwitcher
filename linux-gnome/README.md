# TabThumb Switcher — Linux Companion (GNOME Shell)

Native Linux companion for the **TabThumb Switcher** browser extension (Microsoft Edge & Google Chrome), implemented as a lightweight GNOME Shell extension (`tabthumb-switcher@arnyclaire`).

## Highlights
- **No root privileges, no `keyd`, no background daemon:** Runs directly inside GNOME Shell (Wayland & X11) using Mutter's dynamic accelerator grab and `libsoup-3.0` local WebSocket server (`ws://127.0.0.1:47891/ws`).
- **Scoped strictly to Edge & Chrome:** `Ctrl+Tab` / `Ctrl+Shift+Tab` is only intercepted while Microsoft Edge or Google Chrome is focused with 2+ tabs open. Every other app keeps its native `Ctrl+Tab`.
- **Feature parity with Windows:**
  - Zero-flicker quick-tap delay (`0–400 ms`, default `120 ms`)
  - Centered Windows 11 Dark Fluent thumbnail grid (`3–6` columns, Compact / Medium / Large cards, HiDPI rounded thumbnails)
  - Full keyboard & mouse controls (`Tab`, `Shift+Tab`, arrows, `Del`/`W`/middle-click/`×` to close tab, `Esc`/click outside to cancel, mouse arming)
  - Panel tray indicator + GTK4/Adwaita Settings window (`English` / `Tiếng Việt`)

## Requirements
- **GNOME Shell 46 – 51** (Ubuntu 24.04 / 26.04, Fedora Workstation, Arch GNOME, etc.)
- `libsoup-3.0` (installed by default on GNOME desktop)
- `glib-compile-schemas` (`libglib2.0-bin` on Ubuntu/Debian, `glib2` on Fedora/Arch)
- The **TabThumb Switcher** browser extension installed in Microsoft Edge or Google Chrome

## Installation

### From Release ZIP
```bash
unzip TabThumbSwitcher-linux-gnome-v1.1.0.zip -d TabThumbSwitcher-linux-gnome
cd TabThumbSwitcher-linux-gnome
./install.sh
```

### One-line Install
```bash
curl -fsSL https://raw.githubusercontent.com/ArnyClaire/TabThumbSwitcher/main/linux-gnome/install.sh | bash
```

On **GNOME Wayland**, log out and log back in once so GNOME Shell discovers and enables the newly installed extension.

## Preferences & Uninstall
- **Open Settings:** Click the tray icon → *Open Settings...*, or run:
  ```bash
  gnome-extensions prefs tabthumb-switcher@arnyclaire
  ```
- **Uninstall:**
  ```bash
  ./uninstall.sh
  ```
