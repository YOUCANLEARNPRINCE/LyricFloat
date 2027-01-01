'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lyricFloatAPI', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  patchSettingsLive: (patch) => ipcRenderer.send('settings:patch', patch),
  clearCache: () => ipcRenderer.invoke('cache:clear'),
  resetPosition: () => ipcRenderer.send('widget:reset-position'),
  startDrag: (screenX, screenY) => ipcRenderer.send('widget:drag-start', screenX, screenY),
  moveDrag: (screenX, screenY) => ipcRenderer.send('widget:drag-move', screenX, screenY),
  endDrag: () => ipcRenderer.send('widget:drag-end'),
  setHover: (hovering) => ipcRenderer.send('widget:hover', Boolean(hovering)),
  ready: () => ipcRenderer.send('widget:ready'),
  setExpanded: (expanded) => ipcRenderer.send('widget:set-expanded', Boolean(expanded)),
  toggleExpanded: () => ipcRenderer.send('widget:toggle-expanded'),
  toggleHidden: () => ipcRenderer.send('widget:toggle-hidden'),
  openSettings: (tab) => ipcRenderer.send('settings:open', tab || 'player'),
  sendMediaCommand: (command, value) => ipcRenderer.invoke('media:command', command, value),
  quickSearch: (query, platform) => ipcRenderer.invoke('media:quick-search', query, platform),
  toggleQuickSearch: () => ipcRenderer.send('search:toggle'),
  toggleVideoPlayer: () => ipcRenderer.send('video:toggle'),
  resizeVideoPlayer: (width, height, side) => ipcRenderer.send('video:resize', width, height, side),
  resolveVideoTrack: (title, artist) => ipcRenderer.invoke('video:resolve-track', title, artist),

  // Lyrics Editor APIs
  getCurrentLyricsState: () => ipcRenderer.invoke('lyrics:get-current'),
  saveCustomLyrics: (rawLrc, trackKey) => ipcRenderer.invoke('lyrics:save-custom', rawLrc, trackKey),
  refetchLyrics: () => ipcRenderer.invoke('lyrics:refetch'),

  // Connections and app upkeep
  getHealthStatus: () => ipcRenderer.invoke('health:get'),
  openExtensionHelper: (browser) => ipcRenderer.invoke('ext:open-install-helper', browser || 'auto'),
  openLogsFolder: () => ipcRenderer.invoke('app:open-logs'),
  checkForUpdates: () => ipcRenderer.invoke('app:check-updates'),
  getUpdateState: () => ipcRenderer.invoke('app:get-update-state'),
  installDownloadedUpdate: () => ipcRenderer.send('app:install-update'),
  completeOnboarding: () => ipcRenderer.send('app:complete-onboarding'),

  // 24/7 Standalone Radio Controls
  setRadioCategory: (category) => ipcRenderer.send('radio:set-category', category),
  toggleRadio247: (enabled) => ipcRenderer.send('radio:toggle-247', Boolean(enabled)),
  reportRadioError: (stationId) => ipcRenderer.send('radio:stream-error', stationId),

  // Event Subscriptions
  onSettingsUpdated: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, settings) => callback(settings);
    ipcRenderer.on('settings:updated', listener);
    return () => ipcRenderer.removeListener('settings:updated', listener);
  },
  onLayout: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, layout) => callback(layout);
    ipcRenderer.on('widget:layout', listener);
    return () => ipcRenderer.removeListener('widget:layout', listener);
  },
  onBackdrop: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, backdrop) => callback(backdrop);
    ipcRenderer.on('glass:backdrop', listener);
    return () => ipcRenderer.removeListener('glass:backdrop', listener);
  },
  // The windows around the player open and close their glass with these
  glassReady: () => ipcRenderer.send('glass:ready'),
  glassLit: () => ipcRenderer.send('glass:lit'),
  glassLeft: () => ipcRenderer.send('glass:left'),
  onGlass: (on) => {
    ipcRenderer.on('glass:prepare', (_event, layouts) => on.prepare(layouts));
    ipcRenderer.on('glass:enter', (_event, layouts) => on.enter(layouts));
    ipcRenderer.on('glass:leave', () => on.leave());
  },
  onExpandedChanged: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, expanded) => callback(Boolean(expanded));
    ipcRenderer.on('widget:expanded-changed', listener);
    return () => ipcRenderer.removeListener('widget:expanded-changed', listener);
  },
  onSelectSettingsTab: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, tab) => callback(tab);
    ipcRenderer.on('settings:select-tab', listener);
    return () => ipcRenderer.removeListener('settings:select-tab', listener);
  },
  onPlaybackState: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, msg) => callback(msg);
    ipcRenderer.on('playback:state', listener);
    return () => ipcRenderer.removeListener('playback:state', listener);
  },
  onLyricsLoaded: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('lyrics:loaded', listener);
    return () => ipcRenderer.removeListener('lyrics:loaded', listener);
  },
  onAudioState: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('audio:state', listener);
    return () => ipcRenderer.removeListener('audio:state', listener);
  },
  onHealthUpdated: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, status) => callback(status);
    ipcRenderer.on('health:updated', listener);
    return () => ipcRenderer.removeListener('health:updated', listener);
  },
  onUpdateState: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('updater:state', listener);
    return () => ipcRenderer.removeListener('updater:state', listener);
  },
  onRadioCommand: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, cmd) => callback(cmd);
    ipcRenderer.on('radio:command', listener);
    return () => ipcRenderer.removeListener('radio:command', listener);
  },
  showContextMenu: () => ipcRenderer.send('widget:context-menu')
});
