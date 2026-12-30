(function () {
  "use strict";
  function openChat() {
    if (!window.NDAsh) return;
    window.NDAsh.boot();
    if (typeof window.NDAsh.open === "function") window.NDAsh.open();
    else window.NDAsh.show();
    var win = document.querySelector(".nda-win");
    if (win) win.hidden = false;
    var fab = document.querySelector(".nda-fab");
    if (fab) fab.hidden = true;
  }
  function start() {
    var ready = window.ND && window.ND.ready ? window.ND.ready() : Promise.resolve();
    Promise.resolve(ready).then(openChat).catch(openChat);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
