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
let settingsWindow = null;
let welcomeWindow = null;
let videoWindow = null;
let searchWindow = null;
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
let backdropView = null;
let backdropRequest = '';
let searchBackdropView = null;
let hiddenFromCapture = null;
let pageCrashes = [];
let launchAtLoginSet = null;
let shapeTimer = null;

let dragAnchor = null;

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
  if (settings.window.dynamicIsland) {
    return settings.window.targetDisplayMode === 'active'
      ? screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
      : screen.getPrimaryDisplay();
  }
  return geom.findDisplayAt(screen.getAllDisplays(), settings.window.x, settings.window.y) || screen.getPrimaryDisplay();
}

function getWidgetState() {
  return {
    expanded: isExpandedMode,
    hovered: isNotchHovered,
    playing: lastIsPlaying
  };
}

const SHAPE_SETTLE_MS = 700;

// Extra screen around the glass, so the rim can bend in what lies just outside it
const BACKDROP_MARGIN = 48;

/**
 * Asks the Windows helper for the part of the screen behind the glass, or stops it.
 * The closed pill needs far less than the open player. Pointing at it already asks for
 * the open player's part, so the picture is there when it opens.
 */
function updateBackdrop(settings = settingsStore.get()) {
  if (!mainWindow || mainWindow.isDestroyed() || !currentLayout) return;
  const live = settings.appearance.liveGlass && Boolean(winMediaBridge && winMediaBridge.available);
  // Leaves the player out of screen captures, so the glass never films itself
  if (live !== hiddenFromCapture) {
    hiddenFromCapture = live;
    mainWindow.setContentProtection(live);
  }
  if (!live || !mainWindow.isVisible()) {
    if (winMediaBridge) winMediaBridge.stopBackdrop();
    backdropRequest = '';
    if (!live && backdropView) {
      backdropView = null;
      mainWindow.webContents.send('glass:backdrop', null);
    }
    return;
  }
  // Search has the helper for a moment; the player asks again once it is done
  if (searchBackdropView) return;
  const b = mainWindow.getBounds();
  const d = screen.getDisplayMatching(b).bounds;
  const state = getWidgetState();
  const layouts = state.hovered ? [...glassTrail, geom.getLayout(settings, { ...state, expanded: true })] : glassTrail;
  const area = geom.getBackdropArea(layouts, BACKDROP_MARGIN);
  const x = Math.max(d.x, b.x + area.x);
  const y = Math.max(d.y, b.y + area.y);
  const w = Math.min(d.x + d.width, b.x + area.x + area.w) - x;
  const h = Math.min(d.y + d.height, b.y + area.y + area.h) - y;
  if (w <= 0 || h <= 0) return;
  // Where the stage sits inside the captured picture, as fractions of it, and the picture's size
  backdropView = { x: (b.x - x) / w, y: (b.y - y) / h, w: b.width / w, h: b.height / h, pixelW: w, pixelH: h };
  const region = screen.dipToScreenRect(mainWindow, { x, y, width: w, height: h });
  // Asking again makes the helper send a new picture, so only ask when something changed
  const request = [region.x, region.y, region.width, region.height, w, h].join(' ');
  if (request === backdropRequest) return;
  backdropRequest = request;
  winMediaBridge.startBackdrop(region, { width: w, height: h });
}

/** Recomputes the glass boxes, moves the stage if needed and lets the renderer spring there. */
function applyLayout(settings = settingsStore.get()) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const state = getWidgetState();
  const next = geom.getLayout(settings, state);
  const origin = geom.getStageOrigin(settings, state, getTargetDisplay(settings));
  const b = mainWindow.getBounds();
  const moved = b.x !== origin.x || b.y !== origin.y || b.width !== next.stage.w || b.height !== next.stage.h;

  // While the glass travels, the window shape covers everywhere it has been since it last rested
  if (moved) glassTrail = [];
  glassTrail.push(next);
  currentLayout = next;
  if (moved) mainWindow.setBounds({ ...origin, width: next.stage.w, height: next.stage.h });
  mainWindow.setShape(geom.getWindowShape(glassTrail));
  if (shapeTimer) clearTimeout(shapeTimer);
  shapeTimer = setTimeout(() => {
    shapeTimer = null;
    glassTrail = [currentLayout];
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setShape(geom.getWindowShape(glassTrail));
      updateBackdrop();
    }
  }, SHAPE_SETTLE_MS);

  mainWindow.webContents.send('widget:layout', { ...next, jump: moved });
  updateBackdrop(settings);
  if (moved) {
    if (winMediaBridge && winMediaBridge.available) winMediaBridge.disableDwmNc(mainWindow.getNativeWindowHandle());
  }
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
  updateBackdrop(settings);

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

