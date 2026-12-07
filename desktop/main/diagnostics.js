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
                resolve({ ok: true, currentVersion, latestVersion: currentVersion, updateAvailable: false });
                return;
              }
              const data = JSON.parse(body);
              const tag = String(data.tag_name || '').replace(/^v/i, '').trim() || currentVersion;
              resolve({
                ok: true,
                currentVersion,
                latestVersion: tag,
                updateAvailable: tag !== currentVersion,
                releaseUrl: data.html_url || 'https://github.com/YOUCANLEARNPRINCE/LyricFloat/releases'
              });
            } catch {
              resolve({ ok: true, currentVersion, latestVersion: currentVersion, updateAvailable: false });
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
  writeDiagLog,
  openLogsFolder,
  checkForUpdates
};
