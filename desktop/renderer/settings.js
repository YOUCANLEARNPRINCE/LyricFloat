'use strict';

const { PlaybackClock } = window.LyricSync;
const { paintAmbient } = window.LyricAmbient;

const TAB_TITLES = {
  vibe: 'Presets & Mode',
  glass: 'Surface & Glass',
  hud: 'HUD Layout',
  style: 'Typography',
  lyrics: 'Lyrics Editor',
  behavior: 'System & Health',
  legal: 'About & Legal'
};

const FONT_PRESETS = {
  sans: '"SF Pro Display", "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif',
  rounded: '"Segoe UI Round", "Trebuchet MS", system-ui, sans-serif',
  serif: 'Georgia, Cambria, "Times New Roman", serif',
  mono: '"Cascadia Code", Consolas, monospace'
};

const VIBE_PRESETS = {
  pill: {
    expand: false,
    window: { width: 380, height: 104 },
    appearance: {
      backgroundOpacity: 0.5,
      darkGlassTint: true,
      ambientCoverOpacity: 0.9,
      frostBlur: 14,
      aberrationOpacity: 0.72,
      borderRadius: 45,
      activeColor: '#FFFFFF',
      glowIntensity: 0.30,
      textAlign: 'left',
      fontSize: 16
    },
    hud: { vibePreset: 'pill', showMiniArt: false, showMiniMeta: false, showMiniProgress: true }
  },
  player: {
    expand: true,
    window: { width: 420, height: 112 },
    appearance: {
      backgroundOpacity: 0.5,
      darkGlassTint: true,
      ambientCoverOpacity: 0.9,
      frostBlur: 16,
      aberrationOpacity: 0.75,
      borderRadius: 24,
      activeColor: '#FFFFFF',
      glowIntensity: 0.30,
      textAlign: 'left',
      fontSize: 15
    },
    hud: { vibePreset: 'player', showMiniArt: false, showMiniMeta: false, showMiniProgress: true }
  },
  vinyl: {
    expand: false,
    window: { width: 380, height: 104 },
    appearance: {
      backgroundOpacity: 0.5,
      darkGlassTint: true,
      ambientCoverOpacity: 0.9,
      frostBlur: 14,
      aberrationOpacity: 0.72,
      borderRadius: 45,
      activeColor: '#67E8F9',
      glowIntensity: 0.35,
      textAlign: 'left',
      fontSize: 15
    },
    hud: { vibePreset: 'vinyl', showMiniArt: true, miniArtShape: 'vinyl', showMiniMeta: true, showMiniProgress: true }
  },
  smoked: {
    expand: false,
    window: { width: 380, height: 104 },
    appearance: {
      backgroundOpacity: 0.76,
      darkGlassTint: true,
      ambientCoverOpacity: 0.25,
      frostBlur: 18,
      aberrationOpacity: 0.65,
      borderRadius: 20,
      activeColor: '#FFFFFF',
      glowIntensity: 0.30,
      textAlign: 'left',
      fontSize: 16
    },
    hud: { vibePreset: 'smoked', showMiniArt: false, showMiniMeta: false, showMiniProgress: true }
  },
  lens: {
    expand: false,
    window: { width: 360, height: 96 },
    appearance: {
      backgroundOpacity: 0.32,
      darkGlassTint: true,
      ambientCoverOpacity: 0.12,
      frostBlur: 10,
      aberrationOpacity: 0.45,
      borderRadius: 22,
      activeColor: '#FFFFFF',
      glowIntensity: 0.25,
      textAlign: 'center',
      fontSize: 16
    },
    hud: { vibePreset: 'lens', showMiniArt: false, showMiniMeta: false, showMiniProgress: false }
  }
};

