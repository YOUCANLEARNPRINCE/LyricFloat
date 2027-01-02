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
const { WsBridge } = require('./ws-bridge');
const { CacheStore } = require('./cache-store');
const { LyricsEngine } = require('./lyrics-engine');
const { parseLrc, serializeLinesToLrc } = require('./lrc-parser');
const { WinMediaBridge } = require('./win-media-bridge');
const { buildContextMenu: buildTrayContextMenu } = require('./tray-manager');
const { RadioService } = require('./radio-service');
const { createUpdaterService } = require('./updater');
const { getBundledExtensionDir, detectInstalledBrowsers, openExtensionInstallHelper } = require('./extension-helper');
const diagnostics = require('./diagnostics');
const geom = require('./window-geometry');
const { GlassBackdrops } = require('./glass-backdrops');
const { GlassWindows } = require('./glass-windows');
const { routeMediaCommand } = require('./playback-router');
const { findVideos } = require('./youtube-search');
const { isBrowserStateLive, pickActiveMedia } = require('./media-source');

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
  openSettingsWindow();
});

function writeDiagLog(message) {
  try {
    diagnostics.writeDiagLog(app.getPath('userData'), message);
  } catch {}
}

// Allow 24/7 standalone radio audio to auto-play on startup without requiring a click
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let mainWindow = null;
let videoSessionConfigured = false;
const videoIdCache = new Map();
let tray = null;
let settingsStore = null;
let wsBridge = null;
let cacheStore = null;
let lyricsEngine = null;
let winMediaBridge = null;
let radioService = null;
let updaterService = null;

let currentTrackBaseKey = '';
let currentTrackHadDuration = false;
let lastIsPlaying = false;
let isExpandedMode = false;
let isNotchHovered = false;
let currentLayout = null;
let glassTrail = [];
let pageCrashes = [];
let launchAtLoginSet = null;
let shapeTimer = null;
// The bounds the player's window was last given
let stageBounds = null;
// Where the player at the top goes while Settings is open, or null for its usual place
let middleX = null;
let lastMiddleX = null;

let dragAnchor = null;
let spareSearchTimer = null;
let spareSettingsTimer = null;

const hiddenFromCapture = new WeakMap();
const backdrops = new GlassBackdrops({ screen, getBridge: () => winMediaBridge });
const glassWindows = new GlassWindows({
  lightUp: lightUpWindow,
  putOut: (slot) => {
    backdrops.hide(slot);
    applyCapturePolicy();
  },
  onOpened: () => applyCapturePolicy()
});

let latestPlayback = null;
let latestLyrics = null;
let latestChromePayload = null;
let latestChromeAt = 0;
let latestChromeClient = null;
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

// No window ever leaves its own page or gets camera, location or notification access
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-navigate', (event) => event.preventDefault());
  contents.session.setPermissionRequestHandler((_wc, permission, allow) => allow(permission === 'fullscreen'));
});

app.on('child-process-gone', (_event, details) => {
  writeDiagLog(`child-process-gone: ${JSON.stringify(details)}`);
});

function getTargetDisplay(settings) {
  const { window: win } = settings;
  if (geom.getHome(settings) === 'top') {
    return win.targetDisplayMode === 'active'
      ? screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
      : screen.getPrimaryDisplay();
  }
  const [x, y] = geom.getHome(settings) === 'disc' ? [win.discX, win.discY] : [win.x, win.y];
  return geom.findDisplayAt(screen.getAllDisplays(), x, y) || screen.getPrimaryDisplay();
}

function getWidgetState() {
  return {
    expanded: isExpandedMode,
    hovered: isNotchHovered,
    playing: lastIsPlaying,
    middleX
  };
}

const SHAPE_SETTLE_MS = 700;
// How long the glass needs to come to rest
const MOTION_MS = 800;

const VIDEO_SIZE = { width: 428, height: 296, min: { width: 320, height: 220 }, max: { width: 1280, height: 800 } };

// Extra screen around the glass, so the rim can bend in what lies just outside it
const BACKDROP_MARGIN = 48;

function isGlassLive(settings) {
  return settings.appearance.liveGlass && Boolean(winMediaBridge && winMediaBridge.available);
}

