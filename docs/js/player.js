'use strict';

/**
 * The demo player on the home page. It uses the app's own glass (glass-lens.js), the same
 * spring values as desktop/renderer/glass-stage.js and the same sizes as window-geometry.js.
 * The song is made up and silent.
 */
(function () {
  const hero = document.getElementById('hero');
  const desk = document.getElementById('desk');
  const stage = document.getElementById('stage');
  if (!hero || !desk || !stage) return;

  const $ = (id) => document.getElementById(id);
  const glassEl = $('glass');
  const mainEl = $('surface');
  const dropEl = $('drop');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  const STIFFNESS = 270;
  const DAMPING = 25;
  const KEYS = ['x', 'y', 'w', 'h', 'r'];
  const LOOKS = {
    clear: { frost: 3.5, tint: 0.9, bend: 40 },
    frosted: { frost: 13, tint: 0.8, bend: 34 },
    dark: { frost: 7, tint: 1.25, bend: 36 }
  };

  const LENGTH = 48;
  const SONG = [
    [1, 'The harbour lights are coming on'],
    [6, 'One by one along the bay'],
    [11, 'I know the tide will turn again'],
    [16, 'And carry all of this away'],
    [22, 'So leave the window open wide'],
    [27, 'And let the evening find its way'],
    [32, 'The harbour lights are coming on'],
    [37, 'And I have nothing left to say']
  ].map(([at, text], i, all) => {
    const words = text.split(' ');
    const span = Math.min(4.2, (all[i + 1] ? all[i + 1][0] : LENGTH) - at - 0.6);
    return { at, text, words, wordAt: words.map((_, n) => at + (span * n) / words.length) };
  });

  const state = { open: true, hover: false, playing: !reduced.matches, follow: 'word', look: 'clear', pos: 6.5 };
  let lens = null;
  let backdrop = null;
  let offset = { x: 0, y: 0 };

  /* ---------- What is behind the glass ---------- */

  const wallpaper = new Image();
  wallpaper.src = 'assets/wallpaper.jpg';

  const NOTE = [
    'Things to pack',
    '',
    'Rain jacket, the blue one',
    'Two books and the small torch',
    'Charger for the headphones',
    'Tea, sugar, one good mug',
    '',
    'Things to do before Friday',
    '',
    'Water the plants on the balcony',
    'Send Maya the train times',
    'Finish the playlist for the drive',
    'Ask about the late check-in',
    'Take the bins out',
    'Leave the spare key next door'
  ];

  /** Where an element sits inside the hero, without the drag offset. */
  function spot(el) {
    const a = el.getBoundingClientRect();
    const b = hero.getBoundingClientRect();
    return { x: a.left - b.left, y: a.top - b.top, w: a.width, h: a.height };
  }

  function drawBackdrop() {
    const w = hero.clientWidth;
    const h = hero.clientHeight;
    const scale = Math.min(1.5, window.devicePixelRatio || 1);
    desk.width = Math.round(w * scale);
    desk.height = Math.round(h * scale);
    const c = desk.getContext('2d');
    c.scale(scale, scale);
    const fit = Math.max(w / wallpaper.naturalWidth, h / wallpaper.naturalHeight);
    const iw = wallpaper.naturalWidth * fit;
    const ih = wallpaper.naturalHeight * fit;
    const narrow = w <= 980;
    // Phones get the calm left side of the picture, behind the text
    c.drawImage(wallpaper, narrow ? 0 : w - iw, (h - ih) / 2, iw, ih);
    const shade = narrow ? c.createLinearGradient(0, 0, 0, h * 0.62) : c.createLinearGradient(0, 0, w * 0.6, 0);
    shade.addColorStop(0, 'rgba(10, 22, 110, 0.62)');
    shade.addColorStop(0.7, 'rgba(10, 22, 110, 0.5)');
    shade.addColorStop(1, 'rgba(10, 22, 110, 0)');
    c.fillStyle = shade;
    c.fillRect(0, 0, w, h);

    // A plain notes window, so there is something for the glass to bend
    const box = spot($('slot'));
    const win = { x: box.x + box.w * 0.02, y: box.y + 150, w: box.w * 0.96, h: box.h - 162 };
    c.save();
    c.shadowColor = 'rgba(5, 12, 60, 0.45)';
    c.shadowBlur = 50;
    c.shadowOffsetY = 20;
    c.fillStyle = '#fffdf4';
    c.beginPath();
    c.roundRect(win.x, win.y, win.w, win.h, 12);
    c.fill();
    c.restore();
    c.save();
    c.beginPath();
    c.roundRect(win.x, win.y, win.w, win.h, 12);
    c.clip();
    c.fillStyle = '#e9e4cd';
    c.fillRect(win.x, win.y, win.w, 38);
    c.fillStyle = '#4c5272';
    c.font = '600 13px Figtree, sans-serif';
    c.fillText('Weekend notes', win.x + 18, win.y + 24);
    c.strokeStyle = '#4c5272';
    c.lineWidth = 1.4;
    const bx = win.x + win.w - 24;
    const by = win.y + 19;
    c.beginPath();
    c.moveTo(bx - 4.5, by - 4.5);
    c.lineTo(bx + 4.5, by + 4.5);
    c.moveTo(bx + 4.5, by - 4.5);
    c.lineTo(bx - 4.5, by + 4.5);
    c.rect(bx - 34, by - 4.5, 9, 9);
    c.moveTo(bx - 64, by);
    c.lineTo(bx - 54, by);
    c.stroke();
    NOTE.forEach((line, i) => {
      const heading = i === 0 || i === 7;
      c.fillStyle = heading ? '#d9532c' : '#1a2145';
      c.font = `${heading ? 700 : 500} ${heading ? 19 : 16}px Figtree, sans-serif`;
      c.fillText(line, win.x + 26, win.y + 74 + i * 27);
    });
    c.restore();

    // A new object each time tells the lens the picture has changed
    backdrop = document.createElement('canvas');
    backdrop.width = desk.width;
    backdrop.height = desk.height;
    backdrop.getContext('2d').drawImage(desk, 0, 0);
  }

  function paint() {
    if (!lens || !backdrop) return;
    const w = hero.clientWidth;
    const h = hero.clientHeight;
    const at = spot(stage);
    lens.setBackdrop(backdrop, {
      x: at.x / w,
      y: at.y / h,
      w: stage.clientWidth / w,
      h: stage.clientHeight / h
    });
  }

  /* ---------- Movement ---------- */

  const box = () => ({ at: null, to: null, speed: { x: 0, y: 0, w: 0, h: 0, r: 0 }, leaving: false });
  const main = box();
  const drop = box();
  let frame = 0;
  let last = 0;

  function step(b, dt) {
    let moving = false;
    for (const k of KEYS) {
      b.speed[k] += ((b.to[k] - b.at[k]) * STIFFNESS - b.speed[k] * DAMPING) * dt;
      b.at[k] += b.speed[k] * dt;
      if (Math.abs(b.to[k] - b.at[k]) > 0.15 || Math.abs(b.speed[k]) > 4) moving = true;
    }
    if (!moving) settle(b);
    return moving;
  }

  function settle(b) {
    b.at = { ...b.to };
    for (const k of KEYS) b.speed[k] = 0;
  }

  const middle = (b, size) => ({ x: b.x + (b.w - size) / 2, y: b.y + (b.h - size) / 2, w: size, h: size, r: size / 2 });

  function place(el, b) {
    el.style.transform = `translate(${b.x}px, ${b.y}px)`;
    el.style.width = `${b.w}px`;
    el.style.height = `${b.h}px`;
  }

  function show() {
    if (lens) {
      lens.setShapes(drop.at ? [main.at, drop.at] : [main.at]);
      lens.draw();
    }
    place(mainEl, main.at);
    if (drop.at) place(dropEl, drop.at);
    dropEl.classList.toggle('is-active', Boolean(drop.at) && !drop.leaving);
  }

  function tick(now) {
    frame = 0;
    let left = Math.min(0.05, Math.max(0.004, (now - last) / 1000));
    last = now;
    let moving = false;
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
  }

  function layout(jump) {
    const room = stage.clientWidth;
    const pillW = Math.min(380, room - 100);
    const cardW = Math.min(440, room - 16);
    const cardH = state.follow === 'scroll' ? 370 : 268;
    const mid = (w, h, r, y) => ({ x: (room - w) / 2, y, w, h, r });
    let next;
    if (state.open) {
      main.to = mid(cardW, cardH, 40, 12);
      next = mid(212, 48, 24, 12 + cardH + 10);
    } else {
      main.to = mid(state.playing ? pillW : pillW * 0.8, 46, 23, 12);
      if (state.hover) {
        main.to.x -= 28;
        next = { x: main.to.x + main.to.w + 10, y: 12, w: 46, h: 46, r: 23 };
      }
    }
    if (next) {
      if (!drop.at) drop.at = middle(main.at || main.to, Math.min(next.w, next.h) * 0.7);
      drop.to = next;
      drop.leaving = false;
      dropEl.dataset.kind = state.open ? 'volume' : 'play';
    } else if (drop.at) {
      drop.to = middle(main.to, Math.min(drop.at.h, main.to.h) * 0.7);
      drop.leaving = true;
    }
    stage.classList.toggle('is-open', state.open);
    if (!main.at || jump || reduced.matches) {
      settle(main);
      if (drop.leaving) {
        drop.at = null;
        drop.leaving = false;
      } else if (drop.at) settle(drop);
      show();
      return;
    }
    if (!frame) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }

  /* ---------- Lyrics ---------- */

  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  let shown = '';

  function fillLine(el, line, split) {
    el.replaceChildren();
    if (!split) {
      el.textContent = line.text;
      return;
    }
    line.words.forEach((word, i) => {
      const span = document.createElement('span');
      span.className = 'word';
      span.textContent = word;
      el.append(i ? ' ' : '', span);
    });
  }

  const feedEl = $('feed');
  feedEl.append(...SONG.map((line) => {
    const p = document.createElement('p');
    p.textContent = line.text;
    return p;
  }));

  function renderSong() {
    let i = SONG.length - 1;
    while (i > 0 && SONG[i].at > state.pos) i--;
    const line = SONG[i];
    const key = `${i}${state.follow}`;
    if (key !== shown) {
      shown = key;
      const split = state.follow === 'word';
      fillLine($('pill-line'), line, split);
      fillLine($('card-line'), line, split);
      $('card-next').textContent = SONG[i + 1] ? SONG[i + 1].text : '';
      [...feedEl.children].forEach((p, n) => p.classList.toggle('is-now', n === i));
      const now = feedEl.children[i];
      feedEl.scrollTo({ top: now.offsetTop - feedEl.clientHeight / 2 + 14, behavior: reduced.matches ? 'auto' : 'smooth' });
    }
    if (state.follow === 'word') {
      for (const el of [$('pill-line'), $('card-line')]) {
        [...el.children].forEach((w, n) => w.classList.toggle('is-sung', line.wordAt[n] <= state.pos));
      }
    }
    const seek = $('seek');
    if (document.activeElement !== seek || !seek.matches(':active')) seek.value = state.pos;
    paintRange(seek);
    seek.setAttribute('aria-valuetext', `${clock(state.pos)} of ${clock(LENGTH)}`);
    $('pos').textContent = clock(state.pos);
  }

  function paintRange(el) {
    el.style.setProperty('--at', `${((el.value - el.min) / (el.max - el.min)) * 100}%`);
  }

  let onScreen = true;
  setInterval(() => {
    if (!state.playing || !onScreen || document.hidden) return;
    state.pos = (state.pos + 0.1) % LENGTH;
    renderSong();
  }, 100);

  /* ---------- Controls ---------- */

  function sync() {
    stage.classList.toggle('is-playing', state.playing);
    stage.dataset.follow = state.follow;
    stage.dataset.look = state.look;
    $('view-pill').inert = state.open;
    $('view-card').inert = !state.open;
    for (const b of stage.querySelectorAll('[data-play]')) b.setAttribute('aria-label', state.playing ? 'Pause the demo' : 'Play the demo');
    for (const b of document.querySelectorAll('[data-demo]')) {
      const [key, value] = b.dataset.demo.split(':');
      const now = key === 'open' ? String(state.open) : state[key];
      b.setAttribute('aria-pressed', String(now === value));
    }
  }

  function set(change) {
    Object.assign(state, change);
    if (change.look && lens) lens.setLook(LOOKS[state.look]);
    sync();
    renderSong();
    layout();
    // Opening near an edge moves the player back into view
    if (offset.x || offset.y) moveTo(offset.x, offset.y);
  }

  for (const b of document.querySelectorAll('[data-demo]')) {
    b.addEventListener('click', () => {
      const [key, value] = b.dataset.demo.split(':');
      set({ [key]: key === 'open' ? value === 'true' : value });
    });
  }
  for (const b of stage.querySelectorAll('[data-play]')) b.addEventListener('click', () => set({ playing: !state.playing }));
  const jumpLine = (by) => {
    let i = SONG.length - 1;
    while (i > 0 && SONG[i].at > state.pos) i--;
    state.pos = SONG[(i + by + SONG.length) % SONG.length].at;
    renderSong();
  };
  $('btn-prev').addEventListener('click', () => jumpLine(-1));
  $('btn-next').addEventListener('click', () => jumpLine(1));
  $('btn-close').addEventListener('click', () => set({ open: false }));
  $('seek').max = LENGTH;
  $('dur').textContent = clock(LENGTH);
  $('seek').addEventListener('input', (e) => {
    state.pos = Number(e.target.value);
    renderSong();
  });
  $('volume').addEventListener('input', (e) => paintRange(e.target));
  paintRange($('volume'));

  /* ---------- Pointer: double-click opens and closes, a drag moves ---------- */

  let start = null;
  let lastTap = null;

  function moveTo(x, y) {
    const at = spot(stage);
    const left = at.x - offset.x;
    const top = at.y - offset.y;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    offset = {
      x: clamp(x, 16 - left - main.to.x, hero.clientWidth - left - main.to.x - main.to.w - 16),
      y: clamp(y, -top, hero.clientHeight - top - main.to.y - main.to.h - (state.open ? 74 : 16))
    };
    stage.style.transform = `translate(${offset.x}px, ${offset.y}px)`;
    paint();
  }

  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button, input') || !e.target.closest('.surface, .drop')) return;
    start = { id: e.pointerId, x: e.clientX, y: e.clientY, from: { ...offset }, drag: false, mouse: e.pointerType !== 'touch' };
  });
  window.addEventListener('pointermove', (e) => {
    if (!start || e.pointerId !== start.id || !start.mouse) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!start.drag && Math.hypot(dx, dy) < 5) return;
    start.drag = true;
    stage.classList.add('is-dragging');
    moveTo(start.from.x + dx, start.from.y + dy);
  });
  function release(e) {
    if (!start || e.pointerId !== start.id) return;
    const wasDrag = start.drag;
    start = null;
    stage.classList.remove('is-dragging');
    if (wasDrag || e.type !== 'pointerup') {
      lastTap = null;
      return;
    }
    const now = performance.now();
    if (lastTap && now - lastTap.t < 380 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 14) {
      lastTap = null;
      set({ open: !state.open });
    } else {
      lastTap = { t: now, x: e.clientX, y: e.clientY };
    }
  }
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);

  let leaving = 0;
  const hover = (on) => {
    clearTimeout(leaving);
    if (on && !state.hover) set({ hover: true });
    if (!on && state.hover) leaving = setTimeout(() => set({ hover: false }), 260);
  };
  for (const el of [mainEl, dropEl]) {
    el.addEventListener('pointerenter', () => hover(true));
    el.addEventListener('pointerleave', () => hover(false));
  }

  /* ---------- Start ---------- */

  function rebuild() {
    offset = { x: 0, y: 0 };
    stage.style.transform = '';
    drawBackdrop();
    if (lens) lens.resize();
    layout(true);
    paint();
  }

  sync();
  layout(true);
  renderSong();

  const imageReady = wallpaper.decode().catch(() => {});
  const fontReady = document.fonts ? Promise.all([document.fonts.load('500 16px Figtree'), document.fonts.load('700 19px Figtree')]).catch(() => {}) : null;
  Promise.all([imageReady, fontReady]).then(() => {
    if (!wallpaper.naturalWidth) return;
    try {
      lens = window.GlassLens.createLens(glassEl, {
        onLost: () => stage.classList.add('no-lens'),
        onRestored: () => {
          stage.classList.remove('no-lens');
          paint();
        }
      });
    } catch {
      lens = null;
    }
    stage.classList.toggle('no-lens', !lens);
    if (lens) lens.setLook(LOOKS[state.look]);
    rebuild();
    hero.classList.add('is-ready');

    // Phones change the height while scrolling; only a new width or hero size matters
    let size = `${hero.clientWidth}x${hero.clientHeight}`;
    let timer = 0;
    new ResizeObserver(() => {
      const next = `${hero.clientWidth}x${hero.clientHeight}`;
      if (next === size) return;
      size = next;
      clearTimeout(timer);
      timer = setTimeout(rebuild, 80);
    }).observe(hero);
  });

  new IntersectionObserver((entries) => {
    onScreen = entries[0].isIntersecting;
  }).observe(hero);
})();
