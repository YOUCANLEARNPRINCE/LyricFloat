'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  DEFAULT_SETTINGS,
  SettingsStore,
  validateSettings
} = require('../desktop/main/settings-store');

test('validateSettings returns defaults for null/invalid input', () => {
  const s = validateSettings(null);
  assert.deepEqual(s, DEFAULT_SETTINGS);
});

test('validateSettings clamps out-of-range numeric values', () => {
  const s = validateSettings({
    window: { width: 50, height: 999, x: 100.6, y: -20.2 },
    appearance: { backgroundOpacity: 1.5, fontSize: 40 },
    lyrics: { timingOffsetMs: 99999 }
  });

  assert.equal(s.window.width, 200);
  assert.equal(s.window.height, 260);
  assert.equal(s.window.x, 101);
  assert.equal(s.window.y, -20);
  assert.equal(s.appearance.backgroundOpacity, 0.9);
  assert.equal(s.appearance.fontSize, 32);
  assert.equal(s.lyrics.timingOffsetMs, 5000);
});

test('SettingsStore persists and reloads atomically', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lyricfloat-test-'));
  try {
    const store1 = new SettingsStore(tmpDir);
    store1.load();
    store1.update({
      window: { x: 420, y: 180, clickThrough: true },
      appearance: { backgroundOpacity: 0.25, fontSize: 16 }
    });

    const store2 = new SettingsStore(tmpDir);
    const loaded = store2.load();
    assert.equal(loaded.window.x, 420);
    assert.equal(loaded.window.y, 180);
    assert.equal(loaded.window.clickThrough, true);
    assert.equal(loaded.appearance.backgroundOpacity, 0.25);
    assert.equal(loaded.appearance.fontSize, 16);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
