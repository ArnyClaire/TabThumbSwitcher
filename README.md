<p align="center">
  <img src="store-assets/promo-marquee-1400x560.png" alt="TabThumb Switcher" width="100%" />
</p>

<h1 align="center">TabThumb Switcher</h1>

<p align="center">
  <a href="https://microsoftedge.microsoft.com/addons/detail/tabthumb-switcher/plbfonlahdghgaihigkkecgafhggnech">
    <img src="https://img.shields.io/badge/Microsoft%20Edge%20Add--ons-Install-0078D7?style=for-the-badge&logo=microsoftedge&logoColor=white" alt="Install on Microsoft Edge Add-ons" />
  </a>
  <a href="https://arnyclaire.github.io/TabThumbSwitcher/?os=windows#install">
    <img src="https://img.shields.io/badge/Windows%2010%2F11-Download%20App-22C55E?style=for-the-badge&logo=windows11&logoColor=white" alt="Download Windows Companion App" />
  </a>
  <a href="https://arnyclaire.github.io/TabThumbSwitcher/?os=linux#install">
    <img src="https://img.shields.io/badge/Linux%20(GNOME)-Download%20Companion-E95420?style=for-the-badge&logo=ubuntu&logoColor=white" alt="Download Linux Companion" />
  </a>
</p>

<p align="center">
  True <strong>Most-Recently-Used (MRU) <code>Ctrl + Tab</code></strong> switching with native <strong>Windows 11 Alt + Tab-style thumbnail previews</strong> for <strong>Microsoft Edge</strong> and <strong>Google Chrome</strong> on <strong>Windows 10/11</strong> and <strong>Linux (GNOME)</strong> — built 100% on <strong>Manifest V3</strong>.
</p>

## Key Features
- **True `Ctrl + Tab` MRU order:** Quickly tap `Ctrl + Tab` (< 120 ms, customizable `0–400 ms`) to swap between your 2 latest tabs with zero popup flicker, or hold `Ctrl` to browse the visual thumbnail grid.
- **Native Look & Feel on Windows & Linux:** Hardware-accelerated Windows 11 Acrylic overlay on Windows, and native GNOME Shell 46–51 Wayland/X11 overlay on Linux — centered partial rows, crisp favicon & pin indicators, flush close buttons, tray menu, and click-outside-to-cancel.
- **Works Everywhere:** Because the overlay is rendered natively by the companion, it works seamlessly on New Tab, PDFs, Settings, `edge://`, and `chrome://` pages.
- **OS-Aware Extension Popup:** Automatically detects Windows or Linux via `chrome.runtime.getPlatformInfo()` and guides you straight to the right companion installer.
- **One Lightweight Companion for All Profiles:** Serves all Microsoft Edge and Google Chrome profiles simultaneously, with live **English / Tiếng Việt** language switching.
- **100% Offline & Private:** Communicates strictly over localhost (`127.0.0.1`). Zero telemetry, zero external servers. See [PRIVACY_POLICY.md](PRIVACY_POLICY.md).

## Screenshots

<p align="center">
  <img src="store-assets/screenshot-1-thumbnail-grid-1280x800.png" alt="Thumbnail Grid" width="49%" />
  <img src="store-assets/screenshot-2-settings-1280x800.png" alt="Windows 11 Settings" width="49%" />
</p>

## Installation
1. **Install the Browser Extension:**
   - **Microsoft Edge:** Install directly from [Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/tabthumb-switcher/plbfonlahdghgaihigkkecgafhggnech).
   - **Google Chrome:** Download `TabThumbSwitcher-extension-v1.1.0.zip` from Releases (or clone this repo) and load via `chrome://extensions` → Developer Mode → *Load unpacked*.
2. **Install the Companion for your OS:**
   - **Windows 10/11:** Download and run `TabThumbSwitcher-Setup-v1.1.0.exe` from [GitHub Releases](https://github.com/ArnyClaire/TabThumbSwitcher/releases/latest) *(standalone installer — no Admin privileges or .NET runtime install required)*.
   - **Linux (GNOME Shell 46–51, Wayland & X11):** Run the one-line installer (or extract `TabThumbSwitcher-linux-gnome-v1.1.0.zip` and run `./install.sh`):
     ```bash
     curl -fsSL https://raw.githubusercontent.com/ArnyClaire/TabThumbSwitcher/main/linux-gnome/install.sh | bash
     ```
     *(No root privileges or `keyd` required. On GNOME Wayland, log out and log back in once so GNOME Shell activates the new extension.)*

## Keyboard Shortcuts (while holding `Ctrl`)
| Shortcut | Action |
| :--- | :--- |
| `Ctrl + Tab` / `→` | Next most-recently-used tab |
| `Ctrl + Shift + Tab` / `←` | Previous tab |
| `↑` / `↓` | Move up / down in grid |
| Release `Ctrl` / `Enter` / Click | Switch to selected tab |
| `Del` / `W` / Middle-click / `×` | Close selected tab |
| `Esc` / Click outside | Cancel without switching |

## Build from Source

### Windows (Extension + Windows App + Linux Companion ZIP)
Requirements: Windows 10/11, [.NET 10 SDK](https://dotnet.microsoft.com/), and optionally [Inno Setup 6](https://jrsoftware.org/isinfo.php).
```powershell
.\scripts\build-release.ps1 -SelfContained
```

### Linux (Extension + Linux GNOME Companion ZIP)
Requirements: `glib-compile-schemas` (`libglib2.0-bin` / `glib2`), `python3` or `zip`, and optionally `node` for JS syntax validation.
```bash
./scripts/build-release.sh
```

## License
[MIT](LICENSE)
