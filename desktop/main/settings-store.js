'use strict';

const fs = require('fs');
const path = require('path');

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const EXT_ID_RE = /^[a-p]{32}$/;
const VALID_HUD_BLOCKS = ['meta', 'lyrics', 'progress'];

const SCHEMA_VERSION = 2;

const DEFAULT_SETTINGS = Object.freeze({
  schemaVersion: SCHEMA_VERSION,
  window: {
    x: null,
    y: null,
    width: 380,
    height: 104,
    displayId: null,
    alwaysOnTop: true,
    clickThrough: false,
    hideWhenPaused: false,
    hideWhenNoLyrics: false,
    launchAtLogin: false,
    dynamicIsland: true,
    notchStyle: 'island',
    hideStyle: 'disc',
    shapePreset: 'capsule',
    targetDisplayMode: 'primary',
    soundTarget: 'system'
  },
  appearance: {
    backgroundOpacity: 0.5,
    fontSize: 16,
    fontFamily: '"SF Pro Display", "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif',
    fontWeight: 600,
    fontItalic: false,
    textAlign: 'left',
    activeColor: '#FFFFFF',
    mutedColor: 'rgba(255, 255, 255, 0.52)',
    glowIntensity: 0.30,
    showPreviousLine: false,
    showNextLine: true,
    borderRadius: 18,
    bevelDepth: 24,
    refractionScale: 0,
    aberration: 0,
    aberrationOpacity: 0.7,
    frostBlur: 6,
    ambientCoverOpacity: 0.9,
    darkGlassTint: true,
    glassTheme: 'obsidian',
    animPreset: 'spring',
    adaptiveAccent: true
  },
  hud: {
    vibePreset: 'pill',
    showMiniArt: true,
    miniArtShape: 'vinyl',
    showMiniMeta: false,
    showMiniProgress: true,
    miniPetEnabled: true,
    hudOrder: ['meta', 'lyrics', 'progress'],
    paddingX: 20,
    paddingY: 10
  },
  lyrics: {
    syncMode: 'word',
    mediaSource: 'auto',
    cacheEnabled: true,
    maxCacheEntries: 500,
    cacheTtlDays: 30,
    negativeCacheTtlHours: 24,
    timingOffsetMs: 0
  },
  system: {
    extensionId: '',
    onboardingDone: false,
    autoUpdateMode: 'silent'
  },
  radio: {
    enabled247: false,
    category: 'english'
  }
});

function clampNumber(val, min, max, fallback) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, val));
}

function clampInt(val, min, max, fallback) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.round(Math.min(max, Math.max(min, val)));
}

