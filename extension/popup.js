'use strict';

const $ = (id) => document.getElementById(id);
const coverEl = $('cover');
const controlBtns = document.querySelectorAll('[data-command]');

let shownArtwork = null;

function paintLight(img) {
  const canvas = $('light');
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  ctx.filter = 'none';
  if (!img) {
    const base = ctx.createLinearGradient(0, 0, w, h);
    base.addColorStop(0, '#53617c');
    base.addColorStop(1, '#1d2335');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    return;
  }
  // Covers are dimmed evenly: the popup may not read their pixels to measure them
  ctx.filter = 'blur(4px) saturate(1.3) brightness(0.72)';
  ctx.drawImage(img, (w - h) / 2 - 8, -8, h + 16, h + 16);
}

function showArtwork(url) {
  if (url === shownArtwork) return;
  shownArtwork = url;
  if (url) {
    coverEl.src = url;
    return;
  }
  coverEl.hidden = true;
  $('coverFallback').hidden = false;
  paintLight(null);
}

coverEl.addEventListener('load', () => {
  coverEl.hidden = false;
  $('coverFallback').hidden = true;
  paintLight(coverEl);
});

function showPlaying(isPlaying) {
  $('playIcon').toggleAttribute('hidden', isPlaying);
  $('pauseIcon').toggleAttribute('hidden', !isPlaying);
  $('playBtn').setAttribute('aria-label', isPlaying ? 'Pause' : 'Play');
}

function refreshStatus() {
  chrome.runtime.sendMessage({ type: 'GET_STATUS' }, (res) => {
    if (chrome.runtime.lastError || !res) {
      $('statusText').textContent = 'Not responding';
      return;
    }

    const track = res.lastTrack;
    $('title').textContent = track ? track.title : 'Nothing playing';
    $('artist').textContent = track ? track.artist : 'Open Spotify, YouTube or Music';
    showArtwork(track ? track.artworkUrl : '');
    showPlaying(Boolean(track && track.isPlaying));
    for (const btn of controlBtns) btn.disabled = !res.hasMediaTab;

    $('statusText').textContent = res.electronConnected ? 'Connected' : 'Not connected';
    $('tabState').textContent = res.hasMediaTab ? 'Ready' : 'No music tab found';
    $('dotTab').classList.toggle('ok', res.hasMediaTab);
    $('desktopState').textContent = res.electronConnected ? 'LyricFloat is running' : 'Open LyricFloat on this PC';
    $('dotDesktop').classList.toggle('ok', res.electronConnected);
  });
}

for (const btn of controlBtns) {
  btn.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'POPUP_COMMAND', command: btn.dataset.command }, () => {
      void chrome.runtime.lastError;
      setTimeout(refreshStatus, 450);
    });
  });
}

$('reconnectBtn').addEventListener('click', () => {
  $('statusText').textContent = 'Connecting';
  chrome.runtime.sendMessage({ type: 'RECONNECT_NATIVE' }, () => {
    void chrome.runtime.lastError;
    setTimeout(refreshStatus, 400);
  });
});

paintLight(null);
refreshStatus();
setInterval(refreshStatus, 1000);
