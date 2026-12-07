'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { discoverExtensionIds } = require('../desktop/main/native-host-setup');
const { DEFAULT_SETTINGS } = require('../desktop/main/settings-store');

test('discoverExtensionIds finds LyricFloat extension IDs in Chrome Preferences', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-ext-test-'));
  try {
    const profDir = path.join(tmpRoot, 'Google', 'Chrome', 'User Data', 'Default');
    fs.mkdirSync(profDir, { recursive: true });
    const fakeId = 'abcdefghijklmnopabcdefghijklmnop';
    const otherId = 'ponmlkjihgfedcbaponmlkjihgfedcba';
    fs.writeFileSync(
      path.join(profDir, 'Preferences'),
      JSON.stringify({
        extensions: {
          settings: {
            [fakeId]: { manifest: { name: 'LyricFloat Spotify Connector' } },
            [otherId]: { manifest: { name: 'Some Other Extension' } }
          }
        }
      }),
      'utf8'
    );
    const ids = discoverExtensionIds(tmpRoot);
    assert.deepEqual(ids, [fakeId]);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('all renderer.js getElementById targets exist in index.html', () => {
  const html = fs.readFileSync(path.join(__dirname, '../desktop/renderer/index.html'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '../desktop/renderer/renderer.js'), 'utf8');
  const missing = [];
  for (const m of js.matchAll(/getElementById\('([^']+)'\)/g)) {
    if (!html.includes(`id="${m[1]}"`)) missing.push(m[1]);
  }
  assert.deepEqual(missing, []);
});

test('V2 Beta settings defaults match approved configuration', () => {
  assert.equal(DEFAULT_SETTINGS.hud.miniArtShape, 'vinyl');
  assert.equal(DEFAULT_SETTINGS.hud.showMiniArt, true);
  assert.equal(DEFAULT_SETTINGS.window.notchStyle, 'island');
  assert.equal(DEFAULT_SETTINGS.appearance.glassTheme, 'obsidian');
});

test('extension manifest declares v2.0.0 and valid 16/48/128 icon files', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../desktop/package.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../extension/manifest.json'), 'utf8'));
  assert.equal(manifest.version, pkg.version);
  for (const sz of ['16', '48', '128']) {
    const rel = manifest.icons && manifest.icons[sz];
    assert.ok(rel, `Missing manifest.icons[${sz}]`);
    const abs = path.join(__dirname, '../extension', rel);
    assert.ok(fs.existsSync(abs) && fs.statSync(abs).size > 0, `Missing icon file: ${rel}`);
  }
});
