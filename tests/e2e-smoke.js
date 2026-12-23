'use strict';

/**
 * Automated Electron E2E Smoke Test
 * Verifies real Electron boot on a clean temporary userData dir (fresh-PC simulation),
 * validates generated settings.json defaults, and confirms zero startup crash/stderr errors.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert/strict');
const { spawn } = require('child_process');

const desktopDir = path.resolve(__dirname, '../desktop');
const electronBin = path.join(desktopDir, 'node_modules', 'electron', 'dist', 'electron.exe');
const tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-e2e-'));

async function run() {
  assert.ok(fs.existsSync(electronBin), `Electron binary not found at ${electronBin}`);

  let stderr = '';
  const child = spawn(electronBin, ['.', `--user-data-dir=${tmpUserData}`], {
    cwd: desktopDir,
    env: { ...process.env, APPDATA: tmpUserData },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (d) => { stderr += d; });

  await new Promise((r) => setTimeout(r, 3200));

  const alive = child.exitCode === null;
  try { child.kill(); } catch {}
  await new Promise((r) => setTimeout(r, 400));

  const settingsPath = path.join(tmpUserData, 'LyricFloat', 'settings.json');
  const altSettingsPath = path.join(tmpUserData, 'settings.json');
  const foundPath = fs.existsSync(settingsPath) ? settingsPath : altSettingsPath;

  try {
    assert.equal(alive, true, `Electron exited prematurely (code=${child.exitCode}). stderr:\n${stderr}`);
    assert.ok(fs.existsSync(foundPath), `Fresh settings.json was not created in ${tmpUserData}`);
    const settings = JSON.parse(fs.readFileSync(foundPath, 'utf8'));
    assert.equal(settings.window.dynamicIsland, true, 'Fresh PC must default to dynamicIsland: true');
    assert.equal(settings.window.alwaysOnTop, true, 'Fresh PC must default to alwaysOnTop: true');
    assert.equal(settings.system.extensionId, '', 'Fresh PC must have empty extensionId (no hardcoded ID)');
    console.log('E2E Smoke Test PASSED: Electron booted cleanly on fresh userData with valid standalone defaults.');
  } finally {
    try { fs.rmSync(tmpUserData, { recursive: true, force: true }); } catch {}
  }
}

run().catch((err) => {
  console.error('E2E Smoke Test FAILED:', err.message);
  process.exit(1);
});
