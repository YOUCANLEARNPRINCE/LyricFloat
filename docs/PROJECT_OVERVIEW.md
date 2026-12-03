# Project Overview — LyricFloat

## 1. Executive Summary

**LyricFloat** is a lightweight, local-first Windows 11 desktop utility that displays synchronized song lyrics in a tiny, transparent, always-on-top floating widget while the user listens to **Spotify Web Player** in **Google Chrome**.

Unlike traditional music players or Spotify's built-in full-screen lyrics view, LyricFloat is designed to be **minimal, unobtrusive, and ambient**—remaining visible while coding, browsing, gaming (borderless windowed), or working across multiple monitors without stealing focus or cluttering the screen.

## 2. Problem Statement

Spotify Web Player requires users to keep the Spotify tab visible or open its dedicated lyrics view to follow along with songs. Existing desktop lyric utilities often:
- Require Spotify Desktop (not Web Player) or invasive audio/memory hooking.
- Display bloated player UIs (album art, playback controls, window chrome).
- Consume excessive RAM/CPU or rely on paid/cloud backends.
- Fail to handle Windows 11 transparency, click-through, and multi-monitor DPI scaling cleanly.

## 3. Solution Architecture

LyricFloat solves this with a **four-component local-first architecture**:

1. **Chrome Extension (Manifest V3)**: Detects active Spotify Web Player tabs (`https://open.spotify.com/*`), reads playback metadata and position (preferring `navigator.mediaSession` in the `MAIN` world with `MutationObserver` DOM fallback), and relays state changes via a Service Worker.
2. **Native Messaging Host (Windows Shim)**: A lightweight Node.js/packaged stdio bridge registered in the Windows Registry (`HKCU`) that speaks Chrome's 4-byte length-prefixed Native Messaging protocol and forwards validated events to the Electron app over a local Windows Named Pipe (`\\.\pipe\lyricfloat-ipc`).
3. **Electron Desktop Widget**: A frameless, transparent, always-on-top (`screen-saver` level), optional click-through Windows 11 overlay (`280 × 75 px` default) with strict Electron security (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`).
4. **Lyrics Engine & Local Cache**: Queries the free, open-source **LRCLIB API**, parses standard LRC (`[MM:SS.xx]`) and Enhanced LRC (`<MM:SS.xx>` word-level timing) without ever fabricating timestamps, and caches results locally.

## 4. Scope & Non-Goals

### In Scope
- Windows 11 (64-bit) desktop support, including multi-monitor and mixed-DPI setups.
- Spotify Web Player in Google Chrome (primary music source).
- Synchronized line-level lyrics and word-level karaoke highlighting (when provided by LRCLIB).
- Local JSON settings and local lyrics caching.
- Graceful handling of missing lyrics, instrumental tracks, pause/resume, seek, and offline/disconnect states.

### Out of Scope (Phase 1 / MVP)
- Audio capture, system audio fingerprinting, or microphone access.
- Spotify credential collection or automated scraping of Spotify's private internal APIs.
- Monitoring or reading unrelated Chrome tabs or browsing history.
- Paid cloud infrastructure, user accounts, or telemetry.
- Traditional music player controls (play/pause/skip buttons, album art, playlists).
- Support for exclusive DirectX fullscreen games (Windows DWM limitation; borderless windowed mode is supported).

## 5. Planned Repository Structure

```text
LyricFloat/
├── docs/                          # Phase 1 Architecture & Planning Documentation (15 specs)
├── extension/                     # Chrome Extension (Manifest V3)
│   ├── manifest.json
│   ├── background.js              # Service Worker + Native Messaging client
│   ├── content-isolated.js        # ISOLATED world bridge
│   ├── content-main.js            # MAIN world MediaSession & DOM observer
│   └── icons/
├── native-host/                   # Windows Chrome Native Messaging Host
│   ├── host.js                    # Stdin/stdout 4-byte LE framing + Named Pipe client
│   ├── com.lyricfloat.host.json   # Chrome Native Messaging manifest template
│   └── register-host.ps1          # HKCU Registry registration helper
├── desktop/                       # Electron Application
│   ├── package.json
│   ├── main/
│   │   ├── main.js                # App lifecycle, BrowserWindow, tray, Named Pipe server
│   │   ├── ipc-handlers.js        # Validated IPC & window controls
│   │   ├── lyrics-engine.js       # LRCLIB client, LRC/Enhanced LRC parser
│   │   ├── cache-store.js         # Local SQLite/JSON lyrics cache
│   │   └── settings-store.js      # JSON settings persistence
│   ├── preload/
│   │   └── preload.js             # Restricted contextBridge API
│   └── renderer/
│       ├── index.html             # Minimal widget DOM
│       ├── styles.css             # Transparent styling & typography
│       ├── renderer.js            # 60fps/rAF lyric & word sync loop
│       └── settings.html          # Lightweight settings popover/window
└── tests/                         # Unit, integration, and manual QA scripts
```

## 6. Legal & Terms Notice

Spotify's Developer Terms of Service prohibit automated scraping and unapproved commercial distribution. LyricFloat is designed as a **personal, local-first, open-source utility** that reads standard browser media metadata (`navigator.mediaSession`) and optional DOM state on the user's own machine. Any future public or commercial distribution must undergo a dedicated legal/ToS review.