/**
 * Live glass must never film itself. Either Windows leaves our windows out of every picture of
 * the screen, which the person can choose, or the helper alone leaves them out of its own.
 */
function applyCapturePolicy(settings = settingsStore.get()) {
  const windows = [mainWindow, ...glassWindows.all()].filter((win) => win && !win.isDestroyed());
  const hide = settings.appearance.hideFromCapture;
  for (const win of windows) {
    if (hiddenFromCapture.get(win) === hide) continue;
    hiddenFromCapture.set(win, hide);
    win.setContentProtection(hide);
  }
  if (winMediaBridge && winMediaBridge.available) {
    winMediaBridge.leaveOut(hide ? [] : windows.map((win) => win.getNativeWindowHandle()));
  }
}

/** Search, video, Settings and the guide. Says whether a live picture is on its way. */
function lightUpWindow(slot, win, isNewPage = false) {
  if (isNewPage) backdrops.forget(slot);
  if (!isGlassLive(settingsStore.get())) {
    backdrops.hide(slot, { clear: true });
    return false;
  }
  // Large panes are heavily frosted, so they need neither full detail nor every frame
  const small = slot === 'search';
  return backdrops.show(slot, win, win.getBounds(), small ? {} : { detail: 0.5, everyMs: 160 });
}

/**
 * Asks for the part of the screen behind the player. It is always the whole open player's part:
 * asking for another size when the play button splits off or the player opens changes the
 * picture in the middle of the motion.
 */
function updateBackdrop(settings = settingsStore.get()) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const live = isGlassLive(settings);
  if (!live || !mainWindow.isVisible()) {
    backdrops.hide('player', { clear: !live });
    return;
  }
  const b = mainWindow.getBounds();
  const m = BACKDROP_MARGIN;
  backdrops.show('player', mainWindow, { x: b.x - m, y: b.y - m, width: b.width + m * 2, height: b.height + m * 2 });
}

/** dragAt: where the glass is being dragged to, before that place is saved. */
function placePlayer(settings = settingsStore.get(), state = getWidgetState(), dragAt = dragAnchor && dragAnchor.at) {
  const display = dragAt ? screen.getDisplayNearestPoint(dragAt) : getTargetDisplay(settings);
  return geom.getPlacement(settings, state, display, dragAt);
}

/** Recomputes the glass boxes, moves the stage if needed and lets the renderer spring there. */
function applyLayout(settings = settingsStore.get()) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const { origin, layout: next } = placePlayer(settings);
  const bounds = { ...origin, width: next.stage.w, height: next.stage.h };
  const moved = geom.needsMove(bounds, stageBounds, mainWindow.getBounds());
  const arrives = moved && Boolean(currentLayout) && (currentLayout.view !== next.view || middleX !== lastMiddleX);
  lastMiddleX = middleX;

  // Photographing the screen can hold up Windows' own drawing, so it waits while the glass moves
  if (!moved && currentLayout && winMediaBridge) winMediaBridge.pauseBackdrops(MOTION_MS);

  // While the glass travels, the window shape covers everywhere it has been since it last rested
  if (moved) glassTrail = [];
  glassTrail.push(next);
  currentLayout = next;
  if (moved) {
    stageBounds = bounds;
    mainWindow.setBounds(bounds);
  }
  mainWindow.setShape(geom.getWindowShape(glassTrail));
  if (shapeTimer) clearTimeout(shapeTimer);
  shapeTimer = setTimeout(() => {
    shapeTimer = null;
    glassTrail = [currentLayout];
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setShape(geom.getWindowShape(glassTrail));
    }
  }, SHAPE_SETTLE_MS);

  mainWindow.webContents.send('widget:layout', { ...next, jump: moved && !arrives, arrive: arrives });
  updateBackdrop(settings);
}

