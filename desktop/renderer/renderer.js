'use strict';

const { findActiveIndex, PlaybackClock } = window.LyricSync;
const { paintAmbient } = window.LyricAmbient;
const api = window.lyricFloatAPI;

const $ = (id) => document.getElementById(id);
const playerEl = $('player');
const surfaceEl = $('surface');
const dropEl = $('drop');
const viewEls = [...document.querySelectorAll('.view')];
const coverEls = [...document.querySelectorAll('.cover-img')];
const playBtns = [...document.querySelectorAll('[data-play]')];

const pillLineEl = $('pill-line');
const noticeEl = $('notice');
const titleEl = $('title');
const artistEl = $('artist');
const lyricsEl = $('lyrics');
const lineEls = { pill: pillLineEl, notch: $('notch-line'), card: $('card-line') };
const cardLineEl = $('card-line');
const cardNextEl = $('card-next');
const feedEl = $('feed');
const posEl = $('pos');
const durEl = $('dur');
const seekEl = $('seek');
const volumeEl = $('volume');

const clock = new PlaybackClock();
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const artworkCanvas = Object.assign(document.createElement('canvas'), { width: 128, height: 96 });

let settings = null;
let syncMode = 'word'; // 'word' | 'line' | 'spotify'
let view = 'pill'; // 'pill' | 'card', or 'notch' | 'disc' while hidden
let track = { title: '', artist: '', artworkUrl: '', durationMs: 0, activeOrigin: 'none' };
let lyrics = null;

const stage = window.GlassStage.createStage($('glass'), placeOnGlass);

/* ---------- Glass and views ---------- */

let layout = null;
let dropBox = null;

/** Keeps the page's content on the moving glass, using only transforms and a clip. */
function placeOnGlass(main, drop) {
  if (!layout) return;
  const { stage: size } = layout;
  const right = size.w - main.x - main.w;
  const bottom = size.h - main.y - main.h;
  surfaceEl.style.clipPath = `inset(${main.y.toFixed(1)}px ${right.toFixed(1)}px ${bottom.toFixed(1)}px ${main.x.toFixed(1)}px round ${main.r.toFixed(1)}px)`;
  const { content } = layout;
  // Attached glass runs on past the top of the screen
  const top = Math.max(0, main.y);
  const height = main.y + main.h - top;
  // Swelling a little takes the content along; growing into the open player doesn't
  const more = Math.max(0, height / content.h - 1);
  const swell = view === 'pill' ? more * Math.max(0, Math.min(1, (0.4 - more) * 5)) : 0;
  for (const el of viewEls) {
    if (!el.classList.contains('is-active')) continue;
    // Content rides on the glass's centre line and hangs from its top edge; the disc keeps to the middle
    const dx = main.x + main.w / 2 - (layout.main.x + layout.main.w / 2);
    const middle = view === 'disc' ? (height - content.h) / 2 : (swell * content.h) / 2;
    el.style.translate = `${dx.toFixed(1)}px ${(top - content.y + middle).toFixed(1)}px`;
    el.style.scale = swell > 0.001 ? (1 + swell * 0.4).toFixed(4) : '';
  }
  if (!drop && !layout.drop) dropEl.classList.remove('is-active');
  if (drop && dropEl.dataset.kind === 'play') {
    const { x, y, w, h } = dropBox;
    // 0 while the button is still inside the pill, 1 once it has come off. The icon turns and grows with it
    const out = Math.max(0, Math.min(1.08, (drop.x - main.x - main.w + 22) / 32));
    dropEl.style.transform = `translate(${(drop.x + drop.w / 2 - x - w / 2).toFixed(1)}px, ${(drop.y + drop.h / 2 - y - h / 2).toFixed(1)}px) rotate(${((out - 1) * 100).toFixed(1)}deg) scale(${(drop.h / h * (0.5 + 0.5 * out)).toFixed(3)})`;
    dropEl.style.opacity = Math.min(1, out * 1.4).toFixed(2);
  } else if (drop && layout.drop) {
    const { x, y, w, h } = layout.drop;
    const scale = Math.min(1, drop.h / h);
    dropEl.style.transform = `translate(${(drop.x + drop.w / 2 - x - w / 2).toFixed(1)}px, ${(drop.y + drop.h / 2 - y - h / 2).toFixed(1)}px) scale(${scale.toFixed(3)})`;
    // Its buttons appear once most of it is out of the glass
    const away = Math.hypot(drop.x + drop.w / 2 - x - w / 2, drop.y + drop.h / 2 - y - h / 2);
    dropEl.style.opacity = Math.max(0, Math.min(1, 1.2 - away / 22)).toFixed(2);
  }
}

