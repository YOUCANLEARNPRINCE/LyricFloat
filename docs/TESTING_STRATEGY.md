# Testing Strategy & Acceptance Criteria — LyricFloat

## 1. Test Pyramid

1. **Unit Tests (Node.js built-in `node:test`):**
   - LRC & Enhanced LRC parser (centiseconds, milliseconds, multi-timestamp lines, `[offset:]`, malformed lines, no-word-timing guarantee).
   - Cache key normalization, LRU eviction, negative cache TTL.
   - Native Messaging 4-byte LE `stdin` framing (fragmented chunks, multi-message chunks, oversized frame rejection).
   - IPC & Named Pipe JSON schema validation.
2. **Integration Tests:**
   - Mock Named Pipe client sending `PLAYBACK_STATE` → Electron Main → LRCLIB mock server → Renderer IPC.
   - Rate-limit (`429` + `Retry-After`) and network timeout (`AbortController`) handling.
3. **Manual Windows 11 QA Suite:**
   - Verified on physical Windows 11 machine with Google Chrome and `open.spotify.com`.

## 2. Mandatory Test Matrix & Measurable Acceptance Criteria

| # | Test Area | Procedure | Measurable Acceptance Criteria |
|---|-----------|-----------|--------------------------------|
| 1 | Transparent rendering | Launch widget over dark IDE & light browser | No white/black DWM border, no drop-shadow fringe, text readable at `0%`–`90%` opacity |
| 2 | Window positioning | Drag widget, restart app | Restores exact `(x, y)` within `±2 px` |
| 3 | Opacity adjustment | Slide opacity `0%` → `90%` | Updates live in `< 50 ms` without flicker |
| 4 | Resizing | Change dimensions (`200×55` to `600×180`) | Text wraps/truncates cleanly without clipping or scrollbars |
| 5 | Always-on-top | Maximize Chrome, VS Code, Explorer | Widget stays visible above all maximized windows |
| 6 | Multiple monitors | Drag to 2nd monitor, disconnect 2nd monitor | Re-opens on 2nd monitor when connected; snaps to primary workArea if disconnected |
| 7 | Click-through mode | Enable click-through, click underlying buttons | Underlying app receives 100% of clicks; tray/hotkey disables click-through |
| 8 | Spotify track detection | Play track on `open.spotify.com` | Title, artist, duration match within `≤ 500 ms` |
| 9 | Song changes | Skip next/prev rapidly 5 times | Old LRCLIB requests aborted; final track lyrics load cleanly |
| 10 | Pause / resume | Pause for 10s, then resume | Highlight freezes within `100 ms` of pause; resumes without jump |
| 11 | Seeking | Seek forward & backward 3 times | Lyrics snap to new position within `≤ 300 ms` |
| 12 | Lyrics retrieval | Play uncached song, then replay | First play fetches LRCLIB (`< 2s`); replay makes `0` HTTP requests |
| 13 | Incorrect lyric matching | Play remix/remaster track | Duration check rejects matches with `> 8s` delta |
| 14 | Word synchronization | Play track with Enhanced LRC | Words highlight sequentially in `#FFFFFF`; line-only tracks do NOT fake word timing |
| 15 | Missing / instrumental | Play instrumental or obscure track | Shows `"♪ Instrumental"` or `"No synced lyrics"`; no crash |
| 16 | Network disconnection | Disconnect Wi-Fi, play cached vs uncached | Cached track syncs normally; uncached shows offline notice cleanly |
| 17 | Chrome closure | Close Chrome mid-song | Widget transitions to idle/waiting state within `2s`; no zombie host process |
| 18 | App restart & Resources | Run 30-min playback session, restart | Total Electron RAM `< 120 MB`, CPU `< 1%` avg (`0%` paused); Host `< 25 MB` |
