/* Начална страница (компютър и телефон): под градовете, като се скролне надолу – всички публикувани имоти в Шумен, смесено
   (апартаменти, къщи, парцели…). Подредба: по две карти на ред на компютър, по една на телефон; снимка вляво, данните вдясно.
   Стил: кремаво стъкло със златен ръб и глоу, винени цени – като останалите карти на сайта. Данните идват от site-data.js. */
(function () {
  "use strict";
  if (window.__ndHomeListings) return; window.__ndHomeListings = 1;
  var FAV = "ildjia-favorites";
  var css =
    "#ndhl{position:relative;z-index:1;margin:0 auto;padding:clamp(22px,3vw,42px) clamp(12px,2.6vw,46px) clamp(30px,4vw,60px);max-width:1600px;font-family:'Roboto Condensed',Arial,sans-serif;color:#4e0912}" +
    "#ndhl[hidden]{display:none}" +
    "#ndhl:before{content:'';position:absolute;inset:0 clamp(0px,1vw,18px);z-index:-1;border-radius:34px 34px 0 0;background:linear-gradient(180deg,rgba(255,250,243,.97),rgba(250,238,224,.97));" +
    "box-shadow:0 0 0 2px #e2a33b,0 0 0 4px rgba(255,240,200,.55),0 -6px 26px rgba(255,200,120,.45)}" +
    ".ndhl-h{display:flex;align-items:center;gap:clamp(10px,1.4vw,18px);margin:0 clamp(6px,1.2vw,22px) clamp(16px,2vw,26px)}" +
    ".ndhl-h svg{flex:none;width:clamp(34px,3.4vw,52px);height:clamp(34px,3.4vw,52px);color:#c0841a;filter:drop-shadow(0 0 6px rgba(255,200,110,.55))}" +
    ".ndhl-h h2{margin:0;flex:none;font:700 clamp(22px,2.4vw,36px)/1.1 'Bitter',Georgia,serif;color:#6a001b}" +
    ".ndhl-h i{flex:1;height:2px;min-width:20px;background:linear-gradient(90deg,#e2a33b,rgba(226,163,59,.15))}" +
    ".ndhl-h a{flex:none;display:flex;align-items:center;gap:8px;font:700 clamp(15px,1.5vw,22px)/1 'Bitter',Georgia,serif;color:#6a001b;text-decoration:none;white-space:nowrap;transition:color .25s,text-shadow .25s}" +
    ".ndhl-h a:hover{color:#9c0f2c;text-shadow:0 0 12px rgba(255,200,110,.8)}.ndhl-h a svg{width:26px;height:26px;color:inherit;filter:none}" +
    ".ndhl-g{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:clamp(14px,1.6vw,24px);margin:0 clamp(4px,1vw,18px)}" +
    ".ndhl-c{position:relative;display:flex;min-height:clamp(150px,13vw,200px);border-radius:22px;overflow:hidden;text-decoration:none;color:inherit;" +
    "background:linear-gradient(180deg,rgba(255,253,249,.96),rgba(253,244,234,.96));-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);" +
    "box-shadow:0 0 0 1.5px #e5b453,0 0 0 3.5px rgba(255,240,200,.55),0 8px 16px rgba(60,10,15,.18);transition:transform .3s cubic-bezier(.2,.7,.2,1),box-shadow .3s}" +
    ".ndhl-c:hover{transform:translateY(-4px);box-shadow:0 0 0 1.5px #f6cf6c,0 0 22px rgba(255,214,130,.85),0 12px 22px rgba(60,10,15,.25)}" +
    ".ndhl-c:focus-within{outline:2px solid #6a001b;outline-offset:3px}.ndhl-link{color:inherit;text-decoration:none}.ndhl-link:after{content:'';position:absolute;inset:0;z-index:2}" +
    ".ndhl-p{position:relative;flex:0 0 52%;overflow:hidden;background:#ead9c4}" +
    ".ndhl-p img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;transition:transform .6s}" +
    ".ndhl-c:hover .ndhl-p img{transform:scale(1.05)}" +
    ".ndhl-p:after{content:'';position:absolute;inset:auto 0 0 0;height:45%;background:linear-gradient(180deg,transparent,rgba(30,4,10,.55));pointer-events:none}" +
    ".ndhl-b{position:absolute;left:12px;top:12px;z-index:1;padding:6px 14px;border-radius:16px;font:700 clamp(13px,1.1vw,16px)/1 'Bitter',Georgia,serif;color:#fff3dc;" +
    "background:linear-gradient(180deg,#b42446,#7a0f22 55%,#4f0716);box-shadow:0 0 0 1.5px #f2c56a,0 0 12px rgba(255,190,110,.6)}" +
    ".ndhl-b.gd{color:#5a0718;background:linear-gradient(180deg,#ffe9a3,#f6c45a 50%,#e7a32f);box-shadow:0 0 0 1.5px #fff1b8,0 0 12px rgba(255,200,90,.7)}" +
    ".ndhl-f{position:absolute;right:10px;top:10px;z-index:3;width:40px;height:40px;border:0;border-radius:50%;padding:0;display:grid;place-items:center;cursor:pointer;background:rgba(255,250,242,.22);" +
    "-webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px);color:#fff;transition:transform .2s}" +
    ".ndhl-f:hover{transform:scale(1.1)}.ndhl-f svg{width:28px;height:28px;filter:drop-shadow(0 1px 2px rgba(0,0,0,.5))}.ndhl-f.on{color:#ff5d7d}.ndhl-f.on svg path{fill:currentColor}" +
    ".ndhl-v{position:absolute;left:12px;bottom:12px;z-index:1;display:flex;align-items:center;gap:8px;font:700 clamp(13px,1.1vw,16px)/1 'Bitter',Georgia,serif;color:#fff;text-shadow:0 1px 3px rgba(0,0,0,.6)}" +
    ".ndhl-v svg{width:30px;height:30px;flex:none;filter:drop-shadow(0 1px 3px rgba(0,0,0,.5))}" +
    ".ndhl-t{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:center;gap:clamp(6px,.7vw,10px);padding:clamp(12px,1.3vw,20px) clamp(12px,1.4vw,22px)}" +
    ".ndhl-t h3{margin:0;font:700 clamp(17px,1.55vw,24px)/1.15 'Bitter',Georgia,serif;color:#6a001b;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}" +
    ".ndhl-l{display:flex;align-items:center;gap:6px;font:400 clamp(14px,1.2vw,18px)/1.2 'Bitter',Georgia,serif;color:#4a1a1f;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".ndhl-l svg{width:20px;height:20px;flex:none;color:#6a001b}" +
    "@media (max-width:560px){.ndhl-l{white-space:normal;align-items:flex-start;line-height:1.25}}" +
    ".ndhl-s{display:flex;flex-wrap:wrap;gap:4px clamp(12px,1.4vw,22px);font:600 clamp(14px,1.2vw,18px)/1 'Bitter',Georgia,serif;color:#2c1012}" +
    ".ndhl-s span{display:flex;align-items:center;gap:6px}.ndhl-s svg{width:24px;height:24px;color:#6a001b;flex:none}" +
    ".ndhl-pr{align-self:center;margin-top:2px;padding:clamp(8px,.8vw,11px) clamp(22px,2.4vw,40px);border-radius:30px;font:700 clamp(19px,1.9vw,30px)/1 'Bitter',Georgia,serif;color:#fff3dc;white-space:nowrap;" +
    "background:linear-gradient(180deg,#b42446,#7a0f22 55%,#4f0716);box-shadow:0 0 0 2px #e5b453,0 0 16px rgba(255,190,110,.55),inset 0 2px 3px rgba(255,170,180,.35)}" +
    ".ndhl-pr small{font-size:.6em;font-weight:600;margin-left:4px}" +
    ".ndhl-m{display:none;margin:clamp(18px,2vw,26px) auto 0;padding:12px 28px;border:0;border-radius:28px;cursor:pointer;font:700 18px/1 'Bitter',Georgia,serif;color:#6a001b;" +
    "background:linear-gradient(180deg,#ffe9a3,#f6c45a 45%,#e7a32f);box-shadow:0 0 0 2px #fff1b8,0 0 18px rgba(255,200,90,.7)}" +
    "@media (max-width:820px){.ndhl-g{grid-template-columns:1fr}}" +
    "@media (max-width:560px){#ndhl{padding:20px 10px 30px}#ndhl:before{inset:0;border-radius:26px 26px 0 0}" +
    ".ndhl-h{flex-wrap:wrap;margin:0 6px 14px;gap:8px 10px}.ndhl-h i{display:none}.ndhl-h a{width:100%;justify-content:flex-end}" +
    ".ndhl-c{min-height:140px;border-radius:18px}.ndhl-p{flex-basis:44%}.ndhl-b{left:8px;top:8px;padding:5px 10px}.ndhl-f{right:6px;top:6px;width:34px;height:34px}.ndhl-f svg{width:24px;height:24px}" +
    ".ndhl-v{left:8px;bottom:8px;font-size:12px;gap:5px}.ndhl-v svg{width:24px;height:24px}.ndhl-t{padding:10px 10px 10px 12px;gap:6px}.ndhl-s{gap:4px 10px}.ndhl-s svg{width:20px;height:20px}" +
    ".ndhl-pr{padding:8px 18px}}" +
    "@media (prefers-reduced-motion:reduce){.ndhl-c,.ndhl-p img{transition:none}}" +
    /* компютър (09.12.2026): картите на обявите по референцията – снимка горе, червен чип, сърце, заглавие, локация, цена, икони, кръгла стрелка */
    "@media (min-width:769px){.ndhl-g.is-r{grid-template-columns:repeat(3,minmax(0,1fr));gap:22px}" +
    ".ndhl-r{position:relative;display:flex;flex-direction:column;min-width:0;border-radius:18px;overflow:hidden;color:#2a1214;background:rgba(255,255,255,.88);-webkit-backdrop-filter:blur(14px) saturate(1.2);backdrop-filter:blur(14px) saturate(1.2);" +
    "box-shadow:0 0 0 1px rgba(255,255,255,.95),0 0 0 3px rgba(255,236,205,.35),0 0 20px rgba(255,214,150,.45),0 18px 32px -20px rgba(60,10,20,.6);transition:transform .2s ease,box-shadow .2s ease}" +
    ".ndhl-r:hover{transform:translateY(-3px);box-shadow:0 0 0 1px #fff,0 0 0 3px rgba(255,226,170,.55),0 0 28px rgba(255,206,130,.7),0 24px 38px -20px rgba(60,10,20,.65)}" +
    ".ndhl-r:focus-within{outline:2px solid #6a001b;outline-offset:3px}" +
    ".ndhl-ri{position:relative;aspect-ratio:16/9.6;overflow:hidden;background:#efe6dc}" +
    ".ndhl-ri img{display:block;width:100%;height:100%;object-fit:cover;-webkit-mask-image:linear-gradient(180deg,#000 68%,rgba(0,0,0,.25) 92%,transparent 100%);mask-image:linear-gradient(180deg,#000 68%,rgba(0,0,0,.25) 92%,transparent 100%);transition:transform .5s ease}" +
    ".ndhl-r:hover .ndhl-ri img{transform:scale(1.03)}" +
    ".ndhl-rc{position:absolute;top:12px;left:12px;z-index:3;display:flex;gap:6px}" +
    ".ndhl-rc span{padding:5px 12px;border-radius:9px;font:600 13px/1.1 system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#fff;background:linear-gradient(180deg,#d3324f,#a3102d);box-shadow:0 0 0 1px rgba(255,255,255,.35),0 0 12px rgba(211,50,79,.55),0 4px 10px -4px rgba(60,0,10,.6)}" +
    ".ndhl-rc span.gd{color:#5a0c18;background:linear-gradient(180deg,#fff2bf,#f2c14e);box-shadow:0 0 0 1px #fff3c4,0 0 12px rgba(246,196,90,.7)}" +
    ".ndhl-r .ndhl-f{right:8px;top:8px;background:none;-webkit-backdrop-filter:none;backdrop-filter:none}.ndhl-r .ndhl-f svg{width:26px;height:26px}" +
    ".ndhl-rb{position:relative;margin-top:-30px;padding:0 64px 16px 16px;z-index:1}" +
    ".ndhl-rb h3{margin:0 0 6px;font:700 17px/1.25 system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#24100f;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}" +
    ".ndhl-rl{display:flex;align-items:center;gap:6px;margin:0 0 8px;font:400 14px/1.3 system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#5a4744;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".ndhl-rl svg{flex:none;width:16px;height:16px;color:#c0203c}" +
    ".ndhl-rp{margin:0 0 10px;font:700 22px/1.1 system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#c0203c}.ndhl-rp small{font-size:13px;font-weight:600;color:#8a5a55;margin-left:4px}" +
    ".ndhl-rs{display:flex;flex-wrap:wrap;gap:8px 16px;margin-right:-48px;font:400 13px/1.2 system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#4c3b39}" +
    ".ndhl-rs span{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}.ndhl-rs svg{width:17px;height:17px;color:#7a6560}" +
    ".ndhl-rg{position:absolute;right:14px;top:6px;width:42px;height:42px;display:grid;place-items:center;border-radius:50%;background:#fff;color:#2a1214;box-shadow:0 0 0 1px rgba(0,0,0,.05),0 4px 12px rgba(60,20,20,.22);transition:transform .2s ease,box-shadow .2s ease}" +
    ".ndhl-rg svg{width:20px;height:20px}.ndhl-r:hover .ndhl-rg{transform:translateX(2px);box-shadow:0 0 0 1px rgba(246,196,90,.6),0 0 14px rgba(246,196,90,.6),0 4px 12px rgba(60,20,20,.22)}}" +
    "@media (min-width:769px) and (max-width:1100px){.ndhl-g.is-r{grid-template-columns:repeat(2,minmax(0,1fr))}}";
  var IC = {
    house: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 11.25 12 3l9.5 8.25"/><path d="M5.5 9.3V21h13V9.3M10 21v-6h4v6"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15m-6-6 6 6-6 6"/></svg>',
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22S4 14.6 4 10a8 8 0 1 1 16 0c0 4.6-8 12-8 12Z"/><circle cx="12" cy="10" r="2.6"/></svg>',
    area: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V4h4M20 16v4h-4M4 16v4h4M20 8V4h-4"/><rect x="8" y="8" width="8" height="8" rx="1"/></svg>',
    bed: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 19v-8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v8M3 15h18M6 9V6h12v3"/><path d="M7 9V8h4v1M13 9V8h4v1"/></svg>',
    bath: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h18v2a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5v-2ZM6 12V5a2 2 0 0 1 4 0M7 19l-1 2M17 19l1 2"/></svg>',
    heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 20.5s-7.5-4.6-9.3-9.4C1.4 7.6 3.6 4 7.2 4c2 0 3.4 1.1 4.8 2.9C13.4 5.1 14.8 4 16.8 4c3.6 0 5.8 3.6 4.5 7.1-1.8 4.8-9.3 9.4-9.3 9.4Z"/></svg>',
    play: '<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="14.5" fill="rgba(0,0,0,.35)" stroke="#fff" stroke-width="2"/><path d="M13 10.5v11l9-5.5z" fill="#fff"/></svg>'
  };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function favs() { try { var a = JSON.parse(localStorage.getItem(FAV) || "[]"); return Array.isArray(a) ? a.map(String) : []; } catch (e) { return []; } }
  function setFav(id, on) { var a = favs().filter(function (x) { return x !== id; }); if (on) a.push(id); try { localStorage.setItem(FAV, JSON.stringify(a)); } catch (e) {} }
  function cityOf(p) { return window.NDPlaces && NDPlaces.city ? NDPlaces.city(p.city) : p.city; }
  function money(n) { return new Intl.NumberFormat("bg-BG").format(Math.round(n || 0)).replace(/ /g, " "); }
  function badge(p) {
    if (p.badge) return '<span class="ndhl-b">Ново</span>';
    if (/ново/i.test(p.build || "") || (p.year && p.year >= new Date().getFullYear() - 1)) return '<span class="ndhl-b">Ново строителство</span>';
    if (p.type && !/апартамент/i.test(p.type)) return '<span class="ndhl-b gd">' + esc(p.type) + "</span>";
    return "";
  }
  function card(p, fav) {
    var href = "/mobile/ilj.html#/property/" + encodeURIComponent(p.id) + "/shumen";
    var loc = [p.town || "Шумен", p.hood].filter(Boolean).join(", ");
    var beds = p.beds || p.rooms;
    var spec = (p.area ? "<span>" + IC.area + money(p.area) + " м²</span>" : "") + (beds ? "<span>" + IC.bed + beds + "</span>" : "") + (p.baths ? "<span>" + IC.bath + p.baths + "</span>" : "");
    var img = p.img || "/mobile/home-assets/card-shumen.webp";
    return '<article class="ndhl-c"><span class="ndhl-p"><img src="' + esc(img) + '" alt="" loading="lazy" decoding="async">' + badge(p) +
      '<button type="button" class="ndhl-f' + (fav ? " on" : "") + '" data-fav="' + esc(p.id) + '" aria-label="Любими: ' + esc(p.title || p.type || "Имот") + '" aria-pressed="' + (fav ? "true" : "false") + '">' + IC.heart + "</button>" +
      (p.tour ? '<span class="ndhl-v">' + IC.play + "Видео обиколка</span>" : "") + "</span>" +
      '<div class="ndhl-t"><h3><a class="ndhl-link" href="' + href + '">' + esc(p.title || p.type || "Имот") + '</a></h3><span class="ndhl-l">' + IC.pin + esc(loc) + "</span>" + (spec ? '<span class="ndhl-s">' + spec + "</span>" : "") +
      '<span class="ndhl-pr">' + (p.price > 0 ? "€ " + money(p.price) + (p.deal === "rent" ? "<small>/ мес.</small>" : "") : "По договаряне") + "</span></div></article>";
  }
  /* компютър: картата по референцията */
  var IC2 = {
    rooms: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 19v-8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v8M3 15h18M6 9V6h12v3"/></svg>',
    floor: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="1"/><path d="M8 7h2M14 7h2M8 11h2M14 11h2M8 15h2M14 15h2M10 21v-3h4v3"/></svg>'
  };
  var DESK = "(min-width:769px)";
  function isDesk() { return !!(window.matchMedia && matchMedia(DESK).matches); }
  function cardR(p, fav) {
    var href = "/mobile/ilj.html#/property/" + encodeURIComponent(p.id) + "/shumen";
    var loc = [p.hood, p.town || "Шумен"].filter(Boolean).join(", ");
    var rooms = p.rooms || p.beds;
    var fl = String(p.floor || "").replace(/\s*\/\s*(null|undefined)?\s*$/i, "").replace(/^(null|undefined)$/i, "").trim();
    var spec = (p.area ? "<span>" + IC.area + money(p.area) + " м²</span>" : "") + (rooms ? "<span>" + IC2.rooms + rooms + (rooms === 1 ? " стая" : " стаи") + "</span>" : "") +
      (p.baths ? "<span>" + IC.bath + p.baths + (p.baths === 1 ? " баня" : " бани") + "</span>" : "") + (fl ? "<span>" + IC2.floor + "Етаж " + esc(fl) + "</span>" : "");
    var img = p.img || "/mobile/home-assets/card-shumen.webp";
    var chips = (p.type ? "<span>" + esc(p.type) + "</span>" : "") + (p.badge ? '<span class="gd">Ново</span>' : "");
    return '<article class="ndhl-r"><span class="ndhl-ri"><img src="' + esc(img) + '" alt="" loading="lazy" decoding="async">' + (chips ? '<span class="ndhl-rc">' + chips + "</span>" : "") +
      '<button type="button" class="ndhl-f' + (fav ? " on" : "") + '" data-fav="' + esc(p.id) + '" aria-label="Любими: ' + esc(p.title || p.type || "Имот") + '" aria-pressed="' + (fav ? "true" : "false") + '">' + IC.heart + "</button></span>" +
      '<div class="ndhl-rb"><h3><a class="ndhl-link" href="' + href + '">' + esc(p.title || p.type || "Имот") + '</a></h3><span class="ndhl-rl">' + IC.pin + esc(loc) + "</span>" +
      '<div class="ndhl-rp">' + (p.price > 0 ? "€ " + money(p.price) + (p.deal === "rent" ? "<small>/ мес.</small>" : "") : "По договаряне") + "</div>" + (spec ? '<span class="ndhl-rs">' + spec + "</span>" : "") +
      '<span class="ndhl-rg" aria-hidden="true">' + IC.arrow + "</span></div></article>";
  }
  function mount() {
    var stage = document.getElementById("stage"); if (!stage || document.getElementById("ndhl")) return;
    var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
    var sec = document.createElement("section"); sec.id = "ndhl"; sec.hidden = true; sec.setAttribute("aria-labelledby", "ndhl-t");
    sec.innerHTML = '<div class="ndhl-h">' + IC.house + '<h2 id="ndhl-t">Актуални имоти в Шумен</h2><i></i><a href="/mobile/ilj.html#/city/shumen">Виж всички в Шумен<span id="ndhl-n"></span>' + IC.arrow + "</a></div>" +
      '<div class="ndhl-g" id="ndhl-g"></div>';
    stage.parentNode.insertBefore(sec, stage.nextSibling);
    sec.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-fav]"); if (!b) return;
      e.preventDefault(); e.stopPropagation();
      var on = !b.classList.contains("on"); b.classList.toggle("on", on); b.setAttribute("aria-pressed", on ? "true" : "false"); setFav(b.getAttribute("data-fav"), on);
    });
    function syncFavorites() {
      var selected = favs();
      sec.querySelectorAll("[data-fav]").forEach(function (b) {
        var on = selected.indexOf(b.getAttribute("data-fav")) >= 0;
        b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on));
      });
    }
    window.addEventListener("pageshow", syncFavorites);
    window.addEventListener("storage", function (e) { if (!e.key || e.key === FAV) syncFavorites(); });
    (window.__ND_READY || Promise.resolve()).then(function () {
      var list = (window.__ND_LISTINGS || []).filter(function (p) { return cityOf(p) === "Шумен"; });
      if (!list.length) return;
      var g = document.getElementById("ndhl-g");
      function draw() {
        var f = favs(), d = isDesk();
        g.classList.toggle("is-r", d);
        g.innerHTML = list.map(function (p) { return (d ? cardR : card)(p, f.indexOf(String(p.id)) >= 0); }).join("");
      }
      draw();
      if (window.matchMedia) { var mq = matchMedia(DESK), h = function () { draw(); }; if (mq.addEventListener) mq.addEventListener("change", h); else if (mq.addListener) mq.addListener(h); }
      document.getElementById("ndhl-n").textContent = " (" + list.length + ")";
      sec.hidden = false;
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount); else mount();
})();
