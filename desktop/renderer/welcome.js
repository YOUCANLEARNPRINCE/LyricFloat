'use strict';

(async () => {
  let selectedShell = 'island';
  let selectedArt = 'vinyl';

  const shellCards = document.querySelectorAll('#shellGroup .opt-card');
  const artCards = document.querySelectorAll('#artGroup .opt-card');
  const hostStatusEl = document.getElementById('hostStatus');

  const selectCard = (cards, isChosen) => {
    cards.forEach((c) => {
      const chosen = isChosen(c);
      c.classList.toggle('active', chosen);
      c.setAttribute('aria-pressed', String(chosen));
      if (chosen) window.LyricGlass.slideThumb(c.parentElement, c);
    });
  };
  const syncShellCards = () => {
    selectCard(shellCards, (c) => c.dataset.shell === selectedShell);
  };
  const syncArtCards = () => {
    selectCard(artCards, (c) => c.dataset.art === selectedArt);
  };

  window.LyricGlass.followArtwork(document.getElementById('welcomeLight'));

  shellCards.forEach((c) => {
    c.addEventListener('click', () => {
      selectedShell = c.dataset.shell || 'island';
      syncShellCards();
    });
  });

  artCards.forEach((c) => {
    c.addEventListener('click', () => {
      selectedArt = c.dataset.art || 'vinyl';
      syncArtCards();
    });
  });

  async function runHostCheck() {
    if (!window.lyricFloatAPI || !window.lyricFloatAPI.discoverExtensionIds) return;
    hostStatusEl.textContent = 'Checking your browser';
    const res = await window.lyricFloatAPI.discoverExtensionIds();
    if (res && Array.isArray(res.ids) && res.ids.length > 0) {
      hostStatusEl.textContent = 'Installed and ready';
    } else if (res && res.health && res.health.nativeHost && res.health.nativeHost.ok) {
      hostStatusEl.textContent = 'Ready for Spotify, YouTube and SoundCloud';
    } else {
      hostStatusEl.textContent = 'Not found yet. Install it to use Spotify or YouTube in your browser.';
    }
  }

  try {
    const s = await window.lyricFloatAPI.getSettings();
    if (s && s.window) {
      selectedShell = s.window.dynamicIsland
        ? (s.window.notchStyle === 'flush' ? 'flush' : 'island')
        : 'hud';
    }
    if (s && s.hud && s.hud.miniArtShape) {
      selectedArt = s.hud.miniArtShape === 'squircle' ? 'squircle' : 'vinyl';
    }
    syncShellCards();
    syncArtCards();
  } catch {}

  runHostCheck();
  document.getElementById('btnDetect').addEventListener('click', runHostCheck);

  const btnInstallExt = document.getElementById('btnInstallExt');
  if (btnInstallExt && window.lyricFloatAPI && window.lyricFloatAPI.openExtensionHelper) {
    btnInstallExt.addEventListener('click', async () => {
      btnInstallExt.textContent = 'Opening';
      const res = await window.lyricFloatAPI.openExtensionHelper('auto');
      if (res && res.ok) {
        btnInstallExt.textContent = 'Opened';
        hostStatusEl.textContent = 'Turn on Developer mode in the page that opened, then drag the LyricFloat folder into it.';
      } else {
        btnInstallExt.textContent = 'Install';
        hostStatusEl.textContent = (res && res.error) || 'The extension folder could not be opened.';
      }
    });
  }

  document.getElementById('btnStart').addEventListener('click', async () => {
    const winPatch =
      selectedShell === 'hud'
        ? { dynamicIsland: false }
        : { dynamicIsland: true, notchStyle: selectedShell === 'flush' ? 'flush' : 'island' };
    await window.lyricFloatAPI.updateSettings({
      window: winPatch,
      hud: { showMiniArt: true, miniArtShape: selectedArt },
      system: { onboardingDone: true }
    });
    if (window.lyricFloatAPI.completeOnboarding) {
      window.lyricFloatAPI.completeOnboarding();
    }
  });
})();
