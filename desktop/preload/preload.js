'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lyricFloatAPI', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  patchSettingsLive: (patch, clientSeq) => ipcRenderer.send('settings:patch-live', patch, clientSeq),
  clearCache: () => ipcRenderer.invoke('cache:clear'),
  resetPosition: () => ipcRenderer.send('widget:reset-position'),
  snapToPreset: (preset) => ipcRenderer.send('widget:snap-preset', preset),
  startDrag: (screenX, screenY) => ipcRenderer.send('widget:drag-start', screenX, screenY),
  moveDrag: (screenX, screenY) => ipcRenderer.send('widget:drag-move', screenX, screenY),
  endDrag: () => ipcRenderer.send('widget:drag-end'),
  startResize: (screenX, screenY) => ipcRenderer.send('widget:resize-start', screenX, screenY),
  moveResize: (screenX, screenY) => ipcRenderer.send('widget:resize-move', screenX, screenY),
  setHoverUnlock: (hovering) => ipcRenderer.send('widget:hover-unlock', Boolean(hovering)),
  setNotchHover: (hovering) => ipcRenderer.send('widget:notch-hover', Boolean(hovering)),
  setIslandPointer: (inside) => ipcRenderer.send('widget:island-pointer', Boolean(inside)),
  setExpanded: (expanded) => ipcRenderer.send('widget:set-expanded', Boolean(expanded)),
  toggleExpanded: () => ipcRenderer.send('widget:toggle-expanded'),
  hideWidget: () => ipcRenderer.send('widget:hide'),
  toggleVisibility: () => ipcRenderer.send('widget:toggle-visibility'),
  toggleHudEdit: () => ipcRenderer.send('widget:toggle-hud-edit'),
  openSettings: (tab) => ipcRenderer.send('settings:open', tab || 'vibe'),
  sendMediaCommand: (command, value) => ipcRenderer.invoke('media:command', command, value),
  quickSearch: (query, platform) => ipcRenderer.invoke('media:quick-search', query, platform),
  toggleQuickSearch: () => ipcRenderer.send('search:toggle'),
  closeQuickSearch: () => ipcRenderer.send('search:close'),
  toggleVideoPlayer: () => ipcRenderer.send('video:toggle'),
  closeVideoPlayer: () => ipcRenderer.send('video:close'),
  resolveVideoTrack: (title, artist) => ipcRenderer.invoke('video:resolve-track', title, artist),
  closeSettings: () => ipcRenderer.send('settings:close'),

  // Lyrics Editor APIs
  getCurrentLyricsState: () => ipcRenderer.invoke('lyrics:get-current'),
  saveCustomLyrics: (rawLrc) => ipcRenderer.invoke('lyrics:save-custom', rawLrc),
  refetchLyrics: () => ipcRenderer.invoke('lyrics:refetch'),

  // System Health & Native Host Setup
  getHealthStatus: () => ipcRenderer.invoke('health:get'),
  repairNativeHost: (extensionId) => ipcRenderer.invoke('health:repair-host', extensionId),
  discoverExtensionIds: () => ipcRenderer.invoke('health:discover-ext'),
  getExtensionInfo: () => ipcRenderer.invoke('ext:get-info'),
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
    const listener = (_event, settings, meta) => callback(settings, meta);
    ipcRenderer.on('settings:updated', listener);
    return () => ipcRenderer.removeListener('settings:updated', listener);
  },
  onExpandedChanged: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, expanded) => callback(Boolean(expanded));
    ipcRenderer.on('widget:expanded-changed', listener);
    return () => ipcRenderer.removeListener('widget:expanded-changed', listener);
  },
  onHiddenChanged: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, hidden) => callback(Boolean(hidden));
    ipcRenderer.on('widget:hidden-changed', listener);
    return () => ipcRenderer.removeListener('widget:hidden-changed', listener);
  },
  onHudEditChanged: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, active) => callback(Boolean(active));
    ipcRenderer.on('widget:hud-edit-changed', listener);
    return () => ipcRenderer.removeListener('widget:hud-edit-changed', listener);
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
  onQuickSearchToggle: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = () => callback();
    ipcRenderer.on('widget:quick-search-toggle', listener);
    return () => ipcRenderer.removeListener('widget:quick-search-toggle', listener);
  },
  onRadioCommand: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, cmd) => callback(cmd);
    ipcRenderer.on('radio:command', listener);
    return () => ipcRenderer.removeListener('radio:command', listener);
  },
  showContextMenu: () => ipcRenderer.send('widget:context-menu')
});
