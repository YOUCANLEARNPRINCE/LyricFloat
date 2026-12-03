# System Architecture — LyricFloat

## 1. High-Level Component Diagram

```mermaid
flowchart LR
    subgraph Chrome["Google Chrome (open.spotify.com)"]
        MW["MAIN World Script\n(MediaSession + DOM)"]
        IW["ISOLATED World Script\n(Event Bridge)"]
        SW["MV3 Service Worker\n(State & Port Manager)"]
        MW -->|CustomEvent| IW
        IW -->|chrome.runtime.sendMessage| SW
    end

    subgraph WindowsOS["Windows 11 Local IPC"]
        NH["Native Messaging Host\n(stdio 4-byte LE <-> NDJSON)"]
        NP["Windows Named Pipe\n\\\\.\\pipe\\lyricfloat-ipc"]
        SW <-->|connectNative| NH
        NH <-->|Named Pipe| NP
    end

    subgraph ElectronApp["Electron Desktop App"]
        MP["Main Process\n(Pipe Server, Window, Tray)"]
        LE["Lyrics Engine\n(LRCLIB + LRC Parser)"]
        CS["Local Cache & Settings\n(%APPDATA%\\LyricFloat)"]
        PL["Preload Script\n(contextBridge)"]
        RD["Transparent Widget Renderer\n(280x75 rAF Sync Loop)"]

        NP <--> MP
        MP <--> LE
        LE <--> CS
        MP <--> CS
        MP <-->|IPC| PL
        PL <--> RD
    end

    LRCLIB[("LRCLIB API\nhttps://lrclib.net")]
    LE <-->|HTTPS GET| LRCLIB
```

## 2. End-to-End Data Flow

### 2.1 Track Change & Lyrics Retrieval Flow
1. User plays or skips to a new track in Spotify Web Player (`open.spotify.com`).
2. `content-main.js` detects a metadata change (`title`, `artist`, `album`, `duration`) via `navigator.mediaSession.metadata` (or DOM fallback).
3. `content-main.js` dispatches a `CustomEvent` to `content-isolated.js`, which forwards a `TRACK_UPDATE` message to `background.js`.
4. `background.js` sends the normalized `TRACK_UPDATE` payload over the open `connectNative` port to `host.js`.
5. `host.js` frames the JSON as NDJSON and writes it to `\\.\pipe\lyricfloat-ipc`.
6. Electron `main.js` receives the payload, validates the schema, and notifies:
   - **Renderer** (immediately): Clear/transition to loading state for the new track.
   - **Lyrics Engine**: Check local cache first (`artist + title + duration` key).
     - **Cache Hit:** Return parsed lines/words immediately (`< 5 ms`).
     - **Cache Miss:** Query `LRCLIB /api/get` (with `/api/v2/search` fallback), parse LRC/Enhanced LRC, store in local cache, and push `LYRICS_LOADED` to Renderer.

### 2.2 Playback Synchronization & Interpolation Flow
1. While playing, Spotify updates playback position. Because `setPositionState` may only fire on state changes or seeks (not every 100 ms), `content-main.js` combines `setPositionState` hooks with periodic DOM/media position sampling (e.g., every `1000 ms` + immediate event on play/pause/seek).
2. Electron Main forwards `{ isPlaying, positionMs, timestampMs }` to the Renderer.
3. Renderer runs a lightweight `requestAnimationFrame` loop **only when `isPlaying === true`**:
   - Computes `interpolatedPos = positionMs + (performance.now() - receivedAt) * playbackRate`.
   - When `pause` arrives, the rAF loop stops immediately and freezes at `positionMs`.
   - When `seek` or drift `> 250 ms` arrives, `interpolatedPos` snaps cleanly to the authoritative `positionMs`.

## 3. Component Responsibilities Summary

| Component | Owns | Does NOT Own |
|-----------|------|--------------|
| **Chrome Extension** | Reading Spotify Web metadata, playback state, position; maintaining `connectNative` port | Lyrics fetching, caching, UI rendering, Spotify credentials |
| **Native Host Shim** | Chrome `stdio` binary framing, schema pre-check, Named Pipe client/reconnect | Business logic, lyrics parsing, Electron window management |
| **Electron Main** | Window lifecycle, always-on-top, click-through, multi-display bounds, Named Pipe server, LRCLIB HTTP, Cache/Settings | Direct DOM rendering, browser tab inspection |
| **Electron Renderer** | Rendering current/next/prev lines, word-level highlight, rAF interpolation, drag handle | Network calls, filesystem access, Node.js APIs |

## 4. Lifecycle & Failure Recovery

- **Chrome closed / Spotify tab closed:** `background.js` sends `PLAYER_DISCONNECTED` (or `onDisconnect` fires on Named Pipe). Widget displays idle/waiting state or auto-hides if configured.
- **Electron closed while Chrome is open:** `host.js` detects pipe `ECONNREFUSED`/`EPIPE`, notifies extension (`electronConnected: false`), and retries pipe connection every `2–5 s` (capped backoff).
- **Network offline:** Cached tracks continue working seamlessly; uncached tracks show `"Lyrics unavailable (offline)"` without retrying aggressively.
