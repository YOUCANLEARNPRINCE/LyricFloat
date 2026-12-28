'use strict';

const fs = require('fs');
const path = require('path');
const {
  app,
  BrowserWindow,
  clipboard,
  crashReporter,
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
const { WsBridge } = require('./ws-bridge');
const { CacheStore } = require('./cache-store');
const { LyricsEngine } = require('./lyrics-engine');
const { parseLrc, serializeLinesToLrc } = require('./lrc-parser');
const { WinMediaBridge } = require('./win-media-bridge');
const { ensureNativeHostRegistered, getNativeHostStatus, discoverExtensionIds } = require('./native-host-setup');
const { buildContextMenu: buildTrayContextMenu } = require('./tray-manager');
const { RadioService } = require('./radio-service');
const { createUpdaterService } = require('./updater');
const { getBundledExtensionDir, detectInstalledBrowsers, openExtensionInstallHelper } = require('./extension-helper');
const diagnostics = require('./diagnostics');
const geom = require('./window-geometry');
const { routeMediaCommand } = require('./playback-router');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

try {
  crashReporter.start({ uploadToServer: false });
} catch {}

app.on('second-instance', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.showInactive();
  }
  openSettingsWindow('vibe');
});

function writeDiagLog(message) {
  try {
    diagnostics.writeDiagLog(app.getPath('userData'), message);
  } catch {}
}

// Allow 24/7 standalone radio audio to auto-play on startup without requiring a click
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let mainWindow = null;
let settingsWindow = null;
let welcomeWindow = null;
let videoWindow = null;
let searchWindow = null;
let videoSessionConfigured = false;
const videoIdCache = new Map();
let tray = null;
let settingsStore = null;
let pipeServer = null;
let wsBridge = null;
let cacheStore = null;
let lyricsEngine = null;
let winMediaBridge = null;
let radioService = null;
let updaterService = null;
let isCursorInsideIslandWidget = false;

let currentTrackBaseKey = '';
let currentTrackHadDuration = false;
let lastIsPlaying = false;
let isExpandedMode = false;
let isHudEditMode = false;
let isUserHidden = false;
let hoveringUnlockBadge = false;
let isNotchHovered = false;
let isNotchDormant = false;
let notchDormantTimer = null;
let lastEffectiveIgnoreMouse = null;
let hasCustomWindowShape = false;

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
  return geom.getDefaultPosition(screen.getPrimaryDisplay(), width, height);
}

function isPointOnAnyDisplay(x, y, width, height) {
  return geom.isPointOnAnyDisplay(screen.getAllDisplays(), x, y, width, height);
}

function getTargetDisplay(settings, fallbackBounds = null) {
  const mode = settings && settings.window && settings.window.targetDisplayMode;
  if (mode === 'active') {
    try {
      const pt = screen.getCursorScreenPoint();
      return screen.getDisplayNearestPoint(pt) || screen.getPrimaryDisplay();
    } catch {}
  }
  if (fallbackBounds) {
    return screen.getDisplayMatching(fallbackBounds) || screen.getPrimaryDisplay();
  }
  return screen.getPrimaryDisplay();
}

