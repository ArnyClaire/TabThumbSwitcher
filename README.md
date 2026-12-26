<p align="center">
  <img src="store-assets/promo-marquee-1400x560.png" alt="TabThumb Switcher" width="100%" />
</p>

# TabThumb Switcher

True **Most-Recently-Used (MRU) `Ctrl + Tab`** switching with native **Windows 11 Alt + Tab-style thumbnail previews** for **Microsoft Edge** and **Google Chrome** — built 100% on **Manifest V3**.

## Key Features
- **True `Ctrl + Tab` MRU order:** Quickly tap `Ctrl + Tab` (< 120 ms, customizable `0–400 ms`) to swap between your 2 latest tabs with zero popup flicker, or hold `Ctrl` to browse the visual thumbnail grid.
- **Native Windows 11 Look & Feel:** Hardware-accelerated Acrylic backdrop, centered partial rows, crisp favicon & pin indicators, full-height flush Windows 11 close buttons, and click-outside-to-cancel.
- **Works Everywhere:** Because the overlay is rendered natively by the Windows companion app, it works seamlessly on New Tab, PDFs, Settings, `edge://`, and `chrome://` pages.
- **One Lightweight App for All Profiles:** Serves all Microsoft Edge and Google Chrome profiles simultaneously.
- **100% Offline & Private:** Communicates strictly over localhost (`127.0.0.1`). Zero telemetry, zero external servers. See [PRIVACY_POLICY.md](PRIVACY_POLICY.md).

## Screenshots

<p align="center">
  <img src="store-assets/screenshot-1-thumbnail-grid-1280x800.png" alt="Thumbnail Grid" width="49%" />
  <img src="store-assets/screenshot-2-settings-1280x800.png" alt="Windows 11 Settings" width="49%" />
</p>

## Installation
1. **Install the Windows Companion App:** Download and run `TabThumbSwitcher-Setup-v1.0.0.exe` from [GitHub Releases](https://github.com/ArnyClaire/TabThumbSwitcher/releases/latest) *(no Admin privileges or .NET install required)*.
2. **Install the Browser Extension:** Install from Microsoft Edge Add-ons / Chrome Web Store (or load the `extension/` folder via Developer Mode → Load unpacked).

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