const sliderConfigs = {
  frost: {
    fillId: 'fill-frost', thumbId: 'thumb-frost', valId: 'val-frost',
    get: (s) => s.appearance.frostBlur ?? 14,
    fmt: (v) => `${Math.round(v)} px`,
    patch: (v) => ({ appearance: { frostBlur: Math.round(v) } })
  },
  ambient: {
    fillId: 'fill-ambient', thumbId: 'thumb-ambient', valId: 'val-ambient',
    get: (s) => s.appearance.ambientCoverOpacity ?? 0.45,
    fmt: (v) => `${Math.round(v * 100)}%`,
    patch: (v) => ({ appearance: { ambientCoverOpacity: Number(v.toFixed(2)) } })
  },
  tint: {
    fillId: 'fill-tint', thumbId: 'thumb-tint', valId: 'val-tint',
    get: (s) => s.appearance.backgroundOpacity,
    fmt: (v) => `${Math.round(v * 100)}%`,
    patch: (v) => ({ appearance: { backgroundOpacity: Number(v.toFixed(2)) } })
  },
  rim: {
    fillId: 'fill-rim', thumbId: 'thumb-rim', valId: 'val-rim',
    get: (s) => s.appearance.aberrationOpacity ?? 0.72,
    fmt: (v) => `${Math.round(v * 100)}%`,
    patch: (v) => ({ appearance: { aberrationOpacity: Number(v.toFixed(2)) } })
  },
  radius: {
    fillId: 'fill-radius', thumbId: 'thumb-radius', valId: 'val-radius',
    get: (s) => s.appearance.borderRadius ?? 22,
    fmt: (v) => `${Math.round(v)} px`,
    patch: (v) => ({ appearance: { borderRadius: Math.round(v) } })
  },
  width: {
    fillId: 'fill-width', thumbId: 'thumb-width', valId: 'val-width',
    get: (s) => s.window.width,
    fmt: (v) => `${Math.round(v)} px`,
    patch: (v) => ({ window: { width: Math.round(v) } })
  },
  height: {
    fillId: 'fill-height', thumbId: 'thumb-height', valId: 'val-height',
    get: (s) => s.window.height,
    fmt: (v) => `${Math.round(v)} px`,
    patch: (v) => ({ window: { height: Math.round(v) } })
  },
  padx: {
    fillId: 'fill-padx', thumbId: 'thumb-padx', valId: 'val-padx',
    get: (s) => (s.hud && s.hud.paddingX) ?? 16,
    fmt: (v) => `${Math.round(v)} px`,
    patch: (v) => ({ hud: { paddingX: Math.round(v) } })
  },
  font: {
    fillId: 'fill-font', thumbId: 'thumb-font', valId: 'val-font',
    get: (s) => s.appearance.fontSize,
    fmt: (v) => `${Math.round(v)} px`,
    patch: (v) => ({ appearance: { fontSize: Math.round(v) } })
  },
  weight: {
    fillId: 'fill-weight', thumbId: 'thumb-weight', valId: 'val-weight',
    get: (s) => s.appearance.fontWeight ?? 600,
    fmt: (v) => String(Math.round(v)),
    patch: (v) => ({ appearance: { fontWeight: Math.round(v) } })
  },
  glow: {
    fillId: 'fill-glow', thumbId: 'thumb-glow', valId: 'val-glow',
    get: (s) => s.appearance.glowIntensity ?? 0.30,
    fmt: (v) => `${Math.round(v * 100)}%`,
    patch: (v) => ({ appearance: { glowIntensity: Number(v.toFixed(2)) } })
  },
  offset: {
    fillId: 'fill-offset', thumbId: 'thumb-offset', valId: 'val-offset',
    get: (s) => s.lyrics.timingOffsetMs,
    fmt: (v) => `${v > 0 ? '+' : ''}${Math.round(v)} ms`,
    patch: (v) => ({ lyrics: { timingOffsetMs: Math.round(v) } })
  }
};

const switches = [
  { id: 'sw-island', get: (s) => Boolean(s.window && s.window.dynamicIsland), patch: (on) => ({ window: { dynamicIsland: on } }) },
  { id: 'sw-adaptive-accent', get: (s) => !s.appearance || s.appearance.adaptiveAccent !== false, patch: (on) => ({ appearance: { adaptiveAccent: on } }) },
  { id: 'sw-mini-pet', get: (s) => !s.hud || s.hud.miniPetEnabled !== false, patch: (on) => ({ hud: { miniPetEnabled: on } }) },
  { id: 'sw-dark-tint', get: (s) => s.appearance.darkGlassTint !== false, patch: (on) => ({ appearance: { darkGlassTint: on } }) },
  { id: 'sw-mini-art', get: (s) => s.hud && s.hud.showMiniArt, patch: (on) => ({ hud: { showMiniArt: on } }) },
  {
    id: 'sw-vinyl',
    get: (s) => s.hud && s.hud.showMiniArt && s.hud.miniArtShape === 'vinyl',
    patch: (on) => ({ hud: { showMiniArt: on ? true : Boolean(sCache().hud && sCache().hud.showMiniArt), miniArtShape: on ? 'vinyl' : 'squircle' } })
  },
  { id: 'sw-mini-meta', get: (s) => s.hud && s.hud.showMiniMeta, patch: (on) => ({ hud: { showMiniMeta: on } }) },
  { id: 'sw-mini-bar', get: (s) => !s.hud || s.hud.showMiniProgress !== false, patch: (on) => ({ hud: { showMiniProgress: on } }) },
  { id: 'sw-prev', get: (s) => s.appearance.showPreviousLine, patch: (on) => ({ appearance: { showPreviousLine: on } }) },
  { id: 'sw-next', get: (s) => s.appearance.showNextLine, patch: (on) => ({ appearance: { showNextLine: on } }) },
  { id: 'sw-top', get: (s) => s.window.alwaysOnTop, patch: (on) => ({ window: { alwaysOnTop: on } }) },
  { id: 'sw-click', get: (s) => s.window.clickThrough, patch: (on) => ({ window: { clickThrough: on } }) },
  { id: 'sw-hide-paused', get: (s) => s.window.hideWhenPaused, patch: (on) => ({ window: { hideWhenPaused: on } }) },
  { id: 'sw-startup', get: (s) => s.window.launchAtLogin, patch: (on) => ({ window: { launchAtLogin: on } }) }
];

const editorClock = new PlaybackClock();
let activeDragKey = null;
let clientSeq = 0;
let lastLocalSendMs = 0;
let liveSaveTimer = null;
let loadedEditorTrackKey = '';
let isTypingInEditor = false;
let latestSettingsCache = null;

function sCache() {
  return latestSettingsCache || { window: {}, appearance: {}, hud: {}, lyrics: {}, system: {} };
}

const statusMsgEl = document.getElementById('statusMsg');
const pageTitleEl = document.getElementById('pageTitle');
const btnToggleHudEdit = document.getElementById('btnToggleHudEdit');
const btnToggleExpand = document.getElementById('btnToggleExpand');
const btnToggleHide = document.getElementById('btnToggleHide');
const lrcInputEl = document.getElementById('lrcInput');
const edTitleEl = document.getElementById('ed-track-title');
const edSubEl = document.getElementById('ed-track-sub');
const stampBtnEl = document.getElementById('stampBtn');
const customColorEl = document.getElementById('customColor');
const btnItalicEl = document.getElementById('btnItalic');
const sbArtEl = document.getElementById('sb-art');
const sbArtFallbackEl = document.getElementById('sb-art-fallback');
const studioLightEl = document.getElementById('studio-light');
sbArtEl.addEventListener('load', () => paintAmbient(studioLightEl, sbArtEl));
paintAmbient(studioLightEl, null);
const sbSongEl = document.getElementById('sb-song');
const sbArtistEl = document.getElementById('sb-artist');
const sbSourceEl = document.getElementById('sb-source');
const extIdInputEl = document.getElementById('extIdInput');

