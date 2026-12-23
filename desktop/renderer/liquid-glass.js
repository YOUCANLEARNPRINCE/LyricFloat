/*!
 * LiquidGlass — framework-agnostic liquid glass (refraction) effect
 * Adapted for LyricFloat Electron renderer with debounced ResizeObserver
 * and prefers-reduced-motion support.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else if (typeof define === 'function' && define.amd) define([], factory);
  else root.LiquidGlass = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const XLINK_NS = 'http://www.w3.org/1999/xlink';

  const DEFAULTS = {
    refraction: 48,      // displacement strength in px (0 = none)
    bezel: 26,           // width of the bending rim in px
    blur: 2.0,           // backdrop blur in px
    saturation: 1.65,    // backdrop saturation multiplier
    aberration: 0.12,    // chromatic aberration (0 = off, 0.12 = subtle rainbow edge)
    radius: null,        // corner radius in px; null = read from CSS border-radius
  };

  let svgRoot = null;
  let uid = 0;
  const mapCache = new Map();
  const MAX_MAP_CACHE = 8;

  function isChromium() {
    if (typeof navigator === 'undefined') return false;
    const ua = navigator.userAgent;
    return /Chrome|Chromium|Edg\//.test(ua) && !/Firefox|FxiOS/.test(ua);
  }
  const SUPPORTS_REFRACTION = isChromium();

  function prefersReducedMotion() {
    return typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function getSvgRoot() {
    if (svgRoot && document.body.contains(svgRoot)) return svgRoot;
    svgRoot = document.createElementNS(SVG_NS, 'svg');
    svgRoot.setAttribute('width', '0');
    svgRoot.setAttribute('height', '0');
    svgRoot.setAttribute('aria-hidden', 'true');
    svgRoot.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
    document.body.appendChild(svgRoot);
    return svgRoot;
  }

  function el(tag, attrs) {
    const n = document.createElementNS(SVG_NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }

  // Signed distance to a rounded rectangle (negative inside)
  function sdf(x, y, W, H, R) {
    const px = x - W / 2, py = y - H / 2;
    const ax = Math.abs(px) - (W / 2 - R);
    const ay = Math.abs(py) - (H / 2 - R);
    return Math.hypot(Math.max(ax, 0), Math.max(ay, 0)) + Math.min(Math.max(ax, ay), 0) - R;
  }

  // Encodes the displacement as an image: R = x offset, G = y offset, 128 = no offset
  function buildDisplacementMap(W, H, R, bezel) {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(W, H);
    const d = img.data;

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const cx = x + 0.5, cy = y + 0.5;
        const dist = -sdf(cx, cy, W, H, R);
        let dx = 0, dy = 0;
        if (dist > 0 && dist < bezel) {
          const nx = sdf(cx + 1, cy, W, H, R) - sdf(cx - 1, cy, W, H, R);
          const ny = sdf(cx, cy + 1, W, H, R) - sdf(cx, cy - 1, W, H, R);
          const len = Math.hypot(nx, ny) || 1;
          const t = dist / bezel;
          const m = 1 - Math.sqrt(1 - Math.pow(1 - t, 2)); // convex lens profile
          dx = -(nx / len) * m;
          dy = -(ny / len) * m;
        }
        const i = (y * W + x) * 4;
        d[i] = 128 + dx * 127;
        d[i + 1] = 128 + dy * 127;
        d[i + 2] = 128;
        d[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c.toDataURL();
  }

  function createFilter(id) {
    const f = el('filter', {
      id, x: '0', y: '0', width: '100%', height: '100%',
      'color-interpolation-filters': 'sRGB',
    });
    const blur = el('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: '2', result: 'blurred' });
    const map = el('feImage', { x: '0', y: '0', preserveAspectRatio: 'none', result: 'map' });
    const disp = ['R', 'G', 'B'].map(ch =>
      el('feDisplacementMap', {
        in: 'blurred', in2: 'map', scale: '48',
        xChannelSelector: 'R', yChannelSelector: 'G', result: 'd' + ch,
      })
    );
    const mats = [
      '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0',
      '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0',
      '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0',
    ].map((values, i) =>
      el('feColorMatrix', { in: 'd' + 'RGB'[i], type: 'matrix', values, result: 'c' + 'RGB'[i] })
    );
    const b1 = el('feBlend', { in: 'cR', in2: 'cG', mode: 'screen', result: 'rg' });
    const b2 = el('feBlend', { in: 'rg', in2: 'cB', mode: 'screen', result: 'rgb' });
    const sat = el('feColorMatrix', { in: 'rgb', type: 'saturate', values: '1.65' });

    [blur, map, ...disp, ...mats, b1, b2, sat].forEach(n => f.appendChild(n));
    return { filter: f, blur, map, disp, sat };
  }

  function apply(element, options) {
    if (!element) throw new Error('LiquidGlass.apply: element is required');
    if (element.__liquidGlass) {
      element.__liquidGlass.update(options);
      return element.__liquidGlass;
    }

    let opts = Object.assign({}, DEFAULTS, options || {});
    element.classList.add('liquid-glass');

    if (!SUPPORTS_REFRACTION || prefersReducedMotion()) {
      element.classList.add('liquid-glass--fallback');
      const api = {
        supported: false,
        update(o) { opts = Object.assign(opts, o || {}); },
        destroy() {
          element.classList.remove('liquid-glass', 'liquid-glass--fallback');
          delete element.__liquidGlass;
        },
      };
      element.__liquidGlass = api;
      return api;
    }

    const id = 'liquid-glass-' + (++uid);
    const parts = createFilter(id);
    getSvgRoot().appendChild(parts.filter);

    let lastKey = '';
    let lastOptsKey = '';
    let filterAttached = false;
    let raf = 0;
    let resizeTimer = null;

    function render() {
      raf = 0;
      const rect = element.getBoundingClientRect();
      // Quantize to 2px grid so sub-pixel / micro-hover jitters never trigger full canvas rebuilds
      const W = Math.max(1, Math.round(rect.width / 2) * 2);
      const H = Math.max(1, Math.round(rect.height / 2) * 2);
      if (W < 4 || H < 4) return;
      const cssR = parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0;
      const R = Math.round(Math.min(opts.radius != null ? opts.radius : cssR, W / 2, H / 2));
      const bezel = Math.round(Math.min(opts.bezel, Math.min(W, H) / 2));

      const key = [W, H, R, bezel].join('|');
      const optsKey = [opts.refraction, opts.aberration, opts.blur, opts.saturation].join('|');
      const geomChanged = key !== lastKey;
      const optsChanged = optsKey !== lastOptsKey;

      if (!geomChanged && !optsChanged && filterAttached) {
        return;
      }

      if (geomChanged) {
        lastKey = key;
        let url = mapCache.get(key);
        if (!url) {
          url = buildDisplacementMap(W, H, R, bezel);
          if (mapCache.size >= MAX_MAP_CACHE) {
            const oldestKey = mapCache.keys().next().value;
            mapCache.delete(oldestKey);
          }
          mapCache.set(key, url);
        }
        parts.map.setAttribute('width', W);
        parts.map.setAttribute('height', H);
        parts.map.setAttribute('href', url);
        parts.map.setAttributeNS(XLINK_NS, 'xlink:href', url);
      }

      if (optsChanged || !filterAttached) {
        lastOptsKey = optsKey;
        const s = opts.refraction, a = opts.aberration;
        parts.disp[0].setAttribute('scale', s * (1 + a));
        parts.disp[1].setAttribute('scale', s);
        parts.disp[2].setAttribute('scale', s * (1 - a));
        parts.blur.setAttribute('stdDeviation', opts.blur);
        parts.sat.setAttribute('values', opts.saturation);
      }

      if (!filterAttached) {
        element.style.backdropFilter = 'url(#' + id + ')';
        filterAttached = true;
      }
    }

    function schedule() {
      if (!raf) raf = requestAnimationFrame(render);
    }

    function scheduleDebounced() {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(schedule, 280);
    }

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleDebounced) : null;
    if (ro) ro.observe(element);
    else window.addEventListener('resize', scheduleDebounced);

    render();

    const api = {
      supported: true,
      filterId: id,
      update(o) { opts = Object.assign(opts, o || {}); schedule(); },
      refresh: schedule,
      destroy() {
        if (raf) cancelAnimationFrame(raf);
        if (resizeTimer) clearTimeout(resizeTimer);
        if (ro) ro.disconnect(); else window.removeEventListener('resize', scheduleDebounced);
        parts.filter.remove();
        element.classList.remove('liquid-glass');
        element.style.backdropFilter = '';
        delete element.__liquidGlass;
      },
    };
    element.__liquidGlass = api;
    return api;
  }

  function readDataOptions(node) {
    const o = {};
    ['refraction', 'bezel', 'blur', 'saturation', 'aberration', 'radius'].forEach(k => {
      if (node.dataset[k] != null) o[k] = parseFloat(node.dataset[k]);
    });
    return o;
  }

  function autoInit(scope) {
    (scope || document).querySelectorAll('[data-liquid-glass]').forEach(n => apply(n, readDataOptions(n)));
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => autoInit());
    else autoInit();
  }

  return { apply, autoInit, supported: SUPPORTS_REFRACTION, defaults: DEFAULTS };
});
