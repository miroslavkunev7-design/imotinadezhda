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
  if (MODE === 'standalone' && (EMBED || new URLSearchParams(location.search).get('inhost'))) return;
  var ILJ = /\/mobile\/ilj(\.html)?$/.test(location.pathname);
  var PH = /(iphone|ipod|android.*mobile|windows phone|blackberry|opera mini|iemobile|mobile safari)/i.test(navigator.userAgent);
  var OK3 = { shumen: 1, varna: 1, burgas: 1 }, CSLUG = { "Шумен": "shumen", "Бургас": "burgas", "Варна": "varna" }, CNAME = { shumen: "Шумен", burgas: "Бургас", varna: "Варна", "novi-pazar": "Шумен" };

  /* страницата на града → началната страница с картата на града; вътре в картата – всичко друго се отваря на цял екран */
  if (ILJ && MODE === "full") {
    if (!EMBED && location.hash === "#/search") { location.replace("/?browse=all"); return; }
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
  var sheet, revision=0;
  addCss(".ndc-sheet .sh-list{min-height:0;overscroll-behavior:contain}.ndc-sheet .sh-in{max-height:86dvh;box-sizing:border-box}dialog.ndc-sheet .pc img{max-width:34%}");
  addCss(
    "dialog.ndc-sheet{width:100%;height:100%;max-width:none;max-height:none;padding:0;border:none;margin:0;font-family:Arial,sans-serif}"+
    "dialog.ndc-sheet::backdrop{background:transparent}body:has(dialog.ndc-sheet[open]){overflow:hidden}"+
    "body>dialog#nd-results.ndc-sheet[open] .sh-in .sh-h{min-height:0;padding:16px 22px;align-items:center;background:linear-gradient(112deg,#530015,#890329)}"+
    "body>dialog#nd-results.ndc-sheet[open] .sh-h h2{max-width:none;font:700 clamp(20px,2vw,27px)/1.16 Arial,sans-serif}"+
    "body>dialog#nd-results.ndc-sheet[open] .sh-h small:empty{display:none}"+
    "body>dialog#nd-results.ndc-sheet[open] .sh-list{overscroll-behavior:contain}"+
    "body>dialog#nd-results.ndc-sheet[open] .sh-in .sh-list .pc{min-height:clamp(170px,23vh,220px)}"+
    "body>dialog#nd-results.ndc-sheet[open] .sh-list .pc .tx b{font-size:clamp(19px,1.8vw,25px)}"+
    "body>dialog#nd-results.ndc-sheet[open] .sh-list .pc .tx em{font-size:clamp(20px,2vw,27px)}"+
    "body>dialog#nd-results.ndc-sheet[open] .sh-list .pc:hover{outline:2px solid #aa7342;outline-offset:-2px}"+
    "body>dialog#nd-results.ndc-sheet[open] .sh-list .empty{background:#fffbf6;padding:32px;text-align:center;min-height:0}"
  );
  function mkSheet() {
    if (sheet) return sheet;
    sheet = document.createElement(!window.HTMLDialogElement ? "div" : "dialog"); sheet.className = "ndc-sheet"; if (!PH) sheet.id = "nd-results"; sheet.hidden = true; sheet.setAttribute("role", "dialog"); sheet.setAttribute("aria-labelledby","nd-results-title"); sheet.setAttribute("aria-modal", "true");
    sheet.innerHTML = '<div class="sh-in"><div class="sh-h"><h2 id="nd-results-title">Резултати<small></small></h2><button class="sh-x" type="button" aria-label="Затвори">×</button></div><div class="sh-list"></div></div>';
    document.body.appendChild(sheet);
    function hide() {
      if (sheet.open) sheet.close();
      sheet.hidden = true; revision++;
    }
    sheet.querySelector(".sh-x").onclick = hide;
    sheet.onclick = function (e) { if (e.target === sheet) hide(); };
    if (sheet.showModal) sheet.oncancel = function(e){ e.preventDefault(); hide(); };
    else addEventListener("keydown", function (e) { if (e.key === "Escape") hide(); });
    return sheet;
  }
  function sheetOpen(title, sub, html) {
    revision++; mkSheet(); sheet.querySelector("h2").firstChild.nodeValue = title; sheet.querySelector("small").textContent = sub || "";
    sheet.querySelector(".sh-list").innerHTML = html; sheet.hidden = false;
    if (sheet.showModal && !sheet.open) sheet.showModal();
    sheet.querySelector(".sh-list").scrollTop = 0;
  }
  function about() {
    sheetOpen("Имоти Надежда", "Недвижими имоти · Шумен · Варна · Бургас",
      '<div class="empty" style="text-align:left">Вашият надежден партньор в недвижимите имоти. Помагаме Ви да купите, продадете или наемете имот – с лично отношение, познаване на местния пазар и внимание към всеки детайл, от първия оглед до финализирането на сделката.<br><br>Телефон: <a href="tel:+359898977370" style="display:inline;padding:0;background:none;color:#6b0a1c">0898 977 370</a><br><a href="/">Разгледай имотите</a></div>');
  }
  /* o = {city, hood, type, price:[min,max]|null, area:[min,max]|null, deal, rooms} */
  function results(o) {
    o = o || {};
    var types = o.types || [];
    var city = o.city || "", hood = o.hood || "", type = o.type || "Всички", pr = o.price || null, ar = o.area || null, deal = o.deal || "", rooms = Number(o.rooms || 0);
    var tx = function (r, u) { return r ? (r[0] ? "от " + fmt(r[0]) + " " : "") + (r[1] !== Infinity ? "до " + fmt(r[1]) + " " : "") + u : ""; };
    sheetOpen((deal === "rent" ? "Под наем" : deal === "sale" ? "За продажба" : "Имоти") + " – " + (city || "всички градове"),
      [hood, types.join(", "), type !== "Всички" ? type : "", o.abovePrice ? "Над 300 000 €" : tx(pr, "€"), o.aboveArea ? "Над 200 м²" : tx(ar, "м²"), rooms ? rooms + "+ стаи" : ""].filter(Boolean).join(" · "), '<div class="empty">Зареждане…</div>');
    var request = revision;
    var P = window.NDPlaces, nc = function (c) { return P && P.city ? P.city(c) : c; };
    (window.__ND_READY || Promise.resolve()).then(function () {
      if (request !== revision) return;
      var box = sheet.querySelector(".sh-list");
      if (window.__ND_LISTINGS_ERROR || !window.__ND_READY) {
        box.innerHTML = '<div class="empty">Не успяхме да заредим обявите.<br><a href="">Презареди страницата</a></div>';
        return;
      }
      var list = (window.__ND_LISTINGS || []).filter(function (p) {
        if (city && nc(p.city) !== nc(city)) return false;
        if (hood && (p.hood !== hood || p.town)) return false;
        if (type !== "Всички" && p.type !== type) return false;
        if (types.length && !types.some(function(t){return t === p.type || (t === "Многостаен" && p.rooms >= 4)})) return false;
        if (deal && p.deal !== deal) return false;
        if ((o.abovePrice && p.price <= 300000) || (o.aboveArea && p.area <= 200)) return false;
        if (pr && (!(p.price > 0) || p.price < pr[0] || p.price > pr[1])) return false;
        if (ar && (!(p.area > 0) || p.area < ar[0] || p.area > ar[1])) return false;
        if (rooms && !(p.rooms >= rooms)) return false;
        return true;
      });
      var slug = CSLUG[city] || "shumen", slugOf = function (p) { return CSLUG[nc(p.city)] || slug; };
      {
        sheet.querySelector("h2").firstChild.nodeValue += " (" + list.length + ")";
        if (!list.length) {
          box.innerHTML = '<div class="empty">Няма обяви по тези критерии.<br><a href="#">Промени търсенето</a></div>';
          box.querySelector("a").onclick = function(e){e.preventDefault();sheet.querySelector(".sh-x").click()};
          return;
        }
      }
      box.innerHTML = list.length ? list.map(function (p) {
        return '<a class="pc" href="/mobile/ilj.html#/property/' + encodeURIComponent(p.id) + "/" + slugOf(p) + '"><img src="' + esc(p.img || "/mobile/home-assets/city-" + slugOf(p) + ".webp") + '" alt="" loading="lazy"><span class="tx"><b>' + esc(p.title) + "</b><span>" +
          esc(p.loc || [p.city, p.hood].filter(Boolean).join(", ")) + (p.area ? " · " + p.area + " м²" : "") + (p.rooms ? " · " + p.rooms + " стаи" : "") + "</span><em>" + (!p.price ? "По договаряне" : fmt(p.price) + " €" + (p.deal === "rent" ? " / месец" : "")) + "</em></span></a>";
      }).join("") : '<div class="empty">Няма публикувани имоти по тези критерии.<br>Опитайте с по-широко търсене или вижте целия град.<br><a href="/#/city/' + slug + '">Виж ' + esc(CNAME[slug] || "града") + "</a></div>";
    });
  }
  window.NDResults = { open: results, about: about };
  if (MODE === "results") return;
  var FAV = /\/mobile\/favorites(\.html)?$/.test(location.pathname), NCS = /\/mobile\/nc-shumen(\.html)?$/.test(location.pathname), NCL = /\/mobile\/nc(\.html)?$/.test(location.pathname);
  if (!ILJ && !FAV && !NCS && !NCL && MODE !== 'public' && MODE !== 'standalone') return;

  // Match the exact plate geometry in nd-home-visual.css. Embedded city views
  // own their React controls and keep their original city-specific handlers.
  // The home document always scrolls vertically. Nested CRM panels and city
  // overlays scroll internally. Account for the native gutter on non-overlay OSes.
  var measuredGutter, gutterDpr;
  function homeWidth(width) {
    if (!document.body) return width;
    if (measuredGutter == null || gutterDpr !== window.devicePixelRatio) {
      var host = document.createElement('div');
      host.style.cssText='position:fixed;inset:0 auto auto 0;visibility:hidden;pointer-events:none;contain:strict;width:80px;height:80px';
      var ruler = document.createElement('div');
      ruler.style.cssText='width:80px;height:80px;overflow:scroll;scrollbar-width:auto';
      (host.attachShadow ? host.attachShadow({mode:'closed'}) : host).appendChild(ruler);
      document.body.appendChild(host);
      measuredGutter = ruler.offsetWidth - ruler.clientWidth;
      gutterDpr = window.devicePixelRatio;
      host.remove();
    }
    return Math.min(width, innerWidth - measuredGutter);
  }
  function sizeHeader() {
    var de = document.documentElement;
    var scale = PH ? 1 : matchMedia('(min-width:1001px)').matches ?
      (matchMedia('(min-aspect-ratio:19/10)').matches ? .34 : .43) :
      matchMedia('(max-width:640px)').matches ? 1 : .80;
    var width=vw(), height=PH ? width*219/865 : homeWidth(width)*.252315*scale;
    de.style.setProperty('--nd-hs', String(height/(width*218/864)));
    de.style.setProperty('--ndc-hh', height + 'px');
    de.style.setProperty('--ndc-hb', height + 'px');
    de.style.setProperty('--nd-public-head', height + 'px');
    de.classList.toggle('ndh-handset', PH);
    return height;
  }
  /* картата на града (ilj.html?embed=1) пази собствения си вид: лого горе вляво, меню в картата и тънката търсачка (v4).
     Тук само връзките водят целия прозорец, а не картата. */
  if (FAV) document.addEventListener("DOMContentLoaded", function(){
    var browse = document.querySelector(".fav-browse");
    if (browse) {
      browse.href = "/?browse=all";
      browse.onclick = function(e){
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        e.preventDefault(); results({});
      };
    }
  });
  if (EMBED) {
    // The city form has presets plus optional exact price bounds.
    window.NDResults.city = function(city, filters, deal){
      var f = filters || {};
      var prices = {"До 200 000 €":[0,200000], "200 000 – 300 000 €":[200000,300000], "200 000 – 500 000 €":[200000,500000], "Над 300 000 €":[300000,Infinity]};
      var areas = {"До 100 м²":[0,100], "100 – 200 м²":[100,200], "Над 200 м²":[200,Infinity]};
      var price = f.min || f.max ? [Number(f.min || 0), Number(f.max || Infinity)] : prices[f.price];
      if (price && (price[0]<0 || price[1]<price[0])) {
        alert("Проверете минималната и максималната цена."); return false;
      }
      results({city:city,deal:deal,type:f.types && f.types.length ? "" : f.type,types:f.types,price:price,area:areas[f.area],abovePrice:!f.min && !f.max && f.price === "Над 300 000 €",aboveArea:f.area === "Над 200 м²"});
      return true;
    };
  }
  if (EMBED) {
    document.documentElement.classList.add('ndc-city');
    sizeHeader();
    addEventListener('resize', sizeHeader);
    document.addEventListener('DOMContentLoaded', sizeHeader);
    addEventListener('load', sizeHeader);
    if (window.ResizeObserver) new ResizeObserver(sizeHeader).observe(document.documentElement);
    document.addEventListener("click", function (e) {
      var a = e.target && e.target.closest && e.target.closest("a[href]"); if (!a || a.target) return;
      var h = a.getAttribute("href") || ""; if (!h || h.charAt(0) === "#" || /^(mailto|tel|javascript):/i.test(h)) return;
      a.target = "_top";
    }, true);
    return;
  }

  /* ---------- шапка и панел ---------- */
  fonts();
  var HOODS = function (c) { var P = window.NDPlaces; return (P && P.PLACES && P.PLACES[P.city ? P.city(c) : c]) || []; };
  var TYPES = PH ? ["Всички", "Апартамент", "Мезонет", "Ателие / Таван", "Къща", "Етаж от къща", "Вила", "Парцел", "Земеделска земя", "Офис", "Магазин", "Заведение", "Склад", "Гараж", "Хотел"]
                 : ["Всички", "Апартамент", "Къща", "Парцел", "Офис", "Магазин", "Гараж", "Вила", "Етаж от къща"];
  var CW = PH ? 865 : 1672;
  var CHEV = '<svg class="ncv" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var hdr, srch;

  var cssCommon =
    "html.ndc-on #root .home-video-slot{-webkit-mask-image:linear-gradient(#000 74%,transparent)!important;mask-image:linear-gradient(#000 74%,transparent)!important;-webkit-mask-composite:source-over!important;mask-composite:add!important}" +
    "html.ndc-on #root .brand-panel,html.ndc-on #root nav.nav,html.ndc-on #root .detail-search-toggle{display:none!important}" +
    "html.ndc-fav body>header{display:none!important}html.ndc-fav main{padding-top:calc(var(--ndc-hh,80px) + 1.25rem)!important}" +
    /* ново строителство – проектът: остава лентата с търсене в проекта, без старото лого */
    "html.ndc-ncs body{padding-top:var(--ndc-hb,80px)!important}html.ndc-ncs .hdr .logo-plate{display:none!important}" +
    /* ново строителство – списък: без старата златна извивка, логото и „Любими“ от снимката */
    "html.ndc-ncl #stage{margin-top:calc(var(--ndc-hh,80px) * .62)!important}html.ndc-ncl .nctop .swoosh,html.ndc-ncl .nctop .logo-link,html.ndc-ncl .nctop .nc-home{display:none!important}" +
    "html.ndc-on.ndc-hm #root .terrace-hero,html.ndc-on.ndc-hm #root .home-hero{margin-bottom:var(--ndc-hmb)!important}.ndc-cv svg.ncv{display:inline-block;vertical-align:middle}" +
    "html.ndc-on #root .search-bar{visibility:hidden!important;height:var(--ndc-sbh,0px)!important;min-height:0!important;padding:0!important;overflow:hidden!important;border:0!important;box-shadow:none!important}" +
    ".ndc-h,.ndc-s{position:absolute;left:0;width:100%;overflow:visible;z-index:60;pointer-events:none}.ndc-h{top:0}" +
    ".ndc-cv{position:absolute;left:0;top:0;transform-origin:0 0}.ndc-cv *{box-sizing:border-box}" +
    ".ndc-cv a,.ndc-cv button,.ndc-cv label,.ndc-cv input,.ndc-cv select,.ndc-cv .advp{pointer-events:auto}" +
    ".ndc-cv .abs{position:absolute}.ndc-cv button{cursor:pointer;background:none;border:0;font:inherit;color:inherit;margin:0;padding:0}.ndc-cv a{color:inherit;text-decoration:none}";

  var cssPhone =
    /* шапка – изрязана 1:1 от картината на началната страница; надписите са в картината, отгоре са само зоните за натискане */
    ".ndc-ph .hcut{position:absolute;left:0;top:0;width:865px;height:280px;filter:drop-shadow(0 6px 4px rgba(35,10,8,.45))}" +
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
    ".ndc-dk .hdr{left:0;top:0;width:1672px;height:198px;filter:drop-shadow(0 4px 8px rgba(40,0,10,.35))}.ndc-dk .hdr::before{content:\"\";position:absolute;left:0;top:0;width:1672px;height:310px;background:url(/desktop-home-assets/header-desktop2.svg) 0 0/100% 100% no-repeat;z-index:-1;pointer-events:none}" +
    ".ndc-dk .logo{left:150px;top:6px;width:290px;height:124px;display:block}.ndc-dk .logo img{width:100%;height:100%;object-fit:contain}" +
    ".ndc-dk .nav{left:auto;width:auto;right:80px;top:42px;height:72px;display:flex;align-items:center;gap:0;border:0;border-radius:0;background:none;box-shadow:none;padding:0;margin:0}" +
    ".ndc-dk .hdr{overflow:visible;border:0;background:none;box-shadow:none;margin:0;padding:0}" +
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
    if (PH) return '<div class="ndc-cv" style="width:865px;height:260px"><div class="ndh"><div class="ndh-bg"><i class="ndh-w"></i><svg class="ndh-p" viewBox="0 0 865 260" aria-hidden="true"><path fill="#fff" d="M0 0H795.2 L795.2 2.4 L791.6 2.8 L788.1 3.1 L784.5 3.1 L781.0 3.1 L777.4 3.4 L773.9 3.8 L770.3 3.8 L766.8 4.1 L763.2 4.1 L759.7 4.5 L756.1 4.5 L752.6 4.8 L749.0 5.2 L745.5 5.2 L741.9 5.5 L738.4 5.9 L734.8 5.9 L731.3 6.2 L727.8 6.6 L724.2 6.6 L720.6 6.9 L717.1 6.9 L713.5 7.2 L710.0 7.2 L706.4 7.6 L702.9 7.9 L699.3 7.9 L695.8 8.3 L692.2 8.6 L688.7 8.6 L685.1 9.0 L681.6 9.3 L678.0 9.3 L674.5 9.7 L670.9 10.0 L667.4 10.3 L663.9 10.7 L660.3 10.7 L656.8 11.0 L653.2 11.4 L649.6 11.7 L646.1 12.1 L642.5 12.1 L639.0 12.4 L635.4 12.8 L631.9 13.1 L628.4 13.5 L624.8 13.8 L621.2 14.1 L617.7 14.5 L614.1 14.8 L610.6 15.2 L607.0 15.5 L603.5 15.9 L599.9 16.2 L596.4 16.6 L592.9 16.9 L589.3 17.2 L585.8 17.6 L582.2 18.3 L578.6 18.6 L575.1 19.0 L571.5 19.3 L568.0 19.7 L564.4 20.4 L560.9 20.7 L557.4 21.0 L553.8 21.7 L550.2 22.1 L546.7 22.4 L543.1 23.1 L539.6 23.8 L536.0 24.1 L532.5 24.8 L528.9 25.2 L525.4 25.9 L521.9 26.6 L518.3 27.3 L514.8 27.6 L511.2 27.9 L507.6 29.0 L504.1 29.3 L500.5 30.4 L497.0 30.7 L493.4 31.4 L489.9 32.1 L486.3 32.8 L482.8 33.5 L479.2 34.2 L475.7 34.8 L472.1 35.5 L468.6 36.6 L465.0 36.9 L461.5 37.6 L457.9 38.6 L454.4 40.0 L450.8 41.1 L447.3 42.4 L443.8 43.5 L440.2 44.8 L436.6 46.2 L433.1 47.6 L429.5 49.0 L426.0 50.7 L422.4 52.4 L418.9 53.8 L415.3 55.9 L411.8 57.6 L408.2 59.3 L404.7 61.4 L401.1 63.5 L397.6 65.9 L394.0 68.3 L390.5 70.4 L386.9 72.8 L383.4 75.6 L379.8 78.0 L376.3 81.1 L372.8 83.8 L369.2 86.6 L365.6 89.4 L362.1 92.5 L358.5 95.6 L355.0 98.7 L351.4 101.8 L347.9 105.2 L344.3 108.7 L340.8 112.1 L337.2 115.6 L333.7 119.0 L330.1 122.8 L326.6 125.9 L323.1 129.4 L319.5 132.8 L315.9 135.9 L312.4 139.4 L308.8 142.5 L305.3 145.6 L301.8 148.3 L298.2 151.1 L294.6 153.5 L291.1 155.9 L287.6 158.0 L284.0 159.7 L280.4 161.8 L276.9 163.5 L273.3 165.3 L269.8 166.6 L266.2 168.0 L262.7 169.0 L259.1 170.4 L255.6 171.5 L252.0 172.5 L248.5 173.2 L244.9 173.9 L241.4 174.6 L237.8 175.6 L234.3 176.3 L230.8 177.0 L227.2 177.3 L223.6 178.0 L220.1 178.4 L216.5 179.1 L213.0 179.4 L209.4 179.7 L205.9 180.1 L202.3 180.4 L198.8 180.8 L195.2 181.5 L191.7 181.8 L188.1 181.8 L184.6 182.5 L181.0 182.8 L177.5 183.2 L173.9 183.5 L170.4 183.5 L166.8 184.2 L163.3 184.6 L159.8 185.3 L156.2 185.3 L152.7 186.0 L149.1 186.3 L145.5 186.6 L142.0 187.0 L138.4 187.7 L134.9 188.0 L131.3 188.7 L127.8 189.1 L124.2 189.4 L120.7 190.1 L117.1 190.8 L113.6 191.5 L110.0 191.5 L106.5 192.2 L102.9 192.9 L99.4 193.5 L95.8 194.6 L92.3 195.3 L88.8 196.3 L85.2 197.0 L81.6 198.0 L78.1 199.1 L74.5 200.1 L71.0 200.8 L67.5 201.8 L63.9 203.2 L60.3 204.2 L56.8 205.3 L53.2 206.3 L49.7 207.7 L46.1 208.7 L42.6 210.1 L39.0 211.5 L35.5 213.2 L31.9 214.6 L28.4 216.3 L24.8 218.0 L21.3 219.8 L17.8 222.2 L14.2 224.2 L10.6 226.7 L7.1 228.7 L3.5 230.8 L0.0 233.2Z"/></svg><img class="ndh-r" src="/mobile/home-assets/ribbon-crimson.png" alt="" width="799" height="249"></div><a class="ndh-logo" href="/" aria-label="Недвижими Имоти Надежда – начало"><img src="/mobile/crm/assets/logo-v2.png" alt="Недвижими Имоти Надежда" width="265" height="138"></a><nav class="ndh-nav" aria-label="Основна навигация"><a href="#" data-deal="sale" style="left:382px;width:134px">За продажба</a><i style="left:530px"></i><a href="#" data-deal="rent" style="left:554px;width:102px">Под наем</a><i style="left:674px"></i><a href="#" data-about style="left:700px;width:70px">За нас</a><i style="left:786px"></i><a class="me" href="/mobile/crm/crm-nachalo.html" aria-label="Вход за брокери"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="7.5" r="4.3"/><path d="M3 22v-3.1a9 9 0 0 1 18 0V22Z"/></svg></a></nav></div>' +
      '<a class="abs nc-pill" href="/mobile/nc-shumen.html" data-ncnav aria-haspopup="listbox"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 21V8l6-4v17M10 21V11h10v10M2 21h20M7 9v.01M7 13v.01M7 17v.01M14 14v.01M17 14v.01M14 18v.01M17 18v.01" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>Ново строителство' + CHEV + "</a></div>";
    return '<div class="ndc-cv" style="width:1672px;height:198px"><div class="abs hdr"><a class="abs logo" href="/" aria-label="Недвижими Имоти Надежда – начало"><img src="/mobile/crm/assets/logo-v2.png" width="1174" height="610" alt="Недвижими Имоти Надежда"></a>' +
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
      e.preventDefault();
      if (!PH) {
        for (var pair of [["pmin","pmax"],["amin","amax"]]) {
          var bounds = rng(pair[0],pair[1]);
          if (bounds && bounds[0] > bounds[1]) {
            var field = num(pair[1]);
            field.setCustomValidity("Горната граница трябва да е поне колкото долната.");
            field.reportValidity(); field.setCustomValidity(""); return;
          }
        }
      }
      advp.hidden = true; adv.setAttribute("aria-expanded", "false");
      results({ city: sel("city").value, hood: sel("hood").value, type: sel("type").value, price: rng("pmin", "pmax"), area: rng("amin", "amax"), deal: q('select[data-k="deal"]').value, rooms: q('select[data-k="rooms"]').value });
    };
    addEventListener("hashchange", function () { var c = routeCity(); if (c && c !== sel("city").value) { sel("city").value = c; hoods(); show(); } });
  }

  function vw() { return document.documentElement.clientWidth || innerWidth; }
  function layout() {
    var k = vw() / CW;
    if (hdr) {
      var hh = sizeHeader(), hc = hdr.firstChild;
      hc.style.width = PH ? '865px' : '100%';
      hc.style.height = PH ? '219px' : '100%';
      hc.style.transform = PH ? 'scale(' + k + ')' : 'none';
      hdr.style.height = hh + 'px';
    }
    if (srch) {
      var sc = srch.firstChild;
      sc.style.transform = 'scale(' + k + ')';
      srch.style.height = (parseFloat(sc.style.height) * k) + 'px';
    }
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
    if (PH && !document.querySelector('link[href="/mobile/nd-header.css"]')) { var hl = document.createElement("link"); hl.rel = "stylesheet"; hl.href = "/mobile/nd-header.css"; document.head.appendChild(hl); }
    addCss(cssCommon + (PH ? cssPhone : cssDesk));
    document.documentElement.classList.add("ndc-on");
    if (MODE === 'public' || MODE === 'standalone') document.documentElement.classList.add('ndc-info');
    if (FAV) document.documentElement.classList.add("ndc-fav");
    if (NCS) document.documentElement.classList.add("ndc-ncs");
    if (NCL) document.documentElement.classList.add("ndc-ncl");
    var cls = "ndc " + (PH ? "ndc-ph" : "ndc-dk");
    hdr = document.createElement("div"); hdr.className = "ndc-h " + cls; hdr.setAttribute("role", "banner"); hdr.innerHTML = headerHtml(); document.body.insertBefore(hdr, document.body.firstChild);
    /* вътре в прозореца на града връзките от шапката водят целия прозорец */
    if (EMBED) [].forEach.call(hdr.querySelectorAll('a[href]:not([href="#"])'), function (a) { a.target = "_top"; });
    if (ILJ) { srch = document.createElement("form"); srch.className = "ndc-s " + cls; srch.setAttribute("role", "search"); srch.setAttribute("aria-label", "Търсене на имот"); srch.innerHTML = searchHtml(); document.body.appendChild(srch); wireSearch(srch); }
    [hdr].forEach(function (h) {
      if (!h) return;
      [].forEach.call(h.querySelectorAll("[data-deal]"), function (a) {
        var deal = a.getAttribute("data-deal");
        if (!PH) a.href = "/?browse=" + deal;
        a.onclick = function (e) {
          if (!PH && (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)) return;
          e.preventDefault(); results({ deal: deal });
        };
      });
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
