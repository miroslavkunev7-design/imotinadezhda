// Inline record readers share the modal geometry, without moving their forms,
// replacing event handlers or changing the record / back navigation.
(() => {
  'use strict';
  const root = document.documentElement;
  const canvas = document.getElementById('canvas');
  if (!canvas) return;
  const readers = [
    ['.nd-firms, .nd-rent, .nd-post', '#odet', '.od-h', '[data-del],[data-collapse]:not(.back)'],
    ['.nd-sales', '#v4-card', '.v4-ch', '[data-act="close"]'],
    ['.nd-projects', '#nc-main', '.nc-pv .nc-strip', 'h2'],
    ['.nd-agreements', '#doc-hub', '.dh-reader .dh-controls', null]
  ];
  const config = readers.find(([page]) => document.body.matches(page));
  if (!config) return;
  const [,hostSelector,headerSelector,before] = config;
  const host = canvas.querySelector(hostSelector);
  if (!host) return;

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'ncd-toggle';
  toggle.setAttribute('aria-controls',host.id);
  toggle.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path/></svg>';
  function expand(on) {
    root.classList.toggle('nc-detail-full',on);
    toggle.setAttribute('aria-pressed',String(on));
    toggle.title = on ? 'Възстанови размера' : 'На цял екран';
    toggle.setAttribute('aria-label',toggle.title);
    toggle.firstChild.firstChild.setAttribute('d',on
      ? 'M8 3v5H3m13-5v5h5M8 21v-5H3m13 5v-5h5'
      : 'M3 8V3h5m8 0h5v5M3 16v5h5m8 0h5v-5');
  }
  toggle.addEventListener('click',() => expand(!root.classList.contains('nc-detail-full')));
  // The legacy canvas uses CSS zoom on resize and orientation changes. Insets
  // and targets are measured in screen pixels, independent of that zoom.
  function measure() {
    if (!host.classList.contains('ncd-view')) return;
    let zoom = 1;
    for (let node = host; node && node !== document.body; node = node.parentElement) {
      zoom *= parseFloat(getComputedStyle(node).zoom) || 1;
    }
    host.style.setProperty('--ncd-z',String(zoom));
  }
  function sync() {
    const header = !host.hidden && host.querySelector(headerSelector);
    const open = !!header;
    if (open && toggle.parentElement === header) return;
    const changed = host.classList.contains('ncd-view') !== open;
    host.classList.toggle('ncd-view',open);
    root.classList.toggle('nc-detail-open',open);
    if (!open) {
      expand(false);
      host.style.removeProperty('--ncd-z');
      return;
    }
    if (!toggle.hasAttribute('aria-pressed')) expand(false);
    header.insertBefore(toggle,before ? header.querySelector(before) : null);
    measure();
    if (changed) host.scrollTop = 0;
  }
  // The readers replace the header on record refresh. Observe only their host,
  // including the existing [hidden] close state on a deal.
  new MutationObserver(sync).observe(host,{childList:true,attributes:true,attributeFilter:['hidden']});
  new MutationObserver(measure).observe(canvas,{attributes:true,attributeFilter:['style']});
  sync();
})();
