'use strict';

const BROWSER_FRESH_MS = 8000;
const BROWSER_STALE_MS = 10000;

/**
 * The extension sends nothing while a song stays paused, so silence only means
 * "gone" when the song was playing or the browser that reported it has disconnected.
 */
function isBrowserStateLive({ payload, ageMs, clientConnected }) {
  if (!payload) return false;
  if (ageMs <= BROWSER_STALE_MS) return true;
  return !payload.isPlaying && Boolean(clientConnected);
}

/**
 * Picks which source the widget shows.
 * @returns {{ origin: 'chrome' | 'smtc' | 'radio' | 'none', payload: object | null }}
 */
function pickActiveMedia({ sourcePref = 'auto', browserPayload, browserAgeMs = 0, smtcPayload, radioState }) {
  const smtcApp = String((smtcPayload && smtcPayload.sourceApp) || '').toLowerCase();
  const smtcIsSelf = smtcApp.includes('lyricfloat') || smtcApp.includes('electron');
  const smtcIsBrowser = smtcApp.includes('chrome') || smtcApp.includes('msedge') || smtcApp.includes('brave');
  const smtcActive = Boolean(!smtcIsSelf && smtcPayload && smtcPayload.active && smtcPayload.title);
  const radioActive = Boolean(radioState && radioState.active);

  const browser = { origin: 'chrome', payload: browserPayload };
  const smtc = { origin: 'smtc', payload: smtcPayload };
  const radio = { origin: 'radio', payload: radioState };
  const none = { origin: 'none', payload: null };

  if (sourcePref === 'chrome') {
    if (browserPayload) return browser;
    if (smtcActive) return smtc;
    return radioActive ? radio : none;
  }
  if (sourcePref === 'smtc') return smtcActive ? smtc : none;
  if (sourcePref === 'radio') return radioActive ? radio : none;

  // Auto: browser player -> external Windows media -> 24/7 radio
  const browserFresh = Boolean(browserPayload && browserAgeMs < BROWSER_FRESH_MS);
  const browserUsable = Boolean(browserPayload && (!smtcActive || smtcIsBrowser));
  if (browserFresh && (browserPayload.isPlaying || browserUsable)) return browser;
  if (smtcActive && smtcPayload.isPlaying) return smtc;
  if (radioActive && radioState.isPlaying) return radio;
  // A song paused for a while keeps the widget, but yields to anything actually playing
  if (browserUsable && !browserPayload.isPlaying) return browser;
  if (radioActive) return radio;
  return smtcActive ? smtc : none;
}

module.exports = {
  BROWSER_FRESH_MS,
  BROWSER_STALE_MS,
  isBrowserStateLive,
  pickActiveMedia
};
