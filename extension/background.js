'use strict';

const WS_URL = 'ws://127.0.0.1:47891/ws';
const HEARTBEAT_MS = 20000;
const RECONNECT_MIN_MS = 1200;
const RECONNECT_MAX_MS = 5000;
const MIN_CAPTURE_INTERVAL_MS = 650;
const THUMB_MAX_WIDTH = 480;
const THUMB_QUALITY = 0.78;
const MAX_CACHED_THUMBS = 50;
const MAX_CACHED_FAVICONS = 120;

const BROWSER_NAME = navigator.userAgent.includes('Edg/') ? 'edge' : 'chrome';

let clientId = null;
let ws = null;
let wsConnected = false;
let reconnectTimer = null;
let reconnectDelay = RECONNECT_MIN_MS;
let heartbeatTimer = null;

// Per-window MRU tab ID order: Map<windowId, number[]>
let mruByWindow = new Map();
let focusedWindowId = chrome.windows.WINDOW_ID_NONE;
let lastFocusTs = 0;

// Caches in RAM (backed up to storage.session)
let thumbCache = new Map();     // tabId -> base64 jpeg (no data: prefix)
let faviconCache = new Map();   // origin/key -> base64 png (no data: prefix)
let lastCaptureByWindow = new Map();
let captureTimers = new Map();  // tabId -> timeoutId
let syncDebounceTimer = null;
let smartCloseEnabled = false;
let isInitialized = false;

// ---------------------------------------------------------------------------
// Initialization & Persistence
// ---------------------------------------------------------------------------

async function init() {
  if (isInitialized) return;
  isInitialized = true;

  const local = await chrome.storage.local.get(['clientId', 'smartCloseEnabled']);
  if (local.clientId) {
    clientId = local.clientId;
  } else {
    clientId = crypto.randomUUID();
    await chrome.storage.local.set({ clientId });
  }
  smartCloseEnabled = local.smartCloseEnabled === true;

  // Restore session state if SW restarted
  try {
    const sess = await chrome.storage.session.get(['mruByWindow', 'thumbCache']);
    if (sess.mruByWindow && typeof sess.mruByWindow === 'object') {
      for (const [winIdStr, ids] of Object.entries(sess.mruByWindow)) {
        if (Array.isArray(ids)) {
          mruByWindow.set(Number(winIdStr), ids);
        }
      }
    }
    if (sess.thumbCache && typeof sess.thumbCache === 'object') {
      for (const [tabIdStr, b64] of Object.entries(sess.thumbCache)) {
        if (typeof b64 === 'string') {
          thumbCache.set(Number(tabIdStr), b64);
        }
      }
    }
  } catch (_) {}

  await reconcileAllWindows();

  // Keep-alive alarm (wakes SW if ever suspended or app restarted)
  try {
    await chrome.alarms.create('tabthumb-keepalive', { periodInMinutes: 0.5 });
  } catch (_) {
    try {
      await chrome.alarms.create('tabthumb-keepalive', { periodInMinutes: 1 });
    } catch (_) {}
  }

  connectWebSocket();
}

async function persistSession() {
  try {
    const mruObj = {};
    for (const [winId, ids] of mruByWindow.entries()) {
      mruObj[winId] = ids;
    }
    // Prune thumb cache to MAX_CACHED_THUMBS
    while (thumbCache.size > MAX_CACHED_THUMBS) {
      const oldestKey = thumbCache.keys().next().value;
      thumbCache.delete(oldestKey);
    }
    const thumbObj = {};
    for (const [tabId, b64] of thumbCache.entries()) {
      thumbObj[tabId] = b64;
    }
    await chrome.storage.session.set({ mruByWindow: mruObj, thumbCache: thumbObj });
  } catch (_) {}
}