function setStatus(text) {
  statusMsgEl.textContent = text;
}

function sendInstantPatch(patch) {
  clientSeq += 1;
  lastLocalSendMs = performance.now();
  const cur = sCache();
  latestSettingsCache = {
    ...cur,
    window: { ...cur.window, ...(patch.window || {}) },
    appearance: { ...cur.appearance, ...(patch.appearance || {}) },
    hud: { ...cur.hud, ...(patch.hud || {}) },
    lyrics: { ...cur.lyrics, ...(patch.lyrics || {}) },
    system: { ...cur.system, ...(patch.system || {}) }
  };
  renderAll(latestSettingsCache, true);
  window.lyricFloatAPI.patchSettingsLive(patch, clientSeq);
}

function selectTab(tabName) {
  const targetPane = document.getElementById(`tab-${tabName}`);
  if (!targetPane) return;
  pageTitleEl.textContent = TAB_TITLES[tabName] || 'LyricFloat Studio';
  document.querySelectorAll('.nav-item').forEach((b) => {
    b.dataset.active = String(b.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-pane').forEach((p) => {
    p.hidden = p !== targetPane;
  });
  syncGlassThumbs();
}

/** Moves each group's glass thumb onto its active button. Hidden groups wait until shown. */
function syncGlassThumbs() {
  for (const group of document.querySelectorAll('.nav, .seg-group')) {
    const active = group.querySelector('.nav-item[data-active="true"], .seg-btn[data-active="true"]:not(#btnItalic)');
    let thumb = group.querySelector('.glass-thumb');
    if (!active || active.offsetWidth === 0) {
      if (thumb && !active) thumb.remove();
      continue;
    }
    const isNew = !thumb;
    if (isNew) {
      thumb = document.createElement('div');
      thumb.className = 'glass-thumb';
      group.prepend(thumb);
    }
    thumb.style.width = `${active.offsetWidth}px`;
    thumb.style.height = `${active.offsetHeight}px`;
    thumb.style.transform = `translate(${active.offsetLeft}px, ${active.offsetTop}px)`;
    if (isNew) requestAnimationFrame(() => thumb.classList.add('is-ready'));
  }
}
new MutationObserver(syncGlassThumbs).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-active'] });

function renderSliderUI(key, val) {
  const cfg = sliderConfigs[key];
  const row = document.querySelector(`[data-slider="${key}"]`);
  if (!cfg || !row) return;
  const min = Number(row.dataset.min);
  const max = Number(row.dataset.max);
  const pct = max > min ? Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100)) : 0;
  document.getElementById(cfg.fillId).style.width = `${pct}%`;
  document.getElementById(cfg.thumbId).style.left = `${pct}%`;
  document.getElementById(cfg.valId).textContent = cfg.fmt(val);
}

function detectFontKey(fontFamily) {
  const f = String(fontFamily || '').toLowerCase();
  if (f.includes('cascadia') || f.includes('monospace')) return 'mono';
  if (f.includes('georgia') || f.includes('serif')) return 'serif';
  if (f.includes('round') || f.includes('trebuchet')) return 'rounded';
  return 'sans';
}

