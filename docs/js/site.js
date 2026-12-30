'use strict';

(function () {
  const REPO = 'YOUCANLEARNPRINCE/LyricFloat';
  const $ = (id) => document.getElementById(id);

  /** Builds an element. Text always goes in as text, never as HTML. */
  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === 'class') node.className = value;
      else if (key in node) node[key] = value;
      else node.setAttribute(key, value);
    }
    node.append(...children.filter((c) => c !== null && c !== undefined));
    return node;
  }

  const safeUrl = (url) => (/^(https:\/\/|#|assets\/)/.test(String(url)) ? url : '#download');
  const sizeText = (bytes) => (!bytes ? '' : bytes > 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.ceil(bytes / 1e3)} KB`);

  async function getJson(url, ms) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), ms);
    try {
      const res = await fetch(url, { signal: stop.signal });
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function copy(button, text) {
    const before = button.textContent;
    try {
      await navigator.clipboard.writeText(text);
      button.textContent = 'Copied';
    } catch {
      button.textContent = "Couldn't copy";
    }
    setTimeout(() => { button.textContent = before; }, 1800);
  }

  /* ---------- Menu ---------- */

  const menu = $('menu');
  const menuBtn = $('menu-btn');
  const openMenu = (on) => {
    menu.classList.toggle('is-open', on);
    menuBtn.setAttribute('aria-expanded', String(on));
  };
  menuBtn.addEventListener('click', () => openMenu(!menu.classList.contains('is-open')));
  menu.addEventListener('click', (e) => { if (e.target.closest('a')) openMenu(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menu.classList.contains('is-open')) {
      openMenu(false);
      menuBtn.focus();
    }
  });

  /* ---------- Setup tabs ---------- */

  const tabs = [...document.querySelectorAll('#setup-tabs [role="tab"]')];
  function pickTab(tab, focus) {
    for (const t of tabs) {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      $(t.getAttribute('aria-controls')).hidden = !on;
    }
    if (focus) tab.focus();
  }
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => pickTab(tab));
    tab.addEventListener('keydown', (e) => {
      const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      pickTab(tabs[(to + tabs.length) % tabs.length], true);
    });
  });

  /* ---------- The right download for this device ---------- */

  function detectDevice() {
    const ua = navigator.userAgent;
    if (/Android/i.test(ua)) return 'android';
    if (/iPhone|iPad|iPod/i.test(ua) || (/Mac/i.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
    if (/Windows/i.test(ua)) return 'windows';
    return 'other';
  }

  function renderMainButton(downloads) {
    const button = $('get');
    const note = $('get-note');
    const setup = downloads.find((d) => d.id === 'win-setup');
    const apk = downloads.find((d) => d.id === 'android-apk');
    const device = detectDevice();
    if (device === 'windows') {
      if (setup) button.href = safeUrl(setup.url);
      if (setup && setup.size) note.textContent = `Windows 10 and 11, 64-bit. ${sizeText(setup.size)}. No account needed.`;
      return;
    }
    if (device === 'android' && apk && apk.enabled) {
      button.textContent = 'Download for Android';
      button.href = safeUrl(apk.url);
      note.textContent = 'You also get lyrics on Windows 10 and 11.';
      return;
    }
    // Nothing to install here, so help people get the link onto their PC
    const copyBtn = el('button', { id: 'get', type: 'button', class: button.className, textContent: 'Copy link for my PC' });
    copyBtn.addEventListener('click', () => copy(copyBtn, 'https://youcanlearnprince.github.io/LyricFloat/'));
    button.replaceWith(copyBtn);
    note.textContent = device === 'android'
      ? 'LyricFloat runs on Windows 10 and 11. The Android app is still being tested.'
      : 'LyricFloat runs on Windows 10 and 11, so open this page on your PC to install it.';
  }

  /* ---------- Content from data/site-data.json, edited on the admin page ---------- */

  function renderBanner(b) {
    if (!b || !b.enabled || !b.text) return;
    $('banner-tag').textContent = b.tag || '';
    $('banner-text').textContent = [b.text, b.secondary].filter(Boolean).join(' ');
    const link = $('banner-link');
    link.textContent = b.ctaText || '';
    link.hidden = !b.ctaText;
    // Saved links from the old site used #downloads
    link.href = b.ctaHref === '#downloads' ? '#download' : safeUrl(b.ctaHref);
    $('banner').hidden = false;
  }

  let files = [];
  let version = '';

  function renderDownloads(release) {
    files = release.downloads;
    version = release.version;
    for (const node of document.querySelectorAll('[data-version]')) node.textContent = `LyricFloat ${release.version}`;
    $('release-note').textContent = [release.statusLabel && `${release.statusLabel}.`, release.summary].filter(Boolean).join(' ');
    $('downloads').replaceChildren(...files.map((d) => el('div', { class: 'file' },
      el('div', {}, el('h3', { textContent: d.title }), el('p', { textContent: d.description })),
      el('span', { class: 'size', textContent: d.enabled ? sizeText(d.size) : '' }),
      d.enabled
        ? el('a', { class: `btn ${d.primary ? 'btn-main' : 'btn-glass'}`, href: safeUrl(d.url), textContent: d.buttonLabel, 'aria-label': `${d.buttonLabel}: ${d.title}` })
        : el('span', { class: 'soon', textContent: d.buttonLabel })
    )));
  }

  const ASSET = {
    'win-setup': /^LyricFloat-Setup-.*\.exe$/i,
    'win-portable': /^LyricFloat-Portable-.*\.exe$/i,
    'browser-ext': /^LyricFloat-Extension-.*\.zip$/i,
    'android-apk': /^LyricFloat-.*\.apk$/i
  };

  const isNewer = (a, b) => {
    const [x, y] = [a, b].map((v) => v.split('.').map(Number));
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
    return false;
  };

  /**
   * If GitHub already has a newer release than site-data.json, use its files.
   * Locked rows stay locked: opening one is a decision made on the admin page.
   */
  function applyLatest(release, latest) {
    const tag = /^v(\d+\.\d+\.\d+)$/.exec(latest.tag_name || '');
    if (!tag || !isNewer(tag[1], release.version)) return null;
    const downloads = release.downloads.map((d) => {
      if (!d.enabled || !ASSET[d.id]) return d;
      const asset = (latest.assets || []).find((a) => ASSET[d.id].test(a.name));
      if (!asset) return d;
      return {
        ...d,
        filename: asset.name,
        url: asset.browser_download_url,
        size: asset.size,
        sha256: String(asset.digest || '').replace(/^sha256:/, '')
      };
    });
    return { ...release, version: tag[1], summary: 'The newest version, straight from GitHub.', downloads };
  }

  function renderGallery(shots) {
    $('gallery').replaceChildren(...shots.slice(0, 2).map((s) => {
      const button = el('button', { class: 'shot', type: 'button', 'aria-label': `Enlarge: ${s.alt}` },
        el('img', { src: safeUrl(s.src), alt: s.alt || '', loading: 'lazy', width: 1720, height: 1360 }));
      button.addEventListener('click', () => {
        $('viewer-img').src = safeUrl(s.src);
        $('viewer-img').alt = s.alt || '';
        $('viewer-text').textContent = s.caption || '';
        $('viewer').showModal();
      });
      return button;
    }));
  }
  $('viewer').addEventListener('click', (e) => { if (e.target === $('viewer')) $('viewer').close(); });

  function renderSponsor(sponsor) {
    if (!sponsor || !sponsor.enabled || !sponsor.name) return;
    $('sponsor-link').textContent = sponsor.name;
    $('sponsor-link').href = safeUrl(sponsor.url);
    $('sponsor-text').textContent = sponsor.text || '';
    $('sponsor').hidden = false;
  }

  const dateText = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

  function renderUpdates(data) {
    if (Array.isArray(data.changelog) && data.changelog.length) {
      $('changelog').replaceChildren(...data.changelog.map((r) => el('article', { class: 'release' },
        el('div', {}, el('h3', { textContent: r.version }), el('time', { dateTime: r.date, textContent: dateText(r.date) })),
        el('ul', {}, ...r.changes.map((c) => el('li', { textContent: c }))))));
    }
    $('roadmap').replaceChildren(...(data.roadmap || []).map((r) => el('div', {},
      el('h3', { textContent: r.title }), el('p', { textContent: r.description }))));
  }

  /** The admin panel opens index.html?draft to show changes before they're published. */
  function readDraft() {
    if (window.location.search !== '?draft') return null;
    try {
      const draft = JSON.parse(localStorage.getItem('lf-draft'));
      if (!draft || !draft.release) return null;
      document.querySelector('.top').after(el('p', { class: 'draft', textContent: 'Draft. Only you can see this.' }));
      return draft;
    } catch {
      return null;
    }
  }

  async function loadContent() {
    let data = readDraft();
    const isDraft = Boolean(data);
    try {
      data = data || await getJson('data/site-data.json', 10000);
    } catch {
      return;
    }
    renderBanner(data.banner);
    renderDownloads(data.release);
    renderMainButton(data.release.downloads);
    renderGallery(data.gallery || []);
    renderSponsor(data.sponsor);
    renderUpdates(data);
    if (isDraft) return;
    try {
      const newer = applyLatest(data.release, await getJson(`https://api.github.com/repos/${REPO}/releases/latest`, 6000));
      if (newer) {
        renderDownloads(newer);
        if (detectDevice() === 'windows') renderMainButton(newer.downloads);
      }
    } catch {
      // The files listed in site-data.json still work
    }
  }

  /* ---------- Song check ---------- */

  const minutes = (s) => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;
  const plain = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

  function judge(track) {
    if (track.instrumental) return { rank: 1, short: 'Instrumental', long: 'This one is instrumental' };
    if (track.syncedLyrics) {
      return track.hasWordSync
        ? { rank: 4, short: 'Word by word', long: 'Yes, word by word' }
        : { rank: 3, short: 'Line by line', long: 'Yes, line by line' };
    }
    if (track.plainLyrics) return { rank: 2, short: 'Text only', long: 'Only as plain text' };
    return { rank: 0, short: 'None', long: 'No lyrics yet' };
  }

  function rankTracks(tracks, title, artist) {
    const [t, a] = [plain(title), plain(artist)];
    const score = (x) => {
      const [name, by] = [plain(x.trackName), plain(x.artistName)];
      const fit = (name === t ? 100 : name.startsWith(t) ? 50 : 0) + (a && by === a ? 60 : a && by.includes(a) ? 40 : 0);
      return fit + judge(x).rank * 5;
    };
    return tracks.map((track) => ({ track, score: score(track) })).sort((x, y) => y.score - x.score).map((x) => x.track);
  }

  function showCheck(big, small, others = []) {
    $('check-out').replaceChildren(
      el('p', { class: 'check-big', textContent: big }),
      el('p', { class: 'check-song', textContent: small }),
      others.length ? el('ul', { class: 'check-more' }, ...others.map((x) => el('li', {},
        el('span', { textContent: `${x.trackName} by ${x.artistName}, ${minutes(x.duration)}` }),
        el('span', { textContent: judge(x).short })))) : null);
  }

  let checkId = 0;
  $('check-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = $('check-title').value.trim();
    const artist = $('check-artist').value.trim();
    if (!title) return;
    const id = ++checkId;
    showCheck('Looking…', artist ? `${title} by ${artist}` : title);
    const query = new URLSearchParams({ track_name: title });
    if (artist) query.set('artist_name', artist);
    try {
      const found = await getJson(`https://lrclib.net/api/search?${query}`, 15000);
      if (id !== checkId) return;
      if (!found.length) {
        showCheck('Not in LRCLIB', 'Check the spelling, or try without the artist. The app also looks in two other places, and you can paste your own lyrics.');
        return;
      }
      const [best, ...rest] = rankTracks(found, title, artist);
      const seen = new Set([`${plain(best.trackName)}|${plain(best.artistName)}`]);
      const others = rest.filter((x) => {
        const key = `${plain(x.trackName)}|${plain(x.artistName)}`;
        return !seen.has(key) && seen.add(key);
      }).slice(0, 4);
      showCheck(judge(best).long, `${best.trackName} by ${best.artistName}, ${minutes(best.duration)}`, others);
    } catch (err) {
      if (id !== checkId) return;
      showCheck("Couldn't check", err.status === 429
        ? 'Too many searches just now. Wait a minute and try again.'
        : "LRCLIB didn't answer. Check your connection and try again.");
    }
  });

  /* ---------- Check a downloaded file ---------- */

  const dropZone = $('verify-drop');
  let verifyId = 0;
  function verifySay(text, state) {
    $('verify-text').textContent = text;
    dropZone.dataset.state = state;
  }

  async function verifyFile(file) {
    const id = ++verifyId;
    const known = files.filter((d) => /^[0-9a-f]{64}$/i.test(d.sha256 || ''));
    if (!known.length) {
      verifySay("The list of published files didn't load. Reload the page and try again.", 'bad');
      return;
    }
    verifySay(`Checking ${file.name}…`, 'busy');
    try {
      const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      if (id !== verifyId) return;
      const hex = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
      const match = known.find((d) => d.sha256.toLowerCase() === hex);
      if (match) verifySay(`It matches: ${match.title}, version ${version}.`, 'good');
      else verifySay(`${file.name} doesn't match any file of version ${version}. If you meant to get this version, delete the file and download it again.`, 'bad');
    } catch {
      if (id === verifyId) verifySay("Couldn't read that file. Try choosing it again.", 'bad');
    }
  }

  $('verify-file').addEventListener('change', (e) => {
    if (e.target.files[0]) verifyFile(e.target.files[0]);
    e.target.value = '';
  });
  for (const type of ['dragover', 'dragleave', 'drop']) {
    dropZone.addEventListener(type, (e) => {
      e.preventDefault();
      dropZone.classList.toggle('is-over', type === 'dragover');
      if (type === 'drop' && e.dataTransfer.files[0]) verifyFile(e.dataTransfer.files[0]);
    });
  }

  /* ---------- Report ---------- */

  function reportText() {
    const kind = document.querySelector('#report [name="kind"]:checked').value;
    const line = $('report-title').value.trim();
    const body = [
      $('report-text').value.trim() || '(no details yet)',
      '',
      `Music from: ${$('report-source').value}`,
      `Version on the website: ${version || 'unknown'}`
    ].join('\n');
    return { title: line ? `${kind}: ${line}` : `${kind}: `, body };
  }
  function updateReport() {
    $('report-send').href = `https://github.com/${REPO}/issues/new?${new URLSearchParams(reportText())}`;
  }
  $('report').addEventListener('input', updateReport);
  $('report').addEventListener('submit', (e) => e.preventDefault());
  $('report-send').addEventListener('pointerdown', updateReport);
  $('report-copy').addEventListener('click', (e) => {
    const { title, body } = reportText();
    copy(e.currentTarget, `${title}\n\n${body}`);
  });

  loadContent().finally(updateReport);
})();
