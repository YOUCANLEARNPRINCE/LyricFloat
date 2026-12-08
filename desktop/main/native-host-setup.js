'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const HOST_NAME = 'com.lyricfloat.host';
const EXT_ID_RE = /^[a-p]{32}$/;
const REG_KEYS = [
  `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${HOST_NAME}`,
  `HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\${HOST_NAME}`
];

function resolveHostExecutable({ appDir, isPackaged, resourcesPath }) {
  const candidates = [];
  if (isPackaged && resourcesPath) {
    candidates.push(path.join(resourcesPath, 'bin', 'lyricfloat-host.exe'));
  }
  candidates.push(path.join(appDir, '../bin/lyricfloat-host.exe'));
  candidates.push(path.join(appDir, '../../native-host/lyricfloat-host.exe'));
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {}
  }
  return candidates[0];
}

function getManifestPath(localAppDataDir) {
  const base = localAppDataDir || process.env.LOCALAPPDATA || process.env.APPDATA || '';
  return path.join(base, 'LyricFloat', `${HOST_NAME}.json`);
}

function queryRegDefault(regKey) {
  try {
    const out = execFileSync('reg.exe', ['query', regKey, '/ve'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 2500
    });
    const m = out.match(/REG_\w+\s+(.+)\r?\n?/i);
    return m ? m[1].trim() : null;
  } catch {
    return null;
  }
}

function getNativeHostStatus({ extensionId, localAppDataDir, appDir, isPackaged, resourcesPath }) {
  const hostExePath = resolveHostExecutable({ appDir, isPackaged, resourcesPath });
  const hostExeExists = fs.existsSync(hostExePath);
  const expectedManifestPath = getManifestPath(localAppDataDir);
  const chromeRegVal = queryRegDefault(REG_KEYS[0]);
  const edgeRegVal = queryRegDefault(REG_KEYS[1]);

  let manifestOk = false;
  let manifestPath = chromeRegVal || expectedManifestPath;
  let registeredOrigin = null;
  let manifestHostPath = null;

  try {
    if (manifestPath && fs.existsSync(manifestPath)) {
      const raw = fs.readFileSync(manifestPath, 'utf8').replace(/^\uFEFF/, '');
      const parsed = JSON.parse(raw);
      manifestHostPath = parsed.path || null;
      registeredOrigin = Array.isArray(parsed.allowed_origins) ? parsed.allowed_origins[0] || null : null;
      const expectedOrigin = extensionId && EXT_ID_RE.test(extensionId) ? `chrome-extension://${extensionId}/` : null;
      const originMatch = !expectedOrigin || registeredOrigin === expectedOrigin;
      const targetExists = Boolean(manifestHostPath && fs.existsSync(manifestHostPath));
      manifestOk = parsed.name === HOST_NAME && targetExists && originMatch;
    }
  } catch {
    manifestOk = false;
  }

  return {
    ok: Boolean(hostExeExists && chromeRegVal && manifestOk),
    hostExeExists,
    hostExePath,
    manifestPath,
    manifestHostPath,
    chromeRegOk: Boolean(chromeRegVal),
    edgeRegOk: Boolean(edgeRegVal),
    registeredOrigin
  };
}

function discoverExtensionIds(localAppDataDir) {
  const base = localAppDataDir || process.env.LOCALAPPDATA || '';
  if (!base) return [];
  const profileRoots = [
    path.join(base, 'Google', 'Chrome', 'User Data'),
    path.join(base, 'Microsoft', 'Edge', 'User Data')
  ];
  const found = new Set();
  for (const root of profileRoots) {
    if (!fs.existsSync(root)) continue;
    let dirs = [];
    try {
      dirs = fs.readdirSync(root, { withFileTypes: true })
        .filter((d) => d.isDirectory() && (d.name === 'Default' || d.name.startsWith('Profile ')))
        .map((d) => path.join(root, d.name));
    } catch { continue; }
    for (const prof of dirs) {
      for (const prefName of ['Preferences', 'Secure Preferences']) {
        const prefFile = path.join(prof, prefName);
        if (!fs.existsSync(prefFile)) continue;
        try {
          const parsed = JSON.parse(fs.readFileSync(prefFile, 'utf8'));
          const settings = parsed && parsed.extensions && parsed.extensions.settings;
          if (!settings || typeof settings !== 'object') continue;
          for (const [extId, info] of Object.entries(settings)) {
            if (!EXT_ID_RE.test(extId)) continue;
            const manifest = info && info.manifest;
            const name = manifest && typeof manifest.name === 'string' ? manifest.name : '';
            if (name.toLowerCase().includes('lyricfloat')) {
              found.add(extId);
            }
          }
        } catch {}
      }
    }
  }
  return Array.from(found);
}

function ensureNativeHostRegistered({ extensionId, localAppDataDir, appDir, isPackaged, resourcesPath }) {
  const cleanId = typeof extensionId === 'string' && EXT_ID_RE.test(extensionId.trim())
    ? extensionId.trim()
    : 'dobajogdagfhpmdgdiilepdbmjghjbpm';

  const discovered = discoverExtensionIds(localAppDataDir);
  const allOrigins = Array.from(new Set([cleanId, ...discovered]))
    .filter((id) => EXT_ID_RE.test(id))
    .map((id) => `chrome-extension://${id}/`);

  const hostExePath = resolveHostExecutable({ appDir, isPackaged, resourcesPath });
  if (!fs.existsSync(hostExePath)) {
    return {
      ok: false,
      error: `Missing host binary at ${hostExePath}`,
      status: getNativeHostStatus({ extensionId: cleanId, localAppDataDir, appDir, isPackaged, resourcesPath })
    };
  }

  const manifestPath = getManifestPath(localAppDataDir);
  const manifestObj = {
    name: HOST_NAME,
    description: 'LyricFloat Native Messaging Host',
    path: hostExePath,
    type: 'stdio',
    allowed_origins: allOrigins
  };

  try {
    fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
    // UTF-8 without BOM is required for Chrome native host manifest parser
    fs.writeFileSync(manifestPath, JSON.stringify(manifestObj, null, 2), 'utf8');

    for (const key of REG_KEYS) {
      execFileSync('reg.exe', ['add', key, '/ve', '/t', 'REG_SZ', '/d', manifestPath, '/f'], {
        windowsHide: true,
        timeout: 3000
      });
    }

    return {
      ok: true,
      status: getNativeHostStatus({ extensionId: cleanId, localAppDataDir, appDir, isPackaged, resourcesPath })
    };
  } catch (err) {
    return {
      ok: false,
      error: err && err.message ? err.message : 'Registry registration failed',
      status: getNativeHostStatus({ extensionId: cleanId, localAppDataDir, appDir, isPackaged, resourcesPath })
    };
  }
}

module.exports = {
  ensureNativeHostRegistered,
  getNativeHostStatus,
  discoverExtensionIds
};
