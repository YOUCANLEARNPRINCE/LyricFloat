'use strict';

/**
 * Edits docs/data/site-data.json straight on GitHub, so it works on GitHub Pages without a server.
 * The owner's GitHub key lives in sessionStorage and is sent only to api.github.com.
 */
(function () {
  const API = 'https://api.github.com/repos/YOUCANLEARNPRINCE/LyricFloat';
  const DATA_PATH = 'docs/data/site-data.json';
  const KEY_STORE = 'lf-admin-key';
  const DRAFT_STORE = 'lf-draft';
  const $ = (id) => document.getElementById(id);

  // Another site must not be able to show this page inside itself and steal clicks
  if (window.top !== window && !window.lfPreview) {
    document.body.textContent = 'Open the admin panel in its own tab.';
    return;
  }

  let key = '';
  let data = null;
  let published = '';
  let fileSha = '';
  let section = 'overview';
  let busy = false;

  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(props)) {
      if (name === 'class') node.className = value;
      else if (name in node) node[name] = value;
      else node.setAttribute(name, value);
    }
    node.append(...children.filter((c) => c !== null && c !== undefined));
    return node;
  }

  /* ---------- GitHub ---------- */

  async function github(path, options = {}) {
    let res;
    try {
      res = await fetch(`${API}${path}`, {
        ...options,
        cache: 'no-store',
        headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${key}`, 'X-GitHub-Api-Version': '2022-11-28' }
      });
    } catch {
      throw new Error("Couldn't reach GitHub. Check your connection.");
    }
    if (res.ok) return res.json();
    const error = new Error({
      401: 'GitHub refused the key. It may have expired.',
      403: "This key isn't allowed to do that. It needs Contents set to Read and write.",
      404: "This key can't see the LyricFloat project. Choose it under Repository access.",
      409: 'Someone else published in the meantime. Copy your text, reload the page and try again.',
      422: "GitHub didn't accept the change. Reload the page and try again."
    }[res.status] || `GitHub had a problem (${res.status}). Try again in a minute.`);
    error.status = res.status;
    throw error;
  }

  // GitHub sends files as base64 bytes; both directions need the UTF-8 step
  const fromBase64 = (text) => new TextDecoder().decode(Uint8Array.from(atob(text.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
  function toBase64(bytes) {
    let out = '';
    for (let i = 0; i < bytes.length; i += 32768) out += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(out);
  }

  async function loadData(ref) {
    const file = await github(`/contents/${DATA_PATH}?ref=${ref || 'main'}`);
    return { sha: file.sha, json: JSON.parse(fromBase64(file.content)) };
  }

  /* ---------- State ---------- */

  const serial = () => JSON.stringify(data);
  const isDirty = () => Boolean(data) && serial() !== published;

  function refresh(message) {
    const dirty = isDirty();
    $('state').textContent = message || (dirty ? 'You have changes that aren\'t published.' : 'Everything is published.');
    $('publish').disabled = busy || !dirty;
    $('undo').disabled = busy || !dirty;
  }

  function normalise(d) {
    d.banner = { enabled: false, tag: '', text: '', secondary: '', ctaText: '', ctaHref: '', ...d.banner };
    d.support = { upiId: '', upiName: '', amounts: [], links: [], ...d.support };
    d.sponsor = { enabled: false, name: '', text: '', url: '', ...d.sponsor };
    for (const name of ['gallery', 'roadmap', 'changelog']) d[name] = d[name] || [];
    return d;
  }

  /* ---------- Form pieces ---------- */

  /** One labelled field bound to obj[name]. */
  function field(obj, name, label, { type = 'text', hint, wide } = {}) {
    const isList = type === 'lines';
    const input = el(type === 'long' || isList ? 'textarea' : 'input');
    if (type === 'check') {
      input.type = 'checkbox';
      input.checked = Boolean(obj[name]);
    } else {
      if (input.tagName === 'INPUT') input.type = type === 'number' ? 'text' : type;
      else input.rows = isList ? 5 : 3;
      if (type === 'number') input.inputMode = 'numeric';
      input.value = isList ? (obj[name] || []).join('\n') : obj[name] ?? '';
    }
    input.addEventListener('input', () => {
      if (type === 'check') obj[name] = input.checked;
      else if (type === 'number') obj[name] = Number(input.value.replace(/\D/g, '')) || 0;
      else if (isList) obj[name] = input.value.split('\n').map((t) => t.trim()).filter(Boolean);
      else obj[name] = input.value.trim();
      refresh();
    });
    const small = hint ? el('small', { textContent: hint }) : null;
    return type === 'check'
      ? el('label', { class: 'field is-check is-wide' }, input, el('span', { textContent: label }))
      : el('label', { class: `field${wide || isList || type === 'long' ? ' is-wide' : ''}` }, label, input, small);
  }

  const fields = (...items) => el('div', { class: 'fields' }, ...items);
  const block = (title, tools, ...body) => el('section', { class: 'block' },
    el('div', { class: 'block-head' }, el('h2', { textContent: title }), el('div', { class: 'tools' }, ...tools)), ...body);

  function button(text, onClick, style = 'mini') {
    const b = el('button', { type: 'button', class: style, textContent: text });
    b.addEventListener('click', onClick);
    return b;
  }

  /** Up, down and remove for one entry of a list. */
  function listTools(list, i, noun) {
    const change = (fn) => () => { fn(); render(); };
    const tools = [];
    if (i > 0) tools.push(button('Move up', change(() => list.splice(i - 1, 0, list.splice(i, 1)[0]))));
    if (i < list.length - 1) tools.push(button('Move down', change(() => list.splice(i + 1, 0, list.splice(i, 1)[0]))));
    tools.push(button('Remove', change(() => list.splice(i, 1))));
    for (const t of tools) t.setAttribute('aria-label', `${t.textContent}: ${noun}`);
    return tools;
  }

  const addButton = (text, list, make, first) => el('div', { class: 'add' }, button(text, () => {
    if (first) list.unshift(make());
    else list.push(make());
    render();
  }, 'mini is-ink'));

  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const dateText = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  /* ---------- Sections ---------- */

  const FILES = {
    'win-setup': /^LyricFloat-Setup-.*\.exe$/i,
    'win-portable': /^LyricFloat-Portable-.*\.exe$/i,
    'browser-ext': /^LyricFloat-Extension-.*\.zip$/i,
    'android-apk': /^LyricFloat-.*\.apk$/i
  };

  async function fillFromRelease() {
    refresh('Reading the newest release…');
    try {
      const release = await github('/releases/latest');
      let filled = 0;
      for (const d of data.release.downloads) {
        const asset = FILES[d.id] && release.assets.find((a) => FILES[d.id].test(a.name));
        if (!asset) continue;
        Object.assign(d, { filename: asset.name, url: asset.browser_download_url, size: asset.size, sha256: String(asset.digest || '').replace('sha256:', '') });
        filled++;
      }
      data.release.version = release.tag_name.replace(/^v/, '');
      data.release.releaseTagUrl = release.html_url;
      const sums = release.assets.find((a) => a.name === 'SHA256SUMS.txt');
      if (sums) data.release.checksumsUrl = sums.browser_download_url;
      render();
      refresh(`Filled in ${filled} files from version ${data.release.version}. Check them, then publish.`);
    } catch (err) {
      refresh(err.message);
    }
  }

  async function uploadPicture(file) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
      refresh('Choose a PNG, JPG or WebP picture.');
      return;
    }
    refresh('Uploading the picture…');
    try {
      const image = await createImageBitmap(file);
      const scale = Math.min(1, 1720 / image.width);
      const canvas = el('canvas', { width: Math.round(image.width * scale), height: Math.round(image.height * scale) });
      const c = canvas.getContext('2d');
      c.fillStyle = '#fff';
      c.fillRect(0, 0, canvas.width, canvas.height);
      c.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((done) => { canvas.toBlob(done, 'image/jpeg', 0.88); });
      const name = `${file.name.replace(/\.\w+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'picture'}-${Date.now().toString(36)}.jpg`;
      await github(`/contents/docs/assets/uploads/${name}`, {
        method: 'PUT',
        body: JSON.stringify({ message: `Add website picture ${name}`, content: toBase64(new Uint8Array(await blob.arrayBuffer())), branch: 'main' })
      });
      data.gallery.unshift({ id: name, src: `assets/uploads/${name}`, alt: '', caption: '' });
      render();
      refresh('Uploaded. Describe the picture, then publish. It takes a minute to show.');
    } catch (err) {
      refresh(err.status ? err.message : "Couldn't read that picture. Try another file.");
    }
  }

  const SECTIONS = {
    overview: ['Overview', () => {
      const box = el('div', {}, el('p', { textContent: 'Loading numbers from GitHub…' }));
      Promise.all([github(''), github('/releases?per_page=10'), github('/issues?state=open&per_page=10').catch(() => null)]).then(([repo, releases, issues]) => {
        const count = (r) => r.assets.filter((a) => /\.(exe|zip|xpi|apk)$/i.test(a.name)).reduce((n, a) => n + a.download_count, 0);
        const most = Math.max(1, ...releases.map(count));
        const open = issues && issues.filter((i) => !i.pull_request);
        const figure = (n, text) => el('div', {}, el('strong', { textContent: n.toLocaleString() }), text);
        box.replaceChildren(
          el('div', { class: 'figures' }, figure(releases.reduce((n, r) => n + count(r), 0), 'downloads'), figure(repo.stargazers_count, 'stars'), figure(open ? open.length : repo.open_issues_count, 'open reports')),
          block('Downloads by version', [], ...releases.map((r) => {
            const bar = el('i');
            bar.style.width = `${(count(r) / most) * 100}%`;
            return el('div', { class: 'row' }, el('span', { textContent: r.tag_name }), el('div', { class: 'meter' }, bar), el('b', { textContent: count(r).toLocaleString() }));
          })),
          block('Reports and ideas', [], open && open.length
            ? el('ul', { class: 'list' }, ...open.map((i) => el('li', {}, el('span', {}, el('a', { href: i.html_url, target: '_blank', rel: 'noopener', textContent: i.title }), el('small', { textContent: dateText(i.created_at) })))))
            : el('p', { textContent: open ? 'Nothing open.' : "This key can't read reports. Create one that also has Issues set to Read." })));
      }).catch((err) => box.replaceChildren(el('p', { textContent: err.message })));
      return [box];
    }],

    banner: ['Announcement', () => [
      el('p', { textContent: 'A strip at the top of the home page. Leave it off when there is no news.' }),
      block('Announcement', [], fields(
        field(data.banner, 'enabled', 'Show it on the site', { type: 'check' }),
        field(data.banner, 'tag', 'Bold first words'),
        field(data.banner, 'text', 'Text'),
        field(data.banner, 'ctaText', 'Link text'),
        field(data.banner, 'ctaHref', 'Link address', { hint: 'https://… or #download' })))
    ]],

    downloads: ['Downloads', () => [
      el('p', { textContent: 'After you put a new release on GitHub, fill everything in with one press.' }),
      el('div', { class: 'add' }, button('Fill in from the newest release', fillFromRelease, 'mini is-ink')),
      block('Version', [], fields(
        field(data.release, 'version', 'Version number'),
        field(data.release, 'statusLabel', 'Status', { hint: 'For example: Beta access. Can be empty.' }),
        field(data.release, 'summary', 'Short description', { type: 'long' }))),
      ...data.release.downloads.map((d) => block(d.title, [], fields(
        field(d, 'enabled', 'People can download it', { type: 'check' }),
        field(d, 'title', 'Name'),
        field(d, 'buttonLabel', 'Button text'),
        field(d, 'description', 'Description', { type: 'long' }),
        field(d, 'url', 'File address', { wide: true }),
        field(d, 'sha256', 'SHA-256 fingerprint', { hint: 'Used by "Check your download".' }),
        field(d, 'size', 'Size in bytes', { type: 'number' }))))
    ]],

    news: ["What's new", () => [
      addButton('Add a version', data.changelog, () => ({ version: data.release.version, date: today(), changes: [] }), true),
      ...data.changelog.map((r, i) => block(r.version || 'New version', listTools(data.changelog, i, r.version), fields(
        field(r, 'version', 'Version'),
        field(r, 'date', 'Date', { type: 'date' }),
        field(r, 'changes', 'Changes, one on each line', { type: 'lines' })))),
      el('h1', { class: 'block', textContent: 'Coming next' }),
      ...data.roadmap.map((r, i) => block(r.title || 'New plan', listTools(data.roadmap, i, r.title), fields(
        field(r, 'title', 'Title', { wide: true }),
        field(r, 'description', 'Description', { type: 'long' })))),
      addButton('Add a plan', data.roadmap, () => ({ title: '', description: '' }))
    ]],

    pictures: ['Pictures', () => {
      const picker = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true });
      picker.addEventListener('change', () => { if (picker.files[0]) uploadPicture(picker.files[0]); });
      return [
        el('p', { textContent: 'The home page shows the first two.' }),
        el('div', { class: 'add' }, picker, button('Upload a picture', () => picker.click(), 'mini is-ink')),
        ...data.gallery.map((g, i) => block(g.alt || 'New picture', listTools(data.gallery, i, g.alt),
          el('img', { class: 'thumb', src: `../${g.src}`, alt: '' }),
          fields(field(g, 'alt', 'What it shows', { hint: 'Read aloud to people who can\'t see it.' }), field(g, 'caption', 'Text under the large picture'))))
      ];
    }],

    money: ['Money', () => [
      block('UPI', [], fields(
        field(data.support, 'upiId', 'UPI ID', { hint: 'For example: name@bank. It is shown to everyone. Leave empty to turn UPI off.' }),
        field(data.support, 'upiName', 'Name people see when they pay'))),
      ...data.support.amounts.map((a, i) => block(a.name || 'New amount', listTools(data.support.amounts, i, a.name), fields(
        field(a, 'name', 'Name'), field(a, 'rupees', 'Rupees', { type: 'number' })))),
      addButton('Add an amount', data.support.amounts, () => ({ name: '', rupees: 99 })),
      el('h1', { class: 'block', textContent: 'Payment pages' }),
      el('p', { textContent: 'Buttons to pages such as Buy Me a Coffee, Ko-fi or GitHub Sponsors.' }),
      ...data.support.links.map((l, i) => block(l.label || 'New page', listTools(data.support.links, i, l.label), fields(
        field(l, 'label', 'Button text'), field(l, 'url', 'Address', { hint: 'Starts with https://' })))),
      addButton('Add a payment page', data.support.links, () => ({ label: '', url: '' })),
      block('Sponsor', [], el('p', { textContent: 'One sponsor line on the home page, marked as a sponsor.' }), fields(
        field(data.sponsor, 'enabled', 'Show it on the site', { type: 'check' }),
        field(data.sponsor, 'name', 'Sponsor name'),
        field(data.sponsor, 'url', 'Their address'),
        field(data.sponsor, 'text', 'Short text', { wide: true })))
    ]],

    history: ['History', () => {
      const box = el('div', {}, el('p', { textContent: 'Loading…' }));
      github(`/commits?path=${DATA_PATH}&per_page=20`).then((commits) => {
        box.replaceChildren(el('ul', { class: 'list' }, ...commits.map((c, i) => el('li', {},
          el('span', {}, c.commit.message.split('\n')[0], el('small', { textContent: dateText(c.commit.author.date) })),
          i === 0 ? el('small', { textContent: 'On the site now' }) : button('Bring back', async () => {
            refresh('Loading that version…');
            try {
              data = normalise((await loadData(c.sha)).json);
              refresh('That version is loaded. Press Publish to put it back on the site.');
            } catch (err) {
              refresh(err.status ? err.message : "That version can't be opened.");
            }
          })))));
      }).catch((err) => box.replaceChildren(el('p', { textContent: err.message })));
      return [el('p', { textContent: 'Every publish is kept. Bringing one back changes nothing until you press Publish.' }), box];
    }]
  };

  function render() {
    $('sections').replaceChildren(...Object.entries(SECTIONS).map(([id, [title]]) => {
      const b = button(title, () => {
        section = id;
        render();
        window.scrollTo(0, 0);
      }, '');
      if (id === section) b.setAttribute('aria-current', 'page');
      return b;
    }), button('Sign out', () => {
      if (isDirty() && !signOutAsked) {
        signOutAsked = true;
        refresh("You have changes that aren't published. Press Sign out again to lose them.");
        return;
      }
      leave();
    }, ''));
    const [title, build] = SECTIONS[section];
    $('panel').replaceChildren(el('h1', { textContent: title }), ...build());
    refresh();
  }

  /* ---------- Problems worth stopping for ---------- */

  function findProblem() {
    const web = /^https:\/\/\S+$/;
    if (!/^\d+\.\d+\.\d+$/.test(data.release.version)) return ['downloads', 'The version number must look like 3.0.0.'];
    for (const d of data.release.downloads) {
      if (d.enabled && !web.test(d.url)) return ['downloads', `${d.title} needs a file address that starts with https://.`];
      if (d.sha256 && !/^[0-9a-f]{64}$/i.test(d.sha256)) return ['downloads', `The fingerprint of ${d.title} must have 64 letters and numbers.`];
    }
    if (data.support.upiId && !/^[a-z0-9._-]{2,256}@[a-z][a-z0-9]{1,63}$/i.test(data.support.upiId)) return ['money', "That doesn't look like a UPI ID. It should be like name@bank."];
    if (data.support.amounts.some((a) => !a.rupees)) return ['money', 'Every amount needs a number of rupees.'];
    if (data.support.links.some((l) => !l.label || !web.test(l.url))) return ['money', 'Every payment page needs a button text and an address that starts with https://.'];
    if (data.sponsor.enabled && (!data.sponsor.name || !web.test(data.sponsor.url))) return ['money', 'The sponsor needs a name and an address that starts with https://.'];
    if (data.banner.enabled && !data.banner.text) return ['banner', 'The announcement needs some text.'];
    if (data.changelog.some((r) => !r.version || !r.date)) return ['news', 'Every version needs a number and a date.'];
    return null;
  }

  async function publish() {
    const problem = findProblem();
    if (problem) {
      [section] = problem;
      render();
      refresh(problem[1]);
      return;
    }
    busy = true;
    refresh('Publishing…');
    const sent = serial();
    try {
      const body = `${JSON.stringify({ ...data, updatedAt: new Date().toISOString() }, null, 2)}\n`;
      const saved = await github(`/contents/${DATA_PATH}`, {
        method: 'PUT',
        body: JSON.stringify({ message: 'Update website content from the admin panel', content: toBase64(new TextEncoder().encode(body)), sha: fileSha, branch: 'main' })
      });
      fileSha = saved.content.sha;
      published = sent;
      busy = false;
      refresh('Published. The site updates in a minute or two.');
    } catch (err) {
      busy = false;
      refresh(err.message);
    }
  }

  /* ---------- Signing in and out ---------- */

  let signOutAsked = false;

  function leave() {
    try {
      sessionStorage.removeItem(KEY_STORE);
      localStorage.removeItem(DRAFT_STORE);
    } catch {}
    published = serial();
    window.location.reload();
  }

  async function enter(candidate) {
    key = candidate;
    const repo = await github('');
    if (!repo.permissions || !repo.permissions.push) throw new Error("This key can read the project but can't change it.");
    const file = await loadData();
    fileSha = file.sha;
    data = normalise(file.json);
    published = serial();
    try { sessionStorage.setItem(KEY_STORE, key); } catch {}
    $('gate').hidden = true;
    $('shell').hidden = false;
    render();
  }

  $('gate-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const submit = e.currentTarget.querySelector('[type="submit"]');
    submit.disabled = true;
    $('gate-say').textContent = '';
    try {
      await enter($('key').value.trim());
      $('key').value = '';
    } catch (err) {
      key = '';
      $('gate-say').textContent = err.message;
    }
    submit.disabled = false;
  });
  $('publish').addEventListener('click', publish);
  $('undo').addEventListener('click', () => {
    data = JSON.parse(published);
    render();
  });
  $('look').addEventListener('click', () => {
    try {
      localStorage.setItem(DRAFT_STORE, serial());
      window.open(section === 'money' ? '../chai.html?draft' : '../index.html?draft', '_blank', 'noopener');
    } catch {
      refresh("Your browser doesn't allow the preview.");
    }
  });
  window.addEventListener('beforeunload', (e) => { if (isDirty()) e.preventDefault(); });

  let saved = '';
  try { saved = sessionStorage.getItem(KEY_STORE) || ''; } catch {}
  if (saved) enter(saved).catch((err) => { $('gate-say').textContent = err.message; });
})();
