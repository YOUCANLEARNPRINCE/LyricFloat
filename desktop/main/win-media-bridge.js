'use strict';

const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { spawn } = require('child_process');

class WinMediaBridge extends EventEmitter {
  constructor({ appDir, isPackaged, resourcesPath }) {
    super();
    this.exePath = this.resolveBinary({ appDir, isPackaged, resourcesPath });
    this.proc = null;
    this.buffer = '';
    this.stopped = false;
    this.restartTimer = null;
    this.quickExits = 0;
    this.leftOut = '';
    this.available = process.platform === 'win32' && fs.existsSync(this.exePath);
  }

  resolveBinary({ appDir, isPackaged, resourcesPath }) {
    const candidates = [];
    if (isPackaged && resourcesPath) {
      candidates.push(path.join(resourcesPath, 'bin', 'lyricfloat-winmedia.exe'));
    }
    candidates.push(path.join(appDir, '../bin/lyricfloat-winmedia.exe'));
    for (const c of candidates) {
      if (fs.existsSync(c)) return c;
    }
    return candidates[0];
  }

  start() {
    this.stopped = false;
    this.available = process.platform === 'win32' && fs.existsSync(this.exePath);
    if (!this.available || this.proc) return this.available;

    try {
      this.proc = spawn(this.exePath, [], {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true
      });
    } catch {
      this.proc = null;
      return false;
    }

    if (this.proc.stderr) {
      this.proc.stderr.setEncoding('utf8');
      this.proc.stderr.on('data', (chunk) => {
        const msg = String(chunk || '').trim();
        if (msg) this.emit('stderr', msg);
      });
    }

    const proc = this.proc;
    const startedAt = Date.now();
    // Writing to a helper that just closed reports here instead of throwing
    proc.stdin.on('error', () => {});

    this.buffer = '';
    // A new helper leaves nothing out yet
    this.leftOut = 'LEAVE_OUT';
    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (chunk) => {
      this.buffer += chunk;
      let idx;
      while ((idx = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, idx).trim();
        this.buffer = this.buffer.slice(idx + 1);
        if (!line) continue;
        try {
          const msg = JSON.parse(line);
          if (msg && msg.type === 'AUDIO_STATE') {
            this.emit('audio', {
              volume: typeof msg.volume === 'number' ? msg.volume : 1,
              muted: Boolean(msg.muted)
            });
          } else if (msg && msg.type === 'BACKDROP') {
            this.emit('backdrop', String(msg.slot || ''), Buffer.from(msg.jpeg, 'base64'));
          } else if (msg && msg.type === 'SMTC_STATE') {
            this.emit('smtc', msg);
          }
        } catch {}
      }
    });

    proc.on('exit', () => {
      if (this.proc === proc) this.proc = null;
      this.emit('exited');
      // A helper that keeps closing at once is tried less and less often
      this.quickExits = Date.now() - startedAt < 10000 ? this.quickExits + 1 : 0;
      if (!this.stopped && !this.restartTimer) {
        this.restartTimer = setTimeout(() => {
          this.restartTimer = null;
          this.start();
        }, Math.min(60000, 2500 * 2 ** Math.max(0, this.quickExits - 1)));
        if (this.restartTimer.unref) this.restartTimer.unref();
      }
    });

    proc.on('error', () => {
      if (this.proc === proc) this.proc = null;
    });

    this.emit('started');
    return true;
  }

  stop() {
    this.stopped = true;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.proc) {
      try {
        this.writeLine('QUIT');
      } catch {}
      const ref = this.proc;
      this.proc = null;
      setTimeout(() => {
        try {
          if (!ref.killed) ref.kill();
        } catch {}
      }, 250);
    }
  }

  writeLine(line) {
    if (!this.proc || !this.proc.stdin || !this.proc.stdin.writable) return false;
    try {
      this.proc.stdin.write(`${line}\n`);
      return true;
    } catch {
      return false;
    }
  }

  setVolume(level) {
    const clamped = Math.max(0, Math.min(1, Number(level) || 0));
    return this.writeLine(`SET_VOLUME ${clamped.toFixed(3)}`);
  }

  toggleMute() {
    return this.writeLine('TOGGLE_MUTE');
  }

  /** region: physical screen pixels. size: how large the pictures sent back should be. */
  startBackdrop(slot, region, size, everyMs) {
    const n = [region.x, region.y, region.width, region.height, size.width, size.height, everyMs].map(Math.round);
    return this.writeLine(`BACKDROP ${slot} ${n.join(' ')}`);
  }

  stopBackdrop(slot) {
    return this.writeLine(`BACKDROP ${slot} OFF`);
  }

  /** Takes no new pictures for this long. */
  pauseBackdrops(ms) {
    return this.writeLine(`BACKDROP_PAUSE ${Math.round(ms)}`);
  }

  /** handles: windows that must not show up in the pictures, as Electron's handle buffers. */
  leaveOut(handles) {
    const ids = handles.map((h) => (h.length >= 8 ? h.readBigUInt64LE(0) : BigInt(h.readUInt32LE(0))).toString());
    const line = `LEAVE_OUT ${ids.join(' ')}`.trim();
    if (line === this.leftOut) return true;
    this.leftOut = line;
    return this.writeLine(line);
  }

  sendMediaCommand(command, value, durationMs = 0) {
    if (command === 'SET_VOLUME') return this.setVolume(value);
    if (command === 'TOGGLE_MUTE') return this.toggleMute();
    if (command === 'TOGGLE_PLAY') return this.writeLine('TOGGLE_PLAY');
    if (command === 'NEXT') return this.writeLine('NEXT');
    if (command === 'PREV') return this.writeLine('PREV');
    if (command === 'SHUFFLE') return this.writeLine('SHUFFLE');
    if (command === 'REPEAT') return this.writeLine('REPEAT');
    if (command === 'SEEK_RATIO' && typeof value === 'number' && durationMs > 0) {
      const targetMs = Math.round(Math.max(0, Math.min(1, value)) * durationMs);
      return this.writeLine(`SEEK_MS ${targetMs}`);
    }
    return false;
  }
}

module.exports = {
  WinMediaBridge
};
