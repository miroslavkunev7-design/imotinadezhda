/* DeepShark (уеб): „Добави на началния екран“ – iPhone/iPad (Safari, Chrome), Android и компютър (Chrome/Edge).
   Показва се от ⚙ → „Пълна версия“ на сайта (връзка /mobile/ted/?install=1) или сама, веднъж на 14 дни, на iPhone/iPad.
   Нищо не се изпраща никъде; помни се само „По-късно“ в този браузър. В програмата (app://) и в инсталираното приложение не се показва. */
(function () {
  if (!/^https?:$/.test(location.protocol)) return;
  var standalone = (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
  if (standalone) return;
  var ua = navigator.userAgent, ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
  var q = new URLSearchParams(location.search), asked = q.has("install");
  if (asked) { q.delete("install"); try { history.replaceState(null, "", location.pathname + (q.toString() ? "?" + q : "") + location.hash); } catch (e) { /* ignore */ } }
  var KEY = "ted-web:install-later", later = 0;
  try { later = +localStorage.getItem(KEY) || 0; } catch (e) { /* ignore */ }
  if (!asked && !(ios && Date.now() - later > 14 * 864e5)) return;
  var deferred = null;
  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); deferred = e; var b = document.querySelector(".ted-inst-go[data-prompt]"); if (b) b.hidden = false; });
  var SHARE = '<svg class="ted-inst-ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M12 3v12M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>';
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function show() {
    var box = document.createElement("section");
    box.className = "ted-inst"; box.setAttribute("role", "dialog"); box.setAttribute("aria-labelledby", "ted-inst-h"); box.setAttribute("aria-modal", "false");
    var steps;
    if (ios) {
      var safari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
      steps = "<ol><li>Натиснете " + SHARE + " <b>Споделяне</b> " + (safari ? "в лентата на Safari (долу на iPhone, горе на iPad)." : "в менюто на браузъра.") + "</li>" +
        "<li>Изберете <b>Добави към Начален екран</b> (ако не се вижда – превъртете списъка).</li>" +
        "<li>Натиснете <b>Добави</b>. DeepShark се появява като приложение, без лентата на браузъра.</li></ol>";
    } else {
      steps = "<ol><li>В Chrome или Edge: меню <b>⋮</b> → <b>Инсталиране на приложение</b> (на телефон – <b>Добавяне към началния екран</b>).</li><li>Потвърдете с <b>Инсталиране</b>.</li></ol>";
    }
    var canShare = ios && typeof navigator.share === "function";
    box.innerHTML = '<button type="button" class="ted-inst-x" aria-label="Затвори">×</button>' +
      '<h2 id="ted-inst-h">DeepShark на началния екран</h2>' +
      "<p>Същият DeepShark, с вашия акаунт, като отделно приложение" + (ios ? " на iPhone и iPad" : "") + ".</p>" + steps +
      '<div class="ted-inst-row">' +
      (canShare ? '<button type="button" class="ted-inst-go" data-share>' + SHARE + " Отвори „Споделяне“</button>" : "") +
      '<button type="button" class="ted-inst-go" data-prompt hidden>Инсталирай</button>' +
      '<button type="button" class="ted-inst-later">По-късно</button></div>';
    document.body.appendChild(box);
    if (deferred) box.querySelector("[data-prompt]").hidden = false;
    function close(remember) { if (remember) { try { localStorage.setItem(KEY, String(Date.now())); } catch (e) { /* ignore */ } } box.remove(); document.removeEventListener("keydown", onKey); }
    function onKey(e) { if (e.key === "Escape") close(true); }
    document.addEventListener("keydown", onKey);
    box.addEventListener("click", function (e) {
      var t = e.target.closest("button"); if (!t) return;
      if (t.hasAttribute("data-share")) {
        navigator.share({ title: document.title, url: location.origin + "/mobile/ted/" }).catch(function () { /* отказ от потребителя */ });
      } else if (t.hasAttribute("data-prompt")) {
        if (!deferred) return; var d = deferred; deferred = null; t.hidden = true;
        d.prompt(); d.userChoice.then(function (r) { if (r && r.outcome === "accepted") close(false); });
      } else { close(true); }
    });
    var first = box.querySelector(".ted-inst-go:not([hidden])") || box.querySelector(".ted-inst-later"); if (first) first.focus({ preventScroll: true });
  }
  if (document.body) show(); else addEventListener("DOMContentLoaded", show);
  void esc;
})();