function renderAll(settings, fromOptimistic = false) {
  if (!settings) return;
  if (!fromOptimistic && activeDragKey !== null && performance.now() - lastLocalSendMs < 200) {
    return;
  }
  latestSettingsCache = settings;

  for (const key of Object.keys(sliderConfigs)) {
    if (activeDragKey === key) continue;
    renderSliderUI(key, sliderConfigs[key].get(settings));
  }

  for (const sw of switches) {
    const el = document.getElementById(sw.id);
    if (el) el.dataset.on = String(Boolean(sw.get(settings)));
  }

  const preset = (settings.hud && settings.hud.vibePreset) || 'pill';
  document.querySelectorAll('#vibeGrid .preset-card').forEach((c) => {
    c.dataset.active = String(c.dataset.preset === preset);
  });

  const mode = (settings.lyrics && settings.lyrics.syncMode) || 'word';
  document.querySelectorAll('#vibeSyncGroup .seg-btn').forEach((btn) => {
    btn.dataset.active = String(btn.dataset.mode === mode);
  });

  const mediaSource = (settings.lyrics && settings.lyrics.mediaSource) || 'auto';
  document.querySelectorAll('#mediaSourceGroup .seg-btn').forEach((btn) => {
    btn.dataset.active = String(btn.dataset.media === mediaSource);
  });

  const radioCfg = settings.radio || {};
  const swRadio = document.getElementById('sw-radio-247');
  if (swRadio) swRadio.dataset.on = String(Boolean(radioCfg.enabled247));
  const radioCat = radioCfg.category || 'english';
  document.querySelectorAll('#radioCategoryGroup .seg-btn').forEach((btn) => {
    btn.dataset.active = String(btn.dataset.cat === radioCat);
  });

  const soundTarget = (settings.window && settings.window.soundTarget) || 'system';
  document.querySelectorAll('#soundTargetGroup .seg-btn').forEach((btn) => {
    btn.dataset.active = String(btn.dataset.target === soundTarget);
  });

  const notchStyle = (settings.window && settings.window.notchStyle) || 'island';
  document.querySelectorAll('#notchStyleGroup .seg-btn').forEach((btn) => {
    btn.dataset.active = String(btn.dataset.notchStyle === notchStyle);
  });

  const hideStyle = (settings.window && settings.window.hideStyle) === 'pill' ? 'pill' : 'disc';
  document.querySelectorAll('#hideStyleGroup .seg-btn').forEach((btn) => {
    btn.dataset.active = String(btn.dataset.hideStyle === hideStyle);
  });

  const shapePreset = (settings.window && settings.window.shapePreset) || 'capsule';
  document.querySelectorAll('#shapePresetGroup .seg-btn').forEach((btn) => {
    btn.dataset.active = String(btn.dataset.shapePreset === shapePreset);
  });

  const animPreset = (settings.appearance && settings.appearance.animPreset) || 'spring';
  document.querySelectorAll('#animPresetGroup .seg-btn').forEach((btn) => {
    btn.dataset.active = String(btn.dataset.animPreset === animPreset);
  });

  const displayMode = (settings.window && settings.window.targetDisplayMode) === 'active' ? 'active' : 'primary';
  document.querySelectorAll('#targetDisplayGroup .seg-btn').forEach((btn) => {
    btn.dataset.active = String(btn.dataset.displayMode === displayMode);
  });

  const updateMode = (settings.system && settings.system.autoUpdateMode) || 'silent';
  document.querySelectorAll('#autoUpdateGroup .seg-btn').forEach((btn) => {
    btn.dataset.active = String(btn.dataset.updateMode === updateMode);
  });

  const glassTheme = (settings.appearance && settings.appearance.glassTheme) || 'obsidian';
  document.querySelectorAll('#glassThemeGroup .seg-btn').forEach((btn) => {
    btn.dataset.active = String(btn.dataset.glassTheme === glassTheme);
  });

  const bentoShell = document.getElementById('bento-shell-val');
  const bentoTheme = document.getElementById('bento-theme-val');
  const bentoHide = document.getElementById('bento-hide-val');
  const bentoAccent = document.getElementById('bento-accent-val');
  if (bentoShell) bentoShell.textContent = settings.window && settings.window.dynamicIsland ? (notchStyle === 'flush' ? 'Flush Top' : 'Island') : 'Floating HUD';
  if (bentoTheme) bentoTheme.textContent = glassTheme.charAt(0).toUpperCase() + glassTheme.slice(1);
  if (bentoHide) bentoHide.textContent = hideStyle === 'pill' ? 'iPhone Notch' : 'Song Disc';
  if (bentoAccent) bentoAccent.textContent = settings.appearance.adaptiveAccent !== false ? 'Adaptive' : 'Fixed';

  const previewHideDisc = document.getElementById('preview-hide-disc');
  const previewHidePill = document.getElementById('preview-hide-pill');
  const previewHideCaption = document.getElementById('preview-hide-caption');
  if (previewHideDisc) previewHideDisc.hidden = hideStyle !== 'disc';
  if (previewHidePill) previewHidePill.hidden = hideStyle !== 'pill';
  if (previewHideCaption) previewHideCaption.textContent = hideStyle === 'pill' ? 'Hide: iPhone Notch' : 'Hide: Song Disc';

  const previewArt = document.getElementById('studio-preview-art');
  const previewNext = document.getElementById('studio-preview-next');
  if (previewArt) previewArt.classList.toggle('squircle', settings.hud && settings.hud.miniArtShape === 'squircle');
  if (previewNext) previewNext.hidden = !(settings.appearance && settings.appearance.showNextLine);

  const align = settings.appearance.textAlign || 'left';
  document.querySelectorAll('#alignGroup .seg-btn').forEach((btn) => {
    btn.dataset.active = String(btn.dataset.align === align);
  });

  const fontKey = detectFontKey(settings.appearance.fontFamily);
  document.querySelectorAll('#fontPresetGroup .seg-btn[data-font]').forEach((btn) => {
    btn.dataset.active = String(btn.dataset.font === fontKey);
  });

  btnItalicEl.dataset.active = String(Boolean(settings.appearance.fontItalic));

  const color = (settings.appearance.activeColor || '#FFFFFF').toUpperCase();
  customColorEl.value = color;
  document.querySelectorAll('#colorSwatches .swatch').forEach((sw) => {
    sw.dataset.active = String(sw.dataset.color.toUpperCase() === color);
  });

  if (settings.system && settings.system.extensionId && document.activeElement !== extIdInputEl) {
    extIdInputEl.value = settings.system.extensionId;
  }
}