function placeBox(el, box) {
  el.style.left = `${box.x}px`;
  el.style.top = `${box.y}px`;
  el.style.width = `${box.w}px`;
  el.style.height = `${box.h}px`;
}

function applyLayout(next) {
  layout = next;
  const viewChanged = view !== next.view;
  view = next.view;
  playerEl.dataset.view = view;
  for (const el of viewEls) {
    const active = el.dataset.view === view;
    el.classList.toggle('is-active', active);
    if (active) placeBox(el, next.content);
  }
  // The play button stays to shrink back into the pill; placeOnGlass() takes it away at the end
  const melts = !next.drop && !viewChanged && view === 'pill' && dropEl.classList.contains('is-active');
  dropEl.classList.toggle('is-active', Boolean(next.drop) || melts);
  dropEl.classList.toggle('is-leaving', melts);
  dropEl.dataset.kind = view === 'card' ? 'volume' : 'play';
  if (next.drop) {
    dropBox = next.drop;
    placeBox(dropEl, dropBox);
  }
  stage.setLayout(next);
  if (viewChanged) {
    hideNotice();
    renderLyrics(true);
  }
}

/* ---------- Bars and sliders ---------- */

// Skips repeat writes: even an unchanged value makes the browser recheck styles
const lastRatios = new WeakMap();

/** Bars scale and knobs slide on a rail, so moving them never triggers layout. */
function setBar(el, ratio) {
  const value = Math.max(0, Math.min(1, ratio || 0)).toFixed(4);
  if (lastRatios.get(el) === value) return;
  lastRatios.set(el, value);
  const fill = el.querySelector('.fill');
  const rail = el.querySelector('.knob-rail');
  fill.style.transform = `scaleX(${value})`;
  if (rail) rail.style.transform = `translateX(${(value * 100).toFixed(2)}%)`;
}

function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

/** Calls onMove(ratio, isFinal) while the pointer drags along the slider. */
function makeSlider(el, onMove) {
  let dragging = false;
  const ratioAt = (e) => {
    const rect = el.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
  };
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    dragging = true;
    el.classList.add('is-dragging');
    el.setPointerCapture(e.pointerId);
    onMove(ratioAt(e), false);
  });
  el.addEventListener('pointermove', (e) => {
    if (dragging) onMove(ratioAt(e), false);
  });
  const end = (e) => {
    if (!dragging) return;
    dragging = false;
    el.classList.remove('is-dragging');
    onMove(ratioAt(e), true);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  return { isDragging: () => dragging };
}

/* ---------- Position ---------- */

let seekSlider = null;
let lastSeekAt = -Infinity;
let seekTargetMs = 0;

