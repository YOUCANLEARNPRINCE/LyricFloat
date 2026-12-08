'use strict';

const NETEASE_SEARCH = 'https://music.163.com/api/search/get/web';
const NETEASE_LYRIC = 'https://music.163.com/api/song/lyric';
const LYRICS_OVH_BASE = 'https://api.lyrics.ovh/v1';

async function fetchJsonWithTimeout(fetchImpl, url, { headers = {}, signal, timeoutMs = 4500 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();

  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      const abortErr = new Error('Aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers,
      signal: controller.signal
    });
    if (!res || !res.ok) return null;
    return await res.json();
  } catch (err) {
    if (err && err.name === 'AbortError' && signal && signal.aborted) {
      throw err;
    }
    return null;
  } finally {
    clearTimeout(timer);
    if (signal) {
      signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

function normalizeMatchText(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pickBestNeteaseSong(songs, title, artist, durationSec) {
  if (!Array.isArray(songs) || songs.length === 0) return null;
  const normTitle = normalizeMatchText(title);
  const normArtist = normalizeMatchText(artist);

  let best = null;
  let bestScore = -Infinity;

  for (const song of songs) {
    if (!song || !song.id) continue;
    const songDurSec = Number(song.duration) > 0 ? Math.round(Number(song.duration) / 1000) : 0;
    const durDelta = durationSec > 0 && songDurSec > 0 ? Math.abs(songDurSec - durationSec) : 0;
    if (durationSec > 0 && durDelta > 12) continue;

    const sTitle = normalizeMatchText(song.name);
    const sArtist = Array.isArray(song.artists)
      ? normalizeMatchText(song.artists.map((a) => a && a.name).filter(Boolean).join(' '))
      : '';

    let score = 0;
    if (normTitle && sTitle === normTitle) score += 50;
    else if (normTitle && (sTitle.includes(normTitle) || normTitle.includes(sTitle))) score += 25;
    if (normArtist && sArtist && (sArtist.includes(normArtist) || normArtist.includes(sArtist))) score += 30;
    score -= durDelta * 2;

    if (score > bestScore) {
      bestScore = score;
      best = song;
    }
  }

  return bestScore > 0 ? best : null;
}

async function fetchNeteaseLyrics({ title, artist, durationSec = 0, fetchImpl = globalThis.fetch, signal, timeoutMs = 4500 }) {
  if (!title || typeof fetchImpl !== 'function') return null;

  const query = [artist, title].filter(Boolean).join(' ').trim();
  const searchUrl = `${NETEASE_SEARCH}?s=${encodeURIComponent(query)}&type=1&offset=0&total=true&limit=5`;
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) LyricFloat/2.0.0',
    Referer: 'https://music.163.com/'
  };

  const searchData = await fetchJsonWithTimeout(fetchImpl, searchUrl, { headers, signal, timeoutMs });
  const songs = searchData && searchData.result && searchData.result.songs;
  const best = pickBestNeteaseSong(songs, title, artist, durationSec);
  if (!best) return null;

  const lyricUrl = `${NETEASE_LYRIC}?id=${encodeURIComponent(String(best.id))}&lv=1&tv=-1`;
  const lyricData = await fetchJsonWithTimeout(fetchImpl, lyricUrl, { headers, signal, timeoutMs });
  const rawLrc = lyricData && lyricData.lrc && typeof lyricData.lrc.lyric === 'string'
    ? lyricData.lrc.lyric.trim()
    : '';
  if (!rawLrc) return null;

  return {
    id: `netease:${best.id}`,
    instrumental: false,
    syncedLyrics: rawLrc,
    plainLyrics: rawLrc.replace(/\[[^\]]+\]/g, '').trim()
  };
}

async function fetchLyricsOvhFallback({ title, artist, fetchImpl = globalThis.fetch, signal, timeoutMs = 4000 }) {
  if (!title || !artist || typeof fetchImpl !== 'function') return null;
  const url = `${LYRICS_OVH_BASE}/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`;
  const data = await fetchJsonWithTimeout(fetchImpl, url, { signal, timeoutMs });
  const raw = data && typeof data.lyrics === 'string' ? data.lyrics.trim() : '';
  if (!raw) return null;

  return {
    id: null,
    instrumental: false,
    syncedLyrics: null,
    plainLyrics: raw
  };
}

module.exports = {
  fetchNeteaseLyrics,
  fetchLyricsOvhFallback,
  pickBestNeteaseSong
};