function renderHealthStatus(h) {
  if (!h) return;
  const dotHost = document.getElementById('dot-host');
  const descHost = document.getElementById('desc-host');
  const badgeHost = document.getElementById('badge-host');
  const dotSmtc = document.getElementById('dot-smtc');
  const descSmtc = document.getElementById('desc-smtc');
  const badgeSmtc = document.getElementById('badge-smtc');

  if (h.nativeHost) {
    dotHost.className = `health-dot ${h.nativeHost.ok ? 'ok' : h.nativeHost.hostExeExists ? 'warn' : 'err'}`;
    if (h.nativeHost.ok) {
      descHost.textContent = h.chromeConnected
        ? 'Connected to Chrome Spotify Web extension'
        : `Registered (${h.nativeHost.registeredOrigin || 'ready'})`;
      badgeHost.textContent = h.chromeConnected ? 'ACTIVE' : 'READY';
    } else if (!h.nativeHost.hostExeExists) {
      descHost.textContent = `Missing binary: ${h.nativeHost.hostExePath}`;
      badgeHost.textContent = 'MISSING';
    } else {
      descHost.textContent = 'Registry or extension ID needs repair — click Register Host';
      badgeHost.textContent = 'REPAIR';
    }
  }

  if (h.winMedia) {
    dotSmtc.className = `health-dot ${h.winMedia.running ? 'ok' : 'err'}`;
    const volPct = Math.round((h.winMedia.audioVolume ?? 1) * 100);
    const muteTag = h.winMedia.audioMuted ? ' (muted)' : '';
    const appTag = h.winMedia.smtcActive && h.winMedia.smtcApp ? ` • Session: ${h.winMedia.smtcApp}` : ' • No active SMTC session';
    descSmtc.textContent = `Master Audio ${volPct}%${muteTag}${appTag}`;
    badgeSmtc.textContent = h.winMedia.running ? 'ONLINE' : 'OFFLINE';
  }
}

function setupSliders() {
  document.querySelectorAll('.hairline-slider').forEach((row) => {
    const key = row.dataset.slider;
    const cfg = sliderConfigs[key];
    if (!cfg) return;

    const min = Number(row.dataset.min);
    const max = Number(row.dataset.max);
    const step = Number(row.dataset.step);

    let pendingVal = null;
    let rafHandle = 0;

    const flushPatch = () => {
      rafHandle = 0;
      if (pendingVal === null) return;
      const val = pendingVal;
      pendingVal = null;
      sendInstantPatch(cfg.patch(val));
    };

    const updateFromPointer = (clientX, immediate = false) => {
      const rect = row.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      const raw = min + ratio * (max - min);
      const snapped = Math.min(max, Math.max(min, Math.round(raw / step) * step));
      renderSliderUI(key, snapped);
      pendingVal = snapped;
      if (immediate) {
        if (rafHandle) {
          cancelAnimationFrame(rafHandle);
          rafHandle = 0;
        }
        flushPatch();
      } else if (!rafHandle) {
        rafHandle = requestAnimationFrame(flushPatch);
      }
    };

    row.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      activeDragKey = key;
      row.classList.add('dragging');
      try { row.setPointerCapture(e.pointerId); } catch {}
      updateFromPointer(e.clientX, true);
    });

    row.addEventListener('pointermove', (e) => {
      if (activeDragKey !== key) return;
      updateFromPointer(e.clientX, false);
    });

    const endDrag = (e) => {
      if (activeDragKey !== key) return;
      activeDragKey = null;
      row.classList.remove('dragging');
      try { row.releasePointerCapture(e.pointerId); } catch {}
      if (rafHandle) {
        cancelAnimationFrame(rafHandle);
        rafHandle = 0;
      }
      flushPatch();
    };

    row.addEventListener('pointerup', endDrag);
    row.addEventListener('pointercancel', endDrag);
  });
}

function formatLrcStamp(ms) {
  const clamped = Math.max(0, Math.round(ms || 0));
  const min = Math.floor(clamped / 60000);
  const sec = Math.floor((clamped % 60000) / 1000);
  const cs = Math.floor((clamped % 1000) / 10);
  return `[${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}]`;
}

function populateLyricsEditor(lyricsData) {
  if (!lyricsData) return;
  if (lyricsData.title) {
    edTitleEl.textContent = `${lyricsData.title} — ${lyricsData.artist || ''}`;
  }
  const tag = lyricsData.customEdited ? 'Custom edited' : (lyricsData.syncType === 'word' ? 'Word-synced' : 'Line-synced');
  edSubEl.textContent = lyricsData.status === 'loading' ? 'Fetching from LRCLIB...' : `${tag} • Instant live apply`;

  if (isTypingInEditor && lyricsData.trackKey === loadedEditorTrackKey) return;
  if (lyricsData.status !== 'loading') {
    loadedEditorTrackKey = lyricsData.trackKey || '';
    lrcInputEl.value = typeof lyricsData.rawLrc === 'string' ? lyricsData.rawLrc : '';
  }
}

async function applyCustomLyricsNow(showNotice = false) {
  const res = await window.lyricFloatAPI.saveCustomLyrics(lrcInputEl.value);
  if (!res || !res.ok) {
    if (showNotice) setStatus((res && res.error) || 'Could not save lyrics.');
    return;
  }
  const modeLabel = res.lineCount > 0 ? `${res.lineCount} synced lines (${res.syncType})` : 'plain text (stamp [MM:SS.xx] to sync)';
  setStatus(`Applied live: ${modeLabel}`);
}

function stampCurrentLine() {
  const stamp = formatLrcStamp(editorClock.getPositionMs(performance.now()));
  const val = lrcInputEl.value;
  const selStart = lrcInputEl.selectionStart || 0;
  const lineStart = val.lastIndexOf('\n', Math.max(0, selStart - 1)) + 1;
  const nextNewline = val.indexOf('\n', selStart);
  const lineEnd = nextNewline === -1 ? val.length : nextNewline;
  const currentLine = val.slice(lineStart, lineEnd);

  const stripped = currentLine.replace(/^\[\d{1,3}:\d{2}(?:\.\d{1,3})?\]\s*/, '');
  const stampedLine = `${stamp} ${stripped}`;
  lrcInputEl.value = val.slice(0, lineStart) + stampedLine + val.slice(lineEnd);

  const nextLinePos = lineStart + stampedLine.length + (nextNewline === -1 ? 0 : 1);
  lrcInputEl.focus();
  lrcInputEl.setSelectionRange(nextLinePos, nextLinePos);
  applyCustomLyricsNow(true);
}

