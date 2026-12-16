const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const rootDir = path.resolve(__dirname, '..', '..');
const desktopPkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'desktop', 'package.json'), 'utf8'));
const distDir = path.join(rootDir, 'release', 'dist');

let apkVersion = '1.0.0';
const gradlePath = path.join(rootDir, 'mobile', 'app', 'build.gradle.kts');
if (fs.existsSync(gradlePath)) {
  const gradleText = fs.readFileSync(gradlePath, 'utf8');
  const m = gradleText.match(/versionName\s*=\s*"([^"]+)"/);
  if (m) apkVersion = m[1];
}

const version = desktopPkg.version || '2.0.0';
const expectedArtifacts = [
  {
    file: `LyricFloat-Setup-${version}.exe`,
    platform: 'Windows Installer (Recommended)',
    note: 'Installs LyricFloat, Start Menu/Desktop shortcuts, and auto-registers browser sync.'
  },
  {
    file: `LyricFloat-Portable-${version}.exe`,
    platform: 'Windows Portable (No Install)',
    note: 'Single-file executable; run directly from any folder or USB drive.'
  },
  {
    file: `LyricFloat-Extension-v${version}.zip`,
    platform: 'Chrome / Edge / Brave Extension',
    note: 'Unzip and load via Developer Mode -> Load unpacked.'
  }
];

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function formatSize(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

if (!fs.existsSync(distDir)) {
  fs.mkdirSync(distDir, { recursive: true });
}

const checksumLines = [];
const tableRows = [];
const missing = [];

for (const item of expectedArtifacts) {
  const fullPath = path.join(distDir, item.file);
  if (!fs.existsSync(fullPath)) {
    missing.push(item.file);
    continue;
  }
  const stat = fs.statSync(fullPath);
  const digest = sha256File(fullPath);
  checksumLines.push(`${digest}  ${item.file}`);
  tableRows.push(`| ${item.platform} | \`${item.file}\` | ${formatSize(stat.size)} | \`${digest.slice(0, 12)}...\` | ${item.note} |`);
}

fs.writeFileSync(path.join(distDir, 'SHA256SUMS.txt'), checksumLines.join('\n') + (checksumLines.length ? '\n' : ''), 'utf8');

const releaseNotes = `# LyricFloat v${version} (Latest)

**Floating Liquid Glass Lyrics, Dynamic Island & 24/7 Radio for Windows & Chromium Browsers**

## What's New in v${version}
- **Fixed UI overlapping issue** across Compact Dynamic Island Pill, Expanded Player Card, and high-DPI (125%–150%) displays.
- **Eliminated compact/expanded view ghost bleed-through** caused by animation inline opacity styles.
- **Deduplicated volume & transport controls CSS** and fixed Play/Pause hero button styling and right-edge lyric fade.
- **Hardened Always-on-Top Z-order persistence** across tab/app/screen switches and \`Win+D\`.
- **100% standalone fresh-PC defaults** with zero hardcoded machine paths or extension IDs.
- **Faster multi-provider lyrics fallback** and locale-independent Spotify Web playback detection.

> **Coming Soon:** Advanced Production Desktop App & Android APK are currently in polish and will be released soon.

## Downloads

| Platform | File | Size | SHA-256 (prefix) | Notes |
|---|---|---|---|---|
${tableRows.join('\n')}

Full checksums are available in \`SHA256SUMS.txt\`.

## Quick Start
1. **Windows:** Download \`LyricFloat-Setup-${version}.exe\` (or \`LyricFloat-Portable-${version}.exe\`) and launch it. Works immediately with Spotify Desktop, Apple Music, YouTube Music, VLC, or built-in 24/7 Radio.
2. **Browser Extension (Optional for Web Players):** Unzip \`LyricFloat-Extension-v${version}.zip\`, open \`chrome://extensions\`, enable **Developer mode**, and click **Load unpacked**. Connects automatically over \`ws://127.0.0.1:29741\`.
3. **Android APK:** Coming soon.

---
100% Local Processing • Zero Telemetry • [Privacy Policy](../../PRIVACY.md)
`;

fs.writeFileSync(path.join(distDir, 'RELEASE_NOTES.md'), releaseNotes, 'utf8');

console.log(`Generated SHA256SUMS.txt and RELEASE_NOTES.md in ${distDir}`);
console.log(`Verified ${checksumLines.length}/${expectedArtifacts.length} release artifacts.`);
if (missing.length > 0) {
  console.warn(`Missing artifacts: ${missing.join(', ')}`);
}