async function reconcileAllWindows() {
  const windows = await chrome.windows.getAll({ populate: true, windowTypes: ['normal'] });
  const liveWinIds = new Set();
  const liveTabIds = new Set();

  for (const win of windows) {
    liveWinIds.add(win.id);
    if (win.focused) {
      focusedWindowId = win.id;
      lastFocusTs = Date.now();
    }
    const tabs = win.tabs || [];
    const tabMap = new Map();
    let activeTabId = null;
    for (const t of tabs) {
      tabMap.set(t.id, t);
      liveTabIds.add(t.id);
      if (t.active) activeTabId = t.id;
    }

    const existing = (mruByWindow.get(win.id) || []).filter((id) => tabMap.has(id));
    const existingSet = new Set(existing);
    for (const t of tabs) {
      if (!existingSet.has(t.id)) {
        existing.push(t.id);
      }
    }
    if (activeTabId !== null) {
      const idx = existing.indexOf(activeTabId);
      if (idx > 0) existing.splice(idx, 1);
      if (existing[0] !== activeTabId) existing.unshift(activeTabId);
    }
    mruByWindow.set(win.id, existing);

    if (activeTabId !== null && win.focused) {
      scheduleCapture(win.id, activeTabId, 300);
    }
  }

  for (const winId of Array.from(mruByWindow.keys())) {
    if (!liveWinIds.has(winId)) mruByWindow.delete(winId);
  }
  for (const tabId of Array.from(thumbCache.keys())) {
    if (!liveTabIds.has(tabId)) thumbCache.delete(tabId);
  }

  await persistSession();
}

// ---------------------------------------------------------------------------
// Badge & Connection Status
// ---------------------------------------------------------------------------

function updateBadge(connected) {
  try {
    if (connected) {
      chrome.action.setBadgeText({ text: '' });
    } else {
      chrome.action.setBadgeText({ text: '!' });
      chrome.action.setBadgeBackgroundColor({ color: '#D97706' });
    }
  } catch (_) {}
}

// ---------------------------------------------------------------------------
// WebSocket Connection to Local Companion App (Windows / Linux)
// ---------------------------------------------------------------------------

function connectWebSocket() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }

  try {
    ws = new WebSocket(WS_URL);
  } catch (_) {
    scheduleReconnect();
    return;
  }

  ws.onopen = async () => {
    wsConnected = true;
    reconnectDelay = RECONNECT_MIN_MS;
    updateBadge(true);
    startHeartbeat();

    await reconcileAllWindows();
    await sendFullState(true);
  };

  ws.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data);
      handleNativeMessage(msg);
    } catch (_) {}
  };

  ws.onerror = () => {
    // onclose will follow
  };

  ws.onclose = () => {
    wsConnected = false;
    ws = null;
    stopHeartbeat();
    updateBadge(false);
    scheduleReconnect();
  };
}

function scheduleReconnect() {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectWebSocket();
  }, reconnectDelay);
  reconnectDelay = Math.min(RECONNECT_MAX_MS, Math.round(reconnectDelay * 1.4));
}

function startHeartbeat() {
  stopHeartbeat();
  heartbeatTimer = setInterval(() => {
    sendJson({ type: 'ping', clientId, ts: Date.now() });
  }, HEARTBEAT_MS);
}

function stopHeartbeat() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