function convertWordTagsToCleanLines() {
  lrcInputEl.value = lrcInputEl.value
    .replace(/<\d{1,3}:\d{2}(?:\.\d{1,3})?>/g, '')
    .replace(/[ \t]{2,}/g, ' ');
  sendInstantPatch({ lyrics: { syncMode: 'line' } });
  applyCustomLyricsNow(true);
  setStatus('Converted word tags to clean Line-by-Line LRC.');
}

function updateSidebarPlayback(p) {
  if (!p) {
    sbSongEl.textContent = 'No Active Track';
    sbArtistEl.textContent = 'Waiting for playback';
    sbSourceEl.textContent = 'Nothing playing';
    sbArtEl.hidden = true;
    sbArtEl.removeAttribute('src');
    sbArtFallbackEl.hidden = false;
    paintAmbient(studioLightEl, null);
    return;
  }
  sbSongEl.textContent = p.title || 'Unknown';
  sbArtistEl.textContent = p.artist || '';
  sbSourceEl.textContent = p.activeOrigin === 'smtc'
    ? p.source || 'Windows media'
    : p.activeOrigin === 'radio'
      ? p.source || '24/7 Radio'
      : 'Spotify Web';
  if (p.artworkUrl) {
    if (sbArtEl.src !== p.artworkUrl) sbArtEl.src = p.artworkUrl;
    sbArtEl.hidden = false;
    sbArtFallbackEl.hidden = true;
  } else {
    sbArtEl.hidden = true;
    sbArtEl.removeAttribute('src');
    sbArtFallbackEl.hidden = false;
    paintAmbient(studioLightEl, null);
  }
}

