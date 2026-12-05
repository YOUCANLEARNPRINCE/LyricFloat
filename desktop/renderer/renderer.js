'use strict';

const { findActiveIndex, PlaybackClock } = window.LyricSync;

const widgetEl = document.getElementById('widget');
const ambientArtEl = document.getElementById('ambient-art');

const unlockBadgeEl = document.getElementById('unlock-badge');
const compactViewEl = document.getElementById('compact-view');
const expandedViewEl = document.getElementById('expanded-view');

// Mini / Custom HUD elements
const miniArtWrapEl = document.getElementById('mini-art-wrap');
const miniArtEl = document.getElementById('mini-art');
const miniArtFallbackEl = document.getElementById('mini-art-fallback');
const hudStackEl = document.getElementById('hud-stack');
const hudBlockMetaEl = document.getElementById('hud-block-meta');
const hudBlockLyricsEl = document.getElementById('hud-block-lyrics');
const hudBlockProgressEl = document.getElementById('hud-block-progress');
const miniSpotifyFeedEl = document.getElementById('mini-spotify-feed');
const miniTitleEl = document.getElementById('mini-title');
const miniArtistEl = document.getElementById('mini-artist');
const miniProgressFillEl = document.getElementById('mini-progress-fill');

const prevLineEl = document.getElementById('line-prev');
const currentLineEl = document.getElementById('line-current');
const nextLineEl = document.getElementById('line-next');

// Hover & HUD Builder toolbar buttons
const btnSyncMode = document.getElementById('btn-sync-mode');
const btnHudEdit = document.getElementById('btn-hud-edit');
const btnStudio = document.getElementById('btn-studio');
const btnExpand = document.getElementById('btn-expand');
const resizeGripEl = document.getElementById('resize-grip');

const hudToolbarEl = document.getElementById('hud-toolbar');
const hudToggleArtBtn = document.getElementById('hud-toggle-art');
const hudToggleVinylBtn = document.getElementById('hud-toggle-vinyl');
const hudToggleMetaBtn = document.getElementById('hud-toggle-meta');
const hudToggleBarBtn = document.getElementById('hud-toggle-bar');
const hudDoneBtn = document.getElementById('hud-done');

// Expanded Full Player elements
const expArtCardEl = document.getElementById('exp-art-card');
const expArtEl = document.getElementById('exp-art');
const expArtFallbackEl = document.getElementById('exp-art-fallback');
const expTitleEl = document.getElementById('exp-title');
const eqBarsEl = document.getElementById('eq-bars');
const expArtistEl = document.getElementById('exp-artist');
const expPosEl = document.getElementById('exp-pos');
const expDurEl = document.getElementById('exp-dur');
const expSliderEl = document.getElementById('exp-slider');
const expBarFillEl = document.getElementById('exp-bar-fill');
const expBarThumbEl = document.getElementById('exp-bar-thumb');
const expLyricsBoxEl = document.getElementById('exp-lyrics-box');
const expLyricEl = document.getElementById('exp-lyric');
const expLyricNextEl = document.getElementById('exp-lyric-next');
const expSpotifyFeedEl = document.getElementById('exp-spotify-feed');

const btnShuffle = document.getElementById('btn-shuffle');
const btnPrev = document.getElementById('btn-prev');
const btnPlay = document.getElementById('btn-play');
const iconPlayEl = document.getElementById('icon-play');
const iconPauseEl = document.getElementById('icon-pause');
const btnNext = document.getElementById('btn-next');
const btnRepeat = document.getElementById('btn-repeat');

const btnMute = document.getElementById('btn-mute');
const iconVolOnEl = document.getElementById('icon-vol-on');
const iconVolMuteEl = document.getElementById('icon-vol-mute');
const volSliderEl = document.getElementById('vol-slider');
const volBarFillEl = document.getElementById('vol-bar-fill');
const volBarThumbEl = document.getElementById('vol-bar-thumb');
const hoverActionsEl = document.getElementById('hover-actions');
const expControlsEl = document.getElementById('exp-controls');

const islandToastEl = document.getElementById('island-toast');
const islandToastIconEl = document.getElementById('island-toast-icon');
const islandToastLabelEl = document.getElementById('island-toast-label');
const islandToastBarEl = document.getElementById('island-toast-bar');
const islandToastFillEl = document.getElementById('island-toast-fill');
const islandToastValEl = document.getElementById('island-toast-val');

let islandToastTimer = null;
let lastNotchTrackKey = '';
let lastNotchVolBucket = -1;

function showIslandToast({ iconSvg = '', label = '', progressRatio = null, valueText = '', durationMs = 1700 }) {
  if (!widgetEl.classList.contains('island-mode') || isExpanded) return;
  if (islandToastTimer) clearTimeout(islandToastTimer);

  islandToastIconEl.innerHTML = iconSvg || '<svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor"><path d="M9 18V5l12-2v13"/></svg>';
  islandToastLabelEl.textContent = label;
  if (typeof progressRatio === 'number') {
    islandToastBarEl.hidden = false;
    islandToastFillEl.style.width = `${Math.max(0, Math.min(100, Math.round(progressRatio * 100)))}%`;
  } else {
    islandToastBarEl.hidden = true;
  }
  islandToastValEl.textContent = valueText || '';
  islandToastEl.hidden = false;
  widgetEl.classList.add('has-toast');

  islandToastTimer = setTimeout(() => {
    islandToastTimer = null;
    widgetEl.classList.remove('has-toast');
    islandToastEl.hidden = true;
  }, durationMs);
}

let isScrubbingVol = false;
let currentVolumeRatio = 1.0;
let currentMuted = false;
let lastManualVolSetAt = 0;

function applyVolumeUI(ratio, muted) {
  const safeRatio = Math.max(0, Math.min(1, typeof ratio === 'number' && Number.isFinite(ratio) ? ratio : 1));
  const isZero = Boolean(muted) || safeRatio === 0;
  currentVolumeRatio = safeRatio;
  currentMuted = Boolean(muted);
  const displayPct = isZero ? '0.0%' : `${(safeRatio * 100).toFixed(1)}%`;
  volBarFillEl.style.width = displayPct;
  volBarThumbEl.style.left = displayPct;
  iconVolOnEl.hidden = isZero;
  iconVolMuteEl.hidden = !isZero;
}

const clock = new PlaybackClock();
let currentLyrics = null;
let currentTrackMeta = { title: 'LyricFloat', artist: 'Spotify Web', artworkUrl: '', durationMs: 0, activeOrigin: 'none' };
let currentSettings = null;
let syncMode = 'word'; // 'word' | 'line' | 'spotify'
let showPrevLine = false;
let showNextLine = true;
let rafId = null;
let isExpanded = false;
let isHudEdit = false;
let isClickThrough = false;
let isScrubbingSeek = false;

let lastRenderedTrackKey = '';
let lastRenderedLineIdx = -99;
let lastRenderedWordIdx = -99;
let compactWordSpans = [];
let expandedWordSpans = [];
let activeWordTimings = null;

// Spotify scrolling feed caches
let builtSpotifyTrackKey = '';
let miniSpotifyEls = [];
let expSpotifyEls = [];

const smartWordCache = new WeakMap();

