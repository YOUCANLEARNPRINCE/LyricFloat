# Chrome Extension Specification (Manifest V3) — LyricFloat

## 1. Overview

The LyricFloat Chrome Extension runs exclusively on `https://open.spotify.com/*`. Its sole purpose is to observe Spotify Web Player playback state, track metadata, and playback position, and forward normalized events to the Native Messaging Host.

## 2. `manifest.json` Blueprint

```json
{
  "manifest_version": 3,
  "name": "LyricFloat Spotify Connector",
  "version": "0.1.0",
  "description": "Relays Spotify Web Player playback metadata to the LyricFloat desktop widget.",
  "permissions": [
    "nativeMessaging"
  ],
  "host_permissions": [
    "https://open.spotify.com/*"
  ],
  "background": {
    "service_worker": "background.js"
  },
  "content_scripts": [
    {
      "matches": ["https://open.spotify.com/*"],
      "js": ["content-main.js"],
      "world": "MAIN",
      "run_at": "document_idle"
    },
    {
      "matches": ["https://open.spotify.com/*"],
      "js": ["content-isolated.js"],
      "world": "ISOLATED",
      "run_at": "document_idle"
    }
  ]
}
```
*Note: Minimal permissions! No `tabs`, `history`, `cookies`, `webRequest`, or `<all_urls>`.*

## 3. Dual-World Content Script Strategy

### 3.1 Why `MAIN` + `ISOLATED` Worlds?
In Chrome MV3, content scripts default to `ISOLATED` world and cannot reliably observe the page's `navigator.mediaSession.metadata` or intercept `navigator.mediaSession.setPositionState` calls made by Spotify's web bundle.

- **`content-main.js` (`world: "MAIN"`):**
  1. Wraps `navigator.mediaSession.setPositionState` (preserving original behavior) to capture `{ duration, playbackRate, position }` updates in real time.
  2. Reads `navigator.mediaSession.metadata` (`title`, `artist`, `album`) and `navigator.mediaSession.playbackState` (`"playing"` | `"paused"` | `"none"`).
  3. **Fallback DOM Observation:** Uses a `MutationObserver` on the Now Playing footer/bar (`[data-testid="now-playing-widget"]` / `[data-testid="playback-position"]` / `[data-testid="playback-duration"]` or `aria-label` attributes) *only* when `mediaSession` fields are missing or stale. Avoids brittle generated CSS class names (like `.xyz123`).
  4. **Position Sampling:** Combines event-driven updates (track change, play/pause, seek) with a `1000 ms` heartbeat while playing so drift stays `< 150 ms`.
  5. Emits sanitized data to the isolated script via `window.postMessage({ source: 'lyricfloat-main', ... }, 'https://open.spotify.com')`.

- **`content-isolated.js` (`world: "ISOLATED"`):**
  1. Listens for `window.addEventListener('message', ...)` strictly checking `event.source === window && event.origin === 'https://open.spotify.com' && event.data?.source === 'lyricfloat-main'`.
  2. Relays validated messages to `background.js` via `chrome.runtime.sendMessage`.

## 4. Background Service Worker (`background.js`)

### 4.1 Native Port Lifecycle
- Maintains a single `chrome.runtime.connectNative('com.lyricfloat.host')` port.
- In Chrome 105+, an active `connectNative` port keeps the MV3 Service Worker alive while traffic flows.
- If `onDisconnect` fires (e.g., Electron closed or host crashed), `nativePort` is set to `null` and a reconnect is attempted with exponential backoff (`1s, 2s, 4s, 8s, max 30s`) whenever a Spotify tab is active.

### 4.2 Multi-Tab Handling
- If the user has multiple `open.spotify.com` tabs open, `background.js` tracks `sender.tab.id` and prioritizes the tab currently reporting `playbackState === "playing"`.
- If the active Spotify tab is closed (`chrome.tabs.onRemoved` or `pagehide` from content script), `background.js` sends `{ type: "PLAYER_DISCONNECTED" }` to the native host.

## 5. Extension → Native Host Message Contracts

All messages include `v: 1` (protocol version) and `sentAt: Date.now()`.

```json
// 1. Track / Playback State Update
{
  "v": 1,
  "type": "PLAYBACK_STATE",
  "sentAt": 1733034567890,
  "payload": {
    "trackId": "spotify-web:ed-sheeran:shape-of-you:234",
    "title": "Shape of You",
    "artist": "Ed Sheeran",
    "album": "÷ (Deluxe)",
    "durationMs": 233713,
    "positionMs": 45210,
    "isPlaying": true,
    "playbackRate": 1.0,
    "source": "mediaSession"
  }
}

// 2. Spotify Tab Closed / Idle
{
  "v": 1,
  "type": "PLAYER_DISCONNECTED",
  "sentAt": 1733034599000,
  "payload": {
    "reason": "tab_closed"
  }
}
```

## 6. Unverified Assumptions (To Validate in M2)
- Whether Spotify Web Player consistently calls `navigator.mediaSession.setPositionState()` on seeks and track starts, or if DOM `[data-testid="playback-position"]` parsing is required for continuous position reads.
- How Spotify formats multiple artists in `mediaSession.metadata.artist` (e.g., comma-separated `"Artist A, Artist B"`) vs LRCLIB expectations.