function bindUIEvents() {
  window.lyricFloatAPI.onSettingsUpdated((s) => renderAll(s, false));
  window.lyricFloatAPI.onSelectSettingsTab(selectTab);
  window.lyricFloatAPI.onHealthUpdated(renderHealthStatus);
  window.lyricFloatAPI.onExpandedChanged((expanded) => {
    btnToggleExpand.dataset.on = String(Boolean(expanded));
    btnToggleExpand.textContent = expanded ? 'Collapse Player' : 'Expand Player';
  });
  window.lyricFloatAPI.onHudEditChanged((active) => {
    btnToggleHudEdit.dataset.on = String(Boolean(active));
  });
  if (window.lyricFloatAPI.onHiddenChanged && btnToggleHide) {
    window.lyricFloatAPI.onHiddenChanged((hidden) => {
      btnToggleHide.dataset.on = String(Boolean(hidden));
      btnToggleHide.textContent = hidden ? 'Restore Notch' : 'Hide Mode';
    });
  }

  window.lyricFloatAPI.onPlaybackState((msg) => {
    if (!msg) return;
    if (msg.type === 'PLAYER_DISCONNECTED') {
      editorClock.reset();
      updateSidebarPlayback(null);
      edTitleEl.textContent = 'No track playing';
      return;
    }
    if (msg.type === 'PLAYBACK_STATE' && msg.payload) {
      const p = msg.payload;
      updateSidebarPlayback(p);
      edTitleEl.textContent = `${p.title} — ${p.artist}`;
      editorClock.sync(p.positionMs, p.isPlaying, p.playbackRate, performance.now());
    }
  });

  window.lyricFloatAPI.onLyricsLoaded(populateLyricsEditor);

  const lyricsTabPane = document.getElementById('tab-lyrics');
  setInterval(() => {
    if (lyricsTabPane && lyricsTabPane.hidden) return;
    stampBtnEl.textContent = `+ ${formatLrcStamp(editorClock.getPositionMs(performance.now()))}`;
  }, 200);

  const renderUpdateState = (u) => {
    if (!u) return;
    const descEl = document.getElementById('desc-update-state');
    const rowEl = document.getElementById('rowInstallUpdate');
    const lblEl = document.getElementById('lblUpdateReady');
    if (descEl && u.message) descEl.textContent = u.message;
    if (rowEl) rowEl.hidden = u.status !== 'downloaded';
    if (lblEl && u.status === 'downloaded') {
      lblEl.textContent = `LyricFloat v${u.latestVersion} Ready`;
    }
  };
  if (window.lyricFloatAPI.onUpdateState) {
    window.lyricFloatAPI.onUpdateState(renderUpdateState);
  }
  if (window.lyricFloatAPI.getUpdateState) {
    window.lyricFloatAPI.getUpdateState().then(renderUpdateState).catch(() => {});
  }
  const btnInstallUpdate = document.getElementById('btnInstallUpdate');
  if (btnInstallUpdate && window.lyricFloatAPI.installDownloadedUpdate) {
    btnInstallUpdate.addEventListener('click', () => {
      window.lyricFloatAPI.installDownloadedUpdate();
    });
  }

  document.getElementById('closeBtn').addEventListener('click', () => {
    window.lyricFloatAPI.closeSettings();
  });
  btnToggleExpand.addEventListener('click', () => window.lyricFloatAPI.toggleExpanded());
  if (btnToggleHide && window.lyricFloatAPI.toggleVisibility) {
    btnToggleHide.addEventListener('click', () => {
      window.lyricFloatAPI.toggleVisibility();
      setStatus('Toggled Hide Mode (double-click disc/notch to restore).');
    });
  }
  btnToggleHudEdit.addEventListener('click', () => {
    window.lyricFloatAPI.toggleHudEdit();
    setStatus('Toggled block reorder mode inside widget.');
  });

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => selectTab(btn.dataset.tab));
  });

  document.querySelectorAll('#vibeGrid .preset-card').forEach((card) => {
    card.addEventListener('click', () => {
      const preset = VIBE_PRESETS[card.dataset.preset];
      if (preset) {
        const { expand, ...patch } = preset;
        sendInstantPatch(patch);
        if (typeof expand === 'boolean') {
          window.lyricFloatAPI.setExpanded(expand);
        }
        setStatus(`Applied preset: ${card.querySelector('.preset-name').textContent.trim()}`);
      }
    });
  });

  document.querySelectorAll('#vibeSyncGroup .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      sendInstantPatch({ lyrics: { syncMode: btn.dataset.mode } });
      setStatus(`Sync mode: ${btn.textContent.trim()}`);
    });
  });

  document.querySelectorAll('#mediaSourceGroup .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      sendInstantPatch({ lyrics: { mediaSource: btn.dataset.media } });
      setStatus(`Media source set to ${btn.textContent.trim()}.`);
    });
  });

  const swRadio247 = document.getElementById('sw-radio-247');
  if (swRadio247) {
    swRadio247.addEventListener('click', () => {
      const next = swRadio247.dataset.on !== 'true';
      swRadio247.dataset.on = String(next);
      window.lyricFloatAPI.toggleRadio247(next);
      setStatus(next ? '24/7 Auto-Radio enabled.' : '24/7 Auto-Radio disabled.');
    });
  }

  document.querySelectorAll('#radioCategoryGroup .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      window.lyricFloatAPI.setRadioCategory(btn.dataset.cat);
      setStatus(`24/7 Radio category: ${btn.textContent.trim()}.`);
    });
  });

  document.querySelectorAll('#soundTargetGroup .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      sendInstantPatch({ window: { soundTarget: btn.dataset.target } });
      setStatus(`Volume slider target: ${btn.textContent.trim()}.`);
    });
  });

  document.querySelectorAll('#notchStyleGroup .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      sendInstantPatch({ window: { dynamicIsland: true, notchStyle: btn.dataset.notchStyle } });
      setStatus(`Notch shell: ${btn.textContent.trim()}.`);
    });
  });

  document.querySelectorAll('#hideStyleGroup .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      sendInstantPatch({ window: { hideStyle: btn.dataset.hideStyle } });
      setStatus(`Hide mode style: ${btn.textContent.trim()}.`);
    });
  });

  document.querySelectorAll('#shapePresetGroup .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      sendInstantPatch({ window: { shapePreset: btn.dataset.shapePreset } });
      setStatus(`Notch shape: ${btn.textContent.trim()}.`);
    });
  });

  document.querySelectorAll('#animPresetGroup .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      sendInstantPatch({ appearance: { animPreset: btn.dataset.animPreset } });
      setStatus(`Animation feel: ${btn.textContent.trim()}.`);
    });
  });

  document.querySelectorAll('#targetDisplayGroup .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      sendInstantPatch({ window: { targetDisplayMode: btn.dataset.displayMode } });
      setStatus(`Notch display target: ${btn.textContent.trim()}.`);
    });
  });

  document.querySelectorAll('#autoUpdateGroup .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      sendInstantPatch({ system: { autoUpdateMode: btn.dataset.updateMode } });
      setStatus(`Auto-update mode: ${btn.textContent.trim()}.`);
    });
  });

  document.querySelectorAll('#glassThemeGroup .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      sendInstantPatch({ appearance: { glassTheme: btn.dataset.glassTheme } });
      setStatus(`Liquid Glass theme: ${btn.textContent.trim()}.`);
    });
  });

  document.querySelectorAll('#fontPresetGroup .seg-btn[data-font]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sendInstantPatch({ appearance: { fontFamily: FONT_PRESETS[btn.dataset.font] || FONT_PRESETS.sans } });
    });
  });

  btnItalicEl.addEventListener('click', () => {
    const next = !(sCache().appearance && sCache().appearance.fontItalic);
    sendInstantPatch({ appearance: { fontItalic: next } });
  });

  document.querySelectorAll('#alignGroup .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      sendInstantPatch({ appearance: { textAlign: btn.dataset.align } });
    });
  });

  document.querySelectorAll('#colorSwatches .swatch').forEach((sw) => {
    sw.addEventListener('click', () => {
      sendInstantPatch({ appearance: { activeColor: sw.dataset.color } });
    });
  });
  customColorEl.addEventListener('input', () => {
    sendInstantPatch({ appearance: { activeColor: customColorEl.value } });
  });

  document.querySelectorAll('.snap-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      sendInstantPatch({ window: { dynamicIsland: false } });
      window.lyricFloatAPI.snapToPreset(btn.dataset.snap);
      setStatus(`Anchored HUD to ${btn.textContent.trim()}.`);
    });
  });

  for (const sw of switches) {
    const el = document.getElementById(sw.id);
    if (!el) continue;
    el.addEventListener('click', () => {
      const next = el.dataset.on !== 'true';
      sendInstantPatch(sw.patch(next));
    });
  }

  const btnOpenLogs = document.getElementById('btnOpenLogs');
  if (btnOpenLogs && window.lyricFloatAPI.openLogsFolder) {
    btnOpenLogs.addEventListener('click', () => {
      window.lyricFloatAPI.openLogsFolder();
      setStatus('Opened diagnostics logs folder.');
    });
  }

  const btnCheckUpdates = document.getElementById('btnCheckUpdates');
  if (btnCheckUpdates && window.lyricFloatAPI.checkForUpdates) {
    btnCheckUpdates.addEventListener('click', async () => {
      btnCheckUpdates.textContent = 'Checking...';
      const res = await window.lyricFloatAPI.checkForUpdates();
      if (res && res.updateAvailable) {
        btnCheckUpdates.textContent = `Update v${res.latestVersion}`;
        setStatus(`New version v${res.latestVersion} available on GitHub Releases.`);
      } else {
        btnCheckUpdates.textContent = `v${(res && res.currentVersion) || '2.0.0'} Latest`;
        setStatus('LyricFloat is up to date.');
      }
    });
  }

  const extHelperDescEl = document.getElementById('desc-ext-helper');
  document.querySelectorAll('.ext-helper-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!window.lyricFloatAPI || !window.lyricFloatAPI.openExtensionHelper) return;
      const browser = btn.dataset.browser || 'auto';
      const res = await window.lyricFloatAPI.openExtensionHelper(browser);
      if (res && res.ok) {
        if (extHelperDescEl) {
          extHelperDescEl.textContent = `Opened ${res.extensionsUrl} & extension folder (path copied). Drag folder in with Developer mode ON.`;
        }
        setStatus(`Opened ${res.extensionsUrl} & bundled extension folder.`);
      } else {
        setStatus((res && res.error) || 'Bundled extension folder not found.');
      }
    });
  });

  const discoverExtBtn = document.getElementById('discoverExtBtn');
  if (discoverExtBtn && window.lyricFloatAPI.discoverExtensionIds) {
    discoverExtBtn.addEventListener('click', async () => {
      const res = await window.lyricFloatAPI.discoverExtensionIds();
      if (res && Array.isArray(res.ids) && res.ids.length > 0) {
        extIdInputEl.value = res.ids[0];
        if (res.health) renderHealthStatus(res.health);
        setStatus(`Auto-detected extension ID: ${res.ids[0]}`);
      } else {
        setStatus('Could not auto-detect Chrome/Edge ID. Paste from chrome://extensions.');
      }
    });
  }

  document.getElementById('repairHostBtn').addEventListener('click', async () => {
    const extId = extIdInputEl.value.trim();
    const res = await window.lyricFloatAPI.repairNativeHost(extId);
    if (res && res.health) renderHealthStatus(res.health);
    setStatus(res && res.ok ? 'Chrome & Edge native host repaired cleanly.' : (res && res.error) || 'Repair failed.');
  });

  lrcInputEl.addEventListener('focus', () => { isTypingInEditor = true; });
  lrcInputEl.addEventListener('blur', () => { isTypingInEditor = false; });
  lrcInputEl.addEventListener('input', () => {
    isTypingInEditor = true;
    if (liveSaveTimer) clearTimeout(liveSaveTimer);
    liveSaveTimer = setTimeout(() => applyCustomLyricsNow(false), 180);
  });

  stampBtnEl.addEventListener('click', stampCurrentLine);
  document.getElementById('convertToLineBtn').addEventListener('click', convertWordTagsToCleanLines);
  document.getElementById('saveLyricsBtn').addEventListener('click', () => applyCustomLyricsNow(true));

  document.getElementById('refetchLyricsBtn').addEventListener('click', async () => {
    isTypingInEditor = false;
    loadedEditorTrackKey = '';
    setStatus('Re-fetching original lyrics from LRCLIB...');
    const res = await window.lyricFloatAPI.refetchLyrics();
    setStatus(res && res.ok ? 'Restored original LRCLIB lyrics.' : (res && res.error) || 'Could not re-fetch.');
  });

  document.getElementById('resetPosBtn').addEventListener('click', () => {
    window.lyricFloatAPI.setExpanded(false);
    const { expand, ...pillPatch } = VIBE_PRESETS.pill;
    sendInstantPatch({
      ...pillPatch,
      window: { width: 380, height: 104, clickThrough: false, hideWhenPaused: false, dynamicIsland: true, alwaysOnTop: true, soundTarget: 'system' },
      lyrics: { syncMode: 'word', mediaSource: 'auto', timingOffsetMs: 0 }
    });
    window.lyricFloatAPI.resetPosition();
    setStatus('Reset defaults & screen position.');
  });

  document.getElementById('clearCacheBtn').addEventListener('click', async () => {
    await window.lyricFloatAPI.clearCache();
    setStatus('Lyrics cache cleared.');
  });
}