function applyWindowSettings(settings) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  applyLayout(settings);

  const pinOnTop = settings.window.alwaysOnTop;
  mainWindow.setAlwaysOnTop(pinOnTop, 'screen-saver', 1);
  try {
    mainWindow.setVisibleOnAllWorkspaces(pinOnTop, { visibleOnFullScreen: pinOnTop });
  } catch {}
  mainWindow.setIgnoreMouseEvents(settings.window.clickThrough);
  applyCapturePolicy(settings);
  updateBackdrop(settings);
  glassWindows.refresh();

  if (app.isPackaged && settings.window.launchAtLogin !== launchAtLoginSet) {
    launchAtLoginSet = settings.window.launchAtLogin;
    try {
      app.setLoginItemSettings({
        openAtLogin: settings.window.launchAtLogin,
        // The portable file runs from a temporary folder that is gone at the next start
        path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath
      });
    } catch {}
  }
  sendToUi('settings:updated', settings);
  refreshTrayMenu();
}

/** Sends to the player and every open window around it. */
function sendToUi(channel, ...args) {
  for (const win of [mainWindow, ...glassWindows.all()]) {
    if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
  }
}

function setExpandedMode(expanded) {
  if (expanded === isExpandedMode) return;
  isExpandedMode = expanded;
  sendToUi('widget:expanded-changed', expanded);
  applyLayout();
  keepSettingsReady();
  refreshTrayMenu();
}

function openSettingsWindow(initialTab = 'player') {
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
    mainWindow.showInactive();
  }

  const open = glassWindows.get('settings');
  if (open) {
    if (open.isMinimized()) open.restore();
    open.show();
    open.focus();
    open.webContents.send('settings:select-tab', initialTab);
    return;
  }

  const settings = settingsStore.get();
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const spare = glassWindows.waiting.get('settings');
  const win = spare ? spare.win : createSettingsWindow(display, false);
  const place = placeSettings(display);
  if (spare) glassWindows.present('settings', place);
  if (display.id === getTargetDisplay(settings).id) {
    middleX = place.middleX;
    applyLayout();
  }
  win.once('closed', () => {
    middleX = null;
    applyLayout();
  });
  const selectTab = () => {
    if (!win.isDestroyed()) win.webContents.send('settings:select-tab', initialTab);
  };
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', selectTab);
  else selectTab();
}

const settingsSize = ({ workArea }) => ({ width: 860, height: Math.min(680, workArea.height - geom.PANEL_MARGIN * 2) });

function placeSettings(display) {
  const { width, height } = settingsSize(display);
  const room = geom.PANEL_MARGIN * 2;
  return geom.getSettingsPlace(settingsStore.get(), { width: width + room, height: height + room }, display);
}

function createSettingsWindow(display, asSpare) {
  const { x, y } = placeSettings(display);
  return glassWindows.create('settings', {
    page: 'settings.html',
    x,
    y,
    ...settingsSize(display),
    litMs: 700,
    title: 'LyricFloat Settings',
    minimizable: true,
    asSpare
  });
}

/** Settings opens from the open player, so its page is loaded while that is open, and only then. */
function keepSettingsReady() {
  clearTimeout(spareSettingsTimer);
  spareSettingsTimer = setTimeout(() => {
    const spare = glassWindows.waiting.get('settings');
    if (!isExpandedMode) {
      if (spare && !spare.win.isDestroyed()) spare.win.close();
    } else if (!spare && !glassWindows.get('settings') && !isAppQuitting) {
      createSettingsWindow(getTargetDisplay(settingsStore.get()), true);
    }
  }, isExpandedMode ? 900 : 5000);
}

function openWelcomeWindow() {
  const open = glassWindows.get('welcome');
  if (open) {
    if (open.isMinimized()) open.restore();
    open.show();
    open.focus();
    return;
  }
  glassWindows.create('welcome', {
    page: 'welcome.html',
    width: 560,
    height: 600,
    title: 'Welcome to LyricFloat',
    minimizable: true
  });
}

/** Best match first. The panel tries the next one when a video can't play in other apps. */
async function findYouTubeVideos(title, artist) {
  const cleanTitle = String(title || '').trim();
  const cleanArtist = String(artist || '').trim();
  if (!cleanTitle) return [];
  const cacheKey = `${cleanArtist.toLowerCase()}|${cleanTitle.toLowerCase()}`;
  if (videoIdCache.has(cacheKey)) return videoIdCache.get(cacheKey);
  const ids = await findVideos(`${cleanTitle} ${cleanArtist} official music video`.trim());
  if (videoIdCache.size > 120) videoIdCache.clear();
  // A failed search is not remembered, so the next try can work
  if (ids.length) videoIdCache.set(cacheKey, ids);
  return ids;
}

