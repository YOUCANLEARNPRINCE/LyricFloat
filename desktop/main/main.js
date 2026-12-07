'use strict';

const fs = require('fs');
const path = require('path');
const https = require('https');
const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  globalShortcut,
  ipcMain,
  nativeImage,
  screen,
  shell
} = require('electron');
const { SettingsStore } = require('./settings-store');
const { PipeServer } = require('./pipe-server');
const { CacheStore } = require('./cache-store');
const { LyricsEngine } = require('./lyrics-engine');
const { parseLrc, serializeLinesToLrc } = require('./lrc-parser');
const { WinMediaBridge } = require('./win-media-bridge');
const { ensureNativeHostRegistered, getNativeHostStatus, discoverExtensionIds } = require('./native-host-setup');
const { RadioService } = require('./radio-service');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

app.on('second-instance', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.showInactive();
  }
  openSettingsWindow('vibe');
});

function writeDiagLog(message) {
  try {
    const logDir = path.join(app.getPath('userData'), 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    const logFile = path.join(logDir, 'main.log');
    try {
      if (fs.existsSync(logFile) && fs.statSync(logFile).size > 524288) {
        fs.renameSync(logFile, path.join(logDir, 'main.prev.log'));
      }
    } catch {}
    fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${message}\n`);
  } catch {}
}

// Allow 24/7 standalone radio audio to auto-play on startup without requiring a click
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let mainWindow = null;
let settingsWindow = null;
let tray = null;
let settingsStore = null;
let pipeServer = null;
let cacheStore = null;
let lyricsEngine = null;
let winMediaBridge = null;
let radioService = null;
let isCursorInsideIslandWidget = false;

let currentTrackBaseKey = '';
let currentTrackHadDuration = false;
let lastIsPlaying = false;
let isExpandedMode = false;
let isHudEditMode = false;
let hoveringUnlockBadge = false;
let isNotchHovered = false;
let isNotchDormant = false;
let notchDormantTimer = null;
let lastEffectiveIgnoreMouse = null;

let morphAnimTimer = null;
let moveSaveTimer = null;
let dragAnchor = null;
let resizeAnchor = null;

let latestPlayback = null;
let latestLyrics = null;
let latestChromePayload = null;
let latestChromeAt = 0;
let latestSmtcPayload = null;
let latestSystemAudio = { volume: 1, muted: false };
let activeMediaOrigin = 'none';

function createTrayIcon() {
  const size = 16;
  const buf = Buffer.alloc(size * size * 4, 0);

  const setPixel = (x, y, r, g, b, a) => {
    if (x < 0 || x >= size || y < 0 || y >= size) return;
    const idx = (y * size + x) * 4;
    buf[idx] = r;
    buf[idx + 1] = g;
    buf[idx + 2] = b;
    buf[idx + 3] = a;
  };

  for (let y = 1; y < 15; y++) {
    for (let x = 1; x < 15; x++) {
      const isCorner = (x === 1 || x === 14) && (y === 1 || y === 14);
      if (!isCorner) {
        setPixel(x, y, 22, 26, 40, 245);
      }
    }
  }

  for (let x = 3; x <= 12; x++) {
    setPixel(x, 5, 103, 232, 249, 255);
    setPixel(x, 6, 255, 255, 255, 255);
  }

  for (let x = 3; x <= 9; x++) {
    setPixel(x, 9, 255, 255, 255, 160);
    setPixel(x, 10, 255, 255, 255, 160);
  }

  return nativeImage.createFromBuffer(buf, { width: size, height: size });
}

function getAppIcon() {
  try {
    const icoPath = path.join(__dirname, '../assets/icon.ico');
    if (fs.existsSync(icoPath)) {
      const img = nativeImage.createFromPath(icoPath);
      if (img && !img.isEmpty()) return img;
    }
  } catch {}
  return createTrayIcon();
}

process.on('uncaughtException', (err) => {
  writeDiagLog(`uncaughtException: ${err && err.stack ? err.stack : err}`);
});

process.on('unhandledRejection', (reason) => {
  writeDiagLog(`unhandledRejection: ${reason && reason.stack ? reason.stack : reason}`);
});

app.on('child-process-gone', (_event, details) => {
  writeDiagLog(`child-process-gone: ${JSON.stringify(details)}`);
});

function getDefaultPosition(width, height) {
  const primary = screen.getPrimaryDisplay();
  const { x, y, width: waW, height: waH } = primary.workArea;
  return {
    x: x + waW - width - 24,
    y: y + waH - height - 24,
    displayId: primary.id
  };
}

function isPointOnAnyDisplay(x, y, width, height) {
  if (typeof x !== 'number' || typeof y !== 'number') return false;
  const displays = screen.getAllDisplays();
  const centerX = x + Math.floor(width / 2);
  const centerY = y + Math.floor(height / 2);

  return displays.some((d) => {
    const wa = d.workArea;
    return (
      centerX >= wa.x &&
      centerX <= wa.x + wa.width &&
      centerY >= wa.y &&
      centerY <= wa.y + wa.height
    );
  });
}

function resolveWindowBounds(settings) {
  const { targetW, targetH } = getTargetDimensions(settings);
  if (settings.window.dynamicIsland) {
    const primary = screen.getPrimaryDisplay();
    const wa = primary.workArea;
    return {
      x: wa.x + Math.round((wa.width - targetW) / 2),
      y: wa.y + 6,
      width: targetW,
      height: targetH
    };
  }
  const { x, y } = settings.window;
  if (isPointOnAnyDisplay(x, y, targetW, targetH)) {
    return { x, y, width: targetW, height: targetH };
  }
  const fallback = getDefaultPosition(targetW, targetH);
  settingsStore.update({ window: { x: fallback.x, y: fallback.y, displayId: fallback.displayId } });
  return { x: fallback.x, y: fallback.y, width: targetW, height: targetH };
}

function stopMorphAnimation() {
  if (morphAnimTimer) {
    clearInterval(morphAnimTimer);
    morphAnimTimer = null;
  }
}

function isFixedIslandStage(settings) {
  const s = settings || (settingsStore ? settingsStore.get() : null);
  return Boolean(
    s &&
    s.window &&
    s.window.dynamicIsland &&
    !isHudEditMode &&
    !(s.lyrics && s.lyrics.syncMode === 'spotify')
  );
}

function computeClampedTargetBounds(fromBounds, targetW, targetH, anchorCenter = false, settings = null) {
  const display = screen.getDisplayMatching(fromBounds) || screen.getPrimaryDisplay();
  const wa = display.workArea;
  const activeSettings = settings || (settingsStore ? settingsStore.get() : null);

  if (activeSettings && activeSettings.window && activeSettings.window.dynamicIsland) {
    const isFlush = activeSettings.window.notchStyle === 'flush';
    const islandX = wa.x + Math.round((wa.width - targetW) / 2);
    const islandY = isFixedIslandStage(activeSettings) ? wa.y : (isFlush ? wa.y : wa.y + 6);
    return { x: islandX, y: islandY, width: Math.round(targetW), height: Math.round(targetH) };
  }

  let rawX = fromBounds.x;
  let rawY = fromBounds.y;

  if (anchorCenter) {
    const centerX = fromBounds.x + fromBounds.width / 2;
    const centerY = fromBounds.y + fromBounds.height / 2;
    rawX = centerX - targetW / 2;
    rawY = centerY - targetH / 2;
  }

  const nextX = Math.round(Math.min(Math.max(rawX, wa.x + 8), wa.x + wa.width - targetW - 8));
  const nextY = Math.round(Math.min(Math.max(rawY, wa.y + 8), wa.y + wa.height - targetH - 8));
  return { x: nextX, y: nextY, width: Math.round(targetW), height: Math.round(targetH) };
}

function buildRoundedRectShape(width, height, topRadius, bottomRadius = topRadius) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const maxR = Math.floor(Math.min(w, h) / 2);
  const tr = Math.max(0, Math.min(maxR, Math.round(topRadius)));
  const br = Math.max(0, Math.min(maxR, Math.round(bottomRadius)));
  const topRows = tr > 1 ? tr : 0;
  const botRows = br > 1 ? br : 0;
  if (topRows === 0 && botRows === 0) return [{ x: 0, y: 0, width: w, height: h }];

  const rects = [];
  for (let y = 0; y < topRows; y++) {
    const dy = tr - y - 0.5;
    const dx = Math.sqrt(Math.max(0, tr * tr - dy * dy));
    const inset = Math.max(0, Math.floor(tr - dx));
    rects.push({ x: inset, y, width: Math.max(1, w - inset * 2), height: 1 });
  }
  const midH = h - topRows - botRows;
  if (midH > 0) {
    rects.push({ x: 0, y: topRows, width: w, height: midH });
  }
  for (let i = 0; i < botRows; i++) {
    const y = h - botRows + i;
    const dy = i + 0.5;
    const dx = Math.sqrt(Math.max(0, br * br - dy * dy));
    const inset = Math.max(0, Math.floor(br - dx));
    rects.push({ x: inset, y, width: Math.max(1, w - inset * 2), height: 1 });
  }
  return rects;
}

function getEffectiveRadii(height, settings) {
  const s = settings || (settingsStore ? settingsStore.get() : null);
  const isIsland = Boolean(s && s.window && s.window.dynamicIsland);
  const isFlush = Boolean(isIsland && s.window && s.window.notchStyle === 'flush');
  const isSpotify = Boolean(s && s.lyrics && s.lyrics.syncMode === 'spotify');
  if (isFlush) {
    const bottomRadius = isExpandedMode ? 28 : Math.min(20, Math.floor(height / 2));
    return { topRadius: 0, bottomRadius };
  }
  if (isIsland && !isExpandedMode && !isSpotify) {
    const r = Math.floor(height / 2);
    return { topRadius: r, bottomRadius: r };
  }
  if (isIsland && isExpandedMode) {
    return { topRadius: 28, bottomRadius: 28 };
  }
  const r = (s && s.appearance && s.appearance.borderRadius) || 22;
  return { topRadius: r, bottomRadius: r };
}

function getEffectiveCornerRadius(height, settings) {
  return getEffectiveRadii(height, settings).bottomRadius;
}

function applyWidgetShape(width, height, settings = null) {
  if (!mainWindow || mainWindow.isDestroyed() || typeof mainWindow.setShape !== 'function') return;
  try {
    const s = settings || (settingsStore ? settingsStore.get() : null);
    if (isFixedIslandStage(s)) {
      mainWindow.setShape([{ x: 0, y: 0, width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) }]);
      return;
    }
    const { topRadius, bottomRadius } = getEffectiveRadii(height, s);
    mainWindow.setShape(buildRoundedRectShape(width, height, topRadius, bottomRadius));
  } catch {}
}

/**
 * Immediate resize (used during interactive slider scrubbing / corner dragging).
 */
function resizeWidgetWindowImmediate(targetW, targetH, settings = null) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  stopMorphAnimation();
  const bounds = mainWindow.getBounds();
  const target = computeClampedTargetBounds(bounds, targetW, targetH, false, settings);
  if (
    bounds.x === target.x &&
    bounds.y === target.y &&
    bounds.width === target.width &&
    bounds.height === target.height
  ) {
    applyWidgetShape(target.width, target.height, settings);
    return;
  }
  // Never toggle setResizable() on Windows 11 (that causes Win32 DWM to repaint a ghost caption bar!)
  mainWindow.setBounds(target);
  applyWidgetShape(target.width, target.height, settings);
}

function appleSpringEase(t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  // Critically damped cubic-quintic ease: zero overshoot so Win32 DWM never jitters
  return 1 - Math.pow(1 - t, 3.5);
}

/**
 * Apple Dynamic-Island style smooth window bounds morph between Mini <-> Full Player.
 */
function animateWidgetMorph(targetW, targetH, durationMs = 240, settings = null) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  stopMorphAnimation();

  const startBounds = mainWindow.getBounds();
  const endBounds = computeClampedTargetBounds(startBounds, targetW, targetH, true, settings);

  if (
    startBounds.x === endBounds.x &&
    startBounds.y === endBounds.y &&
    startBounds.width === endBounds.width &&
    startBounds.height === endBounds.height
  ) {
    applyWidgetShape(endBounds.width, endBounds.height, settings);
    return;
  }

  const startTime = Date.now();
  let frame = 0;

  morphAnimTimer = setInterval(() => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      stopMorphAnimation();
      return;
    }

    const elapsed = Date.now() - startTime;
    const t = Math.min(1, elapsed / durationMs);
    const ease = t >= 1 ? 1 : appleSpringEase(t);

    const curX = Math.round(startBounds.x + (endBounds.x - startBounds.x) * ease);
    const curY = Math.round(startBounds.y + (endBounds.y - startBounds.y) * ease);
    const curW = Math.max(120, Math.round(startBounds.width + (endBounds.width - startBounds.width) * ease));
    const curH = Math.max(32, Math.round(startBounds.height + (endBounds.height - startBounds.height) * ease));

    mainWindow.setBounds({ x: curX, y: curY, width: curW, height: curH });
    if (frame % 2 === 0 || t >= 1) {
      applyWidgetShape(curW, curH, settings);
    }
    frame += 1;

    if (t >= 1) {
      stopMorphAnimation();
    }
  }, 16);
}

function getTargetDimensions(settings) {
  const isSpotifyMode = settings.lyrics && settings.lyrics.syncMode === 'spotify';
  const isIsland = Boolean(settings.window && settings.window.dynamicIsland);
  const disp = (mainWindow && !mainWindow.isDestroyed() ? screen.getDisplayMatching(mainWindow.getBounds()) : null) || screen.getPrimaryDisplay();
  const maxResponsiveW = Math.min(480, Math.max(280, Math.round(disp.workArea.width * 0.42)));

  if (isFixedIslandStage(settings)) {
    return { targetW: 500, targetH: 256 };
  }
  if (isExpandedMode) {
    return {
      targetW: Math.min(Math.max(isIsland ? 444 : 420, settings.window.width), Math.max(444, Math.round(disp.workArea.width * 0.65))),
      targetH: isSpotifyMode ? Math.max(296, settings.window.height) : Math.max(216, settings.window.height)
    };
  }
  if (isHudEditMode) {
    return {
      targetW: Math.max(340, settings.window.width),
      targetH: Math.max(106, settings.window.height)
    };
  }
  if (isIsland) {
    if (isSpotifyMode) {
      return {
        targetW: Math.min(maxResponsiveW, Math.max(320, settings.window.width)),
        targetH: Math.max(176, settings.window.height)
      };
    }
    if (isNotchDormant && !isNotchHovered && !lastIsPlaying) {
      return { targetW: 124, targetH: 12 };
    }
    const baseW = lastIsPlaying
      ? Math.min(maxResponsiveW, Math.max(316, Math.min(400, settings.window.width)))
      : 220;
    const hasNext = Boolean(settings.appearance && settings.appearance.showNextLine);
    const baseH = lastIsPlaying ? (hasNext ? 46 : 42) : (hasNext ? 44 : 38);
    return {
      targetW: isNotchHovered ? Math.min(maxResponsiveW + 84, baseW + 84) : baseW,
      targetH: baseH
    };
  }
  if (isSpotifyMode) {
    return {
      targetW: Math.max(330, settings.window.width),
      targetH: Math.max(185, settings.window.height)
    };
  }
  return { targetW: settings.window.width, targetH: settings.window.height };
}

function syncIgnoreMouseEvents(clickThrough) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const s = settingsStore ? settingsStore.get() : null;
  const fixedStage = isFixedIslandStage(s);
  const shouldIgnore =
    (Boolean(clickThrough) && !hoveringUnlockBadge && !isHudEditMode) ||
    (fixedStage && !isCursorInsideIslandWidget);
  if (shouldIgnore === lastEffectiveIgnoreMouse) return;
  lastEffectiveIgnoreMouse = shouldIgnore;

  if (shouldIgnore) {
    mainWindow.setIgnoreMouseEvents(true, { forward: true });
  } else {
    mainWindow.setIgnoreMouseEvents(false);
  }
}

function refreshNotchDormantTimer(settings) {
  if (notchDormantTimer) {
    clearTimeout(notchDormantTimer);
    notchDormantTimer = null;
  }
  const s = settings || (settingsStore ? settingsStore.get() : null);
  const isIsland = Boolean(s && s.window && s.window.dynamicIsland);
  if (!isIsland || isExpandedMode || lastIsPlaying || isNotchHovered) {
    if (isNotchDormant) {
      isNotchDormant = false;
      if (s) applyWindowSettings(s, { animateMorph: true });
    }
    return;
  }
  notchDormantTimer = setTimeout(() => {
    notchDormantTimer = null;
    const cur = settingsStore ? settingsStore.get() : null;
    if (cur && cur.window && cur.window.dynamicIsland && !isExpandedMode && !lastIsPlaying && !isNotchHovered) {
      isNotchDormant = true;
      applyWindowSettings(cur, { animateMorph: true });
    }
  }, 20000);
  if (notchDormantTimer.unref) notchDormantTimer.unref();
}

function syncVisibility(settings) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const isSettingsOpen = Boolean(settingsWindow && !settingsWindow.isDestroyed());
  if (isSettingsOpen || isHudEditMode) {
    if (!mainWindow.isVisible()) mainWindow.showInactive();
    return;
  }

  if (settings.window.hideWhenPaused && !lastIsPlaying && currentTrackBaseKey !== '') {
    if (mainWindow.isVisible()) mainWindow.hide();
  } else if (!mainWindow.isVisible()) {
    mainWindow.showInactive();
  }
}

function applyWindowSettings(settings, { animateMorph = false, meta = null } = {}) {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  const { targetW, targetH } = getTargetDimensions(settings);
  if (animateMorph) {
    animateWidgetMorph(targetW, targetH, 320, settings);
  } else {
    resizeWidgetWindowImmediate(targetW, targetH, settings);
  }

  mainWindow.setAlwaysOnTop(settings.window.alwaysOnTop, 'screen-saver');
  syncIgnoreMouseEvents(settings.window.clickThrough);
  syncVisibility(settings);

  if (app.isPackaged) {
    try {
      app.setLoginItemSettings({ openAtLogin: Boolean(settings.window.launchAtLogin) });
    } catch {}
  }

  mainWindow.webContents.send('settings:updated', settings, meta);
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.webContents.send('settings:updated', settings, meta);
  }
  refreshTrayMenu();
}

function setExpandedMode(expanded) {
  const next = Boolean(expanded);
  if (next === isExpandedMode) return;
  isExpandedMode = next;
  if (isExpandedMode && isHudEditMode) {
    isHudEditMode = false;
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('widget:hud-edit-changed', false);
    if (settingsWindow && !settingsWindow.isDestroyed()) settingsWindow.webContents.send('widget:hud-edit-changed', false);
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('widget:expanded-changed', isExpandedMode);
  }
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.webContents.send('widget:expanded-changed', isExpandedMode);
  }
  applyWindowSettings(settingsStore.get(), { animateMorph: true });
}

function setHudEditMode(active) {
  isHudEditMode = Boolean(active);
  if (isHudEditMode && isExpandedMode) {
    setExpandedMode(false);
  }
  syncIgnoreMouseEvents(settingsStore.get().window.clickThrough);
  syncVisibility(settingsStore.get());
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('widget:hud-edit-changed', isHudEditMode);
  }
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.webContents.send('widget:hud-edit-changed', isHudEditMode);
  }
  applyWindowSettings(settingsStore.get(), { animateMorph: true });
}

function snapWidgetToPreset(preset) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  stopMorphAnimation();
  const bounds = mainWindow.getBounds();
  const display = screen.getDisplayMatching(bounds) || screen.getPrimaryDisplay();
  const wa = display.workArea;
  const pad = 24;

  let x = bounds.x;
  let y = bounds.y;

  if (preset.includes('left')) x = wa.x + pad;
  else if (preset.includes('center')) x = wa.x + Math.round((wa.width - bounds.width) / 2);
  else if (preset.includes('right')) x = wa.x + wa.width - bounds.width - pad;

  if (preset.includes('top')) y = wa.y + pad;
  else if (preset.includes('bottom')) y = wa.y + wa.height - bounds.height - pad;

  mainWindow.setPosition(x, y);
  settingsStore.update({ window: { x, y, displayId: display.id } });
}

function openSettingsWindow(initialTab = 'vibe') {
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
    mainWindow.showInactive();
  }

  if (settingsWindow && !settingsWindow.isDestroyed()) {
    if (settingsWindow.isMinimized()) settingsWindow.restore();
    settingsWindow.show();
    settingsWindow.focus();
    settingsWindow.webContents.send('settings:select-tab', initialTab);
    return;
  }

  settingsWindow = new BrowserWindow({
    width: 680,
    height: 640,
    title: 'LyricFloat Studio',
    frame: false,
    transparent: false,
    roundedCorners: true,
    resizable: false,
    minimizable: true,
    maximizable: false,
    backgroundColor: '#111216',
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      backgroundThrottling: false
    }
  });

  settingsWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  settingsWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  settingsWindow.loadFile(path.join(__dirname, '../renderer/settings.html'));
  settingsWindow.webContents.once('did-finish-load', () => {
    if (settingsWindow && !settingsWindow.isDestroyed() && initialTab) {
      settingsWindow.webContents.send('settings:select-tab', initialTab);
    }
  });
  settingsWindow.on('closed', () => {
    settingsWindow = null;
    syncVisibility(settingsStore.get());
  });
}

function toggleClickThrough() {
  const current = settingsStore.get();
  hoveringUnlockBadge = false;
  const updated = settingsStore.update({
    window: { clickThrough: !current.window.clickThrough }
  });
  applyWindowSettings(updated);
}

function toggleAlwaysOnTop() {
  const current = settingsStore.get();
  const updated = settingsStore.update({
    window: { alwaysOnTop: !current.window.alwaysOnTop }
  });
  applyWindowSettings(updated);
}

function toggleSyncMode() {
  const current = settingsStore.get();
  const order = ['word', 'line', 'spotify'];
  const idx = order.indexOf(current.lyrics.syncMode);
  const nextMode = order[(idx + 1) % order.length];
  const updated = settingsStore.update({
    lyrics: { syncMode: nextMode }
  });
  applyWindowSettings(updated, { animateMorph: true });
}

function resetPosition() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  stopMorphAnimation();
  const s = settingsStore.get();
  const [curW, curH] = mainWindow.getSize();
  const primary = screen.getPrimaryDisplay();
  const wa = primary.workArea;
  if (s.window.dynamicIsland) {
    const x = wa.x + Math.round((wa.width - curW) / 2);
    const y = wa.y + 6;
    mainWindow.setPosition(x, y);
    return;
  }
  const x = Math.max(wa.x + 12, wa.x + wa.width - curW - 24);
  const y = Math.max(wa.y + 12, wa.y + wa.height - curH - 24);
  mainWindow.setPosition(x, y);
  settingsStore.update({ window: { x, y, displayId: primary.id } });
}

function buildContextMenu() {
  const s = settingsStore.get();

  const modeLabel =
    s.lyrics.syncMode === 'spotify' ? 'Spotify Lyrics' : s.lyrics.syncMode === 'line' ? 'Line-by-Line' : 'Word-by-Word';

  return Menu.buildFromTemplate([
    {
      label: isExpandedMode ? 'Collapse to Mini HUD (Double-Click)' : 'Expand Full Player (Double-Click)',
      click: () => setExpandedMode(!isExpandedMode)
    },
    {
      label: 'Dynamic Island Mode',
      type: 'checkbox',
      checked: Boolean(s.window.dynamicIsland),
      click: () => {
        const updated = settingsStore.update({ window: { dynamicIsland: !s.window.dynamicIsland } });
        applyWindowSettings(updated, { animateMorph: true });
      }
    },
    {
      label: isHudEditMode ? 'Finish Custom HUD Drag Mode' : 'Custom HUD Drag Mode',
      type: 'checkbox',
      checked: isHudEditMode,
      click: () => setHudEditMode(!isHudEditMode)
    },
    {
      label: `Lyrics Type: ${modeLabel} (Switch)`,
      click: toggleSyncMode
    },
    { type: 'separator' },
    {
      label: 'Open LyricFloat Studio...',
      click: () => openSettingsWindow('vibe')
    },
    {
      label: 'Custom HUD & Vibe Builder...',
      click: () => openSettingsWindow('hud')
    },
    {
      label: 'Edit Song Lyrics (LRC)...',
      click: () => openSettingsWindow('lyrics')
    },
    { type: 'separator' },
    {
      label: s.window.clickThrough ? 'Unlock Click-Through (Ctrl+Shift+L)' : 'Lock Click-Through (Ctrl+Shift+L)',
      type: 'checkbox',
      checked: s.window.clickThrough,
      click: toggleClickThrough
    },
    {
      label: 'Always on Top',
      type: 'checkbox',
      checked: s.window.alwaysOnTop,
      click: toggleAlwaysOnTop
    },
    {
      label: 'Reset Position',
      click: resetPosition
    },
    { type: 'separator' },
    {
      label: 'Quit LyricFloat',
      click: () => app.quit()
    }
  ]);
}

function refreshTrayMenu() {
  if (tray) {
    tray.setContextMenu(buildContextMenu());
  }
}

function broadcastLyricsLoaded(payload) {
  latestLyrics = payload;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('lyrics:loaded', payload);
  }
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.webContents.send('lyrics:loaded', payload);
  }
}

function createWindow() {
  const settings = settingsStore.get();
  const bounds = resolveWindowBounds(settings);

  mainWindow = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    frame: false,
    transparent: true,
    hasShadow: false,
    thickFrame: false,
    roundedCorners: false,
    title: '',
    focusable: false,
    acceptFirstMouse: true,
    backgroundColor: '#00000000',
    alwaysOnTop: settings.window.alwaysOnTop,
    skipTaskbar: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      backgroundThrottling: false
    }
  });

  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    applyWindowSettings(settingsStore.get());
    mainWindow.showInactive();
  });

  mainWindow.on('moved', () => {
    if (morphAnimTimer) return;
    if (settingsStore && settingsStore.get().window.dynamicIsland) return;
    if (moveSaveTimer) clearTimeout(moveSaveTimer);
    moveSaveTimer = setTimeout(() => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (settingsStore && settingsStore.get().window.dynamicIsland) return;
      const [x, y] = mainWindow.getPosition();
      const display = screen.getDisplayMatching(mainWindow.getBounds());
      settingsStore.update(
        { window: { x, y, displayId: display ? display.id : null } },
        { debounce: true }
      );
    }, 250);
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    try {
      const logDir = app.getPath('userData');
      fs.mkdirSync(logDir, { recursive: true });
      fs.appendFileSync(path.join(logDir, 'startup.log'), `[${new Date().toISOString()}] render-process-gone: ${JSON.stringify(details)}\n`);
    } catch {}
    if (mainWindow && !mainWindow.isDestroyed()) {
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
        }
      }, 300);
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function collectHealthStatus() {
  const s = settingsStore ? settingsStore.get() : null;
  const extensionId = s && s.system ? s.system.extensionId : 'dobajogdagfhpmdgdiilepdbmjghjbpm';
  const nativeHost = getNativeHostStatus({
    extensionId,
    localAppDataDir: process.env.LOCALAPPDATA,
    appDir: __dirname,
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath
  });
  return {
    nativeHost,
    winMedia: {
      available: Boolean(winMediaBridge && winMediaBridge.available),
      running: Boolean(winMediaBridge && winMediaBridge.proc),
      smtcActive: Boolean(latestSmtcPayload && latestSmtcPayload.active),
      smtcApp: latestSmtcPayload && latestSmtcPayload.sourceApp ? latestSmtcPayload.sourceApp : null,
      audioVolume: latestSystemAudio.volume,
      audioMuted: latestSystemAudio.muted
    },
    chromeConnected: Boolean(latestChromePayload && (Date.now() - latestChromeAt) < 10000),
    activeOrigin: activeMediaOrigin
  };
}

function broadcastHealthUpdated() {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.webContents.send('health:updated', collectHealthStatus());
  }
}

function setupIpc() {
  ipcMain.handle('settings:get', () => {
    return settingsStore.get();
  });

  ipcMain.handle('health:get', () => {
    return collectHealthStatus();
  });

  ipcMain.handle('health:discover-ext', () => {
    const ids = discoverExtensionIds(process.env.LOCALAPPDATA);
    if (ids.length > 0) {
      const updated = settingsStore.update({ system: { extensionId: ids[0] } });
      ensureNativeHostRegistered({
        extensionId: updated.system.extensionId,
        localAppDataDir: process.env.LOCALAPPDATA,
        appDir: __dirname,
        isPackaged: app.isPackaged,
        resourcesPath: process.resourcesPath
      });
      broadcastHealthUpdated();
    }
    return { ids, health: collectHealthStatus() };
  });

  ipcMain.handle('app:open-logs', async () => {
    const logDir = path.join(app.getPath('userData'), 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    writeDiagLog('Opened logs folder from Studio');
    await shell.openPath(logDir);
    return { ok: true, logDir };
  });

  ipcMain.handle('app:check-updates', () => {
    const currentVersion = app.getVersion();
    return new Promise((resolve) => {
      try {
        const req = https.get(
          'https://api.github.com/repos/YOUCANLEARNPRINCE/LyricFloat/releases/latest',
          {
            headers: { 'User-Agent': `LyricFloat/${currentVersion}` },
            timeout: 4500
          },
          (res) => {
            let body = '';
            res.on('data', (c) => { body += c; });
            res.on('end', () => {
              try {
                if (res.statusCode !== 200) {
                  resolve({ ok: true, currentVersion, latestVersion: currentVersion, updateAvailable: false });
                  return;
                }
                const data = JSON.parse(body);
                const tag = String(data.tag_name || '').replace(/^v/i, '').trim() || currentVersion;
                resolve({
                  ok: true,
                  currentVersion,
                  latestVersion: tag,
                  updateAvailable: tag !== currentVersion,
                  releaseUrl: data.html_url || 'https://github.com/YOUCANLEARNPRINCE/LyricFloat/releases'
                });
              } catch {
                resolve({ ok: true, currentVersion, latestVersion: currentVersion, updateAvailable: false });
              }
            });
          }
        );
        req.on('error', () => resolve({ ok: false, currentVersion, updateAvailable: false }));
        req.on('timeout', () => {
          try { req.destroy(); } catch {}
          resolve({ ok: false, currentVersion, updateAvailable: false });
        });
      } catch {
        resolve({ ok: false, currentVersion, updateAvailable: false });
      }
    });
  });

  ipcMain.handle('health:repair-host', (_event, extIdInput) => {
    const extId = typeof extIdInput === 'string' && extIdInput.trim()
      ? extIdInput.trim()
      : settingsStore.get().system.extensionId;
    const updated = settingsStore.update({ system: { extensionId: extId } });
    const res = ensureNativeHostRegistered({
      extensionId: updated.system.extensionId,
      localAppDataDir: process.env.LOCALAPPDATA,
      appDir: __dirname,
      isPackaged: app.isPackaged,
      resourcesPath: process.resourcesPath
    });
    broadcastHealthUpdated();
    return { ...res, health: collectHealthStatus() };
  });

  ipcMain.handle('settings:update', (event, patch) => {
    if (!patch || typeof patch !== 'object') return settingsStore.get();
    if (patch.window && typeof patch.window.clickThrough === 'boolean') {
      hoveringUnlockBadge = false;
    }
    const prev = settingsStore.get();
    const updated = settingsStore.update(patch, { debounce: true });
    const needsMorph =
      updated.window.dynamicIsland !== prev.window.dynamicIsland ||
      (updated.lyrics.syncMode !== prev.lyrics.syncMode &&
        (updated.lyrics.syncMode === 'spotify' || prev.lyrics.syncMode === 'spotify'));
    applyWindowSettings(updated, { animateMorph: needsMorph, meta: { senderId: event.sender.id } });
    if (patch.lyrics && typeof patch.lyrics.mediaSource === 'string') {
      evaluateActiveMedia();
    }
    if (patch.window && typeof patch.window.soundTarget === 'string') {
      evaluateActiveMedia();
    }
    return updated;
  });

  // Zero-latency synchronous fire-and-forget live patch channel
  ipcMain.on('settings:patch-live', (event, patch, clientSeq) => {
    if (!patch || typeof patch !== 'object') return;
    if (patch.window && typeof patch.window.clickThrough === 'boolean') {
      hoveringUnlockBadge = false;
    }
    const prev = settingsStore.get();
    const updated = settingsStore.update(patch, { debounce: true });
    const needsMorph =
      updated.window.dynamicIsland !== prev.window.dynamicIsland ||
      (updated.lyrics.syncMode !== prev.lyrics.syncMode &&
        (updated.lyrics.syncMode === 'spotify' || prev.lyrics.syncMode === 'spotify'));
    applyWindowSettings(updated, {
      animateMorph: needsMorph,
      meta: { senderId: event.sender.id, clientSeq }
    });
    if ((patch.lyrics && typeof patch.lyrics.mediaSource === 'string') || (patch.window && typeof patch.window.soundTarget === 'string')) {
      evaluateActiveMedia();
    }
  });

  ipcMain.handle('cache:clear', () => {
    if (cacheStore) {
      cacheStore.clear();
    }
    return true;
  });

  ipcMain.handle('lyrics:get-current', () => {
    return {
      playback: latestPlayback,
      lyrics: latestLyrics,
      expanded: isExpandedMode,
      hudEdit: isHudEditMode
    };
  });

  ipcMain.handle('lyrics:save-custom', (_event, rawLrc) => {
    if (typeof rawLrc !== 'string' || rawLrc.length > 200000) {
      return { ok: false, error: 'Invalid lyrics text' };
    }
    const title = (latestPlayback && latestPlayback.title) || 'Custom Preview';
    const artist = (latestPlayback && latestPlayback.artist) || 'LyricFloat';
    const durationMs = (latestPlayback && latestPlayback.durationMs) || 180000;
    const durationSec = Math.round(durationMs / 1000);
    const parsed = parseLrc(rawLrc, durationMs);
    const hasSynced = parsed.lines.length > 0;

    const record = {
      status: 'found',
      customEdited: true,
      instrumental: false,
      syncType: hasSynced ? parsed.syncType : 'none',
      lines: parsed.lines,
      plainLyrics: rawLrc,
      rawLrc
    };

    if (cacheStore && latestPlayback && latestPlayback.title) {
      cacheStore.set(artist, title, durationSec, record);
    }

    const payload = {
      trackKey: currentTrackBaseKey || 'custom-preview',
      title,
      artist,
      source: 'custom',
      ...record
    };
    broadcastLyricsLoaded(payload);
    return { ok: true, lineCount: parsed.lines.length, syncType: record.syncType };
  });

  ipcMain.handle('lyrics:refetch', async () => {
    if (!latestPlayback || !latestPlayback.title || !latestPlayback.artist) {
      return { ok: false, error: 'No active Spotify track' };
    }
    const { title, artist, album, durationMs } = latestPlayback;
    const durationSec = Math.round((Number(durationMs) || 0) / 1000);
    if (cacheStore) {
      cacheStore.deleteTrack(artist, title, durationSec);
    }

    const result = await lyricsEngine.lookupTrack({ title, artist, album, durationMs });
    if (result.status !== 'aborted') {
      const rawLrc =
        result.rawLrc ||
        (Array.isArray(result.lines) && result.lines.length > 0 ? serializeLinesToLrc(result.lines) : result.plainLyrics || '');
      broadcastLyricsLoaded({
        trackKey: currentTrackBaseKey,
        title,
        artist,
        ...result,
        rawLrc
      });
    }
    return { ok: true };
  });

  ipcMain.on('widget:reset-position', () => {
    resetPosition();
  });

  ipcMain.on('widget:snap-preset', (_event, preset) => {
    if (typeof preset === 'string') {
      snapWidgetToPreset(preset);
    }
  });

  ipcMain.on('widget:hover-unlock', (_event, hovering) => {
    hoveringUnlockBadge = Boolean(hovering);
    if (settingsStore) {
      syncIgnoreMouseEvents(settingsStore.get().window.clickThrough);
    }
  });

  ipcMain.on('widget:island-pointer', (_event, inside) => {
    const next = Boolean(inside);
    if (next === isCursorInsideIslandWidget) return;
    isCursorInsideIslandWidget = next;
    if (settingsStore) {
      syncIgnoreMouseEvents(settingsStore.get().window.clickThrough);
    }
  });

  ipcMain.on('widget:notch-hover', (_event, hovering) => {
    const next = Boolean(hovering);
    if (next === isNotchHovered) return;
    isNotchHovered = next;
    const s = settingsStore ? settingsStore.get() : null;
    if (!s || !s.window || !s.window.dynamicIsland || isExpandedMode) return;
    if (isFixedIslandStage(s)) {
      refreshNotchDormantTimer(s);
      return;
    }
    if (isNotchHovered && isNotchDormant) {
      isNotchDormant = false;
    }
    applyWindowSettings(s, { animateMorph: true });
    refreshNotchDormantTimer(s);
  });

  ipcMain.on('widget:drag-start', (_event, screenX, screenY) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (!Number.isFinite(screenX) || !Number.isFinite(screenY)) return;
    stopMorphAnimation();
    const [winX, winY] = mainWindow.getPosition();
    dragAnchor = { winX, winY, screenX, screenY };
  });

  ipcMain.on('widget:drag-move', (_event, screenX, screenY) => {
    if (!dragAnchor || !mainWindow || mainWindow.isDestroyed()) return;
    if (!Number.isFinite(screenX) || !Number.isFinite(screenY)) return;
    const nextX = Math.round(dragAnchor.winX + (screenX - dragAnchor.screenX));
    const nextY = Math.round(dragAnchor.winY + (screenY - dragAnchor.screenY));
    mainWindow.setPosition(nextX, nextY);
  });

  ipcMain.on('widget:resize-start', (_event, screenX, screenY) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (!Number.isFinite(screenX) || !Number.isFinite(screenY)) return;
    stopMorphAnimation();
    const [startW, startH] = mainWindow.getSize();
    resizeAnchor = { startW, startH, screenX, screenY };
  });

  ipcMain.on('widget:resize-move', (_event, screenX, screenY) => {
    if (!resizeAnchor || !mainWindow || mainWindow.isDestroyed()) return;
    if (!Number.isFinite(screenX) || !Number.isFinite(screenY)) return;
    const nextW = Math.min(700, Math.max(200, Math.round(resizeAnchor.startW + (screenX - resizeAnchor.screenX))));
    const nextH = Math.min(260, Math.max(55, Math.round(resizeAnchor.startH + (screenY - resizeAnchor.screenY))));
    if (!isExpandedMode) {
      const updated = settingsStore.update({ window: { width: nextW, height: nextH } }, { debounce: true });
      applyWindowSettings(updated);
    }
  });

  ipcMain.on('widget:set-expanded', (_event, expanded) => {
    setExpandedMode(Boolean(expanded));
  });

  ipcMain.on('widget:toggle-expanded', () => {
    setExpandedMode(!isExpandedMode);
  });

  ipcMain.on('widget:toggle-hud-edit', () => {
    setHudEditMode(!isHudEditMode);
  });

  ipcMain.on('settings:open', (_event, tab) => {
    openSettingsWindow(typeof tab === 'string' ? tab : 'vibe');
  });

  ipcMain.on('media:command', (_event, command, value) => {
    try {
      const allowed = ['TOGGLE_PLAY', 'NEXT', 'PREV', 'SHUFFLE', 'REPEAT', 'SEEK_RATIO', 'SET_VOLUME', 'TOGGLE_MUTE'];
      if (!allowed.includes(command)) return;

      const s = settingsStore ? settingsStore.get() : null;
      const soundTarget = s && s.window && s.window.soundTarget ? s.window.soundTarget : 'system';
      const clampedVal = typeof value === 'number' && Number.isFinite(value)
        ? Math.max(0, Math.min(1, value))
        : undefined;

      if (command === 'SET_VOLUME' || command === 'TOGGLE_MUTE') {
        if (soundTarget === 'system' || activeMediaOrigin !== 'chrome') {
          if (winMediaBridge && winMediaBridge.available) {
            winMediaBridge.sendMediaCommand(command, clampedVal);
            return;
          }
        }
        if (pipeServer) {
          const msg = { v: 1, type: 'MEDIA_COMMAND', command };
          if (clampedVal !== undefined) msg.value = clampedVal;
          pipeServer.broadcast(msg);
        }
        return;
      }

      if (activeMediaOrigin === 'radio' && radioService) {
        if (command === 'TOGGLE_PLAY') radioService.togglePlay();
        else if (command === 'NEXT') radioService.nextStation();
        else if (command === 'PREV') radioService.prevStation();
        return;
      }

      if (activeMediaOrigin === 'chrome' && pipeServer && pipeServer.clients.size > 0) {
        const msg = { v: 1, type: 'MEDIA_COMMAND', command };
        if (command === 'SEEK_RATIO' && clampedVal !== undefined) {
          msg.value = clampedVal;
        }
        pipeServer.broadcast(msg);
        return;
      }

      if (activeMediaOrigin === 'none' && command === 'TOGGLE_PLAY' && radioService && s && s.radio && s.radio.enabled247) {
        const cat = s.radio.category || 'english';
        radioService.start(cat);
        evaluateActiveMedia();
        return;
      }

      if (winMediaBridge && winMediaBridge.available) {
        const dur = (latestPlayback && latestPlayback.durationMs) || 0;
        winMediaBridge.sendMediaCommand(command, clampedVal, dur);
      }
    } catch {}
  });

  ipcMain.on('radio:set-category', (_event, category) => {
    if (!radioService || typeof category !== 'string') return;
    const curSource = settingsStore.get().lyrics.mediaSource;
    const nextSource = curSource === 'smtc' || curSource === 'chrome' ? 'auto' : curSource;
    const updated = settingsStore.update({
      lyrics: { mediaSource: nextSource },
      radio: { category, enabled247: true }
    });
    radioService.setCategory(updated.radio.category);
    applyWindowSettings(updated);
    evaluateActiveMedia();
  });

  ipcMain.on('radio:toggle-247', (_event, enabled) => {
    if (!radioService) return;
    const updated = settingsStore.update({ radio: { enabled247: Boolean(enabled) } });
    if (updated.radio.enabled247) {
      radioService.start(updated.radio.category);
    } else {
      radioService.stop();
    }
    applyWindowSettings(updated);
    evaluateActiveMedia();
  });

  ipcMain.on('radio:stream-error', () => {
    if (radioService && radioService.active && radioService.isPlaying) {
      radioService.nextStation();
    }
  });

  ipcMain.on('settings:close', () => {
    if (settingsWindow && !settingsWindow.isDestroyed()) {
      settingsWindow.close();
    }
  });

  ipcMain.on('widget:context-menu', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win !== mainWindow) return;
    buildContextMenu().popup({ window: win });
  });
}

async function fetchAndBroadcastTrackLyrics({ baseKey, title, artist, album, durationMs }) {
  broadcastLyricsLoaded({
    trackKey: baseKey,
    status: 'loading',
    title,
    artist,
    rawLrc: ''
  });

  const result = await lyricsEngine.lookupTrack({ title, artist, album, durationMs });
  if (currentTrackBaseKey === baseKey && result.status !== 'aborted') {
    const rawLrc =
      result.rawLrc ||
      (Array.isArray(result.lines) && result.lines.length > 0
        ? serializeLinesToLrc(result.lines)
        : result.plainLyrics || '');
    broadcastLyricsLoaded({
      trackKey: baseKey,
      title,
      artist,
      ...result,
      rawLrc
    });
  }
}

async function evaluateActiveMedia() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const s = settingsStore.get();
  const sourcePref = (s.lyrics && s.lyrics.mediaSource) || 'auto';
  const soundTarget = (s.window && s.window.soundTarget) || 'system';

  const chromeFresh = Boolean(latestChromePayload && (Date.now() - latestChromeAt) < 8000);
  const chromePlaying = Boolean(chromeFresh && latestChromePayload.isPlaying);
  const smtcAppLower = (latestSmtcPayload && latestSmtcPayload.sourceApp ? latestSmtcPayload.sourceApp : '').toLowerCase();
  const smtcIsSelf = smtcAppLower.includes('lyricfloat') || smtcAppLower.includes('electron');
  const smtcIsBrowser = smtcAppLower.includes('chrome') || smtcAppLower.includes('msedge') || smtcAppLower.includes('brave');
  const smtcActive = Boolean(!smtcIsSelf && latestSmtcPayload && latestSmtcPayload.active && latestSmtcPayload.title);
  const radioState = radioService ? radioService.getState() : null;

  let chosen = null;
  let origin = 'none';

  if (sourcePref === 'chrome') {
    if (latestChromePayload) {
      chosen = latestChromePayload;
      origin = 'chrome';
    }
  } else if (sourcePref === 'smtc') {
    if (smtcActive) {
      chosen = latestSmtcPayload;
      origin = 'smtc';
    }
  } else if (sourcePref === 'radio') {
    if (radioState && radioState.active) {
      chosen = radioState;
      origin = 'radio';
    }
  } else {
    // Auto: Prefer Chrome Spotify Web -> external Windows SMTC -> 24/7 Radio
    if (chromePlaying || (chromeFresh && (!smtcActive || smtcIsBrowser))) {
      chosen = latestChromePayload;
      origin = 'chrome';
    } else if (smtcActive && latestSmtcPayload.isPlaying) {
      chosen = latestSmtcPayload;
      origin = 'smtc';
    } else if (radioState && radioState.active) {
      chosen = radioState;
      origin = 'radio';
    } else if (smtcActive) {
      chosen = latestSmtcPayload;
      origin = 'smtc';
    }
  }

  // Keep renderer <audio> stream synced to radio state when radio is the active origin
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (origin === 'radio' && radioState && radioState.active) {
      mainWindow.webContents.send('radio:command', {
        action: radioState.isPlaying ? 'play' : 'pause',
        url: radioState.station.url,
        stationId: radioState.station.id,
        category: radioState.category
      });
    } else {
      mainWindow.webContents.send('radio:command', { action: 'stop' });
    }
  }

  activeMediaOrigin = origin;

  if (!chosen) {
    const wasConnected = Boolean(latestPlayback);
    const wasPlaying = lastIsPlaying;
    currentTrackBaseKey = '';
    currentTrackHadDuration = false;
    lastIsPlaying = false;
    latestPlayback = null;
    latestLyrics = null;
    if (lyricsEngine) lyricsEngine.cancelActive();
    syncVisibility(s);
    if (wasPlaying && s.window && s.window.dynamicIsland && !isExpandedMode) {
      applyWindowSettings(s, { animateMorph: true });
    }
    if (wasConnected) {
      const disconnectMsg = { v: 1, type: 'PLAYER_DISCONNECTED' };
      mainWindow.webContents.send('playback:state', disconnectMsg);
      if (settingsWindow && !settingsWindow.isDestroyed()) {
        settingsWindow.webContents.send('playback:state', disconnectMsg);
      }
      broadcastHealthUpdated();
    }
    return;
  }

  const effectivePayload = {
    ...chosen,
    source: origin === 'smtc' ? (chosen.sourceApp || 'Windows Media') : origin === 'radio' ? `Radio • ${chosen.categoryLabel}` : (chosen.source || 'spotify-web'),
    activeOrigin: origin,
    systemVolume: latestSystemAudio.volume,
    systemMuted: latestSystemAudio.muted,
    volume: soundTarget === 'spotify' && origin === 'chrome' && typeof chosen.volume === 'number'
      ? chosen.volume
      : latestSystemAudio.volume,
    muted: soundTarget === 'spotify' && origin === 'chrome' && typeof chosen.muted === 'boolean'
      ? chosen.muted
      : latestSystemAudio.muted
  };

  latestPlayback = effectivePayload;
  const outMsg = { v: 1, type: 'PLAYBACK_STATE', payload: effectivePayload };
  mainWindow.webContents.send('playback:state', outMsg);
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.webContents.send('playback:state', outMsg);
  }

  const { title, artist, album, durationMs, isPlaying } = effectivePayload;
  const prevIsPlaying = lastIsPlaying;
  lastIsPlaying = Boolean(isPlaying);
  syncVisibility(s);
  if (prevIsPlaying !== lastIsPlaying && s.window && s.window.dynamicIsland && !isExpandedMode) {
    isNotchDormant = false;
    applyWindowSettings(s, { animateMorph: true });
  }
  refreshNotchDormantTimer(s);

  const baseKey = `${String(artist).toLowerCase().trim()}|${String(title).toLowerCase().trim()}`;
  const hasDur = Number(durationMs) > 1000;

  if (baseKey === currentTrackBaseKey) {
    if (!currentTrackHadDuration && hasDur) {
      currentTrackHadDuration = true;
      if (!latestLyrics || latestLyrics.status === 'not_found') {
        await fetchAndBroadcastTrackLyrics({ baseKey, title, artist, album, durationMs });
      }
    }
    return;
  }

  currentTrackBaseKey = baseKey;
  currentTrackHadDuration = hasDur;
  broadcastHealthUpdated();
  await fetchAndBroadcastTrackLyrics({ baseKey, title, artist, album, durationMs });
}

async function handlePipeMessage(msg) {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  if (msg.type === 'PLAYER_DISCONNECTED') {
    latestChromePayload = null;
    latestChromeAt = 0;
    await evaluateActiveMedia();
    return;
  }

  if (msg.type === 'PLAYBACK_STATE' && msg.payload) {
    latestChromePayload = msg.payload;
    latestChromeAt = Date.now();
    await evaluateActiveMedia();
  }
}

app.whenReady().then(() => {
  if (!gotLock) return;
  const userDataDir = app.getPath('userData');
  settingsStore = new SettingsStore(userDataDir);
  const loadedSettings = settingsStore.load();

  // Auto-harden Chrome & Edge native messaging registration on startup
  try {
    const hostStatus = getNativeHostStatus({
      extensionId: loadedSettings.system.extensionId,
      localAppDataDir: process.env.LOCALAPPDATA,
      appDir: __dirname,
      isPackaged: app.isPackaged,
      resourcesPath: process.resourcesPath
    });
    if (!hostStatus.ok && hostStatus.hostExeExists) {
      ensureNativeHostRegistered({
        extensionId: loadedSettings.system.extensionId,
        localAppDataDir: process.env.LOCALAPPDATA,
        appDir: __dirname,
        isPackaged: app.isPackaged,
        resourcesPath: process.resourcesPath
      });
    }
  } catch {}

  cacheStore = new CacheStore(userDataDir, {
    maxEntries: loadedSettings.lyrics.maxCacheEntries,
    cacheTtlDays: loadedSettings.lyrics.cacheTtlDays,
    negativeCacheTtlHours: loadedSettings.lyrics.negativeCacheTtlHours
  });
  lyricsEngine = new LyricsEngine({
    cacheStore: loadedSettings.lyrics.cacheEnabled ? cacheStore : null
  });

  setupIpc();
  createWindow();

  pipeServer = new PipeServer();
  pipeServer.on('message', handlePipeMessage);
  pipeServer.on('error', () => {
    // Handled gracefully by PipeServer retry; prevent uncaughtException popup
  });
  pipeServer.start();

  winMediaBridge = new WinMediaBridge({
    appDir: __dirname,
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath
  });
  winMediaBridge.on('audio', (audioState) => {
    latestSystemAudio = audioState;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('audio:state', audioState);
    }
    if (settingsWindow && !settingsWindow.isDestroyed()) {
      settingsWindow.webContents.send('audio:state', audioState);
    }
  });
  winMediaBridge.on('smtc', (smtcState) => {
    latestSmtcPayload = smtcState;
    evaluateActiveMedia();
  });
  winMediaBridge.on('sys', (stats) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('sys:stats', stats);
    }
  });
  try {
    winMediaBridge.start();
  } catch {}

  radioService = new RadioService();
  radioService.on('state', () => {
    evaluateActiveMedia();
  });
  if (loadedSettings.radio && loadedSettings.radio.enabled247) {
    mainWindow.once('ready-to-show', () => {
      radioService.start(loadedSettings.radio.category || 'english');
    });
  }

  // On brand-new PC first run, open Studio so the user immediately sees the app & controls
  if (settingsStore.isFirstRun) {
    mainWindow.once('ready-to-show', () => {
      openSettingsWindow('vibe');
    });
  }

  // Stale Chrome heartbeat guard so closing Chrome falls back to Windows SMTC automatically
  setInterval(() => {
    if (latestChromePayload && Date.now() - latestChromeAt > 10000) {
      latestChromePayload = null;
      latestChromeAt = 0;
      evaluateActiveMedia();
    }
  }, 3000).unref();

  try {
    tray = new Tray(getAppIcon());
    tray.setToolTip('LyricFloat — Click for Studio');
    tray.on('click', () => openSettingsWindow('vibe'));
    refreshTrayMenu();
  } catch {}

  try {
    globalShortcut.register('CommandOrControl+Shift+L', toggleClickThrough);
  } catch {}

  const ensureOnDisplay = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const current = settingsStore.get();
    const [x, y] = mainWindow.getPosition();
    if (!isPointOnAnyDisplay(x, y, current.window.width, current.window.height)) {
      resetPosition();
    }
  };

  screen.on('display-removed', ensureOnDisplay);
  screen.on('display-metrics-changed', ensureOnDisplay);
});

let isAppQuitting = false;
app.on('before-quit', () => {
  isAppQuitting = true;
});

app.on('will-quit', () => {
  isAppQuitting = true;
  stopMorphAnimation();
  globalShortcut.unregisterAll();
  if (settingsStore) {
    settingsStore.flush();
  }
  if (pipeServer) {
    pipeServer.stop();
  }
  if (winMediaBridge) {
    winMediaBridge.stop();
  }
  if (radioService) {
    radioService.stop();
  }
});

// Keep tray & named pipe server alive; only quit explicitly via Tray/Context Quit
app.on('window-all-closed', () => {
  if (!isAppQuitting && (!mainWindow || mainWindow.isDestroyed())) {
    writeDiagLog('window-all-closed fired unexpectedly; recreating mainWindow');
    setTimeout(() => {
      if (!isAppQuitting && (!mainWindow || mainWindow.isDestroyed())) {
        createMainWindow();
      }
    }, 300);
  }
});
