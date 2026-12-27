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

test('validateSettings clamps numbers, refuses unknown choices and drops unknown keys', () => {
  const s = validateSettings({
    window: { size: 'huge', x: 100.6, y: -20.2, shapePreset: 'sharp' },
    appearance: { fontSize: 40, glassStyle: 'dark', activeColor: 'red' },
    lyrics: { timingOffsetMs: 99999 },
    hud: { miniPetEnabled: true }
  });

  assert.equal(s.window.size, 'medium');
  assert.equal(s.window.x, 101);
  assert.equal(s.window.y, -20);
  assert.equal(s.appearance.fontSize, 24);
  assert.equal(s.appearance.glassStyle, 'dark');
  assert.equal(s.appearance.activeColor, '#FFFFFF');
  assert.equal(s.lyrics.timingOffsetMs, 5000);
  assert.equal('hud' in s, false);
  assert.equal('shapePreset' in s.window, false);
});

test('SettingsStore persists and reloads atomically', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lyricfloat-test-'));
  try {
    const store1 = new SettingsStore(tmpDir);
    store1.load();
    store1.update({
      window: { x: 420, y: 180, clickThrough: true },
      appearance: { glassStyle: 'frosted', fontSize: 16 }
    });

    const store2 = new SettingsStore(tmpDir);
    const loaded = store2.load();
    assert.equal(loaded.window.x, 420);
    assert.equal(loaded.window.y, 180);
    assert.equal(loaded.window.clickThrough, true);
    assert.equal(loaded.appearance.glassStyle, 'frosted');
    assert.equal(loaded.appearance.fontSize, 16);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('migrateSettings carries older settings into version 3', () => {
  const s = validateSettings(migrateSettings({
    schemaVersion: 2,
    window: { width: 460, x: 900, y: 40, hideStyle: 'pill' },
    appearance: { fontSize: 20, glassTheme: 'emerald' },
    lyrics: { syncMode: 'line', timingOffsetMs: 200 },
    system: { onboardingDone: true, extensionId: 'a'.repeat(32) }
  }));
  assert.equal(s.window.size, 'large');
  assert.equal(s.window.x, null);
  assert.equal(s.window.hideStyle, 'pill');
  assert.equal(s.appearance.fontSize, 20);
  assert.equal(s.lyrics.syncMode, 'line');
  assert.equal(s.lyrics.timingOffsetMs, 200);
  assert.equal(s.system.onboardingDone, true);

  const current = { schemaVersion: 3, window: { x: 5 } };
  assert.equal(migrateSettings(current), current);
});
