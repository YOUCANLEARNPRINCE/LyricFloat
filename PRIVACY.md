# Privacy Policy — LyricFloat

**Effective Date:** December 30, 2026  
**Owner / Copyright Holder:** PrinceVadukul  

LyricFloat is designed with a **local-first, privacy-respecting architecture**. We do not collect, sell, rent, or track personal data.

## 1. Data Processed Locally on Your Device
- **Media Playback & Audio State:** LyricFloat reads currently playing track metadata (title, artist, album, duration, playback position, play/pause state, cover art URL/thumbnail) locally via:
  - the LyricFloat Chrome/Edge Extension on supported web players (`open.spotify.com`, `music.youtube.com`, `www.youtube.com`, `soundcloud.com`, `music.apple.com`) over a **local-only WebSocket (`ws://127.0.0.1:29741`)**, and
  - Windows System Media Transport Controls (SMTC) & Windows CoreAudio (`lyricfloat-winmedia.exe`).
- **Local Settings, Cache & Diagnostics:** Your appearance preferences, cached/custom LRC lyrics, and local crash minidumps (`uploadToServer: false`, never uploaded) are stored exclusively on your local machine inside Electron's user data directory (`%APPDATA%\LyricFloat\`).
- **Live Glass:** While live glass is on, LyricFloat reads the small part of the screen behind the player so the glass can bend it. These pictures are held in memory only, and are never saved or sent anywhere. Live glass can be turned off in **Settings -> Player**.

## 2. Network Requests
- **Lyrics Lookup (`https://lrclib.net`, `https://music.163.com`, `https://api.lyrics.ovh`):** When a track does not have cached lyrics, LyricFloat sends **only** the track title, artist name, album name, and track duration to retrieve synchronized or plain lyrics. No user account identifiers, browsing history, or device telemetry are attached.
- **Mini Video:** If you open the mini video player, the track title and artist are searched on YouTube, and the video plays from YouTube.
- **Radio:** If you play the radio, audio streams from the station you picked.
- **Cover Art:** Song covers can load from the music service you are using.
- **Updates:** The app asks GitHub whether a newer version exists.
- **Your Internet Address:** Like any website, these services can see it. LyricFloat attaches no name, account or device identifier.
- **No Analytics or Telemetry:** LyricFloat contains zero analytics SDKs, zero automatic crash-upload beacons, zero advertisements, and zero background tracking.

## 3. Chrome / Edge Extension Permissions
- Host permissions (`https://open.spotify.com/*`, `https://music.youtube.com/*`, `https://www.youtube.com/*`, `https://soundcloud.com/*`, `https://music.apple.com/*`): Used strictly to read active web player `MediaSession` / DOM playback state and execute your playback controls (Play/Pause, Next, Previous, Seek, Shuffle, Repeat, Volume).

## 4. Your Control
- You can clear the local lyrics cache at any time from **Settings -> About -> Clear saved lyrics**, or uninstall the extension and delete `%APPDATA%\LyricFloat\`.

## 5. Website and Payments
The website has its own list of what it sends: https://youcanlearnprince.github.io/LyricFloat/privacy.html. Support payments happen on a payment gateway's own page, such as Razorpay; LyricFloat never sees your bank or card details.

---
*Copyright (c) 2026 PrinceVadukul. All Rights Reserved.*
