# Technical Architecture — LyricFloat

## 1. Technology Stack

| Layer | Technology | Rationale |
|-------|------------|-----------|
| Desktop Runtime | **Electron** (Chromium + Node.js) | Mature Windows 11 transparent frameless window support, `setIgnoreMouseEvents`, multi-display APIs (`screen`), and tray integration. |
| Desktop UI | **HTML5 + CSS3 + Vanilla JS** | Zero frontend framework overhead (no React/Vue bundle), minimal RAM, sub-millisecond DOM updates for `280 × 75 px` widget. |
| Browser Integration | **Chrome Extension (Manifest V3)** | Official, sandboxed browser extension model; `MAIN` world content script for `MediaSession` + `ISOLATED` world bridge + Service Worker. |
| IPC Bridge (Chrome ↔ Electron) | **Chrome Native Messaging + Windows Named Pipe** | Chrome spawns a lightweight Node.js Native Messaging Host (`stdio` 4-byte LE JSON) which relays messages to Electron via `\\.\pipe\lyricfloat-ipc`. |
| Lyrics Provider | **LRCLIB REST API** (`https://lrclib.net`) | Free, open-source, no API key required, supports standard LRC and Enhanced LRC (`hasWordSync`). |
| Local Storage | **JSON (`settings.json`) + `sql.js` or File-based Index** | Zero native C++ build dependencies (`node-gyp` avoided); fast local-first caching in `%APPDATA%\LyricFloat`. |

## 2. Why Native Messaging Uses a Shim + Named Pipe

A common pitfall in Electron + Chrome Native Messaging is pointing Chrome's Native Messaging manifest directly at `electron.exe`:
1. **Stdio Interference:** Electron's Chromium process initialization writes/consumes `stdin`/`stdout` and CLI flags in ways that corrupt Chrome's 4-byte length-prefixed binary framing.
2. **Process Lifecycle:** Chrome spawns a *new* native host process whenever `chrome.runtime.connectNative()` is called. If Chrome pointed directly at the GUI app, it would spawn duplicate Electron instances or fail to attach to an already-running widget.

**Approved Pattern:**
- Chrome's `com.lyricfloat.host.json` points to `lyricfloat-host.exe` (or `host.bat` → `node host.js` in dev, packaged with Electron's Node binary or `postject`/SEA in release).
- `host.js` does only one job: reads 4-byte LE length-prefixed JSON from `process.stdin`, validates the envelope, and writes newline-delimited JSON (NDJSON) to Windows Named Pipe `\\.\pipe\lyricfloat-ipc` hosted by Electron's main process.
- If Electron is closed, `host.js` responds to Chrome with `{ "type": "HOST_STATUS", "electronConnected": false }` and retries pipe connection with exponential backoff.

## 3. Windowing & Windows 11 DWM Behavior

On Windows 11, Electron `BrowserWindow` transparency requires specific flags to avoid DWM rounded-corner fringes, shadow artifacts, and initial black flashes:
```javascript
new BrowserWindow({
  width: 280,
  height: 75,
  frame: false,
  transparent: true,
  hasShadow: false,
  thickFrame: false,
  backgroundColor: '#00000000',
  alwaysOnTop: true,
  skipTaskbar: true,
  resizable: false, // Resized programmatically via settings or custom handle
  webPreferences: {
    preload: path.join(__dirname, '../preload/preload.js'),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true
  }
});
```
- **Z-Order:** `win.setAlwaysOnTop(true, 'screen-saver')` places the widget above standard windows, taskbar, and borderless-windowed games.
- **Click-Through:** `win.setIgnoreMouseEvents(true, { forward: true })`. Note that on Windows 11, `{ forward: true }` still delivers `mousemove` events to the renderer so a designated micro-hover zone (e.g., top-right `16×16` unlock icon or tray menu) can temporarily disable click-through if desired, or the user can toggle click-through via the System Tray / global shortcut.
- **Multi-Monitor & DPI:** Window bounds (`x, y, width, height`) are validated against `screen.getAllDisplays()` on startup so the widget never spawns off-screen if a secondary monitor is disconnected.

## 4. Security Boundaries

- **Renderer Isolation:** Renderer has no Node.js access (`nodeIntegration: false`, `sandbox: true`, `contextIsolation: true`).
- **Preload Allowlist:** `contextBridge.exposeInMainWorld('lyricFloatAPI', ...)` exposes only specific read/write methods (no generic `ipcRenderer.send` wrapper).
- **CSP:** Strict Content Security Policy in `index.html`: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'none';`. All LRCLIB HTTP requests happen in the **Main process**, never in the Renderer.
- **Pipe & Native Messaging Validation:** All incoming JSON payloads from Chrome are validated against strict field types, lengths, and enums before updating state or triggering LRCLIB lookups.
