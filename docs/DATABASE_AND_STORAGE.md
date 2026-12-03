# Database and Storage Specification — LyricFloat

## 1. Storage Strategy (Local-First)

LyricFloat stores all configuration and cached lyrics locally in the Windows user profile directory (`%APPDATA%\LyricFloat\`, resolved via Electron's `app.getPath('userData')`).

**Design Principles:**
- **Zero native C++ addons:** Avoid `better-sqlite3` in Phase 1 to eliminate `node-gyp` / Visual Studio Build Tools friction on Windows.
- **Atomic writes:** Settings and index files are written to a `.tmp` file and renamed (`fs.rename`) to prevent corruption on unexpected shutdown.
- **Bounded disk usage:** Lyrics cache enforces an LRU eviction policy (default max `500` tracks or `50 MB`).

## 2. Directory Layout (`%APPDATA%\LyricFloat\`)

```text
%APPDATA%\LyricFloat\
├── settings.json                  # User preferences & window bounds
├── cache/
│   ├── index.json                 # Lightweight lookup index & LRU metadata
│   └── tracks/
│       └── <sha256_key>.json      # Individual cached lyric payloads
└── logs/
    └── lyricfloat.log             # Rotating local diagnostic log (max 2 MB)
```

*Note: Storing each track's parsed lyrics in `cache/tracks/<hash>.json` with a small in-memory/on-disk `index.json` avoids loading megabytes of lyrics into RAM at startup while keeping lookups `O(1)`.*

## 3. Settings Schema (`settings.json`)

```json
{
  "schemaVersion": 1,
  "window": {
    "x": null,
    "y": null,
    "width": 280,
    "height": 75,
    "displayId": null,
    "alwaysOnTop": true,
    "clickThrough": false,
    "hideWhenPaused": false,
    "hideWhenNoLyrics": false
  },
  "appearance": {
    "backgroundOpacity": 0.45,
    "fontSize": 14,
    "fontFamily": "Segoe UI, system-ui, sans-serif",
    "activeColor": "#FFFFFF",
    "mutedColor": "rgba(255, 255, 255, 0.45)",
    "showPreviousLine": false,
    "showNextLine": true
  },
  "lyrics": {
    "cacheEnabled": true,
    "maxCacheEntries": 500,
    "cacheTtlDays": 30,
    "negativeCacheTtlHours": 24,
    "timingOffsetMs": 0
  }
}
```

### Validation Rules
- `width`: integer clamped to `[200, 600]`
- `height`: integer clamped to `[55, 180]`
- `backgroundOpacity`: number clamped to `[0.0, 0.90]`
- `fontSize`: integer clamped to `[11, 24]`
- `timingOffsetMs`: integer clamped to `[-5000, 5000]`

## 4. Lyrics Cache Schema

### 4.1 Cache Key Generation
Normalize track metadata before hashing:
`rawKey = "${normalize(artist)}|${normalize(title)}|${Math.round(durationSec)}"`
Where `normalize(str)` lowercases, trims, and collapses whitespace.
`cacheKey = sha256(rawKey).slice(0, 24)`

### 4.2 `cache/index.json` Entry
```json
{
  "schemaVersion": 1,
  "entries": {
    "a1b2c3d4e5f678901234abcd": {
      "title": "Shape of You",
      "artist": "Ed Sheeran",
      "durationSec": 234,
      "status": "found",
      "syncType": "word",
      "lrclibId": 123456,
      "cachedAt": "2026-12-01T06:00:00.000Z",
      "lastAccessedAt": "2026-12-01T06:15:00.000Z"
    }
  }
}
```

### 4.3 `cache/tracks/<cacheKey>.json`
```json
{
  "cacheKey": "a1b2c3d4e5f678901234abcd",
  "lrclibId": 123456,
  "instrumental": false,
  "syncType": "word",
  "lines": [
    {
      "startTimeMs": 12340,
      "endTimeMs": 15670,
      "text": "The club isn't the best place to find a lover",
      "words": [
        { "startTimeMs": 12340, "endTimeMs": 12600, "text": "The" },
        { "startTimeMs": 12600, "endTimeMs": 12850, "text": "club" }
      ]
    }
  ],
  "plainLyrics": null
}
```
- **Negative Caching:** Tracks where LRCLIB returns `404` (not found) are cached with `"status": "not_found"` for `negativeCacheTtlHours` (default `24h`) to avoid hammering LRCLIB on repeat plays.
