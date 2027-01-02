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
// How far the pill swells on every side when pointed at
const SWELL = 3;
// Room around the glass for its shadow and for springs that overshoot
const HALO = 12;
// Free space kept to the screen's edges
const EDGE_GAP = 8;
// How far attached glass runs on past the top of the screen
const RISE = 40;

// The two small shapes the player can hide in
const NOTCH_W = 236;
const NOTCH_H = 30;
const DISC = 56;
const EDGE_PULL = 28;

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

/** Where the player lives: 'top' (fixed to the top edge), 'free' (dragged anywhere) or 'disc'. */
function getHome(settings) {
  const win = (settings && settings.window) || {};
  if (win.hidden) return win.hideStyle === 'disc' ? 'disc' : 'top';
  return win.dynamicIsland !== false ? 'top' : 'free';
}

/** The player's own place on the screen: the middle of its top edge. */
function getAnchor(settings, { workArea: wa }) {
  const win = (settings && settings.window) || {};
  if (getHome(settings) === 'disc') {
    return Number.isFinite(win.discX) && Number.isFinite(win.discY)
      ? { x: win.discX, y: win.discY }
      : { x: wa.x + wa.width - EDGE_GAP - DISC / 2, y: wa.y + 96 };
  }
  if (Number.isFinite(win.x) && Number.isFinite(win.y)) return { x: win.x, y: win.y };
  return { x: wa.x + wa.width - Math.round(getMetrics(settings).cardW / 2) - 24, y: wa.y + 24 };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(Math.max(lo, hi), v));

/**
 * Where the stage goes on the screen, and where the glass sits inside it.
 * The stage is placed for the open player. Smaller shapes near a screen edge sit off-centre
 * inside it instead, so opening and closing never has to move the window.
 * state: { expanded, hovered, playing, middleX }. middleX: where the player at the top goes while
 * Settings takes its usual place. anchor: overrides the saved place while dragging.
 */
function getPlacement(settings, state, display, anchor) {
  const { workArea: wa } = display;
  const win = (settings && settings.window) || {};
  const m = getMetrics(settings);
  const stage = { w: m.stageW, h: m.stageH };
  const home = getHome(settings);
  const top = home === 'top';
  const at = top ? { x: state.middleX || wa.x + Math.round(wa.width / 2), y: wa.y + TOP } : anchor || getAnchor(settings, display);

  const inX = (w, cx = at.x) => Math.round(clamp(cx - w / 2, wa.x + EDGE_GAP, wa.x + wa.width - EDGE_GAP - w));
  const inY = (h) => Math.round(clamp(at.y, wa.y + EDGE_GAP, wa.y + wa.height - EDGE_GAP - h));
  const origin = top
    ? { x: at.x - Math.round(m.stageW / 2), y: wa.y }
    : { x: inX(m.cardW) - Math.round((m.stageW - m.cardW) / 2), y: inY(m.cardH + GAP + DROP_H) - TOP };

  // A shape attached to the top edge runs on past it, so its visible top is straight
  const attached = top && (win.hidden || win.notchStyle === 'flush');
  const place = (view, w, h, r, dropSize) => {
    const sideways = dropSize && view === 'pill';
    const gap = GAP + SWELL;
    const x = inX(sideways ? w + gap + dropSize.w : w) - origin.x;
    const y = attached ? 0 : (top ? TOP : inY(sideways || !dropSize ? h : h + GAP + dropSize.h) - origin.y);
    const content = { x, y, w, h };
    const main = attached ? { x, y: -RISE, w, h: h + RISE, r } : { ...content, r };
    let drop = null;
    if (dropSize) {
      drop = sideways
        ? { x: x + w + gap, y: y + Math.round((h - dropSize.h) / 2), ...dropSize }
        : { x: x + Math.round((w - dropSize.w) / 2), y: y + h + GAP, ...dropSize };
      drop.r = dropSize.h / 2;
    }
    return { origin, layout: { stage, view, content, main, drop } };
  };

  if (state.expanded) return place('card', m.cardW, m.cardH, 40, { w: 212, h: DROP_H });
  // Hidden shapes stay as they are when pointed at
  if (home === 'disc') {
    return place('disc', DISC, DISC, DISC / 2, null);
  }
  if (win.hidden) {
    return place('notch', state.playing ? NOTCH_W : Math.round(NOTCH_W * 0.66), NOTCH_H, NOTCH_H / 2, null);
  }
  const w = state.playing ? m.pillW : Math.round(m.pillW * 0.72);
  // Pointing at the pill lets a play button split off its right side, like a drop
  const pill = place('pill', w, PILL_H, PILL_H / 2, state.hovered ? { w: PILL_H, h: PILL_H } : null);
  if (state.hovered) {
    const { main } = pill.layout;
    pill.layout.main = { x: main.x - SWELL, y: main.y - SWELL, w: main.w + SWELL * 2, h: main.h + SWELL * 2, r: main.r + SWELL };
  }
  return pill;
}

