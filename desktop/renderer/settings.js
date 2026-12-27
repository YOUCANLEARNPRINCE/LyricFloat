'use strict';

const { PlaybackClock } = window.LyricSync;
const { paintAmbient } = window.LyricAmbient;
const { slideThumb } = window.LyricGlass;
const api = window.lyricFloatAPI;

const TAB_TITLES = { player: 'Player', lyrics: 'Lyrics', music: 'Music', about: 'About' };

// Every control names the setting it changes, like data-setting="window.size"
const VALUE_LABELS = {
  'appearance.fontSize': (v) => `${v} px`,
  'lyrics.timingOffsetMs': (v) => `${v > 0 ? '+' : ''}${(v / 1000).toFixed(2)} s`
};

const PLAYER_DEFAULTS = {
  window: {
    size: 'medium', dynamicIsland: true, notchStyle: 'island', targetDisplayMode: 'primary', hideStyle: 'disc',
    alwaysOnTop: true, clickThrough: false, hideWhenPaused: false
  },
  appearance: { glassStyle: 'clear', liveGlass: true }
};

const $ = (id) => document.getElementById(id);
const statusEl = $('statusMsg');
const studioLightEl = $('studio-light');
const sbArtEl = $('sb-art');
const sbArtFallbackEl = $('sb-art-fallback');
const sbSongEl = $('sb-song');
const sbArtistEl = $('sb-artist');
const sbSourceEl = $('sb-source');
const edTitleEl = $('ed-track-title');
const edSubEl = $('ed-track-sub');
const lrcInputEl = $('lrcInput');
const stampBtnEl = $('stampBtn');
const btnToggleExpand = $('btnToggleExpand');
const btnToggleHide = $('btnToggleHide');
const segGroups = [...document.querySelectorAll('.seg-group[data-setting]')];
const switchEls = [...document.querySelectorAll('.switch[data-setting]')];
const sliderEls = [...document.querySelectorAll('.hairline-slider[data-setting]')];

const editorClock = new PlaybackClock();
let draggedSlider = null;
let statusTimer = null;
let liveSaveTimer = null;
let loadedEditorTrackKey = '';
let isTypingInEditor = false;

/* ---------- Settings controls ---------- */

function readSetting(settings, path) {
  const [section, key] = path.split('.');
  return settings[section][key];
}

function changeSetting(path, value) {
  const [section, key] = path.split('.');
  api.patchSettingsLive({ [section]: { [key]: value } });
}

function setStatus(text) {
  statusEl.textContent = text;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => { statusEl.textContent = ''; }, 6000);
}

function showSlider(el, value) {
  const { min, max, setting } = el.dataset;
  const ratio = (value - min) / (max - min);
  el.querySelector('.hairline-fill').style.width = `${ratio * 100}%`;
  el.querySelector('.hairline-thumb').style.left = `${ratio * 100}%`;
  el.parentElement.querySelector('.slider-val').textContent = VALUE_LABELS[setting](value);
}

function slideThumbs() {
  for (const group of segGroups) slideThumb(group, group.querySelector('[data-active="true"]'));
  const nav = document.querySelector('.nav');
  slideThumb(nav, nav.querySelector('[data-active="true"]'));
}

function renderSettings(settings) {
  for (const group of segGroups) {
    const value = readSetting(settings, group.dataset.setting);
    for (const btn of group.querySelectorAll('.seg-btn')) {
      const active = btn.dataset.value === value;
      btn.dataset.active = String(active);
      btn.setAttribute('aria-pressed', String(active));
    }
  }
  for (const el of switchEls) {
    const on = String(readSetting(settings, el.dataset.setting));
    el.dataset.on = on;
    el.setAttribute('aria-checked', on);
  }
  for (const el of sliderEls) {
    if (el !== draggedSlider) showSlider(el, readSetting(settings, el.dataset.setting));
  }
  const { activeColor } = settings.appearance;
  for (const btn of document.querySelectorAll('.swatch')) btn.dataset.active = String(btn.dataset.color === activeColor);
  $('customColor').value = activeColor.toLowerCase();
  slideThumbs();
}

function selectTab(name) {
  const tab = TAB_TITLES[name] ? name : 'player';
  $('pageTitle').textContent = TAB_TITLES[tab];
  for (const btn of document.querySelectorAll('.nav-item')) btn.dataset.active = String(btn.dataset.tab === tab);
  for (const pane of document.querySelectorAll('.tab-pane')) pane.hidden = pane.id !== `tab-${tab}`;
  document.querySelector('.scroll-pane').scrollTop = 0;
  slideThumbs();
}

