'use strict';

(function () {
  // 1. Sticky Topbar Scroll State + Mobile Drawer
  const topbar = document.getElementById('topbar');
  if (topbar) {
    window.addEventListener('scroll', () => {
      topbar.classList.toggle('is-scrolled', window.scrollY > 24);
    }, { passive: true });
  }

  const navToggle = document.getElementById('navToggle');
  const mobileDrawer = document.getElementById('mobileDrawer');
  if (navToggle && mobileDrawer) {
    navToggle.addEventListener('click', () => {
      const open = mobileDrawer.classList.toggle('is-open');
      navToggle.setAttribute('aria-expanded', String(open));
    });
    mobileDrawer.querySelectorAll('a').forEach((a) => {
      a.addEventListener('click', () => {
        mobileDrawer.classList.remove('is-open');
        navToggle.setAttribute('aria-expanded', 'false');
      });
    });
  }

  // 2. Interactive 5-Mode Dynamic Island Stage
  const hud = document.getElementById('lfHud');
  const viewport = document.getElementById('desktopViewport');
  const lyricEl = document.getElementById('hudLyric');
  const subEl = document.getElementById('hudSub');
  const hintEl = document.getElementById('stageHint');
  const modeTabs = document.querySelectorAll('.seg-btn[data-mode]');

  const modeHints = {
    pill: 'Compact Dynamic Island Pill docked top-center · Double-click to expand',
    expanded: 'Expanded Full Player Card · Adaptive album art, seek scrubber & CoreAudio volume',
    disc: 'Stealth Hide Mode 1 · Spinning 54x54 Song Disc docked top-left · Double-click to restore',
    iphone: 'Stealth Hide Mode 2 · Minimal 136x32 iPhone Small Notch · Double-click to restore',
    wordsync: 'Word-by-Word 60 FPS Karaoke Sweep · Backed by LRCLIB, NetEase & Lyrics.ovh'
  };

  const wordTokens = ['Waiting', 'in', 'the', 'dark,', 'waiting', 'for', 'the', 'night…'];
  let wordIdx = 2;
  let activeMode = 'pill';

  function renderWordSweep(targetEl, idx) {
    if (!targetEl) return;
    targetEl.textContent = '';
    wordTokens.forEach((w, i) => {
      const span = document.createElement('span');
      span.className = 'word-tok' + (i < idx ? ' is-sung' : i === idx ? ' is-now' : '');
      span.textContent = w;
      targetEl.appendChild(span);
    });
  }

  function tickWordMode() {
    if (activeMode === 'wordsync' && lyricEl) {
      renderWordSweep(lyricEl, wordIdx);
      if (subEl) {
        subEl.textContent = `[01:29.${String((wordIdx * 12) % 100).padStart(2, '0')}] Word-by-Word · 16ms cadence`;
      }
    }
    if (simMode === 'word' && simActiveEl) {
      renderWordSweep(simActiveEl, wordIdx);
      if (simStampEl) {
        simStampEl.textContent = `[01:29.${String((wordIdx * 12) % 100).padStart(2, '0')}]`;
      }
    }
    wordIdx = (wordIdx + 1) % wordTokens.length;
  }

  modeTabs.forEach((btn) => {
    btn.addEventListener('click', () => {
      modeTabs.forEach((t) => t.setAttribute('aria-selected', 'false'));
      btn.setAttribute('aria-selected', 'true');
      activeMode = btn.dataset.mode || 'pill';
      if (hud) hud.dataset.mode = activeMode;
      if (viewport) viewport.classList.toggle('dock-left', activeMode === 'disc');
      if (hintEl) hintEl.textContent = modeHints[activeMode] || modeHints.pill;
      if (activeMode === 'wordsync') {
        tickWordMode();
      } else {
        if (lyricEl) lyricEl.textContent = 'Waiting in the dark, waiting for the night…';
        if (subEl) subEl.textContent = 'Snowman — Sia · LRCLIB Synced';
      }
    });
  });

  // 3. Section 04 · Floating Lyrics Mode Simulator
  const simActiveEl = document.getElementById('simActiveLine');
  const simStampEl = document.getElementById('simTimestamp');
  const simModeLabelEl = document.getElementById('simModeLabel');
  const simBtns = document.querySelectorAll('[data-sim-mode]');
  let simMode = 'word';

  simBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      simBtns.forEach((b) => b.setAttribute('aria-selected', 'false'));
      btn.setAttribute('aria-selected', 'true');
      simMode = btn.dataset.simMode || 'word';
      if (simMode === 'word') {
        if (simModeLabelEl) simModeLabelEl.textContent = 'WORD-BY-WORD · 60 FPS (16ms)';
        tickWordMode();
      } else if (simMode === 'line') {
        if (simActiveEl) simActiveEl.textContent = 'Waiting in the dark, waiting for the night…';
        if (simModeLabelEl) simModeLabelEl.textContent = 'LINE-BY-LINE · CLEAN LRC';
      } else {
        if (simActiveEl) simActiveEl.textContent = 'Waiting in the dark, waiting for the night…';
        if (simModeLabelEl) simModeLabelEl.textContent = 'SPOTIFY SCROLL · MULTI-LINE FEED';
      }
    });
  });

  renderWordSweep(simActiveEl, wordIdx);
  setInterval(tickWordMode, 540);

  // 4. Lightbox for Screenshot Gallery
  const lightbox = document.getElementById('lightbox');
  const lightboxImg = document.getElementById('lightboxImg');
  const lightboxCap = document.getElementById('lightboxCap');

  function bindLightbox() {
    document.querySelectorAll('[data-lightbox]').forEach((card) => {
      if (card.dataset.lbBound) return;
      card.dataset.lbBound = '1';
      card.addEventListener('click', () => {
        if (!lightbox || !lightboxImg || !lightboxCap) return;
        lightboxImg.src = card.dataset.lightbox || '';
        lightboxImg.alt = card.dataset.caption || '';
        lightboxCap.textContent = card.dataset.caption || '';
        lightbox.hidden = false;
      });
    });
  }
  bindLightbox();

  if (lightbox) {
    lightbox.addEventListener('click', () => { lightbox.hidden = true; });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !lightbox.hidden) lightbox.hidden = true;
    });
  }

  // 5. Copy SHA-256 Command
  const copyShaBtn = document.getElementById('copyShaBtn');
  const shaCmdEl = document.getElementById('shaCmd');
  if (copyShaBtn && shaCmdEl && navigator.clipboard) {
    copyShaBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(shaCmdEl.textContent.trim());
        const prev = copyShaBtn.textContent;
        copyShaBtn.textContent = 'Copied';
        setTimeout(() => { copyShaBtn.textContent = prev; }, 1600);
      } catch {}
    });
  }

  // 6. Scroll Reveal Observer
  const revealEls = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.1 });
    revealEls.forEach((el) => io.observe(el));
  } else {
    revealEls.forEach((el) => el.classList.add('is-visible'));
  }

  function detectVisitorBrowser() {
    const ua = navigator.userAgent || '';
    if (/Edg\//i.test(ua)) return 'edge';
    if (/Firefox\//i.test(ua)) return 'firefox';
    if (navigator.brave && typeof navigator.brave.isBrave === 'function') return 'brave';
    if (/OPR\//i.test(ua)) return 'opera';
    if (/Chrome\//i.test(ua)) return 'chrome';
    return 'other';
  }

  // 7. Data-Driven Hydration from docs/data/site-data.json (Managed by /admin)
  function hydrateFromSiteData(data) {
    if (!data || typeof data !== 'object') return;
    const visitorBrowser = detectVisitorBrowser();

    const banner = data.banner;
    const bannerEl = document.getElementById('broadcastBanner');
    if (banner && bannerEl) {
      bannerEl.hidden = !banner.enabled;
      const bTag = document.getElementById('bannerTag');
      const bText = document.getElementById('bannerText');
      const bSec = document.getElementById('bannerSecondary');
      const bCta = document.getElementById('bannerCta');
      if (bTag && banner.tag) bTag.textContent = banner.tag;
      if (bText && banner.text) bText.textContent = banner.text;
      if (bSec) {
        bSec.textContent = banner.secondary || '';
        bSec.hidden = !banner.secondary;
      }
      if (bCta && banner.ctaText) {
        bCta.textContent = `${banner.ctaText} →`;
        if (banner.ctaHref) bCta.href = banner.ctaHref;
      }
    }

    const rel = data.release;
    if (rel && Array.isArray(rel.downloads)) {
      const dlTitle = document.getElementById('downloadsTitle');
      const dlDesc = document.getElementById('downloadsDesc');
      const dlList = document.getElementById('downloadsList');
      const shaLink = document.getElementById('shaLink');
      if (dlTitle && rel.version) dlTitle.textContent = `Download v${rel.version} (${rel.statusLabel || 'Stable'})`;
      if (dlDesc && rel.summary) dlDesc.textContent = rel.summary;
      if (shaLink && rel.checksumsUrl) shaLink.href = rel.checksumsUrl;

      if (dlList) {
        dlList.textContent = '';
        for (const item of rel.downloads) {
          const row = document.createElement('div');
          row.className = 'dl-row';

          let resolvedUrl = item.url;
          let resolvedLabel = item.buttonLabel || 'Download';
          let resolvedFilename = item.filename || '';
          let resolvedBadge = item.badge || '';

          if (item.id === 'browser-ext') {
            const stores = item.stores || {};
            if (visitorBrowser === 'edge' && stores.edgeStoreUrl) {
              resolvedUrl = stores.edgeStoreUrl;
              resolvedLabel = 'Add to Edge (1-Click)';
              resolvedBadge = 'Edge Add-ons · Free';
            } else if (visitorBrowser === 'firefox') {
              if (stores.firefoxXpiUrl) {
                resolvedUrl = stores.firefoxXpiUrl;
                resolvedLabel = 'Add to Firefox (1-Click)';
                resolvedBadge = 'Firefox Signed XPI';
              } else if (item.xpiUrl) {
                resolvedUrl = item.xpiUrl;
                resolvedLabel = 'Download Firefox XPI';
                resolvedFilename = resolvedFilename.replace(/\.zip$/i, '.xpi');
                resolvedBadge = 'Firefox XPI';
              }
            } else if ((visitorBrowser === 'chrome' || visitorBrowser === 'brave') && stores.chromeStoreUrl) {
              resolvedUrl = stores.chromeStoreUrl;
              resolvedLabel = visitorBrowser === 'brave' ? 'Add to Brave (1-Click)' : 'Add to Chrome (1-Click)';
              resolvedBadge = 'Web Store · 1-Click';
            }
          }

          const info = document.createElement('div');
          const name = document.createElement('div');
          name.className = 'dl-name';
          name.textContent = item.title || '';
          if (resolvedBadge) {
            const pill = document.createElement('span');
            pill.className = 'badge-mono';
            pill.textContent = resolvedBadge;
            name.appendChild(pill);
          }
          const sub = document.createElement('div');
          sub.className = 'dl-sub';
          sub.textContent = item.description || '';
          info.appendChild(name);
          info.appendChild(sub);

          const file = document.createElement('div');
          file.className = 'dl-file';
          file.textContent = resolvedFilename;

          const wrap = document.createElement('div');
          wrap.className = 'dl-btn-wrap';
          if (item.enabled && resolvedUrl) {
            const a = document.createElement('a');
            a.className = item.primary ? 'btn btn-primary' : 'btn btn-secondary';
            a.href = resolvedUrl;
            a.textContent = resolvedLabel;
            wrap.appendChild(a);
          } else {
            const btn = document.createElement('button');
            btn.className = 'btn btn-locked';
            btn.type = 'button';
            btn.disabled = true;
            btn.setAttribute('aria-disabled', 'true');
            btn.textContent = item.buttonLabel || 'Coming Soon';
            wrap.appendChild(btn);
          }

          row.appendChild(info);
          row.appendChild(file);
          row.appendChild(wrap);
          dlList.appendChild(row);
        }
      }
    }

    const exp = data.experiment;
    const expPanel = document.getElementById('experimentPanel');
    if (exp && expPanel) {
      expPanel.hidden = !exp.enabled;
      const isRepoUrl = (u) => typeof u === 'string' && u.startsWith('https://github.com/YOUCANLEARNPRINCE/LyricFloat/');
      const eTitle = document.getElementById('expTitle');
      const eBadge = document.getElementById('expBadge');
      const eSummary = document.getElementById('expSummary');
      const eNotesLink = document.getElementById('expNotesLink');
      const eNotes = document.getElementById('expNotes');
      const eSetupFile = document.getElementById('expSetupFile');
      const ePortableFile = document.getElementById('expPortableFile');
      const eSetupBtn = document.getElementById('expSetupBtn');
      const ePortableBtn = document.getElementById('expPortableBtn');
      if (eTitle && exp.title) eTitle.textContent = exp.title;
      if (eBadge && exp.badge) eBadge.textContent = exp.badge;
      if (eSummary && exp.summary) eSummary.textContent = exp.summary;
      if (eNotesLink && isRepoUrl(exp.releaseTagUrl)) eNotesLink.href = exp.releaseTagUrl;
      if (eNotes && Array.isArray(exp.notes)) {
        eNotes.textContent = '';
        for (const note of exp.notes) {
          const li = document.createElement('li');
          li.textContent = String(note);
          eNotes.appendChild(li);
        }
      }
      if (exp.setup) {
        if (eSetupFile && exp.setup.filename) eSetupFile.textContent = exp.setup.filename;
        if (eSetupBtn && isRepoUrl(exp.setup.url)) {
          eSetupBtn.href = exp.setup.url;
          if (exp.setup.buttonLabel) eSetupBtn.textContent = exp.setup.buttonLabel;
        }
      }
      if (exp.portable) {
        if (ePortableFile && exp.portable.filename) ePortableFile.textContent = exp.portable.filename;
        if (ePortableBtn && isRepoUrl(exp.portable.url)) {
          ePortableBtn.href = exp.portable.url;
          if (exp.portable.buttonLabel) ePortableBtn.textContent = exp.portable.buttonLabel;
        }
      }
    }

    if (Array.isArray(data.gallery) && data.gallery.length > 0) {
      const grid = document.getElementById('galleryGrid');
      if (grid) {
        grid.textContent = '';
        for (const shot of data.gallery) {
          const fig = document.createElement('figure');
          fig.className = 'gallery-card';
          fig.dataset.lightbox = shot.src;
          fig.dataset.caption = shot.caption || shot.alt || '';

          const thumb = document.createElement('div');
          thumb.className = 'gallery-thumb';
          const img = document.createElement('img');
          img.src = shot.src;
          img.alt = shot.alt || '';
          img.loading = 'lazy';
          thumb.appendChild(img);

          const cap = document.createElement('figcaption');
          cap.className = 'media-cap';
          const s1 = document.createElement('span');
          s1.textContent = shot.label || '';
          const s2 = document.createElement('span');
          s2.textContent = shot.tag || '';
          cap.appendChild(s1);
          cap.appendChild(s2);

          fig.appendChild(thumb);
          fig.appendChild(cap);
          grid.appendChild(fig);
        }
        bindLightbox();
      }
    }
  }

  fetch('data/site-data.json', { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => { if (data) hydrateFromSiteData(data); })
    .catch(() => {});
})();