/** Keeps a dragged disc on the screen and pulls it against an edge it comes close to. */
function pullToEdge({ x, y }, { workArea: wa }) {
  const pull = (v, lo, hi) => (v < lo + EDGE_PULL ? lo : v > hi - EDGE_PULL ? hi : v);
  const near = EDGE_GAP + DISC / 2;
  return {
    x: Math.round(pull(x, wa.x + near, wa.x + wa.width - near)),
    y: Math.round(pull(y, wa.y + EDGE_GAP, wa.y + wa.height - EDGE_GAP - DISC))
  };
}

function findDisplayAt(displays, x, y) {
  if (typeof x !== 'number' || typeof y !== 'number') return null;
  return displays.find(({ workArea: wa }) =>
    x >= wa.x && x <= wa.x + wa.width && y >= wa.y && y <= wa.y + wa.height) || null;
}

/**
 * On a scaled display Windows rounds a window's size, so its real bounds can be a pixel or two off
 * what was asked for. Only a bigger difference means that something else moved or resized it.
 */
function isNear(real, asked) {
  return ['x', 'y', 'width', 'height'].every((k) => Math.abs(real[k] - asked[k]) <= 3);
}

/** Says whether a window has to be given the bounds in next. asked: what it was given last, or null. */
function needsMove(next, asked, real) {
  if (!asked || !isNear(real, asked)) return true;
  return ['x', 'y', 'width', 'height'].some((k) => next[k] !== asked[k]);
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
      // The drop bounces further than the rest
      const halo = box === layout.drop ? HALO + 6 : HALO;
      // Cut to the stage after rounding, or glass that runs on past the top would get round corners there
      for (const row of buildRoundedRects({
        x: box.x - halo, y: box.y - halo, w: box.w + halo * 2, h: box.h + halo * 2, r: box.r + halo
      })) {
        const x = Math.max(0, row.x);
        const y = Math.max(0, row.y);
        const width = Math.min(stage.w, row.x + row.width) - x;
        const height = Math.min(stage.h, row.y + row.height) - y;
        if (width > 0 && height > 0) rects.push({ x, y, width, height });
      }
    }
  }
  return rects;
}

// Settings, video and the welcome guide: one pane of glass with room for its shadow around it
const PANEL_MARGIN = 16;
const PANEL_RADIUS = 30;

function getPanelShape({ width, height }) {
  const inset = PANEL_MARGIN - HALO;
  return buildRoundedRects({ x: inset, y: inset, w: width - inset * 2, h: height - inset * 2, r: PANEL_RADIUS + HALO });
}

/**
 * Settings opens in the middle, where the open player would cover it. When both fit side by side,
 * it goes to the right and a player at the top moves over the space on the left.
 * size: the window's, with the room around its glass.
 */
function getSettingsPlace(settings, { width, height }, { workArea: wa }) {
  const y = wa.y + Math.round((wa.height - height) / 2);
  const { cardW } = getMetrics(settings);
  const x = wa.x + wa.width - width;
  const left = x + PANEL_MARGIN - wa.x;
  if (getHome(settings) !== 'top' || left < cardW + EDGE_GAP * 2) {
    return { x: wa.x + Math.round((wa.width - width) / 2), y, middleX: null };
  }
  return { x, y, middleX: wa.x + Math.round(left / 2) };
}

const SEARCH_BOTTOM = 28;

/** Search: a bar with the list of music sites as its drop. closed is where the bar grows from. */
function getSearchLayout() {
  const stage = { w: 620, h: 164 };
  const main = { x: 40, y: 76, w: 540, h: 56, r: 28 };
  const drop = { x: 75, y: 20, w: 470, h: 46, r: 23 };
  const small = { x: stage.w / 2 - 90, y: main.y + 16, w: 180, h: 48, r: 24 };
  return {
    open: { stage, main, drop },
    closed: { stage, main: small, drop: null }
  };
}

/**
 * Search sits at the bottom middle of the screen. A floating player that is in the way
 * keeps its place, and search moves above it, or below it when there is no room above.
 * player: the open player's box on the screen, or null.
 */
function getSearchOrigin({ workArea: wa }, player) {
  const { stage, main, drop } = getSearchLayout().open;
  const top = drop.y;
  const bottom = main.y + main.h;
  const x = wa.x + Math.round((wa.width - stage.w) / 2);
  let y = wa.y + wa.height - SEARCH_BOTTOM - bottom;
  const overlaps = player &&
    player.x < x + main.x + main.w + GAP && player.x + player.w + GAP > x + main.x &&
    player.y < y + bottom + GAP && player.y + player.h + GAP > y + top;
  if (overlaps) {
    const above = player.y - GAP * 2 - bottom;
    y = above + top >= wa.y ? above : Math.min(y, player.y + player.h + GAP * 2 - top);
  }
  return { x, y };
}

module.exports = {
  PANEL_MARGIN, WIDTHS, buildRoundedRects, findDisplayAt, getAnchor, getHome, getMetrics, getPanelShape,
  getPlacement, getSearchLayout, getSearchOrigin, getSettingsPlace, getWindowShape, isNear, needsMove, pullToEdge
};
