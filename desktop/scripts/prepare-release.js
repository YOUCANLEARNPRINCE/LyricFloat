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
    platform: 'Chrome / Edge / Brave Extension (ZIP)',
    note: 'Already bundled inside LyricFloat Setup (1-Click Install), or drag onto chrome://extensions.'
  },
  {
    file: `LyricFloat-Extension-v${version}.xpi`,
    platform: 'Firefox / Zen Extension (XPI)',
    note: 'Manifest V3 package with gecko ID for Firefox AMO signing & direct install.'
  },
  {
    file: `LyricFloat-v${apkVersion}.apk`,
    platform: 'Android App (APK)',
    note: 'Signed Android 8.0+ (API 26+) floating pill overlay, MediaSession sync & 24/7 Radio.'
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

let siteReleaseMeta = null;
const siteDataPath = path.join(rootDir, 'docs', 'data', 'site-data.json');
if (fs.existsSync(siteDataPath)) {
  try {
    const parsed = JSON.parse(fs.readFileSync(siteDataPath, 'utf8'));
    siteReleaseMeta = parsed && parsed.release ? parsed.release : null;
  } catch {}
}

const statusLabel = (siteReleaseMeta && siteReleaseMeta.statusLabel) || 'Official Stable Release';
const summaryLine = (siteReleaseMeta && siteReleaseMeta.summary) ||
  'Zero-flutter Liquid Glass Dynamic Island, Stealth Hide Modes (Mini Song Disc & iPhone Small Notch), 60 FPS word-sync lyrics, and seamless delta auto-updates.';

const releaseNotes = `# LyricFloat v${version} (${statusLabel})

**Live Liquid Glass Floating Lyrics & 24/7 Radio for Windows & Chromium Browsers**

## Highlights in v${version}
${summaryLine}

- **Single-Piece Live Liquid Glass:** A slim lyric pill springs smoothly into the full player while the play button and volume bar split off like drops, refracting the real screen behind it in WebGL2.
- **Reliable Double-Tap Gestures:** Double-click the pill to expand, double-click empty space on the open player to collapse, and drag cleanly without missed clicks.
- **Crisp Top-Edge Rim Highlight:** Fixed UV edge smearing and luminance blowout so the glass rim stays clean near the top of the screen and over bright windows.
- **Clean, Flicker-Free Views:** Permanently removed the flickering hide/dormant modes (\`rest\` sliver, hide while paused, and manual hide disc/pill).
- **Seamless Delta Auto-Updater:** Silent background or prompt updates powered by \`electron-updater\` (\`latest.yml\` + \`.blockmap\`).
- **Streamlined Settings Studio:** Four focused pages with Clear, Frosted, and Dark glass styles, lyrics editor, and 1-click bundled browser extension setup.

> **Android APK:** Currently in multi-device QA (*Coming Soon*).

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
