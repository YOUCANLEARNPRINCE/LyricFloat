'use strict';

/** The support page. Payment details come from "support" in data/site-data.json, edited in the admin panel. */
(async function () {
  const $ = (id) => document.getElementById(id);
  const UPI_ID = /^[a-z0-9._-]{2,256}@[a-z][a-z0-9]{1,63}$/i;
  const MAX = 100000;

  let support = {};
  try {
    const draft = window.location.search === '?draft' ? JSON.parse(localStorage.getItem('lf-draft')) : null;
    support = (draft || (await (await fetch('data/site-data.json')).json())).support || {};
  } catch {
    // Leaves support empty, so the page says payments aren't open
  }

  const links = (support.links || []).filter((l) => l.label && /^https:\/\//.test(l.url));
  $('links').append(...links.map((l) => {
    const a = document.createElement('a');
    a.className = 'btn btn-ink btn-big';
    a.href = l.url;
    a.textContent = l.label;
    return a;
  }));
  $('links').hidden = !links.length;

  const hasUpi = UPI_ID.test(support.upiId || '');
  $('upi').hidden = !hasUpi;
  $('no-pay').hidden = hasUpi || links.length > 0;
  if (!hasUpi) return;

  const tiers = (support.amounts || []).filter((t) => t.rupees > 0);
  let rupees = tiers.length ? tiers[0].rupees : 49;

  function payLink() {
    // encodeURIComponent, not URLSearchParams: UPI apps show a "+" as a plus sign
    const part = (k, v) => `${k}=${encodeURIComponent(v)}`;
    return `upi://pay?pa=${support.upiId}&${part('pn', support.upiName || 'LyricFloat')}&am=${rupees}.00&cu=INR&${part('tn', 'LyricFloat chai')}`;
  }

  function render() {
    for (const b of $('amounts').children) b.setAttribute('aria-pressed', String(Number(b.dataset.rupees) === rupees));
    const link = payLink();
    const code = window.qrcode(0, 'M');
    code.addData(link);
    code.make();
    const img = new Image(220, 220);
    img.src = `data:image/svg+xml,${encodeURIComponent(code.createSvgTag({ cellSize: 4, margin: 8, scalable: true }))}`;
    img.alt = `UPI QR code for ₹${rupees}`;
    $('qr').replaceChildren(img);
    $('upi-say').textContent = `Scan with any UPI app to send ₹${rupees} to ${support.upiName || support.upiId}.`;
    $('upi-open').href = link;
  }

  $('amounts').append(...tiers.map((t) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.rupees = t.rupees;
    const price = document.createElement('strong');
    price.textContent = `₹${t.rupees}`;
    b.append(price, ` ${t.name}`);
    b.addEventListener('click', () => {
      rupees = t.rupees;
      $('amount').value = '';
      render();
    });
    return b;
  }));
  $('amount').addEventListener('input', (e) => {
    const value = Number(e.target.value.replace(/\D/g, ''));
    if (value < 1 || value > MAX) return;
    rupees = value;
    render();
  });
  $('upi-copy').addEventListener('click', async () => {
    const button = $('upi-copy');
    try {
      await navigator.clipboard.writeText(support.upiId);
      button.textContent = 'Copied';
    } catch {
      button.textContent = support.upiId;
    }
    setTimeout(() => { button.textContent = 'Copy UPI ID'; }, 2500);
  });
  render();
})();
