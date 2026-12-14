'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('net');
const crypto = require('crypto');

const { WsBridge, decodeWsFrames } = require('../desktop/main/ws-bridge');

function createMaskedClientTextFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const mask = crypto.randomBytes(4);
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x81;
    header[1] = 0x80 | len;
  } else {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x81;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
  }
  const masked = Buffer.allocUnsafe(len);
  for (let i = 0; i < len; i++) {
    masked[i] = payload[i] ^ mask[i & 3];
  }
  return Buffer.concat([header, mask, masked]);
}

test('WsBridge completes RFC-6455 handshake, validates PLAYBACK_STATE, and broadcasts commands', async () => {
  const bridge = new WsBridge(0);
  await new Promise((resolve) => {
    bridge.once('listening', resolve);
    bridge.start();
  });

  const { port } = bridge.server.address();
  assert.ok(port > 0);

  try {
    const receivedFromClient = new Promise((resolve) => {
      bridge.once('message', resolve);
    });

    const client = net.createConnection({ host: '127.0.0.1', port });
    const secKey = crypto.randomBytes(16).toString('base64');
    await new Promise((resolve, reject) => {
      client.once('connect', () => {
        client.write(
          `GET / HTTP/1.1\r\n` +
          `Host: 127.0.0.1:${port}\r\n` +
          `Upgrade: websocket\r\n` +
          `Connection: Upgrade\r\n` +
          `Sec-WebSocket-Key: ${secKey}\r\n` +
          `Sec-WebSocket-Version: 13\r\n\r\n`
        );
      });
      client.once('data', (chunk) => {
        const str = chunk.toString('utf8');
        assert.ok(str.includes('101 Switching Protocols'));
        resolve();
      });
      client.once('error', reject);
    });

    const samplePayload = JSON.stringify({
      v: 1,
      type: 'PLAYBACK_STATE',
      sentAt: Date.now(),
      payload: {
        trackId: 'ytmusic:test',
        title: 'Starboy',
        artist: 'The Weeknd',
        durationMs: 230000,
        positionMs: 12000,
        isPlaying: true
      }
    });
    client.write(createMaskedClientTextFrame(samplePayload));

    const msg = await receivedFromClient;
    assert.equal(msg.type, 'PLAYBACK_STATE');
    assert.equal(msg.payload.title, 'Starboy');
    assert.equal(msg.payload.artist, 'The Weeknd');

    const broadcastReceived = new Promise((resolve) => {
      client.once('data', (chunk) => {
        const decoded = decodeWsFrames(chunk);
        assert.equal(decoded.frames.length, 1);
        resolve(JSON.parse(decoded.frames[0].payload.toString('utf8')));
      });
    });

    bridge.broadcast({ v: 1, type: 'MEDIA_COMMAND', command: 'TOGGLE_PLAY' });
    const cmdMsg = await broadcastReceived;
    assert.equal(cmdMsg.command, 'TOGGLE_PLAY');

    client.destroy();
  } finally {
    bridge.stop();
  }
});

test('WsBridge rejects unauthorized web page Origin headers with 403', async () => {
  const bridge = new WsBridge(0);
  await new Promise((resolve) => {
    bridge.once('listening', resolve);
    bridge.start();
  });

  const { port } = bridge.server.address();
  try {
    const client = net.createConnection({ host: '127.0.0.1', port });
    const secKey = crypto.randomBytes(16).toString('base64');
    const responseText = await new Promise((resolve, reject) => {
      client.once('connect', () => {
        client.write(
          `GET / HTTP/1.1\r\n` +
          `Host: 127.0.0.1:${port}\r\n` +
          `Origin: https://untrusted.example\r\n` +
          `Upgrade: websocket\r\n` +
          `Connection: Upgrade\r\n` +
          `Sec-WebSocket-Key: ${secKey}\r\n` +
          `Sec-WebSocket-Version: 13\r\n\r\n`
        );
      });
      client.once('data', (chunk) => resolve(chunk.toString('utf8')));
      client.once('error', reject);
    });
    assert.ok(responseText.includes('403 Forbidden'));
    client.destroy();
  } finally {
    bridge.stop();
  }
});