function setupSlider(el) {
  const { setting } = el.dataset;
  const [min, max, step] = [el.dataset.min, el.dataset.max, el.dataset.step].map(Number);
  let sent = null;
  const follow = (e) => {
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const value = Math.round((min + ratio * (max - min)) / step) * step;
    if (value === sent) return;
    sent = value;
    showSlider(el, value);
    changeSetting(setting, value);
  };
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    draggedSlider = el;
    sent = null;
    el.classList.add('dragging');
    el.setPointerCapture(e.pointerId);
    follow(e);
  });
  el.addEventListener('pointermove', (e) => {
    if (draggedSlider === el) follow(e);
  });
  const end = () => {
    draggedSlider = null;
    el.classList.remove('dragging');
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

function setupControls() {
  for (const group of segGroups) {
    group.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (btn) changeSetting(group.dataset.setting, btn.dataset.value);
    });
  }
  for (const el of switchEls) {
    el.addEventListener('click', () => changeSetting(el.dataset.setting, el.dataset.on !== 'true'));
  }
  sliderEls.forEach(setupSlider);
  for (const btn of document.querySelectorAll('.swatch')) {
    btn.addEventListener('click', () => changeSetting('appearance.activeColor', btn.dataset.color));
  }
  $('customColor').addEventListener('input', (e) => changeSetting('appearance.activeColor', e.target.value));
}

/* ---------- Connections and updates ---------- */

function renderHealth(health) {
  $('dot-ext').className = `health-dot ${health.extensionConnected ? 'ok' : ''}`;
  $('desc-ext').textContent = health.extensionConnected
    ? 'Connected'
    : 'Not connected. Choose your browser to add it, then open a music site.';
  $('dot-media').className = `health-dot ${health.windowsMedia ? 'ok' : 'err'}`;
  $('desc-media').textContent = health.windowsMedia
    ? 'Ready. Reads songs from apps such as Spotify and Apple Music.'
    : 'Not running. Restart LyricFloat to try again.';
}

function renderUpdateState(state) {
  if (!state) return;
  $('appVersion').textContent = `Version ${state.currentVersion}`;
  $('desc-update-state').textContent = state.message || `You have version ${state.currentVersion}.`;
  $('rowInstallUpdate').hidden = state.status !== 'downloaded';
  if (state.status === 'downloaded') $('lblUpdateReady').textContent = `Version ${state.latestVersion} is ready`;
}

function setupAppButtons() {
  $('btnInstallUpdate').addEventListener('click', () => api.installDownloadedUpdate());
  $('btnOpenLogs').addEventListener('click', () => api.openLogsFolder());
  $('btnCheckUpdates').addEventListener('click', async () => {
    setStatus('Checking for updates');
    const res = await api.checkForUpdates();
    if (res && res.experiment) setStatus('This experiment does not update itself. New ones appear on GitHub.');
    else if (!res || res.ok === false) setStatus('Could not check for updates. Check your internet connection.');
    else setStatus(res.updateAvailable ? `Version ${res.latestVersion} is available.` : 'You have the latest version.');
  });
  $('clearCacheBtn').addEventListener('click', async () => {
    await api.clearCache();
    setStatus('Saved lyrics cleared');
  });
  $('resetBtn').addEventListener('click', () => {
    api.patchSettingsLive(PLAYER_DEFAULTS);
    api.resetPosition();
    setStatus('Player settings reset');
  });
  for (const btn of document.querySelectorAll('.ext-helper-btn')) {
    btn.addEventListener('click', async () => {
      const res = await api.openExtensionHelper(btn.dataset.browser);
      $('desc-ext').textContent = res && res.ok
        ? 'Turn on Developer mode in the page that opened, then drag the LyricFloat folder into it.'
        : (res && res.error) || 'The extension folder could not be opened.';
    });
  }
}

/* ---------- Lyrics editor ---------- */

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
    edTitleEl.textContent = `${lyricsData.title} · ${lyricsData.artist || ''}`;
  }
  const tag = lyricsData.customEdited ? 'Your edited version' : (lyricsData.syncType === 'word' ? 'Timed by word' : 'Timed by line');
  edSubEl.textContent = lyricsData.status === 'loading' ? 'Finding lyrics' : `${tag}. Changes show in the player as you type.`;

  if (isTypingInEditor && lyricsData.trackKey === loadedEditorTrackKey) return;
  if (lyricsData.status !== 'loading') {
    loadedEditorTrackKey = lyricsData.trackKey || '';
    lrcInputEl.value = typeof lyricsData.rawLrc === 'string' ? lyricsData.rawLrc : '';
  }
}

