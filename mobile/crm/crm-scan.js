/* "Нов клиент" / "Нов имот" menu: Добави ръчно, or Сканиране (gallery photo, file, camera).
   The file is analysed for real by /api/scan (Gemini) while a scanning bar runs over it,
   then the new-record form opens already filled in; the scanned file is kept as a document. */
(function () {
  "use strict";
  var U = window.NDUI, D = window.ND;
  var css =
    ".nds-pop{position:fixed;z-index:70;min-width:250px;max-width:calc(100vw - 20px);padding:8px;border-radius:20px;background:linear-gradient(180deg,rgba(255,251,247,.98),rgba(251,236,224,.97));border:1.5px solid #e3b25e;box-shadow:0 0 0 1px rgba(255,236,190,.6) inset,0 0 18px rgba(227,178,94,.55),0 14px 34px rgba(40,4,12,.45);font-family:'Roboto Condensed',system-ui,sans-serif;transform-origin:top right;animation:ndsIn .18s ease-out}" +
    "@keyframes ndsIn{from{opacity:0;transform:translateY(-6px) scale(.97)}to{opacity:1;transform:none}}" +
    ".nds-pop[hidden]{display:none}" +
    ".nds-pop button{display:flex;align-items:center;gap:12px;width:100%;min-height:48px;padding:8px 14px;border:0;border-radius:14px;background:transparent;color:#4e0912;font:700 16px/1.15 'Roboto Condensed',sans-serif;text-align:left;cursor:pointer}" +
    ".nds-pop button+button{margin-top:4px}" +
    ".nds-pop button:hover,.nds-pop button:focus-visible{background:linear-gradient(180deg,#fffdf9,#fbefe5);box-shadow:0 0 0 1px rgba(227,178,94,.6),0 0 10px rgba(255,214,150,.6);outline:0}" +
    ".nds-pop button .ib{flex:0 0 auto;width:36px;height:36px;border-radius:50%;display:grid;place-items:center;color:#fff3dc;background:linear-gradient(180deg,#b42446,#7a0f22 55%,#4f0716);box-shadow:0 0 0 1.5px #edc47a,0 0 10px rgba(255,190,120,.55)}" +
    ".nds-pop button .ib svg{width:19px;height:19px}" +
    ".nds-pop button small{display:block;font:400 12.5px/1.2 'Roboto Condensed',sans-serif;color:#6b4a40;margin-top:2px}" +
    ".nds-pop .back{min-height:34px;font-size:13px;color:#8d1530}" +
    ".nds-pop h4{margin:4px 8px 8px;font:700 15px/1 Georgia,serif;color:#6b0a1c}" +
    ".nds-ov{position:fixed;inset:0;z-index:90;display:flex;align-items:center;justify-content:center;padding:18px;background:radial-gradient(120% 90% at 50% 0%,rgba(154,26,51,.6),rgba(30,3,9,.88));-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}" +
    ".nds-ov[hidden]{display:none}" +
    ".nds-card{width:min(420px,100%);padding:16px 16px 18px;border-radius:26px;background:linear-gradient(160deg,rgba(255,250,246,.97),rgba(251,236,224,.94));border:1.5px solid #e3b25e;box-shadow:0 0 26px rgba(227,178,94,.55),0 24px 60px rgba(30,0,8,.6);text-align:center;font-family:'Roboto Condensed',sans-serif}" +
    ".nds-card h3{margin:2px 0 12px;font:700 21px/1.15 Georgia,serif;color:#6b0a1c}" +
    ".nds-doc{position:relative;height:min(52vh,420px);border-radius:18px;overflow:hidden;background:#1d0a0e center/contain no-repeat;box-shadow:0 0 0 2px #e3b25e,0 0 16px rgba(227,178,94,.55)}" +
    ".nds-doc.pdf{display:grid;place-items:center;background:linear-gradient(180deg,#fffdf9,#f3e1d1);color:#8d1530;font:700 18px 'Roboto Condensed',sans-serif}" +
    ".nds-doc.pdf svg{width:70px;height:70px;display:block;margin:0 auto 8px}" +
    ".nds-doc:before{content:'';position:absolute;inset:0;background-image:linear-gradient(rgba(243,207,134,.12) 1px,transparent 1px),linear-gradient(90deg,rgba(243,207,134,.12) 1px,transparent 1px);background-size:22px 22px;pointer-events:none}" +
    ".nds-bar{position:absolute;left:-4%;right:-4%;height:3px;top:0;background:linear-gradient(90deg,transparent,#f3cf86 15%,#fff6d8 50%,#f3cf86 85%,transparent);box-shadow:0 0 14px 4px rgba(243,207,134,.85),0 0 40px 10px rgba(180,36,70,.45);animation:ndsScan 1.7s ease-in-out infinite alternate}" +
    ".nds-bar:after{content:'';position:absolute;left:0;right:0;bottom:3px;height:70px;background:linear-gradient(0deg,rgba(243,207,134,.28),transparent)}" +
    ".nds-bar.down:after{bottom:auto;top:3px;background:linear-gradient(180deg,rgba(243,207,134,.28),transparent)}" +
    "@keyframes ndsScan{from{top:2%}to{top:97%}}" +
    ".nds-st{margin:14px 4px 4px;font:700 16px/1.3 'Roboto Condensed',sans-serif;color:#4e0912;min-height:42px}" +
    ".nds-st small{display:block;font-weight:400;font-size:13px;color:#6b4a40;margin-top:3px}" +
    ".nds-x{margin-top:10px;height:42px;padding:0 22px;border-radius:21px;border:1.5px solid #e3b25e;background:linear-gradient(180deg,#fffcf9,#fbefe5);color:#6b0a1c;font:700 15px 'Roboto Condensed',sans-serif;cursor:pointer}";
  var I = {
    pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
    scan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/></svg>',
    img: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/></svg>',
    file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 13H8M16 17H8M16 13h-2"/></svg>',
    folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/><path d="M12 10v6M9 13h6"/></svg>',
    cam: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3Z"/><circle cx="12" cy="13" r="3"/></svg>'
  };
  function boot() { if (document.getElementById("nds-css")) return; var s = document.createElement("style"); s.id = "nds-css"; s.textContent = css; document.head.appendChild(s); }

  var pop = null, ctxKind = "client", handlers = null;
  function item(ic, t, sub, act) { return '<button type="button" data-a="' + act + '"><span class="ib">' + ic + "</span><span>" + t + (sub ? "<small>" + sub + "</small>" : "") + "</span></button>"; }
  function render(level) {
    var what = ctxKind === "property" ? "имот" : "клиент";
    pop.innerHTML = level === 2
      ? "<h4>Сканиране на " + what + "</h4>" +
        item(I.img, "Качи снимка от галерия", "Снимка от телефона", "gallery") +
        item(I.file, "Файл", "PDF или снимка от файловете", "file") +
        item(I.cam, "Снимай на момента", "Отваря камерата", "camera") +
        (ctxKind === "property" ? item(I.folder, "Прикачи папка", "Снимки, видеа и опис на имота", "folder") : "") +
        '<button type="button" class="back" data-a="back">‹ Назад</button>'
      : item(I.pen, "Добави ръчно", "Попълване на картата", "manual") +
        item(I.scan, "Сканиране на " + what, "Лична карта, визитка, бележка, обява, документ…", "scan") +
        (ctxKind === "property" && handlers && typeof handlers.projectImport === "function" ?
          item(I.folder, "Импорт на строителен проект", "ZIP, папка, чертежи и таблици", "project-import") : "") +
        (ctxKind === "property" && handlers && typeof handlers.projects === "function" ?
          item(I.folder, "Проекти на зелено", "Ново строителство – сгради, етажи, апартаменти", "projects") : "");
  }
  function place(anchor) {
    var r = anchor.getBoundingClientRect(), w = pop.offsetWidth;
    var left = Math.min(Math.max(10, r.right - w), innerWidth - w - 10), top = r.bottom + 8;
    if (top + pop.offsetHeight > innerHeight - 10) top = Math.max(10, r.top - pop.offsetHeight - 8);
    pop.style.left = left + "px"; pop.style.top = top + "px";
  }
  function close() { if (pop) pop.hidden = true; }
  var IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  function pick(mode) {
    var inp = document.createElement("input");
    if (mode === "folder") {
      inp.type = "file"; inp.multiple = true;
      if ("webkitdirectory" in inp) { inp.webkitdirectory = true; inp.setAttribute("webkitdirectory", ""); inp.setAttribute("directory", ""); } /* the whole folder */
      else inp.accept = "image/*,video/*,.zip,.txt,.md,.rtf,.doc,.docx,.pdf,text/plain,application/pdf,application/zip";
      inp.style.cssText = "position:fixed;left:-999px;top:0;opacity:0";
      document.body.appendChild(inp);
      inp.onchange = function () { var fs = [].slice.call(inp.files || []);  inp.remove(); if (fs.length) folderScan(fs); };
      inp.click(); return;
    }
    inp.type = "file";
    inp.accept = mode === "file" ? "image/*,application/pdf" : "image/*";
    if (mode === "camera") inp.setAttribute("capture", "environment");
    inp.style.cssText = "position:fixed;left:-999px;top:0;opacity:0";
    document.body.appendChild(inp);
    inp.onchange = function () { var f = inp.files && inp.files[0]; inp.remove(); if (f) scan(f); };
    inp.click();
  }
  function menu(anchor, kind, h) {
    boot(); ctxKind = kind; handlers = h;
    if (!pop) {
      pop = document.createElement("div"); pop.className = "nds-pop"; pop.setAttribute("role", "menu"); document.body.appendChild(pop);
      pop.addEventListener("click", function (e) {
        var b = e.target.closest("[data-a]"); if (!b) return; e.stopPropagation();
        var a = b.getAttribute("data-a");
        if (a === "manual") { close(); handlers.manual(); }
        else if (a === "scan") { render(2); place(pop._anchor); }
        else if (a === "back") { render(1); place(pop._anchor); }
        else if (a === "projects") { var projectsHandler = handlers && handlers.projects; close(); if (typeof projectsHandler === "function") projectsHandler(); }
        else if (a === "project-import") { var importHandler = handlers && handlers.projectImport; close(); if (typeof importHandler === "function") importHandler(); }
        else { close(); pick(a); }
      });
      document.addEventListener("click", function (e) { if (pop && !pop.hidden && !pop.contains(e.target) && e.target !== pop._anchor && !(pop._anchor && pop._anchor.contains(e.target))) close(); }, true);
      document.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });
      addEventListener("resize", close);
    }
    if (!pop.hidden && pop._anchor === anchor) { close(); return; }
    pop._anchor = anchor; render(1); pop.hidden = false; place(anchor);
  }

  /* ---------- prepare the file: photos are resized to keep the upload small ---------- */
  function readAsDataURL(blob) { return new Promise(function (ok, bad) { var r = new FileReader(); r.onload = function () { ok(r.result); }; r.onerror = bad; r.readAsDataURL(blob); }); }
  function prepare(file, maxSide) {
    if (file.type === "application/pdf") {
      if (file.size > 4 * 1024 * 1024) return Promise.reject(new Error("PDF файлът е по-голям от 4 MB."));
      return readAsDataURL(file).then(function (u) { return { mime: "application/pdf", data: u.split(",")[1], preview: null }; });
    }
    return readAsDataURL(file).then(function (url) {
      return new Promise(function (ok) {
        var im = new Image();
        im.onload = function () {
          var max = maxSide || 1800, k = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement("canvas");
          c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
          c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
          var out = c.toDataURL("image/jpeg", 0.86);
          ok({ mime: "image/jpeg", data: out.split(",")[1], preview: out });
        };
        im.onerror = function () { ok({ mime: file.type || "image/jpeg", data: url.split(",")[1], preview: url }); };
        im.src = url;
      });
    });
  }

  /* ---------- scanning overlay ---------- */
  var ov = null, stT = null;
  function showOverlay(prep, name, mode) {
    boot();
    if (!ov) { ov = document.createElement("div"); ov.className = "nds-ov"; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true"); ov.setAttribute("aria-label", "Сканиране"); document.body.appendChild(ov); }
    var what = ctxKind === "property" ? "имот" : "клиент";
    ov.innerHTML = '<div class="nds-card"><h3>' + (mode === "folder" ? "Анализ на папката" : "Сканиране на " + what) + "</h3>" +
      (prep.preview ? '<div class="nds-doc" style="background-image:url(' + prep.preview + ')"><div class="nds-bar"></div></div>'
        : '<div class="nds-doc pdf"><div>' + (mode === "folder" ? I.folder : I.file) + U.esc(name || "Документ") + '</div><div class="nds-bar"></div></div>') +
      '<div class="nds-st" aria-live="polite">Разпознаване на текста…</div><button type="button" class="nds-x">Отказ</button></div>';
    ov.hidden = false;
    var steps = mode === "folder" ? ["Четене на описа…", "Цена от името на папката…", "Град, квартал, площ, етаж…", "AI описание без точен адрес…", "Попълване на картата…"]
      : ["Разпознаване на текста…", "Откриване на имена и телефони…", "Извличане на данните…", "Попълване на картата…"], i = 0;
    clearInterval(stT); stT = setInterval(function () { i = Math.min(i + 1, steps.length - 1); var s = ov.querySelector(".nds-st"); if (s) s.firstChild.nodeValue = steps[i]; }, 1900);
    var bar = ov.querySelector(".nds-bar"); bar.addEventListener("animationiteration", function () { bar.classList.toggle("down"); });
    return new Promise(function (ok) { ov.querySelector(".nds-x").onclick = function () { ok("cancel"); }; });
  }
  function hideOverlay() { clearInterval(stT); if (ov) ov.hidden = true; }

  function scan(file) {
    var cancelled = false;
    prepare(file).then(function (prep) {
      showOverlay(prep, file.name).then(function () { cancelled = true; hideOverlay(); });
      return D.token().then(function (tok) {
        return fetch("/api/scan", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok }, body: JSON.stringify({ kind: ctxKind, mime: prep.mime, data: prep.data, name: file.name }) });
      }).then(function (r) { return r.json().catch(function () { return { ok: false, error: r.status === 413 ? "Файлът е твърде голям – снимайте с по-ниска резолюция." : "Сървърът не отговори (HTTP " + r.status + ") – опитайте отново." }; }); }).then(function (j) {
        if (cancelled) return;
        hideOverlay();
        if (!j.ok) { D.say(j.error || "Сканирането не успя"); return; }
        var f = j.fields || {};
        var found = Object.keys(f).filter(function (k) { return f[k] != null && f[k] !== "" && k !== "summary"; }).length;
        D.say(found ? "Разпознати данни: " + found + " полета" : "Не открих данни – попълнете ръчно");
        handlers.scanned(f, file);
      });
    }).catch(function (e) { hideOverlay(); if (!cancelled) D.say("Грешка при сканиране: " + ((e && e.message) || e)); });
  }


  /* ---------- "Прикачи папка": photos + videos + опис of one property ---------- */
  var PHONE_RE = /(?:\+|00)?(?:359[\s\-\/.]*|0)\(?\d{2,3}\)?(?:[\s\-\/.]*\d){5,7}/g;
  /* 15.12.2026: в описанията се изписват и трите телефона на агенцията; чужд телефон (напр. на собственика) се заменя с тях */
  var AGENCY_PHONE = "0898977370", AGENCY_PHONES = ["0898977370", "0899620262", "0884872266"], AGENCY_LINE = "0898 977 370, 0899 620 262, 0884 872 266";
  function phoneKey(x) { return String(x).replace(/[^\d+]/g, "").replace(/^(?:\+|00)359/, "0"); }
  function publicText(t) {
    var put = false;
    var out = String(t || "").replace(PHONE_RE, function (m) { if (AGENCY_PHONES.indexOf(phoneKey(m)) >= 0) return m; if (put) return "\u0000"; put = true; return AGENCY_LINE; });
    /* втори и следващ чужд телефон се маха заедно с разделителя пред него */
    return out.replace(/(?:\s*[,;\/·|]|\s+(?:или|и))?\s*\u0000/g, "");
  }
  /* the owner's price: the smaller price written in the опис (the folder name holds the official one) */
  /* the neighbourhood named in the опис or the folder name, from the site's own list for that city */
  function hoodIn(t, city) {
    var P = window.NDPlaces; if (!P || !t) return "";
    var c = P.city(city || ""), lists = c && P.PLACES[c] ? [[c, P.PLACES[c]]] : Object.keys(P.PLACES).map(function (k) { return [k, P.PLACES[k]]; });
    var k = P.key(t), best = "";
    lists.forEach(function (L) { L[1].forEach(function (h) { var hk = P.key(h); if (hk.length > 3 && k.indexOf(hk) >= 0 && hk.length > best.length) best = h; }); });
    if (!best) { var m = k.match(/(?:кв\.?|квартал|ж\.?к\.?|жк)\s*([а-яa-z0-9 .\-]{3,30})/); if (m) best = P.hood(c || "Шумен", m[1].trim()); }
    return best;
  }
  function folderNumber(v) {
    if (typeof v === "number") return isFinite(v) && v > 0 ? v : null;
    if (typeof v !== "string") return null;
    var n = v.trim().replace(/\s*(?:€|eur|евро|м²|кв\.?\s*м\.?)$/i, "").trim();
    if (!/^(?:\d+|\d{1,3}(?:[\s.,]\d{3})+)(?:[,.]\d{1,2})?$/.test(n)) return null;
    var value = Number(n.replace(/[\s.,](?=\d{3}(?:\D|$))/g, "").replace(",", "."));
    return isFinite(value) && value > 0 ? value : null;
  }
  function pricesIn(t, folder) {
    var out = [], re = /(\d{1,3}(?:[ \u00a0.,]\d{3})+|\d+)(?:[,.](\d{1,2}))?\s*(k|к|хил\.?)?\s*(€|eur|евро|e|лв\.?|лева|bgn)?(?![\dа-яa-z])/gi, m;
    t = t.replace(PHONE_RE, function (match, pos) { return pos && /\d/.test(t[pos - 1]) ? match : " "; });
    while ((m = re.exec(t))) {
      if (m.index && /\d/.test(t[m.index - 1])) continue;
      var prefix = t.slice(0, m.index), next = t.slice(re.lastIndex).trimStart();
      if (!m[4] && /^(?:кв\.?\s*м|м²|м2|дка|г\.)/i.test(next)) continue;
      if (!folder && !m[3] && !m[4] && !/(?:цена|собственик(?:а|ът)?|продавач(?:а|ът)?)\s*[:–-]?\s*$/i.test(prefix) && t.trim() !== m[0].trim()) continue;
      var v = Number(m[1].replace(/[ \u00a0.,]/g, "") + "." + (m[2] || "0"));
      if (m[3]) v *= 1000;
      if (!m[4] && v >= 1900 && v <= 2099) continue;
      if (/лв|лева|bgn/i.test(m[4])) v = Math.round(v / 1.95583);
      if (v >= (m[4] ? 1 : folder ? 1000 : 3000) && v <= 99999999) out.push(v);
    }
    return out;
  }
  function ownerPriceOf(text, official, aiOwner) {
    var c = pricesIn(text || "").filter(function (v) { return official ? v < official && v >= official * 0.5 : /собственик|продавач/i.test(text); });
    var min = c.length ? Math.min.apply(null, c) : null, ai = Number(aiOwner) || null;
    if (ai && official && ai >= official) ai = null;
    if (ai && min) return Math.min(ai, min);
    return ai || min || null;
  }
  function phonesIn(t) { return (String(t || "").match(PHONE_RE) || []).map(function (x) { return x.replace(/[^\d+]/g, ""); }).filter(function (x, i, a) { return a.indexOf(x) === i && x.replace(/\D/g, "") !== AGENCY_PHONE.slice(1) && x !== AGENCY_PHONE; }); }
  function priceFromName(n) {
    var amounts = pricesIn(String(n || "").replace(/\.[a-z]{2,5}$/i, ""), true);
    return amounts.length ? Math.max.apply(null, amounts) : null;
  }
  function loadScript(src) { return new Promise(function (ok, bad) { var s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = function () { bad(new Error("Не успях да заредя " + src)); }; document.head.appendChild(s); }); }
  function docxText(file) {
    return (window.JSZip ? Promise.resolve() : loadScript("https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js")).then(function () {
      return window.JSZip.loadAsync(file); }).then(function (z) { var x = z.file("word/document.xml"); return x ? x.async("string") : ""; })
      .then(function (xml) { return xml.replace(/<w:tab\/>/g, "\t").replace(/<\/w:p>/g, "\n").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'"); });
  }
  function isImg(f) { return /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name); }
  function isVid(f) { return /^video\//.test(f.type) || /\.(mp4|mov|m4v|webm|3gp)$/i.test(f.name); }
  function isDoc(f) { return /\.(txt|md|rtf|docx?|pdf)$/i.test(f.name) || /^text\//.test(f.type) || f.type === "application/pdf"; }
  /* a .zip of the folder (iPhone: Файлове → задръжте папката → Компресирай) is unpacked here */
  function setRel(f, rel) { try { Object.defineProperty(f, "webkitRelativePath", { value: rel }); } catch (e) {} return f; }
  function expandZips(files) {
    var zips = files.filter(function (f) { return /\.zip$/i.test(f.name) || f.type === "application/zip" || f.type === "application/x-zip-compressed"; });
    if (!zips.length) return Promise.resolve(files);
    var rest = files.filter(function (f) { return zips.indexOf(f) < 0; });
    return (window.JSZip ? Promise.resolve() : loadScript("https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js")).then(function () {
      return Promise.all(zips.map(function (z) {
        return window.JSZip.loadAsync(z).then(function (zip) {
          var base = z.name.replace(/\.zip$/i, ""), ents = [];
          zip.forEach(function (path, e) { if (!e.dir && !/(^|\/)(__MACOSX|\.)/.test(path)) ents.push(e); });
          var tops = ents.map(function (e) { return e.name.split("/")[0]; }), oneTop = ents.length && ents.every(function (e) { return e.name.indexOf("/") > 0; }) && tops.every(function (t) { return t === tops[0]; });
          return Promise.all(ents.map(function (e) {
            return e.async("blob").then(function (b) {
              var nm = e.name.split("/").pop(), ext = (nm.split(".").pop() || "").toLowerCase();
              var mime = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", mp4: "video/mp4", mov: "video/quicktime", m4v: "video/mp4", pdf: "application/pdf", txt: "text/plain", md: "text/plain",
                docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", doc: "application/msword", rtf: "application/rtf" }[ext] || "";
              return setRel(new File([b], nm, { type: mime }), oneTop ? e.name : base + "/" + e.name);
            });
          }));
        });
      }));
    }).then(function (lists) { return rest.concat.apply(rest, lists); });
  }
  function docText(file) { /* old Word .doc: pull the readable text out of the binary */
    return file.arrayBuffer().then(function (buf) {
      var u16 = new TextDecoder("utf-16le").decode(buf), runs = u16.match(/[\u0020-\u007E\u0400-\u04FF\u00A0-\u00FF\u2010-\u201E\r\n\t]{8,}/g) || [];
      return runs.filter(function (r) { return /[А-Яа-я]{3}/.test(r) || /\d{3}/.test(r); }).join("\n").replace(/\r/g, "\n").slice(0, 30000);
    }).catch(function () { return ""; });
  }
  function folderScan(files) {
    expandZips(files).then(folderScan2).catch(function (e) { folderFail("Не успях да отворя архива: " + ((e && e.message) || e)); });
  }
  /* съобщение към чата („АИ Качване на имот“), иначе към долния ред на страницата */
  function folderFail(msg) { if (handlers && handlers.failed) { try { handlers.failed(msg); } catch (e) {} } else D.say(msg); }
  /* снимка за анализа: само ако браузърът я е прочел и смалил (HEIC в Chrome/Windows не се чете – суровият файл е твърде голям) */
  function sampleOk(x) { return x && x.data && x.mime === "image/jpeg" && x.data.length < 1500000; }
  /* Vercel приема до 4,5 MB на заявка: първо пада PDF-ът (текстът и снимките остават), после снимки отзад напред */
  function fitBody(body) {
    var lim = 4000000, len = function () { return JSON.stringify(body).length; };
    if (len() > lim && body.data) { delete body.data; delete body.mime; delete body.name; }
    while (len() > lim && body.images.length) body.images.pop();
    if (len() > lim) body.text = String(body.text || "").slice(0, 20000);
    return body;
  }
  function folderScan2(files) {
    files = files.filter(function (f) { return !/(^|\/)\./.test(f.webkitRelativePath || f.name); });
    files.sort(function (a, b) { return (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name, "bg", { numeric: true }); });
    var rel = (files[0] && files[0].webkitRelativePath) || "", folder = rel.indexOf("/") > 0 ? rel.split("/")[0] : "";
    var allImgs = files.filter(isImg), imgs = allImgs.slice(0, 100), allVids = files.filter(isVid), vids = allVids.slice(0, 10), docs = files.filter(function (f) { return !isImg(f) && !isVid(f) && isDoc(f); });
    if (!imgs.length && !docs.length) { folderFail("В папката няма снимки или опис."); return; }
    var price = priceFromName(folder) || (docs[0] && priceFromName(docs[0].name)) || null;
    var cancelled = false, pdf = null;
    var texts = docs.map(function (f) {
      if (/\.docx$/i.test(f.name)) return docxText(f).catch(function () { return ""; });
      if (/\.pdf$/i.test(f.name) || f.type === "application/pdf") { if (!pdf && f.size <= 3 * 1024 * 1024) pdf = f; return Promise.resolve(""); }
      if (/\.doc$/i.test(f.name)) return docText(f);
      return f.text().then(function (t) { return /\.rtf$/i.test(f.name) ? t.replace(/\\par[d]?/g, "\n").replace(/\{\*?\\[^{}]+}|[{}]|\\[a-z]+-?\d* ?/gi, "") : t; }).catch(function () { return ""; });
    });
    var opisImgs = imgs.filter(function (f) { return /опис|opis|описание|notes?|бележк/i.test(f.name); });
    /* до 8 кандидата → първите 3–4, които браузърът е успял да смали (JPG/PNG/WEBP и HEIC в Safari) */
    var samples = opisImgs.concat(imgs.filter(function (f) { return opisImgs.indexOf(f) < 0; })).slice(0, 8).map(function (f) { return prepare(f, 1200).catch(function () { return null; }); });
    Promise.all([Promise.all(texts), Promise.all(samples), pdf ? prepare(pdf) : null]).then(function (r) {
      var text = r[0].filter(Boolean).join("\n\n").trim().slice(0, 30000), pics = r[1].filter(sampleOk).slice(0, docs.length ? 3 : 4), pdfPrep = r[2];
      showOverlay(pics[0] || { preview: null }, folder || (docs[0] && docs[0].name) || "Папка на имот", "folder").then(function () { cancelled = true; hideOverlay(); });
      if (handlers && handlers.started) { try { handlers.started(); } catch (e) {} }
      var body = { kind: "folder", folder: folder, text: text, images: pics.map(function (x) { return { mime: x.mime, data: x.data }; }) };
      if (pdfPrep) { body.mime = pdfPrep.mime; body.data = pdfPrep.data; body.name = pdf.name; }
      fitBody(body);
      if (!body.text && !body.data && !body.images.length) body.text = "(в папката има само снимки, които браузърът не може да прочете – попълнете от снимките)";
      return D.token().then(function (tok) {
        return fetch("/api/scan", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok }, body: JSON.stringify(body) });
      }).then(function (x) {
        /* отговор, който не е JSON (413 – твърде голямо, 504 – изтекло време…), не спира качването: картата се отваря за ръчно попълване */
        return x.text().then(function (t) { try { return JSON.parse(t); } catch (e) { return { ok: false, error: x.status === 413 ? "Файловете са твърде големи за анализа" : x.status === 504 ? "Анализът се забави твърде много" : "Анализът не успя (HTTP " + x.status + ")" }; } });
      }, function (e) { return { ok: false, error: "Няма връзка за анализа (" + ((e && e.message) || e) + ")" }; }).then(function (j) {
        if (cancelled) return;
        hideOverlay();
        var ok = j && j.ok === true && j.fields && typeof j.fields === "object" && !Array.isArray(j.fields);
        var f = ok ? j.fields : {}, warnings = [];
        ["title", "deal", "type", "city", "hood", "address", "ownerName", "client", "publicDesc"].forEach(function (k) {
          f[k] = typeof f[k] === "string" ? f[k].trim() : "";
        });
        if (!ok) warnings.push("Анализът не успя. Прегледайте файловете и попълнете ръчно.");
        ["price", "officialPrice", "ownerPrice", "area", "rooms", "beds", "baths", "year", "terraces"].forEach(function (k) { f[k] = folderNumber(f[k]); });
        price = price || f.officialPrice || f.price;
        var phones = phonesIn(text).concat([].concat(f.ownerPhones || f.ownerPhone || []).map(String)).filter(function (x, i, a) { return x && a.indexOf(x) === i; });
        var out = {
          title: f.title, deal: f.deal, type: f.type, area: f.area, rooms: f.rooms, beds: f.beds, baths: f.baths, floor: f.floor, year: f.year, build: f.build,
          region: f.region, city: f.city, hood: f.hood || hoodIn(text + " " + (folder || ""), f.city), address: f.address, client: f.ownerName || f.client,
          expo: f.expo, heat: f.heat, parking: f.parking, elevator: f.elevator, terraces: f.terraces, act: f.act, features: f.features, cond: f.cond,
          price: price, ownerPrice: ownerPriceOf(text, price, f.ownerPrice),
          desc: publicText(f.publicDesc || ""), privDesc: text || f.privateDesc || "", ownerPhone: phones.join(", "),
          summary: null
        };
        var missing = [];
        if (!String(out.title || "").trim()) missing.push("заглавие");
        if (!out.price) missing.push("цена");
        if (!String(out.city || "").trim()) missing.push("град");
        if (missing.length) warnings.push("Попълнете преди запис: " + missing.join(", ") + ".");
        if ([out.client, out.address].some(function (v) { return v && out.desc.toLowerCase().includes(String(v).trim().toLowerCase()); }) ||
            (out.ownerPrice && pricesIn(out.desc).includes(out.ownerPrice))) {
          out.desc = "";
          warnings.push("Публичното описание съдържаше лични данни или цена към собственика. Въведете ново описание.");
        }
        D.say("Папка: " + imgs.length + " снимки" + (vids.length ? ", " + vids.length + " видеа" : "") + (text || pdf ? ", опис прочетен" : "") +
          (allImgs.length > 100 ? " · взети първите 100 снимки" : "") + (allVids.length > 10 ? " · взети първите 10 видеа" : ""));
        handlers.scanned(out, null, { pics: imgs, videos: vids, docs: docs, folder: folder, warning: warnings.join(" ") });
      });
    }).catch(function (e) { hideOverlay(); if (!cancelled) folderFail("Грешка при папката: " + ((e && e.message) || e)); });
  }

  /* Всяка нова снимка на имот: 1) агентът търси чужди логота/стикери/надписи и ги премахва (Gemini; при неуспех – изрязва ръба
     или замазва мястото), 2) нашето лого – бледо, в средата на снимката, 3) до 2000 px. Работи на опашка по 3 снимки. */
  var logoP = null;
  function logo() {
    if (!logoP) logoP = loadImg("/mobile/crm/assets/logo-v2.png").catch(function () {
      logoP = null;
      throw new Error("Логото на агенцията не се зареди. Опитайте отново.");
    });
    return logoP;
  }
  function loadImg(src) { return new Promise(function (ok, bad) { var im = new Image(); im.onload = function () { ok(im); }; im.onerror = bad; im.src = src; }); }
  function scanApi(body) { return D.token().then(function (tok) { return fetch("/api/scan", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok }, body: JSON.stringify(body) }); }).then(function (r) { return r.json(); }); }
  function small(c, max) { var k = Math.min(1, max / Math.max(c.width, c.height)), s = document.createElement("canvas"); s.width = Math.round(c.width * k); s.height = Math.round(c.height * k); s.getContext("2d").drawImage(c, 0, 0, s.width, s.height); return s.toDataURL("image/jpeg", 0.85).split(",")[1]; }
  function cleanLogos(c) {
    var data = small(c, 1024);
    return scanApi({ kind: "logos", mime: "image/jpeg", data: data }).then(function (r) {
      var boxes = (r && r.boxes) || []; if (!boxes.length) return c;
      var W = c.width, H = c.height;
      var rect = function (b, pad) { var x0 = b.box[1] / 1000 * W, y0 = b.box[0] / 1000 * H, x1 = b.box[3] / 1000 * W, y1 = b.box[2] / 1000 * H, p = pad * Math.max(W, H); return [Math.max(0, x0 - p), Math.max(0, y0 - p), Math.min(W, x1 + p), Math.min(H, y1 + p)]; };
      return scanApi({ kind: "clean", mime: "image/jpeg", data: data, boxes: boxes }).then(function (e) {
        if (!e || !e.ok || !e.data) throw new Error("no clean");
        return loadImg("data:" + (e.mime || "image/png") + ";base64," + e.data).then(function (im) {
          /* само областите на логата се взимат от почистената снимка – останалото остава в пълна резолюция */
          var g = c.getContext("2d");
          boxes.forEach(function (b) {
            var q = rect(b, 0.02), w = q[2] - q[0], h = q[3] - q[1]; if (w < 2 || h < 2) return;
            var m = document.createElement("canvas"); m.width = Math.ceil(w); m.height = Math.ceil(h); var mg = m.getContext("2d");
            mg.drawImage(im, q[0] / W * im.width, q[1] / H * im.height, w / W * im.width, h / H * im.height, 0, 0, m.width, m.height);
            /* меко сливане по ръба */
            mg.globalCompositeOperation = "destination-in"; var f = Math.min(w, h) * 0.18;
            var gx = mg.createLinearGradient(0, 0, m.width, 0); gx.addColorStop(0, "rgba(0,0,0,0)"); gx.addColorStop(f / m.width, "#000"); gx.addColorStop(1 - f / m.width, "#000"); gx.addColorStop(1, "rgba(0,0,0,0)");
            mg.fillStyle = gx; mg.fillRect(0, 0, m.width, m.height);
            var gy = mg.createLinearGradient(0, 0, 0, m.height); gy.addColorStop(0, "rgba(0,0,0,0)"); gy.addColorStop(f / m.height, "#000"); gy.addColorStop(1 - f / m.height, "#000"); gy.addColorStop(1, "rgba(0,0,0,0)");
            mg.fillStyle = gy; mg.fillRect(0, 0, m.width, m.height);
            g.drawImage(m, q[0], q[1]);
          });
          return c;
        });
      }).catch(function () {
        /* резервно: лого до ръба → изрязваме ивицата; иначе – замазване на мястото */
        var cut = [0, 0, W, H];
        boxes.forEach(function (b) {
          var q = rect(b, 0.01), opts = [[q[2] / W, "l"], [(W - q[0]) / W, "r"], [q[3] / H, "t"], [(H - q[1]) / H, "b"]].sort(function (x, y) { return x[0] - y[0]; })[0];
          if (opts[0] <= 0.22) { if (opts[1] === "l") cut[0] = Math.max(cut[0], q[2]); if (opts[1] === "r") cut[2] = Math.min(cut[2], q[0]); if (opts[1] === "t") cut[1] = Math.max(cut[1], q[3]); if (opts[1] === "b") cut[3] = Math.min(cut[3], q[1]); }
          else { var g = c.getContext("2d"), w = q[2] - q[0], h = q[3] - q[1]; g.save(); g.beginPath(); g.rect(q[0], q[1], w, h); g.clip(); g.filter = "blur(" + Math.round(Math.max(w, h) / 3) + "px)"; g.drawImage(c, q[0] - w / 2, q[1] - h / 2, w * 2, h * 2, q[0] - w / 2, q[1] - h / 2, w * 2, h * 2); g.restore(); }
        });
        if (cut[0] === 0 && cut[1] === 0 && cut[2] === W && cut[3] === H) return c;
        var n = document.createElement("canvas"); n.width = Math.round(cut[2] - cut[0]); n.height = Math.round(cut[3] - cut[1]); n.getContext("2d").drawImage(c, cut[0], cut[1], n.width, n.height, 0, 0, n.width, n.height); return n;
      });
    }).catch(function () { return c; });
  }
  var Q = [], running = 0;
  function queue(job) {
    return new Promise(function (ok, bad) {
      Q.push(function () {
        running++;
        Promise.resolve().then(job).then(ok, bad).then(function () { running--; if (Q.length) Q.shift()(); });
      });
      if (running < 3) Q.shift()();
    });
  }
  /* 15.12.2026: гледката навън през прозорците се замъглява (за имоти, които не са ексклузивни).
     Областите идват от /api/scan (kind: windows); самото замъгляване е тук, върху снимката в пълен размер. */
  function blurAreas(c, areas) {
    var W = c.width, H = c.height, done = 0;
    var s1 = document.createElement("canvas"), k = Math.max(W, H) / 56; s1.width = Math.max(2, Math.round(W / k)); s1.height = Math.max(2, Math.round(H / k));
    var g1 = s1.getContext("2d"); g1.imageSmoothingEnabled = true; g1.imageSmoothingQuality = "high"; g1.drawImage(c, 0, 0, s1.width, s1.height);
    var s2 = document.createElement("canvas"); s2.width = s1.width * 4; s2.height = s1.height * 4;
    var g2 = s2.getContext("2d"); g2.imageSmoothingEnabled = true; g2.imageSmoothingQuality = "high"; g2.drawImage(s1, 0, 0, s2.width, s2.height);
    var b = document.createElement("canvas"); b.width = W; b.height = H;
    var bg = b.getContext("2d"); bg.imageSmoothingEnabled = true; bg.imageSmoothingQuality = "high"; bg.drawImage(s2, 0, 0, W, H);
    var m = document.createElement("canvas"); m.width = W; m.height = H;
    var mg = m.getContext("2d"), f = Math.max(W, H) * 0.006; mg.fillStyle = "#000"; mg.shadowColor = "#000"; mg.shadowBlur = f;
    areas.forEach(function (a) {
      var pts = a.poly && a.poly.length >= 3 ? a.poly : (a.box && a.box.length === 4 ? [[a.box[0], a.box[1]], [a.box[0], a.box[3]], [a.box[2], a.box[3]], [a.box[2], a.box[1]]] : null);
      if (!pts) return;
      mg.beginPath(); pts.forEach(function (p, i) { var x = p[1] / 1000 * W, y = p[0] / 1000 * H; if (i) mg.lineTo(x, y); else mg.moveTo(x, y); }); mg.closePath(); mg.fill(); done++;
    });
    if (!done) return 0;
    bg.globalCompositeOperation = "destination-in"; bg.drawImage(m, 0, 0);
    c.getContext("2d").drawImage(b, 0, 0);
    return done;
  }
  function blurWindows(c) {
    return scanApi({ kind: "windows", mime: "image/jpeg", data: small(c, 1024) }).then(function (r) {
      if (!r || !r.ok || r.checked === false) return { checked: false, n: 0 };
      return { checked: true, n: blurAreas(c, r.areas || []) };
    }).catch(function () { return { checked: false, n: 0 }; });
  }
  /* „според кадъра“: логото отива в по-спокойния от двата долни ъгъла (при равенство – вдясно) */
  function calmCorner(c, lw, lh, m) {
    var W = c.width, H = c.height, y0 = Math.max(0, Math.round(H - lh - m)), g = c.getContext("2d");
    function busy(x0) {
      var w = Math.max(2, Math.round(lw)), h = Math.max(2, Math.round(lh)), d;
      try { d = g.getImageData(Math.round(x0), y0, w, h).data; } catch (e) { return 0; }
      var st = Math.max(1, Math.round(w / 60)), s = 0, n = 0, L = function (i) { return d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; };
      for (var y = 0; y < h - st; y += st) for (var x = 0; x < w - st; x += st) { var i = (y * w + x) * 4, l = L(i); s += Math.abs(l - L(i + st * 4)) + Math.abs(l - L(i + st * w * 4)); n++; }
      return n ? s / n : 0;
    }
    return busy(m) < busy(W - lw - m) * 0.8 ? "left" : "right";
  }
  function watermark(file, opt) {
    opt = opt || {};
    return queue(function () {
      return Promise.all([readAsDataURL(file), logo()]).then(function (r) {
        return loadImg(r[0]).then(function (im) {
          var k = Math.min(1, 2000 / Math.max(im.width, im.height)), c = document.createElement("canvas");
          c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
          return cleanLogos(c).then(function (c) {
            return (opt.windows ? blurWindows(c) : Promise.resolve(null)).then(function (win) {
            var W = c.width, H = c.height, g = c.getContext("2d");
            /* нашето лого – вече не в средата, а долу вдясно или долу вляво, според кадъра (15.12.2026) */
            var lw = Math.min(W * 0.24, H * 0.30 * 1174 / 610), lh = lw * 610 / 1174, u = Math.max(W, H) / 1000, m = Math.max(W, H) * 0.022;
            var side = calmCorner(c, lw, lh, m), x = side === "left" ? m : W - lw - m, y = H - lh - m;
            g.save(); g.globalAlpha = 0.6; g.shadowColor = "rgba(255,255,255,.98)"; g.shadowBlur = 14 * u;
            g.drawImage(r[1], x, y, lw, lh); g.drawImage(r[1], x, y, lw, lh); g.globalAlpha = 0.9; g.shadowBlur = 0; g.drawImage(r[1], x, y, lw, lh); g.restore();
            return new Promise(function (ok, bad) {
              c.toBlob(function (b) {
                if (!b || !b.size) return bad(new Error("Неуспешна обработка на снимката с логото."));
                var out = new File([b], (file.name || "photo").replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
                out.ndLogo = side; out.ndWindows = win;   /* за съобщението под снимката */
                ok(out);
              }, "image/jpeg", 0.88);
            });
            });
          });
        });
      }).catch(function (err) {
        if (err instanceof Error) throw err;
        throw new Error("Снимката не се чете. Изберете JPG, PNG или WebP.");
      });
    });
  }
  window.NDScan = { menu: menu, close: close, watermark: watermark, publicText: publicText, folder: function (files, h) { if (h) { handlers = h; ctxKind = "property"; } folderScan(files); } };
})();
