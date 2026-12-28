'use strict';

const fs = require('fs');
const path = require('path');
const https = require('https');
const { spawn } = require('child_process');

const ALLOWED_DOWNLOAD_PREFIX = 'https://github.com/YOUCANLEARNPRINCE/LyricFloat/releases/download/';
const ALLOWED_TAG_PREFIX = 'https://github.com/YOUCANLEARNPRINCE/LyricFloat/releases/tag/';
const RELEASES_API_URL = 'https://api.github.com/repos/YOUCANLEARNPRINCE/LyricFloat/releases?per_page=10';

function isAllowedDownloadUrl(url) {
  return typeof url === 'string' && url.startsWith(ALLOWED_DOWNLOAD_PREFIX);
}

function isAllowedTagUrl(url) {
  return typeof url === 'string' && url.startsWith(ALLOWED_TAG_PREFIX);
}

function parseLatestExperiment(releases) {
  if (!Array.isArray(releases)) return null;
  for (const rel of releases) {
    if (!rel || rel.draft || !rel.prerelease) continue;
    const tag = String(rel.tag_name || '').trim();
    if (!/^experiment-[a-zA-Z0-9._-]+$/i.test(tag)) continue;
    const assets = Array.isArray(rel.assets) ? rel.assets : [];
    const setupAsset = assets.find((a) =>
      a &&
      typeof a.name === 'string' &&
      /Setup\.exe$/i.test(a.name) &&
      isAllowedDownloadUrl(a.browser_download_url)
    );
    if (!setupAsset) continue;
    return {
      tag,
      name: String(rel.name || tag).trim(),
      setupFilename: setupAsset.name,
      setupUrl: setupAsset.browser_download_url,
      htmlUrl: isAllowedTagUrl(rel.html_url) ? rel.html_url : `${ALLOWED_TAG_PREFIX}${tag}`
    };
  }
  return null;
}

function fetchLatestExperiment(currentVersion) {
  return new Promise((resolve) => {
    try {
      const req = https.get(
        RELEASES_API_URL,
        {
          headers: { 'User-Agent': `LyricFloat/${currentVersion}` },
          timeout: 5000
        },
        (res) => {
          let body = '';
          res.on('data', (chunk) => { body += chunk; });
          res.on('end', () => {
            try {
              if (res.statusCode !== 200) {
                resolve(null);
                return;
              }
              resolve(parseLatestExperiment(JSON.parse(body)));
            } catch {
              resolve(null);
            }
          });
        }
      );
      req.on('error', () => resolve(null));
      req.on('timeout', () => {
        try { req.destroy(); } catch {}
        resolve(null);
      });
    } catch {
      resolve(null);
    }
  });
}

function shouldPromptExperiment({ isPackaged, isWindowsStore, currentVersion, seenTag, experiment }) {
  if (!isPackaged || isWindowsStore) return false;
  if (typeof currentVersion === 'string' && currentVersion.includes('-experiment')) return false;
  if (!experiment || !experiment.tag || !isAllowedDownloadUrl(experiment.setupUrl)) return false;
  if (seenTag && seenTag === experiment.tag) return false;
  return true;
}

function findLocalUninstaller(execPath) {
  if (typeof execPath !== 'string' || !execPath) return null;
  const dir = path.dirname(execPath);
  const candidate = path.join(dir, 'Uninstall LyricFloat.exe');
  try {
    if (fs.existsSync(candidate)) return candidate;
  } catch {}
  return null;
}

async function promptForExperiment({ dialog, shell, app, experiment, currentVersion, onSeen, writeDiagLog = () => {} }) {
  if (!experiment || !isAllowedDownloadUrl(experiment.setupUrl)) return 'ignored';

  const choice = await dialog.showMessageBox({
    type: 'question',
    title: `Try ${experiment.name}?`,
    message: `A new experimental version (${experiment.tag}) is available.`,
    detail:
      'Would you like to keep it separate beside LyricFloat, or replace your existing version?\n\n' +
      '• Keep Separate (Recommended): Installs in its own folder with separate settings. Your current app stays untouched.\n' +
      '• Replace Existing: Downloads Experiment 1 and guides you to uninstall your current LyricFloat first.\n\n' +
      'Note: Experiment 1 is a pre-release (drops themes, layout editor & owl, and does not auto-update).',
    buttons: ['Keep Separate', 'Replace Existing', 'Not Now'],
    defaultId: 0,
    cancelId: 2,
    noLink: true
  });

  if (typeof onSeen === 'function') {
    try { onSeen(experiment.tag); } catch {}
  }

  if (choice.response === 0) {
    await shell.openExternal(experiment.setupUrl);
    writeDiagLog(`experiment prompt: keep separate (${experiment.tag})`);
    dialog.showMessageBox({
      type: 'info',
      title: 'Downloading Experiment 1',
      message: `${experiment.setupFilename} is downloading in your browser.`,
      detail: 'Run the installer to install Experiment 1 beside LyricFloat. Close normal LyricFloat while trying it so both do not fight over the browser extension connection.'
    }).catch(() => {});
    return 'separate';
  }

  if (choice.response === 1) {
    const confirm = await dialog.showMessageBox({
      type: 'warning',
      title: 'Replace Existing LyricFloat?',
      message: `Replace LyricFloat v${currentVersion} with ${experiment.tag}?`,
      detail:
        'This downloads Experiment 1 in your browser and opens the LyricFloat uninstaller (if installed). ' +
        'Finish uninstalling LyricFloat, then run the downloaded Experiment 1 installer.',
      buttons: ['Download & Uninstall Current', 'Keep Separate Instead', 'Cancel'],
      defaultId: 0,
      cancelId: 2,
      noLink: true
    });

    if (confirm.response === 1) {
      await shell.openExternal(experiment.setupUrl);
      writeDiagLog(`experiment prompt: switched to keep separate (${experiment.tag})`);
      return 'separate';
    }
    if (confirm.response !== 0) {
      return 'cancelled';
    }

    await shell.openExternal(experiment.setupUrl);
    writeDiagLog(`experiment prompt: replace existing (${experiment.tag})`);
    const uninstaller = findLocalUninstaller(process.execPath);
    if (uninstaller) {
      setTimeout(() => {
        try {
          const child = spawn(uninstaller, [], { detached: true, stdio: 'ignore' });
          child.unref();
          if (app && typeof app.quit === 'function') app.quit();
        } catch (err) {
          writeDiagLog(`experiment uninstaller launch error: ${err && err.message ? err.message : err}`);
        }
      }, 600);
      return 'replace-uninstaller';
    }

    dialog.showMessageBox({
      type: 'info',
      title: 'Portable Version Detected',
      message: `${experiment.setupFilename} is downloading in your browser.`,
      detail: 'Because you are running a portable build, simply close and delete this portable EXE after installing Experiment 1.'
    }).catch(() => {});
    return 'replace-portable';
  }

  writeDiagLog(`experiment prompt: dismissed (${experiment.tag})`);
  return 'dismissed';
}

module.exports = {
  isAllowedDownloadUrl,
  isAllowedTagUrl,
  parseLatestExperiment,
  fetchLatestExperiment,
  shouldPromptExperiment,
  findLocalUninstaller,
  promptForExperiment
};
