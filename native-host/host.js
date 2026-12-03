'use strict';

const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const { validateIncomingMessage } = require('../desktop/main/protocol');

const PIPE_PATH = '\\\\.\\pipe\\lyricfloat-ipc';
const MAX_FRAME_BYTES = 64 * 1024;

function extractFrames(buffer) {
  const messages = [];
  let offset = 0;

  while (buffer.length - offset >= 4) {
    const msgLen = buffer.readUInt32LE(offset);
    if (msgLen === 0 || msgLen > MAX_FRAME_BYTES) {
      return {
        messages,
        remaining: Buffer.alloc(0),
        error: `Invalid frame length: ${msgLen}`
      };
    }

    if (buffer.length - offset < 4 + msgLen) {
      break;
    }

    const jsonStr = buffer.subarray(offset + 4, offset + 4 + msgLen).toString('utf8');
    offset += 4 + msgLen;

    try {
      const parsed = JSON.parse(jsonStr);
      messages.push(parsed);
    } catch {
      // Skip malformed JSON frame
    }
  }

  return {
    messages,
    remaining: offset > 0 ? buffer.subarray(offset) : buffer
  };
}

function encodeFrame(obj) {
  const payload = Buffer.from(JSON.stringify(obj), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(payload.length, 0);
  return Buffer.concat([header, payload]);
}

function tryLaunchDesktopApp() {
  const rootDir = path.resolve(__dirname, '..');
  const packagedExe = path.join(rootDir, 'release', 'LyricFloat-win32-x64', 'LyricFloat.exe');
  const devElectronExe = path.join(rootDir, 'desktop', 'node_modules', 'electron', 'dist', 'electron.exe');
  const desktopDir = path.join(rootDir, 'desktop');

  try {
    if (fs.existsSync(packagedExe)) {
      const child = spawn(packagedExe, [], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false
      });
      child.unref();
      return true;
    }
    if (fs.existsSync(devElectronExe)) {
      const child = spawn(devElectronExe, [desktopDir], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false
      });
      child.unref();
      return true;
    }
  } catch {
    // Ignore spawn errors
  }
  return false;
}

function startHost() {
  let stdinBuffer = Buffer.alloc(0);
  let pipeSocket = null;
  let pipeConnected = false;
  let latestPendingMsg = null;
  let reconnectTimer = null;
  let reconnectDelayMs = 1000;
  let lastAutoLaunchMs = 0;

  function sendToChrome(obj) {
    try {
      process.stdout.write(encodeFrame(obj));
    } catch {}
  }

  function maybeAutoLaunch(force = false) {
    if (pipeConnected) return;
    const now = Date.now();
    if (!force && now - lastAutoLaunchMs < 30000) return;
    lastAutoLaunchMs = now;
    if (tryLaunchDesktopApp()) {
      reconnectDelayMs = 700;
      scheduleReconnect();
    }
  }

  function writeToPipe(msgObj) {
    if (pipeSocket && pipeConnected && !pipeSocket.destroyed) {
      pipeSocket.write(`${JSON.stringify(msgObj)}\n`);
      return true;
    }
    latestPendingMsg = msgObj;
    if (msgObj.type === 'PLAYBACK_STATE' && msgObj.payload && msgObj.payload.isPlaying) {
      maybeAutoLaunch(false);
    }
    return false;
  }

  function scheduleReconnect() {
    if (reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      reconnectDelayMs = Math.min(6000, Math.round(reconnectDelayMs * 1.4));
      connectPipe();
    }, reconnectDelayMs);
  }

  function connectPipe() {
    if (pipeSocket && !pipeSocket.destroyed) return;

    const socket = net.connect(PIPE_PATH);
    pipeSocket = socket;

    socket.on('connect', () => {
      pipeConnected = true;
      reconnectDelayMs = 1000;
      sendToChrome({ v: 1, type: 'HOST_STATUS', electronConnected: true });

      if (latestPendingMsg) {
        const pending = latestPendingMsg;
        latestPendingMsg = null;
        writeToPipe(pending);
      }
    });

    let pipeBuf = '';
    socket.on('data', (chunk) => {
      pipeBuf += chunk.toString('utf8');
      let nl;
      while ((nl = pipeBuf.indexOf('\n')) !== -1) {
        const line = pipeBuf.slice(0, nl).trim();
        pipeBuf = pipeBuf.slice(nl + 1);
        if (!line) continue;
        try {
          sendToChrome(JSON.parse(line));
        } catch {}
      }
    });

    socket.on('error', () => {
      if (pipeConnected) {
        sendToChrome({ v: 1, type: 'HOST_STATUS', electronConnected: false });
      }
      pipeConnected = false;
    });

    socket.on('close', () => {
      if (pipeConnected) {
        sendToChrome({ v: 1, type: 'HOST_STATUS', electronConnected: false });
      }
      pipeConnected = false;
      pipeSocket = null;
      scheduleReconnect();
    });
  }

  process.stdin.on('data', (chunk) => {
    stdinBuffer = Buffer.concat([stdinBuffer, chunk]);
    const { messages, remaining, error } = extractFrames(stdinBuffer);
    stdinBuffer = remaining;

    if (error) {
      sendToChrome({ v: 1, type: 'HOST_ERROR', error });
      process.exit(1);
    }

    for (const rawMsg of messages) {
      if (rawMsg && rawMsg.type === 'LAUNCH_APP') {
        maybeAutoLaunch(true);
        continue;
      }
      const validated = validateIncomingMessage(rawMsg);
      if (validated.ok) {
        writeToPipe(validated.value);
      }
    }
  });

  process.stdin.on('end', () => {
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (pipeSocket && !pipeSocket.destroyed) pipeSocket.destroy();
    process.exit(0);
  });

  process.stdin.on('close', () => {
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (pipeSocket && !pipeSocket.destroyed) pipeSocket.destroy();
    process.exit(0);
  });

  connectPipe();
}

if (require.main === module) {
  startHost();
}

module.exports = {
  MAX_FRAME_BYTES,
  extractFrames,
  encodeFrame
};
