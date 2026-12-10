/* ИМОТИ НАДЕЖДА · 10.12.2026 · Една и съща шапка и един и същ панел с филтри на всички публични страници – точно като на
   началната страница (телефон: картината на началната страница, изрязана 1:1; компютър/таблет: шапката и търсачката на
   desktop-home). Търсенето показва резултатите в същия прозорец като на началната страница на телефона.
   Ползване: <script src="/mobile/nd-chrome.js" defer></script>            – шапка + панел (ilj.html, favorites.html)
             <script src="/mobile/nd-chrome.js" data-mode="results" defer>  – само прозореца с резултати (началната страница)
   Страницата на града вече не е отделна: /mobile/ilj.html#/city/x води към началната страница, където градът се отваря
   като карта (mobile/nd-cityov.js). Вътре в тази карта (ilj.html?embed=1) шапката не се слага. */
(function () {
  "use strict";
  if (window.__ndChrome) return; window.__ndChrome = 1;
  var me = document.currentScript, MODE = me && me.getAttribute("data-mode") || "full";
  var EMBED = /[?&]embed=1/.test(location.search);
  var ILJ = /\/mobile\/ilj(\.html)?$/.test(location.pathname);
  var PH = /(iphone|ipod|android.*mobile|windows phone|blackberry|opera mini|iemobile|mobile safari)/i.test(navigator.userAgent);
  var OK3 = { shumen: 1, varna: 1, burgas: 1 }, CSLUG = { "Шумен": "shumen", "Бургас": "burgas", "Варна": "varna" }, CNAME = { shumen: "Шумен", burgas: "Бургас", varna: "Варна", "novi-pazar": "Шумен" };

  /* страницата на града → началната страница с картата на града; вътре в картата – всичко друго се отваря на цял екран */
  if (ILJ && MODE === "full") {
    var cm = /^#\/city\/([\w-]+)/.exec(location.hash);
    if (!EMBED && (cm || location.hash === "" || location.hash === "#" || location.hash === "#/")) { location.replace("/" + (cm ? "#/city/" + (OK3[cm[1]] ? cm[1] : "shumen") : "")); return; }
    if (!EMBED) addEventListener("hashchange", function () { var m = /^#\/city\/([\w-]+)/.exec(location.hash); if (m) location.href = "/#/city/" + (OK3[m[1]] ? m[1] : "shumen"); });
    if (EMBED) addEventListener("hashchange", function () { if (!/^#\/city\//.test(location.hash)) { try { window.top.location.href = "/mobile/ilj.html" + location.hash; } catch (e) { location.href = "/mobile/ilj.html" + location.hash; } } });
  }

  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var fmt = function (n) { return new Intl.NumberFormat("bg-BG").format(n); };
  function addCss(t) { var s = document.createElement("style"); s.textContent = t; document.head.appendChild(s); }
  function fonts() {
    if (document.querySelector('link[href*="family=Bitter"][href*="600"]')) return;
    var l = document.createElement("link"); l.rel = "stylesheet";
    l.href = "https://fonts.googleapis.com/css2?family=Bitter:wght@500;600;700&family=Roboto+Condensed:wght@400;700&display=swap"; document.head.appendChild(l);
  }

  /* ---------- прозорец с резултати (същият като на началната страница на телефона) ---------- */
  addCss(
    ".ndc-sheet{position:fixed;inset:0;z-index:300;display:flex;flex-direction:column;background:rgba(30,4,10,.55);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);font-family:Georgia,'PT Serif','Times New Roman',serif}" +
    ".ndc-sheet[hidden]{display:none}" +
    ".ndc-sheet .sh-in{margin-top:auto;max-height:86vh;display:flex;flex-direction:column;border-radius:24px 24px 0 0;background:linear-gradient(180deg,#fffaf3,#fbeee0);border-top:2px solid #f2f8ff;box-shadow:0 -10px 30px rgba(30,4,10,.45);padding:14px 14px calc(14px + env(safe-area-inset-bottom,0px));color:#600011;width:100%}" +
    "@media(min-width:769px){.ndc-sheet{align-items:center;justify-content:center}.ndc-sheet .sh-in{margin:auto;max-width:760px;max-height:84vh;border-radius:24px;border:2px solid #f2f8ff}}" +
    ".ndc-sheet .sh-h{display:flex;align-items:center;gap:10px;padding:4px 4px 10px}" +
    ".ndc-sheet .sh-h h2{flex:1;margin:0;font-size:19px;font-weight:700;color:#600011}" +
    ".ndc-sheet .sh-h small{display:block;font:400 13px/1.3 Georgia,serif;color:#7a5a4a;margin-top:2px}" +
    ".ndc-sheet .sh-x{flex:none;width:38px;height:38px;border-radius:50%;border:1.5px solid #6b0a1c;background:#fff;color:#600011;font-size:20px;line-height:1;cursor:pointer}" +
    ".ndc-sheet .sh-list{overflow-y:auto;-webkit-overflow-scrolling:touch;display:grid;gap:12px;padding:2px;grid-auto-rows:max-content;align-content:start}" +
    ".ndc-sheet .pc{display:flex;gap:12px;align-items:stretch;border-radius:18px;background:#fffdf9;border:1.5px solid rgba(107,10,28,.35);box-shadow:0 4px 10px rgba(60,20,10,.15);overflow:hidden;color:#4e0912;text-decoration:none}" +
    ".ndc-sheet .pc img{width:120px;min-height:96px;object-fit:cover;flex:none;background:#f1e2d2}" +
    ".ndc-sheet .pc .tx{padding:10px 10px 10px 0;min-width:0;display:flex;flex-direction:column;justify-content:center}" +
    ".ndc-sheet .pc b{font-size:16px;line-height:1.2}.ndc-sheet .pc span{font:400 13px/1.35 Georgia,serif;color:#6b4a40;margin-top:3px}" +
    ".ndc-sheet .pc em{font-style:normal;font-weight:700;font-size:17px;color:#8d1530;margin-top:5px}" +
    ".ndc-sheet .empty{padding:22px 14px;text-align:center;font-size:15px;line-height:1.45;color:#6b4a40}" +
    ".ndc-sheet .empty a{display:inline-block;margin-top:12px;padding:10px 18px;border-radius:14px;background:#6b0a1c;color:#fff;font-weight:700;text-decoration:none}"
  );
  var sheet;
  function mkSheet() {
    if (sheet) return sheet;
    sheet = document.createElement("div"); sheet.className = "ndc-sheet"; sheet.hidden = true; sheet.setAttribute("role", "dialog"); sheet.setAttribute("aria-modal", "true");
    sheet.innerHTML = '<div class="sh-in"><div class="sh-h"><h2>Резултати<small></small></h2><button class="sh-x" type="button" aria-label="Затвори">×</button></div><div class="sh-list"></div></div>';
    document.body.appendChild(sheet);
    sheet.querySelector(".sh-x").onclick = function () { sheet.hidden = true; };
    sheet.onclick = function (e) { if (e.target === sheet) sheet.hidden = true; };
    addEventListener("keydown", function (e) { if (e.key === "Escape") sheet.hidden = true; });
    return sheet;
  }
  function sheetOpen(title, sub, html) {
    mkSheet(); sheet.querySelector("h2").firstChild.nodeValue = title; sheet.querySelector("small").textContent = sub || "";
    sheet.querySelector(".sh-list").innerHTML = html; sheet.hidden = false;
  }
  function about() {
    sheetOpen("Имоти Надежда", "Недвижими имоти · Шумен · Варна · Бургас",
      '<div class="empty" style="text-align:left">Вашият надежден партньор в недвижимите имоти. Помагаме Ви да купите, продадете или наемете имот – с лично отношение, познаване на местния пазар и внимание към всеки детайл, от първия оглед до финализирането на сделката.<br><br>Телефон: <a href="tel:+359898977370" style="display:inline;padding:0;background:none;color:#6b0a1c">0898 977 370</a><br><a href="/">Разгледай имотите</a></div>');
  }
  /* o = {city, hood, type, price:[min,max]|null, area:[min,max]|null, deal, rooms} */
  function results(o) {
    o = o || {};
    var city = o.city || "", hood = o.hood || "", type = o.type || "Всички", pr = o.price || null, ar = o.area || null, deal = o.deal || "", rooms = Number(o.rooms || 0);
    var tx = function (r, u) { return r ? (r[0] ? "от " + fmt(r[0]) + " " : "") + (r[1] !== Infinity ? "до " + fmt(r[1]) + " " : "") + u : ""; };
    sheetOpen((deal === "rent" ? "Под наем" : deal === "sale" ? "За продажба" : "Имоти") + " – " + (city || "всички градове"),
      [hood, type !== "Всички" ? type : "", tx(pr, "€"), tx(ar, "м²")].filter(Boolean).join(" · "), '<div class="empty">Зареждане…</div>');
    var P = window.NDPlaces, nc = function (c) { return P && P.city ? P.city(c) : c; };
    (window.__ND_READY || Promise.resolve()).then(function () {
      var list = (window.__ND_LISTINGS || []).filter(function (p) {
        if (city && nc(p.city) !== nc(city)) return false;
        if (hood && p.hood && p.hood !== hood) return false;
        if (type !== "Всички" && p.type && p.type !== type) return false;
        if (deal && p.deal !== deal) return false;
        if (pr && (p.price < pr[0] || p.price > pr[1])) return false;
        if (ar && p.area && (p.area < ar[0] || p.area > ar[1])) return false;
        if (rooms && p.rooms && p.rooms < rooms) return false;
        return true;
      });
      var slug = CSLUG[city] || "shumen", slugOf = function (p) { return CSLUG[nc(p.city)] || slug; };
      sheet.querySelector(".sh-list").innerHTML = list.length ? list.map(function (p) {
        return '<a class="pc" href="/mobile/ilj.html#/property/' + encodeURIComponent(p.id) + "/" + slugOf(p) + '"><img src="' + esc(p.img || "/mobile/home-assets/city-" + slugOf(p) + ".webp") + '" alt="" loading="lazy"><span class="tx"><b>' + esc(p.title) + "</b><span>" +
          esc([p.city, p.hood].filter(Boolean).join(", ")) + (p.area ? " · " + p.area + " м²" : "") + (p.rooms ? " · " + p.rooms + " стаи" : "") + "</span><em>" + fmt(p.price) + " €" + (p.deal === "rent" ? " / месец" : "") + "</em></span></a>";
      }).join("") : '<div class="empty">Няма публикувани имоти по тези критерии.<br>Опитайте с по-широко търсене или вижте целия град.<br><a href="/#/city/' + slug + '">Виж ' + esc(CNAME[slug] || "града") + "</a></div>";
    });
  }
  window.NDResults = { open: results, about: about };
  if (MODE === "results") return;
  if (!ILJ && !/\/mobile\/favorites(\.html)?$/.test(location.pathname)) return;

  /* ---------- шапка и панел ---------- */
  fonts();
  var HOODS = function (c) { var P = window.NDPlaces; return (P && P.PLACES && P.PLACES[P.city ? P.city(c) : c]) || []; };
  var TYPES = PH ? ["Всички", "Апартамент", "Мезонет", "Ателие / Таван", "Къща", "Етаж от къща", "Вила", "Парцел", "Земеделска земя", "Офис", "Магазин", "Заведение", "Склад", "Гараж", "Хотел"]
                 : ["Всички", "Апартамент", "Къща", "Парцел", "Офис", "Магазин", "Гараж", "Вила", "Етаж от къща"];
  var CW = PH ? 865 : 1672;
  var CHEV = '<svg class="ncv" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var hdr, srch;

  var cssCommon =
    (EMBED ? "" : "html.ndc-on #root .brand-panel,") + "html.ndc-on #root nav.nav,html.ndc-on #root .detail-search-toggle{display:none!important}" +
    "html.ndc-fav body>header{display:none!important}html.ndc-fav main{padding-top:calc(var(--ndc-hh,80px) + 1.25rem)!important}" +
    "html.ndc-on.ndc-hm #root .terrace-hero,html.ndc-on.ndc-hm #root .home-hero{margin-bottom:var(--ndc-hmb)!important}.ndc-cv svg.ncv{display:inline-block;vertical-align:middle}" +
    "html.ndc-on #root .search-bar{visibility:hidden!important;height:var(--ndc-sbh,0px)!important;min-height:0!important;padding:0!important;overflow:hidden!important;border:0!important;box-shadow:none!important}" +
    ".ndc-h,.ndc-s{position:absolute;left:0;width:100%;overflow:visible;z-index:60;pointer-events:none}.ndc-h{top:0}" +
    ".ndc-cv{position:absolute;left:0;top:0;transform-origin:0 0}.ndc-cv *{box-sizing:border-box}" +
    ".ndc-cv a,.ndc-cv button,.ndc-cv label,.ndc-cv input,.ndc-cv select,.ndc-cv .advp{pointer-events:auto}" +
    ".ndc-cv .abs{position:absolute}.ndc-cv button{cursor:pointer;background:none;border:0;font:inherit;color:inherit;margin:0;padding:0}.ndc-cv a{color:inherit;text-decoration:none}";

  var cssPhone =
    /* шапка – изрязана 1:1 от картината на началната страница; надписите са в картината, отгоре са само зоните за натискане */
    ".ndc-ph .hcut{position:absolute;left:0;top:0;width:865px;height:218px;filter:drop-shadow(0 6px 4px rgba(35,10,8,.45))}" +
    ".ndc-ph .brand{left:28px;top:8px;width:270px;height:150px}" +
    ".ndc-ph .nav{left:376px;top:96px;right:30px;height:44px;display:flex;align-items:center;justify-content:space-between;color:transparent;font:400 21.5px/1 Arial,'Helvetica Neue',sans-serif;white-space:nowrap}" +
    ".ndc-ph .nav a{padding:6px 2px}.ndc-ph .nav i{display:block;width:1.5px;height:30px}.ndc-ph .nav .me{width:56px;height:44px}" +
    ".ndc-ph .nc-pill{right:30px;top:170px;height:58px;padding:0 26px 0 20px;display:flex;align-items:center;gap:12px;border-radius:29px;z-index:5;white-space:nowrap;font:700 25px/1 Bitter,Georgia,serif;color:#5c0a1e;" +
    "background:linear-gradient(180deg,rgba(255,252,246,.86),rgba(253,240,224,.72));border:2px solid #f2f8ff;-webkit-backdrop-filter:blur(10px) saturate(1.3);backdrop-filter:blur(10px) saturate(1.3);box-shadow:0 0 0 1px rgba(255,255,255,.75) inset,0 8px 20px rgba(40,10,14,.32)}" +
    ".ndc-ph .nc-pill svg{width:30px;height:30px;color:#a3213a;flex:none}.ndc-ph .nc-pill .ncv{width:22px;height:22px;margin-left:-4px}" +
    /* панел – лентата от началната страница (кремаво + бордо, ледена извивка), отгоре живите стойности като там */
    ".ndc-ph .scut{position:absolute;left:20px;top:0;width:835px;height:240px;filter:drop-shadow(0 6px 5px rgba(41,12,11,.45))}" +
    ".ndc-ph .sp{left:25px;top:30px;width:817px;height:203px;color:#69021c;font-family:Georgia,'PT Serif','Times New Roman',serif}" +
    ".ndc-ph .fs{position:absolute;display:flex;align-items:center;gap:16px;color:#69021c;font-weight:700}" +
    ".ndc-ph .fs .t{position:static;display:block;min-width:0}" +
    ".ndc-ph .fs .v{position:absolute;left:59px;top:28px;padding:1px 8px 7px 2px;margin:0;background:#fbefe4;font:700 23.5px/1.2 Bitter,Georgia,'PT Serif',serif;color:#5c0a1e;white-space:nowrap;min-width:112px;border-radius:4px;display:flex;align-items:center;gap:7px}" +
    ".ndc-ph .fs .v b{font-weight:700}.ndc-ph .fs .v>b:first-child:after{content:'';display:inline-block;margin-left:8px;vertical-align:middle;border:6px solid transparent;border-top:8px solid currentColor;border-bottom:0}" +
    ".ndc-ph .fs select{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;font-size:16px}" +
    ".ndc-ph .f-city{left:32px;top:22px;width:220px;height:74px}.ndc-ph .f-hood{left:268px;top:22px;width:220px;height:74px}" +
    ".ndc-ph .f-price{left:32px;top:108px;width:220px;height:78px}.ndc-ph .f-area{left:268px;top:108px;width:220px;height:78px}" +
    ".ndc-ph .f-hood .v{left:62px;min-width:106px}" +
    ".ndc-ph .f-price .v{top:19px;min-width:142px;display:block;padding-right:1px}.ndc-ph .f-area .v{left:60px;top:17px;display:block;max-width:none;min-width:112px;padding:1px 0 1px 2px;clip-path:polygon(0 0,100% 0,100% 56%,85% 100%,0 100%)}" +
    ".ndc-ph .f-price .v b,.ndc-ph .f-area .v b{font-size:21px;line-height:1.2}.ndc-ph .fs .rg{display:flex;align-items:baseline;gap:4px}.ndc-ph .fs .rg b:after{display:none!important}" +
    ".ndc-ph .fs input.num{box-sizing:border-box;width:94px;min-width:0;border:0;border-bottom:2px solid rgba(107,10,28,.45);border-radius:0;background:transparent;font:inherit;font-size:21px;color:inherit;padding:0;margin:0;outline:0}" +
    ".ndc-ph .f-area input.num{width:42px}" +
    ".ndc-ph .f-type{left:540px;top:22px;width:262px;height:74px;color:#fff}.ndc-ph .f-type .v{left:58px;background:#550312;color:#fff;min-width:170px}" +
    ".ndc-ph .adv{left:488px;top:120px;width:130px;height:60px;color:transparent}" +
    ".ndc-ph .go{left:632px;top:113px;width:160px;height:62px;border-radius:16px;color:transparent}" +
    ".ndc-ph .advp{left:470px;top:196px;width:330px;padding:16px 18px;border-radius:18px;background:linear-gradient(180deg,#fffaf3,#fdf0e3);border:2px solid #6b0a1c;box-shadow:0 10px 24px rgba(40,10,5,.4);z-index:6;color:#69021c;font-family:Georgia,serif}" +
    ".ndc-ph .advp[hidden]{display:none}.ndc-ph .advp label{display:block;font-size:17px;font-weight:700;margin:8px 0 5px}" +
    ".ndc-ph .advp select{width:100%;height:46px;border-radius:12px;border:1.5px solid #6b0a1c;background:#fff;padding:0 12px;font-size:19px;color:#4e0912}";

  var cssDesk =
    ".ndc-dk{--serif:'Bitter',Georgia,serif;--gold-l:#ffe17a}" +
    ".ndc-dk .hdr{left:0;top:0;width:1672px;height:198px;background:url(/desktop-home-assets/header-desktop.svg) 0 0/100% 100% no-repeat;filter:drop-shadow(0 4px 8px rgba(40,0,10,.35))}" +
    ".ndc-dk .logo{left:150px;top:6px;width:290px;height:124px;display:block}.ndc-dk .logo img{width:100%;height:100%;object-fit:contain}" +
    ".ndc-dk .nav{right:80px;top:42px;height:72px;display:flex;align-items:center;gap:0}" +
    ".ndc-dk .nav a,.ndc-dk .nav button{font:600 27px/1 var(--serif);color:#fff3e2;padding:12px 24px;white-space:nowrap;text-shadow:0 1px 2px rgba(0,0,0,.35);transition:color .25s,text-shadow .25s}" +
    ".ndc-dk .nav a:hover,.ndc-dk .nav button:hover{color:var(--gold-l);text-shadow:0 0 14px rgba(255,214,120,.8)}" +
    ".ndc-dk .nav i{width:3px;height:46px;border-radius:2px;background:linear-gradient(#ffe17a,#d69a1e)}" +
    ".ndc-dk .nav .acc{padding:8px 0 8px 24px;color:#f2c14e}.ndc-dk .nav .acc svg{width:54px;height:54px;display:block}" +
    ".ndc-dk .nav .ncv{width:22px;height:22px;margin-left:6px;vertical-align:-3px}" +
    ".ndc-dk .search{left:282px;top:0;width:1104px;height:170px;background:url(/desktop-home-assets/search-desktop-ice.svg) 0 0/100% 100% no-repeat;filter:drop-shadow(0 8px 16px rgba(30,0,8,.45))}" +
    ".ndc-dk .f{position:absolute;display:flex;align-items:center;gap:22px;cursor:pointer}" +
    ".ndc-dk .f svg.i{width:44px;height:44px;color:#6b0a1c;flex:none}.ndc-dk .f .t{display:flex;flex-direction:column;gap:4px}" +
    ".ndc-dk .f small{font:600 17px/1 var(--serif);color:#6a001b}.ndc-dk .f b{font:700 26px/1.1 var(--serif);color:#6a001b;white-space:nowrap}" +
    ".ndc-dk .f b:after{content:'';display:inline-block;margin-left:10px;border:7px solid transparent;border-top:9px solid currentColor;border-bottom:0;vertical-align:middle}" +
    ".ndc-dk .f em{font:700 20px/1.1 var(--serif);font-style:normal;color:#6a001b}.ndc-dk .f select{position:absolute;inset:0;opacity:0;cursor:pointer;font-size:16px}" +
    ".ndc-dk .f:hover b{color:#9c0f2c}.ndc-dk .dark small,.ndc-dk .dark b,.ndc-dk .dark em{color:#fff4e3}.ndc-dk .dark svg.i{color:#f2f8ff}" +
    ".ndc-dk .f.fnum{cursor:default}.ndc-dk .f .rg{display:flex;align-items:center;gap:8px}.ndc-dk .f .rg:after{display:none}.ndc-dk .f .rg span{flex:none}" +
    ".ndc-dk .f input.num{box-sizing:border-box;width:138px;min-width:0;height:1.1em;line-height:1;border:0;border-bottom:2px solid rgba(107,10,28,.45);border-radius:0;background:transparent;font:inherit;color:inherit;padding:0 2px;margin:0;outline:0;-webkit-appearance:none;appearance:none}" +
    ".ndc-dk .f input.num:focus{border-bottom-color:#9c0f2c}.ndc-dk .f.fnum.ar input.num{width:104px}" +
    ".ndc-dk .vl{position:absolute;width:2px;height:58px;background:linear-gradient(transparent,rgba(107,10,28,.3),transparent)}" +
    ".ndc-dk .hl{position:absolute;height:2px;background:linear-gradient(90deg,transparent,rgba(107,10,28,.22) 20%,rgba(107,10,28,.22) 80%,transparent)}" +
    ".ndc-dk .hl.g{background:linear-gradient(90deg,transparent,rgba(242,248,255,.55) 20%,rgba(242,248,255,.55) 80%,transparent)}" +
    ".ndc-dk .filt{position:absolute;left:692px;top:96px;display:flex;align-items:center;gap:16px;font:600 26px/1 var(--serif);color:#fff4e3}" +
    ".ndc-dk .filt svg{width:48px;height:48px;color:#f2f8ff;--fill:#7a0020}" +
    ".ndc-dk .go{position:absolute;left:882px;top:91px;width:184px;height:58px;border-radius:30px;display:flex;align-items:center;justify-content:center;gap:12px;font:700 30px/1 var(--serif);color:#6a001b;" +
    "background:linear-gradient(180deg,#ffffff 0%,#f2f8ff 50%,#dce7f2 100%);box-shadow:0 0 0 2px #f2f8ff,0 4px 10px rgba(30,0,8,.35),inset 0 2px 2px rgba(255,255,255,.8);transition:transform .2s,box-shadow .25s}" +
    ".ndc-dk .go:hover{transform:translateY(-2px)}.ndc-dk .go svg{width:36px;height:36px}" +
    ".ndc-dk .advp{left:600px;top:180px;width:420px;padding:20px 22px;border-radius:20px;background:linear-gradient(180deg,#fffaf3,#fdf0e3);border:2px solid #6b0a1c;box-shadow:0 10px 24px rgba(40,10,5,.4);z-index:6;color:#69021c;font-family:var(--serif)}" +
    ".ndc-dk .advp[hidden]{display:none}.ndc-dk .advp label{display:block;font-size:20px;font-weight:700;margin:8px 0 6px}" +
    ".ndc-dk .advp select{width:100%;height:52px;border-radius:12px;border:1.5px solid #6b0a1c;background:#fff;padding:0 12px;font-size:20px;color:#4e0912}";

  var SYM = '<svg width="0" height="0" style="position:absolute" aria-hidden="true">' +
    '<symbol id="ndc-pin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><path d="M12 22S4 14.6 4 10a8 8 0 1 1 16 0c0 4.6-8 12-8 12Z"/><circle cx="12" cy="10" r="2.6"/></symbol>' +
    '<symbol id="ndc-house" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><path d="M2.5 11.25 12 3l9.5 8.25"/><path d="M5.5 9.3V21h13V9.3M10 21v-7h4v7"/></symbol>' +
    '<symbol id="ndc-tag" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9-9-9Z"/><circle cx="8" cy="8" r="1.7"/></symbol>' +
    '<symbol id="ndc-area" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><path d="M4 8V3h5M20 16v5h-5M4 16v5h5M20 8V3h-5"/><rect x="7" y="7" width="10" height="10" rx="1"/><text x="12" y="14.2" font-size="5.6" text-anchor="middle" stroke="none" fill="currentColor">m²</text></symbol>' +
    '<symbol id="ndc-brief" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><rect x="2.5" y="7" width="19" height="14" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M2.5 12h19M10 12v2h4v-2"/></symbol>' +
    '<symbol id="ndc-sliders" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6"><path d="M3 6h18M3 12h18M3 18h18"/><circle cx="8" cy="6" r="2" fill="var(--fill,#7a0020)"/><circle cx="15" cy="12" r="2" fill="var(--fill,#7a0020)"/><circle cx="10" cy="18" r="2" fill="var(--fill,#7a0020)"/></symbol>' +
    '<symbol id="ndc-search" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 6 6"/></symbol>' +
    '<symbol id="ndc-user" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><circle cx="12" cy="7.5" r="4.3"/><path d="M3 22v-3.1a9 9 0 0 1 18 0V22Z"/></symbol></svg>';

  var ADVP = '<div class="abs advp" hidden><label>Сделка<select data-k="deal"><option value="">Продажба и наем</option><option value="sale">Продажба</option><option value="rent">Под наем</option></select></label>' +
    '<label>Стаи<select data-k="rooms"><option value="">Без значение</option><option value="1">1+</option><option value="2">2+</option><option value="3">3+</option><option value="4">4+</option></select></label></div>';

  function headerHtml() {
    if (PH) return '<div class="ndc-cv" style="width:865px;height:236px"><img class="hcut" src="/mobile/home-assets/header-cut.webp" alt="" width="865" height="218">' +
      '<a class="abs brand" href="/" aria-label="Имоти Надежда – начало"></a>' +
      '<nav class="abs nav" aria-label="Основна навигация"><a href="#" data-deal="sale">За продажба</a><i></i><a href="#" data-deal="rent">Под наем</a><i></i><a href="#" data-about>За нас</a><i></i><a class="me" href="/mobile/crm/crm-nachalo.html" aria-label="Вход за брокери"></a></nav>' +
      '<a class="abs nc-pill" href="/mobile/nc-shumen.html" data-ncnav aria-haspopup="listbox"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 21V8l6-4v17M10 21V11h10v10M2 21h20M7 9v.01M7 13v.01M7 17v.01M14 14v.01M17 14v.01M14 18v.01M17 18v.01" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>Ново строителство' + CHEV + "</a></div>";
    return '<div class="ndc-cv" style="width:1672px;height:198px"><div class="abs hdr"><a class="abs logo" href="/" aria-label="Недвижими Имоти Надежда – начало"><img src="/mobile/crm/assets/logo.png" width="560" height="296" alt="Недвижими Имоти Надежда"></a>' +
      '<nav class="abs nav" aria-label="Основна навигация"><a href="#" data-deal="sale">За продажба</a><i></i><a href="#" data-deal="rent">Под наем</a><i></i><button type="button" data-about>За нас</button><i></i>' +
      '<a href="/mobile/nc-shumen.html" data-ncnav aria-haspopup="listbox">Ново строителство' + CHEV + '</a><i></i><a class="acc" href="/mobile/crm/crm-nachalo.html" aria-label="Вход за служители"><svg><use href="#ndc-user"/></svg></a></nav></div></div>';
  }
  function searchHtml() {
    if (PH) return '<div class="ndc-cv" style="width:865px;height:240px"><img class="scut" src="/mobile/home-assets/search-cut.webp" alt="" width="835" height="240"><div class="abs sp">' +
      '<label class="fs f-city"><span class="t"><span class="v"><b data-v="city"></b></span></span><select data-k="city" aria-label="Град"></select></label>' +
      '<label class="fs f-hood"><span class="t"><span class="v"><b data-v="hood"></b></span></span><select data-k="hood" aria-label="Квартал"></select></label>' +
      '<div class="fs f-price"><span class="t"><span class="v"><span class="rg"><b>от</b><input class="num" data-n="pmin" inputmode="numeric" autocomplete="off" aria-label="Цена от, в евро"><b>€</b></span><span class="rg"><b>до</b><input class="num" data-n="pmax" inputmode="numeric" autocomplete="off" aria-label="Цена до, в евро"><b>€</b></span></span></span></div>' +
      '<div class="fs f-area"><span class="t"><span class="v"><span class="rg"><b>от</b><input class="num" data-n="amin" inputmode="numeric" autocomplete="off" aria-label="Площ от, в квадратни метри"><b>м²</b></span><span class="rg"><b>до</b><input class="num" data-n="amax" inputmode="numeric" autocomplete="off" aria-label="Площ до, в квадратни метри"><b>м²</b></span></span></span></div>' +
      '<label class="fs f-type"><span class="t"><span class="v"><b data-v="type"></b></span></span><select data-k="type" aria-label="Вид имот"></select></label>' +
      '<button type="button" class="abs adv" aria-expanded="false">Филтри</button><button type="submit" class="abs go">Търси</button>' + ADVP + "</div></div>";
    return '<div class="ndc-cv" style="width:1672px;height:170px">' + SYM + '<div class="abs search">' +
      '<label class="f" style="left:62px;top:22px"><svg class="i"><use href="#ndc-pin"/></svg><span class="t"><small>Град</small><b data-v="city">Всички</b></span><select data-k="city" aria-label="Град"></select></label>' +
      '<label class="f" style="left:382px;top:22px"><svg class="i"><use href="#ndc-house"/></svg><span class="t"><small>Квартал</small><b data-v="hood">Всички</b></span><select data-k="hood" aria-label="Квартал"></select></label>' +
      '<span class="vl" style="left:332px;top:12px"></span><span class="hl" style="left:38px;top:79px;width:566px"></span><span class="vl" style="left:332px;top:98px"></span>' +
      '<div class="f fnum" style="left:62px;top:90px"><svg class="i"><use href="#ndc-tag"/></svg><span class="t"><small>Цена, €</small><b class="rg"><span>от</span><input class="num" data-n="pmin" inputmode="numeric" autocomplete="off" aria-label="Цена от, в евро"></b><em class="rg"><span>до</span><input class="num" data-n="pmax" inputmode="numeric" autocomplete="off" aria-label="Цена до, в евро"></em></span></div>' +
      '<div class="f fnum ar" style="left:382px;top:90px"><svg class="i"><use href="#ndc-area"/></svg><span class="t"><small>Площ, м²</small><b class="rg"><span>от</span><input class="num" data-n="amin" inputmode="numeric" autocomplete="off" aria-label="Площ от, в квадратни метри"></b><em class="rg"><span>до</span><input class="num" data-n="amax" inputmode="numeric" autocomplete="off" aria-label="Площ до, в квадратни метри"></em></span></div>' +
      '<label class="f dark" style="left:762px;top:22px"><svg class="i"><use href="#ndc-brief"/></svg><span class="t"><small>Вид имот</small><b data-v="type">Всички</b></span><select data-k="type" aria-label="Вид имот"></select></label>' +
      '<span class="hl g" style="left:690px;top:79px;width:380px"></span>' +
      '<button type="button" class="filt adv" aria-expanded="false"><svg><use href="#ndc-sliders"/></svg>Филтри</button><button type="submit" class="go"><svg><use href="#ndc-search"/></svg>Търси</button>' + ADVP + "</div></div>";
  }

  function fill(sel, opts, val) { sel.innerHTML = opts.map(function (o) { var v = Array.isArray(o) ? o[0] : o, t = Array.isArray(o) ? o[1] : o; return '<option value="' + esc(v) + '"' + (v === val ? " selected" : "") + ">" + esc(t) + "</option>"; }).join(""); }
  function routeCity() { var s = /^#\/neighborhood\/([\w-]+)/.exec(location.hash) || /^#\/city\/([\w-]+)/.exec(location.hash) || /^#\/property\/[^/]+\/([\w-]+)/.exec(location.hash); return s ? (CNAME[s[1]] || "") : ""; }

  function wireSearch(f) {
    var q = function (s) { return f.querySelector(s); }, sel = function (k) { return q('select[data-k="' + k + '"]'); }, num = function (k) { return q('input[data-n="' + k + '"]'); };
    function show() { q('[data-v="city"]').textContent = sel("city").value || "Всички"; q('[data-v="hood"]').textContent = sel("hood").value || "Всички"; q('[data-v="type"]').textContent = sel("type").value; }
    function hoods() { var c = sel("city").value; fill(sel("hood"), [["", "Всички"]].concat(c ? HOODS(c) : []), ""); }
    fill(sel("city"), [["", "Всички градове"], "Шумен", "Бургас", "Варна"], routeCity());
    hoods(); fill(sel("type"), TYPES, "Всички"); show();
    sel("city").onchange = function () { hoods(); show(); };
    sel("hood").onchange = show; sel("type").onchange = show;
    ["pmin", "pmax", "amin", "amax"].forEach(function (k) { var el = num(k), ar = k.charAt(0) === "a"; el.addEventListener("input", function () { var d = el.value.replace(/\D/g, ""); el.value = ar ? d.slice(0, 5) : d.slice(0, 9).replace(/\B(?=(\d{3})+(?!\d))/g, " "); }); });
    var rng = function (a, b) { var x = num(a).value.replace(/\D/g, ""), y = num(b).value.replace(/\D/g, ""); return x || y ? [x ? Number(x) : 0, y ? Number(y) : Infinity] : null; };
    var adv = q(".adv"), advp = q(".advp");
    adv.onclick = function () { advp.hidden = !advp.hidden; adv.setAttribute("aria-expanded", String(!advp.hidden)); };
    f.onsubmit = function (e) {
      e.preventDefault(); advp.hidden = true;
      results({ city: sel("city").value, hood: sel("hood").value, type: sel("type").value, price: rng("pmin", "pmax"), area: rng("amin", "amax"), deal: q('select[data-k="deal"]').value, rooms: q('select[data-k="rooms"]').value });
    };
    addEventListener("hashchange", function () { var c = routeCity(); if (c && c !== sel("city").value) { sel("city").value = c; hoods(); show(); } });
  }

  function vw() { return document.documentElement.clientWidth || innerWidth; }
  function layout() {
    var k = vw() / CW;
    [hdr, srch].forEach(function (el) { if (!el) return; var cv = el.firstChild; cv.style.transform = "scale(" + k + ")"; el.style.height = (parseFloat(cv.style.height) * k) + "px"; });
    if (hdr) document.documentElement.style.setProperty("--ndc-hh", hdr.getBoundingClientRect().height + "px");
    if (!srch) return;
    var sb = document.querySelector("#root .search-bar");
    var barH = (PH ? 203 : 170) * k;
    document.documentElement.style.setProperty("--ndc-sbh", barH + "px");
    if (!sb) { srch.style.display = "none"; return; }
    srch.style.display = "";
    var sy = window.scrollY || pageYOffset, r = sb.getBoundingClientRect(), top = r.top + sy - (PH ? 30 * k : 0);
    var hero = (PH || EMBED) && sb.closest(".terrace-hero,.home-hero"), de = document.documentElement;
    if (hero) {
      /* като на началната страница: панелът стъпва върху долния край на снимката, без празно място под него */
      var pH = (PH ? 240 : 170) * k, hb = hero.getBoundingClientRect().bottom + sy;
      var ov = PH ? 0.42 : 0.5; top = hb - pH * ov;
      de.style.setProperty("--ndc-hmb", Math.round(pH * (1 - ov) + 14 * k) + "px");
      de.classList.add("ndc-hm");
    } else de.classList.remove("ndc-hm");
    if (Math.abs(parseFloat(srch.style.top || "0") - top) > .5) srch.style.top = top + "px";
  }
  var raf = 0; function later() { if (!raf) raf = requestAnimationFrame(function () { raf = 0; layout(); }); }

  function init() {
    addCss(cssCommon + (PH ? cssPhone : cssDesk));
    document.documentElement.classList.add("ndc-on");
    if (!ILJ) document.documentElement.classList.add("ndc-fav");
    var cls = "ndc " + (PH ? "ndc-ph" : "ndc-dk");
    if (!EMBED) { hdr = document.createElement("div"); hdr.className = "ndc-h " + cls; hdr.innerHTML = headerHtml(); document.body.insertBefore(hdr, document.body.firstChild); }
    if (ILJ) { srch = document.createElement("form"); srch.className = "ndc-s " + cls; srch.setAttribute("role", "search"); srch.setAttribute("aria-label", "Търсене на имот"); srch.innerHTML = searchHtml(); document.body.appendChild(srch); wireSearch(srch); }
    [hdr].forEach(function (h) {
      if (!h) return;
      [].forEach.call(h.querySelectorAll("[data-deal]"), function (a) { a.onclick = function (e) { e.preventDefault(); results({ deal: a.getAttribute("data-deal") }); }; });
      var ab = h.querySelector("[data-about]"); if (ab) ab.onclick = function (e) { e.preventDefault(); about(); };
    });
    if (hdr && !PH) hdr.firstChild.insertAdjacentHTML("afterbegin", SYM);
    layout();
    addEventListener("resize", later); addEventListener("hashchange", function () { later(); setTimeout(layout, 300); setTimeout(layout, 1200); });
    if (window.MutationObserver) { var root = document.getElementById("root") || document.body; new MutationObserver(later).observe(root, { childList: true, subtree: true }); }
    if (window.ResizeObserver) new ResizeObserver(later).observe(document.body);
    setInterval(layout, 1000);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
