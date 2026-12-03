# Implementation Checklist — LyricFloat

> **Status:** PHASE 1 ARCHITECTURE REVIEW PENDING. Do not begin checking off implementation tasks until the user explicitly approves Phase 1.

## Phase 1: Architecture & Preparation (Current)
- [x] Validate Windows 11 Electron transparency, `alwaysOnTop`, and `setIgnoreMouseEvents` constraints.
- [x] Validate Chrome MV3 `MAIN` vs `ISOLATED` world `MediaSession` architecture.
- [x] Validate Chrome Native Messaging Host shim + Windows Named Pipe pattern.
- [x] Validate LRCLIB API endpoints, Enhanced LRC format, and rate-limit handling.
- [x] Complete all 15 architecture & planning documents in `docs/`.
- [ ] **User reviews and explicitly approves Phase 1 Architecture.**

## Milestone 1: Transparent Widget Prototype
- [ ] Initialize `desktop/package.json` with Electron (devDependency).
- [ ] Implement `desktop/main/main.js` with `280 × 75` frameless transparent `BrowserWindow`.
- [ ] Implement `desktop/main/settings-store.js` with atomic JSON writes.
- [ ] Implement `desktop/preload/preload.js` (`contextIsolation: true`, `sandbox: true`).
- [ ] Implement `desktop/renderer/` (`index.html`, `styles.css`, `renderer.js`) with placeholder lyrics.
- [ ] Add System Tray icon with Click-Through toggle and Quit.
- [ ] Verify all M1 acceptance tests on Windows 11.

## Milestone 2: Chrome Spotify Integration
- [ ] Create `extension/manifest.json` (MV3, `open.spotify.com` only).
- [ ] Implement `extension/content-main.js` (`MediaSession` hook + DOM fallback).
- [ ] Implement `extension/content-isolated.js` and `extension/background.js`.
- [ ] Implement `native-host/host.js`, `com.lyricfloat.host.json`, and `register-host.ps1`.
- [ ] Add Windows Named Pipe server (`\\.\pipe\lyricfloat-ipc`) in `desktop/main/main.js`.
- [ ] Empirically test live `open.spotify.com` metadata & position accuracy.

## Milestone 3: Lyrics Retrieval Engine
- [ ] Implement `desktop/main/lyrics-engine.js` (LRCLIB `/api/get` + `/api/v2/search`).
- [ ] Implement LRC & Enhanced LRC parser (strictly no fabricated word timing).
- [ ] Implement `desktop/main/cache-store.js` (LRU + negative caching).
- [ ] Write and run `node:test` unit tests for parser, cache, and schema validation.

## Milestone 4: Karaoke Synchronization
- [ ] Implement `requestAnimationFrame` interpolation loop in `desktop/renderer/renderer.js`.
- [ ] Implement binary-search line/word highlighting + drift snap (`> 250 ms`).
- [ ] Verify pause/resume/seek/track-change and `< 1%` CPU usage.

## Milestone 5: Settings, Windows Integration & Testing
- [ ] Build lightweight settings window (`settings.html`) + global shortcut (`Ctrl+Shift+L`).
- [ ] Implement multi-monitor bounds validation & `display-removed` recovery.
- [ ] Package Windows Native Host + NSIS installer with `HKCU` registry hooks.
- [ ] Execute all 18 tests in `TESTING_STRATEGY.md` and record sign-off.
