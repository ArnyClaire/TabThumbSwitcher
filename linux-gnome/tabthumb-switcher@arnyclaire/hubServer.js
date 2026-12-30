import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';

export const HUB_PORT = 47891;
const MAX_PAYLOAD_BYTES = 16 * 1024 * 1024;
const ALLOWED_ORIGIN_PREFIXES = [
    'chrome-extension://',
    'extension://',
    'moz-extension://',
];

export function detectBrowserFromMetaWindow(metaWindow) {
    if (!metaWindow)
        return null;

    const candidates = [
        metaWindow.get_wm_class?.(),
        metaWindow.get_wm_class_instance?.(),
        metaWindow.get_gtk_application_id?.(),
    ];

    for (const raw of candidates) {
        if (!raw)
            continue;
        const lower = String(raw).toLowerCase();
        if (lower.includes('edge') || lower.includes('msedge'))
            return 'edge';
        if (lower.includes('chrome') || lower.includes('chromium'))
            return 'chrome';
    }
    return null;
}

export class BrowserHubServer {
    constructor({onClientsChanged, onThumbnailUpdated} = {}) {
        this._onClientsChanged = onClientsChanged ?? (() => {});
        this._onThumbnailUpdated = onThumbnailUpdated ?? (() => {});
        this._server = null;
        this._clients = new Map(); // clientId -> ConnectedClient
        this._tempCounter = 0;
        this._decoder = new TextDecoder('utf-8');
    }

    start() {
        if (this._server)
            return true;

        try {
            this._server = new Soup.Server();
            this._server.add_websocket_handler(
                '/ws',
                null,
                null,
                (_server, msg, _path, conn) => this._handleWebsocket(msg, conn)
            );
            this._server.listen_local(HUB_PORT, Soup.ServerListenOptions.IPV4_ONLY);
            console.log(`[tabthumb-switcher] WebSocket hub listening on ws://127.0.0.1:${HUB_PORT}/ws`);
            return true;
        } catch (err) {
            console.error(`[tabthumb-switcher] Failed to start WebSocket hub on port ${HUB_PORT}: ${err?.message ?? err}`);
            this.destroy();
            return false;
        }
    }

    destroy() {
        for (const client of this._clients.values()) {
            try {
                if (client.conn && client.conn.get_state() === Soup.WebsocketState.OPEN)
                    client.conn.close(Soup.WebsocketCloseCode.GOING_AWAY, 'shutdown');
            } catch (_e) {
                // Ignore close errors during teardown
            }
        }
        this._clients.clear();

        if (this._server) {
            try {
                this._server.disconnect();
            } catch (_e) {
                // Ignore
            }
            this._server = null;
        }
    }

    _handleWebsocket(msg, conn) {
        // Security: only accept browser extensions or local non-browser clients (no arbitrary web origins)
        const origin = msg?.get_request_headers?.()?.get_one('Origin');
        if (origin && origin.trim().length > 0) {
            const lowerOrigin = origin.trim().toLowerCase();
            const allowed = ALLOWED_ORIGIN_PREFIXES.some(p => lowerOrigin.startsWith(p));
            if (!allowed) {
                try {
                    conn.close(Soup.WebsocketCloseCode.POLICY_VIOLATION, 'Forbidden origin');
                } catch (_e) {
                    // Ignore
                }
                return;
            }
        }

        try {
            conn.set_max_incoming_payload_size(MAX_PAYLOAD_BYTES);
        } catch (_e) {
            // Older libsoup fallback
        }
        try {
            conn.set_keepalive_interval(30);
        } catch (_e) {
            // Optional
        }

        const tempId = `__tmp_${++this._tempCounter}`;
        const client = {
            clientId: tempId,
            browser: 'edge',
            focusedWindowId: -1,
            lastFocusTs: 0,
            windows: [],
            thumbnails: new Map(), // tabId -> Uint8Array
            favicons: new Map(),   // faviconKey -> Uint8Array
            conn,
            registeredKey: tempId,
        };
        this._clients.set(tempId, client);

        conn.connect('message', (_c, type, bytes) => {
            if (type !== Soup.WebsocketDataType.TEXT || !bytes)
                return;
            try {
                const raw = bytes.get_data();
                if (!raw || raw.length > MAX_PAYLOAD_BYTES)
                    return;
                const text = this._decoder.decode(raw);
                this._handleClientJson(client, text);
            } catch (_e) {
                // Ignore malformed payloads
            }
        });

        const onDisconnect = () => {
            const key = client.registeredKey;
            if (key && this._clients.get(key) === client)
                this._clients.delete(key);
            this._onClientsChanged();
        };

        conn.connect('closed', onDisconnect);
        conn.connect('error', () => {
            try {
                if (conn.get_state() === Soup.WebsocketState.OPEN)
                    conn.close(Soup.WebsocketCloseCode.ABNORMAL, 'error');
            } catch (_e) {
                // Ignore
            }
        });
    }

