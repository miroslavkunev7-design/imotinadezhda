/* Navigation for standalone CRM views, outside the shared shell. */
(function () {
  'use strict';
  const home = 'crm-nachalo.html';
  function linkLogos() {
    document.querySelectorAll('.ndc-h a.ndh-logo, .ndc-h a.logo').forEach(link => {
      link.href = home;
      link.setAttribute('aria-label', 'CRM Начало');
    });
  }
  linkLogos();
  addEventListener('load', linkLogos);
  // The dossier renders its two different header buttons dynamically.
  document.addEventListener('click', event => {
    if (!event.target.closest('.nd-mast-home, .na-plaque')) return;
    event.preventDefault();
    event.stopPropagation();
    location.assign(home);
  }, true);
})();
