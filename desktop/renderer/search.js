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

  let openLayout = null;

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

  let closedLayout = null;
  const { stage, close: closeWindow } = window.GlassPanel.createGlass(document.getElementById('qsGlass'), placeOnGlass, {
    look: (settings) => settings.appearance.glassStyle,
    prepare({ closed }) {
      closedLayout = closed;
      stage.setLayout({ ...closed, jump: true });
    },
    enter({ open }) {
      openLayout = open;
      placeBox(barEl, open.main);
      placeBox(platGroupEl, open.drop);
      setPlatform(selectedPlatform);
      stage.setLayout(open);
      inputEl.focus();
    },
    // The list melts back into the bar and the bar shrinks away
    leave() {
      if (closedLayout) stage.setLayout(closedLayout);
    }
  });

  function placeBox(el, box) {
    el.style.left = `${box.x}px`;
    el.style.top = `${box.y}px`;
    el.style.width = `${box.w}px`;
    el.style.height = `${box.h}px`;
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
  api.glassReady();
})();
