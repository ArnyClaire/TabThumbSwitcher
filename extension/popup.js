'use strict';

const DOWNLOAD_URLS = {
  win: 'https://arnyclaire.github.io/TabThumbSwitcher/?os=windows#install',
  linux: 'https://arnyclaire.github.io/TabThumbSwitcher/?os=linux#install',
  other: 'https://github.com/ArnyClaire/TabThumbSwitcher/releases/latest',
};

const statusDot = document.getElementById('statusDot');
const statusText = document.getElementById('statusText');
const browserVal = document.getElementById('browserVal');
const tabsVal = document.getElementById('tabsVal');
const thumbsVal = document.getElementById('thumbsVal');
const setupCard = document.getElementById('setupCard');
const setupTitle = document.getElementById('setupTitle');
const setupDesc = document.getElementById('setupDesc');
const setupStep1 = document.getElementById('setupStep1');
const setupStep2 = document.getElementById('setupStep2');
const downloadBtn = document.getElementById('downloadBtn');
const smartCloseEl = document.getElementById('smartClose');
const syncBtn = document.getElementById('syncBtn');
const verTag = document.getElementById('verTag');

let isConnected = false;
let detectedPlatform = 'win'; // 'win' | 'linux' | 'other'
let lastStatusRes = null;

function t(key, fallback = '') {
  try {
    return chrome.i18n.getMessage(key) || fallback;
  } catch (_) {
    return fallback;
  }
}

function normalizePlatformOs(os) {
  if (os === 'win') return 'win';
  if (os === 'linux') return 'linux';
  return 'other';
}

function fallbackDetectPlatform() {
  const ua = (navigator.userAgent || '').toLowerCase();
  if (ua.includes('windows')) return 'win';
  if (ua.includes('linux') && !ua.includes('android')) return 'linux';
  return 'other';
}

function applyStaticI18n() {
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

function applyPlatformCopy() {
  if (detectedPlatform === 'linux') {
    setupTitle.textContent = t('setupTitleLinux', 'Linux Companion required (GNOME)');
    setupDesc.textContent = t(
      'setupDescLinux',
      'Browsers block extensions from overriding Ctrl+Tab directly. Install the lightweight offline Linux GNOME companion to enable Ctrl+Tab and native thumbnail previews.'
    );
    setupStep1.textContent = t('setupStep1Linux', '1. Download & run the Linux (GNOME) Companion installer.');
    setupStep2.textContent = t('setupStep2Linux', '2. Log out & back in once on Wayland — it connects automatically.');
    setupStep2.style.display = setupStep2.textContent ? '' : 'none';
    downloadBtn.textContent = t('btnDownloadLinux', 'Download Linux Companion');
  } else if (detectedPlatform === 'win') {
    setupTitle.textContent = t('setupTitleWin', 'Companion Windows app required');
    setupDesc.textContent = t(
      'setupDescWin',
      'Browsers block extensions from overriding Ctrl+Tab directly. Install the lightweight offline Windows app to enable Ctrl+Tab and native thumbnail previews.'
    );
    setupStep1.textContent = t('setupStep1Win', '1. Download & run TabThumb Switcher for Windows.');
    setupStep2.textContent = t('setupStep2Win', '2. It connects automatically in the background (100% offline).');
    setupStep2.style.display = setupStep2.textContent ? '' : 'none';
    downloadBtn.textContent = t('btnDownloadWin', 'Download Windows App');
  } else {
    setupTitle.textContent = t('setupTitleUnsupported', 'Companion app required');
    setupDesc.textContent = t(
      'setupDescUnsupported',
      'TabThumb Switcher requires a local companion app to intercept Ctrl+Tab. Currently supported platforms: Windows 10/11 and Linux (GNOME).'
    );
    setupStep1.textContent = t('setupStep1Unsupported', 'Check GitHub Releases for supported companion builds and updates.');
    setupStep2.textContent = t('setupStep2Unsupported', '');
    setupStep2.style.display = setupStep2.textContent ? '' : 'none';
    downloadBtn.textContent = t('btnViewReleases', 'View Releases on GitHub');
  }
}

function getConnectionLabels(connected) {
  if (detectedPlatform === 'linux') {
    return connected
      ? t('statusConnectedLinux', 'Connected to Linux Companion')
      : t('statusDisconnectedLinux', 'Linux Companion not detected');
  }
  if (detectedPlatform === 'win') {
    return connected
      ? t('statusConnectedWin', 'Connected to Windows App')
      : t('statusDisconnectedWin', 'Windows App not detected');
  }
  return connected
    ? t('statusConnectedGeneric', 'Connected to Companion App')
    : t('statusDisconnectedGeneric', 'Companion App not detected');
}

function renderStatus(res) {
  if (!res) return;
  lastStatusRes = res;
  isConnected = !!res.connected;

  if (isConnected) {
    statusDot.classList.add('ok');
    statusText.textContent = getConnectionLabels(true);
    setupCard.classList.remove('visible');
    syncBtn.textContent = t('btnSync', 'Sync tabs now');
  } else {
    statusDot.classList.remove('ok');
    statusText.textContent = getConnectionLabels(false);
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
  const url = DOWNLOAD_URLS[detectedPlatform] || DOWNLOAD_URLS.other;
  chrome.tabs.create({ url });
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

applyStaticI18n();
detectedPlatform = fallbackDetectPlatform();
applyPlatformCopy();

if (chrome.runtime?.getPlatformInfo) {
  chrome.runtime.getPlatformInfo((info) => {
    if (info?.os) {
      detectedPlatform = normalizePlatformOs(info.os);
      applyPlatformCopy();
      if (lastStatusRes) renderStatus(lastStatusRes);
    }
    refresh();
  });
} else {
  refresh();
}
