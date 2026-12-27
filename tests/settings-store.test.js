'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  DEFAULT_SETTINGS,
  SettingsStore,
  migrateSettings,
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

test('migrateSettings moves untouched glass to the v2 look and keeps hand-tuned values', () => {
  const v2 = DEFAULT_SETTINGS.appearance;
  const untouched = validateSettings(migrateSettings({
    schemaVersion: 1,
    window: { width: 420 },
    appearance: { backgroundOpacity: 0.14, ambientCoverOpacity: 0.2, aberrationOpacity: 0.18, animPreset: 'crisp', fontSize: 20 }
  }));
  assert.equal(untouched.appearance.ambientCoverOpacity, v2.ambientCoverOpacity);
  assert.equal(untouched.appearance.backgroundOpacity, v2.backgroundOpacity);
  assert.equal(untouched.appearance.animPreset, 'spring');
  assert.equal(untouched.appearance.fontSize, 20);
  assert.equal(untouched.window.width, 420);

  const tuned = validateSettings(migrateSettings({
    schemaVersion: 1,
    appearance: { backgroundOpacity: 0.33, ambientCoverOpacity: 0.2, animPreset: 'cinema' }
  }));
  assert.equal(tuned.appearance.backgroundOpacity, 0.33);
  assert.equal(tuned.appearance.ambientCoverOpacity, 0.2);
  assert.equal(tuned.appearance.animPreset, 'cinema');

  const chosenLater = { schemaVersion: 2, appearance: { animPreset: 'crisp' } };
  assert.equal(migrateSettings(chosenLater), chosenLater);
});