/** Sends to the player and, when it is open, Studio. */
function sendToUi(channel, ...args) {
  for (const win of [mainWindow, settingsWindow]) {
    if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
  }
}

function setExpandedMode(expanded) {
  if (expanded === isExpandedMode) return;
  isExpandedMode = expanded;
  sendToUi('widget:expanded-changed', expanded);
  applyLayout();
  refreshTrayMenu();
}

function openSettingsWindow(initialTab = 'player') {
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
    width: 860,
    height: 680,
    title: 'LyricFloat Studio',
    frame: false,
    transparent: false,
    roundedCorners: true,
    resizable: false,
    minimizable: true,
    maximizable: false,
    backgroundColor: '#1c2230',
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
    width: 560,
    height: 600,
    resizable: false,
    maximizable: false,
    minimizable: true,
    frame: false,
    backgroundColor: '#1c2230',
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
  const at = mainWindow.getBounds();
  const { main, drop } = geom.getLayout(settings, { expanded: true });
  return { x: at.x + main.x, y: at.y + main.y, w: main.w, h: drop.y + drop.h - main.y };
}

/** Search's glass needs one picture of the screen behind it. The player gets the helper back right after. */
function askSearchBackdrop(settings) {
  if (!settings.appearance.liveGlass || !winMediaBridge || !winMediaBridge.available) return false;
  searchWindow.setContentProtection(true);
  const b = searchWindow.getBounds();
  const region = screen.dipToScreenRect(searchWindow, b);
  searchBackdropView = { x: 0, y: 0, w: 1, h: 1, pixelW: b.width, pixelH: b.height };
  return winMediaBridge.startBackdrop(region, { width: b.width, height: b.height });
}

function releaseSearchBackdrop() {
  if (!searchBackdropView) return;
  searchBackdropView = null;
  backdropRequest = '';
  updateBackdrop();
}

/** Lets the glass melt away before the window closes. */
function leaveQuickSearch() {
  const win = searchWindow;
  if (!win || win.isDestroyed()) return;
  win.webContents.send('search:leave');
  setTimeout(() => {
    if (!win.isDestroyed()) win.close();
  }, 600);
}

