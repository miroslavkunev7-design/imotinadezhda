/* Standalone pages also work when opened from a bookmark. */
(function () {
  'use strict';
  const back = document.querySelector('.crm-return a');
  if (back) {
    const source = document.referrer && new URL(document.referrer);
    const fromCRM = source && source.origin === location.origin &&
      /^\/mobile\/crm\/crm-[a-z]+\.html$/.test(source.pathname);
    if (fromCRM) back.href = source.href;
    back.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      if (window.parent !== window && document.documentElement.classList.contains('embed')) {
        event.preventDefault();
        window.parent.postMessage({type:'crm-bank-close'}, location.origin);
      } else if (fromCRM && history.length > 1) {
        event.preventDefault();
        history.back();
      }
    });
    return;
  }
  // The dossier renders its two different header buttons dynamically.
  document.addEventListener('click', event => {
    if (!event.target.closest('.nd-mast-home, .na-plaque')) return;
    event.preventDefault();
    event.stopPropagation();
    location.assign('crm-nachalo.html');
  }, true);
})();
