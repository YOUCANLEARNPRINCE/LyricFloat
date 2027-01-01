'use strict';

/**
 * Pictures of the screen for live glass. Every LyricFloat window has a slot, and the
 * Windows helper sends a slot a new picture whenever the screen behind it changes.
 */
class GlassBackdrops {
  constructor({ screen, getBridge }) {
    this.screen = screen;
    this.getBridge = getBridge;
    this.slots = new Map();
  }

  /**
   * area: the part of the screen to show, in DIPs. detail: picture pixels per DIP.
   * everyMs: the shortest time between two pictures. Asking again for the same changes nothing.
   */
  show(slot, win, area, { detail = 1, everyMs = 66 } = {}) {
    const b = win.getBounds();
    const d = this.screen.getDisplayMatching(b).bounds;
    const x = Math.max(d.x, area.x);
    const y = Math.max(d.y, area.y);
    const w = Math.min(d.x + d.width, area.x + area.width) - x;
    const h = Math.min(d.y + d.height, area.y + area.height) - y;
    if (w <= 0 || h <= 0) return false;
    const size = { width: Math.round(w * detail), height: Math.round(h * detail) };
    // Where the window sits inside the picture, as fractions of it, and the picture's size
    const view = {
      x: (b.x - x) / w, y: (b.y - y) / h, w: b.width / w, h: b.height / h, pixelW: size.width, pixelH: size.height
    };
    const region = this.screen.dipToScreenRect(win, { x, y, width: w, height: h });
    const request = [region.x, region.y, region.width, region.height, size.width, size.height, everyMs].join(' ');
    const before = this.slots.get(slot);
    this.slots.set(slot, { win, view, request });
    if (before && before.request === request) return true;
    return this.getBridge().startBackdrop(slot, region, size, everyMs);
  }

  /** clear: also takes the last picture away, so the glass goes back to the cover's colours. */
  hide(slot, { clear = false } = {}) {
    const entry = this.slots.get(slot);
    if (!entry) return;
    this.slots.delete(slot);
    const bridge = this.getBridge();
    if (bridge) bridge.stopBackdrop(slot);
    if (clear && !entry.win.isDestroyed()) entry.win.webContents.send('glass:backdrop', null);
  }

  /** A picture can still arrive just after its slot was closed. */
  deliver(slot, jpeg) {
    const entry = this.slots.get(slot);
    if (entry && !entry.win.isDestroyed()) entry.win.webContents.send('glass:backdrop', { jpeg, view: entry.view });
  }

  /** After this, the next show() asks the helper again: it restarted, or the page reloaded. */
  forget(slot) {
    for (const [name, entry] of this.slots) {
      if (!slot || name === slot) entry.request = '';
    }
  }
}

module.exports = { GlassBackdrops };
