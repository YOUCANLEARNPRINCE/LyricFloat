(() => {
  'use strict';

  const ORIGIN = window.location.origin;
  const SOURCE_TAG = 'lyricfloat-main';

  function getSiteKind() {
    const host = window.location.hostname || '';
    if (host.includes('spotify.com')) return 'spotify';
    if (host.includes('music.youtube.com')) return 'ytmusic';
    if (host.includes('youtube.com')) return 'youtube';
    if (host.includes('soundcloud.com')) return 'soundcloud';
    if (host.includes('music.apple.com')) return 'apple';
    return 'web';
  }

  function findActiveMediaElement() {
    let fallback = null;
    for (const el of trackedMediaElements) {
      if (!el || !el.isConnected) {
        trackedMediaElements.delete(el);
      }
    }
    const all = new Set(trackedMediaElements);
    try {
      for (const el of document.querySelectorAll('video, audio')) {
        all.add(el);
      }
    } catch {}
    for (const el of all) {
      if (!el) continue;
      if (!el.paused && Number.isFinite(el.duration) && el.duration > 0) return el;
      if (!fallback && Number.isFinite(el.duration) && el.duration > 0) fallback = el;
    }
    return fallback;
  }

  const mediaHandlers = Object.create(null);
  const trackedMediaElements = new Set();

  let lastPositionState = null; // { durationSec, positionSec, playbackRate, capturedAt }
  let lastTrackKey = '';
  let lastArtworkUrl = '';
  let lastIsPlaying = null;
  let lastVolumeKey = '';
  let lastEmittedPosMs = 0;
  let lastEmittedAt = 0;

  // Players announce their own changes, so these are reported at once without polling
  const MEDIA_EVENTS = ['play', 'pause', 'seeked', 'ratechange', 'volumechange', 'loadedmetadata'];
  const watchedMediaElements = new WeakSet();
  function watchMediaElement(el) {
    if (watchedMediaElements.has(el)) return;
    watchedMediaElements.add(el);
    for (const type of MEDIA_EVENTS) el.addEventListener(type, scheduleSnapshot);
  }

  // Hook HTMLMediaElement.prototype.play early at document_start to track active <audio>/<video>
  try {
    const origPlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function wrappedPlay(...args) {
      trackedMediaElements.add(this);
      watchMediaElement(this);
      return origPlay.apply(this, args);
    };
  } catch {}

  // Hook navigator.mediaSession at document_start to capture Spotify's exact seekto/transport handlers
  function hookMediaSession() {
    if (!('mediaSession' in navigator) || !navigator.mediaSession) return;
    const ms = navigator.mediaSession;

    if (typeof ms.setActionHandler === 'function') {
      const origSetAction = ms.setActionHandler.bind(ms);
      ms.setActionHandler = function wrappedSetActionHandler(action, handler) {
        if (typeof action === 'string') {
          if (typeof handler === 'function') mediaHandlers[action] = handler;
          else delete mediaHandlers[action];
        }
        return origSetAction(action, handler);
      };
    }

    // The site names the new song here, so the player hears about it at once
    const metadata = Object.getOwnPropertyDescriptor(MediaSession.prototype, 'metadata');
    if (metadata && metadata.set && metadata.get) {
      Object.defineProperty(ms, 'metadata', {
        configurable: true,
        enumerable: true,
        get: () => metadata.get.call(ms),
        set(value) {
          const before = ms.metadata;
          metadata.set.call(ms, value);
          // The last song's position says nothing about a new one
          const isNewSong = before && value && (before.title !== value.title || before.artist !== value.artist);
          if (isNewSong && lastPositionState && performance.now() - lastPositionState.capturedAt > 1000) lastPositionState = null;
          scheduleSnapshot();
        }
      });
    }

    if (typeof ms.setPositionState === 'function') {
      const origSetPos = ms.setPositionState.bind(ms);
      ms.setPositionState = function wrappedSetPositionState(state) {
        try {
          if (state && typeof state === 'object') {
            lastPositionState = {
              durationSec: typeof state.duration === 'number' && Number.isFinite(state.duration) ? state.duration : 0,
              positionSec: typeof state.position === 'number' && Number.isFinite(state.position) ? state.position : 0,
              playbackRate:
                typeof state.playbackRate === 'number' && Number.isFinite(state.playbackRate) && state.playbackRate > 0
                  ? state.playbackRate
                  : 1.0,
              capturedAt: performance.now()
            };
            emitSnapshot(true);
          }
        } catch {}
        return origSetPos(state);
      };
    }
  }

  hookMediaSession();

  function parseTimeStrToMs(str) {
    if (!str || typeof str !== 'string') return null;
    const parts = str.trim().split(':').map((n) => Number(n));
    if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
    if (parts.length === 2) return (parts[0] * 60 + parts[1]) * 1000;
    if (parts.length === 3) return (parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000;
    return null;
  }

  function pickBestArtwork(meta) {
    if (meta && Array.isArray(meta.artwork) && meta.artwork.length > 0) {
      let bestUrl = '';
      let bestArea = -1;
      for (const item of meta.artwork) {
        if (!item || typeof item.src !== 'string' || !item.src.startsWith('https://')) continue;
        let area = 0;
        if (typeof item.sizes === 'string') {
          const m = /(\d+)x(\d+)/i.exec(item.sizes);
          if (m) area = Number(m[1]) * Number(m[2]);
        }
        if (area >= bestArea) {
          bestArea = area;
          bestUrl = item.src;
        }
      }
      if (bestUrl) return bestUrl;
    }

    // Fallback: Spotify Now Playing cover art DOM image
    const domImg =
      document.querySelector('[data-testid="cover-art-image"]') ||
      document.querySelector('[data-testid="now-playing-widget"] img');
    if (domImg && typeof domImg.src === 'string' && domImg.src.startsWith('https://')) {
      return domImg.src;
    }
    return '';
  }

  function readDomFallback() {
    const site = getSiteKind();
    if (!document.body) {
      return { title: '', artist: '', positionMs: null, durationMs: null, isPlaying: null, volume: 1.0, muted: false, shuffle: false, repeat: 'off' };
    }
    if (site === 'youtube' || site === 'ytmusic') {
      const mediaEl = findActiveMediaElement();
      const titleEl = site === 'ytmusic'
        ? document.querySelector('ytmusic-player-bar .title')
        : (document.querySelector('ytd-watch-metadata h1 yt-formatted-string') || document.querySelector('h1.ytd-video-primary-info-renderer'));
      const artistEl = site === 'ytmusic'
        ? document.querySelector('ytmusic-player-bar .byline a') || document.querySelector('ytmusic-player-bar .byline')
        : document.querySelector('ytd-watch-metadata #channel-name a');
      const title = titleEl ? titleEl.textContent.trim() : '';
      let artist = artistEl ? artistEl.textContent.trim() : (site === 'youtube' ? 'YouTube' : '');
      if (site === 'ytmusic' && artist.includes('•')) {
        artist = artist.split('•')[0].trim();
      }
      const durationMs = mediaEl && Number.isFinite(mediaEl.duration) && mediaEl.duration > 0 ? Math.round(mediaEl.duration * 1000) : null;
      const positionMs = mediaEl && Number.isFinite(mediaEl.currentTime) ? Math.round(mediaEl.currentTime * 1000) : null;
      const isPlaying = mediaEl ? !mediaEl.paused : null;
      const volume = mediaEl && typeof mediaEl.volume === 'number' ? mediaEl.volume : 1.0;
      const muted = mediaEl ? Boolean(mediaEl.muted || volume === 0) : false;
      return { title, artist, positionMs, durationMs, isPlaying, volume, muted, shuffle: false, repeat: 'off' };
    }
    if (site !== 'spotify') {
      const mediaEl = findActiveMediaElement();
      const durationMs = mediaEl && Number.isFinite(mediaEl.duration) && mediaEl.duration > 0 ? Math.round(mediaEl.duration * 1000) : null;
      const positionMs = mediaEl && Number.isFinite(mediaEl.currentTime) ? Math.round(mediaEl.currentTime * 1000) : null;
      const isPlaying = mediaEl ? !mediaEl.paused : null;
      const volume = mediaEl && typeof mediaEl.volume === 'number' ? mediaEl.volume : 1.0;
      const muted = mediaEl ? Boolean(mediaEl.muted || volume === 0) : false;
      return { title: '', artist: '', positionMs, durationMs, isPlaying, volume, muted, shuffle: false, repeat: 'off' };
    }
    const titleEl =
      document.querySelector('[data-testid="context-item-info-title"] a') ||
      document.querySelector('[data-testid="context-item-info-title"]');
    const artistContainer =
      document.querySelector('[data-testid="context-item-info-subtitles"]') ||
      document.querySelector('[data-testid="context-item-info-artist"]');
    const posEl = document.querySelector('[data-testid="playback-position"]');
    const durEl = document.querySelector('[data-testid="playback-duration"]');
    const playBtn = document.querySelector('[data-testid="control-button-playpause"]');
    const shuffleBtn = document.querySelector('[data-testid="control-button-shuffle"]');
    const repeatBtn = document.querySelector('[data-testid="control-button-repeat"]');
    const muteBtn = document.querySelector('[data-testid="volume-bar-toggle-mute-button"]');
    const volRange = document.querySelector('[data-testid="volume-bar"] input[type="range"]');

    const title = titleEl ? titleEl.textContent.trim() : '';
    let artist = '';
    if (artistContainer) {
      const links = artistContainer.querySelectorAll('a');
      if (links.length > 0) {
        artist = Array.from(links).map((a) => a.textContent.trim()).filter(Boolean).join(', ');
      } else {
        artist = artistContainer.textContent.trim();
      }
    }

    const positionMs = posEl ? parseTimeStrToMs(posEl.textContent) : null;
    const durationMs = durEl ? parseTimeStrToMs(durEl.textContent) : null;

    let isPlaying = null;
    if (playBtn) {
      const label = (playBtn.getAttribute('aria-label') || '').toLowerCase();
      if (label.includes('pause')) isPlaying = true;
      else if (label.includes('play')) isPlaying = false;
    }
    if (isPlaying === null) {
      const mediaEl = findActiveMediaElement();
      if (mediaEl) isPlaying = !mediaEl.paused;
    }

    let volume = 1.0;
    if (volRange && volRange.value !== '') {
      const parsedVol = Number(volRange.value);
      const maxVol = Number(volRange.max) || 1;
      if (Number.isFinite(parsedVol) && maxVol > 0) {
        volume = Math.max(0, Math.min(1, parsedVol / maxVol));
      }
    }

    let muted = volume === 0;
    if (muteBtn) {
      const muteLabel = (muteBtn.getAttribute('aria-label') || '').toLowerCase();
      if (muteLabel.includes('unmute')) muted = true;
      else if (muteLabel.includes('mute')) muted = false;
    }

    const shuffle = shuffleBtn ? shuffleBtn.getAttribute('aria-checked') === 'true' : false;
    let repeat = 'off';
    if (repeatBtn) {
      const rc = repeatBtn.getAttribute('aria-checked');
      if (rc === 'mixed') repeat = 'track';
      else if (rc === 'true') repeat = 'context';
    }

    return { title, artist, positionMs, durationMs, isPlaying, volume, muted, shuffle, repeat };
  }

  function getSnapshot() {
    const ms = 'mediaSession' in navigator ? navigator.mediaSession : null;
    const meta = ms && ms.metadata ? ms.metadata : null;
    const dom = readDomFallback();

    const title = (meta && meta.title ? meta.title.trim() : '') || dom.title;
    const artist = (meta && meta.artist ? meta.artist.trim() : '') || dom.artist;
    const album = meta && meta.album ? meta.album.trim() : '';
    const artworkUrl = pickBestArtwork(meta);

    if (!title || !artist) return null;

    let isPlaying = false;
    if (dom.isPlaying !== null) isPlaying = dom.isPlaying;
    else if (ms && ms.playbackState === 'playing') isPlaying = true;
    else if (ms && ms.playbackState === 'paused') isPlaying = false;

    let source = 'mediaSession';
    let durationMs = dom.durationMs !== null ? dom.durationMs : 0;
    let positionMs = dom.positionMs !== null ? dom.positionMs : 0;
    let playbackRate = 1.0;

    if (lastPositionState && lastPositionState.durationSec > 0) {
      durationMs = Math.round(lastPositionState.durationSec * 1000);
      playbackRate = lastPositionState.playbackRate;
      if (isPlaying) {
        const elapsedSec = ((performance.now() - lastPositionState.capturedAt) / 1000) * playbackRate;
        const calcMs = Math.round(Math.min(durationMs, (lastPositionState.positionSec + elapsedSec) * 1000));
        // Use sub-second MediaSession math unless DOM shows a >1.5s divergence
        positionMs = dom.positionMs !== null && Math.abs(dom.positionMs - calcMs) > 1500 ? dom.positionMs : calcMs;
      } else {
        positionMs = dom.positionMs !== null ? dom.positionMs : Math.round(lastPositionState.positionSec * 1000);
      }
    } else if (dom.positionMs !== null || dom.durationMs !== null) {
      source = 'dom';
    }

    const site = getSiteKind();
    const trackKey = `${artist}|${title}|${Math.round(durationMs / 1000)}`;
    return {
      trackKey,
      payload: {
        trackId: `${site}:${trackKey}`,
        title,
        artist,
        album,
        artworkUrl,
        durationMs,
        positionMs,
        isPlaying,
        playbackRate,
        volume: dom.volume,
        muted: dom.muted,
        shuffle: dom.shuffle,
        repeat: dom.repeat,
        url: window.location.href.startsWith('https://') ? window.location.href.slice(0, 500) : '',
        source
      }
    };
  }

  function emitSnapshot(force = false) {
    const snap = getSnapshot();
    if (!snap) return;

    const now = Date.now();
    const trackChanged = snap.trackKey !== lastTrackKey;
    const artChanged = snap.payload.artworkUrl && snap.payload.artworkUrl !== lastArtworkUrl;
    const playChanged = snap.payload.isPlaying !== lastIsPlaying;
    const volKey = `${Math.round(snap.payload.volume * 100)}|${snap.payload.muted}|${snap.payload.shuffle}|${snap.payload.repeat}`;
    const volChanged = volKey !== lastVolumeKey;
    const expectedPosMs = lastIsPlaying ? lastEmittedPosMs + (now - lastEmittedAt) : lastEmittedPosMs;
    const seeked = Math.abs(snap.payload.positionMs - expectedPosMs) > 500;

    if (!force && !trackChanged && !artChanged && !playChanged && !volChanged && !seeked) {
      if (!snap.payload.isPlaying) return;
      if (now - lastEmittedAt < 900) return;
    }

    lastTrackKey = snap.trackKey;
    if (snap.payload.artworkUrl) lastArtworkUrl = snap.payload.artworkUrl;
    lastIsPlaying = snap.payload.isPlaying;
    lastVolumeKey = volKey;
    lastEmittedPosMs = snap.payload.positionMs;
    lastEmittedAt = now;

    window.postMessage(
      {
        source: SOURCE_TAG,
        message: {
          v: 1,
          type: 'PLAYBACK_STATE',
          sentAt: now,
          payload: snap.payload
        }
      },
      ORIGIN
    );
  }

  function seekSpotifyByRatio(ratio) {
    const clamped = Math.max(0, Math.min(1, Number(ratio) || 0));
    const snap = getSnapshot();
    const durationSec = snap && snap.payload.durationMs > 0 ? snap.payload.durationMs / 1000 : 0;
    const targetSec = durationSec * clamped;

    // 1. Prefer Spotify's registered MediaSession seekto handler
    if (typeof mediaHandlers.seekto === 'function' && durationSec > 0) {
      try {
        mediaHandlers.seekto({ action: 'seekto', seekTime: targetSec, fastSeek: false });
        if (lastPositionState) {
          lastPositionState.positionSec = targetSec;
          lastPositionState.capturedAt = performance.now();
        }
        setTimeout(() => emitSnapshot(true), 120);
        setTimeout(() => emitSnapshot(true), 380);
        return;
      } catch {}
    }

    // 2. Fallback: Click directly on Spotify's playback-progressbar DOM track
    const bar =
      document.querySelector('[data-testid="playback-progressbar"]') ||
      document.querySelector('[data-testid="progress-bar"]');
    if (bar) {
      const rect = bar.getBoundingClientRect();
      if (rect.width > 10) {
        const clientX = rect.left + rect.width * clamped;
        const clientY = rect.top + rect.height / 2;
        const opts = { bubbles: true, cancelable: true, view: window, clientX, clientY, button: 0, buttons: 1 };
        bar.dispatchEvent(new PointerEvent('pointerdown', opts));
        bar.dispatchEvent(new MouseEvent('mousedown', opts));
        bar.dispatchEvent(new PointerEvent('pointerup', { ...opts, buttons: 0 }));
        bar.dispatchEvent(new MouseEvent('mouseup', { ...opts, buttons: 0 }));
        bar.dispatchEvent(new MouseEvent('click', { ...opts, buttons: 0 }));
        setTimeout(() => emitSnapshot(true), 100);
        return;
      }
    }

    // 3. Fallback: Active HTMLMediaElement
    for (const el of trackedMediaElements) {
      if (el && Number.isFinite(el.duration) && el.duration > 0) {
        try {
          el.currentTime = el.duration * clamped;
          setTimeout(() => emitSnapshot(true), 80);
          return;
        } catch {}
      }
    }
  }

  function setSpotifyVolumeRatio(ratio) {
    const clamped = Math.max(0, Math.min(1, Number(ratio) || 0));

    // 1. Update Spotify's React volume range input directly via native setter
    const volRange = document.querySelector('[data-testid="volume-bar"] input[type="range"]');
    if (volRange) {
      try {
        const maxVal = Number(volRange.max) || 1;
        const nextVal = String(clamped * maxVal);
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(volRange, nextVal);
        volRange.dispatchEvent(new Event('input', { bubbles: true }));
        volRange.dispatchEvent(new Event('change', { bubbles: true }));
      } catch {}
    }

    // 2. Also click on Spotify's volume-bar progress element if present
    const volBar = document.querySelector('[data-testid="volume-bar"] [data-testid="progress-bar"]');
    if (volBar) {
      const rect = volBar.getBoundingClientRect();
      if (rect.width > 10) {
        const clientX = rect.left + rect.width * clamped;
        const clientY = rect.top + rect.height / 2;
        const opts = { bubbles: true, cancelable: true, view: window, clientX, clientY, button: 0, buttons: 1 };
        volBar.dispatchEvent(new MouseEvent('mousedown', opts));
        volBar.dispatchEvent(new MouseEvent('mouseup', { ...opts, buttons: 0 }));
        volBar.dispatchEvent(new MouseEvent('click', { ...opts, buttons: 0 }));
      }
    }

    // 3. Fallback: HTMLMediaElement volume
    for (const el of trackedMediaElements) {
      if (el) {
        try {
          el.volume = clamped;
          el.muted = clamped === 0;
        } catch {}
      }
    }

    setTimeout(() => emitSnapshot(true), 80);
  }

  function executeCommand(data) {
    const cmd = data.command;
    if (cmd === 'SEEK_RATIO') {
      seekSpotifyByRatio(data.value);
      return;
    }
    if (cmd === 'SET_VOLUME') {
      setSpotifyVolumeRatio(data.value);
      return;
    }

    const selectorMap = {
      TOGGLE_PLAY: '[data-testid="control-button-playpause"]',
      NEXT: '[data-testid="control-button-skip-forward"]',
      PREV: '[data-testid="control-button-skip-back"]',
      SHUFFLE: '[data-testid="control-button-shuffle"]',
      REPEAT: '[data-testid="control-button-repeat"]',
      TOGGLE_MUTE: '[data-testid="volume-bar-toggle-mute-button"]'
    };
    const sel = selectorMap[cmd];
    if (sel) {
      const btn = document.querySelector(sel);
      if (btn) {
        btn.click();
        if (cmd === 'TOGGLE_PLAY' && typeof lastIsPlaying === 'boolean') {
          lastIsPlaying = !lastIsPlaying;
        }
        setTimeout(() => emitSnapshot(true), 140);
        setTimeout(() => emitSnapshot(true), 380);
        return;
      }
    }

    // Fallback to captured MediaSession action handlers & HTMLMediaElement
    const mediaEl = findActiveMediaElement();
    if (cmd === 'TOGGLE_PLAY') {
      const snap = getSnapshot();
      const fn = snap && snap.payload.isPlaying ? mediaHandlers.pause : mediaHandlers.play;
      if (typeof fn === 'function') {
        fn();
      } else if (mediaEl) {
        if (mediaEl.paused) mediaEl.play().catch(() => {});
        else mediaEl.pause();
      }
      setTimeout(() => emitSnapshot(true), 120);
      setTimeout(() => emitSnapshot(true), 380);
    } else if (cmd === 'NEXT') {
      if (typeof mediaHandlers.nexttrack === 'function') {
        mediaHandlers.nexttrack();
      } else if (getSiteKind() === 'youtube' || getSiteKind() === 'ytmusic') {
        const nextBtn = document.querySelector('.ytp-next-button, ytmusic-player-bar .next-button');
        if (nextBtn) nextBtn.click();
      }
    } else if (cmd === 'PREV') {
      if (typeof mediaHandlers.previoustrack === 'function') {
        mediaHandlers.previoustrack();
      } else if (getSiteKind() === 'youtube' || getSiteKind() === 'ytmusic') {
        const prevBtn = document.querySelector('.ytp-prev-button, ytmusic-player-bar .previous-button');
        if (prevBtn) prevBtn.click();
      }
    } else if (cmd === 'TOGGLE_MUTE' && mediaEl) {
      mediaEl.muted = !mediaEl.muted;
      setTimeout(() => emitSnapshot(true), 80);
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== ORIGIN) return;
    if (!event.data || event.data.source !== 'lyricfloat-command') return;
    executeCommand(event.data);
  });

  let snapshotTimer = null;
  function scheduleSnapshot() {
    if (snapshotTimer) return;
    snapshotTimer = setTimeout(() => {
      snapshotTimer = null;
      emitSnapshot(false);
    }, 180);
  }

  function attachDomObserver() {
    if (!document.body) {
      window.addEventListener('DOMContentLoaded', attachDomObserver, { once: true });
      return;
    }
    const observer = new MutationObserver(scheduleSnapshot);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }
  attachDomObserver();

  // Keeps the desktop clock honest between changes; it interpolates in the meantime
  setInterval(() => {
    emitSnapshot(false);
  }, 1000);

  window.addEventListener('pagehide', () => {
    window.postMessage(
      {
        source: SOURCE_TAG,
        message: {
          v: 1,
          type: 'PLAYER_DISCONNECTED',
          sentAt: Date.now(),
          payload: { reason: 'pagehide' }
        }
      },
      ORIGIN
    );
  });
})();