    _registerClientId(client, newId) {
        if (!newId || client.registeredKey === newId)
            return;
        if (client.registeredKey && this._clients.get(client.registeredKey) === client)
            this._clients.delete(client.registeredKey);
        client.clientId = newId;
        client.registeredKey = newId;
        this._clients.set(newId, client);
        this._onClientsChanged();
    }

    _handleClientJson(client, jsonText) {
        let root;
        try {
            root = JSON.parse(jsonText);
        } catch (_e) {
            return;
        }
        if (!root || typeof root.type !== 'string')
            return;

        if (typeof root.clientId === 'string' && root.clientId.trim().length > 0)
            this._registerClientId(client, root.clientId.trim());

        switch (root.type) {
            case 'ping':
                this._sendJson(client, {type: 'pong', ts: Date.now()});
                break;

            case 'focus':
                if (typeof root.browser === 'string')
                    client.browser = root.browser;
                if (Number.isFinite(Number(root.focusedWindowId)))
                    client.focusedWindowId = Number(root.focusedWindowId);
                if (Number.isFinite(Number(root.lastFocusTs)))
                    client.lastFocusTs = Number(root.lastFocusTs);
                break;

            case 'state': {
                if (typeof root.browser === 'string')
                    client.browser = root.browser;
                if (Number.isFinite(Number(root.focusedWindowId)))
                    client.focusedWindowId = Number(root.focusedWindowId);
                if (Number.isFinite(Number(root.lastFocusTs)))
                    client.lastFocusTs = Number(root.lastFocusTs);

                if (Array.isArray(root.windows)) {
                    client.windows = root.windows.map(w => ({
                        id: Number(w.id) || 0,
                        focused: !!w.focused,
                        left: Number(w.left) || 0,
                        top: Number(w.top) || 0,
                        width: Number(w.width) || 0,
                        height: Number(w.height) || 0,
                        state: typeof w.state === 'string' ? w.state : 'normal',
                        activeTitle: typeof w.activeTitle === 'string' ? w.activeTitle : '',
                        tabs: Array.isArray(w.tabs)
                            ? w.tabs.map(t => ({
                                id: Number(t.id) || 0,
                                title: typeof t.title === 'string' ? t.title : '',
                                url: typeof t.url === 'string' ? t.url : '',
                                domain: typeof t.domain === 'string' ? t.domain : '',
                                faviconKey: typeof t.faviconKey === 'string' ? t.faviconKey : '',
                                active: !!t.active,
                                pinned: !!t.pinned,
                                audible: !!t.audible,
                                discarded: !!t.discarded,
                                hasThumbnail: !!t.hasThumbnail,
                            }))
                            : [],
                    }));

                    // Prune thumbnails of closed tabs
                    const liveTabs = new Set();
                    for (const w of client.windows) {
                        for (const t of w.tabs)
                            liveTabs.add(t.id);
                    }
                    for (const tid of Array.from(client.thumbnails.keys())) {
                        if (!liveTabs.has(tid))
                            client.thumbnails.delete(tid);
                    }
                }

                if (root.favicons && typeof root.favicons === 'object') {
                    for (const [key, b64] of Object.entries(root.favicons)) {
                        if (typeof b64 === 'string' && b64.length > 0 && !client.favicons.has(key)) {
                            try {
                                const decoded = GLib.base64_decode(b64);
                                if (decoded && decoded.length > 0)
                                    client.favicons.set(key, decoded);
                            } catch (_e) {
                                // Ignore invalid base64
                            }
                        }
                    }
                }

                this._onClientsChanged();
                break;
            }

            case 'thumbnail': {
                const tabId = Number(root.tabId);
                if (Number.isFinite(tabId) && typeof root.data === 'string' && root.data.length > 0) {
                    try {
                        const decoded = GLib.base64_decode(root.data);
                        if (decoded && decoded.length > 0) {
                            client.thumbnails.set(tabId, decoded);
                            this._onThumbnailUpdated(client.clientId, tabId, decoded);
                        }
                    } catch (_e) {
                        // Ignore invalid base64
                    }
                }
                break;
            }

            case 'thumbnailBatch': {
                if (root.thumbnails && typeof root.thumbnails === 'object') {
                    let count = 0;
                    for (const [tidStr, b64] of Object.entries(root.thumbnails)) {
                        const tid = Number(tidStr);
                        if (Number.isFinite(tid) && typeof b64 === 'string' && b64.length > 0) {
                            try {
                                const decoded = GLib.base64_decode(b64);
                                if (decoded && decoded.length > 0) {
                                    client.thumbnails.set(tid, decoded);
                                    count++;
                                }
                            } catch (_e) {
                                // Ignore
                            }
                        }
                    }
                    if (count > 0)
                        this._onClientsChanged();
                }
                break;
            }
        }
    }

