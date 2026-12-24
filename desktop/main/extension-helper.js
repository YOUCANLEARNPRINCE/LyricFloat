'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync, spawn } = require('child_process');

const ALLOWED_BROWSERS = new Set(['auto', 'chrome', 'edge', 'brave', 'firefox']);
const STORE_ID_RE = /^[a-p]{32}$/;

function getBundledExtensionDir({ isPackaged, resourcesPath, appDir }) {
  if (isPackaged && resourcesPath) {
    const packagedDir = path.join(resourcesPath, 'extension');
    if (fs.existsSync(path.join(packagedDir, 'manifest.json'))) {
      return packagedDir;
    }
  }
  const devDir = path.resolve(appDir || __dirname, '..', '..', 'extension');
  if (fs.existsSync(path.join(devDir, 'manifest.json'))) {
    return devDir;
  }
  return packagedDirFallback(resourcesPath, appDir);
}

function packagedDirFallback(resourcesPath, appDir) {
  if (resourcesPath) return path.join(resourcesPath, 'extension');
  return path.resolve(appDir || __dirname, '..', '..', 'extension');
}

function findFirstExisting(candidates) {
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  return null;
}

function detectInstalledBrowsers(env = process.env) {
  const pf = env.ProgramFiles || 'C:\\Program Files';
  const pf86 = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const local = env.LOCALAPPDATA || '';

  return {
    chrome: findFirstExisting([
      path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      local ? path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe') : null
    ]),
    edge: findFirstExisting([
      path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      local ? path.join(local, 'Microsoft', 'Edge', 'Application', 'msedge.exe') : null
    ]),
    brave: findFirstExisting([
      path.join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
      path.join(pf86, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
      local ? path.join(local, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe') : null
    ]),
    firefox: findFirstExisting([
      path.join(pf, 'Mozilla Firefox', 'firefox.exe'),
      path.join(pf86, 'Mozilla Firefox', 'firefox.exe'),
      local ? path.join(local, 'Mozilla Firefox', 'firefox.exe') : null
    ])
  };
}

function pickTargetBrowser(requested, installed) {
  const req = ALLOWED_BROWSERS.has(requested) ? requested : 'auto';
  if (req !== 'auto' && installed[req]) return req;
  if (installed.chrome) return 'chrome';
  if (installed.edge) return 'edge';
  if (installed.brave) return 'brave';
  if (installed.firefox) return 'firefox';
  return null;
}

const EXTENSIONS_URLS = {
  chrome: 'chrome://extensions',
  edge: 'edge://extensions',
  brave: 'brave://extensions',
  firefox: 'about:addons'
};

function openExtensionInstallHelper({
  browser = 'auto',
  isPackaged = false,
  resourcesPath = '',
  appDir = __dirname,
  shell,
  clipboard,
  spawnFn = spawn,
  env = process.env
}) {
  const extDir = getBundledExtensionDir({ isPackaged, resourcesPath, appDir });
  const exists = fs.existsSync(path.join(extDir, 'manifest.json'));
  if (!exists) {
    return { ok: false, error: 'Bundled extension folder not found.', extDir };
  }

  let copiedToClipboard = false;
  try {
    if (clipboard && typeof clipboard.writeText === 'function') {
      clipboard.writeText(extDir);
      copiedToClipboard = true;
    }
  } catch {}

  try {
    if (shell && typeof shell.openPath === 'function') {
      shell.openPath(extDir);
    }
  } catch {}

  const installed = detectInstalledBrowsers(env);
  const target = pickTargetBrowser(browser, installed);
  let launchedBrowser = null;

  if (target && installed[target]) {
    try {
      const child = spawnFn(installed[target], [EXTENSIONS_URLS[target]], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false
      });
      if (child && typeof child.unref === 'function') child.unref();
      launchedBrowser = target;
    } catch {}
  }

  return {
    ok: true,
    extDir,
    copiedToClipboard,
    launchedBrowser,
    extensionsUrl: target ? EXTENSIONS_URLS[target] : 'chrome://extensions'
  };
}

function registerEdgeExternalExtension(edgeStoreId) {
  if (process.platform !== 'win32') return { ok: false, error: 'Windows only' };
  const id = String(edgeStoreId || '').trim().toLowerCase();
  if (!STORE_ID_RE.test(id)) {
    return { ok: false, error: 'Invalid Edge Add-ons extension ID' };
  }
  const regKey = `HKCU\\Software\\Microsoft\\Edge\\Extensions\\${id}`;
  try {
    execFileSync(
      'reg.exe',
      ['add', regKey, '/v', 'update_url', '/t', 'REG_SZ', '/d', 'https://edge.microsoft.com/extensionwebstorebase/v1/crx', '/f'],
      { windowsHide: true, stdio: 'ignore' }
    );
    return { ok: true, regKey };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : 'Registry write failed' };
  }
}

module.exports = {
  getBundledExtensionDir,
  detectInstalledBrowsers,
  openExtensionInstallHelper,
  registerEdgeExternalExtension
};
