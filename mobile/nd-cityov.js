/* ИМОТИ НАДЕЖДА · 10.12.2026 · Градът се отваря като карта върху началната страница (без отделна страница).
   Картата съдържа страницата на града (/mobile/ilj.html?embed=1#/city/<град>); ✕, Esc и „Назад“ я затварят.
   Връзките /#/city/<град> (и старите /mobile/ilj.html#/city/<град>, които водят тук) отварят картата направо. */
(function () {
  "use strict";
  if (window.NDCityOv) return;
  var OK = { shumen: 1, varna: 1, burgas: 1 }, ov, fr, cur = "", lastFocus = null;
  var css =
    "#ndcov{position:fixed;inset:0;z-index:250;display:flex;align-items:stretch;justify-content:center;padding:calc(10px + env(safe-area-inset-top,0px)) 10px calc(10px + env(safe-area-inset-bottom,0px));" +
    "background:rgba(30,4,10,.5);-webkit-backdrop-filter:blur(5px);backdrop-filter:blur(5px);opacity:0;transition:opacity .25s}" +
    "#ndcov.on{opacity:1}#ndcov[hidden]{display:none}" +
    "#ndcov .ndcov-card{position:relative;flex:1;max-width:1600px;border-radius:26px;overflow:hidden;background:#2e0d16;" +
    "box-shadow:0 0 0 2px rgba(242,248,255,.9),0 18px 40px rgba(20,0,6,.55);transform:translateY(28px) scale(.97);transition:transform .32s cubic-bezier(.2,.7,.2,1)}" +
    "#ndcov.on .ndcov-card{transform:none}" +
    "#ndcov iframe{position:absolute;inset:0;width:100%;height:100%;border:0;background:#2e0d16}" +
    "#ndcov .ndcov-x{position:absolute;z-index:2;top:12px;right:12px;width:48px;height:48px;border-radius:50%;border:2px solid #f2f8ff;background:rgba(255,255,255,.94);color:#6b0a1c;" +
    "font:700 28px/1 Arial,sans-serif;display:flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 4px 12px rgba(20,0,6,.4);padding:0}" +
    "#ndcov .ndcov-x:focus-visible{outline:3px solid #f2f8ff;outline-offset:2px}" +
    "@media(min-width:769px){#ndcov{padding:28px 32px}}";
  function build() {
    if (ov) return;
    var s = document.createElement("style"); s.textContent = css; document.head.appendChild(s);
    ov = document.createElement("div"); ov.id = "ndcov"; ov.hidden = true; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true"); ov.setAttribute("aria-label", "Град");
    ov.innerHTML = '<div class="ndcov-card"><button type="button" class="ndcov-x" aria-label="Затвори">×</button><iframe title="Град" allow="autoplay; fullscreen"></iframe></div>';
    document.body.appendChild(ov);
    fr = ov.querySelector("iframe");
    ov.querySelector(".ndcov-x").onclick = function () { close(); };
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
