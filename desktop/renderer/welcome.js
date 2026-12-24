'use strict';

(async () => {
  let selectedShell = 'island';
  let selectedArt = 'vinyl';

  const shellCards = document.querySelectorAll('#shellGroup .opt-card');
  const artCards = document.querySelectorAll('#artGroup .opt-card');
  const hostStatusEl = document.getElementById('hostStatus');

  const syncShellCards = () => {
    shellCards.forEach((c) => c.classList.toggle('active', c.dataset.shell === selectedShell));
  };
  const syncArtCards = () => {
    artCards.forEach((c) => c.classList.toggle('active', c.dataset.art === selectedArt));
  };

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
    hostStatusEl.textContent = 'Detecting Chrome / Edge extension...';
    const res = await window.lyricFloatAPI.discoverExtensionIds();
    if (res && Array.isArray(res.ids) && res.ids.length > 0) {
      hostStatusEl.textContent = `Auto-detected LyricFloat Extension (${res.ids[0].slice(0, 8)}...) • Ready`;
    } else if (res && res.health && res.health.nativeHost && res.health.nativeHost.ok) {
      hostStatusEl.textContent = 'WebSocket + Native Host ready (Spotify, YouTube, SoundCloud)';
    } else {
      hostStatusEl.textContent = 'WebSocket Bridge ready • Windows Media & Radio work immediately';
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
      btnInstallExt.textContent = 'Opening...';
      const res = await window.lyricFloatAPI.openExtensionHelper('auto');
      if (res && res.ok) {
        btnInstallExt.textContent = 'Folder Opened';
        hostStatusEl.textContent = `Opened ${res.extensionsUrl} & bundled extension folder (path copied) — drag folder in with Developer mode ON.`;
      } else {
        btnInstallExt.textContent = '1-Click Install';
        hostStatusEl.textContent = (res && res.error) || 'Could not open bundled extension folder.';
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
