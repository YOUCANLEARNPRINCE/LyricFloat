'use strict';

const path = require('path');
const { BrowserWindow } = require('electron');
const { PANEL_MARGIN, getPanelShape, isNear } = require('./window-geometry');

// Long enough for a page to finish its closing motion
const LEAVE_MS = 600;
// A window opens in the cover's colours when its first picture takes longer
const LIT_MS = 250;
// A picture that hasn't come after this long is asked for again, a few times
const ASK_AGAIN_MS = [1200, 2500, 5000];

/**
 * The windows around the player: search, video, Settings and the welcome guide.
 * Each is a see-through window whose page draws its own rounded glass, opens it with
 * a spring once the glass is lit, and lets it melt away before the window closes.
 */
class GlassWindows {
  /** lightUp(slot, win, isNewPage): asks for live pictures and says whether any will come. */
  constructor({ lightUp, putOut, onOpened }) {
    this.lightUp = lightUp;
    this.putOut = putOut;
    this.onOpened = onOpened;
    this.open = new Map();
    this.followers = new Map();
    this.waiting = new Map();
    // The size each window was last given
    this.sizes = new WeakMap();
  }

  get(slot) {
    const win = this.open.get(slot);
    return win && !win.isDestroyed() ? win : null;
  }

  all() {
    const spares = [...this.waiting.values()].map(({ win }) => win);
    return [...this.open.values(), ...spares].filter((win) => !win.isDestroyed());
  }

  /**
   * width and height are the glass's own size, unless shape and layouts are given:
   * then they are the window's, and the page moves its glass between those layouts.
   * stillPicture: one picture of the screen is enough, so nothing is loaded while it moves.
   * litMs: how long to wait for the first picture. asSpare: loads the page out of sight, so present() can open the window at once.
   */
  create(slot, { page, width, height, shape, layouts = null, level = 0, focus = true, asSpare = false, stillPicture = false, litMs = LIT_MS, webPreferences, ...options }) {
    const room = shape ? 0 : PANEL_MARGIN * 2;
    const win = new BrowserWindow({
      ...options,
      width: width + room,
      height: height + room,
      show: false,
      frame: false,
      transparent: true,
      hasShadow: false,
      thickFrame: false,
      roundedCorners: false,
      // Windows gives a see-through window its old title bar back when it may resize
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: path.join(__dirname, '../preload/preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
        backgroundThrottling: false,
        ...webPreferences
      }
    });
    this.sizes.set(win, { width: width + room, height: height + room });
    let wanted = !asSpare;
    if (wanted) this.open.set(slot, win);
    this.onOpened(slot, win);
    win.setMenu(null);
    if (level) win.setAlwaysOnTop(true, 'screen-saver', level);
    win.setShape(shape || getPanelShape(win.getBounds()));
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.loadFile(path.join(__dirname, '../renderer', page));

    let shown = false;
    const show = () => {
      if (shown || win.isDestroyed()) return;
      shown = true;
      if (focus) {
        win.show();
        win.focus();
      } else {
        win.showInactive();
      }
      win.webContents.send('glass:enter', layouts);
    };
    let ready = false;
    let lit = false;
    /** The helper sends a picture only when the screen changes, so a lost one would never come back. */
    const light = (tries = ASK_AGAIN_MS) => {
      if (!this.lightUp(slot, win, true)) return false;
      const [wait, ...rest] = tries;
      if (wait) setTimeout(() => {
        if (!lit && !win.isDestroyed() && !win.isMinimized()) light(rest);
      }, wait);
      return true;
    };
    const begin = () => {
      if (!ready || !wanted || win.isDestroyed()) return;
      win.webContents.send('glass:prepare', layouts);
      if (light() && !lit) setTimeout(show, litMs);
      else show();
    };
    if (asSpare) {
      const present = () => {
        wanted = true;
        this.waiting.delete(slot);
        this.open.set(slot, win);
        this.followers.set(slot, follow);
        begin();
      };
      this.waiting.set(slot, { win, present });
    }
    const { ipc } = win.webContents;
    ipc.on('glass:ready', () => {
      ready = true;
      begin();
      // A spare that already knows its place gets its first picture out of sight
      if (!wanted && !stillPicture) light();
    });
    ipc.on('glass:lit', () => {
      lit = true;
      if (stillPicture || !wanted) this.putOut(slot);
      if (wanted) show();
    });
    ipc.on('glass:left', () => {
      if (!win.isDestroyed()) win.close();
    });
    // Before the page is ready a picture would be lost, and not sent again
    const follow = () => {
      if (ready && wanted && !win.isDestroyed() && !win.isMinimized()) this.lightUp(slot, win);
    };
    if (wanted) this.followers.set(slot, follow);
    win.on('move', follow);
    // Its size changes with every pointer move, so the picture follows once it rests
    let resized = null;
    win.on('resize', () => {
      clearTimeout(resized);
      resized = setTimeout(follow, 100);
    });
    win.on('minimize', () => this.putOut(slot));
    win.on('restore', follow);
    win.on('closed', () => {
      if (this.open.get(slot) === win) {
        this.open.delete(slot);
        this.followers.delete(slot);
        this.putOut(slot);
      } else if (this.waiting.get(slot)?.win === win) {
        this.waiting.delete(slot);
        this.putOut(slot);
      }
    });
    return win;
  }

  /** Opens the window that is waiting out of sight. Says false when there is none. */
  present(slot, { x, y }) {
    const spare = this.waiting.get(slot);
    if (!spare || spare.win.isDestroyed()) return false;
    spare.win.setPosition(x, y);
    spare.present();
    return true;
  }

  /** Asks again for every window's pictures, after a setting changed or the helper restarted. */
  refresh() {
    for (const follow of this.followers.values()) follow();
  }

  /** Lets the glass melt away, then closes the window. */
  leave(slot) {
    const win = this.get(slot);
    if (!win) return;
    win.webContents.send('glass:leave');
    setTimeout(() => {
      if (!win.isDestroyed()) win.close();
    }, LEAVE_MS);
  }

  /** size: the glass's new size. fromLeft: the right edge stays where it is. */
  resize(slot, { width, height }, fromLeft = false) {
    const win = this.get(slot);
    if (!win) return;
    const real = win.getBounds();
    const asked = this.sizes.get(win);
    // Measured from the rounded size, the edge that should stay would creep along
    const before = asked && isNear(real, { ...real, ...asked }) ? { ...real, ...asked } : real;
    const b = { ...before, width: width + PANEL_MARGIN * 2, height: height + PANEL_MARGIN * 2 };
    if (fromLeft) b.x += before.width - b.width;
    this.sizes.set(win, { width: b.width, height: b.height });
    win.setBounds(b);
    win.setShape(getPanelShape(b));
  }
}

module.exports = { GlassWindows };
