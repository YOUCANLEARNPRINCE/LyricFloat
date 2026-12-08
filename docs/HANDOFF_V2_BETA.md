# LyricFloat — V2 Beta Engineering Handoff

> **Last Updated:** 2026-12-05  
> **Active Development Branch:** `v2-beta` (keep `main` stable; merge `v2-beta` into `main` only after testing and explicit user approval)  
> **Repository:** `https://github.com/YOUCANLEARNPRINCE/LyricFloat.git`  
> **Owner / Copyright:** `PrinceVadukul` (`Copyright (c) 2026 PrinceVadukul. All Rights Reserved.`)

---

## 1. Mandatory Development Workflow Rules
Before making any changes in this repository, follow these rules:
1. **Study & Diagnose First:** Inspect the relevant source files and find the exact root cause before proposing edits.
2. **Clarify -> Explain -> Preview -> Approve:**
   - Ask questions if anything is ambiguous.
   - Explain the root cause, why the change is needed, and the exact plan.
   - Build or update a standalone HTML visual preview for UI/UX changes so the user can review and approve before modifying the live app.
3. **Branch Isolation:** Never commit experimental or unapproved changes directly to `main`. Work on `v2-beta` (or a feature branch), test thoroughly, build EXEs, and merge to `main` only after user approval.
4. **Production Craft:** No generic "vibe-coded" UI, boilerplate, or cluttered overlays.

---

## 2. Project Architecture
- **`desktop/`** — Electron 35 Windows 11 app (`LyricFloat v2.0.0`):
  - `desktop/main/main.js` — Window lifecycle, `setShape()` rounded clipping, Dynamic Island / Flush Top Notch bounds (`computeClampedTargetBounds`, `animateWidgetMorph`), IPC (`media:command`, `settings:*`), `render-process-gone` auto-recovery.
  - `desktop/main/settings-store.js` — Schema validation & atomic persistence (`DEFAULT_SETTINGS`).
  - `desktop/main/win-media-bridge.js` — Bridges `desktop/bin/lyricfloat-winmedia.exe` stdout JSON (`AUDIO_STATE`, `SMTC_STATE`, `SYS_STATS`).
  - `desktop/main/lyrics-engine.js` & `lrc-parser.js` & `cache-store.js` — Synced word/line/Spotify-feed lyrics fetching (LRCLIB) + LRU disk cache.
  - `desktop/main/radio-service.js` — Built-in 24/7 Radio stream + ICY metadata poller.
  - `desktop/native/lyricfloat-winmedia.cs` — C# WinRT SMTC + CoreAudio `IAudioEndpointVolume` + Win32 `GetSystemTimes` / `GlobalMemoryStatusEx` helper.
  - `desktop/renderer/` — Widget (`index.html`, `styles.css`, `renderer.js`, `sync-engine.js`) and Studio Dashboard (`settings.html`, `settings.js`).
- **`extension/`** — Chrome Manifest V3 extension (`v2.0.0`) for `open.spotify.com` (`content-main.js`, `content-isolated.js`, `background.js`, `popup.html`, `popup.js`).
- **`native-host/`** — `lyricfloat-host.exe` + `com.lyricfloat.host.json` Native Messaging bridge to Windows Named Pipe.
- **`mobile/`** — Android Kotlin companion app (`v1.0.0`, `minSdk 26`, `targetSdk 34`). Scheduled for **Beta Production v1.0.1** focus after Desktop + Extension V2 stabilizes.
- **`tests/`** — Node native test suite (`node --test ../tests/*.test.js`, 19 tests).

---

## 3. Summary of Changes & Fixes Implemented (`v2-beta`)
1. **Clean Mini Player & Dynamic Notch:**
   - Removed floating hover action buttons (`#hover-actions`: move, edit, settings, expand) so the notch stays clean with zero text overlap. Double-click expands/collapses; drag moves; right-click opens Context Menu (Studio, HUD Edit, Quit).
   - Always displays Album Art (`#mini-art-wrap`) in Mini Player & Dynamic Island, defaulting to spinning **Vinyl Disk** (`hud.miniArtShape: 'vinyl'`) with **Squircle** (`'squircle'`) selectable in Studio.
   - Added support for showing the **After / Next Lyric** line (`appearance.showNextLine`) inside the compact Notch/Mini Player (`46px` height).
   - Removed `.glass-spotlight` mouse-hover radial glow gradient.
   - Kept **Apple-style transient notifications** (`#island-toast`) for Volume / Track events (no extra sliders or page dots).
   - Added minimal **Owl Peekaboo Pet** (`#peekaboo-pet`) peeking smoothly from behind the top edge.
2. **Redesigned V1-Style Full Player:**
   - Removed Shuffle (`#btn-shuffle`), Page Dots (`#page-dots`), extra GPU/Hardware/Pet pages, and in-player Radio Language pills.
   - Clean layout: Squircle Album Art + Source Badge, Track Title & Artist + Collapse chevron (`#btn-collapse-exp`), Live Seek Timer (`m:ss` / `-m:ss`), circular `Prev | Play-Pause | Next | Repeat` transport, live-synced System/Spotify Volume slider with `%` readout (`#vol-pct`), and 2-line synced lyrics stage.
3. **Stability, Crash & Sync Fixes:**
   - **Play Button Crash Fix:** Stopped hijacking `TOGGLE_PLAY` with `radioService.start()` when `activeMediaOrigin === 'none'` unless `radio.enabled247` is explicitly enabled; wrapped `ipcMain.on('media:command')` in `try/catch`; added `render-process-gone` recovery in `main.js`.
   - **Play/Pause Icon Fix:** Unified `setPlayUI(playing)` helper, removed duplicate `is-playing` toggle in `handlePlaybackMessage`, and added a `1500ms` optimistic reconciliation lock.
   - **Volume Sync Fix:** Separated `system` volume (`onAudioState`) from `spotify` tab volume (`PLAYBACK_STATE`) so they never overwrite each other.

---

## 4. Build, Test & Compile Commands (Windows PowerShell)
- **Syntax Check & Unit Tests:**
  ```powershell
  Get-ChildItem -Path desktop\main, desktop\preload, desktop\renderer, extension -Filter *.js -Recurse | ForEach-Object { node --check $_.FullName }
  Push-Location desktop; npm test; Pop-Location
  ```
- **Compile Native WinMedia Helper (`desktop/bin/lyricfloat-winmedia.exe`):**
  ```powershell
  & "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /optimize /target:exe /out:"desktop\bin\lyricfloat-winmedia.exe" /r:"C:\Program Files (x86)\Reference Assemblies\Microsoft\Framework\.NETFramework\v4.7.2\Facades\System.Runtime.dll" /r:"C:\Windows\System32\WinMetadata\Windows.Foundation.winmd" /r:"C:\Windows\System32\WinMetadata\Windows.Media.winmd" /r:"C:\Windows\System32\WinMetadata\Windows.Storage.winmd" "desktop\native\lyricfloat-winmedia.cs"
  ```
- **Build Installers (`LyricFloat-Setup-2.0.0.exe` & `LyricFloat-Portable-2.0.0.exe`):**
  ```powershell
  Push-Location desktop; npm run dist; Pop-Location
  ```

---

## 5. Next Planned Work
- Verify `v2-beta` build with live Spotify Web + Windows SMTC playback and merge `v2-beta` into `main` on approval.
- Auto-detect unpacked/store Chrome Extension IDs in `native-host-setup.js` so beta testers never need to paste an ID manually.
- Add `electron-updater` / GitHub Releases update check in Studio.
- **Mobile App (`mobile/`):** Update Android companion app for Beta Production `v1.0.1`.
