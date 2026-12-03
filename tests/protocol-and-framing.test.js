'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');

const { validateIncomingMessage } = require('../desktop/main/protocol');
const { PipeServer } = require('../desktop/main/pipe-server');
const { encodeFrame, extractFrames } = require('../native-host/host');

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

test('extractFrames handles fragmented and multi-message buffers', () => {
  const f1 = encodeFrame({ v: 1, type: 'PLAYER_DISCONNECTED', payload: { reason: 'a' } });
  const f2 = encodeFrame({ v: 1, type: 'PLAYER_DISCONNECTED', payload: { reason: 'b' } });
  const combined = Buffer.concat([f1, f2]);

  // Split in the middle of frame 1
  const part1 = combined.subarray(0, 10);
  const part2 = combined.subarray(10);

  const r1 = extractFrames(part1);
  assert.equal(r1.messages.length, 0);
  assert.equal(r1.remaining.length, 10);

  const r2 = extractFrames(Buffer.concat([r1.remaining, part2]));
  assert.equal(r2.messages.length, 2);
  assert.equal(r2.remaining.length, 0);
  assert.equal(r2.messages[0].payload.reason, 'a');
  assert.equal(r2.messages[1].payload.reason, 'b');
});

test('extractFrames rejects oversized frame length', () => {
  const badHeader = Buffer.alloc(4);
  badHeader.writeUInt32LE(1024 * 1024, 0);
  const res = extractFrames(badHeader);
  assert.ok(res.error);
});

test('PipeServer receives and validates NDJSON over Windows Named Pipe', async () => {
  const testPipe = `\\\\.\\pipe\\lyricfloat-test-${process.pid}-${Date.now()}`;
  const server = new PipeServer(testPipe);

  await new Promise((resolve) => {
    server.once('listening', resolve);
    server.start();
  });

  const received = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('PipeServer timeout')), 3000);
    server.once('message', (msg) => {
      clearTimeout(timer);
      resolve(msg);
    });

    const client = net.connect(testPipe, () => {
      client.write(
        `${JSON.stringify({
          v: 1,
          type: 'PLAYBACK_STATE',
          payload: {
            title: 'Test Track',
            artist: 'Test Artist',
            durationMs: 180000,
            positionMs: 12000,
            isPlaying: true
          }
        })}\n`
      );
      client.end();
    });
  });

  assert.equal(received.payload.title, 'Test Track');
  assert.equal(received.payload.positionMs, 12000);
  server.stop();
});
