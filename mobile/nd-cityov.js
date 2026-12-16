/* ИМОТИ НАДЕЖДА · 10.12.2026 · Градът се отваря върху началната страница (без отделна страница), на цял екран.
   Картата съдържа страницата на града (/mobile/ilj.html?embed=1#/city/<град>); ✕, Esc и „Назад“ я затварят.
   Връзките /#/city/<град> (и старите /mobile/ilj.html#/city/<град>, които водят тук) отварят картата направо. */
(function () {
  "use strict";
  if (window.NDCityOv) return;
  var OK = { shumen: 1, varna: 1, burgas: 1 }, ov, fr, cur = "", lastFocus = null;
  /* 11.12: цял екран, без рамка – градът изглежда точно като старата му страница, но е отворен върху началната */
  var css =
    "#ndcov{position:fixed;inset:0;z-index:250;background:#2e0d16;opacity:0;transition:opacity .22s}" +
    "#ndcov.on{opacity:1}#ndcov[hidden]{display:none}" +
    "#ndcov .ndcov-card{position:absolute;inset:0;overflow:hidden;background:#2e0d16;transform:translateY(18px);transition:transform .3s cubic-bezier(.2,.7,.2,1)}" +
    "#ndcov.on .ndcov-card{transform:none}" +
    "#ndcov iframe{position:absolute;inset:0;width:100%;height:100%;border:0;background:#2e0d16}" +
    "#ndcov .ndcov-x{position:absolute;z-index:2;right:16px;bottom:calc(16px + env(safe-area-inset-bottom,0px));width:56px;height:56px;border-radius:50%;border:2px solid #f2f8ff;background:#6b0a1c;color:#fff;" +
    "font:700 30px/1 Arial,sans-serif;display:flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 6px 16px rgba(20,0,6,.5);padding:0}" +
    "#ndcov .ndcov-x[hidden]{display:none}" +
    "#ndcov .ndcov-x:focus-visible{outline:3px solid #f2f8ff;outline-offset:2px}";
  function build() {
    if (ov) return;
    var s = document.createElement("style"); s.textContent = css; document.head.appendChild(s);
    ov = document.createElement("div"); ov.id = "ndcov"; ov.hidden = true; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true"); ov.setAttribute("aria-label", "Град");
    ov.innerHTML = '<div class="ndcov-card"><button type="button" class="ndcov-x" aria-label="Затвори">×</button><iframe title="Град" allow="autoplay; fullscreen"></iframe></div>';
    document.body.appendChild(ov);
    fr = ov.querySelector("iframe");
    var x = ov.querySelector(".ndcov-x"), observer, headerObserver;
    x.onclick = function () { close(); };
    // A dialog in the embedded city has its own close button.
    fr.addEventListener("load", function () {
      if (observer) observer.disconnect();
      if (headerObserver) headerObserver.disconnect();
      x.hidden = false;
      var doc = fr.contentDocument, root = doc && doc.getElementById("root");
      if (!root || !window.MutationObserver) return;
      var alignClose = function () {
        var height = doc.documentElement.style.getPropertyValue('--ndc-hh');
        if (height) x.style.top = 'calc(' + height + ' + 9px)';
      };
      alignClose();
      headerObserver = new MutationObserver(alignClose);
      headerObserver.observe(doc.documentElement, { attributes:true, attributeFilter:['style'] });
      var sync = function () { x.hidden = !!doc.querySelector('#root [role="dialog"][aria-modal="true"], dialog.ndc-sheet[open]'); };
      observer = new MutationObserver(sync);
      observer.observe(doc.body, {childList:true,subtree:true,attributes:true,attributeFilter:["open"]});
      sync();
    });
    ov.onclick = function (e) { if (e.target === ov) close(); };
    addEventListener("keydown", function (e) { if (e.key === "Escape" && cur) close(); });
  }
  function open(slug, push) {
    if (slug === "novi-pazar") slug = "shumen";
    if (!OK[slug]) return;
    build();
    if (cur !== slug) fr.src = "/mobile/ilj.html?embed=1#/city/" + slug;
    cur = slug; lastFocus = document.activeElement;
    ov.hidden = false; requestAnimationFrame(function () { requestAnimationFrame(function () { ov.classList.add("on"); }); });
    document.documentElement.style.overflow = "hidden";
    if (push !== false && location.hash !== "#/city/" + slug) history.pushState({ ndcity: slug }, "", "#/city/" + slug);
    setTimeout(function () { try { ov.querySelector(".ndcov-x").focus({ preventScroll: true }); } catch (e) {} }, 60);
  }
  function close(fromPop) {
    if (!ov || !cur) return;
    cur = ""; ov.classList.remove("on");
    setTimeout(function () { if (!cur) { ov.hidden = true; fr.src = "about:blank"; } }, 260);
    document.documentElement.style.overflow = "";
    if (!fromPop && /^#\/city\//.test(location.hash)) {
      if (history.state && history.state.ndcity) history.back();
      else history.replaceState(null, "", location.pathname + location.search);
    }
    if (lastFocus && lastFocus.focus) try { lastFocus.focus({ preventScroll: true }); } catch (e) {}
  }
  function fromHash() { var m = /^#\/city\/([\w-]+)/.exec(location.hash); if (m) open(m[1], false); else if (cur) close(true); }
  addEventListener("popstate", fromHash);
  addEventListener("hashchange", fromHash);
  window.NDCityOv = { open: open, close: close };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fromHash); else fromHash();
})();
