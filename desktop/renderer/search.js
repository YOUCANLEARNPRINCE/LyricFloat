'use strict';

(function () {
  const inputEl = document.getElementById('qsInput');
  const goBtn = document.getElementById('qsGo');
  const closeBtn = document.getElementById('qsClose');
  const platBtns = Array.from(document.querySelectorAll('#qsPlatforms .plat'));

  let selectedPlatform = 'spotify';

  function setPlatform(plat) {
    selectedPlatform = plat || 'spotify';
    platBtns.forEach((b) => b.classList.toggle('is-active', b.dataset.plat === selectedPlatform));
  }

  function closeWindow() {
    if (window.lyricFloatAPI && window.lyricFloatAPI.closeQuickSearch) {
      window.lyricFloatAPI.closeQuickSearch();
    } else {
      window.close();
    }
  }

  async function submit() {
    const q = (inputEl.value || '').trim();
    if (!q) {
      inputEl.focus();
      return;
    }
    if (window.lyricFloatAPI && window.lyricFloatAPI.quickSearch) {
      await window.lyricFloatAPI.quickSearch(q, selectedPlatform);
    }
    inputEl.value = '';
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

  window.addEventListener('focus', () => {
    if (inputEl) inputEl.focus();
  });

  setTimeout(() => {
    if (inputEl) inputEl.focus();
  }, 30);
})();
