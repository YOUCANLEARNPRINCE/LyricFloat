# Development Roadmap — LyricFloat

Implementation proceeds strictly **one milestone at a time**, with explicit verification before advancing.

---

## Milestone 1 (M1): Transparent Widget Prototype

### Requirements
- Frameless, transparent, `280 × 75 px` Windows 11 Electron window.
- Always-on-top (`screen-saver` level), draggable, adjustable opacity, optional click-through mode.
- Strict Electron security (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`).
- System tray icon for toggling click-through and quitting.

### Technical Implementation Plan
- Initialize `desktop/` with Electron and minimal `main.js`, `preload.js`, `index.html`, `styles.css`, `renderer.js`.
- Configure `BrowserWindow` with `frame: false`, `transparent: true`, `hasShadow: false`, `thickFrame: false`, `backgroundColor: '#00000000'`.
- Render static placeholder lyrics (current white line + muted next line) to verify typography and transparency.
- Implement `settings-store.js` for persisting window `(x, y)` and opacity across restarts.

### Expected Output
- Launchable Windows 11 widget that floats over VS Code, Chrome, and desktop without shadows or borders.

### Testing Checklist
- [ ] Transparent background renders without white/black DWM border or flash.
- [ ] Window stays above maximized Chrome and VS Code.
- [ ] Dragging works smoothly across primary and secondary monitors.
- [ ] Click-through mode passes clicks to underlying windows; tray menu restores interaction.
- [ ] Memory usage `< 100 MB` idle.

### Completion Criteria
All M1 checklist items pass on Windows 11 with zero console errors.

### Known Risks
- Windows 11 DWM rounded corner/shadow artifacts if `hasShadow: false` or `thickFrame: false` are omitted.

---

## Milestone 2 (M2): Chrome Spotify Integration

### Requirements
- Chrome MV3 extension detects `https://open.spotify.com/*` playback.
- Extracts track title, artist, album, duration, playing/paused state, and playback position.
- Native Messaging Host shim (`host.js`) + Windows Registry (`HKCU`) + Named Pipe (`\\.\pipe\lyricfloat-ipc`) relays events to Electron.

### Technical Implementation Plan
- Build `extension/` (`manifest.json`, `content-main.js`, `content-isolated.js`, `background.js`).
- Empirically test `navigator.mediaSession` vs DOM fallback on live `open.spotify.com` in Chrome.
- Build `native-host/host.js`, `com.lyricfloat.host.json`, and `register-host.ps1`.
- Add Named Pipe server in Electron `main.js` and display live track title/position in the widget.

### Expected Output
- Playing, pausing, seeking, or skipping in Chrome Spotify Web Player updates Electron's received state in `< 500 ms`.

### Testing Checklist
- [ ] Track title, artist, duration match Spotify Web Player.
- [ ] Pause/resume updates `isPlaying` immediately.
- [ ] Seeking updates `positionMs` accurately.
- [ ] Closing Spotify tab or Chrome triggers `PLAYER_DISCONNECTED` cleanly.
- [ ] Closing/reopening Electron reconnects Native Host pipe automatically.

### Completion Criteria
Live Spotify Web Player metadata and position stream reliably into Electron on Windows 11.

### Known Risks
- Spotify `setPositionState` update frequency may require DOM `[data-testid="playback-position"]` fallback.

---

## Milestone 3 (M3): Lyrics Retrieval Engine

### Requirements
- Query LRCLIB (`/api/get` + `/api/v2/search` fallback) for synced lyrics.
- Parse standard LRC (`[MM:SS.xx]`) and Enhanced LRC (`<MM:SS.xx>`).
- Cache results locally in `%APPDATA%\LyricFloat\cache\`.
- Respect rate limits (`429`/`503` `Retry-After`) and handle missing/instrumental tracks gracefully.

### Technical Implementation Plan
- Implement `desktop/main/lyrics-engine.js` and `desktop/main/cache-store.js`.
- Add `AbortController` to cancel stale fetches on rapid track skipping.
- Add unit tests for LRC parser, Enhanced LRC parser, and cache eviction.

### Expected Output
- Real songs playing in Spotify Web automatically fetch, parse, and cache synchronized lyrics.

### Testing Checklist
- [ ] Exact match (`GET /api/get`) succeeds for standard tracks.
- [ ] Search fallback matches tracks with remaster/feature suffixes.
- [ ] Second play of same track hits local cache with `0` network requests.
- [ ] Missing lyrics and instrumental tracks show clean fallback text.
- [ ] `429` / offline errors do not crash or spam LRCLIB.

### Completion Criteria
Automated parser tests pass and live LRCLIB retrieval + caching works end-to-end.

### Known Risks
- Metadata mismatches (e.g., Spotify `"Artist A, Artist B"` vs LRCLIB `"Artist A"`).

---

## Milestone 4 (M4): Karaoke Synchronization

### Requirements
- Smooth `requestAnimationFrame` interpolation between `1000 ms` position updates.
- White current-word highlight when Enhanced LRC (`hasWordSync`) is present; full-line white highlight otherwise.
- Never fabricate word-level timing.
- Handle pause, resume, seek, and track changes without drift.

### Technical Implementation Plan
- Implement binary-search line/word lookup in `desktop/renderer/renderer.js`.
- Stop `rAF` loop immediately on `pause` (0% CPU when paused).
- Add drift correction (`snap` if `|actual - interpolated| > 250 ms`).

### Expected Output
- Crisp, responsive line and word-level lyric highlighting synchronized to Spotify Web audio.

### Testing Checklist
- [ ] Line transitions occur within `< 150 ms` of audio.
- [ ] Word-level karaoke highlights word-by-word on Enhanced LRC tracks.
- [ ] Line-only LRC tracks highlight full line without fake word animation.
- [ ] Rapid seeking backward/forward snaps immediately to the correct line/word.
- [ ] Average CPU `< 1%` during playback, `0%` when paused.

### Completion Criteria
Manual and automated sync tests pass with `< 150 ms` drift.

### Known Risks
- Slight clock skew between Chrome's `setPositionState` and Electron's `performance.now()`.

---

## Milestone 5 (M5): Settings, Windows Integration & Testing

### Requirements
- Lightweight settings UI (dimensions, opacity, font size, click-through, timing offset, global shortcut).
- Multi-monitor bounds validation and `display-removed` handling.
- Packaged Windows Native Host (`lyricfloat-host.exe`) and Windows installer/uninstaller script registering `HKCU` Native Messaging key.
- Full QA pass against `TESTING_STRATEGY.md`.

### Technical Implementation Plan
- Build `settings.html` (or tray-triggered settings window) backed by `settings-store.js`.
- Register global shortcut (`Ctrl+Shift+L` default) to toggle click-through.
- Configure `electron-builder` (NSIS) or packaging script with custom NSIS hooks for `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.lyricfloat.host`.

### Expected Output
- Production-ready Windows 11 build with clean install/uninstall and full test sign-off.

### Testing Checklist
- [ ] All 18 test scenarios in `TESTING_STRATEGY.md` pass.
- [ ] Installer registers native host; uninstaller removes registry key and files.
- [ ] Resource usage meets NFR-01 (`< 120 MB` RAM) and NFR-02 (`< 1%` CPU).

### Completion Criteria
Full Phase 2 sign-off across all functional and non-functional requirements.

### Known Risks
- SmartScreen / unsigned binary warnings on Windows 11 for local builds (expected without a paid EV code-signing certificate).