    _sendJson(client, payload) {
        if (!client?.conn)
            return false;
        try {
            if (client.conn.get_state() !== Soup.WebsocketState.OPEN)
                return false;
            client.conn.send_text(JSON.stringify(payload));
            return true;
        } catch (_e) {
            return false;
        }
    }

    getDetailedStats() {
        let edgeProfiles = 0;
        let chromeProfiles = 0;
        let totalTabs = 0;
        let totalThumbs = 0;

        for (const c of this._clients.values()) {
            if (!c.conn || c.conn.get_state() !== Soup.WebsocketState.OPEN)
                continue;
            if (c.registeredKey.startsWith('__tmp_'))
                continue;
            if (c.browser === 'edge')
                edgeProfiles++;
            else
                chromeProfiles++;
            for (const w of c.windows)
                totalTabs += w.tabs.length;
            totalThumbs += c.thumbnails.size;
        }

        return {edgeProfiles, chromeProfiles, totalTabs, totalThumbs};
    }

    getBestWindowForPreview() {
        let bestClient = null;
        let bestWindow = null;
        let bestScore = -Infinity;

        for (const client of this._clients.values()) {
            if (!client.conn || client.conn.get_state() !== Soup.WebsocketState.OPEN)
                continue;
            for (const win of client.windows) {
                if (!win.tabs || win.tabs.length === 0)
                    continue;
                const score = client.lastFocusTs + (win.focused ? 1_000_000 : 0) + win.tabs.length;
                if (score > bestScore) {
                    bestScore = score;
                    bestClient = client;
                    bestWindow = win;
                }
            }
        }

        if (!bestClient || !bestWindow)
            return null;

        return {
            clientId: bestClient.clientId,
            browser: bestClient.browser,
            window: bestWindow,
            thumbnails: bestClient.thumbnails,
            favicons: bestClient.favicons,
        };
    }

    resolveActiveWindow(metaWindow) {
        const targetBrowser = detectBrowserFromMetaWindow(metaWindow);
        if (!targetBrowser)
            return null;

        const fgTitle = (metaWindow.get_title?.() ?? '').toLowerCase();
        const fgRect = metaWindow.get_frame_rect?.() ?? {width: 0, height: 0};

        let bestClient = null;
        let bestWindow = null;
        let bestScore = -Infinity;

        for (const client of this._clients.values()) {
            if (!client.conn || client.conn.get_state() !== Soup.WebsocketState.OPEN)
                continue;
            if ((client.browser || '').toLowerCase() !== targetBrowser)
                continue;
            if (!client.windows || client.windows.length === 0)
                continue;

            for (const win of client.windows) {
                if (!win.tabs || win.tabs.length < 2)
                    continue;

                let score = 0;

                // Strongest signal: active tab title (or 24-char prefix) appears in foreground window title
                const activeTitle = (win.activeTitle || '').toLowerCase();
                if (activeTitle.length > 0 && fgTitle.length > 0) {
                    if (fgTitle.includes(activeTitle)) {
                        score += 10_000;
                    } else if (activeTitle.length > 24 && fgTitle.includes(activeTitle.slice(0, 24))) {
                        score += 8_000;
                    }
                }

                if (win.focused)
                    score += 2_000;
                if (win.id === client.focusedWindowId)
                    score += 1_000;

                // Bounds aspect/DPI ratio check
                if (win.width > 0 && win.height > 0 && fgRect.width > 0 && fgRect.height > 0) {
                    const rx = fgRect.width / win.width;
                    const ry = fgRect.height / win.height;
                    if (rx >= 0.85 && rx <= 2.6 && Math.abs(rx - ry) < 0.18)
                        score += 500;
                }

                // Tie-breaker: most recently focused browser profile
                score += Math.floor((client.lastFocusTs || 0) / 1000) % 1000;

                if (score > bestScore) {
                    bestScore = score;
                    bestClient = client;
                    bestWindow = win;
                }
            }
        }

        if (!bestClient || !bestWindow)
            return null;

        return {
            clientId: bestClient.clientId,
            browser: bestClient.browser,
            window: bestWindow,
            thumbnails: bestClient.thumbnails,
            favicons: bestClient.favicons,
        };
    }

    sendActivateTab(clientId, windowId, tabId) {
        const client = this._clients.get(clientId);
        if (!client)
            return false;
        return this._sendJson(client, {type: 'activateTab', windowId, tabId});
    }

    sendCloseTab(clientId, tabId) {
        const client = this._clients.get(clientId);
        if (!client)
            return false;
        return this._sendJson(client, {type: 'closeTab', tabId});
    }

    requestSyncAll() {
        for (const client of this._clients.values())
            this._sendJson(client, {type: 'requestSync'});
    }
}