function formatMs(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function spawnButtonRipple(btn, clientX, clientY) {
  const rect = btn.getBoundingClientRect();
  const size = Math.max(rect.width, rect.height);
  const ripple = document.createElement('span');
  ripple.className = 'click-ripple';
  ripple.style.width = `${size}px`;
  ripple.style.height = `${size}px`;
  ripple.style.left = `${clientX - rect.left - size / 2}px`;
  ripple.style.top = `${clientY - rect.top - size / 2}px`;
  btn.appendChild(ripple);
  setTimeout(() => ripple.remove(), 480);
}

function getEffectiveWords(line) {
  if (syncMode !== 'word') return null;
  if (Array.isArray(line.words) && line.words.length > 0) return line.words;

  if (smartWordCache.has(line)) return smartWordCache.get(line);

  const tokens = String(line.text || '').trim().split(/\s+/).filter(Boolean);
  if (tokens.length <= 1) return null;

  const start = line.startTimeMs;
  const rawSpan = Math.max(600, (line.endTimeMs || start + 3000) - start);
  const naturalMax = Math.max(1200, tokens.length * 460);
  const vocalSpan = Math.min(rawSpan * 0.92, naturalMax);

  const totalWeight = tokens.reduce((acc, t) => acc + Math.max(2, t.length), 0);
  let cursor = start;
  const built = tokens.map((t, idx) => {
    const dur = (Math.max(2, t.length) / totalWeight) * vocalSpan;
    const wStart = Math.round(cursor);
    cursor += dur;
    const wEnd = idx === tokens.length - 1 ? Math.round(start + vocalSpan) : Math.round(cursor);
    return { startTimeMs: wStart, endTimeMs: Math.max(wStart + 80, wEnd), text: t };
  });

  smartWordCache.set(line, built);
  return built;
}

function triggerLineAnimation() {
  currentLineEl.classList.remove('line-animate');
  void currentLineEl.offsetWidth;
  currentLineEl.classList.add('line-animate');
}

function buildLineDom(container, line, words) {
  container.textContent = '';
  const spans = [];
  if (words && words.length > 0) {
    for (const w of words) {
      const span = document.createElement('span');
      span.className = 'word-token word-upcoming';
      span.textContent = w.text;
      container.appendChild(span);
      spans.push(span);
    }
  } else {
    const span = document.createElement('span');
    span.className = 'word-token word-line-active';
    span.textContent = line.text;
    container.appendChild(span);
  }
  return spans;
}

function updateWordClassesInPlace(spans, words, posMs) {
  if (!words || spans.length !== words.length) return -1;
  const wordIdx = findActiveIndex(words, posMs);
  if (wordIdx === lastRenderedWordIdx) return wordIdx;

  for (let i = 0; i < words.length; i++) {
    const span = spans[i];
    if (i < wordIdx) span.className = 'word-token word-sung';
    else if (i === wordIdx) span.className = 'word-token word-active';
    else span.className = 'word-token word-upcoming';
  }
  return wordIdx;
}

function seekToTimestampMs(targetMs) {
  const dur = currentTrackMeta.durationMs || 0;
  if (dur <= 0) return;
  const ratio = Math.max(0, Math.min(1, targetMs / dur));
  clock.sync(targetMs, clock.isPlaying, clock.playbackRate, performance.now());
  window.lyricFloatAPI.sendMediaCommand('SEEK_RATIO', ratio);
}

function buildSpotifyFeed(container, lines) {
  container.textContent = '';
  const els = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const div = document.createElement('div');
    div.className = 'sp-line';
    div.textContent = line.text;
    div.addEventListener('click', (e) => {
      e.stopPropagation();
      seekToTimestampMs(line.startTimeMs);
    });
    container.appendChild(div);
    els.push(div);
  }
  return els;
}

function updateSpotifyFeedHighlight(els, container, activeIdx) {
  if (!els || els.length === 0) return;
  for (let i = 0; i < els.length; i++) {
    const el = els[i];
    el.classList.toggle('is-past', i < activeIdx);
    el.classList.toggle('is-active', i === activeIdx);
  }
  if (activeIdx >= 0 && els[activeIdx] && !container.hidden) {
    els[activeIdx].scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

function updateProgressBars(posMs) {
  if (currentTrackMeta.activeOrigin === 'radio' && (!currentTrackMeta.durationMs || currentTrackMeta.durationMs <= 0)) {
    const livePlaying = widgetEl.classList.contains('is-playing');
    miniProgressFillEl.style.width = livePlaying ? '100%' : '0%';
    expPosEl.textContent = livePlaying ? 'LIVE' : 'PAUSED';
    expDurEl.textContent = '24/7';
    expBarFillEl.style.width = livePlaying ? '100%' : '0%';
    expBarThumbEl.style.left = livePlaying ? '100%' : '0%';
    return;
  }

  const dur = Math.max(1, currentTrackMeta.durationMs || 0);
  const clamped = Math.min(dur, Math.max(0, posMs));
  const pct = currentTrackMeta.durationMs > 0 ? (clamped / dur) * 100 : 0;

  miniProgressFillEl.style.width = `${pct.toFixed(2)}%`;

  if (!isScrubbingSeek) {
    expPosEl.textContent = formatMs(clamped);
    const remMs = Math.max(0, (currentTrackMeta.durationMs || 0) - clamped);
    expDurEl.textContent = currentTrackMeta.durationMs > 0 ? `-${formatMs(remMs)}` : '0:00';
    expBarFillEl.style.width = `${pct.toFixed(2)}%`;
    expBarThumbEl.style.left = `${pct.toFixed(2)}%`;
  }
}

let lastAccentUrl = '';
function extractAdaptiveAccent(imgEl, artworkUrl) {
  if (currentSettings && currentSettings.appearance && currentSettings.appearance.adaptiveAccent === false) {
    document.documentElement.style.setProperty('--accent', '#f43f5e');
    document.documentElement.style.setProperty('--accent-soft', 'rgba(244, 63, 94, 0.22)');
    return;
  }
  if (!artworkUrl || artworkUrl === lastAccentUrl) return;
  lastAccentUrl = artworkUrl;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 16;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(imgEl, 0, 0, 16, 16);
    const data = ctx.getImageData(0, 0, 16, 16).data;
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let weightSum = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
      const lum = (r + g + b) / (3 * 255);
      if (lum < 0.12 || lum > 0.92) continue;
      const w = 0.25 + sat * 2.5;
      rSum += r * w;
      gSum += g * w;
      bSum += b * w;
      weightSum += w;
    }
    if (weightSum > 0) {
      const r = Math.min(255, Math.max(80, Math.round(rSum / weightSum)));
      const g = Math.min(255, Math.max(80, Math.round(gSum / weightSum)));
      const b = Math.min(255, Math.max(80, Math.round(bSum / weightSum)));
      document.documentElement.style.setProperty('--accent', `rgb(${r}, ${g}, ${b})`);
      document.documentElement.style.setProperty('--accent-soft', `rgba(${r}, ${g}, ${b}, 0.24)`);
    }
  } catch {}
}