/** Where the open player is on the screen, so search can stay clear of it. */
function getPlayerBox(settings) {
  if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible()) return null;
  const { origin, layout: { content, drop } } = placePlayer(settings, { ...getWidgetState(), expanded: true });
  return { x: origin.x + content.x, y: origin.y + content.y, w: content.w, h: drop.y + drop.h - content.y };
}

function createSearchWindow(asSpare) {
  const current = settingsStore.get();
  const { open, closed } = geom.getSearchLayout();
  const win = glassWindows.create('search', {
    page: 'search.html',
    ...geom.getSearchOrigin(getTargetDisplay(current), getPlayerBox(current)),
    width: open.stage.w,
    height: open.stage.h,
    // Clicks next to the glass reach what is behind it
    shape: geom.getWindowShape([open, closed]),
    layouts: { open, closed },
    level: 2,
    asSpare,
    stillPicture: true,
    minimizable: false,
    skipTaskbar: true,
    title: 'LyricFloat Quick Search'
  });
  win.on('blur', () => {
    setTimeout(() => {
      if (!win.isDestroyed() && !win.isFocused()) glassWindows.leave('search');
    }, 120);
  });
  win.on('closed', keepSearchReady);
}

/** Loading a page takes most of the time search needs to open, so the next one is always loaded. */
function keepSearchReady() {
  clearTimeout(spareSearchTimer);
  spareSearchTimer = setTimeout(() => {
    if (!isAppQuitting && !glassWindows.waiting.has('search')) createSearchWindow(true);
  }, 1500);
}

function toggleQuickSearchWindow() {
  if (glassWindows.get('search')) {
    glassWindows.leave('search');
    return;
  }
  const current = settingsStore.get();
  const at = geom.getSearchOrigin(getTargetDisplay(current), getPlayerBox(current));
  if (!glassWindows.present('search', at)) createSearchWindow(false);
}

function toggleVideoPlayerWindow() {
  if (glassWindows.get('video')) {
    glassWindows.leave('video');
    return;
  }
  const { workArea: wa } = getTargetDisplay(settingsStore.get());
  const { width, height } = VIDEO_SIZE;
  const win = glassWindows.create('video', {
    page: 'video.html',
    x: Math.max(wa.x, wa.x + wa.width - width - geom.PANEL_MARGIN * 2 - 8),
    y: wa.y + 8,
    width,
    height,
    level: 1,
    title: 'LyricFloat Mini Video',
    webPreferences: { partition: 'lyricfloat-video' }
  });

  if (!videoSessionConfigured) {
    videoSessionConfigured = true;
    try {
      // YouTube plays only for apps that say who they are, in the form it asks desktop apps to use
      win.webContents.session.webRequest.onBeforeSendHeaders(
        { urls: ['https://www.youtube.com/embed/*'] },
        (details, callback) => {
          callback({ requestHeaders: { ...details.requestHeaders, Referer: 'https://com.princevadukul.lyricfloat/' } });
        }
      );
    } catch {}
  }
}

function toggleHidden() {
  const current = settingsStore.get();
  // Hiding an open player closes it in the same motion
  if (!current.window.hidden && isExpandedMode) {
    isExpandedMode = false;
    sendToUi('widget:expanded-changed', false);
  }
  isNotchHovered = false;
  applyWindowSettings(settingsStore.update({ window: { hidden: !current.window.hidden } }));
}

function toggleClickThrough() {
  const current = settingsStore.get();
  applyWindowSettings(settingsStore.update({ window: { clickThrough: !current.window.clickThrough } }));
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
  applyWindowSettings(updated);
}

function resetPosition() {
  applyWindowSettings(settingsStore.update({ window: { x: null, y: null, discX: null, discY: null } }));
}

