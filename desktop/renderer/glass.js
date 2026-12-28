'use strict';

(function () {
  const { paintAmbient } = window.LyricAmbient;

  /** Moves the group's glass thumb onto its active button. Hidden groups wait until shown. */
  function slideThumb(group, active) {
    let thumb = group.querySelector('.glass-thumb');
    if (!active || active.offsetWidth === 0) {
      if (thumb && !active) thumb.remove();
      return;
    }
    const isNew = !thumb;
    if (isNew) {
      thumb = document.createElement('div');
      thumb.className = 'glass-thumb';
      group.prepend(thumb);
    }
    thumb.style.width = `${active.offsetWidth}px`;
    thumb.style.height = `${active.offsetHeight}px`;
    thumb.style.transform = `translate(${active.offsetLeft}px, ${active.offsetTop}px)`;
    if (isNew) requestAnimationFrame(() => thumb.classList.add('is-ready'));
  }

  /** Lights a canvas with the current song's cover, and follows song changes. */
  function followArtwork(canvas) {
    let shownUrl = '';
    paintAmbient(canvas, null);

    function load(url, withCors) {
      const img = new Image();
      if (withCors) img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (url === shownUrl) paintAmbient(canvas, img);
      };
      // Covers served without CORS still draw, they just can't be measured
      img.onerror = () => {
        if (withCors && url === shownUrl) load(url, false);
      };
      img.src = url;
    }

    function show(playback) {
      const url = (playback && playback.artworkUrl) || '';
      if (url === shownUrl) return;
      shownUrl = url;
      if (url) load(url, true);
      else paintAmbient(canvas, null);
    }

    window.lyricFloatAPI.onPlaybackState((msg) => {
      if (msg && msg.type === 'PLAYBACK_STATE') show(msg.payload);
    });
    window.lyricFloatAPI.getCurrentLyricsState().then((cur) => show(cur && cur.playback)).catch(() => {});
  }

  window.LyricGlass = { slideThumb, followArtwork };
})();
