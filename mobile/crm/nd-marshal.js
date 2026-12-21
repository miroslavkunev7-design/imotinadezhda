/* Маршал · визуална декорация на клиентските карти в списъка.
   Добавя инициали, значка и бързи действия. Не сменя данни, отваряне или табове. */
(function () {
  "use strict";
  if (window.NDMarshal) return;
  window.NDMarshal = true;

  function initials(name) {
    var parts = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "К";
    var a = parts[0].charAt(0);
    var b = parts.length > 1 ? parts[parts.length - 1].charAt(0) : (parts[0].charAt(1) || "");
    return (a + b).toLocaleUpperCase("bg");
  }
  function phoneOf(card) {
    var facts = card.querySelectorAll(".ndp-card-facts span");
    for (var i = 0; i < facts.length; i++) {
      var t = (facts[i].textContent || "").replace(/\s+/g, " ").trim();
      if (/\d{6,}/.test(t.replace(/\D/g, ""))) return t.replace(/[^\d+]/g, "");
    }
    return "";
  }
  function waitOpen(id, then) {
    var n = 0;
    (function tick() {
      var win = document.getElementById("mwin");
      if (win && !win.hidden && String(win.dataset.id) === String(id)) { then(win); return; }
      if (++n > 40) return;
      setTimeout(tick, 50);
    })();
  }
  function openThen(card, act) {
    var id = card.getAttribute("data-id");
    card.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    waitOpen(id, function (win) {
      if (!act) return;
      var btn = win.querySelector('.m-actions [data-act="' + act + '"]');
      if (btn) btn.click();
    });
  }
  function decorate(card) {
    if (!document.body.classList.contains("nd-clients")) return;
    if (card.dataset.ms === "1") return;
    card.dataset.ms = "1";
    var title = (card.querySelector("h2") || {}).textContent || "";
    var av = document.createElement("span");
    av.className = "ms-avatar";
    av.setAttribute("aria-hidden", "true");
    av.textContent = initials(title);
    var main = card.querySelector(".ndp-card-main");
    if (main) main.appendChild(av);

    var bar = document.createElement("div");
    bar.className = "ms-actions";
    bar.setAttribute("role", "group");
    bar.setAttribute("aria-label", "Действия за клиента");
    [["call", "Обади се"], ["docs", "Документи"], ["contract", "Договори"], ["rent", "Наеми"]].forEach(function (pair) {
      var b = document.createElement("button");
      b.type = "button";
      b.setAttribute("data-ms", pair[0]);
      b.textContent = pair[1];
      bar.appendChild(b);
    });
    card.appendChild(bar);
    bar.addEventListener("click", function (e) {
      var btn = e.target.closest("[data-ms]");
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      var kind = btn.getAttribute("data-ms");
      if (kind === "call") {
        var phone = phoneOf(card);
        if (phone) location.href = "tel:" + phone;
        else openThen(card);
        return;
      }
      if (kind === "docs") { openThen(card, "Документи"); return; }
      if (kind === "contract") { openThen(card, "Договор"); return; }
      if (kind === "rent") { location.href = "crm-naemi.html"; }
    });
  }
  function scan() {
    if (!document.body.classList.contains("nd-clients")) return;
    [].forEach.call(document.querySelectorAll("article.ndp-card"), decorate);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", scan);
  else scan();
  if (typeof MutationObserver !== "undefined") {
    new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true });
  }
})();
