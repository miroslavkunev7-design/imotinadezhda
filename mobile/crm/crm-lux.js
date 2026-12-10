/* Имоти Надежда CRM · crm-lux.js
   Обща логика за картите и страничния панел по одобрената референция (1536×1024):
   · NDLux.fit(win)   – избира подредба според устройството (компютър / таблет / телефон) и задава мащаба --u0;
   · NDLux.mount(win) – слага хедъра от референцията (залез, бял панел с логото, златна дъга, иконите) в картата
                        и връзва иконите към истинските бутони на страницата (известия, търсене, настройки, профил);
   · страничният панел получава иконите и вида от референцията (виж rail.src.css).
   Стиловете са в crm-lux.css (генерира се от tools/lux/*.src.css). */
(function () {
  "use strict";
  if (window.NDLux) return;
  var root = document.documentElement, IC = "assets/lux/ic/";

  function mode() { var w = root.clientWidth, h = window.innerHeight; return (w >= 1024 && w / h >= 1.2) ? "desk" : (w < 700 ? "ph" : "st"); }
  function unit(m) { var w = root.clientWidth, h = window.innerHeight; return m === "desk" ? Math.min(w / 1536, h / 1024) : m === "ph" ? w / 430 : w / 820; }
  /* мащабът на страничния панел: 151 px при 1536×1024, както е в референцията */
  function railWidth() { return Math.round(151 * unit("desk")); }

  var CURVE = "M582 -3 C541 10 500 38 470 67 C444 93 432 128 402 153 C370 179 334 195 280 197 C226 199 186 187 140 173 C96 160 46 158 -4 171";
  function panelSvg() {
    return '<svg viewBox="0 0 640 206" aria-hidden="true"><defs>' +
      '<linearGradient id="lxw" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".72" stop-color="#fffaf3"/><stop offset="1" stop-color="#f7e8d6"/></linearGradient>' +
      '<linearGradient id="lxg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#d59a22"/><stop offset=".16" stop-color="#ffe9a0"/><stop offset=".36" stop-color="#eaa92c"/><stop offset=".58" stop-color="#fff3bb"/><stop offset=".8" stop-color="#d7961f"/><stop offset="1" stop-color="#f9d568"/></linearGradient>' +
      '<filter id="lxs" x="-10%" y="-30%" width="120%" height="170%"><feGaussianBlur stdDeviation="4.5"/></filter></defs>' +
      '<path d="' + CURVE + '" fill="none" stroke="rgba(70,20,0,.5)" stroke-width="13" filter="url(#lxs)" transform="translate(1 6)"/>' +
      '<path d="' + CURVE + ' L-4 -8 L582 -8 Z" fill="url(#lxw)"/>' +
      '<path d="' + CURVE + '" fill="none" stroke="url(#lxg)" stroke-width="10" stroke-linecap="round"/>' +
      '<path d="' + CURVE + '" fill="none" stroke="#fff8d6" stroke-width="2.2" stroke-linecap="round" opacity=".85" transform="translate(-1 -2.6)"/>' +
      '<path d="' + CURVE + '" fill="none" stroke="#a8690c" stroke-width="1.4" stroke-linecap="round" opacity=".55" transform="translate(1 4)"/></svg>';
  }

  /* истинските бутони в хедъра на страницата (под картата) */
  var PAGE = { bell: ".top .ctrl.bell, .ctrl.bell", search: ".top .ctrl.search, .ctrl.search", gear: ".top .ctrl.gear, .ctrl.gear", avatar: ".top .avatar, button.avatar" };
  function pageBtn(k) { var a = document.querySelectorAll(PAGE[k]); for (var i = 0; i < a.length; i++) if (!a[i].closest(".lx")) return a[i]; return null; }

  function sync(win) {
    var act = win.querySelector(".hact"); if (!act) return;
    var pb = pageBtn("bell"), n = pb && pb.querySelector("b"), b = act.querySelector('[data-h="bell"] b');
    var t = n && !n.hidden && getComputedStyle(n).display !== "none" ? String(n.textContent || "").trim() : "";
    b.textContent = t; b.hidden = !t || t === "0";
    var pa = pageBtn("avatar"), pim = pa && pa.querySelector("img"), src = pim && pim.getAttribute("src"), av = act.querySelector('[data-h="avatar"]'), im = av.querySelector("img");
    var real = !!src && !/avatar-blank/.test(src);
    av.classList.toggle("ph", real);
    var want = real ? src : IC + "header-avatar.webp";
    if (im.getAttribute("src") !== want) im.src = want;
  }

  function mount(win) {
    if (!win || win.__lx) return;
    var stage = win.querySelector(".lx-stage"), hdr = win.querySelector("[data-lx-hdr]");
    if (!stage || !hdr) return;
    win.__lx = 1;
    hdr.innerHTML = '<img class="hp" src="assets/lux/hdr-photo.webp" alt="" decoding="async"><div class="hlow"></div>';
    var hw = document.createElement("div"); hw.className = "lx-hw";
    hw.innerHTML = panelSvg() + '<img class="hlogo" src="' + IC + 'logo-full.webp" alt="Недвижими имоти Надежда" decoding="async">';
    var act = document.createElement("div"); act.className = "hact";
    act.innerHTML =
      '<button type="button" class="hb" data-h="bell" aria-label="Известия" title="Известия"><img src="' + IC + 'header-bell.webp" alt=""><b hidden></b></button>' +
      '<button type="button" class="hb" data-h="search" aria-label="Търсене" title="Търсене"><img src="' + IC + 'header-search.webp" alt=""></button>' +
      '<button type="button" class="hb" data-h="gear" aria-label="Настройки" title="Настройки"><img src="' + IC + 'header-settings.webp" alt=""></button>' +
      '<button type="button" class="hb av" data-h="avatar" aria-label="Моят профил" title="Моят профил"><img src="' + IC + 'header-avatar.webp" alt=""></button>';
    stage.appendChild(hw); stage.appendChild(act);
    act.addEventListener("click", function (e) {
      var b = e.target.closest("[data-h]"); if (!b) return;
      var k = b.getAttribute("data-h"), p = pageBtn(k); if (!p) return;
      /* търсенето е на страницата под картата – първо затваряме картата */
      if (k === "search") { var x = win.querySelector("[data-lx-close], #pm-close, .lx-x"); if (x) x.click(); setTimeout(function () { p.click(); }, 260); return; }
      p.click();
    });
    try {
      var mo = new MutationObserver(function () { if (!win.hidden) sync(win); });
      ["bell", "avatar"].forEach(function (k) { var p = pageBtn(k); if (p) mo.observe(p, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["src", "hidden"] }); });
    } catch (e) {}
  }

  function fit(win) {
    var m = mode(), u = unit(m);
    if (!win) return { mode: m, u: u };
    mount(win);
    win.classList.toggle("lx-st", m !== "desk"); win.classList.toggle("lx-ph", m === "ph");
    win.style.setProperty("--u0", u + "px");
    sync(win);
    return { mode: m, u: u };
  }

  window.NDLux = { fit: fit, mount: mount, mode: mode, unit: unit, railWidth: railWidth, icon: function (n) { return '<i class="lx-ic" style="--ic:url(' + IC + n + '.webp)"></i>'; } };
})();