function syncArtworkElements(artworkUrl, isPlaying) {
  expArtCardEl.classList.toggle('is-paused', !isPlaying);
  miniArtWrapEl.classList.toggle('is-paused', !isPlaying);

  const badgeEl = document.getElementById('exp-source-badge');
  if (badgeEl) {
    const origin = currentTrackMeta.activeOrigin || '';
    badgeEl.textContent = origin === 'radio' ? 'FM' : origin === 'smtc' ? 'PC' : origin === 'chrome' ? 'W' : '♪';
  }

  if (artworkUrl) {
    if (expArtEl.src !== artworkUrl) {
      expArtEl.crossOrigin = 'anonymous';
      expArtEl.onload = () => extractAdaptiveAccent(expArtEl, artworkUrl);
      expArtEl.src = artworkUrl;
    } else if (expArtEl.complete && expArtEl.naturalWidth > 0) {
      extractAdaptiveAccent(expArtEl, artworkUrl);
    }
    if (miniArtEl.src !== artworkUrl) miniArtEl.src = artworkUrl;
    if (ambientArtEl.src !== artworkUrl) ambientArtEl.src = artworkUrl;
    expArtEl.hidden = false;
    expArtFallbackEl.hidden = true;
    miniArtEl.hidden = false;
    miniArtFallbackEl.hidden = true;
    ambientArtEl.hidden = false;
  } else {
    lastAccentUrl = '';
    expArtEl.hidden = true;
    expArtFallbackEl.hidden = false;
    miniArtEl.hidden = true;
    miniArtFallbackEl.hidden = false;
    ambientArtEl.hidden = true;
  }
}

function renderPlaceholderLyrics() {
  lastRenderedTrackKey = '';
  builtSpotifyTrackKey = '';
  lastRenderedLineIdx = -99;
  lastRenderedWordIdx = -99;
  compactWordSpans = [];
  expandedWordSpans = [];
  activeWordTimings = null;
  miniSpotifyEls = [];
  expSpotifyEls = [];

  prevLineEl.textContent = '';
  currentLineEl.textContent = '';
  const s1 = document.createElement('span');
  s1.className = 'word-token word-line-active';
  s1.textContent = 'LyricFloat Ready';
  currentLineEl.appendChild(s1);

  nextLineEl.textContent = 'Double-click for Full Player • ✥ for Custom HUD';
  miniSpotifyFeedEl.textContent = '';
  expSpotifyFeedEl.textContent = '';
  miniTitleEl.textContent = 'LyricFloat';
  miniArtistEl.textContent = 'Ready';
  expTitleEl.textContent = 'LyricFloat';
  expArtistEl.textContent = 'Play any song on open.spotify.com';
  expLyricEl.textContent = 'Waiting for Spotify Web...';
  expLyricNextEl.textContent = '';
  expPosEl.textContent = '0:00';
  expDurEl.textContent = '0:00';
  expBarFillEl.style.width = '0%';
  expBarThumbEl.style.left = '0%';
  miniProgressFillEl.style.width = '0%';
  syncArtworkElements('', false);
  eqBarsEl.hidden = true;
}

function setExpandedUI(expanded) {
  isExpanded = Boolean(expanded);
  widgetEl.classList.toggle('is-expanded', isExpanded);
  compactViewEl.classList.toggle('is-active', !isExpanded);
  expandedViewEl.classList.toggle('is-active', isExpanded);
  resizeGripEl.hidden = isExpanded;
  const iconExpand = document.getElementById('icon-expand');
  if (iconExpand) {
    iconExpand.innerHTML = isExpanded
      ? '<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/>'
      : '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>';
  }
  renderLyricsAtPosition(clock.getPositionMs(performance.now()), true);
}

function setHudEditUI(active) {
  isHudEdit = Boolean(active);
  widgetEl.classList.toggle('hud-editing', isHudEdit);
  hudToolbarEl.hidden = !isHudEdit;
}

function renderLyricsAtPosition(posMs, forceRender = false) {
  updateProgressBars(posMs);
  if (!currentLyrics) return;

  if (currentLyrics.status === 'loading') {
    if (forceRender || lastRenderedTrackKey !== currentLyrics.trackKey) {
      lastRenderedTrackKey = currentLyrics.trackKey;
      builtSpotifyTrackKey = '';
      lastRenderedLineIdx = -99;
      lastRenderedWordIdx = -99;
      compactWordSpans = [];
      expandedWordSpans = [];
      activeWordTimings = null;
      prevLineEl.textContent = '';
      currentLineEl.textContent = currentLyrics.title || '...';
      nextLineEl.textContent = 'Fetching synced lyrics...';
      expLyricEl.textContent = 'Fetching synced lyrics...';
      expLyricNextEl.textContent = '';
      miniSpotifyFeedEl.textContent = 'Fetching synced lyrics...';
      expSpotifyFeedEl.textContent = 'Fetching synced lyrics...';
    }
    return;
  }

  if (currentLyrics.instrumental) {
    if (forceRender || lastRenderedLineIdx !== -2) {
      lastRenderedLineIdx = -2;
      compactWordSpans = [];
      expandedWordSpans = [];
      activeWordTimings = null;
      prevLineEl.textContent = '';
      currentLineEl.textContent = '♪ Instrumental';
      nextLineEl.textContent = currentLyrics.title ? `${currentLyrics.title} — ${currentLyrics.artist}` : '';
      expLyricEl.textContent = '♪ Instrumental';
      expLyricNextEl.textContent = '';
      miniSpotifyFeedEl.textContent = '♪ Instrumental';
      expSpotifyFeedEl.textContent = '♪ Instrumental';
    }
    return;
  }

  if (
    currentLyrics.status === 'not_found' ||
    currentLyrics.status === 'error' ||
    !currentLyrics.lines ||
    currentLyrics.lines.length === 0
  ) {
    if (forceRender || lastRenderedLineIdx !== -3) {
      lastRenderedLineIdx = -3;
      compactWordSpans = [];
      expandedWordSpans = [];
      activeWordTimings = null;
      prevLineEl.textContent = '';

      if (currentLyrics.plainLyrics && typeof currentLyrics.plainLyrics === 'string') {
        const firstLines = currentLyrics.plainLyrics
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        currentLineEl.textContent = firstLines[0] || 'Unsynced lyrics';
        nextLineEl.textContent = firstLines[1] || 'Open ⚙ Studio → LRC Editor to stamp times';
        expLyricEl.textContent = firstLines[0] || 'Unsynced lyrics';
        expLyricNextEl.textContent = firstLines[1] || '';
        miniSpotifyFeedEl.textContent = currentLyrics.plainLyrics;
        expSpotifyFeedEl.textContent = currentLyrics.plainLyrics;
      } else {
        const isRadio = currentTrackMeta.activeOrigin === 'radio';
        const msg = isRadio
          ? `${currentTrackMeta.title} • ${currentTrackMeta.artist}`
          : (currentLyrics.status === 'error' ? 'Lyrics unavailable (offline)' : 'No synced lyrics • Click ⚙ to add');
        currentLineEl.textContent = msg;
        nextLineEl.textContent = currentLyrics.title ? `${currentLyrics.title} — ${currentLyrics.artist}` : '';
        expLyricEl.textContent = msg;
        expLyricNextEl.textContent = '';
        miniSpotifyFeedEl.textContent = msg;
        expSpotifyFeedEl.textContent = msg;
      }
    }
    return;
  }

  const lines = currentLyrics.lines;
  const feedKey = `${currentLyrics.trackKey}:${lines.length}:${currentLyrics.customEdited ? 'c' : 'n'}`;
  if (builtSpotifyTrackKey !== feedKey) {
    builtSpotifyTrackKey = feedKey;
    miniSpotifyEls = buildSpotifyFeed(miniSpotifyFeedEl, lines);
    expSpotifyEls = buildSpotifyFeed(expSpotifyFeedEl, lines);
  }

  const lineIdx = findActiveIndex(lines, posMs);

  if (lineIdx === -1) {
    if (forceRender || lastRenderedLineIdx !== -1) {
      lastRenderedLineIdx = -1;
      lastRenderedWordIdx = -1;
      compactWordSpans = [];
      expandedWordSpans = [];
      activeWordTimings = null;
      prevLineEl.textContent = '';
      currentLineEl.textContent = '♪ ...';
      nextLineEl.textContent = lines[0].text;
      expLyricEl.textContent = '♪ ...';
      expLyricNextEl.textContent = lines[0].text;
      updateSpotifyFeedHighlight(miniSpotifyEls, miniSpotifyFeedEl, -1);
      updateSpotifyFeedHighlight(expSpotifyEls, expSpotifyFeedEl, -1);
    }
    return;
  }

  const activeLine = lines[lineIdx];
  const words = getEffectiveWords(activeLine);

  if (forceRender || lineIdx !== lastRenderedLineIdx) {
    if (lineIdx !== lastRenderedLineIdx) {
      triggerLineAnimation();
    }
    lastRenderedLineIdx = lineIdx;
    lastRenderedWordIdx = -99;

    prevLineEl.textContent = showPrevLine && lineIdx > 0 ? lines[lineIdx - 1].text : '';
    activeWordTimings = words;
    compactWordSpans = buildLineDom(currentLineEl, activeLine, words);
    expandedWordSpans = buildLineDom(expLyricEl, activeLine, words);

    const upcoming = lineIdx + 1 < lines.length ? lines[lineIdx + 1].text : '';
    nextLineEl.textContent = upcoming;
    expLyricNextEl.textContent = upcoming;

    updateSpotifyFeedHighlight(miniSpotifyEls, miniSpotifyFeedEl, lineIdx);
    updateSpotifyFeedHighlight(expSpotifyEls, expSpotifyFeedEl, lineIdx);
  }

  if (activeWordTimings) {
    const wIdx = updateWordClassesInPlace(compactWordSpans, activeWordTimings, posMs);
    updateWordClassesInPlace(expandedWordSpans, activeWordTimings, posMs);
    lastRenderedWordIdx = wIdx;
  }
}

