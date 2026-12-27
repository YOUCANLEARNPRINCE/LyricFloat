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

test('extension manifest version matches desktop package.json and declares valid 16/48/128 icon files', () => {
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
  assert.equal(card.width, 480);
  assert.equal(card.height, 300);
  const clipped = geom.buildOffsetRoundedRectShape(card.x, card.y, card.width, card.height, card.topRadius, card.bottomRadius);
  assert.ok(clipped.every((r) => r.y >= 6 && r.x >= 24 && r.x + r.width <= 504));
});

test('small windows load the shared glass files and every id their scripts use', () => {
  const read = (rel) => fs.readFileSync(path.join(__dirname, '../desktop/renderer', rel), 'utf8');
  for (const name of ['welcome', 'search', 'video']) {
    const html = read(`${name}.html`);
    for (const file of ['glass.css', 'ambient.js', 'glass.js']) assert.ok(html.includes(`"${file}"`), `${name}.html missing ${file}`);
    assert.ok(html.includes('@media (prefers-reduced-motion: reduce)'));
    for (const m of read(`${name}.js`).matchAll(/getElementById\('([^']+)'\)/g)) {
      assert.ok(html.includes(`id="${m[1]}"`), `${name}.html missing id="${m[1]}"`);
    }
  }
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

test('artwork glass is painted once per song and reduced motion is respected', () => {
  const read = (rel) => fs.readFileSync(path.join(__dirname, '../desktop/renderer', rel), 'utf8');
  const css = read('styles.css');
  assert.ok(read('index.html').includes('<canvas id="ambient-art"'));
  assert.ok(!/(backdrop-filter|filter): *(url|blur)/.test(css), 'live filters are recomputed on every frame of a morph');
  assert.ok(css.includes('@media (prefers-reduced-motion: reduce)'));
  assert.ok(read('settings.html').includes('@media (prefers-reduced-motion: reduce)'));
});

test('island morph length in main matches the CSS', () => {
  const css = fs.readFileSync(path.join(__dirname, '../desktop/renderer/styles.css'), 'utf8');
  assert.ok(css.includes(`--morph-ms: ${geom.getMorphMs({ appearance: { animPreset: 'crisp' } })}ms;`));
  for (const preset of ['spring', 'cinema']) {
    const ms = geom.getMorphMs({ appearance: { animPreset: preset } });
    assert.ok(css.includes(`[data-anim-preset="${preset}"] { --morph-ms: ${ms}ms; }`), `${preset} is out of step`);
  }
});

test('fresh-PC portability defaults and anti-overlap CSS guards are enforced', () => {
  assert.equal(DEFAULT_SETTINGS.window.dynamicIsland, true);
  assert.equal(DEFAULT_SETTINGS.window.alwaysOnTop, true);
  assert.equal(DEFAULT_SETTINGS.system.extensionId, '');

  const css = fs.readFileSync(path.join(__dirname, '../desktop/renderer/styles.css'), 'utf8');
  const welcomeHtml = fs.readFileSync(path.join(__dirname, '../desktop/renderer/welcome.html'), 'utf8');
  assert.ok(css.includes('.widget.island-mode:not(.is-expanded) .lyric-next,'), 'collapsed island pill must hide secondary lyric line');
  assert.ok(css.includes('.compact-view:not(.is-active),\n.expanded-view:not(.is-active)') || css.includes('.compact-view:not(.is-active),\r\n.expanded-view:not(.is-active)'), 'inactive view must be display:none to prevent Motion inline opacity bleed-through');
  assert.ok(css.includes('overflow-y: auto') || welcomeHtml.includes('overflow-y: auto'), 'welcome wizard must allow vertical scroll on high-DPI displays');
  assert.ok(css.includes('.exp-controls-row') && css.includes('width: 48px'), 'expanded controls + volume bar must fit within 311px meta column');
});

test('getIslandMetrics guarantees stage always contains pill, hover, and expanded card', () => {
  for (const [width, height] of [[220, 44], [380, 104], [540, 160], [700, 260]]) {
    const m = geom.getIslandMetrics({ window: { width, height, dynamicIsland: true } });
    assert.ok(m.stageW >= m.pillHoverW, `stageW ${m.stageW} < pillHoverW ${m.pillHoverW} for ${width}x${height}`);
    assert.ok(m.stageW >= m.expW, `stageW ${m.stageW} < expW ${m.expW} for ${width}x${height}`);
    assert.ok(m.stageH >= m.expH + 20, `stageH ${m.stageH} < expH+20 ${m.expH + 20} for ${width}x${height}`);
  }
});

test('getStealthBounds docks Mini Song Disc top-left and iPhone Small Notch top-center', () => {
  const disp = { workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
  const disc = geom.getStealthBounds({ window: { hideStyle: 'disc' } }, disp);
  assert.equal(disc.x, 12);
  assert.equal(disc.y, 12);
  assert.equal(disc.width, 54);
  assert.equal(disc.height, 54);
  assert.equal(disc.topRadius, 27);

  const pill = geom.getStealthBounds({ window: { hideStyle: 'pill', notchStyle: 'island' } }, disp);
  assert.equal(pill.width, 136);
  assert.equal(pill.height, 32);
  assert.equal(pill.x, Math.round((1920 - 136) / 2));
  assert.equal(pill.y, 6);
  assert.equal(DEFAULT_SETTINGS.window.hideStyle, 'disc');
});

test('Early Access v2.3 defaults, NSIS bitmaps, and zero-innerHTML renderer guard are enforced', () => {
  assert.equal(DEFAULT_SETTINGS.system.autoUpdateMode, 'silent');
  assert.equal(DEFAULT_SETTINGS.window.targetDisplayMode, 'primary');

  const rendererSrc = fs.readFileSync(path.join(__dirname, '../desktop/renderer/renderer.js'), 'utf8');
  assert.ok(!rendererSrc.includes('.innerHTML'), 'renderer.js must not use innerHTML');

  const sidebarBmp = path.join(__dirname, '../desktop/assets/nsis-sidebar.bmp');
  const headerBmp = path.join(__dirname, '../desktop/assets/nsis-header.bmp');
  assert.ok(fs.existsSync(sidebarBmp), 'nsis-sidebar.bmp must exist');
  assert.ok(fs.existsSync(headerBmp), 'nsis-header.bmp must exist');
});

test('v2.3.1 bundled extension helper, zero-permission manifest, and Firefox gecko ID are configured', () => {
  const extHelper = require('../desktop/main/extension-helper');
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../desktop/package.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../extension/manifest.json'), 'utf8'));

  assert.ok(Array.isArray(manifest.permissions) && !manifest.permissions.includes('nativeMessaging'), 'manifest should not request legacy nativeMessaging permission');
  assert.equal(manifest.browser_specific_settings && manifest.browser_specific_settings.gecko && manifest.browser_specific_settings.gecko.id, 'connector@lyricfloat.app');

  const hasBundledExt = (pkg.build.extraResources || []).some((r) => r.from === '../extension' && r.to === 'extension');
  assert.equal(hasBundledExt, true, 'desktop/package.json must bundle ../extension into resources/extension');

  const resolvedDir = extHelper.getBundledExtensionDir({ isPackaged: false, appDir: path.join(__dirname, '../desktop/main') });
  assert.ok(fs.existsSync(path.join(resolvedDir, 'manifest.json')), 'getBundledExtensionDir must resolve extension/manifest.json in dev');

  const badReg = extHelper.registerEdgeExternalExtension('not-a-valid-id');
  assert.equal(badReg.ok, false);

  const searchHtml = fs.readFileSync(path.join(__dirname, '../desktop/renderer/search.html'), 'utf8');
  const searchJs = fs.readFileSync(path.join(__dirname, '../desktop/renderer/search.js'), 'utf8');
  for (const m of searchJs.matchAll(/getElementById\('([^']+)'\)/g)) {
    assert.ok(searchHtml.includes(`id="${m[1]}"`), `search.html missing id="${m[1]}"`);
  }
  const videoHtml = fs.readFileSync(path.join(__dirname, '../desktop/renderer/video.html'), 'utf8');
  assert.ok(videoHtml.includes('[hidden] { display: none !important; }'), 'video.html must enforce [hidden] display:none');
});
