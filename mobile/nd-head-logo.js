/* Плътно мастило само в шапката. Пазим цветовете и гладките ръбове на
   оригиналния знак. Снимките и печатът върху тях не използват този слой. */
(function () {
  if (document.getElementById('nd-ink')) return;
  const defs = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  defs.setAttribute('width', '0');
  defs.setAttribute('height', '0');
  defs.setAttribute('aria-hidden', 'true');
  defs.style.cssText = 'position:absolute;pointer-events:none;overflow:hidden';
  defs.innerHTML = '<defs><filter id="nd-ink" color-interpolation-filters="sRGB">' +
    '<feComponentTransfer><feFuncA type="linear" slope="1.16"/></feComponentTransfer>' +
    '</filter></defs>';
  document.body.appendChild(defs);
  const css = document.createElement('style');
  css.textContent = `
    .nd-home :is(.ndh-logo, .hdr .logo) > img,
    .ndc.ndc-h .ndc-cv :is(.logo, .ndh-logo),
    #root .brand-panel.nd-rb .brand-home-link,
    .site-header .brand > img,
    .nc-public .nctop .logo-link > img,
    #viewer #head .brand > img {
      opacity:1!important;mix-blend-mode:normal!important;filter:url(#nd-ink)!important;
    }
    #viewer #head .brand > img {
      background:#fffbf6;padding:3px 6px;box-sizing:border-box;border-radius:4px;
    }
  `;
  document.head.appendChild(css);
  document.documentElement.style.setProperty('--nd-mast-ink', 'url(#nd-ink)');
})();