function sendJson(obj) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  try {
    ws.send(JSON.stringify(obj));
    return true;
  } catch (_) {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Incoming Commands from Local Companion App
// ---------------------------------------------------------------------------

async function handleNativeMessage(msg) {
  if (!msg || !msg.type) return;

  switch (msg.type) {
    case 'pong':
      break;

    case 'activateTab': {
      const tabId = Number(msg.tabId);
      const windowId = Number(msg.windowId);
      if (!Number.isFinite(tabId)) return;
      try {
        await chrome.tabs.update(tabId, { active: true });
        if (Number.isFinite(windowId) && windowId > 0) {
          // Ensure window is focused only if not already focused
          if (focusedWindowId !== windowId) {
            await chrome.windows.update(windowId, { focused: true });
          }
        }
      } catch (_) {
        // Tab might have been closed right before switch; resync state
        await reconcileAllWindows();
        await sendFullState(false);
      }
      break;
    }

    case 'closeTab': {
      const tabId = Number(msg.tabId);
      if (!Number.isFinite(tabId)) return;
      try {
        await chrome.tabs.remove(tabId);
      } catch (_) {
        await reconcileAllWindows();
        await sendFullState(false);
      }
      break;
    }

    case 'requestSync': {
      await reconcileAllWindows();
      await sendFullState(true);
      break;
    }
  }
}

// ---------------------------------------------------------------------------
// State Sync & Favicon Helper
// ---------------------------------------------------------------------------

function scheduleStateSync(delayMs = 50) {
  if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
  syncDebounceTimer = setTimeout(() => {
    syncDebounceTimer = null;
    sendFullState(false);
  }, delayMs);
}

async function getFaviconBase64(pageUrl) {
  if (!pageUrl || pageUrl.startsWith('chrome://') || pageUrl.startsWith('edge://') || pageUrl.startsWith('about:')) {
    return null;
  }
  let cacheKey;
  try {
    const u = new URL(pageUrl);
    cacheKey = u.origin;
  } catch (_) {
    return null;
  }

  if (faviconCache.has(cacheKey)) {
    return faviconCache.get(cacheKey);
  }

  try {
    const iconUrl = chrome.runtime.getURL(`/_favicon/?pageUrl=${encodeURIComponent(pageUrl)}&size=32`);
    const resp = await fetch(iconUrl);
    if (!resp.ok) return null;
    const blob = await resp.blob();
    if (blob.size < 20 || blob.size > 30000) return null;
    const b64 = await blobToBase64(blob);
    if (faviconCache.size >= MAX_CACHED_FAVICONS) {
      const oldest = faviconCache.keys().next().value;
      faviconCache.delete(oldest);
    }
    faviconCache.set(cacheKey, b64);
    return b64;
  } catch (_) {
    return null;
  }
}

async function sendFullState(includeAllThumbnails) {
  if (!wsConnected) return;

  let windows;
  try {
    windows = await chrome.windows.getAll({ populate: true, windowTypes: ['normal'] });
  } catch (_) {
    return;
  }

  const windowPayloads = [];
  const faviconsToSend = {};

  for (const win of windows) {
    const tabs = win.tabs || [];
    const tabMap = new Map(tabs.map((t) => [t.id, t]));
    let order = mruByWindow.get(win.id) || [];
    order = order.filter((id) => tabMap.has(id));
    const orderSet = new Set(order);
    for (const t of tabs) {
      if (!orderSet.has(t.id)) order.push(t.id);
    }
    // Make sure active tab is at index 0
    const activeTab = tabs.find((t) => t.active);
    if (activeTab) {
      const idx = order.indexOf(activeTab.id);
      if (idx > 0) order.splice(idx, 1);
      if (order[0] !== activeTab.id) order.unshift(activeTab.id);
    }
    mruByWindow.set(win.id, order);

    const orderedTabs = [];
    for (const tid of order) {
      const t = tabMap.get(tid);
      if (!t) continue;
      let domain = '';
      let faviconKey = '';
      try {
        const u = new URL(t.url || t.pendingUrl || '');
        domain = u.hostname || u.protocol.replace(':', '');
        faviconKey = u.origin;
      } catch (_) {
        domain = '';
      }

      if (faviconKey && !faviconsToSend[faviconKey]) {
        const fb64 = await getFaviconBase64(t.url || t.pendingUrl || '');
        if (fb64) faviconsToSend[faviconKey] = fb64;
      }

      orderedTabs.push({
        id: t.id,
        title: t.title || domain || 'New Tab',
        url: t.url || t.pendingUrl || '',
        domain,
        faviconKey,
        active: !!t.active,
        pinned: !!t.pinned,
        audible: !!t.audible,
        discarded: !!t.discarded,
        hasThumbnail: thumbCache.has(t.id),
      });
    }

    windowPayloads.push({
      id: win.id,
      focused: !!win.focused,
      left: win.left ?? 0,
      top: win.top ?? 0,
      width: win.width ?? 0,
      height: win.height ?? 0,
      state: win.state || 'normal',
      activeTitle: activeTab ? (activeTab.title || '') : '',
      tabs: orderedTabs,
    });
  }

  sendJson({
    type: 'state',
    clientId,
    browser: BROWSER_NAME,
    focusedWindowId,
    lastFocusTs,
    windows: windowPayloads,
    favicons: faviconsToSend,
  });

  if (includeAllThumbnails && thumbCache.size > 0) {
    const batch = {};
    for (const [tid, b64] of thumbCache.entries()) {
      batch[tid] = b64;
    }
    sendJson({
      type: 'thumbnailBatch',
      clientId,
      thumbnails: batch,
    });
  }
}

// ---------------------------------------------------------------------------
// Thumbnail Capture (OffscreenCanvas downscaling in MV3 SW)
// ---------------------------------------------------------------------------

function scheduleCapture(windowId, tabId, delayMs = 350) {
  if (captureTimers.has(tabId)) {
    clearTimeout(captureTimers.get(tabId));
  }
  const timerId = setTimeout(() => {
    captureTimers.delete(tabId);
    captureTabThumbnail(windowId, tabId);
  }, delayMs);
  captureTimers.set(tabId, timerId);
}

async function captureTabThumbnail(windowId, tabId) {
  const now = Date.now();
  const lastCap = lastCaptureByWindow.get(windowId) || 0;
  if (now - lastCap < MIN_CAPTURE_INTERVAL_MS) {
    scheduleCapture(windowId, tabId, MIN_CAPTURE_INTERVAL_MS - (now - lastCap) + 60);
    return;
  }

  let tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch (_) {
    return;
  }
  if (!tab || !tab.active || tab.windowId !== windowId) return;

  const url = tab.url || '';
  if (
    !url ||
    url.startsWith('chrome://') ||
    url.startsWith('edge://') ||
    url.startsWith('chrome-extension://') ||
    url.startsWith('extension://') ||
    url.startsWith('about:') ||
    url.startsWith('devtools://')
  ) {
    return;
  }

  let win;
  try {
    win = await chrome.windows.get(windowId);
    if (!win || win.state === 'minimized') return;
  } catch (_) {
    return;
  }

  lastCaptureByWindow.set(windowId, Date.now());

  let dataUrl;
  try {
    dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'jpeg', quality: 80 });
  } catch (_) {
    // Restricted page (e.g. Web Store, PDF or transitioning) — silently ignore
    return;
  }
  if (!dataUrl) return;

  try {
    const b64 = await resizeDataUrlToJpegBase64(dataUrl, THUMB_MAX_WIDTH, THUMB_QUALITY);
    if (!b64) return;

    // Refresh LRU order in thumbCache
    thumbCache.delete(tabId);
    thumbCache.set(tabId, b64);
    while (thumbCache.size > MAX_CACHED_THUMBS) {
      const oldest = thumbCache.keys().next().value;
      thumbCache.delete(oldest);
    }

    sendJson({
      type: 'thumbnail',
      clientId,
      tabId,
      data: b64,
    });

    persistSession();
  } catch (_) {}
}

