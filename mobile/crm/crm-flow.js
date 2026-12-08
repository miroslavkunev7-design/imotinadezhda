/* Имоти Надежда CRM — „flow“ (08.12): цялата страница се превърта на компютър/таблет; бутон „нагоре“; лек режим при скрол. */
(function () {
  "use strict";
  var root = document.documentElement, stage = document.getElementById("stage"), canvas = document.getElementById("canvas");
  if (!stage || !canvas) return;
  /* страници, чийто списък се превърта заедно със страницата */
  var PAGE = (location.pathname.split("/").pop() || "").replace(/\.html.*$/, "");
  var PGS = { "crm-imoti": 1, "crm-klienti": 1 };
  if (PGS[PAGE]) root.classList.add("nd-pgs");
  root.classList.add("nd-lite");

  function vars() {
    if (!root.classList.contains("desk")) return;
    var k = parseFloat(canvas.style.zoom) || 1;
    root.style.setProperty("--pgsH", (innerHeight / k) + "px");
    root.style.setProperty("--pgsTop", (parseFloat(canvas.style.paddingTop) || 0) + "px");
  }
  addEventListener("resize", function () { setTimeout(vars, 0); });
  addEventListener("orientationchange", function () { setTimeout(vars, 60); });
  vars(); setTimeout(vars, 0); setTimeout(vars, 400);

  /* кой елемент превърта: #stage на компютър, документът на телефон */
  function scroller() { return root.classList.contains("desk") ? stage : (document.scrollingElement || root); }
  function top() { var s = scroller(); return s.scrollTop || 0; }

  var btn = document.createElement("button");
  btn.type = "button"; btn.className = "nd-totop"; btn.setAttribute("aria-label", "Към началото на страницата");
  btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 15 6-6 6 6"/></svg>';
  btn.addEventListener("click", function () {
    var s = scroller();
    try { s.scrollTo({ top: 0, behavior: "smooth" }); } catch (e) { s.scrollTop = 0; }
  });
  document.body.appendChild(btn);

  var tick = false;
  function onScroll() {
    if (tick) return; tick = true;
    requestAnimationFrame(function () { tick = false; btn.classList.toggle("on", top() > 700); });
  }
  stage.addEventListener("scroll", onScroll, { passive: true });
  addEventListener("scroll", onScroll, { passive: true });

  window.NDFlow = { scroller: scroller, vars: vars };
})();
