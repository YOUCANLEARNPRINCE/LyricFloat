'use strict';

(function () {
  const titleEl = document.getElementById('vidTitle');
  const frameEl = document.getElementById('vidFrame');
  const emptyEl = document.getElementById('vidEmpty');
  const emptyTextEl = document.getElementById('emptyText');
  const btnPrev = document.getElementById('btnPrev');
  const btnPlay = document.getElementById('btnPlay');
  const btnNext = document.getElementById('btnNext');
  const btnOpenYt = document.getElementById('btnOpenYt');
  const btnClose = document.getElementById('btnClose');
  const btnFindVideo = document.getElementById('btnFindVideo');

  let activeTrack = null;
  let lastTrackKey = '';

  function extractYouTubeId(url) {
    if (!url || typeof url !== 'string') return '';
    const m = /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/.exec(url);
    return m ? m[1] : '';
  }

  function syncTrack(payload) {
    if (!payload || !payload.title) return;
    activeTrack = payload;
    const key = `${payload.artist || ''}|${payload.title || ''}|${payload.url || ''}`;
    titleEl.textContent = payload.artist ? `${payload.title} — ${payload.artist}` : payload.title;
    btnPlay.textContent = payload.isPlaying ? '❚❚' : '▶';

    if (key === lastTrackKey) return;
    lastTrackKey = key;

    const vidId = extractYouTubeId(payload.url || payload.artworkUrl || '');
    if (vidId) {
      const startSec = Math.max(0, Math.floor((payload.positionMs || 0) / 1000));
      frameEl.src = `https://www.youtube-nocookie.com/embed/${vidId}?autoplay=1&start=${startSec}&rel=0&modestbranding=1`;
      frameEl.hidden = false;
      emptyEl.hidden = true;
    } else {
      frameEl.removeAttribute('src');
      frameEl.hidden = true;
      emptyEl.hidden = false;
      emptyTextEl.textContent = `Now playing: ${titleEl.textContent}. Open YouTube video or switch to a YouTube/YT Music tab for embedded playback.`;
    }
  }

  btnPrev.addEventListener('click', () => window.lyricFloatAPI.sendMediaCommand('PREV'));
  btnPlay.addEventListener('click', () => window.lyricFloatAPI.sendMediaCommand('TOGGLE_PLAY'));
  btnNext.addEventListener('click', () => window.lyricFloatAPI.sendMediaCommand('NEXT'));
  btnClose.addEventListener('click', () => window.lyricFloatAPI.closeVideoPlayer());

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
