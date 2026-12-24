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

// HUD Builder & Collapse controls
const btnHideWidget = document.getElementById('btn-hide-widget');
const btnCollapseExp = document.getElementById('btn-collapse-exp');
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

const btnPrev = document.getElementById('btn-prev');
const playPauseBtn = document.getElementById('play-pause-btn');
const btnNext = document.getElementById('btn-next');
const btnRepeat = document.getElementById('btn-repeat');

const btnMute = document.getElementById('btn-mute');
const iconVolOnEl = document.getElementById('icon-vol-on');
const iconVolMuteEl = document.getElementById('icon-vol-mute');
const volSliderEl = document.getElementById('vol-slider');
const volBarFillEl = document.getElementById('vol-bar-fill');
const volBarThumbEl = document.getElementById('vol-bar-thumb');
const volPctEl = document.getElementById('vol-pct');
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

function springAnimate(el, keyframes, options = {}) {
  if (!el || !window.Motion || typeof window.Motion.animate !== 'function') return null;
  const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) return null;
  try {
    return window.Motion.animate(el, keyframes, {
      type: 'spring',
      stiffness: options.stiffness || 420,
      damping: options.damping || 32,
      mass: options.mass || 0.85
    });
  } catch {
    return null;
  }
}

function setToastIcon(iconType = 'note') {
  islandToastIconEl.textContent = '';
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '11');
  svg.setAttribute('height', '11');
  if (iconType === 'volume') {
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    const poly = document.createElementNS(NS, 'polygon');
    poly.setAttribute('points', '11 5 6 9 2 9 2 15 6 15 11 19 11 5');
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', 'M15.54 8.46a5 5 0 0 1 0 7.07');
    svg.appendChild(poly);
    svg.appendChild(path);
  } else if (iconType === 'update') {
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.2');
    const p1 = document.createElementNS(NS, 'path');
    p1.setAttribute('d', 'M12 3v12');
    const p2 = document.createElementNS(NS, 'polyline');
    p2.setAttribute('points', '7 10 12 15 17 10');
    svg.appendChild(p1);
    svg.appendChild(p2);
  } else {
    svg.setAttribute('fill', 'currentColor');
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', 'M9 18V5l12-2v13');
    svg.appendChild(path);
  }
  islandToastIconEl.appendChild(svg);
}

