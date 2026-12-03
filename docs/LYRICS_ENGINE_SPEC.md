# Lyrics Engine Specification — LyricFloat

## 1. Provider: LRCLIB API

- **Base URL:** `https://lrclib.net`
- **Required Header:** `User-Agent: LyricFloat/0.1.0 (https://github.com/user/lyricfloat)`
- **Timeout:** `5000 ms` per HTTP request.

### 1.1 Lookup Strategy (Two-Tier)
1. **Tier 1 — Exact Match (`GET /api/get`):**
   - Query params: `track_name`, `artist_name`, `album_name` (optional), `duration` (in **seconds**, integer).
   - Example: `GET https://lrclib.net/api/get?artist_name=Ed+Sheeran&track_name=Shape+of+You&duration=234`
   - Fast, single-record response.
2. **Tier 2 — Search Fallback (`GET /api/v2/search` or `/api/search`):**
   - Used if Tier 1 returns `404` (e.g., Spotify title has `" - Remastered 2011"` or `"(feat. X)"` or duration differs by `> 2s`).
   - Clean title/artist by stripping common suffixes (`(Remastered...)`, `[Live]`, `feat. ...`) *only* for Tier 2 fallback.
   - Score candidates by:
     1. Exact/fuzzy artist + title match.
     2. Duration delta `<= 3 seconds` (reject candidates with `|duration - trackDuration| > 8s`).
     3. Preference order: `hasWordSync` (Enhanced LRC) > `hasSyncedLyrics` (Line LRC) > `plainLyrics` (fallback notice).
   - If `/api/v2/search` is used, fetch full payload via `GET /api/get/{id}`.

### 1.2 Rate Limiting & Error Handling
- Respect HTTP `429 Too Many Requests` and `503 Service Overloaded`:
  - Parse `Retry-After` header (seconds) and pause all LRCLIB requests until the cooldown expires.
- **In-flight Deduplication:** If the same track key is already being fetched, coalesce requests rather than firing duplicate HTTP calls.
- **Abort on Track Change:** Cancel pending `fetch` via `AbortController` if the user skips to a new track before the response arrives.

## 2. LRC & Enhanced LRC Parsing

### 2.1 Standard Line-Synced LRC
Format: `[MM:SS.xx] Lyric text` (supports 2-digit centiseconds `.xx` or 3-digit milliseconds `.xxx`, and multiple timestamps per line like `[00:12.00][01:05.00] Chorus`).
- Parse `[MM:SS.xx]` into `startTimeMs = (MM * 60 + SS) * 1000 + fracMs`.
- Sort all parsed lines by `startTimeMs` ascending.
- Compute `endTimeMs` for line `i` as `lines[i + 1].startTimeMs` (or `trackDurationMs` for the final line).

### 2.2 Enhanced LRC (Word-Level Karaoke)
Format: `[00:12.34] <00:12.34>This <00:12.60>is <00:12.85>enhanced`
- Regex per token: `/<(\d{2,3}):(\d{2})(?:\.(\d{2,3}))?>([^<]*)/g`
- Each word object stores `{ startTimeMs, endTimeMs, text }`, where `endTimeMs` of word `j` is `words[j + 1].startTimeMs` (or `line.endTimeMs` for the last word).
- **Strict Rule:** NEVER fabricate or interpolate word timings if `<MM:SS.xx>` tags are absent. Set `syncType: "line"` and `words: null`.

### 2.3 Metadata Tags
- Parse `[offset:+/-ms]` if present and apply it to timestamps.
- Ignore non-lyric metadata tags (`[ar:...]`, `[ti:...]`, `[al:...]`, `[by:...]`) from display.

## 3. Synchronization Algorithm (Renderer)

Given `interpolatedPosMs = serverPosMs + (performance.now() - receivedAt) * playbackRate + userTimingOffsetMs`:
1. **Binary Search** `lines` for the largest index `i` where `lines[i].startTimeMs <= interpolatedPosMs`.
2. If `i === -1` (before first lyric), show `"..."` or first upcoming line in muted style.
3. If `lines[i]` has `words`:
   - Binary search `lines[i].words` for active word `j` where `words[j].startTimeMs <= interpolatedPosMs`.
   - Render words `0..j` (or active word `j`) with `.word-active` (`#FFFFFF`), upcoming words with `.word-upcoming` (muted).
4. **Edge Cases:**
   - **Instrumental (`instrumental: true`):** Display `"♪ Instrumental"`.
   - **No Synced Lyrics (`syncedLyrics === null`):** Display `"No synced lyrics available"` (do not scroll unsynced plain text arbitrarily).
   - **Seek backward/forward:** Binary search naturally handles arbitrary jumps in `O(log N)` time with zero state corruption.
