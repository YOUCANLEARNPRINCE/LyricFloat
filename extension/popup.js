'use strict';

function refreshStatus() {
  chrome.runtime.sendMessage({ type: 'GET_STATUS' }, (res) => {
    const pill = document.getElementById('statusPill');
    const desktop = document.getElementById('desktopState');
    const host = document.getElementById('hostState');
    const track = document.getElementById('trackState');
    const dotSpotify = document.getElementById('dotSpotify');
    const dotHost = document.getElementById('dotHost');
    const dotDesktop = document.getElementById('dotDesktop');

    if (chrome.runtime.lastError || !res) {
      pill.textContent = 'Error';
      pill.className = 'pill warn';
      host.textContent = 'Worker sleeping';
      desktop.textContent = 'Unavailable';
      return;
    }

    dotHost.className = `dot ${(res.wsConnected || res.nativePortOpen) ? 'ok' : 'warn'}`;
    if (res.wsConnected) {
      host.textContent = 'WebSocket Bridge (Zero-Config)';
    } else if (res.nativePortOpen) {
      host.textContent = 'Native Host active';
    } else {
      host.textContent = 'Disconnected';
    }

    dotDesktop.className = `dot ${res.electronConnected ? 'ok' : 'warn'}`;
    if (res.electronConnected) {
      pill.textContent = 'Connected';
      pill.className = 'pill ok';
      desktop.textContent = 'LyricFloat running';
    } else if (res.nativePortOpen) {
      pill.textContent = 'App Closed';
      pill.className = 'pill warn';
      desktop.textContent = 'Open LyricFloat desktop app';
    } else {
      pill.textContent = 'Offline';
      pill.className = 'pill warn';
      desktop.textContent = 'Open LyricFloat desktop app';
    }

    dotSpotify.className = `dot ${res.hasMediaTab ? 'ok' : ''}`;
    if (res.lastTrack) {
      const icon = res.lastTrack.isPlaying ? '▶' : '⏸';
      track.textContent = `${icon} ${res.lastTrack.title} — ${res.lastTrack.artist}`;
    } else if (res.hasMediaTab) {
      track.textContent = 'Media tab ready (idle)';
    } else {
      track.textContent = 'Open Spotify, YouTube or Music';
    }
  });
}

document.getElementById('reconnectBtn').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'RECONNECT_NATIVE' }, () => {
    setTimeout(refreshStatus, 400);
  });
});

refreshStatus();