/* стойностите в плочките се побират като в референцията: шрифтът се сгъстява (до 62.5%), преди да се отреже текстът */
(function () {
  "use strict";
  if (!window.NDLux || window.NDLux.squeeze) return;
  var STEPS = [100, 92, 84, 76, 68, 62.5];
  var SEL = ".lx-cell b,.lx-cell span,.lx-stat b,[data-sq]";
  var rng = null;
  /* побира ли се текстът в полето си (истинската ширина на текста, не закръглената scrollWidth) */
  function fits(el) {
    try { rng = rng || document.createRange(); rng.selectNodeContents(el); return rng.getBoundingClientRect().width <= el.clientWidth - 0.5; } catch (e) { return el.scrollWidth <= el.clientWidth; }
  }
  function squeeze(rootEl, sel) {
    if (!rootEl) return;
    [].forEach.call(rootEl.querySelectorAll(sel || SEL), function (el) {
      var from = el.tagName === "SPAN" ? 1 : (el.closest(".lx-stat") ? 4 : 0), fit = false;   /* етикетите тръгват от 92%, малките стойности – от 68% */
      el.style.fontSize = "";
      for (var i = from; i < STEPS.length; i++) { el.style.setProperty("--sq", STEPS[i] + "%"); if (fits(el)) { fit = true; break; } }
      /* при най-тесните букви текстът пак не се побира – смалява се леко (до 82%), както са дългите стойности в референцията */
      if (!fit) { var fs = parseFloat(getComputedStyle(el).fontSize) || 0; for (var k = 0.94; fs && k >= 0.81; k -= 0.06) { el.style.fontSize = (fs * k) + "px"; if (fits(el)) break; } }
    });
  }
  window.NDLux.squeeze = squeeze;
  /* шрифтът се зарежда при първото отваряне на карта – зареждаме го предварително и премерваме пак, щом дойде */
  function again() { [].forEach.call(document.querySelectorAll(".lx.show, .lx:not([hidden])"), function (w) { squeeze(w); }); }
  try {
    if (document.fonts) {
      ["500", "700", "900"].forEach(function (w) { document.fonts.load(w + ' 16px "ND Lux"', "Аа1€").then(again, function () {}); });
      if (document.fonts.addEventListener) document.fonts.addEventListener("loadingdone", again);
    }
  } catch (e) {}
})();