function startSyncLoop() {
  if (rafId !== null) return;
  const tick = (nowPerfMs) => {
    if (!clock.isPlaying) {
      rafId = null;
      return;
    }
    renderLyricsAtPosition(clock.getPositionMs(nowPerfMs), false);
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);
}

function stopSyncLoop() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function handleLyricsLoaded(data) {
  currentLyrics = data;
  lastRenderedLineIdx = -99;
  lastRenderedWordIdx = -99;
  renderLyricsAtPosition(clock.getPositionMs(performance.now()), true);
}

function handlePlaybackMessage(msg) {
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'PLAYER_DISCONNECTED') {
    stopSyncLoop();
    clock.reset();
    currentLyrics = null;
    widgetEl.classList.remove('is-playing');
    renderPlaceholderLyrics();
    return;
  }

  if (msg.type === 'PLAYBACK_STATE' && msg.payload) {
    const { title, artist, artworkUrl, durationMs, positionMs, isPlaying, playbackRate, volume, muted, shuffle, repeat, activeOrigin } = msg.payload;
    currentTrackMeta = { title, artist, artworkUrl: artworkUrl || '', durationMs: durationMs || 0, activeOrigin: activeOrigin || 'none' };
    widgetEl.classList.toggle('is-playing', Boolean(isPlaying));

    const trackKey = `${artist || ''}|${title || ''}`;
    if (isPlaying && title && trackKey !== lastNotchTrackKey) {
      lastNotchTrackKey = trackKey;
      showIslandToast({
        label: artist ? `${title} — ${artist}` : title,
        valueText: activeOrigin === 'radio' ? 'LIVE' : '',
        durationMs: 2200
      });
    }

    miniTitleEl.textContent = title || 'Unknown';
    miniArtistEl.textContent = artist || '';
    expTitleEl.textContent = title || 'Unknown';
    expArtistEl.textContent = artist || '';
    iconPlayEl.hidden = Boolean(isPlaying);
    iconPauseEl.hidden = !isPlaying;
    eqBarsEl.hidden = !isPlaying;

    if (activeOrigin === 'radio' && (!durationMs || durationMs <= 0)) {
      updateProgressBars(0);
    }

    btnShuffle.classList.toggle('is-on', Boolean(shuffle));
    btnRepeat.classList.toggle('is-on', repeat === 'context' || repeat === 'track');

    if (!isScrubbingVol && performance.now() - lastManualVolSetAt > 550) {
      const volRatio = typeof volume === 'number' ? volume : currentVolumeRatio;
      applyVolumeUI(volRatio, Boolean(muted));
    }

    syncArtworkElements(artworkUrl, isPlaying);

    const nowPerf = performance.now();
    clock.sync(positionMs, isPlaying, playbackRate, nowPerf);

    if (isPlaying) {
      renderLyricsAtPosition(clock.getPositionMs(nowPerf), false);
      startSyncLoop();
    } else {
      stopSyncLoop();
      renderLyricsAtPosition(clock.getPositionMs(nowPerf), false);
    }
  }
}

function applyHudStackOrder(order) {
  const map = {
    meta: hudBlockMetaEl,
    lyrics: hudBlockLyricsEl,
    progress: hudBlockProgressEl
  };
  for (const key of order) {
    if (map[key]) hudStackEl.appendChild(map[key]);
  }
}