async function resizeDataUrlToJpegBase64(dataUrl, maxWidth, quality) {
  const resp = await fetch(dataUrl);
  const srcBlob = await resp.blob();
  const bitmap = await createImageBitmap(srcBlob);

  const srcW = bitmap.width;
  const srcH = bitmap.height;
  if (!srcW || !srcH) {
    bitmap.close();
    return null;
  }

  const targetW = Math.min(maxWidth, srcW);
  const targetH = Math.max(1, Math.round((srcH * targetW) / srcW));

  const canvas = new OffscreenCanvas(targetW, targetH);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0, targetW, targetH);
  bitmap.close();

  const outBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
  return await blobToBase64(outBlob);
}

async function blobToBase64(blob) {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

// ---------------------------------------------------------------------------
// Browser Event Listeners
// ---------------------------------------------------------------------------

chrome.tabs.onActivated.addListener(async ({ tabId, windowId }) => {
  await init();
  connectWebSocket();

  const order = mruByWindow.get(windowId) || [];
  const idx = order.indexOf(tabId);
  if (idx !== -1) order.splice(idx, 1);
  order.unshift(tabId);
  mruByWindow.set(windowId, order);
  focusedWindowId = windowId;
  lastFocusTs = Date.now();

  await persistSession();
  await sendFullState(false);

  // Capture early + capture again after SPA settle
  scheduleCapture(windowId, tabId, 300);
  setTimeout(() => {
    captureTabThumbnail(windowId, tabId);
  }, 1500);
});

chrome.tabs.onCreated.addListener(async (tab) => {
  await init();
  connectWebSocket();

  const order = mruByWindow.get(tab.windowId) || [];
  if (!order.includes(tab.id)) {
    if (tab.active) {
      order.unshift(tab.id);
    } else {
      order.splice(Math.min(1, order.length), 0, tab.id);
    }
    mruByWindow.set(tab.windowId, order);
  }
  persistSession();
  scheduleStateSync(80);
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  await init();
  if (changeInfo.status === 'complete' && tab.active) {
    scheduleCapture(tab.windowId, tabId, 400);
  }
  if (
    changeInfo.title !== undefined ||
    changeInfo.url !== undefined ||
    changeInfo.favIconUrl !== undefined ||
    changeInfo.pinned !== undefined ||
    changeInfo.audible !== undefined ||
    changeInfo.status === 'complete'
  ) {
    scheduleStateSync(120);
  }
});

chrome.tabs.onRemoved.addListener(async (tabId, removeInfo) => {
  await init();
  const { windowId, isWindowClosing } = removeInfo;
  thumbCache.delete(tabId);
  if (captureTimers.has(tabId)) {
    clearTimeout(captureTimers.get(tabId));
    captureTimers.delete(tabId);
  }

  if (isWindowClosing) {
    mruByWindow.delete(windowId);
  } else {
    const order = mruByWindow.get(windowId) || [];
    const wasActive = order[0] === tabId;
    const idx = order.indexOf(tabId);
    if (idx !== -1) order.splice(idx, 1);
    mruByWindow.set(windowId, order);

    // Optional Smart Close: return to previous MRU tab
    if (smartCloseEnabled && wasActive && order.length > 0) {
      try {
        await chrome.tabs.update(order[0], { active: true });
      } catch (_) {}
    }
  }

  persistSession();
  scheduleStateSync(60);
});

chrome.tabs.onAttached.addListener(async (tabId, attachInfo) => {
  await init();
  const order = mruByWindow.get(attachInfo.newWindowId) || [];
  if (!order.includes(tabId)) {
    order.unshift(tabId);
    mruByWindow.set(attachInfo.newWindowId, order);
  }
  persistSession();
  scheduleStateSync(80);
});

chrome.tabs.onDetached.addListener(async (tabId, detachInfo) => {
  await init();
  const order = mruByWindow.get(detachInfo.oldWindowId) || [];
  const idx = order.indexOf(tabId);
  if (idx !== -1) order.splice(idx, 1);
  mruByWindow.set(detachInfo.oldWindowId, order);
  persistSession();
  scheduleStateSync(80);
});

chrome.windows.onFocusChanged.addListener(async (windowId) => {
  await init();
  connectWebSocket();
  if (windowId !== chrome.windows.WINDOW_ID_NONE) {
    focusedWindowId = windowId;
    lastFocusTs = Date.now();
    sendJson({
      type: 'focus',
      clientId,
      browser: BROWSER_NAME,
      focusedWindowId,
      lastFocusTs,
    });
    scheduleStateSync(40);
  }
});

chrome.windows.onRemoved.addListener(async (windowId) => {
  await init();
  mruByWindow.delete(windowId);
  if (focusedWindowId === windowId) {
    focusedWindowId = chrome.windows.WINDOW_ID_NONE;
  }
  persistSession();
  scheduleStateSync(80);
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'tabthumb-keepalive') {
    await init();
    if (!wsConnected) {
      connectWebSocket();
    } else {
      sendJson({ type: 'ping', clientId, ts: Date.now() });
    }
  }
});

chrome.runtime.onInstalled.addListener(() => {
  init();
});

chrome.runtime.onStartup.addListener(() => {
  init();
});

// Popup communication
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'getStatus') {
    let tabCount = 0;
    for (const ids of mruByWindow.values()) tabCount += ids.length;
    sendResponse({
      connected: wsConnected,
      browser: BROWSER_NAME,
      tabCount,
      thumbCount: thumbCache.size,
      smartCloseEnabled,
    });
    return true;
  }
  if (msg?.type === 'forceSync') {
    (async () => {
      connectWebSocket();
      await reconcileAllWindows();
      await sendFullState(true);
      sendResponse({ ok: true, connected: wsConnected });
    })();
    return true;
  }
  if (msg?.type === 'setSmartClose') {
    smartCloseEnabled = !!msg.enabled;
    chrome.storage.local.set({ smartCloseEnabled });
    sendResponse({ ok: true });
    return true;
  }
});

init();
