'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { validateIncomingMessage } = require('../desktop/main/protocol');

test('validateIncomingMessage accepts valid PLAYBACK_STATE', () => {
  const res = validateIncomingMessage({
    v: 1,
    type: 'PLAYBACK_STATE',
    sentAt: 1733034567890,
    payload: {
      trackId: 't1',
      title: 'Shape of You',
      artist: 'Ed Sheeran',
      album: 'Divide',
      durationMs: 233713,
      positionMs: 45210,
      isPlaying: true,
      playbackRate: 1.0,
      volume: 0.72,
      muted: false,
      shuffle: true,
      repeat: 'context',
      source: 'mediaSession'
    }
  });

  assert.equal(res.ok, true);
  assert.equal(res.value.payload.title, 'Shape of You');
  assert.equal(res.value.payload.isPlaying, true);
  assert.equal(res.value.payload.volume, 0.72);
  assert.equal(res.value.payload.shuffle, true);
  assert.equal(res.value.payload.repeat, 'context');
});

test('validateIncomingMessage rejects invalid version and negative position', () => {
  assert.equal(validateIncomingMessage({ v: 2, type: 'PLAYER_DISCONNECTED' }).ok, false);
  assert.equal(
    validateIncomingMessage({
      v: 1,
      type: 'PLAYBACK_STATE',
      payload: {
        title: 'Song',
        artist: 'Artist',
        durationMs: 1000,
        positionMs: -5,
        isPlaying: true
      }
    }).ok,
    false
  );
});