function applySettings(settings) {
  if (!settings) return;
  currentSettings = settings;
  const root = document.documentElement;
  const app = settings.appearance;
  const hud = settings.hud || {};
  const lyr = settings.lyrics || {};

  isClickThrough = Boolean(settings.window.clickThrough);
  unlockBadgeEl.hidden = !isClickThrough;

  const align = app.textAlign || 'left';
  const flexAlign = align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start';

  // Exact Aceternity lens tint: white optical glass vs dark smoked glass
  const useDarkTint = app.darkGlassTint !== false;
  const lensBg = useDarkTint
    ? `rgba(12, 15, 24, ${app.backgroundOpacity})`
    : `rgba(255, 255, 255, ${app.backgroundOpacity})`;

  root.style.setProperty('--lens-bg', lensBg);
  root.style.setProperty('--ambient-opacity', String(app.ambientCoverOpacity ?? 0.45));
  root.style.setProperty('--frost-blur', `${app.frostBlur ?? 14}px`);
  root.style.setProperty('--font-size', `${app.fontSize}px`);
  root.style.setProperty('--font-family', app.fontFamily);
  root.style.setProperty('--font-weight', String(app.fontWeight ?? 600));
  root.style.setProperty('--font-style', app.fontItalic ? 'italic' : 'normal');
  root.style.setProperty('--text-align', align);
  root.style.setProperty('--flex-align', flexAlign);
  root.style.setProperty('--active-color', app.activeColor || '#FFFFFF');
  root.style.setProperty('--glow-radius', `${Math.round((app.glowIntensity ?? 0.30) * 12)}px`);
  root.style.setProperty('--border-radius', `${app.borderRadius ?? 22}px`);
  root.style.setProperty('--aberration-opacity', String(app.aberrationOpacity ?? 0.72));
  root.style.setProperty('--pad-x', `${hud.paddingX ?? 16}px`);
  root.style.setProperty('--pad-y', `${hud.paddingY ?? 10}px`);

  // Custom HUD elements
  const showMiniArt = Boolean(hud.showMiniArt);
  const isVinyl = hud.miniArtShape === 'vinyl';
  miniArtWrapEl.hidden = !showMiniArt;
  miniArtWrapEl.classList.toggle('is-vinyl', isVinyl);
  hudBlockMetaEl.hidden = !hud.showMiniMeta;
  hudBlockProgressEl.hidden = hud.showMiniProgress === false;
  if (Array.isArray(hud.hudOrder)) {
    applyHudStackOrder(hud.hudOrder);
  }

  hudToggleArtBtn.dataset.on = String(showMiniArt);
  hudToggleVinylBtn.dataset.on = String(showMiniArt && isVinyl);
  hudToggleMetaBtn.dataset.on = String(Boolean(hud.showMiniMeta));
  hudToggleBarBtn.dataset.on = String(hud.showMiniProgress !== false);

  showPrevLine = Boolean(app.showPreviousLine);
  showNextLine = Boolean(app.showNextLine);
  prevLineEl.hidden = !showPrevLine;
  nextLineEl.hidden = !showNextLine;
  expLyricNextEl.hidden = !showNextLine;

  // Lyrics Display Type: 'word' | 'line' | 'spotify'
  syncMode = lyr.syncMode || 'word';
  const isSpotifyView = syncMode === 'spotify';
  btnSyncMode.textContent = isSpotifyView ? 'Spotify' : syncMode === 'line' ? 'Line' : 'Word';

  hudBlockLyricsEl.hidden = isSpotifyView;
  miniSpotifyFeedEl.hidden = !isSpotifyView;
  expLyricsBoxEl.hidden = isSpotifyView;
  expSpotifyFeedEl.hidden = !isSpotifyView;

  widgetEl.classList.toggle('no-border', app.backgroundOpacity < 0.04 && (app.aberrationOpacity ?? 0.85) < 0.04);
  widgetEl.classList.toggle('click-through', isClickThrough);
  const isIslandMode = Boolean(settings.window && settings.window.dynamicIsland);
  widgetEl.classList.toggle('island-mode', isIslandMode);
  widgetEl.classList.toggle('notch-flush', isIslandMode && settings.window.notchStyle === 'flush');
  widgetEl.dataset.glassTheme = app.glassTheme || 'obsidian';
  widgetEl.dataset.pet = hud.miniPetEnabled === false ? 'off' : 'on';

  if (app.adaptiveAccent === false) {
    document.documentElement.style.setProperty('--accent', '#f43f5e');
    document.documentElement.style.setProperty('--accent-soft', 'rgba(244, 63, 94, 0.22)');
  }

  const expPetToggleEl = document.getElementById('exp-pet-toggle');
  if (expPetToggleEl) {
    expPetToggleEl.textContent = hud.miniPetEnabled === false ? 'Hidden' : 'Visible';
  }

  const radioCfg = settings.radio || {};
  const activeCat = radioCfg.category || 'english';
  const radioOn = Boolean(radioCfg.enabled247);
  document.querySelectorAll('.mini-cat-btn').forEach((btn) => {
    btn.dataset.active = String(radioOn && btn.dataset.cat === activeCat);
  });
  document.querySelectorAll('.v2-radio-card').forEach((card) => {
    card.classList.toggle('is-active', radioOn && card.dataset.cat === activeCat);
  });
  const expRadioToggleEl = document.getElementById('exp-radio-toggle');
  if (expRadioToggleEl) {
    expRadioToggleEl.textContent = radioOn ? 'Disable 24/7' : 'Enable 24/7';
    expRadioToggleEl.classList.toggle('is-accent', radioOn);
  }

  if (typeof lyr.timingOffsetMs === 'number') {
    clock.setTimingOffset(lyr.timingOffsetMs);
  }

  renderLyricsAtPosition(clock.getPositionMs(performance.now()), true);
}

function setupSeekSlider() {
  const computeRatio = (clientX) => {
    const rect = expSliderEl.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
  };

  const previewScrub = (ratio) => {
    const dur = currentTrackMeta.durationMs || 0;
    expPosEl.textContent = formatMs(dur * ratio);
    expBarFillEl.style.width = `${(ratio * 100).toFixed(2)}%`;
    expBarThumbEl.style.left = `${(ratio * 100).toFixed(2)}%`;
  };

  expSliderEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    isScrubbingSeek = true;
    expSliderEl.classList.add('scrubbing');
    try { expSliderEl.setPointerCapture(e.pointerId); } catch {}
    previewScrub(computeRatio(e.clientX));
  });

  expSliderEl.addEventListener('pointermove', (e) => {
    if (!isScrubbingSeek) return;
    previewScrub(computeRatio(e.clientX));
  });

  const endScrub = (e) => {
    if (!isScrubbingSeek) return;
    isScrubbingSeek = false;
    expSliderEl.classList.remove('scrubbing');
    try { expSliderEl.releasePointerCapture(e.pointerId); } catch {}
    const ratio = computeRatio(e.clientX);
    if (currentTrackMeta.durationMs > 0) {
      clock.sync(currentTrackMeta.durationMs * ratio, clock.isPlaying, clock.playbackRate, performance.now());
    }
    window.lyricFloatAPI.sendMediaCommand('SEEK_RATIO', ratio);
  };

  expSliderEl.addEventListener('pointerup', endScrub);
  expSliderEl.addEventListener('pointercancel', endScrub);
}