async function init() {
  setupSliders();
  bindUIEvents();

  try {
    const initial = await window.lyricFloatAPI.getSettings();
    renderAll(initial, true);
  } catch {}

  try {
    const health = await window.lyricFloatAPI.getHealthStatus();
    renderHealthStatus(health);
  } catch {}

  try {
    const cur = await window.lyricFloatAPI.getCurrentLyricsState();
    if (cur) {
      btnToggleExpand.dataset.on = String(Boolean(cur.expanded));
      btnToggleExpand.textContent = cur.expanded ? 'Collapse Player' : 'Expand Player';
      btnToggleHudEdit.dataset.on = String(Boolean(cur.hudEdit));
      if (btnToggleHide) {
        btnToggleHide.dataset.on = String(Boolean(cur.hidden));
        btnToggleHide.textContent = cur.hidden ? 'Restore Notch' : 'Hide Mode';
      }
      if (cur.playback) {
        updateSidebarPlayback(cur.playback);
        edTitleEl.textContent = `${cur.playback.title} — ${cur.playback.artist}`;
        editorClock.sync(cur.playback.positionMs, cur.playback.isPlaying, cur.playback.playbackRate, performance.now());
      }
      if (cur.lyrics) {
        populateLyricsEditor(cur.lyrics);
      }
    }
  } catch {}
}

init();
