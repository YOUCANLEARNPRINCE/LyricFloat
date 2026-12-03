# Privacy Policy — LyricFloat

**Effective Date:** December 3, 2026  
**Owner / Copyright Holder:** PrinceVadukul  

LyricFloat is designed with a **local-first, privacy-respecting architecture**. We do not collect, sell, rent, or track personal data.

## 1. Data Processed Locally on Your Device
- **Media Playback & Audio State:** LyricFloat reads currently playing track metadata (title, artist, album, duration, playback position, play/pause state, cover art URL/thumbnail) locally via:
  - the LyricFloat Chrome Extension on `https://open.spotify.com/*` over a local Windows Named Pipe (`\\.\pipe\lyricfloat-ipc`), and
  - Windows System Media Transport Controls (SMTC) & Windows CoreAudio (`lyricfloat-winmedia.exe`).
- **Local Settings & Lyrics Cache:** Your appearance preferences, custom HUD layout, extension ID, and cached/custom LRC lyrics are stored exclusively on your local machine inside Electron's user data directory (`%APPDATA%\LyricFloat\`).
- **Windows Registry (Native Messaging):** Only the local `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.lyricfloat.host` and `HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.lyricfloat.host` user-scoped keys are written so the browser extension can communicate with the desktop app.

## 2. Network Requests
- **LRCLIB Lyrics Lookup (`https://lrclib.net`):** When a track does not have cached lyrics, LyricFloat sends **only** the track title, artist name, album name, and track duration to the public LRCLIB API to retrieve synchronized lyrics. No user account identifiers, IP tracking tokens, browsing history, or device telemetry are attached.
- **No Analytics or Telemetry:** LyricFloat contains zero analytics SDKs, zero crash-reporting beacons, zero advertisements, and zero background tracking.

## 3. Chrome Extension Permissions
- `nativeMessaging`: Used strictly to relay playback metadata and media control commands between Chrome and the local LyricFloat desktop app.
- Host permission (`https://open.spotify.com/*`): Used strictly to read Spotify Web Player DOM / MediaSession playback state and execute your playback controls (Play/Pause, Next, Previous, Seek, Shuffle, Repeat, Volume).

## 4. Your Control
- You can clear the local lyrics cache at any time from **LyricFloat Studio -> System & Health -> Clear Lyrics Cache**, or uninstall the extension and delete `%APPDATA%\LyricFloat\`.

---
*Copyright (c) 2026 PrinceVadukul. All Rights Reserved.*
