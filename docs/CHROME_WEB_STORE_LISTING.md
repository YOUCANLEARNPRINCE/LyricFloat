# Chrome Web Store & Edge Add-ons Listing Pack

Use this guide when uploading `release/dist/LyricFloat-Extension-v2.0.0.zip` to the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) or [Microsoft Partner Center](https://partner.microsoft.com/dashboard/microsoftedge).

---

## Store Listing Fields

- **Name:** `LyricFloat — Live Floating Lyrics Sync`
- **Summary (≤132 chars):** `Syncs real-time playback from Spotify Web, YouTube Music, YouTube, SoundCloud, and Apple Music Web to the LyricFloat desktop app.`
- **Category:** `Entertainment` (or `Productivity`)
- **Language:** `English`
- **Privacy Policy URL:** `https://github.com/YOUCANLEARNPRINCE/LyricFloat/blob/main/PRIVACY.md`
- **Homepage URL:** `https://youcanlearnprince.github.io/LyricFloat/`

### Detailed Description
> LyricFloat connects your browser music tabs directly to the **LyricFloat Desktop App** on Windows 10/11, enabling a Liquid Glass Dynamic Island & floating lyrics overlay with word-by-word sync and media controls.
>
> **Supported Web Players:**
> - Spotify Web (`open.spotify.com`)
> - YouTube Music (`music.youtube.com`)
> - YouTube (`www.youtube.com`)
> - SoundCloud (`soundcloud.com`)
> - Apple Music Web (`music.apple.com`)
>
> **Privacy First:**
> - 100% local communication via loopback WebSocket (`ws://127.0.0.1:29741`) and optional Chrome Native Messaging (`com.lyricfloat.host`).
> - Zero analytics, zero telemetry, zero third-party tracking, and zero external data collection.

---

## Privacy & Permission Justifications (For Review Form)

- **Single Purpose Statement:**
  `Reads current track metadata, playback state, and playback timestamps from supported web music players and relays media transport commands solely to the user's local LyricFloat desktop application.`
- **`nativeMessaging` justification:**
  `Optional fallback transport to communicate with the local LyricFloat Native Messaging Host on Windows when WebSocket is unavailable.`
- **`tabs` justification:**
  `Identifies the active supported music player tab so play/pause, next, previous, and seek commands sent from the LyricFloat desktop widget target the correct tab.`
- **Host permissions (`open.spotify.com`, `music.youtube.com`, `www.youtube.com`, `soundcloud.com`, `music.apple.com`) justification:**
  `Injects the lightweight playback-state reader and media-command handler only on the 5 supported music streaming domains.`
- **Remote code:** `No, I am not using Remote code.`

---

## Promotional Assets

- **Store Promo Tile (440×280):** [docs/assets/promo-tile.png](assets/promo-tile.png)
- **Hero / Marquee Banner:** [docs/assets/hero-banner.png](assets/hero-banner.png)
- **Social / Feature Graphic:** [docs/assets/social-preview.png](assets/social-preview.png)
- **Extension Package:** `release/dist/LyricFloat-Extension-v2.0.0.zip`