function formatMs(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function seekTo(ms) {
  if (track.durationMs <= 0) return;
  seekTargetMs = Math.max(0, Math.min(track.durationMs, ms));
  lastSeekAt = performance.now();
  clock.sync(seekTargetMs, clock.isPlaying, clock.playbackRate, lastSeekAt);
  api.sendMediaCommand('SEEK_RATIO', seekTargetMs / track.durationMs);
  renderLyrics(true);
}

function showPosition(ms) {
  if (view !== 'card' || (seekSlider && seekSlider.isDragging())) return;
  if (track.activeOrigin === 'radio' && track.durationMs <= 0) {
    setText(posEl, clock.isPlaying ? 'Live' : 'Paused');
    setText(durEl, '');
    setBar(seekEl, clock.isPlaying ? 1 : 0);
    return;
  }
  const at = Math.max(0, Math.min(track.durationMs, ms));
  setText(posEl, formatMs(at));
  setText(durEl, formatMs(track.durationMs));
  setBar(seekEl, track.durationMs > 0 ? at / track.durationMs : 0);
}

function setupSeek() {
  seekSlider = makeSlider(seekEl, (ratio, isFinal) => {
    setBar(seekEl, ratio);
    setText(posEl, formatMs(track.durationMs * ratio));
    if (isFinal) seekTo(track.durationMs * ratio);
  });
}

/* ---------- Volume ---------- */

let volume = 1;
let muted = false;
let volumeSlider = null;
let lastVolumeSetAt = -Infinity;
let lastVolumeSentAt = 0;
let shownVolume = -1;

function showVolume(nextVolume, nextMuted) {
  volume = Math.max(0, Math.min(1, Number.isFinite(nextVolume) ? nextVolume : 1));
  muted = Boolean(nextMuted);
  setBar(volumeEl, muted ? 0 : volume);
  $('btn-mute').classList.toggle('is-muted', muted || volume === 0);
}

function setVolume(next, isFinal = true) {
  const now = performance.now();
  lastVolumeSetAt = now;
  showVolume(next, next === 0);
  if (!isFinal && now - lastVolumeSentAt < 36) return;
  lastVolumeSentAt = now;
  api.sendMediaCommand('SET_VOLUME', volume);
}

function nudgeVolume(e) {
  e.preventDefault();
  setVolume((muted ? 0 : volume) + (e.deltaY < 0 ? 0.05 : -0.05));
  showNotice({ label: 'Volume', ratio: volume, value: `${Math.round(volume * 100)}%`, ms: 1500 });
}

function setupVolume() {
  volumeSlider = makeSlider(volumeEl, setVolume);
  playerEl.addEventListener('wheel', (e) => {
    // The scrolling lyrics keep their own wheel
    if (!e.target.closest('.feed')) nudgeVolume(e);
  }, { passive: false });
  $('btn-mute').addEventListener('click', () => {
    lastVolumeSetAt = performance.now();
    showVolume(volume, !muted);
    api.sendMediaCommand('TOGGLE_MUTE');
  });
}

function handleAudioState(audio) {
  const level = audio.muted ? 0 : Math.round((audio.volume ?? 1) * 100);
  if (shownVolume !== -1 && level !== shownVolume) {
    showNotice({ label: audio.muted ? 'Muted' : 'Volume', ratio: level / 100, value: `${level}%`, ms: 1500 });
  }
  shownVolume = level;
  if (!volumeSlider.isDragging() && performance.now() - lastVolumeSetAt > 350) showVolume(audio.volume, audio.muted);
}

/* ---------- Short notices on the closed player ---------- */

let noticeTimer = 0;

function showNotice({ label, ratio = null, value = '', ms }) {
  if (view !== 'pill') return;
  clearTimeout(noticeTimer);
  setText($('notice-label'), label);
  setText($('notice-value'), value);
  $('notice-bar').hidden = ratio === null;
  if (ratio !== null) $('notice-fill').style.transform = `scaleX(${ratio.toFixed(3)})`;
  noticeEl.hidden = false;
  playerEl.classList.add('has-notice');
  noticeTimer = setTimeout(hideNotice, ms);
}

function hideNotice() {
  clearTimeout(noticeTimer);
  playerEl.classList.remove('has-notice');
  noticeEl.hidden = true;
}

/* ---------- Lyrics ---------- */

let lineKey = '';
let lineWords = null;
let wordSpans = [];
let activeWord = -1;
let feedKey = '';
let feedLines = [];
const wordTimings = new WeakMap();

/** Lines without word times get them estimated from word length. */
function getEffectiveWords(line) {
  if (syncMode !== 'word') return null;
  if (Array.isArray(line.words) && line.words.length > 0) return line.words;

  if (wordTimings.has(line)) return wordTimings.get(line);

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

  wordTimings.set(line, built);
  return built;
}

function fillLine(el, text, words) {
  el.textContent = '';
  if (!words) {
    el.textContent = text;
    return [];
  }
  return words.map((w) => {
    const span = document.createElement('span');
    span.className = 'word';
    span.textContent = w.text;
    el.append(span, ' ');
    return span;
  });
}

function slideIn(el, distance) {
  if (reducedMotion.matches) return;
  el.animate(
    [{ opacity: 0, transform: `translateY(${distance}px)` }, { opacity: 1, transform: 'none' }],
    { duration: 460, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
  );
}

/** Shows one line in whichever view is open. The same key again changes nothing. */
function showLine(key, text, next = '', words = null) {
  const fullKey = `${view}|${key}`;
  if (fullKey === lineKey) return;
  const isNew = lineKey !== '';
  lineKey = fullKey;
  lineWords = words;
  activeWord = -1;
  const target = lineEls[view];
  wordSpans = fillLine(target, text, words);
  if (view === 'card') setText(cardNextEl, next);
  if (!isNew) return;
  slideIn(target, view === 'card' ? 18 : 10);
  if (view === 'card') slideIn(cardNextEl, 18);
}

function markWords(ms) {
  if (!lineWords) return;
  const index = findActiveIndex(lineWords, ms);
  if (index === activeWord) return;
  activeWord = index;
  wordSpans.forEach((span, i) => {
    span.className = i < index ? 'word is-sung' : i === index ? 'word is-sung is-now' : 'word';
  });
}

function showFeed(index) {
  const key = `${lyrics.trackKey}|${lyrics.lines.length}|${lyrics.customEdited ? 1 : 0}`;
  if (key !== feedKey) {
    feedKey = key;
    feedLines = lyrics.lines.map((line) => {
      const el = document.createElement('div');
      el.className = 'feed-line';
      el.textContent = line.text;
      el.addEventListener('click', () => seekTo(line.startTimeMs));
      return el;
    });
    feedEl.replaceChildren(...feedLines);
  }
  if (`feed|${index}` === lineKey) return;
  lineKey = `feed|${index}`;
  feedLines.forEach((el, i) => {
    el.classList.toggle('is-past', i < index);
    el.classList.toggle('is-now', i === index);
  });
  const now = feedLines[Math.max(0, index)];
  if (now) {
    feedEl.scrollTo({
      top: now.offsetTop - (feedEl.clientHeight - now.offsetHeight) / 2,
      behavior: reducedMotion.matches ? 'auto' : 'smooth'
    });
  }
}

function messageForMissingLyrics() {
  if (!lyrics) return track.title ? `${track.title} · ${track.artist}` : 'Play any song';
  if (lyrics.status === 'loading') return track.title || 'Finding lyrics';
  if (lyrics.instrumental) return 'Instrumental';
  if (track.activeOrigin === 'radio') return `${track.title} · ${track.artist}`;
  if (lyrics.status === 'error') return navigator.onLine ? 'Lyrics are not loading, trying again' : 'Lyrics unavailable while offline';
  return track.title || 'No lyrics for this song';
}

function detailForMissingLyrics() {
  if (!lyrics || lyrics.instrumental || track.activeOrigin === 'radio') return '';
  if (lyrics.status === 'loading') return 'Finding lyrics';
  return lyrics.status === 'error' ? '' : 'No synced lyrics. You can add them in Settings.';
}

function renderLyrics(force = false) {
  const ms = clock.getPositionMs(performance.now());
  showPosition(ms);
  if (!lineEls[view]) return;
  if (force) lineKey = '';

  const lines = (lyrics && lyrics.lines) || [];
  const synced = lines.length > 0 && !lyrics.instrumental && lyrics.status !== 'loading';
  const asFeed = view === 'card' && syncMode === 'spotify' && synced;
  feedEl.hidden = !asFeed;
  lyricsEl.hidden = asFeed;

  if (synced) {
    const index = findActiveIndex(lines, ms);
    if (asFeed) {
      showFeed(index);
      return;
    }
    if (index < 0) {
      showLine('intro', '♪', lines[0].text);
      return;
    }
    const next = lines[index + 1] ? lines[index + 1].text : '';
    showLine(`${lyrics.trackKey}|${index}`, lines[index].text || '♪', next, getEffectiveWords(lines[index]));
    markWords(ms);
    return;
  }

  const plain = lyrics && !lyrics.instrumental && typeof lyrics.plainLyrics === 'string'
    ? lyrics.plainLyrics.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    : [];
  if (plain.length && lyrics.status !== 'loading') {
    // Without times, the song's progress is the best guess at the current line
    const at = track.durationMs > 0 ? Math.floor((ms / track.durationMs) * plain.length) : 0;
    const index = Math.max(0, Math.min(plain.length - 1, at));
    showLine(`plain|${index}`, plain[index], plain[index + 1] || '');
    return;
  }
  const message = messageForMissingLyrics();
  showLine(`message|${message}`, message, detailForMissingLyrics());
}

let syncTimer = 0;

// A timer rather than requestAnimationFrame: lyrics need about 30 updates a second, and
// an idle frame callback would redraw at the screen's rate.
function runSync() {
  clearTimeout(syncTimer);
  syncTimer = 0;
  renderLyrics();
  if (!clock.isPlaying) return;
  syncTimer = setTimeout(runSync, msToNextChange());
}

/** Closed, only words and lines change, so it waits for the next one. Open, the seek bar glides. */
function msToNextChange() {
  if (view === 'card') return 33;
  const now = clock.getPositionMs(performance.now());
  let next = Infinity;
  const word = lineWords && lineWords[activeWord + 1];
  if (word) next = word.startTimeMs;
  if (lyrics && lyrics.lines && lyrics.lines.length) {
    const line = lyrics.lines[findActiveIndex(lyrics.lines, now) + 1];
    if (line) next = Math.min(next, line.startTimeMs);
  }
  return Math.max(8, Math.min(250, (next - now) / clock.playbackRate));
}

/* ---------- Song ---------- */

let playLockUntil = 0;
let lockedPlaying = false;
let announcedTrack = '';

function showPlaying(playing) {
  playerEl.classList.toggle('is-playing', playing);
  for (const btn of playBtns) btn.setAttribute('aria-pressed', String(playing));
}

function showArtwork(url) {
  if (url === track.artworkUrl && url !== '') return;
  if (!url) {
    for (const el of coverEls) el.hidden = true;
    paintAmbient(artworkCanvas, null);
    stage.setArtwork(artworkCanvas);
    return;
  }
  for (const el of coverEls) {
    el.onload = () => { el.hidden = false; };
    // No cover is better than the last song's
    el.onerror = () => { el.hidden = true; };
    el.src = url;
  }
  // Only covers served with CORS may be drawn by the lens; others keep the last colours
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    if (track.artworkUrl !== url) return;
    paintAmbient(artworkCanvas, img);
    stage.setArtwork(artworkCanvas);
  };
  img.src = url;
}

function resetPlayer() {
  clock.reset();
  lyrics = null;
  playLockUntil = 0;
  showArtwork('');
  track = { title: '', artist: '', artworkUrl: '', durationMs: 0, activeOrigin: 'none' };
  setText(titleEl, 'LyricFloat');
  setText(artistEl, 'Play any song');
  showPlaying(false);
  renderLyrics(true);
}

function handlePlayback(msg) {
  if (!msg) return;
  if (msg.type === 'PLAYER_DISCONNECTED') {
    resetPlayer();
    return;
  }
  if (msg.type !== 'PLAYBACK_STATE' || !msg.payload) return;
  const p = msg.payload;
  const now = performance.now();

  // Right after a click the button leads; reports from before it are ignored
  const reported = Boolean(p.isPlaying);
  if (reported === lockedPlaying) playLockUntil = 0;
  const playing = now < playLockUntil ? lockedPlaying : reported;

  // A new song starts its own clock: nothing of the last one's position or seek may linger
  if ((p.title || '') !== track.title || (p.artist || '') !== track.artist) {
    clock.reset();
    lastSeekAt = -Infinity;
  }
  showArtwork(p.artworkUrl || '');
  track = {
    title: p.title || '',
    artist: p.artist || '',
    artworkUrl: p.artworkUrl || '',
    durationMs: p.durationMs || 0,
    activeOrigin: p.activeOrigin || 'none'
  };
  setText(titleEl, track.title || 'Unknown');
  setText(artistEl, track.artist);
  $('btn-repeat').classList.toggle('is-on', p.repeat === 'context' || p.repeat === 'track');
  showPlaying(playing);

  const key = `${track.artist}|${track.title}`;
  if (playing && track.title && key !== announcedTrack) {
    announcedTrack = key;
    showNotice({ label: track.artist ? `${track.title} · ${track.artist}` : track.title, ms: 2200 });
  }

  const followsSong = settings && settings.window.soundTarget === 'spotify';
  if (followsSong && !volumeSlider.isDragging() && now - lastVolumeSetAt > 550) {
    showVolume(typeof p.volume === 'number' ? p.volume : volume, p.muted);
  }

  // The same goes for seeking: an old position must not pull the bar back
  const stale = now - lastSeekAt < 1500 && Math.abs((p.positionMs || 0) - seekTargetMs) > 2500;
  clock.sync(stale ? clock.getPositionMs(now) : p.positionMs, playing, p.playbackRate, now);
  runSync();
}

async function togglePlay() {
  const playing = !playerEl.classList.contains('is-playing');
  const setPlaying = (on) => {
    const now = performance.now();
    showPlaying(on);
    clock.sync(clock.getPositionMs(now), on, clock.playbackRate, now);
    runSync();
  };
  lockedPlaying = playing;
  playLockUntil = performance.now() + 1200;
  setPlaying(playing);
  const res = await api.sendMediaCommand('TOGGLE_PLAY');
  if (res && res.ok === false) {
    playLockUntil = 0;
    setPlaying(false);
    if (res.reason === 'NO_ACTIVE_SESSION') setText(artistEl, 'Nothing is playing yet');
  }
}

/* ---------- Radio ---------- */

/** The built-in radio needs no other app: it plays its streams here. */
function setupRadio() {
  const audio = new Audio();
  audio.preload = 'none';
  let stationId = '';
  let wanted = false;
  audio.addEventListener('error', () => {
    if (!wanted || !stationId) return;
    setTimeout(() => {
      if (wanted) api.reportRadioError(stationId);
    }, 1500);
  });
  api.onRadioCommand((cmd) => {
    if (!cmd) return;
    wanted = cmd.action === 'play' && Boolean(cmd.url);
    if (wanted) {
      if (stationId !== cmd.stationId || audio.src !== cmd.url) {
        stationId = cmd.stationId || '';
        audio.src = cmd.url;
      }
      audio.play().catch(() => {});
      return;
    }
    audio.pause();
    // "Stop" comes with every update from another player, so unload only once
    if (cmd.action === 'stop' && stationId) {
      stationId = '';
      audio.removeAttribute('src');
      audio.load();
    }
  });
}

/* ---------- Pointer ---------- */

function doubleTapAction() {
  api.setExpanded(view !== 'card');
}

function setupPointer() {
  const DRAG_START = 5;
  const DOUBLE_TAP_MS = 380;
  const MAX_TAP_DIST = 14;
  let start = null;
  let dragging = false;
  let captured = false;
  let lastTapAt = 0;
  let lastTapX = 0;
  let lastTapY = 0;

  playerEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !e.target.closest('.view, .drop') || e.target.closest('button, .slider, .feed')) return;
    start = { x: e.screenX, y: e.screenY, pointerId: e.pointerId };
    dragging = false;
    captured = false;
  });
  playerEl.addEventListener('pointermove', (e) => {
    if (!start) return;
    if (!dragging && Math.hypot(e.screenX - start.x, e.screenY - start.y) < DRAG_START) return;
    if (!dragging) {
      dragging = true;
      lastTapAt = 0;
      api.startDrag(start.x, start.y);
      try {
        playerEl.setPointerCapture(start.pointerId);
        captured = true;
      } catch {}
    }
    api.moveDrag(e.screenX, e.screenY);
  });
  const end = (e) => {
    if (!start) return;
    const pointerId = start.pointerId;
    start = null;
    if (captured) {
      captured = false;
      try {
        if (playerEl.hasPointerCapture(pointerId)) playerEl.releasePointerCapture(pointerId);
      } catch {}
    }
    if (dragging) {
      dragging = false;
      lastTapAt = 0;
      api.endDrag();
      return;
    }
    if (e.type !== 'pointerup') return;
    const now = performance.now();
    const isDoubleTap =
      lastTapAt > 0 &&
      now - lastTapAt <= DOUBLE_TAP_MS &&
      Math.hypot(e.screenX - lastTapX, e.screenY - lastTapY) <= MAX_TAP_DIST;
    if (isDoubleTap) {
      lastTapAt = 0;
      doubleTapAction();
    } else {
      lastTapAt = now;
      lastTapX = e.screenX;
      lastTapY = e.screenY;
    }
  };
  playerEl.addEventListener('pointerup', end);
  playerEl.addEventListener('pointercancel', end);

  // The gap between the glass and its drop must not count as leaving
  let leaveTimer = 0;
  document.body.addEventListener('pointerover', (e) => {
    const inside = Boolean(e.target.closest('.view, .drop'));
    clearTimeout(leaveTimer);
    if (inside) api.setHover(true);
    else leaveTimer = setTimeout(() => api.setHover(false), 260);
  });
  document.documentElement.addEventListener('pointerleave', () => {
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => api.setHover(false), 260);
  });

  document.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    api.showContextMenu();
  });
}