function toggleQuickSearchWindow() {
  if (searchWindow && !searchWindow.isDestroyed()) {
    leaveQuickSearch();
    return;
  }

  const current = settingsStore.get();
  const { open, closed } = geom.getSearchLayout();
  const win = new BrowserWindow({
    ...geom.getSearchOrigin(getTargetDisplay(current), getPlayerBox(current)),
    width: open.stage.w,
    height: open.stage.h,
    show: false,
    frame: false,
    transparent: true,
    hasShadow: false,
    thickFrame: false,
    roundedCorners: false,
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
      webSecurity: true,
      backgroundThrottling: false
    }
  });
  searchWindow = win;
  win.setAlwaysOnTop(true, 'screen-saver', 2);
  // Clicks next to the glass reach what is behind it
  win.setShape(geom.getWindowShape([open, closed]));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.loadFile(path.join(__dirname, '../renderer/search.html'));

  let shown = false;
  const show = () => {
    if (shown || win.isDestroyed()) return;
    shown = true;
    win.show();
    win.focus();
    win.webContents.send('search:enter', open);
  };
  win.webContents.ipc.once('search:ready', () => {
    win.webContents.send('search:prepare', closed);
    if (!askSearchBackdrop(current)) {
      show();
      return;
    }
    // Opens with the cover's colours when the picture takes too long
    setTimeout(show, 250);
    setTimeout(releaseSearchBackdrop, 1500);
  });
  win.webContents.ipc.once('search:lit', () => {
    releaseSearchBackdrop();
    show();
  });

  win.on('blur', () => {
    setTimeout(() => {
      if (!win.isDestroyed() && !win.isFocused()) leaveQuickSearch();
    }, 120);
  });
  win.on('closed', () => {
    if (searchWindow === win) searchWindow = null;
    releaseSearchBackdrop();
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
  const winH = 288;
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
    backgroundColor: '#1c2230',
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
      // YouTube plays only for apps that say who they are, in the form it asks desktop apps to use
      videoWindow.webContents.session.webRequest.onBeforeSendHeaders(
        { urls: ['https://www.youtube.com/embed/*'] },
        (details, callback) => {
          callback({ requestHeaders: { ...details.requestHeaders, Referer: 'https://com.princevadukul.lyricfloat/' } });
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
  applyWindowSettings(settingsStore.update({ window: { x: null, y: null } }));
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
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('lyrics:loaded', payload);
  }
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.webContents.send('lyrics:loaded', payload);
  }
}

function createWindow() {
  const settings = settingsStore.get();
  const layout = geom.getLayout(settings, getWidgetState());
  const origin = geom.getStageOrigin(settings, getWidgetState(), getTargetDisplay(settings));

  hiddenFromCapture = null;
  backdropRequest = '';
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
    if (winMediaBridge && winMediaBridge.available) {
      winMediaBridge.disableDwmNc(mainWindow.getNativeWindowHandle());
    }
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
  for (const win of [settingsWindow, welcomeWindow]) {
    if (win && !win.isDestroyed()) win.webContents.send('health:updated', collectHealthStatus());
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
    backdropRequest = '';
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
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (!Number.isFinite(screenX) || !Number.isFinite(screenY)) return;
    const [winX, winY] = mainWindow.getPosition();
    dragAnchor = { winX, winY, screenX, screenY };
  });

  ipcMain.on('widget:drag-move', (_event, screenX, screenY) => {
    if (!dragAnchor || !mainWindow || mainWindow.isDestroyed()) return;
    if (!Number.isFinite(screenX) || !Number.isFinite(screenY)) return;
    mainWindow.setPosition(
      Math.round(dragAnchor.winX + (screenX - dragAnchor.screenX)),
      Math.round(dragAnchor.winY + (screenY - dragAnchor.screenY))
    );
    updateBackdrop();
  });

  ipcMain.on('widget:drag-end', () => {
    dragAnchor = null;
    if (!mainWindow || mainWindow.isDestroyed() || !currentLayout) return;
    if (!settingsStore.get().window.dynamicIsland) {
      const [x, y] = mainWindow.getPosition();
      const { main } = currentLayout;
      settingsStore.update({ window: { x: Math.round(x + main.x + main.w / 2), y: y + main.y } }, { debounce: true });
    }
    // The island lives at a fixed place and returns to it
    applyLayout();
  });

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
    const videoIds = await findYouTubeVideos(title, artist);
    return { ok: videoIds.length > 0, videoIds };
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
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('audio:state', audioState);
    }
    if (settingsWindow && !settingsWindow.isDestroyed()) {
      settingsWindow.webContents.send('audio:state', audioState);
    }
  });
  winMediaBridge.on('backdrop', (jpeg) => {
    if (searchBackdropView && searchWindow && !searchWindow.isDestroyed()) {
      searchWindow.webContents.send('glass:backdrop', { jpeg, view: searchBackdropView });
      return;
    }
    // One last picture can still arrive after live glass is switched off
    if (backdropView && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('glass:backdrop', { jpeg, view: backdropView });
    }
  });
  // The helper forgets what it was capturing when it restarts
  winMediaBridge.on('exited', broadcastHealthUpdated);
  winMediaBridge.on('started', () => {
    broadcastHealthUpdated();
    backdropRequest = '';
    updateBackdrop();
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