/* ---------- страничният панел по референцията: 3D иконите от сета, белият панел с логото и златната дъга,
   подменюто на „Имоти“ излиза встрани (стрелката до иконата) ---------- */
(function () {
  "use strict";
  if (!window.NDLux || window.NDLux.rail) return;
  var IC = "assets/lux/ic/";
  var MAP = { "Начало": "home", "Имоти": "properties", "Клиенти": "clients", "Брокери": "brokers", "Календар": "calendar", "Компании": "companies", "Сделки": "deals", "Договори": "contracts", "Запитвания": "inquiries" };
  var BAND = "M-4 171 C46 158 96 160 140 173 L153 177";
  /* червеното в хедъра като в референцията: сатенен блясък под златната лента, тъмна гънка точно под нея.
     Слоят е в самия хедър (под заглавието), а мястото му се взима от табелата в панела – линията съвпада точно. */
  var SH = 460;
  var satin = function (logo) {
    var top = document.querySelector("#canvas > .top, #top"); if (!top || top.querySelector(".lx-satin")) return;
    var w = document.createElement("div"); w.className = "lx-satin"; w.setAttribute("aria-hidden", "true");
    var C = "M647.1 0.6 C642.4 1.2 628 3.7 618.8 4.6 C609.5 5.4 600.2 5.1 591.5 5.7 C582.7 6.4 574.6 7.2 566.2 8.6 C557.8 10 549.3 11.7 540.9 14.3 C532.5 16.9 524.1 19.6 515.6 24 C507.2 28.5 498.8 35.6 490.4 41.2 C481.9 46.8 473.5 50.7 465.1 57.8 C456.7 64.9 448.2 73.5 439.8 83.5 C431.4 93.6 423 108.1 414.5 117.9 C406.1 127.7 397.7 135 389.3 142.5 C380.8 149.9 372.4 156.9 364 162.5 C355.6 168.1 347.1 172.3 338.7 176.2 C330.3 180.2 321.9 183.3 313.4 186 C305 188.6 296.6 190.6 288.2 192.3 C279.7 193.9 271.3 194.9 262.9 195.7 C254.4 196.5 246 196.9 237.6 196.8 C229.2 196.7 220.7 196.1 212.3 195.1 C203.9 194.2 195.5 192.6 187 191.1 C178.6 189.7 170.2 188.3 161.8 186.5 C153.3 184.8 144.9 182.6 136.5 180.8 C128.1 179 119.6 177.1 111.2 175.7 C102.8 174.2 94.4 172.8 85.9 172.2 C77.5 171.7 69.1 171.6 60.7 172.2 C52.2 172.9 43.8 173.9 35.4 176.2 C27 178.6 17 183.8 10.1 186.5 C3.2 189.3 -3.4 191.8 -6.1 192.8";
    w.innerHTML = '<svg viewBox="0 0 640 ' + SH + '" preserveAspectRatio="none"><defs>' +
      '<clipPath id="lxsc"><path d="' + C + ' L-8 470 L655 470 L655 -8 Z"/></clipPath>' +
      '<linearGradient id="lxsg" gradientUnits="userSpaceOnUse" x1="151" y1="0" x2="640" y2="0"><stop offset="0" stop-color="#a8192c" stop-opacity=".3"/><stop offset=".3" stop-color="#b62230" stop-opacity=".95"/><stop offset=".6" stop-color="#b2202e"/><stop offset=".86" stop-color="#a0182a" stop-opacity=".5"/><stop offset="1" stop-color="#a0182a" stop-opacity="0"/></linearGradient>' +
      '<linearGradient id="lxsf" gradientUnits="userSpaceOnUse" x1="151" y1="0" x2="600" y2="0"><stop offset="0" stop-color="#ff4058" stop-opacity="0"/><stop offset=".3" stop-color="#ff4058" stop-opacity=".5"/><stop offset=".55" stop-color="#ff5a62" stop-opacity=".85"/><stop offset=".8" stop-color="#ff4058" stop-opacity=".3"/><stop offset="1" stop-color="#ff4058" stop-opacity="0"/></linearGradient>' +
      '<filter id="lxsb1" x="-20%" y="-80%" width="140%" height="260%"><feGaussianBlur stdDeviation="16"/></filter>' +
      '<filter id="lxsb2" x="-10%" y="-80%" width="120%" height="260%"><feGaussianBlur stdDeviation="2.2"/></filter>' +
      '<filter id="lxsb3" x="-10%" y="-80%" width="120%" height="260%"><feGaussianBlur stdDeviation="5"/></filter></defs>' +
      '<g clip-path="url(#lxsc)">' +
      '<path d="' + C + '" fill="none" stroke="url(#lxsg)" stroke-width="66" opacity=".48" filter="url(#lxsb1)" transform="translate(0 46)"/>' +
      '<path d="' + C + '" fill="none" stroke="url(#lxsf)" stroke-width="3.4" filter="url(#lxsb2)" transform="translate(0 36)"/>' +
      '<path d="' + C + '" fill="none" stroke="#160003" stroke-width="18" opacity=".72" filter="url(#lxsb3)" transform="translate(0 12)"/></g></svg>';
    var sh = top.querySelector(".shade"); top.insertBefore(w, sh ? sh.nextSibling : top.firstChild);
    var place = function () {
      var ls = logo.querySelector("svg"); if (!ls || !document.documentElement.classList.contains("rail")) return;
      var a = ls.getBoundingClientRect(), t = top.getBoundingClientRect(), cw = parseFloat(getComputedStyle(top).width) || t.width, k = (t.width / cw) || 1;
      if (!a.width || !t.width) return;
      w.style.left = (a.left - t.left) / k + "px"; w.style.top = (a.top - t.top) / k + "px";
      w.style.width = a.width / k + "px"; w.style.height = a.height * SH / 206 / k + "px";
    };
    place(); setTimeout(place, 250); setTimeout(place, 1200); setTimeout(place, 3000);
    addEventListener("resize", function () { setTimeout(place, 120); });
    if (window.ResizeObserver) new ResizeObserver(place).observe(top);
  };
  window.NDLux.rail = function (side) {
    if (!side || side.__lx) return; side.__lx = 1; side.classList.add("lx-rail");
    [].forEach.call(side.querySelectorAll(".nv"), function (b) {
      var k = MAP[b.getAttribute("data-nav")]; if (!k) return;
      var s = b.querySelector("svg.i"), im = document.createElement("img"); im.className = "sb-3d"; im.alt = ""; im.decoding = "async"; im.src = IC + "sidebar-" + k + ".webp";
      if (s) s.parentNode.replaceChild(im, s); else b.insertBefore(im, b.firstChild);
    });
    var ted = side.querySelector(".sb-ted img"); if (ted) ted.src = IC + "sidebar-ted.webp";
    var logo = side.querySelector(".sb-logo");
    /* едно лого: големият бял панел със златната дъга (същата линия като в отворените карти) излиза над хедъра на страницата */
    var ONE = "M647.1 0.6 C642.4 1.2 628 3.7 618.8 4.6 C609.5 5.4 600.2 5.1 591.5 5.7 C582.7 6.4 574.6 7.2 566.2 8.6 C557.8 10 549.3 11.7 540.9 14.3 C532.5 16.9 524.1 19.6 515.6 24 C507.2 28.5 498.8 35.6 490.4 41.2 C481.9 46.8 473.5 50.7 465.1 57.8 C456.7 64.9 448.2 73.5 439.8 83.5 C431.4 93.6 423 108.1 414.5 117.9 C406.1 127.7 397.7 135 389.3 142.5 C380.8 149.9 372.4 156.9 364 162.5 C355.6 168.1 347.1 172.3 338.7 176.2 C330.3 180.2 321.9 183.3 313.4 186 C305 188.6 296.6 190.6 288.2 192.3 C279.7 193.9 271.3 194.9 262.9 195.7 C254.4 196.5 246 196.9 237.6 196.8 C229.2 196.7 220.7 196.1 212.3 195.1 C203.9 194.2 195.5 192.6 187 191.1 C178.6 189.7 170.2 188.3 161.8 186.5 C153.3 184.8 144.9 182.6 136.5 180.8 C128.1 179 119.6 177.1 111.2 175.7 C102.8 174.2 94.4 172.8 85.9 172.2 C77.5 171.7 69.1 171.6 60.7 172.2 C52.2 172.9 43.8 173.9 35.4 176.2 C27 178.6 17 183.8 10.1 186.5 C3.2 189.3 -3.4 191.8 -6.1 192.8";
    if (logo) { logo.classList.add("one"); document.documentElement.classList.add("nd-one"); logo.innerHTML = '<svg viewBox="0 0 640 206" preserveAspectRatio="none" aria-hidden="true"><defs>' +
      /* топла слонова кост като в референцията: светла в средата, по-топла към ръба и ъглите */
      '<radialGradient id="lxow" gradientUnits="userSpaceOnUse" cx="235" cy="66" r="300"><stop offset="0" stop-color="#fcf3e7"/><stop offset=".35" stop-color="#f9ecdb"/><stop offset=".62" stop-color="#efdbc0"/><stop offset=".85" stop-color="#e6cba8"/><stop offset="1" stop-color="#dfc09a"/></radialGradient>' +
      '<linearGradient id="lxog" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="620" y2="0"><stop offset="0" stop-color="#b9823c"/><stop offset=".06" stop-color="#d9aa55"/><stop offset=".12" stop-color="#e6cb78"/><stop offset=".3" stop-color="#d9b062"/><stop offset=".55" stop-color="#c8954f"/><stop offset=".64" stop-color="#bd8844"/><stop offset=".69" stop-color="#a87333"/><stop offset=".74" stop-color="#c79446"/><stop offset=".78" stop-color="#e6c870"/><stop offset=".83" stop-color="#cfa262"/><stop offset=".88" stop-color="#d6a75a"/><stop offset=".94" stop-color="#c8954e"/><stop offset="1" stop-color="#dab456"/></linearGradient>' +
      '<clipPath id="lxpc"><path d="' + ONE + ' L-8 -8 L650 -8 Z"/></clipPath>' +
      '<filter id="lxos" x="-10%" y="-30%" width="120%" height="170%"><feGaussianBlur stdDeviation="4.5"/></filter>' +
      '<filter id="lxob" x="-10%" y="-40%" width="120%" height="180%"><feGaussianBlur stdDeviation="6"/></filter>' +
      '<filter id="lxoh" x="-10%" y="-40%" width="120%" height="180%"><feGaussianBlur stdDeviation="2.4"/></filter></defs>' +
      '<path d="' + ONE + '" fill="none" stroke="rgba(22,0,4,.62)" stroke-width="13" filter="url(#lxos)" transform="translate(0 7)"/>' +
      '<path d="' + ONE + ' L-8 -8 L650 -8 Z" fill="url(#lxow)"/>' +
      /* обем на табелата: леко по-тъмен топъл ръб и златист ореол точно до лентата */
      '<g clip-path="url(#lxpc)"><path d="' + ONE + '" fill="none" stroke="#fff3b4" stroke-width="13" opacity=".85" filter="url(#lxoh)"/></g>' +
      /* златната лента: светъл горен ръб, злато, бронзов долен ръб */
      '<path d="' + ONE + '" fill="none" stroke="url(#lxog)" stroke-width="9.5" stroke-linecap="round"/>' +
      '<path d="' + ONE + '" fill="none" stroke="#a97636" stroke-width="1.3" stroke-linecap="round" opacity=".55" transform="translate(-.4 -3.9)"/>' +
      '<path d="' + ONE + '" fill="none" stroke="#fff0b0" stroke-width="1.9" stroke-linecap="round" opacity=".9" transform="translate(.2 .9)"/>' +
      '<path d="' + ONE + '" fill="none" stroke="#6b4216" stroke-width="1.8" stroke-linecap="round" opacity=".85" transform="translate(.5 3.9)"/></svg>' +
      '<img src="' + IC + 'logo-full.webp" alt="Недвижими имоти Надежда" decoding="async">';
      satin(logo); }
    if (logo && !logo.classList.contains("one")) logo.innerHTML = '<svg viewBox="0 0 151 190" aria-hidden="true"><defs>' +
      '<linearGradient id="lxrw" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#fdf3e6"/></linearGradient>' +
      '<linearGradient id="lxrg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#d59a22"/><stop offset=".3" stop-color="#ffe9a0"/><stop offset=".62" stop-color="#eaa92c"/><stop offset="1" stop-color="#fff3bb"/></linearGradient>' +
      '<filter id="lxrs" x="-10%" y="-30%" width="120%" height="170%"><feGaussianBlur stdDeviation="4"/></filter></defs>' +
      '<path d="' + BAND + '" fill="none" stroke="rgba(50,10,0,.55)" stroke-width="12" filter="url(#lxrs)" transform="translate(0 6)"/>' +
      '<path d="' + BAND + ' L153 -8 L-4 -8 Z" fill="url(#lxrw)"/>' +
      '<path d="' + BAND + '" fill="none" stroke="url(#lxrg)" stroke-width="10" stroke-linecap="round"/>' +
      '<path d="' + BAND + '" fill="none" stroke="#fff8d6" stroke-width="2.2" opacity=".85" transform="translate(0 -2.6)"/></svg>' +
      '<img src="' + IC + 'logo-full.webp" alt="Недвижими имоти Надежда" decoding="async">';
    var dd = side.querySelector(".sb-dd"), sub = side.querySelector(".sb-sub");
    if (dd && sub) {
      var shut = function () { sub.hidden = true; dd.setAttribute("aria-expanded", "false"); };
      var place = function () { if (sub.hidden) return; var r = dd.getBoundingClientRect(); sub.style.top = Math.max(8, Math.min(window.innerHeight - sub.offsetHeight - 8, r.top)) + "px"; };
      shut();
      dd.addEventListener("click", function () { setTimeout(place, 0); });
      document.addEventListener("click", function (e) { if (!sub.hidden && !(e.target.closest && e.target.closest(".sb-grp"))) shut(); });
      document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !sub.hidden) shut(); });
      addEventListener("resize", place);
    }
  };
  /* ако панелът вече е построен (скриптът е зареден по-късно) */
  var ready = function () { var s = document.getElementById("ndside"); if (s) window.NDLux.rail(s); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { setTimeout(ready, 0); }); else ready();
})();

