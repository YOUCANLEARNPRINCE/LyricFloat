# Architecture Decision Records (ADR) — LyricFloat

## ADR-001: Native Messaging Shim + Windows Named Pipe vs. Direct Electron Launch
- **Status:** Accepted
- **Context:** Chrome's `connectNative()` spawns a process and communicates via 4-byte length-prefixed `stdin`/`stdout`. Electron's GUI binary initializes Chromium flags and stdio in a way that breaks raw stdio framing and spawns duplicate GUI processes.
- **Decision:** Use a lightweight Node.js stdio shim (`host.js` / `lyricfloat-host.exe`) registered in `HKCU` that bridges Chrome's stdio to a Windows Named Pipe (`\\.\pipe\lyricfloat-ipc`) hosted by the running Electron app.
- **Consequences:** Clean separation of concerns, reliable reconnection when Electron restarts, no duplicate Electron instances.

## ADR-002: Dual-World Content Script (`MAIN` + `ISOLATED`) for Spotify Web
- **Status:** Accepted
- **Context:** Chrome MV3 `ISOLATED` content scripts cannot reliably intercept `navigator.mediaSession.setPositionState()` or observe page-world `MediaSession` updates.
- **Decision:** Run a minimal `content-main.js` in `"world": "MAIN"` to read `navigator.mediaSession` (with `data-testid` DOM fallback) and post sanitized events to `content-isolated.js`, which relays to the Service Worker.
- **Consequences:** Works without Spotify OAuth or private API scraping; requires strict `event.origin` and schema validation at the `ISOLATED` boundary.

## ADR-003: File-Indexed JSON Cache vs. `better-sqlite3`
- **Status:** Accepted
- **Context:** `better-sqlite3` requires native C++ compilation (`node-gyp` / Visual Studio Build Tools) matching Electron's exact Node ABI on Windows.
- **Decision:** Use a lightweight `index.json` + per-track `cache/tracks/<hash>.json` store in `%APPDATA%\LyricFloat\cache\` with atomic `.tmp` renames and LRU eviction.
- **Consequences:** Zero native build dependencies, trivial backup/inspection, `O(1)` lookup, and `< 5 ms` cache reads for `500` tracks.

## ADR-004: Vanilla HTML/CSS/JS Renderer vs. React/Tailwind
- **Status:** Accepted
- **Context:** The widget is a `280 × 75 px` text-only overlay with a `60 fps` `requestAnimationFrame` sync loop.
- **Decision:** Use zero-dependency vanilla HTML, CSS, and JavaScript in the Electron renderer.
- **Consequences:** Minimizes memory footprint (`< 120 MB` target), eliminates bundler complexity, and keeps DOM updates under `0.2 ms`.

## ADR-005: Strict No-Fabrication Policy for Word-Level Sync
- **Status:** Accepted
- **Context:** Most LRCLIB entries provide line-level `[MM:SS.xx]` timestamps rather than word-level `<MM:SS.xx>` Enhanced LRC.
- **Decision:** Highlight individual words **only** when explicit `<MM:SS.xx>` tags exist; otherwise highlight the entire active line. Never interpolate or guess word timings.
- **Consequences:** Preserves synchronization trustworthiness and avoids jarring, out-of-sync karaoke animations.
