<p align="center">
  <img src="store-assets/promo-marquee-1400x560.png" alt="TabThumb Switcher" width="100%" />
</p>

<h1 align="center">TabThumb Switcher</h1>

<p align="center">
  <a href="https://microsoftedge.microsoft.com/addons/detail/tabthumb-switcher/plbfonlahdghgaihigkkecgafhggnech">
    <img src="https://img.shields.io/badge/Microsoft%20Edge%20Add--ons-Install-0078D7?style=for-the-badge&logo=microsoftedge&logoColor=white" alt="Install on Microsoft Edge Add-ons" />
  </a>
  <a href="https://github.com/ArnyClaire/TabThumbSwitcher/releases/latest">
    <img src="https://img.shields.io/badge/Windows%2010%2F11-Download%20App-22C55E?style=for-the-badge&logo=windows11&logoColor=white" alt="Download Windows Companion App" />
  </a>
</p>

<p align="center">
  True <strong>Most-Recently-Used (MRU) <code>Ctrl + Tab</code></strong> switching with native <strong>Windows 11 Alt + Tab-style thumbnail previews</strong> for <strong>Microsoft Edge</strong> and <strong>Google Chrome</strong> — built 100% on <strong>Manifest V3</strong>.
</p>

## Key Features
- **True `Ctrl + Tab` MRU order:** Quickly tap `Ctrl + Tab` (< 120 ms, customizable `0–400 ms`) to swap between your 2 latest tabs with zero popup flicker, or hold `Ctrl` to browse the visual thumbnail grid.
- **Native Windows 11 Look & Feel:** Hardware-accelerated Acrylic backdrop, centered partial rows, crisp favicon & pin indicators, full-height flush Windows 11 close buttons, native Acrylic tray menu, and click-outside-to-cancel.
- **Works Everywhere:** Because the overlay is rendered natively by the Windows companion app, it works seamlessly on New Tab, PDFs, Settings, `edge://`, and `chrome://` pages.
- **One Lightweight App for All Profiles:** Serves all Microsoft Edge and Google Chrome profiles simultaneously, with live **English / Tiếng Việt** language switching.
- **100% Offline & Private:** Communicates strictly over localhost (`127.0.0.1`). Zero telemetry, zero external servers. See [PRIVACY_POLICY.md](PRIVACY_POLICY.md).

## Screenshots

<p align="center">
  <img src="store-assets/screenshot-1-thumbnail-grid-1280x800.png" alt="Thumbnail Grid" width="49%" />
  <img src="store-assets/screenshot-2-settings-1280x800.png" alt="Windows 11 Settings" width="49%" />
</p>

## Installation
1. **Install the Browser Extension:**
   - **Microsoft Edge:** Install directly from [Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/tabthumb-switcher/plbfonlahdghgaihigkkecgafhggnech).
   - **Google Chrome:** Download `TabThumbSwitcher-extension-v1.0.0.zip` from Releases (or clone this repo) and load via `chrome://extensions` → Developer Mode → *Load unpacked*.
2. **Install the Windows Companion App:**
   - Download and run `TabThumbSwitcher-Setup-v1.0.0.exe` from [GitHub Releases](https://github.com/ArnyClaire/TabThumbSwitcher/releases/latest) *(standalone installer — no Admin privileges or .NET runtime install required)*.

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
Requirements: Windows 10/11, [.NET 10 SDK](https://dotnet.microsoft.com/), and optionally [Inno Setup 6](https://jrsoftware.org/isinfo.php).

```powershell
# Build Extension Store ZIP + Windows Portable ZIP + Setup .exe
.\scripts\build-release.ps1 -SelfContained
```

## License
[MIT](LICENSE)
