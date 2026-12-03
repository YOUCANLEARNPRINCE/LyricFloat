'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');
const { packager } = require('@electron/packager');

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

/**
 * Generates a crisp 256x256 PNG-in-ICO Windows icon for LyricFloat.exe.
 */
function generateIcoBuffer() {
  const size = 256;
  const rawScanlines = Buffer.alloc(size * (1 + size * 4), 0);

  for (let y = 0; y < size; y++) {
    const rowOffset = y * (1 + size * 4);
    rawScanlines[rowOffset] = 0; // Filter type 0 (None)
    for (let x = 0; x < size; x++) {
      const pxOffset = rowOffset + 1 + x * 4;
      // Rounded squircle bounds
      const pad = 16;
      const rad = 56;
      let inside = x >= pad && x < size - pad && y >= pad && y < size - pad;
      if (inside) {
        const cx = x < pad + rad ? pad + rad : x >= size - pad - rad ? size - pad - rad : x;
        const cy = y < pad + rad ? pad + rad : y >= size - pad - rad ? size - pad - rad : y;
        if (Math.hypot(x - cx, y - cy) > rad) inside = false;
      }

      if (!inside) continue;

      // Liquid glass dark-indigo gradient background
      const t = (x + y) / (size * 2);
      let r = Math.round(18 + t * 22);
      let g = Math.round(24 + t * 38);
      let b = Math.round(42 + t * 68);
      let a = 255;

      // Three glowing lyric pill bars
      const inBar1 = y >= 78 && y <= 98 && x >= 54 && x <= 202;
      const inBar2 = y >= 118 && y <= 138 && x >= 54 && x <= 176;
      const inBar3 = y >= 158 && y <= 174 && x >= 54 && x <= 140;

      if (inBar1) {
        r = 103; g = 232; b = 249; // Cyan highlight
      } else if (inBar2) {
        r = 255; g = 255; b = 255; // Crisp white
      } else if (inBar3) {
        r = 148; g = 163; b = 184; // Muted upcoming
      }

      rawScanlines[pxOffset] = r;
      rawScanlines[pxOffset + 1] = g;
      rawScanlines[pxOffset + 2] = b;
      rawScanlines[pxOffset + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // 8-bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const pngSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = zlib.deflateSync(rawScanlines);
  const pngBuf = Buffer.concat([
    pngSig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);

  // ICO header (6 bytes) + 1 ICONDIRENTRY (16 bytes) + PNG payload
  const icoHeader = Buffer.alloc(22);
  icoHeader.writeUInt16LE(0, 0); // Reserved
  icoHeader.writeUInt16LE(1, 2); // Type 1 = ICO
  icoHeader.writeUInt16LE(1, 4); // 1 image
  icoHeader[6] = 0;              // 0 means 256px width
  icoHeader[7] = 0;              // 0 means 256px height
  icoHeader[8] = 0;
  icoHeader[9] = 0;
  icoHeader.writeUInt16LE(1, 10); // Color planes
  icoHeader.writeUInt16LE(32, 12); // Bits per pixel
  icoHeader.writeUInt32LE(pngBuf.length, 14);
  icoHeader.writeUInt32LE(22, 18); // Offset to PNG data

  return Buffer.concat([icoHeader, pngBuf]);
}

async function main() {
  const desktopDir = path.resolve(__dirname, '..');
  const rootDir = path.resolve(desktopDir, '..');
  const assetsDir = path.join(desktopDir, 'assets');
  const iconPath = path.join(assetsDir, 'icon.ico');
  const outDir = path.join(rootDir, 'release');

  fs.mkdirSync(assetsDir, { recursive: true });
  fs.writeFileSync(iconPath, generateIcoBuffer());
  console.log('Generated icon:', iconPath);

  const appPaths = await packager({
    dir: desktopDir,
    name: 'LyricFloat',
    platform: 'win32',
    arch: 'x64',
    out: outDir,
    overwrite: true,
    asar: true,
    icon: iconPath,
    extraResource: [path.join(desktopDir, 'bin')],
    ignore: [/^\/scripts($|\/)/, /^\/native($|\/)/, /^\/bin($|\/)/]
  });

  const builtDir = appPaths[0];
  const exePath = path.join(builtDir, 'LyricFloat.exe');
  const shortcutPath = path.join(rootDir, 'LyricFloat.lnk');

  // Create a convenient shortcut right in d:\My_Projects\LyricFloat\LyricFloat.lnk
  const psScript = `
    $ws = New-Object -ComObject WScript.Shell;
    $sc = $ws.CreateShortcut('${shortcutPath.replace(/'/g, "''")}');
    $sc.TargetPath = '${exePath.replace(/'/g, "''")}';
    $sc.WorkingDirectory = '${builtDir.replace(/'/g, "''")}';
    $sc.IconLocation = '${exePath.replace(/'/g, "''")},0';
    $sc.Description = 'LyricFloat — Liquid Glass Floating Lyrics';
    $sc.Save();
  `;
  execFileSync('powershell.exe', ['-NoProfile', '-Command', psScript]);

  console.log('Built standalone app:', exePath);
  console.log('Created workspace shortcut:', shortcutPath);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
