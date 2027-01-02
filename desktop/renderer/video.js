'use strict';

(function () {
  const titleEl = document.getElementById('vidTitle');
  const artistEl = document.getElementById('vidArtist');
  const frameEl = document.getElementById('vidFrame');
  const emptyEl = document.getElementById('vidEmpty');
  const emptyTextEl = document.getElementById('emptyText');
  const btnPrev = document.getElementById('btnPrev');
  const btnPlay = document.getElementById('btnPlay');
  const btnNext = document.getElementById('btnNext');
  const btnMute = document.getElementById('btnMute');
  const btnOpenYt = document.getElementById('btnOpenYt');
  const btnClose = document.getElementById('btnClose');
  const btnFindVideo = document.getElementById('btnFindVideo');

  let activeTrack = null;
  let lastTrackKey = '';
  let currentVideoId = '';
  let otherIds = [];
  let videoSince = 0;
  let isMuted = true;
  let resolveSeq = 0;

  function extractYouTubeId(url) {
    if (!url || typeof url !== 'string') return '';
    const m = /(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/)|youtu\.be\/|ytimg\.com\/vi(?:_webp)?\/)([A-Za-z0-9_-]{11})/.exec(url);
    return m ? m[1] : '';
  }

  function updateMuteButton() {
    document.getElementById('icoMuted').toggleAttribute('hidden', !isMuted);
    document.getElementById('icoSound').toggleAttribute('hidden', isMuted);
    btnMute.title = isMuted ? 'Turn on video sound' : 'Mute the video, so it does not echo your music app';
    btnMute.setAttribute('aria-label', isMuted ? 'Turn on video sound' : 'Mute video');
  }

  function updatePlayButton(isPlaying) {
    document.getElementById('icoPlay').toggleAttribute('hidden', isPlaying);
    document.getElementById('icoPause').toggleAttribute('hidden', !isPlaying);
    btnPlay.title = isPlaying ? 'Pause' : 'Play';
    btnPlay.setAttribute('aria-label', btnPlay.title);
  }

  function loadVideoEmbed(vidId, startSec) {
    currentVideoId = vidId;
    const muteFlag = isMuted ? 1 : 0;
    const start = Math.max(0, Math.floor(Number(startSec) || 0));
    frameEl.src = `https://www.youtube.com/embed/${vidId}?autoplay=1&mute=${muteFlag}&start=${start}&controls=0&rel=0&playsinline=1&enablejsapi=1`;
    frameEl.hidden = false;
    emptyEl.hidden = true;
  }

  /** Where the song is now: reports are up to a second old, and a video can start later still. */
  function songSeconds() {
    if (!activeTrack) return 0;
    const since = activeTrack.isPlaying ? performance.now() - videoSince : 0;
    return ((activeTrack.positionMs || 0) + since) / 1000;
  }

  function showMessage(text) {
    currentVideoId = '';
    frameEl.removeAttribute('src');
    frameEl.hidden = true;
    emptyEl.hidden = false;
    emptyTextEl.textContent = text;
  }

  /** Some owners don't allow their video in other apps, so the next best match is tried. */
  function playNextCandidate() {
    const id = otherIds.shift();
    if (id) loadVideoEmbed(id, songSeconds());
    else showMessage(`No video for ${activeTrack ? activeTrack.title : 'this song'} can play here. You can watch it on YouTube.`);
  }

  // The YouTube player reports problems this way once it has been greeted
  frameEl.addEventListener('load', () => {
    if (!currentVideoId || !frameEl.contentWindow) return;
    frameEl.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), 'https://www.youtube.com');
  });
  window.addEventListener('message', (e) => {
    if (e.source !== frameEl.contentWindow || e.origin !== 'https://www.youtube.com') return;
    let msg = null;
    try {
      msg = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
    } catch {}
    if (msg && msg.event === 'onError') playNextCandidate();
  });

  async function findVideos(payload, seq) {
    let ids = [];
    try {
      const res = await window.lyricFloatAPI.resolveVideoTrack(payload.title, payload.artist || '');
      ids = (res && res.videoIds) || [];
    } catch {}
    return seq === resolveSeq ? ids : null;
  }

  async function syncTrack(payload) {
    if (!payload || !payload.title) return;
    activeTrack = payload;
    videoSince = performance.now();
    // Without the page's address: browsing on the music site must not restart the video
    const key = `${payload.artist || ''}|${payload.title}`;
    titleEl.textContent = payload.title;
    artistEl.textContent = payload.artist || '';
    artistEl.hidden = !payload.artist;
    updatePlayButton(Boolean(payload.isPlaying));

    if (key === lastTrackKey) return;
    lastTrackKey = key;
    const seq = ++resolveSeq;

    const directId = extractYouTubeId(payload.url) || extractYouTubeId(payload.artworkUrl);
    otherIds = [];
    if (directId) loadVideoEmbed(directId, songSeconds());
    else showMessage(`Finding the video for ${payload.title}`);

    const ids = await findVideos(payload, seq);
    if (!ids) return;
    otherIds = ids.filter((id) => id !== directId);
    if (directId) return;
    if (otherIds.length) playNextCandidate();
    else showMessage(`No video found for ${payload.title}.`);
  }

  updateMuteButton();
  const panel = window.GlassPanel.createPanel();

  /** A see-through window has no edges of its own to drag, so its lower corners do it. */
  function setupGrip(gripEl) {
    const { side } = gripEl.dataset;
    let start = null;
    gripEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const { offsetWidth: w, offsetHeight: h } = document.getElementById('panel');
      start = { x: e.screenX, y: e.screenY, w, h };
      gripEl.setPointerCapture(e.pointerId);
    });
    gripEl.addEventListener('pointermove', (e) => {
      if (!start) return;
      const wider = (e.screenX - start.x) * (side === 'left' ? -1 : 1);
      window.lyricFloatAPI.resizeVideoPlayer(start.w + wider, start.h + e.screenY - start.y, side);
    });
    const end = () => { start = null; };
    gripEl.addEventListener('pointerup', end);
    gripEl.addEventListener('pointercancel', end);
  }
  document.querySelectorAll('.grip').forEach(setupGrip);

  btnPrev.addEventListener('click', () => window.lyricFloatAPI.sendMediaCommand('PREV'));
  btnPlay.addEventListener('click', () => window.lyricFloatAPI.sendMediaCommand('TOGGLE_PLAY'));
  btnNext.addEventListener('click', () => window.lyricFloatAPI.sendMediaCommand('NEXT'));
  btnClose.addEventListener('click', () => panel.close());

  if (btnMute) {
    btnMute.addEventListener('click', () => {
      isMuted = !isMuted;
      updateMuteButton();
      if (currentVideoId) {
        loadVideoEmbed(currentVideoId, songSeconds());
      }
    });
  }

  const openSearch = () => {
    const q = activeTrack ? `${activeTrack.title || ''} ${activeTrack.artist || ''}`.trim() : 'music video';
    window.lyricFloatAPI.quickSearch(q, 'youtube');
  };
  btnOpenYt.addEventListener('click', openSearch);
  btnFindVideo.addEventListener('click', openSearch);

  window.lyricFloatAPI.onPlaybackState((msg) => {
    if (msg && msg.type === 'PLAYBACK_STATE' && msg.payload) {
      syncTrack(msg.payload);
    }
  });

  window.lyricFloatAPI.getCurrentLyricsState().then((cur) => {
    if (cur && cur.playback) syncTrack(cur.playback);
  }).catch(() => {});
  window.lyricFloatAPI.glassReady();
})();
