'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { coalesceWordLinesToPhrases } = require('./lrc-parser');

function normalizePart(str) {
  return String(str || '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

function buildCacheKey(artist, title, durationSec) {
  const raw = `${normalizePart(artist)}|${normalizePart(title)}|${Math.round(Number(durationSec) || 0)}`;
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 24);
}

class CacheStore {
  /**
   * @param {string} userDataDir
   * @param {{ maxEntries?: number, cacheTtlDays?: number, negativeCacheTtlHours?: number }} [opts]
   */
  constructor(userDataDir, opts = {}) {
    this.cacheDir = path.join(userDataDir, 'cache');
    this.tracksDir = path.join(this.cacheDir, 'tracks');
    this.indexPath = path.join(this.cacheDir, 'index.json');
    this.maxEntries = opts.maxEntries || 500;
    this.cacheTtlMs = (opts.cacheTtlDays || 30) * 24 * 60 * 60 * 1000;
    this.negativeTtlMs = (opts.negativeCacheTtlHours || 24) * 60 * 60 * 1000;
    this.index = { schemaVersion: 1, entries: {} };
    this.loaded = false;
  }

  ensureLoaded() {
    if (this.loaded) return;
    this.loaded = true;
    try {
      if (fs.existsSync(this.indexPath)) {
        const parsed = JSON.parse(fs.readFileSync(this.indexPath, 'utf8'));
        if (parsed && typeof parsed.entries === 'object') {
          this.index = { schemaVersion: 1, entries: parsed.entries };
        }
      }
    } catch {
      this.index = { schemaVersion: 1, entries: {} };
    }
  }

  /** A full or locked disk must not stop lyrics from showing, so a failed save is only skipped. */
  saveIndex() {
    try {
      this.writeIndex();
    } catch {}
  }

  writeIndex() {
    fs.mkdirSync(this.tracksDir, { recursive: true });
    const json = JSON.stringify(this.index, null, 2);
    const tmpPath = `${this.indexPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, json, 'utf8');
    try {
      fs.renameSync(tmpPath, this.indexPath);
    } catch {
      fs.writeFileSync(this.indexPath, json, 'utf8');
      try { fs.unlinkSync(tmpPath); } catch {}
    }
  }

  deleteTrack(artist, title, durationSec) {
    this.ensureLoaded();
    const key = buildCacheKey(artist, title, durationSec);
    if (this.index.entries[key]) {
      this.deleteKey(key);
      this.saveIndex();
    }
  }

  get(artist, title, durationSec) {
    this.ensureLoaded();
    const key = buildCacheKey(artist, title, durationSec);
    const entry = this.index.entries[key];
    if (!entry) return null;

    const ageMs = Date.now() - new Date(entry.cachedAt).getTime();
    const ttl = entry.status === 'not_found' ? this.negativeTtlMs : this.cacheTtlMs;
    if (!this.isEdited(key) && (!Number.isFinite(ageMs) || ageMs > ttl)) {
      this.deleteKey(key);
      this.saveIndex();
      return null;
    }

    entry.lastAccessedAt = new Date().toISOString();

    if (entry.status === 'not_found') {
      this.saveIndex();
      return { status: 'not_found', cacheKey: key };
    }

    const trackPath = path.join(this.tracksDir, `${key}.json`);
    try {
      const trackData = JSON.parse(fs.readFileSync(trackPath, 'utf8'));
      if (Array.isArray(trackData.lines) && trackData.lines.length > 0 && !trackData.customEdited) {
        const grouped = coalesceWordLinesToPhrases(trackData.lines);
        if (grouped !== trackData.lines) {
          trackData.lines = grouped;
          trackData.syncType = grouped.some((l) => Array.isArray(l.words) && l.words.length > 0) ? 'word' : trackData.syncType;
        }
      }
      this.saveIndex();
      return { status: 'found', ...trackData };
    } catch {
      this.deleteKey(key);
      this.saveIndex();
      return null;
    }
  }

  set(artist, title, durationSec, data) {
    this.ensureLoaded();
    const key = buildCacheKey(artist, title, durationSec);
    const nowIso = new Date().toISOString();

    fs.mkdirSync(this.tracksDir, { recursive: true });

    if (data.status === 'not_found') {
      this.index.entries[key] = {
        title,
        artist,
        durationSec: Math.round(Number(durationSec) || 0),
        status: 'not_found',
        cachedAt: nowIso,
        lastAccessedAt: nowIso
      };
    } else {
      const trackPath = path.join(this.tracksDir, `${key}.json`);
      const tmpTrack = `${trackPath}.tmp`;
      const payload = {
        cacheKey: key,
        lrclibId: data.lrclibId || null,
        customEdited: Boolean(data.customEdited),
        instrumental: Boolean(data.instrumental),
        syncType: data.syncType || 'line',
        lines: Array.isArray(data.lines) ? data.lines : [],
        plainLyrics: data.plainLyrics || null,
        rawLrc: typeof data.rawLrc === 'string' ? data.rawLrc : null
      };
      fs.writeFileSync(tmpTrack, JSON.stringify(payload), 'utf8');
      try {
        fs.renameSync(tmpTrack, trackPath);
      } catch {
        fs.writeFileSync(trackPath, JSON.stringify(payload), 'utf8');
        try { fs.unlinkSync(tmpTrack); } catch {}
      }

      this.index.entries[key] = {
        title,
        artist,
        durationSec: Math.round(Number(durationSec) || 0),
        status: 'found',
        syncType: payload.syncType,
        lrclibId: payload.lrclibId,
        customEdited: payload.customEdited,
        cachedAt: nowIso,
        lastAccessedAt: nowIso
      };
    }

    this.evictIfNeeded();
    this.saveIndex();
    return key;
  }

  /** Lyrics the person edited are their work: only restoring the original removes them. */
  isEdited(key) {
    const entry = this.index.entries[key];
    if (!entry || entry.status !== 'found') return false;
    if (typeof entry.customEdited !== 'boolean') {
      // Saved by 3.0.0 or older, where only the track's own file says so
      try {
        const track = JSON.parse(fs.readFileSync(path.join(this.tracksDir, `${key}.json`), 'utf8'));
        entry.customEdited = Boolean(track.customEdited);
      } catch {
        entry.customEdited = false;
      }
    }
    return entry.customEdited;
  }

  deleteKey(key) {
    delete this.index.entries[key];
    const trackPath = path.join(this.tracksDir, `${key}.json`);
    try {
      if (fs.existsSync(trackPath)) fs.unlinkSync(trackPath);
    } catch {
      // Ignore unlink errors
    }
  }

  evictIfNeeded() {
    const keys = Object.keys(this.index.entries);
    if (keys.length <= this.maxEntries) return;

    keys.sort((a, b) => {
      const tA = new Date(this.index.entries[a].lastAccessedAt || 0).getTime();
      const tB = new Date(this.index.entries[b].lastAccessedAt || 0).getTime();
      return tA - tB;
    });

    let removeCount = keys.length - this.maxEntries;
    for (const key of keys) {
      if (removeCount <= 0) break;
      if (this.isEdited(key)) continue;
      this.deleteKey(key);
      removeCount--;
    }
  }

  clear() {
    this.ensureLoaded();
    for (const key of Object.keys(this.index.entries)) {
      if (!this.isEdited(key)) this.deleteKey(key);
    }
    this.saveIndex();
  }
}

module.exports = {
  buildCacheKey,
  CacheStore
};
