# Store Submission Guide (Microsoft Edge Add-ons & Chrome Web Store)

> **Repository chính thức:** `https://github.com/ArnyClaire/TabThumbSwitcher`
> **Privacy Policy URL:** `https://github.com/ArnyClaire/TabThumbSwitcher/blob/main/PRIVACY_POLICY.md`
> **Releases (Download Windows App):** `https://github.com/ArnyClaire/TabThumbSwitcher/releases/latest`

---

## 1. Single Purpose Description (Mục đích duy nhất)
> Switch browser tabs in Most-Recently-Used (MRU) order using `Ctrl+Tab` with a native Windows 11-style thumbnail grid overlay, paired with a lightweight local Windows companion app.

---

## 2. Store Listing Copy

### Short Summary (<= 132 characters)
- **EN:** Switch tabs in MRU order with Ctrl+Tab and Windows 11-style thumbnail previews (requires companion Windows app).
- **VI:** Chuyển tab theo thứ tự dùng gần nhất (MRU) bằng Ctrl+Tab kèm lưới thumbnail kiểu Windows 11 (cần cài kèm App Windows).

### Detailed Description (EN)
```text
TabThumb Switcher brings true Alt+Tab style Most-Recently-Used (MRU) tab switching with live visual thumbnail previews to Microsoft Edge and Google Chrome — built 100% on Manifest V3.

KEY FEATURES
• True Ctrl+Tab MRU order: Quickly tap Ctrl+Tab to toggle between your 2 most recent tabs with zero popup flicker, or hold Ctrl to open the visual thumbnail grid.
• Windows 11 native look & feel: Hardware-accelerated Acrylic backdrop, centered partial rows, crisp favicon & pin indicators, and full-height close buttons.
• Works everywhere: Because the overlay is rendered natively by the companion Windows app, it works seamlessly even on New Tab, PDFs, Settings, and internal browser pages.
• Multi-profile & multi-browser: One lightweight Windows tray app serves all Microsoft Edge and Google Chrome profiles simultaneously.
• Customizable: Adjust popup delay (0–400 ms), grid columns (3–6), card size, click-outside-to-cancel, and optional Smart Close (return to previous MRU tab when closing a tab).
• 100% Offline & Private: All thumbnails and tab lists stay strictly on your machine over localhost (127.0.0.1). Zero telemetry, zero external servers.

IMPORTANT — COMPANION WINDOWS APP REQUIRED
Because Chromium browsers prevent extensions from natively overriding the built-in Ctrl+Tab shortcut, TabThumb Switcher requires its lightweight, open-source companion Windows desktop app (Windows 10/11).
Download the companion app from our GitHub Releases page (link available right inside the extension popup).
```

---

## 3. Permission Justifications (Điền vào bảng câu hỏi Review)

| Permission | Justification (Copy-paste cho reviewer) |
| :--- | :--- |
| **`tabs`** | Required to track tab activation order (MRU), read tab titles/URLs/pinned/audible states, activate the user-selected tab, close tabs on user action, and capture visible tab previews. |
| **`<all_urls>` (host permission)** | Required exclusively by `chrome.tabs.captureVisibleTab()` to capture local thumbnail previews of the active tab across websites visited by the user. No content scripts are injected into any webpage, and no page DOM or user input is read. |
| **`storage`** | Used to persist the local MRU order and temporary thumbnail cache in `chrome.storage.session` across Service Worker restarts, and to save user settings (Smart Close preference, random local client ID) in `chrome.storage.local`. |
| **`alarms`** | Used as a lightweight periodic keep-alive to automatically reconnect the extension to the local Windows companion app if the companion app is started or restarted after the browser. |
| **`favicon`** | Used to fetch crisp local site icons via `/_favicon/` for display in the thumbnail cards without making external network requests. |

---

## 4. Privacy Questionnaire Answers
- **Does your extension use remote code?** → **No.** All JavaScript is bundled in the `.zip` package.
- **Does your extension collect or transmit user data?** → **No** (all processing is 100% local over loopback `127.0.0.1` with zero external servers; check the "certify data usage compliance" declarations).
- **Privacy Policy URL:** Link directly to your public GitHub `PRIVACY_POLICY.md` URL.

---

## 5. Notes for Store Reviewer (Mục "Notes for certification / reviewer")
```text
This Manifest V3 extension pairs with a lightweight, open-source Windows desktop companion app (source code and installer available at the Homepage / GitHub Releases URL).

Why a companion app is used:
Chromium restricts extensions from directly intercepting the Ctrl+Tab shortcut. The local Windows app intercepts Ctrl+Tab strictly when Edge/Chrome is focused and renders a native thumbnail switcher overlay using tab metadata and downscaled thumbnails synced strictly over localhost (ws://127.0.0.1:47891).

How to test:
1. Install the extension. Click its toolbar icon to verify it displays a friendly setup guide and download button when the Windows app is not running.
2. Install and run the Windows companion app from the GitHub Releases page.
3. Open 3+ tabs, visit them briefly so thumbnails are captured, then hold Ctrl+Tab to view the thumbnail grid and release Ctrl to switch tabs.
```

---

## 6. Store Visual Assets Checklist
- [x] Extension Icons (`16`, `32`, `48`, `128` px) — `extension/icons/`
- [x] Microsoft Edge Store Logo (`300 × 300` px) — `store-assets/logo-300x300.png`
- [x] Small Promo Tile (`440 × 280` px) — `store-assets/promo-tile-440x280.png`
- [x] Large / Marquee Promo Tile (`1400 × 560` px) — `store-assets/promo-marquee-1400x560.png`
- [x] Screenshots (`1280 × 800` px, 3 ảnh) — `store-assets/screenshot-*.png`
