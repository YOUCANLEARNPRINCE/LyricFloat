# LyricFloat

![LyricFloat Expanded Desktop](docs/assets/shot-expanded-desktop.jpg)

**Official Stable Release (`v2.2.0`) — Floating Liquid Glass Lyrics, Dynamic Island, Stealth Hide Modes & 24/7 Radio Media Controller for Windows**

LyricFloat is a lightweight, local-first desktop lyrics overlay and media HUD that syncs in real time with **Spotify Web, YouTube Music, YouTube, SoundCloud & Apple Music Web** (via Chrome/Edge/Brave Extension), **any Windows media app** (Spotify Desktop, Apple Music, VLC via native Windows SMTC & CoreAudio), and **built-in 24/7 Live Radio** (`English` | `Hindi` | `Gujarati`).

> **Website & Media:** [Official Website](https://youcanlearnprince.github.io/LyricFloat/) • [Launch Film (MP4)](docs/assets/lyricfloat-launch.mp4) • [Ad 01 Reel (MP4)](docs/assets/lyricfloat-ad-01.mp4) • [Hero Banner](docs/assets/hero-banner.png)

---

## Download & Quick Install (`v2.2.0` Official Stable)

1. **Windows App (`v2.2.0`):** Download `LyricFloat-Setup-2.2.0.exe` (recommended installer) or `LyricFloat-Portable-2.2.0.exe` from [GitHub Releases](https://github.com/YOUCANLEARNPRINCE/LyricFloat/releases/tag/v2.2.0). Works out of the box with Spotify Desktop, Apple Music, YouTube Music, VLC, and built-in 24/7 Live Radio.
2. **Chrome / Edge / Brave Extension (`v2.2.0`):** Download `LyricFloat-Extension-v2.2.0.zip`, unzip it, open `chrome://extensions`, enable **Developer mode**, and click **Load unpacked** (auto-connects over local WebSocket `ws://127.0.0.1:29741`).
3. **Android App (APK):** *Coming Soon* — currently in multi-device QA.

---

## Screenshots (`v2.2.0` on Windows 11)

| Dynamic Island & Redesigned Studio | Expanded Player Close-Up |
| :---: | :---: |
| ![Notch and Studio](docs/assets/shot-notch-studio.jpg) | ![Expanded Player Close-Up](docs/assets/shot-expanded-closeup.png) |

| Hide Mode: Mini Song Disc (Top-Left) | Hide Mode: iPhone Small Notch |
| :---: | :---: |
| ![Hide Mode Song Disc](docs/assets/shot-hide-song-disc.jpg) | ![Hide Mode iPhone Notch](docs/assets/shot-hide-iphone-notch.jpg) |

---

## Key Features

- **Dynamic Island + 2 Stealth Hide Modes (`Ctrl+Shift+H`):** Morphs smoothly between a top-center Dynamic Island pill, a full Live Activity player card, a top-left **Spinning Mini Song Disc**, or a minimal **iPhone Small Notch** — double-click to restore anytime while music keeps playing.
- **Zero-Flutter Liquid Glass Aesthetics:** Multi-layer frosted backdrop blur, cached SDF refraction maps, ambient album-art color wash, and uniform smooth borders.
- **Redesigned LyricFloat Studio Dashboard:** Live interactive Notch & Hide Mode preview deck, real-time Width/Height scaling, typography & glass controls, and live LRC editor.
- **Universal Windows Media (SMTC) + Spotify Web:** Automatic source routing (`Auto`, `Spotify Web`, or `Win Media`) with real-time progress interpolation, seek bar, shuffle/repeat, and transport controls.
- **Native Windows Volume Controller:** Reliable Win32 CoreAudio master volume & mute control directly from the widget (slider + mouse wheel) or Spotify tab targeting.
- **3 Lyrics Sync Modes:** Word-by-Word sweep, Line-by-Line, and Spotify Scroll view powered by `lrclib.net` with local LRU caching.
- **Live LRC Editor & Custom HUD Studio:** Edit timestamps live (`[MM:SS.xx]`), strip word tags to clean lines, drag-reorder mini HUD blocks, and monitor native host health.

---

## Architecture

- `desktop/` — Electron desktop app (`main/`, `preload/`, `renderer/`, `native/`, `scripts/`).
- `desktop/native/lyricfloat-winmedia.cs` — Native WinRT SMTC + Win32 CoreAudio helper (`lyricfloat-winmedia.exe`).
- `native-host/` — Zero-Node C# Chrome/Edge Native Messaging host (`lyricfloat-host.exe`) bridging Chrome <-> Windows Named Pipe `\\.\pipe\lyricfloat-ipc`.
- `extension/` — Chrome/Edge MV3 extension for `https://open.spotify.com/*`.
- `mobile/` — Native Android Kotlin app (`LyricFloat-v1.0.0.apk`) with Floating Pill Overlay, Android MediaSession sync, and 24/7 Radio.
- `tests/` — Automated unit tests (`node --test`).

---

## Build From Source (Windows 10/11)

### Prerequisites
- Node.js 20+
- Windows `.NET Framework 4.x` (`csc.exe`, included with Windows)
- Google Chrome or Microsoft Edge (for Spotify Web extension)

### 1. Compile Native C# Helpers
```powershell
# Compile Native Messaging Host
C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /optimize /target:winexe /out:native-host\lyricfloat-host.exe native-host\lyricfloat-host.cs
Copy-Item native-host\lyricfloat-host.exe desktop\bin\lyricfloat-host.exe -Force

# Compile Windows SMTC & CoreAudio Helper
C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /optimize /target:exe /out:desktop\bin\lyricfloat-winmedia.exe `
  /r:"C:\Program Files (x86)\Reference Assemblies\Microsoft\Framework\.NETFramework\v4.7.2\Facades\System.Runtime.dll" `
  /r:"C:\Windows\System32\WinMetadata\Windows.Foundation.winmd" `
  /r:"C:\Windows\System32\WinMetadata\Windows.Media.winmd" `
  /r:"C:\Windows\System32\WinMetadata\Windows.Storage.winmd" `
  desktop\native\lyricfloat-winmedia.cs
```

### 2. Install Dependencies, Test & Package
```powershell
cd desktop
npm install
npm test
npm run build
```
Packaged executable output: `release/LyricFloat-win32-x64/LyricFloat.exe`.

### 3. Load Chrome / Edge Extension (Optional for Spotify Web)
1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select the `extension/` folder.
3. Copy the Extension ID and paste it into **LyricFloat Studio -> System & Health -> Register / Repair Host** (or run `native-host\register-host.ps1 -ExtensionId <ID>`).

---

## Legal, Privacy & Copyright

- **Copyright:** `Copyright (c) 2026 PrinceVadukul. All Rights Reserved.`
- **License:** [LICENSE](LICENSE) — Public source for personal viewing only; copying, redistribution, or reuse of the UI style/code is prohibited without written permission.
- **Privacy Policy:** [PRIVACY.md](PRIVACY.md) — 100% local processing; zero tracking or telemetry.
- **Terms & Conditions:** [TERMS.md](TERMS.md)