function setupButtons() {
  for (const btn of playBtns) btn.addEventListener('click', togglePlay);
  $('btn-prev').addEventListener('click', () => api.sendMediaCommand('PREV'));
  $('btn-next').addEventListener('click', () => api.sendMediaCommand('NEXT'));
  $('btn-repeat').addEventListener('click', () => api.sendMediaCommand('REPEAT'));
  $('btn-search').addEventListener('click', () => api.toggleQuickSearch());
  $('btn-video').addEventListener('click', () => api.toggleVideoPlayer());
  $('btn-close').addEventListener('click', () => api.setExpanded(false));
  $('btn-hide').addEventListener('click', () => api.toggleHidden());
}

/* ---------- Start ---------- */

function applySettings(next) {
  settings = next;
  const { appearance: look, lyrics: words } = next;
  const root = document.documentElement.style;
  root.setProperty('--font-size', `${look.fontSize}px`);
  root.setProperty('--text-align', look.textAlign);
  root.setProperty('--lyric', look.activeColor);
  cardNextEl.hidden = !look.showNextLine;
  stage.setStyle(look.glassStyle);
  const hideLabel = next.window.hidden ? 'Show the full player again' : `Hide as a ${next.window.hideStyle}`;
  $('btn-hide').title = `${hideLabel} (Ctrl+Shift+H)`;
  $('btn-hide').setAttribute('aria-label', hideLabel);
  $('btn-hide').classList.toggle('is-on', next.window.hidden);
  syncMode = words.syncMode;
  clock.setTimingOffset(words.timingOffsetMs);
  renderLyrics(true);
}