function resolveWindowBounds(settings) {
  const { targetW, targetH } = getTargetDimensions(settings);
  if (settings.window.dynamicIsland) {
    const targetDisp = getTargetDisplay(settings);
    const wa = targetDisp.workArea;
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
  return geom.isFixedIslandStage(s, isHudEditMode, isUserHidden);
}

function computeClampedTargetBounds(fromBounds, targetW, targetH, anchorCenter = false, settings = null) {
  const activeSettings = settings || (settingsStore ? settingsStore.get() : null);
  const display = getTargetDisplay(activeSettings, fromBounds);
  return geom.computeClampedTargetBounds(display, fromBounds, targetW, targetH, anchorCenter, activeSettings, isHudEditMode, isUserHidden);
}

function getEffectiveRadii(height, settings) {
  const s = settings || (settingsStore ? settingsStore.get() : null);
  return geom.getEffectiveRadii(height, s, isExpandedMode, isUserHidden);
}

function getEffectiveCornerRadius(height, settings) {
  return getEffectiveRadii(height, settings).bottomRadius;
}

let deferredShapeTimer = null;

function cancelDeferredShapeUpdate() {
  if (deferredShapeTimer) {
    clearTimeout(deferredShapeTimer);
    deferredShapeTimer = null;
  }
}

function scheduleWidgetShapeUpdate(delayMs, settings = null) {
  cancelDeferredShapeUpdate();
  if (!delayMs || delayMs <= 0) {
    applyWidgetShape(0, 0, settings);
    return;
  }
  deferredShapeTimer = setTimeout(() => {
    deferredShapeTimer = null;
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const s = settings || (settingsStore ? settingsStore.get() : null);
    const b = mainWindow.getBounds();
    applyWidgetShape(b.width, b.height, s);
  }, delayMs);
}

function applyWidgetShape(width, height, settings = null) {
  cancelDeferredShapeUpdate();
  if (!mainWindow || mainWindow.isDestroyed() || typeof mainWindow.setShape !== 'function') return;
  try {
    const s = settings || (settingsStore ? settingsStore.get() : null);
    if (isFixedIslandStage(s)) {
      const card = geom.getIslandCardBounds(s, {
        isExpandedMode,
        isNotchDormant,
        isNotchHovered,
        lastIsPlaying
      });
      mainWindow.setShape(
        geom.buildOffsetRoundedRectShape(card.x, card.y, card.width, card.height, card.topRadius, card.bottomRadius)
      );
      hasCustomWindowShape = true;
      return;
    }
    const { topRadius, bottomRadius } = getEffectiveRadii(height, s);
    mainWindow.setShape(geom.buildRoundedRectShape(width, height, topRadius, bottomRadius));
    hasCustomWindowShape = true;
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
  if (winMediaBridge && winMediaBridge.available) {
    winMediaBridge.disableDwmNc(mainWindow.getNativeWindowHandle());
  }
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
  const disp = (mainWindow && !mainWindow.isDestroyed() ? screen.getDisplayMatching(mainWindow.getBounds()) : null) || screen.getPrimaryDisplay();
  return geom.getTargetDimensions(settings, disp, {
    isExpandedMode,
    isHudEditMode,
    isUserHidden,
    isNotchDormant,
    isNotchHovered,
    lastIsPlaying
  });
}

function syncIgnoreMouseEvents(clickThrough) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const s = settingsStore ? settingsStore.get() : null;
  const fixedStage = isFixedIslandStage(s);
  // When Win32 setShape() clips the window strictly to the pill/card, OS hit-testing
  // already passes clicks through the transparent margins with 0ms latency (no double-click drops).
  const shouldIgnore =
    (Boolean(clickThrough) && !hoveringUnlockBadge && !isHudEditMode) ||
    (fixedStage && !hasCustomWindowShape && !isCursorInsideIslandWidget);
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
  if (isUserHidden) {
    // Stealth Hide Mode keeps the compact Song Disc or iPhone Small Notch visible on screen
    if (!mainWindow.isVisible()) mainWindow.showInactive();
    return;
  }
  const isSettingsOpen = Boolean(settingsWindow && !settingsWindow.isDestroyed());
  if (isSettingsOpen || isHudEditMode) {
    if (!mainWindow.isVisible()) mainWindow.showInactive();
    return;
  }

  // Dynamic Island remains visible in dormant pill state instead of vanishing on pause (LF-005)
  if (!settings.window.dynamicIsland && settings.window.hideWhenPaused && !lastIsPlaying && currentTrackBaseKey !== '') {
    if (mainWindow.isVisible()) mainWindow.hide();
  } else if (!mainWindow.isVisible()) {
    mainWindow.showInactive();
  }
}

function applyWindowSettings(settings, { animateMorph = false, meta = null, liveScrub = false, prevSettings = null } = {}) {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  const geomChanged =
    !prevSettings ||
    animateMorph ||
    settings.window.width !== prevSettings.window.width ||
    settings.window.height !== prevSettings.window.height ||
    settings.window.dynamicIsland !== prevSettings.window.dynamicIsland ||
    settings.window.notchStyle !== prevSettings.window.notchStyle ||
    settings.window.hideStyle !== prevSettings.window.hideStyle ||
    settings.window.shapePreset !== prevSettings.window.shapePreset ||
    settings.window.targetDisplayMode !== prevSettings.window.targetDisplayMode ||
    settings.appearance.borderRadius !== prevSettings.appearance.borderRadius ||
    settings.lyrics.syncMode !== prevSettings.lyrics.syncMode;

  if (geomChanged) {
    const { targetW, targetH } = getTargetDimensions(settings);
    if (animateMorph) {
      animateWidgetMorph(targetW, targetH, 320, settings);
    } else {
      resizeWidgetWindowImmediate(targetW, targetH, settings);
    }
  }

  if (!liveScrub) {
    const pinOnTop = Boolean(settings.window.alwaysOnTop);
    mainWindow.setAlwaysOnTop(pinOnTop, 'screen-saver', 1);
    try {
      mainWindow.setVisibleOnAllWorkspaces(pinOnTop, { visibleOnFullScreen: pinOnTop });
    } catch {}
    if (pinOnTop && mainWindow.isVisible()) {
      try { mainWindow.moveTop(); } catch {}
    }
    syncIgnoreMouseEvents(settings.window.clickThrough);
    syncVisibility(settings);
    if (winMediaBridge && winMediaBridge.available) {
      winMediaBridge.disableDwmNc(mainWindow.getNativeWindowHandle());
    }

    if (app.isPackaged) {
      try {
        app.setLoginItemSettings({ openAtLogin: Boolean(settings.window.launchAtLogin) });
      } catch {}
    }
  }

  const outMeta = {
    ...(meta || {}),
    islandMetrics: geom.getIslandMetrics(settings)
  };
  mainWindow.webContents.send('settings:updated', settings, outMeta);
  if (!liveScrub && settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.webContents.send('settings:updated', settings, outMeta);
  }
  if (!liveScrub) {
    refreshTrayMenu();
  }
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
  const curSettings = settingsStore.get();
  if (isFixedIslandStage(curSettings) && mainWindow && !mainWindow.isDestroyed()) {
    const b = mainWindow.getBounds();
    const { targetW, targetH } = getTargetDimensions(curSettings);
    if (b.width === targetW && b.height === targetH) {
      if (isExpandedMode) {
        // Opening: expand Win32 hit-mask immediately so CSS grows into it without clipping
        applyWidgetShape(b.width, b.height, curSettings);
      } else {
        // Collapsing: let CSS shrink animation finish cleanly before tightening Win32 hit-mask
        scheduleWidgetShapeUpdate(290, curSettings);
      }
      refreshTrayMenu();
      return;
    }
  }
  applyWindowSettings(curSettings, { animateMorph: true });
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
  const curSettings = settingsStore.get();
  if (isFixedIslandStage(curSettings) && mainWindow && !mainWindow.isDestroyed()) {
    const b = mainWindow.getBounds();
    const { targetW, targetH } = getTargetDimensions(curSettings);
    if (b.width === targetW && b.height === targetH) {
      applyWindowSettings(curSettings, { animateMorph: false });
      return;
    }
  }
  applyWindowSettings(curSettings, { animateMorph: true });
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
    width: 748,
    height: 660,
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

function openWelcomeWindow() {
  if (welcomeWindow && !welcomeWindow.isDestroyed()) {
    if (welcomeWindow.isMinimized()) welcomeWindow.restore();
    welcomeWindow.show();
    welcomeWindow.focus();
    return;
  }

  welcomeWindow = new BrowserWindow({
    width: 516,
    height: 456,
    resizable: false,
    maximizable: false,
    minimizable: true,
    frame: false,
    backgroundColor: '#090b10',
    title: 'Welcome to LyricFloat',
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  welcomeWindow.setMenuBarVisibility(false);
  welcomeWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  welcomeWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  welcomeWindow.loadFile(path.join(__dirname, '../renderer/welcome.html'));
  welcomeWindow.on('closed', () => {
    welcomeWindow = null;
  });
}

async function resolveYouTubeVideoId(title, artist) {
  const cleanTitle = String(title || '').trim();
  const cleanArtist = String(artist || '').trim();
  if (!cleanTitle) return '';
  const cacheKey = `${cleanArtist.toLowerCase()}|${cleanTitle.toLowerCase()}`;
  if (videoIdCache.has(cacheKey)) return videoIdCache.get(cacheKey);

  const query = `${cleanTitle} ${cleanArtist} official music video`.trim();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9'
      }
    });
    if (!res.ok) return '';
    const html = await res.text();
    const match = /"videoId":"([A-Za-z0-9_-]{11})"/.exec(html);
    const id = match ? match[1] : '';
    if (videoIdCache.size > 120) videoIdCache.clear();
    videoIdCache.set(cacheKey, id);
    return id;
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

function toggleQuickSearchWindow(forceOpen = null) {
  if (searchWindow && !searchWindow.isDestroyed()) {
    if (forceOpen === true) {
      searchWindow.show();
      searchWindow.focus();
      return;
    }
    searchWindow.close();
    return;
  }
  if (forceOpen === false) return;

  const current = settingsStore ? settingsStore.get() : null;
  const display = getTargetDisplay(current);
  const wa = display.workArea;
  const winW = 460;
  const winH = 114;
  const x = Math.round(wa.x + (wa.width - winW) / 2);
  const y = Math.round(wa.y + 68);

  searchWindow = new BrowserWindow({
    x,
    y,
    width: winW,
    height: winH,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    focusable: true,
    alwaysOnTop: true,
    backgroundColor: '#00000000',
    title: 'LyricFloat Quick Search',
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  });
  searchWindow.setAlwaysOnTop(true, 'screen-saver', 2);
  searchWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  searchWindow.loadFile(path.join(__dirname, '../renderer/search.html'));
  searchWindow.once('ready-to-show', () => {
    if (searchWindow && !searchWindow.isDestroyed()) {
      searchWindow.show();
      searchWindow.focus();
    }
  });
  searchWindow.on('blur', () => {
    setTimeout(() => {
      if (searchWindow && !searchWindow.isDestroyed() && !searchWindow.isFocused()) {
        searchWindow.close();
      }
    }, 120);
  });
  searchWindow.on('closed', () => {
    searchWindow = null;
  });
}

function toggleVideoPlayerWindow() {
  if (videoWindow && !videoWindow.isDestroyed()) {
    videoWindow.close();
    return;
  }
  const current = settingsStore ? settingsStore.get() : null;
  const display = getTargetDisplay(current);
  const wa = display.workArea;
  const winW = 420;
  const winH = 276;
  const x = Math.max(wa.x + 16, wa.x + wa.width - winW - 20);
  const y = wa.y + 20;

  videoWindow = new BrowserWindow({
    x,
    y,
    width: winW,
    height: winH,
    minWidth: 300,
    minHeight: 200,
    frame: false,
    resizable: true,
    alwaysOnTop: true,
    backgroundColor: '#0a0c11',
    title: 'LyricFloat Mini Video',
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      partition: 'lyricfloat-video',
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  });

  if (!videoSessionConfigured) {
    videoSessionConfigured = true;
    try {
      videoWindow.webContents.session.webRequest.onBeforeSendHeaders(
        { urls: ['https://www.youtube.com/*', 'https://www.youtube-nocookie.com/*'] },
        (details, callback) => {
          const headers = { ...details.requestHeaders };
          headers.Referer = 'https://www.youtube.com/';
          headers.Origin = 'https://www.youtube.com';
          callback({ requestHeaders: headers });
        }
      );
    } catch {}
  }

  videoWindow.setAlwaysOnTop(true, 'screen-saver', 1);
  videoWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  videoWindow.loadFile(path.join(__dirname, '../renderer/video.html'));
  videoWindow.on('closed', () => {
    videoWindow = null;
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

function toggleWidgetVisibility(forceHidden = null) {
  const nextHidden = typeof forceHidden === 'boolean' ? forceHidden : !isUserHidden;
  if (nextHidden === isUserHidden) return;
  isUserHidden = nextHidden;

  if (isUserHidden && isExpandedMode) {
    isExpandedMode = false;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('widget:expanded-changed', false);
    }
    if (settingsWindow && !settingsWindow.isDestroyed()) {
      settingsWindow.webContents.send('widget:expanded-changed', false);
    }
  }
  if (isUserHidden && isHudEditMode) {
    isHudEditMode = false;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('widget:hud-edit-changed', false);
    }
    if (settingsWindow && !settingsWindow.isDestroyed()) {
      settingsWindow.webContents.send('widget:hud-edit-changed', false);
    }
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('widget:hidden-changed', isUserHidden);
  }
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.webContents.send('widget:hidden-changed', isUserHidden);
  }

  const s = settingsStore ? settingsStore.get() : null;
  if (s) {
    applyWindowSettings(s, { animateMorph: false });
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (!mainWindow.isVisible()) mainWindow.showInactive();
    if (s && s.window && s.window.alwaysOnTop) {
      mainWindow.setAlwaysOnTop(true, 'screen-saver', 1);
      try { mainWindow.moveTop(); } catch {}
    }
  }
  refreshTrayMenu();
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
  return buildTrayContextMenu({
    settings: s,
    isExpandedMode,
    isHudEditMode,
    isUserHidden,
    onToggleExpand: () => setExpandedMode(!isExpandedMode),
    onToggleDynamicIsland: () => {
      const updated = settingsStore.update({ window: { dynamicIsland: !s.window.dynamicIsland } });
      applyWindowSettings(updated, { animateMorph: true });
    },
    onToggleHudEdit: () => setHudEditMode(!isHudEditMode),
    onToggleSyncMode: toggleSyncMode,
    onOpenSettings: (tab) => openSettingsWindow(tab),
    onOpenWelcome: () => openWelcomeWindow(),
    onToggleVisibility: () => toggleWidgetVisibility(),
    onToggleClickThrough: toggleClickThrough,
    onToggleAlwaysOnTop: toggleAlwaysOnTop,
    onResetPosition: resetPosition,
    onQuit: () => app.quit()
  });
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
    paintWhenInitiallyHidden: true,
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

  mainWindow.setMenu(null);
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    applyWindowSettings(settingsStore.get());
    mainWindow.showInactive();
    if (winMediaBridge && winMediaBridge.available) {
      winMediaBridge.disableDwmNc(mainWindow.getNativeWindowHandle());
    }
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
  const extensionId = s && s.system ? s.system.extensionId : '';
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
    wsBridgeClients: wsBridge ? wsBridge.clients.size : 0,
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

  ipcMain.handle('ext:get-info', () => {
    const extDir = getBundledExtensionDir({
      isPackaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
      appDir: __dirname
    });
    const browsers = detectInstalledBrowsers();
    return {
      extDir,
      exists: fs.existsSync(path.join(extDir, 'manifest.json')),
      browsers: Object.keys(browsers).filter((k) => Boolean(browsers[k]))
    };
  });

  ipcMain.handle('ext:open-install-helper', (_event, browser) => {
    const safeBrowser = typeof browser === 'string' ? browser : 'auto';
    return openExtensionInstallHelper({
      browser: safeBrowser,
      isPackaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
      appDir: __dirname,
      shell,
      clipboard
    });
  });

  ipcMain.handle('app:open-logs', () => diagnostics.openLogsFolder(app.getPath('userData'), shell));

  ipcMain.handle('app:check-updates', async () => {
    if (updaterService && app.isPackaged && !process.windowsStore) {
      await updaterService.checkForUpdates({ manual: true });
    }
    return diagnostics.checkForUpdates(app.getVersion());
  });

  ipcMain.handle('app:get-update-state', () => {
    return updaterService ? updaterService.getState() : { status: 'idle', currentVersion: app.getVersion() };
  });

  ipcMain.on('app:install-update', () => {
    if (updaterService) updaterService.quitAndInstall();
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
    const hasHeavyWindowToggle =
      updated.window.alwaysOnTop !== prev.window.alwaysOnTop ||
      updated.window.clickThrough !== prev.window.clickThrough ||
      updated.window.dynamicIsland !== prev.window.dynamicIsland ||
      updated.window.notchStyle !== prev.window.notchStyle ||
      updated.window.hideWhenPaused !== prev.window.hideWhenPaused ||
      updated.window.launchAtLogin !== prev.window.launchAtLogin;
    applyWindowSettings(updated, {
      animateMorph: needsMorph,
      liveScrub: !hasHeavyWindowToggle && !needsMorph,
      prevSettings: prev,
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
      audio: latestSystemAudio,
      expanded: isExpandedMode,
      hudEdit: isHudEditMode,
      hidden: isUserHidden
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
      if (isNotchHovered && isNotchDormant) {
        isNotchDormant = false;
      }
      // Growing on hover: open Win32 mask immediately; Shrinking on mouseleave: wait for 240ms CSS shrink
      scheduleWidgetShapeUpdate(isNotchHovered ? 0 : 250, s);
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

  ipcMain.on('widget:drag-end', () => {
    dragAnchor = null;
    if (!mainWindow || mainWindow.isDestroyed() || isUserHidden) return;
    const s = settingsStore ? settingsStore.get() : null;
    if (s && s.window && s.window.dynamicIsland) {
      const { targetW, targetH } = getTargetDimensions(s);
      animateWidgetMorph(targetW, targetH, 280, s);
    }
  });

  ipcMain.on('widget:hide', () => {
    toggleWidgetVisibility(true);
  });

  ipcMain.on('widget:toggle-visibility', () => {
    toggleWidgetVisibility();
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

  ipcMain.on('app:complete-onboarding', () => {
    if (settingsStore) {
      const updated = settingsStore.update({ system: { onboardingDone: true } });
      applyWindowSettings(updated);
    }
    if (welcomeWindow && !welcomeWindow.isDestroyed()) {
      welcomeWindow.close();
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
    }
  });

  ipcMain.handle('media:command', (_event, command, value) => {
    try {
      const s = settingsStore ? settingsStore.get() : null;
      const hasBrowserClient =
        (pipeServer && pipeServer.clients.size > 0) ||
        (wsBridge && wsBridge.clients.size > 0);
      const hasSmtcSession = Boolean(latestSmtcPayload && latestSmtcPayload.active);

      return routeMediaCommand({
        command,
        value,
        settings: s,
        activeMediaOrigin,
        hasBrowserClient,
        hasSmtcSession,
        winMediaAvailable: Boolean(winMediaBridge && winMediaBridge.available),
        radioEnabled247: Boolean(s && s.radio && s.radio.enabled247),
        radioCategory: (s && s.radio && s.radio.category) || 'english',
        latestDurationMs: (latestPlayback && latestPlayback.durationMs) || 0,
        sendToBrowser: (msg) => {
          if (wsBridge && wsBridge.clients.size > 0) {
            wsBridge.broadcast(msg);
          } else if (pipeServer) {
            pipeServer.broadcast(msg);
          }
        },
        sendToWinMedia: (cmd, val, dur) => {
          if (winMediaBridge && winMediaBridge.available) {
            winMediaBridge.sendMediaCommand(cmd, val, dur);
          }
        },
        controlRadio: (cmd) => {
          if (!radioService) return;
          if (cmd === 'TOGGLE_PLAY') radioService.togglePlay();
          else if (cmd === 'NEXT') radioService.nextStation();
          else if (cmd === 'PREV') radioService.prevStation();
        },
        startRadio: (cat) => {
          if (!radioService) return;
          radioService.start(cat);
          evaluateActiveMedia();
        }
      });
    } catch {
      return { ok: false, reason: 'INTERNAL_ERROR' };
    }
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

  ipcMain.on('video:toggle', () => toggleVideoPlayerWindow());
  ipcMain.on('video:close', () => {
    if (videoWindow && !videoWindow.isDestroyed()) videoWindow.close();
  });
  ipcMain.handle('video:resolve-track', async (_event, title, artist) => {
    const videoId = await resolveYouTubeVideoId(title, artist);
    return { ok: Boolean(videoId), videoId };
  });

  ipcMain.on('search:toggle', () => toggleQuickSearchWindow());
  ipcMain.on('search:close', () => {
    if (searchWindow && !searchWindow.isDestroyed()) searchWindow.close();
  });

  ipcMain.handle('media:quick-search', (_event, query, platform) => {
    const q = typeof query === 'string' ? query.trim().slice(0, 140) : '';
    if (!q) return { ok: false };
    const encoded = encodeURIComponent(q);
    const urls = {
      spotify: `https://open.spotify.com/search/${encoded}`,
      ytmusic: `https://music.youtube.com/search?q=${encoded}`,
      youtube: `https://www.youtube.com/results?search_query=${encoded}`,
      soundcloud: `https://soundcloud.com/search?q=${encoded}`,
      apple: `https://music.apple.com/search?term=${encoded}`
    };
    const targetUrl = urls[platform] || urls.spotify;
    shell.openExternal(targetUrl).catch(() => {});
    return { ok: true, url: targetUrl };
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
    } else if (smtcActive) {
      chosen = latestSmtcPayload;
      origin = 'smtc';
    } else if (radioState && radioState.active) {
      chosen = radioState;
      origin = 'radio';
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
  if (videoWindow && !videoWindow.isDestroyed()) {
    videoWindow.webContents.send('playback:state', outMsg);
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

  wsBridge = new WsBridge();
  wsBridge.on('message', handlePipeMessage);
  wsBridge.on('error', () => {
    // Handled gracefully by WsBridge retry; prevent uncaughtException popup
  });
  wsBridge.start();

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
  try {
    winMediaBridge.start();
    if (mainWindow && !mainWindow.isDestroyed()) {
      winMediaBridge.disableDwmNc(mainWindow.getNativeWindowHandle());
    }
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

  updaterService = createUpdaterService({
    getSettings: () => (settingsStore ? settingsStore.get() : null),
    updateSettings: (patch) => (settingsStore ? settingsStore.update(patch) : null),
    writeDiagLog,
    broadcastUpdateState: (updateState) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('updater:state', updateState);
      }
      if (settingsWindow && !settingsWindow.isDestroyed()) {
        settingsWindow.webContents.send('updater:state', updateState);
      }
    }
  });
  updaterService.init();

  // On brand-new PC / un-onboarded run, open the First-Run Welcome Wizard
  if (!loadedSettings.system || !loadedSettings.system.onboardingDone) {
    mainWindow.once('ready-to-show', () => {
      openWelcomeWindow();
    });
  }

  // Stale Chrome heartbeat guard + Windows always-on-top Z-order re-assertion
  setInterval(() => {
    if (latestChromePayload && Date.now() - latestChromeAt > 10000) {
      latestChromePayload = null;
      latestChromeAt = 0;
      evaluateActiveMedia();
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      const current = settingsStore.get();
      if (current.window.alwaysOnTop) {
        if (mainWindow.isMinimized()) {
          mainWindow.restore();
          mainWindow.showInactive();
        }
        if (mainWindow.isVisible()) {
          mainWindow.setAlwaysOnTop(true, 'screen-saver', 1);
        }
      }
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
    globalShortcut.register('CommandOrControl+Shift+H', () => toggleWidgetVisibility());
    globalShortcut.register('CommandOrControl+Shift+K', () => {
      toggleQuickSearchWindow();
    });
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
  if (wsBridge) {
    wsBridge.stop();
  }
  if (winMediaBridge) {
    winMediaBridge.stop();
  }
  if (radioService) {
    radioService.stop();
  }
  if (updaterService) {
    updaterService.dispose();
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
