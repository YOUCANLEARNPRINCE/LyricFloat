'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { discoverExtensionIds } = require('../desktop/main/native-host-setup');
const { DEFAULT_SETTINGS } = require('../desktop/main/settings-store');
const geom = require('../desktop/main/window-geometry');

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

test('window-geometry buildRoundedRectShape, getEffectiveRadii, and isFixedIslandStage behave as expected', () => {
  const rect = geom.buildRoundedRectShape(100, 40, 0, 0);
  assert.deepEqual(rect, [{ x: 0, y: 0, width: 100, height: 40 }]);

  const pill = geom.buildRoundedRectShape(200, 40, 20, 20);
  assert.ok(pill.length > 1);
  assert.ok(pill[0].x > 0 && pill[0].width < 200);

  const flushRadii = geom.getEffectiveRadii(42, { window: { dynamicIsland: true, notchStyle: 'flush' }, lyrics: { syncMode: 'lyrics' } }, false);
  assert.equal(flushRadii.topRadius, 0);
  assert.equal(flushRadii.bottomRadius, 20);

  const islandRadii = geom.getEffectiveRadii(42, { window: { dynamicIsland: true, notchStyle: 'island' }, lyrics: { syncMode: 'lyrics' } }, false);
  assert.equal(islandRadii.topRadius, 21);
  assert.equal(islandRadii.bottomRadius, 21);

  assert.equal(geom.isFixedIslandStage({ window: { dynamicIsland: true }, lyrics: { syncMode: 'lyrics' } }, false), true);
  assert.equal(geom.isFixedIslandStage({ window: { dynamicIsland: true }, lyrics: { syncMode: 'lyrics' } }, true), false);
  assert.equal(geom.isFixedIslandStage({ window: { dynamicIsland: true }, lyrics: { syncMode: 'spotify' } }, false), false);

  const card = geom.getIslandCardBounds({ window: { notchStyle: 'island' } }, { isExpandedMode: true });
  assert.equal(card.x, 24);
  assert.equal(card.y, 6);
  assert.equal(card.width, 452);
  assert.equal(card.height, 214);
  const clipped = geom.buildOffsetRoundedRectShape(card.x, card.y, card.width, card.height, card.topRadius, card.bottomRadius);
  assert.ok(clipped.every((r) => r.y >= 6 && r.x >= 24 && r.x + r.width <= 476));
});

test('all welcome.js getElementById targets exist in welcome.html', () => {
  const html = fs.readFileSync(path.join(__dirname, '../desktop/renderer/welcome.html'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '../desktop/renderer/welcome.js'), 'utf8');
  const missing = [];
  for (const m of js.matchAll(/getElementById\('([^']+)'\)/g)) {
    if (!html.includes(`id="${m[1]}"`)) missing.push(m[1]);
  }
  assert.deepEqual(missing, []);
});

test('Hybrid Glass SVG refraction filter and prefers-reduced-motion support are present', () => {
  const html = fs.readFileSync(path.join(__dirname, '../desktop/renderer/index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '../desktop/renderer/styles.css'), 'utf8');
  assert.ok(html.includes('id="lf-refract"'));
  assert.ok(html.includes('id="mini-liquid-lens"'));
  assert.ok(html.includes('<feImage') && html.includes('<feDisplacementMap'));
  assert.ok(css.includes('@media (prefers-reduced-motion: reduce)'));
});

test('shared tokens.css is identical across desktop and extension, and Motion bundle exists', () => {
  const desktopTokens = fs.readFileSync(path.join(__dirname, '../desktop/renderer/tokens.css'), 'utf8');
  const extTokens = fs.readFileSync(path.join(__dirname, '../extension/tokens.css'), 'utf8');
  assert.equal(desktopTokens, extTokens);
  const motionBundle = path.join(__dirname, '../desktop/renderer/vendor/motion.min.js');
  assert.ok(fs.existsSync(motionBundle) && fs.statSync(motionBundle).size > 1024);
});
