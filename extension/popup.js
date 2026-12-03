'use strict';

function refreshStatus() {
  chrome.runtime.sendMessage({ type: 'GET_STATUS' }, (res) => {
    const pill = document.getElementById('statusPill');
    const desktop = document.getElementById('desktopState');
    const track = document.getElementById('trackState');

    if (chrome.runtime.lastError || !res) {
      pill.textContent = 'Error';
      pill.className = 'pill warn';
      desktop.textContent = 'Extension worker sleeping';
      return;
    }

    if (res.electronConnected) {
      pill.textContent = 'Connected';
      pill.className = 'pill ok';
      desktop.textContent = 'LyricFloat running';
    } else if (res.nativePortOpen) {
      pill.textContent = 'App Closed';
      pill.className = 'pill warn';
      desktop.textContent = 'Start LyricFloat desktop app';
    } else {
      pill.textContent = 'Disconnected';
      pill.className = 'pill warn';
      desktop.textContent = 'Native host not connected';
    }

    if (res.lastTrack) {
      const icon = res.lastTrack.isPlaying ? '▶' : '⏸';
      track.textContent = `${icon} ${res.lastTrack.title} — ${res.lastTrack.artist}`;
    } else if (res.hasSpotifyTab) {
      track.textContent = 'Spotify tab detected (idle)';
    } else {
      track.textContent = 'Open open.spotify.com';
    }
  });
}

document.getElementById('reconnectBtn').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'RECONNECT_NATIVE' }, () => {
    setTimeout(refreshStatus, 400);
  });
});

refreshStatus();
