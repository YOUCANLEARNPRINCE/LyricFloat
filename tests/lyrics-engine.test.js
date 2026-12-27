'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { parseLrc, parseLyricsfileYaml, serializeLinesToLrc } = require('../desktop/main/lrc-parser');
const { CacheStore } = require('../desktop/main/cache-store');
const { LyricsEngine, cleanTitle } = require('../desktop/main/lyrics-engine');

test('parseLrc parses standard line-synced LRC and never fabricates word timing', () => {
  const lrc = [
    '[ar:Arctic Monkeys]',
    '[offset:100]',
    '[00:12.34] I am going back to 505',
    '[00:15.50][01:05.00] Repeated chorus line'
  ].join('\n');

  const res = parseLrc(lrc, 253000);
  assert.equal(res.syncType, 'line');
  assert.equal(res.lines.length, 3);
  assert.equal(res.lines[0].startTimeMs, 12440);
  assert.equal(res.lines[0].words, null);
  assert.equal(res.lines[1].text, 'Repeated chorus line');
  assert.equal(res.lines[2].startTimeMs, 65100);
});

test('parseLrc parses Enhanced LRC word-level timestamps', () => {
  const lrc = '[00:10.00] <00:10.00>Hello <00:10.50>world <00:11.00>today';
  const res = parseLrc(lrc, 20000);

  assert.equal(res.syncType, 'word');
  assert.equal(res.lines.length, 1);
  assert.equal(res.lines[0].words.length, 3);
  assert.equal(res.lines[0].words[0].text, 'Hello');
  assert.equal(res.lines[0].words[0].endTimeMs, 10500);
  assert.equal(res.lines[0].words[2].endTimeMs, 20000);
});

test('CacheStore stores, retrieves, negative-caches, and evicts LRU entries', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lyricfloat-cache-'));
  try {
    const cache = new CacheStore(tmpDir, { maxEntries: 2 });

    cache.set('Artist A', 'Song 1', 200, {
      status: 'found',
      syncType: 'line',
      lines: [{ startTimeMs: 1000, endTimeMs: 2000, text: 'Line 1', words: null }]
    });
    cache.set('Artist B', 'Song 2', 180, { status: 'not_found' });

    const hit1 = cache.get('artist a', 'SONG 1', 200);
    assert.equal(hit1.status, 'found');
    assert.equal(hit1.lines[0].text, 'Line 1');

    const hit2 = cache.get('Artist B', 'Song 2', 180);
    assert.equal(hit2.status, 'not_found');

    // Adding a 3rd entry should evict the least-recently-used entry
    cache.set('Artist C', 'Song 3', 210, {
      status: 'found',
      syncType: 'line',
      lines: [{ startTimeMs: 500, endTimeMs: 1500, text: 'Line 3', words: null }]
    });

    assert.equal(Object.keys(cache.index.entries).length, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('cleanTitle strips remaster and feature tags', () => {
  assert.equal(cleanTitle('505 (Remastered 2013)'), '505');
  assert.equal(cleanTitle('Song Name - 2011 Remaster'), 'Song Name');
});

test('LyricsEngine uses cache on second lookup and respects 429 Retry-After', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lyricfloat-engine-'));
  let fetchCount = 0;

  const mockFetch = async (url) => {
    fetchCount++;
    if (url.includes('RateLimited')) {
      return {
        ok: false,
        status: 429,
        headers: { get: (h) => (h.toLowerCase() === 'retry-after' ? '5' : null) }
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        id: 42,
        instrumental: false,
        syncedLyrics: '[00:05.00] First line\n[00:10.00] Second line'
      })
    };
  };

  try {
    const cache = new CacheStore(tmpDir);
    const engine = new LyricsEngine({ cacheStore: cache, fetchImpl: mockFetch });

    const r1 = await engine.lookupTrack({ title: '505', artist: 'Arctic Monkeys', durationMs: 253000 });
    assert.equal(r1.status, 'found');
    assert.equal(r1.source, 'lrclib');
    assert.equal(fetchCount, 1);

    // Second lookup must hit cache with 0 network calls
    const r2 = await engine.lookupTrack({ title: '505', artist: 'Arctic Monkeys', durationMs: 253000 });
    assert.equal(r2.status, 'found');
    assert.equal(r2.source, 'cache');
    assert.equal(fetchCount, 1);

    // 429 triggers rate-limit cooldown
    const r3 = await engine.lookupTrack({ title: 'RateLimited', artist: 'Test', durationMs: 120000 });
    assert.equal(r3.status, 'error');
    assert.ok(engine.rateLimitUntilMs > Date.now());
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('parseLyricsfileYaml parses LRCLIB v2 word-sync YAML', () => {
  const yaml = [
    'version: "1.0"',
    'lines:',
    '  - text: "Hello world"',
    '    start_ms: 1000',
    '    end_ms: 2500',
    '    words:',
    '      - text: "Hello "',
    '        start_ms: 1000',
    '        end_ms: 1600',
    '      - text: "world"',
    '        start_ms: 1600',
    '        end_ms: 2500'
  ].join('\n');

  const res = parseLyricsfileYaml(yaml, 10000);
  assert.equal(res.syncType, 'word');
  assert.equal(res.lines.length, 1);
  assert.equal(res.lines[0].words.length, 2);
  assert.equal(res.lines[0].words[0].text, 'Hello');
  assert.equal(res.lines[0].words[1].startTimeMs, 1600);
});

test('serializeLinesToLrc round-trips line and word-level LRC for Lyrics Editor', () => {
  const original = '[00:05.20] First line\n[00:10.50] <00:10.50>Word <00:11.10>sync';
  const parsed = parseLrc(original, 20000);
  const serialized = serializeLinesToLrc(parsed.lines);
  assert.equal(serialized, original);
});

test('parseLrc groups single-word-per-line LRC into readable phrases with real word timings', () => {
  const wordPerLineLrc = [
    '[00:10.00] Knowing',
    '[00:10.40] that',
    '[00:10.80] I',
    '[00:11.10] can\'t',
    '[00:11.50] go',
    '[00:11.90] on.',
    '[00:15.00] Every',
    '[00:15.50] day',
    '[00:16.00] I',
    '[00:16.40] wake'
  ].join('\n');

  const res = parseLrc(wordPerLineLrc, 25000);
  assert.equal(res.syncType, 'word');
  assert.equal(res.lines.length, 2);
  assert.equal(res.lines[0].text, "Knowing that I can't go on.");
  assert.equal(res.lines[0].words.length, 6);
  assert.equal(res.lines[0].words[1].startTimeMs, 10400);
  assert.equal(res.lines[1].text, 'Every day I wake');
});

test('cleanTitle strips YouTube official video and lyric tags', () => {
  assert.equal(cleanTitle('Blinding Lights (Official Video)'), 'Blinding Lights');
  assert.equal(cleanTitle('Starboy [Official Audio]'), 'Starboy');
  assert.equal(cleanTitle('Dandelions (Lyric Video)'), 'Dandelions');
});

test('LyricsEngine cascades to NetEase synced lyrics when LRCLIB returns 404', async () => {
  const mockFetch = async (url) => {
    if (url.includes('lrclib.net')) {
      return { ok: false, status: 404 };
    }
    if (url.includes('music.163.com/api/search')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          result: {
            songs: [
              { id: 99123, name: 'Starboy', duration: 230000, artists: [{ name: 'The Weeknd' }] }
            ]
          }
        })
      };
    }
    if (url.includes('music.163.com/api/song/lyric')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          lrc: { lyric: '[00:08.00] I\'m tryna put you in the worst mood\n[00:12.00] P1 cleaner than your church shoes' }
        })
      };
    }
    return { ok: false, status: 404 };
  };

  const engine = new LyricsEngine({ fetchImpl: mockFetch });
  const res = await engine.lookupTrack({ title: 'Starboy (Official Video)', artist: 'The Weeknd', durationMs: 230000 });
  assert.equal(res.status, 'found');
  assert.equal(res.source, 'netease');
  assert.equal(res.lines.length, 2);
  assert.equal(res.lines[0].text, "I'm tryna put you in the worst mood");
});

