'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const rootDir = path.resolve(__dirname, '..', '..');
const extDir = path.join(rootDir, 'extension');
const manifestPath = path.join(extDir, 'manifest.json');
const outDir = path.join(rootDir, 'release', 'dist');

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const version = manifest.version || '2.0.0';
const outZip = path.join(outDir, `LyricFloat-Extension-v${version}.zip`);

fs.mkdirSync(outDir, { recursive: true });
if (fs.existsSync(outZip)) {
  fs.unlinkSync(outZip);
}

const psCmd = `Compress-Archive -Path '${extDir.replace(/'/g, "''")}\\*' -DestinationPath '${outZip.replace(/'/g, "''")}' -Force`;
execFileSync('powershell.exe', ['-NoProfile', '-Command', psCmd], { stdio: 'inherit' });

const stat = fs.statSync(outZip);
console.log(`Packaged extension: ${outZip} (${(stat.size / 1024).toFixed(1)} KB)`);
