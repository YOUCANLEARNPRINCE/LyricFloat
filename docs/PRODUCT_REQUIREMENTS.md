# Product Requirements Document (PRD) — LyricFloat

## 1. Target User & Use Cases

**Target User:** Windows 11 desktop users who listen to Spotify Web Player in Google Chrome while working, coding, browsing, or gaming.

**Core Use Cases:**
1. **Ambient Lyric Following:** Glance at the current and upcoming lyric lines in a corner of the screen without switching away from an IDE, browser, or document.
2. **Unobtrusive Overlay:** Enable click-through mode and low background opacity so the widget never blocks clicks on underlying windows.
3. **Multi-Monitor Positioning:** Drag the widget to any monitor and have its position and size remembered across restarts.
4. **Accurate Playback Sync:** Pause, resume, seek, and skip tracks in Spotify Web Player and see the widget update within sub-second latency.

## 2. Functional Requirements

### 2.1 Floating Widget (FR-W)
| ID | Requirement | Priority | Acceptance Criteria |
|----|-------------|----------|---------------------|
| FR-W01 | Default dimensions | Must | Initial window size is `280 × 75 px` (logical DIPs). |
| FR-W02 | Customizable dimensions | Must | User can resize width (`200–600 px`) and height (`55–180 px`) via settings or edge resize when unlocked. |
| FR-W03 | Frameless & transparent | Must | No title bar, no OS border, no DWM drop-shadow fringe; background opacity adjustable from `0%` (fully transparent) to `90%`. |
| FR-W04 | Always-on-top | Must | Window remains above standard and maximized Windows 11 apps (`screen-saver` z-order level). |
| FR-W05 | Draggable | Must | User can drag the widget anywhere across single or multiple monitors when click-through is disabled. |
| FR-W06 | Optional click-through mode | Must | When enabled, mouse clicks pass through to underlying windows; a tiny hover/tray/hotkey mechanism allows toggling click-through back off. |
| FR-W07 | Adjustable font size | Must | Font size configurable (e.g., `11 px` to `24 px`), with clean truncation/wrapping for long lines. |
| FR-W08 | Minimalist visual constraints | Must | **No** album artwork, **no** play/pause/skip buttons, **no** progress bar, **no** window chrome. |
| FR-W09 | System tray integration | Should | Minimal tray icon to toggle visibility, toggle click-through, open settings, or quit. |

### 2.2 Lyrics Display & Synchronization (FR-L)
| ID | Requirement | Priority | Acceptance Criteria |
|----|-------------|----------|---------------------|
| FR-L01 | Current & upcoming lines | Must | Displays active lyric line and muted next (and optionally muted previous) lyric line. |
| FR-L02 | White current-word highlight | Must | Active word (when word-level timing exists) or active line is highlighted in crisp white (`#FFFFFF`); inactive/upcoming lines are muted (e.g., `rgba(255,255,255,0.45)`). |
| FR-L03 | Synchronized line timestamps | Must | Parses standard `[MM:SS.xx]` LRC timestamps and advances lines accurately with playback position. |
| FR-L04 | Word-level karaoke timestamps | Must | Parses Enhanced LRC `<MM:SS.xx>` word timestamps when available and highlights word-by-word. |
| FR-L05 | Never fabricate word timing | Must | If only line-level LRC is available, highlight the entire current line—never estimate or interpolate fake word timings. |
| FR-L06 | Playback state handling | Must | Immediately pauses timer interpolation on pause, resumes on play, snaps on seek, and clears/fetches on track change. |
| FR-L07 | Missing / instrumental lyrics | Must | Displays a subtle, non-intrusive state (e.g., `"♪ Instrumental"` or `"No synced lyrics available"`) and optionally fades/dims if configured. |

### 2.3 Spotify Web Player Integration (FR-S)
| ID | Requirement | Priority | Acceptance Criteria |
|----|-------------|----------|---------------------|
| FR-S01 | Track metadata extraction | Must | Extracts track title, artist(s), and duration from `open.spotify.com`. |
| FR-S02 | Playback state & position | Must | Detects playing/paused state and current playback position in milliseconds. |
| FR-S03 | Track change detection | Must | Detects track changes within `≤ 500 ms` of transition. |
| FR-S04 | Privacy scope | Must | Only activates on `https://open.spotify.com/*`; zero access to other tabs, history, or audio streams. |

## 3. Non-Functional Requirements

| ID | Category | Target |
|----|----------|--------|
| NFR-01 | Memory footprint | Electron Main + Renderer total working set `< 120 MB` idle/active; Native host `< 25 MB`. |
| NFR-02 | CPU usage | `< 1%` average CPU during active lyric playback (using `requestAnimationFrame` only while playing, idle when paused). |
| NFR-03 | Sync accuracy | Lyric line/word transition drift `< 150 ms` relative to Spotify playback position. |
| NFR-04 | Startup time | Widget visible within `< 1.5 s` of launch. |
| NFR-05 | Security | `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict IPC schema validation. |
| NFR-06 | Offline resilience | Cached lyrics load with `0` network calls; API failures degrade gracefully without crashes. |
