'use strict';

const ALLOWED_COMMANDS = new Set([
  'TOGGLE_PLAY',
  'NEXT',
  'PREV',
  'SHUFFLE',
  'REPEAT',
  'SEEK_RATIO',
  'SET_VOLUME',
  'TOGGLE_MUTE'
]);

/**
 * Authoritative command router with explicit ACK/rejection for LF-003.
 */
function routeMediaCommand({
  command,
  value,
  settings,
  activeMediaOrigin,
  hasBrowserClient,
  hasSmtcSession,
  winMediaAvailable,
  radioEnabled247,
  radioCategory,
  latestDurationMs = 0,
  sendToBrowser,
  sendToWinMedia,
  controlRadio,
  startRadio
}) {
  if (!ALLOWED_COMMANDS.has(command)) {
    return { ok: false, reason: 'UNSUPPORTED_COMMAND' };
  }

  const soundTarget = settings && settings.window && settings.window.soundTarget
    ? settings.window.soundTarget
    : 'system';
  const clampedVal = typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.min(1, value))
    : undefined;

  if (command === 'SET_VOLUME' || command === 'TOGGLE_MUTE') {
    if (soundTarget === 'system' || activeMediaOrigin !== 'chrome') {
      if (winMediaAvailable) {
        sendToWinMedia(command, clampedVal, 0);
        return { ok: true, origin: 'system' };
      }
      return { ok: false, reason: 'WINMEDIA_UNAVAILABLE' };
    }
    if (hasBrowserClient) {
      sendToBrowser({ v: 1, type: 'MEDIA_COMMAND', command, ...(clampedVal !== undefined ? { value: clampedVal } : {}) });
      return { ok: true, origin: 'chrome' };
    }
    return { ok: false, reason: 'NO_BROWSER_CLIENT' };
  }

  if (activeMediaOrigin === 'radio') {
    controlRadio(command);
    return { ok: true, origin: 'radio' };
  }

  if (activeMediaOrigin === 'chrome' && hasBrowserClient) {
    const msg = { v: 1, type: 'MEDIA_COMMAND', command };
    if (command === 'SEEK_RATIO' && clampedVal !== undefined) {
      msg.value = clampedVal;
    }
    sendToBrowser(msg);
    return { ok: true, origin: 'chrome' };
  }

  if (activeMediaOrigin === 'none' && command === 'TOGGLE_PLAY' && radioEnabled247) {
    startRadio(radioCategory || 'english');
    return { ok: true, origin: 'radio' };
  }

  if ((activeMediaOrigin === 'smtc' || hasSmtcSession) && winMediaAvailable) {
    sendToWinMedia(command, clampedVal, latestDurationMs);
    return { ok: true, origin: 'smtc' };
  }

  return { ok: false, reason: 'NO_ACTIVE_SESSION' };
}

module.exports = {
  ALLOWED_COMMANDS,
  routeMediaCommand
};
