# Privacy Policy — LyricFloat

**Effective Date:** December 3, 2026  
**Owner / Copyright Holder:** PrinceVadukul  

LyricFloat is designed with a **local-first, privacy-respecting architecture**. We do not collect, sell, rent, or track personal data.

## 1. Data Processed Locally on Your Device
- **Media Playback & Audio State:** LyricFloat reads currently playing track metadata (title, artist, album, duration, playback position, play/pause state, cover art URL/thumbnail) locally via:
  - the LyricFloat Chrome/Edge Extension on supported web players (`open.spotify.com`, `music.youtube.com`, `www.youtube.com`, `soundcloud.com`, `music.apple.com`) over a **local-only WebSocket (`ws://127.0.0.1:29741`)** and Windows Named Pipe (`\\.\pipe\lyricfloat-ipc`), and
  - Windows System Media Transport Controls (SMTC) & Windows CoreAudio (`lyricfloat-winmedia.exe`).
- **Local Settings, Cache & Diagnostics:** Your appearance preferences, custom HUD layout, extension ID, cached/custom LRC lyrics, and local crash minidumps (`uploadToServer: false`, never uploaded) are stored exclusively on your local machine inside Electron's user data directory (`%APPDATA%\LyricFloat\`).
- **Windows Registry (Native Messaging):** Only the local `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.lyricfloat.host` and `HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.lyricfloat.host` user-scoped keys are written so the browser extension can communicate with the desktop app as a fallback to the local WebSocket bridge.

## 2. Network Requests
- **Lyrics Lookup (`https://lrclib.net`, `https://music.163.com`, `https://api.lyrics.ovh`):** When a track does not have cached lyrics, LyricFloat sends **only** the track title, artist name, album name, and track duration to retrieve synchronized or plain lyrics. No user account identifiers, browsing history, or device telemetry are attached.
- **No Analytics or Telemetry:** LyricFloat contains zero analytics SDKs, zero automatic crash-upload beacons, zero advertisements, and zero background tracking.

## 3. Chrome / Edge Extension Permissions
- `nativeMessaging`: Used strictly as a fallback bridge to relay playback metadata and media control commands between the browser and the local LyricFloat desktop app (alongside the primary `127.0.0.1:29741` local WebSocket bridge).
- Host permissions (`https://open.spotify.com/*`, `https://music.youtube.com/*`, `https://www.youtube.com/*`, `https://soundcloud.com/*`, `https://music.apple.com/*`): Used strictly to read active web player `MediaSession` / DOM playback state and execute your playback controls (Play/Pause, Next, Previous, Seek, Shuffle, Repeat, Volume).

## 4. Your Control
- You can clear the local lyrics cache at any time from **LyricFloat Studio -> System & Health -> Clear Lyrics Cache**, or uninstall the extension and delete `%APPDATA%\LyricFloat\`.

---
*Copyright (c) 2026 PrinceVadukul. All Rights Reserved.*
