'use strict';

(async () => {
  const api = window.lyricFloatAPI;
  const shellCards = [...document.querySelectorAll('#shellGroup .opt-card')];
  const glassCards = [...document.querySelectorAll('#glassGroup .opt-card')];
  const statusEl = document.getElementById('hostStatus');
  const installBtn = document.getElementById('btnInstallExt');
  let shell = 'island';
  let live = 'true';

  const choose = (cards, isChosen) => {
    for (const card of cards) {
      const chosen = isChosen(card);
      card.classList.toggle('active', chosen);
      card.setAttribute('aria-pressed', String(chosen));
      if (chosen) window.LyricGlass.slideThumb(card.parentElement, card);
    }
  };
  const showChoices = () => {
    choose(shellCards, (c) => c.dataset.shell === shell);
    choose(glassCards, (c) => c.dataset.live === live);
  };
  for (const card of shellCards) {
    card.addEventListener('click', () => {
      shell = card.dataset.shell;
      showChoices();
    });
  }
  for (const card of glassCards) {
    card.addEventListener('click', () => {
      live = card.dataset.live;
      showChoices();
    });
  }

  window.LyricGlass.followArtwork(document.getElementById('welcomeLight'));

  const settings = await api.getSettings();
  shell = settings.window.dynamicIsland ? settings.window.notchStyle : 'free';
  live = String(settings.appearance.liveGlass);
  showChoices();

  const showHealth = (health) => {
    statusEl.textContent = health.extensionConnected
      ? 'Connected'
      : 'Needed for Spotify, YouTube and SoundCloud in a browser. Music apps work without it.';
  };
  showHealth(await api.getHealthStatus());
  api.onHealthUpdated(showHealth);

  installBtn.addEventListener('click', async () => {
    const res = await api.openExtensionHelper('auto');
    statusEl.textContent = res && res.ok
      ? 'Turn on Developer mode in the page that opened, then drag the LyricFloat folder into it.'
      : (res && res.error) || 'The extension folder could not be opened.';
  });

  document.getElementById('btnStart').addEventListener('click', async () => {
    await api.updateSettings({
      window: shell === 'free' ? { dynamicIsland: false } : { dynamicIsland: true, notchStyle: shell },
      appearance: { liveGlass: live === 'true' },
      system: { onboardingDone: true }
    });
    api.completeOnboarding();
  });
})();
