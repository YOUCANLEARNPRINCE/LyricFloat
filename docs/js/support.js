'use strict';

/** The support page. Payment pages come from "support" in data/site-data.json, edited in the admin panel. */
(async function () {
  const $ = (id) => document.getElementById(id);

  let support = {};
  try {
    const draft = window.location.search === '?draft' ? JSON.parse(localStorage.getItem('lf-draft')) : null;
    support = (draft || (await (await fetch('data/site-data.json')).json())).support || {};
  } catch {
    // Leaves support empty, so the page says payments aren't open
  }

  const links = (support.links || []).filter((l) => l.label && window.paymentGateway(l.url));
  $('links').append(...links.map((l) => {
    const a = document.createElement('a');
    a.className = 'btn btn-ink btn-big';
    a.href = l.url;
    a.rel = 'noopener';
    a.textContent = l.label;
    const where = document.createElement('p');
    where.textContent = `Opens ${new URL(l.url).hostname}, run by ${window.paymentGateway(l.url)}.`;
    const item = document.createElement('div');
    item.append(a, where);
    return item;
  }));
  $('pay').hidden = !links.length;
  $('no-pay').hidden = links.length > 0;
})();
