'use strict';

const MAX_MESSAGE_BYTES = 16 * 1024;
const MAX_STR_LEN = 512;

function isFiniteNonNeg(val) {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0;
}

function isValidString(val, allowEmpty = false) {
  if (typeof val !== 'string') return false;
  if (!allowEmpty && val.trim().length === 0) return false;
  return val.length <= MAX_STR_LEN;
}

/**
 * Validates an incoming IPC message from Chrome Extension -> Native Host -> Electron.
 * @param {unknown} msg
 * @returns {{ ok: true, value: object } | { ok: false, error: string }}
 */
function validateIncomingMessage(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    return { ok: false, error: 'Message must be a JSON object' };
  }
  if (msg.v !== 1) {
    return { ok: false, error: 'Unsupported protocol version' };
  }
  if (typeof msg.type !== 'string') {
    return { ok: false, error: 'Missing message type' };
  }

  const sentAt = isFiniteNonNeg(msg.sentAt) ? msg.sentAt : Date.now();
  const payload = msg.payload && typeof msg.payload === 'object' ? msg.payload : null;

  if (msg.type === 'PLAYBACK_STATE') {
    if (!payload) return { ok: false, error: 'Missing PLAYBACK_STATE payload' };
    if (!isValidString(payload.title)) return { ok: false, error: 'Invalid title' };
    if (!isValidString(payload.artist)) return { ok: false, error: 'Invalid artist' };
    if (payload.album !== undefined && payload.album !== null && !isValidString(payload.album, true)) {
      return { ok: false, error: 'Invalid album' };
    }
    if (!isFiniteNonNeg(payload.durationMs)) return { ok: false, error: 'Invalid durationMs' };
    if (!isFiniteNonNeg(payload.positionMs)) return { ok: false, error: 'Invalid positionMs' };
    if (typeof payload.isPlaying !== 'boolean') return { ok: false, error: 'Invalid isPlaying' };

    const playbackRate =
      typeof payload.playbackRate === 'number' && Number.isFinite(payload.playbackRate) && payload.playbackRate > 0 && payload.playbackRate <= 4
        ? payload.playbackRate
        : 1.0;

    return {
      ok: true,
      value: {
        v: 1,
        type: 'PLAYBACK_STATE',
        sentAt,
        payload: {
          trackId: isValidString(payload.trackId, true) ? payload.trackId : '',
          title: payload.title.trim(),
          artist: payload.artist.trim(),
          album: typeof payload.album === 'string' ? payload.album.trim() : '',
          artworkUrl:
            typeof payload.artworkUrl === 'string' && payload.artworkUrl.startsWith('https://') && payload.artworkUrl.length <= MAX_STR_LEN
              ? payload.artworkUrl
              : '',
          durationMs: Math.round(payload.durationMs),
          positionMs: Math.round(payload.positionMs),
          isPlaying: payload.isPlaying,
          playbackRate,
          volume:
            typeof payload.volume === 'number' && Number.isFinite(payload.volume)
              ? Math.max(0, Math.min(1, payload.volume))
              : 1.0,
          muted: Boolean(payload.muted),
          shuffle: Boolean(payload.shuffle),
          repeat: payload.repeat === 'track' || payload.repeat === 'context' ? payload.repeat : 'off',
          url:
            typeof payload.url === 'string' && payload.url.startsWith('https://') && payload.url.length <= MAX_STR_LEN
              ? payload.url
              : '',
          source: payload.source === 'dom' ? 'dom' : 'mediaSession'
        }
      }
    };
  }

  if (msg.type === 'PLAYER_DISCONNECTED') {
    const reason = payload && isValidString(payload.reason, true) ? payload.reason : 'disconnected';
    return {
      ok: true,
      value: {
        v: 1,
        type: 'PLAYER_DISCONNECTED',
        sentAt,
        payload: { reason }
      }
    };
  }

  return { ok: false, error: `Unknown message type: ${msg.type}` };
}

module.exports = {
  MAX_MESSAGE_BYTES,
  validateIncomingMessage
};
