'use strict';

// Puts a new version into the installed TestLyricFloat: node update-test-app.js <win-unpacked> [folder]
// Shortcuts and the uninstall entry point at this folder, so they stay right. See desktop/TEST_APP.md
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

// The app's files are packed in an .asar, which must be copied as one file
process.noAsar = true;

const source = path.resolve(process.argv[2] || '');
const target = path.resolve(process.argv[3] || path.join(os.homedir(), 'TestLyricFloat'));
const fresh = `${target}.new`;
const previous = `${target}.previous`;

function stop(code, message) {
  console.error(message);
  process.exit(code);
}

function listFiles(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? listFiles(full, base) : [path.relative(base, full)];
  });
}

const hash = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function findRunning() {
  const list = execFileSync('powershell.exe', ['-NoProfile', '-Command',
    'Get-CimInstance Win32_Process | ForEach-Object { $_.ExecutablePath }'], { encoding: 'utf8', windowsHide: true });
  const inside = `${target}${path.sep}`.toLowerCase();
  return list.split(/\r?\n/).filter((p) => p.trim().toLowerCase().startsWith(inside));
}

const exe = `${path.basename(target)}.exe`;
if (!process.argv[2] || !fs.existsSync(path.join(source, exe))) stop(1, `No ${exe} in ${source}`);
if (!fs.existsSync(path.join(target, exe))) stop(2, `Not installed in ${target}. Run the installer once first.`);
if (findRunning().length) stop(3, `${exe} is running. Nothing was changed. Quit it and try again.`);

fs.rmSync(fresh, { recursive: true, force: true });
fs.cpSync(source, fresh, { recursive: true });
const files = listFiles(source);
const wrong = files.filter((f) => hash(path.join(source, f)) !== hash(path.join(fresh, f)));
if (wrong.length) stop(4, `Copied wrongly, nothing was changed: ${wrong.join(', ')}`);
// The uninstaller is made by the installer and is not part of a new version
for (const f of fs.readdirSync(target).filter((f) => /^uninstall/i.test(f))) {
  fs.copyFileSync(path.join(target, f), path.join(fresh, f));
}

if (findRunning().length) stop(3, `${exe} was started meanwhile. Nothing was changed. Quit it and try again.`);
fs.rmSync(previous, { recursive: true, force: true });
fs.renameSync(target, previous);
try {
  fs.renameSync(fresh, target);
} catch (error) {
  fs.renameSync(previous, target);
  stop(5, `Could not put the new version in place, the old one is back: ${error.message}`);
}
console.log(`Updated ${target}: ${files.length} files. The version before is in ${previous}.`);
