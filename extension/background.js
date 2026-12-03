'use strict';

const HOST_NAME = 'com.lyricfloat.host';

let nativePort = null;
let reconnectTimer = null;
let reconnectDelayMs = 1000;
let activeSpotifyTabId = null;
let electronConnected = false;
let lastTrackSummary = null;

function connectNativeHost() {
  if (nativePort) return;

  try {
    nativePort = chrome.runtime.connectNative(HOST_NAME);
    reconnectDelayMs = 1000;

    nativePort.onMessage.addListener((msg) => {
      if (msg && msg.type === 'HOST_STATUS') {
        electronConnected = Boolean(msg.electronConnected);
      } else if (msg && msg.type === 'HOST_ERROR') {
        console.warn('[LyricFloat] Native host error:', msg.error);
      } else if (msg && msg.type === 'MEDIA_COMMAND' && activeSpotifyTabId !== null) {
        chrome.tabs.sendMessage(activeSpotifyTabId, msg).catch(() => {});
      }
    });

    nativePort.onDisconnect.addListener(() => {
      const errMsg = chrome.runtime.lastError ? chrome.runtime.lastError.message : 'disconnected';
      console.warn('[LyricFloat] Native port disconnected:', errMsg);
      nativePort = null;
      electronConnected = false;
      scheduleReconnect();
    });
  } catch (err) {
    console.error('[LyricFloat] Failed to connect native host:', err);
    nativePort = null;
    scheduleReconnect();
  }
}

function scheduleReconnect() {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    reconnectDelayMs = Math.min(30000, reconnectDelayMs * 2);
    chrome.tabs.query({ url: 'https://open.spotify.com/*' }, (tabs) => {
      if (tabs && tabs.length > 0) {
        connectNativeHost();
      }
    });
  }, reconnectDelayMs);
}

function postToNative(message) {
  if (!nativePort) {
    connectNativeHost();
  }
  if (nativePort) {
    try {
      nativePort.postMessage(message);
    } catch {
      nativePort = null;
      scheduleReconnect();
    }
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message && message.type === 'GET_STATUS') {
    sendResponse({
      nativePortOpen: Boolean(nativePort),
      electronConnected,
      hasSpotifyTab: activeSpotifyTabId !== null,
      lastTrack: lastTrackSummary
    });
    return;
  }

  if (message && message.type === 'RECONNECT_NATIVE') {
    if (!nativePort) connectNativeHost();
    postToNative({ v: 1, type: 'LAUNCH_APP', sentAt: Date.now() });
    sendResponse({ ok: true });
    return;
  }

  if (!message || message.v !== 1 || !sender.tab) return;

  const tabId = sender.tab.id;

  if (message.type === 'PLAYBACK_STATE') {
    // Prioritize the playing tab if multiple Spotify tabs are open
    if (message.payload && message.payload.isPlaying) {
      activeSpotifyTabId = tabId;
    } else if (activeSpotifyTabId !== null && activeSpotifyTabId !== tabId) {
      // Ignore paused updates from background Spotify tabs while another tab is playing
      return;
    } else {
      activeSpotifyTabId = tabId;
    }

    if (message.payload) {
      lastTrackSummary = {
        title: message.payload.title,
        artist: message.payload.artist,
        isPlaying: message.payload.isPlaying
      };
    }

    postToNative(message);
  } else if (message.type === 'PLAYER_DISCONNECTED') {
    if (tabId === activeSpotifyTabId) {
      activeSpotifyTabId = null;
      lastTrackSummary = null;
      postToNative(message);
    }
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === activeSpotifyTabId) {
    activeSpotifyTabId = null;
    postToNative({
      v: 1,
      type: 'PLAYER_DISCONNECTED',
      sentAt: Date.now(),
      payload: { reason: 'tab_closed' }
    });
  }
});
