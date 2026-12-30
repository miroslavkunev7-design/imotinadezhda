/* Тед Асистент – round burgundy button (bottom right) on every page + chat window with a skill picker at the top.
   The chat is real: /api/assistant (our own model Onyx) or an n8n agent. Signed-in staff get full CRM tools.
   Other scripts add skills with NDAsh.addSkill({...}) (the CRM adds "АИ Качване на имот" as the first one). */
(function () {
  "use strict";
  if (window.NDAsh) return;
  try { if (window.self !== window.top && /[?&]inframe=1/.test(location.search)) return; } catch (e) {}
  var SB_KEY_STORE = "nd-crm-auth", SB_URL = "", SB_KEY = "";
  // OAuth returns to the CRM landing page. Restore only a local CRM path from this tab.
  if (/^#ted-plugins-(return|cancel)$/.test(location.hash)) {
    try {
      var back = sessionStorage.getItem("ted.plugin.page");
      sessionStorage.removeItem("ted.plugin.page");
      if (back && sessionStorage.getItem("ted.plugin.state") &&
          /^\/mobile\/crm(?:\/(?:crm-[a-z-]+|index|bank)\.html|\/)?$/.test(back) && back !== location.pathname) {
        location.replace(back + location.hash);
        return;
      }
    } catch (e) {}
  }
  var desk = null, deskBusy = false, cancelDesk = null, initialChatLink = location.hash;
  var runtimeCfg = { available: false, fallbackAssistant: true };
  var sbReady = fetch("/api/assistant", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "public_config" }) })
    .then(function (r) { return r.json(); }).then(function (j) {
      if (j && j.runtime && typeof j.runtime === "object") runtimeCfg = j.runtime;
      if (j && j.supabaseUrl && j.supabaseAnonKey) { SB_URL = j.supabaseUrl; SB_KEY = j.supabaseAnonKey; }
      try { sessionStorage.setItem("nd-sb-public", JSON.stringify({ url: SB_URL, key: SB_KEY })); } catch (e) {}
      return { url: SB_URL, key: SB_KEY };
    }).catch(function () {
      try { var c = JSON.parse(sessionStorage.getItem("nd-sb-public") || "null"); if (c && c.url && c.key) { SB_URL = c.url; SB_KEY = c.key; } } catch (e) {}
      return { url: SB_URL, key: SB_KEY };
    });
  function withSb(fn) { return sbReady.then(function () { return fn(); }); }
  var BOT = /^\/mobile\/crm(?:\/|$)/.test(location.pathname) ? "/mobile/crm/assets/ted-avatar-v1.webp" : "/mobile/crm/assets/ash-bot.png";
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var I = {
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m4 12 5 5 11-11"/></svg>',
    chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
    send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10a7 7 0 0 1-14 0M12 17v5M8 22h8"/></svg>',
    wave: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4"/></svg>',
    stop: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
    spk: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/></svg>',
    clip: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5"/></svg>'
  };
  var css =
    ".nda-fab{position:fixed;right:14px;bottom:calc(20px + env(safe-area-inset-bottom,0px));z-index:2147483000;width:60px;height:60px;border-radius:50%;border:0;padding:0;cursor:pointer;display:grid;place-items:center;" +
    "background:radial-gradient(circle at 36% 30%,#fffbea 0%,#fff3c4 16%,#f6cf6c 50%,#e0a63a 78%,#c98a22 100%);box-shadow:inset 0 2px 5px rgba(255,255,255,.8),inset 0 -6px 12px rgba(150,85,10,.38),0 0 0 2px #edc47a,0 0 18px rgba(255,190,120,.75),0 8px 18px rgba(40,4,12,.45);-webkit-tap-highlight-color:transparent;transition:transform .25s,box-shadow .25s}" +
    ".nda-fab:hover{box-shadow:inset 0 2px 5px rgba(255,255,255,.8),inset 0 -6px 12px rgba(150,85,10,.38),0 0 0 2px #f6d68c,0 0 28px rgba(255,200,120,.95),0 10px 22px rgba(40,4,12,.5)}" +
    ".nda-fab img{width:42px;height:42px;object-fit:contain;filter:drop-shadow(0 2px 3px rgba(40,0,10,.45))}.nda-fab:active{transform:scale(.95)}.nda-fab[hidden]{display:none}" +
    /* брояч на непрочетените известия от задачите – същата точка като при балончетата на CRM Чат (crm-chatheads.js, .nch-h .n) */
    "#ndside .sb-ted{position:relative}#ndside .sb-ted .n{right:auto!important;left:calc(50% + 8px);top:0!important}" +
    ".nda-fab .n,#ndside .sb-ted .n{position:absolute;right:-6px;top:-6px;min-width:24px;height:24px;padding:0 6px;box-sizing:border-box;border-radius:12px;display:grid;place-items:center;font:700 13px/1 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;color:#fff;text-shadow:none;background:radial-gradient(circle at 35% 30%,#e0405f,#a3132f 60%,#6a0a1d);border:1.5px solid #f6d993;box-shadow:0 0 10px rgba(255,120,140,.9);pointer-events:none}" +
    ".nda-win{position:fixed;left:10px;right:10px;bottom:calc(10px + env(safe-area-inset-bottom,0px));top:max(60px,env(safe-area-inset-top,0px));z-index:2147483001;display:flex;flex-direction:column;max-width:560px;margin:0 auto;border-radius:28px;overflow:hidden;" +
    "border:1.5px solid transparent;background:radial-gradient(90% 55% at 100% 0%,rgba(243,207,134,.26),rgba(243,207,134,0) 62%) padding-box,radial-gradient(80% 50% at 0% 100%,rgba(161,33,57,.09),rgba(161,33,57,0) 65%) padding-box,linear-gradient(165deg,rgba(255,252,247,.95),rgba(251,238,224,.93)) padding-box,linear-gradient(150deg,#ffe9a3 0%,#e3b25e 26%,#a12139 56%,#e3b25e 82%,#ffe9a3 100%) border-box;-webkit-backdrop-filter:blur(20px) saturate(1.2);backdrop-filter:blur(20px) saturate(1.2);box-shadow:inset 0 0 0 1px rgba(255,240,205,.6),0 0 30px rgba(227,178,94,.5),0 30px 70px -12px rgba(30,0,8,.62);transform-origin:100% 100%;animation:ndaIn .46s cubic-bezier(.2,.9,.3,1.1);font-family:'Roboto Condensed','Roboto Condensed Local',Arial,system-ui,sans-serif;-webkit-text-size-adjust:100%;text-align:left}" +
    "@media(min-width:900px){.nda-win{left:auto;right:24px;width:440px;top:auto;height:min(680px,calc(100vh - 48px));bottom:24px}}" +
    ".nda-win[hidden]{display:none}.nda-win *{box-sizing:border-box}" +
    ".nda-h{position:relative;z-index:3;display:flex;align-items:center;gap:12px;padding:14px 12px 16px 14px;color:#fff3dc;background:radial-gradient(120% 170% at 100% 0%,rgba(255,214,150,.3),rgba(255,214,150,0) 48%),radial-gradient(90% 130% at 0% 100%,rgba(30,0,8,.42),rgba(30,0,8,0) 62%),linear-gradient(125deg,#b0233f 0%,#7a0f22 40%,#5e0a1a 70%,#42061a 100%);border-bottom:1.5px solid #e3b25e;border-bottom-right-radius:34px;box-shadow:inset 0 1px 0 rgba(255,233,163,.35),0 10px 22px -12px rgba(94,10,26,.6),0 4px 16px -6px rgba(227,178,94,.55)}" +
    /* златна извита лента в ъгъла и бавен блясък, който преминава през заглавието (само декорация) */
    ".nda-h:before,.nda-h:after,.nda-set .sh:before{content:'';position:absolute;left:0;top:0;right:0;bottom:0;z-index:-1;border-bottom-right-radius:inherit;pointer-events:none}" +
    ".nda-h:before,.nda-set .sh:before{background:radial-gradient(circle at 104% -70%,rgba(243,207,134,0) 0 132px,rgba(255,233,163,.8) 133px 134.5px,rgba(243,207,134,0) 136px),radial-gradient(circle at 104% -70%,rgba(243,207,134,0) 0 147px,rgba(243,207,134,.3) 148px 149px,rgba(243,207,134,0) 150px);filter:drop-shadow(0 0 4px rgba(255,214,150,.7))}" +
    ".nda-h:after{background:linear-gradient(105deg,rgba(255,233,163,0) 38%,rgba(255,233,163,.14) 47%,rgba(255,255,255,.2) 50%,rgba(255,233,163,.14) 53%,rgba(255,233,163,0) 62%) no-repeat;background-size:260% 100%;background-position:100% 0;animation:ndaSheen 8s ease-in-out infinite}" +
    ".nda-av{position:relative;flex:none;width:50px;height:50px;border-radius:50%;display:grid;place-items:center;background:radial-gradient(circle at 36% 30%,#fffbea 0%,#fff3c4 16%,#f6cf6c 50%,#e0a63a 78%,#c98a22 100%);box-shadow:inset 0 2px 4px rgba(255,255,255,.8),inset 0 -5px 10px rgba(150,85,10,.38),0 0 0 1.5px #edc47a,0 0 0 4px rgba(243,207,134,.16),0 0 18px rgba(255,214,150,.75)}" +
    ".nda-av:before{content:'';position:absolute;left:-6px;top:-6px;right:-6px;bottom:-6px;border-radius:50%;pointer-events:none;background:conic-gradient(rgba(255,233,163,0) 0deg,rgba(255,244,200,.95) 60deg,rgba(255,233,163,0) 130deg,rgba(255,233,163,0) 200deg,rgba(243,207,134,.75) 260deg,rgba(255,233,163,0) 330deg);-webkit-mask:radial-gradient(closest-side,transparent calc(100% - 2.6px),#000 calc(100% - 2px));mask:radial-gradient(closest-side,transparent calc(100% - 2.6px),#000 calc(100% - 2px));animation:ndaSpin 7s linear infinite}" +
    ".nda-av img{position:relative;width:36px;height:36px;object-fit:contain;filter:drop-shadow(0 1px 2px rgba(110,50,0,.35))}" +
    ".nda-t{flex:1;min-width:0}.nda-t b{display:block;font:700 19px/1.15 Georgia,'PT Serif Local',serif;letter-spacing:.3px;color:#fff3dc;background:linear-gradient(180deg,#fffaf0 20%,#ffe9a3 62%,#f3cf86 100%);-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;filter:drop-shadow(0 1px 1px rgba(30,0,6,.55)) drop-shadow(0 0 10px rgba(255,214,150,.3))}" +
    ".nda-skill{margin-top:5px;display:inline-flex;align-items:center;gap:6px;max-width:100%;height:30px;padding:0 10px 0 13px;border-radius:15px;border:1px solid rgba(243,207,134,.8);background:linear-gradient(180deg,rgba(255,255,255,.2),rgba(255,255,255,.05));color:#ffe9b8;font:700 14px 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;cursor:pointer;box-shadow:inset 0 1px 0 rgba(255,255,255,.28),0 0 12px rgba(243,207,134,.35);transition:box-shadow .25s,background .25s}" +
    ".nda-skill:hover{background:linear-gradient(180deg,rgba(255,255,255,.28),rgba(255,255,255,.1));box-shadow:inset 0 1px 0 rgba(255,255,255,.35),0 0 18px rgba(243,207,134,.6)}" +
    ".nda-skill svg{width:16px;height:16px;flex:none}.nda-skill span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".nda-ch{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 2px}.nda-ch button{cursor:pointer;padding:9px 14px;border-radius:16px;border:0;font:600 14px/1.2 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;color:#6a001b;text-align:left;" +
    "background:linear-gradient(180deg,rgba(255,252,246,.96),rgba(253,240,222,.96));box-shadow:0 0 0 1.5px #e5b453,0 0 12px rgba(255,205,120,.45);transition:box-shadow .2s,transform .2s}" +
    ".nda-ch button:hover{transform:translateY(-1px);box-shadow:0 0 0 1.5px #f6cf6c,0 0 18px rgba(255,205,120,.8)}.nda-ch button.on{color:#fff3dc;background:linear-gradient(180deg,#b42446,#7a0f22 55%,#4f0716)}.nda-ch button:disabled:not(.on){opacity:.5;cursor:default}" +
    ".nda-fb{font:400 12px 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;color:#8a6a3a;margin:2px 0 0}.nda-rt{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}.nda-rt button{min-height:40px;border-radius:20px;padding:8px 15px;cursor:pointer;color:#77172d;background:#fff6ed;border:1px solid #e6c6a9;font:600 14px/1.3 inherit}" +
    /* кръгло бутонче „настройки“ и панелът с настройки на чата (блокове с бутони отгоре) */
    ".nda-gear{flex:none;width:38px;height:38px;border-radius:50%;border:1.5px solid #edc47a;background:radial-gradient(circle at 35% 28%,#c42a4a,#7a0f22 58%,#4a0613);color:#ffe9b8;display:grid;place-items:center;cursor:pointer;padding:0;box-shadow:inset 0 1px 1px rgba(255,255,255,.3),0 0 12px rgba(243,207,134,.5);transition:transform .25s,box-shadow .25s}.nda-gear svg{width:19px;height:19px}.nda-gear:hover{transform:rotate(40deg)}.nda-gear.on{background:linear-gradient(180deg,#fff7e3,#f3cf86);color:#6b0a1c}" +
    ".nda-set{position:absolute;left:0;right:0;top:0;bottom:0;z-index:4;display:flex;flex-direction:column;background:linear-gradient(180deg,#fffaf5 0%,#f6e4d2 100%)}.nda-set[hidden]{display:none}" +
    ".nda-set .sh{position:relative;z-index:1;display:flex;align-items:center;gap:10px;padding:14px 12px 14px 16px;background:radial-gradient(120% 170% at 100% 0%,rgba(255,214,150,.3),rgba(255,214,150,0) 48%),radial-gradient(90% 130% at 0% 100%,rgba(30,0,8,.42),rgba(30,0,8,0) 62%),linear-gradient(125deg,#b0233f 0%,#7a0f22 40%,#5e0a1a 70%,#42061a 100%);color:#fff3dc;border-bottom:1.5px solid #e3b25e;border-bottom-right-radius:34px;box-shadow:inset 0 1px 0 rgba(255,233,163,.35),0 4px 16px -6px rgba(227,178,94,.55)}.nda-set .sh b{flex:1;font:700 18px/1.1 Georgia,'PT Serif Local',serif}" +
    ".nda-tabs{display:flex;gap:6px;padding:10px 12px 0;flex-wrap:wrap}.nda-tabs button{flex:1 1 auto;min-width:0;height:40px;padding:0 10px;border:1.5px solid rgba(227,178,94,.8);border-radius:14px;background:linear-gradient(180deg,#fffdf9,#fbefe5);color:#4e0912;font:700 14px 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px;box-shadow:0 0 8px rgba(255,214,150,.5)}.nda-tabs button svg{width:16px;height:16px}.nda-tabs button.on{background:linear-gradient(180deg,#a3213a,#55071a);color:#fff3dc;box-shadow:0 0 0 1px #edc47a,0 0 12px rgba(255,214,160,.8)}" +
    ".nda-sb{flex:1;overflow:auto;padding:12px 12px 16px}.nda-sec{margin:0 0 12px;padding:12px;border-radius:18px;background:linear-gradient(160deg,rgba(255,251,247,.98),rgba(251,236,224,.95));box-shadow:0 0 0 1px rgba(237,196,122,.85),0 0 14px rgba(255,214,160,.7)}.nda-sec h4{margin:0 0 8px;font:700 15px Georgia,'PT Serif Local',serif;color:#7a0f22;display:flex;align-items:center;gap:8px}.nda-sec h4 svg{width:16px;height:16px}.nda-sec p{margin:0 0 8px;font:400 13px/1.4 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;color:#5a3a33}" +
    ".nda-opt{display:flex;align-items:center;gap:10px;width:100%;padding:9px 12px;margin:0 0 6px;border:0;border-radius:14px;background:rgba(255,255,255,.65);color:#2b1414;text-align:left;cursor:pointer;font:700 15px 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;box-shadow:inset 0 0 0 1px rgba(227,178,94,.5)}.nda-opt small{display:block;font-weight:400;font-size:12.5px;color:#6b4a40;margin-top:1px}.nda-opt .d{flex:1;min-width:0}.nda-opt.nda-pc{text-decoration:none;box-sizing:border-box;background:linear-gradient(180deg,#a3213a,#55071a);color:#fff3dc;box-shadow:0 0 0 1px #edc47a,0 0 12px rgba(255,214,160,.8)}.nda-opt.nda-pc small{color:#f3cf86}.nda-opt.nda-pc em{background:linear-gradient(180deg,#fff7df,#f1d08a);color:#650c27}.nda-opt i{width:18px;height:18px;border-radius:50%;flex:none;box-shadow:inset 0 0 0 2px #c9a060;background:#fff}.nda-opt.on{background:linear-gradient(180deg,#fffdf9,#fbefe5);box-shadow:0 0 0 1.5px #edc47a,0 0 12px rgba(255,214,160,.8)}.nda-opt.on i{background:radial-gradient(circle at 40% 35%,#ffd36a,#a3213a 60%);box-shadow:0 0 0 2px #edc47a}" +
    ".nda-opt em{font:700 11px/1.5 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;font-style:normal;padding:1px 7px;border-radius:9px;color:#fff3dc;background:linear-gradient(180deg,#a3213a,#55071a);flex:none}.nda-opt .pl{flex:none;width:34px;height:34px;border-radius:50%;border:1.5px solid #edc47a;background:#fff;color:#7a0f22;display:grid;place-items:center;cursor:pointer}.nda-opt .pl svg{width:16px;height:16px}" +
    ".nda-sw{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;margin:0 0 6px;border-radius:14px;background:rgba(255,255,255,.65);box-shadow:inset 0 0 0 1px rgba(227,178,94,.5);font:700 15px 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;color:#2b1414;cursor:pointer}.nda-sw small{display:block;font-weight:400;font-size:12.5px;color:#6b4a40}.nda-sw .tg{flex:none;width:46px;height:26px;border-radius:13px;background:#d9c7b8;position:relative;transition:background .2s}.nda-sw .tg:after{content:'';position:absolute;left:3px;top:3px;width:20px;height:20px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.3);transition:left .2s}.nda-sw.on .tg{background:linear-gradient(180deg,#a3213a,#55071a)}.nda-sw.on .tg:after{left:23px;background:#f3cf86}" +
    ".nda-sub{margin:4px 0 8px 28px}.nda-sub .nda-opt{padding:7px 10px;font-size:14px}" +
    ".nda-win.big .nda-m{font-size:17px}.nda-win.big .nda-c textarea{font-size:17px}" +
    ".nda-x{flex:none;width:38px;height:38px;border-radius:50%;border:1.5px solid #edc47a;background:radial-gradient(circle at 35% 28%,#fffbe6,#f6d68c 55%,#e3b25e);color:#6b0a1c;display:grid;place-items:center;cursor:pointer;padding:0;box-shadow:inset 0 -2px 4px rgba(150,85,10,.25),inset 0 1px 2px #fff,0 0 12px rgba(255,214,150,.6);transition:transform .25s,box-shadow .25s}.nda-x svg{width:18px;height:18px}" +
    ".nda-x:hover{transform:rotate(90deg);box-shadow:inset 0 -2px 4px rgba(150,85,10,.25),inset 0 1px 2px #fff,0 0 18px rgba(255,214,150,.9)}.nda-gear:hover{box-shadow:inset 0 1px 1px rgba(255,255,255,.3),0 0 18px rgba(243,207,134,.8)}" +
    ".nda-menu{position:absolute;left:72px;top:80px;z-index:3;min-width:260px;max-width:calc(100% - 84px);padding:8px;border-radius:20px;border:1.5px solid transparent;background:linear-gradient(180deg,rgba(255,252,247,.97),rgba(251,238,224,.96)) padding-box,linear-gradient(140deg,#ffe9a3,#e3b25e 40%,#a12139) border-box;-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);box-shadow:0 0 22px rgba(227,178,94,.5),0 18px 36px -10px rgba(40,4,12,.45);animation:ndaPop .22s ease-out}" +
    ".nda-menu[hidden]{display:none}.nda-menu .g{font:700 12px 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;color:#8a6a3a;padding:8px 12px 4px;text-transform:uppercase;letter-spacing:.04em}.nda-menu button{display:block;width:100%;text-align:left;padding:10px 12px;border:0;border-radius:12px;background:transparent;color:#4e0912;font:700 16px 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;cursor:pointer}" +
    ".nda-menu button small{display:block;font-weight:400;font-size:12.5px;color:#6b4a40;margin-top:2px}.nda-menu button:hover,.nda-case-i:hover{background:rgba(255,255,255,.72);box-shadow:inset 0 0 0 1px rgba(227,178,94,.45)}.nda-menu button.on{background:linear-gradient(180deg,#fffdf9,#fbefe5);box-shadow:0 0 0 1px rgba(227,178,94,.7),0 0 10px rgba(255,214,150,.6)}/* 3-те агента: заглавие + лимит/изразходвани (горе лимит, черта, долу изразходвани) */.nda-menu .nda-ag{display:flex;align-items:center;gap:10px;margin:3px 0;border:1.5px solid transparent;background:linear-gradient(180deg,rgba(255,255,255,.78),rgba(251,238,224,.7)) padding-box,linear-gradient(140deg,#ffe9a3,#e3b25e 45%,rgba(161,33,57,.55)) border-box;box-shadow:0 0 12px rgba(255,214,150,.35)}.nda-menu .nda-ag .t{flex:1;min-width:0}.nda-menu .nda-ag.on{background:linear-gradient(180deg,#fffdf9,#fbefe5) padding-box,linear-gradient(140deg,#ffe9a3,#e3b25e 40%,#a12139) border-box;box-shadow:0 0 16px rgba(255,214,150,.75)}.nda-menu .nda-ag .cv{display:inline-flex;width:18px;height:18px;color:#8a6a3a;transition:transform .2s}.nda-menu .nda-ag .cv svg{width:18px;height:18px}.nda-menu .nda-ag.open .cv{transform:rotate(180deg)}.nda-frac{display:inline-flex;flex-wrap:wrap;justify-content:center;align-items:baseline;gap:0 3px;min-width:58px;padding:4px 8px;border-radius:10px;background:rgba(255,255,255,.75);box-shadow:inset 0 0 0 1px rgba(227,178,94,.55),0 0 8px rgba(255,214,150,.45);font:800 14px/1.05 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;color:#4e0912;font-variant-numeric:tabular-nums}.nda-frac i{font-style:normal;color:#b0894f;font-weight:700}.nda-frac b:first-child{color:#a12139}.nda-frac em{flex-basis:100%;text-align:center;font:700 10.5px/1.2 Arial,sans-serif;font-style:normal;color:#c0392b;letter-spacing:.02em}.nda-frac.full{background:rgba(255,232,232,.9);box-shadow:inset 0 0 0 1.5px rgba(192,57,43,.6),0 0 10px rgba(192,57,43,.35)}.nda-frac.off{opacity:.55}.nda-frac.full b{color:#c0392b}.nda-menu .nda-agl{margin:0 0 4px 14px;padding-left:8px;border-left:2px solid rgba(227,178,94,.55)}.nda-menu .nda-agl button{padding:8px 10px;font-size:15px}.nda-menu .nda-agn{padding:2px 12px 6px;font:400 11.5px 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;color:#8a6a3a;text-align:right}" +
    ".nda-list{flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:16px 14px 18px;display:flex;flex-direction:column;gap:12px;background:radial-gradient(80% 45% at 0% 0%,rgba(243,207,134,.16),rgba(243,207,134,0) 70%),radial-gradient(70% 40% at 100% 100%,rgba(161,33,57,.07),rgba(161,33,57,0) 70%);scrollbar-width:thin;scrollbar-color:rgba(201,138,34,.55) transparent}" +
    ".nda-list::-webkit-scrollbar,.nda-sb::-webkit-scrollbar,.nda-case-pop::-webkit-scrollbar{width:8px}.nda-list::-webkit-scrollbar-thumb,.nda-sb::-webkit-scrollbar-thumb,.nda-case-pop::-webkit-scrollbar-thumb{border-radius:8px;border:2px solid transparent;background:linear-gradient(180deg,#f3cf86,#c98a22) padding-box}.nda-sb,.nda-case-pop{scrollbar-width:thin;scrollbar-color:rgba(201,138,34,.55) transparent}" +
    ".nda-m{position:relative;max-width:86%;padding:11px 14px;border-radius:20px;font:400 15px/1.45 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;color:#3a0c12;white-space:pre-line;word-wrap:break-word;animation:ndaMsg .38s cubic-bezier(.2,.8,.2,1)}" +
    ".ted-png{display:grid;gap:7px;max-width:100%;margin-top:12px;white-space:normal;font:500 13px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Inter','Helvetica Neue',Arial,sans-serif}.ted-png-bar{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.nda-m .ted-png button,.nda-m .ted-png a{box-sizing:border-box;cursor:pointer;min-height:38px;min-width:36px;border-radius:10px;padding:7px 12px;color:#0f172a;background:#ffffff;border:1px solid #d1d5db;text-decoration:none;font:600 13px/1.4 inherit}.nda-m .ted-png button:disabled{opacity:.5;cursor:default}.nda-m .ted-png a{background:#10a37f;color:white;display:inline-flex;align-items:center;justify-content:center;flex:1;border-color:#10a37f}.nda-m .ted-png .ted-png-full{display:block;width:100%;padding:0;max-width:344px;overflow:hidden;border-radius:12px;background:white}.nda-m .ted-png img{display:block;margin:auto;max-width:100%;width:100%;height:auto;max-height:370px;object-fit:contain;cursor:zoom-in}" +
    ".nda-m.a{align-self:flex-start;border:1px solid transparent;border-radius:6px 22px 22px 18px;background:linear-gradient(160deg,rgba(255,255,255,.97),rgba(255,247,236,.94)) padding-box,linear-gradient(140deg,#f3cf86,rgba(227,178,94,.3) 50%,#e3b25e) border-box;box-shadow:inset 3px 0 0 rgba(227,178,94,.9),inset 0 1px 0 #fff,0 10px 22px -14px rgba(94,10,26,.45),0 0 16px rgba(255,214,150,.38)}.nda-m.a b{color:#7a0f22}" +
    ".nda-m.u{align-self:flex-end;color:#fff3dc;border:1px solid transparent;border-radius:22px 6px 18px 22px;background:linear-gradient(150deg,#b0233f 0%,#8a1129 45%,#5e0a1a 100%) padding-box,linear-gradient(140deg,#ffe9a3,#e3b25e 50%,#a8741f) border-box;box-shadow:inset 0 1px 0 rgba(255,255,255,.22),0 10px 20px -12px rgba(94,10,26,.7),0 0 14px rgba(227,178,94,.35);text-shadow:0 1px 1px rgba(40,0,8,.35)}" +
    ".nda-m.bot{align-self:center;max-width:92%;padding:6px 14px;border-radius:14px;font-size:13px;color:#7a5a3a;text-align:center;background:rgba(255,250,240,.72);box-shadow:inset 0 0 0 1px rgba(227,178,94,.45),0 0 10px rgba(255,214,150,.3)}" +
    ".nda-m.wait{opacity:.8}.nda-m.wait:after{content:'…';animation:ndaDots 1s steps(3) infinite}@keyframes ndaDots{0%{content:'.'}50%{content:'..'}100%{content:'...'}}" +
    ".nda-m table{margin-top:6px;border-collapse:collapse;width:100%;font-size:14px}.nda-m td{padding:3px 6px 3px 0;vertical-align:top;white-space:normal}.nda-m td:first-child{color:#8d1530;font-weight:700;white-space:nowrap}" +
    ".nda-m a.go{display:inline-block;margin-top:8px;padding:8px 14px;border-radius:14px;background:linear-gradient(150deg,#fff0aa,#f3a518);color:#640319;font-weight:700;text-decoration:none;box-shadow:0 0 10px rgba(255,200,90,.6)}" +
    ".nda-m .acts{display:block;margin-top:6px;font-size:12px;color:#8d6a50}" +
    ".nda-f{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;padding:10px 12px 12px;border-top:1px solid rgba(227,178,94,.6);background:rgba(255,248,240,.85)}" +
    ".nda-f button{display:flex;flex-direction:column;align-items:center;gap:5px;padding:9px 4px;border-radius:16px;border:1.5px solid #e3b25e;background:linear-gradient(180deg,#fffcf9,#fbefe5);color:#6b0a1c;font:700 13.5px/1.15 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;cursor:pointer;box-shadow:0 0 10px rgba(255,214,150,.45)}" +
    ".nda-f button:disabled{opacity:.5}.nda-f button span.ib{width:34px;height:34px;border-radius:50%;display:grid;place-items:center;color:#fff3dc;background:linear-gradient(180deg,#b42446,#7a0f22 55%,#4f0716);box-shadow:0 0 0 1.5px #edc47a,0 0 8px rgba(255,190,120,.55)}.nda-f button span.ib svg{width:18px;height:18px}" +
    ".nda-foot{position:relative;background:linear-gradient(180deg,rgba(255,251,245,.8),rgba(251,238,224,.96));box-shadow:0 -12px 24px -20px rgba(94,10,26,.5)}.nda-foot:empty{display:none}" +
    ".nda-foot:before{content:'';position:absolute;left:16px;right:16px;top:0;height:1.5px;pointer-events:none;background:linear-gradient(90deg,rgba(227,178,94,0),#e3b25e 18%,#ffe9a3 50%,#e3b25e 82%,rgba(227,178,94,0));box-shadow:0 0 8px rgba(255,214,150,.8)}.nda-foot>.nda-f{background:transparent;border-top:0}" +
    ".nda-c{display:flex;align-items:flex-end;gap:8px;padding:8px 12px 12px}" +
    ".nda-c textarea{flex:1;min-height:44px;max-height:120px;resize:none;border-radius:22px;border:1.5px solid transparent;background:linear-gradient(180deg,#fffefb,#fff8ef) padding-box,linear-gradient(135deg,#f3cf86,#e3b25e 45%,#d9a24a) border-box;padding:11px 16px;font:16px/1.3 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;color:#3a0c12;outline:none;box-shadow:inset 0 2px 4px rgba(94,10,26,.07),0 0 10px rgba(255,214,150,.35);transition:box-shadow .2s}" +
    ".nda-c textarea:focus{box-shadow:inset 0 2px 4px rgba(94,10,26,.07),0 0 0 3px rgba(243,207,134,.38),0 0 18px rgba(255,214,150,.7)}.nda-c textarea::placeholder{color:#a08070}" +
    ".nda-c>button{flex:none;width:44px;height:44px;border-radius:50%;border:1.5px solid #e3b25e;display:grid;place-items:center;cursor:pointer;padding:0;transition:transform .2s,box-shadow .2s}.nda-c>button svg{width:20px;height:20px}.nda-c>button:active{transform:scale(.93)}" +
    ".nda-c .att,.nda-c .mic,.nda-c .dotcall{background:linear-gradient(180deg,#fffefb,#fbeee0);color:#7a0f22;border-color:#edc47a;box-shadow:inset 0 1px 0 #fff,0 3px 8px -3px rgba(94,10,26,.28),0 0 10px rgba(255,214,150,.45)}.nda-c .att:hover,.nda-c .mic:hover,.nda-c .dotcall:hover{box-shadow:inset 0 1px 0 #fff,0 3px 8px -3px rgba(94,10,26,.28),0 0 16px rgba(255,214,150,.85)}.nda-c .dotcall[hidden]{display:none}" +
    ".nda-c .snd{background:radial-gradient(circle at 35% 28%,#fffbe6 0%,#ffe9a3 22%,#f3c85f 55%,#d99a2b 100%);color:#5e0a1a;border-color:#f6d68c;box-shadow:inset 0 -3px 6px rgba(150,85,10,.3),inset 0 2px 3px rgba(255,255,255,.85),0 0 0 3px rgba(243,207,134,.22),0 0 16px rgba(255,190,90,.75)}.nda-c .snd:hover{transform:scale(1.06);box-shadow:inset 0 -3px 6px rgba(150,85,10,.3),inset 0 2px 3px rgba(255,255,255,.85),0 0 0 4px rgba(243,207,134,.3),0 0 24px rgba(255,190,90,.95)}" +
    ".nda-c .mic.rec{background:radial-gradient(circle at 35% 30%,#e0425f,#a3112f 60%,#6b0a1c);color:#fff;border-color:#ffd27a;animation:ndaRec 1.2s ease-in-out infinite}" +
    "@keyframes ndaRec{0%,100%{box-shadow:0 0 0 0 rgba(224,66,95,.55),0 0 12px rgba(255,190,120,.6)}50%{box-shadow:0 0 0 9px rgba(224,66,95,0),0 0 18px rgba(255,190,120,.9)}}" +
    ".nda-c textarea.rec{color:#a3112f;font-weight:700}" +
    /* усилие на мислене: бутон в полето и плъзгач с шест нива над него */
    ".nda-c .nda-lv{width:auto;min-width:max-content;height:44px;display:flex;align-items:center;gap:6px;padding:0 10px 0 10px;border-radius:22px;border-color:#edc47a;background:linear-gradient(180deg,rgba(255,250,240,.96),rgba(246,232,206,.94));color:#4a081b;font:700 15px 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;white-space:nowrap;overflow:visible;flex:none}.nda-c .nda-lv[hidden]{display:none}.nda-c .nda-lv > span{display:flex;align-items:center;gap:3px;color:#4a081b;font-weight:700}.nda-c .nda-lv .nda-lv-mark{display:inline-flex;align-items:center;justify-content:center;width:10px;height:10px;min-width:10px;flex:0 0 10px;color:#16a34a}.nda-c .nda-lv.nda-lv-purple .nda-lv-mark,.nda-c .nda-lv.nda-lv-ultra .nda-lv-mark{color:#7c3aed}.nda-c .nda-lv b{color:#4a081b;font-weight:700}.nda-c .nda-lv svg{width:15px;height:15px}.nda-c .nda-lv .nda-lv-mark svg{width:10px;height:10px}" +
    ".nda-lvs{position:absolute;right:8px;bottom:calc(100% - 2px);z-index:9;box-sizing:border-box;width:min(372px,calc(100vw - 16px));max-width:calc(100% - 12px);padding:10px 10px 12px;border-radius:20px;background:#fdf7ec;color:#3a0c12;box-shadow:0 0 0 1.5px rgba(227,178,94,.9),0 14px 34px -8px rgba(60,6,18,.5);text-align:left;overflow-x:hidden}.nda-lvs .g{padding:4px 6px 8px;font:700 12.5px 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;color:#7d5a2c}" +
    ".nda-lvs .nda-effort-lab{display:block;width:100%;min-height:0;margin:0;padding:0;border:0;background:none;color:inherit;text-align:center;cursor:pointer;font:700 10px/1.15 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif}.nda-lvs button:focus-visible,.nda-c .nda-lv:focus-visible,.nda-effort-slider:focus-visible{outline:2px solid #7a0f22;outline-offset:2px}" +
    ".nda-dl{display:inline-flex;align-items:center;gap:6px;max-width:100%;padding:7px 13px;margin:3px 0;border-radius:14px;font:600 14.5px/1.4 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Inter','Helvetica Neue',Arial,sans-serif;color:#0f172a;text-decoration:none;background:#ffffff;border:1px solid #e5e7eb;box-shadow:0 2px 10px rgba(15,23,42,.08);word-break:break-all}.nda-dl:hover{background:#f9fafb;border-color:#d1d5db}.nda-say{display:inline-grid;place-items:center;vertical-align:middle;width:30px;height:30px;margin:6px 0 0 6px;float:right;border-radius:50%;border:1.5px solid #e3b25e;background:radial-gradient(circle at 35% 28%,#c42a4a,#7a0f22 58%,#4a0613);color:#fff3dc;cursor:pointer;padding:0;box-shadow:inset 0 1px 1px rgba(255,255,255,.3),0 0 10px rgba(255,190,120,.6)}" +
    ".nda-pic{display:block;max-width:100%}.nda-img{display:block;max-width:100%;max-height:min(70vh,560px);margin:8px 0 2px;border-radius:16px;border:1.5px solid #edc47a;box-shadow:0 8px 18px -10px rgba(94,10,26,.5),0 0 14px rgba(255,214,150,.55);object-fit:cover}.nda-say svg{width:16px;height:16px}.nda-say.on{background:linear-gradient(150deg,#fff0aa,#f3a518);color:#640319;animation:ndaRec 1.2s ease-in-out infinite}.nda-say.ld{opacity:.6}" +
    ".ted-audio{display:flex;flex-direction:column;gap:8px;margin:8px 0;padding:10px 12px;border-radius:16px;background:#ffffff;border:1px solid #e5e7eb;color:#0f172a;box-shadow:0 1px 2px rgba(15,23,42,.04)}.ted-audio audio{width:100%;height:36px}.ted-audio .ted-audio-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.ted-audio .ted-audio-replay,.ted-audio .ted-audio-dl{align-self:flex-start;display:inline-flex;align-items:center;justify-content:center;min-height:32px;padding:0 12px;border-radius:999px;border:1px solid #e5e7eb;background:#ffffff;color:#0f172a;font:600 13px/1 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Inter,Helvetica Neue,Arial,sans-serif;cursor:pointer;text-decoration:none}.ted-audio .ted-audio-replay:hover,.ted-audio .ted-audio-dl:hover{background:#f9fafb;border-color:#d1d5db}" +
    ".nda-tts{display:flex;flex-direction:column;gap:8px;clear:both;margin:8px 0 2px;padding:10px 12px;border-radius:16px;background:#ffffff;border:1px solid #e5e7eb;color:#0f172a;box-shadow:0 1px 2px rgba(15,23,42,.04)}.nda-tts[hidden]{display:none!important}.nda-tts audio{width:100%;height:32px}.nda-tts .nda-tts-bar{height:4px;border-radius:999px;background:#e5e7eb;overflow:hidden}.nda-tts .nda-tts-bar>i{display:block;height:100%;width:0;background:#0f172a;border-radius:999px}.nda-tts .nda-tts-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.nda-tts button{display:inline-flex;align-items:center;justify-content:center;min-height:32px;padding:0 12px;border-radius:999px;border:1px solid #e5e7eb;background:#ffffff;color:#0f172a;font:600 13px/1 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Inter,Helvetica Neue,Arial,sans-serif;cursor:pointer}.nda-tts button:hover{background:#f9fafb;border-color:#d1d5db}.nda-tts .nda-tts-time{margin-left:auto;font:600 12px/1 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;opacity:.72}" +
    ".nda-dot{position:fixed;inset:0;z-index:2147483600;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;gap:10px;padding:24px 18px calc(24px + env(safe-area-inset-bottom,0px));background:linear-gradient(180deg,rgba(72,18,42,.28),rgba(68,8,32,.82)),url('/mobile/crm/assets/twilight-villa-pool.webp') center 28%/cover no-repeat,#4a1028;color:#fff;font:600 15px/1.35 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif}" +
    ".nda-dot[hidden]{display:none}.nda-dot .brand{letter-spacing:.04em;font-size:13px;color:#9fb0c7;text-transform:uppercase}.nda-dot h2{margin:0;font:700 22px/1.2 Georgia,'PT Serif Local',serif;color:#f4f7fb}" +
    ".nda-dot .orb{width:168px;height:168px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#9ad7ff,#3b82f6 42%,#1d4ed8 70%,#0b1220);box-shadow:0 0 0 10px rgba(59,130,246,.12),0 0 48px rgba(56,189,248,.45);animation:ndaOrb 1.8s ease-in-out infinite}" +
    ".nda-dot.live .orb{animation-duration:1.1s}.nda-dot.mute .orb{filter:grayscale(.4);animation:none}" +
    "@keyframes ndaOrb{0%,100%{transform:scale(1);box-shadow:0 0 0 10px rgba(59,130,246,.12),0 0 48px rgba(56,189,248,.45)}50%{transform:scale(1.06);box-shadow:0 0 0 18px rgba(59,130,246,.08),0 0 70px rgba(56,189,248,.7)}}" +
    ".nda-dot .st{min-height:22px;color:#cbd5e1;text-align:center;max-width:320px}.nda-dot .row{display:flex;gap:14px;align-items:center}" +
    ".nda-dot button{min-width:92px;height:48px;border:0;border-radius:24px;padding:0 18px;font:700 15px inherit;cursor:pointer}" +
    ".nda-dot .mute{background:#1f2937;color:#e5e7eb;box-shadow:0 0 0 1px #374151}.nda-dot .end{background:#dc2626;color:#fff}" +
    "@media(max-width:430px){.nda-dot .orb{width:148px;height:148px}.nda-c{gap:6px;padding:8px 8px 12px}.nda-c button:not(.nda-lv){width:40px;height:40px}.nda-c .nda-lv{width:auto;min-width:max-content;max-width:none;flex:none;overflow:visible;white-space:nowrap}}" +
    /* преглед на файл в самия прозорец (снимка, PDF, Word/Excel) – без нова страница */
    ".nda-view{position:absolute;inset:0;z-index:30;display:flex;flex-direction:column;background:linear-gradient(165deg,rgba(255,251,247,.97),rgba(251,236,224,.96));-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}" +
    ".nda-view .vh{display:flex;align-items:center;gap:8px;padding:12px 12px 10px;background:radial-gradient(120% 170% at 100% 0%,rgba(255,214,150,.3),rgba(255,214,150,0) 48%),radial-gradient(90% 130% at 0% 100%,rgba(30,0,8,.42),rgba(30,0,8,0) 62%),linear-gradient(125deg,#b0233f 0%,#7a0f22 40%,#5e0a1a 70%,#42061a 100%);color:#fff3e2;border-bottom:1.5px solid #e3b25e;box-shadow:0 4px 14px rgba(60,0,12,.35)}" +
    ".nda-view .vh b{flex:1;min-width:0;font:700 15px/1.25 Georgia,'PT Serif Local',serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".nda-view .vh button{flex:none;display:inline-flex;align-items:center;gap:5px;height:34px;padding:0 12px;border-radius:17px;border:1.5px solid #edc47a;background:linear-gradient(180deg,#fff7e3,#f3cf86);color:#6b0a1c;font:700 13px/1 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;cursor:pointer;box-shadow:0 0 10px rgba(255,214,150,.55)}" +
    ".nda-view .vh button:hover{box-shadow:0 0 0 1px #fff1b8,0 0 16px rgba(255,214,150,.9)}.nda-view .vh .vx{width:34px;padding:0;justify-content:center;font-size:15px}" +
    ".nda-view .vb{position:relative;flex:1;min-height:0;margin:12px;border-radius:18px;overflow:auto;background:#fffdf9;box-shadow:0 0 0 1.5px rgba(227,178,94,.8),0 0 16px rgba(255,214,150,.6);display:flex;align-items:center;justify-content:center;-webkit-overflow-scrolling:touch}" +
    ".nda-view .vb img{max-width:100%;max-height:100%;object-fit:contain;display:block}.nda-view .vb iframe{position:absolute;inset:0;width:100%;height:100%;border:0;background:#fff}" +
    ".nda-view .vmsg{padding:20px;text-align:center;color:#6b4a40;font:15px/1.45 Georgia,'PT Serif Local',serif}" +
    ".nda-view .vnav{display:flex;gap:6px;overflow-x:auto;padding:0 12px 12px;-webkit-overflow-scrolling:touch}" +
    ".nda-view .vnav button{flex:none;max-width:170px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;height:32px;padding:0 12px;border-radius:16px;border:1.5px solid rgba(227,178,94,.8);background:linear-gradient(180deg,#fffdf9,#fbefe5);color:#5a0a18;font:700 12.5px/1 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;cursor:pointer}" +
    ".nda-view .vnav button.on{background:linear-gradient(180deg,#fff7e3,#f3cf86);box-shadow:0 0 10px rgba(255,214,150,.75)}" +
    ".nda-files{padding:8px 12px 4px;display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end}" +
    ".nda-files .ted-file{position:relative;display:inline-flex;align-items:flex-end;gap:8px;max-width:100%;padding:0;border:0;background:transparent}" +
    ".nda-files .ted-file img{width:64px;height:64px;object-fit:cover;border-radius:12px;display:block;flex:none;background:rgba(12,42,128,.28)}" +
    ".nda-files .ted-file span,.nda-files .ted-file-name{max-width:min(180px,46vw);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:600 12px/1.2 Inter,system-ui,sans-serif;padding:6px 10px;border-radius:999px;border:1px solid rgba(232,244,255,.45);color:#f4f8ff;background:linear-gradient(145deg,rgba(86,132,230,.34),rgba(12,42,128,.72))}" +
    ".nda-files .ted-file button,.nda-files .ted-file-x{position:absolute;top:-6px;left:46px;width:22px;height:22px;border:0;border-radius:50%;padding:0;display:grid;place-items:center;background:#0b1f4d;color:#fff;font:700 14px/1 sans-serif;cursor:pointer;box-shadow:0 0 0 1px rgba(232,244,255,.55)}" +
    ".nda-files .ted-file-doc button,.nda-files .ted-file-doc .ted-file-x{position:static;left:auto;top:auto}" +
    ".nda-case{position:relative;padding:10px 12px 0}" +
    ".nda-case-btn{border:1px solid transparent;border-radius:14px;padding:5px 12px;background:linear-gradient(180deg,#fffefb,#fbeee0) padding-box,linear-gradient(135deg,#f3cf86,#e3b25e 50%,#c98a22) border-box;color:#6b0a1c;font:400 13px 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;cursor:pointer;box-shadow:inset 0 1px 0 #fff,0 2px 6px -2px rgba(94,10,26,.22),0 0 10px rgba(255,214,150,.4);transition:transform .2s,box-shadow .2s}.nda-case-btn:hover{transform:translateY(-1px);box-shadow:inset 0 1px 0 #fff,0 4px 10px -3px rgba(94,10,26,.25),0 0 14px rgba(255,214,150,.75)}" +
    ".nda-case-btn.on{background:linear-gradient(180deg,#b0233f,#5e0a1a) padding-box,linear-gradient(135deg,#ffe9a3,#e3b25e) border-box;color:#fff3dc;box-shadow:inset 0 1px 0 rgba(255,255,255,.2),0 0 12px rgba(255,190,120,.6)}" +
    ".nda-case-pop{position:absolute;left:12px;right:12px;bottom:calc(100% + 8px);z-index:5;max-height:300px;overflow:auto;padding:8px;border-radius:20px;border:1.5px solid transparent;background:linear-gradient(180deg,rgba(255,252,247,.97),rgba(251,238,224,.96)) padding-box,linear-gradient(140deg,#ffe9a3,#e3b25e 40%,#a12139) border-box;-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);box-shadow:0 0 22px rgba(255,214,150,.55),0 16px 32px -10px rgba(60,10,20,.4);animation:ndaPop .22s ease-out}" +
    ".nda-case-h{font:700 13px 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;color:#8a6a3a;padding:4px 8px 6px}" +
    ".nda-case-i{display:block;width:100%;text-align:left;padding:8px 10px;border:0;border-radius:12px;background:transparent;color:#4e0912;font:700 15px 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;cursor:pointer}" +
    ".nda-case-i small{display:block;font-weight:400;font-size:12px;color:#8a6a3a}" +
    ".nda-case-i.on{background:rgba(163,33,58,.12);box-shadow:inset 0 0 0 1px #e3b25e}" +
    ".nda-case-i.new{color:#a3213a}" +
    ".nda-case-err{padding:6px 10px;font:12px Arial;color:#c0392b}" +
    ".nda-m .acts[data-raw-tools]{display:none!important}" +
    /* вградени умения в „Чат с Тед“: бутон „Умения“ до казуса, панели вътре в разговора, настройка на пощата */
    ".nda-case{display:flex;flex-wrap:wrap;gap:6px;align-items:center}.nda-case-btn b{font-weight:700}.nda-case-btn.role{max-width:60%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".nda-case-g{font:700 12px 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;color:#8a6a3a;padding:8px 8px 4px;text-transform:uppercase;letter-spacing:.04em}" +
    ".nda-emb{align-self:stretch}.nda-emb .nda-f{border:1.5px solid rgba(227,178,94,.8);border-radius:18px;box-shadow:0 0 0 1px rgba(255,236,190,.55) inset,0 0 12px rgba(255,214,150,.5);background:linear-gradient(160deg,rgba(255,250,246,.97),rgba(251,236,224,.94))}" +
    ".nda-pnl{align-self:stretch;display:grid;gap:8px;padding:12px;border-radius:18px;background:linear-gradient(160deg,rgba(255,250,246,.97),rgba(251,236,224,.94));border:1.5px solid rgba(227,178,94,.8);box-shadow:0 0 0 1px rgba(255,236,190,.55) inset,0 0 12px rgba(255,214,150,.5);font:14px/1.35 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;color:#3a0c12}" +
    ".nda-pnl h5{margin:0;font:700 16px Georgia,'PT Serif Local',serif;color:#7a0f22}.nda-pnl label{font:700 13px 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;color:#6b0a1c}.nda-pnl input,.nda-pnl select{width:100%;box-sizing:border-box;height:42px;border-radius:12px;border:1.5px solid #e3b25e;background:rgba(255,253,250,.95);padding:0 10px;font:16px 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;color:#3a0c12;outline:none}" +
    ".nda-pnl .st{padding:8px 10px;border-radius:12px;background:rgba(255,255,255,.65);box-shadow:inset 0 0 0 1px rgba(227,178,94,.5)}.nda-pnl .hn{font-size:12.5px;color:#6b4a40}.nda-pnl .row{display:flex;gap:8px}.nda-pnl .row button{flex:1;height:42px;border-radius:14px;border:1.5px solid #e3b25e;background:linear-gradient(180deg,#fffcf9,#fbefe5);color:#6b0a1c;font:700 15px 'Roboto Condensed','Roboto Condensed Local',Arial,sans-serif;cursor:pointer;box-shadow:0 0 10px rgba(255,214,150,.45)}" +
    ".nda-mc{display:block;margin-top:8px;padding:14px 16px;border-radius:16px;background:#ffffff;border:1px solid #e5e7eb;box-shadow:0 2px 10px rgba(15,23,42,.08);white-space:normal;color:#0f172a;font:400 14.5px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Inter','Helvetica Neue',Arial,sans-serif;-webkit-font-smoothing:antialiased}" +
    ".nda-mc dl{display:grid;grid-template-columns:auto 1fr;gap:3px 10px;margin:0 0 8px;font-size:14px}.nda-mc dt{color:#6b7280;font-weight:600}.nda-mc dd{margin:0;word-break:break-word;color:#0f172a;font-variant-numeric:tabular-nums}.nda-mc pre{margin:0 0 8px;padding:8px 10px;border-radius:12px;background:#f9fafb;border:1px solid #e5e7eb;font:13.5px/1.5 'SFMono-Regular',ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;max-height:180px;overflow:auto;color:#0f172a}" +
    ".nda-mc .fl{display:flex;flex-direction:column;gap:4px;margin:0 0 8px}.nda-mc .row{display:flex;gap:8px}.nda-mc .row button{flex:1;height:42px;border-radius:12px;border:1px solid #d1d5db;background:#ffffff;color:#0f172a;font:600 14.5px/1.2 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Inter','Helvetica Neue',Arial,sans-serif;cursor:pointer}.nda-mc .row button.pri{background:#10a37f;color:#ffffff;border-color:#10a37f}.nda-mc .row button:disabled{opacity:.5}.nda-mc .snd-from{font-size:12.5px;color:#6b7280;margin:0 0 8px}" +
    ".nda-pnl .agw{display:flex;align-items:center;gap:8px}.nda-pnl .agw[hidden]{display:none}" +
    ".nda-pnl .row button.pri{background:linear-gradient(180deg,#b42446,#7a0f22 55%,#4f0716);color:#fff3dc;border-color:#edc47a;box-shadow:0 0 0 1px rgba(255,236,190,.5),0 0 12px rgba(255,190,120,.6)}.nda-pnl .row button:disabled{opacity:.55}.nda-pnl .er{color:#c0392b;font-weight:700}" +
    /* премиум движение: меко отваряне на прозореца, плавно появяване на съобщенията и менютата */
    "@keyframes ndaIn{0%{opacity:0;transform:translateY(22px) scale(.94)}60%{opacity:1}100%{opacity:1;transform:none}}@keyframes ndaMsg{from{opacity:0;transform:translateY(8px)}}@keyframes ndaPop{from{opacity:0;transform:translateY(6px) scale(.98)}}" +
    "@keyframes ndaSpin{to{transform:rotate(360deg)}}@keyframes ndaSheen{0%,55%{background-position:100% 0}100%{background-position:0 0}}" +
    "@media (prefers-reduced-motion:reduce){.nda-win,.nda-m,.nda-menu,.nda-case-pop,.nda-av:before,.nda-h:after{animation:none}}" +
    /* Модул 5: таблици, код, Mermaid и ui_blocks – хоризонтално превъртане на 390px, без да чупи балона */
    ".nda-m.a:has(.ted-md-table),.nda-m.a:has(.ted-code),.nda-m.a:has(.ted-mermaid),.nda-m.a:has(.ted-ui),.nda-m.a:has(.ted-gc){max-width:100%}" +
    ".ted-h{display:block;margin:8px 0 4px;font-family:Georgia,'PT Serif Local',serif;color:#7a0f22;font-weight:700;white-space:normal}" +
    "h3.ted-h{font-size:18px;line-height:1.25}h4.ted-h{font-size:16px}h5.ted-h{font-size:15px}" +
    ".ted-ol,.ted-ul{margin:6px 0;padding:0 0 0 1.2em;white-space:normal}.ted-ol li,.ted-ul li{margin:2px 0}" +
    ".ted-check{display:flex;gap:8px;align-items:flex-start;margin:3px 0;white-space:normal}.ted-check input{margin-top:3px}" +
    ".ted-table-wrap{display:block;max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch;margin:8px 0;border-radius:14px;border:1px solid #e5e7eb;background:#ffffff;box-shadow:0 2px 10px rgba(15,23,42,.08);white-space:normal}" +
    ".ted-md-table,.ted-ui-table{border-collapse:collapse;width:max-content;min-width:100%;font-size:14px;background:#ffffff;color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Inter','Helvetica Neue',Arial,sans-serif}" +
    ".ted-md-table th,.ted-ui-table th{position:sticky;top:0;background:#f9fafb;color:#0f172a;font-weight:600;text-align:left;padding:8px 10px;cursor:pointer;white-space:nowrap;border-bottom:1px solid #e5e7eb}" +
    ".ted-md-table td,.ted-ui-table td{padding:7px 10px;border-bottom:1px solid #e5e7eb;vertical-align:top;white-space:nowrap;color:#0f172a}" +
    ".ted-md-table tbody tr:nth-child(even),.ted-ui-table tbody tr:nth-child(even){background:#f9fafb}" +
    ".ted-md-table tbody tr:hover,.ted-ui-table tbody tr:hover{background:#f3f4f6}" +
    ".ted-md-table td.num,.ted-ui-table td.num,.ted-md-table th.num,.ted-ui-table th.num{text-align:right;font-variant-numeric:tabular-nums}" +
    ".ted-md-table th[aria-sort=ascending]:after{content:' ↑'}.ted-md-table th[aria-sort=descending]:after,.ted-ui-table th[aria-sort=descending]:after{content:' ↓'}.ted-ui-table th[aria-sort=ascending]:after{content:' ↑'}" +
    ".ted-code{position:relative;margin:8px 0;border-radius:14px;background:#f9fafb;color:#0f172a;border:1px solid #e5e7eb;white-space:normal;overflow:hidden}" +
    ".ted-code .ted-code-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;background:#f3f4f6;border-bottom:1px solid #e5e7eb}" +
    ".ted-code .ted-lang{font:600 12.5px/1 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Inter','Helvetica Neue',Arial,sans-serif;letter-spacing:.04em;text-transform:uppercase;color:#6b7280}" +
    ".ted-code button,.ted-ui button:not(.ted-gc-copy),.ted-canvas button{cursor:pointer;border:1px solid #d1d5db;border-radius:10px;padding:6px 10px;background:#ffffff;color:#0f172a;font:600 12.5px/1.2 inherit}" +
    ".nda-m .ted-md-table td,.nda-m .ted-ui-table td,.nda-m .ted-md-table td:first-child,.nda-m .ted-ui-table td:first-child{color:#0f172a;font-weight:400;white-space:nowrap;padding:7px 10px}" +
    ".nda-m .ted-gc-table td,.nda-m .ted-gc-table td:first-child{color:var(--gc-text,#0f172a);font-weight:400;white-space:normal;padding:7px 0}" +
    ".ted-code pre{margin:0;padding:10px 12px;overflow:auto;white-space:pre;font:12.5px/1.5 'SFMono-Regular',ui-monospace,Menlo,Consolas,monospace;max-height:280px;color:#0f172a}" +
    ".ted-mermaid{display:block;margin:8px 0;padding:10px;border-radius:14px;background:#ffffff;border:1px solid #e5e7eb;box-shadow:0 2px 10px rgba(15,23,42,.08);overflow:auto;white-space:normal}" +
    ".ted-mermaid svg{display:block;max-width:100%;height:auto}" +
    ".ted-ui{display:grid;gap:8px;margin-top:8px;white-space:normal}" +
    ".ted-ui-card,.ted-ui-calc,.ted-canvas,.ted-map,.ted-chart,.ted-web{padding:14px 16px;border-radius:16px;background:#ffffff;border:1px solid #e5e7eb;box-shadow:0 2px 10px rgba(15,23,42,.08);color:#0f172a;font:400 14.5px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Inter','Helvetica Neue',Arial,sans-serif;-webkit-font-smoothing:antialiased}" +
    ".ted-ui-card h4,.ted-ui-calc h4,.ted-canvas h4,.ted-map h4,.ted-chart h4,.ted-web h4{margin:0 0 8px;font:600 16.5px/1.35 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Inter','Helvetica Neue',Arial,sans-serif;color:#0f172a}" +
    ".ted-ui-card label,.ted-ui-calc label{display:flex;gap:8px;align-items:center;margin:4px 0;font-size:14px;color:#0f172a}" +
    ".ted-ui-calc label{display:grid;grid-template-columns:minmax(4.5em,max-content) minmax(0,1fr);min-width:0}.ted-ui-calc input,.ted-ui-filter{width:100%;box-sizing:border-box;height:36px;border-radius:10px;border:1px solid #d1d5db;padding:0 10px;font:15px inherit;background:#ffffff;color:#0f172a;font-variant-numeric:tabular-nums}" +
    ".ted-ui-calc input:focus,.ted-ui-filter:focus{outline:2px solid #10a37f;outline-offset:1px;border-color:#10a37f}" +
    ".ted-ui-calc .out{display:flex;justify-content:space-between;gap:8px;margin-top:6px;font-weight:600;color:#0f172a;font-variant-numeric:tabular-nums}" +
    "[data-calc-counter]{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:8px 0}[data-calc-counter] label{flex:1 1 100%;min-width:0}[data-calc-step]{flex:none;min-width:36px;height:36px;padding:0 10px;border-radius:10px;border:1px solid #d1d5db;background:#ffffff;color:#0f172a;font:600 16px/1 inherit;cursor:pointer}[data-calc-step]:hover{background:#f3f4f6;border-color:#10a37f}" +
    ".ted-canvas .ed{min-height:110px;padding:10px 12px;border-radius:10px;background:#f9fafb;border:1px solid #d1d5db;white-space:pre-wrap;color:#0f172a;font-size:15px;line-height:1.5;outline:none}" +
    ".ted-canvas .ed:focus{outline:2px solid #10a37f;outline-offset:1px;border-color:#10a37f}" +
    ".ted-canvas .row,.ted-map .row{display:flex;gap:8px;margin-top:8px;flex-wrap:wrap}" +
    ".ted-web iframe{width:100%;min-height:290px;border:1px solid #e5e7eb;border-radius:10px;background:#ffffff}" +
    ".ted-map a{color:#2563eb;font-weight:600}.ted-chart svg{display:block;width:100%;height:auto;max-height:220px}" +
    ".ted-map,.ted-web,.ted-canvas{background:#ffffff;border:1px solid #e5e7eb;border-radius:14px;color:#0f172a;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}" +
    ".ted-web,.ted-canvas{padding:12px}" +
    ".ted-map{padding:12px}" +
    ".ted-map-head,.ted-canvas-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;margin:0 0 8px}" +
    ".ted-map-head h4,.ted-canvas-head h4{margin:0;flex:1;min-width:0}" +
    ".ted-map-dist,.ted-canvas-stats{flex:none;padding:3px 8px;border-radius:999px;background:#f3f4f6;border:1px solid #e5e7eb;color:#374151;font:600 12px/1.3 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;white-space:nowrap}" +
    ".ted-map-svg{display:block;width:100%;height:auto;max-height:220px;margin:0 0 8px;border:1px solid #e5e7eb;border-radius:10px;background:#f8fafc}" +
    ".ted-map-pills{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 8px}" +
    ".ted-map-pill{cursor:pointer;border:1px solid #d1d5db;border-radius:999px;padding:5px 10px;background:#ffffff;color:#0f172a;font:600 12.5px/1.3 inherit}" +
    ".ted-map-pill.on,.ted-map-pill[aria-pressed=true]{background:#eff6ff;border-color:#2563eb;color:#1d4ed8}" +
    ".ted-map iframe{display:block;width:100%;height:220px;min-height:180px;border:1px solid #e5e7eb;border-radius:10px;background:#f8fafc;margin-top:8px}" +
    "@media(max-width:430px){.ted-map,.ted-web,.ted-canvas{padding:12px}.ted-map-svg{max-height:190px}.ted-map iframe{height:200px}.ted-web iframe{min-height:290px}}" +
    "@media(max-width:430px){.ted-md-table,.ted-ui-table{font-size:14px}.ted-code pre{font-size:12px}.nda-m.a:has(.ted-ui),.nda-m.a:has(.ted-gc),.nda-m.a:has(.ted-md-table),.nda-m.a:has(.ted-chart),.nda-m.a:has(.ted-ui-calc){max-width:100%}}" +
    /* graphic_card: теми чрез --gc-* на всяка карта, 390px без хоризонтален overflow */
    ".ted-gc{--gc-bg:#ffffff;--gc-surface:#f9fafb;--gc-accent:#10a37f;--gc-accent-2:#2563eb;--gc-text:#0f172a;--gc-bg-text:#0f172a;--gc-surface-text:#0f172a;--gc-muted:#6b7280;--gc-border:#e5e7eb;--gc-on-accent:#ffffff;--gc-btn-fg:#0f172a;--gc-file-fg:#0f172a;--gc-badge-bg:#f3f4f6;--gc-badge-fg:#374151;--gc-done:#16a34a;--gc-todo:#d97706;display:block;width:100%;max-width:100%;box-sizing:border-box;margin:8px 0;padding:16px;border-radius:16px;background:var(--gc-bg);color:var(--gc-bg-text);border:1px solid var(--gc-border);box-shadow:0 2px 10px rgba(15,23,42,.08);white-space:normal;overflow:hidden;font:400 14.5px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Inter','Helvetica Neue',Arial,sans-serif;-webkit-font-smoothing:antialiased}" +
    ".ted-gc *{box-sizing:border-box}.ted-ui .ted-gc button,.ted-gc button{cursor:pointer;border:0;border-radius:0;padding:0;background:transparent;color:inherit;font:inherit}" +
    ".ted-gc h4,.ted-gc .ttl{margin:0 0 4px;font:600 16.5px/1.35 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Inter','Helvetica Neue',Arial,sans-serif;color:var(--gc-bg-text)}" +
    ".ted-gc .sub,.ted-gc .muted,.ted-gc .eye{color:var(--gc-muted);font-size:12.5px;font-weight:600}.ted-gc .eye{letter-spacing:.06em;text-transform:uppercase;font-weight:600;margin:0 0 10px}" +
    ".ted-gc-stage,.ted-gc-tile,.ted-gc-cat,.ted-gc-catpanel,.ted-gc-hero,.ted-gc-hi,.ted-gc-group,.ted-gc-call,.ted-gc-theme-panel{color:var(--gc-surface-text)}.ted-gc-stage .ttl,.ted-gc-stage-h,.ted-gc-sub,.ted-gc-sub span,.ted-gc-row b,.ted-gc-table td,.ted-gc-status{color:var(--gc-surface-text)}" +
    ".ted-gc-sec{margin:0 0 14px}.ted-gc-sec:last-child{margin-bottom:0}" +
    ".ted-gc-head{display:flex;justify-content:space-between;gap:10px;align-items:flex-start}.ted-gc-badge{flex:none;padding:4px 9px;border-radius:999px;background:var(--gc-badge-bg);font-size:12px;font-weight:800;color:var(--gc-badge-fg)}" +
    ".ted-gc-kpi .hero,.ted-gc .hero{font:600 42px/1.05 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Inter','Helvetica Neue',Arial,sans-serif;letter-spacing:-.03em;margin:6px 0 12px;word-break:keep-all;font-variant-numeric:tabular-nums}" +
    ".ted-gc-kpi .div,.ted-gc .div{height:1px;background:var(--gc-border);margin:0 0 10px}" +
    ".ted-gc-row{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;padding:7px 0;border-bottom:1px solid var(--gc-border)}" +
    ".ted-gc-row span{color:var(--gc-muted);min-width:0}.ted-gc-row b{color:var(--gc-text);font-weight:600;text-align:right;min-width:0;font-variant-numeric:tabular-nums}" +
    ".ted-gc-stats{display:flex;justify-content:space-between;gap:8px;margin:4px 0 8px}.ted-gc-stats div{flex:1;min-width:0;text-align:center}.ted-gc-stats b{display:block;font-size:22px;font-weight:600;color:var(--gc-text);font-variant-numeric:tabular-nums}.ted-gc-stats span{display:block;color:var(--gc-muted);font-size:12.5px}" +
    ".ted-gc-seg{display:flex;height:12px;border-radius:99px;overflow:hidden;background:color-mix(in srgb,var(--gc-text) 16%,transparent)}.ted-gc-seg i{display:block;height:100%}" +
    ".ted-gc-table{width:100%;border-collapse:collapse;margin-top:10px;font-size:14px}.ted-gc-table th{color:var(--gc-muted);font-weight:600;text-align:left;padding:6px 0;border-bottom:1px solid var(--gc-border)}" +
    ".ted-gc-table td{padding:7px 0;border-bottom:1px solid var(--gc-border);color:var(--gc-text);vertical-align:top}.ted-gc-table td.num,.ted-gc-table th.num{text-align:right}" +
    ".ted-gc-hero{margin:0 auto 12px;padding:14px 12px;border-radius:14px;border:1.5px solid color-mix(in srgb,var(--gc-accent) 45%,transparent);background:var(--gc-surface);text-align:center;color:var(--gc-text)}" +
    ".ted-gc-branch{position:relative;display:flex;justify-content:space-around;gap:8px;margin:0 0 12px;padding-top:14px}" +
    ".ted-gc-branch:before{content:'';position:absolute;left:12%;right:12%;top:0;border-top:1px dashed var(--gc-muted)}" +
    ".ted-gc-branch:after{content:'';position:absolute;left:50%;top:0;height:14px;border-left:1px dashed var(--gc-muted)}" +
    ".ted-gc-node{flex:1;min-width:0;text-align:center;color:var(--gc-text);font-size:12.5px;word-break:keep-all}.ted-gc-node i{display:block;font-style:normal;font-size:18px;margin-bottom:4px}" +
    ".ted-gc-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:8px 0}" +
    ".ted-gc-tile{min-width:0;padding:10px 6px;border-radius:12px;background:var(--gc-surface);border:1.5px solid var(--gc-border);text-align:center;color:var(--gc-text);font-size:12px;line-height:1.25;word-break:keep-all;overflow-wrap:break-word}" +
    ".ted-gc-tile i{display:block;font-style:normal;font-size:18px;margin-bottom:5px}.ted-gc-tile small{display:block;color:var(--gc-muted);margin-top:3px}" +
    ".ted-gc-hi{margin-top:10px;padding:12px;border-radius:14px;background:var(--gc-surface);border:1.5px solid color-mix(in srgb,var(--gc-accent) 35%,transparent);color:var(--gc-text)}" +
    ".ted-gc-flow svg{display:block;width:100%;height:auto;max-width:100%}" +
    ".ted-gc-prog{display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-top:10px;color:var(--gc-muted);font-size:13px;font-weight:600}.ted-gc-prog b,.ted-gc [data-gc-overall-pct],.ted-gc [data-gc-stage-pct]{font-weight:600;font-size:15px;letter-spacing:-.02em;font-variant-numeric:tabular-nums}" +
    ".ted-gc-bar{height:12px;border-radius:99px;background:color-mix(in srgb,var(--gc-text) 16%,transparent);overflow:hidden;margin-top:6px;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--gc-text) 14%,transparent)}.ted-gc-bar>i{display:block;height:100%;border-radius:99px;background-color:var(--gc-accent);background-image:linear-gradient(180deg,rgba(255,255,255,.28),transparent 48%);transition:width .25s ease,background-color .25s ease}" +
    ".ted-gc-bar>i[data-gc-live=low]{background-color:#dc2626}.ted-gc-bar>i[data-gc-live=mid]{background-color:#d97706}.ted-gc-bar>i[data-gc-live=high]{background-color:#16a34a}" +
    ".ted-gc [data-gc-live=low]{color:#f87171}.ted-gc [data-gc-live=mid]{color:#fbbf24}.ted-gc [data-gc-live=high]{color:#4ade80}" +
    ".ted-gc[data-gc-mode=light] .ted-gc-bar>i[data-gc-live=low]{background-color:#dc2626}.ted-gc[data-gc-mode=light] .ted-gc-bar>i[data-gc-live=mid]{background-color:#d97706}.ted-gc[data-gc-mode=light] .ted-gc-bar>i[data-gc-live=high]{background-color:#16a34a}" +
    ".ted-gc[data-gc-mode=light] [data-gc-live=low]{color:#dc2626}.ted-gc[data-gc-mode=light] [data-gc-live=mid]{color:#d97706}.ted-gc[data-gc-mode=light] [data-gc-live=high]{color:#16a34a}" +
    ".ted-gc-config label,.ted-gc-fields label{display:block;margin:8px 0 4px;color:var(--gc-muted);font-size:12px}" +
    ".ted-gc-config input,.ted-gc-fields input{width:100%;height:40px;padding:0 14px;border-radius:10px;border:1px solid #d1d5db;background:#ffffff;color:var(--gc-text);font:15px/1.2 inherit;outline:none}.ted-gc-config input:focus,.ted-gc-fields input:focus{border-color:#10a37f;box-shadow:0 0 0 2px rgba(16,163,127,.18)}" +
    ".ted-gc-status{display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid var(--gc-border);color:var(--gc-text)}" +
    ".ted-ui .ted-gc .ted-gc-copy,.ted-ui .ted-gc-copy,.ted-gc-copy{display:block;width:100%;margin-top:14px;height:44px;border:0;border-radius:12px;background:var(--gc-accent);color:var(--gc-on-accent);font:600 15px/1 inherit;cursor:pointer;padding:0}" +
    ".ted-gc-toast{margin-top:8px;text-align:center;color:var(--gc-accent);font-weight:800;min-height:18px}" +
    ".ted-gc-pill{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;background:var(--gc-badge-bg);font-size:12.5px;font-weight:800;white-space:nowrap;color:var(--gc-badge-fg)}" +
    ".ted-gc-stage{margin:8px 0;border:1.5px solid var(--gc-border);border-radius:14px;background:var(--gc-surface);overflow:hidden;box-shadow:inset 0 1px 0 color-mix(in srgb,#fff 10%,transparent)}" +
    ".ted-ui .ted-gc .ted-gc-stage-h,.ted-gc-stage-h{display:flex;align-items:center;gap:8px;width:100%;padding:10px 12px;border:0;border-radius:0;background:transparent;color:var(--gc-text);text-align:left;cursor:pointer;font:700 14px/1.3 inherit}" +
    ".ted-gc-stage-h .num{flex:none;width:30px;height:30px;border-radius:8px;display:grid;place-items:center;background:var(--gc-badge-bg);color:var(--gc-badge-fg);font-size:12px;font-weight:800}" +
    ".ted-gc-stage-h .ttl{flex:1;min-width:0;margin:0;font-size:14.5px;font-weight:700}.ted-gc-stage-h .chev{margin-left:auto;opacity:.85;font-weight:800}" +
    ".ted-gc-stage-b{padding:0 12px 12px}.ted-gc-stage.collapsed .ted-gc-stage-b{display:none}" +
    ".ted-gc-sub{display:flex;align-items:center;gap:10px;margin:8px 0;min-height:32px;color:var(--gc-text);cursor:pointer}.ted-gc-sub span{flex:1;min-width:0;overflow-wrap:anywhere;font-weight:600;color:var(--gc-text)}" +
    ".ted-gc input[type=checkbox]{appearance:none;-webkit-appearance:none;flex:none;width:22px;height:22px;margin:0;border:2px solid var(--gc-todo);border-radius:6px;background:transparent;display:grid;place-items:center;cursor:pointer}" +
    ".ted-gc input[type=checkbox]:checked{background:#16a34a url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath fill='none' stroke='%23fff' stroke-width='2.8' stroke-linecap='round' stroke-linejoin='round' d='M3.2 8.2 6.4 11.4 12.8 4.6'/%3E%3C/svg%3E\") center/14px 14px no-repeat;border-color:#22c55e}" +
    ".ted-gc-sub:has(input:checked) span{color:var(--gc-done);text-decoration:line-through;text-decoration-thickness:2px;font-weight:700}" +
    ".ted-gc-sub button,.ted-gc-add,.ted-gc-filters button,.ted-gc-acc-actions button,.ted-gc-file button,.ted-gc-group-h,.ted-gc-cat,.ted-gc-theme-btn,.ted-gc-swatch{cursor:pointer}" +
    ".ted-ui .ted-gc .ted-gc-sub button,.ted-gc-sub button{border:0;background:transparent;color:var(--gc-muted);padding:0 4px;font-weight:800}" +
    ".ted-ui .ted-gc .ted-gc-add,.ted-gc-add{display:block;width:100%;margin-top:8px;height:40px;border-radius:12px;border:1.5px dashed var(--gc-border);background:transparent;color:var(--gc-btn-fg);font:800 13px inherit;padding:0}" +
    ".ted-gc-file{margin-top:8px;padding:10px;border-radius:12px;border:1.5px dashed var(--gc-border);color:var(--gc-muted);font-size:12.5px}" +
    ".ted-ui .ted-gc .ted-gc-file button,.ted-gc-file button{margin-top:6px;border:1.5px solid var(--gc-border);border-radius:999px;background:var(--gc-bg);color:var(--gc-file-fg);padding:7px 12px;font-weight:800}" +
    ".ted-gc-filters,.ted-gc-acc-actions{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 8px}" +
    ".ted-ui .ted-gc .ted-gc-filters button,.ted-ui .ted-gc .ted-gc-acc-actions button,.ted-gc-filters button,.ted-gc-acc-actions button{border:1.5px solid var(--gc-border);border-radius:999px;background:var(--gc-surface);color:var(--gc-btn-fg);padding:6px 10px;font:800 12px inherit}" +
    ".ted-ui .ted-gc .ted-gc-filters button.on,.ted-gc-filters button.on{background:var(--gc-accent);color:var(--gc-on-accent)}" +
    ".ted-gc-group{margin:8px 0;border:1.5px solid var(--gc-border);border-radius:12px;background:var(--gc-surface)}" +
    ".ted-ui .ted-gc .ted-gc-group-h,.ted-gc-group-h{display:flex;width:100%;align-items:center;gap:8px;padding:10px;border:0;border-radius:0;background:transparent;color:var(--gc-text);text-align:left;font:700 14px inherit}" +
    ".ted-gc-item{display:flex;gap:8px;padding:8px 10px;border-top:1px solid var(--gc-border);color:var(--gc-text)}.ted-gc-item .st{flex:none;font-weight:800}" +
    ".ted-gc-item[data-status=done] b{color:var(--gc-done);text-decoration:line-through}" +
    ".ted-gc-catgrid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}" +
    ".ted-ui .ted-gc .ted-gc-cat,.ted-gc-cat{min-width:0;padding:10px 6px;border-radius:12px;background:var(--gc-surface);border:1.5px solid var(--gc-border);color:var(--gc-text);text-align:center;font:700 12px/1.25 inherit;overflow-wrap:break-word}" +
    ".ted-gc-cat.on{box-shadow:0 0 0 1px var(--gc-accent)}.ted-gc-catpanel{margin-top:8px;padding:10px;border-radius:12px;background:var(--gc-surface);border:1.5px solid var(--gc-border);color:var(--gc-text)}" +
    ".ted-gc-call{padding:10px 12px;border-radius:12px;border:1.5px solid var(--gc-border);background:var(--gc-surface)}" +
    ".ted-gc-call.warn{border-color:rgba(245,158,11,.45);color:#fbbf24}.ted-gc-call.info{border-color:rgba(59,130,246,.45);color:#93c5fd}.ted-gc-call.success{border-color:rgba(34,197,94,.45);color:#86efac}" +
    ".ted-gc[data-gc-mode=light] .ted-gc-call.warn{color:#b45309}.ted-gc[data-gc-mode=light] .ted-gc-call.info{color:#1d4ed8}.ted-gc[data-gc-mode=light] .ted-gc-call.success{color:#047857}" +
    ".ted-gc-theme{display:flex;flex-direction:column;align-items:flex-end;gap:6px;margin:-4px 0 10px}" +
    ".ted-ui .ted-gc .ted-gc-theme-btn,.ted-gc-theme-btn{flex:none;width:32px;height:32px;padding:0;border-radius:8px;border:1.5px solid var(--gc-border);background:var(--gc-surface);color:var(--gc-btn-fg);display:grid;place-items:center}" +
    ".ted-gc-theme-btn svg{width:16px;height:16px;display:block}" +
    ".ted-gc-theme-panel{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:6px;max-width:100%;padding:6px;border-radius:12px;background:var(--gc-surface);border:1.5px solid var(--gc-border)}" +
    ".ted-gc-theme-panel[hidden]{display:none}" +
    ".ted-ui .ted-gc .ted-gc-swatch,.ted-gc-swatch{width:20px;height:20px;padding:0;border-radius:50%;border:1.5px solid var(--gc-border);background:var(--gc-swatch,var(--gc-accent))}" +
    ".ted-gc-swatch.on{box-shadow:0 0 0 2px var(--gc-text)}" +
    ".ted-gc-theme-panel input[type=color]{width:28px;height:22px;padding:0;border:1px solid var(--gc-border);border-radius:6px;background:transparent;cursor:pointer}" +
    "@media(max-width:430px){.ted-gc{padding:14px;overflow:hidden}.ted-gc .hero{font-size:36px}.ted-gc-tile,.ted-gc-cat{font-size:11.5px;padding:9px 4px}.ted-gc-grid,.ted-gc-catgrid{gap:6px}.ted-gc-sub{gap:8px}.ted-gc input[type=checkbox]{width:21px;height:21px}}";

  /* ---- token of the CRM session (same browser) ---- */
  function token() {
    if (window.ND && window.ND.token && window.ND.user) return window.ND.token().catch(function () { return ""; });
    var s = null; try { s = JSON.parse(localStorage.getItem(SB_KEY_STORE) || "null"); } catch (e) {}
    if (!s || !s.access_token) return Promise.resolve("");
    if (!s.expires_at || s.expires_at * 1000 > Date.now() + 60000) return Promise.resolve(s.access_token);
    return withSb(function () { return fetch(SB_URL + "/auth/v1/token?grant_type=refresh_token", { method: "POST", headers: { apikey: SB_KEY, "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: s.refresh_token }) }); })
      .then(function (r) { return r.ok ? r.json() : null; }).then(function (n) {
        if (!n || !n.access_token) return "";
        try { localStorage.setItem(SB_KEY_STORE, JSON.stringify(Object.assign({}, s, n, { expires_at: Math.floor(Date.now() / 1000) + (n.expires_in || 3600) }))); } catch (e) {}
        return n.access_token;
      }).catch(function () { return ""; });
  }
  /* any=true (агентът в n8n): и други файлове (Word, Excel, аудио…) минават както са, вместо да се изпуснат */
  function audioMimeOf(f) {
    var t = String(f && f.type || "").split(";")[0].toLowerCase();
    if (/^video\//.test(t)) return "";
    if (/^audio\//.test(t)) return t;
    var ext = ((/\.([a-z0-9]{1,6})$/i.exec(f && f.name || "") || [])[1] || "").toLowerCase();
    return { wav: "audio/wav", mp3: "audio/mpeg", m4a: "audio/mp4", ogg: "audio/ogg", webm: "audio/webm" }[ext] || "";
  }
  function videoMimeOf(f) {
    var t = String(f && f.type || "").split(";")[0].toLowerCase();
    if (/^video\/(mp4|webm|quicktime)$/.test(t)) return t;
    if (/^(audio|image)\//.test(t)) return "";
    var ext = ((/\.([a-z0-9]{1,6})$/i.exec(f && f.name || "") || [])[1] || "").toLowerCase();
    if (t && t !== "application/octet-stream") return "";
    return { mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: t === "video/webm" ? "video/webm" : "" }[ext] || "";
  }
  var DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  var XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  var PPTX_MIME = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
  var DOCX_BATCH = 1800000; // локален бюджет за base64 при DOCX, преди обвивката на заявката
  var DOC_MIME = /^(text\/(plain|markdown|csv)|application\/csv|application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document|application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet|application\/vnd\.openxmlformats-officedocument\.presentationml\.presentation)$/;
  var DOC_EXT_MIME = { txt: "text/plain", md: "text/markdown", csv: "text/csv", docx: DOCX_MIME, xlsx: XLSX_MIME, pptx: PPTX_MIME, pdf: "application/pdf" };
  function isDocx(f) { return /\.docx$/i.test(f.name || "") || f.type === DOCX_MIME; }
  function chatDocMime(f) {
    var mime = String(f && f.type || "").split(";")[0].trim().toLowerCase();
    if (DOC_MIME.test(mime) || mime === "application/pdf") return mime;
    var ext = ((/\.([a-z0-9]{1,6})$/i.exec(f && f.name || "") || [])[1] || "").toLowerCase();
    if ((!mime || mime === "application/octet-stream") && DOC_EXT_MIME[ext]) return DOC_EXT_MIME[ext];
    return "";
  }
  function isChatDoc(f) { return !!chatDocMime(f) && chatDocMime(f) !== "application/pdf"; }
  // Предварителна проверка на ZIP структурата. Сървърът проверява съдържанието.
  function docxContainer(data, size) {
    var s = atob(data), end = s.lastIndexOf("PK\x05\x06");
    function u16(i) { return s.charCodeAt(i) + 256 * s.charCodeAt(i + 1); }
    function u32(i) { return u16(i) + 65536 * u16(i + 2); }
    if (s.length !== size || !s.startsWith("PK\x03\x04") || end < 0 || end + 22 + u16(end+20) !== size) return false;
    var at = u32(end+16), count = u16(end+10), needed = new Set(["[Content_Types].xml","_rels/.rels","word/document.xml"]);
    if (at + u32(end+12) !== end || u32(end+4) || count !== u16(end+8)) return false;
    for (var i=0; i<count; i++) {
      if (s.slice(at,at+4) !== "PK\x01\x02" || (u16(at+8) & 1)) return false;
      var n = u16(at+28), name = s.slice(at+46,at+46+n), local = u32(at+42);
      if (s.slice(local,local+4) !== "PK\x03\x04" || s.slice(local+30,local+30+n) !== name ||
          local+30+n+u16(local+28)+u32(at+20) > u32(end+16) || /vbaProject\.bin$/i.test(name)) return false;
      if (u32(at+20) && u32(at+24) && [0,8].includes(u16(at+10))) needed.delete(name);
      at += 46+n+u16(at+30)+u16(at+32);
    }
    return at === end && !needed.size;
  }
  function fileData(f, any, side, word) {
    return new Promise(function (ok) {
      var r = new FileReader();
      if (word) r.onabort = function () { ok(null); };
      r.onload = function () {
        var raw = { name: f.name, mime: f.type || "application/octet-stream", data: String(r.result).split(",")[1] };
        if (word) {
          if (!/\.docx$/i.test(f.name) || !["",DOCX_MIME,"application/octet-stream","application/zip"].includes(f.type || "")) return ok(null);
          try { raw.mime = DOCX_MIME; return ok(docxContainer(raw.data, f.size) ? raw : null); }
          catch (_) { return ok(null); }
        }
        var am = audioMimeOf(f); if (am) { raw.mime = am; return ok(raw); }
        var vm = videoMimeOf(f); if (vm) { raw.mime = vm; return ok(raw); }
        var dm = chatDocMime(f); if (dm && dm !== "application/pdf") { raw.mime = dm; return ok(raw); }
        if (f.type === "application/pdf" || /^video\//.test(f.type) || (any && !/^image\//.test(f.type))) return ok(raw);
        var im = new Image(); im.onload = function () { var k = Math.min(1, (side || 1400) / Math.max(im.width, im.height)), c = document.createElement("canvas"); c.width = im.width * k; c.height = im.height * k; c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); ok({ name: f.name, mime: "image/jpeg", data: c.toDataURL("image/jpeg", .85).split(",")[1] }); };
        im.onerror = function () { ok(any ? raw : null); }; im.src = r.result;
      };
      r.onerror = function () { ok(null); }; r.readAsDataURL(f);
    });
  }
  /* history: [{role:'user'|'assistant', text, files?}] -> {ok,text,actions,staff} */
  /* ---- настройки на чата (пазят се за този брокер в браузъра) ---- */
  var PREF_KEY = "nd-ted-prefs", DEFP = { voice: "male", autoSpeak: "voice", style: "calm", model: "", n8nModel: "", onyxEffort: "light", theme: "light", big: false, enterSend: true, showActions: true, dictAuto: true, keepHist: true };
  var prefs = (function () { try { return Object.assign({}, DEFP, JSON.parse(localStorage.getItem(PREF_KEY) || "{}")); } catch (e) { return Object.assign({}, DEFP); } })();
  if (!prefs.effort6) {
    var oldEffort = String(prefs.onyxEffort || "");
    if (prefs.modelBadge === "obsidian") prefs.onyxEffort = "ultra";
    else prefs.onyxEffort = ({ basic: "light", pro: "medium", ultra: "high", ultracode: "xhigh", light: "light", medium: "medium", high: "high", xhigh: "xhigh", max: "max" })[oldEffort] || "light";
    if (prefs.onyxEffort === "ultra") prefs.modelBadge = "obsidian";
    prefs.effort6 = true;
    try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) {}
  }
  try { var oldM = localStorage.getItem("nd-ted-model"); if (oldM && !prefs.model) prefs.model = oldM; } catch (e) {}
  /* еднократно: в чата се избират само нашият Onyx и агентите от n8n. Старият избран модел отпада и отговаря Onyx (с една бележка под
     първия отговор); който е избрал агент от n8n, остава на него */
  if (!prefs.onyx1) {
    if (isOnyx(prefs.model)) prefs.model = "";
    if (prefs.model === "n8n") prefs.crmEngine = "n8n";
    else if (prefs.crmEngine !== "n8n" && ((prefs.free1 && prefs.model) || prefs.crmEngine === "chatgpt")) prefs.oldModel = true;
    if (prefs.crmEngine === "chatgpt") prefs.crmEngine = "site";
    prefs.model = ""; prefs.onyx1 = true;
    try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); localStorage.removeItem("nd-ted-model"); } catch (e) {}
  }
  var modelId = prefs.model || "";
  function savePrefs() { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) {} if (window.ND && window.ND.setPref && window.ND.user) { try { window.ND.setPref("ted:" + window.ND.user.id, prefs).catch(function () {}); } catch (e) {} } }
  function applyPrefs() { if (win) win.classList.toggle("big", !!prefs.big); modelId = prefs.model || ""; }
  var VOICES = [
    { id: "male", name: "Мъжки – спокоен", note: "сегашният глас на DeepShark", g: "Charon" },
    { id: "female", name: "Женски – мек", note: "топъл, спокоен, същият начин на изразяване", g: "Achernar" },
    { id: "female2", name: "Женски – гладък", note: "по-плътен и уверен", g: "Despina" },
    { id: "male2", name: "Мъжки – енергичен", note: "по-бодър и бърз", g: "Puck" }
  ];
  var STYLES = [["calm", "Спокоен и топъл"], ["brief", "Кратък и делови"], ["slow", "Бавен и ясен (за диктовка на клиент)"]];
  /* моделите на агента в n8n – всички с едни и същи инструменти (crm_tools); Groq е постоянният по подразбиране.
     id "groq-llama" остава за съвместимост: Groq спря Llama 4 на 17.07.2026, в n8n на негово място е qwen/qwen3.8-27b */
  var N8N_MODELS = [["groq-llama", "Groq Qwen 3.8", "безплатен"], ["groq", "Groq GPT-OSS 120B", "безплатен"], ["gemini", "Gemini", "безплатен"], ["gpt", "ChatGPT", "платен · кредитите в n8n"], ["claude", "Claude", "платен · кредитите в n8n"]];
  function n8nModelId() { var v = prefs.n8nModel; return N8N_MODELS.some(function (m) { return m[0] === v; }) ? v : "groq-llama"; }
  function n8nModelName() { var id = n8nModelId(); return N8N_MODELS.filter(function (m) { return m[0] === id; })[0][1]; }
  /* нашият модел – името се показва цяло навсякъде, също и на бутона в чата */
  var ONYX_ID = "onyx-7.3", ONYX_NAME = "Onyx 7.3";
  var ONYX = { id: ONYX_ID, name: ONYX_NAME, note: "нашият модел на нашия сървър · клиенти, имоти, календар, документи", provider: "onyx", vision: true, pdf: true };
  var OLD_MODEL_NOTE = "Избраният преди модел вече не се предлага – отговори " + ONYX_NAME + ".";
  /* записан избор на Onyx: по код или по име, и с пояснение в скоби, каквото името имаше преди */
  function isOnyx(id) { return /^onyx[ -]7\.3(\s*\([^)]*\))?$/i.test(String(id || "").trim()); }
  /* усилие на мислене: шест Codex нива light/medium/high/xhigh/max/ultra; старите basic/pro/ultracode/obsidian остават псевдоними */
  var LEVELS = [["light", "Light", "Бързи отговори и леки задачи"], ["medium", "Medium", "Балансирано мислене за всеки ден"], ["high", "High", "Дълбок анализ и многостъпкови задачи"], ["xhigh", "Extra High", "Много дълбоко мислене и проверка на код"], ["max", "Max", "Максимална дълбочина за един агент"]];
  var EFFORT_STOPS = LEVELS.concat([["ultra", "Ultra", "Obsidian 7.1 · върхова паралелна мощност"]]);
  var EFFORT_ALIAS = { light: "light", basic: "light", medium: "medium", pro: "medium", high: "high", xhigh: "xhigh", ultracode: "xhigh", max: "max", ultra: "ultra", obsidian: "ultra" };
  function canonEffort(id) { return EFFORT_ALIAS[String(id || "")] || "light"; }
  function pillMarkHtml() {
    return '<span class="nda-lv-mark" aria-hidden="true"><svg viewBox="0 0 12 12" width="10" height="10"><circle cx="6" cy="6" r="3.1" fill="currentColor"/></svg></span>';
  }
  function levelOf(id) { var c = canonEffort(id); return EFFORT_STOPS.filter(function (l) { return l[0] === c; })[0] || LEVELS[0]; }
  function level() { return modelBadge() === "obsidian" ? "ultra" : canonEffort(prefs.onyxEffort); }
  function levelName() { return levelOf(level())[1]; }
  function apiEffort() { return level(); }
  function effortSlow() { return /^(high|xhigh|max|ultra)$/.test(level()); }
  function effortIndex() {
    var id = level(), i;
    for (i = 0; i < EFFORT_STOPS.length; i++) if (EFFORT_STOPS[i][0] === id) return i;
    return 0;
  }
  function effortStop(i) { return EFFORT_STOPS[Math.max(0, Math.min(5, i | 0))] || LEVELS[0]; }
  function modelBadge() { return prefs.modelBadge === "obsidian" || canonEffort(prefs.onyxEffort) === "ultra" ? "obsidian" : "onyx"; }
  function setLevel(id) {
    var c = canonEffort(id);
    prefs.onyxEffort = c;
    prefs.modelBadge = c === "ultra" ? "obsidian" : "onyx";
    savePrefs();
    [].forEach.call(document.querySelectorAll(".nda-lv"), paintLevel); paintOpenEffort();
    var route = foot && foot.querySelector(".nda-chat-route"); if (route && route.repaint) route.repaint();
  }
  function paintLevel(b) {
    var chip = b.querySelector("b");
    var ultra = modelBadge() === "obsidian" && !isN8n();
    var purple = !isN8n() && (ultra || level() === "max");
    b.classList.add("nda-lv-btn");
    b.classList.toggle("nda-lv-purple", purple);
    b.classList.toggle("nda-lv-ultra", ultra);
    [].forEach.call(b.querySelectorAll("img, .nda-lv-face, .nda-mascot-wrap, .nda-ice-stage"), function (el) { el.remove(); });
    if (!b.querySelector(".nda-lv-mark")) b.insertAdjacentHTML("afterbegin", pillMarkHtml());
    if (chip) chip.textContent = isN8n() ? n8nModelName() : (ultra ? "Ultra" : levelName());
    b.title = ultra ? "Obsidian 7.1 · Ultra" : ONYX_NAME + " · " + levelName(); b.setAttribute("aria-label", b.title);
  }
  function closeLevels(focus) {
    var l = document.querySelector(".nda-lvs"), b = document.querySelector('.nda-lv[aria-expanded="true"]');
    if (l) l.remove(); if (b) { b.setAttribute("aria-expanded", "false"); if (focus) b.focus({ preventScroll: true }); }
  }
  function paintOpenEffort() {
    var l = document.querySelector(".nda-lvs");
    if (l && l._paintEffort) l._paintEffort(effortIndex(), true);
  }
  /* c – редът на полето (.nda-c); show=false скрива бутона: при агент от n8n няма нива */
  function levelButton(c, show) {
    if (!c) return;
    var b = c.querySelector(".nda-lv");
    if (!b) {
      b = document.createElement("button"); b.type = "button"; b.className = "nda-lv nda-lv-btn"; b.innerHTML = "<span><b></b>" + I.chev + "</span>";
      b.setAttribute("aria-haspopup", "dialog"); b.setAttribute("aria-expanded", "false");
      /* натискането не мести фокуса: иначе полето се преподрежда под пръста и докосването се губи */
      b.onmousedown = function (e) { e.preventDefault(); };
      b.onclick = function (e) { e.stopPropagation(); if (b.getAttribute("aria-expanded") === "true") closeLevels(); else openLevels(b, c, !e.detail); };
      c.insertBefore(b, c.querySelector("textarea").nextSibling);
    }
    if (b.hidden === !show && b.title) return;
    b.hidden = !show; paintLevel(b); if (!show) closeLevels();
  }
  function effortFromClientX(track, clientX) {
    var r = track.getBoundingClientRect();
    var t = r.width ? (clientX - r.left) / r.width : 0;
    return Math.max(0, Math.min(5, t * 5));
  }
  function paintEffortPop(l, value, snap) {
    var nearest = Math.round(Math.max(0, Math.min(5, value)));
    var stop = effortStop(nearest), pct = (Math.max(0, Math.min(5, value)) / 5) * 100;
    var slider = l.querySelector(".nda-effort-slider"), fill = l.querySelector(".nda-effort-fill"), thumb = l.querySelector(".nda-effort-thumb");
    var name = l.querySelector(".nda-effort-name"), desc = l.querySelector(".nda-effort-desc");
    var head = l.querySelector(".nda-effort-head");
    l.setAttribute("data-effort", String(nearest));
    l.classList.toggle("nda-effort-purple", nearest >= 4);
    l.classList.toggle("nda-effort-ultra", nearest === 5);
    l.classList.toggle("nda-effort-snap", !!snap);
    if (head) head.textContent = nearest === 5 ? "Усилие на мислене · Obsidian 7.1" : "Усилие на мислене · " + ONYX_NAME;
    if (name) name.textContent = stop[1];
    if (desc) desc.textContent = stop[2];
    if (slider) { slider.setAttribute("aria-valuenow", String(nearest)); slider.setAttribute("aria-valuetext", stop[1]); }
    if (fill) fill.style.width = pct + "%";
    if (thumb) thumb.style.left = pct + "%";
    [].forEach.call(l.querySelectorAll(".nda-effort-lab"), function (lab, i) {
      lab.classList.toggle("on", i === nearest);
      lab.setAttribute("aria-current", i === nearest ? "true" : "false");
    });
    [].forEach.call(l.querySelectorAll(".nda-effort-dot"), function (dot, i) { dot.classList.toggle("on", i <= nearest); });
  }
  function applyEffortIndex(i, snap) {
    var stop = effortStop(i);
    setLevel(stop[0]);
    var l = document.querySelector(".nda-lvs");
    if (l) paintEffortPop(l, effortIndex(), snap !== false);
  }
  function openLevels(b, c, keys) {
    closeLevels(); var l = document.createElement("div"), start = effortIndex();
    l.className = "nda-lvs nda-lux-sheet nda-effort-pop"; l.setAttribute("role", "dialog"); l.setAttribute("aria-label", "Усилие на мислене");
    l.innerHTML = '<div class="g nda-effort-head">Усилие на мислене · ' + ONYX_NAME + "</div>" +
      '<div class="nda-effort-preview"><div class="nda-effort-copy"><b class="nda-effort-name"></b><small class="nda-effort-desc"></small></div></div>' +
      '<div class="nda-effort-slider" role="slider" aria-valuemin="0" aria-valuemax="5" aria-valuenow="' + start + '" tabindex="0" aria-label="Усилие на мислене">' +
      '<div class="nda-effort-track"><div class="nda-effort-fill"></div><div class="nda-effort-dots">' + EFFORT_STOPS.map(function () { return '<i class="nda-effort-dot"></i>'; }).join("") + '</div><div class="nda-effort-thumb"></div></div>' +
      '<div class="nda-effort-labels">' + EFFORT_STOPS.map(function (x, i) { return '<button type="button" class="nda-effort-lab" data-stop="' + i + '" data-lv="' + x[0] + '">' + x[1] + "</button>"; }).join("") + "</div></div>";
    l._paintEffort = function (value, snap) { paintEffortPop(l, value, snap); };
    var slider = l.querySelector(".nda-effort-slider"), track = l.querySelector(".nda-effort-track"), drag = null;
    function liveTo(clientX) {
      var v = effortFromClientX(track, clientX), n = Math.round(v);
      paintEffortPop(l, v, false);
      if (effortStop(n)[0] !== level()) applyEffortIndex(n, false);
      else paintEffortPop(l, v, false);
    }
    slider.addEventListener("pointerdown", function (e) {
      if (e.button && e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      drag = e.pointerId; l.classList.add("nda-effort-drag");
      try { slider.setPointerCapture(e.pointerId); } catch (x) {}
      liveTo(e.clientX); slider.focus({ preventScroll: true });
    });
    slider.addEventListener("pointermove", function (e) {
      if (drag !== e.pointerId) return;
      e.preventDefault(); liveTo(e.clientX);
    });
    function endDrag(e) {
      if (drag == null || (e && e.pointerId !== drag)) return;
      drag = null; l.classList.remove("nda-effort-drag");
      applyEffortIndex(Math.round(effortFromClientX(track, e && e.clientX != null ? e.clientX : track.getBoundingClientRect().left + (effortIndex() / 5) * track.getBoundingClientRect().width)), true);
    }
    slider.addEventListener("pointerup", endDrag);
    slider.addEventListener("pointercancel", endDrag);
    l.onclick = function (e) {
      var lab = e.target.closest("[data-stop]");
      if (lab) { e.preventDefault(); applyEffortIndex(+lab.getAttribute("data-stop"), true); }
    };
    slider.addEventListener("keydown", function (e) {
      var k = { ArrowRight: 1, ArrowLeft: -1, ArrowUp: 1, ArrowDown: -1 }[e.key];
      if (!k) return;
      e.preventDefault(); applyEffortIndex(effortIndex() + k, true);
    });
    c.parentNode.appendChild(l); b.setAttribute("aria-expanded", "true");
    paintEffortPop(l, start, true);
    if (keys) slider.focus({ preventScroll: true });
  }
  document.addEventListener("click", function (e) { if (!e.target.closest || (!e.target.closest(".nda-lvs") && !e.target.closest(".nda-lv"))) closeLevels(); });
  window.addEventListener("keydown", function (e) { if (e.key === "Escape" && document.querySelector(".nda-lvs")) { e.stopImmediatePropagation(); closeLevels(true); } }, true);
  /* честно за чакането: High, Extra High, Max и Ultra мислят с минути; на Light и Medium се казва едва когато отговорът се забави */
  function waitNote(w) {
    var slow = effortSlow();
    if (slow) w.textContent = "Мисля на ниво " + levelName() + " – може да отнеме до 8 минути";
    else setTimeout(function () { if (w.isConnected && w.classList.contains("wait")) w.textContent = "Още мисля – понякога отнема няколко минути"; }, 30000);
  }
  function waitLabel(status) { return status === "queued" ? "В опашка…" : "Мисля…"; }
  var ONYX_OFF = "Onyx 7.3 още не е настроен на сървъра – изберете агент от групата „Агенти n8n“.";
  var models = null, onyxOff = "";
  /* сървърът връща само нашия модел; ако не е настроен – празен списък и съобщение, което стои под името му в менюто */
  function loadModels() {
    if (models) return Promise.resolve(models);
    return token().then(function (tk) { return fetch("/api/assistant", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tk }, body: JSON.stringify({ action: "models" }) }); })
      .then(function (r) { return r.json(); }).then(function (j) {
        var own = ((j && j.models) || []).filter(function (m) { return m && m.id === ONYX_ID; })[0], st = j && j.onyx;
        onyxOff = !own && st && st.configured === false ? String(st.message || ONYX_OFF) : "";
        models = [Object.assign({}, ONYX, own && own.note ? { note: own.note } : {}, own ? { vision: !!own.vision, pdf: !!own.pdf } : {})];
        return models;
      }).catch(function () { return [ONYX]; }); /* без връзка – пита пак при следващото отваряне на менюто */
  }
  function curModel() { return (models || [])[0] || ONYX; }
  function setModel(id, quiet) {
    prefs.model = id || ""; modelId = prefs.model; savePrefs();
    var m = curModel(); if (!quiet) add("bot", "Избран модел: <b>" + esc(m.name) + "</b>" + (m.note ? " – " + esc(m.note) : ""));
  }
  var setTab = "voice";
  var PC_SETUP_URL = "https://github.com/miroslavkunev7-design/imotinadezhda/releases/latest/download/Ted-Setup-x64.exe";
  var MAC_SETUP_URL = "https://github.com/miroslavkunev7-design/imotinadezhda/releases/latest/download/Ted-Mac.dmg"; /* 0.1.8: Тед за Mac */
  var TED_WEB_INSTALL_URL = "/mobile/ted/?install=1"; /* 0.1.14: уеб Тед с картичка „Добави на началния екран“ (iPhone/iPad/Android) */
  function renderSettings() {
    var sb = win.querySelector(".nda-set");
    var TABS = [["voice", "Глас", I.spk], ["model", "Модел", "🧠"], ["chat", "Чат", "💬"], ["dict", "Диктовка", "🎤"]];
    if (inCrmPath()) TABS.push(["pc", "Пълна версия", "💻"]);
    var sw = function (k, t, sub) { return '<div class="nda-sw' + (prefs[k] ? " on" : "") + '" data-sw="' + k + '" role="switch" aria-checked="' + !!prefs[k] + '"><div>' + t + (sub ? "<small>" + sub + "</small>" : "") + '</div><span class="tg"></span></div>'; };
    var html = '<div class="sh"><b>Настройки на чата</b><button type="button" class="nda-x" data-sx aria-label="Затвори настройките">' + I.x + "</button></div>" +
      '<div class="nda-tabs">' + TABS.map(function (t) { return '<button type="button" data-st="' + t[0] + '"' + (setTab === t[0] ? ' class="on"' : "") + ">" + (t[2].length > 2 ? t[2] : "<span>" + t[2] + "</span>") + t[1] + "</button>"; }).join("") + "</div><div class=\"nda-sb\">";
    if (setTab === "voice") {
      html += '<div class="nda-sec"><h4>' + I.spk + "Глас на DeepShark</h4><p>Същият начин на изразяване, различен тембър. Натиснете ▶, за да чуете.</p>" +
        VOICES.map(function (v) { return '<button type="button" class="nda-opt' + (prefs.voice === v.id ? " on" : "") + '" data-voice="' + v.id + '"><i></i><span class="d">' + esc(v.name) + "<small>" + esc(v.note) + '</small></span><span class="pl" data-play="' + v.id + '" title="Чуй">' + I.spk + "</span></button>"; }).join("") + "</div>" +
        '<div class="nda-sec"><h4>Стил на говорене</h4>' + STYLES.map(function (x) { return '<button type="button" class="nda-opt' + (prefs.style === x[0] ? " on" : "") + '" data-style="' + x[0] + '"><i></i><span class="d">' + x[1] + "</span></button>"; }).join("") + "</div>" +
        '<div class="nda-sec"><h4>Кога да говори</h4>' + [["voice", "Само след гласов въпрос"], ["always", "Чете всеки отговор на глас"], ["never", "Никога – само бутона ▶"]].map(function (x) { return '<button type="button" class="nda-opt' + (prefs.autoSpeak === x[0] ? " on" : "") + '" data-auto="' + x[0] + '"><i></i><span class="d">' + x[1] + "</span></button>"; }).join("") + "</div>";
    } else if (setTab === "model") {
      var viaN = isN8n(), own = curModel();
      html += '<div class="nda-sec"><h4>Модел</h4><p>Активен: <b>' + esc(viaN ? "n8n · " + n8nModelName() : own.name) + "</b>. Всички модели работят с едни и същи инструменти – клиенти, имоти, огледи, имейли, документи и преводи. Изборът се помни и се сменя и от името на модела в чата.</p>" +
        '<button type="button" class="nda-opt' + (viaN ? "" : " on") + '" data-m="' + ONYX_ID + '"><i></i><span class="d">' + esc(own.name) + "<small>" + esc(onyxOff || own.note) + "</small></span><em>Onyx</em></button></div>" +
        (viaN ? "" : '<div class="nda-sec"><h4>Усилие на мислене · ' + ONYX_NAME + "</h4>" + EFFORT_STOPS.map(function (x) { return '<button type="button" class="nda-opt' + (level() === x[0] ? " on" : "") + '" data-lv="' + x[0] + '"><i></i><span class="d">' + x[1] + "<small>" + x[2] + "</small></span></button>"; }).join("") + "</div>") +
        '<div class="nda-sec"><h4>Агенти n8n</h4>' +
        N8N_MODELS.map(function (m) { return '<button type="button" class="nda-opt' + (viaN && n8nModelId() === m[0] ? " on" : "") + '" data-n8nm="' + m[0] + '"><i></i><span class="d">' + esc(m[1]) + "<small>" + esc(m[2]) + "</small></span><em>" + (/^groq/.test(m[0]) ? "Groq" : m[0] === "gemini" ? "Google" : m[0] === "gpt" ? "OpenAI" : "Anthropic") + "</em></button>"; }).join("") + "</div>";
    } else if (setTab === "chat") {
      html += '<div class="nda-sec"><h4>Чат</h4>' + sw("big", "По-едри букви", "по-четливо на телефон") + sw("enterSend", "Enter изпраща", "Shift+Enter – нов ред") + sw("showActions", "Показвай какво е направил", "списък с изпълнените действия под отговора") + sw("keepHist", "Помни разговора между страниците", "историята се пази за сесията") + "</div>" +
        '<div class="nda-sec"><h4>История</h4><button type="button" class="nda-opt" data-clear><i></i><span class="d">Изчисти разговора<small>започва на чисто</small></span></button></div>';
    } else if (setTab === "pc") {
      /* „Тед за Windows“ и (0.1.8) „Тед за Mac“ – отделна програма; влиза се със същия акаунт като в CRM. Връзките сочат към последната издадена версия. */
      var ua = navigator.userAgent, isWin = /Windows/i.test(ua), isMac = /Macintosh|Mac OS X/i.test(ua) && !(navigator.maxTouchPoints > 1);
      /* 0.1.14: „Тед за iPhone/iPad“ и Android – уеб Тед (/mobile/ted/) като приложение на началния екран; връзката отваря Тед с картичка с указанията (install.js). */
      var isIos = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1), isAndroid = /Android/i.test(ua);
      var iosA = '<a class="nda-opt nda-pc" href="' + TED_WEB_INSTALL_URL + '"><span class="d">Добави на iPhone / iPad<small>DeepShark като приложение на началния екран · Safari → „Споделяне“ → „Добави към Начален екран“</small></span><em>Apple</em></a>';
      var iosP = "<p><b>iPhone / iPad:</b> натиснете бутона – DeepShark се отваря и показва стъпките: „Споделяне“ (квадрат със стрелка) → „Добави към Начален екран“ → „Добави“. После DeepShark се пуска от иконката, без лентата на браузъра, с вашия акаунт.</p>";
      var andA = '<a class="nda-opt nda-pc" href="' + TED_WEB_INSTALL_URL + '"><span class="d">Добави на Android<small>Chrome: „Инсталиране на приложение“ / „Добавяне към началния екран“</small></span><em>Android</em></a>';
      var winA = '<a class="nda-opt nda-pc" href="' + PC_SETUP_URL + '" target="_blank" rel="noopener"><span class="d">Инсталирай за Windows<small>Ted-Setup-x64.exe · Windows 10/11</small></span><em>.exe</em></a>';
      var macA = '<a class="nda-opt nda-pc" href="' + MAC_SETUP_URL + '" target="_blank" rel="noopener"><span class="d">Инсталирай за Mac<small>Ted-Mac.dmg · Intel и Apple Silicon · macOS 13 Ventura и по-нови</small></span><em>.dmg</em></a>';
      var winP = "<p>При първо стартиране Windows може да покаже „Windows защити компютъра ви“ – изберете „Повече информация“ → „Изпълни въпреки това“.</p>";
      var macP = "<p><b>Mac – първо пускане:</b> отворете Ted-Mac.dmg и плъзнете Ted Imoti Nadezhda в Applications (не я пускайте от прозореца на диска). Отворете я от Applications – Mac казва „Apple cannot check it…“ → натиснете Done / OK. После  → System Settings → Privacy &amp; Security → най-долу при „Ted Imoti Nadezhda was blocked“ натиснете „Open Anyway“ → паролата на Mac → „Open“. Само веднъж – после се отваря нормално, както на Windows.</p>" +
        "<p style=\"opacity:.85\">Ако „Open Anyway“ не се появи: Terminal → <code>xattr -dr com.apple.quarantine \"/Applications/Ted Imoti Nadezhda.app\"</code> → Enter, после отворете програмата.</p>";
      html += '<div class="nda-sec"><h4>💻 DeepShark за компютър – пълна версия</h4><p>Отделна програма за Windows и Mac. Влизате със същия имейл или телефон и парола като в CRM и работите със същите клиенти, имоти, договори и документи според вашите права.</p>' +
        (isMac ? macA + macP + winA : isWin ? winA + winP + macA : "<p><b>Програмата е за компютър (Windows или Mac).</b> Отворете CRM на компютъра и изберете ⚙ → „Пълна версия“, за да я изтеглите.</p>" + winA + macA) + "</div>" +
        '<div class="nda-sec"><h4>📱 DeepShark на телефона – на началния екран</h4><p>Същият DeepShark с вашия акаунт, като отделно приложение на iPhone, iPad и Android – без изтегляне от магазин.</p>' +
        (isIos ? iosA + iosP + andA : isAndroid ? andA + iosA : iosA + iosP + andA) + "</div>";
    } else {
      html += '<div class="nda-sec"><h4>Диктовка</h4><p>Микрофонът в чата и във всяко поле за бележка разпознава дословно на български.</p>' + sw("dictAuto", "Изпращай гласовия въпрос веднага", "иначе първо виждате текста и го пращате вие") + "</div>" +
        '<div class="nda-sec"><h4>Бележки</h4><p>Във всяка графа за бележка/описание в CRM има микрофон – докоснете, говорете, докоснете пак; текстът се добавя при курсора.</p></div>';
    }
    html += "</div>";
    sb.innerHTML = html;
    sb.onclick = function (e) {
      var t;
      if (e.target.closest("[data-sx]")) { sb.hidden = true; win.querySelector(".nda-gear").classList.remove("on"); return; }
      if ((t = e.target.closest("[data-st]"))) { setTab = t.getAttribute("data-st"); renderSettings(); return; }
      if ((t = e.target.closest("[data-play]"))) { e.stopPropagation(); previewVoice(t.getAttribute("data-play"), t); return; }
      if ((t = e.target.closest("[data-voice]"))) { prefs.voice = t.getAttribute("data-voice"); savePrefs(); renderSettings(); return; }
      if ((t = e.target.closest("[data-style]"))) { prefs.style = t.getAttribute("data-style"); savePrefs(); renderSettings(); return; }
      if ((t = e.target.closest("[data-auto]"))) { prefs.autoSpeak = t.getAttribute("data-auto"); savePrefs(); renderSettings(); return; }
      if ((t = e.target.closest("[data-n8nm]"))) { pickN8nModel(t.getAttribute("data-n8nm")); renderSettings(); return; }
      if ((t = e.target.closest("[data-m]"))) { pickOnyx(); renderSettings(); return; }
      if ((t = e.target.closest("[data-lv]"))) { setLevel(t.getAttribute("data-lv")); renderSettings(); return; }
      if ((t = e.target.closest("[data-sw]"))) { var k = t.getAttribute("data-sw"); prefs[k] = !prefs[k]; savePrefs(); applyPrefs(); renderSettings(); return; }
      if (e.target.closest("[data-clear]")) { hist = []; save(); try { N8N_SID = crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2); localStorage.setItem("nd-ted-n8n-sid", N8N_SID); } catch (x) {} list.innerHTML = ""; sb.hidden = true; win.querySelector(".nda-gear").classList.remove("on"); add("bot", "Разговорът е изчистен."); return; }
    };
  }
  function voiceOf(id) { return VOICES.filter(function (v) { return v.id === id; })[0] || VOICES[0]; }
  function previewVoice(id, btn) {
    var v = voiceOf(id); btn.style.opacity = ".5";
    token().then(function (tk) { return fetch("/api/tts", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tk }, body: JSON.stringify({ text: "Здравейте, аз съм DeepShark – асистентът на Имоти Надежда. С този глас ще ви чета отговорите.", voice: v.g, style: prefs.style, provider: "onyx", language: "bg" }) }); })
      .then(function (r) { if (!r.ok) throw new Error("tts"); return r.blob(); })
      .then(function (bl) { if (!player) player = new Audio(); player.src = URL.createObjectURL(bl); return player.play(); })
      .catch(function () { try { var u = new SpeechSynthesisUtterance("Здравейте, аз съм DeepShark."); u.lang = "bg-BG"; speechSynthesis.speak(u); } catch (e) {} })
      .then(function () { btn.style.opacity = ""; });
  }
  /* вашият агент в n8n (същият като в публичния сайт): текстът отива към webhook-а, n8n ползва /api/tools с токена на брокера */
  /* агентът в n8n се показва само когато сървърът каже, че потокът работи; webhook URL остава само на сървъра */
  var N8N_SID = (function () { try { var k = "nd-ted-n8n-sid", v = localStorage.getItem(k); if (!v) { v = (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)); localStorage.setItem(k, v); } return v; } catch (e) { return "s" + Date.now(); } })();
  /* прикачени файлове и глас към агента (само за влезли служители): качват се в nd-files/ted-chat/<гггг-мм>/ (както bank.html),
     получават линк за 7 дни и отиват към n8n в блок [ATTACHMENTS] в текста + поле "attachments" */
  var CHAT_MAX_FILES = 8;   /* превод, PDF и запис на файлове в CRM чата; за анализ от модела – до 3 */
  var N8N_MAX_FILES = 6, N8N_MAX_MB = 20, ATT_RE = /\n*\[ATTACHMENTS\][\s\S]*?\[\/ATTACHMENTS\]\n*/g;
  var AUTO_TXT = /^(\(гласово съобщение\)|Анализирай прикачените файлове\.)$/;
  var EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "application/pdf": "pdf", "audio/webm": "webm", "audio/mp4": "m4a", "audio/aac": "aac", "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/wav": "wav", "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov" };
  function isN8n() { return !!(skill && skill.id === "n8n"); }
  function kindOf(m) { return /^image\//.test(m) ? "image" : m === "application/pdf" ? "pdf" : /^audio\//.test(m) ? "audio" : /^video\//.test(m) ? "video" : "file"; }
  function uErr(msg) { var e = new Error(msg); e.user = true; return e; }
  function b64Blob(data, mime) { var bin = atob(data), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type: mime }); }
  function upFile(tok, f, refreshed) {
    var mime = f.mime || "application/octet-stream", d = new Date(), kind = kindOf(mime);
    var ext = EXT[mime] || ((/\.([a-z0-9]{1,6})$/i.exec(f.name || "") || [])[1] || "bin").toLowerCase();
    var rnd = crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    var path = "ted-chat/" + d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "/" + rnd + "." + ext;
    var name = f.name || (kind === "audio" ? "гласово-съобщение." + ext : "файл." + ext);
    return withSb(function () { return fetch(SB_URL + "/storage/v1/object/nd-files/" + path, { method: "POST", headers: { apikey: SB_KEY, Authorization: "Bearer " + tok, "Content-Type": mime, "x-upsert": "true" }, body: b64Blob(f.data, mime) }); })
      .then(function (r) {
        if ((r.status === 401 || r.status === 403) && !refreshed) {
          return r.text().then(function (t) {
            if (!/InvalidJWT|jwt/i.test(t) && r.status !== 401) throw uErr("Файлът „" + name + "“ не се качи (HTTP " + r.status + "). Опитайте отново.");
            return token().then(function (tok2) {
              if (!tok2 || tok2 === tok) throw uErr("Файлът „" + name + "“ не се качи – сесията е невалидна. Влезте отново в CRM и опитайте.");
              return upFile(tok2, f, true);
            });
          });
        }
        if (!r.ok) throw uErr("Файлът „" + name + "“ не се качи" + (r.status === 401 || r.status === 403 ? " – нямате права за качване (влезте отново в CRM)." : " (HTTP " + r.status + "). Опитайте отново."));
        return { kind: kind, name: name, mime: mime, bucket: "nd-files", path: path };
      });
  }
  function attHint(att) {
    var k = {}, h = []; att.forEach(function (a) { k[a.kind] = 1; });
    if (k.image) h.push("всяка снимка → analyze_image с нейния path (поотделно; един отказ не спира другите)");
    if (k.pdf) h.push("PDF → analyze_document с path");
    if (k.video) h.push("видео → анализирай клипа по path; не го третирай като аудио");
    if (k.file) h.push("друг файл → files.attach, ако служителят поиска да се запише при клиент или имот");
    h.push("запис при клиент/имот → files.attach {path, name, mime, client_id или client_name, property_id или property_code}");
    h.push("„направи ги на PDF / на един файл / събери / групирай“ → files.to_pdf {files:[{path,name,mime}…] в реда им, title, client_name или property_code; group_by_type:true = отделен PDF за всеки вид документ} – прави файла и го записва при клиента с едно извикване");
    h.push("превод на файл → documents.translate {path, name, mime, target:\"bg\", client_name}");
    h.push("обединяване с документи от CRM → documents.merge {doc_ids:[…], files:[{path,name,mime}…], client_name}");
    return "(Прикачени файлове – в ATTACHMENTS са bucket и path, не временен линк. Инструментите са еднакви за всеки избран модел през /api/tools: " + h.join("; ") + ".)";
  }
  /* ---- файлови команди без AI (както „Да“ за имейла): „направи ги на PDF“, „добави ги към клиент …“, „преведи го“, „групирай ги по вид“.
     Ясната команда върху качените файлове се изпълнява направо през /api/tools (същите умения, същият токен) и връща файла с линк.
     Въпроси и всичко останало отиват при агента както досега; при неуспех на директния път съобщението също отива при агента. ---- */
  var LASTF_KEY = "nd-ted-lastfiles", LASTF_MS = 45 * 60000;
  function fileScope() { return crmThreads() ? (desk && desk.fileScope ? desk.fileScope() : null) : ""; }
  function rememberFiles(a) {
    try {
      var scope = fileScope(); if (scope === null) return;
      var f = (a || []).filter(function (x) { return x && x.path && x.kind !== "audio"; }).map(function (x) { return { kind: x.kind || kindOf(x.mime || ""), name: x.name, mime: x.mime, bucket: "nd-files", path: x.path }; });
      if (f.length) sessionStorage.setItem(LASTF_KEY, JSON.stringify(scope ?
        { at: Date.now(), scope: scope, crmFiles: f.slice(0, 12) } : { at: Date.now(), files: f.slice(0, 12) }));
    } catch (e) {}
  }
  function recentFiles() {
    try {
      var scope = fileScope(); if (scope === null) return [];
      var j = JSON.parse(sessionStorage.getItem(LASTF_KEY) || "null");
      if (!j || (j.scope || "") !== scope || !(Date.now() - j.at < LASTF_MS)) return [];
      var files = scope ? j.crmFiles : j.files;
      return Array.isArray(files) ? files : [];
    } catch (e) { return []; }
  }
  var FC_STOP = /^(и|или|като|в|във|на|с|със|за|от|до|pdf|пдф|файл|файла|файлове|файловете|документ|документа|документи|документите|снимка|снимки|снимките|моля|после|след|също|го|ги|я|му|й|папка|папката|един|една|едно|общ|веднага|сега|там|тук|преведи|преведен|преведени|направи|запиши|добави|прикачи|обедини|групирай|благодаря)$/i;
  var FC_ASK = /[?]|какво|какви|каква|какъв|кажи|обясни|провери|анализирай|сравни|колко|дали|защо|къде|кога|опиши|прочети|извлечи|разпознай|имейл|мейл|e-?mail|изпрати|прати|изготви|състави|напиши|обява|публикувай|изтрий|махни/;
  var FC_REF = /(^|[^а-яa-z])(ги|го|тях|него|нея|този|тези|това|горните|горния|последните|последния)([^а-яa-z]|$)|снимк|файл|документ|pdf|пдф/;
  function fcTarget(t) {
    var o = {}, m = /(?:клиент(?:ката|ка|ът|а|и)?|досието\s+на|картата\s+на|папката\s+на)\s*[:\-–]?\s*([^\n.,;!?()]{2,80})/i.exec(t);
    if (m) {
      var w = m[1].replace(/[„“"«»']/g, "").replace(/^\s*клиент\S*\s+/i, "").trim().split(/\s+/), nm = [];
      for (var k = 0; k < w.length && nm.length < 4; k++) { if (FC_STOP.test(w[k]) || /^имот/i.test(w[k])) break; nm.push(w[k]); }
      if (nm.length && !/^[\d#№]+$/.test(nm.join(""))) o.client_name = nm.join(" ");
    }
    var p = /имот(?:а|ът)?\s*(?:с\s+)?(?:код|номер|№|#)?\s*[:#№]?\s*([A-Za-zА-Яа-я]{0,5}[-–]?\d{1,7})(?![\dA-Za-zА-Яа-я])/i.exec(t); if (p) o.property_code = p[1].replace("–", "-");
    return o;
  }
  function fcTitle(t) {
    var m = /(?:с\s+име|със\s+заглавие|заглавие|наречи\s+го|кръсти\s+го|да\s+се\s+казва|казва\s+се)\s*[:\-–]?\s*[„"«']?([^"“»'\n.,;!?]{2,80})/i.exec(t); if (!m) return undefined;
    var v = m[1].split(/\s+(?:и|към|при|за\s+клиент|на\s+клиент|в\s+досие)\s+/i)[0].trim(); return v || undefined;
  }
  function fileCommand(text, att) {
    var t = String(text || "").trim(); if (!t || t.length > 240 || AUTO_TXT.test(t)) return null;
    var fresh = !!(att && att.length), files = (fresh ? att : recentFiles()).filter(function (a) { return a && a.path && (a.kind === "image" || a.kind === "pdf"); });
    if (!files.length) return null;
    var l = t.toLowerCase();
    if (/замени|смени|редактирай|промени|подмени|премахни\s+текст|върни\s+самата\s+снимка|върни\s+снимката|върни\s+редактиран|надпис(?:а|ът)?\s+(?:на|в|с)|табел(?:а|ата|и)/.test(l)) return null; /* редакция на снимка → агентът */
    var trAsk = /превед|превежд|превод/.test(l) && !/имейл|мейл|e-?mail|анализ|сравни|обобщ|обясни|какво\s+пише|изпрати\s+(го|ги|я)?\s*(на|до)/.test(l);
    if (!trAsk && FC_ASK.test(l)) return null;                                     /* въпрос или друга задача → агентът */
    if (!fresh && !FC_REF.test(l)) return null;                                                   /* без нов файл командата трябва да сочи към файловете */
    var tr = trAsk || /превед|превод/.test(l), join = /обедин|събери|слей|комбинир|групир|сглоби/.test(l), make = /направи|преобразув|превърни|конвертир|стани|станат/.test(l),
      pdfW = /pdf|пдф|(във?|на|един|общ|едно|единен)\s+файл|един\s+документ|общ\s+документ|направи\s+(го\s+|ги\s+)?файл|файл\s+от\s+(снимк|тях|тези)/.test(l), img = files.some(function (f) { return f.kind === "image"; }),
      grp = /по\s+(вид|видове|тип|типове|документ)/.test(l) && /групир|раздел|подреди|сортир|събери/.test(l),
      put = /прикач|добав|запиш|запаз|качи|сложи|вкарай|постав/.test(l), tg = fcTarget(t), fl = files.map(function (f) { return { path: f.path, name: f.name, mime: f.mime }; });
    if (tr) {
      if (files.length > CHAT_MAX_FILES || (files.length > 1 && (join || /един\s+(общ|pdf|файл|документ)|общ\s/.test(l)))) return null;   /* превод + обединяване на много файлове → агентът */
      var lm = /на\s+(английски|немски|руски|турски|румънски|гръцки|украински|италиански|френски|испански|български)/.exec(l), LG = { "английски": "en", "немски": "de", "руски": "ru", "турски": "tr", "румънски": "ro", "гръцки": "el", "украински": "uk", "италиански": "it", "френски": "fr", "испански": "es", "български": "bg" };
      return { kind: "translate", files: fl, target: lm ? LG[lm[1]] : "bg", client_name: tg.client_name, orig: /оригинал/.test(l) };
    }
    if (grp || join || (pdfW && (img || make))) return { kind: "pdf", files: fl, group: grp, client_name: tg.client_name, property_code: tg.property_code, title: fcTitle(t) };
    if (put && (tg.client_name || tg.property_code)) return { kind: "attach", files: fl, client_name: tg.client_name, property_code: tg.property_code };
    return null;
  }
  function toolCall(tok, tool, input, ms, signal) {
    var c = new AbortController(), tm = setTimeout(function () { c.abort(); }, ms || 60000); if (signal) signal.addEventListener("abort", function () { c.abort(); });
    return fetch("/api/tools", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok }, body: JSON.stringify({ tool: tool, input: input }), signal: c.signal })
      .then(function (r) { return r.json().catch(function () { return { ok: false, error: "HTTP " + r.status }; }).then(function (j) { j = j || { ok: false }; j.status = r.status; return j; }); })
      .catch(function (e) { return { ok: false, status: 0, error: String((e && e.message) || e) }; })
      .then(function (j) { clearTimeout(tm); return j; });
  }
  /* грешка, която служителят може да оправи сам (няма такъв клиент, няколко клиенти, негоден файл) → показва се; всичко друго → агентът */
  function fcUserError(j) { return j && !j.ok && (j.status === 400 || j.status === 404 || j.status === 409) && j.error && !/Unknown tool|Invalid input/i.test(j.error); }
  function fcDone(text, tools, bad) { return { ok: true, text: text, actions: tools.map(function (x) { return x + (bad ? " ✗" : ""); }), model: "n8n", model_name: "DeepShark" }; }
  function fcSkipped(sk) { return sk && sk.length ? "\nПропуснати: " + sk.map(function (x) { return x.name + " – " + x.reason; }).join("; ") : ""; }
  function runFileCommand(tok, cmd, signal) {
    var where = function (x) { return x && x.saved_to ? x.saved_to : ""; };
    if (cmd.kind === "pdf") {
      return toolCall(tok, "files.to_pdf", { files: cmd.files, title: cmd.title, group_by_type: !!cmd.group, client_name: cmd.client_name, property_code: cmd.property_code }, cmd.group ? 85000 : 60000, signal).then(function (j) {
        if (!j.ok) return fcUserError(j) ? fcDone("Не направих файла: " + j.error, ["files.to_pdf"], true) : null;
        var x = j.result || {}, fs = x.files || []; if (!fs.length) return null;
        rememberFiles(fs.map(function (f) { return { kind: "pdf", name: f.name, mime: "application/pdf", path: f.path }; }));
        var head = fs.length === 1 ? "✔ Направих един PDF от " + fs[0].parts.length + (fs[0].parts.length === 1 ? " файл" : " файла") + " (" + fs[0].pages + " стр.)" : "✔ Групирах файловете по вид документ – " + fs.length + " PDF файла";
        var tail = x.client || x.property ? " и го записах при " + where(x) + "." : ". Не е записан при клиент – напишете „добави го към клиент <име>“.";
        if (fs.length > 1) tail = x.client || x.property ? " и ги записах при " + where(x) + "." : ". Не са записани при клиент – напишете „добави ги към клиент <име>“.";
        return fcDone(head + tail + "\n" + fs.map(function (f) { return "[" + f.name + "](" + f.download_url + ")" + (fs.length > 1 ? " – " + f.pages + " стр." : ""); }).join("\n") + fcSkipped(x.skipped), ["files.to_pdf"]);
      });
    }
    if (cmd.kind === "attach") {
      var done = [], fail = [], hard = false, stop = null, i = 0;
      var next = function () {
        if (i >= cmd.files.length || stop) return Promise.resolve();
        var f = cmd.files[i++];
        return toolCall(tok, "files.attach", { path: f.path, name: f.name, mime: f.mime, client_name: cmd.client_name, property_code: cmd.property_code }, 45000, signal).then(function (j) {
          if (j.ok && j.result && j.result.attached) done.push({ f: f, r: j.result });
          else if (fcUserError(j)) { if (j.status === 404 || j.status === 409) stop = j.error; else fail.push(f.name + " – " + j.error); }
          else hard = true;
          return next();
        });
      };
      return next().then(function () {
        if (stop && !done.length) return fcDone("Не го добавих: " + stop, ["files.attach"], true);
        if (!done.length) return hard || !fail.length ? null : fcDone("Не го добавих: " + fail.join("; "), ["files.attach"], true);
        var r0 = done[0].r, to = [r0.client ? "клиент " + r0.client.name + " (Документи → Чат)" : "", r0.property ? "имот " + (r0.property.code || r0.property.title || "") + " (документи)" : ""].filter(Boolean).join(" и ");
        var lines = done.map(function (d) { var c = d.r.client; return c && c.download_url ? "[" + (c.file || d.f.name) + "](" + c.download_url + ")" + (c.already ? " – вече беше добавен" : "") : "• " + d.f.name; });
        return fcDone("✔ Добавих " + done.length + (done.length === 1 ? " файл" : " файла") + " към " + to + ".\n" + lines.join("\n") + (fail.length || hard ? "\nНе се добавиха: " + (fail.join("; ") || "останалите файлове – опитайте отново") : ""), ["files.attach"]);
      });
    }
    if (cmd.kind === "translate") {
      /* всеки файл е отделна задача: преводът върви в чата с напредък и готовият файл се показва под отговора */
      var jobs = [], ready = [], bad = [], k = 0;
      var one = function () {
        if (k >= cmd.files.length) return Promise.resolve();
        var f = cmd.files[k++], pic = /^image\//.test(f.mime || "");
        return toolCall(tok, "documents.translate", { path: f.path, name: f.name, mime: f.mime, append_original: !!cmd.orig, client_name: cmd.client_name, max_ms: 3000 }, 85000, signal).then(function (j) {
          var x = j && j.ok && j.result;
          if (x && x.status === "in_progress" && x.job_id) jobs.push({ job_id: x.job_id, name: f.name, total_pages: x.total_pages || 0, picture: pic });
          else if (x && x.download_url) ready.push(x);
          else bad.push(f.name + " – " + ((j && j.error) || "преводът не тръгна"));
          return one();
        });
      };
      return Promise.all([one(), one()]).then(function () {
        var n = jobs.length + ready.length;
        if (!n) return fcDone("Преводът не се получи: " + bad.join("; "), ["documents.translate"], true);
        if (ready.length) rememberFiles(ready.map(function (r) { return { kind: "pdf", name: r.name, mime: "application/pdf", path: r.path }; }));
        var d = fcDone((jobs.length ? "Превеждам " + (n === 1 ? "файла" : n + " файла") + " на български. Готовото се показва тук." : "✔ Преведох " + (n === 1 ? "файла." : n + " файла.")) +
          (ready.length ? "\n" + ready.map(function (r) { return "[" + r.name + "](" + r.download_url + ")"; }).join("\n") : "") +
          (cmd.target && cmd.target !== "bg" ? "\nПреводът засега е само на български." : "") + (bad.length ? "\nНе се преведоха: " + bad.join("; ") : ""), ["documents.translate"]);
        d.jobs = jobs; return d;
      });
    }
    return Promise.resolve(null);
  }
  /* „Да“ след подготвен имейл → изпраща се веднага (както в Тед на сайта): без AI, точно показаното – email.send {confirm:true} */
  var N8N_AFFIRM = /^\s*(да|да,?\s*(изпрати|прати|изпращай|го изпрати|го прати)(\s+го)?|изпрати(\s+го)?|прати(\s+го)?|ок|окей|потвърждавам|давай|yes)\s*[.!]*\s*$/i;
  function lastAssistantText(history) {
    var a = history.slice(0, -1).filter(function (m) { return m && m.role === "assistant"; }).slice(-1)[0]; if (a && a.text) return a.text;
    var el = list ? [].slice.call(list.querySelectorAll(".nda-m.a")).filter(function (x) { return !x.classList.contains("wait"); }).pop() : null;
    return el ? el.textContent : "";
  }
  function sendDraft(tok) {
    return fetch("/api/tools", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok }, body: JSON.stringify({ tool: "email.send", input: { confirm: true } }) })
      .then(function (r) { return r.json().catch(function () { return { ok: false, error: "HTTP " + r.status }; }); })
      .then(function (j) {
        var x = j && j.ok && j.result ? j.result : null;
        var out = x && x.sent ? "✔ Изпратено до " + (x.to_name ? x.to_name + " <" + x.to + ">" : x.to) + " от " + x.from + (x.via && /агенцията/.test(x.via) ? " (" + x.via + ")" : "") + ".\nТема: " + x.subject + (x.attachments && x.attachments.length ? "\nПрикачени: " + x.attachments.join(", ") : "")
          : x && x.need_setup ? x.reason + (x.mailto ? "\n[Изпрати от моята поща](" + x.mailto + ")" : "") : "Имейлът не е изпратен: " + ((j && j.error) || "грешка");
        return { ok: true, text: out, actions: ["email.send" + (x && x.sent ? "" : " ✗")], model: "n8n", model_name: "n8n Agent", ui: x && x.need_setup ? { panel: "mail" } : undefined };
      });
  }
  /* глас → български текст (/api/transcribe) с краен срок; празен резултат не оставя чата да чака */
  function hear(tok, f, signal) {
    var ctrl = new AbortController(), timer = setTimeout(function () { ctrl.abort(); }, 26000);
    if (signal) signal.addEventListener("abort", function () { ctrl.abort(); });
    return fetch("/api/transcribe", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok }, body: JSON.stringify({ mime: f.mime, data: f.data }), signal: ctrl.signal })
      .then(function (r) { return r.json(); }).then(function (j) { return j && j.ok && j.text ? String(j.text).trim() : ""; })
      .catch(function (e) { if (e && e.name === "AbortError") throw e; return ""; })
      .then(function (text) { clearTimeout(timer); return text; });
  }
  function readUploads(tok, att) {
    var files = att.filter(function (a) { return a && a.path && (a.kind === "image" || a.kind === "pdf"); }).map(function (a) { return { path: a.path, name: a.name, mime: a.mime }; });
    if (!files.length) return Promise.resolve([]);
    return fetch("/api/tools", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok }, body: JSON.stringify({ tool: "analyze_image", input: { files: files } }) })
      .then(function (r) { return r.json(); })
      .then(function (j) { return j && j.ok && j.result && Array.isArray(j.result.results) ? j.result.results : [{ ok: false, name: "файлове", error: (j && j.error) || "Разпознаването не върна резултат" }]; })
      .catch(function (e) { return [{ ok: false, name: "файлове", error: String((e && e.message) || e) }]; });
  }
  function askN8n(history, extra) {
    extra = extra || {};
    var last = history[history.length - 1] || {}, text = String(last.text || "").trim(), fl = (last.files || []).filter(function (f) { return f && f.data; });
    var ctrl = new AbortController(), timer = null, heard = "", sent = false;
    return token().then(function (tok) {
      var att = [];
      if (!tok) throw uErr("Влезте в CRM, за да говорите с DeepShark.");
      if (!fl.length && N8N_AFFIRM.test(text) && /изпратя ли/i.test(lastAssistantText(history))) return sendDraft(tok).then(function (r) { return { done: r }; });
      if (!text && !fl.length) throw uErr("Напишете съобщение или прикачете файл.");
      var aud = fl.filter(function (f) { return /^audio\//.test(String(f.mime)); });
      return Promise.all(aud.map(function (f) { return hear(tok, f, extra.signal); })).then(function (tx) {
        var got = tx.filter(Boolean).join("\n");
        if (aud.length && !got) throw uErr("Не разпознах гласа. Натиснете микрофона и опитайте отново, по-близо до него.");
        if (got) { heard = got; fl = fl.filter(function (f) { return aud.indexOf(f) < 0; }); text = !text || AUTO_TXT.test(text) ? got : got + "\n" + text; }
        if (fl.length > N8N_MAX_FILES) throw uErr("Към агента в n8n могат да се прикачат най-много " + N8N_MAX_FILES + " файла наведнъж (сега са " + fl.length + ").");
        var big = fl.filter(function (f) { return f.data.length * 3 / 4 > N8N_MAX_MB * 1048576; })[0];
        if (big) throw uErr("Файлът „" + (big.name || "запис") + "“ е " + (big.data.length * 3 / 4 / 1048576).toFixed(1) + " MB – агентът в n8n приема файлове до " + N8N_MAX_MB + " MB.");
        return Promise.all(fl.map(function (f) { return upFile(tok, f); })).then(function (a) {
          att = a;
          var toAgent = function () {
            return readUploads(tok, att).then(function (reads) {
              if (!text) text = "Анализирай прикачените файлове.";
              if (reads.length) text += "\n\nРазпознаване по файл (един неуспех не отменя другите):\n" + reads.map(function (r) { return (r.name || "файл") + ": " + (r.ok ? r.text : "неуспех – " + (r.error || "грешка")); }).join("\n");
              if (att.length) text += "\n\n" + attHint(att) + "\n[ATTACHMENTS]\n" + JSON.stringify(att.map(function (x) { return { kind: x.kind, name: x.name, mime: x.mime, bucket: x.bucket, path: x.path }; })) + "\n[/ATTACHMENTS]";
              else {
                /* без нов файл, но съобщението е за качените преди малко → агентът получава техните path */
                var rf = recentFiles();
                if (rf.length && FC_REF.test(text.toLowerCase())) text += "\n\n(Ако съобщението е за последно качените/създадените файлове в този чат, ползвай техния path.) " + attHint(rf) + "\n[ATTACHMENTS]\n" + JSON.stringify(rf) + "\n[/ATTACHMENTS]";
              }
              return [tok, text, att];
            });
          };
          var cmd = fileCommand(text, att);
          if (att.length) rememberFiles(att);
          if (!cmd) return toAgent();
          return runFileCommand(tok, cmd, extra.signal).then(function (r) { return r ? { done: r } : toAgent(); }, function () { return toAgent(); });
        });
      });
    }).then(function (x) {
      if (x && x.done) return x;
      var att = x[2];
      if (extra.signal) extra.signal.addEventListener("abort", function () { ctrl.abort(); });
      timer = setTimeout(function () { ctrl.abort(); }, 280000); sent = true;
      return fetch("/api/assistant", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + (x[0] || "") }, body: JSON.stringify({ action: "n8n_chat", message: x[1], directText: heard || last.text, previous: history.slice(0,-1).filter(function(m){return m.role==="user";}).pop(), sessionId: N8N_SID, model: n8nModelId(), mode: extra.mode || undefined, case_id: extra.case_id || undefined, project_id: (window.NDDeepSharkProject && window.NDDeepSharkProject.id) || extra.project_id || undefined, project_name: (window.NDDeepSharkProject && window.NDDeepSharkProject.name) || extra.project_name || undefined, page: document.title, attachments: att.length ? att : undefined, channel: chatChannel() }), signal: ctrl.signal });
    }).then(function (r) { if (r && r.done) return r; return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var he = new Error((j && j.error) || ("агентът върна HTTP " + r.status)); if (j && j.n8nDown) he.n8nDown = true; else he.maybeRun = r.status >= 500; throw he; } return j; }); })
      .then(function (d) {
        if (d && d.done) return d.done;
        if (d && d.privateControl) { if (heard) d.transcript=heard; return d; }
        if (Array.isArray(d)) d = d[0]; var out = d && (d.output || d.text || d.answer); if (typeof out === "string") out = out.replace(ATT_RE, "\n").trim(); if (typeof out !== "string" || !out) throw new Error("невалиден отговор от агента");
        /* имейл карта, панели, видео, действия и ролята идват от n8n в същия вид като от Тед на сайта */
        return { ok: true, text: out, matched:d.matched, learningUnavailable:d.learningUnavailable, actions: Array.isArray(d.actions) ? d.actions : [], model: "n8n", model_name: d.model_name || "n8n Agent", mode: d.mode || undefined,
          email: d.email && typeof d.email === "object" ? d.email : undefined, ui: d.ui && typeof d.ui === "object" ? d.ui : undefined, video: d.video || undefined, jobs: Array.isArray(d.jobs) ? d.jobs : undefined,
          transcript: heard || (d && typeof d.transcript === "string" && d.transcript.trim() ? d.transcript.trim() : undefined) };
      })
      .catch(function (e) {
        /* агентът в n8n не е приел задачата (сървърът казва n8nDown: изчерпан лимит на изпълненията, спрян поток, няма връзка) → отговаря Onyx
           със същите CRM инструменти и го казва. При изтекло време или прекъсната връзка агентът може вече да е изпълнил нещо – нищо не се повтаря само. */
        if (e && !e.user && e.name !== "AbortError" && !(extra.signal && extra.signal.aborted) && e.n8nDown) {
          clearTimeout(timer);
          return askSite(history, extra).then(function (j) {
            if (j && heard && !j.transcript) j.transcript = heard;
            if (j && j.ok) j.fallback = "Агентът в n8n не отговори – отговори " + ONYX_NAME + "." + (j.fallback ? " " + j.fallback : "");
            else if (j) j.error = "Агентът в n8n не отговори. " + (j.error || "");
            return j;
          });
        }
        var net = e && e.name === "TypeError", late = e && e.name === "AbortError", msg = e && e.user ? e.message : late ? "Отговорът се забави твърде дълго и спря." : net ? "Връзката с агента в n8n прекъсна." : /^Агент/.test((e && e.message) || "") ? e.message : "Агент n8n: " + ((e && e.message) || e);
        if (sent && (net || late || (e && e.maybeRun)) && msg.indexOf("в CRM") < 0) msg += " Ако вече е започнал действие, то може да е изпълнено – проверете в CRM, преди да опитате отново.";
        return { ok: false, code: "n8n", transcript: heard || undefined, error: msg };
      })
      .then(function (j) { clearTimeout(timer); return j; });
  }
  function ask(history, extra) {
    if (extra && extra.resume) return askSiteJson(history, extra);
    var viaN8n = isN8n();
    if (!viaN8n || !inCrmPath()) return viaN8n ? askN8n(history, extra) : askSite(history, extra);
    /* лимит / изразходвани на агентите в n8n – на живо: задачата се отчита веднага при изпращане; след отговора сървърът потвърждава,
       ако наистина е отговорил n8n; при грешка или отговор от Onyx се връща точното число. Onyx е наш и няма лимит – не се брои. */
    agentBump("n8n");
    return askN8n(history, extra).then(function (j) { agentDone("n8n"); if (j && j.ok && !j.privateControl && j.model === "n8n") agentUse("n8n"); else agentStats().then(agentPaint); return j; });
  }
  /* ---- „Агенти n8n“ в CRM – лимит / изразходвани (nd_agent_stats / nd_agent_use) ---- */
  var AGS = null;
  function agentSb() { try { return window.ND && window.ND.sb && window.ND.user ? window.ND.sb() : null; } catch (e) { return null; } }
  function agentStats() {
    var c = agentSb(); if (!c) return Promise.resolve(AGS);
    return Promise.resolve(c.rpc("nd_agent_stats")).then(function (r) { if (r && r.data && typeof r.data === "object" && r.data.free) AGS = r.data; return AGS; }, function () { return AGS; });
  }
  function agentPaint() { if (menu && !menu.hidden) renderMenu(); var sl = win && win.querySelector(".nda-skill span"); if (sl && skill) sl.textContent = skillLabel(skill); }
  var AGP = { n8n: 0 }; /* изпратени задачи, които още чакат отговор – показват се веднага */
  function agentBump(k) { AGP[k] = (AGP[k] || 0) + 1; agentPaint(); }
  function agentDone(k) { AGP[k] = Math.max(0, (AGP[k] || 0) - 1); }
  function agentUse(k) {
    var c = agentSb(); if (!c) return;
    Promise.resolve(c.rpc("nd_agent_use", { p_agent: k })).then(function (r) { if (r && r.data && r.data.free) { AGS = r.data; agentPaint(); } }, function () {});
  }
  /* 27.11: „изразходвани / лимит“ – 120 / 500; изчерпаният лимит се вижда като 500 / 500 · изчерпан (червено) */
  function agentFrac(k) {
    var a = AGS && AGS[k]; if (!a) return '<span class="nda-frac off" title="Изразходвани / лимит"><b>…</b><i>/</i><b>…</b></span>';
    var used = (+a.used || 0) + (AGP[k] || 0), L = +a.limit > 0 ? +a.limit : 0, full = L > 0 && used >= L, shown = L > 0 ? Math.min(used, L) : used;
    var per = a.per === "day" ? "днес" : "този месец";
    return '<span class="nda-frac' + (full ? " full" : "") + '" title="Изразходвани ' + per + ": " + used + (L ? " от " + L + (a.per === "day" ? " на ден" : " на месец") + (full ? " – лимитът е изчерпан" : " – остават " + (L - used)) : " · без лимит") + '"><b>' + shown + "</b><i>/</i><b>" + (L ? L : "∞") + "</b>" + (full ? "<em>изчерпан</em>" : "") + "</span>";
  }
  function wordInput(history) {
    var last = history && history[history.length - 1];
    return !!(last && Array.isArray(last.files) && last.files.some(function (f) { return f && f.mime === DOCX_MIME; }));
  }
  function askSiteJson(history, extra) {
    var word = wordInput(history);
    function incomplete() {
      return {ok:false, code:"onyx_incomplete", error:"Липсва потвърден резултат за документа. Проверете в CRM дали задачата е изпълнена, преди да опитате отново."};
    }
    extra = extra || {};
    var waitMs = 30 * 60000, started = Date.now(), jobId = "", turn = "", cancelled = false;
    var storageKey = extra.scope && "nd-onyx:" + extra.scope;
    var signal = extra.signal;
    function remember() {
      if (!storageKey) return;
      try {
        if (jobId && !cancelled) sessionStorage.setItem(storageKey, JSON.stringify({
          jobId: jobId, turn: turn, started: started, text: extra.question, word: word
        }));
        else sessionStorage.removeItem(storageKey);
      } catch (e) {}
    }
    function uncertain() {
      return {ok:false, code:"onyx_uncertain", error:"Няма потвърден отговор. Проверете в CRM дали действието е изпълнено, преди да опитате отново."};
    }
    async function post(body) {
      var tok = await token();
      var h = { "Content-Type": "application/json" };
      if (tok) h.Authorization = "Bearer " + tok;
      var r = await fetch("/api/assistant", { method:"POST", headers:h, body:JSON.stringify(body),
        signal: body.action === "onyx_job_cancel" ? undefined : signal });
      var j = await r.json().catch(uncertain);
      if (!j || typeof j !== "object") j = uncertain();
      if (!r.ok) j.ok = false;
      j._http = r.status;
      return j;
    }
    function cancelJob() {
      cancelled = true;
      if (jobId) post({action:"onyx_job_cancel", jobId:jobId, turn:turn}).catch(function () {});
      remember();
    }
    async function run() {
      var j = extra.resume;
      if (j) { started = j.started; word = j.word; }
      else {
        var proj = !extra.dot && window.NDDeepSharkProject;
        j = await post({action:"onyx_job_start", async:true, messages:history,
          personalization:desk ? desk.style() : undefined, page:document.title, model:ONYX_ID,
          effort:apiEffort(), level:apiEffort(), mode:extra.mode || undefined, case_id:extra.case_id || undefined,
          project_id:proj && proj.id || extra.project_id || undefined, project_name:proj && proj.name || extra.project_name || undefined,
          chat_check:extra.chatCheck, dot_id:extra.dot || undefined, dot_name:extra.dotName, dot_description:extra.dotDescription, dot_handoff:extra.handoff, channel:extra.dot ? "dot" : chatChannel()});
      }
      while (j && j.jobId && j.turn && j.ok !== false && !cancelled) {
        jobId = j.jobId; turn = j.turn;
        remember();
        if (typeof extra.onWait === "function") extra.onWait(j.status || "queued");
        // Retry status only. A second start could repeat an action already accepted.
        for (;;) {
          if (cancelled || Date.now()-started > waitMs) return uncertain();
          try { j = await post({action:"onyx_job_status",jobId:jobId,turn:turn}); }
          catch (e) { if (cancelled) throw e; j = null; }
          if (j && (j.status === "error" || j.code === "onyx_not_configured" || j.code === "onyx_auth" || j._http < 500 && j._http !== 429)) break;
          if (typeof extra.onWait === "function") extra.onWait("reconnecting");
          await new Promise(function (ok) { setTimeout(ok, 3000); });
        }
        if (j.status !== "queued" && j.status !== "running") break;
        if (!j.jobId && !j.turn) { j.jobId = jobId; j.turn = turn; }
        await new Promise(function (ok) { setTimeout(ok, 2500); });
      }
      if (!j || cancelled) return uncertain();
      if (j.ok === false || j.status === "error" || j.error) return Object.assign({}, j, {ok:false});
      if (!j.text && j.reply) j.text = j.reply;
      if (!String(j.text || "").trim() && !(j.ui_blocks && j.ui_blocks.length) && !(j.images && j.images.length) && !(j.files && j.files.length))
        return word ? incomplete() : uncertain();
      return j;
    }
    if (signal && signal.aborted) return Promise.resolve(uncertain());
    if (signal) signal.addEventListener("abort", cancelJob, {once:true});
    return run().catch(uncertain).finally(function () {
      if (signal) signal.removeEventListener("abort", cancelJob);
      jobId = ""; remember();
    });
  }
  function pendingTurn(scope) {
    if (!scope) return null;
    try {
      var key = "nd-onyx:" + scope, j = JSON.parse(sessionStorage.getItem(key) || "null");
      if (j && j.jobId && j.turn && Date.now() - j.started < 1800000) return j;
      sessionStorage.removeItem(key);
    } catch (e) {}
    return null;
  }
  function readSse(res, onEvent) {
    if (!res.body || !res.body.getReader) return res.text().then(function (t) { return t; });
    var reader = res.body.getReader(), dec = new TextDecoder(), buf = "", acc = "";
    function pump() {
      return reader.read().then(function (x) {
        if (x.done) return acc;
        buf += dec.decode(x.value, { stream: true });
        var parts = buf.split("\n\n"); buf = parts.pop();
        parts.forEach(function (block) {
          var ev = "message", data = "";
          block.split("\n").forEach(function (line) {
            if (line.indexOf("event:") === 0) ev = line.slice(6).trim();
            if (line.indexOf("data:") === 0) data += line.slice(5).trim();
          });
          if (!data) return;
          var j = {}; try { j = JSON.parse(data); } catch (e) { j = { text: data }; }
          if (ev === "token" && j.text) acc += j.text;
          if (typeof onEvent === "function") onEvent(ev, j, acc);
        });
        return pump();
      });
    }
    return pump();
  }
  function askSiteStream(history, extra) {
    extra = extra || {};
    var taskId = null;
    return token().then(function (tok) {
      var h = { "Content-Type": "application/json" }; if (tok) h.Authorization = "Bearer " + tok;
      extra._headers = h;
      return fetch("/api/assistant", { method: "POST", headers: h, body: JSON.stringify({ action: "runtime_start", messages: history, personalization: desk ? desk.style() : undefined, page: document.title, model: ONYX_ID, effort: isN8n() ? undefined : apiEffort(), level: isN8n() ? undefined : apiEffort(), mode: extra.mode || undefined, case_id: extra.case_id || undefined, project_id: (window.NDDeepSharkProject && window.NDDeepSharkProject.id) || extra.project_id || undefined, project_name: (window.NDDeepSharkProject && window.NDDeepSharkProject.name) || extra.project_name || undefined, channel: chatChannel() }), signal: extra.signal });
    }).then(function (r) { return r.json(); })
      .then(function (j) {
        if (j && j.fallback) return null;
        if (!j || !j.taskId) return {ok:false,error:j && j.error || "Няма потвърждение за задачата."};
        taskId = j.taskId; extra.taskId = taskId;
        if (typeof extra.onTask === "function") extra.onTask(taskId);
        return token().then(function (tok) {
          var h = {}; if (tok) h.Authorization = "Bearer " + tok;
          return fetch("/api/assistant?action=stream&taskId=" + encodeURIComponent(taskId), { method: "GET", headers: h, signal: extra.signal });
        }).then(function (res) {
          return readSse(res, extra.onEvent).then(function (text) {
            return { ok: true, text: text || "Готово.", taskId: taskId, streamed: true, actions: [], staff: true };
          });
        });
      });
  }
  /* Onyx: ясна команда върху прикачени файлове (превод, PDF, запис при клиент) се изпълнява направо, без модела. null = към модела. */
  function filesDirect(history, extra) {
    var last = history[history.length - 1] || {}, fl = (last.files || []).filter(function (f) { return f && f.data; }), text = String(last.text || "").trim();
    if (!staffCtx || !inCrmPath() || !fl.length || fl.some(function (f) { return !/^(image\/|application\/pdf)/.test(f.mime || ""); })) return Promise.resolve(null);
    if (!fileCommand(text, fl.map(function (f) { return { kind: kindOf(f.mime), name: f.name, mime: f.mime, path: "x" }; })))
      return Promise.resolve(fl.length > 3 ? { ok: false, code: "files", error: "За въпрос към файловете прикачете до 3 наведнъж. Превод, един общ PDF и запис при клиент стават с до " + CHAT_MAX_FILES + "." } : null);
    return token().then(function (tok) {
      if (!tok) return null;
      return Promise.all(fl.map(function (f) { return upFile(tok, f); })).then(function (att) {
        att = att.filter(Boolean); rememberFiles(att);
        var cmd = fileCommand(text, att); return cmd ? runFileCommand(tok, cmd, extra.signal) : null;
      });
    }).then(function (d) { if (d) { d.model = ONYX_ID; d.model_name = "DeepShark"; } return d; }, function (e) { if (e && e.name === "AbortError") throw e; return { ok: false, code: "files", error: (e && e.message) || "Файловете не се качиха. Опитайте отново." }; });
  }
  function askSite(history, extra) {
    extra = extra || {};
    return filesDirect(history, extra).then(function (d) { return d || askSiteModel(history, extra); });
  }
  function askSiteModel(history, extra) {
    return sbReady.then(function () {
      var question = String((history[history.length - 1] || {}).text || "");
      // The CRM JSON route returns authenticated tool results, file choices and resumable translation jobs.
      if (!runtimeCfg || !runtimeCfg.available || wordInput(history) || /^\s*documents\.(?:find|list)|документ|преведи|превод|файл|pdf|docx|xlsx|pptx|csv|txt|markdown|excel|word|powerpoint/i.test(question) || /\/f\/exp[a-f0-9]{36}\./.test(String((history[history.length - 2] || {}).text || ""))) return askSiteJson(history, extra);
      return askSiteStream(history, extra).then(function (j) { return j || askSiteJson(history, extra); }, function () {
        if (!extra.taskId) return {ok:false, code:"onyx_uncertain", error:"Няма потвърждение. Проверете в CRM, преди да опитате отново."};
        return { ok: false, error: "Връзката прекъсна, докато DeepShark отговаряше. Проверете в CRM дали действието не е вече изпълнено, преди да опитате отново." }; /* задачата вече е започнала – не се изпраща втори път */
      });
    });
  }
  function runtimeControl(taskId, op, extra) {
    extra = extra || {};
    return token().then(function (tok) {
      var h = { "Content-Type": "application/json" }; if (tok) h.Authorization = "Bearer " + tok;
      return fetch("/api/assistant", { method: "POST", headers: h, body: JSON.stringify({ action: "runtime_control", taskId: taskId, op: op, instruction: extra.instruction, approvalId: extra.approvalId }) });
    }).then(function (r) { return r.json().catch(function () { return { ok: false }; }); });
  }
  function loadApprovals() {
    return token().then(function (tok) {
      if (!tok) return [];
      return fetch("/api/assistant", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok }, body: JSON.stringify({ action: "approvals_list", state: "pending" }) })
        .then(function (r) { return r.json(); }).then(function (j) { return (j && j.approvals) || []; }).catch(function () { return []; });
    });
  }
  function decideApproval(id, decision, restored) {
    return token().then(function (tok) {
      var body = { action: "approvals_decide", approvalId: id, decision: decision };
      if (restored) {
        if (!tok || !restored.ownerId || !restored.tenantId || !window.ND || !window.ND.user || window.ND.user.id !== restored.ownerId) return { ok: false };
        body.restored = restored;
      }
      return fetch("/api/assistant", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok }, body: JSON.stringify(body) })
        .then(function (r) { return restored && (!r.ok || r.status !== 200) ? { ok: false } : r.json(); });
    });
  }

  /* ---- казуси (проекти с безкрайна памет): активният казус се пази за брокера; историята му идва от сървъра ---- */
  var staffCtx;
  var CASE_KEY = "nd-ted-case", curCase = null; try { curCase = JSON.parse(localStorage.getItem(CASE_KEY) || "null"); } catch (e) { curCase = null; }
  function tool(name, input) {
    return token().then(function (tk) { return fetch("/api/tools", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tk }, body: JSON.stringify({ tool: name, input: input || {} }) }); })
      .then(function (r) { return r.json().catch(function () { return { ok: false, error: "HTTP " + r.status }; }); });
  }
  function setCase(c) { curCase = c || null; if(desk)desk.changed(); try { if (c) localStorage.setItem(CASE_KEY, JSON.stringify(c)); else localStorage.removeItem(CASE_KEY); } catch (e) {} }
  /* ---- widget ---- */
  var skills = [], skill = null, win, fab, list, menu, foot, booted = false, hist = [];
  var followLatest = true, chatFrame = 0;
  function followChat(force) {
    if (force) followLatest = true;
    if (!list || !followLatest || chatFrame) return;
    chatFrame = requestAnimationFrame(function () {
      chatFrame = 0;
      if (followLatest && win && !win.hidden) list.scrollTop = list.scrollHeight;
    });
  }
  function fitChatViewport() {
    if (!win || win.hidden || !win.isConnected || !inCrmPath()) return;
    var vv = window.visualViewport;
    /* Pinch zoom remains native; only keyboard/toolbar viewport changes resize the card. */
    if (vv && vv.scale !== 1) return;
    if (document.documentElement.clientWidth < 900) {
      var y = vv ? vv.offsetTop : 0, h = vv ? vv.height : innerHeight;
      var typing = win.contains(document.activeElement) && /^(TEXTAREA|INPUT)$/.test(document.activeElement.tagName);
      win.style.setProperty('--vvh', Math.round(h) + 'px');
      win.style.setProperty('--vv-top', Math.round(y) + 'px');
      win.style.setProperty('--ted-viewport-top', Math.round(y) + 'px');
      win.style.setProperty('--ted-viewport-height', Math.max(180, Math.round(h)) + 'px');
      if (typing) win._kbHoldUntil = Date.now() + 560;
      win.classList.toggle('nda-keyboard-open', h < innerHeight * 0.8 || typing || Date.now() < (win._kbHoldUntil || 0));
    } else {
      win.style.removeProperty('--ted-viewport-top'); win.style.removeProperty('--ted-viewport-height');
      win.classList.remove('nda-keyboard-open');
    }
    followChat();
  }
  function watchChat() {
    var intentUntil = 0, resize;
    list.addEventListener('scroll', function () {
      var atEnd = list.scrollHeight - list.clientHeight - list.scrollTop < 48;
      if (atEnd || Date.now() < intentUntil) followLatest = atEnd;
    }, { passive: true });
    ['wheel','touchmove','pointerdown','keydown'].forEach(function (name) {
      list.addEventListener(name, function () { intentUntil = Date.now() + 1200; }, { passive: true });
    });
    if (window.ResizeObserver) {
      resize = new ResizeObserver(function () { followChat(); });
      resize.observe(list); resize.observe(foot); resize.observe(win.querySelector('.nda-h'));
    }
    new MutationObserver(function (records) {
      if (resize) records.forEach(function (record) {
        [].forEach.call(record.addedNodes, function (node) { if (node.nodeType === 1 && node.matches('.nda-m')) resize.observe(node); });
        [].forEach.call(record.removedNodes, function (node) { if (node.nodeType === 1 && node.matches('.nda-m')) resize.unobserve(node); });
      });
      followChat();
    }).observe(list, { childList: true, subtree: true, characterData: true });
    list.addEventListener('load', function () { followChat(); }, true);
    foot.addEventListener('focusin', fitChatViewport);
    addEventListener('resize', fitChatViewport);
    if (window.visualViewport) { visualViewport.addEventListener('resize', fitChatViewport); visualViewport.addEventListener('scroll', fitChatViewport); }
    fitChatViewport();
  }
  var STORE = "nd-ash-chat";
  function chatChannel() { return /\/mobile\/ted\//.test(location.pathname) ? "ted-web" : /^\/mobile\/crm(?:\/|$)/.test(location.pathname) ? "crm" : "site"; }
  function crmThreads() { return inCrmPath() && !window.NDAshNoWidget; }
  if (!crmThreads()) try { hist = JSON.parse(sessionStorage.getItem(STORE) || "[]") || []; } catch (e) { hist = []; }
  function save() { if (crmThreads()) { if (desk) desk.saveShared(hist); return; } try { sessionStorage.setItem(STORE, JSON.stringify(hist.slice(-30).map(function (m) { return { role: m.role, text: m.text, files: (m.files || []).slice(0,6), ui_blocks: m.ui_blocks }; }))); } catch (e) {} }
  function loadHistory() {
    return token().then(function (tk) {
      if (!tk) return hist;
      return fetch("/api/assistant", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tk }, body: JSON.stringify({ action: "chat_history", channel: chatChannel() }) })
        .then(function (r) { return r.json(); }).then(function (j) {
          if (j && j.ok && Array.isArray(j.messages) && j.messages.length) {
            hist = j.messages.map(function (m) { return { role: m.role === "assistant" ? "assistant" : "user", text: m.text, ui_blocks: m.ui_blocks }; });
            save();
          }
          return hist;
        }).catch(function () { return hist; });
    });
  }
  /* Преглед на файл от чата в карта в самия прозорец на Тед (снимка, PDF, Word/Excel през вграден визуализатор) – без нова страница */
  function isFileUrl(u) { return /imotinadezhda\.bg\/f\/|\/storage\/v1\/object\/(sign|public)\/|\/webhook\/ted-media\?|\.(pdf|jpe?g|png|webp|gif|heic|docx?|xlsx?|pptx?|txt|csv|md)(\?|#|&|$)/i.test(String(u || "")); }
  function fileKind(u, name) { var s = (String(name || "") + " " + String(u || "").split("#")[0]).toLowerCase(); if (/\.(jpe?g|png|webp|gif|heic)(\b|$)/.test(s)) return "img"; if (/\.pdf(\b|$)/.test(s)) return "pdf"; if (/\.(docx|xlsx|pptx|txt|csv|md)(\b|$)/.test(s)) return "doc"; return "other"; }
  function viewFiles(items, idx) {
    if (!win || !items.length) return;
    var old = win.querySelector(".nda-view"); if (old) old.remove();
    var v = document.createElement("div"); v.className = "nda-view"; v.setAttribute("role", "dialog"); v.setAttribute("aria-label", "Преглед на файл"); win.appendChild(v);
    function show(i) {
      idx = i; var f = items[idx], k = fileKind(f.url, f.name);
      v.innerHTML = '<div class="vh"><b title="' + esc(f.name) + '">' + esc(f.name) + (items.length > 1 ? " · " + (idx + 1) + "/" + items.length : "") + "</b>" +
        '<button type="button" data-vdl>Изтегли</button><button type="button" data-vnew>Нов прозорец</button><button type="button" class="vx" data-vx aria-label="Затвори">✕</button></div>' +
        '<div class="vb">' + (k === "img" ? '<img src="' + esc(f.url) + '" alt="' + esc(f.name) + '">' :
          k === "pdf" && tedPdfUrl({ href: f.url }) ? '<div class="vpdf" role="document"></div>' :
          k === "pdf" ? '<iframe src="' + esc(f.url) + '#toolbar=1&view=FitH" title="' + esc(f.name) + '"></iframe>' :
          k === "doc" ? '<div class="nda-local-document" role="document">Зареждане…</div>' :
          '<div class="vmsg">Този вид файл не може да се покаже тук.<br>Натиснете „Изтегли“.</div>') + "</div>" +
        (items.length > 1 ? '<div class="vnav">' + items.map(function (x, j) { return '<button type="button" data-vi="' + j + '"' + (j === idx ? ' class="on"' : "") + ">" + esc(x.name) + "</button>"; }).join("") + "</div>" : "");
      var local = v.querySelector(".nda-local-document");
      if (local) import("/mobile/ted-file-preview.mjs?v=1").then(function (mod) {
        if (local.isConnected) return mod.show(local,f.url,f.name);
      }).catch(function () { local.textContent="Прегледът не се зареди. Натиснете „Изтегли“."; });
      var pd = v.querySelector(".vpdf"); if (pd) import("/mobile/ted-png.mjs?v=3").then(function (mod) { if (pd.isConnected) mod.pages(pd, tedPdfUrl({ href: f.url })); }).catch(function () { pd.innerHTML = '<div class="vmsg">Прегледът не се зареди. Натиснете „Изтегли“.</div>'; });
      var im = v.querySelector(".vb img"); if (im) im.onerror = function () { v.querySelector(".vb").innerHTML = '<div class="vmsg">Файлът не се отвори – линкът може да е изтекъл.<br>Поискайте нов линк от DeepShark.</div>'; };
    }
    v.onclick = function (e) {
      if (e.target.closest("[data-vx]")) { v.remove(); return; }
      var vi = e.target.closest("[data-vi]"); if (vi) { show(+vi.getAttribute("data-vi")); return; }
      var f = items[idx];
      if (e.target.closest("[data-vnew]")) { window.open(f.url, "_blank", "noopener"); return; }
      if (e.target.closest("[data-vdl]")) {
        var href = f.url;
        if (/\/(f|sm)\//.test(href)) href += (href.indexOf("?") >= 0 ? "&" : "?") + "dl=1";
        var a = document.createElement("a"); a.href = href; a.download = f.name || "file"; a.rel = "noopener"; document.body.appendChild(a); a.click(); a.remove();
      }
    };
    show(idx || 0);
  }
  function fileClick(e) {
    var a = e.target.closest && e.target.closest("a[href]"); if (a && a.classList.contains("nda-file-get")) return; if (!a || !win || !win.contains(a) || (!(list && list.contains(a)) && !a.closest(".nda-dot-turn.a")) || !isFileUrl(a.href)) return;
    e.preventDefault();
    var box = a.closest(".nda-m,.nda-dot-turn") || list, seen = {}, items = [];
    [].forEach.call(box.querySelectorAll("a[href]:not(.nda-file-get):not([download])"), function (x) {
      if (!isFileUrl(x.href) || seen[x.href]) return; seen[x.href] = 1;
      var name = x.getAttribute("data-name") || (x.classList.contains("nda-dl") ? x.textContent : "").replace(/^[\s\u{1F4C4}\u{1F5BC}\u{FE0F}\u{1F517}]+/u, "").trim();
      items.push({ url: x.href, name: name || decodeURIComponent((x.href.split("?")[0].split("/").pop() || "Файл")) });
    });
    var i = 0; items.forEach(function (it, j) { if (it.url === a.href) i = j; });
    viewFiles(items, i);
  }
  function add(role, html, cls) { var m = document.createElement("div"); m.className = "nda-m " + role + (cls ? " " + cls : ""); m.innerHTML = html; list.appendChild(m); hydrateRich(m); if (role === "a" && cls !== "wait") speaker(m); followChat(true); return m; }

  /* ---- резултатите от планираните задачи на Тед (напомняния, повтарящи се задачи, промени по сайтове) идват тук, в чата, вместо в Telegram.
     Само за влезли служители: при отваряне на прозореца (най-много веднъж на 2 мин) и сам най-много веднъж на 30 мин питаме n8n (ted-inbox) за непрочетените;
     всяко идва като съобщение от Тед в историята, а докато прозорецът е затворен – брояч върху бутона. Грешките са тихи (най-много едно предупреждение). ---- */
  var INBOX_SEEN = "nd-ted-inbox-seen", INBOX_UNREAD = "nd-ted-inbox-unread";
  var inboxBusy = false, inboxOff = false, inboxWarned = false, inboxTimer = null, inboxLast = 0;
  /* пести изпълненията в n8n: общ таймер за всички CRM страници – най-много веднъж на 30 мин сам, при отваряне на Тед – най-много веднъж на 2 мин */
  var INBOX_LAST = "nd-ted-inbox-last", INBOX_EVERY = 30 * 60000, INBOX_OPEN_EVERY = 2 * 60000;
  function inboxAgo() { var t = 0; try { t = +localStorage.getItem(INBOX_LAST) || 0; } catch (e) {} return Date.now() - Math.max(t, inboxLast); }
  function inboxToken() {
    /* CRM: сесията от Supabase клиента (след проверката за служител); иначе само валиден запазен токен – без собствено опресняване */
    if (window.ND && window.ND.token) return window.ND.user ? window.ND.token().then(function (t) { return t || ""; }, function () { return ""; }) : Promise.resolve("");
    var s = null; try { s = JSON.parse(localStorage.getItem(SB_KEY_STORE) || "null"); } catch (e) {}
    return Promise.resolve(s && s.access_token && (!s.expires_at || s.expires_at * 1000 > Date.now() + 30000) ? s.access_token : "");
  }
  function inboxUnread() { try { return +sessionStorage.getItem(INBOX_UNREAD) || 0; } catch (e) { return 0; } }
  function inboxBadge(n) {
    try { if (n) sessionStorage.setItem(INBOX_UNREAD, String(n)); else sessionStorage.removeItem(INBOX_UNREAD); } catch (e) {}
    /* бутонът на DeepShark: кръглият долу вдясно, а на компютър – „DeepShark“ в лявата лента на CRM */
    [fab, document.querySelector("#ndside .sb-ted")].forEach(function (el) {
      if (!el) return;
      var b = el.querySelector(".n");
      if (!n) { if (b) b.remove(); el.setAttribute("aria-label", "DeepShark"); return; }
      if (!b) { b = document.createElement("span"); b.className = "n"; b.setAttribute("aria-hidden", "true"); el.appendChild(b); }
      b.textContent = n > 99 ? "99+" : String(n);
      el.setAttribute("aria-label", "DeepShark – " + n + (n === 1 ? " ново известие" : " нови известия"));
    });
  }
  function inboxShow(items) {
    var seen = []; try { seen = JSON.parse(localStorage.getItem(INBOX_SEEN) || "[]") || []; } catch (e) {}
    var key = function (it) { return String(it.id) + "|" + String(it.created_at || ""); };
    var fresh = items.filter(function (it) { return it && it.id != null && seen.indexOf(key(it)) < 0 && (it.title || it.text); });
    if (!fresh.length) return;
    var live = !!(list && (skill === chatSkill || skill === n8nSkill));
    fresh.forEach(function (it) {
      var text = String(it.title || "").trim() + (it.title && it.text ? "\n" : "") + String(it.text || "").trim();
      seen.push(key(it)); hist.push({ role: "assistant", text: text });
      if (live) add("a", fmt(text));
    });
    save();
    try { localStorage.setItem(INBOX_SEEN, JSON.stringify(seen.slice(-200))); } catch (e) {}
    if (!win || win.hidden) inboxBadge(inboxUnread() + fresh.length);
  }
  function inboxPoll(force) {
    if (inboxOff || inboxBusy || window.NDAshNoWidget) return;
    if (document.visibilityState === "hidden" || inboxAgo() < (force ? INBOX_OPEN_EVERY : INBOX_EVERY)) return;
    inboxBusy = true;
    inboxToken().then(function (tk) {
      if (!tk) return;
      inboxLast = Date.now(); try { localStorage.setItem(INBOX_LAST, String(inboxLast)); } catch (e) {}
      return fetch("/api/assistant", { method: "POST", headers: { Authorization: "Bearer " + tk, "Content-Type": "application/json" }, body: JSON.stringify({ action: "n8n_inbox" }), cache: "no-store" }).then(function (r) {
        if (r.status === 401 || r.status === 403 || r.status === 404) { inboxOff = true; throw new Error("HTTP " + r.status); }
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      }).then(function (j) { if (j && j.disabled) { inboxOff = true; return; } if (j && j.ok && Array.isArray(j.items) && j.items.length) inboxShow(j.items); });
    }).catch(function (e) {
      if (!inboxWarned) { inboxWarned = true; try { console.warn("DeepShark: известията от задачите не се заредиха –", (e && e.message) || e); } catch (x) {} }
    }).then(function () { inboxBusy = false; });
  }
  function inboxOpened() { inboxBadge(0); inboxPoll(true); }
  function inboxStart() {
    if (inboxTimer || window.NDAshNoWidget) return;
    inboxBadge(inboxUnread());
    setTimeout(function () { inboxBadge(inboxUnread()); inboxPoll(false); }, 2500);
    inboxTimer = setInterval(function () { inboxBadge(inboxUnread()); inboxPoll(false); }, 5 * 60000);   /* само поглежда часовника; заявка към n8n – най-много веднъж на 30 мин */
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") inboxPoll(false); });
  }

  /* ---- listen to an answer (local Onyx Piper WAV, falls back to the phone's own Bulgarian voice) ---- */
  var player = null, playingBtn = null, activeTts = null;
  function stopAll() {
    if (player) { try { player.pause(); } catch (e) {} }
    if (activeTts && activeTts.audio) { try { activeTts.audio.pause(); } catch (e) {} }
    try { speechSynthesis.cancel(); } catch (e) {}
    if (playingBtn) playingBtn.classList.remove("on", "ld"); playingBtn = null;
    if (activeTts && typeof activeTts.sync === "function") activeTts.sync();
    activeTts = null;
  }
  // Signed Ted files only. Do not fetch arbitrary URLs from user/assistant text.
  function tedPdfUrl(a) {
    try {
      var u = new URL(a.href);
      if (u.origin !== location.origin && u.origin !== "https://imotinadezhda.bg") return "";
      if (/^\/sm\/[\w-]{16,80}\.pdf$/i.test(u.pathname)) return u.pathname;
      if (!/^\/f\/[a-z0-9_-]{6,100}\.pdf$/i.test(u.pathname) || !/^[a-z0-9]+\.[a-f0-9]{16}$/i.test(u.searchParams.get("k") || "")) return "";
      return u.pathname + "?k=" + u.searchParams.get("k");
    } catch (e) { return ""; }
  }
  function tedImageBox(parent, url, title, immediate, after) {
    var box = document.createElement("div"), b = document.createElement("button");
    box.className = "ted-png"; b.type = "button"; b.textContent = "Виж като снимка";
    box.appendChild(b); if (after && after.parentNode) after.parentNode.insertBefore(box, after.nextSibling); else parent.appendChild(box);
    function start() {
      if (start.on) return; start.on = true;
      b.disabled = true; b.textContent = "Подготвям снимка…";
      import("/mobile/ted-png.mjs?v=3").then(function (mod) {
        if (box.isConnected) mod.preview(box, url, title, viewFiles, function () { followChat(); });
      }).catch(function () { start.on = false; b.disabled = false; b.textContent = "Опитай отново като снимка"; });
    }
    b.onclick = start;
    if (immediate) start();
    else if ("IntersectionObserver" in window) {   /* по-старите отговори: страницата се показва сама, когато се стигне до нея */
      var io = new IntersectionObserver(function (es) { if (es.some(function (x) { return x.isIntersecting; })) { io.disconnect(); start(); } }, { rootMargin: "120px" }); io.observe(box);
    }
  }
  function tedPdfActions(row, fresh) {
    var once = {}; row.querySelectorAll(".nda-file").forEach(function (c) { var u = c.getAttribute("data-file"); if (once[u]) c.remove(); else once[u] = 1; });   /* един и същ файл – една карта */
    if (!staffCtx || !(inCrmPath() || chatChannel() === "ted-web")) return;
    var seen = new Set();
    row.querySelectorAll("a[href]:not(.nda-file-get)").forEach(function(a) {
      var url = tedPdfUrl(a);
      if (!url || seen.has(url)) return;
      seen.add(url);
      var title = (a.getAttribute("data-name") || a.textContent).replace(/^[\s📄]+/u, "").replace(/\.pdf$/i, "").trim();
      if (!title || /[\\/:?]/.test(title)) title = "Ted";
      var auto = fresh && seen.size <= 4;   /* готовите PDF файлове се показват направо в чата */
      tedImageBox(row, url, title.slice(0,100), auto, a.closest(".nda-file"));
    });
  }
  function tedPhotoFollowup(text) {
    if (!staffCtx || !(inCrmPath() || chatChannel() === "ted-web") || !list || text.length > 160 || !/снимка|изображение|\bpng\b|\bjpe?g\b/i.test(text)) return false;
    // Only a direct request for the most recent PDF. Leave edits, questions and other actions to chat.
    var simple = text.toLowerCase().replace(/[,.!?–—-]+/g," ").replace(/\s+/g," ").trim();
    if (!/^(?:а )?(?:сега )?(?:и )?(?:(?:върни|дай|направи|покажи|искам|извади|експортирай|превърни|конвертирай|може ли) )?(?:(?:ми|го|я|това|файла|документа|същия|този|превода|същото|pdf|а|пдф|пълния|превод|като|последния|направения|в|във|на|и|една) )*(?:снимка|изображение|png|jpg|jpeg)(?: за изтегляне)?(?: тук)?(?: в чата)?$/.test(simple)) return false;
    var last = list.querySelector(".nda-m.a:last-child");
    if (!last) return false;
    var links = Array.from(last.querySelectorAll("a[href]")).filter(tedPdfUrl);
    if (links.length !== 1) return false;
    var url = tedPdfUrl(links[0]);
    api.add("u", esc(text));
    var message = api.add("a", "Снимка от последния PDF");
    tedImageBox(message, url, "Ted", true);
    return true;
  }
  function plain(el) { var c = el.cloneNode(true); [].forEach.call(c.querySelectorAll(".tg-msg-actions,.nda-say,.nda-tts,.ted-audio,.acts,a.go,.nda-mc,.nda-img,.ted-png,.nda-file"), function (x) { x.remove(); }); [].forEach.call(c.querySelectorAll("tr"), function (tr) { tr.appendChild(document.createTextNode(". ")); }); return c.textContent.replace(/[•✔📁📎🎤]/g, " ").replace(/\s+/g, " ").trim(); }
  function speakLocal(text, btn) {
    try {
      var u = new SpeechSynthesisUtterance(text); u.lang = "bg-BG"; u.rate = 1;
      var v = speechSynthesis.getVoices().filter(function (x) { return /^bg/i.test(x.lang); })[0]; if (v) u.voice = v;
      u.onend = u.onerror = function () { if (playingBtn === btn) stopAll(); };
      btn.classList.remove("ld"); btn.classList.add("on"); speechSynthesis.speak(u);
    } catch (e) { stopAll(); }
  }
  /* iPhone пуска звук само след докосване: „отключваме“ плейъра и гласа на телефона в самото докосване (микрофон / изпрати / ▶) */
  var SILENT = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";
  function unlockAudio() {
    if (!player) player = new Audio();
    try { if (!playingBtn) { player.src = SILENT; var pp = player.play(); if (pp && pp.catch) pp.catch(function () {}); } } catch (e) {}
    try { if (window.speechSynthesis && !speechSynthesis.speaking) { var u = new SpeechSynthesisUtterance(" "); u.volume = 0; speechSynthesis.speak(u); } } catch (e) {}
  }
  /* дългите отговори се четат на части: първата е къса (бърз старт), следващата се подготвя, докато тече предишната */
  function chunksOf(text) {
    var ss = String(text).match(/[^.!?…;:\n]+[.!?…;:\n]*\s*/g) || [String(text)], out = [], cur = "", lim = 260;
    ss.forEach(function (x) { if (cur && (cur + x).length > lim) { out.push(cur.trim()); cur = ""; lim = 900; } while (x.length > 1000) { out.push(x.slice(0, 1000)); x = x.slice(1000); } cur += x; });
    if (cur.trim()) out.push(cur.trim());
    return out.filter(Boolean);
  }
  function ttsUrl(text) {
    return token().then(function (tk) { return fetch("/api/tts", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tk }, body: JSON.stringify({ text: text, voice: voiceOf(prefs.voice).g, style: prefs.style, provider: "onyx", language: "bg" }) }); })
      .then(function (r) { if (!r.ok) throw new Error("tts " + r.status); return r.blob(); }).then(function (bl) { return URL.createObjectURL(bl); });
  }
  function fmtTime(sec) {
    var n = Math.max(0, Math.floor(Number(sec) || 0)), m = Math.floor(n / 60), s = n % 60;
    return m + ":" + (s < 10 ? "0" : "") + s;
  }
  function speaker(m, fresh) {
    tedPdfActions(m, fresh);
    if (m.querySelector(".nda-say")) return;
    var b = document.createElement("button"); b.type = "button"; b.className = "nda-say"; b.setAttribute("aria-label", "Чуй отговора"); b.title = "Чуй"; b.innerHTML = I.spk;
    var bar = document.createElement("div"); bar.className = "nda-tts"; bar.hidden = true;
    bar.innerHTML = '<audio preload="auto" playsinline></audio><div class="nda-tts-bar" aria-hidden="true"><i></i></div><div class="nda-tts-row"><button type="button" data-tts="toggle">Пусни</button><button type="button" data-tts="replay">Повтори</button><button type="button" data-tts="stop">Спри</button><span class="nda-tts-time">0:00</span></div>';
    var audio = bar.querySelector("audio"), fill = bar.querySelector(".nda-tts-bar>i"), toggle = bar.querySelector("[data-tts=toggle]"), replayBtn = bar.querySelector("[data-tts=replay]"), stopBtn = bar.querySelector("[data-tts=stop]"), clock = bar.querySelector(".nda-tts-time");
    var parts = null, urls = [], pend = {}, idx = 0, loading = false;
    function sync() {
      var playing = audio && !audio.paused && !audio.ended;
      var started = audio && ((audio.currentTime || 0) > 0.05 || idx > 0);
      if (toggle) toggle.textContent = playing ? "Пауза" : (started ? "Продължи" : "Пусни");
      if (b) { b.classList.toggle("on", !!playing); b.classList.toggle("ld", !!loading); }
      var dur = audio && isFinite(audio.duration) ? audio.duration : 0;
      var cur = audio ? (audio.currentTime || 0) : 0;
      if (fill) fill.style.width = (dur ? Math.min(100, (cur / dur) * 100) : 0) + "%";
      if (clock) clock.textContent = fmtTime(cur) + (dur ? " / " + fmtTime(dur) : "");
    }
    function get(i) { if (!parts || i >= parts.length) return Promise.resolve(null); if (urls[i]) return Promise.resolve(urls[i]); if (!pend[i]) pend[i] = ttsUrl(parts[i]).then(function (u) { urls[i] = u; return u; }); return pend[i]; }
    function playAt(i, fromStart) {
      if (!parts || i >= parts.length) { idx = 0; try { audio.pause(); audio.currentTime = 0; } catch (e) {} playingBtn = null; activeTts = null; sync(); return; }
      idx = i; loading = true; sync();
      get(i).then(function (url) {
        loading = false;
        if (!url) { sync(); return; }
        if (audio.getAttribute("src") !== url) audio.src = url;
        if (fromStart) { try { audio.currentTime = 0; } catch (e) {} }
        playingBtn = b; activeTts = { audio: audio, sync: sync };
        var p = audio.play();
        if (p && p.catch) p.catch(function () { speakLocal(parts.slice(i).join(" "), b); sync(); });
        get(i + 1).catch(function () {});
        sync();
      }).catch(function () { loading = false; speakLocal((parts || []).slice(i).join(" "), b); sync(); });
    }
    function startPlay(fromZero) {
      stopAll(); unlockAudio();
      bar.hidden = false;
      parts = parts || chunksOf(plain(m));
      if (!parts.length) { sync(); return; }
      if (fromZero) { idx = 0; try { audio.currentTime = 0; } catch (e) {} }
      playAt(fromZero ? 0 : idx, !!fromZero);
    }
    audio.addEventListener("timeupdate", sync);
    audio.addEventListener("play", sync);
    audio.addEventListener("pause", sync);
    audio.addEventListener("ended", function () { if (idx + 1 < (parts || []).length) playAt(idx + 1, true); else { idx = 0; playingBtn = null; activeTts = null; sync(); } });
    audio.addEventListener("error", function () { if (parts) speakLocal(parts.slice(idx).join(" "), b); sync(); });
    toggle.onclick = function (e) {
      e.stopPropagation();
      if (!audio.paused && !audio.ended) { audio.pause(); playingBtn = null; sync(); return; }
      if (audio.src && (audio.currentTime > 0.05 || idx > 0) && !audio.ended) {
        playingBtn = b; activeTts = { audio: audio, sync: sync };
        var p = audio.play(); if (p && p.catch) p.catch(function () {});
        sync(); return;
      }
      startPlay(false);
    };
    replayBtn.onclick = function (e) {
      e.stopPropagation();
      bar.hidden = false;
      parts = parts || chunksOf(plain(m));
      idx = 0;
      if (urls[0]) {
        stopAll(); unlockAudio();
        audio.src = urls[0];
        try { audio.currentTime = 0; } catch (err) {}
        playingBtn = b; activeTts = { audio: audio, sync: sync };
        var p = audio.play(); if (p && p.catch) p.catch(function () {});
        sync();
        return;
      }
      startPlay(true);
    };
    stopBtn.onclick = function (e) {
      e.stopPropagation();
      try { audio.pause(); audio.currentTime = 0; } catch (err) {}
      idx = 0; playingBtn = null; activeTts = null; b.classList.remove("on", "ld");
      try { speechSynthesis.cancel(); } catch (err) {}
      sync();
    };
    b.onclick = function () {
      if (!bar.hidden && audio && !audio.paused && !audio.ended) { audio.pause(); playingBtn = null; sync(); return; }
      if (!bar.hidden && audio && audio.src && audio.paused && (audio.currentTime > 0.05 || idx > 0)) { toggle.click(); return; }
      startPlay(!audio.src);
    };
    m.appendChild(b);
    m.appendChild(bar);
  }
  /* markdown links and bare URLs become real links; PDF links get a download badge */
  /* ---- превод за банка във фонов режим: следи задачата през /api/tools (до 240 s на стъпка), показва „Преведени X от Y“ и накрая
     бутон за всеки PDF (над 200 стр. → няколко части). Не зависи от лимита на чата (120 s). ---- */
  function trJob(w, jb, onEnd, origin) {
    var ended = false; function end() { if (!ended) { ended = true; if (onEnd) onEnd(); } }
    var box = document.createElement("div"); box.className = "nda-trjob";
    box.style.cssText = "margin-top:10px;padding:10px 12px;border-radius:14px;background:rgba(255,255,255,.75);border:1px solid rgba(122,16,40,.18);font-size:14px";
    var bar = '<div style="height:6px;border-radius:6px;background:rgba(122,16,40,.12);overflow:hidden;margin-top:6px"><i style="display:block;height:100%;width:0;background:#7a1028;transition:width .4s"></i></div>';
    box.innerHTML = '<b>Превод</b> · ' + esc(jb.name || "") + '<div class="st">Започвам… (' + (jb.total_pages || "?") + ' стр.)</div>' + bar;
    w.appendChild(box);
    var st = box.querySelector(".st"), fill = box.querySelector("i"), tries = 0, stopped = false;
    function step() {
      if (stopped) return;
      if (origin && origin.user && window.ND?.user?.id !== origin.user) { end(); return; }
      token().then(function (tk) {
        return fetch("/api/tools", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tk }, cache: "no-store", body: JSON.stringify({ tool: "documents.translate", input: { job_id: jb.job_id, max_ms: 240000 } }) });
      }).then(function (r) { return r.json().catch(function () { return { ok: false, error: "HTTP " + r.status }; }).then(function (v) { v.http = r.status; return v; }); }).then(function (v) {
        var res = v && v.result;
        if (!v || !v.ok || !res) {
          if (v && v.http >= 500 && tries++ < 3) { st.textContent = "Връзката прекъсна – продължавам…"; setTimeout(step, 3000); return; }
          stopped = true; end(); st.innerHTML = '<span style="color:#b00020">' + esc((v && v.error) || "Преводът спря.") + '</span> <button type="button" style="margin-left:6px">Продължи</button>';
          st.querySelector("button").onclick = function () { stopped = false; tries = 0; st.textContent = "Продължавам…"; step(); };
          return;
        }
        tries = 0;
        var tot = res.total_pages || res.source_pages || jb.total_pages || 0, dn = res.translated_pages || 0;
        if (tot) fill.style.width = Math.round(100 * dn / tot) + "%";
        if (res.status === "in_progress") { st.textContent = "Преведени " + dn + " от " + tot + " страници" + (res.language ? " (" + res.language + ")" : "") + "…"; step(); return; }
        stopped = true; fill.style.width = "100%";
        var files = res.files && res.files.length ? res.files : [res];
        st.innerHTML = "✔ Готово: " + tot + " стр. · " + esc(res.heading || "") + "<br>" + files.map(function (f) {
          return fileCard(esc(f.download_url), esc(f.name));
        }).join("") + (res.warnings && res.warnings.length ? '<div style="margin-top:6px;font-size:12px;opacity:.75">' + esc(res.warnings.slice(0, 4).join(" · ")) + "</div>" : "");
        tedPdfActions(st, "translation");
        if (origin && origin.onFiles) { origin.onFiles(files); end(); return; }
        if (origin && (origin.scope === null || origin.scope !== fileScope() || !hist.includes(origin.message))) { end(); return; }
        rememberFiles(files.map(function (f) { return { kind: "pdf", name: f.name, mime: "application/pdf", path: f.path }; }));
        var ha = origin ? origin.message : hist.filter(function (m) { return m && m.role === "assistant"; }).slice(-1)[0];
        if (ha) { ha.text += "\n" + files.map(function (f) { return "[" + f.name + "](" + f.download_url + ")"; }).join("\n"); save(); }
        end();
        try { window.dispatchEvent(new CustomEvent("nd-data-changed")); } catch (e) {}
      }).catch(function (e) { if (tries++ < 3) { setTimeout(step, 3000); return; } stopped = true; end(); st.textContent = "Няма връзка: " + ((e && e.message) || ""); });
    }
    step();
  }
  function tedAudioUrl(u) {
    var raw = String(u || "").replace(/&amp;/g, "&").trim();
    if (/^\/(?:sm|f)\/[\w.-]+\.(wav|mp3|ogg|m4a)(?:[?#].*)?$/i.test(raw)) return raw.split("#")[0];
    try {
      var x = new URL(raw);
      if (x.protocol !== "https:" || x.username || x.password) return "";
      if (!/\.(wav|mp3|ogg|m4a)$/i.test(x.pathname)) return "";
      return x.href;
    } catch (e) { return ""; }
  }
  function tedAudioSlot(u) {
    var href = tedAudioUrl(u); if (!href) return "";
    return '<span class="ted-audio" data-ted-audio="' + esc(href) + '"></span>';
  }
  /* Снимката се показва направо в чата. Ако не се зареди, на нейно място остава линкът към нея. */
  /* файл от нашия сървър → през адреса на сайта (/sm/…), за да се отваря и показва в чата навсякъде */
  function srvUrl(u) { return String(u || "").replace(/^https:\/\/169\.58\.15\.6\/api\/v1\/site-media\/([\w-]{16,80}\.[a-z0-9]{2,5})$/i, "https://imotinadezhda.bg/sm/$1"); }
  var DOC_KIND = { pdf: ["PDF", "PDF документ"], doc: ["DOC", "Word документ"], docx: ["DOC", "Word документ"], xls: ["XLS", "Excel таблица"], xlsx: ["XLS", "Excel таблица"], csv: ["CSV", "Таблица"], ppt: ["PPT", "Презентация"], pptx: ["PPT", "Презентация"], txt: ["TXT", "Текст"], md: ["MD", "Markdown"] };
  function docExt(u, name) { var m = /\.(pdf|docx?|xlsx?|pptx?|csv|txt|md)(?=$|[?#])/i.exec(String(u || "").replace(/&amp;/g, "&")) || /\.(pdf|docx?|xlsx?|pptx?|csv|txt|md)$/i.exec(String(name || "").trim()); return m ? m[1].toLowerCase() : ""; }
  /* истински файл в чата: вид, име, отваряне и сваляне (u и name са вече escaped) */
  function fileCard(u, name) {
    var ext = docExt(u, name), k = DOC_KIND[ext], n = String(name || "").replace(/^[\s📄🔗]+/u, "").trim();
    if (!n || /^(снимка|файл|тук|линк|изтегли|свали|pdf)$/i.test(n) || /^https?:|\/f\/|\/sm\//i.test(n)) n = "Документ." + ext;
    var dl = /\/(f|sm)\//.test(u) ? u + (u.indexOf("?") >= 0 ? "&amp;" : "?") + "dl=1" + (/\/sm\//.test(u) ? "&amp;name=" + encodeURIComponent(n.replace(/&[a-z#0-9]+;/gi, "")) : "") : u;
    return '<span class="nda-file-wrap"><span class="nda-file" data-file="' + u + '"><a class="nda-file-open" href="' + u + '" data-name="' + n.replace(/"/g, "&quot;") + '" target="_blank" rel="noopener"><i class="k-' + ext.slice(0, 3) + '">' + k[0] + '</i><span class="nda-file-thumb" aria-hidden="true"><strong>' + n.replace(/\.[a-z0-9]+$/i, "") + '</strong><em></em><em></em><em></em><em></em></span><span><b>' + n + '</b><i class="nda-file-ok" aria-hidden="true">✓</i><small>' + k[1] + '</small></span></a><span class="nda-file-tools"><button type="button" class="nda-file-share" data-file-share="' + u + '" aria-label="Сподели"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 16V5"/><path d="M8 8l4-4 4 4"/><path d="M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/></svg></button><button type="button" class="nda-file-more" data-file-more="1" aria-label="Още">⋯</button></span><span class="nda-file-acts"><a class="nda-file-open nda-file-preview" href="' + u + '" data-name="' + n.replace(/"/g, "&quot;") + '" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>Преглед</a><a class="nda-file-get" href="' + dl + '" download aria-label="Изтегли ' + n.replace(/"/g, "&quot;") + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 4v11"/><path d="M7 11l5 5 5-5"/><path d="M5 20h14"/></svg>Изтегли</a></span></span><button type="button" class="nda-file-save" data-file-save="1"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M7 4h10v16l-5-3-5 3z"/></svg>Запази в проект</button></span>';
  }
  function isPicUrl(u) {
    var s = String(u || "").split("#")[0];
    return /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(s) || /\.(png|jpe?g|webp|gif)(\?|$)/i.test(s);
  }
  function picHref(u) {
    var s = String(u || "");
    if (/^https?:\/\//i.test(s) || /^data:image\//i.test(s) || /^\/(?:sm|f)\//i.test(s)) return s;
    return "";
  }
  function picHtml(u, name) {
    var href = picHref(u); if (!href) return "";
    var n = String(name || "Снимка").replace(/"/g, "&quot;");
    var dl = /\/(f|sm)\//.test(href) ? href + (href.indexOf("?") >= 0 ? "&amp;" : "?") + "dl=1" : href;
    return '<span class="nda-pic-card"><a class="nda-pic" href="' + href + '" target="_blank" rel="noopener"><img class="nda-img" src="' + href + '" alt="' + n + '"></a><button type="button" class="nda-pic-expand" data-pic-expand="1" aria-label="Отвори изображението"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg></button>' +
      '<span class="nda-pic-kind"><i aria-hidden="true">✓</i>PNG изображение</span>' +
      '<span class="nda-pic-acts"><a class="nda-dl nda-file-get" href="' + dl + '" download="' + n + '" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 4v11"/><path d="M7 11l5 5 5-5"/><path d="M5 20h14"/></svg>Изтегли</a><button type="button" class="nda-pic-edit" data-pic-edit="1"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 20h4l10-10-4-4L4 16v4z"/><path d="M13 7l4 4"/></svg>Редактирай</button><button type="button" class="nda-pic-share" data-pic-share="' + href + '" aria-label="Сподели"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 16V5"/><path d="M8 8l4-4 4 4"/><path d="M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/></svg></button></span></span>';
  }
  function replyMediaHtml(j, text) {
    var seen = {}, html = [], src = String(text || "");
    function take(x) {
      if (!x) return;
      var mime = String(x.mime || x.type || "").split(";")[0].toLowerCase();
      var name = x.name || "Снимка";
      var url = x.url || x.download_url || x.src || "";
      if (!url && x.data && /^image\//.test(mime || "image/png")) url = "data:" + (mime || "image/png") + ";base64," + x.data;
      url = srvUrl(url); if (!url || seen[url] || src.indexOf(url) >= 0) return; seen[url] = 1;
      if (/^image\//.test(mime) || isPicUrl(url)) html.push(picHtml(esc(url), esc(name)));
      else if (/^audio\//.test(mime) || tedAudioUrl(url)) html.push(tedAudioSlot(url) || ('<a class="nda-dl" href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(name) + "</a>"));
      else if (docExt(url,x.name)) html.push(fileCard(esc(url),esc(x.name||"")));
      else html.push('<a class="nda-dl" href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(name) + "</a>");
    }
    (Array.isArray(j && j.images) ? j.images : []).forEach(take);
    (Array.isArray(j && j.files) ? j.files : []).forEach(take);
    return html.join("");
  }
  document.addEventListener("error", function (e) {
    var im = e.target, a = im && im.classList && im.classList.contains("nda-img") && im.closest("a.nda-pic"); if (!a) return;
    a.className = "nda-dl"; a.textContent = "🖼️ " + (im.alt || "Снимка") + " – отвори";
  }, true);
  function inlineFmt(escaped) {
    var h = String(escaped || "").replace(/\s*\((?:doc_|client_)?id[:\s`]*[0-9a-f-]{20,40}`?\)/gi, "").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>"); /* вътрешните номера не се показват */
    var slots = [];
    function hold(html) { slots.push(html); return "\u0000L" + (slots.length - 1) + "\u0000"; }
    // Keep CRM routes on the current site even when the answer comes from
    // another screen. Only link actual CRM pages, never arbitrary relative paths.
    function crmUrl(value) {
      return /^(?:(?:\.\/|\/mobile\/crm\/)?crm-(?:nachalo|imoti|klienti|brokeri|kalendar|kompanii|sdelki|dogovori|naemi|nc|poshta|chat)\.html)(?:[?#][^\s<>"']*)?$/.test(value)
        ? "/mobile/crm/" + value.replace(/^(?:\.\/|\/mobile\/crm\/)/, "") : "";
    }
    h = h.replace(/!?\[([^\]]{1,120})\]\(((?:https?:|data:image\/|\/(?:sm|f)\/|(?:\.\/|\/mobile\/crm\/)?crm-)[^)\s]+)\)/g, function (m, a, u) {
      if (/^(?:\.\/|\/mobile\/crm\/)?crm-/.test(u)) {
        u = crmUrl(u);
        if (!u) return m;
        return hold('<a class="nda-dl nda-chat-link" href="' + u + '" target="_blank" rel="noopener">' + a + "</a>");
      }
      var au = tedAudioSlot(u); if (au) return hold(au);
      u = srvUrl(u); if (isPicUrl(u)) return hold(picHtml(u, a));
      if (isFileUrl(u.replace(/&amp;/g, "&")) && docExt(u, a)) return hold(fileCard(u, a));
      return hold('<a class="nda-dl nda-chat-link" href="' + u + '" target="_blank" rel="noopener">' + (/\.pdf/i.test(a + u) ? "📄 " : "🔗 ") + a + "</a>");
    });
    h = h.replace(/(^|[\s(>])((?:https?:\/\/|\/(?:sm|f)\/|(?:\.\/|\/mobile\/crm\/)?crm-)[^\s<)"']+)/g, function (m, pre, u) {
      var tail = (/[.,;:!…]+$/.exec(u) || [""])[0]; u = srvUrl(tail ? u.slice(0, -tail.length) : u);
      if (/^(?:\.\/|\/mobile\/crm\/)?crm-/.test(u)) {
        u = crmUrl(u);
        if (!u) return m;
      }
      var au = tedAudioSlot(u); if (au) return pre + au + tail;
      if (isPicUrl(u)) return pre + picHtml(u, "Снимка") + tail;
      if (isFileUrl(u.replace(/&amp;/g, "&")) && docExt(u)) return pre + fileCard(u, "") + tail;
      return pre + '<a class="nda-dl nda-chat-link" href="' + u + '" target="_blank" rel="noopener">' + u.replace(/^https?:\/\//, "").slice(0, 60) + (u.length > 68 ? "…" : "") + "</a>" + tail;
    });
    return h.replace(/\u0000L(\d+)\u0000/g, function (_, i) { return slots[+i] || ""; });
  }
  function isNumCell(s) { return /^[-+]?\d{1,3}(?:[ \u00a0.,]\d{3})*(?:[.,]\d+)?(?:\s*[€%]| ?м²| ?EUR)?$/i.test(String(s || "").trim()); }
  function splitRow(line) {
    var s = String(line || "").trim().replace(/^\|/, "").replace(/\|$/, "");
    return s.split("|").map(function (c) { return c.trim(); });
  }
  function isTableSep(line) { return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line || ""); }
  function isTableRow(line) { return /\|/.test(line || "") && splitRow(line).length >= 2; }
  function renderMdTable(rows) {
    if (!rows.length) return "";
    var head = rows[0], body = rows.slice(1), numeric = head.map(function (_, i) { return body.length && body.every(function (r) { return !r[i] || isNumCell(r[i]); }); });
    var html = '<div class="ted-table-wrap"><table class="ted-md-table"><thead><tr>' + head.map(function (c, i) { return '<th data-col="' + i + '" class="' + (numeric[i] ? "num" : "") + '" tabindex="0" title="Подреди">' + inlineFmt(esc(c)) + "</th>"; }).join("") + "</tr></thead><tbody>";
    body.forEach(function (r, ri) {
      html += "<tr data-i=\"" + ri + "\">" + head.map(function (_, i) { var v = r[i] == null ? "" : r[i]; return '<td class="' + (numeric[i] || isNumCell(v) ? "num" : "") + '">' + inlineFmt(esc(v)) + "</td>"; }).join("") + "</tr>";
    });
    return html + "</tbody></table></div>";
  }
  function renderCode(lang, code) {
    var label = String(lang || "код").replace(/[^\w.+#-]/g, "").slice(0, 24) || "код";
    return '<div class="ted-code"><div class="ted-code-bar"><span class="ted-lang">' + esc(label) + '</span><button type="button" data-ted-copy="1">Копирай</button></div><pre><code>' + esc(code) + "</code></pre></div>";
  }
  function mermaidSvg(src) {
    var raw = String(src || "").replace(/\r/g, "").trim();
    var lines = raw.split("\n").map(function (l) { return l.replace(/%%.*$/, "").trim(); }).filter(Boolean);
    if (!lines.length) return "";
    var hm = /^(?:graph|flowchart)\s+(TD|TB|LR|RL|BT)\b/i.exec(lines[0]);
    if (!hm) return "";
    var dir = hm[1].toUpperCase(); if (dir === "TB") dir = "TD";
    var nodes = {}, order = [], edges = [];
    function take(tok) {
      tok = String(tok || "").trim();
      var m, id, label, shape = "rect";
      if ((m = /^([A-Za-z][\w-]*)\(\((.+)\)\)$/.exec(tok))) { id = m[1]; label = m[2]; shape = "circle"; }
      else if ((m = /^([A-Za-z][\w-]*)\{(.+)\}$/.exec(tok))) { id = m[1]; label = m[2]; shape = "diamond"; }
      else if ((m = /^([A-Za-z][\w-]*)\[(.+)\]$/.exec(tok))) { id = m[1]; label = m[2]; }
      else if ((m = /^([A-Za-z][\w-]*)\((.+)\)$/.exec(tok))) { id = m[1]; label = m[2]; shape = "round"; }
      else if ((m = /^([A-Za-z][\w-]*)$/.exec(tok))) { id = m[1]; label = m[1]; }
      else return "";
      if (!nodes[id]) { nodes[id] = { id: id, label: label, shape: shape }; order.push(id); }
      else if (label && label !== id) { nodes[id].label = label; nodes[id].shape = shape; }
      return id;
    }
    lines.slice(1).forEach(function (line) {
      var em = /^(.+?)\s*(-->|---|-.->|==>|--x)\s*(?:\|([^|]*)\|\s*)?(.+)$/.exec(line);
      if (em) { var a = take(em[1]), b = take(em[4]); if (a && b) edges.push({ from: a, to: b, label: em[3] || "" }); }
      else take(line);
    });
    if (!order.length) return "";
    var incoming = {}; order.forEach(function (id) { incoming[id] = 0; });
    edges.forEach(function (e) { incoming[e.to] = (incoming[e.to] || 0) + 1; });
    var rank = {}, q = order.filter(function (id) { return !incoming[id]; }); if (!q.length) q = [order[0]];
    q.forEach(function (id) { rank[id] = 0; });
    for (var qi = 0; qi < q.length; qi++) {
      var cur = q[qi];
      edges.forEach(function (e) { if (e.from === cur && (rank[e.to] == null || rank[e.to] < rank[cur] + 1)) { rank[e.to] = rank[cur] + 1; q.push(e.to); } });
    }
    order.forEach(function (id) { if (rank[id] == null) rank[id] = 0; });
    var layers = [];
    order.forEach(function (id) { (layers[rank[id]] || (layers[rank[id]] = [])).push(id); });
    var horiz = dir === "LR" || dir === "RL", nw = 118, nh = 40, gx = 36, gy = 28;
    var cols = horiz ? layers.length : Math.max.apply(null, layers.map(function (l) { return l.length; }));
    var rowsN = horiz ? Math.max.apply(null, layers.map(function (l) { return l.length; })) : layers.length;
    var width = Math.max(220, cols * (nw + gx) + 24), height = Math.max(90, rowsN * (nh + gy) + 24);
    var pos = {};
    layers.forEach(function (layer, li) {
      layer.forEach(function (id, ni) {
        var x, y;
        if (horiz) { x = 16 + li * (nw + gx); y = 16 + ni * (nh + gy) + ((rowsN - layer.length) * (nh + gy) / 2); if (dir === "RL") x = width - nw - 16 - li * (nw + gx); }
        else { x = 16 + ni * (nw + gx) + ((cols - layer.length) * (nw + gx) / 2); y = 16 + li * (nh + gy); if (dir === "BT") y = height - nh - 16 - li * (nh + gy); }
        pos[id] = { x: x, y: y };
      });
    });
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + width + " " + height + '" role="img" aria-label="Диаграма">';
    svg += '<defs><marker id="tedArr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#2563eb"/></marker></defs>';
    edges.forEach(function (e) {
      var a = pos[e.from], b = pos[e.to]; if (!a || !b) return;
      var x1 = a.x + nw / 2, y1 = a.y + nh / 2, x2 = b.x + nw / 2, y2 = b.y + nh / 2;
      svg += '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="#2563eb" stroke-width="1.6" marker-end="url(#tedArr)"/>';
      if (e.label) svg += '<text x="' + ((x1 + x2) / 2) + '" y="' + ((y1 + y2) / 2 - 4) + '" text-anchor="middle" font-size="11" fill="#374151" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Inter,Helvetica Neue,Arial,sans-serif">' + esc(e.label) + "</text>";
    });
    order.forEach(function (id) {
      var n = nodes[id], p = pos[id], label = esc(n.label).slice(0, 42);
      if (n.shape === "diamond") svg += '<polygon points="' + (p.x + nw / 2) + "," + p.y + " " + (p.x + nw) + "," + (p.y + nh / 2) + " " + (p.x + nw / 2) + "," + (p.y + nh) + " " + p.x + "," + (p.y + nh / 2) + '" fill="#f9fafb" stroke="#2563eb" stroke-width="1.5"/>';
      else if (n.shape === "circle") svg += '<ellipse cx="' + (p.x + nw / 2) + '" cy="' + (p.y + nh / 2) + '" rx="' + (nw / 2) + '" ry="' + (nh / 2) + '" fill="#f9fafb" stroke="#2563eb" stroke-width="1.5"/>';
      else svg += '<rect x="' + p.x + '" y="' + p.y + '" width="' + nw + '" height="' + nh + '" rx="' + (n.shape === "round" ? 16 : 8) + '" fill="#f9fafb" stroke="#2563eb" stroke-width="1.5"/>';
      svg += '<text x="' + (p.x + nw / 2) + '" y="' + (p.y + nh / 2 + 4) + '" text-anchor="middle" font-size="12" fill="#0f172a" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Inter,Helvetica Neue,Arial,sans-serif">' + label + "</text>";
    });
    return svg + "</svg>";
  }
  function renderMermaid(src) {
    var svg = mermaidSvg(src);
    if (svg) return '<div class="ted-mermaid">' + svg + "</div>";
    return renderCode("mermaid", src);
  }
  function fmtMdChunk(text) {
    var lines = String(text || "").split("\n"), out = [], i = 0;
    function flushPara(buf) { if (buf.length) out.push(inlineFmt(esc(buf.join("\n"))).replace(/(^|\n)[*-] /g, "$1• ")); }
    while (i < lines.length) {
      if (isTableRow(lines[i]) && i + 1 < lines.length && (isTableSep(lines[i + 1]) || isTableRow(lines[i + 1]))) {
        var rows = [splitRow(lines[i])]; i++;
        if (i < lines.length && isTableSep(lines[i])) i++;
        while (i < lines.length && isTableRow(lines[i]) && !isTableSep(lines[i])) { rows.push(splitRow(lines[i])); i++; }
        out.push(renderMdTable(rows));
        continue;
      }
      var hm = /^(#{1,3})\s+(.+)$/.exec(lines[i]);
      if (hm) { var tag = hm[1].length === 1 ? "h3" : hm[1].length === 2 ? "h4" : "h5"; out.push("<" + tag + ' class="ted-h">' + inlineFmt(esc(hm[2])) + "</" + tag + ">"); i++; continue; }
      if (/^\s*\d+\.\s+/.test(lines[i])) {
        var items = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) { items.push(lines[i].replace(/^\s*\d+\.\s+/, "")); i++; }
        out.push('<ol class="ted-ol">' + items.map(function (it) { return "<li>" + inlineFmt(esc(it)) + "</li>"; }).join("") + "</ol>");
        continue;
      }
      if (/^\s*[-*]\s+\[[ xX]\]\s+/.test(lines[i])) {
        var checks = [];
        while (i < lines.length && /^\s*[-*]\s+\[[ xX]\]\s+/.test(lines[i])) {
          var ck = /^\s*[-*]\s+\[([ xX])\]\s+(.*)$/.exec(lines[i]);
          checks.push('<label class="ted-check"><input type="checkbox"' + (ck[1] !== " " ? " checked" : "") + " disabled> " + inlineFmt(esc(ck[2])) + "</label>");
          i++;
        }
        out.push(checks.join(""));
        continue;
      }
      if (/^\s*[-*]\s+/.test(lines[i])) {
        var bullets = [];
        while (i < lines.length && /^\s*[-*]\s+/.test(lines[i]) && !/^\s*[-*]\s+\[[ xX]\]\s+/.test(lines[i])) { bullets.push(lines[i].replace(/^\s*[-*]\s+/, "")); i++; }
        out.push('<ul class="ted-ul">' + bullets.map(function (it) { return "<li>" + inlineFmt(esc(it)) + "</li>"; }).join("") + "</ul>");
        continue;
      }
      var para = [];
      while (i < lines.length && lines[i] !== "" && !isTableRow(lines[i]) && !/^(#{1,3})\s+/.test(lines[i]) && !/^\s*\d+\.\s+/.test(lines[i]) && !/^\s*[-*]\s+/.test(lines[i])) { para.push(lines[i]); i++; }
      if (para.length) flushPara(para);
      else { if (lines[i] === "") out.push(""); i++; }
    }
    return out.join("\n");
  }
  function fmt(t) {
    var src = String(t == null ? "" : t), parts = [], re = /```([^\n`]*)\n?([\s\S]*?)```/g, last = 0, m;
    while ((m = re.exec(src))) {
      if (m.index > last) parts.push({ t: "md", v: src.slice(last, m.index) });
      var lang = String(m[1] || "").trim().split(/\s+/)[0].toLowerCase();
      var kind = lang === "mermaid" ? "mermaid" : /^(json:)?graphic[-_]?card$/.test(lang) ? "graphic" : "code";
      parts.push({ t: kind, lang: lang, v: String(m[2] || "").replace(/\n$/, "") });
      last = m.index + m[0].length;
    }
    if (last < src.length) parts.push({ t: "md", v: src.slice(last) });
    if (!parts.length) parts.push({ t: "md", v: src });
    return parts.map(function (p) { return p.t === "mermaid" ? renderMermaid(p.v) : p.t === "graphic" ? renderGraphicFence(p.v) : p.t === "code" ? renderCode(p.lang, p.v) : fmtMdChunk(p.v); }).join("");
  }
  function uiTableModel(block) {
    var cols = [], rows = [];
    if (Array.isArray(block.columns) && block.columns.length) cols = block.columns.map(function (c) { return typeof c === "string" ? c : String((c && (c.label || c.key || c.title)) || ""); });
    var raw = Array.isArray(block.rows) ? block.rows : Array.isArray(block.data) ? block.data : [];
    raw.forEach(function (r) {
      if (Array.isArray(r)) { if (!cols.length) cols = r.map(function (_, i) { return "Кол. " + (i + 1); }); rows.push(r.map(function (c) { return c == null ? "" : String(c); })); }
      else if (r && typeof r === "object") {
        if (!cols.length) cols = Object.keys(r);
        rows.push(cols.map(function (c) { var key = typeof block.columns !== "undefined" && block.columns[cols.indexOf(c)] && block.columns[cols.indexOf(c)].key; return String(r[key || c] == null ? "" : r[key || c]); }));
      }
    });
    if (!cols.length && Array.isArray(block.headers)) cols = block.headers.map(String);
    return { cols: cols, rows: rows };
  }
  function chartSvg(block) {
    var kind = String(block.chart || block.chartType || block.kind || "bar").toLowerCase();
    var labels = [], values = [], labelsOfValues = [];
    function point(raw) {
      var n = Number(raw), valid = Number.isFinite(n) && (typeof raw === "number" || (typeof raw === "string" && raw.trim()));
      labelsOfValues.push(valid ? String(n) : "Няма числова стойност");
      return n;
    }
    if (Array.isArray(block.labels) && Array.isArray(block.values)) { labels = block.labels.map(String); values = block.values.map(point); }
    else if (Array.isArray(block.data)) block.data.forEach(function (d, i) { if (d && typeof d === "object") { labels.push(String(d.label || d.name || i + 1)); values.push(point(d.value != null ? d.value : d.y)); } else { labels.push(String(i + 1)); values.push(point(d)); } });
    values = values.map(function (n) { return Number.isFinite(n) ? n : 0; });
    if (!values.length) return "";
    var w = 320, h = 180, pad = 28, max = Math.max.apply(null, values.concat([1])), min = Math.min.apply(null, values.concat([0])), span = Math.max(1e-6, max - Math.min(0, min));
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + " " + h + '" role="' + (kind === "line" || kind === "pie" ? "img" : "group") + '">';
    if (kind === "pie") {
      var sum = values.reduce(function (a, b) { return a + Math.max(0, b); }, 0) || 1, ang = -Math.PI / 2, cx = 90, cy = 90, r = 70;
      var colors = ["#2563eb", "#10a37f", "#6366f1", "#d97706", "#dc2626", "#0f172a"];
      values.forEach(function (v, i) {
        var slice = Math.max(0, v) / sum * Math.PI * 2, x1 = cx + r * Math.cos(ang), y1 = cy + r * Math.sin(ang); ang += slice;
        var x2 = cx + r * Math.cos(ang), y2 = cy + r * Math.sin(ang), large = slice > Math.PI ? 1 : 0;
        svg += '<path d="M' + cx + " " + cy + " L" + x1 + " " + y1 + " A" + r + " " + r + " 0 " + large + " 1 " + x2 + " " + y2 + ' Z" fill="' + colors[i % colors.length] + '"/>';
        svg += '<text x="180" y="' + (28 + i * 16) + '" font-size="11" fill="#374151" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Inter,Helvetica Neue,Arial,sans-serif">' + esc(labels[i] || "") + " · " + esc(String(v)) + "</text>";
      });
    } else if (kind === "line") {
      var pts = values.map(function (v, i) { var x = pad + (values.length === 1 ? (w - pad * 2) / 2 : i * (w - pad * 2) / (values.length - 1)); var y = h - pad - ((v - Math.min(0, min)) / span) * (h - pad * 2); return x + "," + y; }).join(" ");
      svg += '<polyline fill="none" stroke="#2563eb" stroke-width="2.4" points="' + pts + '"/>';
      values.forEach(function (v, i) { var x = pad + (values.length === 1 ? (w - pad * 2) / 2 : i * (w - pad * 2) / (values.length - 1)); var y = h - pad - ((v - Math.min(0, min)) / span) * (h - pad * 2); svg += '<circle cx="' + x + '" cy="' + y + '" r="3.2" fill="#10a37f"/>'; });
    } else {
      var bw = Math.max(10, (w - pad * 2) / values.length - 8);
      values.forEach(function (v, i) {
        var bh = ((v - Math.min(0, min)) / span) * (h - pad * 2), x = pad + i * ((w - pad * 2) / values.length) + 4, y = h - pad - bh;
        var name = labels[i] || String(i + 1), value = labelsOfValues[i], label = name + " · " + value;
        svg += '<g tabindex="0" role="img" aria-label="' + esc(label) + '" data-chart-value="' + esc(label.length <= 20 ? label : value) + '">';
        svg += '<rect x="' + x + '" y="' + y + '" width="' + bw + '" height="' + Math.max(1, bh) + '" rx="4" fill="#2563eb"/>';
        svg += '<text x="' + (x + bw / 2) + '" y="' + (h - 8) + '" text-anchor="middle" font-size="10" fill="#374151" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Inter,Helvetica Neue,Arial,sans-serif">' + esc(String(labels[i] || "").slice(0, 10)) + "</text>";
        svg += '<path d="M' + (x - 4) + ' ' + pad + 'h' + ((w - 2 * pad) / values.length) + 'V' + h + 'H' + (x - 4) + 'Z" fill="transparent" pointer-events="all"/></g>';
      });
      svg += '<text data-chart-readout="" x="160" y="18" text-anchor="middle" font-size="13" fill="#0f172a" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Inter,Helvetica Neue,Arial,sans-serif" pointer-events="none" aria-hidden="true"></text>';
    }
    return svg + "</svg>";
  }
  function calcEval(expr, vars) {
    var s = String(expr || ""), i = 0;
    function peek() { return s.charAt(i); }
    function eat() { return s.charAt(i++); }
    function skip() { while (/\s/.test(peek())) i++; }
    function num() {
      skip();
      if (peek() === "(") { eat(); var v = add(); skip(); if (peek() === ")") eat(); return v; }
      if (/[A-Za-z_]/.test(peek())) { var id = ""; while (/[A-Za-z0-9_]/.test(peek())) id += eat(); return Number(vars[id]) || 0; }
      var n = ""; if (peek() === "+" || peek() === "-") n += eat(); while (/[0-9.]/.test(peek())) n += eat();
      return Number(n) || 0;
    }
    function mul() { var v = num(); skip(); while (peek() === "*" || peek() === "/") { var op = eat(); var r = num(); v = op === "*" ? v * r : (r ? v / r : 0); skip(); } return v; }
    function add() { var v = mul(); skip(); while (peek() === "+" || peek() === "-") { var op = eat(); var r = mul(); v = op === "+" ? v + r : v - r; skip(); } return v; }
    if (!/^[-+*/().\sA-Za-z0-9_]+$/.test(s)) return 0;
    return add();
  }
  function gcAccent(v) {
    var s = String(v || "").toLowerCase();
    if (s === "white") return "#ffffff";
    if (s === "green" || s === "ok" || s === "up" || s === "success") return "#16a34a";
    if (s === "blue" || s === "info") return "#2563eb";
    if (s === "amber" || s === "warn" || s === "warning") return "#d97706";
    if (s === "red" || s === "bad" || s === "down") return "#dc2626";
    if (/^#[0-9a-f]{3}$/i.test(String(v || "")) || /^#[0-9a-f]{6}$/i.test(String(v || ""))) return String(v);
    return "#dc2626";
  }
  function gcHex(v) {
    var s = String(v == null ? "" : v).trim();
    return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(s) ? s.toLowerCase() : "";
  }
  function gcHex6(v) {
    var h = gcHex(v); if (!h) return "";
    if (h.length === 4) return "#" + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2) + h.charAt(3) + h.charAt(3);
    return h;
  }
  function hexToRgb(hex) {
    var h = gcHex6(hex); if (!h) return null;
    return { r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) };
  }
  function relLum(hex) {
    var rgb = hexToRgb(hex); if (!rgb) return 0;
    function chan(c) { c = c / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
    return 0.2126 * chan(rgb.r) + 0.7152 * chan(rgb.g) + 0.0722 * chan(rgb.b);
  }
  function contrastRatio(a, b) {
    var L1 = relLum(a), L2 = relLum(b), hi = Math.max(L1, L2), lo = Math.min(L1, L2);
    return (hi + 0.05) / (lo + 0.05);
  }
  function pickReadableText(bgHex, preferredHex) {
    var bg = gcHex6(bgHex) || "#000000", pref = gcHex6(preferredHex);
    if (pref && contrastRatio(pref, bg) >= 7) return pref;
    var dark = relLum(bg) < 0.45;
    var named = dark ? ["#ffffff", "#fffdf9"] : ["#111827", "#1e1b18"];
    var fallback = named.concat(["#ffffff", "#fffdf9", "#111827", "#1e1b18", "#000000"]);
    function bestOf(list, min) {
      var best = "", bestC = 0, i, ratio;
      for (i = 0; i < list.length; i++) {
        ratio = contrastRatio(list[i], bg);
        if (ratio >= min && ratio > bestC) { bestC = ratio; best = list[i]; }
      }
      return best;
    }
    return bestOf(named, 7) || bestOf(fallback, 7) || bestOf(fallback, 4.5) || bestOf(fallback, 0) || (dark ? "#ffffff" : "#111827");
  }
  function gcMix(a, b, t) {
    var A = hexToRgb(a), B = hexToRgb(b); if (!A || !B) return gcHex6(a) || gcHex6(b) || "#000000";
    function hx(n) { n = Math.max(0, Math.min(255, Math.round(n))); var s = n.toString(16); return s.length < 2 ? "0" + s : s; }
    return "#" + hx(A.r + (B.r - A.r) * t) + hx(A.g + (B.g - A.g) * t) + hx(A.b + (B.b - A.b) * t);
  }
  function gcMinContrast(fg, bg, surface) {
    return Math.min(contrastRatio(fg, bg), contrastRatio(fg, surface));
  }
  function gcEnsureMuted(surface, text, preferred) {
    var pref = gcHex6(preferred);
    if (pref && contrastRatio(pref, surface) >= 4.5) return preferred && gcHex(preferred) ? preferred : pref;
    var base = gcHex6(text) || pickReadableText(surface, ""), best = base, i, mixed;
    for (i = 1; i <= 10; i++) {
      mixed = gcMix(base, surface, i / 16);
      if (contrastRatio(mixed, surface) >= 4.5) best = mixed; else break;
    }
    return contrastRatio(best, surface) >= 4.5 ? best : base;
  }
  function gcLiveTone(pct) {
    pct = gcPct(pct);
    if (pct <= 33) return "low";
    if (pct <= 69) return "mid";
    return "high";
  }
  function gcEnforceTheme(theme) {
    var t = theme && typeof theme === "object" ? theme : {};
    var bg = gcHex6(t.bg) || "#ffffff", surface = gcHex6(t.surface) || bg;
    var textPref = gcHex6(t.text), textPick, mutedPref;
    var twoTone = /^(#5c1022|#8f1d2c)$/.test(bg) && surface === "#ffffff";
    if (twoTone) {
      t.bg_text = "#ffffff";
      t.surface_text = "#111827";
      t.text = "#111827";
    } else if (textPref && gcMinContrast(textPref, bg, surface) >= 7) t.text = t.text;
    else {
      textPick = pickReadableText(surface, t.text);
      if (contrastRatio(textPick, bg) < 7) {
        var alt = pickReadableText(bg, textPick);
        if (gcMinContrast(alt, bg, surface) > gcMinContrast(textPick, bg, surface)) textPick = alt;
      }
      if (gcMinContrast(gcHex6(textPick) || textPick, bg, surface) < 7) {
        textPick = gcMinContrast("#ffffff", bg, surface) >= gcMinContrast("#111827", bg, surface) ? "#ffffff" : "#111827";
      }
      t.text = textPick;
    }
    mutedPref = t.muted;
    t.muted = gcEnsureMuted(surface, t.surface_text || t.text, mutedPref);
    t.bg_text = t.bg_text || (contrastRatio("#ffffff", bg) >= 7 ? "#ffffff" : pickReadableText(bg, t.text));
    t.surface_text = t.surface_text || (contrastRatio(t.text, surface) >= 7 ? t.text : pickReadableText(surface, t.text));
    if (contrastRatio(t.bg_text, bg) < 7) t.bg_text = pickReadableText(bg, t.bg_text);
    if (contrastRatio(t.surface_text, surface) < 7) t.surface_text = pickReadableText(surface, t.surface_text);
    t.mode = relLum(surface) >= 0.45 ? "light" : "dark";
    t.on_accent = pickReadableText(gcHex6(t.accent) || "#22c55e", t.bg);
    t.btn_fg = pickReadableText(surface, t.text);
    t.file_fg = pickReadableText(bg, t.text);
    t.badge_bg = gcMix(surface, gcHex6(t.accent) || "#22c55e", 0.28);
    t.badge_fg = (gcHex6(t.accent) && contrastRatio(t.accent, t.badge_bg) >= 4.5) ? t.accent : pickReadableText(t.badge_bg, t.text);
    t.done = t.mode === "light" ? "#16a34a" : "#4ade80";
    t.todo = t.mode === "light" ? "#d97706" : "#fcd34d";
    if (!gcHex6(t.border) || contrastRatio(gcHex6(t.border), bg) < 1.35) t.border = gcMix(bg, gcHex6(t.text) || "#ffffff", 0.32);
    if (t.mode === "dark") {
      t.bg_text = "#fdf6e7";
      t.surface_text = (gcHex6(t.surface) && relLum(gcHex6(t.surface)) >= 0.45) ? (t.surface_text || "#0f172a") : "#fdf6e7";
      t.muted = "#f5e2b0";
      if (contrastRatio(gcHex6(t.text) || "", surface) < 7) t.text = t.surface_text;
      t.btn_fg = t.surface_text;
      t.file_fg = t.bg_text;
    } else {
      t.bg = t.bg || "#ffffff";
      t.surface = t.surface || "#f9fafb";
      t.text = t.text || "#0f172a";
      t.bg_text = t.bg_text || "#0f172a";
      t.surface_text = t.surface_text || "#0f172a";
      if (!gcHex6(t.muted) || contrastRatio(gcHex6(t.muted), gcHex6(t.surface) || "#f9fafb") < 4.5) t.muted = "#6b7280";
      if (!t.preset) t.border = t.border && gcHex6(t.border) ? t.border : "#e5e7eb";
      else if (!gcHex6(t.border)) t.border = "#e5e7eb";
    }
    return t;
  }
  var GC_DARK = { bg: "#0d0e11", surface: "#16181d", text: "#fdf6e7", muted: "#f5e2b0", border: "#2c2e33" };
  var GC_LIGHT = { bg: "#ffffff", surface: "#f9fafb", text: "#0f172a", muted: "#6b7280", border: "#e5e7eb" };
  var GC_GPT_DEFAULT = { mode: "light", bg: "#ffffff", surface: "#f9fafb", text: "#0f172a", muted: "#6b7280", border: "#e5e7eb", accent: "#10a37f", accent_secondary: "#2563eb", preset: "" };
  var GC_PRESETS = {
    emerald: { mode: "dark", bg: "#0d0e11", surface: "#16181d", accent: "#22c55e", accent_secondary: "#86efac", text: "#f5f5f7", muted: "#8e8e93", border: "#2c2e33" },
    gold: { mode: "dark", bg: "#0a0a0a", surface: "#16140f", accent: "#d4af37", accent_secondary: "#f0d78c", text: "#f8f1de", muted: "#b8a57a", border: "#3d3420" },
    crimson: { mode: "dark", bg: "#12080a", surface: "#1c1012", accent: "#ef4444", accent_secondary: "#fca5a5", text: "#fef2f2", muted: "#c4a0a4", border: "#3f1d22" },
    ocean: { mode: "dark", bg: "#071018", surface: "#0d1b2a", accent: "#06b6d4", accent_secondary: "#67e8f9", text: "#e0f2fe", muted: "#7aa0b8", border: "#1e3a4c" },
    royal: { mode: "dark", bg: "#0e0a16", surface: "#181226", accent: "#a855f7", accent_secondary: "#d8b4fe", text: "#f5f3ff", muted: "#a89bc4", border: "#2e2444" },
    sunset: { mode: "dark", bg: "#140e0a", surface: "#1f1610", accent: "#f97316", accent_secondary: "#fdba74", text: "#fff7ed", muted: "#c4a48a", border: "#3d2a1c" },
    rose: { mode: "dark", bg: "#140a10", surface: "#1f1018", accent: "#ec4899", accent_secondary: "#f9a8d4", text: "#fdf2f8", muted: "#c49aaf", border: "#3d2230" },
    "burgundy-gold": { mode: "dark", bg: "#4a0e1b", surface: "#4a0e1b", accent: "#d4af37", accent_secondary: "#f0d78c", text: "#fffdf9", muted: "#e8d5b5", border: "#d4af37" },
    "light-blue": { mode: "light", bg: "#f8fafc", surface: "#ffffff", accent: "#2563eb", accent_secondary: "#93c5fd", text: "#0f172a", muted: "#64748b", border: "#e2e8f0" },
    "light-emerald": { mode: "light", bg: "#f8fafc", surface: "#ffffff", accent: "#059669", accent_secondary: "#6ee7b7", text: "#0f172a", muted: "#64748b", border: "#e2e8f0" },
    "light-gold": { mode: "light", bg: "#fffbeb", surface: "#ffffff", accent: "#b45309", accent_secondary: "#fbbf24", text: "#1c1917", muted: "#78716c", border: "#e7e5e4" },
    "ivory-burgundy": { mode: "light", bg: "#fffdf9", surface: "#fffdf9", accent: "#7a162b", accent_secondary: "#9b1d38", text: "#1e1b18", muted: "#5c534c", border: "#7a162b" }
  };
  var GC_PRESET_ORDER = ["emerald", "gold", "crimson", "ocean", "royal", "sunset", "rose", "burgundy-gold", "light-blue", "light-emerald", "light-gold", "ivory-burgundy"];
  function gcThemeInput(block) {
    if (!block || typeof block !== "object") return {};
    var raw = block.theme != null ? block.theme : block.colors;
    if (typeof raw === "string") return { preset: raw };
    if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw;
    return {};
  }
  function gcHasExplicitTheme(src) {
    if (!src || typeof src !== "object" || Array.isArray(src)) return false;
    var preset = String(src.preset || "").toLowerCase().replace(/_/g, "-");
    if (preset && preset !== "light" && preset !== "default" && preset !== "gpt" && preset !== "chatgpt") return true;
    if (String(src.mode || "").toLowerCase() === "dark") return true;
    return ["bg", "surface", "accent", "accent_secondary", "text", "muted", "border"].some(function (k) { return !!gcHex(src[k]); });
  }
  function gcIsGptDefaultPalette(src) {
    if (!src || typeof src !== "object") return true;
    if (gcHasExplicitTheme(src) && String(src.preset || "").trim()) return false;
    if (String(src.mode || "light").toLowerCase() === "dark") return false;
    var keys = { bg: "#ffffff", surface: "#f9fafb", text: "#0f172a", muted: "#6b7280", border: "#e5e7eb", accent: "#10a37f", accent_secondary: "#2563eb" };
    var legacy = { bg: "#ffffff", surface: "#f8fafc", text: "#0f172a", muted: "#64748b", border: "#e2e8f0", accent: "#16a34a", accent_secondary: "#2563eb" };
    function matches(map) { return Object.keys(map).every(function (k) { var hex = gcHex6(src[k]); return !hex || hex === map[k]; }); }
    return matches(keys) || matches(legacy);
  }
  function gcPinGptDefault(theme) {
    var t = theme && typeof theme === "object" ? theme : {};
    t.mode = "light";
    t.bg = GC_GPT_DEFAULT.bg;
    t.surface = GC_GPT_DEFAULT.surface;
    t.text = GC_GPT_DEFAULT.text;
    t.muted = GC_GPT_DEFAULT.muted;
    t.border = GC_GPT_DEFAULT.border;
    t.accent = GC_GPT_DEFAULT.accent;
    t.accent_secondary = GC_GPT_DEFAULT.accent_secondary;
    t.bg_text = GC_GPT_DEFAULT.text;
    t.surface_text = GC_GPT_DEFAULT.text;
    t.preset = "";
    t.on_accent = "#ffffff";
    t.btn_fg = GC_GPT_DEFAULT.text;
    t.file_fg = GC_GPT_DEFAULT.text;
    t.badge_bg = "#f3f4f6";
    t.badge_fg = "#374151";
    t.done = "#16a34a";
    t.todo = "#d97706";
    return t;
  }
  function gcResolveTheme(input) {
    var src = input && typeof input === "object" && !Array.isArray(input) ? input : (typeof input === "string" ? { preset: input } : {});
    if (!gcHasExplicitTheme(src) || gcIsGptDefaultPalette(src)) return gcPinGptDefault(gcEnforceTheme(Object.assign({}, GC_GPT_DEFAULT)));
    var presetName = String(src.preset || "").toLowerCase().replace(/_/g, "-");
    var preset = GC_PRESETS[presetName] || null;
    var mode = String(src.mode || (preset && preset.mode) || "light").toLowerCase() === "dark" ? "dark" : "light";
    var base = preset ? Object.assign({}, preset) : Object.assign({ mode: mode, accent: mode === "light" ? "#16a34a" : "#22c55e", accent_secondary: mode === "light" ? "#2563eb" : "#86efac" }, mode === "light" ? GC_LIGHT : GC_DARK);
    if (src.mode && mode !== (preset && preset.mode || "light")) {
      var tone = mode === "light" ? GC_LIGHT : GC_DARK;
      ["bg", "surface", "text", "muted", "border"].forEach(function (k) { if (!gcHex(src[k])) base[k] = tone[k]; });
    }
    ["bg", "surface", "accent", "accent_secondary", "text", "muted", "border"].forEach(function (k) {
      var hex = gcHex(src[k]); if (hex) base[k] = hex;
    });
    if (!gcHex(src.accent_secondary) && gcHex(src.accent)) base.accent_secondary = gcHex(src.accent);
    base.mode = mode;
    base.preset = preset ? presetName : "";
    return gcEnforceTheme(base);
  }
  function gcThemeStyle(theme) {
    var t = gcResolveTheme(theme);
    return "--gc-bg:" + t.bg + ";--gc-surface:" + t.surface + ";--gc-accent:" + t.accent + ";--gc-accent-2:" + t.accent_secondary + ";--gc-text:" + t.text + ";--gc-bg-text:" + (t.bg_text || t.text) + ";--gc-surface-text:" + (t.surface_text || t.text) + ";--gc-muted:" + t.muted + ";--gc-border:" + t.border + ";--gc-on-accent:" + t.on_accent + ";--gc-btn-fg:" + t.btn_fg + ";--gc-file-fg:" + t.file_fg + ";--gc-badge-bg:" + t.badge_bg + ";--gc-badge-fg:" + t.badge_fg + ";--gc-done:" + t.done + ";--gc-todo:" + t.todo;
  }
  function gcThemeBar(theme) {
    var t = gcResolveTheme(theme), pick = gcHex6(t.accent) || "#22c55e";
    return '<div class="ted-gc-theme">' +
      '<button type="button" class="ted-gc-theme-btn" data-gc-theme-toggle="1" aria-label="Цветове на картата" title="Цветове">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="8.2" r="1.3" fill="currentColor" stroke="none"/><circle cx="8.4" cy="13.4" r="1.3" fill="currentColor" stroke="none"/><circle cx="15.6" cy="13.4" r="1.3" fill="currentColor" stroke="none"/></svg></button>' +
      '<div class="ted-gc-theme-panel" data-gc-theme-panel hidden>' +
      GC_PRESET_ORDER.map(function (name) {
        var p = GC_PRESETS[name];
        return '<button type="button" class="ted-gc-swatch' + (t.preset === name ? " on" : "") + '" data-gc-preset="' + name + '" title="' + name + '" aria-label="' + name + '" style="--gc-swatch:' + p.accent + ";background:" + p.accent + '"></button>';
      }).join("") +
      '<input type="color" data-gc-accent-pick="1" value="' + pick + '" aria-label="Акцентен цвят" title="Акцент">' +
      "</div></div>";
  }
  function gcApplyTheme(card, theme) {
    if (!card) return;
    var t = gcResolveTheme(theme);
    card.style.setProperty("--gc-bg", t.bg);
    card.style.setProperty("--gc-surface", t.surface);
    card.style.setProperty("--gc-accent", t.accent);
    card.style.setProperty("--gc-accent-2", t.accent_secondary);
    card.style.setProperty("--gc-text", t.text);
    card.style.setProperty("--gc-bg-text", t.bg_text || t.text);
    card.style.setProperty("--gc-surface-text", t.surface_text || t.text);
    card.style.setProperty("--gc-muted", t.muted);
    card.style.setProperty("--gc-border", t.border);
    card.style.setProperty("--gc-on-accent", t.on_accent);
    card.style.setProperty("--gc-btn-fg", t.btn_fg);
    card.style.setProperty("--gc-file-fg", t.file_fg);
    card.style.setProperty("--gc-badge-bg", t.badge_bg);
    card.style.setProperty("--gc-badge-fg", t.badge_fg);
    card.style.setProperty("--gc-done", t.done);
    card.style.setProperty("--gc-todo", t.todo);
    card.setAttribute("data-gc-mode", t.mode);
    card.setAttribute("data-gc-preset", t.preset || "");
    card.setAttribute("data-gc-default", gcIsGptDefaultPalette(t) && !t.preset ? "1" : "0");
    card.classList.toggle("nda-plan-default", gcIsGptDefaultPalette(t) && !t.preset);
    try { card.setAttribute("data-gc-theme", JSON.stringify({ preset: t.preset || undefined, mode: t.mode, bg: t.bg, surface: t.surface, accent: t.accent, accent_secondary: t.accent_secondary, text: t.text, muted: t.muted, border: t.border })); } catch (e) {}
    if (card.querySelector && card.querySelector("[data-gc-overall-bar], [data-gc-stage-bar], .ted-gc-bar>i")) gcRecalc(card);
    var pick = card.querySelector("[data-gc-accent-pick]"); if (pick) pick.value = gcHex6(t.accent) || "#22c55e";
    [].forEach.call(card.querySelectorAll("[data-gc-preset]"), function (b) { b.classList.toggle("on", b.getAttribute("data-gc-preset") === t.preset); });
  }
  function gcDone(task) {
    var v = task && (task.done != null ? task.done : task.checked);
    return v === true || v === 1 || v === "true" || v === "1";
  }
  function gcBinding(card) {
    var id = card.getAttribute("data-gc-id") || "card";
    if (!inCrmPath()) return { key: "ted-gc:" + id };
    var scope = desk && desk.fileScope && desk.fileScope();
    if (!scope || !list) return null;
    if (card._gcBinding) return card._gcBinding.scope === scope ? card._gcBinding : null;
    var index = [].indexOf.call(list.querySelectorAll(".ted-gc"), card);
    if (index < 0) return null;
    var layout = [].map.call(card.querySelectorAll(".ted-gc-stage"), function (st) {
      var labels = st.querySelectorAll("[data-gc-sub-title]");
      return [st.getAttribute("data-stage-id"), st.querySelector(".ttl").textContent,
        [].map.call(st.querySelectorAll("[data-gc-check]"), function (c, i) {
          return [c.getAttribute("data-sub-id"), labels[i] && labels[i].textContent, c.checked];
        })];
    });
    card._gcBinding = { scope: scope, key: "ted-gc:v2:" + JSON.stringify([scope, id, index]), layout: JSON.stringify(layout) };
    return card._gcBinding;
  }
  function gcReadState(card) {
    try {
      var binding = gcBinding(card);
      if (!binding) return null;
      var state = JSON.parse(localStorage.getItem(binding.key) || "null");
      return state && state.layout === binding.layout ? state : null;
    } catch (e) { return null; }
  }
  function gcWriteState(card, state) {
    try {
      var binding = gcBinding(card);
      if (!binding) return;
      state.layout = binding.layout;
      localStorage.setItem(binding.key, JSON.stringify(state));
    } catch (e) {}
  }
  function gcId(block) {
    return String((block && (block.id || block.title || block.label)) || "card").replace(/[^\w\u0400-\u04ff-]+/g, "-").slice(0, 80);
  }
  function gcPct(n) { n = parseFloat(n); return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0; }
  function gcRows(list) {
    if (!Array.isArray(list)) return "";
    return list.map(function (r) {
      if (Array.isArray(r)) return '<div class="ted-gc-row"><span>' + esc(r[0]) + "</span><b>" + esc(r[1]) + "</b></div>";
      if (r && typeof r === "object") return '<div class="ted-gc-row"><span>' + esc(r.label || r.key || r.name || "") + "</span><b>" + esc(r.value != null ? r.value : r.amount || "") + "</b></div>";
      return "";
    }).join("");
  }
  function gcTable(tbl) {
    if (!tbl) return "";
    var cols = [], rows = [];
    if (Array.isArray(tbl)) { rows = tbl; cols = ["Описание", "Сума"]; }
    else if (typeof tbl === "object") { cols = Array.isArray(tbl.columns) ? tbl.columns.map(String) : Array.isArray(tbl.headers) ? tbl.headers.map(String) : ["Описание", "Сума"]; rows = Array.isArray(tbl.rows) ? tbl.rows : []; }
    if (!rows.length) return "";
    var html = '<table class="ted-gc-table"><thead><tr>' + cols.map(function (c, i) { return "<th" + (i ? ' class="num"' : "") + ">" + esc(c) + "</th>"; }).join("") + "</tr></thead><tbody>";
    rows.forEach(function (r) {
      var cells = Array.isArray(r) ? r : cols.map(function (c) { return r && typeof r === "object" ? (r[c] != null ? r[c] : r.label && c === cols[0] ? r.label : r.value) : r; });
      html += "<tr>" + cols.map(function (_, i) { return "<td" + (i ? ' class="num"' : "") + ">" + esc(cells[i] == null ? "" : cells[i]) + "</td>"; }).join("") + "</tr>";
    });
    return html + "</tbody></table>";
  }
  function gcStatus(v) {
    var s = String(v == null ? "" : v);
    if (/✅|🟡|\?|⚠|❌/.test(s) || /^(ok|done|wait|pending|unknown)$/i.test(s)) {
      var label = s.replace(/^(ok|done)$/i, "✅").replace(/^(wait|pending)$/i, "🟡").replace(/^unknown$/i, "?");
      return '<span class="ted-gc-pill">' + esc(label) + "</span>";
    }
    return esc(s);
  }
  function gcFlowSvg(block) {
    var nodes = Array.isArray(block.nodes) ? block.nodes : Array.isArray(block.steps) ? block.steps : [];
    if (!nodes.length) return "";
    var w = 320, boxH = 44, gap = 28, pad = 12, circles = nodes.filter(function (n) { return n && (n.shape === "circle" || n.side); });
    var boxes = nodes.filter(function (n) { return !(n && (n.shape === "circle" || n.side)); });
    if (!boxes.length) boxes = nodes;
    var h = pad * 2 + boxes.length * boxH + Math.max(0, boxes.length - 1) * gap + (circles.length ? 8 : 0);
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + " " + h + '" role="img">';
    boxes.forEach(function (n, i) {
      var y = pad + i * (boxH + gap), color = gcAccent(n && (n.color || n.accent) || (i === 0 ? "blue" : "green"));
      if (i) svg += '<line x1="160" y1="' + (y - gap) + '" x2="160" y2="' + y + '" stroke="var(--gc-muted)" stroke-width="1.5"' + (n && n.dashed ? ' stroke-dasharray="4 4"' : "") + "/>";
      svg += '<rect x="36" y="' + y + '" width="248" height="' + boxH + '" rx="12" fill="var(--gc-surface)" stroke="' + color + '" stroke-width="1.6"/>';
      svg += '<text x="160" y="' + (y + 27) + '" text-anchor="middle" fill="var(--gc-text)" font-size="13">' + esc(String((n && (n.label || n.title || n.text)) || n || "")).slice(0, 42) + "</text>";
    });
    circles.forEach(function (n, i) {
      var y = pad + 22 + i * 56, color = gcAccent(n.color || n.accent || "blue");
      svg += '<circle cx="22" cy="' + y + '" r="12" fill="var(--gc-surface)" stroke="' + color + '" stroke-width="1.6"/>';
      svg += '<path d="M34 ' + y + ' C 48 ' + y + ", 48 " + (pad + 22) + ", 60 " + (pad + 22) + '" fill="none" stroke="var(--gc-muted)" stroke-dasharray="4 4"/>';
    });
    (Array.isArray(block.edges) ? block.edges : []).forEach(function () {});
    return svg + "</svg>";
  }
  function gcSectionsOf(block) {
    if (Array.isArray(block.sections) && block.sections.length) return block.sections;
    var variant = String(block.variant || block.kind || "kpi").toLowerCase().replace(/-/g, "_"), secs = [];
    if (block.title || block.subtitle || block.eyebrow || block.badge) secs.push({ type: "header", title: block.title, subtitle: block.subtitle || block.sub, eyebrow: block.eyebrow, badge: block.badge, accent: block.accent });
    if (/^(plan|plan_card|stages)$/.test(variant) && Array.isArray(block.stages)) {
      secs.push(Object.assign({}, block, { type: "stages" }));
    }
    else if (variant === "architecture") secs.push({ type: "architecture", eyebrow: block.eyebrow || block.label, hero: block.hero || { title: block.center || block.title }, branches: block.branches || block.nodes, grid: block.grid || block.tiles, footer: block.footer || block.highlight });
    else if (variant === "flowchart") secs.push({ type: "flowchart", title: block.title, subtitle: block.subtitle, nodes: block.nodes, edges: block.edges, progress_label: (block.progress && (block.progress.label || block.progress.text)) || block.progressLabel, progress_pct: block.progress && (block.progress.percent != null ? block.progress.percent : block.progress.value) != null ? (block.progress.percent != null ? block.progress.percent : block.progress.value) : block.percent });
    else if (variant === "config") secs.push({ type: "config_inputs", fields: block.fields || block.inputs, stats: block.stats || block.status || block.rows, copy_label: block.copyLabel || block.copy_label, note: block.note });
    else if (variant === "status_table" || variant === "status") secs.push({ type: "table", title: block.title, headers: block.headers || block.columns, rows: block.rows || block.data, sortable: true });
    else {
      secs.push({ type: "kpi_hero", label: block.label || block.eyebrow, value: block.value != null ? block.value : block.metric || block.hero, color: block.accent || block.color || block.tone || "green", rows: block.rows || block.items || block.metrics });
      if (block.table || block.breakdown) secs.push({ type: "table", headers: (block.table && (block.table.headers || block.table.columns)) || ["Описание", "Сума"], rows: (block.table && block.table.rows) || block.breakdown });
    }
    return secs;
  }
  function gcStageHtml(st, si, allowEdit) {
    var id = String(st.id || "s" + (si + 1)), num = st.num != null ? st.num : (si + 1), n = String(num).padStart(2, "0");
    var subs = Array.isArray(st.subtasks) ? st.subtasks : Array.isArray(st.tasks) ? st.tasks : [];
    var done = subs.filter(gcDone).length, tot = subs.length, pct = tot ? Math.round(100 * done / tot) : 0;
    var filesOn = !!(st.files_enabled || st.documents || subs.some(function (x) { return x && x.files_enabled; }));
    return '<section class="ted-gc-stage' + (st.collapsed ? " collapsed" : "") + '" data-stage-id="' + esc(id) + '">' +
      '<button type="button" class="ted-gc-stage-h" data-gc-toggle="1"><span class="num">' + esc(n) + '</span><span class="ttl">' + esc(st.title || "Етап") + "</span>" +
      (st.time_badge ? '<span class="ted-gc-pill">🕒 ' + esc(st.time_badge) + "</span>" : "") + '<span class="chev">' + (st.collapsed ? "▸" : "▾") + "</span></button>" +
      '<div class="ted-gc-stage-b"><div class="ted-gc-prog"><span data-gc-stage-meta>' + done + " от " + tot + " изпълнени</span><b data-gc-stage-pct data-gc-live=\"" + gcLiveTone(pct) + "\">" + pct + "%</b></div>" +
      '<div class="ted-gc-bar"><i data-gc-stage-bar data-gc-live="' + gcLiveTone(pct) + '" style="width:' + pct + '%"></i></div>' +
      subs.map(function (tk, ti) {
        var sid = String((tk && tk.id) || id + "-t" + (ti + 1)), title = typeof tk === "string" ? tk : (tk.title || tk.text || "Подзадача");
        return '<label class="ted-gc-sub"><input type="checkbox" data-gc-check="1" data-sub-id="' + esc(sid) + '"' + (gcDone(tk) ? " checked" : "") + '> <span data-gc-sub-title="' + esc(sid) + '">' + esc(title) + "</span>" + (allowEdit ? '<button type="button" data-gc-edit="' + esc(sid) + '" aria-label="Редактирай">✎</button>' : "") + "</label>";
      }).join("") +
      (filesOn ? '<div class="ted-gc-file" data-gc-files="' + esc(id) + '"><div data-gc-file-count>0 файла</div><input type="file" hidden multiple data-gc-file-input="' + esc(id) + '"><button type="button" data-gc-attach="' + esc(id) + '">Прикачване на документ</button></div>' : "") +
      '<button type="button" class="ted-gc-add" data-gc-add-sub="' + esc(id) + '">+ Добави подзадача</button></div></section>';
  }
  function renderGcSection(sec) {
    if (!sec || typeof sec !== "object") return "";
    var type = String(sec.type || sec.kind || "").toLowerCase().replace(/-/g, "_");
    if (type === "header") {
      return '<div class="ted-gc-sec ted-gc-head"><div>' + (sec.eyebrow ? '<div class="eye">' + esc(sec.eyebrow) + "</div>" : "") + (sec.title ? '<div class="ttl">' + esc(sec.title) + "</div>" : "") + (sec.subtitle ? '<div class="sub">' + esc(sec.subtitle) + "</div>" : "") + "</div>" + (sec.badge ? '<span class="ted-gc-badge" style="color:' + gcAccent(sec.accent || "white") + '">' + esc(sec.badge) + "</span>" : "") + "</div>";
    }
    if (type === "kpi_hero") {
      return '<div class="ted-gc-sec ted-gc-kpi">' + (sec.label ? '<div class="muted">' + esc(sec.label) + "</div>" : "") + '<div class="hero" style="color:' + gcAccent(sec.color || "green") + '">' + esc(sec.value != null ? sec.value : "") + '</div><div class="div"></div>' +
        (Array.isArray(sec.rows) ? sec.rows.map(function (r) { return '<div class="ted-gc-row"><span>' + esc(r.label || r.key || "") + '</span><b style="color:' + gcAccent(r.color || "white") + '">' + esc(r.value != null ? r.value : "") + "</b></div>"; }).join("") : "") + "</div>";
    }
    if (type === "stat_row") {
      var items = Array.isArray(sec.items) ? sec.items : [];
      var segs = Array.isArray(sec.segments) ? sec.segments : [];
      return '<div class="ted-gc-sec"><div class="ted-gc-stats">' + items.map(function (it) { return "<div><b style=\"color:" + gcAccent(it.color || "white") + '">' + esc(it.value != null ? it.value : "") + "</b><span>" + esc(it.label || "") + "</span></div>"; }).join("") + "</div>" +
        (segs.length ? '<div class="ted-gc-seg">' + segs.map(function (g) { return '<i style="width:' + gcPct(g.pct) + "%;background:" + gcAccent(g.color || "green") + '"></i>'; }).join("") + "</div>" : (sec.progress_pct != null ? '<div class="ted-gc-bar"><i data-gc-live="' + gcLiveTone(sec.progress_pct) + '" style="width:' + gcPct(sec.progress_pct) + '%"></i></div>' : "")) + "</div>";
    }
    if (type === "progress_bar") {
      return '<div class="ted-gc-sec"><div class="ted-gc-prog"><span>' + esc(sec.label || "") + '</span><b data-gc-live="' + gcLiveTone(sec.pct) + '">' + esc(sec.value_text != null ? sec.value_text : (sec.pct != null ? gcPct(sec.pct) + "%" : "")) + '</b></div><div class="ted-gc-bar"><i data-gc-live="' + gcLiveTone(sec.pct) + '" style="width:' + gcPct(sec.pct) + '%"></i></div></div>';
    }
    if (type === "stages") {
      var stages = Array.isArray(sec.stages) ? sec.stages : [];
      var allowEdit = sec.allow_edit !== false, totAll = 0, doneAll = 0;
      stages.forEach(function (st) { var subs = Array.isArray(st && st.subtasks) ? st.subtasks : Array.isArray(st && st.tasks) ? st.tasks : []; totAll += subs.length; doneAll += subs.filter(gcDone).length; });
      var overall = totAll ? Math.round(100 * doneAll / totAll) : 0;
      return '<div class="ted-gc-sec ted-gc-stages" data-gc-stages="1" data-allow-add-stage="' + (sec.allow_add_stage === false ? "0" : "1") + '" data-allow-add-subtask="' + (sec.allow_add_subtask === false ? "0" : "1") + '" data-allow-edit="' + (allowEdit ? "1" : "0") + '">' +
        '<div class="ted-gc-prog"><span data-gc-overall-label>' + esc(sec.overall_label || "Общ LIVE прогрес") + '</span><b data-gc-overall-pct data-gc-live="' + gcLiveTone(overall) + '">' + overall + '%</b></div><div class="ted-gc-bar"><i data-gc-overall-bar data-gc-live="' + gcLiveTone(overall) + '" style="width:' + overall + '%"></i></div>' +
        '<div data-gc-stage-list>' + stages.map(function (st, si) { return gcStageHtml(st || {}, si, allowEdit); }).join("") + "</div>" +
        (sec.allow_add_stage === false ? "" : '<button type="button" class="ted-gc-add" data-gc-add-stage="1">+ Добави етап</button>') + "</div>";
    }
    if (type === "accordion_groups") {
      var filters = Array.isArray(sec.filters) && sec.filters.length ? sec.filters : ["Всички", "Потвърдени", "За проверка"];
      var groups = Array.isArray(sec.groups) ? sec.groups : [];
      return '<div class="ted-gc-sec ted-gc-acc" data-gc-acc="1"><div class="ted-gc-filters">' + filters.map(function (f, i) { return '<button type="button" data-gc-filter="' + esc(f) + '"' + (i === 0 ? ' class="on"' : "") + ">" + esc(f) + "</button>"; }).join("") + "</div>" +
        groups.map(function (g, gi) {
          var items = Array.isArray(g.items) ? g.items : [], done = g.done_count != null ? g.done_count : items.filter(function (it) { return it && it.status === "done"; }).length, tot = g.total_count != null ? g.total_count : items.length, pct = tot ? Math.round(100 * done / tot) : 0;
          return '<div class="ted-gc-group" data-gc-group="' + gi + '"><button type="button" class="ted-gc-group-h" data-gc-group-toggle="1"><span>' + esc(g.title || "Група") + "</span><span class=\"ted-gc-pill\">" + done + "/" + tot + '</span></button><div class="ted-gc-bar" style="margin:0 10px 8px"><i data-gc-live="' + gcLiveTone(pct) + '" style="width:' + pct + '%"></i></div>' +
            (g.subtitle ? '<div class="sub" style="padding:0 10px 6px">' + esc(g.subtitle) + "</div>" : "") +
            '<div data-gc-group-body>' + items.map(function (it) {
              var st = String(it.status || "pending"), icon = st === "done" ? "✓" : st === "warn" ? "?" : "•";
              var col = st === "done" ? "#16a34a" : st === "warn" ? "#f59e0b" : "var(--gc-muted)";
              return '<div class="ted-gc-item" data-status="' + esc(st) + '"><span class="st" style="color:' + col + '">' + icon + "</span><div><b>" + esc(it.title || "") + "</b>" + (it.subtitle ? '<div class="sub">' + esc(it.subtitle) + "</div>" : "") + "</div></div>";
            }).join("") + "</div></div>";
        }).join("") +
        (sec.show_expand_all === false ? "" : '<div class="ted-gc-acc-actions"><button type="button" data-gc-expand-all="1">Разгъни всички</button><button type="button" data-gc-collapse-all="1">Прибери всички</button></div>') + "</div>";
    }
    if (type === "category_tabs") {
      var tabs = Array.isArray(sec.tabs) ? sec.tabs : [];
      var first = tabs[0] || {};
      return '<div class="ted-gc-sec" data-gc-cats="' + esc(JSON.stringify(tabs.map(function (t) { return { id: t.id, items: t.items || [] }; }))) + '"><div class="ted-gc-catgrid">' +
        tabs.map(function (t, i) { return '<button type="button" class="ted-gc-cat' + (i === 0 ? " on" : "") + '" data-gc-tab="' + esc(t.id || i) + '" style="border-color:' + gcAccent(t.color || "white") + '"><div>' + esc(t.icon || "") + "</div>" + esc(t.title || "") + (t.count_label ? '<small>' + esc(t.count_label) + "</small>" : "") + "</button>"; }).join("") +
        '</div><div class="ted-gc-catpanel" data-gc-tab-panel>' + ((first.items || []).map(function (it) { return "<div>" + esc((it.icon ? it.icon + " " : "") + (it.title || it)) + "</div>"; }).join("") || '<div class="muted">Няма елементи</div>') + "</div></div>";
    }
    if (type === "tile_grid") {
      var colsN = +sec.columns === 2 ? 2 : 3, itemsT = Array.isArray(sec.items) ? sec.items : [];
      return '<div class="ted-gc-sec ted-gc-grid" style="grid-template-columns:repeat(' + colsN + ',1fr)">' + itemsT.map(function (t) { return '<div class="ted-gc-tile"' + (t.accent ? ' style="border-color:' + gcAccent(t.accent) + '"' : "") + "><i>" + esc(t.icon || "▣") + "</i>" + esc(t.title || t.label || "") + (t.subtitle ? "<small>" + esc(t.subtitle) + "</small>" : "") + "</div>"; }).join("") + "</div>";
    }
    if (type === "architecture") {
      var hero = sec.hero && typeof sec.hero === "object" ? sec.hero : { title: sec.hero || "" };
      var branches = Array.isArray(sec.branches) ? sec.branches : [], grid = Array.isArray(sec.grid) ? sec.grid : [], foot = sec.footer;
      return '<div class="ted-gc-sec ted-gc-arch">' + (sec.eyebrow ? '<div class="eye">' + esc(sec.eyebrow) + "</div>" : "") +
        '<div class="ted-gc-hero"' + (hero.bg_accent ? ' style="border-color:' + gcAccent(hero.bg_accent) + '"' : "") + ">" + (hero.icon ? "<div>" + esc(hero.icon) + "</div>" : "") + "<b>" + esc(hero.title || "") + "</b>" + (hero.subtitle ? '<div class="sub">' + esc(hero.subtitle) + "</div>" : "") + "</div>" +
        (branches.length ? '<div class="ted-gc-branch">' + branches.slice(0, 3).map(function (n) { return '<div class="ted-gc-node"><i>' + esc(n.icon || "●") + "</i>" + esc(n.label || n.title || "") + "</div>"; }).join("") + "</div>" : "") +
        (grid.length ? '<div class="ted-gc-grid">' + grid.map(function (t) { return '<div class="ted-gc-tile"><i>' + esc(t.icon || "▣") + "</i>" + esc(t.label || t.title || "") + "</div>"; }).join("") + "</div>" : "") +
        (foot ? '<div class="ted-gc-hi"><b>' + esc(typeof foot === "string" ? foot : foot.title || "") + "</b>" + (foot && foot.subtitle ? '<div class="sub">' + esc(foot.subtitle) + "</div>" : "") + "</div>" : "") + "</div>";
    }
    if (type === "flowchart") {
      return '<div class="ted-gc-sec ted-gc-flow">' + (sec.title ? '<div class="ttl">' + esc(sec.title) + "</div>" : "") + (sec.subtitle ? '<div class="sub">' + esc(sec.subtitle) + "</div>" : "") + gcFlowSvg(sec) +
        (sec.progress_pct != null || sec.progress_label ? '<div class="ted-gc-prog"><span>' + esc(sec.progress_label || "Напредък") + '</span><b data-gc-live="' + gcLiveTone(sec.progress_pct) + '">' + esc(sec.progress_pct != null ? gcPct(sec.progress_pct) + "%" : "") + "</b></div>" + (sec.progress_pct != null ? '<div class="ted-gc-bar"><i data-gc-live="' + gcLiveTone(sec.progress_pct) + '" style="width:' + gcPct(sec.progress_pct) + '%"></i></div>' : "") : "") + "</div>";
    }
    if (type === "config_inputs") {
      var fields = Array.isArray(sec.fields) ? sec.fields : [], stats = Array.isArray(sec.stats) ? sec.stats : [];
      return '<div class="ted-gc-sec ted-gc-config ted-gc-fields" data-ui="gc-config">' + fields.map(function (f, i) { var id = esc(f.key || f.id || f.name || "f" + i); return "<label>" + esc(f.label || f.key || "") + '<input data-gc-field="' + id + '" type="' + (f.type === "number" ? "number" : "text") + '" value="' + esc(f.value != null ? f.value : "") + '"></label>'; }).join("") +
        stats.map(function (r) { return '<div class="ted-gc-status"><span>' + esc(r.label || r.key || "") + '</span><b style="color:' + gcAccent(r.color || "green") + '">' + esc(r.value != null ? r.value : "") + "</b></div>"; }).join("") +
        (sec.note ? '<div class="muted" style="margin-top:8px">' + esc(sec.note) + "</div>" : "") +
        '<button type="button" class="ted-gc-copy" data-gc-copy="1">' + esc(sec.copy_label || "Копирай конфигурацията") + '</button><div class="ted-gc-toast" hidden></div></div>';
    }
    if (type === "table") {
      var headers = Array.isArray(sec.headers) ? sec.headers : Array.isArray(sec.columns) ? sec.columns : [], rows = Array.isArray(sec.rows) ? sec.rows : [];
      if (!headers.length && rows[0]) headers = Array.isArray(rows[0]) ? rows[0].map(function (_, i) { return "Кол. " + (i + 1); }) : Object.keys(rows[0]);
      var html = '<div class="ted-gc-sec">' + (sec.title ? '<div class="ttl">' + esc(sec.title) + "</div>" : "") + '<table class="ted-gc-table' + (sec.sortable === false ? "" : " ted-gc-sortable") + '"><thead><tr>' + headers.map(function (c, i) { return "<th" + (sec.sortable === false ? "" : ' data-col="' + i + '" tabindex="0"') + ">" + esc(typeof c === "string" ? c : (c.label || c.key || "")) + "</th>"; }).join("") + "</tr></thead><tbody>";
      rows.forEach(function (r) {
        var cells = Array.isArray(r) ? r : headers.map(function (c) { var key = typeof c === "string" ? c : (c.key || c.label); return r && typeof r === "object" ? r[key] : ""; });
        html += "<tr>" + headers.map(function (_, i) { return "<td>" + (i === headers.length - 1 ? gcStatus(cells[i]) : esc(cells[i] == null ? "" : cells[i])) + "</td>"; }).join("") + "</tr>";
      });
      return html + "</tbody></table></div>";
    }
    if (type === "callout") {
      var tone = /warn|info|success/.test(sec.tone) ? sec.tone : "info";
      return '<div class="ted-gc-sec ted-gc-call ' + tone + '">' + esc(sec.text || "") + "</div>";
    }
    return "";
  }
  function renderGraphicCard(block) {
    if (!block || typeof block !== "object") return "";
    var id = gcId(block), variant = String(block.variant || (block.sections ? "sections" : "kpi")).toLowerCase().replace(/-/g, "_");
    var themeInput = gcThemeInput(block), theme = gcResolveTheme(themeInput);
    var planLike = /^(plan|plan_card|stages|sections)$/.test(variant) || (Array.isArray(block.sections) && block.sections.some(function (s) { return s && String(s.type || s.kind || "").toLowerCase().replace(/-/g, "_") === "stages"; }));
    var cls = "ted-gc" + (planLike ? " nda-plan" : "") + (!gcHasExplicitTheme(themeInput) ? " nda-plan-default" : "");
    return '<article class="' + cls + '" data-variant="' + esc(variant) + '" data-gc-id="' + esc(id) + '" data-gc-mode="' + esc(theme.mode) + '" data-gc-preset="' + esc(theme.preset || "") + '" data-gc-default="' + (!gcHasExplicitTheme(themeInput) ? "1" : "0") + '" data-gc-theme="' + esc(JSON.stringify({ preset: theme.preset || undefined, mode: theme.mode, bg: theme.bg, surface: theme.surface, accent: theme.accent, accent_secondary: theme.accent_secondary, text: theme.text, muted: theme.muted, border: theme.border })) + '" style="' + gcThemeStyle(theme) + '">' + gcThemeBar(theme) + gcSectionsOf(block).map(renderGcSection).join("") + "</article>";
  }
  function renderGraphicFence(src) {
    try {
      var j = JSON.parse(String(src || "").trim());
      if (Array.isArray(j)) return j.map(function (b) { if (!b || typeof b !== "object") return ""; if (!b.type) b = Object.assign({ type: "graphic_card" }, b); return String(b.type).replace(/-/g, "_") === "graphic_card" || b.variant ? renderGraphicCard(b) : ""; }).join("");
      if (j && typeof j === "object") { if (!j.type) j.type = "graphic_card"; return j.type === "graphic_card" || j.variant ? renderGraphicCard(j) : renderUiBlocks([j]); }
    } catch (e) {}
    return renderCode("graphic-card", src);
  }
  function canvasWordCount(text) {
    var t = String(text || "").replace(/\u00a0/g, " ").trim();
    return t ? t.split(/\s+/).length : 0;
  }
  function canvasStatsLabel(text) {
    var raw = String(text || "").replace(/\u00a0/g, " ");
    return raw.length + " символа · " + canvasWordCount(raw) + " думи";
  }
  function updateCanvasStats(box) {
    if (!box) return;
    var ed = box.querySelector(".ed"), badge = box.querySelector("[data-canvas-stats]");
    if (badge) badge.textContent = canvasStatsLabel(ed ? (ed.innerText || ed.textContent || "") : "");
  }
  function mapCoord(src, latKeys, lngKeys) {
    if (!src || typeof src !== "object") return null;
    var lat = NaN, lng = NaN, i;
    for (i = 0; i < latKeys.length; i++) if (src[latKeys[i]] != null && src[latKeys[i]] !== "") { lat = Number(src[latKeys[i]]); break; }
    for (i = 0; i < lngKeys.length; i++) if (src[lngKeys[i]] != null && src[lngKeys[i]] !== "") { lng = Number(src[lngKeys[i]]); break; }
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
    return { lat: lat, lng: lng };
  }
  function mapMarkersOf(block) {
    var out = [], latKeys = ["lat", "latitude"], lngKeys = ["lng", "lon", "longitude"];
    if (Array.isArray(block.markers)) {
      block.markers.forEach(function (m, i) {
        var pt = Array.isArray(m) ? mapCoord({ lat: m[0], lng: m[1] }, latKeys, lngKeys) : mapCoord(m, latKeys, lngKeys);
        if (!pt) return;
        pt.label = String((m && (m.label || m.name || m.title || m.city)) || ("Маркер " + (i + 1)));
        out.push(pt);
      });
    }
    if (!out.length) {
      var one = mapCoord(block, latKeys, lngKeys);
      if (one) { one.label = String(block.label || block.address || block.title || "Място"); out.push(one); }
    }
    return out;
  }
  function mapHaversineKm(a, b) {
    var R = 6371, dLat = (b.lat - a.lat) * Math.PI / 180, dLng = (b.lng - a.lng) * Math.PI / 180;
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
  }
  function mapDistanceKm(block, markers) {
    var given = Number(block && block.distance_km);
    if (Number.isFinite(given) && given >= 0) return given;
    if (!markers || markers.length < 2) return null;
    var sum = 0, i;
    for (i = 1; i < markers.length; i++) sum += mapHaversineKm(markers[i - 1], markers[i]);
    return sum;
  }
  function mapDistanceLabel(km) {
    return "~" + (Math.round(km * 10) / 10).toFixed(1) + " км";
  }
  function mapBBox(markers, focus) {
    var list = focus ? [focus] : markers, minLat = 90, maxLat = -90, minLng = 180, maxLng = -180, i, m;
    for (i = 0; i < list.length; i++) {
      m = list[i];
      if (m.lat < minLat) minLat = m.lat; if (m.lat > maxLat) maxLat = m.lat;
      if (m.lng < minLng) minLng = m.lng; if (m.lng > maxLng) maxLng = m.lng;
    }
    var padLat = Math.max(focus ? 0.03 : 0.04, (maxLat - minLat) * 0.22);
    var padLng = Math.max(focus ? 0.03 : 0.04, (maxLng - minLng) * 0.22);
    var west = Math.max(-180, minLng - padLng), south = Math.max(-90, minLat - padLat), east = Math.min(180, maxLng + padLng), north = Math.min(90, maxLat + padLat);
    return [west, south, east, north].join("%2C");
  }
  function mapEmbedUrl(markers, focus) {
    var pin = focus || markers[0];
    return "https://www.openstreetmap.org/export/embed.html?bbox=" + mapBBox(markers, focus) + "&layer=mapnik&marker=" + encodeURIComponent(pin.lat) + "%2C" + encodeURIComponent(pin.lng);
  }
  function mapOpenUrl(marker) {
    return "https://www.openstreetmap.org/?mlat=" + encodeURIComponent(marker.lat) + "&mlon=" + encodeURIComponent(marker.lng) + "#map=14/" + encodeURIComponent(marker.lat) + "/" + encodeURIComponent(marker.lng);
  }
  function mapPreviewSvg(markers, distanceKm) {
    var W = 320, H = 176, pad = 26, colors = ["#2563eb", "#10a37f", "#d97706", "#dc2626", "#7c3aed", "#0891b2"];
    var minLat = 90, maxLat = -90, minLng = 180, maxLng = -180, i, m;
    for (i = 0; i < markers.length; i++) {
      m = markers[i];
      if (m.lat < minLat) minLat = m.lat; if (m.lat > maxLat) maxLat = m.lat;
      if (m.lng < minLng) minLng = m.lng; if (m.lng > maxLng) maxLng = m.lng;
    }
    var dLat = Math.max(0.012, maxLat - minLat), dLng = Math.max(0.012, maxLng - minLng);
    function xy(pt) {
      if (markers.length === 1) return { x: W / 2, y: H / 2 };
      return { x: pad + ((pt.lng - minLng) / dLng) * (W - pad * 2), y: pad + ((maxLat - pt.lat) / dLat) * (H - pad * 2) };
    }
    var grid = "", g;
    for (g = 1; g < 6; g++) grid += '<line x1="' + (g * W / 6) + '" y1="0" x2="' + (g * W / 6) + '" y2="' + H + '" stroke="#e5e7eb" stroke-width="1"/>';
    for (g = 1; g < 4; g++) grid += '<line x1="0" y1="' + (g * H / 4) + '" x2="' + W + '" y2="' + (g * H / 4) + '" stroke="#e5e7eb" stroke-width="1"/>';
    var pts = markers.map(xy), line = "", pins = "";
    if (pts.length >= 2) {
      line = '<polyline fill="none" stroke="#64748b" stroke-width="1.8" stroke-dasharray="5 4" points="' + pts.map(function (p) { return p.x.toFixed(1) + "," + p.y.toFixed(1); }).join(" ") + '"/>';
      if (distanceKm != null) {
        var mx = (pts[0].x + pts[pts.length - 1].x) / 2, my = (pts[0].y + pts[pts.length - 1].y) / 2 - 8;
        line += '<rect x="' + (mx - 34) + '" y="' + (my - 12) + '" width="68" height="16" rx="8" fill="#ffffff" stroke="#e5e7eb"/>';
        line += '<text x="' + mx + '" y="' + (my) + '" text-anchor="middle" font-size="10" font-weight="700" fill="#334155" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif">' + esc(mapDistanceLabel(distanceKm)) + "</text>";
      }
    }
    pts.forEach(function (p, idx) {
      var col = colors[idx % colors.length], label = markers[idx].label || "";
      var leftSide = p.x < W * 0.38, rightSide = p.x > W * 0.62;
      var tx = leftSide ? Math.min(W - 10, p.x + 12) : rightSide ? Math.max(10, p.x - 12) : p.x;
      var ty = p.y > H - 28 ? p.y - 14 : p.y + 18;
      var anchor = leftSide ? "start" : rightSide ? "end" : "middle";
      pins += '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="7.5" fill="' + col + '" stroke="#ffffff" stroke-width="2"/>';
      pins += '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="2.4" fill="#ffffff"/>';
      pins += '<text x="' + tx.toFixed(1) + '" y="' + ty.toFixed(1) + '" text-anchor="' + anchor + '" font-size="11" font-weight="700" fill="#0f172a" stroke="#ffffff" stroke-width="3" paint-order="stroke" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif">' + esc(label) + "</text>";
    });
    return '<svg class="ted-map-svg" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Географски преглед">' +
      '<rect width="' + W + '" height="' + H + '" fill="#f8fafc"/>' + grid + line + pins + "</svg>";
  }
  function renderMapBlock(block, title) {
    var markers = mapMarkersOf(block);
    if (!markers.length) return '<div class="ted-map" data-ui="map">' + title + "<div>" + esc(block.label || block.address || block.title || "Място") + "</div></div>";
    var dist = mapDistanceKm(block, markers);
    var head = '<div class="ted-map-head">' + (title || "<h4>" + esc(block.title || "Карта") + "</h4>") + (dist != null ? '<span class="ted-map-dist">' + esc(mapDistanceLabel(dist)) + "</span>" : "") + "</div>";
    var pills = '<div class="ted-map-pills">' + markers.map(function (m, i) {
      return '<button type="button" class="ted-map-pill' + (i === 0 ? " on" : "") + '" data-map-focus="' + i + '" data-lat="' + esc(m.lat) + '" data-lng="' + esc(m.lng) + '" aria-pressed="' + (i === 0 ? "true" : "false") + '">' + esc(m.label) + " " + esc(m.lat.toFixed(4)) + ", " + esc(m.lng.toFixed(4)) + "</button>";
    }).join("") + "</div>";
    var href = mapOpenUrl(markers[0]);
    return '<div class="ted-map" data-ui="map">' + head + mapPreviewSvg(markers, markers.length >= 2 ? dist : null) + pills +
      '<div class="row"><a class="nda-dl" href="' + href + '" target="_blank" rel="noopener">Отвори картата</a></div>' +
      '<iframe data-map-frame="1" sandbox="allow-scripts allow-same-origin" referrerpolicy="no-referrer" src="' + mapEmbedUrl(markers, null) + '" title="Карта"></iframe></div>';
  }
  function renderUiBlocks(uiBlocks) {
    if (!Array.isArray(uiBlocks) || !uiBlocks.length) return "";
    return '<div class="ted-ui">' + uiBlocks.map(function (block, bi) {
      if (!block || typeof block !== "object") return "";
      var type = String(block.type || "").toLowerCase().replace(/-/g, "_"), title = block.title ? "<h4>" + esc(block.title) + "</h4>" : "";
      if (type === "graphic_card") return renderGraphicCard(block);
      if (type === "table") {
        var tm = uiTableModel(block);
        var html = '<div class="ted-ui-card" data-ui="table">' + title + '<input class="ted-ui-filter" type="search" placeholder="Филтър…" aria-label="Филтър на таблицата"><div class="ted-table-wrap"><table class="ted-ui-table"><thead><tr>' + tm.cols.map(function (c, i) { return '<th data-col="' + i + '" tabindex="0">' + esc(c) + "</th>"; }).join("") + "</tr></thead><tbody>";
        tm.rows.forEach(function (r, ri) { html += '<tr data-i="' + ri + '">' + tm.cols.map(function (_, i) { var v = r[i] == null ? "" : r[i]; return '<td class="' + (isNumCell(v) ? "num" : "") + '">' + esc(v) + "</td>"; }).join("") + "</tr>"; });
        return html + "</tbody></table></div></div>";
      }
      if (type === "mermaid") return '<div class="ted-ui-card">' + title + renderMermaid(block.code || block.source || block.text || "") + "</div>";
      if (type === "chart") return '<div class="ted-chart">' + title + chartSvg(block) + "</div>";
      if (type === "card") {
        var stages = Array.isArray(block.stages) ? block.stages : Array.isArray(block.subtasks) ? block.subtasks : Array.isArray(block.items) ? block.items : [];
        var body = block.text || block.body || block.content || "";
        return '<div class="ted-ui-card" data-ui="card">' + title + (body ? "<div>" + inlineFmt(esc(body)) + "</div>" : "") + stages.map(function (st, si) {
          var label = typeof st === "string" ? st : (st.title || st.text || st.label || "Стъпка");
          var done = gcDone(st);
          var tasks = st && Array.isArray(st.tasks) ? st.tasks : [];
          return '<label><input type="checkbox" data-card-stage="' + bi + "-" + si + '"' + (done ? " checked" : "") + "> " + esc(label) + "</label>" + tasks.map(function (tk, ti) { var tl = typeof tk === "string" ? tk : (tk.text || tk.title || ""); return '<label style="margin-left:18px"><input type="checkbox" data-card-task="' + bi + "-" + si + "-" + ti + '"' + (gcDone(tk) ? " checked" : "") + "> " + esc(tl) + "</label>"; }).join("");
        }).join("") + "</div>";
      }
      if (type === "calc") {
        var inputs = Array.isArray(block.inputs) ? block.inputs : Array.isArray(block.fields) ? block.fields : [];
        var outputs = Array.isArray(block.outputs) ? block.outputs : [];
        var spec = esc(JSON.stringify({ inputs: inputs.map(function (f) { return { id: f.id || f.name, expr: f.expr || "" }; }), outputs: outputs.map(function (o) { return { id: o.id || o.name, label: o.label || o.id, expr: o.expr || o.formula || "0", decimals: o.decimals }; }) }));
        return '<div class="ted-ui-calc" data-ui="calc" data-calc="' + spec + '">' + title + inputs.map(function (f) {
          var id = esc(f.id || f.name || "x"), counter = f.counter === true;
          var input = '<label>' + esc(f.label || f.id || "") + '<input type="number" data-calc-in="' + id + '" ' +
            (counter ? 'min="0" step="1"' : 'step="any"') + ' value="' + esc(f.value != null ? f.value : 0) + '"></label>';
          if (!counter) return input;
          return '<div data-calc-counter>' + input +
            '<button type="button" data-calc-step="-1" aria-label="Намали">−</button>' +
            '<button type="button" data-calc-step="1" aria-label="Увеличи">+</button>' +
            '<button type="button" data-calc-step="0">Нулирай</button></div>';
        }).join("") + '<div class="ted-calc-out"></div></div>';
      }
      if (type === "canvas") {
        var txt = String(block.text || block.content || block.body || "");
        return '<div class="ted-canvas" data-ui="canvas"><div class="ted-canvas-head">' + (title || "<h4>Текст</h4>") + '<span class="ted-canvas-stats" data-canvas-stats>' + esc(canvasStatsLabel(txt)) + '</span></div><div class="ed" contenteditable="true">' + esc(txt) + '</div><div class="row"><button type="button" data-canvas-copy="1">Копирай</button><button type="button" data-canvas-reset="1">Нулирай</button></div><textarea hidden data-canvas-orig>' + esc(txt) + "</textarea></div>";
      }
      if (type === "web_app") {
        var doc = String(block.html || block.srcdoc || block.content || "");
        return '<div class="ted-web" data-ui="web_app">' + title + '<iframe sandbox="allow-scripts" referrerpolicy="no-referrer" srcdoc="' + esc(doc) + '"></iframe></div>';
      }
      if (type === "map") return renderMapBlock(block, title);
      return "";
    }).join("") + "</div>";
  }
  function mdTablesFromText(text) {
    var lines = String(text || "").split("\n"), tables = [], i = 0;
    while (i < lines.length) {
      if (isTableRow(lines[i]) && i + 1 < lines.length && (isTableSep(lines[i + 1]) || isTableRow(lines[i + 1]))) {
        var rows = [splitRow(lines[i])]; i++;
        if (i < lines.length && isTableSep(lines[i])) i++;
        while (i < lines.length && isTableRow(lines[i]) && !isTableSep(lines[i])) { rows.push(splitRow(lines[i])); i++; }
        tables.push({ cols: rows[0] || [], rows: rows.slice(1) });
        continue;
      }
      i++;
    }
    return tables;
  }
  function tableFingerprint(cols, rows) {
    var norm = function (v) { return String(v == null ? "" : v).replace(/\s+/g, " ").trim().toLowerCase(); };
    return JSON.stringify([(cols || []).map(norm), (rows || []).map(function (r) { return (r || []).map(norm); })]);
  }
  function uniqueUiBlocks(text, uiBlocks) {
    if (!Array.isArray(uiBlocks) || !uiBlocks.length) return uiBlocks;
    var seen = {};
    mdTablesFromText(text).forEach(function (t) { seen[tableFingerprint(t.cols, t.rows)] = true; });
    return uiBlocks.filter(function (block) {
      if (!block || String(block.type || "").toLowerCase().replace(/-/g, "_") !== "table") return true;
      var tm = uiTableModel(Object.assign({}, block, { columns: block.columns || block.headers }));
      return !seen[tableFingerprint(tm.cols, tm.rows)];
    });
  }
  function paintMsg(m) { return fmt(m && m.text) + replyMediaHtml(m || {}, m && m.text) + renderUiBlocks(uniqueUiBlocks(m && m.text, m && m.ui_blocks)) + tedImages(m || {}); }
  function sortTable(th) {
    var table = th.closest("table"); if (!table) return;
    var col = +th.getAttribute("data-col") || 0, dir = th.getAttribute("aria-sort") === "ascending" ? "descending" : "ascending";
    [].forEach.call(table.querySelectorAll("th"), function (x) { x.removeAttribute("aria-sort"); });
    th.setAttribute("aria-sort", dir);
    var tb = table.tBodies[0]; if (!tb) return;
    var rows = [].slice.call(tb.rows);
    rows.sort(function (a, b) {
      var av = (a.cells[col] && a.cells[col].textContent || "").trim(), bv = (b.cells[col] && b.cells[col].textContent || "").trim();
      var an = parseFloat(av.replace(/\s/g, "").replace(",", ".")), bn = parseFloat(bv.replace(/\s/g, "").replace(",", "."));
      var cmp = Number.isFinite(an) && Number.isFinite(bn) && /[\d]/.test(av) && /[\d]/.test(bv) ? an - bn : av.localeCompare(bv, "bg");
      return dir === "ascending" ? cmp : -cmp;
    });
    rows.forEach(function (r) { tb.appendChild(r); });
  }
  function recalcCalc(box) {
    if (!box) return;
    var spec = {}; try { spec = JSON.parse(box.getAttribute("data-calc") || "{}"); } catch (e) { spec = {}; }
    var vars = {};
    [].forEach.call(box.querySelectorAll("[data-calc-in]"), function (inp) { vars[inp.getAttribute("data-calc-in")] = Number(inp.value) || 0; });
    var out = box.querySelector(".ted-calc-out"); if (!out) return;
    out.innerHTML = (spec.outputs || []).map(function (o) { var v = calcEval(o.expr, vars); var shown = o.decimals === 2 ? v.toLocaleString("bg-BG", { useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2 }) : String(Math.round(v * 1000) / 1000); return '<div class="out"><span>' + esc(o.label || o.id || "") + "</span><b>" + esc(shown) + "</b></div>"; }).join("");
  }
  function bindRichUi(root) {
    if (!root || root._tedRichBound) return;
    root._tedRichBound = 1;
    root.addEventListener("click", function (e) {
      var step = e.target.closest && e.target.closest("[data-calc-step]");
      if (step) {
        var group = step.closest("[data-calc-counter]"), input = group && group.querySelector("[data-calc-in]");
        if (!input) return;
        var op = step.getAttribute("data-calc-step");
        if (op === "0") input.value = "0";
        else if (op === "1") input.stepUp();
        else if (op === "-1") input.stepDown();
        recalcCalc(step.closest("[data-ui=calc]"));
        return;
      }
      var copy = e.target.closest && e.target.closest("[data-ted-copy]");
      if (copy) {
        var pre = copy.closest(".ted-code") && copy.closest(".ted-code").querySelector("code");
        var text = pre ? pre.textContent : "";
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { copy.textContent = "Копирано"; setTimeout(function () { copy.textContent = "Копирай"; }, 1200); }).catch(function () {});
        return;
      }
      var th = e.target.closest && e.target.closest(".ted-md-table th[data-col], .ted-ui-table th[data-col], .ted-gc-sortable th[data-col]");
      if (th) { sortTable(th); return; }
      var focus = e.target.closest && e.target.closest("[data-map-focus]");
      if (focus) {
        var mapBox = focus.closest(".ted-map"), frame = mapBox && mapBox.querySelector("[data-map-frame]"), link = mapBox && mapBox.querySelector("a.nda-dl");
        var flat = Number(focus.getAttribute("data-lat")), flng = Number(focus.getAttribute("data-lng"));
        if (mapBox) [].forEach.call(mapBox.querySelectorAll("[data-map-focus]"), function (p) { var on = p === focus; p.classList.toggle("on", on); p.setAttribute("aria-pressed", on ? "true" : "false"); });
        if (frame && Number.isFinite(flat) && Number.isFinite(flng)) frame.src = mapEmbedUrl([{ lat: flat, lng: flng }], { lat: flat, lng: flng });
        if (link && Number.isFinite(flat) && Number.isFinite(flng)) link.href = mapOpenUrl({ lat: flat, lng: flng });
        return;
      }
      var cpy = e.target.closest && e.target.closest("[data-canvas-copy]");
      if (cpy) {
        var ed = cpy.closest(".ted-canvas") && cpy.closest(".ted-canvas").querySelector(".ed");
        var copyText = ed ? (ed.innerText || "") : "";
        var copied = function () { cpy.textContent = "Копирано"; setTimeout(function () { cpy.textContent = "Копирай"; }, 1200); };
        copied();
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(copyText).catch(function () {});
        return;
      }
      var rst = e.target.closest && e.target.closest("[data-canvas-reset]");
      if (rst) { var box = rst.closest(".ted-canvas"), orig = box && box.querySelector("[data-canvas-orig]"), ed2 = box && box.querySelector(".ed"); if (ed2 && orig) { ed2.textContent = orig.value; updateCanvasStats(box); } return; }
      var gcc = e.target.closest && e.target.closest("[data-gc-copy]");
      if (gcc) {
        var card = gcc.closest(".ted-gc") || gcc.closest(".ted-gc-config"), vals = {};
        if (card) [].forEach.call(card.querySelectorAll("[data-gc-field]"), function (inp) { vals[inp.getAttribute("data-gc-field")] = inp.value; });
        var payload = JSON.stringify(vals, null, 2);
        var toast = card && card.querySelector(".ted-gc-toast");
        var done = function () { if (toast) { toast.hidden = false; toast.textContent = "Копирано!"; setTimeout(function () { toast.hidden = true; }, 1600); } gcc.textContent = "Копирано!"; setTimeout(function () { gcc.textContent = gcc.getAttribute("data-copy-label") || "Копирай конфигурацията"; }, 1600); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(payload).then(done).catch(done);
        else done();
        return;
      }
      if (gcHandleClick(e)) return;
      chartReadout(e);
    });
    function chartReadout(e) {
      var col = e.target.closest && e.target.closest("[data-chart-value]");
      if (!col || (e.type === "keydown" && e.key !== "Escape")) return;
      var svg = col.closest("svg"), out = svg && svg.querySelector("[data-chart-readout]");
      if (!out) return;
      if (e.type === "pointerout" || e.type === "focusout") {
        if (e.pointerType === "touch" || out._source !== col || col.contains(e.relatedTarget)) return;
        col = e.type === "pointerout" && svg.contains(document.activeElement) ? document.activeElement.closest("[data-chart-value]") : null;
      }
      if (e.type === "keydown") col = null;
      out._source = col;
      out.textContent = col ? col.getAttribute("data-chart-value") : "";
    }
    ["pointerover", "pointerup", "pointerout", "focusin", "focusout", "keydown"].forEach(function (name) { root.addEventListener(name, chartReadout); });
    root.addEventListener("change", function (e) {
      var chk = e.target.closest && e.target.closest("[data-gc-check]");
      if (chk) { gcRecalc(chk.closest(".ted-gc")); gcSave(chk.closest(".ted-gc")); return; }
      var pick = e.target.closest && e.target.closest("[data-gc-accent-pick]");
      if (pick) { gcPickAccent(pick); return; }
      var fin = e.target.closest && e.target.closest("[data-gc-file-input]");
      if (fin) {
        var box = fin.closest("[data-gc-files]"), n = (fin.files && fin.files.length) || 0, names = [];
        if (fin.files) [].forEach.call(fin.files, function (f) { names.push(f.name); });
        var lab = box && box.querySelector("[data-gc-file-count]");
        if (lab) lab.textContent = n ? (n + (n === 1 ? " файл: " : " файла: ") + names.join(", ")) : "0 файла";
        gcSave(fin.closest(".ted-gc"));
      }
    });
    root.addEventListener("input", function (e) {
      var pick = e.target.closest && e.target.closest("[data-gc-accent-pick]");
      if (pick) { gcPickAccent(pick); return; }
      var f = e.target.closest && e.target.closest(".ted-ui-filter");
      if (f) {
        var q = f.value.trim().toLocaleLowerCase("bg"), table = f.parentNode.querySelector("table");
        if (table) [].forEach.call(table.tBodies[0].rows, function (r) { r.hidden = q && r.textContent.toLocaleLowerCase("bg").indexOf(q) < 0; });
        return;
      }
      var calc = e.target.closest && e.target.closest("[data-ui=calc]");
      if (calc) recalcCalc(calc);
      var canvasEd = e.target.closest && e.target.closest(".ted-canvas .ed");
      if (canvasEd) updateCanvasStats(canvasEd.closest(".ted-canvas"));
    });
    [].forEach.call(root.querySelectorAll("[data-ui=calc]"), recalcCalc);
  }
  function gcCardTheme(card) {
    var cur = {};
    try { cur = JSON.parse((card && card.getAttribute("data-gc-theme")) || "{}"); } catch (e) { cur = {}; }
    return gcResolveTheme(cur);
  }
  function gcPersistTheme(card, theme) {
    if (!card) return;
    gcApplyTheme(card, theme);
    var state = gcReadState(card) || { stages: {}, titles: {}, files: {}, order: [] };
    state.theme = gcCardTheme(card);
    gcWriteState(card, state);
  }
  function gcPickAccent(inp) {
    var card = inp && inp.closest && inp.closest(".ted-gc"); if (!card) return;
    var hex = gcHex(inp.value); if (!hex) return;
    var cur = gcCardTheme(card);
    cur.accent = hex; cur.accent_secondary = hex; cur.preset = "";
    gcPersistTheme(card, cur);
  }
  function gcSave(card) {
    if (!card) return;
    var prev = gcReadState(card), state = { stages: {}, titles: {}, files: {}, order: [] };
    if (prev && prev.theme) state.theme = prev.theme;
    [].forEach.call(card.querySelectorAll(".ted-gc-stage"), function (st) {
      var sid = st.getAttribute("data-stage-id"), subs = {}, titles = {};
      [].forEach.call(st.querySelectorAll("[data-gc-check]"), function (c) {
        var subId = c.getAttribute("data-sub-id"), span = st.querySelector('[data-gc-sub-title="' + subId + '"]');
        subs[subId] = !!c.checked; titles[subId] = span ? span.textContent : "";
      });
      state.order.push(sid);
      state.stages[sid] = { collapsed: st.classList.contains("collapsed"), title: (st.querySelector(".ttl") && st.querySelector(".ttl").textContent) || "", num: (st.querySelector(".num") && st.querySelector(".num").textContent) || "", subs: subs, titles: titles };
    });
    [].forEach.call(card.querySelectorAll("[data-gc-sub-title]"), function (el) { state.titles[el.getAttribute("data-gc-sub-title")] = el.textContent; });
    gcWriteState(card, state);
  }
  function gcRestore(card) {
    if (!card) return;
    var raw = gcReadState(card);
    if (raw && raw.theme) gcApplyTheme(card, raw.theme);
    if (!raw) { gcRecalc(card); return; }
    var listEl = card.querySelector("[data-gc-stage-list]");
    if (listEl && Array.isArray(raw.order)) {
      raw.order.forEach(function (sid, idx) {
        if (card.querySelector('.ted-gc-stage[data-stage-id="' + sid + '"]')) return;
        var info = raw.stages && raw.stages[sid] || {}, subtasks = Object.keys(info.titles || info.subs || {}).map(function (id) { return { id: id, title: (info.titles && info.titles[id]) || "Подзадача", done: !!(info.subs && info.subs[id]) }; });
        listEl.insertAdjacentHTML("beforeend", gcStageHtml({ id: sid, num: info.num || idx + 1, title: info.title || "Етап", collapsed: info.collapsed, subtasks: subtasks }, idx, true));
      });
    }
    [].forEach.call(card.querySelectorAll(".ted-gc-stage"), function (st) {
      var s = raw.stages && raw.stages[st.getAttribute("data-stage-id")]; if (!s) return;
      st.classList.toggle("collapsed", !!s.collapsed);
      var chev = st.querySelector(".chev"); if (chev) chev.textContent = s.collapsed ? "▸" : "▾";
      [].forEach.call(st.querySelectorAll("[data-gc-check]"), function (c) { if (s.subs && c.getAttribute("data-sub-id") in s.subs) c.checked = !!s.subs[c.getAttribute("data-sub-id")]; });
      if (s.titles) Object.keys(s.titles).forEach(function (subId) {
        var label = st.querySelector('[data-gc-sub-title="' + subId + '"]');
        if (label) { label.textContent = s.titles[subId]; return; }
        var addBtn = st.querySelector("[data-gc-add-sub]"), lab = document.createElement("label"); lab.className = "ted-gc-sub";
        lab.innerHTML = '<input type="checkbox" data-gc-check="1" data-sub-id="' + esc(subId) + '"' + (s.subs && s.subs[subId] ? " checked" : "") + '> <span data-gc-sub-title="' + esc(subId) + '">' + esc(s.titles[subId] || "Подзадача") + '</span> <button type="button" data-gc-edit="' + esc(subId) + '" aria-label="Редактирай">✎</button>';
        if (addBtn) addBtn.parentNode.insertBefore(lab, addBtn);
      });
    });
    if (!raw.stages && raw.titles) [].forEach.call(card.querySelectorAll("[data-gc-sub-title]"), function (el) { var t = raw.titles[el.getAttribute("data-gc-sub-title")]; if (t) el.textContent = t; });
    gcRecalc(card);
  }
  function gcRecalc(card) {
    if (!card) return;
    var all = 0, doneAll = 0;
    [].forEach.call(card.querySelectorAll(".ted-gc-stage"), function (st) {
      var boxes = st.querySelectorAll("[data-gc-check]"), tot = boxes.length, done = 0;
      [].forEach.call(boxes, function (c) { if (c.checked) done++; });
      all += tot; doneAll += done;
      var pct = tot ? Math.round(100 * done / tot) : 0;
      var meta = st.querySelector("[data-gc-stage-meta]"), p = st.querySelector("[data-gc-stage-pct]"), bar = st.querySelector("[data-gc-stage-bar]");
      if (meta) meta.textContent = done + " от " + tot + " изпълнени";
      if (p) { p.textContent = pct + "%"; p.setAttribute("data-gc-live", gcLiveTone(pct)); }
      if (bar) { bar.style.width = pct + "%"; bar.setAttribute("data-gc-live", gcLiveTone(pct)); }
    });
    var op = all ? Math.round(100 * doneAll / all) : 0;
    var ol = card.querySelector("[data-gc-overall-pct]"), ob = card.querySelector("[data-gc-overall-bar]");
    if (ol) { ol.textContent = op + "%"; ol.setAttribute("data-gc-live", gcLiveTone(op)); }
    if (ob) { ob.style.width = op + "%"; ob.setAttribute("data-gc-live", gcLiveTone(op)); }
  }
  function gcHandleClick(e) {
    var t = e.target;
    var themeBtn = t.closest && t.closest("[data-gc-theme-toggle]");
    if (themeBtn) {
      var panel = themeBtn.parentNode && themeBtn.parentNode.querySelector("[data-gc-theme-panel]");
      if (panel) panel.hidden = !panel.hidden;
      return true;
    }
    var swatch = t.closest && t.closest("[data-gc-preset]");
    if (swatch && swatch.closest("[data-gc-theme-panel]")) {
      gcPersistTheme(swatch.closest(".ted-gc"), { preset: swatch.getAttribute("data-gc-preset") });
      return true;
    }
    var tog = t.closest && t.closest("[data-gc-toggle]");
    if (tog) {
      var st = tog.closest(".ted-gc-stage"); if (!st) return true;
      st.classList.toggle("collapsed");
      var chev = tog.querySelector(".chev"); if (chev) chev.textContent = st.classList.contains("collapsed") ? "▸" : "▾";
      gcSave(st.closest(".ted-gc")); return true;
    }
    var edit = t.closest && t.closest("[data-gc-edit]");
    if (edit) {
      e.preventDefault();
      var sid = edit.getAttribute("data-gc-edit"), span = edit.closest(".ted-gc-sub") && edit.closest(".ted-gc-sub").querySelector("[data-gc-sub-title]");
      if (!span) return true;
      span.contentEditable = "true"; span.focus();
      span.onblur = function () { span.contentEditable = "false"; gcSave(span.closest(".ted-gc")); };
      return true;
    }
    var addSub = t.closest && t.closest("[data-gc-add-sub]");
    if (addSub) {
      var stage = addSub.closest(".ted-gc-stage"), title = prompt("Име на подзадачата:"); if (!title || !stage) return true;
      var nid = (stage.getAttribute("data-stage-id") || "s") + "-n" + Date.now();
      var lab = document.createElement("label"); lab.className = "ted-gc-sub";
      lab.innerHTML = '<input type="checkbox" data-gc-check="1" data-sub-id="' + esc(nid) + '"> <span data-gc-sub-title="' + esc(nid) + '">' + esc(title.trim()) + '</span> <button type="button" data-gc-edit="' + esc(nid) + '" aria-label="Редактирай">✎</button>';
      stage.querySelector(".ted-gc-stage-b").insertBefore(lab, addSub);
      gcRecalc(stage.closest(".ted-gc")); gcSave(stage.closest(".ted-gc")); return true;
    }
    var addSt = t.closest && t.closest("[data-gc-add-stage]");
    if (addSt) {
      var wrap = addSt.closest("[data-gc-stages]"), listEl = wrap && wrap.querySelector("[data-gc-stage-list]"); if (!listEl) return true;
      var name = prompt("Име на етапа:"); if (!name) return true;
      var idx = listEl.querySelectorAll(".ted-gc-stage").length;
      listEl.insertAdjacentHTML("beforeend", gcStageHtml({ id: "s" + Date.now(), num: idx + 1, title: name.trim(), subtasks: [] }, idx, wrap.getAttribute("data-allow-edit") !== "0"));
      gcRecalc(addSt.closest(".ted-gc")); gcSave(addSt.closest(".ted-gc")); return true;
    }
    var att = t.closest && t.closest("[data-gc-attach]");
    if (att) { var inp = att.parentNode.querySelector("[data-gc-file-input]"); if (inp) inp.click(); return true; }
    var filt = t.closest && t.closest("[data-gc-filter]");
    if (filt) {
      var acc = filt.closest("[data-gc-acc]"), key = filt.getAttribute("data-gc-filter") || "";
      [].forEach.call(acc.querySelectorAll("[data-gc-filter]"), function (b) { b.classList.toggle("on", b === filt); });
      var want = /потвърд/i.test(key) ? "done" : /проверк/i.test(key) ? "pendingwarn" : "all";
      [].forEach.call(acc.querySelectorAll(".ted-gc-item"), function (it) {
        var stt = it.getAttribute("data-status") || "";
        it.hidden = !(want === "all" || (want === "done" && stt === "done") || (want === "pendingwarn" && (stt === "pending" || stt === "warn")));
      });
      return true;
    }
    var gt = t.closest && t.closest("[data-gc-group-toggle]");
    if (gt) { var body = gt.parentNode.querySelector("[data-gc-group-body]"); if (body) body.hidden = !body.hidden; return true; }
    var ex = t.closest && t.closest("[data-gc-expand-all]");
    if (ex) { [].forEach.call(ex.closest("[data-gc-acc]").querySelectorAll("[data-gc-group-body]"), function (b) { b.hidden = false; }); return true; }
    var cl = t.closest && t.closest("[data-gc-collapse-all]");
    if (cl) { [].forEach.call(cl.closest("[data-gc-acc]").querySelectorAll("[data-gc-group-body]"), function (b) { b.hidden = true; }); return true; }
    var tab = t.closest && t.closest("[data-gc-tab]");
    if (tab) {
      var host = tab.closest("[data-gc-cats]"), tabs = [];
      try { tabs = JSON.parse(host.getAttribute("data-gc-cats") || "[]"); } catch (err) { tabs = []; }
      [].forEach.call(host.querySelectorAll("[data-gc-tab]"), function (b) { b.classList.toggle("on", b === tab); });
      var found = tabs.filter(function (x) { return String(x.id) === String(tab.getAttribute("data-gc-tab")); })[0] || {};
      var panel = host.querySelector("[data-gc-tab-panel]");
      if (panel) panel.innerHTML = ((found.items || []).map(function (it) { return "<div>" + esc((it.icon ? it.icon + " " : "") + (it.title || it)) + "</div>"; }).join("") || '<div class="muted">Няма елементи</div>');
      return true;
    }
    return false;
  }
  function hydrateAudio(root) {
    if (!root || !root.querySelectorAll) return;
    [].forEach.call(root.querySelectorAll("[data-ted-audio]"), function (slot) {
      if (!slot || !slot.getAttribute || slot.getAttribute("data-ready")) return;
      var href = tedAudioUrl(slot.getAttribute("data-ted-audio"));
      if (slot.setAttribute) slot.setAttribute("data-ready", "1");
      if (slot.firstChild && slot.removeChild) while (slot.firstChild) slot.removeChild(slot.firstChild);
      else slot.innerHTML = "";
      if (!href) return;
      if (slot.classList && slot.classList.add) slot.classList.add("ted-audio");
      else slot.className = ((slot.className || "") + " ted-audio").trim();
      var audio = document.createElement("audio");
      audio.controls = true; audio.preload = "metadata"; audio.setAttribute("src", href);
      var row = document.createElement("div"); row.className = "ted-audio-row";
      var replay = document.createElement("button"); replay.type = "button"; replay.className = "ted-audio-replay"; replay.textContent = "Повтори";
      replay.onclick = function () { try { audio.currentTime = 0; var p = audio.play(); if (p && p.catch) p.catch(function () {}); } catch (err) {} };
      var a = document.createElement("a"); a.className = "nda-dl ted-audio-dl"; a.href = href; a.target = "_blank"; a.rel = "noopener"; a.setAttribute("download", ""); a.textContent = "Изтегли";
      if (row.appendChild) { row.appendChild(replay); row.appendChild(a); }
      if (slot.appendChild) { slot.appendChild(audio); slot.appendChild(row); }
    });
  }
  function hydrateRich(root) {
    bindRichUi(list || root);
    if (!root) return;
    hydrateAudio(root);
    [].forEach.call(root.querySelectorAll("[data-ui=calc]"), recalcCalc);
    [].forEach.call(root.querySelectorAll(".ted-canvas"), updateCanvasStats);
    [].forEach.call(root.querySelectorAll(".ted-gc"), gcRestore);
  }

  function caseIntro(api, s) {
    // The global history has no thread identity. Wait for the owner's space.
    if (!curCase && crmThreads()) { if (desk) desk.paintShared(s); return; }
    if (curCase) {
      if (s && s.intro0) s.intro0(api);
      var w = api.add("a", "📁 Казус <b>" + esc(curCase.title) + "</b> – зареждам паметта…", "wait");
      var openingCase = curCase;
      tool("cases.get", { id: curCase.id }).then(function (j) {
        w.remove();
        if (curCase !== openingCase) return;
        if (!j.ok) { api.add("a", "Казусът не се зареди (" + esc(j.error || "") + "). Продължаваме в общ разговор."); setCase(null); renderCaseBar(); return; }
        var k = j.result.kase || {}; if (k.title) { curCase.title = k.title; setCase(curCase); renderCaseBar(); }
        api.add("a", "📁 Казус <b>" + esc(k.title || curCase.title) + "</b>" + (k.client ? " · " + esc(k.client) : "") + (k.summary ? "\n<b>Резюме:</b> " + esc(String(k.summary).slice(0, 700)) : "") + "\nВсичко тук се помни без ограничение. Продължете откъдето сте спрели.");
        (j.result.messages || []).slice(-20).forEach(function (m) { api.add(m.role === "user" ? "u" : "a", paintMsg(m)); });
        list.scrollTop = list.scrollHeight;
      });
      return;
    }
    if (s && s.intro0) { s.intro0(api); return; }
    if (hist.length) hist.forEach(function (m) { api.add(m.role === "user" ? "u" : "a", paintMsg(m)); });
    if (!hist.length && win && win.classList.contains("nda-gpt")) return;
    loadHistory().then(function (rows) {
      if (!rows || !rows.length || !list) return;
      if (list.querySelector(".nda-m.u, .nda-m.a")) return;
      rows.forEach(function (m) { api.add(m.role === "user" ? "u" : "a", paintMsg(m)); });
    });
    if (hist.length) { /* local cache already painted */ }
    else if (inCrmPath()) api.add("a", "<b>С какво да помогна?</b>\nМога да потърся имот или клиент, да проверя огледите Ви и да подготвя документ или имейл." +
      "\nНапример: „Намери тристаен в Шумен до 100 000 €.“");
    else api.add("a", "Здравейте! Аз съм <b>DeepShark</b> на Имоти Надежда.\nПитайте ме за клиенти, имоти, огледи, сделки, ипотека или комисионна – работя с реалните данни в CRM." +
      "\nНапример: „Намери тристайни в Шумен до 100 000 €“, „Добави клиент Мария, 0888…, търси двустаен под наем във Варна“, „Какво имам утре?“\nКажете „запомни …“ и ще го помня завинаги; от 📁 можете да отворите казус с безкрайна памет." +
      (staffCtx ? "\nВсичко е тук, в чата: <b>качване на имот</b> от папка (📎 или „качи имот“), <b>събиране на обяви</b> от собственици, <b>имейли</b> от вашата поща (ABV, Gmail…), и роли – юрист, секретар, старши брокер, анализатор, търговец. Избирам ролята сама или от „✨ Умения и роли“." : ""));
  }
  function renderCaseBar() {
    var b = foot && foot.querySelector(".nda-case-btn"); if (!b) return;
    b.innerHTML = (inCrmPath() ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 7V5a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/><path d="M3 9h18"/></svg>' : "📁 ") + (curCase ? "Казус: <b>" + esc(curCase.title) + "</b>" : "Общ разговор") + " ▾";
    b.classList.toggle("on", !!curCase);
  }
  function openCases(api) {
    var pop = foot.querySelector(".nda-case-pop"); if (!pop) return;
    if (!pop.hidden && pop._kind === "case") { pop.hidden = true; return; }
    pop._kind = "case"; pop.hidden = false; pop.innerHTML = '<div class="nda-case-h">Казуси – проекти с безкрайна памет</div><div class="nda-case-l">Зареждане…</div>';
    tool("cases.list", { status: "open" }).then(function (j) {
      var cs = j.ok ? (j.result.cases || []) : [];
      pop.querySelector(".nda-case-l").innerHTML =
        '<button type="button" class="nda-case-i' + (!curCase ? " on" : "") + '" data-case="">💬 Общ разговор<small>без казус, с дългосрочна памет</small></button>' +
        cs.map(function (c) { return '<button type="button" class="nda-case-i' + (curCase && curCase.id === c.id ? " on" : "") + '" data-case="' + esc(c.id) + '" data-title="' + esc(c.title) + '">📁 ' + esc(c.title) + "<small>" + esc((c.client ? c.client + " · " : "") + (c.updated_at ? String(c.updated_at).slice(0, 10) : "")) + "</small></button>"; }).join("") +
        (j.ok ? "" : '<div class="nda-case-err">' + esc(j.error || "Паметта не е налична") + "</div>") +
        '<button type="button" class="nda-case-i new" data-new="1">＋ Нов казус…<small>име и по желание клиент</small></button>';
    });
    pop.onclick = function (e) {
      var n = e.target.closest("[data-new]"), c = e.target.closest("[data-case]"); if (!n && !c) return;
      pop.hidden = true;
      if (n) {
        var title = prompt("Име на казуса (напр. „Сделка Иванови – апартамент Тракия“ или „Спор за наем – Петров“):"); if (!title || !title.trim()) return;
        var client = prompt("Клиент по казуса (име от CRM) – по желание:") || "";
        var w = api.add("a", "Създавам казус…", "wait");
        tool("cases.create", { title: title.trim(), client_name: client.trim() || undefined }).then(function (j) { w.remove(); if (!j.ok) { api.add("a", "Казусът не се създаде: " + esc(j.error || "")); return; } setCase({ id: j.result.id, title: j.result.title }); renderCaseBar(); list.innerHTML = ""; caseIntro(api, skill); });
        return;
      }
      var id = c.getAttribute("data-case");
      setCase(id ? { id: id, title: c.getAttribute("data-title") } : null); renderCaseBar(); list.innerHTML = ""; caseIntro(api, skill);
    };
  }
  /* преглед на подготвения имейл: получател, тема, текст, PDF файлове и бутони „Да, изпрати“ / „Промени“ */
  function emailCard(w, e, onYes, onEdit) {
    var c = document.createElement("div"); c.className = "nda-mc";
    c.innerHTML = '<dl><dt>До</dt><dd>' + esc((e.to && e.to.name ? e.to.name + " " : "") + "<" + (e.to && e.to.email || "") + ">") + "</dd><dt>Тема</dt><dd>" + esc(e.subject || "") + "</dd>" + (e.property && e.property.code ? "<dt>Имот</dt><dd>" + esc(e.property.code + (e.property.title ? " – " + e.property.title : "")) + "</dd>" : "") + "</dl>" +
      "<pre>" + esc(e.body || "") + "</pre>" +
      ((e.attachments || []).length ? '<div class="fl">' + e.attachments.map(function (a) { return a.download_url ? '<a class="nda-dl" href="' + esc(a.download_url) + '" target="_blank" rel="noopener">📄 ' + esc(a.name) + (a.pages ? " · " + a.pages + " стр." : "") + " · " + (a.size_kb >= 1024 ? (a.size_kb / 1024).toFixed(1) + " MB" : a.size_kb + " KB") + "</a>" : "<span>📄 " + esc(a.name) + "</span>"; }).join("") + "</div>" : "") +
      '<div class="snd-from">' + (e.can_send ? "Изпраща се от <b>" + esc(e.from || "") + "</b>" + (e.sender === "agency" && e.reply_to ? " · отговорите идват на " + esc(e.reply_to) : "") : "Няма поща за изпращане – попълнете я веднъж по-долу.") + "</div>" +
      '<div class="row"><button type="button" class="pri" data-y' + (e.can_send ? "" : " disabled") + '>✅ Да, изпрати</button><button type="button" data-e>✏️ Промени</button></div>';
    c.querySelector("[data-y]").onclick = function () { [].forEach.call(c.querySelectorAll("button"), function (b) { b.disabled = true; }); onYes(); };
    c.querySelector("[data-e]").onclick = function () { onEdit(); };
    var sb = w.querySelector(".nda-say"); w.insertBefore(c, w.querySelector(".tg-msg-actions") || sb || null);
  }
  /* CRM-only attachment workspace. Reads existing records; selection is staged in the composer. */
  var TED_HOUSE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m2 10 10-8 10 8M5 9v12h9M19 14v8M15 18h8M9 21v-7h5"/></svg>';
  var TED_DOC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 2h10l4 4v16H5zM14 2v5h5M8 11h8M8 15h8M8 18h6"/></svg>';
  function isImgFile(f) {
    var mime = String((f && (f.mime || f.type)) || ""), name = String((f && f.name) || "");
    return /^image\//i.test(mime) || /\.(jpe?g|png|webp|gif|bmp)$/i.test(name) || /^data:image\//i.test(f && f.preview || "");
  }
  function fileExtLabel(name) { var m = /\.([a-z0-9]{1,8})$/i.exec(String(name || "")); return m ? m[1].toUpperCase() : "FILE"; }
  function fileSizeText(n) {
    n = Number(n) || 0; if (!n) return "";
    if (n >= 1048576) return (n / 1048576).toFixed(1).replace(/\.0$/, "") + " MB";
    if (n >= 1024) return Math.max(1, Math.round(n / 1024)) + " KB";
    return n + " B";
  }
  var ACTION_BG = {
    "clients.search": "Търсене на клиенти", "clients.get": "Преглед на клиент", "clients.create": "Нов клиент", "clients.update": "Промяна на клиент",
    "clients.delete": "Изтриване на клиент", "clients.add_note": "Бележка към клиент",
    "properties.search": "Търсене на имоти", "properties.create": "Нов имот", "properties.update": "Промяна на имот", "properties.set_status": "Смяна на статус на имот", "properties.match": "Подбор на имоти",
    "calendar.list": "Преглед на календара", "calendar.create": "Ново събитие", "calendar.update": "Промяна на събитие", "calendar.delete": "Изтриване на събитие", "calendar.assign": "Възлагане на задача", "calendar.done": "Отметка „изпълнена“",
    "deals.list": "Преглед на сделките", "deals.create": "Нова сделка", "deals.update": "Промяна на сделка", "deals.finance": "Финанси по сделките",
    "companies.search": "Търсене на компании", "companies.create": "Нова компания", "companies.add_employee": "Нов служител в компания",
    "brokers.list": "Списък на брокерите", "documents.list": "Списък с документи", "documents.find": "Търсене на документи",
    "documents.download_link": "Линк за изтегляне на документ", "documents.inspect": "Проверка на документи", "documents.merge": "Обединяване на документи",
    "documents.split": "Разделяне на PDF", "documents.extract_text": "Четене на документ", "documents.translate": "Превод на документ",
    "documents.bank_statements_pack": "Пакет банкови извлечения", "documents.create_pdf": "Създаване на PDF", "documents.attach": "Прикачване на документ",
    "calc.mortgage": "Изчисление на ипотека", "calc.commission": "Изчисление на комисиона", "calc.yield": "Изчисление на доходност",
    "rates.live": "Актуални лихви", "reports.summary": "Обобщена справка",
    "rentals.list": "Наеми под управление", "rentals.create": "Нов наем", "rentals.update": "Промяна на наем", "rentals.mark_paid": "Отбелязване на платен наем",
    "inquiries.list": "Запитвания от сайта", "collected.list": "Събрани обяви",
    "images.download": "Сваляне на снимки", "images.generate": "Генериране на снимка", "analyze_image": "Анализ на снимка", "analyze_document": "Анализ на документ",
    "files.attach": "Прикачване на файл", "files.to_pdf": "Файлове към PDF", "contacts.resolve": "Търсене на получател",
    "email.preview": "Чернова на имейл", "email.send": "Изпращане на имейл", "contracts.generate": "Изготвяне на договор", "video.create": "AI видео на имот",
    "memory.remember": "Запомняне", "memory.search": "Търсене в паметта", "memory.forget": "Забравяне",
    "cases.list": "Списък с казуси", "cases.create": "Нов казус", "cases.update": "Промяна на казус", "cases.get": "Преглед на казус", "cases.log_turn": "Запис в историята на казус",
    "audit.recent": "Последни действия", "listings.find_owners": "Обяви от собственици", "listings.collect_page": "Събиране от страница",
    "mail.list": "Пощата в CRM", "mail.read": "Четене на писмо", "chats.list": "Чатове", "agents.usage": "Лимити на агентите",
    "crm.search": "Търсене в CRM", "crm.update": "Обновяване в CRM"
  };
  function publicActionLabel(raw) {
    var s = String(raw || "").trim();
    if (!s) return "";
    var failed = /\s*[✗xX]$/.test(s);
    var key = s.replace(/\s*[✗xX]$/, "").trim();
    var label = ACTION_BG[key] || ACTION_BG[s] || "";
    if (!label) {
      if (/^[a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+$/i.test(key) || /^crm\./i.test(key)) return "";
      if (/\b[a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+\b/i.test(s)) return "";
      label = key;
    }
    return failed && label ? label + " ✗" : label;
  }
  function publicActions(list) {
    return (Array.isArray(list) ? list : []).map(publicActionLabel).filter(Boolean);
  }
  function actsHtml(list, roleLabel) {
    var labels = publicActions(list);
    if (!labels.length && !roleLabel) return "";
    return '<span class="acts">' + (roleLabel ? esc(roleLabel) + (labels.length ? " · " : "") : "") + (labels.length ? "✔ " + esc(labels.join(" · ")) : "") + "</span>";
  }
  function sentMediaHtml(files) {
    return (files || []).map(function (f) {
      if (!f) return "";
      if (isImgFile(f)) {
        var src = "";
        if (/^data:image\/(jpeg|png|webp|gif);base64,/i.test(f.preview || "")) src = f.preview;
        else if (f._previewUrl) src = f._previewUrl;
        else if (typeof File !== "undefined" && f instanceof File) { try { src = f._previewUrl = URL.createObjectURL(f); } catch (e) { src = ""; } }
        else if (f.data && /^image\//.test(f.mime || "")) src = "data:" + f.mime + ";base64," + f.data;
        if (!src) return "";
        return '<button type="button" class="nda-user-pic" aria-label="Отвори изображението"><img class="ted-chat-img nda-user-thumb" alt="' + esc(f.name || "Прикачена снимка") + '" src="' + src + '"></button>';
      }
      if (typeof File !== "undefined" && f instanceof File && !f._previewUrl) { try { f._previewUrl = URL.createObjectURL(f); } catch (e) {} }
      var name = String(f.name || "Файл"), ext = fileExtLabel(name), size = fileSizeText(f.size), href = f._previewUrl || f.url || f.download_url || "";
      var inner = '<span class="nda-user-file-ico">' + esc(ext.slice(0, 4)) + '</span><span class="nda-user-file-meta"><b>' + esc(name) + "</b><small>" + esc(ext + (size ? " · " + size : "")) + "</small></span>";
      return href ? '<a class="nda-user-file" data-ext="' + esc(ext) + '" href="' + esc(href) + '" download="' + esc(name) + '">' + inner + "</a>" : '<span class="nda-user-file" data-ext="' + esc(ext) + '">' + inner + "</span>";
    }).join("");
  }
  function genKindOf(text, files) {
    var t = String(text || "").toLowerCase();
    var attached = (files || []).filter(Boolean);
    var hasImg = attached.some(isImgFile);
    var hasDoc = attached.some(function (f) { return !isImgFile(f); });
    var wantsFile = /(?:\bpdf\b|пдф|\bdocx\b|\bxlsx\b|\bpptx\b|\bword\b|\bexcel\b|презентац|превед|превежд|превод)/.test(t)
      || /направи\s+(?:го\s+|ги\s+|ми\s+)?(?:на\s+)?(?:файл|pdf|пдф|word|excel|docx|xlsx|pptx)/.test(t)
      || ((hasImg || hasDoc) && /(?:конверт|превърн|експорт|изготви|подготви)\s+(?:файл|документ|pdf|пдф|word|excel)/.test(t));
    var wantsImg = /(?:създай|направи|генерирай|нарисувай|нарисув|илюстрирай)\s+(?:ми\s+)?(?:едно\s+|една\s+)?(?:ново\s+|нова\s+)?(?:изображен|снимк|картин|илюстрац)/.test(t)
      || /(?:редактирай|промени|edit(?:ing)?)\s+(?:това\s+|тази\s+|the\s+)?(?:изображен|снимк|картин|image)/.test(t)
      || /(?:image\s*gen|generate\s+(?:an?\s+)?image|draw\s+(?:an?\s+)?(?:image|picture))/.test(t)
      || (hasImg && /(?:редактирай|промени|оцвети|премахни\s+фон|смени\s+фон)/.test(t));
    if (wantsFile) return "file";
    if (wantsImg) return "image";
    return "";
  }
  function genWaitHtml(kind) {
    if (kind === "image") return '<div class="nda-gen nda-gen-image" role="status" aria-live="polite"><div class="nda-gen-frame"><i class="nda-gen-shimmer"></i></div><span>Изготвяне на изображение...</span></div>';
    if (kind === "file") return '<div class="nda-gen nda-gen-file" role="status" aria-live="polite"><div class="nda-gen-frame"><i class="nda-gen-shimmer"></i><i class="nda-gen-file-ico"></i><b></b><em></em></div><span>Изготвяне на файл...</span></div>';
    return "";
  }
  function tedImages(m) { return sentMediaHtml(m && m.files); }
  function tedPanel(title) {
    var old=win.querySelector('.ted-panel');if(old)old.remove();
    var opener=document.activeElement;
    var box=document.createElement('section');box.className='ted-panel';box.setAttribute('role','dialog');box.setAttribute('aria-label',title);
    box.innerHTML='<header><h3>'+esc(title)+'</h3><button type="button" data-close aria-label="Назад към DeepShark">×</button></header><div class="ted-panel-body"></div>';
    box.closePanel=function(){box.remove();if(opener&&opener.isConnected)opener.focus({preventScroll:true})};
    var close=box.querySelector('[data-close]');close.onclick=box.closePanel;
    win.appendChild(box);close.focus({preventScroll:true});return box;
  }
  function tedDocuments() {
    var box=tedPanel('Документи'),body=box.querySelector('.ted-panel-body');body.innerHTML='<p role="status">Зареждане…</p>';
    if(!window.ND){body.textContent='Влезте в CRM, за да видите документите.';return;}
    ND.ready().then(function(){return ND.load('documents');}).then(function(ds){if(!box.isConnected)return;body.innerHTML=ds.length?ds.map(function(d,i){return '<button type="button" class="ted-doc" data-doc="'+i+'">'+TED_DOC+' '+esc(d.name||d.title||'Документ')+'</button>';}).join(''):'<p>Няма записани документи в CRM.</p>';
      body.onclick=function(e){var b=e.target.closest('[data-doc]');if(!b)return;var d=ds[+b.dataset.doc],path=d.path||d.file_path||d.url||d.file;
        if(!path){body.insertAdjacentHTML('beforeend','<p role="status">Документът няма прикачен файл.</p>');return;}
        var tab=window.open('about:blank','_blank');ND.fileUrl(path).then(function(url){if(!/^https?:\/\//i.test(url))throw Error('Невалиден адрес.');if(tab)tab.location=url;else location.href=url;}).catch(function(){if(tab)tab.close();body.insertAdjacentHTML('beforeend','<p role="alert">Файлът не можа да се отвори.</p>');});
      };
    }).catch(function(){body.innerHTML='<p role="alert">Документите не се заредиха. Затворете панела и опитайте отново.</p>';});
  }
  function tedProperties(onAttach,onFiles) {
    var box=tedPanel('Имоти'),body=box.querySelector('.ted-panel-body'),rows=[],picked={},action='chat',tab='search',preparing=false;
    body.innerHTML='<div class="ted-tabs"><button type="button" data-tab="mine" hidden>Моите имоти</button><button type="button" data-tab="search">Всички имоти</button><button type="button" data-tab="link">↗ Чрез линк</button></div><input type="search" data-q placeholder="Име, адрес или номер на имот" aria-label="Търси имот"><input type="url" data-url placeholder="https://…" aria-label="Линк към имота" hidden><div class="ted-filters"><select data-filter="city" aria-label="Град"><option value="">Град – всички</option></select><select data-filter="type" aria-label="Вид имот"><option value="">Вид имот – всички</option></select><select data-filter="price" aria-label="Цена"><option value="">Цена – всички</option><option value="100000">до 100 000 €</option><option value="200000">до 200 000 €</option><option value="500000">до 500 000 €</option></select><select data-filter="status" aria-label="Статус"><option value="">Статус – всички</option></select></div><div class="ted-property-list" role="status">Зареждане…</div><h4>Други източници</h4><div class="ted-methods"><button type="button" data-method="files">'+TED_DOC+'Снимки и файлове</button><button type="button" data-method="new">'+TED_HOUSE+'Нов имот</button></div><section data-include-section><h4>Какво да включа</h4><div class="ted-includes">'+[['pics','Снимки'],['description','Описание'],['price','Цена и параметри'],['docs','Документи'],['location','Местоположение']].map(function(x){return '<label><input type="checkbox" data-include="'+x[0]+'" '+(x[0]==='docs'?'':'checked')+'>'+x[1]+'</label>';}).join('')+'</div></section><h4>Действие с имота</h4><div class="ted-act"><button type="button" class="on" data-action="chat">Изпрати в чата</button><button type="button" data-action="compare">Сравни</button><button type="button" data-action="offer">Подготви оферта</button></div><p class="ted-note" data-note></p><p class="ted-note" data-error role="status"></p>';
    box.insertAdjacentHTML('beforeend','<button type="button" class="ted-confirm" disabled>'+TED_HOUSE+' <span>Прикачи избраното</span></button>');
    var confirm=box.querySelector('.ted-confirm'),err=body.querySelector('[data-error]'),out=body.querySelector('.ted-property-list');
    function eligible(){
      if(tab!=='mine')return rows;
      var user=ND.user&&ND.user.id;
      return user?rows.filter(function(p){return p.user_id===user||p.broker_user_id===user;}):[];
    }
    function render(){
      var q=body.querySelector('[data-q]').value.trim().toLocaleLowerCase('bg'),filters={};body.querySelectorAll('[data-filter]').forEach(function(s){filters[s.dataset.filter]=s.value;});
      var found=eligible().filter(function(p){return(!q||[p.title,p.name,p.code,p.id,p.address,p.city,p.hood].join(' ').toLocaleLowerCase('bg').includes(q))&&(!filters.city||p.city===filters.city)&&(!filters.type||p.type===filters.type)&&(!filters.status||p.status===filters.status)&&(!filters.price||(+p.price>0&&+p.price<=+filters.price));});
      out.innerHTML=found.length?found.map(function(p){return '<label class="ted-pick"><input type="checkbox" data-pick="'+esc(p.id)+'" '+(picked[p.id]?'checked':'')+'><span>'+esc(p.title||p.name||p.code||'Имот')+'<small>'+esc([p.code,p.city,p.hood,p.price?new Intl.NumberFormat('bg-BG').format(p.price)+' €':''].filter(Boolean).join(' · '))+'</small></span></label>';}).join(''):'<p>Няма имоти по тези критерии.</p>';
      updateConfirm();
    }
    function updateConfirm(){
      var link=tab==='link',count=Object.values(picked).filter(Boolean).length;
      confirm.disabled=preparing||(link?!body.querySelector('[data-url]').value.trim():count===0);
      confirm.querySelector('span').textContent=link?'Добави линка':('Прикачи избраното'+(count?' · '+count:''));
    }
    function selectAction(v){action=v;body.querySelectorAll('[data-action]').forEach(function(b){var on=b.dataset.action===v;b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));});}
    function setTab(v){
      tab=v;var link=v==='link';
      body.querySelectorAll('[data-tab]').forEach(function(b){var on=b.dataset.tab===v;b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));});
      body.querySelectorAll('[data-action=compare],[data-q],.ted-filters,[data-include-section]').forEach(function(el){el.hidden=link;});
      if(link&&action==='compare')selectAction('chat');
      body.querySelector('[data-url]').hidden=!link;out.hidden=link;
      body.querySelector('[data-note]').textContent=link?'Прегледайте линка в полето за съобщение преди изпращане.':'До 3 снимки от имот. Прегледайте избраното в полето за съобщение преди изпращане.';
      render();
    }
    body.addEventListener('input',function(e){if(e.target.matches('[data-q],[data-url]'))render();});
    body.addEventListener('change',function(e){if(e.target.dataset.pick){picked[e.target.dataset.pick]=e.target.checked;updateConfirm();}else if(e.target.matches('[data-filter]'))render();});
    body.addEventListener('click',function(e){var t=e.target.closest('[data-tab]'),m=e.target.closest('[data-method]'),a=e.target.closest('[data-action]');if(t)setTab(t.dataset.tab);if(a)selectAction(a.dataset.action);if(m){var k=m.dataset.method;if(k==='files'){box.remove();onFiles('files');}if(k==='new'){box.remove();openUi('upload');}}});
    confirm.onclick=async function(){
      if(preparing)return;
      err.textContent='';var selected=rows.filter(function(p){return picked[p.id];}),inc={};body.querySelectorAll('[data-include]').forEach(function(i){inc[i.dataset.include]=i.checked;});
      if(tab==='link'){var value=body.querySelector('[data-url]').value.trim();try{var url=new URL(value);if(!/^https?:$/.test(url.protocol))throw Error();onAttach((action==='offer'?'Подготви оферта за имота: ':'Разгледай този имот: ')+url.href,[]);box.remove();}catch(e){err.textContent='Въведете валиден http или https линк.';}return;}
      if(action==='compare'&&selected.length<2){err.textContent='Изберете поне два имота за сравнение.';return;}
      var fileCount=selected.reduce(function(n,p){return n+(inc.pics?Math.min(3,(p.pics||[]).length):0)+(inc.docs?(p.docs||[]).length:0);},0),fileLimit=isN8n()?N8N_MAX_FILES:3;if(fileCount>fileLimit){err.textContent='Избрани са '+fileCount+' файла. Прикачете до '+fileLimit+' наведнъж или изключете снимките/документите.';return;}
      preparing=true;updateConfirm();err.textContent='Подготвям избраното…';
      var controls=body.querySelectorAll('button,input,select');controls.forEach(function(el){el.disabled=true;});
      try{
        var files=[],text=(action==='compare'?'Сравни избраните имоти.':action==='offer'?'Подготви оферта за избраните имоти.':'Прикачени имоти от CRM:');
        for(var p of selected){text+='\n\n'+[p.title||p.name||'Имот',p.code||p.id].filter(Boolean).join(' · ');if(inc.price)text+='\n'+[p.price?p.price+' €':'',p.area?p.area+' м²':'',p.type].filter(Boolean).join(' · ');if(inc.location)text+='\n'+[p.city,p.hood].filter(Boolean).join(', ');if(inc.description)text+='\n'+String(p.description||p.desc||p.public_desc||'').slice(0,7000);
          var refs=(inc.pics?(p.pics||[]).slice(0,3).map(function(path,i){return{path:path,name:(p.code||'imot')+'-'+(i+1)+'.jpg'};}):[]).concat(inc.docs?(p.docs||[]):[]);
          var max=isN8n()?N8N_MAX_FILES:3;
          for(var ref of refs){if(files.length>=max)break;var path=typeof ref==='string'?ref:ref.path;if(!path)continue;var url=/^https?:\/\//i.test(path)?path:path.charAt(0)==='/'?new URL(path,location.origin).href:await ND.fileUrl(path);if(!/^https?:\/\//i.test(url))throw Error();var response=await fetch(url);if(!response.ok)throw Error();var blob=await response.blob();files.push(new File([blob],ref.name||'Документ',{type:blob.type}));}
        }
        if(!box.isConnected)return;
        if(onAttach(text,files)===false){err.textContent='Няма място за всички файлове. Премахнете прикачени файлове от полето за съобщение.';return;}
        box.remove();
      }catch(e){err.textContent='Избраните файлове не се заредиха. Проверете достъпа или изключете снимките/документите и опитайте отново.';}
      finally{if(box.isConnected){preparing=false;controls.forEach(function(el){el.disabled=false;});updateConfirm();}}
    };
    selectAction(action);setTab(tab);
    if(!window.ND){out.textContent='Влезте в CRM, за да прикачите имот.';return;}
    ND.ready().then(function(){return ND.load('properties');}).then(function(data){if(!box.isConnected)return;rows=data||[];body.querySelector('[data-tab=mine]').hidden=!(ND.user&&rows.some(function(p){return p.user_id||p.broker_user_id;}));['city','type','status'].forEach(function(k){var select=body.querySelector('[data-filter="'+k+'"]');Array.from(new Set(rows.map(function(p){return p[k];}).filter(Boolean))).sort().forEach(function(v){var o=document.createElement('option');o.value=v;o.textContent=v;select.appendChild(o);});});render();}).catch(function(){out.textContent='Имотите не се заредиха. Затворете панела и опитайте отново.';});
  }

  var chatSkill = {
    id: "chat", name: "Чат с DeepShark", sub: "Клиенти, имоти, календар, сделки, изчисления",
    intro: function (api) { caseIntro(api, this); },
    footer: function () {
      var cases = '<button type="button" class="nda-case-btn" aria-haspopup="listbox"></button><button type="button" class="nda-case-btn role" aria-haspopup="listbox" hidden></button>';
      var actions = inCrmPath() ? '<div class="nda-case ted-action-rail" role="group" aria-label="Действия на DeepShark"><button type="button" data-ted-property>'+TED_HOUSE+'Имоти</button><button type="button" data-ted-docs>'+TED_DOC+'Документи</button></div><div class="nda-case-pop" hidden></div><div class="ted-case-row">'+cases+'</div>' : '<div class="nda-case">'+cases+'<div class="nda-case-pop" hidden></div></div>';
      return actions + '<div class="nda-files"></div><div class="nda-c"><button type="button" class="att" aria-label="Прикачи снимка, PDF или аудио">+</button><textarea rows="1" placeholder="Попитайте DeepShark..." aria-label="Съобщение до DeepShark"></textarea><button type="button" class="mic" aria-label="Гласово съобщение">' + I.mic + '</button><button type="button" class="dotcall" aria-label="Гласов разговор с DeepShark">' + I.wave + '</button><button type="button" class="snd" aria-label="Изпрати" hidden>↑</button></div>';
    },
    bind: function (api, el) {
      var ta = el.querySelector("textarea"), files = [], fl = el.querySelector(".nda-files"), busy = false, me = this;
      if (!staffCtx) el.querySelector(".nda-case").hidden = true;
      renderCaseBar(); el.querySelector(".nda-case-btn").onclick = function (e) { e.stopPropagation(); openCases(api); };
      var rb = el.querySelector(".nda-case-btn.role"); rb.hidden = !staffCtx; renderRoleBtn(); rb.onclick = function (e) { e.stopPropagation(); openSkills(api); };
      if (me.placeholder) ta.placeholder = me.placeholder;
      var lastTry = null;
      levelButton(el.querySelector(".nda-c"), !isN8n());
      var callBtn = el.querySelector(".dotcall"); if (callBtn) { callBtn.hidden = isN8n(); callBtn.onclick = function () { if (!isN8n()) openDotCall(); }; }
      var taSync = function () { var has = !!(ta.value.trim() || files.length); var snd = el.querySelector(".snd"), orb = el.querySelector(".dotcall"); if (snd) snd.hidden = !has; if (orb) orb.hidden = has || isN8n(); };
      ta.addEventListener("input", taSync); taSync();
      // Временен избор в отворения общ чат. Не сменя профила и не изпраща черновата.
      if (el === foot && staffCtx && inCrmPath() && !window.NDAshNoWidget && (me === n8nSkill || me === chatSkill)) {
        var route = document.createElement("div"), state = document.createElement("span"), local = document.createElement("button");
        route.className = "nda-chat-route";
        route.style.cssText = "display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:4px 10px;box-sizing:border-box;max-width:100%;padding:0 6px 5px;font-size:13px;font-weight:600;line-height:1.35";
        state.setAttribute("role","status");
        state.style.cssText = "min-width:0;max-width:100%;overflow-wrap:anywhere;white-space:normal";
        local.type = "button";
        local.style.cssText = "box-sizing:border-box;min-width:0;max-width:100%;min-height:44px;padding:4px 10px;border:1px solid currentColor;border-radius:20px;background:none;color:inherit;font:inherit;white-space:normal;overflow-wrap:anywhere;cursor:pointer";
        local.title = "Временно за отвореното поле. Няма да изпрати съобщение или да запише настройка.";
        route.append(state,local); el.insertBefore(route,fl);
        route.repaint = function () {
          var via = me === n8nSkill, own = ONYX_NAME + " · " + levelName();
          state.textContent = via ? "Избран " + skillLabel(me) : "Избран " + own;
          local.textContent = "Към локален " + own;
          local.disabled = local.hidden = !via;
        };
        route.repaint();
        local.onclick = function () {
          if (!ta.isConnected || win.hidden || el.hidden || el !== foot || !staffCtx || !inCrmPath() ||
              me !== n8nSkill || skill !== me || window.NDAshNoWidget) return;
          if (busy || deskBusy || stream || ta.readOnly || ta._tedMenuPending || (rec && rec.state === "recording")) {
            state.textContent = skillLabel(me) + " · Изчакайте текущата операция."; return;
          }
          if (files.length > 8 || files.some(function(f) {
            return !/^(?:image\/(?:jpeg|png|webp)|application\/pdf|audio\/[^;]+|video\/(?:mp4|webm|quicktime)|text\/(?:plain|markdown|csv)|application\/csv|application\/vnd\.openxmlformats-officedocument\.(?:wordprocessingml\.document|spreadsheetml\.sheet|presentationml\.presentation))(?:;|$)/i.test(f.type || "") &&
              !(typeof isDocx === "function" && isDocx(f)) && !(typeof isChatDoc === "function" && isChatDoc(f));
          })) { state.textContent = skillLabel(me) + " · Проверете приложенията за Onyx. Черновата е запазена."; return; }
          skill = me = chatSkill; lastTry = null;
          win.querySelector(".nda-skill span").textContent = skillLabel(skill);
          levelButton(el.querySelector(".nda-c"), true); route.repaint(); taSync();
          if (desk) desk.changed();
          ta.focus({preventScroll:true});
        };
      }
      function showFiles() {
        fl.textContent = '';
        files.forEach(function(f,index){
          var item=document.createElement('div');
          var isImg=/^image\//.test(f.type||f.mime||"");
          item.className='ted-file'+(isImg?' ted-file-image':' ted-file-doc');
          if(isImg){
            var image=document.createElement('img');
            image.alt=f.name||'Прикачена снимка';
            image.width=64; image.height=64;
            if(!f._previewUrl){ try{ f._previewUrl=URL.createObjectURL(f); }catch(e){ f._previewUrl=''; } }
            if(f._previewUrl) image.src=f._previewUrl;
            item.appendChild(image);
          }
          var name=document.createElement('span');
          name.className='ted-file-name';
          name.textContent=f.name||'Файл';
          item.appendChild(name);
          var remove=document.createElement('button');
          remove.type='button';
          remove.className='ted-file-x';
          remove.textContent='×';
          remove.setAttribute('aria-label','Премахни '+(f.name||'файла'));
          remove.onclick=function(){
            if(f._previewUrl){ try{ URL.revokeObjectURL(f._previewUrl); }catch(e){} f._previewUrl=''; }
            files.splice(index,1);
            showFiles();
          };
          item.appendChild(remove);
          fl.appendChild(item);
        });
        taSync();
      }
      function stageProperty(text,attached){if(files.length+attached.length>(isN8n()?N8N_MAX_FILES:staffCtx?CHAT_MAX_FILES:3))return false;ta.value=(ta.value?ta.value+'\n\n':'')+text;files=files.concat(attached);showFiles();ta.dispatchEvent(new Event('input'));ta.focus();return true;}
      var prop=el.querySelector('[data-ted-property]'),docs=el.querySelector('[data-ted-docs]');
      if(prop)prop.onclick=function(){tedProperties(stageProperty,pickChat);};if(docs)docs.onclick=tedDocuments;
      function finishWait(w, html) { w.classList.remove("wait"); busy = false; w.innerHTML = html; followChat(); }
      /* отговор, който вече е променил нещо в CRM – не се предлага повторение с един бутон */
      function changedData(a) { return !!(a && a.some(function (x) { return !/search|list|get|calc|rates|summary|match|✗|^(?:интернет|страница|отворен)/.test(x); })); }
      /* няколко съвпадения (напр. трима клиенти „Иван“) → бутони; натиснатият праща задачата за точно този */
      function choicesUi(box, ch) {
        if (!ch || !ch.options || ch.options.length < 2) return;
        var d = document.createElement("div"); d.className = "nda-ch";
        ch.options.forEach(function (o) {
          var b = document.createElement("button"); b.type = "button"; b.textContent = o.label;
          b.onclick = function () { if (busy) return; [].forEach.call(d.querySelectorAll("button"), function (x) { x.disabled = true; }); b.classList.add("on"); ta.value = o.message; go(); };
          d.appendChild(b);
        });
        box.appendChild(d);
      }
      function resumeChat() {
        if (busy || deskBusy || curCase || !ta.isConnected || me !== chatSkill || isN8n() || ta.value || files.length) return;
        var pending = pendingTurn(fileScope());
        if (pending) go(null,null,pending);
      }
      ta._resumeChat = resumeChat;
      setTimeout(resumeChat,0);
      function go(voice, checked, resume) {
        /* докато тече запис: „Изпрати“/Enter спира записа и праща гласа – никога текста „● Записвам…“ */
        if (!voice && rec && rec.state === "recording") { mic.onclick(); return; }
        var text = resume ? resume.text : ta.value.trim(); if (!resume && !voice && /^●\s*Записвам/.test(text)) { ta.value = ""; return; }
        if ((!text && !files.length && !voice) || busy) return;
        if (!curCase && crmThreads() && (!desk || !desk.sharedReady || !desk.sharedReady())) {
          if (!desk || !desk.sharedReady) api.add("a", "Изчакайте да се зареди историята на разговорите.");
          return;
        }
        var composer = ta.closest(".nda-foot");
        if (!resume && !voice && !files.length && me.id==="chat" && composer && composer._sendMention && composer._sendMention(ta,text)) return;
        var outgoing = text;
        if (!resume && !voice && inCrmPath() && !window.NDAshNoWidget && (me.id === "chat" || me.id === "n8n")) {
          if (!checked && !/^\/graphic-card(?:\s|$)/i.test(text) && /^(?:[/@]|command-(?:menu|cheat)\b)/i.test(text)) {
            if (ta._tedMenuPending) return;
            ta._tedMenuPending = true;
            const here = () => ta.isConnected && !win.hidden && skill === me;
            const draft = (value) => {
              ta.value = value;
              ta.dispatchEvent(new Event("input", { bubbles: true }));
              ta.focus({preventScroll:true});
            };
            let catalogEntry = false;
            import("/mobile/ted-command-menu.mjs?v=1").then(async (catalog) => {
              if (!here() || ta.value.trim() !== text) return;
              const page = catalog.route(text);
              if (page) {
                catalogEntry = true;
                const opened = await catalog.openCatalog(page, {
                  focusTarget:ta, onDraft:draft,
                  isCurrent:() => here() && ta.getClientRects().length > 0
                });
                if (opened && ta.value.trim() === text) { ta.value = ""; ta.style.height = ""; }
              } else {
                go(voice, {source:text, invocation:catalog.invocation(text)});
              }
            }).catch(() => {
              if (!here() || ta.value.trim() !== text) return;
              if (catalogEntry || /^\/?command-(?:menu|cheat)(?:-|$)/i.test(text)) api.add("a","Менюто с команди не се зареди. Заявката не е изпратена.");
              else go(voice, {source:text});
            }).finally(() => { ta._tedMenuPending = false; });
            return;
          }
          if (checked && checked.source === text && checked.invocation) {
            outgoing = checked.invocation.text;
            if (/ --изпълни$/i.test(text)) {
              text = outgoing;
              ta.value = outgoing;
            }
          }
        }
        if (!resume && desk && !voice && (text.startsWith("/") || staffCtx && me.id==="chat") && desk.usePrivateCommand(text,files.length>0)) return;
        if (!resume && !voice && staffCtx && !files.length && tedShortcut(text)) { ta.value = ""; ta.style.height = ""; return; }
        if (!resume && !voice && me.id === "chat" && !files.length && tedPhotoFollowup(text)) { ta.value = ""; ta.style.height = ""; return; }
        lastTry = resume ? null : voice ? { voice: voice, files: [], text: "" } : { voice: null, files: files.slice(), text: text };
        busy = true; deskBusy = true; if(desk)desk.changed(); ta.value = ""; ta.style.height = ""; var fs = files; files = []; showFiles();
        var ub = api.add("u", voice ? "🎤 Гласово съобщение (" + voice.dur + ")" : ((text ? fmt(text) : "") + sentMediaHtml(fs) || fmt("Прикачени файлове")));
        var gen = voice ? "" : genKindOf(text, fs);
        var w = api.add("a", voice ? "Слушам" : (genWaitHtml(gen) || "Мисля…"), "wait"); if (!isN8n() && !gen) waitNote(w);
        var anyF = isN8n();
        var ctrl = new AbortController(), settled = false, runTaskId = null;
        window.__tedRunTask = function () { return runTaskId; };
        var LATE = "Отговорът се забави твърде дълго и спря. Проверете в CRM дали действието не е вече изпълнено, преди да опитате отново.";
        function releaseRequest(){deskBusy=false;cancelDesk=null;if(desk)desk.changed();}
        cancelDesk=function(){if(settled)return;if(runTaskId)runtimeControl(runTaskId,"stop").catch(function(){});ctrl.abort();fail("Заявката е прекъсната.");};
        var killer = setTimeout(function () { ctrl.abort(); fail(LATE); }, isN8n() ? 299000 : 1800000);
        function fail(msg, transcript, j) {
          if (settled) return; settled = true; clearTimeout(killer); releaseRequest();
          if (transcript) ub.innerHTML = "🎤 „" + esc(transcript) + "“";
          var code = String((j && j.code) || ""), done = (j && Array.isArray(j.actions) && j.actions) || [], wrote = changedData(done) || (/^onyx_/.test(code) && /Проверете в CRM/.test(msg)), q = lastTry;
          var again = q && !wrote && !/^onyx_(?:not_configured|auth|too_long)$/.test(code), other = !wordBatch && /^onyx_/.test(code) && inCrmPath();
          finishWait(w, esc((transcript ? "Чух: „" + transcript + "“. " : "") + (msg || "Грешка")) + actsHtml(done) +
            (again || other ? '<div class="nda-rt">' + (other ? '<button type="button" data-n8n>Избери агент n8n</button>' : "") + (again ? '<button type="button" data-retry>Опитай отново</button>' : "") + "</div>" : ""));
          var b = w.querySelector("[data-retry]"); if (b) b.onclick = function () { if (!lastTry || busy || (wordBatch && (lastTry !== q || skill !== me))) return; if (wordBatch && lastTry.voice) files = lastTry.files.slice(); if (lastTry.voice) go(lastTry.voice); else { ta.value = lastTry.text; files = lastTry.files.slice(); showFiles(); go(); } };
          b = w.querySelector("[data-n8n]"); if (b) b.onclick = function (e) { e.stopPropagation(); if (busy) return; chooseN8n(q && { text: transcript || q.text, files: q.files }); };
          /* натискането не бива да отнема фокуса от полето: то се свива, списъкът се размества и кликът не стига до бутона */
          b = w.querySelector(".nda-rt"); if (b) b.onmousedown = function (e) { e.preventDefault(); };
          if (wrote) try { window.dispatchEvent(new CustomEvent("nd-data-changed")); } catch (e) {}
        }
        var wordBatch = !anyF && me === chatSkill && staffCtx && inCrmPath() && fs.length && fs.every(isDocx);
        if (wordBatch && voice) lastTry.files = fs.slice();
        if (wordBatch && voice)
          return fail("Заявката не е изпратена. Изпратете DOCX отделно от другите файлове, с текстова заявка.");
        if (wordBatch && (fs.length > 3 || fs.some(function(f){ return isDocx(f) && f.size > DOCX_BATCH * .75; })))
          return fail("Заявката не е изпратена. Прикачете до три файла и намалете размера на DOCX.");
        Promise.all(fs.map(function (f) { return fileData(f, anyF, staffCtx && /превед|превежд|превод/i.test(text || "") ? 2600 : 0, wordBatch && isDocx(f)); /* снимка за превод – дребният текст да се чете */ })).then(function (fd) {
          if (wordBatch) {
            if (settled || ctrl.signal.aborted) return;
            if (fd.some(function(part){ return !part || !part.data; }))
              return fail("Заявката не е изпратена. Проверете DOCX и другите приложения, после опитайте отново.");
            if (fd.reduce(function(n,part){ return n + part.data.length; }, voice ? voice.data.length : 0) > DOCX_BATCH)
              return fail("Заявката не е изпратена. Намалете общия размер на приложенията до 1,8 МБ след кодиране.");
          }
          var previewFiles=[];
          var previewPromise=Promise.all(fs.filter(function(f){return /^image\//.test(f.type);}).map(function(f){return new Promise(function(resolve){var img=new Image(),url=URL.createObjectURL(f);img.onload=function(){var k=Math.min(1,480/Math.max(img.width,img.height)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.width*k));c.height=Math.max(1,Math.round(img.height*k));c.getContext('2d').drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(url);resolve({name:f.name,mime:f.type,size:f.size,preview:c.toDataURL('image/jpeg',.65)});};img.onerror=function(){URL.revokeObjectURL(url);resolve({name:f.name,mime:f.type,size:f.size});};img.src=url;});})).then(function(items){previewFiles=items.filter(Boolean).concat(fs.filter(function(f){return !/^image\//.test(f.type);}).map(function(f){return {name:f.name,mime:f.type,size:f.size};}));});
          var cur = { role: "user", text: voice ? "(гласово съобщение)" : (outgoing || "Анализирай прикачените файлове."), files: fd.filter(Boolean).concat(voice ? [{ mime: voice.mime, data: voice.data }] : []) };
          /* в казус историята идва от паметта на сървъра – пращаме само текущото съобщение */
          var send = (curCase ? [] : hist.slice(-14).map(function (m) { return { role: m.role, text: m.text }; })).concat([cur]);
          return previewPromise.then(function(){if (settled || ctrl.signal.aborted || skill !== me) return fail("Изпращането е спряно. Отворете отново чата с Onyx."); return ask(send, { resume:resume, question:text || cur.text, scope:me === chatSkill && !curCase && crmThreads() ? fileScope() : null, mode: curMode || me.mode || "", case_id: curCase ? curCase.id : "", signal: ctrl.signal, onWait: function (status) { if (!settled && w.classList.contains("wait") && !voice && !w.querySelector(".nda-gen")) w.textContent = status === "reconnecting" ? "Възстановявам връзката с Onyx…" : waitLabel(status); }, onTask: function (id) { runTaskId = id; }, onEvent: function (ev, payload, acc) {
            if (settled) return;
            if (ev === "token" && acc) { w.classList.remove("wait"); w.textContent = acc; followChat(); }
            if (ev === "approval" && payload && payload.approval) {
              var card = document.createElement("div"); card.className = "nda-ap"; card.setAttribute("data-approval", payload.approval.id);
              card.innerHTML = "<b>Чака одобрение</b> · състояние: " + esc(payload.approval.state || "pending") + " · 20 мин";
              var okb = document.createElement("button"); okb.type = "button"; okb.textContent = "Разреши";
              var nob = document.createElement("button"); nob.type = "button"; nob.textContent = "Откажи";
              okb.onclick = function () { decideApproval(payload.approval.id, "allow"); runtimeControl(runTaskId, "approve", { approvalId: payload.approval.id }); };
              nob.onclick = function () { decideApproval(payload.approval.id, "deny"); runtimeControl(runTaskId, "reject", { approvalId: payload.approval.id }); };
              card.appendChild(okb); card.appendChild(nob); w.appendChild(card);
            }
            if (ev === "interrupted") { w.classList.remove("wait"); }
          } });}).then(function (j) {
            if (settled) return;
            clearTimeout(killer);
            if (!j || !j.ok) { fail((j && j.error) || "Грешка", j && j.transcript, j); return; }
            if (prefs.oldModel && !j.privateControl) { if (!isN8n()) j.fallback = OLD_MODEL_NOTE + (j.fallback ? " " + j.fallback : ""); delete prefs.oldModel; savePrefs(); } /* старият избор – бележката е веднъж */
            settled = true; releaseRequest();
            w.classList.remove("wait"); busy = false;
            if (j.privateControl) {
              if (voice && j.transcript) ub.textContent = "🎤 „" + j.transcript + "“";
              if (j.learning === "blocked") ub.textContent = "Скрита инструкция";
              w.textContent = j.text;
              lastTry = null; followChat(); return;
            }
            var rl = !curMode && j.mode && MODE_BY[j.mode] ? MODE_BY[j.mode][4] + " " + MODE_BY[j.mode][1].split(" – ")[0] : "";
            w.innerHTML = fmt(j.text) + replyMediaHtml(j, j.text) + renderUiBlocks(uniqueUiBlocks(j.text, j.ui_blocks)) + (prefs.showActions ? actsHtml(j.actions, rl) : "") + (j.fallback ? '<div class="nda-fb">' + esc(j.fallback) + "</div>" : ""); hydrateRich(w); speaker(w, /само (?:pdf|пдф)/i.test(cur.text) ? false : /превод|превед|преве[жд]|translation/i.test(cur.text) ? "translation" : true); choicesUi(w, j.choices); followChat();
            if (wordBatch && /(?:pdf|пдф)/i.test(cur.text) &&
                !Array.from(w.querySelectorAll('a.nda-file-get[download]')).some(function(a){ return docExt(a.getAttribute("href")) === "pdf"; })) {
              var missing = document.createElement("div");
              missing.className = "nda-fb"; missing.setAttribute("role","status");
              missing.textContent = "В този отговор няма PDF за изтегляне.";
              w.prepend(missing);
            }
            if (j.learningUnavailable || Array.isArray(j.matched) && j.matched.length) {
              var applied = document.createElement("details"), count = document.createElement("summary");
              applied.className = "nda-fb";
              count.textContent = j.learningUnavailable ? "Личните инструкции не се заредиха" : "Подадени лични инструкции · " + j.matched.length;
              applied.appendChild(count);
              (j.matched || []).forEach(function (item) { var row=document.createElement("div"); row.textContent=item.title; applied.appendChild(row); });
              w.appendChild(applied);
            }
            if (voice && j.transcript) { ub.innerHTML = "🎤 „" + esc(j.transcript) + "“"; cur.text = j.transcript; }
            if ((!voice || j.transcript) && !curCase) { hist.push({ role: "user", text: voice ? cur.text : text || cur.text, files: previewFiles }, { role: "assistant", text: j.text, ui_blocks: j.ui_blocks }); save(); }
            if ((voice && prefs.autoSpeak !== "never") || prefs.autoSpeak === "always") { var sb = w.querySelector(".nda-say"); if (sb) sb.click(); } /* гласов въпрос → гласов отговор (според настройката) */
            if (changedData(j.actions)) try { window.dispatchEvent(new CustomEvent("nd-data-changed")); } catch (e) {}
            if (j.video && window.NDVideo) try { window.NDVideo.fromChat(j.video, fs); } catch (e) {} /* „направи видео на обява #…“ → умението „AI Видео на имот“ */
            if (j.jobs && j.jobs.length) {
              var origin = crmThreads() ? {scope:fileScope(),message:!curCase&&(!voice||j.transcript)?hist[hist.length-1]:null} : null;
              var jq = j.jobs.slice(), nextJob = function () { var jb = jq.shift(); if (jb) trJob(w, jb, nextJob, origin); };
              nextJob(); nextJob();
            }
            if (j.email) { emailCard(w, j.email, function () { ta.value = "Да"; go(); }, function () { ta.value = "Промени имейла: "; ta.focus(); }); list.scrollTop = list.scrollHeight; }
            if (j.ui && j.ui.panel && !j.video) openUi(j.ui.panel); /* вградените умения се отварят тук, в чата */
            try {
              var challenge = j.site_login_required || (Array.isArray(j.events) && j.events.filter(function (ev) { return ev && (ev.type === "site_login_required" || ev.challenge_id); })[0]);
              if (challenge) window.dispatchEvent(new CustomEvent("deepshark-site-login", { detail: challenge }));
            } catch (eLogin) {}
          });
        }).catch(function (e) { fail(e && e.name === "AbortError" ? LATE : ((e && e.message) || "Грешка")); });
      }
      el.querySelector(".snd").onclick = function () {
        if(busy && cancelDesk){cancelDesk();return;}
        if (busy && window.__tedRunTask && window.__tedRunTask()) {
          runtimeControl(window.__tedRunTask(), "stop");
          return;
        }
        if (busy && ta.value.trim() && window.__tedRunTask && window.__tedRunTask()) {
          runtimeControl(window.__tedRunTask(), "steer", { instruction: ta.value.trim() }); ta.value = "";
          return;
        }
        if (prefs.autoSpeak === "always") unlockAudio(); go();
      };
      var approvalOwner = window.ND && window.ND.user && window.ND.user.id;
      loadApprovals().then(function (rows) {
        var seen = new Set();
        (Array.isArray(rows) ? rows : []).forEach(function (ap) {
          if (!ap || ap.state !== "pending") return;
          var id = ap.id;
          if (!(typeof id === "string" ? id.trim() : Number.isSafeInteger(id)) || seen.has(id)) return;
          seen.add(id);
          var box = api.add("a", esc(ap.action && (ap.action.title || ap.action.kind) || id));
          var status = document.createElement("span"); status.setAttribute("role", "status");
          status.textContent = " · Чака одобрение"; box.appendChild(status);
          var okb = document.createElement("button"); okb.type = "button"; okb.textContent = "Разреши";
          var nob = document.createElement("button"); nob.type = "button"; nob.textContent = "Откажи";
          okb.onclick = function () { decideApproval(ap.id, "allow"); box.remove(); };
          nob.onclick = function () {
            if (nob.disabled || !box.isConnected) return;
            okb.disabled = nob.disabled = true;
            okb.onclick = null;
            status.textContent = " · Очаква се отговор за отказа.";
            var scope = { ownerId: approvalOwner, tenantId: ap.tenant_id, taskId: ap.task_id == null ? null : ap.task_id };
            function unknown() { status.textContent = " · Отказът не е потвърден. Проверете статуса в CRM."; }
            var timer = setTimeout(unknown, 15000);
            function done(j) {
              clearTimeout(timer);
              var row = j && j.approval;
              if (!j || j.ok !== true || j.persisted !== true || j.unavailable || !row || row.state !== "aborted" ||
                  row.id !== id || row.tenant_id !== scope.tenantId || row.task_id !== scope.taskId || row.decided_by !== scope.ownerId ||
                  !window.ND || !window.ND.user || window.ND.user.id !== scope.ownerId) return unknown();
              status.textContent = " · Отказът е записан.";
            }
            try { decideApproval(id, "deny", scope).then(done, function () { done(); }); } catch (_) { done(); }
          };
          box.appendChild(okb); box.appendChild(nob);
        });
      });
      /* ---- voice message: tap the microphone, speak, tap again to send ---- */
      var mic = el.querySelector(".mic"), rec = null, chunks = [], t0 = 0, tick = null, stream = null;
      function mm() {
        var apple = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
        var safari = /Safari/i.test(navigator.userAgent) && !/Chrome|CriOS|FxiOS|Edg|OPR/i.test(navigator.userAgent);
        var c = (apple || safari) ? ["audio/mp4", "audio/aac", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"] : ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/aac", "audio/ogg;codecs=opus"];
        for (var i = 0; i < c.length; i++) if (window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(c[i])) return c[i];
        return "";
      }
      function dur() { var s = Math.round((Date.now() - t0) / 1000); return Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2); }
      function endRec() { clearInterval(tick); mic.classList.remove("rec"); mic.innerHTML = I.mic; ta.classList.remove("rec"); ta.readOnly = false; ta.value = ""; if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
      mic.onclick = function () {
        if (busy) return;
        if (rec && rec.state === "recording") { if (prefs.autoSpeak !== "never") unlockAudio(); try { rec.requestData(); } catch (e) {} rec.stop(); return; }
        if (!navigator.mediaDevices || !window.MediaRecorder) { api.add("a", "Този браузър не поддържа запис на глас. Отворете сайта в Safari или Chrome."); return; }
        navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then(function (st) {
          stream = st; chunks = []; var type = mm();
          try { rec = type ? new MediaRecorder(st, { mimeType: type }) : new MediaRecorder(st); }
          catch (e) { rec = new MediaRecorder(st); type = ""; }
          rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
          rec.onerror = function () { endRec(); api.add("a", "Записът спря поради грешка в браузъра. Натиснете микрофона и опитайте отново."); };
          rec.onstop = function () {
            var d = dur(), mime = (rec.mimeType || type || "audio/mp4").split(";")[0];
            setTimeout(function () {
              endRec();
              if (Date.now() - t0 < 700 || !chunks.length) { api.add("a", "Записът е твърде кратък или празен. Натиснете микрофона и говорете поне една секунда."); return; }
              var blob = new Blob(chunks, { type: mime }), r = new FileReader();
              r.onerror = function () { api.add("a", "Записът не се прочете. Натиснете микрофона и опитайте отново."); };
              r.onload = function () { go({ mime: mime, data: String(r.result).split(",")[1], dur: d }); };
              r.readAsDataURL(blob);
            }, 80);
          };
          try { rec.start(250); } catch (e) { rec.start(); }
          t0 = Date.now(); stopAll();
          mic.classList.add("rec"); mic.innerHTML = I.stop; ta.classList.add("rec"); ta.readOnly = true; ta.value = "● Записвам 0:00";
          tick = setInterval(function () { ta.value = "● Записвам " + dur(); if (Date.now() - t0 > 120000) rec.stop(); }, 500);
        }).catch(function (e) { endRec(); api.add("a", microphoneError(e)); });
      };
      ta.onkeydown = function (e) { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && prefs.enterSend) { e.preventDefault(); go(); } };
      ta.oninput = function () { ta.style.height = "auto"; ta.style.height = Math.min(120, ta.scrollHeight) + "px"; followChat(); };
      function pickChat(mode) {
        var n8 = isN8n(); /* агентът в n8n: до 6 файла, и Word/Excel/аудио */
        var i = document.createElement("input"); i.type = "file"; i.multiple = true; i.accept = mode === "gallery" ? "image/*" : n8 ? "image/*,application/pdf,audio/*,video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.doc,.docx,.xls,.xlsx,.csv,.txt,.odt,.ods,.rtf" : "image/*,application/pdf,audio/*,video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.wav,.mp3,.m4a,.ogg,.webm"; i.style.cssText = "position:fixed;left:-999px;opacity:0"; document.body.appendChild(i);
        if (!n8 && me === chatSkill && staffCtx && (inCrmPath() || chatChannel() === "ted-web") && mode !== "gallery" && mode !== "camera") i.accept += ",.docx,.xlsx,.pptx,.txt,.md,.csv,text/plain,text/markdown,text/csv," + DOCX_MIME + "," + XLSX_MIME + "," + PPTX_MIME;
        if(mode==="camera"){i.multiple=false;i.accept="image/*";i.setAttribute("capture","environment");}
        i.onchange = function () { files = files.concat([].slice.call(i.files || [])).slice(0, n8 ? N8N_MAX_FILES : staffCtx ? CHAT_MAX_FILES : 3); i.remove(); showFiles(); }; i.click();
      }
      el._pick=pickChat;
      el._attach=stageProperty;
      el.querySelector(".att").onclick = function (e) {
        if(desk){e.stopPropagation();desk.open("attach");return;}
        var up = embedded.filter(function (x) { return x.id === "upload"; })[0];
        if (!inCrmPath() && (!staffCtx || !up || !up.pick)) return pickChat();
        e.stopPropagation();
        var pop = el.querySelector(".nda-case-pop"); if (!pop) return pickChat();
        if (!pop.hidden && pop._kind === "att") { pop.hidden = true; return; }
        pop._kind = "att"; pop.hidden = false;
        pop.innerHTML = '<div class="nda-case-h">Прикачи</div>' +
          '<button type="button" class="nda-case-i" data-at="gallery">🖼 Галерия<small>снимки с видима миниатюра в чата</small></button><button type="button" class="nda-case-i" data-at="chat">📎 Файлове<small>PDF, документи и други файлове</small></button>' +
          '<div class="nda-case-g">АИ Качване на имот → „Нов имот“</div>' +
          '<button type="button" class="nda-case-i" data-at="folder">📁 Папка на имота<small>снимки, видеа и опис – цената от името на папката</small></button>' +
          '<button type="button" class="nda-case-i" data-at="files">🖼️ Снимки и опис<small>или .zip на папката (iPhone)</small></button>' +
          '<button type="button" class="nda-case-i" data-at="camera">📸 Снимай имота</button>';
        pop.onclick = function (ev) { var t = ev.target.closest("[data-at]"); if (!t) return; pop.hidden = true; var k = t.getAttribute("data-at"); if (k === "chat" || k === "gallery") pickChat(k === "gallery" ? "gallery" : "files"); else if (up && up.pick) up.pick(api, k); else pickChat(); };
      };
    }
  };
  skills.push(chatSkill);
  /* „n8n Agent“: самият агент от n8n (същият разговорен прозорец; отговаря агентът в n8n). Иначе името остава „Тед“. */
  var n8nSkill = Object.create(chatSkill);
  n8nSkill.id = "n8n"; n8nSkill.name = "Чат с n8n Agent"; n8nSkill.sub = "Самият агент от n8n – реалните данни в CRM"; n8nSkill.placeholder = "Попитайте DeepShark..."; n8nSkill.crmOnly = true; /* само в CRM (за служители), не и в публичния сайт */
  n8nSkill.intro0 = function (api) {
    if (hist.length) hist.forEach(function (m) { api.add(m.role === "user" ? "u" : "a", paintMsg(m)); });
    else api.add("a", "Здравейте! Аз съм <b>DeepShark.</b>\nВашият асистент в Имоти Надежда.\nПомагам с клиенти, имоти, огледи, документи и преводи.\nИзпратете текст, снимка, PDF или гласово съобщение.");
  };
  skills.push(n8nSkill);
  /* експертните роли са вградени в „Чат с Тед“ (бутон „Роля“ до казуса); без избор Тед разпознава ролята от въпроса (api/_ted-modes.js) */
  var MODES = [
    ["lawyer", "Юрист – правен помощник", "Казуси, договори, рискове, документи", "⚖️ <b>Юрист</b>. Опишете казуса (факти, хора, имот, документи, срокове) – ще дам правна квалификация, рисковете, вариантите и готови проекти на документи. Работя по българското право и помня казуса, ако го отворите от 📁.", "⚖️"],
    ["secretary", "Секретар – договори и кризи", "Документи, писма, графици, трудни ситуации", "🗂️ <b>Секретар</b>. Кажете какво трябва: договор, писмо, протокол, среща – или опишете лошата ситуация и ще дам какво да кажете сега, какво да не казвате и следващите 3 стъпки, с готов текст за изпращане.", "🗂️"],
    ["senior", "Старши брокер (25+ г.)", "Оценки, сделки, банки, нотариус, ДДС, данъци", "🏛️ <b>Старши брокер</b> с 25+ години практика. Питайте за оценка на имот, стратегия за продажба, сделката стъпка по стъпка, нотариус и такси, ипотека, фактури и ДДС, данъци – ще получите конкретни числа и „какво бих направил аз“.", "🏛️"],
    ["analyst", "Анализатор", "Пазар, доходност, отчети на агенцията", "📊 <b>Анализатор</b>. Пазарен анализ по квартал, сравнение на имоти, доходност и сценарии, отчети от CRM (фуния, конверсии, комисионни) – с таблици, извод най-отгоре и източници. Мога да ги направя и в PDF.", "📊"],
    ["sales", "Търговец – умни предложения", "Подбор, аргументи, възражения, следваща стъпка", "🤝 <b>Търговец</b>. Кажете за кого става дума (клиент от CRM) и какво търси – ще подбера имотите, ще обясня защо пасват на него, ще подготвя съобщение и ще предложа оглед с дата и час.", "🤝"],
    ["opener", "Започни разговор", "Първи контакт и поддържане на връзка", "👋 <b>Започни разговор</b>. Кажете с кого и защо (име от CRM, собственик, стар клиент) – ще подготвя 3 варианта за първо съобщение, сценарий за обаждане и какво да кажете при „не сега“.", "👋"],
    ["inquiry", "Отговори на запитване", "Готов отговор на клиентско запитване", "📨 <b>Отговор на запитване</b>. Поставете текста на запитването (или кажете за кой клиент/имот е) – ще проверя данните в CRM и ще дам готов отговор с факти, 1–2 подходящи предложения и покана за оглед.", "📨"]
  ];
  var MODE_BY = {}; MODES.forEach(function (m) { MODE_BY[m[0]] = m; });
  staffCtx = /^\/mobile\/crm(?:\/|$)/.test(location.pathname) || (function () { try { return !!localStorage.getItem(SB_KEY_STORE); } catch (e) { return false; } })();
  var MODE_KEY = "nd-ted-mode", curMode = ""; try { curMode = sessionStorage.getItem(MODE_KEY) || ""; if (!MODE_BY[curMode]) curMode = ""; } catch (e) {}
  function setMode(id) { curMode = MODE_BY[id] ? id : ""; try { if (curMode) sessionStorage.setItem(MODE_KEY, curMode); else sessionStorage.removeItem(MODE_KEY); } catch (e) {} renderRoleBtn(); }
  function renderRoleBtn() { var b = foot && foot.querySelector(".nda-case-btn.role"); if (!b) return; var m = MODE_BY[curMode]; b.innerHTML = (m ? m[4] + " <b>" + esc(m[1].split(" – ")[0]) + "</b>" : (inCrmPath() ? '<svg viewBox="0 0 24 24" fill="currentColor"><path d="m12 1 2.8 7.8L23 12l-8.2 3.2L12 23l-2.8-7.8L1 12l8.2-3.2Z"/></svg>Умения и роли' : "✨ Умения и роли")) + " ▾"; b.classList.toggle("on", !!m); }
  /* вградени умения (АИ Качване на имот, Събиране на имоти и клиенти): регистрират се с addSkill({embed:true}) и се отварят вътре в чата */
  var embedded = [];
  function openPanel(s) {
    if (!s) return;
    if (skill !== chatSkill && skill !== n8nSkill) setSkill(homeSkill()); /* в n8n чата панелите се отварят на място */
    if (s.open) try { s.open(api); } catch (e) {}
    s.intro(api);
    if (s.footer) { var f = document.createElement("div"); f.className = "nda-emb"; f.innerHTML = s.footer(); list.appendChild(f); if (s.bind) s.bind(api, f); }
    list.scrollTop = list.scrollHeight;
  }
  function openUi(name) {
    if (name === "mail") return mailPanel();
    if (name === "video") { if (window.NDAsh && NDAsh.use) NDAsh.use("video"); return; }
    openPanel(embedded.filter(function (x) { return x.id === name; })[0]);
  }
  function openTedTool(mode,url,goal) {
    if (!staffCtx) return;
    return import("/mobile/ted-habits.js?v=27chatgpt20").then(function(m){
      return m.openHabits({token:token,mode:mode,url:url||"",goal:goal||"",desk:()=>desk});
    }).catch(function(){window.alert("Панелът не се зареди. Обнови страницата и опитай отново.");});
  }
  function tedShortcut(text) {
    var t=text.trim().replace(/^(?:тед|ted)[,\s]+/iu,"").replace(/^моля[,\s]+/iu,"");
    var site=t.match(/https:\/\/[^\s„“"<>]+/i), url=site?site[0].replace(/[,.!]+$/,""):"";
    if (/^(?:отвори|покажи)(?: ми)? (?:моите |лични )?правила и умения[.!]*$/iu.test(t)) { openTedTool("learn"); return true; }
    if (/^(?:(?:отвори|покажи)(?: ми)? )?(?:облачния(?:т)? компютър|браузъра(?: на тед)?|запазените входове|вход в сайт)[.!]*$/iu.test(t) ||
        url && /^(?:влез|искам да (?:се впиша|вляза)|отвори (?:входа|облачния компютър|браузъра)|вход (?:в|за)|впиши ме)(?:\s|$)/iu.test(t)) {
      if (url && /@|(?:password|token|key|secret|code|pass|session)=/i.test(url)) url="";
      openTedTool("computer",url);return true;
    }
    if (/^(?:(?:отвори|покажи)(?: ми)? )?(?:всекидневни|ежедневни)(?:те)? проверки[.!]*$/iu.test(t) ||
        /^(?:(?:искам да |започни да )?(?:следи|проверявай|проверяваш|следиш|наблюдавай)|всеки ден|ежедневно|всекидневно)/iu.test(t) &&
        /всеки ден|ежедневно|всекидневно|всяка сутрин/iu.test(t) && (url||/страница|сайт/iu.test(t))) {
      var phrase = /[„"«]([^“"»]+)[“"»]/u.exec(t);
      openTedTool("daily",url,phrase?phrase[1]:"");return true;
    }
    return false;
  }
  function openSkills(api) {
    var pop = foot.querySelector(".nda-case-pop"); if (!pop) return;
    if (!pop.hidden && pop._kind === "skills") { pop.hidden = true; return; }
    pop._kind = "skills"; pop.hidden = false;
    pop.innerHTML = (staffCtx ?
      '<div class="nda-case-h">Моят DeepShark</div>' +
      '<button type="button" class="nda-case-i" data-emb="ted-learn">Правила и умения<small>Научи DeepShark как да работи с теб</small></button>' +
      '<button type="button" class="nda-case-i" data-emb="ted-computer">Облачен компютър<small>Вход в сайт и запазени сесии</small></button>' +
      '<button type="button" class="nda-case-i" data-emb="ted-daily">Всекидневни проверки<small>Промени в сайтове и търсене на фраза</small></button>' : "") +
      (embedded.length ? '<div class="nda-case-h">Вградени умения</div>' + embedded.map(function (x) { return '<button type="button" class="nda-case-i" data-emb="' + esc(x.id) + '">' + (x.icon || "✨") + " " + esc(x.name) + "<small>" + esc(x.sub || "") + "</small></button>"; }).join("") : "") +
      '<button type="button" class="nda-case-i" data-emb="mail">✉️ Моята поща за изпращане<small>ABV, Gmail, Mail.bg… – DeepShark праща имейлите от вашата поща</small></button>' +
      '<div class="nda-case-g">Роля на DeepShark</div>' +
      '<button type="button" class="nda-case-i' + (!curMode ? " on" : "") + '" data-role="">✨ Автоматично<small>DeepShark избира сам: юрист, секретар, брокер, анализатор…</small></button>' +
      MODES.map(function (m) { return '<button type="button" class="nda-case-i' + (curMode === m[0] ? " on" : "") + '" data-role="' + m[0] + '">' + m[4] + " " + esc(m[1]) + "<small>" + esc(m[2]) + "</small></button>"; }).join("");
    pop.onclick = function (e) {
      var em = e.target.closest("[data-emb]"), ro = e.target.closest("[data-role]"); if (!em && !ro) return;
      pop.hidden = true;
      if (em) { var name=em.getAttribute("data-emb"); if (/^ted-(learn|daily|computer)$/.test(name)) openTedTool(name.slice(4)); else openUi(name); return; }
      var id = ro.getAttribute("data-role"); setMode(id);
      if (id && MODE_BY[id]) api.add("a", MODE_BY[id][3] + "\n<small>Ролята остава, докато не изберете „Автоматично“.</small>"); else api.add("a", "✨ Автоматично – избирам ролята според въпроса.");
    };
  }
  /* „Моята поща за изпращане“ направо в чата: паролата отива само към /api/email (сървър → nd_secrets), никога не се връща в браузъра */
  var MAILP = [["domain", "Поща на домейна (@imotinadezhda.bg)"], ["abv", "ABV.bg"], ["gmail", "Gmail"], ["mailbg", "Mail.bg"], ["outlook", "Outlook / Hotmail"], ["yahoo", "Yahoo"], ["icloud", "iCloud"], ["custom", "Друг (ръчно)"]];
  var MAILHINT = { domain: "Препоръчано – стига до всички пощи (ABV, Gmail, Outlook, Yahoo…). Еднократно и безплатно: resend.com → регистрация → Domains → Add domain „imotinadezhda.bg“ (регион Ireland) → добавете показаните DNS записи в SuperHosting → Verify → API Keys → Create API key → поставете ключа (re_…) тук. Адрес: office@imotinadezhda.bg или ime@imotinadezhda.bg.", abv: "Внимание: ABV често отказва изпращане от сървъри. Ако „Тест“ върне отказ – изберете Gmail; писмата пак стигат до ABV адреси.", gmail: "Препоръчано. Нужна е „Парола за приложение“ (16 знака): myaccount.google.com → Сигурност → Потвърждаване в 2 стъпки (включете) → Пароли за приложения → създайте → поставете я тук.", mailbg: "Паролата на пощата в Mail.bg.", outlook: "Парола за приложение от Microsoft акаунта.", yahoo: "Парола за приложение (Account Security → App passwords).", icloud: "App-specific password от appleid.apple.com.", custom: "SMTP сървър, порт и парола от вашия доставчик." };
  function guessProv(e) { var d = String(e || "").split("@")[1] || ""; return /imotinadezhda\.bg$/i.test(d) ? "domain" : /abv\.bg$/i.test(d) ? "abv" : /gmail|googlemail/i.test(d) ? "gmail" : /(^|\.)mail\.bg$/i.test(d) ? "mailbg" : /outlook|hotmail|live\.|msn\./i.test(d) ? "outlook" : /yahoo/i.test(d) ? "yahoo" : /icloud|me\.com|mac\.com/i.test(d) ? "icloud" : ""; }
  function mailApi(body) { return token().then(function (t) { return fetch("/api/email", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + t }, body: JSON.stringify(body) }); }).then(function (r) { return r.json().catch(function () { return { ok: false, error: "HTTP " + r.status }; }); }).catch(function (e) { return { ok: false, error: "Няма връзка" }; }); }
  function mailPanel() {
    if (skill !== chatSkill && skill !== n8nSkill) setSkill(homeSkill());
    var d = document.createElement("div"); d.className = "nda-pnl";
    d.innerHTML = '<h5>✉️ Моята поща за изпращане</h5><div class="st">Проверка…</div>' +
      '<label>Имейл адрес</label><input type="email" data-k="email" placeholder="ime@abv.bg" autocomplete="email">' +
      '<label>Доставчик</label><select data-k="prov">' + MAILP.map(function (p) { return '<option value="' + p[0] + '">' + p[1] + "</option>"; }).join("") + "</select>" +
      '<label>Име на подателя</label><input type="text" data-k="name" placeholder="Име Фамилия">' +
      '<label data-k="passl">Парола (за приложения)</label><input type="password" data-k="pass" placeholder="••••••••" autocomplete="new-password">' +
      '<div data-k="custom" hidden><label>SMTP сървър</label><input type="text" data-k="host" placeholder="smtp.example.com"><label>Порт</label><input type="number" data-k="port" value="465"></div>' +
      '<label>Тестов имейл до (по избор)</label><input type="email" data-k="tto" placeholder="адрес за тестовото писмо – иначе до самата поща" autocomplete="off">' +
      '<label class="agw" data-k="agw" hidden><input type="checkbox" data-k="ag" style="width:20px;height:20px;accent-color:#7a0f22"> Обща поща на агенцията – за всички брокери без собствена поща</label>' +
      '<div class="hn" data-k="hint"></div><div class="row"><button type="button" data-m="test">Тест</button><button type="button" class="pri" data-m="save">Запази</button></div>';
    list.appendChild(d); list.scrollTop = list.scrollHeight;
    var q = function (k) { return d.querySelector('[data-k="' + k + '"]'); }, st = d.querySelector(".st");
    function refresh() { var dm = q("prov").value === "domain"; q("custom").hidden = q("prov").value !== "custom"; q("hint").textContent = MAILHINT[q("prov").value] || ""; q("passl").textContent = dm ? "API ключ от Resend" : "Парола (за приложения)"; q("pass").placeholder = dm ? "re_…" : "••••••••"; if (dm && !/@imotinadezhda\.bg$/i.test(q("email").value)) q("email").value = "office@imotinadezhda.bg"; }
    q("prov").onchange = refresh; q("email").oninput = function () { var g = guessProv(q("email").value); if (g) { q("prov").value = g; refresh(); } };
    q("prov").value = "abv"; refresh();
    try { if (window.ND && ND.broker && ND.broker.name) q("name").value = ND.broker.name; } catch (e) {}
    mailApi({ action: "get" }).then(function (r) {
      if (!r.ok) { st.innerHTML = '<span class="er">' + esc(r.error || "Грешка") + "</span>"; return; }
      if (r.admin) q("agw").hidden = false;

      if (r.settings) { st.innerHTML = "✅ Изпращате от <b>" + esc(r.settings.email) + "</b> (" + esc(r.settings.provider === "domain" ? "поща на домейна – до всички пощи" : r.settings.host || "") + "). Може да смените данните тук."; q("email").value = r.settings.email; q("prov").value = r.settings.provider || "custom"; if (r.settings.name) q("name").value = r.settings.name; if (r.settings.provider === "custom") { q("host").value = r.settings.host || ""; q("port").value = r.settings.port || 465; } refresh(); }
      else { st.innerHTML = r.agency ? "✅ Имейлите тръгват от общата поща на агенцията <b>" + esc(r.agency.email) + "</b> – отговорите идват на вашия имейл. Може да добавите и собствена поща." : "Няма настроена поща. Въведете адреса и паролата – имейлите ще тръгват <b>от вашата поща</b>."; if (r.account_email && !q("email").value) { q("email").value = r.account_email; var g = guessProv(r.account_email); if (g) { q("prov").value = g; refresh(); } } }
    });
    d.querySelector(".row").onclick = function (e) {
      var b = e.target.closest("[data-m]"); if (!b) return; var a = b.getAttribute("data-m");
      var body = { action: a === "save" ? "set" : "test", test_to: q("tto").value.trim() || undefined, scope: q("ag").checked ? "agency" : undefined, provider: q("prov").value, email: q("email").value.trim(), password: q("pass").value, name: q("name").value.trim(), host: q("host").value.trim(), port: Number(q("port").value) || 465 };
      [].forEach.call(d.querySelectorAll(".row button"), function (x) { x.disabled = true; }); st.textContent = "Свързване с пощата…";
      mailApi(body).then(function (r) {
        [].forEach.call(d.querySelectorAll(".row button"), function (x) { x.disabled = false; });
        if (!r.ok) { st.innerHTML = '<span class="er">' + esc(r.error || "Неуспешно") + "</span>"; return; }
        q("pass").value = "";
        st.innerHTML = r.warning ? "⚠️ Ключът е приет" + (a === "save" ? " и запазен" : "") + ". " + esc(r.warning) : a === "save" ? "✅ Запазено. DeepShark изпраща от <b>" + esc(r.settings.email) + "</b>. Напишете „изпрати“, за да тръгне имейлът." : "✅ Работи! Изпратих тестов имейл до <b>" + esc(r.sent_to || r.settings.email) + "</b> – проверете пощата. Натиснете „Запази“.";
      });
    };
  }
  var api = { add: function (r, h, c) { return add(r, h, c); }, esc: esc, list: function () { return list; } };
  function inCrmPath() { return /^\/mobile\/crm(?:\/|$)/.test(location.pathname); }
  function homeSkill() { return inCrmPath() && prefs.crmEngine === "n8n" ? n8nSkill : chatSkill; } /* основен е Тед на CRM (сайта); агентът в n8n е избор от менюто и се помни */
  function skillLabel(s) { return s === n8nSkill && inCrmPath() ? "n8n · " + n8nModelName() : s === chatSkill && inCrmPath() ? ONYX_NAME : s.name; }
  function pickOnyx() {
    prefs.crmEngine = "site"; setModel(ONYX_ID, true);
    if (!win) return;
    if (skill !== chatSkill) setSkill(chatSkill); else win.querySelector(".nda-skill span").textContent = skillLabel(skill);
  }
  /* бутонът под неуспешен отговор: отваря агентите в n8n; след избора въпросът и файловете се връщат в полето – изпраща ги служителят */
  function chooseN8n(q) {
    carry = q || null; menu._open = "n8n"; renderMenu(); menu.hidden = false; win.querySelector(".nda-skill").setAttribute("aria-expanded", "true");
    var b = menu.querySelector("[data-nm]"); if (b) b.focus({ preventScroll: true });
  }
  var carry = null;
  function pickN8nModel(id) {
    prefs.n8nModel = id; prefs.crmEngine = "n8n"; savePrefs();
    if (!win) return;
    if (skill !== n8nSkill) { setSkill(n8nSkill); if (skill === n8nSkill && carry && foot._attach) foot._attach(carry.text, carry.files); carry = null; return; }
    if (carry && foot._attach) foot._attach(carry.text, carry.files);
    carry = null; win.querySelector(".nda-skill span").textContent = skillLabel(skill);
    var route = foot && foot.querySelector(".nda-chat-route"); if (route && route.repaint) route.repaint();
    add("a", "Модел: <b>" + esc(n8nModelName()) + "</b> – същите инструменти и възможности.");
  }
  function setSkill(s) {
    if (deskBusy && desk) { desk.toast("Изчакай отговора или натисни „Спри“."); return; }
    skill = s; win.querySelector(".nda-skill span").textContent = skillLabel(s); list.innerHTML = "";
    var tb = win.querySelector(".nda-t b"); if (tb) { tb.textContent = "DeepShark"; tb.classList.add("nda-glass-text"); }
    foot.innerHTML = s.footer ? s.footer() : "";
    if (win.classList.contains("nda-gpt") && !foot.querySelector(".nda-disclaimer")) {
      var note = document.createElement("p"); note.className = "nda-disclaimer"; note.textContent = "DeepShark може да греши. Проверявайте важното."; foot.appendChild(note);
    }
    s.intro(api); if (s.bind) s.bind(api, foot); if(desk)desk.changed();
  }
  function renderMenu() {
    var inCrm = inCrmPath();
    var item = function (s, i) { if (s.crmOnly && !inCrm) return ""; if (inCrm && (s === chatSkill || s === n8nSkill)) return ""; return '<button type="button" role="option" data-i="' + i + '" class="' + (s === skill ? "on" : "") + '">' + esc(s.name) + "<small>" + esc(s.sub || "") + "</small></button>"; };
    if (!inCrm) { menu.innerHTML = skills.map(item).join(""); return; }
    /* в CRM: нашият Onyx (без лимит, без брояч) и „Агенти n8n“ ▾ с лимит / изразходвани; отдолу умения (AI Видео на имот…) */
    var rest = skills.map(item).join(""), cm = curModel(), own = skill === chatSkill, viaN = skill === n8nSkill;
    if (menu._open == null) menu._open = "n8n";
    var open = menu._open === "n8n";
    menu.innerHTML = '<div class="g">Кой да отговаря</div>' +
      '<button type="button" role="option" aria-selected="' + own + '" class="nda-ag' + (own ? " on" : "") + '" data-fm="' + ONYX_ID + '"><span class="t">' + esc(cm.name) + "<small>" + esc(onyxOff || cm.note) + "</small></span></button>" +
      '<button type="button" class="nda-ag' + (viaN ? " on" : "") + (open ? " open" : "") + '" data-ag="n8n" aria-expanded="' + open + '"><span class="t">Агенти n8n<small>' + (viaN ? esc(n8nModelName()) : N8N_MODELS.length + " модела · инструментите в n8n") + "</small></span>" + agentFrac("n8n") + '<span class="cv">' + I.chev + "</span></button>" +
      (open ? '<div class="nda-agl">' + N8N_MODELS.map(function (m) { var on = viaN && n8nModelId() === m[0]; return '<button type="button" role="option" aria-selected="' + on + '" data-nm="' + m[0] + '" class="' + (on ? "on" : "") + '">' + esc(m[1]) + "<small>" + esc(m[2]) + "</small></button>"; }).join("") + "</div>" : "") +
      '<div class="nda-agn">агентите в n8n: изразходвани / лимит – брои се на живо</div>' + (rest ? '<div class="g">Умения</div>' + rest : "");
  }
  /* 27.11 – Messenger · Instagram · WhatsApp на агенцията: обли балончета отстрани в CRM.
     Клик → истинското приложение в малък облен прозорец до CRM (влизате веднъж с профила на агенцията, браузърът го помни);
     на телефон → истинското приложение. Броят на новите съобщения идва в NDSocial.badge(id, n). */
  var SOC_PAGE = "1447196405137713";
  var SOCIAL = [
    { id: "messenger", name: "Messenger", url: "https://business.facebook.com/latest/inbox/all/", phone: "https://business.facebook.com/latest/inbox/all/",
      svg: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ndsm" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#0866ff"/><stop offset=".6" stop-color="#a033ff"/><stop offset="1" stop-color="#ff5c87"/></linearGradient></defs><path fill="url(#ndsm)" d="M24 4C12.7 4 4 12.3 4 23.5c0 5.9 2.4 11 6.4 14.5.3.3.5.7.5 1.2l.1 3.6c0 1.1 1.2 1.9 2.3 1.4l4-1.8c.3-.2.7-.2 1.1-.1 1.8.5 3.7.8 5.7.8 11.3 0 20-8.3 20-19.5S35.3 4 24 4z"/><path fill="#fff" d="m12 29.1 5.9-9.3c.9-1.5 2.9-1.8 4.3-.8l4.7 3.5c.4.3 1 .3 1.4 0l6.3-4.8c.8-.6 1.9.4 1.4 1.3l-5.9 9.3c-.9 1.5-2.9 1.8-4.3.8l-4.7-3.5c-.4-.3-1-.3-1.4 0l-6.3 4.8c-.8.6-1.9-.4-1.4-1.3z"/></svg>' },
    { id: "instagram", name: "Instagram", url: "https://www.instagram.com/direct/inbox/", phone: "https://www.instagram.com/direct/inbox/",
      svg: '<svg viewBox="0 0 48 48"><defs><radialGradient id="ndsi" cx=".3" cy="1.05" r="1.25"><stop offset="0" stop-color="#ffd776"/><stop offset=".25" stop-color="#f3a554"/><stop offset=".45" stop-color="#e14f6f"/><stop offset=".75" stop-color="#b52f9c"/><stop offset="1" stop-color="#5a4bd6"/></radialGradient></defs><rect x="4" y="4" width="40" height="40" rx="12" fill="url(#ndsi)"/><rect x="12" y="12" width="24" height="24" rx="7.5" fill="none" stroke="#fff" stroke-width="3"/><circle cx="24" cy="24" r="5.6" fill="none" stroke="#fff" stroke-width="3"/><circle cx="31.4" cy="16.6" r="1.9" fill="#fff"/></svg>' },
    { id: "whatsapp", name: "WhatsApp", url: "https://web.whatsapp.com/", phone: "whatsapp://",
      svg: '<svg viewBox="0 0 48 48"><path fill="#25d366" d="M24 4C13 4 4 12.9 4 23.9c0 3.7 1 7.2 2.9 10.2L4.1 44l10.2-2.7c2.9 1.6 6.2 2.5 9.7 2.5 11 0 20-8.9 20-19.9S35 4 24 4z"/><path fill="#fff" d="M34.2 29.1c-.5-.3-3-1.5-3.5-1.6-.5-.2-.8-.3-1.1.2-.3.5-1.2 1.6-1.5 1.9-.3.3-.6.4-1 .1-.5-.3-2.1-.8-4-2.5-1.5-1.3-2.5-2.9-2.8-3.4-.3-.5 0-.8.2-1 .2-.2.5-.6.7-.9.2-.3.3-.5.5-.9.2-.3.1-.7 0-.9-.1-.3-1.1-2.7-1.5-3.7-.4-1-.8-.8-1.1-.8h-.9c-.3 0-.9.1-1.3.6-.5.5-1.7 1.7-1.7 4.1s1.8 4.8 2 5.1c.2.3 3.5 5.4 8.5 7.6 1.2.5 2.1.8 2.8 1 1.2.4 2.3.3 3.1.2.9-.1 3-1.2 3.4-2.4.4-1.2.4-2.2.3-2.4-.2-.2-.5-.3-1-.5z"/></svg>' }
  ];
  /* истинското приложение се отваря точно на мястото и в размера на прозореца на Тед;
     Тед се скрива, докато е отворено, и се връща сам, щом го затворите */
  var socWin = {}, socWatch = 0, socTedWasOpen = false;
  function tedRect() {
    if (!win) return null;
    var was = win.hidden, r;
    if (was) { win.style.visibility = "hidden"; win.hidden = false; }
    r = win.getBoundingClientRect();
    if (was) { win.hidden = true; win.style.visibility = ""; }
    return r && r.width > 40 && r.height > 80 ? r : null;
  }
  function socWatchStart() {
    if (socWatch) return;
    socWatch = setInterval(function () {
      var open = false;
      for (var k in socWin) { try { if (socWin[k] && !socWin[k].closed) open = true; else socWin[k] = null; } catch (x) { socWin[k] = null; } }
      if (!open) { clearInterval(socWatch); socWatch = 0; if (socTedWasOpen && win && win.hidden) { win.hidden = false; fab.hidden = true; try { fitChatViewport(); } catch (x) {} } socTedWasOpen = false; }
    }, 600);
  }
  /* всяко копие на иконите има свои id на преливките – иначе скритият прозорец на Тед „изяжда“ цветовете на балончето */
  function socSvg(s, sfx) { return s.svg.replace(/id="(nds[a-z0-9]*)"/g, 'id="$1' + sfx + '"').replace(/url\(#(nds[a-z0-9]*)\)/g, "url(#$1" + sfx + ")"); }
  function socOpen(id) {
    var s = SOCIAL.filter(function (x) { return x.id === id; })[0]; if (!s) return;
    NDSocial.badge(s.id, 0);
    var phone = innerWidth < 700 || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent), w = null;
    try {
      if (phone && /^whatsapp:/.test(s.phone)) { location.href = s.phone; return; }
      if (phone) w = window.open(s.phone, "_blank");
      else {
        var cur = socWin[s.id]; try { if (cur && !cur.closed) { cur.focus(); return; } } catch (x) {}
        var r = tedRect(), ax = screen.availLeft || 0, ay = screen.availTop || 0, sw = screen.availWidth || innerWidth, sh = screen.availHeight || innerHeight;
        var bx = (screenX || screenLeft || 0) + Math.max(0, (outerWidth - innerWidth) / 2), by = (screenY || screenTop || 0) + Math.max(0, outerHeight - innerHeight - Math.max(0, (outerWidth - innerWidth) / 2));
        var CH = 62, W, H, L, T;
        if (r) { W = Math.round(r.width); H = Math.round(r.height) - CH; L = Math.round(bx + r.left); T = Math.round(by + r.top); }
        else { W = 420; H = Math.min(760, sh - 120); L = ax + sw - W - 40; T = ay + Math.max(10, Math.round((sh - H - CH) / 2)); }
        W = Math.max(380, Math.min(W, sw - 20)); H = Math.max(480, Math.min(H, sh - CH - 10));
        L = Math.max(ax, Math.min(L, ax + sw - W)); T = Math.max(ay, Math.min(T, ay + sh - H - CH));
        w = window.open(s.url, "nd-soc-" + s.id, "popup=yes,width=" + W + ",height=" + H + ",left=" + L + ",top=" + T);
        if (w) {
          socWin[s.id] = w;
          if (win && !win.hidden) { socTedWasOpen = true; win.hidden = true; fab.hidden = false; }
          socWatchStart();
        }
      }
      if (w) { try { w.focus(); } catch (x) {} }
    } catch (x) {}
    if (!w) location.href = phone ? s.phone : s.url;
  }
  /* кръгчетата горе в панела на Тед – до избора на агент */
  function socHead() {
    return '<div class="nda-soc" role="group" aria-label="Чатове на агенцията">' + SOCIAL.map(function (s) { return '<button type="button" data-soc="' + s.id + '" title="' + s.name + '" aria-label="' + s.name + ' на агенцията">' + socSvg(s, "h") + "</button>"; }).join("") + "</div>";
  }
  function socialBubbles() {
    if (document.querySelector(".nds-soc")) return;
    var st = document.createElement("style");
    st.textContent =
      ".nds-soc{position:fixed;right:14px;bottom:calc(92px + env(safe-area-inset-bottom,0px));z-index:2147482990;display:flex;flex-direction:column-reverse;align-items:center;gap:12px}" +
      ".nds-soc .nds-l{display:flex;flex-direction:column;gap:12px;transform-origin:50% 100%;transition:opacity .2s,transform .2s}" +
      ".nds-soc:not(.open) .nds-l{opacity:0;transform:translateY(12px) scale(.8);pointer-events:none;visibility:hidden}" +
      ".nds-soc .nds-m{background:radial-gradient(circle at 36% 30%,#fffbea 0%,#fff3c4 16%,#f6cf6c 50%,#e0a63a 78%,#c98a22 100%)!important;color:#7a0f22}" +
      ".nds-soc .nds-m svg{width:28px;height:28px;filter:none}.nds-soc.open .nds-m{box-shadow:inset 0 2px 4px rgba(255,255,255,.8),0 0 0 2px #f6d68c,0 0 0 4px #7a0f22,0 0 30px rgba(255,200,120,.95),0 10px 22px rgba(40,4,12,.5)}" +
      "html.rail .nds-soc{right:18px;bottom:24px}" +
      ".nds-soc button{position:relative;width:54px;height:54px;border-radius:50%;border:0;padding:0;cursor:pointer;display:grid;place-items:center;" +
      "background:radial-gradient(circle at 36% 30%,rgba(255,255,255,.98) 0%,rgba(255,247,236,.95) 55%,rgba(250,230,205,.92) 100%);" +
      "box-shadow:inset 0 2px 4px rgba(255,255,255,.9),inset 0 -5px 10px rgba(180,120,40,.18),0 0 0 2px #f6d68c,0 0 0 4px rgba(122,15,34,.55),0 0 22px rgba(255,200,120,.75),0 10px 20px rgba(40,4,12,.45);" +
      "transition:transform .18s,box-shadow .25s;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}" +
      ".nds-soc button:hover{transform:translateY(-2px) scale(1.06);box-shadow:inset 0 2px 4px rgba(255,255,255,.9),0 0 0 2px #f6d68c,0 0 0 4px rgba(122,15,34,.7),0 0 30px rgba(255,200,120,.95),0 12px 24px rgba(40,4,12,.5)}" +
      ".nds-soc button:active{transform:scale(.94)}.nds-soc svg{width:32px;height:32px;filter:drop-shadow(0 1px 2px rgba(40,0,10,.3))}" +
      ".nds-soc .n{position:absolute;right:-5px;top:-5px;min-width:22px;height:22px;padding:0 6px;box-sizing:border-box;border-radius:11px;display:grid;place-items:center;font:700 12px/1 Arial,sans-serif;color:#fff;background:linear-gradient(135deg,#d9213f,#7a0f22);box-shadow:0 0 0 2px #fff3dc,0 0 12px rgba(217,33,63,.7)}" +
      ".nds-soc .tip{position:absolute;right:66px;top:50%;transform:translateY(-50%);white-space:nowrap;padding:7px 12px;border-radius:14px;font:700 13px/1 Arial,sans-serif;color:#fff3dc;background:linear-gradient(135deg,#a3213a,#540516);box-shadow:inset 0 0 0 1.5px #e6bf5b,0 0 14px rgba(230,191,91,.45);opacity:0;pointer-events:none;transition:opacity .2s}" +
      ".nds-soc button:hover .tip{opacity:1}" +
      ".nda-win:not([hidden])~.nds-soc{display:none}" +
      ".nda-h .nda-soc{position:absolute;right:20px;bottom:16px;z-index:3;display:flex;align-items:center;gap:7px;margin:0}" +
      ".nda-soc button{position:relative;width:30px;height:30px;border-radius:50%;border:0;padding:0;cursor:pointer;display:grid;place-items:center;background:radial-gradient(circle at 36% 30%,#fff 0%,#fff7ec 55%,#f8e3c8 100%);box-shadow:inset 0 2px 3px rgba(255,255,255,.9),0 0 0 1.5px #f1c37f,0 0 0 3px rgba(122,15,34,.45),0 0 12px rgba(255,200,120,.6);transition:transform .15s}" +
      ".nda-soc button:hover{transform:scale(1.08)}.nda-soc svg{width:19px;height:19px}" +
      ".nda-soc .n{position:absolute;right:-5px;top:-5px;min-width:16px;height:16px;padding:0 4px;box-sizing:border-box;border-radius:8px;display:grid;place-items:center;font:700 10px/1 Arial,sans-serif;color:#fff;background:linear-gradient(135deg,#d9213f,#7a0f22);box-shadow:0 0 0 1.5px #fff3dc}" +
      "@media (max-width:420px){.nda-h .nda-soc{right:14px;bottom:12px;gap:6px}}" +
      "@media (max-width:700px){.nds-soc,.nds-soc .nds-l{gap:10px}.nds-soc{right:16px}.nds-soc button{width:46px;height:46px}.nds-soc svg{width:27px;height:27px}.nds-soc .nds-m svg{width:24px;height:24px}.nds-soc .tip{display:none}}";
    document.head.appendChild(st);
    var box = document.createElement("div"); box.className = "nds-soc"; box.setAttribute("aria-label", "Чатове на агенцията");
    box.innerHTML = '<button type="button" class="nds-m" aria-expanded="false" aria-label="Чатове на агенцията" title="Чатове: Messenger · Instagram · WhatsApp"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/><path d="M8 12h.01M12 12h.01M16 12h.01"/></svg><span class="tip">Чатове</span></button>' +
      '<div class="nds-l">' + SOCIAL.map(function (s) { return '<button type="button" data-soc="' + s.id + '" aria-label="' + s.name + ' на агенцията" title="' + s.name + '">' + socSvg(s, "b") + '<span class="tip">' + s.name + "</span></button>"; }).join("") + "</div>";
    document.body.appendChild(box);
    var main = box.querySelector(".nds-m");
    function toggle(on) { box.classList.toggle("open", on); main.setAttribute("aria-expanded", String(on)); }
    document.addEventListener("click", function (e) { if (box.classList.contains("open") && !box.contains(e.target)) toggle(false); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") toggle(false); });
    box.addEventListener("click", function (e) {
      if (e.target.closest(".nds-m")) { toggle(!box.classList.contains("open")); return; }
      var b = e.target.closest("[data-soc]"); if (!b) return; toggle(false);
      socOpen(b.getAttribute("data-soc"));
    });
    /* на всеки телефон и таблет балончето стои над бутона на Тед, никога върху него */
    function place() {
      var r = fab && !fab.hidden && fab.getBoundingClientRect(), bottom = "";
      if (r && r.width && r.height && r.bottom > innerHeight * 0.45 && r.right > innerWidth - 140) bottom = Math.round(innerHeight - r.top + 12) + "px";
      if (box.style.bottom !== bottom) box.style.bottom = bottom;
    }
    place(); addEventListener("resize", place); addEventListener("orientationchange", function () { setTimeout(place, 300); });
    [300, 1200, 3000].forEach(function (t) { setTimeout(place, t); }); setInterval(place, 2000);
  }
  var NDSocial = window.NDSocial = {
    badge: function (id, n) {
      n = +n || 0;
      [].forEach.call(document.querySelectorAll('.nds-soc [data-soc="' + id + '"],.nda-soc [data-soc="' + id + '"]'), function (b) {
        var c = b.querySelector(".n");
        if (!n) { if (c) c.remove(); return; }
        if (!c) { c = document.createElement("span"); c.className = "n"; b.appendChild(c); }
        c.textContent = n > 99 ? "99+" : String(n);
      });
      NDSocial.total();
    },
    total: function () {
      var m = document.querySelector(".nds-soc .nds-m"); if (!m) return; var t = 0;
      [].forEach.call(document.querySelectorAll(".nds-soc .nds-l .n"), function (x) { t += parseInt(x.textContent, 10) || 0; });
      var c = m.querySelector(".n"); if (!t) { if (c) c.remove(); return; }
      if (!c) { c = document.createElement("span"); c.className = "n"; m.appendChild(c); } c.textContent = t > 99 ? "99+" : String(t);
    }
  };
  function boot() {
    if (booted) return; booted = true;
    var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
    var gptCss = document.createElement("link"); gptCss.rel = "stylesheet"; gptCss.href = "/mobile/ted-chatgpt.css?v=27chatgpt27-lg52"; document.head.appendChild(gptCss);
    var m5css = document.createElement("style");
    m5css.textContent = "html body .nda-win .nda-m.a .ted-map,html body .nda-win .nda-m.a .ted-web,html body .nda-win .nda-m.a .ted-canvas{background:#ffffff!important;border:1px solid #e5e7eb!important;border-radius:14px!important;color:#0f172a!important;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif!important;padding:12px!important}" +
      "html body .nda-win .nda-m.a .ted-web iframe{width:100%!important;min-height:290px!important;border:1px solid #e5e7eb!important;border-radius:10px!important;background:#ffffff!important}" +
      "html body .nda-win .nda-m.a .ted-canvas .ed{min-height:110px!important;padding:10px 12px!important;background:#f9fafb!important;border:1px solid #d1d5db!important;border-radius:10px!important;color:#0f172a!important;font-size:15px!important;line-height:1.5!important;outline:none!important}" +
      "html body .nda-win .nda-m.a .ted-canvas .ed:focus{outline:2px solid #10a37f!important;outline-offset:1px;border-color:#10a37f!important}" +
      "html body .nda-win .nda-m.a .ted-map iframe{width:100%!important;border:1px solid #e5e7eb!important;border-radius:10px!important;background:#ffffff!important}" +
      "html body .nda-win .nda-m.a .ted-map-pill{background:#ffffff!important;color:#0f172a!important;border:1px solid #d1d5db!important;border-radius:999px!important}" +
      "html body .nda-win .nda-m.a .ted-map-pill.on,html body .nda-win .nda-m.a .ted-map-pill[aria-pressed=true]{background:#eff6ff!important;border-color:#2563eb!important;color:#1d4ed8!important}";
    document.head.appendChild(m5css);
    fab = document.createElement("button"); fab.type = "button"; fab.className = "nda-fab"; fab.setAttribute("aria-label", "DeepShark"); fab.title = "DeepShark";
    fab.innerHTML = '<img src="' + BOT + '" alt="">';
    win = document.createElement("section"); win.className = "nda-win nda-gpt"; win.hidden = true; win.tabIndex = -1; win.setAttribute("role", "dialog"); win.setAttribute("aria-label", "DeepShark");
    win.innerHTML = '<div class="nda-main"><header class="nda-h"><span class="nda-av"><img src="' + BOT + '" alt=""></span><div class="nda-t"><b class="nda-glass-text">DeepShark</b><button type="button" class="nda-skill" aria-haspopup="listbox" aria-expanded="false"><span></span>' + I.chev + "</button></div>" +
      '<button type="button" class="nda-gear" aria-label="Настройки на чата" title="Настройки"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg></button>' +
      '<button type="button" class="nda-x" aria-label="Към CRM" title="Към CRM">' + I.x + '</button><div class="nda-menu" role="listbox" hidden></div></header><div class="nda-list" aria-live="polite"></div><div class="nda-foot"></div><div class="nda-set" hidden></div></div>';
    if(inCrmPath()) { win.classList.add('nd-lux');var lux=document.createElement('link');lux.rel='stylesheet';lux.href='/mobile/crm/ted-lux.css?v=4';lux.onload=function(){ var gptAfter=document.createElement("link"); gptAfter.rel="stylesheet"; gptAfter.href="/mobile/ted-chatgpt.css?v=27chatgpt27-lg52"; document.head.appendChild(gptAfter); fitChatViewport(); }; document.head.appendChild(lux); }
    document.body.appendChild(fab); document.body.appendChild(win);
    list = win.querySelector(".nda-list"); menu = win.querySelector(".nda-menu"); foot = win.querySelector(".nda-foot"); if (inCrmPath()) setTimeout(function () { agentStats(); }, 1500);
    if (inCrmPath()) watchChat();
    win.addEventListener("click", fileClick);
    bindRichUi(list);
    win.addEventListener('click',function(e){var pic=e.target.closest && e.target.closest('.ted-chat-img, .nda-user-pic'); if(!pic)return; var srcEl=pic.matches('.ted-chat-img')?pic:pic.querySelector('.ted-chat-img'); if(!srcEl)return; e.preventDefault(); var view=document.createElement('div');view.className='ted-image-view';var img=document.createElement('img');img.src=srcEl.src;img.alt=srcEl.alt;var close=document.createElement('button');close.type='button';close.className='nda-x';close.setAttribute('aria-label','Затвори снимката');close.textContent='×';close.onclick=function(){view.remove();};view.onclick=function(ev){if(ev.target===view)view.remove();};view.appendChild(img);view.appendChild(close);win.appendChild(view);});
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !document.querySelector("dialog[open], [data-ted-modal]:not([hidden])") && win && !win.hidden) { var vw = win.querySelector(".nda-view,.ted-panel,.ted-image-view"); if (vw) { if(vw.closePanel)vw.closePanel();else vw.remove();e.stopImmediatePropagation(); } } });
    var sk = win.querySelector(".nda-skill"), gear = win.querySelector(".nda-gear"), setBox = win.querySelector(".nda-set");
    sk.onclick = function (e) { e.stopPropagation(); menu._open = null; carry = null; renderMenu(); menu.hidden = !menu.hidden; sk.setAttribute("aria-expanded", String(!menu.hidden));
      if (!menu.hidden && inCrmPath()) Promise.all([loadModels(), agentStats()]).then(function () { if (!menu.hidden) renderMenu(); }); };
    menu.onclick = function (e) {
      var ag = e.target.closest("[data-ag]"), fmb = e.target.closest("[data-fm]");
      if (ag) { e.stopPropagation(); var k = ag.getAttribute("data-ag");
        menu._open = menu._open === k ? "" : k; renderMenu(); return; }
      if (fmb) { menu.hidden = true; carry = null; pickOnyx(); return; }
      var nm = e.target.closest("[data-nm]"); if (nm) { menu.hidden = true; pickN8nModel(nm.getAttribute("data-nm")); return; } var b = e.target.closest("[data-i]"); if (!b) return; menu.hidden = true; setSkill(skills[+b.getAttribute("data-i")]); };
    /* менюто на агентите се прибира при клик извън него (и извън прозореца на Тед) и с Escape */
    document.addEventListener("click", function (e) { if (menu && !menu.hidden && !menu.contains(e.target) && !sk.contains(e.target)) { menu.hidden = true; sk.setAttribute("aria-expanded", "false"); } });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !document.querySelector("dialog[open], [data-ted-modal]:not([hidden])") && menu && !menu.hidden && !win.hidden) { menu.hidden = true; sk.setAttribute("aria-expanded", "false"); sk.focus(); e.stopImmediatePropagation(); } });
    win.addEventListener("click", function (e) {
      if (!menu.hidden && !menu.contains(e.target) && !sk.contains(e.target)) menu.hidden = true;
      var pop = foot.querySelector(".nda-case-pop"); if (pop && !pop.hidden && !pop.contains(e.target) && !e.target.closest(".nda-case-btn,.att")) pop.hidden = true;
    });
    gear.onclick = function (e) { e.stopPropagation(); if (!setBox.hidden) { setBox.hidden = true; gear.classList.remove("on"); return; } loadModels().then(function () { renderSettings(); setBox.hidden = false; gear.classList.add("on"); }); };
    applyPrefs();
    var opener = null;
    function closeChat() {
      win.hidden = true; fab.hidden = false; menu.hidden = true; sk.setAttribute("aria-expanded", "false");
      if (opener && opener.isConnected) opener.focus({preventScroll:true});
    }
    var openTed = function () { if(win.hidden)opener=document.activeElement;win.hidden = false; fab.hidden = true; if (!skill) setSkill(homeSkill()); if (skill.open) skill.open(api); fitChatViewport(); win.focus({preventScroll:true}); followChat(true); inboxOpened(); };
    // Opening on pointerup would send the following touch click to the new overlay's close button.
    fab.onclick = openTed;
    win.querySelector(".nda-x").onclick = closeChat;
    document.addEventListener("keydown", function (e) {
      if(e.key!=="Escape"||win.hidden||document.querySelector("dialog[open], [data-ted-modal]:not([hidden]), .nda-newdot-modal:not([hidden]), .nda-modal:not([hidden]), .nda-dot-modal:not([hidden]), .nda-dot-handoff-sheet:not([hidden]), .nda-dot-plus-menu:not([hidden]), .nda-site-login:not([hidden])"))return;
      if(!setBox.hidden){setBox.hidden=true;gear.classList.remove("on");gear.focus();return}
      closeChat();
    });
    if (/^\/mobile\/crm(?:\/|$)/.test(location.pathname)) { fab.style.bottom = "calc(96px + env(safe-area-inset-bottom,0px))"; fab.style.zIndex = "45";
      var sync = function () { fab.style.visibility = document.documentElement.classList.contains("locked") ? "hidden" : ""; };
      new MutationObserver(sync).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] }); sync();
      /* „Начало“ на телефона не се превърта – долу бутонът закриваше „Последни дейности“; там стои горе вдясно, върху снимката на хедъра */
      if (/crm-nachalo\.html$/.test(location.pathname)) {
        var place = function () { var top = innerWidth < 700 && !document.documentElement.classList.contains("desk");
          fab.style.top = top ? "calc(" + Math.round(Math.min(innerWidth, 600) * 0.2) + "px + env(safe-area-inset-top,0px))" : "";
          fab.style.bottom = top ? "auto" : "calc(96px + env(safe-area-inset-bottom,0px))"; };
        place(); addEventListener("resize", place);
      } }
    hideOnCrmRoute(); addEventListener("hashchange", hideOnCrmRoute);
    if (inCrmPath()) {
      var openTedHash = function () {
        var route = /^#ted-(learn|daily|computer)$/.exec(location.hash);
        if (!route || document.documentElement.classList.contains("locked")) return;
        openTedTool(route[1]);
      };
      addEventListener("hashchange", openTedHash);
      if (/^#ted-/.test(location.hash)) {
        if (!document.documentElement.classList.contains("locked")) openTedHash();
        else {
          var ready = new MutationObserver(function(){ if (!document.documentElement.classList.contains("locked")) { ready.disconnect(); openTedHash(); } });
          ready.observe(document.documentElement,{attributes:true,attributeFilter:["class"]});
        }
      }
    }
    inboxStart();
    var gptReady = import("/mobile/ted-chatgpt.mjs?v=27chatgpt27-lg52").then(function (gpt) {
      gpt.mountShell({ historyAction: crmThreads() ? function (name) { if (desk) desk.open(name); else api.add("a", "Историята още не е заредена."); } : null,
        win: win, token: token, prefs: prefs, savePrefs: savePrefs, closeChat: closeChat, openDotCall: openDotCall, pickChat: function () { if (foot && foot._pick) foot._pick(); }, openTedTool: openTedTool, draft: function (t) { var ta = foot && foot.querySelector("textarea"); if (ta) { ta.value = t; ta.focus(); } } });
      gpt.attachPlusMenu(win, token, function () { if (foot && foot._pick) foot._pick(); });
      gpt.unifyShell(win);
      return gpt;
    }).catch(function () { return null; });
    if(inCrmPath() && !window.NDAshNoWidget){
      const sheet=document.createElement("link");
      sheet.rel="stylesheet";sheet.href="/mobile/ted-desk.css?v=27chatgpt20";
      const styled=new Promise((resolve,reject)=>{sheet.onload=resolve;sheet.onerror=reject;});
      document.head.append(sheet);
      Promise.all([gptReady, import("/mobile/ted-desk.mjs?v=27chatgpt27-lg52"),styled]).then(function(parts){
        var gptAgain=document.createElement("link");gptAgain.rel="stylesheet";gptAgain.href="/mobile/ted-chatgpt.css?v=27chatgpt27-lg52";document.head.appendChild(gptAgain);
        desk=parts[1].mount({
          initialChatLink,win,foot,list,menu,fab,token,fmt,esc,plain,fileData,tedImages,api,BOT,prefs,VOICES,STYLES,
          inCrmPath,savePrefs,previewVoice,loadModels,curModel,n8nModelName,chatSkill,n8nSkill,N8N_MODELS,n8nModelId,
          homeSkill,setSkill,openTedTool,setMode,MODES,openUi,embedded,skills,stopAll,followChat,paintMsg,renderUiBlocks,
          get skill(){return skill;},get history(){return hist;},get group(){return curCase;},
          get busy(){return deskBusy;}, get model(){return modelId;},get mode(){return curMode;},
          setHistory:function(data){hist=data;setTimeout(function(){var ta=foot.querySelector("textarea");if(ta && ta._resumeChat) ta._resumeChat();},0);}, setCase:setCase,
          chooseModel:pickOnyx, chooseN8n:pickN8nModel, isOnyx:isOnyx, level:level, levelButton:levelButton, waitNote:waitNote, onyxOff:function(){return onyxOff;},
          legacy:function(tab){setTab=tab;loadModels().then(function(){renderSettings();setBox.hidden=false;});},
          close:closeChat
        });
        desk.init();
        if (parts[0] && parts[0].unifyShell) parts[0].unifyShell(win);
      }).catch(function(){console.warn("DeepShark: разширеният изглед не се зареди.");});
    }
  }
  var dotCall = { box: null, room: null, muted: false, tracks: [], timer: 0, started: 0, soundOff: false };
  function paintDotClock() {
    if (!dotCall.box || !dotCall.started) return;
    var sec = Math.max(0, Math.floor((Date.now() - dotCall.started) / 1000));
    var mm = String(Math.floor(sec / 60)).padStart(2, "0"), ss = String(sec % 60).padStart(2, "0");
    var clock = dotCall.box.querySelector(".nda-dot-time"); if (clock) clock.textContent = mm + ":" + ss;
  }
  function setDotStatus(text, live) {
    if (!dotCall.box) return;
    var st = dotCall.box.querySelector(".st"); if (st) st.textContent = text || "";
    var cap = dotCall.box.querySelector(".nda-dot-cap"); if (cap) cap.textContent = text || "";
    dotCall.box.classList.toggle("live", !!live);
    if (live && !dotCall.started) {
      dotCall.started = Date.now();
      paintDotClock();
      clearInterval(dotCall.timer);
      dotCall.timer = setInterval(paintDotClock, 1000);
    }
  }
  function closeDotCall() {
    dotCall.generation = (dotCall.generation || 0) + 1;
    var room = dotCall.room; dotCall.room = null;
    try { if (room && room.disconnect) room.disconnect(); } catch (e) {}
    (dotCall.tracks || []).forEach(function (t) { try { t.stop(); } catch (e) {} });
    dotCall.tracks = []; dotCall.muted = false; dotCall.soundOff = false; dotCall.started = 0;
    clearInterval(dotCall.timer); dotCall.timer = 0;
    if (dotCall.box) { dotCall.box.hidden = true; dotCall.box.classList.remove("live", "mute", "subs-off"); }
  }
  function loadLivekit() {
    if (window.LivekitClient) return Promise.resolve(window.LivekitClient);
    return new Promise(function (ok, bad) {
      var s = document.createElement("script");
      s.src = "https://cdn.jsdelivr.net/npm/livekit-client@2.15.4/dist/livekit-client.umd.js";
      s.async = true;
      s.onload = function () { window.LivekitClient ? ok(window.LivekitClient) : bad(new Error("LiveKit")); };
      s.onerror = function () { bad(new Error("LiveKit")); };
      document.head.appendChild(s);
    });
  }
  function microphoneError(e) {
    if (/^(NotAllowedError|PermissionDeniedError|SecurityError)$/.test(e && e.name))
      return "Няма достъп до микрофона. Разрешете го в настройките на браузъра.";
    if (e && e.name === "NotFoundError") return "Не е намерен микрофон.";
    if (e && e.name === "NotReadableError") return "Микрофонът е зает. Затворете другите приложения за разговори.";
    return e && /[а-я]/i.test(e.message) ? e.message : "Гласовата връзка не успя. Проверете микрофона и интернет връзката.";
  }
  function openDotCall() {
    if (!dotCall.box) {
      var box = document.createElement("div"); box.className = "nda-dot"; box.hidden = true; box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "DeepShark · Onyx 7.3");
      box.innerHTML = '<div class="nda-dot-top"><button type="button" class="nda-dot-back" aria-label="Затвори">⌄</button><h2>Гласов разговор</h2><button type="button" class="nda-dot-more" aria-label="Още">⋯</button></div><div class="brand">DOT</div><div class="orb" aria-hidden="true"><img class="nda-dot-face" src="/mobile/crm/assets/ted-avatar-v1.webp" alt=""></div><div class="nda-dot-name">DeepShark</div><div class="st">Свързване…</div><div class="nda-dot-time">00:00</div><div class="nda-dot-wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div><div class="nda-dot-live"><small>На живо</small><p class="nda-dot-cap">DeepShark · Onyx 7.3</p></div><div class="nda-dot-grid"><button type="button" class="mute"><span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M6 11a6 6 0 0 0 12 0M12 17v4M9 21h6"/></svg></span>Микрофон</button><button type="button" class="nda-dot-snd"><span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 10v4h3l5 4V6L7 10H4z"/><path d="M16 9.5a4 4 0 0 1 0 5M18.5 7a7 7 0 0 1 0 10"/></svg></span>Звук</button><button type="button" class="nda-dot-cc"><span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M10.2 10.2c-.5-.6-1.2-.9-2-.9-1.5 0-2.6 1.1-2.6 2.7s1.1 2.7 2.6 2.7c.8 0 1.5-.3 2-.9M18.4 10.2c-.5-.6-1.2-.9-2-.9-1.5 0-2.6 1.1-2.6 2.7s1.1 2.7 2.6 2.7c.8 0 1.5-.3 2-.9"/></svg></span>Субтитри</button><button type="button" data-dot="note"><span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 20h4l10-10-4-4L4 16v4z"/><path d="M13 7l4 4"/></svg></span>Бележка</button><button type="button" data-dot="task"><span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M12 11v6M9 14h6"/></svg></span>Задача</button><button type="button" data-dot="prop"><span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H10l2 2h6.5A2.5 2.5 0 0 1 21 9.5v8A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5z"/></svg></span>Имот</button></div><div class="row"><button type="button" class="mute">Заглуши</button><button type="button" class="end">Край</button></div><button type="button" class="end" aria-label="Край"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.9v2a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h2a2 2 0 0 1 2 1.7c.1.9.3 1.8.6 2.6a2 2 0 0 1-.5 2.1L7.1 9.9a16 16 0 0 0 6 6l1.5-1.1a2 2 0 0 1 2.1-.4c.8.3 1.7.5 2.6.6A2 2 0 0 1 22 16.9z"/></svg></button><div class="nda-dot-endlab">Край</div>';
      document.body.appendChild(box); dotCall.box = box;
      box.querySelector(".nda-dot-back").onclick = closeDotCall;
      box.querySelectorAll(".end").forEach(function (btn) { btn.onclick = closeDotCall; });
      box.querySelectorAll(".mute").forEach(function (btn) {
        btn.onclick = function () {
          dotCall.muted = !dotCall.muted; box.classList.toggle("mute", dotCall.muted);
          box.querySelectorAll(".mute").forEach(function (m) { if (m.childNodes.length === 1) m.textContent = dotCall.muted ? "Включи" : "Заглуши"; });
          try { if (dotCall.room && dotCall.room.localParticipant) dotCall.room.localParticipant.setMicrophoneEnabled(!dotCall.muted); } catch (e) {}
        };
      });
      box.querySelector(".nda-dot-snd").onclick = function () {
        dotCall.soundOff = !dotCall.soundOff;
        box.querySelectorAll("audio").forEach(function (a) { a.muted = dotCall.soundOff; });
      };
      box.querySelector(".nda-dot-cc").onclick = function () { box.classList.toggle("subs-off"); };
      box.querySelector(".nda-dot-more").onclick = function () { setDotStatus("DeepShark · Onyx 7.3", box.classList.contains("live")); };
      box.querySelectorAll("[data-dot]").forEach(function (btn) {
        btn.onclick = function () {
          var kind = btn.getAttribute("data-dot");
          setDotStatus(kind === "note" ? "Бележката остава в разговора." : kind === "task" ? "Задачата остава в разговора." : "Имотът остава в разговора.", box.classList.contains("live"));
        };
      });
    }
    closeDotCall();
    var generation = dotCall.generation;
    dotCall.box.hidden = false; setDotStatus("Искам достъп до микрофона…");
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { setDotStatus("Този браузър не поддържа микрофон."); return; }
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      stream.getTracks().forEach(function (track) { track.stop(); });
      if (generation !== dotCall.generation) return;
      setDotStatus("Вземам ключ за разговора…");
      return token().then(function (tok) {
        return fetch("/api/assistant", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok }, body: JSON.stringify({ action: "voice_token" }) })
          .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j._http = r.status; return j; }); });
      });
    }).then(function (j) {
      if (generation !== dotCall.generation) return;
      if (!j || !j.ok || !j.token || !/^wss:\/\//.test(String(j.url || ""))) throw new Error((j && j.error) || "Гласовият разговор не е достъпен.");
      setDotStatus("Свързване с Onyx…");
      return loadLivekit().then(function (LK) {
        if (generation !== dotCall.generation) return;
        var room = new LK.Room(); dotCall.room = room;
        room.on(LK.RoomEvent.TrackSubscribed, function (track) {
          if (track.kind === "audio" || track.kind === LK.Track.Kind.Audio) { var el = track.attach(); el.autoplay = true; el.setAttribute("playsinline", ""); dotCall.box.appendChild(el); }
        });
        room.on(LK.RoomEvent.Disconnected, function () { if (dotCall.room === room) closeDotCall(); });
        return room.connect(j.url, j.token).then(function () { if (dotCall.room !== room) return room.disconnect(); return room.localParticipant.setMicrophoneEnabled(true); }).then(function () { if (dotCall.room === room) setDotStatus("На живо · говорете", true); });
      });
    }).catch(function (e) {
      if (generation !== dotCall.generation) return;
      closeDotCall();
      dotCall.box.hidden = false;
      setDotStatus(microphoneError(e));
    });
  }
  /* the old desktop CRM (#/crm…) has its own assistant panel connected to the same API */
  function hideOnCrmRoute() { var crm = /^#\/crm/.test(location.hash || "") && !/^\/mobile\/crm(?:\/|$)/.test(location.pathname); fab.style.display = crm ? "none" : ""; if (crm) win.hidden = true; }

  window.NDAsh = {
    ask: ask, askOnyx: askSiteJson, supportsChatCheck:true, trJob: trJob, pendingTurn: pendingTurn, fileData: fileData, token: token, esc: esc, fmt: fmt, renderUiBlocks: renderUiBlocks, uniqueUiBlocks: uniqueUiBlocks, paintMsg: paintMsg, hydrateRich: hydrateRich, css: css,
    sentMediaHtml: sentMediaHtml, genWaitHtml: genWaitHtml, genKindOf: genKindOf,
    addSkill: function (s, first) { if (s && s.embed) { embedded.push(s); embedded.sort(function (a, b) { return (a.order || 9) - (b.order || 9); }); return; } if (typeof first === "number") skills.splice(Math.min(first, skills.length), 0, s); else if (first) skills.unshift(s); else skills.push(s); if (booted && !skill) setSkill(homeSkill()); },
    open: function () { boot(); fab.click(); },
    _fileCommand: fileCommand,
    use: function (id) { boot(); var s = skills.filter(function (x) { return x.id === id; })[0]; var em = !s && (embedded.filter(function (x) { return x.id === id; })[0] || id === "mail"); if (!s && !em) return false; win.hidden = false; fab.hidden = true; if (s) setSkill(s); else { if (!skill) setSkill(homeSkill()); openUi(id); } inboxOpened(); return true; },
    panel: function (id) { return this.use(id); },
    hide: function () { if (win && !win.hidden) { win.hidden = true; fab.hidden = false; } },
    show: function () { if (!win) boot(); if (win) { win.hidden = false; fab.hidden = true; if (!skill || (foot && !foot.querySelector(".nda-c"))) { if (!skill) setSkill(homeSkill()); else if (!deskBusy) { foot.innerHTML = skill.footer ? skill.footer() : ""; if (win.classList.contains("nda-gpt") && !foot.querySelector(".nda-disclaimer")) { var note = document.createElement("p"); note.className = "nda-disclaimer"; note.textContent = "DeepShark може да греши. Проверявайте важното."; foot.appendChild(note); } if (skill.bind) skill.bind(api, foot); } } if (skill && skill.open) skill.open(api); fitChatViewport(); followChat(true); inboxOpened(); } },
    boot: boot
  };
  if (!window.NDAshNoWidget) { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot(); }
})();
