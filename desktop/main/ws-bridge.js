'use strict';

const http = require('http');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const { MAX_MESSAGE_BYTES, validateIncomingMessage } = require('./protocol');

const DEFAULT_WS_PORT = 29741;
const WS_MAGIC_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function encodeWsTextFrame(text) {
  const payload = Buffer.from(String(text), 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x81; // FIN + text opcode
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function decodeWsFrames(buffer) {
  const frames = [];
  let offset = 0;

  while (offset + 2 <= buffer.length) {
    const firstByte = buffer[offset];
    const secondByte = buffer[offset + 1];
    const opcode = firstByte & 0x0f;
    const masked = (secondByte & 0x80) !== 0;
    let payloadLen = secondByte & 0x7f;
    let cursor = offset + 2;

    if (payloadLen === 126) {
      if (cursor + 2 > buffer.length) break;
      payloadLen = buffer.readUInt16BE(cursor);
      cursor += 2;
    } else if (payloadLen === 127) {
      if (cursor + 8 > buffer.length) break;
      const bigLen = buffer.readBigUInt64BE(cursor);
      if (bigLen > BigInt(MAX_MESSAGE_BYTES * 2)) {
        return { frames, remaining: Buffer.alloc(0), error: 'Frame too large' };
      }
      payloadLen = Number(bigLen);
      cursor += 8;
    }

    if (payloadLen > MAX_MESSAGE_BYTES * 2) {
      return { frames, remaining: Buffer.alloc(0), error: 'Frame too large' };
    }

    const maskSize = masked ? 4 : 0;
    if (cursor + maskSize + payloadLen > buffer.length) break;

    let payload = buffer.subarray(cursor + maskSize, cursor + maskSize + payloadLen);
    if (masked) {
      const mask = buffer.subarray(cursor, cursor + 4);
      const unmasked = Buffer.allocUnsafe(payloadLen);
      for (let i = 0; i < payloadLen; i++) {
        unmasked[i] = payload[i] ^ mask[i & 3];
      }
      payload = unmasked;
    }

    frames.push({ opcode, payload });
    offset = cursor + maskSize + payloadLen;
  }

  return { frames, remaining: buffer.subarray(offset), error: null };
}

function isAllowedOrigin(origin) {
  if (!origin) return true;
  if (typeof origin !== 'string') return false;
  return origin.startsWith('chrome-extension://') || origin.startsWith('edge-extension://');
}

class WsBridge extends EventEmitter {
  constructor(port = DEFAULT_WS_PORT) {
    super();
    this.port = port;
    this.server = null;
    this.clients = new Set();
    this.stopped = false;
  }

  start() {
    if (this.server) return;
    this.stopped = false;

    this.server = http.createServer((_req, res) => {
      res.writeHead(426, { 'Content-Type': 'text/plain' });
      res.end('LyricFloat WebSocket Bridge');
    });

    this.server.on('upgrade', (req, socket) => {
      const origin = req.headers.origin;
      if (!isAllowedOrigin(origin)) {
        try {
          socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        } catch {}
        socket.destroy();
        return;
      }
      const key = req.headers['sec-websocket-key'];
      if (!key || typeof key !== 'string') {
        socket.destroy();
        return;
      }

      const accept = crypto
        .createHash('sha1')
        .update(key + WS_MAGIC_GUID)
        .digest('base64');

      socket.write(
        'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${accept}\r\n` +
        '\r\n'
      );

      this.clients.add(socket);
      this.emit('clients');
      let recvBuf = Buffer.alloc(0);

      socket.on('data', (chunk) => {
        recvBuf = Buffer.concat([recvBuf, chunk]);
        if (recvBuf.length > MAX_MESSAGE_BYTES * 4) {
          recvBuf = Buffer.alloc(0);
          socket.destroy();
          return;
        }

        const { frames, remaining, error } = decodeWsFrames(recvBuf);
        if (error) {
          recvBuf = Buffer.alloc(0);
          socket.destroy();
          return;
        }
        recvBuf = remaining;

        for (const frame of frames) {
          if (frame.opcode === 0x8) {
            // Close frame
            try { socket.end(Buffer.from([0x88, 0x00])); } catch {}
            this.clients.delete(socket);
            return;
          }
          if (frame.opcode === 0x9) {
            // Ping -> Pong (RFC 6455 control frames max 125 bytes)
            if (frame.payload.length <= 125) {
              try {
                const pong = Buffer.concat([Buffer.from([0x8a, frame.payload.length]), frame.payload]);
                socket.write(pong);
              } catch {}
            }
            continue;
          }
          if (frame.opcode === 0x1) {
            const text = frame.payload.toString('utf8').trim();
            if (!text || Buffer.byteLength(text, 'utf8') > MAX_MESSAGE_BYTES) continue;
            try {
              const parsed = JSON.parse(text);
              const result = validateIncomingMessage(parsed);
              if (result.ok) {
                this.emit('message', result.value, socket);
              }
            } catch {
              // Ignore malformed JSON
            }
          }
        }
      });

      socket.on('close', () => {
        this.clients.delete(socket);
        this.emit('clients');
      });
      socket.on('error', () => this.clients.delete(socket));
    });

    this.server.on('error', (err) => {
      if (err && err.code === 'EADDRINUSE' && !this.stopped) {
        setTimeout(() => {
          if (this.server && !this.stopped && !this.server.listening) {
            try { this.server.listen(this.port, '127.0.0.1'); } catch {}
          }
        }, 1500).unref();
      }
      this.emit('error', err);
    });

    this.server.listen(this.port, '127.0.0.1', () => {
      this.emit('listening', this.port);
    });
  }

  /** Sends to every browser, or only to the given one. */
  broadcast(obj, only = null) {
    if (this.clients.size === 0) return;
    const frame = encodeWsTextFrame(JSON.stringify(obj));
    for (const socket of this.clients) {
      if (only && socket !== only) continue;
      if (!socket.destroyed) {
        try {
          socket.write(frame);
        } catch {
          this.clients.delete(socket);
        }
      }
    }
  }

  stop() {
    this.stopped = true;
    for (const socket of this.clients) {
      try { socket.destroy(); } catch {}
    }
    this.clients.clear();
    if (this.server) {
      try { this.server.close(); } catch {}
      this.server = null;
    }
  }
}

module.exports = {
  DEFAULT_WS_PORT,
  WsBridge,
  encodeWsTextFrame,
  decodeWsFrames
};
