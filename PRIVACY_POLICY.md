# Privacy Policy — TabThumb Switcher

**Last updated:** December 30, 2026

TabThumb Switcher ("the Extension") and its companion desktop applications ("TabThumb Switcher for Windows" and "TabThumb Switcher Linux GNOME Companion") are designed with a **100% local, offline-first** architecture.

## 1. Data Collection
**We do not collect, transmit, store, sell, or share any personal data or browsing data on external servers.**

- No analytics, telemetry, crash reporting, or third-party tracking scripts are used.
- No account or sign-in is required.
- No remote servers are contacted at any time.

## 2. How Data Is Processed Locally
To display a visual `Ctrl+Tab` thumbnail switcher in Most-Recently-Used (MRU) order, the Extension accesses the following data **strictly on your local device**:

- **Open tab metadata** (tab title, URL, favicon, pinned/audible status, window bounds, and activation order): kept in local memory and `chrome.storage.session`, sent solely over the loopback interface (`ws://127.0.0.1:47891`) to the local companion application running on the same computer.
- **Tab preview thumbnails**: captured locally via `chrome.tabs.captureVisibleTab`, downscaled locally in memory, cached temporarily in RAM / `chrome.storage.session`, and immediately deleted when a tab or browser session closes.
- **User preferences** (e.g., Smart Close toggle, unique local client ID, overlay layout/delay settings): stored locally in `chrome.storage.local`, `%LOCALAPPDATA%\TabThumbSwitcher\settings.json` (Windows), or local GNOME GSettings (Linux).
- **Platform detection**: `chrome.runtime.getPlatformInfo()` is read strictly locally inside the extension popup to display the matching Windows or Linux setup link.

## 3. Local Security
The local WebSocket server binds exclusively to `127.0.0.1` (not accessible from your LAN or the internet) and rejects connections from arbitrary web origins (only allowing browser extension origins).

## 4. Contact
If you have questions about this Privacy Policy, please open an issue on the project's GitHub repository.