/** Draws the open player and the play button once, unseen, so their first real opening has nothing left to prepare. */
function warmUpCard() {
  const cardEl = document.querySelector('.view-card');
  for (const el of [cardEl, dropEl]) el.classList.add('is-warming');
  setTimeout(() => {
    for (const el of [cardEl, dropEl]) el.classList.remove('is-warming');
  }, 250);
}

async function init() {
  setupSeek();
  setupVolume();
  setupRadio();
  setupPointer();
  setupButtons();
  paintAmbient(artworkCanvas, null);
  stage.setArtwork(artworkCanvas);

  api.onLayout(applyLayout);
  api.onBackdrop((backdrop) => stage.setLive(backdrop));
  api.onSettingsUpdated(applySettings);
  api.onPlaybackState(handlePlayback);
  api.onLyricsLoaded((data) => {
    lyrics = data;
    renderLyrics(true);
    runSync();
  });
  api.onAudioState(handleAudioState);
  api.onUpdateState((u) => {
    if (u && u.status === 'downloaded') showNotice({ label: `Version ${u.latestVersion} is ready to install`, ms: 4200 });
  });

  applySettings(await api.getSettings());
  const now = await api.getCurrentLyricsState();
  if (now && now.audio) {
    shownVolume = now.audio.muted ? 0 : Math.round((now.audio.volume ?? 1) * 100);
    showVolume(now.audio.volume, now.audio.muted);
  }
  if (now && now.lyrics) lyrics = now.lyrics;
  if (now && now.playback) handlePlayback({ type: 'PLAYBACK_STATE', payload: now.playback });
  api.ready();
  setTimeout(warmUpCard, 600);
}

init();