test('LyricsEngine cascades to Lyrics.ovh plain lyrics when LRCLIB and NetEase have no match', async () => {
  const mockFetch = async (url) => {
    if (url.includes('api.lyrics.ovh')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ lyrics: 'Plain line one\nPlain line two' })
      };
    }
    return { ok: false, status: 404 };
  };

  const engine = new LyricsEngine({ fetchImpl: mockFetch });
  const res = await engine.lookupTrack({ title: 'Indie Track', artist: 'Indie Artist', durationMs: 180000 });
  assert.equal(res.status, 'found');
  assert.equal(res.source, 'lyricsovh');
  assert.equal(res.syncType, 'none');
  assert.equal(res.plainLyrics, 'Plain line one\nPlain line two');
});

function hangUntilAborted(signal) {
  return new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      reject(err);
    }, { once: true });
  });
}

test('LyricsEngine falls back to other providers when LRCLIB times out, without caching unsynced lyrics', async () => {
  const mockFetch = async (url, opts) => {
    if (url.includes('lrclib.net')) return hangUntilAborted(opts.signal);
    if (url.includes('api.lyrics.ovh')) {
      return { ok: true, status: 200, json: async () => ({ lyrics: 'Plain line one' }) };
    }
    return { ok: false, status: 404 };
  };
  const cached = [];
  const cacheStore = { get: () => null, set: (...args) => cached.push(args) };

  const engine = new LyricsEngine({ fetchImpl: mockFetch, timeoutMs: 20, cacheStore });
  const res = await engine.lookupTrack({ title: 'Slow Song', artist: 'Artist', durationMs: 180000 });
  assert.equal(res.status, 'found');
  assert.equal(res.source, 'lyricsovh');
  assert.equal(cached.length, 0);
});

test('LyricsEngine reports an error, not aborted, when every provider times out', async () => {
  const engine = new LyricsEngine({ fetchImpl: (_url, opts) => hangUntilAborted(opts.signal), timeoutMs: 20 });
  const res = await engine.lookupTrack({ title: 'Slow Song', artist: 'Artist', durationMs: 180000 });
  assert.equal(res.status, 'error');
});

test('LyricsEngine restarts a lookup when the listener skips away and straight back', async () => {
  const body = { id: 1, syncedLyrics: '[00:01.00] Hello there' };
  const mockFetch = (_url, opts) => Promise.race([
    hangUntilAborted(opts.signal),
    new Promise((resolve) => setTimeout(() => resolve({ ok: true, status: 200, json: async () => body }), 20))
  ]);
  const engine = new LyricsEngine({ fetchImpl: mockFetch });
  const songA = { title: 'A', artist: 'Artist', durationMs: 180000 };
  const first = engine.lookupTrack(songA);
  const skipped = engine.lookupTrack({ ...songA, title: 'B' });
  const back = engine.lookupTrack(songA);

  assert.equal((await first).status, 'aborted');
  assert.equal((await skipped).status, 'aborted');
  assert.equal((await back).status, 'found');
});