function setupVolumeController() {
  const computeRatio = (clientX) => {
    const rect = volSliderEl.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
  };

  let lastVolSentAt = 0;
  const sendVolThrottled = (ratio) => {
    const now = performance.now();
    if (now - lastVolSentAt > 36) {
      lastVolSentAt = now;
      window.lyricFloatAPI.sendMediaCommand('SET_VOLUME', ratio);
    }
  };

  volSliderEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    isScrubbingVol = true;
    lastManualVolSetAt = performance.now();
    volSliderEl.classList.add('scrubbing');
    try { volSliderEl.setPointerCapture(e.pointerId); } catch {}
    const r = computeRatio(e.clientX);
    applyVolumeUI(r, r === 0);
    window.lyricFloatAPI.sendMediaCommand('SET_VOLUME', r);
  });

  volSliderEl.addEventListener('pointermove', (e) => {
    if (!isScrubbingVol) return;
    lastManualVolSetAt = performance.now();
    const r = computeRatio(e.clientX);
    applyVolumeUI(r, r === 0);
    sendVolThrottled(r);
  });

  const endVolScrub = (e) => {
    if (!isScrubbingVol) return;
    isScrubbingVol = false;
    lastManualVolSetAt = performance.now();
    volSliderEl.classList.remove('scrubbing');
    try { volSliderEl.releasePointerCapture(e.pointerId); } catch {}
    const r = computeRatio(e.clientX);
    applyVolumeUI(r, r === 0);
    window.lyricFloatAPI.sendMediaCommand('SET_VOLUME', r);
  };

  volSliderEl.addEventListener('pointerup', endVolScrub);
  volSliderEl.addEventListener('pointercancel', endVolScrub);

  const volContainer = document.getElementById('vol-controller');
  if (volContainer) {
    volContainer.addEventListener('wheel', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const step = e.deltaY < 0 ? 0.05 : -0.05;
      const base = currentMuted ? 0 : currentVolumeRatio;
      const next = Math.max(0, Math.min(1, base + step));
      lastManualVolSetAt = performance.now();
      applyVolumeUI(next, next === 0);
      window.lyricFloatAPI.sendMediaCommand('SET_VOLUME', next);
    }, { passive: false });
  }

  btnMute.addEventListener('click', (e) => {
    e.stopPropagation();
    lastManualVolSetAt = performance.now();
    spawnButtonRipple(btnMute, e.clientX, e.clientY);
    applyVolumeUI(currentVolumeRatio, !currentMuted);
    window.lyricFloatAPI.sendMediaCommand('TOGGLE_MUTE');
  });
}

/**
 * macOS Dock-style magnetic magnification across control bars + specular cursor spotlight.
 */
function setupMacMagnification() {
  widgetEl.addEventListener('pointermove', (e) => {
    const rect = widgetEl.getBoundingClientRect();
    widgetEl.style.setProperty('--mx', `${e.clientX - rect.left}px`);
    widgetEl.style.setProperty('--my', `${e.clientY - rect.top}px`);
  });

  const attachDockGroup = (container, maxScale = 1.30, maxLift = -3.5, radiusPx = 72) => {
    if (!container) return;
    const items = () => Array.from(container.querySelectorAll('.dock-item'));

    container.addEventListener('pointermove', (e) => {
      for (const el of items()) {
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const dist = Math.abs(e.clientX - cx);
        const factor = dist < radiusPx ? Math.cos((dist / radiusPx) * (Math.PI / 2)) : 0;
        const scale = 1 + (maxScale - 1) * factor;
        const lift = maxLift * factor;
        el.style.setProperty('--dock-scale', scale.toFixed(3));
        el.style.setProperty('--dock-lift', `${lift.toFixed(2)}px`);
      }
    });

    container.addEventListener('pointerleave', () => {
      for (const el of items()) {
        el.style.setProperty('--dock-scale', '1');
        el.style.setProperty('--dock-lift', '0px');
      }
    });
  };

  attachDockGroup(expControlsEl, 1.15, -2.5, 68);
  attachDockGroup(hoverActionsEl, 1.12, -1.5, 52);
}

function setupHudBlockSorting() {
  let draggedBlock = null;

  hudStackEl.addEventListener('pointerdown', (e) => {
    if (!isHudEdit || e.button !== 0) return;
    const block = e.target.closest('.hud-block');
    if (!block) return;
    e.stopPropagation();
    draggedBlock = block;
    try { hudStackEl.setPointerCapture(e.pointerId); } catch {}
  });

  hudStackEl.addEventListener('pointermove', (e) => {
    if (!draggedBlock || !isHudEdit) return;
    const siblings = Array.from(hudStackEl.querySelectorAll('.hud-block')).filter((b) => !b.hidden);
    for (const sib of siblings) {
      if (sib === draggedBlock) continue;
      const rect = sib.getBoundingClientRect();
      const midY = rect.top + rect.height / 2;
      if (e.clientY < midY) {
        hudStackEl.insertBefore(draggedBlock, sib);
        break;
      } else {
        hudStackEl.insertBefore(draggedBlock, sib.nextSibling);
      }
    }
  });

  const finishSort = (e) => {
    if (!draggedBlock) return;
    try { hudStackEl.releasePointerCapture(e.pointerId); } catch {}
    draggedBlock = null;
    const newOrder = Array.from(hudStackEl.querySelectorAll('.hud-block')).map((b) => b.dataset.block);
    window.lyricFloatAPI.patchSettingsLive({ hud: { hudOrder: newOrder } });
  };

  hudStackEl.addEventListener('pointerup', finishSort);
  hudStackEl.addEventListener('pointercancel', finishSort);
}