function normalizeHudOrder(arr) {
  if (!Array.isArray(arr)) return [...DEFAULT_SETTINGS.hud.hudOrder];
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    if (VALID_HUD_BLOCKS.includes(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  for (const b of VALID_HUD_BLOCKS) {
    if (!seen.has(b)) out.push(b);
  }
  return out;
}

function validateSettings(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const win = input.window && typeof input.window === 'object' ? input.window : {};
  const app = input.appearance && typeof input.appearance === 'object' ? input.appearance : {};
  const hudObj = input.hud && typeof input.hud === 'object' ? input.hud : {};
  const lyrObj = input.lyrics && typeof input.lyrics === 'object' ? input.lyrics : {};
  const sysObj = input.system && typeof input.system === 'object' ? input.system : {};
  const radObj = input.radio && typeof input.radio === 'object' ? input.radio : {};

  const validAlign = app.textAlign === 'left' || app.textAlign === 'center' || app.textAlign === 'right'
    ? app.textAlign
    : DEFAULT_SETTINGS.appearance.textAlign;

  const validSyncMode =
    lyrObj.syncMode === 'word' ||
    lyrObj.syncMode === 'line' ||
    lyrObj.syncMode === 'spotify'
      ? lyrObj.syncMode
      : DEFAULT_SETTINGS.lyrics.syncMode;

  const validMediaSource =
    lyrObj.mediaSource === 'auto' ||
    lyrObj.mediaSource === 'chrome' ||
    lyrObj.mediaSource === 'smtc' ||
    lyrObj.mediaSource === 'radio'
      ? lyrObj.mediaSource
      : DEFAULT_SETTINGS.lyrics.mediaSource;

  const validRadioCategory =
    radObj.category === 'english' ||
    radObj.category === 'hindi' ||
    radObj.category === 'gujarati'
      ? radObj.category
      : DEFAULT_SETTINGS.radio.category;

  const validSoundTarget = win.soundTarget === 'spotify' ? 'spotify' : 'system';
  const validExtId = typeof sysObj.extensionId === 'string' && EXT_ID_RE.test(sysObj.extensionId.trim())
    ? sysObj.extensionId.trim()
    : DEFAULT_SETTINGS.system.extensionId;

  const validActiveColor = typeof app.activeColor === 'string' && HEX_COLOR_RE.test(app.activeColor.trim())
    ? app.activeColor.trim().toUpperCase()
    : DEFAULT_SETTINGS.appearance.activeColor;

  const validMiniShape =
    hudObj.miniArtShape === 'squircle'
      ? 'squircle'
      : hudObj.miniArtShape === 'vinyl'
        ? 'vinyl'
        : DEFAULT_SETTINGS.hud.miniArtShape;
  const validNotchStyle = win.notchStyle === 'flush' ? 'flush' : 'island';
  const validHideStyle = win.hideStyle === 'pill' ? 'pill' : 'disc';
  const validShapePreset =
    win.shapePreset === 'squircle' || win.shapePreset === 'sharp' || win.shapePreset === 'custom'
      ? win.shapePreset
      : 'capsule';
  const validAnimPreset =
    app.animPreset === 'crisp' || app.animPreset === 'cinema' || app.animPreset === 'instant'
      ? app.animPreset
      : 'spring';
  const validTargetDisplayMode = win.targetDisplayMode === 'active' ? 'active' : 'primary';
  const validAutoUpdateMode =
    sysObj.autoUpdateMode === 'prompt' || sysObj.autoUpdateMode === 'manual'
      ? sysObj.autoUpdateMode
      : 'silent';
  const validGlassTheme =
    app.glassTheme === 'obsidian' ||
    app.glassTheme === 'crystal' ||
    app.glassTheme === 'emerald' ||
    app.glassTheme === 'sunset'
      ? app.glassTheme
      : DEFAULT_SETTINGS.appearance.glassTheme;
  const validPreset = typeof hudObj.vibePreset === 'string' && hudObj.vibePreset.length <= 32
    ? hudObj.vibePreset
    : DEFAULT_SETTINGS.hud.vibePreset;

  return {
    schemaVersion: SCHEMA_VERSION,
    window: {
      x: typeof win.x === 'number' && Number.isFinite(win.x) ? Math.round(win.x) : null,
      y: typeof win.y === 'number' && Number.isFinite(win.y) ? Math.round(win.y) : null,
      width: clampInt(win.width, 200, 700, DEFAULT_SETTINGS.window.width),
      height: clampInt(win.height, 55, 260, DEFAULT_SETTINGS.window.height),
      displayId: typeof win.displayId === 'number' && Number.isFinite(win.displayId) ? win.displayId : null,
      alwaysOnTop: typeof win.alwaysOnTop === 'boolean' ? win.alwaysOnTop : DEFAULT_SETTINGS.window.alwaysOnTop,
      clickThrough: typeof win.clickThrough === 'boolean' ? win.clickThrough : DEFAULT_SETTINGS.window.clickThrough,
      hideWhenPaused: typeof win.hideWhenPaused === 'boolean' ? win.hideWhenPaused : DEFAULT_SETTINGS.window.hideWhenPaused,
      hideWhenNoLyrics: typeof win.hideWhenNoLyrics === 'boolean' ? win.hideWhenNoLyrics : DEFAULT_SETTINGS.window.hideWhenNoLyrics,
      launchAtLogin: typeof win.launchAtLogin === 'boolean' ? win.launchAtLogin : DEFAULT_SETTINGS.window.launchAtLogin,
      dynamicIsland: typeof win.dynamicIsland === 'boolean' ? win.dynamicIsland : DEFAULT_SETTINGS.window.dynamicIsland,
      notchStyle: validNotchStyle,
      hideStyle: validHideStyle,
      shapePreset: validShapePreset,
      targetDisplayMode: validTargetDisplayMode,
      soundTarget: validSoundTarget
    },
    appearance: {
      backgroundOpacity: clampNumber(app.backgroundOpacity, 0.0, 0.9, DEFAULT_SETTINGS.appearance.backgroundOpacity),
      fontSize: clampInt(app.fontSize, 11, 32, DEFAULT_SETTINGS.appearance.fontSize),
      fontFamily: typeof app.fontFamily === 'string' && app.fontFamily.length > 0 && app.fontFamily.length <= 160
        ? app.fontFamily
        : DEFAULT_SETTINGS.appearance.fontFamily,
      fontWeight: clampInt(app.fontWeight, 400, 800, DEFAULT_SETTINGS.appearance.fontWeight),
      fontItalic: typeof app.fontItalic === 'boolean' ? app.fontItalic : DEFAULT_SETTINGS.appearance.fontItalic,
      textAlign: validAlign,
      activeColor: validActiveColor,
      mutedColor: DEFAULT_SETTINGS.appearance.mutedColor,
      glowIntensity: clampNumber(app.glowIntensity, 0.0, 1.0, DEFAULT_SETTINGS.appearance.glowIntensity),
      showPreviousLine: typeof app.showPreviousLine === 'boolean' ? app.showPreviousLine : DEFAULT_SETTINGS.appearance.showPreviousLine,
      showNextLine: typeof app.showNextLine === 'boolean' ? app.showNextLine : DEFAULT_SETTINGS.appearance.showNextLine,
      borderRadius: clampInt(app.borderRadius, 8, 60, DEFAULT_SETTINGS.appearance.borderRadius),
      bevelDepth: clampInt(app.bevelDepth, 4, 64, DEFAULT_SETTINGS.appearance.bevelDepth),
      refractionScale: clampInt(app.refractionScale, 0, 80, DEFAULT_SETTINGS.appearance.refractionScale),
      aberration: clampInt(app.aberration, 0, 24, DEFAULT_SETTINGS.appearance.aberration),
      aberrationOpacity: clampNumber(app.aberrationOpacity, 0, 1, DEFAULT_SETTINGS.appearance.aberrationOpacity),
      frostBlur: clampNumber(app.frostBlur, 0, 24, DEFAULT_SETTINGS.appearance.frostBlur),
      ambientCoverOpacity: clampNumber(app.ambientCoverOpacity, 0, 1, DEFAULT_SETTINGS.appearance.ambientCoverOpacity),
      darkGlassTint: typeof app.darkGlassTint === 'boolean' ? app.darkGlassTint : DEFAULT_SETTINGS.appearance.darkGlassTint,
      glassTheme: validGlassTheme,
      animPreset: validAnimPreset,
      adaptiveAccent: typeof app.adaptiveAccent === 'boolean' ? app.adaptiveAccent : DEFAULT_SETTINGS.appearance.adaptiveAccent
    },
    hud: {
      vibePreset: validPreset,
      showMiniArt: typeof hudObj.showMiniArt === 'boolean' ? hudObj.showMiniArt : DEFAULT_SETTINGS.hud.showMiniArt,
      miniArtShape: validMiniShape,
      showMiniMeta: typeof hudObj.showMiniMeta === 'boolean' ? hudObj.showMiniMeta : DEFAULT_SETTINGS.hud.showMiniMeta,
      showMiniProgress: typeof hudObj.showMiniProgress === 'boolean' ? hudObj.showMiniProgress : DEFAULT_SETTINGS.hud.showMiniProgress,
      miniPetEnabled: typeof hudObj.miniPetEnabled === 'boolean' ? hudObj.miniPetEnabled : DEFAULT_SETTINGS.hud.miniPetEnabled,
      hudOrder: normalizeHudOrder(hudObj.hudOrder),
      paddingX: clampInt(hudObj.paddingX, 8, 28, DEFAULT_SETTINGS.hud.paddingX),
      paddingY: clampInt(hudObj.paddingY, 6, 24, DEFAULT_SETTINGS.hud.paddingY)
    },
    lyrics: {
      syncMode: validSyncMode,
      mediaSource: validMediaSource,
      cacheEnabled: typeof lyrObj.cacheEnabled === 'boolean' ? lyrObj.cacheEnabled : DEFAULT_SETTINGS.lyrics.cacheEnabled,
      maxCacheEntries: clampInt(lyrObj.maxCacheEntries, 50, 5000, DEFAULT_SETTINGS.lyrics.maxCacheEntries),
      cacheTtlDays: clampInt(lyrObj.cacheTtlDays, 1, 365, DEFAULT_SETTINGS.lyrics.cacheTtlDays),
      negativeCacheTtlHours: clampInt(lyrObj.negativeCacheTtlHours, 1, 168, DEFAULT_SETTINGS.lyrics.negativeCacheTtlHours),
      timingOffsetMs: clampInt(lyrObj.timingOffsetMs, -5000, 5000, DEFAULT_SETTINGS.lyrics.timingOffsetMs)
    },
    system: {
      extensionId: validExtId,
      onboardingDone: typeof sysObj.onboardingDone === 'boolean' ? sysObj.onboardingDone : DEFAULT_SETTINGS.system.onboardingDone,
      autoUpdateMode: validAutoUpdateMode
    },
    radio: {
      enabled247: typeof radObj.enabled247 === 'boolean' ? radObj.enabled247 : DEFAULT_SETTINGS.radio.enabled247,
      category: validRadioCategory
    }
  };
}

/**
 * Moves people who never tuned the glass onto the v2 artwork look. Values that
 * match neither the old defaults nor the old presets were chosen by hand and stay.
 */
function migrateSettings(raw) {
  if (!raw || typeof raw !== 'object' || raw.schemaVersion >= SCHEMA_VERSION) return raw;
  const app = raw.appearance && typeof raw.appearance === 'object' ? { ...raw.appearance } : {};
  const { backgroundOpacity, aberrationOpacity, ambientCoverOpacity, animPreset } = DEFAULT_SETTINGS.appearance;
  if ([0.2, 0.45, 0.5].includes(app.ambientCoverOpacity) && [0.14, 0.56, 0.58].includes(app.backgroundOpacity)) {
    Object.assign(app, { backgroundOpacity, aberrationOpacity, ambientCoverOpacity });
  }
  if (app.animPreset === 'crisp') app.animPreset = animPreset;
  return { ...raw, appearance: app };
}

class SettingsStore {
  constructor(userDataDir) {
    this.filePath = path.join(userDataDir, 'settings.json');
    this.settings = validateSettings(null);
    this.saveTimer = null;
    this.isFirstRun = false;
  }

  load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const rawText = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(rawText);
        this.settings = validateSettings(migrateSettings(parsed));
        this.isFirstRun = false;
      } else {
        this.isFirstRun = true;
        this.settings = validateSettings(null);
        this.saveSync();
      }
    } catch {
      this.settings = validateSettings(null);
    }
    return this.settings;
  }

  get() {
    return this.settings;
  }

  update(patch, { debounce = false } = {}) {
    const merged = {
      ...this.settings,
      window: { ...this.settings.window, ...(patch.window || {}) },
      appearance: { ...this.settings.appearance, ...(patch.appearance || {}) },
      hud: { ...this.settings.hud, ...(patch.hud || {}) },
      lyrics: { ...this.settings.lyrics, ...(patch.lyrics || {}) },
      system: { ...this.settings.system, ...(patch.system || {}) },
      radio: { ...this.settings.radio, ...(patch.radio || {}) }
    };
    this.settings = validateSettings(merged);
    if (debounce) {
      this.scheduleSave();
    } else {
      this.flush();
    }
    return this.settings;
  }

  scheduleSave() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.saveSync();
    }, 180);
    if (this.saveTimer.unref) this.saveTimer.unref();
  }

  flush() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.saveSync();
  }

  saveSync() {
    const dir = path.dirname(this.filePath);
    const json = JSON.stringify(this.settings, null, 2);
    try {
      fs.mkdirSync(dir, { recursive: true });
      const tmpPath = `${this.filePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmpPath, json, 'utf8');
      try {
        fs.renameSync(tmpPath, this.filePath);
      } catch {
        fs.writeFileSync(this.filePath, json, 'utf8');
        try { fs.unlinkSync(tmpPath); } catch {}
      }
    } catch {}
  }
}

module.exports = {
  DEFAULT_SETTINGS,
  SettingsStore,
  migrateSettings,
  validateSettings
};