function showIslandToast({ iconType = 'note', label = '', progressRatio = null, valueText = '', durationMs = 1700 }) {
  if (!widgetEl.classList.contains('island-mode') || isExpanded || isStealthHidden) return;
  if (islandToastTimer) clearTimeout(islandToastTimer);

  setToastIcon(iconType);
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
  springAnimate(islandToastEl, {
    opacity: [0, 1],
    transform: ['translateY(-5px) scale(0.95)', 'translateY(0px) scale(1)']
  }, { stiffness: 460, damping: 30 });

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
let playbackLockUntilMs = 0;
let lockedPlayingState = false;
let lastManualSeekAt = 0;
let manualSeekTargetMs = 0;

function setPlayUI(playing) {
  const isPlay = Boolean(playing);
  widgetEl.classList.toggle('is-playing', isPlay);
  if (playPauseBtn) {
    playPauseBtn.dataset.playing = isPlay ? 'true' : 'false';
    playPauseBtn.setAttribute('aria-pressed', isPlay ? 'true' : 'false');
  }
  if (eqBarsEl) eqBarsEl.hidden = !isPlay;
}

function applyVolumeUI(ratio, muted) {
  const safeRatio = Math.max(0, Math.min(1, typeof ratio === 'number' && Number.isFinite(ratio) ? ratio : 1));
  const isMuted = Boolean(muted);
  const isZero = safeRatio === 0;
  currentVolumeRatio = safeRatio;
  currentMuted = isMuted;
  const displayPct = isZero ? '0.0%' : `${(safeRatio * 100).toFixed(1)}%`;
  volBarFillEl.style.width = displayPct;
  volBarThumbEl.style.left = displayPct;
  volBarFillEl.style.opacity = isMuted ? '0.35' : '1';
  if (volPctEl) volPctEl.textContent = isZero ? '0%' : `${Math.round(safeRatio * 100)}%`;
  iconVolOnEl.hidden = isMuted || isZero;
  iconVolMuteEl.hidden = !(isMuted || isZero);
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
let isStealthHidden = false;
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
  if (typeof currentLineEl.animate === 'function') {
    currentLineEl.animate(
      [
        { opacity: 0.35, transform: 'translateY(4px)' },
        { opacity: 1, transform: 'translateY(0)' }
      ],
      { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    );
    return;
  }
  currentLineEl.classList.remove('line-animate');
  requestAnimationFrame(() => currentLineEl.classList.add('line-animate'));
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

let lastPosText = '';
let lastDurText = '';

function updateProgressBars(posMs) {
  if (currentTrackMeta.activeOrigin === 'radio' && (!currentTrackMeta.durationMs || currentTrackMeta.durationMs <= 0)) {
    const livePlaying = widgetEl.classList.contains('is-playing');
    miniProgressFillEl.style.width = livePlaying ? '100%' : '0%';
    const nextPos = livePlaying ? 'LIVE' : 'PAUSED';
    if (nextPos !== lastPosText) {
      lastPosText = nextPos;
      expPosEl.textContent = nextPos;
    }
    if (lastDurText !== '24/7') {
      lastDurText = '24/7';
      expDurEl.textContent = '24/7';
    }
    expBarFillEl.style.width = livePlaying ? '100%' : '0%';
    expBarThumbEl.style.left = livePlaying ? '100%' : '0%';
    return;
  }

  const dur = Math.max(1, currentTrackMeta.durationMs || 0);
  const clamped = Math.min(dur, Math.max(0, posMs));
  const pct = currentTrackMeta.durationMs > 0 ? (clamped / dur) * 100 : 0;

  miniProgressFillEl.style.width = `${pct.toFixed(2)}%`;

  if (!isScrubbingSeek) {
    const nextPos = formatMs(clamped);
    if (nextPos !== lastPosText) {
      lastPosText = nextPos;
      expPosEl.textContent = nextPos;
    }
    const remMs = Math.max(0, (currentTrackMeta.durationMs || 0) - clamped);
    const nextDur = currentTrackMeta.durationMs > 0 ? `-${formatMs(remMs)}` : '0:00';
    if (nextDur !== lastDurText) {
      lastDurText = nextDur;
      expDurEl.textContent = nextDur;
    }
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

  nextLineEl.textContent = '';
  miniSpotifyFeedEl.textContent = '';
  expSpotifyFeedEl.textContent = '';
  miniTitleEl.textContent = 'LyricFloat';
  miniArtistEl.textContent = 'Ready';
  expTitleEl.textContent = 'LyricFloat';
  expArtistEl.textContent = 'Ready to play';
  expLyricEl.textContent = '';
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
  const activeEl = isExpanded ? expandedViewEl : compactViewEl;
  const inactiveEl = isExpanded ? compactViewEl : expandedViewEl;

  widgetEl.classList.toggle('is-expanded', isExpanded);
  compactViewEl.classList.toggle('is-active', !isExpanded);
  expandedViewEl.classList.toggle('is-active', isExpanded);
  compactViewEl.hidden = isExpanded;
  expandedViewEl.hidden = !isExpanded;
  inactiveEl.style.opacity = '';
  inactiveEl.style.transform = '';
  activeEl.style.opacity = '';
  activeEl.style.transform = '';

  resizeGripEl.hidden = isExpanded;
  const curPos = clock.getPositionMs(performance.now());
  updateProgressBars(curPos);
  applyVolumeUI(currentVolumeRatio, currentMuted);
  renderLyricsAtPosition(curPos, true);
}

function setHudEditUI(active) {
  isHudEdit = Boolean(active);
  widgetEl.classList.toggle('hud-editing', isHudEdit);
  hudToolbarEl.hidden = !isHudEdit;
}

function setStealthHiddenUI(hidden) {
  isStealthHidden = Boolean(hidden);
  const hideStyle = (currentSettings && currentSettings.window && currentSettings.window.hideStyle) === 'pill' ? 'pill' : 'disc';
  document.body.classList.toggle('is-stealth-stage', isStealthHidden);
  widgetEl.classList.toggle('is-stealth', isStealthHidden);
  widgetEl.dataset.hideStyle = hideStyle;
  if (isStealthHidden) {
    widgetEl.title = 'Double-click to restore Notch (Ctrl+Shift+H)';
  } else {
    widgetEl.removeAttribute('title');
  }
}

function renderLyricsAtPosition(posMs, forceRender = false) {
  updateProgressBars(posMs);
  if (!currentLyrics) return;

  if (currentLyrics.trackKey && lastRenderedTrackKey !== currentLyrics.trackKey) {
    lastRenderedTrackKey = currentLyrics.trackKey;
    builtSpotifyTrackKey = '';
    lastRenderedLineIdx = -99;
    lastRenderedWordIdx = -99;
    compactWordSpans = [];
    expandedWordSpans = [];
    activeWordTimings = null;
    forceRender = true;
  }

  if (currentLyrics.status === 'loading') {
    if (forceRender) {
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
    if (currentLyrics.plainLyrics && typeof currentLyrics.plainLyrics === 'string') {
      const firstLines = currentLyrics.plainLyrics
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const dur = currentTrackMeta.durationMs || 0;
      const pIdx = dur > 0 && firstLines.length > 1
        ? Math.max(0, Math.min(firstLines.length - 1, Math.floor((posMs / dur) * firstLines.length)))
        : 0;
      const plainKey = -1000 - pIdx;
      if (forceRender || lastRenderedLineIdx !== plainKey) {
        lastRenderedLineIdx = plainKey;
        compactWordSpans = [];
        expandedWordSpans = [];
        activeWordTimings = null;
        prevLineEl.textContent = pIdx > 0 ? firstLines[pIdx - 1] : '';
        currentLineEl.textContent = firstLines[pIdx] || 'Unsynced lyrics';
        nextLineEl.textContent = firstLines[pIdx + 1] || '';
        expLyricEl.textContent = firstLines[pIdx] || 'Unsynced lyrics';
        expLyricNextEl.textContent = firstLines[pIdx + 1] || '';
        if (forceRender) {
          miniSpotifyFeedEl.textContent = currentLyrics.plainLyrics;
          expSpotifyFeedEl.textContent = currentLyrics.plainLyrics;
        }
      }
      return;
    }

    if (forceRender || lastRenderedLineIdx !== -3) {
      lastRenderedLineIdx = -3;
      compactWordSpans = [];
      expandedWordSpans = [];
      activeWordTimings = null;
      prevLineEl.textContent = '';

      const isRadio = currentTrackMeta.activeOrigin === 'radio';
      const msg = isRadio
        ? `${currentTrackMeta.title} • ${currentTrackMeta.artist}`
        : (currentLyrics.status === 'error' ? 'Lyrics unavailable (offline)' : 'No synced lyrics • Click ⚙ to add');
      currentLineEl.textContent = msg;
      nextLineEl.textContent = currentLyrics.title ? `${currentTrackMeta.title || currentLyrics.title} — ${currentLyrics.artist}` : '';
      expLyricEl.textContent = msg;
      expLyricNextEl.textContent = '';
      miniSpotifyFeedEl.textContent = msg;
      expSpotifyFeedEl.textContent = msg;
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

let lastTickDrawMs = 0;

function startSyncLoop() {
  if (rafId !== null) return;
  const tick = (nowPerfMs) => {
    if (!clock.isPlaying) {
      rafId = null;
      return;
    }
    const minInterval = activeWordTimings ? 16 : 80;
    if (nowPerfMs - lastTickDrawMs >= minInterval) {
      lastTickDrawMs = nowPerfMs;
      renderLyricsAtPosition(clock.getPositionMs(nowPerfMs), false);
    }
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
    playbackLockUntilMs = 0;
    setPlayUI(false);
    renderPlaceholderLyrics();
    return;
  }

  if (msg.type === 'PLAYBACK_STATE' && msg.payload) {
    const { title, artist, artworkUrl, durationMs, positionMs, isPlaying, playbackRate, volume, muted, shuffle, repeat, activeOrigin } = msg.payload;
    currentTrackMeta = { title, artist, artworkUrl: artworkUrl || '', durationMs: durationMs || 0, activeOrigin: activeOrigin || 'none' };

    const trackKey = `${artist || ''}|${title || ''}`;
    if (isPlaying && title && trackKey !== lastNotchTrackKey) {
      lastNotchTrackKey = trackKey;
      showIslandToast({
        label: artist ? `${title} — ${artist}` : title,
        valueText: activeOrigin === 'radio' ? 'LIVE' : '',
        durationMs: 2200
      });
    }

    const rawPlaying = Boolean(isPlaying);
    const effectivePlaying =
      performance.now() < playbackLockUntilMs && rawPlaying !== lockedPlayingState
        ? lockedPlayingState
        : rawPlaying;
    if (rawPlaying === lockedPlayingState) {
      playbackLockUntilMs = 0;
    }

    setPlayUI(effectivePlaying);
    miniTitleEl.textContent = title || 'Unknown';
    miniArtistEl.textContent = artist || '';
    expTitleEl.textContent = title || 'Unknown';
    expArtistEl.textContent = artist || '';

    if (activeOrigin === 'radio' && (!durationMs || durationMs <= 0)) {
      updateProgressBars(0);
    }

    btnRepeat.classList.toggle('is-on', repeat === 'context' || repeat === 'track');

    const soundTarget = (currentSettings && currentSettings.window && currentSettings.window.soundTarget) || 'system';
    if (soundTarget === 'spotify' && !isScrubbingVol && performance.now() - lastManualVolSetAt > 550) {
      const volRatio = typeof volume === 'number' ? volume : currentVolumeRatio;
      applyVolumeUI(volRatio, Boolean(muted));
    }

    syncArtworkElements(artworkUrl, effectivePlaying);

    const nowPerf = performance.now();
    let effectivePosMs = positionMs;
    if (nowPerf - lastManualSeekAt < 1500 && currentTrackMeta.durationMs > 0) {
      if (Math.abs((positionMs || 0) - manualSeekTargetMs) > 2500) {
        effectivePosMs = clock.getPositionMs(nowPerf);
      } else {
        lastManualSeekAt = 0;
      }
    }
    clock.sync(effectivePosMs, effectivePlaying, playbackRate, nowPerf);

    if (effectivePlaying) {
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

function applySettings(settings, meta = null) {
  if (!settings) return;
  const prevSettings = currentSettings;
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

  // Always show album art squircle in Mini Player & Dynamic Island
  const showMiniArt = true;
  const isVinyl = hud.miniArtShape === 'vinyl';
  miniArtWrapEl.hidden = false;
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

  hudBlockLyricsEl.hidden = isSpotifyView;
  miniSpotifyFeedEl.hidden = !isSpotifyView;
  expLyricsBoxEl.hidden = isSpotifyView;
  expSpotifyFeedEl.hidden = !isSpotifyView;

  widgetEl.classList.toggle('no-border', app.backgroundOpacity < 0.04 && (app.aberrationOpacity ?? 0.85) < 0.04);
  widgetEl.classList.toggle('click-through', isClickThrough);
  const isIslandMode = Boolean(settings.window && settings.window.dynamicIsland);
  const isFixedStage = isIslandMode && !isHudEdit && !isStealthHidden && syncMode !== 'spotify';
  document.body.classList.toggle('is-island-stage', isFixedStage);
  document.body.classList.toggle('is-flush-stage', isFixedStage && settings.window.notchStyle === 'flush');
  widgetEl.classList.toggle('island-mode', isIslandMode);
  widgetEl.classList.toggle('notch-flush', isIslandMode && settings.window.notchStyle === 'flush');
  widgetEl.dataset.hideStyle = (settings.window && settings.window.hideStyle) === 'pill' ? 'pill' : 'disc';
  widgetEl.dataset.shapePreset = (settings.window && settings.window.shapePreset) || 'capsule';
  widgetEl.dataset.animPreset = (app && app.animPreset) || 'crisp';
  widgetEl.dataset.glassTheme = app.glassTheme || 'obsidian';
  widgetEl.dataset.pet = hud.miniPetEnabled === false ? 'off' : 'on';

  if (app.adaptiveAccent === false) {
    document.documentElement.style.setProperty('--accent', '#38bdf8');
    document.documentElement.style.setProperty('--accent-soft', 'rgba(56, 189, 248, 0.24)');
  }

  // Bind Studio Width & Height sliders live to Dynamic Island Notch dimensions (unified with Main)
  const m = meta && meta.islandMetrics;
  const userW = Math.max(220, Math.min(700, Number(settings.window && settings.window.width) || 380));
  const userH = Math.max(44, Math.min(260, Number(settings.window && settings.window.height) || 104));
  const pillIdleW = m ? m.pillIdleW : Math.max(220, Math.min(540, Math.round(userW * 0.72)));
  const pillIdleHoverW = m ? m.pillIdleHoverW : Math.min(620, pillIdleW + 56);
  const pillPlayW = m ? m.pillPlayW : Math.max(240, Math.min(640, Math.round(userW)));
  const pillHoverW = m ? m.pillHoverW : Math.min(680, pillPlayW + 58);
  const pillH = m ? m.pillH : Math.max(40, Math.min(92, Math.round(44 + (userH - 104) * 0.28)));
  const pillPlayH = m ? m.pillPlayH : Math.min(96, pillH + 2);
  const expW = m ? m.expW : Math.max(420, Math.min(700, Math.round(Math.max(452, userW + 72))));
  const expH = m ? m.expH : Math.max(206, Math.min(320, Math.round(216 + (userH - 104) * 0.65)));
  const rootStyle = document.documentElement.style;
  rootStyle.setProperty('--island-w-idle', `${pillIdleW}px`);
  rootStyle.setProperty('--island-w-idle-hover', `${pillIdleHoverW}px`);
  rootStyle.setProperty('--island-w-playing', `${pillPlayW}px`);
  rootStyle.setProperty('--island-w-hover', `${pillHoverW}px`);
  rootStyle.setProperty('--island-h', `${pillH}px`);
  rootStyle.setProperty('--island-h-playing', `${pillPlayH}px`);
  rootStyle.setProperty('--island-exp-w', `${expW}px`);
  rootStyle.setProperty('--island-exp-h', `${expH}px`);

  if (typeof lyr.timingOffsetMs === 'number') {
    clock.setTimingOffset(lyr.timingOffsetMs);
  }

  const lyricLayoutChanged =
    !prevSettings ||
    prevSettings.lyrics.syncMode !== lyr.syncMode ||
    prevSettings.lyrics.timingOffsetMs !== lyr.timingOffsetMs ||
    prevSettings.appearance.showPreviousLine !== app.showPreviousLine ||
    prevSettings.appearance.showNextLine !== app.showNextLine;

  if (lyricLayoutChanged) {
    renderLyricsAtPosition(clock.getPositionMs(performance.now()), true);
  }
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
      const targetMs = currentTrackMeta.durationMs * ratio;
      lastManualSeekAt = performance.now();
      manualSeekTargetMs = targetMs;
      clock.sync(targetMs, clock.isPlaying, clock.playbackRate, performance.now());
      updateProgressBars(targetMs);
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
    if (isStealthHidden && window.lyricFloatAPI.toggleVisibility) {
      window.lyricFloatAPI.toggleVisibility();
      return;
    }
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
    const wasDragging = dragging;
    activePointerId = null;
    interactionMode = null;
    dragging = false;
    if (wasDragging && window.lyricFloatAPI.endDrag) {
      window.lyricFloatAPI.endDrag();
    }
  };
  widgetEl.addEventListener('pointerup', endDrag);
  widgetEl.addEventListener('pointercancel', endDrag);

  let sheenPending = false;
  let lastSheenX = 0;
  let lastSheenY = 0;
  widgetEl.addEventListener('pointermove', (e) => {
    if (!isExpanded) return;
    lastSheenX = e.clientX;
    lastSheenY = e.clientY;
    if (sheenPending) return;
    sheenPending = true;
    requestAnimationFrame(() => {
      sheenPending = false;
      const r = widgetEl.getBoundingClientRect();
      widgetEl.style.setProperty('--mx', `${(lastSheenX - r.left).toFixed(1)}px`);
      widgetEl.style.setProperty('--my', `${(lastSheenY - r.top).toFixed(1)}px`);
    });
  });

  widgetEl.addEventListener('mouseenter', () => {
    if (window.lyricFloatAPI.setNotchHover) window.lyricFloatAPI.setNotchHover(true);
    if (window.lyricFloatAPI.setIslandPointer) window.lyricFloatAPI.setIslandPointer(true);
  });
  widgetEl.addEventListener('mouseleave', () => {
    if (window.lyricFloatAPI.setNotchHover) window.lyricFloatAPI.setNotchHover(false);
    if (window.lyricFloatAPI.setIslandPointer) window.lyricFloatAPI.setIslandPointer(false);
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
      iconType: 'volume',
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

  if (btnCollapseExp) {
    btnCollapseExp.addEventListener('click', (e) => {
      e.stopPropagation();
      window.lyricFloatAPI.setExpanded(false);
    });
  }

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
  bindControlBtn(btnPrev, 'PREV');
  playPauseBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (playPauseBtn.disabled) return;
    try { spawnButtonRipple(playPauseBtn, e.clientX, e.clientY); } catch {}
    const targetPlaying = playPauseBtn.dataset.playing !== 'true';
    playPauseBtn.disabled = true;
    lockedPlayingState = targetPlaying;
    playbackLockUntilMs = performance.now() + 1200;
    setPlayUI(targetPlaying);
    syncArtworkElements(currentTrackMeta.artworkUrl, targetPlaying);
    clock.sync(clock.getPositionMs(performance.now()), targetPlaying, clock.playbackRate, performance.now());
    try {
      const res = await window.lyricFloatAPI.sendMediaCommand('TOGGLE_PLAY');
      if (res && res.ok === false) {
        playbackLockUntilMs = 0;
        setPlayUI(false);
        syncArtworkElements(currentTrackMeta.artworkUrl, false);
        clock.sync(clock.getPositionMs(performance.now()), false, clock.playbackRate, performance.now());
        if (res.reason === 'NO_ACTIVE_SESSION') {
          expArtistEl.textContent = 'No active media player found';
        }
      }
    } finally {
      playPauseBtn.disabled = false;
    }
  });
  bindControlBtn(btnNext, 'NEXT');
  bindControlBtn(btnRepeat, 'REPEAT');
}

async function init() {
  renderPlaceholderLyrics();
  setupInteractions();
  setupSeekSlider();
  setupVolumeController();
  setupHudBlockSorting();

  const initialSettings = await window.lyricFloatAPI.getSettings();
  applySettings(initialSettings);

  const curState = await window.lyricFloatAPI.getCurrentLyricsState();
  if (curState) {
    setExpandedUI(Boolean(curState.expanded));
    setHudEditUI(Boolean(curState.hudEdit));
    setStealthHiddenUI(Boolean(curState.hidden));
    if (curState.audio) {
      lastNotchVolBucket = curState.audio.muted ? 0 : Math.round((curState.audio.volume ?? 1) * 100);
      applyVolumeUI(curState.audio.volume, curState.audio.muted);
    }
    if (curState.playback) {
      handlePlaybackMessage({ v: 1, type: 'PLAYBACK_STATE', payload: curState.playback });
    }
    if (curState.lyrics) {
      handleLyricsLoaded(curState.lyrics);
    }
  }

  window.lyricFloatAPI.onSettingsUpdated((s) => applySettings(s));
  window.lyricFloatAPI.onExpandedChanged(setExpandedUI);
  if (window.lyricFloatAPI.onHiddenChanged) {
    window.lyricFloatAPI.onHiddenChanged(setStealthHiddenUI);
  }
  if (btnHideWidget && window.lyricFloatAPI.hideWidget) {
    btnHideWidget.addEventListener('click', (e) => {
      e.stopPropagation();
      window.lyricFloatAPI.hideWidget();
    });
  }

  const btnWatchVideo = document.getElementById('btn-watch-video');
  if (btnWatchVideo && window.lyricFloatAPI.toggleVideoPlayer) {
    btnWatchVideo.addEventListener('click', (e) => {
      e.stopPropagation();
      window.lyricFloatAPI.toggleVideoPlayer();
    });
  }

  const btnQuickSearch = document.getElementById('btn-quick-search');
  const qsBar = document.getElementById('quick-search-bar');
  const qsInput = document.getElementById('qs-input');
  const qsGo = document.getElementById('qs-go');
  const qsClose = document.getElementById('qs-close');
  let selectedSearchPlatform = 'spotify';

  const toggleQuickSearch = (forceOpen = null) => {
    if (!qsBar) return;
    const next = typeof forceOpen === 'boolean' ? forceOpen : qsBar.hidden;
    qsBar.hidden = !next;
    if (next && qsInput) {
      setTimeout(() => qsInput.focus(), 40);
    }
  };
  const submitQuickSearch = () => {
    if (!qsInput || !window.lyricFloatAPI.quickSearch) return;
    const q = qsInput.value.trim();
    if (!q) return;
    window.lyricFloatAPI.quickSearch(q, selectedSearchPlatform);
    qsInput.value = '';
    toggleQuickSearch(false);
  };
  if (btnQuickSearch) {
    btnQuickSearch.addEventListener('click', (e) => {
      e.stopPropagation();
      if (window.lyricFloatAPI.toggleQuickSearch) {
        window.lyricFloatAPI.toggleQuickSearch();
      } else {
        toggleQuickSearch();
      }
    });
  }
  if (qsClose) qsClose.addEventListener('click', (e) => { e.stopPropagation(); toggleQuickSearch(false); });
  if (qsGo) qsGo.addEventListener('click', (e) => { e.stopPropagation(); submitQuickSearch(); });
  if (qsInput) {
    qsInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') submitQuickSearch();
      else if (e.key === 'Escape') toggleQuickSearch(false);
    });
  }
  document.querySelectorAll('#qs-platforms .qs-plat').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      selectedSearchPlatform = btn.dataset.plat || 'spotify';
      document.querySelectorAll('#qs-platforms .qs-plat').forEach((b) => b.classList.toggle('is-active', b === btn));
    });
  });
  if (window.lyricFloatAPI.onQuickSearchToggle) {
    window.lyricFloatAPI.onQuickSearchToggle(() => toggleQuickSearch(true));
  }

  window.lyricFloatAPI.onHudEditChanged(setHudEditUI);
  window.lyricFloatAPI.onPlaybackState(handlePlaybackMessage);
  window.lyricFloatAPI.onLyricsLoaded(handleLyricsLoaded);
  if (window.lyricFloatAPI.onAudioState) {
    window.lyricFloatAPI.onAudioState((audio) => {
      const bucket = audio.muted ? 0 : Math.round((audio.volume ?? 1) * 100);
      if (lastNotchVolBucket !== -1 && bucket !== lastNotchVolBucket) {
        showIslandToast({
          iconType: 'volume',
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
      updateProgressBars(0);
    }
  });

  radioAudio.addEventListener('pause', () => {
    if (!radioShouldPlay && currentTrackMeta.activeOrigin === 'radio') {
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
        updateProgressBars(0);
        if (currentRadioStationId !== cmd.stationId || radioAudio.src !== cmd.url) {
          currentRadioStationId = cmd.stationId || '';
          radioAudio.src = cmd.url;
        }
        radioAudio.play().catch(() => {});
      } else if (cmd.action === 'pause') {
        radioShouldPlay = false;
        radioAudio.pause();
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

  // V2 Owl Peekaboo Pet Controller
  const peekabooEl = document.getElementById('peekaboo-pet');
  let petTimer = null;
  const triggerPetPeek = () => {
    if (!peekabooEl) return;
    peekabooEl.classList.add('is-peeking');
    if (petTimer) clearTimeout(petTimer);
    petTimer = setTimeout(() => {
      peekabooEl.classList.remove('is-peeking');
    }, 2600);
  };
  if (peekabooEl) {
    peekabooEl.addEventListener('click', (e) => {
      e.stopPropagation();
      triggerPetPeek();
    });
    setInterval(() => {
      if (isExpanded && !isStealthHidden && widgetEl.dataset.pet !== 'off' && !widgetEl.classList.contains('is-dormant')) {
        triggerPetPeek();
      }
    }, 15000);
  }

  if (window.lyricFloatAPI.onUpdateState) {
    window.lyricFloatAPI.onUpdateState((u) => {
      if (u && u.status === 'downloaded') {
        showIslandToast({
          iconType: 'update',
          label: `Update v${u.latestVersion} Ready`,
          valueText: 'Studio',
          durationMs: 4200
        });
      }
    });
  }

  for (const btn of document.querySelectorAll('.exp-btn')) {
    btn.addEventListener('pointerdown', () => {
      springAnimate(btn, { transform: ['scale(1)', 'scale(0.91)'] }, { stiffness: 560, damping: 28 });
    });
    const releaseBtn = () => {
      springAnimate(btn, { transform: ['scale(0.91)', 'scale(1)'] }, { stiffness: 460, damping: 26 });
    };
    btn.addEventListener('pointerup', releaseBtn);
    btn.addEventListener('pointercancel', releaseBtn);
  }

  const glassLensEl = document.getElementById('glass-lens');
  if (glassLensEl && window.LiquidGlass) {
    let lastGlassExpanded = widgetEl.classList.contains('is-expanded');
    const syncGlassMode = () => {
      return lastGlassExpanded
        ? { refraction: 70, bezel: 40, blur: 1.5, saturation: 1.5, aberration: 0.1 }
        : { refraction: 64, bezel: 20, blur: 1.5, saturation: 1.5, aberration: 0.1 };
    };
    window.__lfLiquidGlass = window.LiquidGlass.apply(glassLensEl, syncGlassMode());
    const glassMo = new MutationObserver(() => {
      const nextExpanded = widgetEl.classList.contains('is-expanded');
      if (nextExpanded === lastGlassExpanded) return;
      lastGlassExpanded = nextExpanded;
      window.__lfLiquidGlass.update(syncGlassMode());
    });
    glassMo.observe(widgetEl, { attributes: true, attributeFilter: ['class'] });
  }
}

init();
