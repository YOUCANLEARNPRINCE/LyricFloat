'use strict';

/**
 * Paints the light behind the glass: a tiny, already blurred copy of the cover.
 * CSS scales it up, so the blur is paid for once per song instead of every frame.
 */
(function () {
  // Bright covers are dimmed to about this level so white text stays readable
  const MAX_BRIGHTNESS = 0.5;

  // 80th percentile brightness. A cover the page may not read counts as bright.
  function readBrightness(img) {
    try {
      const probe = document.createElement('canvas');
      probe.width = 16;
      probe.height = 16;
      const ctx = probe.getContext('2d');
      ctx.drawImage(img, 0, 0, 16, 16);
      const { data } = ctx.getImageData(0, 0, 16, 16);
      const lum = [];
      for (let i = 0; i < data.length; i += 4) {
        lum.push((data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) / 255);
      }
      return lum.sort((a, b) => a - b)[Math.floor(lum.length * 0.8)];
    } catch {
      return 0.9;
    }
  }

  function paintAmbient(canvas, img, softness = 6) {
    const ctx = canvas.getContext('2d');
    const { width: w, height: h } = canvas;
    ctx.filter = 'none';
    if (!img) {
      const base = ctx.createLinearGradient(0, 0, w, h);
      base.addColorStop(0, '#53617c');
      base.addColorStop(1, '#1d2335');
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, h);
      return;
    }
    const blur = 4 + softness / 4;
    const size = Math.max(w, h) + blur * 4;
    ctx.filter = `blur(${blur}px) saturate(1.35)`;
    ctx.drawImage(img, (w - size) / 2, (h - size) / 2, size, size);
    ctx.filter = 'none';
    const dim = 1 - Math.min(1, MAX_BRIGHTNESS / Math.max(0.01, readBrightness(img)));
    if (dim > 0) {
      ctx.fillStyle = `rgba(10, 12, 20, ${dim.toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
    }
  }

  window.LyricAmbient = { paintAmbient };
})();