function buildContextMenu() {
  const s = settingsStore.get();
  return buildTrayContextMenu({
    settings: s,
    isExpandedMode,
    onToggleExpand: () => setExpandedMode(!isExpandedMode),
    onToggleDynamicIsland: () => {
      const updated = settingsStore.update({ window: { dynamicIsland: !s.window.dynamicIsland } });
      applyWindowSettings(updated);
    },
    onToggleHidden: toggleHidden,
    onToggleSyncMode: toggleSyncMode,
    onOpenSettings: (tab) => openSettingsWindow(tab),
    onOpenWelcome: () => openWelcomeWindow(),
    onToggleClickThrough: toggleClickThrough,
    onToggleAlwaysOnTop: toggleAlwaysOnTop,
    onResetPosition: resetPosition,
    onQuit: () => {
      writeDiagLog('quit chosen from the menu');
      app.quit();
    }
  });
}

function refreshTrayMenu() {
  if (tray) {
    tray.setContextMenu(buildContextMenu());
  }
}

function broadcastLyricsLoaded(payload) {
  latestLyrics = payload;
  sendToUi('lyrics:loaded', payload);
}

function createWindow() {
  const settings = settingsStore.get();
  const { origin, layout } = placePlayer(settings);

  backdrops.forget('player');
  stageBounds = { ...origin, width: layout.stage.w, height: layout.stage.h };
  mainWindow = new BrowserWindow({
    x: origin.x,
    y: origin.y,
    width: layout.stage.w,
    height: layout.stage.h,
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
    updateBackdrop();
    keepSearchReady();
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    writeDiagLog(`render-process-gone: ${JSON.stringify(details)}`);
    if (isAppQuitting) return;
    const now = Date.now();
    pageCrashes = [...pageCrashes.filter((at) => now - at < 60000), now];
    if (mainWindow && !mainWindow.isDestroyed()) {
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
        }
        // Something that keeps failing is tried again slowly
      }, pageCrashes.length > 3 ? 15000 : 300);
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function collectHealthStatus() {
  return {
    extensionConnected: Boolean(wsBridge && wsBridge.clients.size > 0),
    windowsMedia: Boolean(winMediaBridge && winMediaBridge.proc)
  };
}

function broadcastHealthUpdated() {
  for (const win of [glassWindows.get('settings'), glassWindows.get('welcome')]) {
    if (win) win.webContents.send('health:updated', collectHealthStatus());
  }
}

function setupIpc() {
  ipcMain.handle('settings:get', () => {
    return settingsStore.get();
  });

  ipcMain.handle('health:get', () => {
    return collectHealthStatus();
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

  const patchSettings = (patch) => {
    if (!patch || typeof patch !== 'object') return settingsStore.get();
    const updated = settingsStore.update(patch, { debounce: true });
    applyWindowSettings(updated);
    if (patch.lyrics || patch.window) evaluateActiveMedia();
    return updated;
  };
  ipcMain.handle('settings:update', (_event, patch) => patchSettings(patch));
  // Same, without a reply: sliders send many of these
  ipcMain.on('settings:patch', (_event, patch) => patchSettings(patch));

  ipcMain.on('widget:ready', () => {
    // A page that just loaded has no picture yet, so ask for a new one
    backdrops.forget('player');
    if (currentLayout) mainWindow.webContents.send('widget:layout', { ...currentLayout, jump: true });
    updateBackdrop();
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
      expanded: isExpandedMode
    };
  });

  ipcMain.handle('lyrics:save-custom', (_event, rawLrc, trackKey) => {
    if (typeof rawLrc !== 'string' || rawLrc.length > 200000) {
      return { ok: false, error: 'Invalid lyrics text' };
    }
    // The editor saves as you type; text for the last song must not land on the next one
    if (trackKey && currentTrackBaseKey && trackKey !== currentTrackBaseKey) {
      return { ok: false, error: 'The song changed, so this edit was not saved.' };
    }
    const title = (latestPlayback && latestPlayback.title) || 'Custom Preview';
    const artist = (latestPlayback && latestPlayback.artist) || 'LyricFloat';
    const durationMs = (latestPlayback && latestPlayback.durationMs) || 180000;
    // The same length the lookup uses, which is 0 for radio
    const durationSec = Math.round(((latestPlayback && latestPlayback.durationMs) || 0) / 1000);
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
      try {
        cacheStore.set(artist, title, durationSec, record);
      } catch {
        return { ok: false, error: 'Could not save lyrics. Check the free space on your disk.' };
      }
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
    const baseKey = currentTrackBaseKey;
    const previous = cacheStore ? cacheStore.get(artist, title, durationSec) : null;
    if (cacheStore) {
      cacheStore.deleteTrack(artist, title, durationSec);
    }

    const result = await lyricsEngine.lookupTrack({ title, artist, album, durationMs });
    if (result.status === 'error' || result.status === 'aborted') {
      // Without the original, keep what was there
      if (previous && previous.status === 'found') cacheStore.set(artist, title, durationSec, previous);
      return { ok: false, error: 'Could not get the original lyrics. Check your internet connection.' };
    }
    if (baseKey === currentTrackBaseKey) {
      const rawLrc =
        result.rawLrc ||
        (Array.isArray(result.lines) && result.lines.length > 0 ? serializeLinesToLrc(result.lines) : result.plainLyrics || '');
      broadcastLyricsLoaded({
        trackKey: baseKey,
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

  ipcMain.on('widget:hover', (_event, hovering) => {
    if (Boolean(hovering) === isNotchHovered) return;
    isNotchHovered = Boolean(hovering);
    if (!isExpandedMode) applyLayout();
  });

  ipcMain.on('widget:drag-start', (_event, screenX, screenY) => {
    if (!mainWindow || mainWindow.isDestroyed() || !currentLayout) return;
    if (!Number.isFinite(screenX) || !Number.isFinite(screenY)) return;
    const [winX, winY] = mainWindow.getPosition();
    const { content } = currentLayout;
    dragAnchor = { winX, winY, screenX, screenY, glassX: winX + content.x + content.w / 2, glassY: winY + content.y };
  });

  ipcMain.on('widget:drag-move', (_event, screenX, screenY) => {
    if (!dragAnchor || !mainWindow || mainWindow.isDestroyed()) return;
    if (!Number.isFinite(screenX) || !Number.isFinite(screenY)) return;
    const dx = screenX - dragAnchor.screenX;
    const dy = screenY - dragAnchor.screenY;
    const home = geom.getHome(settingsStore.get());
    if (home === 'top') {
      // With a size, because setPosition() reuses the rounded one and the window would grow
      const { w: width, h: height } = currentLayout.stage;
      mainWindow.setBounds({ x: Math.round(dragAnchor.winX + dx), y: Math.round(dragAnchor.winY + dy), width, height });
      // Even a short drag has to end back in its place
      stageBounds = null;
      updateBackdrop();
      return;
    }
    const at = { x: dragAnchor.glassX + dx, y: dragAnchor.glassY + dy };
    dragAnchor.at = home === 'disc' ? geom.pullToEdge(at, screen.getDisplayNearestPoint(at)) : at;
    applyLayout();
  });

  ipcMain.on('widget:drag-end', () => {
    const at = dragAnchor && dragAnchor.at;
    dragAnchor = null;
    if (!mainWindow || mainWindow.isDestroyed() || !currentLayout) return;
    if (at) {
      const x = Math.round(at.x);
      const y = Math.round(at.y);
      const disc = geom.getHome(settingsStore.get()) === 'disc';
      settingsStore.update({ window: disc ? { discX: x, discY: y } : { x, y } }, { debounce: true });
    }
    // At the top of the screen the player has a fixed place and returns to it
    applyLayout();
  });

  ipcMain.on('widget:toggle-hidden', () => toggleHidden());

  ipcMain.on('widget:set-expanded', (_event, expanded) => {
    setExpandedMode(Boolean(expanded));
  });

  ipcMain.on('widget:toggle-expanded', () => {
    setExpandedMode(!isExpandedMode);
  });

  ipcMain.on('settings:open', (_event, tab) => {
    openSettingsWindow(typeof tab === 'string' ? tab : undefined);
  });

  ipcMain.on('app:complete-onboarding', () => {
    if (settingsStore) {
      const updated = settingsStore.update({ system: { onboardingDone: true } });
      applyWindowSettings(updated);
    }
    glassWindows.leave('welcome');
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
    }
  });

  ipcMain.handle('media:command', (_event, command, value) => {
    try {
      const s = settingsStore ? settingsStore.get() : null;
      const hasBrowserClient =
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
          // Only the browser that plays the song, or every open browser would skip
          if (wsBridge) wsBridge.broadcast(msg, isBrowserClientConnected() ? latestChromeClient : null);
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

  ipcMain.on('video:toggle', () => toggleVideoPlayerWindow());
  ipcMain.on('video:resize', (_event, width, height, side) => {
    if (!Number.isFinite(width) || !Number.isFinite(height)) return;
    const { min, max } = VIDEO_SIZE;
    const fit = (v, lo, hi) => Math.round(Math.max(lo, Math.min(hi, v)));
    glassWindows.resize('video', {
      width: fit(width, min.width, max.width),
      height: fit(height, min.height, max.height)
    }, side === 'left');
  });
  ipcMain.handle('video:resolve-track', async (_event, title, artist) => {
    const videoIds = await findYouTubeVideos(title, artist);
    return { ok: videoIds.length > 0, videoIds };
  });

  ipcMain.on('search:toggle', () => toggleQuickSearchWindow());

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

const LYRICS_RETRY_MS = [10000, 20000, 40000, 60000];
let lyricsRetryTimer = null;

async function fetchAndBroadcastTrackLyrics({ baseKey, title, artist, album, durationMs }, attempt = 0) {
  clearTimeout(lyricsRetryTimer);
  // A repeated try stays quiet until it finds something
  if (attempt === 0) broadcastLyricsLoaded({
    trackKey: baseKey,
    status: 'loading',
    title,
    artist,
    rawLrc: ''
  });

  const result = await lyricsEngine.lookupTrack({ title, artist, album, durationMs });
  if (currentTrackBaseKey === baseKey && result.status === 'error' && attempt < 10) {
    lyricsRetryTimer = setTimeout(() => {
      // Skipped when the song changed or the person wrote lyrics meanwhile
      if (currentTrackBaseKey !== baseKey || !latestLyrics || latestLyrics.status !== 'error') return;
      const length = (latestPlayback && latestPlayback.durationMs) || durationMs;
      fetchAndBroadcastTrackLyrics({ baseKey, title, artist, album, durationMs: length }, attempt + 1);
    }, LYRICS_RETRY_MS[Math.min(attempt, LYRICS_RETRY_MS.length - 1)]);
    lyricsRetryTimer.unref();
    if (attempt > 0) return;
  }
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

function isBrowserClientConnected() {
  return Boolean(latestChromeClient && !latestChromeClient.destroyed);
}

function isBrowserLive() {
  return isBrowserStateLive({
    payload: latestChromePayload,
    ageMs: Date.now() - latestChromeAt,
    clientConnected: isBrowserClientConnected()
  });
}

function pickCurrentMedia() {
  const s = settingsStore.get();
  return pickActiveMedia({
    sourcePref: (s.lyrics && s.lyrics.mediaSource) || 'auto',
    browserPayload: latestChromePayload,
    browserAgeMs: Date.now() - latestChromeAt,
    smtcPayload: latestSmtcPayload,
    radioState: radioService ? radioService.getState() : null
  });
}

async function evaluateActiveMedia() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const s = settingsStore.get();
  const soundTarget = (s.window && s.window.soundTarget) || 'system';

  const radioState = radioService ? radioService.getState() : null;
  const { origin, payload: chosen } = pickCurrentMedia();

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
    if (wasPlaying) applyLayout(s);
    if (wasConnected) {
      const disconnectMsg = { v: 1, type: 'PLAYER_DISCONNECTED' };
      sendToUi('playback:state', disconnectMsg);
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
  sendToUi('playback:state', outMsg);

  const { title, artist, album, durationMs, isPlaying } = effectivePayload;
  const prevIsPlaying = lastIsPlaying;
  lastIsPlaying = Boolean(isPlaying);
  if (prevIsPlaying !== lastIsPlaying) {
    applyLayout(s);
  }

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

async function handleBrowserMessage(msg, client) {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  if (msg.type === 'PLAYER_DISCONNECTED') {
    // A tab closed in one browser doesn't end the song playing in another
    if (isBrowserClientConnected() && client !== latestChromeClient) return;
    latestChromePayload = null;
    latestChromeAt = 0;
    latestChromeClient = null;
    await evaluateActiveMedia();
    return;
  }

  if (msg.type === 'PLAYBACK_STATE' && msg.payload) {
    latestChromePayload = msg.payload;
    latestChromeAt = Date.now();
    latestChromeClient = client || null;
    await evaluateActiveMedia();
  }
}

app.whenReady().then(() => {
  if (!gotLock) return;
  writeDiagLog(`start ${app.getVersion()} ${process.execPath} scale ${screen.getPrimaryDisplay().scaleFactor}`);
  const userDataDir = app.getPath('userData');
  settingsStore = new SettingsStore(userDataDir);
  const loadedSettings = settingsStore.load();

  cacheStore = new CacheStore(userDataDir, {
    maxEntries: loadedSettings.lyrics.maxCacheEntries,
    cacheTtlDays: loadedSettings.lyrics.cacheTtlDays,
    negativeCacheTtlHours: loadedSettings.lyrics.negativeCacheTtlHours
  });
  lyricsEngine = new LyricsEngine({
    cacheStore: loadedSettings.lyrics.cacheEnabled ? cacheStore : null,
    userAgent: `LyricFloat/${app.getVersion()} (https://github.com/YOUCANLEARNPRINCE/LyricFloat)`
  });

  setupIpc();
  createWindow();

  wsBridge = new WsBridge();
  wsBridge.on('message', handleBrowserMessage);
  wsBridge.on('clients', broadcastHealthUpdated);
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
    sendToUi('audio:state', audioState);
  });
  winMediaBridge.on('stderr', (message) => writeDiagLog(`windows helper: ${message}`));
  winMediaBridge.on('backdrop', (slot, jpeg) => backdrops.deliver(slot, jpeg));
  // The helper forgets what it was capturing when it restarts
  winMediaBridge.on('exited', broadcastHealthUpdated);
  winMediaBridge.on('started', () => {
    broadcastHealthUpdated();
    backdrops.forget();
    applyCapturePolicy();
    updateBackdrop();
    glassWindows.refresh();
  });
  winMediaBridge.on('smtc', (smtcState) => {
    latestSmtcPayload = smtcState;
    evaluateActiveMedia();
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

  updaterService = createUpdaterService({
    getSettings: () => (settingsStore ? settingsStore.get() : null),
    updateSettings: (patch) => (settingsStore ? settingsStore.update(patch) : null),
    writeDiagLog,
    broadcastUpdateState: (updateState) => {
      sendToUi('updater:state', updateState);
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
    if (latestChromePayload && !isBrowserLive()) {
      latestChromePayload = null;
      latestChromeAt = 0;
      latestChromeClient = null;
      evaluateActiveMedia();
    } else if (latestChromePayload && pickCurrentMedia().origin !== activeMediaOrigin) {
      // A long-paused browser song hands over to whatever is playing now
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
    tray.on('click', () => openSettingsWindow());
    refreshTrayMenu();
  } catch {}

  try {
    globalShortcut.register('CommandOrControl+Shift+L', toggleClickThrough);
    globalShortcut.register('CommandOrControl+Shift+K', () => {
      toggleQuickSearchWindow();
    });
    globalShortcut.register('CommandOrControl+Shift+H', toggleHidden);
  } catch {}

  screen.on('display-added', () => applyLayout());
  screen.on('display-removed', () => applyLayout());
  screen.on('display-metrics-changed', () => applyLayout());
});

let isAppQuitting = false;
app.on('before-quit', () => {
  writeDiagLog('quitting');
  isAppQuitting = true;
});

app.on('will-quit', () => {
  isAppQuitting = true;
  globalShortcut.unregisterAll();
  if (settingsStore) {
    settingsStore.flush();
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

// Keep the tray alive; only quit explicitly via Tray/Context Quit
app.on('window-all-closed', () => {
  if (!isAppQuitting && (!mainWindow || mainWindow.isDestroyed())) {
    writeDiagLog('window-all-closed fired unexpectedly; recreating mainWindow');
    setTimeout(() => {
      if (!isAppQuitting && (!mainWindow || mainWindow.isDestroyed())) {
        createWindow();
      }
    }, 300);
  }
});