function setupInteractions() {
  let activePointerId = null;
  let interactionMode = null;
  let dragging = false;
  let downScreenX = 0;
  let downScreenY = 0;
  let lastTapTimeMs = 0;
  let lastTapScreenX = 0;
  let lastTapScreenY = 0;
  let lastExpandToggleMs = 0;

  const triggerExpandToggle = () => {
    const now = performance.now();
    if (now - lastExpandToggleMs < 350) return;
    lastExpandToggleMs = now;
    lastTapTimeMs = 0;
    window.lyricFloatAPI.toggleExpanded();
  };

  unlockBadgeEl.addEventListener('mouseenter', () => window.lyricFloatAPI.setHoverUnlock(true));
  unlockBadgeEl.addEventListener('mouseleave', () => window.lyricFloatAPI.setHoverUnlock(false));
  unlockBadgeEl.addEventListener('click', (e) => {
    e.stopPropagation();
    window.lyricFloatAPI.patchSettingsLive({ window: { clickThrough: false } });
  });

  resizeGripEl.addEventListener('pointerdown', (e) => {
    if (isClickThrough || e.button !== 0) return;
    e.stopPropagation();
    activePointerId = e.pointerId;
    interactionMode = 'resize';
    try { resizeGripEl.setPointerCapture(e.pointerId); } catch {}
    window.lyricFloatAPI.startResize(e.screenX, e.screenY);
  });

  resizeGripEl.addEventListener('pointermove', (e) => {
    if (interactionMode !== 'resize' || activePointerId !== e.pointerId) return;
    window.lyricFloatAPI.moveResize(e.screenX, e.screenY);
  });

  const endResize = (e) => {
    if (interactionMode !== 'resize' || activePointerId !== e.pointerId) return;
    try { resizeGripEl.releasePointerCapture(e.pointerId); } catch {}
    activePointerId = null;
    interactionMode = null;
  };
  resizeGripEl.addEventListener('pointerup', endResize);
  resizeGripEl.addEventListener('pointercancel', endResize);

  widgetEl.addEventListener('pointerdown', (e) => {
    if (isClickThrough || e.button !== 0) return;
    if (
      e.target.closest('button') ||
      e.target.closest('.resize-grip') ||
      e.target.closest('.exp-bar-hit') ||
      e.target.closest('.vol-bar-hit') ||
      e.target.closest('.sp-line') ||
      (isHudEdit && e.target.closest('.hud-block'))
    ) {
      return;
    }

    const now = performance.now();
    const tapDist = Math.hypot(e.screenX - lastTapScreenX, e.screenY - lastTapScreenY);

    if (!isHudEdit && now - lastTapTimeMs <= 450 && tapDist <= 16) {
      activePointerId = null;
      interactionMode = null;
      dragging = false;
      triggerExpandToggle();
      return;
    }

    lastTapTimeMs = now;
    lastTapScreenX = e.screenX;
    lastTapScreenY = e.screenY;

    activePointerId = e.pointerId;
    interactionMode = 'drag';
    dragging = false;
    downScreenX = e.screenX;
    downScreenY = e.screenY;

    try { widgetEl.setPointerCapture(e.pointerId); } catch {}
    window.lyricFloatAPI.startDrag(e.screenX, e.screenY);
  });

  widgetEl.addEventListener('pointermove', (e) => {
    if (interactionMode !== 'drag' || activePointerId !== e.pointerId) return;
    if (!dragging) {
      if (Math.hypot(e.screenX - downScreenX, e.screenY - downScreenY) < 5) return;
      dragging = true;
      lastTapTimeMs = 0;
    }
    window.lyricFloatAPI.moveDrag(e.screenX, e.screenY);
  });

  const endDrag = (e) => {
    if (interactionMode !== 'drag' || activePointerId !== e.pointerId) return;
    try { widgetEl.releasePointerCapture(e.pointerId); } catch {}
    activePointerId = null;
    interactionMode = null;
    dragging = false;
  };
  widgetEl.addEventListener('pointerup', endDrag);
  widgetEl.addEventListener('pointercancel', endDrag);

  widgetEl.addEventListener('mouseenter', () => {
    if (window.lyricFloatAPI.setNotchHover) window.lyricFloatAPI.setNotchHover(true);
  });
  widgetEl.addEventListener('mouseleave', () => {
    if (window.lyricFloatAPI.setNotchHover) window.lyricFloatAPI.setNotchHover(false);
  });

  // Mouse wheel directly on collapsed Notch adjusts System Volume + shows Volume Pop-Up
  widgetEl.addEventListener('wheel', (e) => {
    if (!widgetEl.classList.contains('island-mode') || isExpanded) return;
    if (e.target.closest('.vol-controller')) return;
    e.preventDefault();
    const step = e.deltaY < 0 ? 0.05 : -0.05;
    const base = currentMuted ? 0 : currentVolumeRatio;
    const next = Math.max(0, Math.min(1, base + step));
    lastManualVolSetAt = performance.now();
    applyVolumeUI(next, next === 0);
    window.lyricFloatAPI.sendMediaCommand('SET_VOLUME', next);
    showIslandToast({
      iconSvg: '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>',
      label: 'Volume',
      progressRatio: next,
      valueText: `${Math.round(next * 100)}%`,
      durationMs: 1500
    });
  }, { passive: false });

  widgetEl.addEventListener('dblclick', (e) => {
    if (isClickThrough || isHudEdit || e.target.closest('button') || e.target.closest('.resize-grip') || e.target.closest('.sp-line')) {
      return;
    }
    triggerExpandToggle();
  });

  btnSyncMode.addEventListener('click', (e) => {
    e.stopPropagation();
    const order = ['word', 'line', 'spotify'];
    const next = order[(order.indexOf(syncMode) + 1) % order.length];
    window.lyricFloatAPI.patchSettingsLive({ lyrics: { syncMode: next } });
  });

  btnHudEdit.addEventListener('click', (e) => {
    e.stopPropagation();
    window.lyricFloatAPI.toggleHudEdit();
  });

  btnStudio.addEventListener('click', (e) => {
    e.stopPropagation();
    window.lyricFloatAPI.openSettings('vibe');
  });

  btnExpand.addEventListener('click', (e) => {
    e.stopPropagation();
    triggerExpandToggle();
  });

  document.querySelectorAll('.mini-cat-btn').forEach((btn) => {
    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      window.lyricFloatAPI.setRadioCategory(btn.dataset.cat);
    });
  });

  hudToggleArtBtn.addEventListener('click', () => {
    const hud = (currentSettings && currentSettings.hud) || {};
    window.lyricFloatAPI.patchSettingsLive({ hud: { showMiniArt: !hud.showMiniArt, miniArtShape: 'squircle' } });
  });
  hudToggleVinylBtn.addEventListener('click', () => {
    const hud = (currentSettings && currentSettings.hud) || {};
    const turnOn = !(hud.showMiniArt && hud.miniArtShape === 'vinyl');
    window.lyricFloatAPI.patchSettingsLive({ hud: { showMiniArt: turnOn, miniArtShape: turnOn ? 'vinyl' : 'squircle' } });
  });
  hudToggleMetaBtn.addEventListener('click', () => {
    const hud = (currentSettings && currentSettings.hud) || {};
    window.lyricFloatAPI.patchSettingsLive({ hud: { showMiniMeta: !hud.showMiniMeta } });
  });
  hudToggleBarBtn.addEventListener('click', () => {
    const hud = (currentSettings && currentSettings.hud) || {};
    window.lyricFloatAPI.patchSettingsLive({ hud: { showMiniProgress: hud.showMiniProgress === false } });
  });
  hudDoneBtn.addEventListener('click', () => window.lyricFloatAPI.toggleHudEdit());

  const bindControlBtn = (btn, cmd) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      spawnButtonRipple(btn, e.clientX, e.clientY);
      window.lyricFloatAPI.sendMediaCommand(cmd);
    });
  };
  bindControlBtn(btnShuffle, 'SHUFFLE');
  bindControlBtn(btnPrev, 'PREV');
  bindControlBtn(btnPlay, 'TOGGLE_PLAY');
  bindControlBtn(btnNext, 'NEXT');
  bindControlBtn(btnRepeat, 'REPEAT');
}

