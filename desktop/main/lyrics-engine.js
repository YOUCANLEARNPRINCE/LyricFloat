'use strict';

const { parseLrc, parseLyricsfileYaml } = require('./lrc-parser');
const { buildCacheKey } = require('./cache-store');
const { fetchNeteaseLyrics, fetchLyricsOvhFallback } = require('./lyrics-providers');

const LRCLIB_BASE = 'https://lrclib.net';
const DEFAULT_USER_AGENT = 'LyricFloat/2.0.0 (https://github.com/YOUCANLEARNPRINCE/LyricFloat)';

function cleanTitle(title) {
  return String(title || '')
    .replace(/\s*[\(\[](?:feat\.?|ft\.?|remaster(?:ed)?|live|deluxe|bonus|explicit|mono|stereo|official\s*(?:music\s*)?(?:video|audio|visualizer)|lyric\s*video|lyrics|hd|4k)[^\)\]]*[\)\]]/gi, '')
    .replace(/\s+-\s+(?:\d{4}\s+)?(?:remaster(?:ed)?|live|single|radio edit).*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function primaryArtist(artist) {
  const str = String(artist || '').trim();
  const idx = str.indexOf(',');
  return idx > 0 ? str.slice(0, idx).trim() : str;
}

class LyricsEngine {
  /**
   * @param {{ cacheStore?: import('./cache-store').CacheStore, fetchImpl?: Function, userAgent?: string, timeoutMs?: number }} [opts]
   */
  constructor(opts = {}) {
    this.cacheStore = opts.cacheStore || null;
    this.fetch = opts.fetchImpl || globalThis.fetch;
    this.userAgent = opts.userAgent || DEFAULT_USER_AGENT;
    this.timeoutMs = opts.timeoutMs || 3500;
    this.rateLimitUntilMs = 0;
    this.inFlight = new Map();
    this.activeAbort = null;
    this.activeKey = '';
  }

  cancelActive() {
    if (this.activeAbort) {
      this.activeAbort.abort();
      this.activeAbort = null;
      // A cancelled lookup must not be handed to the next request for the same track
      this.inFlight.delete(this.activeKey);
    }
  }

  async fetchJson(url, externalSignal) {
    if (Date.now() < this.rateLimitUntilMs) {
      const err = new Error('LRCLIB rate limit cooldown active');
      err.code = 'RATE_LIMITED';
      throw err;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        clearTimeout(timer);
        const abortErr = new Error('Aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }

    try {
      const res = await this.fetch(url, {
        method: 'GET',
        headers: { 'User-Agent': this.userAgent },
        signal: controller.signal
      });

      if (res.status === 429 || res.status === 503) {
        const retryAfter = Number(res.headers && res.headers.get ? res.headers.get('retry-after') : 0);
        const waitSec = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 15;
        this.rateLimitUntilMs = Date.now() + waitSec * 1000;
        const err = new Error(`LRCLIB ${res.status}`);
        err.code = 'RATE_LIMITED';
        throw err;
      }

      if (res.status === 404) {
        return null;
      }

      if (!res.ok) {
        throw new Error(`LRCLIB HTTP ${res.status}`);
      }

      return await res.json();
    } catch (err) {
      // Our own timeout also surfaces as AbortError; only a caller's abort means "cancelled"
      if (err && err.name === 'AbortError' && !(externalSignal && externalSignal.aborted)) {
        const timeoutErr = new Error('LRCLIB request timed out');
        timeoutErr.code = 'TIMEOUT';
        throw timeoutErr;
      }
      throw err;
    } finally {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  normalizeRecord(record, durationMs) {
    if (!record || typeof record !== 'object') {
      return { status: 'not_found', instrumental: false, syncType: 'line', lines: [], plainLyrics: null };
    }

    if (record.instrumental) {
      return {
        status: 'found',
        lrclibId: record.id || null,
        instrumental: true,
        syncType: 'line',
        lines: [],
        plainLyrics: null
      };
    }

    if (typeof record.lyricsfile === 'string' && record.lyricsfile.trim().length > 0) {
      const parsedYaml = parseLyricsfileYaml(record.lyricsfile, durationMs);
      if (parsedYaml.lines.length > 0) {
        return {
          status: 'found',
          lrclibId: record.id || null,
          instrumental: false,
          syncType: parsedYaml.syncType,
          lines: parsedYaml.lines,
          plainLyrics: record.plainLyrics || null
        };
      }
    }

    if (typeof record.syncedLyrics === 'string' && record.syncedLyrics.trim().length > 0) {
      const parsed = parseLrc(record.syncedLyrics, durationMs);
      if (parsed.lines.length > 0) {
        return {
          status: 'found',
          lrclibId: record.id || null,
          instrumental: false,
          syncType: parsed.syncType,
          lines: parsed.lines,
          plainLyrics: record.plainLyrics || null
        };
      }
    }

    if (typeof record.plainLyrics === 'string' && record.plainLyrics.trim().length > 0) {
      return {
        status: 'found',
        lrclibId: record.id || null,
        instrumental: false,
        syncType: 'none',
        lines: [],
        plainLyrics: record.plainLyrics
      };
    }

    return { status: 'not_found', instrumental: false, syncType: 'line', lines: [], plainLyrics: null };
  }

  pickBestCandidate(candidates, targetDurationSec) {
    if (!Array.isArray(candidates) || candidates.length === 0) return null;

    const scored = [];
    for (const c of candidates) {
      if (!c || typeof c !== 'object') continue;
      const dur = Number(c.duration);
      const durDelta = Number.isFinite(dur) && targetDurationSec > 0 ? Math.abs(dur - targetDurationSec) : 0;
      if (targetDurationSec > 0 && durDelta > 8) continue;

      let score = 0;
      if (c.hasWordSync) score += 100;
      if (c.syncedLyrics || c.hasSyncedLyrics) score += 50;
      if (c.plainLyrics || c.hasPlainLyrics) score += 10;
      if (c.instrumental) score += 5;
      score -= durDelta * 2;

      scored.push({ candidate: c, score });
    }

    if (scored.length === 0) return null;
    scored.sort((a, b) => b.score - a.score);
    return scored[0].candidate;
  }

  async lookupTrack({ title, artist, album = '', durationMs = 0 }) {
    const durationSec = Math.round((Number(durationMs) || 0) / 1000);
    const key = buildCacheKey(artist, title, durationSec);

    if (this.cacheStore) {
      const cached = this.cacheStore.get(artist, title, durationSec);
      if (cached) {
        return { ...cached, source: 'cache' };
      }
    }

    if (this.inFlight.has(key)) {
      return this.inFlight.get(key);
    }

    this.cancelActive();
    const controller = new AbortController();
    this.activeAbort = controller;
    this.activeKey = key;

    const promise = (async () => {
      try {
        const cleanedTitle = cleanTitle(title) || title;
        const mainArtist = primaryArtist(artist) || artist;
        let record = null;
        let providerSource = 'lrclib';
        let lrclibError = null;

        try {
          // Tier 1: Exact LRCLIB /api/get
          const getParams = new URLSearchParams({
            artist_name: artist,
            track_name: title
          });
          if (album) getParams.set('album_name', album);
          if (durationSec > 0) getParams.set('duration', String(durationSec));

          record = await this.fetchJson(`${LRCLIB_BASE}/api/get?${getParams.toString()}`, controller.signal);

          // Tier 2: Check /api/v2/search (for word-synced lyricsfile) or /api/search fallback
          if (!record || (!record.lyricsfile && !record.syncedLyrics && !record.instrumental)) {
            const searchParams = new URLSearchParams({
              track_name: cleanedTitle,
              artist_name: mainArtist
            });

            let results = await this.fetchJson(
              `${LRCLIB_BASE}/api/v2/search?${searchParams.toString()}`,
              controller.signal
            ).catch(() => null);

            if (!Array.isArray(results) || results.length === 0) {
              results = await this.fetchJson(
                `${LRCLIB_BASE}/api/search?${searchParams.toString()}`,
                controller.signal
              );
            }

            const best = this.pickBestCandidate(results, durationSec);
            if (best) {
              if (best.id && !best.syncedLyrics && !best.lyricsfile && !best.instrumental) {
                const fullRecord = await this.fetchJson(`${LRCLIB_BASE}/api/get/${best.id}`, controller.signal);
                if (fullRecord) record = fullRecord;
              } else {
                record = best;
              }
            }
          }
        } catch (err) {
          if (err && err.name === 'AbortError') throw err;
          lrclibError = err;
        }

        let normalized = this.normalizeRecord(record, durationMs);

        // Provider #2: NetEase Cloud Music fallback if LRCLIB has no synced/instrumental match
        if (normalized.status !== 'found' || (normalized.lines.length === 0 && !normalized.instrumental)) {
          const neteaseRecord = await fetchNeteaseLyrics({
            title: cleanedTitle,
            artist: mainArtist,
            durationSec,
            fetchImpl: this.fetch,
            signal: controller.signal,
            timeoutMs: this.timeoutMs
          });
          if (neteaseRecord) {
            const neteaseNorm = this.normalizeRecord(neteaseRecord, durationMs);
            if (neteaseNorm.status === 'found' && neteaseNorm.lines.length > 0) {
              normalized = neteaseNorm;
              providerSource = 'netease';
            }
          }
        }

        // Provider #3: Lyrics.ovh plain-lyrics fallback if still nothing found
        if (normalized.status !== 'found') {
          const ovhRecord = await fetchLyricsOvhFallback({
            title: cleanedTitle,
            artist: mainArtist,
            fetchImpl: this.fetch,
            signal: controller.signal,
            timeoutMs: this.timeoutMs
          });
          if (ovhRecord) {
            const ovhNorm = this.normalizeRecord(ovhRecord, durationMs);
            if (ovhNorm.status === 'found') {
              normalized = ovhNorm;
              providerSource = 'lyricsovh';
            }
          }
        }

        if (normalized.status !== 'found' && lrclibError) {
          throw lrclibError;
        }

        // After an LRCLIB failure, unsynced fallback lyrics are shown but not cached, so synced ones can load next time
        if (this.cacheStore && !(lrclibError && normalized.lines.length === 0)) {
          try {
            this.cacheStore.set(artist, title, durationSec, normalized);
          } catch {
            // Found lyrics still show when the disk is full or locked
          }
        }
        return { ...normalized, source: providerSource };
      } catch (err) {
        if (err && err.name === 'AbortError') {
          return { status: 'aborted', instrumental: false, syncType: 'line', lines: [], plainLyrics: null };
        }
        return {
          status: 'error',
          error: err && err.message ? err.message : 'Network error',
          instrumental: false,
          syncType: 'line',
          lines: [],
          plainLyrics: null
        };
      } finally {
        if (this.inFlight.get(key) === promise) this.inFlight.delete(key);
        if (this.activeAbort === controller) {
          this.activeAbort = null;
        }
      }
    })();

    this.inFlight.set(key, promise);
    return promise;
  }
}

module.exports = {
  cleanTitle,
  primaryArtist,
  LyricsEngine
};
