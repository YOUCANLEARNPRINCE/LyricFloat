# Security and Privacy Specification — LyricFloat

## 1. Threat Model & Security Boundaries

| Boundary | Threat | Mitigation |
|----------|--------|------------|
| **Electron Renderer** | XSS or malicious lyric text executing Node.js | `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`, `textContent` rendering (never `innerHTML`). |
| **Preload Script** | Over-exposed IPC channels | Explicit `contextBridge` allowlist; zero raw `ipcRenderer` exposure. |
| **Native Messaging** | Unauthorized extension ID connecting to host | `allowed_origins` pinned to exact `chrome-extension://<ID>/` in `com.lyricfloat.host.json`. |
| **Windows Named Pipe** | Local untrusted process injecting fake payloads | Per-user pipe + strict JSON schema validation (type checks, length caps, no eval/HTML). |
| **LRCLIB API** | Malicious/corrupted LRC response | Strict HTTPS, `5s` timeout, JSON schema validation, plain-text-only LRC parsing (no HTML/script execution). |

## 2. Electron Security Configuration (Mandatory)

```javascript
webPreferences: {
  preload: path.join(__dirname, '../preload/preload.js'),
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  webSecurity: true,
  allowRunningInsecureContent: false
}
```
- **Navigation & Popups:** Block `will-navigate` and `setWindowOpenHandler(() => ({ action: 'deny' }))` on the widget `BrowserWindow`.
- **Content Security Policy (CSP):**
  ```html
  <meta http-equiv="Content-Security-Policy"
        content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'none'; connect-src 'none';">
  ```

## 3. Privacy Guarantees

LyricFloat adheres to a strict **zero-collection, local-first privacy model**:
1. **No Audio Capture:** Never accesses microphone, desktop audio loopback, or Chrome `tabCapture`.
2. **No Credential Access:** Never asks for, stores, or intercepts Spotify usernames, passwords, or session cookies.
3. **Scoped Browser Access:** Extension `host_permissions` is strictly `https://open.spotify.com/*`. It cannot read other tabs, bookmarks, or browsing history.
4. **No Telemetry / Analytics:** Zero crash-reporting servers, zero usage analytics, zero third-party trackers.
5. **Minimal External Network Calls:** The only external network requests are `GET` requests to `https://lrclib.net` containing `{ artist, title, album, duration }` when a track is not already in the local cache.

## 4. Spotify Terms of Service & Distribution Risk

- **Personal / Open-Source Use:** Reading browser-exposed `navigator.mediaSession` metadata locally on the user's machine is designed for personal utility use.
- **Commercial Distribution Warning:** Spotify's Developer Terms of Service prohibit scraping and commercial monetization of Spotify-adjacent apps without explicit partnership. LyricFloat must **not** be distributed commercially or bundled with paid services without formal legal review.
