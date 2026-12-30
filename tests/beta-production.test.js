'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { DEFAULT_SETTINGS, validateSettings } = require('../desktop/main/settings-store');
const geom = require('../desktop/main/window-geometry');

const readUi = (rel) => fs.readFileSync(path.join(__dirname, '../desktop/renderer', rel), 'utf8');

test('player and Settings pages hold every id their scripts use', () => {
  for (const [page, script] of [['index.html', 'renderer.js'], ['settings.html', 'settings.js']]) {
    const html = readUi(page);
    for (const m of readUi(script).matchAll(/\$\('([^']+)'\)/g)) {
      assert.ok(html.includes(`id="${m[1]}"`), `${page} missing id="${m[1]}"`);
    }
  }
});

test('every control in Settings changes a real setting to a value it accepts', () => {
  const html = readUi('settings.html');
  const paths = [...html.matchAll(/data-setting="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(paths.length > 15);
  for (const p of paths) {
    const [section, key] = p.split('.');
    assert.ok(key in DEFAULT_SETTINGS[section], `${p} is not a setting`);
  }
  for (const group of html.matchAll(/class="seg-group" data-setting="([^"]+)">([\s\S]*?)<\/div>/g)) {
    const [section, key] = group[1].split('.');
    for (const v of group[2].matchAll(/data-value="([^"]+)"/g)) {
      assert.equal(validateSettings({ [section]: { [key]: v[1] } })[section][key], v[1], `${group[1]} refuses ${v[1]}`);
    }
  }
});

test('a fresh PC starts pinned, on top, with live glass and its page set up for it', () => {
  assert.equal(DEFAULT_SETTINGS.window.dynamicIsland, true);
  assert.equal(DEFAULT_SETTINGS.window.alwaysOnTop, true);
  assert.equal(DEFAULT_SETTINGS.appearance.liveGlass, true);
  assert.equal('hideStyle' in DEFAULT_SETTINGS.window, false);
  assert.equal('hideWhenPaused' in DEFAULT_SETTINGS.window, false);
  const css = readUi('styles.css');
  assert.ok(css.includes('.view:not(.is-active) { display: none; }'), 'closed views must not be laid out');
  assert.ok(css.includes('@media (prefers-reduced-motion: reduce)'));
  assert.ok(!/(backdrop-filter|filter): *(url|blur)/.test(css), 'live filters are recomputed on every frame');
});

const allStates = [
  { expanded: true }, { playing: true }, { playing: true, hovered: true }, { hovered: true }, {}
];

test('the glass always fits inside its window', () => {
  for (const size of ['small', 'medium', 'large']) {
    for (const syncMode of ['word', 'spotify']) {
      for (const state of allStates) {
        const { stage, main, drop, view } = geom.getLayout({ window: { size }, lyrics: { syncMode } }, state);
        assert.ok(view === 'pill' || view === 'card', `unexpected view: ${view}`);
        for (const box of [main, drop].filter(Boolean)) {
          const at = JSON.stringify({ size, syncMode, state, box });
          assert.ok(box.x >= 12 && box.x + box.w + 12 <= stage.w, `too wide: ${at}`);
          assert.ok(box.y >= 0 && box.y + box.h + 12 <= stage.h, `too tall: ${at}`);
        }
      }
    }
  }
});

test('the window shape covers the glass and lets clicks through elsewhere', () => {
  const layout = geom.getLayout({ window: {} }, { playing: true });
  const rects = geom.getWindowShape([layout]);
  const covers = (x, y) => rects.some((r) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height);
  const { main, stage } = layout;
  assert.ok(covers(main.x + main.w / 2, main.y + main.h / 2));
  assert.ok(covers(main.x + 1, main.y + main.h / 2));
  assert.ok(!covers(stage.w / 2, stage.h - 20));
  assert.ok(rects.every((r) => r.x >= 0 && r.y >= 0 && r.x + r.width <= stage.w && r.y + r.height <= stage.h));
});

test('the closed player asks for far less of the screen than the open one', () => {
  const margin = 48;
  const areaOf = (states) => geom.getBackdropArea(states.map((s) => geom.getLayout({}, s)), margin);
  const closed = areaOf([{ playing: true }]);
  const open = areaOf([{ playing: true, expanded: true }]);
  assert.ok(closed.w * closed.h < 0.4 * open.w * open.h, JSON.stringify({ closed, open }));

  // While it opens, the picture has to cover both shapes
  const opening = areaOf([{ playing: true }, { playing: true, expanded: true }]);
  for (const state of [{ playing: true }, { playing: true, expanded: true }]) {
    const { main, drop } = geom.getLayout({}, state);
    for (const box of [main, drop].filter(Boolean)) {
      assert.ok(box.x - margin >= opening.x && box.x + box.w + margin <= opening.x + opening.w);
      assert.ok(box.y - margin >= opening.y && box.y + box.h + margin <= opening.y + opening.h);
    }
  }
});

test('the player lands where each mode wants it', () => {
  const display = { workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
  const place = (window, state) => {
    const settings = { window };
    const origin = geom.getStageOrigin(settings, state, display);
    const { main } = geom.getLayout(settings, state);
    return { x: origin.x + main.x, y: origin.y + main.y, w: main.w, h: main.h };
  };
  const island = place({ dynamicIsland: true }, { playing: true });
  assert.equal(island.x + island.w / 2, 960);
  assert.equal(place({ dynamicIsland: true, notchStyle: 'flush' }, { playing: true }).y, 0);

  // A free player opened in the bottom corner stays on the screen
  const open = place({ dynamicIsland: false, x: 1900, y: 1030 }, { expanded: true });
  assert.ok(open.x + open.w <= 1920 && open.y + open.h <= 1040);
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
