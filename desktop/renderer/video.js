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
  let isMuted = true;
  let resolveSeq = 0;

  function extractYouTubeId(url) {
    if (!url || typeof url !== 'string') return '';
    const m = /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/.exec(url);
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
    frameEl.src = `https://www.youtube.com/embed/${vidId}?autoplay=1&mute=${muteFlag}&start=${start}&rel=0&modestbranding=1&playsinline=1`;
    frameEl.hidden = false;
    emptyEl.hidden = true;
  }

  async function syncTrack(payload) {
    if (!payload || !payload.title) return;
    activeTrack = payload;
    const key = `${payload.artist || ''}|${payload.title || ''}|${payload.url || ''}`;
    titleEl.textContent = payload.title;
    artistEl.textContent = payload.artist || '';
    artistEl.hidden = !payload.artist;
    updatePlayButton(Boolean(payload.isPlaying));

    if (key === lastTrackKey) return;
    lastTrackKey = key;
    const seq = ++resolveSeq;

    const directId = extractYouTubeId(payload.url || payload.artworkUrl || '');
    if (directId) {
      loadVideoEmbed(directId, (payload.positionMs || 0) / 1000);
      return;
    }

    currentVideoId = '';
    frameEl.removeAttribute('src');
    frameEl.hidden = true;
    emptyEl.hidden = false;
    emptyTextEl.textContent = `Finding the video for ${payload.title}`;

    if (window.lyricFloatAPI && window.lyricFloatAPI.resolveVideoTrack) {
      try {
        const res = await window.lyricFloatAPI.resolveVideoTrack(payload.title, payload.artist || '');
        if (seq !== resolveSeq) return;
        if (res && res.ok && res.videoId) {
          loadVideoEmbed(res.videoId, (payload.positionMs || 0) / 1000);
          return;
        }
      } catch {}
    }

    if (seq !== resolveSeq) return;
    emptyTextEl.textContent = `No video found for ${payload.title}.`;
  }

  updateMuteButton();
  window.LyricGlass.followArtwork(document.getElementById('vidLight'));

  btnPrev.addEventListener('click', () => window.lyricFloatAPI.sendMediaCommand('PREV'));
  btnPlay.addEventListener('click', () => window.lyricFloatAPI.sendMediaCommand('TOGGLE_PLAY'));
  btnNext.addEventListener('click', () => window.lyricFloatAPI.sendMediaCommand('NEXT'));
  btnClose.addEventListener('click', () => window.lyricFloatAPI.closeVideoPlayer());

  if (btnMute) {
    btnMute.addEventListener('click', () => {
      isMuted = !isMuted;
      updateMuteButton();
      if (currentVideoId) {
        const startSec = activeTrack ? (activeTrack.positionMs || 0) / 1000 : 0;
        loadVideoEmbed(currentVideoId, startSec);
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
})();
