'use strict';

/**
 * Opens and closes the glass of the windows around the player. Settings, video and the
 * welcome guide are one pane of glass that springs up to full size; search brings its own layouts.
 */
(function () {
  const { paintAmbient } = window.LyricAmbient;
  const api = window.lyricFloatAPI;
  const MARGIN = 16;
  const RADIUS = 30;
  const LEAVE_MS = 230;

  /** Lights the glass with the song's cover until pictures of the screen arrive. */
  async function lightWithCover(stage) {
    const canvas = Object.assign(document.createElement('canvas'), { width: 128, height: 96 });
    let shownUrl = null;
    function show(playback) {
      const url = (playback && playback.artworkUrl) || '';
      if (url === shownUrl) return;
      shownUrl = url;
      if (!url) {
        paintAmbient(canvas, null);
        stage.setArtwork(canvas);
        return;
      }
      // Only covers served with CORS may be drawn by the lens; others keep the last colours
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (url !== shownUrl) return;
        paintAmbient(canvas, img);
        stage.setArtwork(canvas);
      };
      img.src = url;
    }
    show(null);
    api.onPlaybackState((msg) => {
      if (msg && msg.type === 'PLAYBACK_STATE') show(msg.payload);
    });
    const now = await api.getCurrentLyricsState();
    show(now && now.playback);
  }

  /** on: { look(settings), prepare(layouts), enter(layouts), leave() } */
  function createGlass(canvas, onFrame, on) {
    const stage = window.GlassStage.createStage(canvas, onFrame);
    let leaving = false;
    const close = () => {
      if (leaving) return;
      leaving = true;
      document.body.classList.remove('is-open');
      on.leave();
      setTimeout(() => api.glassLeft(), LEAVE_MS);
    };
    api.onBackdrop(async (backdrop) => {
      if (await stage.setLive(backdrop)) api.glassLit();
    });
    api.onGlass({
      prepare: on.prepare,
      enter(layouts) {
        document.body.classList.add('is-open');
        on.enter(layouts);
      },
      leave: close
    });
    const applyLook = (settings) => stage.setStyle(on.look(settings));
    api.onSettingsUpdated(applyLook);
    api.getSettings().then(applyLook);
    lightWithCover(stage).catch(() => {});
    return { stage, close };
  }

  /** One pane of glass around the page's #panel. Returns close(), which melts it away first. */
  function createPanel() {
    const canvas = Object.assign(document.createElement('canvas'), { className: 'panel-glass' });
    canvas.setAttribute('aria-hidden', 'true');
    document.body.prepend(canvas);
    const panelEl = document.getElementById('panel');

    const pane = (scale = 1) => {
      const w = (window.innerWidth - MARGIN * 2) * scale;
      const h = (window.innerHeight - MARGIN * 2) * scale;
      const box = { x: (window.innerWidth - w) / 2, y: (window.innerHeight - h) / 2, w, h, r: RADIUS };
      return { main: box, drop: null };
    };
    const { stage, close } = createGlass(canvas, (main) => {
      const full = window.innerWidth - MARGIN * 2;
      const scale = main.w / full;
      // Exactly nothing at rest, so text stays sharp
      panelEl.style.transform = Math.abs(scale - 1) < 0.0005 ? '' : `scale(${scale.toFixed(4)})`;
    }, {
      look: (settings) => `panel-${settings.appearance.glassStyle}`,
      prepare: () => stage.setLayout({ ...pane(0.9), jump: true }),
      enter: () => stage.setLayout(pane()),
      leave: () => stage.setLayout(pane(0.93))
    });
    window.addEventListener('resize', () => stage.setLayout({ ...pane(), jump: true }));
    return { close };
  }

  window.GlassPanel = { createGlass, createPanel };
})();
