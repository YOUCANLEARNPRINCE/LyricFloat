'use strict';

(function () {
  const api = window.lyricFloatAPI;
  const surfaceEl = document.getElementById('qsSurface');
  const barEl = document.getElementById('qsBar');
  const inputEl = document.getElementById('qsInput');
  const goBtn = document.getElementById('qsGo');
  const closeBtn = document.getElementById('qsClose');
  const platGroupEl = document.getElementById('qsPlatforms');
  const platBtns = Array.from(platGroupEl.querySelectorAll('.plat'));

  let selectedPlatform = 'spotify';

  function setPlatform(plat) {
    selectedPlatform = plat || 'spotify';
    platBtns.forEach((b) => {
      const isActive = b.dataset.plat === selectedPlatform;
      b.classList.toggle('is-active', isActive);
      b.setAttribute('aria-pressed', String(isActive));
      if (isActive) window.LyricGlass.slideThumb(platGroupEl, b);
    });
  }

  /* ---------- Glass ---------- */

  const LEAVE_MS = 240;
  let closedLayout = null;
  let openLayout = null;
  let leaving = false;

  /** Keeps the content on the moving glass, like the player does. */
  function placeOnGlass(main, drop) {
    const right = window.innerWidth - main.x - main.w;
    const bottom = window.innerHeight - main.y - main.h;
    surfaceEl.style.clipPath = `inset(${main.y.toFixed(1)}px ${right.toFixed(1)}px ${bottom.toFixed(1)}px ${main.x.toFixed(1)}px round ${main.r.toFixed(1)}px)`;
    if (!openLayout) return;
    barEl.style.translate = `0 ${(main.y - openLayout.main.y).toFixed(1)}px`;
    if (!drop) {
      platGroupEl.style.opacity = '0';
      return;
    }
    const to = openLayout.drop;
    const dy = drop.y + drop.h / 2 - to.y - to.h / 2;
    platGroupEl.style.transform = `translateY(${dy.toFixed(1)}px) scale(${Math.min(1, drop.w / to.w).toFixed(3)})`;
    platGroupEl.style.opacity = Math.max(0, Math.min(1, 1.2 - Math.abs(dy) / 26)).toFixed(2);
  }

  const stage = window.GlassStage.createStage(document.getElementById('qsGlass'), placeOnGlass);

  function placeBox(el, box) {
    el.style.left = `${box.x}px`;
    el.style.top = `${box.y}px`;
    el.style.width = `${box.w}px`;
    el.style.height = `${box.h}px`;
  }

  /** Until a picture of the screen arrives, the glass shows the song's cover. */
  async function lightGlass() {
    const { paintAmbient } = window.LyricAmbient;
    const canvas = Object.assign(document.createElement('canvas'), { width: 128, height: 34 });
    paintAmbient(canvas, null);
    stage.setArtwork(canvas);
    const [settings, now] = await Promise.all([api.getSettings(), api.getCurrentLyricsState()]);
    stage.setStyle(settings.appearance.glassStyle);
    const url = now && now.playback && now.playback.artworkUrl;
    if (!url) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      paintAmbient(canvas, img);
      stage.setArtwork(canvas);
    };
    img.src = url;
  }

  api.onBackdrop(async (backdrop) => {
    if (await stage.setLive(backdrop)) api.searchLit();
  });
  api.onSearch({
    prepare(layout) {
      closedLayout = layout;
      stage.setLayout({ ...layout, jump: true });
    },
    enter(layout) {
      openLayout = layout;
      placeBox(barEl, layout.main);
      placeBox(platGroupEl, layout.drop);
      setPlatform(selectedPlatform);
      document.body.classList.add('is-open');
      stage.setLayout(layout);
      inputEl.focus();
    },
    leave: closeWindow
  });

  /** The list melts back into the bar, the bar shrinks away, then the window closes. */
  function closeWindow() {
    if (leaving) return;
    leaving = true;
    document.body.classList.remove('is-open');
    if (closedLayout) stage.setLayout(closedLayout);
    setTimeout(() => api.closeQuickSearch(), LEAVE_MS);
  }

  async function submit() {
    const q = (inputEl.value || '').trim();
    if (!q) {
      inputEl.focus();
      return;
    }
    await api.quickSearch(q, selectedPlatform);
    closeWindow();
  }

  platBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      setPlatform(btn.dataset.plat);
      inputEl.focus();
    });
  });

  lightGlass();

  goBtn.addEventListener('click', submit);
  closeBtn.addEventListener('click', closeWindow);

  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeWindow();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeWindow();
    }
  });

  window.addEventListener('focus', () => inputEl.focus());
  api.searchReady();
})();
