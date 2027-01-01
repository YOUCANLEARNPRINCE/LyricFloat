'use strict';

const WS_URL = 'ws://127.0.0.1:29741';
const SUPPORTED_URLS = [
  'https://open.spotify.com/*',
  'https://music.youtube.com/*',
  'https://www.youtube.com/*',
  'https://soundcloud.com/*',
  'https://music.apple.com/*'
];

const POPUP_COMMANDS = ['PREV', 'TOGGLE_PLAY', 'NEXT'];

let ws = null;
let wsConnected = false;
let wsKeepaliveTimer = null;
let reconnectTimer = null;
let reconnectDelayMs = 1000;
let activeMediaTabId = null;
let lastTrackSummary = null;
let pausedState = null;

// Web pages reach this worker through the content script, so check who is asking
function isOwnPage(sender) {
  return typeof sender.url === 'string' && sender.url.startsWith(chrome.runtime.getURL(''));
}

function forwardCommandToActiveTab(msg) {
  if (!msg || msg.type !== 'MEDIA_COMMAND') return;
  if (activeMediaTabId !== null) {
    chrome.tabs.sendMessage(activeMediaTabId, msg).catch(() => {});
    return;
  }
  // The browser restarts this worker at will, and then it no longer knows the music tab
  chrome.tabs.query({ url: SUPPORTED_URLS }, (tabs) => {
    const tab = tabs && (tabs.find((t) => t.audible) || tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0]);
    if (tab) chrome.tabs.sendMessage(tab.id, msg).catch(() => {});
  });
}

function stopWsKeepalive() {
  if (wsKeepaliveTimer) {
    clearInterval(wsKeepaliveTimer);
    wsKeepaliveTimer = null;
  }
}

function startWsKeepalive() {
  stopWsKeepalive();
  wsKeepaliveTimer = setInterval(() => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ v: 1, type: 'PING', sentAt: Date.now() }));
      } catch {
        stopWsKeepalive();
      }
    } else {
      stopWsKeepalive();
    }
  }, 20000);
}

function connectWebSocket() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }
  try {
    const socket = new WebSocket(WS_URL);
    ws = socket;

    socket.addEventListener('open', () => {
      wsConnected = true;
      reconnectDelayMs = 1000;
      startWsKeepalive();
      // A paused song sends nothing by itself, so the player would not know about it
      if (pausedState) postToDesktop(pausedState);
    });

    socket.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(String(event.data || ''));
        forwardCommandToActiveTab(msg);
      } catch {}
    });

    socket.addEventListener('close', () => {
      if (ws === socket) {
        stopWsKeepalive();
        ws = null;
        wsConnected = false;
        scheduleReconnect();
      }
    });

    socket.addEventListener('error', () => {
      try { socket.close(); } catch {}
    });
  } catch {
    ws = null;
    wsConnected = false;
    scheduleReconnect();
  }
}

function scheduleReconnect() {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    reconnectDelayMs = Math.min(5000, reconnectDelayMs * 2);
    chrome.tabs.query({ url: SUPPORTED_URLS }, (tabs) => {
      if (tabs && tabs.length > 0) connectWebSocket();
    });
  }, reconnectDelayMs);
}

function postToDesktop(message) {
  if (!wsConnected) {
    connectWebSocket();
  }
  if (ws && ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(message));
      return;
    } catch {
      wsConnected = false;
    }
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message && message.type === 'GET_STATUS') {
    sendResponse({
      wsConnected,
      hasMediaTab: activeMediaTabId !== null,
      lastTrack: lastTrackSummary
    });
    return;
  }

  if (message && message.type === 'RECONNECT') {
    connectWebSocket();
    sendResponse({ ok: true });
    return;
  }

  if (message && message.type === 'POPUP_COMMAND' && isOwnPage(sender) && POPUP_COMMANDS.includes(message.command)) {
    forwardCommandToActiveTab({ type: 'MEDIA_COMMAND', command: message.command });
    sendResponse({ ok: activeMediaTabId !== null });
    return;
  }

  if (!message || message.v !== 1 || !sender.tab) return;

  const tabId = sender.tab.id;

  if (message.type === 'PLAYBACK_STATE') {
    if (message.payload && message.payload.isPlaying) {
      activeMediaTabId = tabId;
    } else if (activeMediaTabId !== null && activeMediaTabId !== tabId) {
      return;
    } else {
      activeMediaTabId = tabId;
    }

    if (message.payload) {
      lastTrackSummary = {
        title: message.payload.title,
        artist: message.payload.artist,
        artworkUrl: message.payload.artworkUrl || '',
        isPlaying: message.payload.isPlaying
      };
    }

    pausedState = message.payload && !message.payload.isPlaying ? message : null;
    postToDesktop(message);
  } else if (message.type === 'PLAYER_DISCONNECTED') {
    if (tabId === activeMediaTabId) {
      pausedState = null;
      activeMediaTabId = null;
      lastTrackSummary = null;
      postToDesktop(message);
    }
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === activeMediaTabId) {
    pausedState = null;
    activeMediaTabId = null;
    lastTrackSummary = null;
    postToDesktop({
      v: 1,
      type: 'PLAYER_DISCONNECTED',
      sentAt: Date.now(),
      payload: { reason: 'tab_closed' }
    });
  }
});

connectWebSocket();
