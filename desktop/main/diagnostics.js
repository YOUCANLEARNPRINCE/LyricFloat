'use strict';

const fs = require('fs');
const path = require('path');
const https = require('https');

function writeDiagLog(userDataPath, message) {
  try {
    const logDir = path.join(userDataPath, 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    const logFile = path.join(logDir, 'main.log');
    try {
      if (fs.existsSync(logFile) && fs.statSync(logFile).size > 524288) {
        fs.renameSync(logFile, path.join(logDir, 'main.prev.log'));
      }
    } catch {}
    fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${message}\n`);
  } catch {}
}

async function openLogsFolder(userDataPath, shell) {
  const logDir = path.join(userDataPath, 'logs');
  fs.mkdirSync(logDir, { recursive: true });
  writeDiagLog(userDataPath, 'Opened logs folder from Studio');
  await shell.openPath(logDir);
  return { ok: true, logDir };
}

function isNewer(version, than) {
  const [a, b] = [version, than].map((v) => String(v).split('-')[0].split('.').map((n) => Number(n) || 0));
  for (let i = 0; i < 3; i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  }
  return false;
}

function checkForUpdates(currentVersion) {
  return new Promise((resolve) => {
    try {
      const req = https.get(
        'https://api.github.com/repos/YOUCANLEARNPRINCE/LyricFloat/releases/latest',
        {
          headers: { 'User-Agent': `LyricFloat/${currentVersion}` },
          timeout: 4500
        },
        (res) => {
          let body = '';
          res.on('data', (c) => { body += c; });
          res.on('end', () => {
            try {
              if (res.statusCode !== 200) {
                resolve({ ok: false, currentVersion, updateAvailable: false });
                return;
              }
              const data = JSON.parse(body);
              const tag = String(data.tag_name || '').replace(/^v/i, '').trim() || currentVersion;
              resolve({
                ok: true,
                currentVersion,
                latestVersion: tag,
                updateAvailable: isNewer(tag, currentVersion),
                releaseUrl: data.html_url || 'https://github.com/YOUCANLEARNPRINCE/LyricFloat/releases'
              });
            } catch {
              resolve({ ok: false, currentVersion, updateAvailable: false });
            }
          });
        }
      );
      req.on('error', () => resolve({ ok: false, currentVersion, updateAvailable: false }));
      req.on('timeout', () => {
        try { req.destroy(); } catch {}
        resolve({ ok: false, currentVersion, updateAvailable: false });
      });
    } catch {
      resolve({ ok: false, currentVersion, updateAvailable: false });
    }
  });
}

module.exports = {
  isNewer,
  writeDiagLog,
  openLogsFolder,
  checkForUpdates
};
