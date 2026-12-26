'use strict';

const DOWNLOAD_RELEASES_URL = 'https://github.com/ArnyClaire/TabThumbSwitcher/releases/latest';

const statusDot = document.getElementById('statusDot');
const statusText = document.getElementById('statusText');
const browserVal = document.getElementById('browserVal');
const tabsVal = document.getElementById('tabsVal');
const thumbsVal = document.getElementById('thumbsVal');
const setupCard = document.getElementById('setupCard');
const downloadBtn = document.getElementById('downloadBtn');
const smartCloseEl = document.getElementById('smartClose');
const syncBtn = document.getElementById('syncBtn');
const verTag = document.getElementById('verTag');

let isConnected = false;

function t(key, fallback = '') {
  try {
    return chrome.i18n.getMessage(key) || fallback;
  } catch (_) {
    return fallback;
  }
}

function applyI18n() {
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    const msg = t(key);
    if (msg) el.textContent = msg;
  });
  try {
    const mf = chrome.runtime.getManifest();
    if (mf?.version) verTag.textContent = `v${mf.version}`;
  } catch (_) {}
}

function renderStatus(res) {
  if (!res) return;
  isConnected = !!res.connected;

  if (isConnected) {
    statusDot.classList.add('ok');
    statusText.textContent = t('statusConnected', 'Connected to Windows App');
    setupCard.classList.remove('visible');
    syncBtn.textContent = t('btnSync', 'Sync tabs now');
  } else {
    statusDot.classList.remove('ok');
    statusText.textContent = t('statusDisconnected', 'Windows App not detected');
    setupCard.classList.add('visible');
    syncBtn.textContent = t('btnRetry', 'Retry connection');
  }

  browserVal.textContent = res.browser === 'edge' ? 'Microsoft Edge' : 'Google Chrome';
  tabsVal.textContent = String(res.tabCount ?? 0);
  thumbsVal.textContent = String(res.thumbCount ?? 0);
  smartCloseEl.checked = !!res.smartCloseEnabled;
}

function refresh() {
  chrome.runtime.sendMessage({ type: 'getStatus' }, renderStatus);
}

downloadBtn.addEventListener('click', () => {
  chrome.tabs.create({ url: DOWNLOAD_RELEASES_URL });
});

smartCloseEl.addEventListener('change', () => {
  chrome.runtime.sendMessage({ type: 'setSmartClose', enabled: smartCloseEl.checked });
});

syncBtn.addEventListener('click', () => {
  syncBtn.textContent = t('btnSyncing', 'Syncing...');
  chrome.runtime.sendMessage({ type: 'forceSync' }, () => {
    setTimeout(refresh, 350);
  });
});

applyI18n();
refresh();
