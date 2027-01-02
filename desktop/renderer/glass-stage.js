'use strict';

/**
 * Moves the player's glass. Each box follows its target on a spring, and the lens draws
 * the boxes as liquid, so a second box melts out of the first one and back into it.
 */
(function () {
  const STIFFNESS = 270;
  const DAMPING = 25;
  const KEYS = ['x', 'y', 'w', 'h', 'r'];
  const LOOKS = {
    clear: { frost: 3.5, tint: 0.9, bend: 40 },
    frosted: { frost: 13, tint: 0.8, bend: 34 },
    dark: { frost: 7, tint: 1.25, bend: 36 },
    // Panes full of small text: more frost, and an even shade that keeps it readable
    'panel-clear': { frost: 16, tint: 0.9, bend: 34, shade: 0.42 },
    'panel-frosted': { frost: 28, tint: 0.9, bend: 30, shade: 0.52 },
    'panel-dark': { frost: 18, tint: 1, bend: 32, shade: 0.72 }
  };
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  function createSpringBox() {
    return { at: null, to: null, speed: { x: 0, y: 0, w: 0, h: 0, r: 0 }, leaving: false };
  }

  /** Advances one box and says whether it is still moving. */
  function step(box, dt) {
    let moving = false;
    for (const k of KEYS) {
      const pull = (box.to[k] - box.at[k]) * STIFFNESS - box.speed[k] * DAMPING;
      box.speed[k] += pull * dt;
      box.at[k] += box.speed[k] * dt;
      if (Math.abs(box.to[k] - box.at[k]) > 0.15 || Math.abs(box.speed[k]) > 4) moving = true;
    }
    if (!moving) settle(box);
    return moving;
  }

  function settle(box) {
    box.at = { ...box.to };
    for (const k of KEYS) box.speed[k] = 0;
  }

  function centreOf(box, size) {
    return { x: box.x + (box.w - size) / 2, y: box.y + (box.h - size) / 2, w: size, h: size, r: size / 2 };
  }

  /** Attached glass runs on past the top of the screen; this is the part that shows. */
  function onScreen(box) {
    const y = Math.max(0, box.y);
    return { ...box, y, h: box.y + box.h - y };
  }

  function isSameView(a, b) {
    return Object.keys(a).every((k) => a[k] === b[k]);
  }

  /** onFrame gets the boxes of the glass and of its drop (or null) whenever they move. */
  function createStage(canvas, onFrame) {
    const usePlainSurface = (on) => document.body.classList.toggle('no-lens', on);
    const lens = window.GlassLens.createLens(canvas, {
      onLost: () => usePlainSurface(true),
      onRestored: () => {
        usePlainSurface(false);
        paintBackdrop();
      }
    });
    usePlainSurface(!lens);

    const main = createSpringBox();
    const drop = createSpringBox();
    let frame = 0;
    let lastTime = 0;
    let artwork = null;
    let live = null;
    let held = null;

    function show() {
      const boxes = [main.at];
      if (drop.at) boxes.push(drop.at);
      if (lens) {
        lens.setShapes(boxes);
        // In the same frame as the content, or the two drift apart while moving
        lens.draw();
      }
      onFrame(main.at, drop.at);
    }

    function tick(now) {
      frame = 0;
      // The first frame can carry a time from just before run()
      let left = Math.min(0.05, Math.max(0.004, (now - lastTime) / 1000));
      lastTime = now;
      let moving = false;
      // Small fixed steps keep the spring steady when frames are late
      while (left > 0) {
        const dt = Math.min(0.008, left);
        left -= dt;
        moving = step(main, dt);
        if (drop.at) moving = step(drop, dt) || moving;
      }
      if (!moving && drop.leaving) {
        drop.at = null;
        drop.leaving = false;
      }
      show();
      if (moving) frame = requestAnimationFrame(tick);
      else if (held) showHeld();
    }

    function run() {
      if (frame) return;
      lastTime = performance.now();
      frame = requestAnimationFrame(tick);
    }

    function setLayout(layout) {
      main.to = layout.main;
      // In a new place the glass grows out of nothing instead of travelling there
      if (layout.arrive) {
        settle(main);
        main.at = centreOf(layout.content, Math.min(layout.content.w, layout.content.h) * 0.5);
        drop.at = null;
        drop.leaving = false;
      }
      if (layout.drop) {
        // A new drop starts inside the glass and pushes its way out
        if (!drop.at) drop.at = centreOf(onScreen(main.at || layout.main), Math.min(layout.drop.w, layout.drop.h) * 0.7);
        drop.to = layout.drop;
        drop.leaving = false;
      } else if (drop.at) {
        drop.to = centreOf(layout.content || layout.main, Math.min(drop.at.h, layout.main.h) * 0.7);
        drop.leaving = true;
      }
      if (!main.at || layout.jump || reducedMotion.matches) {
        settle(main);
        if (drop.leaving) {
          drop.at = null;
          drop.leaving = false;
        } else if (drop.at) {
          settle(drop);
        }
        show();
        return;
      }
      run();
    }

    function paintBackdrop() {
      if (!lens) return;
      if (live) lens.setBackdrop(live.image, live.view);
      else if (artwork) lens.setBackdrop(artwork, { x: 0, y: 0, w: 1, h: 1 });
    }

    /** The glass shows the song's cover until pictures of the screen arrive. */
    function setArtwork(source) {
      artwork = source;
      if (!live) paintBackdrop();
    }

    let latest = 0;
    /** Says whether the picture is the one now shown. */
    async function setLive(backdrop) {
      if (backdrop && !backdrop.view) return false;
      const id = ++latest;
      const image = backdrop ? await createImageBitmap(new Blob([backdrop.jpeg], { type: 'image/jpeg' })) : null;
      // A picture taken just before the glass changed size doesn't fit its new view
      const fits = !image || (image.width === backdrop.view.pixelW && image.height === backdrop.view.pixelH);
      if (id !== latest || !fits) {
        if (image) image.close();
        return false;
      }
      if (held) held.image.close();
      held = image ? { image, view: backdrop.view } : null;
      // Loading a picture into the lens can cost a frame, so one that only refreshes the last waits for rest
      if (!frame || !held || !live || !isSameView(held.view, live.view)) showHeld();
      return Boolean(image);
    }

    function showHeld() {
      if (live) live.image.close();
      live = held;
      held = null;
      paintBackdrop();
    }

    function setStyle(name) {
      if (lens) lens.setLook(LOOKS[name] || LOOKS.clear);
    }

    window.addEventListener('resize', () => {
      if (!lens) return;
      lens.resize();
      paintBackdrop();
    });

    return { setLayout, setArtwork, setLive, setStyle };
  }

  window.GlassStage = { createStage };
})();
