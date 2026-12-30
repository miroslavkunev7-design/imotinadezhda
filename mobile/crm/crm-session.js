/* Runs in the head, before any CRM view can paint. Keep layout measurable
   while the existing ND.ready() checks both the session and staff access. */
(() => {
  'use strict';
  if (location.protocol === 'file:') return; // exported offline dossiers
  const root = document.documentElement;
  const gate = document.createElement('style');
  gate.textContent = `
    html[data-crm-pending] {background:#fff7ee;overflow:hidden}
    html[data-crm-pending] body > :not(.nd-auth,.crm-retry,.nd-toast) {
      visibility:hidden!important;opacity:0!important;pointer-events:none!important
    }
    html[data-crm-pending] body::before,.crm-retry {
      position:fixed;inset:0;display:grid;place-content:center;text-align:center;
      padding:20px;background:#fff7ee;color:#731329;font:600 16px/1.5 system-ui
    }
    html[data-crm-pending] body::before {content:"Проверка на достъпа…";z-index:190}
    .crm-retry {z-index:201}
    .crm-retry a {display:block;padding:12px;color:inherit;text-decoration:underline}
  `;
  document.head.appendChild(gate);
  root.setAttribute('data-crm-pending', '');
  function failed() {
    const panel = document.createElement('div');
    panel.className = 'crm-retry';
    panel.setAttribute('role','alert');
    panel.textContent = 'Неуспешна проверка на достъпа. Проверете връзката си.';
    const retry = document.createElement('a');
    retry.href = location.href;
    retry.textContent = 'Опитай отново';
    retry.addEventListener('click', event => { event.preventDefault(); location.reload(); });
    panel.append(retry);
    document.body.append(panel);
  }
  document.addEventListener('DOMContentLoaded', async () => {
    try {
      await window.ND.ready();
      // Let the header, dock and initial profile finish their DOM work together.
      requestAnimationFrame(() => root.removeAttribute('data-crm-pending'));
    } catch { failed(); }
  }, {once:true});
  // A page cached before logout must not restore the previous user's screen.
  addEventListener('pagehide', event => {
    if (event.persisted) root.setAttribute('data-crm-pending','');
  });
  addEventListener('pageshow', event => {
    if (event.persisted) location.reload();
  });
})();
