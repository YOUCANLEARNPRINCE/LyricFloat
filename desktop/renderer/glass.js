'use strict';

(function () {
  /** Moves the group's glass thumb onto its active button. Hidden groups wait until shown. */
  function slideThumb(group, active) {
    let thumb = group.querySelector('.glass-thumb');
    if (!active || active.offsetWidth === 0) {
      if (thumb && !active) thumb.remove();
      return;
    }
    const isNew = !thumb;
    if (isNew) {
      thumb = document.createElement('div');
      thumb.className = 'glass-thumb';
      group.prepend(thumb);
    }
    thumb.style.width = `${active.offsetWidth}px`;
    thumb.style.height = `${active.offsetHeight}px`;
    thumb.style.transform = `translate(${active.offsetLeft}px, ${active.offsetTop}px)`;
    if (isNew) requestAnimationFrame(() => thumb.classList.add('is-ready'));
  }

  window.LyricGlass = { slideThumb };
})();