/* ---------- всички останали отварящи се карти и прозорци (.mwin): същата рамка и хедър, цял екран ----------
   Страниците си оразмеряват прозорците сами (платно 2048 / 1500 / 1024 px със zoom). Тук прозорецът получава
   мястото от референцията (клас .lxw в crm-lux.css), а платното се мащабира отново към новата ширина. */
(function () {
  "use strict";
  if (!window.NDLux || window.NDLux.shell) return;
  var L = window.NDLux, root = document.documentElement, top1 = null, top2 = null, timer = 0, want = new WeakMap(), watched = new WeakSet();
  function list() { return [].filter.call(document.querySelectorAll(".mwin"), function (w) { return !w.classList.contains("lx"); }); }
  function isOpen(w) { return !w.hidden && !w.classList.contains("inline") && w.getClientRects().length > 0; }
  function ensureTop() {
    if (top1) return;
    top1 = document.createElement("div"); top1.id = "lx-top"; top1.className = "lx";
    top1.innerHTML = '<div class="lx-hdr"><img class="hp" src="assets/lux/hdr-photo.webp" alt="" decoding="async"><div class="hlow"></div></div>';
    top2 = document.createElement("div"); top2.id = "lx-top2"; top2.className = "lx";
    top2.innerHTML = '<div class="lx-stage"><div data-lx-hdr hidden></div></div>';
    document.body.appendChild(top1); document.body.appendChild(top2);
    L.mount(top2);
    var h = top2.querySelector("[data-lx-hdr]"); if (h) h.innerHTML = "";
  }
  function canvas(w) { var sc = w.querySelector(":scope > .mscroll"); return sc && sc.firstElementChild ? { sc: sc, cv: sc.firstElementChild } : null; }
  function fitWin(w, m) {
    var c = canvas(w); if (!c) return;
    var iw = c.sc.clientWidth, ih = c.sc.clientHeight; if (!iw) return;
    var dw = parseFloat(getComputedStyle(c.cv).width) || 1024, cap = m === "desk" && dw <= 1100 ? 1 : 99;
    var z = Math.min(iw / dw, cap), ml = z < iw / dw - 0.001 ? ((iw / z - dw) / 2) : 0;
    want.set(c.cv, z);
    if (Math.abs((parseFloat(c.cv.style.zoom) || 1) - z) > 0.0005) c.cv.style.zoom = z;
    c.cv.style.marginLeft = ml ? ml + "px" : "";
    /* платно с твърда височина (картата на брокера 2048×1010) остава както е; останалите запълват височината на прозореца */
    var pt = parseFloat(getComputedStyle(c.sc).paddingTop) || 0, avail = (ih - pt) / z, cs = getComputedStyle(c.cv), fixedH = /px$/.test(cs.height) && c.cv.style.height === "" && cs.minHeight !== cs.height && parseFloat(cs.height) < avail - 4 && c.cv.id === "bmcv";
    if (!fixedH) c.cv.style.minHeight = avail + "px"; else c.cv.style.minHeight = "";
    w.style.setProperty("--fz", z); w.style.setProperty("--bz", z); w.style.setProperty("--ez", z);
    if (!watched.has(c.cv)) {
      watched.add(c.cv);
      try { new MutationObserver(function () { var d = want.get(c.cv); if (d && w.classList.contains("lxw") && Math.abs((parseFloat(c.cv.style.zoom) || 1) - d) > 0.0005) schedule(0); }).observe(c.cv, { attributes: true, attributeFilter: ["style"] }); } catch (e) {}
    }
  }
  function run() {
    timer = 0;
    var m = L.mode(), u = L.unit(m), open = list().filter(isOpen);
    root.style.setProperty("--lxu0", u + "px");
    root.classList.toggle("lx-open", open.length > 0);
    root.classList.toggle("lx-st", m !== "desk"); root.classList.toggle("lx-ph", m === "ph");
    root.classList.toggle("lx-full", open.some(function (w) { return w.classList.contains("full"); }));
    root.classList.toggle("lx-fw", open.some(function (w) { return w.id === "nd-fwin"; }));
    var pc = document.querySelector(".mwin.lx"); root.classList.toggle("lx-pc", !!pc && !pc.hidden);
    if (!open.length) return;
    ensureTop();
    open.forEach(function (w) { w.classList.add("lxw"); fitWin(w, m); });
  }
  function schedule(ms) { if (timer) return; timer = setTimeout(run, ms == null ? 20 : ms); }
  function later() { schedule(0); setTimeout(function () { schedule(0); }, 90); setTimeout(function () { schedule(0); }, 320); }
  function boot() {
    try {
      new MutationObserver(function (recs) {
        for (var i = 0; i < recs.length; i++) { var t = recs[i].target; if (t && t.classList && (t.classList.contains("mwin") || recs[i].type === "childList")) { later(); return; } }
      }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["hidden", "class"], childList: true });
    } catch (e) {}
    addEventListener("resize", later); addEventListener("orientationchange", later);
    later();
  }
  L.shell = { refit: later };
  /* затваря най-горния прозорец (за бутона „Търсене“ в хедъра) */
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest('#lx-top2 [data-h="search"]'); if (!b) return;
    var open = list().filter(isOpen), w = open[open.length - 1], x = w && w.querySelector(":scope > .mctl .mbtn:last-child"); if (x) x.click();
  }, true);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
