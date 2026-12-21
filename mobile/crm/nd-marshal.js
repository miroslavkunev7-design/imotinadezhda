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
  function clickAct(win, act) {
    var btn = win.querySelector('.m-actions [data-act="' + act + '"]');
    if (btn) btn.click();
  }
  function syncClientChrome(win) {
    if (!win || win.hidden) return;
    var phone = win.querySelector("#m-phone");
    var wa = win.querySelector("#m-wa");
    var call = win.querySelector("#mc-call");
    var waBtn = win.querySelector("#mc-wa");
    var mail = win.querySelector("#mc-mail");
    if (call && phone) call.href = phone.getAttribute("href") || "tel:";
    if (waBtn && wa) waBtn.href = wa.getAttribute("href") || "#";
    var emailNode = win.querySelector('[data-fk="email"] .dvv, [data-k="email"]');
    var email = emailNode ? (emailNode.value || emailNode.textContent || "").trim() : "";
    if (mail) mail.href = email && email.indexOf("@") > 0 ? "mailto:" + email : "mailto:";
    var view = win.querySelector("#mc-pref-view");
    var prefs = win.querySelector("#m-prefs");
    if (view && prefs) {
      var rows = [];
      prefs.querySelectorAll(".ditem").forEach(function (item) {
        var label = ((item.querySelector(".dl") || {}).textContent || "").trim();
        var value = ((item.querySelector(".dvv, .dro") || {}).textContent || "").trim();
        if (!label) return;
        var on = value && value !== "—" && value !== "-";
        rows.push('<label class="mc-check"><input type="checkbox" disabled' + (on ? " checked" : "") + "> <span>" + label + (value ? ": " + value : "") + "</span></label>");
      });
      var html = rows.join("") || "";
      if (view.getAttribute("data-html") !== html) {
        view.innerHTML = html;
        view.setAttribute("data-html", html);
      }
      view.hidden = !rows.length;
      if (prefs.parentNode && view.parentNode !== prefs.parentNode) prefs.parentNode.insertBefore(view, prefs);
    }
  }
  function bindClientChrome() {
    var win = document.getElementById("mwin");
    if (!win || win.dataset.mcBound === "1") return;
    win.dataset.mcBound = "1";
    win.addEventListener("click", function (e) {
      var btn = e.target.closest("[data-mc]");
      if (!btn) return;
      var kind = btn.getAttribute("data-mc");
      var more = win.querySelector(".mc-more");
      if (kind === "info") {
        var info = win.querySelector("#m-info");
        if (info) info.click();
      } else if (kind === "imoti") location.href = "crm-imoti.html";
      else if (kind === "sdelki") clickAct(win, "Сделка");
      else if (kind === "docs") clickAct(win, "Документи");
      else if (kind === "notes") {
        var notes = win.querySelector("#m-notes-t");
        if (notes) notes.scrollIntoView({ block: "nearest" });
      } else if (kind === "comm") {
        var phone = win.querySelector("#m-phone");
        if (phone) phone.focus();
      } else if (kind === "more" && more) more.hidden = !more.hidden;
      else if (kind === "edit") clickAct(win, "Редактирай");
      else if (kind === "contract") clickAct(win, "Договор");
      else if (kind === "bank") clickAct(win, "Банка");
      else if (kind === "owner") clickAct(win, "Собственик");
      else if (kind === "meet" || kind === "task") clickAct(win, "Срещи");
      else if (kind === "addprop") clickAct(win, "Редактирай");
      win.querySelectorAll(".mc-ref-tab").forEach(function (tab) {
        tab.classList.toggle("on", tab === btn || (kind === "info" && tab.getAttribute("data-mc") === "info"));
      });
    });
    new MutationObserver(function () {
      if (win.hidden) return;
      syncClientChrome(win);
    }).observe(win, { attributes: true, attributeFilter: ["hidden", "class"] });
    win.addEventListener("click", function () { setTimeout(function () { syncClientChrome(win); }, 0); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bindClientChrome);
  else bindClientChrome();
  if (typeof MutationObserver !== "undefined") {
    new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true });
  }
})();