async function init() {
  renderPlaceholderLyrics();
  setupInteractions();
  setupSeekSlider();
  setupVolumeController();
  setupMacMagnification();
  setupHudBlockSorting();

  const initialSettings = await window.lyricFloatAPI.getSettings();
  applySettings(initialSettings);

  const curState = await window.lyricFloatAPI.getCurrentLyricsState();
  if (curState) {
    setExpandedUI(Boolean(curState.expanded));
    setHudEditUI(Boolean(curState.hudEdit));
    if (curState.playback) {
      handlePlaybackMessage({ v: 1, type: 'PLAYBACK_STATE', payload: curState.playback });
    }
    if (curState.lyrics) {
      handleLyricsLoaded(curState.lyrics);
    }
  }

  window.lyricFloatAPI.onSettingsUpdated((s) => applySettings(s));
  window.lyricFloatAPI.onExpandedChanged(setExpandedUI);
  window.lyricFloatAPI.onHudEditChanged(setHudEditUI);
  window.lyricFloatAPI.onPlaybackState(handlePlaybackMessage);
  window.lyricFloatAPI.onLyricsLoaded(handleLyricsLoaded);
  if (window.lyricFloatAPI.onAudioState) {
    window.lyricFloatAPI.onAudioState((audio) => {
      const bucket = audio.muted ? 0 : Math.round((audio.volume ?? 1) * 100);
      if (lastNotchVolBucket !== -1 && bucket !== lastNotchVolBucket) {
        showIslandToast({
          iconSvg: '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>',
          label: audio.muted ? 'Muted' : 'Volume',
          progressRatio: audio.muted ? 0 : (audio.volume ?? 1),
          valueText: audio.muted ? '0%' : `${bucket}%`,
          durationMs: 1500
        });
      }
      lastNotchVolBucket = bucket;
      if (!isScrubbingVol && performance.now() - lastManualVolSetAt > 350) {
        applyVolumeUI(audio.volume, audio.muted);
      }
    });
  }

  // Built-in 24/7 Live Radio HTML5 Audio Stream Engine (works with zero external apps)
  const radioAudio = new Audio();
  radioAudio.preload = 'none';
  let currentRadioStationId = '';
  let radioShouldPlay = false;

  radioAudio.addEventListener('playing', () => {
    if (currentTrackMeta.activeOrigin === 'radio') {
      iconPlayEl.hidden = true;
      iconPauseEl.hidden = false;
      eqBarsEl.hidden = false;
      widgetEl.classList.add('is-playing');
      updateProgressBars(0);
    }
  });

  radioAudio.addEventListener('pause', () => {
    if (!radioShouldPlay && currentTrackMeta.activeOrigin === 'radio') {
      iconPlayEl.hidden = false;
      iconPauseEl.hidden = true;
      eqBarsEl.hidden = true;
      widgetEl.classList.remove('is-playing');
      updateProgressBars(0);
    }
  });

  radioAudio.addEventListener('error', () => {
    if (radioShouldPlay && currentRadioStationId) {
      setTimeout(() => {
        if (radioShouldPlay && window.lyricFloatAPI.reportRadioError) {
          window.lyricFloatAPI.reportRadioError(currentRadioStationId);
        }
      }, 1500);
    }
  });

  if (window.lyricFloatAPI.onRadioCommand) {
    window.lyricFloatAPI.onRadioCommand((cmd) => {
      if (!cmd) return;
      if (cmd.action === 'play' && cmd.url) {
        radioShouldPlay = true;
        iconPlayEl.hidden = true;
        iconPauseEl.hidden = false;
        eqBarsEl.hidden = false;
        widgetEl.classList.add('is-playing');
        updateProgressBars(0);
        if (currentRadioStationId !== cmd.stationId || radioAudio.src !== cmd.url) {
          currentRadioStationId = cmd.stationId || '';
          radioAudio.src = cmd.url;
        }
        radioAudio.play().catch(() => {});
      } else if (cmd.action === 'pause') {
        radioShouldPlay = false;
        radioAudio.pause();
        iconPlayEl.hidden = false;
        iconPauseEl.hidden = true;
        eqBarsEl.hidden = true;
        widgetEl.classList.remove('is-playing');
        updateProgressBars(0);
      } else if (cmd.action === 'stop') {
        radioShouldPlay = false;
        currentRadioStationId = '';
        radioAudio.pause();
        radioAudio.removeAttribute('src');
        radioAudio.load();
      }
    });
  }

  widgetEl.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    window.lyricFloatAPI.showContextMenu();
  });

  // V2 4-Page Notch Navigation
  const pageDots = document.querySelectorAll('#page-dots .page-dot');
  const expPages = document.querySelectorAll('#expanded-view .exp-page');
  const switchNotchPage = (targetIdx) => {
    pageDots.forEach((d) => d.classList.toggle('is-active', d.dataset.page === String(targetIdx)));
    expPages.forEach((p) => p.classList.toggle('is-active', p.dataset.page === String(targetIdx)));
  };
  pageDots.forEach((dot) => {
    dot.addEventListener('click', (e) => {
      e.stopPropagation();
      switchNotchPage(dot.dataset.page);
    });
  });

  // V2 Radio Page Controls
  const expRadioToggleEl = document.getElementById('exp-radio-toggle');
  if (expRadioToggleEl) {
    expRadioToggleEl.addEventListener('click', (e) => {
      e.stopPropagation();
      const next = !(currentSettings && currentSettings.radio && currentSettings.radio.enabled247);
      window.lyricFloatAPI.toggleRadio247(next);
    });
  }
  document.querySelectorAll('.v2-radio-card').forEach((card) => {
    card.addEventListener('click', (e) => {
      e.stopPropagation();
      window.lyricFloatAPI.setRadioCategory(card.dataset.cat);
      if (!(currentSettings && currentSettings.radio && currentSettings.radio.enabled247)) {
        window.lyricFloatAPI.toggleRadio247(true);
      }
    });
  });

  // V2 Hardware & Clock Page
  const updateV2Clock = () => {
    const tEl = document.getElementById('v2-clock-time');
    const dEl = document.getElementById('v2-clock-date');
    if (!tEl || !dEl) return;
    const now = new Date();
    tEl.textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    dEl.textContent = now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  };
  updateV2Clock();
  setInterval(updateV2Clock, 15000);

  if (window.lyricFloatAPI.onSystemStats) {
    window.lyricFloatAPI.onSystemStats((stats) => {
      const cpuVal = document.getElementById('v2-cpu-val');
      const cpuFill = document.getElementById('v2-cpu-fill');
      const ramVal = document.getElementById('v2-ram-val');
      const ramFill = document.getElementById('v2-ram-fill');
      if (cpuVal && cpuFill) {
        const c = Math.max(0, Math.min(100, Math.round(stats.cpuPct || 0)));
        cpuVal.textContent = `${c}%`;
        cpuFill.style.width = `${c}%`;
      }
      if (ramVal && ramFill && stats.ramTotalGb > 0) {
        const pct = Math.max(0, Math.min(100, Math.round((stats.ramUsedGb / stats.ramTotalGb) * 100)));
        ramVal.textContent = `${stats.ramUsedGb.toFixed(1)} / ${stats.ramTotalGb.toFixed(1)} GB`;
        ramFill.style.width = `${pct}%`;
      }
    });
  }

  // V2 Peekaboo Mini Pet Controller
  const peekabooEl = document.getElementById('peekaboo-pet');
  const petMoodEl = document.getElementById('v2-pet-mood');
  const petPeekBtn = document.getElementById('exp-pet-peek');
  const petToggleBtn = document.getElementById('exp-pet-toggle');
  let petTimer = null;
  const triggerPetPeek = (moodText = 'Mochi is vibing with you!') => {
    if (!peekabooEl) return;
    peekabooEl.classList.add('is-peeking');
    if (petMoodEl) petMoodEl.textContent = moodText;
    if (petTimer) clearTimeout(petTimer);
    petTimer = setTimeout(() => {
      peekabooEl.classList.remove('is-peeking');
      if (petMoodEl) petMoodEl.textContent = 'Hiding behind the notch...';
    }, 2800);
  };
  if (peekabooEl) {
    peekabooEl.addEventListener('click', (e) => {
      e.stopPropagation();
      triggerPetPeek('Meow! Checking on your music.');
    });
    setInterval(() => {
      if (widgetEl.dataset.pet !== 'off' && !widgetEl.classList.contains('is-dormant')) {
        triggerPetPeek('Peeking out to listen...');
      }
    }, 14000);
  }
  if (petPeekBtn) {
    petPeekBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      triggerPetPeek('Mochi popped up!');
    });
  }
  if (petToggleBtn) {
    petToggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const cur = !(currentSettings && currentSettings.hud && currentSettings.hud.miniPetEnabled === false);
      window.lyricFloatAPI.updateSettings({ hud: { miniPetEnabled: !cur } });
    });
  }
}

init();
