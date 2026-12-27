'use strict';

const net = require('net');
const { EventEmitter } = require('events');
const { MAX_MESSAGE_BYTES, validateIncomingMessage } = require('./protocol');

const PIPE_PATH = '\\\\.\\pipe\\lyricfloat-ipc';

class PipeServer extends EventEmitter {
  constructor(pipePath = PIPE_PATH) {
    super();
    this.pipePath = pipePath;
    this.server = null;
    this.clients = new Set();
  }

  start() {
    if (this.server) return;

    this.server = net.createServer((socket) => {
      this.clients.add(socket);
      let buffer = '';

      socket.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        if (buffer.length > MAX_MESSAGE_BYTES * 2) {
          buffer = '';
          socket.destroy();
          return;
        }

        let newlineIdx;
        while ((newlineIdx = buffer.indexOf('\n')) !== -1) {
          const line = buffer.slice(0, newlineIdx).trim();
          buffer = buffer.slice(newlineIdx + 1);
          if (!line) continue;
          if (Buffer.byteLength(line, 'utf8') > MAX_MESSAGE_BYTES) continue;

          try {
            const parsed = JSON.parse(line);
            const result = validateIncomingMessage(parsed);
            if (result.ok) {
              this.emit('message', result.value, socket);
            }
          } catch {
            // Ignore malformed JSON lines
          }
        }
      });

      socket.on('close', () => {
        this.clients.delete(socket);
      });

      socket.on('error', () => {
        this.clients.delete(socket);
      });
    });

    this.server.on('error', (err) => {
      if (err && err.code === 'EADDRINUSE' && !this.stopped) {
        setTimeout(() => {
          if (this.server && !this.stopped && !this.server.listening) {
            try {
              this.server.listen(this.pipePath);
            } catch {}
          }
        }, 1200).unref();
      }
      this.emit('error', err);
    });

    this.stopped = false;
    this.server.listen(this.pipePath, () => {
      this.emit('listening', this.pipePath);
    });
  }

  broadcast(obj) {
    const line = `${JSON.stringify(obj)}\n`;
    for (const client of this.clients) {
      if (!client.destroyed) {
        client.write(line);
      }
    }
  }

  stop() {
    this.stopped = true;
    for (const client of this.clients) {
      client.destroy();
    }
    this.clients.clear();
    if (this.server) {
      this.server.close();
      this.server = null;
    }
  }
}

module.exports = {
  PIPE_PATH,
  PipeServer
};
