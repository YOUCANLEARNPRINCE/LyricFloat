'use strict';

/**
 * Where the glass sits. The window (the "stage") never resizes: only the shapes
 * inside it move, so opening and closing costs no window or page layout.
 * The renderer springs towards these boxes and Windows clips the stage to them.
 */

const TOP = 8;
const SIDE = 28;
const GAP = 10;
const PILL_H = 46;
const DROP_H = 48;
const DISC = 56;
// Room around the glass for its shadow and for springs that overshoot
const HALO = 12;

const WIDTHS = { small: 320, medium: 380, large: 460 };

function getMetrics(settings) {
  const win = (settings && settings.window) || {};
  const pillW = WIDTHS[win.size] || WIDTHS.medium;
  const cardW = Math.max(430, pillW + 60);
  const feed = Boolean(settings && settings.lyrics && settings.lyrics.syncMode === 'spotify');
  const cardH = feed ? 370 : 268;
  return {
    pillW,
    cardW,
    cardH,
    stageW: Math.max(cardW, pillW + GAP + PILL_H) + SIDE * 2,
    stageH: TOP + cardH + GAP + DROP_H + SIDE
  };
}

/** state: { expanded, hidden, hovered, dormant, playing } */
function getLayout(settings, state = {}) {
  const win = (settings && settings.window) || {};
  const m = getMetrics(settings);
  const stage = { w: m.stageW, h: m.stageH };
  const flush = win.dynamicIsland !== false && win.notchStyle === 'flush';
  const centred = (w, h, r, y = flush ? 0 : TOP) => ({ x: Math.round((m.stageW - w) / 2), y, w, h, r });

  if (state.hidden) {
    if (win.hideStyle === 'pill') return { stage, flush, view: 'mini', main: centred(136, 32, 16), drop: null };
    return { stage, flush: false, view: 'disc', main: centred(DISC, DISC, DISC / 2, TOP), drop: null };
  }
  if (state.expanded) {
    const main = centred(m.cardW, m.cardH, 40);
    const drop = centred(212, DROP_H, DROP_H / 2, main.y + m.cardH + GAP);
    return { stage, flush, view: 'card', main, drop };
  }
  if (state.dormant && !state.hovered && !state.playing) {
    return { stage, flush, view: 'rest', main: centred(120, 12, 6), drop: null };
  }
  const w = state.playing ? m.pillW : Math.round(m.pillW * 0.72);
  const main = centred(w, PILL_H, PILL_H / 2);
  if (!state.hovered) return { stage, flush, view: 'pill', main, drop: null };
  // Pointing at the pill lets a play button split off its right side, like a drop
  main.x -= Math.round((GAP + PILL_H) / 2);
  const drop = { x: main.x + w + GAP, y: main.y, w: PILL_H, h: PILL_H, r: PILL_H / 2 };
  return { stage, flush, view: 'pill', main, drop };
}

/** Top-left corner of the stage on screen, so the glass inside it lands where it belongs. */
function getStageOrigin(settings, state, display) {
  const wa = display.workArea;
  const win = (settings && settings.window) || {};
  const m = getMetrics(settings);
  if (state.hidden && win.hideStyle !== 'pill') {
    return { x: wa.x + 12 - Math.round((m.stageW - DISC) / 2), y: wa.y + 12 - TOP };
  }
  if (win.dynamicIsland !== false) {
    return { x: wa.x + Math.round((wa.width - m.stageW) / 2), y: wa.y };
  }
  // Floating: x and y are the middle of the glass's top edge
  const at = typeof win.x === 'number' && typeof win.y === 'number'
    ? { x: win.x, y: win.y }
    : { x: wa.x + wa.width - Math.round(m.cardW / 2) - 24, y: wa.y + 24 };
  const { main, drop } = getLayout(settings, state);
  const bottom = drop ? Math.max(main.y + main.h, drop.y + drop.h) : main.y + main.h;
  const half = Math.round(main.w / 2) + 8;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(Math.max(lo, hi), v));
  const cx = clamp(at.x, wa.x + half, wa.x + wa.width - half);
  const top = clamp(at.y, wa.y + 8, wa.y + wa.height - (bottom - TOP) - 8);
  return { x: Math.round(cx - m.stageW / 2), y: Math.round(top - TOP) };
}

function findDisplayAt(displays, x, y) {
  if (typeof x !== 'number' || typeof y !== 'number') return null;
  return displays.find(({ workArea: wa }) =>
    x >= wa.x && x <= wa.x + wa.width && y >= wa.y && y <= wa.y + wa.height) || null;
}

/** One rounded box as one-pixel rows, the only form Electron's setShape accepts. */
function buildRoundedRects({ x, y, w, h, r }) {
  const radius = Math.max(0, Math.min(Math.floor(Math.min(w, h) / 2), Math.round(r)));
  const rects = [];
  const row = (top, height, inset) => rects.push({ x: x + inset, y: top, width: Math.max(1, w - inset * 2), height });
  for (let i = 0; i < radius; i++) {
    const dy = radius - i - 0.5;
    const inset = Math.floor(radius - Math.sqrt(radius * radius - dy * dy));
    row(y + i, 1, inset);
    row(y + h - 1 - i, 1, inset);
  }
  if (h > radius * 2) row(y + radius, h - radius * 2, 0);
  return rects;
}

/** Window shape covering every box in the given layouts, with room for shadow and spring. */
function getWindowShape(layouts) {
  const { stage } = layouts[0];
  const rects = [];
  for (const layout of layouts) {
    for (const box of [layout.main, layout.drop]) {
      if (!box) continue;
      const x = Math.max(0, box.x - HALO);
      const y = Math.max(0, box.y - HALO);
      rects.push(...buildRoundedRects({
        x,
        y,
        w: Math.min(stage.w, box.x + box.w + HALO) - x,
        h: Math.min(stage.h, box.y + box.h + HALO) - y,
        r: box.r + HALO
      }));
    }
  }
  return rects;
}

module.exports = { WIDTHS, buildRoundedRects, findDisplayAt, getLayout, getMetrics, getStageOrigin, getWindowShape };
