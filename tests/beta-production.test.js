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
  assert.equal(DEFAULT_SETTINGS.window.hidden, false);
  assert.equal(DEFAULT_SETTINGS.appearance.hideFromCapture, false);
  assert.equal('hideWhenPaused' in DEFAULT_SETTINGS.window, false);
  const css = readUi('styles.css');
  assert.ok(css.includes('.view:not(.is-active) { display: none; }'), 'closed views must not be laid out');
  assert.ok(css.includes('@media (prefers-reduced-motion: reduce)'));
  assert.ok(!/(backdrop-filter|filter): *(url|blur)/.test(css), 'live filters are recomputed on every frame');
});

const allStates = [
  { expanded: true }, { playing: true }, { playing: true, hovered: true }, { hovered: true }, {}
];
const display = { workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
const layoutOf = (settings, state) => geom.getPlacement(settings, state, display).layout;

const place = (window, state) => {
  const { origin, layout: { content } } = geom.getPlacement({ window }, state, display);
  return { x: origin.x + content.x, y: origin.y + content.y, w: content.w, h: content.h };
};

test('the glass always fits inside its window', () => {
  for (const size of ['small', 'medium', 'large']) {
    for (const syncMode of ['word', 'spotify']) {
      for (const state of allStates) {
        const { stage, main, drop, view } = layoutOf({ window: { size }, lyrics: { syncMode } }, state);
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
  const layout = layoutOf({ window: {} }, { playing: true });
  const rects = geom.getWindowShape([layout]);
  const covers = (x, y) => rects.some((r) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height);
  const { main, stage } = layout;
  assert.ok(covers(main.x + main.w / 2, main.y + main.h / 2));
  assert.ok(covers(main.x + 1, main.y + main.h / 2));
  assert.ok(!covers(stage.w / 2, stage.h - 20));
  assert.ok(rects.every((r) => r.x >= 0 && r.y >= 0 && r.x + r.width <= stage.w && r.y + r.height <= stage.h));
});

test('glass attached to the top edge keeps its straight top', () => {
  const layout = layoutOf({ window: { dynamicIsland: true, notchStyle: 'flush' } }, { playing: true });
  const top = geom.getWindowShape([layout]).filter((r) => r.y <= 0 && r.y + r.height > 0);
  assert.ok(top.some((r) => r.x <= layout.main.x && r.x + r.width >= layout.main.x + layout.main.w));
});

test('a window size rounded by Windows is not mistaken for a move', () => {
  const asked = { x: 520, y: 0, width: 496, height: 362 };
  // What a 125% display makes of it
  const real = { ...asked, width: 498, height: 363 };
  assert.equal(geom.needsMove({ ...asked }, asked, real), false);
  assert.equal(geom.needsMove({ ...asked, x: 521 }, asked, real), true);
  assert.equal(geom.needsMove({ ...asked }, asked, { ...real, y: 40 }), true);
  assert.equal(geom.needsMove({ ...asked }, null, real), true);
});

test('the open player and Settings fit side by side where there is room', () => {
  const size = { width: 892, height: 712 };
  // 1920x1080 at 125%
  const laptop = { workArea: { x: 0, y: 0, width: 1536, height: 816 } };
  const at = geom.getSettingsPlace({ window: {} }, size, laptop);
  const { origin, layout } = geom.getPlacement({ window: {} }, { expanded: true, middleX: at.middleX }, laptop);
  const left = origin.x + layout.content.x;
  assert.ok(left >= 0 && left + layout.content.w < at.x + geom.PANEL_MARGIN);
  assert.ok(at.x + size.width <= 1536);
  assert.equal(geom.getSettingsPlace({ window: {} }, size, { workArea: { x: 0, y: 0, width: 1280, height: 720 } }).middleX, null);
});

test('a page that is not music is not shown as a song', () => {
  const { pickActiveMedia } = require('../desktop/main/media-source');
  const page = (artist, sourceApp = 'Chrome') => pickActiveMedia({
    smtcPayload: { active: true, sourceApp, title: 'JioHotstar - Watch TV Shows', artist, isPlaying: true }
  }).origin;
  assert.equal(page(''), 'none');
  assert.equal(page('www.hotstar.com'), 'none');
  assert.equal(page('Arijit Singh'), 'smtc');
  assert.equal(page('', 'Spotify.exe'), 'smtc');
});

test('the player lands where each mode wants it', () => {
  const island = place({ dynamicIsland: true }, { playing: true });
  assert.equal(island.x + island.w / 2, 960);
  assert.equal(place({ dynamicIsland: true, notchStyle: 'flush' }, { playing: true }).y, 0);

  // A free player opened in the bottom corner stays on the screen
  const open = place({ dynamicIsland: false, x: 1900, y: 1030 }, { expanded: true });
  assert.ok(open.x + open.w <= 1920 && open.y + open.h <= 1040);
});

test('opening and closing never moves the window, wherever the player is', () => {
  const homes = [{ dynamicIsland: true }, { hidden: true, hideStyle: 'notch' }];
  for (const x of [0, 700, 1920]) {
    for (const y of [0, 500, 1040]) {
      homes.push({ dynamicIsland: false, x, y }, { hidden: true, hideStyle: 'disc', discX: x, discY: y });
    }
  }
  for (const window of homes) {
    const at = JSON.stringify(window);
    const { origin } = geom.getPlacement({ window }, {}, display);
    for (const state of allStates) {
      const spot = geom.getPlacement({ window }, state, display);
      assert.deepEqual(spot.origin, origin, at);
      const { stage, content, drop } = spot.layout;
      if (drop) assert.ok(origin.y + drop.y + drop.h <= 1040 && origin.x + drop.x + drop.w <= 1920, `drop off the screen: ${at}`);
      assert.ok(content.x >= 0 && content.x + content.w <= stage.w && content.y >= 0 && content.y + content.h <= stage.h, at);
      const shown = place(window, state);
      assert.ok(shown.x >= 0 && shown.x + shown.w <= 1920 && shown.y >= 0 && shown.y + shown.h <= 1040, at);
    }
  }
});

test('the player hides as a notch or a disc, and a disc sticks to a close edge', () => {
  const notch = place({ hidden: true, hideStyle: 'notch' }, { playing: true });
  assert.equal(notch.y, 0);
  assert.equal(notch.x + notch.w / 2, 960);
  // Pointing at a hidden player changes nothing
  for (const hideStyle of ['notch', 'disc']) {
    const window = { hidden: true, hideStyle };
    assert.deepEqual(layoutOf({ window }, { playing: true, hovered: true }), layoutOf({ window }, { playing: true }));
  }

  const disc = layoutOf({ window: { hidden: true, hideStyle: 'disc' } }, { playing: true });
  assert.equal(disc.view, 'disc');
  assert.equal(disc.main.w, disc.main.h);
  const pulled = geom.pullToEdge({ x: 1870, y: 400 }, display);
  assert.equal(place({ hidden: true, hideStyle: 'disc', discX: pulled.x, discY: pulled.y }, {}).x, 1920 - 8 - disc.main.w);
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
