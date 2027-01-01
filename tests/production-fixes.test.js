'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const { CacheStore } = require('../desktop/main/cache-store');
const { LyricsEngine } = require('../desktop/main/lyrics-engine');
const { parseVideoIds, findVideos } = require('../desktop/main/youtube-search');
const geom = require('../desktop/main/window-geometry');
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

test('the extension finds the music tab again and reports a paused song to an app that starts later', () => {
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
  const commands = [];
  const event = { addListener() {} };
  const chrome = {
    runtime: { getURL: () => 'chrome-extension://x/', onMessage: { addListener: (fn) => { onMessage = fn; } } },
    tabs: {
      onRemoved: event,
      query: (_filter, found) => found([{ id: 3 }, { id: 9, audible: true }]),
      sendMessage: async (id, msg) => { commands.push([id, msg.command]); }
    }
  };
  const code = fs.readFileSync(path.join(__dirname, '../extension/background.js'), 'utf8');
  vm.runInNewContext(code, { chrome, WebSocket: FakeSocket, setInterval: () => 1, clearInterval() {}, setTimeout() {}, Date, JSON });

  // A worker the browser just restarted doesn't know the music tab yet
  const press = { data: JSON.stringify({ v: 1, type: 'MEDIA_COMMAND', command: 'NEXT' }) };
  sockets[0].on.message(press);
  assert.deepEqual(commands, [[9, 'NEXT']]);

  const state = (isPlaying) => ({ v: 1, type: 'PLAYBACK_STATE', payload: { title: 'T', artist: 'A', isPlaying } });
  onMessage(state(false), { tab: { id: 7 } }, () => {});
  sockets[0].open();
  assert.equal(sockets[0].sent.length, 1);
  assert.equal(sockets[0].sent[0].payload.isPlaying, false);
});

test('the video search takes real results, not Shorts or adverts', async () => {
  const html = '{"adSlot":{"videoId":"ADVERT_0001"}}{"reelItemRenderer":{"videoId":"SHORT_00001"}}' +
    '{"videoRenderer":{"videoId":"REAL_000001"}}{"videoRenderer":{"videoId":"REAL_000002"}}{"videoRenderer":{"videoId":"REAL_000001"}}';
  assert.deepEqual(parseVideoIds(html), ['REAL_000001', 'REAL_000002']);
  assert.deepEqual(await findVideos('x', async () => { throw new Error('offline'); }), []);
});

test('the video panel tells YouTube which app it is', () => {
  const main = fs.readFileSync(path.join(__dirname, '../desktop/main/main.js'), 'utf8');
  const { build } = require('../desktop/package.json');
  assert.ok(main.includes(`Referer: 'https://${build.appId}/'`));
});

test('search sits at the bottom middle and stays clear of the player', () => {
  const display = { workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
  const { open, closed } = geom.getSearchLayout();
  for (const { stage, main, drop } of [open, closed]) {
    for (const box of [main, drop].filter(Boolean)) {
      assert.ok(box.x >= 12 && box.y >= 12 && box.x + box.w <= stage.w - 12 && box.y + box.h <= stage.h - 12);
    }
  }
  const glass = (at) => ({ x: at.x + open.main.x, top: at.y + open.drop.y, bottom: at.y + open.main.y + open.main.h });
  const pinned = { x: 740, y: 8, w: 440, h: 326 };
  const free = glass(geom.getSearchOrigin(display, pinned));
  assert.equal(free.x + open.main.w / 2, 960);
  assert.ok(free.bottom <= 1040 && free.bottom > 1000 && free.top > pinned.y + pinned.h);

  const low = { x: 740, y: 700, w: 440, h: 326 };
  assert.ok(glass(geom.getSearchOrigin(display, low)).bottom < low.y);

  const small = { workArea: { x: 0, y: 0, width: 1280, height: 480 } };
  const beside = { x: 0, y: 100, w: 300, h: 326 };
  assert.equal(glass(geom.getSearchOrigin(small, beside)).bottom, 480 - 28);
});
