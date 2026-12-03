# UI / UX Specification — LyricFloat

## 1. Visual Philosophy

LyricFloat is an **ambient typographic overlay**, not a media player. It must blend seamlessly over IDEs, browsers, documents, and games.
- **Forbidden UI Elements:** No album art, no play/pause/next/prev buttons, no seek bar, no volume slider, no title bar.

## 2. Default Layout & Dimensions

- **Default Window Size:** `280 × 75 px` (customizable: width `200–600 px`, height `55–180 px`).
- **Padding:** `8px 12px`.
- **Border Radius:** `10px` (CSS `border-radius` on the inner container, since OS `thickFrame: false` & `transparent: true` is used).
- **Background:** `rgba(15, 15, 18, <backgroundOpacity>)` with optional subtle `1px solid rgba(255, 255, 255, 0.08)` border when opacity `> 0.1`.

```text
┌──────────────────────────────────────────────┐  280 px
│  Current lyric line with WHITE active word   │  <- 14px, #FFFFFF / muted
│  Upcoming lyric line in muted gray           │  <- 12px, rgba(255,255,255,0.45)
└──────────────────────────────────────────────┘  75 px
```

## 3. Typography & Color Tokens

| Element | Default Style | Behavior |
|---------|---------------|----------|
| **Active Word** (Enhanced LRC) | `#FFFFFF`, `font-weight: 600` | Crisp white highlight as word timestamp is reached; subtle text-shadow `0 1px 3px rgba(0,0,0,0.85)` for legibility at `0%` opacity. |
| **Active Line** (Line LRC) | `#FFFFFF`, `font-weight: 500` | Full line highlighted in white when word-level timing is unavailable. |
| **Already-Sung Words** | `rgba(255, 255, 255, 0.75)` | Slightly softer white so the current word pops. |
| **Upcoming Words / Next Line** | `rgba(255, 255, 255, 0.45)` | Muted gray; smoothly transitions when line advances. |
| **Previous Line** (Optional) | `rgba(255, 255, 255, 0.30)` | Hidden by default at `75px` height; shown if user increases height and enables `showPreviousLine`. |

## 4. Interaction States

1. **Normal Mode (`clickThrough: false`):**
   - Entire widget surface acts as a drag region (`-webkit-app-region: drag`) so the user can reposition it effortlessly.
   - Right-click context menu (or System Tray icon) opens quick settings: Toggle Click-Through, Opacity, Font Size, Reset Position, Quit.
2. **Click-Through Mode (`clickThrough: true`):**
   - `win.setIgnoreMouseEvents(true, { forward: true })`.
   - All clicks pass straight through to underlying apps (IDE, game, browser).
   - **How to exit Click-Through:** Via System Tray menu (`"Disable Click-Through"`) OR a configurable global shortcut (e.g., `Ctrl+Shift+L`).
3. **Edge / Status States:**
   - **Waiting for Spotify:** `"Waiting for Spotify Web..."` (muted, subtle).
   - **Loading Lyrics:** Subtle `"..."` or track title briefly while fetching (`< 500ms`).
   - **Instrumental / Missing:** `"♪ Instrumental"` or `"No synced lyrics"`.

## 5. Multi-Monitor & DPI Scaling

- Electron uses DIPs (Device-Independent Pixels), so `280 × 75` scales cleanly across 100%, 125%, 150%, and 200% Windows 11 scaling.
- On startup and `display-removed` events, verify saved `(x, y)` intersects at least one active `screen.getAllDisplays()` workArea; if not, snap to bottom-right of primary display (`workArea.x + workArea.width - 300`, `workArea.y + workArea.height - 95`).
