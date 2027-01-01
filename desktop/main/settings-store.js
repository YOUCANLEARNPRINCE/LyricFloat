'use strict';

const fs = require('fs');
const path = require('path');

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const SCHEMA_VERSION = 3;

const DEFAULT_SETTINGS = Object.freeze({
  schemaVersion: SCHEMA_VERSION,
  window: {
    // Middle of the player's top edge while it floats freely; null means the default corner
    x: null,
    y: null,
    size: 'medium',
    alwaysOnTop: true,
    clickThrough: false,
    launchAtLogin: false,
    dynamicIsland: true,
    notchStyle: 'island',
    // Hidden, the player is only a slim notch or a small disc; discX and discY are the disc's top middle
    hidden: false,
    hideStyle: 'notch',
    discX: null,
    discY: null,
    targetDisplayMode: 'primary',
    soundTarget: 'system'
  },
  appearance: {
    glassStyle: 'clear',
    liveGlass: true,
    hideFromCapture: false,
    fontSize: 16,
    textAlign: 'left',
    activeColor: '#FFFFFF',
    showNextLine: true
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
    onboardingDone: false,
    autoUpdateMode: 'silent'
  },
  radio: {
    enabled247: false,
    category: 'english'
  }
});

const CHOICES = {
  window: {
    size: ['small', 'medium', 'large'],
    notchStyle: ['island', 'flush'],
    hideStyle: ['notch', 'disc'],
    targetDisplayMode: ['primary', 'active'],
    soundTarget: ['system', 'spotify']
  },
  appearance: {
    glassStyle: ['clear', 'frosted', 'dark'],
    textAlign: ['left', 'center', 'right']
  },
  lyrics: {
    syncMode: ['word', 'line', 'spotify'],
    mediaSource: ['auto', 'chrome', 'smtc', 'radio']
  },
  system: { autoUpdateMode: ['silent', 'prompt', 'manual'] },
  radio: { category: ['english', 'hindi', 'gujarati'] }
};

const RANGES = {
  appearance: { fontSize: [11, 24] },
  lyrics: {
    maxCacheEntries: [50, 5000],
    cacheTtlDays: [1, 365],
    negativeCacheTtlHours: [1, 168],
    timingOffsetMs: [-5000, 5000]
  }
};

function validateValue(section, key, value) {
  const fallback = DEFAULT_SETTINGS[section][key];
  const choices = CHOICES[section] && CHOICES[section][key];
  if (choices) return choices.includes(value) ? value : fallback;
  const range = RANGES[section] && RANGES[section][key];
  if (range) return Number.isFinite(value) ? Math.round(Math.min(range[1], Math.max(range[0], value))) : fallback;
  if (section === 'window' && ['x', 'y', 'discX', 'discY'].includes(key)) return Number.isFinite(value) ? Math.round(value) : null;
  if (key === 'activeColor') {
    return typeof value === 'string' && HEX_COLOR_RE.test(value.trim()) ? value.trim().toUpperCase() : fallback;
  }
  return typeof value === 'boolean' ? value : fallback;
}

/** Keeps known settings with sensible values and drops everything else. */
function validateSettings(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const out = { schemaVersion: SCHEMA_VERSION };
  for (const [section, defaults] of Object.entries(DEFAULT_SETTINGS)) {
    if (section === 'schemaVersion') continue;
    const given = input[section] && typeof input[section] === 'object' ? input[section] : {};
    out[section] = {};
    for (const key of Object.keys(defaults)) out[section][key] = validateValue(section, key, given[key]);
  }
  return out;
}

/** Version 3 has three sizes instead of width and height, and x and y changed meaning. */
function migrateSettings(raw) {
  if (!raw || typeof raw !== 'object' || raw.schemaVersion >= SCHEMA_VERSION) return raw;
  const win = raw.window && typeof raw.window === 'object' ? { ...raw.window } : {};
  if (Number.isFinite(win.width)) win.size = win.width < 350 ? 'small' : win.width > 420 ? 'large' : 'medium';
  win.x = null;
  win.y = null;
  return { ...raw, window: win };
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