async function applyCustomLyricsNow(showNotice = false) {
  const res = await api.saveCustomLyrics(lrcInputEl.value);
  if (!res || !res.ok) {
    if (showNotice) setStatus((res && res.error) || 'Could not save lyrics.');
    return;
  }
  const message = res.lineCount > 0 ? `Saved ${res.lineCount} timed lines` : 'Saved. Add times to the lines to make them follow the song.';
  setStatus(message);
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
  changeSetting('lyrics.syncMode', 'line');
  applyCustomLyricsNow(true);
}

function setupEditor() {
  lrcInputEl.addEventListener('focus', () => { isTypingInEditor = true; });
  lrcInputEl.addEventListener('blur', () => { isTypingInEditor = false; });
  lrcInputEl.addEventListener('input', () => {
    isTypingInEditor = true;
    clearTimeout(liveSaveTimer);
    liveSaveTimer = setTimeout(() => applyCustomLyricsNow(false), 180);
  });
  stampBtnEl.addEventListener('click', stampCurrentLine);
  $('convertToLineBtn').addEventListener('click', convertWordTagsToCleanLines);
  $('saveLyricsBtn').addEventListener('click', () => applyCustomLyricsNow(true));
  $('refetchLyricsBtn').addEventListener('click', async () => {
    isTypingInEditor = false;
    loadedEditorTrackKey = '';
    setStatus('Getting the original lyrics');
    const res = await api.refetchLyrics();
    setStatus(res && res.ok ? 'Original lyrics restored' : (res && res.error) || 'Could not get the original lyrics.');
  });
  setInterval(() => {
    if ($('tab-lyrics').hidden) return;
    stampBtnEl.textContent = `Add time ${formatLrcStamp(editorClock.getPositionMs(performance.now()))}`;
  }, 200);
}

/* ---------- Current song ---------- */

function updateSidebarPlayback(p) {
  if (!p) {
    sbSongEl.textContent = 'No song playing';
    sbArtistEl.textContent = '';
    sbSourceEl.textContent = '';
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
      ? p.source || 'Radio'
      : 'Browser';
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

function showPlayback(p) {
  updateSidebarPlayback(p);
  edTitleEl.textContent = p ? `${p.title} · ${p.artist}` : 'No song playing';
  if (p) editorClock.sync(p.positionMs, p.isPlaying, p.playbackRate, performance.now());
  else editorClock.reset();
}

function showExpanded(expanded) {
  btnToggleExpand.textContent = expanded ? 'Close player' : 'Open player';
}

function showHidden(hidden) {
  btnToggleHide.textContent = hidden ? 'Show player' : 'Hide player';
}

async function init() {
  sbArtEl.addEventListener('load', () => paintAmbient(studioLightEl, sbArtEl));
  paintAmbient(studioLightEl, null);
  setupControls();
  setupAppButtons();
  setupEditor();
  for (const btn of document.querySelectorAll('.nav-item')) btn.addEventListener('click', () => selectTab(btn.dataset.tab));
  $('closeBtn').addEventListener('click', () => api.closeSettings());
  btnToggleExpand.addEventListener('click', () => api.toggleExpanded());
  btnToggleHide.addEventListener('click', () => api.toggleVisibility());

  api.onSettingsUpdated(renderSettings);
  api.onSelectSettingsTab(selectTab);
  api.onHealthUpdated(renderHealth);
  api.onExpandedChanged(showExpanded);
  api.onHiddenChanged(showHidden);
  api.onUpdateState(renderUpdateState);
  api.onLyricsLoaded(populateLyricsEditor);
  api.onPlaybackState((msg) => {
    if (!msg) return;
    if (msg.type === 'PLAYER_DISCONNECTED') showPlayback(null);
    else if (msg.type === 'PLAYBACK_STATE' && msg.payload) showPlayback(msg.payload);
  });

  renderSettings(await api.getSettings());
  renderHealth(await api.getHealthStatus());
  renderUpdateState(await api.getUpdateState());
  const now = await api.getCurrentLyricsState();
  showExpanded(now.expanded);
  showHidden(now.hidden);
  showPlayback(now.playback);
  populateLyricsEditor(now.lyrics);
}

init();
