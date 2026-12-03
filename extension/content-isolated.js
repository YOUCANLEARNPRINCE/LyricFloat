(() => {
  'use strict';

  const EXPECTED_ORIGIN = 'https://open.spotify.com';
  const SOURCE_TAG = 'lyricfloat-main';

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    if (event.origin !== EXPECTED_ORIGIN) return;
    if (!event.data || event.data.source !== SOURCE_TAG) return;
    if (!event.data.message || typeof event.data.message !== 'object') return;

    try {
      chrome.runtime.sendMessage(event.data.message);
    } catch {}
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === 'MEDIA_COMMAND' && typeof msg.command === 'string') {
      window.postMessage(
        {
          source: 'lyricfloat-command',
          command: msg.command,
          value: typeof msg.value === 'number' ? msg.value : undefined
        },
        EXPECTED_ORIGIN
      );
    }
  });
})();
