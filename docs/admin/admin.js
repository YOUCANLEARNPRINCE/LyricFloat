'use strict';

(function () {
  const authGate = document.getElementById('authGate');
  const authNotice = document.getElementById('authNotice');
  const adminShell = document.getElementById('adminShell');
  const ownerLabel = document.getElementById('ownerLabel');
  const saveStatus = document.getElementById('saveStatus');
  const panelHeading = document.getElementById('panelHeading');

  let currentSha = '';
  let siteData = null;

  const PANEL_TITLES = {
    overview: 'Overview & Banner',
    releases: 'Releases & Downloads',
    gallery: 'Showcase & Gallery',
    deploy: 'Deploy Dashboard',
    security: 'Security Policy'
  };

  function setStatus(msg) {
    if (saveStatus) saveStatus.textContent = msg;
  }

  function switchPanel(name) {
    if (panelHeading) panelHeading.textContent = PANEL_TITLES[name] || 'Admin';
    document.querySelectorAll('.rail-btn').forEach((b) => {
      b.dataset.active = String(b.dataset.panel === name);
    });
    document.querySelectorAll('.admin-panel').forEach((p) => {
      p.hidden = p.id !== `panel-${name}`;
    });
    if (name === 'deploy') loadWorkflowRuns();
  }

  function renderForm() {
    if (!siteData) return;
    const b = siteData.banner || {};
    const r = siteData.release || {};

    document.getElementById('kpiVersion').textContent = `v${r.version || '?'}`;
    document.getElementById('fBannerEnabled').checked = Boolean(b.enabled);
    document.getElementById('fBannerTag').value = b.tag || '';
    document.getElementById('fBannerText').value = b.text || '';
    document.getElementById('fBannerSecondary').value = b.secondary || '';
    document.getElementById('fBannerCtaText').value = b.ctaText || '';
    document.getElementById('fBannerCtaHref').value = b.ctaHref || '';

    document.getElementById('fRelVersion').value = r.version || '';
    document.getElementById('fRelStatus').value = r.statusLabel || '';
    document.getElementById('fRelSummary').value = r.summary || '';
    document.getElementById('fRelChecksums').value = r.checksumsUrl || '';

    renderDownloadsEditor();
    renderGalleryEditor();
  }

  function renderDownloadsEditor() {
    const host = document.getElementById('downloadsEditor');
    if (!host || !siteData || !siteData.release) return;
    host.textContent = '';

    (siteData.release.downloads || []).forEach((item, idx) => {
      const box = document.createElement('div');
      box.className = 'editor-item';

      const head = document.createElement('div');
      head.className = 'editor-item-head';
      const title = document.createElement('strong');
      title.textContent = `${item.title || 'Download'} (${item.id || idx})`;
      const toggleLabel = document.createElement('label');
      toggleLabel.style.display = 'inline-flex';
      toggleLabel.style.gap = '6px';
      toggleLabel.style.fontSize = '12px';
      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.checked = Boolean(item.enabled);
      chk.addEventListener('change', () => { item.enabled = chk.checked; });
      toggleLabel.appendChild(chk);
      toggleLabel.appendChild(document.createTextNode('Enabled'));
      head.appendChild(title);
      head.appendChild(toggleLabel);

      const grid = document.createElement('div');
      grid.className = 'field-grid-2';

      const urlField = document.createElement('label');
      urlField.className = 'field';
      urlField.textContent = 'Download URL';
      const urlIn = document.createElement('input');
      urlIn.className = 'input mono';
      urlIn.value = item.url || '';
      urlIn.addEventListener('input', () => { item.url = urlIn.value.trim(); });
      urlField.appendChild(urlIn);

      const fileField = document.createElement('label');
      fileField.className = 'field';
      fileField.textContent = 'Display Filename';
      const fileIn = document.createElement('input');
      fileIn.className = 'input mono';
      fileIn.value = item.filename || '';
      fileIn.addEventListener('input', () => { item.filename = fileIn.value.trim(); });
      fileField.appendChild(fileIn);

      const shaField = document.createElement('label');
      shaField.className = 'field';
      shaField.textContent = 'SHA-256 (from SHA256SUMS.txt, used by "Check your download")';
      const shaIn = document.createElement('input');
      shaIn.className = 'input mono';
      shaIn.value = item.sha256 || '';
      shaIn.addEventListener('input', () => { item.sha256 = shaIn.value.trim().toLowerCase(); });
      shaField.appendChild(shaIn);

      const sizeField = document.createElement('label');
      sizeField.className = 'field';
      sizeField.textContent = 'Size in bytes';
      const sizeIn = document.createElement('input');
      sizeIn.className = 'input mono';
      sizeIn.inputMode = 'numeric';
      sizeIn.value = item.size || '';
      sizeIn.addEventListener('input', () => { item.size = Number(sizeIn.value) || 0; });
      sizeField.appendChild(sizeIn);

      grid.appendChild(urlField);
      grid.appendChild(fileField);
      grid.appendChild(shaField);
      grid.appendChild(sizeField);
      box.appendChild(head);
      box.appendChild(grid);
      host.appendChild(box);
    });
  }

  function renderGalleryEditor() {
    const host = document.getElementById('galleryEditor');
    if (!host || !siteData) return;
    host.textContent = '';

    (siteData.gallery || []).forEach((shot, idx) => {
      const box = document.createElement('div');
      box.className = 'editor-item';

      const head = document.createElement('div');
      head.className = 'editor-item-head';
      const title = document.createElement('strong');
      title.textContent = shot.label || `Screenshot #${idx + 1}`;
      const del = document.createElement('button');
      del.className = 'btn btn-danger btn-sm';
      del.type = 'button';
      del.textContent = 'Remove';
      del.addEventListener('click', () => {
        siteData.gallery.splice(idx, 1);
        renderGalleryEditor();
      });
      head.appendChild(title);
      head.appendChild(del);

      const grid = document.createElement('div');
      grid.className = 'field-grid-2';

      const srcField = document.createElement('label');
      srcField.className = 'field';
      srcField.textContent = 'Asset Path (docs/assets/...)';
      const srcIn = document.createElement('input');
      srcIn.className = 'input mono';
      srcIn.value = shot.src || '';
      srcIn.addEventListener('input', () => { shot.src = srcIn.value.trim(); });
      srcField.appendChild(srcIn);

      const lblField = document.createElement('label');
      lblField.className = 'field';
      lblField.textContent = 'Label';
      const lblIn = document.createElement('input');
      lblIn.className = 'input';
      lblIn.value = shot.label || '';
      lblIn.addEventListener('input', () => { shot.label = lblIn.value; title.textContent = lblIn.value || `Screenshot #${idx + 1}`; });
      lblField.appendChild(lblIn);

      const capField = document.createElement('label');
      capField.className = 'field';
      capField.textContent = 'Lightbox Caption';
      const capIn = document.createElement('input');
      capIn.className = 'input';
      capIn.value = shot.caption || '';
      capIn.addEventListener('input', () => { shot.caption = capIn.value; });
      capField.appendChild(capIn);

      grid.appendChild(srcField);
      grid.appendChild(lblField);
      box.appendChild(head);
      box.appendChild(grid);
      box.appendChild(capField);
      host.appendChild(box);
    });
  }

  function collectFormIntoData() {
    if (!siteData) return;
    siteData.banner = {
      enabled: document.getElementById('fBannerEnabled').checked,
      tag: document.getElementById('fBannerTag').value.trim(),
      text: document.getElementById('fBannerText').value.trim(),
      secondary: document.getElementById('fBannerSecondary').value.trim(),
      ctaText: document.getElementById('fBannerCtaText').value.trim(),
      ctaHref: document.getElementById('fBannerCtaHref').value.trim()
    };
    siteData.release.version = document.getElementById('fRelVersion').value.trim();
    siteData.release.statusLabel = document.getElementById('fRelStatus').value.trim();
    siteData.release.summary = document.getElementById('fRelSummary').value.trim();
    siteData.release.checksumsUrl = document.getElementById('fRelChecksums').value.trim();
  }

  async function loadContent() {
    setStatus('Loading...');
    const res = await fetch('/api/content', { credentials: 'same-origin' });
    if (!res.ok) {
      setStatus('Load failed');
      return;
    }
    const json = await res.json();
    currentSha = json.sha || '';
    siteData = json.data;
    renderForm();
    setStatus('Synced with GitHub');
  }

  async function saveContent() {
    collectFormIntoData();
    setStatus('Committing...');
    const res = await fetch('/api/content', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sha: currentSha,
        data: siteData,
        message: `chore(admin): update website content (v${siteData.release.version})`
      })
    });
    const json = await res.json();
    if (!res.ok) {
      setStatus(`Error: ${json.error || res.status}`);
      return;
    }
    currentSha = json.sha || currentSha;
    setStatus('Committed & Deploying');
  }

  async function loadWorkflowRuns() {
    const list = document.getElementById('deployRunsList');
    if (!list) return;
    list.textContent = '';
    const loading = document.createElement('div');
    loading.className = 'empty-row';
    loading.textContent = 'Fetching live GitHub Actions runs...';
    list.appendChild(loading);

    const res = await fetch('/api/deploy', { credentials: 'same-origin' });
    if (!res.ok) {
      loading.textContent = 'Could not load workflow runs.';
      return;
    }
    const json = await res.json();
    list.textContent = '';
    for (const run of json.runs || []) {
      const row = document.createElement('div');
      row.className = 'run-row';
      const name = document.createElement('strong');
      name.textContent = run.name;
      const br = document.createElement('span');
      br.className = 'status-pill';
      br.textContent = run.branch;
      const st = document.createElement('span');
      st.className = 'status-pill';
      st.textContent = run.conclusion || run.status;
      const link = document.createElement('a');
      link.className = 'btn btn-secondary btn-sm';
      link.href = run.url;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = 'Logs';
      row.appendChild(name);
      row.appendChild(br);
      row.appendChild(st);
      row.appendChild(link);
      list.appendChild(row);
    }
  }

  async function dispatchRelease() {
    setStatus('Dispatching workflow...');
    const res = await fetch('/api/deploy', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workflow: 'release.yml', ref: 'main' })
    });
    if (res.ok) {
      setStatus('Workflow dispatched');
      setTimeout(loadWorkflowRuns, 1500);
    } else {
      setStatus('Dispatch failed');
    }
  }

  async function init() {
    document.querySelectorAll('.rail-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchPanel(btn.dataset.panel));
    });
    document.getElementById('btnReloadData').addEventListener('click', loadContent);
    document.getElementById('btnSavePublish').addEventListener('click', saveContent);
    document.getElementById('btnRefreshRuns').addEventListener('click', loadWorkflowRuns);
    document.getElementById('btnDispatchRelease').addEventListener('click', dispatchRelease);
    document.getElementById('btnAddShot').addEventListener('click', () => {
      if (!siteData) return;
      siteData.gallery = siteData.gallery || [];
      siteData.gallery.push({
        id: `shot-${Date.now()}`,
        src: 'assets/v3-settings-player.jpg',
        alt: 'New LyricFloat screenshot',
        label: 'NEW CAPTURE',
        tag: 'WINDOWS 11',
        caption: 'Describe screenshot'
      });
      renderGalleryEditor();
    });
    document.getElementById('btnSignOut').addEventListener('click', async () => {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
      window.location.reload();
    });

    try {
      const res = await fetch('/api/auth/session', { credentials: 'same-origin' });
      if (!res.ok) throw new Error('STATIC_HOST');
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('application/json')) throw new Error('STATIC_HOST');
      const session = await res.json();
      if (session && session.authenticated) {
        authGate.hidden = true;
        adminShell.hidden = false;
        if (ownerLabel && session.user && session.user.login) {
          ownerLabel.textContent = session.user.login;
        }
        await loadContent();
      }
    } catch {
      if (authNotice) {
        authNotice.hidden = false;
        authNotice.textContent = 'Backend API (/api/auth/session) is not active on static GitHub Pages. Connect this repository to Cloudflare Pages with GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, and SESSION_SECRET to enable live GitHub OAuth Admin & Deploy controls.';
      }
    }
  }

  init();
})();
