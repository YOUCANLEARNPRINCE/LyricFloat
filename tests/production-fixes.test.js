'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const { CacheStore } = require('../desktop/main/cache-store');
const { LyricsEngine } = require('../desktop/main/lyrics-engine');
const { isNewer } = require('../desktop/main/diagnostics');

const LINES = [{ startTimeMs: 0, endTimeMs: 1000, text: 'Hello', words: null }];
const found = (extra) => ({ status: 'found', syncType: 'line', lines: LINES, ...extra });

function withCache(opts, run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-prod-'));
  try {
    return run(new CacheStore(dir, opts), dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('lyrics the person edited never expire, get evicted or get cleared', () => {
  withCache({ maxEntries: 2 }, (cache) => {
    const edited = cache.set('A', 'Mine', 100, found({ customEdited: true }));
    const plain = cache.set('A', 'Theirs', 100, found());
    const old = new Date(Date.now() - 90 * 24 * 3600 * 1000).toISOString();
    for (const key of [edited, plain]) cache.index.entries[key].cachedAt = old;
    assert.equal(cache.get('A', 'Mine', 100).customEdited, true);
    assert.equal(cache.get('A', 'Theirs', 100), null);

    cache.index.entries[edited].lastAccessedAt = old;
    for (const title of ['B', 'C', 'D']) cache.set('A', title, 100, found());
    assert.ok(cache.get('A', 'Mine', 100));
    assert.equal(Object.keys(cache.index.entries).length, 2);

    cache.clear();
    assert.ok(cache.get('A', 'Mine', 100));
    assert.equal(cache.get('A', 'D', 100), null);

    cache.deleteTrack('A', 'Mine', 100);
    assert.equal(cache.get('A', 'Mine', 100), null);
  });
});

test('edits saved by 3.0.0, which did not mark them in the index, are kept too', () => {
  withCache({}, (cache) => {
    const key = cache.set('A', 'Mine', 100, found({ customEdited: true }));
    delete cache.index.entries[key].customEdited;
    cache.index.entries[key].cachedAt = '2020-01-01T00:00:00.000Z';
    assert.ok(cache.get('A', 'Mine', 100));
  });
});

test('found lyrics still show when they cannot be saved', async () => {
  const engine = new LyricsEngine({
    cacheStore: { get: () => null, set: () => { throw new Error('ENOSPC'); } },
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ id: 1, syncedLyrics: '[00:01.00] Hi there' }) })
  });
  const res = await engine.lookupTrack({ title: 'T', artist: 'A', durationMs: 100000 });
  assert.equal(res.status, 'found');
  assert.equal(res.lines[0].text, 'Hi there');
});

test('only a higher version counts as an update', () => {
  assert.equal(isNewer('3.0.1', '3.0.0'), true);
  assert.equal(isNewer('3.10.0', '3.9.0'), true);
  assert.equal(isNewer('3.0.0', '3.0.0'), false);
  assert.equal(isNewer('3.0.0', '3.1.0'), false);
});

test('the extension tells an app that starts later about a paused song', () => {
  const sockets = [];
  class FakeSocket {
    constructor() {
      this.readyState = 0;
      this.on = {};
      this.sent = [];
      sockets.push(this);
    }
    addEventListener(type, fn) { this.on[type] = fn; }
    send(text) { this.sent.push(JSON.parse(text)); }
    close() {}
    open() { this.readyState = 1; this.on.open(); }
  }
  Object.assign(FakeSocket, { CONNECTING: 0, OPEN: 1 });
  let onMessage;
  const event = { addListener() {} };
  const chrome = {
    runtime: { getURL: () => 'chrome-extension://x/', onMessage: { addListener: (fn) => { onMessage = fn; } } },
    tabs: { onRemoved: event, query() {}, sendMessage: async () => {} }
  };
  const code = fs.readFileSync(path.join(__dirname, '../extension/background.js'), 'utf8');
  vm.runInNewContext(code, { chrome, WebSocket: FakeSocket, setInterval: () => 1, clearInterval() {}, setTimeout() {}, Date, JSON });

  const state = (isPlaying) => ({ v: 1, type: 'PLAYBACK_STATE', payload: { title: 'T', artist: 'A', isPlaying } });
  onMessage(state(false), { tab: { id: 7 } }, () => {});
  sockets[0].open();
  assert.equal(sockets[0].sent.length, 1);
  assert.equal(sockets[0].sent[0].payload.isPlaying, false);
});
