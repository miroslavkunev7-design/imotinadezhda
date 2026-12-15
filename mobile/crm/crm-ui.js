/* Imoti Nadezhda CRM — shared form window (same look as the Компании form: wine title bar,
   photo strip, two-column cream glass fields, gold-glow buttons). Used for every card tab. */
(function () {
  try {
    /* бутонът „Филтри“ (сгъване) е премахнат – дублираше филтрите на страниците; стари запомнени сгъвания се изчистват,
       за да не остане никой с безвъзвратно скрити филтри */
    document.documentElement.classList.remove("nd-ffold");
    for (var i = localStorage.length - 1; i >= 0; i--) { var k = localStorage.key(i); if (k && k.indexOf("nd-crm-ffold:") === 0) localStorage.removeItem(k); }
  } catch (e) {}
})();
(function () {
  "use strict";
  var SYM = "<symbol id=\"plus\" viewBox=\"0 0 24 24\"> <path d=\"M5 12h14\"/> <path d=\"M12 5v14\"/></symbol><symbol id=\"pencil\" viewBox=\"0 0 24 24\"> <path d=\"M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z\"/> <path d=\"m15 5 4 4\"/></symbol><symbol id=\"camera\" viewBox=\"0 0 24 24\"> <path d=\"M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z\"/> <circle cx=\"12\" cy=\"13\" r=\"3\"/></symbol><symbol id=\"image\" viewBox=\"0 0 24 24\"> <rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\" ry=\"2\"/> <circle cx=\"9\" cy=\"9\" r=\"2\"/> <path d=\"m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21\"/></symbol><symbol id=\"eye\" viewBox=\"0 0 24 24\"> <path d=\"M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0\"/> <circle cx=\"12\" cy=\"12\" r=\"3\"/></symbol><symbol id=\"archive\" viewBox=\"0 0 24 24\"> <rect width=\"20\" height=\"5\" x=\"2\" y=\"3\" rx=\"1\"/> <path d=\"M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8\"/> <path d=\"M10 12h4\"/></symbol><symbol id=\"circle-check\" viewBox=\"0 0 24 24\"> <circle cx=\"12\" cy=\"12\" r=\"10\"/> <path d=\"m9 12 2 2 4-4\"/></symbol><symbol id=\"ruler\" viewBox=\"0 0 24 24\"> <path d=\"M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z\"/> <path d=\"m14.5 12.5 2-2\"/> <path d=\"m11.5 9.5 2-2\"/> <path d=\"m8.5 6.5 2-2\"/> <path d=\"m17.5 15.5 2-2\"/></symbol><symbol id=\"bed-double\" viewBox=\"0 0 24 24\"> <path d=\"M2 20v-8a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v8\"/> <path d=\"M4 10V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4\"/> <path d=\"M12 4v6\"/> <path d=\"M2 18h20\"/></symbol><symbol id=\"bath\" viewBox=\"0 0 24 24\"> <path d=\"M10 4 8 6\"/> <path d=\"M17 19v2\"/> <path d=\"M2 12h20\"/> <path d=\"M7 19v2\"/> <path d=\"M9 5 7.621 3.621A2.121 2.121 0 0 0 4 5v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5\"/></symbol><symbol id=\"m2\" viewBox=\"0 0 24 24\"><rect x=\"3\" y=\"5\" width=\"18\" height=\"15\" rx=\"2\"/><path d=\"M8 3v4M16 3v4\"/><text x=\"12\" y=\"17.2\" font-size=\"8.5\" text-anchor=\"middle\" fill=\"currentColor\" stroke=\"none\" font-family=\"Arial,sans-serif\" font-weight=\"700\">m\u00b2</text></symbol><symbol id=\"share-2\" viewBox=\"0 0 24 24\"> <circle cx=\"18\" cy=\"5\" r=\"3\"/> <circle cx=\"6\" cy=\"12\" r=\"3\"/> <circle cx=\"18\" cy=\"19\" r=\"3\"/> <line x1=\"8.59\" x2=\"15.42\" y1=\"13.51\" y2=\"17.49\"/> <line x1=\"15.41\" x2=\"8.59\" y1=\"6.51\" y2=\"10.49\"/></symbol><symbol id=\"map-pin-house\" viewBox=\"0 0 24 24\"> <path d=\"M15 22a1 1 0 0 1-1-1v-4a1 1 0 0 1 .445-.832l3-2a1 1 0 0 1 1.11 0l3 2A1 1 0 0 1 22 17v4a1 1 0 0 1-1 1z\"/> <path d=\"M18 10a8 8 0 0 0-16 0c0 4.993 5.539 10.193 7.399 11.799a1 1 0 0 0 .601.2\"/> <path d=\"M18 22v-3\"/> <circle cx=\"10\" cy=\"10\" r=\"3\"/></symbol><symbol id=\"upload\" viewBox=\"0 0 24 24\"><path d=\"M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4\"/><path d=\"M17 8l-5-5-5 5\"/><path d=\"M12 3v12\"/></symbol>";
  SYM += "<symbol id=\"x\" viewBox=\"0 0 24 24\"><path d=\"M18 6 6 18\"/><path d=\"m6 6 12 12\"/></symbol>" +
    "<symbol id=\"maximize-2\" viewBox=\"0 0 24 24\"><polyline points=\"15 3 21 3 21 9\"/><polyline points=\"9 21 3 21 3 15\"/><line x1=\"21\" x2=\"14\" y1=\"3\" y2=\"10\"/><line x1=\"3\" x2=\"10\" y1=\"21\" y2=\"14\"/></symbol>" +
    "<symbol id=\"minimize-2\" viewBox=\"0 0 24 24\"><polyline points=\"4 14 10 14 10 20\"/><polyline points=\"20 10 14 10 14 4\"/><line x1=\"14\" x2=\"21\" y1=\"10\" y2=\"3\"/><line x1=\"3\" x2=\"10\" y1=\"21\" y2=\"14\"/></symbol>";
  var CSS = [
    /* These windows also open on pages with no page-specific card/modal CSS. */
    "#nd-fback{position:fixed;inset:0;z-index:91;background:rgba(40,5,12,.45);-webkit-backdrop-filter:blur(7px);backdrop-filter:blur(7px);opacity:0;transition:opacity .2s}",
    "#nd-fback.show{opacity:1}",
    "#nd-fwin{position:fixed;z-index:92;left:8px;right:8px;top:calc(8px + env(safe-area-inset-top,0px));bottom:calc(10px + env(safe-area-inset-bottom,0px));margin:0;border-radius:26px;overflow:hidden;background:#f6dcc4;border:2px solid #efc57a;box-shadow:0 0 0 1px #ffebbe99,0 0 22px #ffc8788c,0 20px 50px #1e00088c;transform:translateY(14px) scale(.98);opacity:0;transition:transform .25s,opacity .2s}",
    "#nd-fwin.show{transform:none;opacity:1}#nd-fwin.full{border-radius:0}",
    "#nd-fwin[hidden],#nd-fback[hidden],#nd-fwin [hidden]{display:none!important}",
    "#nd-fwin .mscroll{position:absolute;inset:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;background:linear-gradient(180deg,#fff7ef 0%,#fbe8d7 60%,#f6d8bf 100%)}",
    "#nd-fwin .mctl{position:absolute;display:flex;gap:10px;z-index:5}#nd-fwin .mbtn{width:40px;height:40px;display:grid;place-items:center;border:0;padding:0;border-radius:50%;font-size:21px;color:#5a0a12;cursor:pointer;background:radial-gradient(circle at 35% 28%,#fffdf6,#f7e3b3 45%,#d9a650);box-shadow:0 3px 8px #0007,inset 0 0 0 1px #fff2c4,0 0 10px #ffd68c8c}",
    "html.locked,html.locked body{overflow:hidden}#nd-fwin :focus-visible{outline:2px solid #245a91;outline-offset:3px}",
    "html.desk #nd-fwin .mscroll{overflow-y:auto}",
    "#nd-fwin .fctl{top:12px;right:12px}",
    "html:not(.desk) #nd-fwin .fctl{top:calc(var(--fz,.37)*16px);right:calc(var(--fz,.37)*18px)}",
    "html:not(.desk) #nd-fwin .fctl .mbtn{width:calc(var(--fz,.37)*62px);height:calc(var(--fz,.37)*62px);font-size:calc(var(--fz,.37)*32px)}",
    "#nd-fwin .fcv{position:relative;width:1024px;padding:0 0 26px}",
    "#nd-fwin .f-bar{position:sticky;top:0;z-index:4;height:96px;display:flex;align-items:center;gap:30px;padding-left:40px;padding-right:170px;color:#fff3dc;background:linear-gradient(180deg,#9a1a33 0%,#74101f 45%,#4f0716 100%);border-bottom:2px solid #e9bd6f;box-shadow:inset 0 2px 3px rgba(255,170,180,.45),0 4px 10px rgba(60,5,15,.3)}",
    "#nd-fwin .f-bar svg.i{font-size:56px;color:#f3cf86;stroke-width:1.6;flex:0 0 auto}",
    "#nd-fwin .f-bar h2{font:700 44px/1.05 var(--serif);text-shadow:0 2px 3px rgba(30,0,8,.6);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    "#nd-fwin .f-photo{height:170px;margin:0;background-size:cover;background-position:center;-webkit-mask-image:linear-gradient(0deg,transparent 0,#000 28%);mask-image:linear-gradient(0deg,transparent 0,#000 28%)}",
    "#nd-fwin .f-body{display:grid;grid-template-columns:1fr 1fr;gap:4px 30px;padding:0 36px}",
    "#nd-fwin .f-body .ef.wide,#nd-fwin .f-body .wide{grid-column:1/-1}",
    "#nd-fwin .ef{margin-bottom:22px}",
    "#nd-fwin .el{display:flex;align-items:center;gap:22px;font:700 27px/1 var(--cond);color:#6b0a1c;margin-bottom:10px}",
    "#nd-fwin .el svg.i{font-size:38px;color:#7b1020;stroke-width:1.7;flex:0 0 auto}",
    "#nd-fwin .in{width:100%;box-sizing:border-box;height:56px;border:0;border-radius:16px;padding:0 18px;font:400 25px/1 var(--cond);color:#1f1111;background:linear-gradient(180deg,#fffdf9,#fcf2e8);box-shadow:0 0 0 1.5px rgba(222,184,150,.7),0 2px 4px rgba(140,70,40,.15),inset 0 1px 0 #fff;-webkit-appearance:none;appearance:none;outline:0}",
    "#nd-fwin .in:focus{box-shadow:0 0 0 2px #d9a95a,0 0 10px rgba(217,169,90,.55)}",
    "#nd-fwin .in.ta{height:140px;padding:14px 18px;resize:none;line-height:1.35;font-family:var(--cond)}",
    "#nd-fwin .in.bad{box-shadow:0 0 0 2.5px #c81a3a,0 0 10px rgba(200,26,58,.35)}",
    "#nd-fwin .selw{position:relative;display:block}",
    "#nd-fwin .selw svg.i{position:absolute;right:16px;top:50%;margin-top:-14px;font-size:28px;color:#5a0a12;stroke-width:2.4;pointer-events:none}",
    "#nd-fwin .selw .in{padding-right:52px;cursor:pointer}",
    "#nd-fwin .ev-err{min-height:34px;padding:0 36px;font:700 24px/1.3 var(--cond);color:#b0102e}",
    "#nd-fwin .ev-acts{display:flex;justify-content:center;flex-wrap:wrap;gap:26px;padding:6px 28px 0}",
    "#nd-fwin .ea{height:72px;min-width:220px;padding:0 34px;border:0;border-radius:36px;display:flex;align-items:center;justify-content:center;gap:16px;font:700 29px/1 var(--cond);color:#6b0a1c;cursor:pointer;background:linear-gradient(180deg,#fffcf9 0%,#fbefe5 100%);box-shadow:0 3px 7px rgba(140,70,40,.28),0 0 0 1px rgba(231,196,160,.6),0 0 12px rgba(255,230,200,.8),inset 0 1px 0 #fff}",
    "#nd-fwin .ea svg.i{font-size:36px;stroke-width:1.9}",
    "#nd-fwin .ea.hot{min-width:340px;color:#fff;font-weight:400;background:linear-gradient(180deg,#a3213a 0%,#7a0f22 42%,#55071a 100%);border:2px solid #edc47a;box-shadow:0 0 0 1px rgba(255,236,190,.5),0 0 16px rgba(255,190,120,.7),inset 0 2px 3px rgba(255,170,180,.5)}",
    "#nd-fwin .ea.del{min-width:0;color:#a30d26}",
    "#nd-fwin .ea[hidden]{display:none}",
    "#nd-fwin .ea:disabled{opacity:.6}",
    /* list blocks inside a tab (same glass rows as Последна активност) */
    "#nd-fwin .ndsec{grid-column:1/-1;margin:0 0 22px;border-radius:24px;overflow:hidden;background:linear-gradient(180deg,rgba(255,252,249,.97),rgba(252,240,231,.95));box-shadow:0 0 0 1px rgba(226,176,120,.55),0 0 14px rgba(255,226,190,.9),0 5px 12px rgba(120,50,20,.18)}",
    "#nd-fwin .ndsec>h3{display:flex;align-items:center;gap:20px;height:64px;margin:0;padding:0 70px 0 30px;color:#fff3dc;font:700 31px/1 var(--serif);background:linear-gradient(100deg,#55071a 0%,#8d1530 45%,#b42446 70%,#7a1022 100%);box-shadow:inset 0 2px 3px rgba(255,170,180,.45),0 3px 0 #e6b866;clip-path:polygon(0 0,100% 0,92% 100%,0 100%);width:fit-content;min-width:52%;border-radius:24px 0 60px 0}",
    "#nd-fwin .ndsec>h3 svg.i{font-size:36px;color:#f3cf86}",
    "#nd-fwin .ndrow{display:flex;align-items:center;gap:24px;min-height:74px;padding:10px 26px;border-top:1px solid rgba(226,176,120,.35);font:400 25px/1.2 var(--cond);color:#1f1111}",
    "#nd-fwin .ndrow:first-of-type{border-top:0}",
    "#nd-fwin .ndrow>svg.i{font-size:38px;color:#7b1020;stroke-width:1.8;flex:0 0 auto}",
    "#nd-fwin .ndrow .tx{flex:1;min-width:0}",
    "#nd-fwin .ndrow .tx b{display:block;font:700 26px/1.15 var(--cond);color:#5e0a1a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    "#nd-fwin .ndrow .tx span{display:block;color:#5b4038;font-size:23px;margin-top:4px}",
    "#nd-fwin .ndrow .tm{white-space:nowrap;color:#5b4038;font-size:22px}",
    "#nd-fwin .ndrow button,#nd-fwin .ndrow a.rb{flex:0 0 auto;width:56px;height:56px;border:0;border-radius:50%;display:grid;place-items:center;font-size:28px;color:#6b0a1c;cursor:pointer;text-decoration:none;background:linear-gradient(180deg,#fffcf9,#fbefe5);box-shadow:0 2px 5px rgba(140,70,40,.25),0 0 0 1px rgba(231,196,160,.6)}",
    "#nd-fwin .ndrow button.rm{color:#a30d26}",
    "#nd-fwin .ndempty{padding:26px 30px;font:400 24px/1.35 var(--cond);color:#6b4a40}",
    "#nd-fwin .ndres div{transition:transform .25s ease,box-shadow .25s ease}",
    "#nd-fwin .ndres div:hover{transform:translateY(-2px);box-shadow:0 0 0 1px rgba(237,196,122,.9),0 0 20px rgba(255,214,160,.95),0 8px 16px rgba(120,50,20,.16)}",
    "#nd-fwin .ndres div.big{position:relative;overflow:hidden}",
    "#nd-fwin .ndres div.big::after{content:\"\";position:absolute;top:0;bottom:0;left:-60%;width:45%;background:linear-gradient(100deg,rgba(255,255,255,0),rgba(255,236,200,.28),rgba(255,255,255,0));transform:skewX(-18deg);animation:ndShine 4.5s ease-in-out infinite;pointer-events:none}",
    "@keyframes ndShine{0%,55%{left:-60%}100%{left:130%}}",
    "#nd-fwin .cm-pay{transition:transform .25s ease,box-shadow .25s ease}",
    "#nd-fwin .cm-pay:hover{transform:translateY(-2px);box-shadow:0 0 0 1.5px rgba(237,196,122,.95),0 0 18px rgba(255,214,160,.95),0 6px 12px rgba(120,50,20,.15)}",
    "#nd-fwin .cm-chk{transition:background .25s ease,box-shadow .25s ease,transform .2s ease}",
    "#nd-fwin .cm-chk:active{transform:scale(.92)}",
    "#nd-fwin .cm-vat{transition:box-shadow .25s ease,transform .2s ease}",
    "#nd-fwin .cm-vat:hover{box-shadow:0 0 0 2px #f5d58f,0 0 24px rgba(255,196,130,.85),inset 0 1px 0 rgba(255,255,255,.3)}",
    "@media (prefers-reduced-motion:reduce){#nd-fwin .ndres div.big::after{animation:none;display:none}}",
    "#nd-fwin .cm-vatw{position:relative;display:flex;align-items:center;gap:16px;flex-wrap:wrap}",
    "#nd-fwin .cm-vat{display:inline-flex;align-items:center;gap:14px;height:78px;padding:0 28px;border:0;border-radius:40px;cursor:pointer;font:700 27px/1 var(--cond);color:#fbefe4;background:linear-gradient(180deg,#a3213a,#55071a);box-shadow:0 0 0 2px #edc47a,0 0 16px rgba(255,190,120,.6),inset 0 1px 0 rgba(255,255,255,.25);white-space:nowrap}",
    "#nd-fwin .cm-vat .i{width:30px;height:30px;stroke:#f5d58f}",
    "#nd-fwin .cm-menu{position:absolute;left:0;top:90px;z-index:5;display:flex;flex-direction:column;min-width:280px;padding:10px;border-radius:26px;background:linear-gradient(180deg,rgba(255,252,248,.98),rgba(251,238,227,.97));box-shadow:0 0 0 1.5px rgba(227,178,94,.7),0 0 18px rgba(255,226,190,.95),0 10px 24px rgba(80,20,10,.25)}",
    "#nd-fwin .cm-menu[hidden]{display:none}",
    "#nd-fwin .cm-menu button{height:66px;padding:0 22px;border:0;border-radius:18px;background:none;text-align:left;cursor:pointer;font:700 27px/1 var(--cond);color:#5a0a18}",
    "#nd-fwin .cm-menu button:hover{background:linear-gradient(90deg,rgba(237,196,122,.35),rgba(255,255,255,0))}",
    "#nd-fwin .cm-pays{grid-column:1/-1;display:grid;gap:14px;margin:0 0 22px}",
    "#nd-fwin .cm-pay{display:flex;align-items:center;gap:20px;padding:14px 20px;border-radius:24px;background:linear-gradient(180deg,#fffdf9,#fbefe5);box-shadow:0 0 0 1.5px rgba(227,178,94,.55),0 0 10px rgba(255,226,190,.8),0 3px 6px rgba(120,50,20,.12)}",
    "#nd-fwin .cm-chk{flex:none;position:relative;width:62px;height:62px;border-radius:50%;border:0;cursor:pointer;background:#fffaf4;box-shadow:inset 0 0 0 3px rgba(163,33,58,.55),0 0 10px rgba(255,226,190,.9)}",
    "#nd-fwin .cm-chk.half{background:linear-gradient(90deg,#a3213a 50%,#fffaf4 50%);box-shadow:inset 0 0 0 3px #a3213a,0 0 0 2px #edc47a,0 0 12px rgba(255,190,120,.6)}",
    "#nd-fwin .cm-chk.on{background:linear-gradient(180deg,#a3213a,#55071a);box-shadow:0 0 0 2px #edc47a,0 0 14px rgba(255,190,120,.7)}",
    "#nd-fwin .cm-chk.on::after{content:\"\";position:absolute;left:21px;top:13px;width:14px;height:26px;border:solid #fbefe4;border-width:0 5px 5px 0;transform:rotate(45deg)}",
    "#nd-fwin .cm-pt{flex:1;min-width:0}",
    "#nd-fwin .cm-pt b{display:block;font:700 27px/1.1 var(--cond);color:#5a0a18}",
    "#nd-fwin .cm-pt span{display:block;margin-top:6px;font:700 30px/1.1 var(--serif);color:#4e0912}",
    "#nd-fwin .cm-in{flex:0 0 240px}",
    "#nd-fwin .cm-in small{display:block;margin:0 0 6px 6px;font:700 21px/1 var(--cond);color:#6b0a1c}",
    "#nd-fwin .cm-in .in{width:100%}",
    "#nd-fwin .ndres{grid-column:1/-1;display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:0 0 22px}",
    "#nd-fwin .ndres div{border-radius:22px;padding:18px 22px;background:linear-gradient(180deg,#fffbf7,#fbeee3);box-shadow:0 0 0 1px rgba(226,176,120,.55),0 0 12px rgba(255,226,190,.9)}",
    "#nd-fwin .ndres div span{display:block;font:700 24px/1 var(--cond);color:#6b0a1c}",
    "#nd-fwin .ndres div b{display:block;margin-top:10px;font:700 38px/1 var(--serif);color:#4e0912}",
    "#nd-fwin .ndres div.big{grid-column:1/-1;background:linear-gradient(180deg,#a3213a,#55071a);box-shadow:0 0 0 2px #edc47a,0 0 16px rgba(255,190,120,.6)}",
    "#nd-fwin .ndres div.big span,#nd-fwin .ndres div.big b{color:#fff3dc}",
    "#nd-fwin .ndhint{grid-column:1/-1;font:600 15px/1.4 var(--cond);color:#6b0a1c;padding:12px 16px;border-radius:16px;background:linear-gradient(180deg,rgba(255,251,247,.9),rgba(251,238,227,.9));box-shadow:0 0 0 1px rgba(226,176,120,.55),0 0 12px rgba(255,226,190,.8)}",
    "#nd-fwin .ndbtns{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:12px;margin:4px 0 10px}",
    "#nd-fwin .ndb{display:inline-flex;align-items:center;gap:8px;padding:12px 20px;border:0;border-radius:999px;cursor:pointer;font:700 17px/1 var(--cond);color:#4e0912;background:linear-gradient(180deg,#fffbf7,#fbeee3);box-shadow:0 0 0 1px rgba(226,176,120,.7),0 0 14px rgba(255,226,190,.9);transition:transform .2s,box-shadow .2s}",
    "#nd-fwin .ndb:hover{transform:translateY(-2px);box-shadow:0 0 0 1px rgba(237,196,122,.95),0 0 22px rgba(255,214,160,.95)}",
    "#nd-fwin .ndb:disabled{opacity:.55;cursor:wait;transform:none}",
    "#nd-fwin .ndb.pri{color:#fff3dc;background:linear-gradient(180deg,#a3213a,#55071a);box-shadow:0 0 0 2px #edc47a,0 0 16px rgba(255,190,120,.6)}",
    "#nd-fwin .ndb.rm{color:#8a1020}",
    "#nd-fwin .ndb svg{width:18px;height:18px}",
    "#nd-fwin .ndfile{display:flex;align-items:center;justify-content:center;gap:18px;height:96px;border-radius:22px;font:700 27px/1 var(--cond);color:#6b0a1c;cursor:pointer;background:linear-gradient(180deg,#fffdf9,#fcf2e8);box-shadow:0 0 0 2px rgba(222,184,150,.8),0 0 12px rgba(255,226,190,.9);border:2px dashed rgba(180,120,70,.55)}",
    "#nd-fwin .ndfile svg.i{font-size:40px;color:#7b1020}",
    "#nd-fwin .ndfile input{position:absolute;width:1px;height:1px;opacity:0}",
    "#nd-fwin .ndphotos{grid-column:1/-1;display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin:0 0 22px}",
    "#nd-fwin .ndphotos .ph{position:relative;aspect-ratio:4/3;border-radius:18px;background:#f3e1d1 center/cover;box-shadow:0 0 0 1px rgba(226,176,120,.6),0 0 10px rgba(255,226,190,.8)}",
    "#nd-fwin .ndphotos .ph button{position:absolute;right:8px;top:8px;width:44px;height:44px;border:0;border-radius:50%;font-size:24px;display:grid;place-items:center;color:#a30d26;background:rgba(255,250,246,.92);box-shadow:0 2px 5px rgba(0,0,0,.3)}",
    "#nd-fwin .ndphotos .ph.cover{box-shadow:0 0 0 3px #e3b25e,0 0 14px rgba(227,178,94,.8)}",
    "#nd-fwin .ndphotos .ph{touch-action:none;cursor:grab;user-select:none;-webkit-user-select:none;transition:transform .2s,box-shadow .2s,opacity .2s}",
    "#nd-fwin .ndphotos .ph.drag{opacity:.35;transform:scale(.96)}",
    "#nd-fwin .ndphotos .ph.new::before{content:'нова';position:absolute;left:10px;bottom:8px;padding:4px 10px;border-radius:12px;font:700 15px/1 var(--cond);color:#fff3dc;background:linear-gradient(180deg,#a3213a,#55071a);box-shadow:0 0 0 1px #edc47a}",
    "#nd-fwin .ndphotos .ph-main,#nd-fwin .ndphotos .ph-n{position:absolute;left:8px;top:8px;padding:5px 11px;border-radius:14px;font:700 17px/1 var(--cond);color:#6b0a1c;background:linear-gradient(180deg,#ffe9a3,#f3c65c);box-shadow:0 0 0 1.5px #fff1b8,0 0 10px rgba(255,200,90,.7)}",
    "#nd-fwin .ndphotos .ph-n{color:#fff3dc;background:rgba(80,10,20,.72);box-shadow:0 0 0 1px rgba(237,196,122,.7)}",
    ".ph.ghost{position:fixed;z-index:9999;pointer-events:none;border-radius:18px;background:#f3e1d1 center/cover;box-shadow:0 0 0 3px #e3b25e,0 14px 28px rgba(30,0,8,.45);transform:rotate(-2deg) scale(1.04);opacity:.95}",
    /* small '+ Нов' pill used on list pages (same glass button look) */
    ".nd-new{position:absolute;right:22px;top:12px;z-index:3;height:46px;padding:0 22px;border:1.5px solid #e3b25e;border-radius:23px;display:flex;align-items:center;gap:10px;font:700 22px/1 var(--cond);color:#fff3dc;cursor:pointer;background:linear-gradient(180deg,#a3213a 0%,#7a0f22 42%,#55071a 100%);box-shadow:0 0 0 1px rgba(255,236,190,.5),0 0 14px rgba(255,190,120,.7),inset 0 2px 3px rgba(255,170,180,.5)}",
    ".nd-new svg.i{font-size:26px;stroke-width:2.4}",
    /* ---- section cards like the broker card: wine ribbon header + blended photo + inline fields ---- */
    "#nd-fwin,#nd-fwin *,.nd-auth,.nd-auth *{-webkit-text-size-adjust:none;text-size-adjust:none}",
    "#nd-fwin .ndg{grid-column:1/-1;position:relative;margin:0 0 22px;border-radius:28px;overflow:hidden;padding:76px 0 20px;min-height:170px;background:linear-gradient(180deg,rgba(255,250,244,.97),rgba(252,238,226,.96));border:1.5px solid rgba(255,255,255,.95);box-shadow:0 0 0 1px rgba(226,176,120,.45),0 0 18px rgba(255,230,204,.95),0 8px 18px rgba(120,50,20,.18),inset 0 1px 0 #fff}",
    "#nd-fwin .ndg-h,#nd-fwin .ndsec>h3{position:absolute;left:-1px;top:-1px;height:60px;display:flex;align-items:center;gap:20px;margin:0;padding:0 70px 0 32px;color:#fff3dc;font:700 30px/1 var(--serif);white-space:nowrap;background:linear-gradient(100deg,#55071a 0%,#8d1530 45%,#b42446 70%,#7a1022 100%);border-radius:28px 0 60px 0;box-shadow:inset 0 2px 3px rgba(255,170,180,.45),0 3px 0 #e6b866,0 6px 12px rgba(60,5,15,.25);text-shadow:0 2px 3px rgba(30,0,8,.5);clip-path:polygon(0 0,100% 0,88% 100%,0 100%);width:auto;min-width:0}",
    "#nd-fwin .ndg-h svg.i,#nd-fwin .ndsec>h3 svg.i{font-size:36px;color:#fff1de;stroke-width:1.8}",
    "#nd-fwin .ndg-img{position:absolute;right:0;left:auto;top:0;bottom:0;width:50%;background-size:cover;background-position:center;opacity:1;filter:saturate(1.1) contrast(1.04);-webkit-mask-image:linear-gradient(270deg,#000 46%,rgba(0,0,0,.72) 74%,transparent 100%);mask-image:linear-gradient(270deg,#000 46%,rgba(0,0,0,.72) 74%,transparent 100%)}",
    "#nd-fwin .ndg-f{position:relative;margin-left:26px;padding:0 24px 0 0;display:grid;grid-template-columns:1fr 1fr;gap:16px 22px;align-items:center}",
    "#nd-fwin .ndg.noimg .ndg-f{margin-left:26px}",
    "#nd-fwin .ndg.one .ndg-f{grid-template-columns:1fr}",
    "#nd-fwin.widecv .fcv{width:1500px}",
    "#nd-fwin.widecv .f-body{grid-template-columns:1fr 1fr 1fr;gap:4px 26px}",
    "#nd-fwin.widecv .ndg-f{grid-template-columns:1fr 1fr 1fr}",
    "#nd-fwin.widecv .ndg.one .ndg-f{grid-template-columns:1fr}",
    "#nd-fwin.widecv .ndg{padding-top:70px;margin-bottom:16px;min-height:0}",
    "#nd-fwin.widecv .ef{margin-bottom:14px}",
    "#nd-fwin.widecv .ndphotos{grid-template-columns:repeat(6,1fr)}",
    "#nd-fwin.widecv .f-photo{height:120px}",
    "#nd-fwin .ndg .ef{display:grid;grid-template-columns:var(--lw,128px) 1fr;align-items:center;gap:12px;margin:0;min-width:0}",
    "#nd-fwin .ndg .ef.wide{grid-column:1/-1}",
    "#nd-fwin .ndg .ef.top{align-items:start}",
    "#nd-fwin .ndg .el{margin:0;gap:10px;font:400 24px/1.1 var(--cond);color:#1f1111;text-shadow:0 0 6px #fff8f0,0 0 3px #fff8f0,0 0 1px #fff}.ndg .in{background:rgba(255,253,250,.94)}.ndg-h{z-index:2}#nd-fwin .ndsec>h3{z-index:2}#nd-fwin .ndsec>.ndrow,#nd-fwin .ndsec>.ndempty{position:relative;z-index:1;background:linear-gradient(90deg,rgba(255,253,249,.97) 0%,rgba(255,250,244,.93) 55%,rgba(251,239,229,.78) 100%)}.ndsec-img{opacity:.85}",
    "#nd-fwin .ndg .el svg.i{display:none}",
    "#nd-fwin .ndg .in{height:52px;border-radius:26px;font-size:24px;padding:0 20px}",
    "#nd-fwin .ndg .in.ta{height:120px;border-radius:22px;padding:12px 18px}",
    /* режим „преглед“: стойностите са изписани върху блока; клик върху стойност отваря полетата на секцията */
    /* прозорецът вътре в страница/карта (Сделки, табове в картите) */
    "#nd-fwin.inline{position:static!important;width:100%!important;height:auto!important;max-height:none!important;margin:0!important;left:auto!important;top:auto!important;bottom:auto!important;transform:none!important;opacity:1!important;border-radius:28px;box-shadow:0 0 0 1.5px rgba(227,178,94,.6),0 0 18px rgba(255,226,190,.8),0 10px 24px rgba(60,10,10,.25)}",
    "#nd-fwin.inline .mctl{display:none}",
    "#nd-fwin.inline .mscroll{position:static!important;inset:auto!important;overflow:visible!important;max-height:none;height:auto}",
    "#nd-fwin.inline .f-bar{position:relative}",
    "#nd-fwin.inline .f-photo{display:none!important}",
    "#nd-fwin.inline #nd-f-cancel{display:none}",
    "#nd-fwin.inline .fcv{zoom:1!important;width:100%!important;max-width:1024px;margin:0 auto}",
    "html.desk #nd-fwin.inline .fcv{max-width:none;width:100%!important}",
    "#nd-fwin.inline.tabbed #nd-f-cancel{display:inline-flex}",
    "#nd-fwin.inline.tabbed .f-bar{height:84px}#nd-fwin.inline.tabbed .f-bar h2{font-size:36px}",
    "#nd-fwin.inline.tabbed .f-body{grid-template-columns:1fr 1fr}",
    "#nd-fwin .ndg .vv{display:none}",
    "#nd-fwin .ndg.view .ef .in,#nd-fwin .ndg.view .ef .selw{display:none!important}",
    "#nd-fwin .ndg.view .vv{display:block;min-height:44px;padding:8px 10px;border-radius:14px;font:700 26px/1.25 var(--cond);color:#2b1414;cursor:pointer;background:linear-gradient(180deg,rgba(255,253,250,.55),rgba(251,239,229,.35));box-shadow:inset 0 -1.5px 0 rgba(226,176,120,.6);text-shadow:0 1px 0 #fff;word-break:break-word;white-space:pre-wrap;transition:box-shadow .2s,background .2s}",
    "#nd-fwin .ndg.view .vv.emp{color:#9a7a6a;font-weight:400;font-style:italic}",
    "#nd-fwin .ndg.view .vv:hover{background:linear-gradient(180deg,rgba(255,253,250,.95),rgba(251,239,229,.9));box-shadow:0 0 0 1.5px rgba(237,196,122,.9),0 0 12px rgba(255,214,160,.8)}",
    "#nd-fwin .ndg.view{cursor:pointer}",
    "#nd-fwin .ndg.view .ndg-h:after{content:'✎';margin-left:auto;font-size:22px;opacity:.75}",
    "#nd-fwin .ndg.editing .ndg-h:after{content:'✓ редакция';margin-left:auto;font:700 16px/1 var(--cond);letter-spacing:.5px;opacity:.9}",
    "#nd-fwin .ndg .selw svg.i{display:block}",
    "#nd-fwin .ndg .ndres,#nd-fwin .ndg .ndphotos,#nd-fwin .ndg .ndfile,#nd-fwin .ndg>.ndrows{grid-column:1/-1;margin:0}",
    /* rows like the documents list: separate glass pills */
    "#nd-fwin .ndsec{position:relative;padding:72px 0 14px;border-radius:28px;border:1.5px solid rgba(255,255,255,.95);box-shadow:0 0 0 1px rgba(226,176,120,.45),0 0 18px rgba(255,230,204,.95),0 8px 18px rgba(120,50,20,.18),inset 0 1px 0 #fff}",
    "#nd-fwin .ndrow{margin:0 18px 12px;min-height:80px;padding:10px 18px 10px 22px;border:0;border-radius:22px;background:linear-gradient(180deg,#fffdf9,#fbefe5);box-shadow:0 0 0 1.5px rgba(227,178,94,.55),0 0 10px rgba(255,226,190,.8),0 3px 6px rgba(120,50,20,.12)}",
    "#nd-fwin .ndrow:first-of-type{border-top:0}",
    "#nd-fwin .ndrow button,#nd-fwin .ndrow a.rb{width:58px;height:58px;background:radial-gradient(circle at 35% 28%,#fffdf9,#fbefe5 60%,#f3dcc4);box-shadow:0 0 0 1.5px rgba(227,178,94,.6),0 0 10px rgba(255,214,150,.6),0 2px 5px rgba(120,50,20,.2)}",
    "#nd-fwin .ndempty{margin:0 18px;padding:18px 22px;border-radius:20px;background:rgba(255,255,255,.55);box-shadow:inset 0 0 0 1px rgba(227,178,94,.35)}",
    "#nd-fwin .ndfile{flex-direction:column;gap:8px;height:auto;min-height:118px;padding:16px;border:2.5px dashed rgba(160,26,51,.55);box-shadow:0 0 10px rgba(255,226,190,.8);color:#8d1530;font-size:30px}",
    "#nd-fwin .ndfile .row1{display:flex;align-items:center;gap:16px}",
    "#nd-fwin .ndfile small{font:400 23px/1.2 var(--cond);color:#3a1a14}",
    "#nd-fwin .ndfile svg.i{font-size:46px;color:#8d1530}",
    "html:not(.desk){background:#efc19c}",
    ""
  ].join("\n");

  function boot() {
    if (document.getElementById("nd-ui-css")) return;
    var st = document.createElement("style"); st.id = "nd-ui-css"; st.textContent = CSS; document.head.appendChild(st);
    var need = /<symbol id="([^"]+)"/g, m, defs = "";
    while ((m = need.exec(SYM))) {
      if (!document.getElementById(m[1])) {
        var end = SYM.indexOf("</symbol>", m.index) + 9;
        defs += SYM.slice(m.index, end);
      }
    }
    if (defs) {
      var d = document.createElement("div");
      d.innerHTML = '<svg width="0" height="0" style="position:absolute" aria-hidden="true">' + defs + "</svg>";
      /* appendChild (не insertBefore на първия елемент): иначе Chrome губи <link rel=expect href="#page-ready"> и логва предупреждение на всяка страница */
      document.body.appendChild(d.firstChild);
    }
  }
  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  };
  var ic = function (n) { return '<svg class="i"><use href="#' + n + '"/></svg>'; };
  var img = function (n) { return (window.IMG && window.IMG[n]) || "assets/" + n; };

  /* one field — identical markup to the Компании form */
  function fld(o) {
    var id = o.id, v = o.value == null ? "" : o.value, ph = esc(o.ph || "");
    var lab = '<label class="el" for="' + id + '">' + ic(o.icon || "pencil") + esc(o.label) + (o.required ? " *" : "") + "</label>";
    var inp;
    if (o.type === "ta") inp = '<textarea class="in ta" id="' + id + '" placeholder="' + ph + '">' + esc(v) + "</textarea>";
    else if (o.type === "select")
      inp = '<span class="selw"><select class="in" id="' + id + '">' + (o.options || []).map(function (x) {
        var val = Array.isArray(x) ? x[0] : x, t = Array.isArray(x) ? x[1] : x;
        return '<option value="' + esc(val) + '"' + (String(val) === String(v) ? " selected" : "") + ">" + esc(t) + "</option>";
      }).join("") + "</select>" + ic("chev-d") + "</span>";
    else inp = '<input class="in" id="' + id + '" type="' + (o.type || "text") + '" value="' + esc(v) + '" placeholder="' + ph + '"' + (o.step ? ' step="' + o.step + '"' : "") + (o.list ? ' list="' + o.list + '"' : "") + (o.type === "number" ? ' inputmode="decimal"' : "") + ">";
    return '<div class="ef' + (o.wide ? " wide" : "") + '">' + lab + inp + "</div>";
  }

  var W, back, ctlFull, cv, scroll, cur = null, full = false, last = null, closeTimer = null;
  // The form window is reused. Keep a preview local to the form that opened it.
  function dismissDocument(restoreFocus) {
    var view = W.querySelector(".ndl-view");
    if (!view) return false;
    var exit = view.querySelector("[data-vx]");
    if (restoreFocus && exit) {
      var selected = view.querySelector("[data-vi].on");
      exit.click(); // NDDocs restores the original opener.
      if (selected) {
        var i = Number(selected.dataset.vi);
        var row = W.querySelector('#g-docs .ndrow [data-open="' + i + '"], [data-ctfile="' + i + '"], #p-docs [data-opendoc="' + i + '"]');
        if (row && row.getClientRects().length && !row.disabled) row.focus({ preventScroll: true });
      }
    } else view.remove();
    return true;
  }
  function build() {
    boot();
    back = document.createElement("div"); back.className = "mback"; back.id = "nd-fback"; back.hidden = true;
    W = document.createElement("section"); W.className = "mwin fwin"; W.id = "nd-fwin"; W.hidden = true;
    W.setAttribute("role", "dialog"); W.setAttribute("aria-modal", "true"); W.setAttribute("aria-labelledby", "nd-f-title");
    W.tabIndex = -1;
    W.innerHTML =
      '<div class="mctl fctl"><button type="button" class="mbtn" id="nd-f-full" aria-label="На цял екран" title="На цял екран">' + ic("maximize-2") + "</button>" +
      '<button type="button" class="mbtn" id="nd-f-close" aria-label="Затвори" title="Затвори">' + ic("x") + "</button></div>" +
      '<div class="mscroll" id="nd-fscroll"><form class="fcv" id="nd-fcv" novalidate>' +
      '<header class="f-bar"><svg class="i" id="nd-f-ic"><use href="#file-text"/></svg><h2 id="nd-f-title"></h2></header>' +
      '<div class="f-photo" id="nd-f-photo"></div><div class="f-body" id="nd-f-body"></div><p class="ev-err" id="nd-f-err" role="alert"></p>' +
      '<div class="ev-acts"><button type="button" class="ea del" id="nd-f-del" hidden>' + ic("trash-2") + "<span>Изтрий</span></button>" +
      '<button type="button" class="ea" id="nd-f-cancel">Отказ</button><button type="submit" class="ea hot" id="nd-f-save">' + ic("save") + "<span>Запази</span></button></div>" +
      "</form></div>";
    document.body.appendChild(back); document.body.appendChild(W);
    cv = W.querySelector("#nd-fcv"); scroll = W.querySelector("#nd-fscroll"); ctlFull = W.querySelector("#nd-f-full");
    back.addEventListener("click", close);
    W.querySelector("#nd-f-close").addEventListener("click", close);
    W.querySelector("#nd-f-cancel").addEventListener("click", close);
    ctlFull.addEventListener("click", function () { setFull(!full); });
    W.querySelector("#nd-f-del").addEventListener("click", function () {
      var b = this, s = b.querySelector("span");
      if (!b.dataset.ok) { b.dataset.ok = "1"; s.textContent = "Потвърди"; setTimeout(function () { delete b.dataset.ok; s.textContent = "Изтрий"; }, 2500); return; }
      delete b.dataset.ok; s.textContent = "Изтрий";
      if (cur && cur.onDelete) Promise.resolve(cur.onDelete()).then(function (r) { if (r !== false) close(); });
    });
    cv.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!cur || !cur.onSave) { close(); return; }
      [].forEach.call(cv.querySelectorAll(".bad"), function (x) { x.classList.remove("bad"); });
      var err = W.querySelector("#nd-f-err"); err.textContent = "";
      var miss = (cur.required || []).filter(function (id) { var el = q(id); if (el && !String(el.value).trim()) { el.classList.add("bad"); return true; } return false; });
      if (miss.length) { err.textContent = "Моля, попълнете задължителните полета."; return; }
      var bad = cur.validate && cur.validate(get);
      if (bad) { err.textContent = bad; return; }
      var btn = W.querySelector("#nd-f-save"); btn.disabled = true;
      var stay = cur && wantsView(cur) && cur.stayAfterSave !== false;
      var saving = cur;
      Promise.resolve().then(function () { return saving.onSave(get); }).then(function (r) { if (cur !== saving) return; btn.disabled = false; if (r === false) return; if (stay && cur && W && !W.hidden) { viewAll(q("nd-f-body"), true); fit(); if (window.ND && window.ND.say) window.ND.say("Записано"); return; } if (!(cur && cur.keepOpen)) close(); }, function (x) {
        if (cur !== saving) return;
        btn.disabled = false; err.textContent = "Грешка при запис: " + ((x && x.message) || x);
      });
    });
    document.addEventListener("keydown", function (e) {
      if (W.hidden) return;
      if (e.key === "Escape") {
        e.preventDefault(); e.stopImmediatePropagation();
        if (!dismissDocument(true)) close();
        return;
      }
      if (e.key === "Tab" && !inlineHost) {
        var items = [].filter.call(W.querySelectorAll('button,input,select,textarea,a[href],[tabindex="0"]'), function (el) { return !el.disabled && !el.closest('[hidden]') && el.getClientRects().length; });
        var first = items[0], end = items[items.length - 1];
        if (!first) { e.preventDefault(); W.focus({ preventScroll: true }); }
        else if (e.shiftKey && (document.activeElement === first || !W.contains(document.activeElement))) { e.preventDefault(); end.focus(); }
        else if (!e.shiftKey && (document.activeElement === end || !W.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
      }
    }, true);
    cv.addEventListener("click", function (e) {
      var g = e.target.closest(".ndg.view"); if (!g) return;
      if (e.target.closest("button,a,.ndfile,.ndphotos")) return;
      e.preventDefault(); editGroup(g, e.target.closest(".ef")); fit();
    });
    addEventListener("resize", fit);
  }
  function q(id) { return W.querySelector("#" + id); }
  function get(id) { var el = q(id); return el ? String(el.value).trim() : ""; }
  function num(id) { var v = get(id).replace(/\s/g, ""); if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(v)) v = v.replace(/,/g, ""); v = v.replace(",", "."); return v === "" ? null : Number(v); }

  function fit() {
    if (!W || W.hidden || inlineHost) return;
    var root = document.documentElement, desk = root.classList.contains("desk");
    if (desk) {
      var vw = root.clientWidth - (window.NDRAIL || 0), dh = parseFloat(getComputedStyle(root).getPropertyValue("--dockH")) || (window.NDRAIL ? 0 : 100), ah = innerHeight - dh - 14;
      /* desktop: a wider canvas (3 columns) scaled so the whole window is visible at once; it may grow only to natural size */
      var CW = window.NDRAIL ? 1500 : 1024, aw = full ? vw - 16 : Math.min(vw * (window.NDRAIL ? 0.9 : 0.6), window.NDRAIL ? 1700 : 1100), av = full ? ah - 8 : ah * (window.NDRAIL ? 0.97 : 0.94);
      W.classList.toggle("widecv", !!window.NDRAIL);
      var CH = cv.offsetHeight || 1000, z = Math.min(aw / CW, av / CH, window.NDRAIL ? 1 : 1.1); z = Math.max(z, window.NDRAIL ? Math.min(0.62, aw / CW) : z);
      var w = CW * z, h = Math.min(av, CH * z);
      W.style.width = w + "px"; W.style.height = h + "px"; W.style.left = (vw - w) / 2 + "px"; W.style.top = Math.max(6, (ah - h) / 2) + "px";
      cv.style.zoom = z;
    } else {
      W.style.width = W.style.height = W.style.left = W.style.top = W.style.bottom = "";
      var zz = W.clientWidth / 1024; cv.style.zoom = zz; W.style.setProperty("--fz", zz);
      if (!full) {
        var avail = W.getBoundingClientRect().height, need = cv.getBoundingClientRect().height + 2;
        if (need < avail) { W.style.bottom = "auto"; W.style.height = need + "px"; }
      }
    }
  }
  function setFull(v) {
    full = v; W.classList.toggle("full", v);
    ctlFull.innerHTML = ic(v ? "minimize-2" : "maximize-2");
    ctlFull.setAttribute("aria-label", v ? "Възстанови размера" : "На цял екран"); ctlFull.title = ctlFull.getAttribute("aria-label");
    fit(); setTimeout(fit, 280);
  }
  /* ---- режим „преглед“ за секциите (U.open с view:true или заглавие „Редакция – …“) ---- */
  function valText(ef) {
    var c = ef.querySelector("select,textarea,input"); if (!c || c.type === "file" || c.type === "hidden") return null;
    if (c.tagName === "SELECT") { var o = c.options[c.selectedIndex]; return o ? o.textContent.trim().replace(/^[—–-]+$/, "") : ""; }
    if (c.type === "password") return c.value ? "••••••" : "";
    if (c.type === "checkbox") return c.checked ? "Да" : "Не";
    if (c.type === "date" && c.value) { var p = c.value.split("-"); return p.length === 3 ? p[2] + "." + p[1] + "." + p[0] : c.value; }
    if (c.type === "number" && c.value !== "") { var n = Number(String(c.value).replace(",", ".")); if (isFinite(n)) return n.toLocaleString("bg-BG", { maximumFractionDigits: 2 }); }
    return String(c.value || "").trim();
  }
  function viewGroup(g) {
    var any = false;
    [].forEach.call(g.querySelectorAll(".ef"), function (ef) {
      var t = valText(ef); if (t === null) return; any = true;
      var v = ef.querySelector(".vv"); if (!v) { v = document.createElement("div"); v.className = "vv"; ef.appendChild(v); }
      v.textContent = t || "+ добави"; v.classList.toggle("emp", !t);
    });
    if (any) { g.classList.add("view"); g.classList.remove("editing"); }
    return any;
  }
  function editGroup(g, ef) {
    g.classList.remove("view"); g.classList.add("editing");
    var c = ef && ef.querySelector("select,textarea,input");
    if (c && c.focus && !matchMedia("(pointer:coarse)").matches) setTimeout(function () { c.focus({ preventScroll: true }); }, 30);
  }
  function viewAll(root, on) {
    [].forEach.call(root.querySelectorAll(".ndg"), function (g) {
      if (!g.querySelector(".ef select,.ef textarea,.ef input:not([type=file]):not([type=hidden])")) return;
      if (on) viewGroup(g); else { g.classList.remove("view"); g.classList.remove("editing"); }
    });
  }
  function wantsView(o) { if (o.view === false) return false; if (o.view === true) return true; return /^(Редакция|Собственик)\s*[–-]/.test(String(o.title || "")); }
  var inlineHost = null, defaultInline = null, inlineCb = null;
  /* картите задават „домакин“ – всеки следващ прозорец се отваря вътре в картата (таб), а не отгоре */
  function setInlineHost(el, onClose) { defaultInline = el || null; inlineCb = onClose || null; }
  function detachInline() {
    if (!W || !inlineHost) return;
    dismissDocument(false);
    W.classList.remove("show"); W.hidden = true; cur = null;
    document.body.appendChild(W); W.classList.remove("inline"); W.classList.remove("tabbed"); W.setAttribute("role", "dialog"); W.setAttribute("aria-modal", "true"); inlineHost = null;
  }
  // The deals editor and temporary dialogs share one window. Keep its actual
  // controls, listeners and draft until the dialog closes, without a second load.
  var parkedDeals = null;
  function open(o) {
    if (!W) build();
    dismissDocument(false);
    clearTimeout(closeTimer);
    /* inline: the window lives inside a page element (the Сделки page) instead of floating over it */
    if (o.inline === undefined && defaultInline && document.contains(defaultInline)) { o.inline = defaultInline; o._tab = true; }
    var restore = parkedDeals && parkedDeals.form === o ? parkedDeals : null;
    if (o.inline && o.inline.id === "dhost") parkedDeals = null;
    if (!o.inline && cur && inlineHost && inlineHost.id === "dhost") {
      var body = q("nd-f-body");
      parkedDeals = { form: cur, body: body, last: last, error: q("nd-f-err").textContent,
        style: W.style.cssText, canvas: cv.style.cssText, classes: W.className };
      body.replaceWith(body.cloneNode(false));
    }
    cur = o; last = document.activeElement;
    if (o.inline && o.inline !== inlineHost) { inlineHost = o.inline; inlineHost.appendChild(W); W.classList.add("inline"); W.removeAttribute("aria-modal"); W.setAttribute("role", "region"); }
    else if (!o.inline && inlineHost) { inlineHost = null; document.body.appendChild(W); W.classList.remove("inline"); W.classList.remove("tabbed"); W.setAttribute("role", "dialog"); W.setAttribute("aria-modal", "true"); }
    W.classList.toggle("tabbed", !!(o.inline && o._tab)); if (o._tab) setFull(false);
    q("nd-f-title").textContent = o.title || "";
    q("nd-f-ic").innerHTML = '<use href="#' + (o.icon || "file-text") + '"/>';
    q("nd-f-photo").style.backgroundImage = o.photo ? "url(" + img(o.photo) + ")" : "none";
    q("nd-f-photo").style.display = o.photo ? "" : "none";
    q("nd-f-body").oninput = null; q("nd-f-body").innerHTML = o.html || "";
    q("nd-f-err").textContent = "";
    q("nd-f-del").hidden = !o.onDelete;
    var sv = q("nd-f-save"); sv.disabled = false; sv.hidden = !!o.noSave; sv.querySelector("span").textContent = o.saveText || "Запази";
    q("nd-f-cancel").textContent = o.cancelText || (o.noSave ? "Затвори" : "Отказ");
    W.hidden = false;
    if (inlineHost) { W.classList.add("show"); }
    else { back.hidden = false; document.documentElement.classList.add("locked"); fit(); scroll.scrollTop = 0; requestAnimationFrame(function () { if (cur !== o) return; back.classList.add("show"); W.classList.add("show"); fit(); W.focus({ preventScroll: true }); }); }
    if (restore) {
      q("nd-f-body").replaceWith(restore.body);
      q("nd-f-err").textContent = restore.error;
      last = restore.last; W.className = restore.classes;
      W.style.cssText = restore.style; cv.style.cssText = restore.canvas;
      if (restore.pending) restore.pending();
      return { q: q, get: get, num: num, close: close, refit: fit };
    }
    var vm = wantsView(o);
    if (o.ready) o.ready({ q: q, get: get, num: num, body: q("nd-f-body"), refit: fit, isCurrent: function () { return cur === o; }, rerender: function renderBody(h) {
      if (cur !== o) {
        if (parkedDeals && parkedDeals.form === o) parkedDeals.pending = function () { renderBody(h); };
        return;
      }
      var editing = {}; if (vm) [].forEach.call(q("nd-f-body").querySelectorAll(".ndg.editing .ndg-h"), function (x) { editing[x.textContent] = 1; });
      q("nd-f-body").innerHTML = h; if (o.ready2) o.ready2();
      if (vm) { viewAll(q("nd-f-body"), true); [].forEach.call(q("nd-f-body").querySelectorAll(".ndg.view .ndg-h"), function (x) { if (editing[x.textContent]) editGroup(x.parentNode); }); }
      fit(); } });
    if (vm) viewAll(q("nd-f-body"), true);
    setTimeout(function () { if (cur !== o) return; var f = W.querySelector("#nd-f-body .ndg:not(.view) .in, #nd-f-body :not(.ndg) .in"); if (f && !vm && o.focus !== false && !matchMedia("(pointer:coarse)").matches) f.focus({ preventScroll: true }); }, 80);
    return { q: q, get: get, num: num, close: close, refit: fit };
  }
  function close() {
    if (!W || W.hidden) return;
    dismissDocument(false);
    if (inlineHost) { var oi = cur; if (oi && oi._tab) { cur = null; W.classList.remove("show"); W.hidden = true; if (oi.onClose) oi.onClose(); if (inlineCb) inlineCb(); } else if (oi && oi.onClose) oi.onClose(); return; }
    W.classList.remove("show"); back.classList.remove("show");
    var o = cur; cur = null;
    closeTimer = setTimeout(function () { W.hidden = true; back.hidden = true; setFull(false); }, 230);
    var other = document.querySelector(".mwin.show:not(#nd-fwin)");
    if (!other) document.documentElement.classList.remove("locked");
    if (o && o.onClose) o.onClose();
    if (last && last.focus) last.focus({ preventScroll: true });
    if (parkedDeals && !cur) {
      back.hidden = true; W.hidden = true; setFull(false);
      open(parkedDeals.form);
    }
  }

  /* section card: ribbon header, blended photo on the left, inline label/field rows */
  var DEFPH = ["nd/ph01.jpg", "nd/ph02.jpg", "nd/ph03.jpg", "nd/ph04.jpg", "nd/ph05.jpg", "nd/ph06.jpg", "nd/ph07.jpg", "nd/ph08.jpg", "nd/ph09.jpg", "nd/ph10.jpg", "nd/ph11.jpg", "nd/ph12.jpg", "nd/ph14.jpg", "nd/ph15.jpg", "nd/ph16.jpg", "nd/ph18.jpg", "nd/ph19.jpg", "nd/ph20.jpg"];
  function defPhoto(t) { var h = 0; t = String(t || ""); for (var i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0; return DEFPH[h % DEFPH.length]; }
  function group(title, icon, photo, inner, opts) {
    opts = opts || {}; if (!photo && !opts.noPhoto) photo = defPhoto(title);
    return '<div class="ndg' + (photo ? "" : " noimg") + (opts.one ? " one" : "") + '"' + (opts.lw ? ' style="--lw:' + opts.lw + 'px"' : "") + '><div class="ndg-h">' + ic(icon) + esc(title) + "</div>" +
      (photo ? '<div class="ndg-img" style="background-image:url(' + img(photo) + ')"></div>' : "") + '<div class="ndg-f">' + inner + "</div></div>";
  }
  function filebox(id, title, sub, opts) {
    opts = opts || {};
    return '<label class="ndfile" style="position:relative"><span class="row1">' + ic(opts.icon || "upload") + "<span" + (opts.nameId ? ' id="' + opts.nameId + '"' : "") + ">" + esc(title) + "</span></span><small>" + esc(sub || "Плъзнете файл тук или изберете от устройството") + '</small><input type="file" id="' + id + '"' + (opts.accept ? ' accept="' + opts.accept + '"' : "") + " multiple></label>";
  }
  /* list section in the same glass look */
  function section(title, icon, rows, empty) {
    return '<div class="ndsec"><div class="ndg-img ndsec-img" style="background-image:url(' + img(defPhoto(title)) + ')"></div><h3>' + ic(icon) + esc(title) + "</h3>" + (rows && rows.length ? rows.join("") : '<div class="ndempty">' + esc(empty || "Няма записи.") + "</div>") + "</div>";
  }
  function row(icon, title, sub, tm, btns) {
    return '<div class="ndrow">' + ic(icon) + '<div class="tx"><b>' + esc(title) + "</b>" + (sub ? "<span>" + esc(sub) + "</span>" : "") + "</div>" + (tm ? '<span class="tm">' + esc(tm) + "</span>" : "") + (btns || "") + "</div>";
  }
  var money = function (n) { return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(Math.round(n * 100) / 100).replace(/ | /g, " "); };
  var bgDate = function (d) { d = d instanceof Date ? d : new Date(d); if (isNaN(d)) return ""; return ("0" + d.getDate()).slice(-2) + "." + ("0" + (d.getMonth() + 1)).slice(-2) + "." + d.getFullYear(); };
  var bgDateTime = function (d) { d = d instanceof Date ? d : new Date(d); if (isNaN(d)) return ""; return bgDate(d) + ", " + ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2); };

  if (document.body) boot(); else document.addEventListener("DOMContentLoaded", boot);
  /* bank module over any page (same overlay as in the client card) */
  var bankBox = null, bankHost = null, bankOnOffer = null;
  function bank(params, opts) {
    boot(); opts = opts || {};
    if (!document.getElementById("nd-bank-css")) {
      var st = document.createElement("style"); st.id = "nd-bank-css";
      st.textContent = ".nd-bank{position:fixed;inset:0;z-index:110;background:rgba(40,5,12,.5);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);opacity:0;transition:opacity .22s}.nd-bank.show{opacity:1}.nd-bank[hidden]{display:none}.nd-bank iframe{position:absolute;inset:0;width:100%;height:100%;border:0;background:transparent}" +
        ".nd-bank.inhost{position:absolute;inset:0;z-index:30;border-radius:inherit;overflow:hidden;background:linear-gradient(180deg,#fff7ef,#f6dcc4);-webkit-backdrop-filter:none;backdrop-filter:none}.nd-bank.inhost iframe{background:#fbeee2}" +
        ".nd-bank .nd-bank-back{position:absolute;left:14px;top:12px;z-index:2;display:inline-flex;align-items:center;gap:8px;height:40px;padding:0 16px 0 12px;border:0;border-radius:20px;cursor:pointer;font:700 16px/1 var(--cond,Arial);color:#fff3dc;background:linear-gradient(180deg,#b42446,#7a0f22 55%,#4f0716);box-shadow:0 0 0 1.5px #edc47a,0 0 10px rgba(255,190,120,.6)}.nd-bank .nd-bank-back svg{width:18px;height:18px;stroke:currentColor;fill:none;stroke-width:2.2}";
      document.head.appendChild(st);
      addEventListener("message", function (e) {
        if (!e.data || e.origin!==location.origin || !bankBox || bankBox.hidden) return;
        var source=bankBox.querySelector("iframe");
        if(!source || e.source!==source.contentWindow)return;
        if(e.data.type==="crm-bank-offer" && (!e.data.offer||e.data.ref!==((source.ndBank||{}).ref||"")))return;
        if (e.data.type === "crm-bank-close") closeBank();
        if (e.data.type === "crm-bank-offer" && bankOnOffer) bankOnOffer(e.data.offer);
      });
      document.addEventListener("keydown", function (e) { if (e.key === "Escape" && bankBox && !bankBox.hidden) { e.stopImmediatePropagation(); closeBank(); } }, true);
    }
    var host = opts.host || null;
    if (bankBox && bankHost !== host) { bankBox.remove(); bankBox = null; }
    if (!bankBox) {
      bankBox = document.createElement("div"); bankBox.className = "nd-bank" + (host ? " inhost" : ""); bankBox.setAttribute("role", host ? "region" : "dialog"); if (!host) bankBox.setAttribute("aria-modal", "true"); bankBox.setAttribute("aria-label", "Банков модул");
      bankBox.innerHTML = (host ? '<button type="button" class="nd-bank-back"><svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>Назад към картата</button>' : "") + '<iframe title="Банков модул" allow="fullscreen; clipboard-write"></iframe>';
      (host || document.body).appendChild(bankBox); bankHost = host;
      var bk = bankBox.querySelector(".nd-bank-back"); if (bk) bk.addEventListener("click", closeBank);
    }
    bankOnOffer = opts.onOffer || null;
    var frame=bankBox.querySelector('iframe');
    frame.ndBank=Object.assign({},params||{});
    frame.src='bank.html?embed=1&v=20261214r38'+(host?'&inhost=1':'');bankBox.hidden=false;
    requestAnimationFrame(function () { bankBox.classList.add("show"); });
  }
  function closeBank() { if (!bankBox) return; bankBox.classList.remove("show"); var closingBank=bankBox; setTimeout(function () { if (!bankBox||bankBox!==closingBank||bankBox.classList.contains("show")) return; bankBox.querySelector("iframe").ndBank=null; bankBox.hidden = true; bankBox.querySelector("iframe").src = "about:blank"; }, 220); }
  /* calculator block used inside the deal windows: price and commission come from the deal fields */
  function calcHtml(rent, noComm) {
    return group(noComm ? "Кредитен калкулатор" : "Калкулатор", "calculator", "nd/ph09.jpg",
      (noComm ? "" : fld({ id: "k-vat", label: "ДДС върху комисионната (%)", icon: "landmark", value: 20, type: "number" })) +
      (rent ? "" : fld({ id: "k-down", label: "Самоучастие (%)", icon: "coins", value: 20, type: "number" }) +
        fld({ id: "k-rate", label: "Годишна лихва (%)", icon: "landmark", value: 2.5, type: "number", step: "0.01" }) +
        fld({ id: "k-years", label: "Срок (години)", icon: "calendar", value: 30, type: "number" })) +
      '<div class="ndres wide" id="k-res"></div>', { lw: 170 });
  }
  function calcBind(ctx, priceId, commId, rentId) {
    function n(id) { var v = ctx.num(id); return v == null || isNaN(v) ? 0 : v; }
    function r2(x) { return Math.round(x * 100) / 100; }
    function run() {
      var res = ctx.q("k-res"); if (!res) return;
      var price = n(priceId), cp = commId ? n(commId) : 0, vat = n("k-vat"), comm = price * cp / 100, cv = comm * vat / 100;
      var h = !commId ? "" : "<div><span>Комисионна без ДДС</span><b>" + money(r2(comm)) + " €</b></div><div><span>ДДС</span><b>" + money(r2(cv)) + " €</b></div>" +
        '<div class="big"><span>Комисионна с ДДС</span><b>' + money(r2(comm + cv)) + " €</b></div>";
      if (ctx.q("k-down")) {
        var L = price * (1 - n("k-down") / 100), i = n("k-rate") / 100 / 12, m = Math.round(n("k-years") * 12);
        var pay = m > 0 ? (i === 0 ? L / m : L * i / (1 - Math.pow(1 + i, -m))) : 0;
        h += "<div><span>Размер на кредита</span><b>" + money(r2(L)) + " €</b></div>" +
          '<div class="big"><span>Месечна вноска</span><b>' + money(r2(pay)) + " €</b></div>" +
          "<div><span>Обща сума за връщане</span><b>" + money(r2(pay * m)) + " €</b></div><div><span>Обща лихва</span><b>" + money(r2(pay * m - L)) + " €</b></div>";
      }
      res.innerHTML = h;
    }
    run(); if (ctx.body) { if (!ctx.body._calcRun) ctx.body.addEventListener("input", function () { ctx.body._calcRun(); }); ctx.body._calcRun = run; }
    return run;
  }
  /* agency commission block of a deal: buyer % (1–50), seller by % / € per m² over the price / fixed € on top,
     VAT as a button with a dropdown, paid parts with check circles that come off the total */
  var CM_SM = [["pct", "% Ком."], ["sqm", "Цена на кв.м."], ["eur", "Горница в €"]];
  var CM_VAT = [[0, "Без ДДС"], [9, "ДДС 9%"], [20, "ДДС 20%"]];
  function cmPcts() { var a = [["", "—"]]; for (var i = 0.5; i <= 10; i += 0.5) a.push([String(i), String(i).replace(".", ",") + " %"]); for (var j = 11; j <= 50; j++) a.push([String(j), j + " %"]); return a; }
  function cmNorm(d) {
    d = d || {}; var o = { cb: d.comm_buyer_pct, sm: d.comm_seller_mode || "pct", sv: d.comm_seller_val, area: d.area, vat: d.vat == null ? 0 : d.vat, pb: d.paid_buyer, ps: d.paid_seller };
    if (d.comm_buyer_pct == null && d.comm_seller_val == null && d.commission_pct) {
      if (/Продавача|Наемодателя/.test(d.comm_from || "")) o.sv = d.commission_pct; else o.cb = d.commission_pct;
      if (d.paid) o.pb = d.paid;
    }
    return o;
  }
  function cmCalc(price, o) {
    var P = Number(price) || 0, n = function (v) { v = Number(v); return isNaN(v) ? 0 : v; };
    var b = P * n(o.cb) / 100, s = o.sm === "sqm" ? n(o.sv) * n(o.area) : o.sm === "eur" ? n(o.sv) : P * n(o.sv) / 100;
    var net = b + s, vat = net * n(o.vat) / 100, k = 1 + n(o.vat) / 100;
    var paid = Math.min(n(o.pb), b * k) + Math.min(n(o.ps), s * k);
    return { buyer: b, seller: s, net: net, vat: vat, gross: net + vat, paid: paid, left: Math.max(0, net + vat - paid), k: k };
  }
  function commTotal(d) { if (d && d.comm_total != null) return Number(d.comm_total) || 0; return d && d.amount && d.commission_pct ? d.amount * d.commission_pct / 100 : 0; }
  function commHtml(d) {
    var o = cmNorm(d), vatT = (CM_VAT.filter(function (x) { return x[0] === Number(o.vat); })[0] || CM_VAT[0])[1];
    var pay = function (k, t) { return '<div class="cm-pay" data-k="' + k + '"><button type="button" class="cm-chk" data-chk="' + k + '" aria-label="Платено изцяло – ' + t + '"></button>' +
      '<div class="cm-pt"><b>' + t + '</b><span id="cm-' + k + '-due">—</span></div><label class="cm-in"><small>Взето (€)</small><input class="in" id="cm-p' + k + '" type="number" inputmode="decimal" value="' + esc(k === "b" ? (o.pb == null ? "" : o.pb) : (o.ps == null ? "" : o.ps)) + '" placeholder="0"></label></div>'; };
    return group("Комисионна за агенцията", "coins", "nd/ph09.jpg",
      fld({ id: "cm-cb", label: "Комисионна от купувача", icon: "user", type: "select", value: o.cb == null ? "" : String(Number(o.cb)), options: cmPcts() }) +
      fld({ id: "cm-sm", label: "Комисионна от продавача", icon: "user-round", type: "select", value: o.sm, options: CM_SM }) +
      fld({ id: "cm-sv", label: "Стойност", icon: "coins", value: o.sv, type: "number", step: "0.01" }) +
      fld({ id: "cm-area", label: "Площ (м²)", icon: "house", value: o.area, type: "number" }) +
      '<div class="ef wide cm-vatw"><input type="hidden" id="cm-vat" value="' + esc(o.vat) + '"><button type="button" class="cm-vat" id="cm-vatb" aria-haspopup="true" aria-expanded="false">' + ic("landmark") + '<span>' + esc(vatT) + '</span>' + ic("chev-d") + '</button>' +
      '<div class="cm-menu" id="cm-vatm" hidden>' + CM_VAT.map(function (x) { return '<button type="button" data-vat="' + x[0] + '">' + x[1] + "</button>"; }).join("") + "</div></div>" +
      '<div class="wide cm-pays">' + pay("b", "От купувача") + pay("s", "От продавача") + "</div>" +
      '<div class="ndres wide" id="cm-res"></div>', { lw: 170 });
  }
  function commRead(ctx) {
    var n = function (id) { var v = ctx.num(id); return v == null || isNaN(v) ? null : v; };
    return { cb: n("cm-cb"), sm: ctx.get("cm-sm") || "pct", sv: n("cm-sv"), area: n("cm-area"), vat: n("cm-vat") || 0, pb: n("cm-pb"), ps: n("cm-ps") };
  }
  /* fields to store on the deal (old commission_pct / paid kept in sync for the summary screens) */
  function commSave(ctx, price) {
    var o = commRead(ctx), r = cmCalc(price, o);
    return { comm_buyer_pct: o.cb, comm_seller_mode: o.sm, comm_seller_val: o.sv, area: o.area, vat: o.vat, paid_buyer: o.pb, paid_seller: o.ps,
      comm_total: Math.round(r.net * 100) / 100, comm_gross: Math.round(r.gross * 100) / 100, paid: Math.round(r.paid * 100) / 100,
      commission_pct: price ? Math.round(r.net / price * 10000) / 100 : null, comm_from: o.cb && r.seller ? "Двете страни" : r.seller ? "Продавача" : o.cb ? "Купувача" : "" };
  }
  function commBind(ctx, priceId) {
    var q = ctx.q, body = ctx.body, r2 = function (x) { return Math.round(x * 100) / 100; };
    var LBL = { pct: "Комисионна от продавача (%)", sqm: "Горница за нас на кв.м. (€/м²)", eur: "Горница (€)" };
    function run() {
      var res = q("cm-res"); if (!res) return;
      var o = commRead(ctx), P = ctx.num(priceId) || 0, r = cmCalc(P, o);
      var lab = q("cm-sv") && q("cm-sv").parentNode.querySelector("label"); if (lab) lab.lastChild.nodeValue = LBL[o.sm];
      var af = q("cm-area") && q("cm-area").closest(".ef"); if (af) af.style.display = o.sm === "sqm" ? "" : "none";
      [["b", r.buyer], ["s", r.seller]].forEach(function (x) {
        var due = x[1] * r.k, got = ctx.num("cm-p" + x[0]) || 0, el = q("cm-" + x[0] + "-due"), ch = body.querySelector('[data-chk="' + x[0] + '"]');
        if (el) el.textContent = due ? money(r2(due)) + " €" + (got > 0 && got < due ? " · остават " + money(r2(due - got)) + " €" : "") : "—";
        if (ch) ch.className = "cm-chk" + (due && got >= due - 0.005 ? " on" : got > 0 ? " half" : "");
      });
      var t = function (l, v, c) { return "<div" + (c ? ' class="' + c + '"' : "") + "><span>" + l + "</span><b>" + money(r2(v)) + " €</b></div>"; };
      res.innerHTML = t("Комисионна общо", r.net) + (o.vat ? t("ДДС " + o.vat + "%", r.vat) : "") +
        (o.vat ? t("Общо с ДДС", r.gross) : "") + t("Платено", r.paid) + t("Остава за плащане", r.left, "big");
    }
    body._cmRun = run;
    if (body._cmBound) { run(); return run; } body._cmBound = 1;
    body.addEventListener("input", function () { if (body._cmRun) body._cmRun(); }); body.addEventListener("change", function () { if (body._cmRun) body._cmRun(); });
    body.addEventListener("click", function (e) { if (!q("cm-res")) return;
      var vb = e.target.closest("#cm-vatb"), vo = e.target.closest("[data-vat]"), ch = e.target.closest("[data-chk]"), m = q("cm-vatm");
      if (vb) { e.preventDefault(); m.hidden = !m.hidden; vb.setAttribute("aria-expanded", String(!m.hidden)); return; }
      if (vo) { e.preventDefault(); q("cm-vat").value = vo.getAttribute("data-vat"); q("cm-vatb").querySelector("span").textContent = vo.textContent; m.hidden = true; q("cm-vatb").setAttribute("aria-expanded", "false"); run(); return; }
      if (ch) {
        e.preventDefault(); var k = ch.getAttribute("data-chk"), r = cmCalc(ctx.num(priceId) || 0, commRead(ctx)), due = r2((k === "b" ? r.buyer : r.seller) * r.k), inp = q("cm-p" + k);
        inp.value = ch.classList.contains("on") ? "" : (due || ""); run(); return;
      }
      if (m && !m.hidden && !e.target.closest(".cm-vatw")) m.hidden = true;
    });
    run(); return run;
  }

  var propertyMenu = [
    ["crm-imoti.html", "Всички имоти", "home"],
    ["crm-naemi.html", "Управление на наеми", "key"],
    ["crm-imoti.html#archive", "Архив имоти", "archive"],
    ["crm-nc.html", "Ново строителство", "building"]
  ];
  function currentPropertyLink() {
    var page = location.pathname.split("/").pop();
    return page === "crm-imoti.html" && location.hash === "#archive" ? page + "#archive" : page;
  }
  function syncPropertyLinks() {
    var current = currentPropertyLink();
    document.querySelectorAll("#ndside .sb-subi, #nd-mimo a").forEach(function (a) {
      a.classList.toggle("on", a.getAttribute("href") === current);
    });
  }
  function changePropertyView(e, href) {
    if (href === "crm-naemi.html" && location.pathname.endsWith("/crm-naemi.html")) {
      e.preventDefault();
      e.stopPropagation();
      window.dispatchEvent(new CustomEvent("nd-rentals-list"));
      return true;
    }
    if (!/crm-imoti\.html$/.test(location.pathname) || (href !== "crm-imoti.html" && href !== "crm-imoti.html#archive")) return false;
    e.preventDefault();
    e.stopPropagation();
    var archive = href === "crm-imoti.html#archive", hash = archive ? "#archive" : "";
    if (location.hash !== hash) history.pushState(history.state, "", location.pathname + location.search + hash);
    syncPropertyLinks();
    window.dispatchEvent(new CustomEvent("nd-property-view", {detail: archive ? "archive" : "all"}));
    return true;
  }
  function visitProperty(e, href) {
    if (changePropertyView(e, href)) return;
    if (typeof window.goTo === "function" && href.indexOf("#") < 0) window.goTo(href); else location.href = href;
  }
  function propertyItems() {
    return propertyMenu.map(function (row) {
      return { key: row[2], title: row[1], run: function (e) { visitProperty(e, row[0]); } };
    });
  }
  window.addEventListener("popstate", syncPropertyLinks);
  window.addEventListener("hashchange", syncPropertyLinks);

  /* ---------- desktop: the bottom menu becomes a side panel on the left ---------- */
  var RAIL = 112;
  function sideRail() {
    var root = document.documentElement, dock = document.getElementById("dock");
    if (!dock) return;
    var side = document.getElementById("ndside");
    var dockNav = dock.querySelector(".nav"), phoneDock = matchMedia("(max-width:767px)");
    function showCurrentDockItem() {
      if (!phoneDock.matches || !dockNav || !dockNav.clientWidth || dockNav.scrollWidth <= dockNav.clientWidth) return;
      var current = dockNav.querySelector('.nv[aria-current="page"], .nv.on');
      if (!current) return;
      var row = dockNav.getBoundingClientRect(), item = current.getBoundingClientRect();
      if (item.left < row.left || item.right > row.right) {
        dockNav.scrollLeft += item.left - row.left - (row.width - item.width) / 2;
      }
    }
    function build() {
      if (side) return side;
      side = document.createElement("aside"); side.id = "ndside"; side.setAttribute("aria-label", "Меню");
      var logo = document.querySelector(".logo-img, img.logo") || null;
      var top = document.createElement("a"); top.className = "sb-logo"; top.href = "/"; top.title = "Към сайта";
      top.innerHTML = '<img src="' + (logo ? logo.getAttribute("src") : "assets/logo-v2.png") + '" alt="Недвижими Имоти Надежда">';
      side.appendChild(top);
      var nav = document.createElement("nav"); nav.className = "sb-nav"; nav.setAttribute("aria-label", "Основна навигация");
      [].forEach.call(dock.querySelectorAll(".nv"), function (b) {
        var c = b.cloneNode(true); c.classList.add("sb-i");
        /* „Имоти“ е падащо меню: Всички имоти · Управление на наеми · Архив имоти · Ново строителство */
        if (c.getAttribute("data-nav") === "Имоти" || /crm-imoti\.html/.test(c.getAttribute("data-href") || "")) {
          var grp = document.createElement("div"); grp.className = "sb-grp";
          var here = /crm-(imoti|naemi|nc)\.html/.test(location.pathname);
          c.removeAttribute("data-href"); c.setAttribute("aria-expanded", here ? "true" : "false"); c.classList.add("sb-dd");
          c.insertAdjacentHTML("beforeend", '<svg class="sb-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>');
          var sub = document.createElement("div"); sub.className = "sb-sub"; sub.hidden = !here;
          var cur = currentPropertyLink();
          var SI = { building: '<path d="M3 21h18M5 21V3h10v18m0-14h4v14M8 7h1m2 0h1m-4 4h1m2 0h1m-4 4h1m2 0h1"/>', home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>', key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>', archive: '<rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4"/>' };
          propertyMenu.forEach(function (o) {
            var a = document.createElement("a"); a.className = "sb-subi" + (cur === o[0] ? " on" : ""); a.href = o[0];
            a.innerHTML = '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + SI[o[2]] + "</svg><span>" + o[1] + "</span>";
            a.addEventListener("click", function (e) {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) changePropertyView(e, o[0]);
            });
            sub.appendChild(a);
          });
          c.addEventListener("click", function (e) { e.preventDefault(); e.stopPropagation(); var open = sub.hidden; sub.hidden = !open; c.setAttribute("aria-expanded", open ? "true" : "false"); }, true);
          grp.appendChild(c); grp.appendChild(sub); nav.appendChild(grp); return;
        }
        nav.appendChild(c);
      });
      side.appendChild(nav);
      var foot = document.createElement("div"); foot.className = "sb-foot";
      foot.innerHTML = '<button type="button" class="sb-ted" data-ted title="Тед Асистент"><img src="assets/ash-bot.png" alt=""><span>Тед</span></button>';
      side.appendChild(foot);
      document.body.appendChild(side);
      if (window.NDLux && window.NDLux.rail) window.NDLux.rail(side);
      side.addEventListener("click", function (e) { if (e.target.closest("[data-ted]") && window.NDAsh) { e.preventDefault(); NDAsh.open(); } });
      /* warm the next pages while the pointer is over the menu */
      side.addEventListener("mouseover", function (e) { var b = e.target.closest(".nv[data-href]"); if (!b || b._pf || navigator.connection?.saveData || /(^|-)2g/.test(navigator.connection?.effectiveType || "")) return; b._pf = 1; var l = document.createElement("link"); l.rel = "prefetch"; l.href = b.getAttribute("data-href"); document.head.appendChild(l); });
      return side;
    }
    function apply() {
      var desk = root.clientWidth >= 1024 && root.clientWidth / innerHeight >= 1.2;
      var was = window.NDRAIL || 0;
      /* ширината идва от референцията (151 px при 1536×1024) и се мащабира с екрана – crm-lux.js */
      window.NDRAIL = desk ? (window.NDLux ? window.NDLux.railWidth() : RAIL) : 0;
      root.style.setProperty("--rail", window.NDRAIL + "px");
      if (window.NDLux) root.style.setProperty("--lxu", window.NDLux.unit("desk") + "px");
      root.classList.toggle("rail", desk);
      if (desk) build();
      if (was !== window.NDRAIL) dispatchEvent(new Event("resize"));
    }
    apply(); showCurrentDockItem();
    addEventListener("resize", apply);
    phoneDock.addEventListener("change", showCurrentDockItem);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", sideRail); else sideRail();

  /* ---------- телефон/таблет: „Имоти“ в долното меню отваря същото меню като на компютър
     (Всички имоти · Управление на наеми · Архив имоти · Ново строителство), вдигнато над дока ---------- */
  (function mobImoti() {
    var pop = null, back = null;
    var SI = { building: '<path d="M3 21h18M5 21V3h10v18m0-14h4v14M8 7h1m2 0h1m-4 4h1m2 0h1m-4 4h1m2 0h1"/>', home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>', key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>', archive: '<rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4"/>' };
    function css() {
      if (document.getElementById("nd-mimo-css")) return;
      var st = document.createElement("style"); st.id = "nd-mimo-css";
      st.textContent = "#nd-mimo-back{position:fixed;inset:0;z-index:9998;background:rgba(20,2,6,.28);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px)}" +
        "#nd-mimo{position:fixed;left:50%;transform:translateX(-50%);z-index:9999;width:min(92vw,440px);padding:10px;border-radius:26px;display:flex;flex-direction:column;gap:8px;" +
        "background:linear-gradient(180deg,rgba(110,14,32,.86),rgba(58,4,14,.9));-webkit-backdrop-filter:blur(22px) saturate(1.3);backdrop-filter:blur(22px) saturate(1.3);" +
        "box-shadow:0 0 0 1.5px rgba(246,212,142,.85),0 0 0 4px rgba(255,235,190,.25),0 0 26px rgba(240,196,110,.55),0 22px 44px rgba(20,0,6,.55);animation:ndMimo .18s ease-out}" +
        "@keyframes ndMimo{from{opacity:0;transform:translate(-50%,14px)}to{opacity:1;transform:translate(-50%,0)}}" +
        "#nd-mimo a{display:flex;align-items:center;gap:14px;min-height:58px;padding:0 18px;border-radius:18px;font:700 19px/1.1 system-ui,-apple-system,'Segoe UI',sans-serif;color:#fff3dc;text-decoration:none;" +
        "background:linear-gradient(180deg,rgba(255,236,200,.16),rgba(255,236,200,.04));box-shadow:inset 0 0 0 1px rgba(246,212,142,.35)}" +
        "#nd-mimo a.on{color:#3b0a0e;background:linear-gradient(180deg,#fff4d2,#f2cf7c);box-shadow:inset 0 0 0 1.5px #e6bf5b,0 0 16px rgba(246,212,142,.65)}" +
        "#nd-mimo a svg{flex:none;width:26px;height:26px;color:#f8d777}#nd-mimo a.on svg{color:#7b1020}#nd-mimo a:active{filter:brightness(.88)}";
      document.head.appendChild(st);
    }
    function close() { if (pop) { pop.remove(); pop = null; } if (back) { back.remove(); back = null; } }
    function open() {
      css(); close();
      var dock = document.getElementById("dock"), r = dock ? dock.getBoundingClientRect() : { top: innerHeight };
      var cur = currentPropertyLink();
      back = document.createElement("div"); back.id = "nd-mimo-back"; back.addEventListener("click", close);
      pop = document.createElement("nav"); pop.id = "nd-mimo"; pop.setAttribute("aria-label", "Имоти");
      pop.style.bottom = (Math.max(0, innerHeight - r.top) + 12) + "px";
      propertyMenu.forEach(function (o) {
        var a = document.createElement("a"); a.href = o[0]; if (cur === o[0]) a.className = "on";
        a.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + SI[o[2]] + "</svg><span>" + o[1] + "</span>";
        a.addEventListener("click", function (e) {
          e.preventDefault(); e.stopPropagation(); close();
          visitProperty(e, o[0]);
        });
        pop.appendChild(a);
      });
      document.body.appendChild(back); document.body.appendChild(pop);
    }
    window.addEventListener("click", function (e) {
      if (!e.target || !e.target.closest || window.NDRAIL) return;
      var b = e.target.closest("#dock .nv");
      if (!b || (b.getAttribute("data-nav") !== "Имоти" && !/crm-imoti\.html/.test(b.getAttribute("data-href") || ""))) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (pop) close(); else open();
    }, true);
    addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });
    addEventListener("resize", function () { if (window.NDRAIL) close(); });
  })();

  /* ---------- premium drop-down menus: glass list for every <select>; scroll inside does not close it ---------- */
  (function () {
    if (window.NDMenuClose) return;
    var box = null, sel = null, items = [], hl = -1, anchor = null;
    function skipNative(s) { return s.multiple || s.size > 1 || s.disabled || s.dataset.native != null; }
    function inside(root, t) {
      if (!root || !t) return false;
      if (t === root) return true;
      if (t.nodeType === 3) t = t.parentElement;
      return t && t.nodeType === 1 && root.contains(t);
    }
    function unbind() {
      document.removeEventListener("pointerdown", onDoc, true);
      window.removeEventListener("keydown", keys, true);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
      if (window.visualViewport) {
        visualViewport.removeEventListener("resize", onMove);
        visualViewport.removeEventListener("scroll", onMove);
      }
    }
    function closeMenu() {
      unbind();
      if (box) { box.remove(); box = null; }
      if (sel) { sel.classList.remove("ndm-open"); }
      sel = null; items = []; hl = -1; anchor = null;
    }
    function onDoc(e) { if (box && !inside(box, e.target) && e.target !== sel && !(sel && sel.contains(e.target))) closeMenu(); }
    function onMove(e) {
      if (!box) return;
      if (e && e.target && inside(box, e.target)) return;
      if (anchor) place(anchor);
    }
    function place(a) {
      var r = a.getBoundingClientRect(), vw = innerWidth, vh = innerHeight, w = Math.max(220, Math.min(r.width, 420)), h = box.offsetHeight;
      var left = Math.min(Math.max(8, r.left), vw - w - 8), below = vh - r.bottom - 10, top;
      if (h <= below || below >= r.top - 10) { top = r.bottom + 6; box.style.maxHeight = Math.min(520, Math.max(120, below)) + "px"; box.classList.remove("up"); }
      else { top = Math.max(8, r.top - 6 - Math.min(h, r.top - 16)); box.style.maxHeight = Math.min(520, Math.max(120, r.top - 16)) + "px"; box.classList.add("up"); }
      box.style.left = left + "px"; box.style.top = top + "px"; box.style.width = w + "px";
    }
    function pick(i) {
      var o = items[i], s0 = sel;
      if (!o || o.disabled || !s0) return;
      var v = o.value, changed = s0.value !== v;
      s0.value = v; closeMenu();
      if (changed) { s0.dispatchEvent(new Event("input", { bubbles: true })); s0.dispatchEvent(new Event("change", { bubbles: true })); }
    }
    function render(q) {
      var list = box.querySelector(".ndm-l"); list.innerHTML = ""; items = []; hl = -1;
      var ql = (q || "").toLowerCase(), groups = sel.querySelectorAll("optgroup"), any = false, subs = {};
      function add(o) {
        if (o.hidden) return;
        var t = o.textContent.trim();
        if (ql && t.toLowerCase().indexOf(ql) < 0) return;
        var b = document.createElement("button"); b.type = "button"; b.textContent = t || "—";
        if (o.disabled) b.disabled = true;
        if (o.selected) b.classList.add("on");
        b.setAttribute("data-i", items.length); b.setAttribute("role", "option");
        /* опция с data-sub: стои в подменю, което пада при натискане на реда-родител (data-label = името вътре в подменюто) */
        var sub = !ql && o.getAttribute("data-sub"), host = list;
        if (sub) {
          if (!subs[sub]) {
            var pb = document.createElement("button"); pb.type = "button"; pb.className = "ndm-p"; pb.textContent = sub; pb.setAttribute("aria-expanded", "false");
            var sb = document.createElement("div"); sb.className = "ndm-s"; sb.hidden = true; list.appendChild(pb); list.appendChild(sb); subs[sub] = { p: pb, s: sb };
          }
          host = subs[sub].s; b.textContent = o.getAttribute("data-label") || t;
          if (o.selected) { subs[sub].s.hidden = false; subs[sub].p.classList.add("open", "has"); subs[sub].p.setAttribute("aria-expanded", "true"); }
        }
        items.push(o); host.appendChild(b); any = true;
      }
      if (groups.length) { [].forEach.call(sel.children, function (c) { if (c.tagName === "OPTGROUP") { var g = document.createElement("div"); g.className = "ndm-g"; g.textContent = c.label; list.appendChild(g); [].forEach.call(c.children, add); } else add(c); }); }
      else [].forEach.call(sel.options, add);
      /* select с data-free: написаното в търсачката може да се използва направо (напр. име на клиент, който не е в списъка) */
      var fq = (q || "").trim();
      if (sel.dataset.free != null && fq) { var fb = document.createElement("button"); fb.type = "button"; fb.className = "ndm-free"; fb.textContent = "Напиши: " + fq; fb.setAttribute("data-free", fq); list.appendChild(fb); }
      else if (!any) { var e = document.createElement("div"); e.className = "ndm-g"; e.textContent = "Няма съвпадения"; list.appendChild(e); }
      var on = list.querySelector("button.on"); if (on) hl = btns().indexOf(on);
    }
    function btns() { return [].filter.call(box.querySelectorAll("button[data-i],button.ndm-p,button.ndm-free"), function (b) { return b.offsetParent !== null; }); }
    function toggleSub(pb) { var sb = pb.nextElementSibling; if (!sb) return; sb.hidden = !sb.hidden; pb.classList.toggle("open", !sb.hidden); pb.setAttribute("aria-expanded", sb.hidden ? "false" : "true"); if (anchor) place(anchor); }
    function freeText(t) { var s0 = sel; t = String(t || "").trim(); if (!s0 || !t) return; closeMenu(); s0.dispatchEvent(new CustomEvent("nd-free", { bubbles: true, detail: { text: t } })); }
    function act(b) { if (!b) return; if (b.classList.contains("ndm-p")) toggleSub(b); else if (b.classList.contains("ndm-free")) freeText(b.getAttribute("data-free")); else pick(+b.getAttribute("data-i")); }
    function mark(n) {
      var bs = btns(); if (!bs.length) return;
      n = Math.max(0, Math.min(bs.length - 1, n));
      [].forEach.call(bs, function (b) { b.classList.remove("hl"); });
      bs[n].classList.add("hl"); hl = n;
      bs[n].scrollIntoView({ block: "nearest" });
      var typing = document.activeElement && document.activeElement.closest && document.activeElement.closest(".ndm-q");
      if (!typing) try { bs[n].focus({ preventScroll: true }); } catch (e) {}
    }
    function keys(e) {
      if (!box) return;
      var k = e.key;
      var typing = e.target && e.target.closest && e.target.closest(".ndm-q");
      if (typing && k !== "ArrowDown" && k !== "ArrowUp" && k !== "Enter" && k !== "Escape" && k !== "Home" && k !== "End") return;
      if (k !== "ArrowDown" && k !== "ArrowUp" && k !== "Enter" && k !== "Escape" && k !== "Home" && k !== "End") return;
      var bs = btns(); if (!bs.length && k !== "Escape") return;
      e.preventDefault(); e.stopPropagation();
      if (k === "Escape") { e.stopImmediatePropagation(); var s0 = sel; closeMenu(); if (s0) s0.focus(); return; }
      var cur = hl; if (cur < 0) cur = [].findIndex.call(bs, function (b) { return b.classList.contains("on"); }); if (cur < 0) cur = 0;
      if (k === "ArrowDown") mark(cur + 1);
      else if (k === "ArrowUp") mark(cur - 1);
      else if (k === "Home") mark(0);
      else if (k === "End") mark(bs.length - 1);
      else if (k === "Enter") act(bs[Math.max(0, cur)]);
    }
    function openMenu(s, a) {
      closeMenu(); sel = s; sel.classList.add("ndm-open"); anchor = a;
      box = document.createElement("div"); box.className = "ndmenu"; box.setAttribute("role", "listbox"); box.tabIndex = -1;
      var free = sel.dataset.free != null, many = (sel.options.length > 8 && sel.dataset.nosearch == null) || free;
      box.innerHTML = (many ? '<div class="ndm-q"><input type="text" placeholder="' + esc(free && sel.dataset.free ? sel.dataset.free : "Търси…") + '" aria-label="Търси в списъка"></div>' : "") + '<div class="ndm-l"></div>';
      document.body.appendChild(box); render("");
      box.addEventListener("click", function (e) { var b = e.target.closest("button[data-i],button.ndm-p,button.ndm-free"); if (b) act(b); });
      box.addEventListener("wheel", function (e) { e.stopPropagation(); }, { passive: true });
      box.addEventListener("touchmove", function (e) { e.stopPropagation(); }, { passive: true });
      var qi = box.querySelector(".ndm-q input"); if (qi) { qi.addEventListener("input", function () { render(qi.value); mark(hl >= 0 ? hl : 0); }); }
      place(anchor);
      var on = box.querySelector("button.on"); if (on) { hl = btns().indexOf(on); on.classList.add("hl"); on.scrollIntoView({ block: "center" }); }
      setTimeout(function () {
        if (!box || sel !== s) return;
        var focusEl = qi || box.querySelector("button.hl, button.on, button");
        if (focusEl) try { focusEl.focus({ preventScroll: true }); } catch (err) { try { box.focus(); } catch (e2) {} }
        else try { box.focus({ preventScroll: true }); } catch (e3) {}
      }, 0);
      document.addEventListener("pointerdown", onDoc, true);
      window.addEventListener("keydown", keys, true);
      window.addEventListener("resize", onMove);
      window.addEventListener("scroll", onMove, true);
      if (window.visualViewport) {
        visualViewport.addEventListener("resize", onMove);
        visualViewport.addEventListener("scroll", onMove);
      }
    }
    var ANCH = ".fld, .selw, .dsw, .w, .ef, .ndl-sel > div, .input-wrap, .city-select, .chip, .v3-sel, .r-sel, .o-city, .fs, .f, .search-field, .has-display, .sort-control, .landing-search";
    // A finger or pen can start a pan on the field. Only a completed tap opens it.
    // Keep mouse and synthetic pointerdown (city search and construction menu) synchronous.
    var tap = null;
    function toggle(s) {
      if (box && sel === s) { closeMenu(); return; }
      openMenu(s, s.closest(ANCH) || s);
    }
    function cancelTap() { tap = null; }
    function moved(e) {
      return Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 8;
    }
    document.addEventListener("pointerdown", function (e) {
      cancelTap(); // another contact, including a second finger outside the field
      var s = e.target.closest && e.target.closest("select");
      if (!s || skipNative(s) || e.button) return;
      e.preventDefault(); // suppress the OS picker, not touch scrolling
      if (e.pointerType === "touch" || e.pointerType === "pen") {
        if (e.isPrimary !== false) tap = { id:e.pointerId, x:e.clientX, y:e.clientY, field:s };
      } else toggle(s);
    }, true);
    document.addEventListener("pointermove", function (e) {
      if (tap && e.pointerId === tap.id && moved(e)) cancelTap();
    }, { capture:true, passive:true });
    document.addEventListener("pointercancel", cancelTap, true);
    window.addEventListener("scroll", cancelTap, { capture:true, passive:true });
    window.addEventListener("blur", cancelTap);
    document.addEventListener("pointerup", function (e) {
      if (!tap || e.pointerId !== tap.id) return;
      var s = tap.field, activate = !moved(e) && s.isConnected && !skipNative(s) && inside(s, e.target);
      cancelTap();
      if (activate) toggle(s);
    }, true);
    document.addEventListener("click", function (e) {
      // WebKit can still emit a compatibility click after pointerup.
      var s = e.target.closest && e.target.closest("select");
      if (s && !skipNative(s) && e.detail > 0) e.preventDefault();
    }, true);
    document.addEventListener("keydown", function (e) {
      var s = document.activeElement;
      if (s && s.tagName === "SELECT" && !skipNative(s) && (e.key === "Enter" || e.key === " " || (e.altKey && e.key === "ArrowDown") || e.key === "ArrowDown")) {
        e.preventDefault();
        openMenu(s, s.closest(ANCH) || s);
      }
    });
    window.NDMenuClose = closeMenu;
  })();
  function brokerPassword(card) {
    card = card || {};
    var ctx;
    return open({
      title: "Смяна на парола", icon: "lock", inline: false, saveText: "Смени паролата", focus: false,
      html: '<div class="wide ndempty">' + esc(card.name || "Моят профил") + '</div>' + group("Нова парола за вход в CRM", "lock", null,
        fld({ id: "bp-new", label: "Нова парола", type: "password", wide: true }) +
        fld({ id: "bp-confirm", label: "Потвърди паролата", type: "password", wide: true }), { one: true }),
      required: ["bp-new", "bp-confirm"],
      ready: function (x) { ctx = x; ["bp-new", "bp-confirm"].forEach(function (id) { x.q(id).autocomplete = "new-password"; x.q(id).maxLength = 128; x.q(id).minLength = 8; }); },
      validate: function () {
        var pw = ctx.q("bp-new").value;
        if (pw.length < 8 || pw.length > 128) return "Паролата трябва да е между 8 и 128 символа.";
        if (pw !== ctx.q("bp-confirm").value) return "Двете пароли не съвпадат.";
      },
      onSave: function () {
        var pw = ctx.q("bp-new").value;
        return window.ND.token().then(function (token) {
          if (!token) throw Error("Влезте отново в CRM.");
          return fetch("/api/register", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: JSON.stringify({ action: "broker-password", brokerId: card.id || "", password: pw }) });
        }).then(function (r) { return r.json().then(function (j) { if (!r.ok || !j.ok) throw Error(j.error || "Паролата не е сменена."); return j; }); }).then(function (j) {
          if (ctx.isCurrent()) ctx.q("bp-new").value = ctx.q("bp-confirm").value = "";
          window.ND.say(j.message);
        });
      },
      onClose: function () { if (W) [].forEach.call(W.querySelectorAll('input[type="password"]'), function (el) { el.value = ""; }); }
    });
  }
  window.NDUI = { propertyItems: propertyItems, brokerPassword: brokerPassword, inlineHost: setInlineHost, detachInline: detachInline, viewGroup: viewGroup, editGroup: editGroup, viewAll: viewAll, valText: valText, commHtml: commHtml, commBind: commBind, commSave: commSave, commTotal: commTotal, calcHtml: calcHtml, calcBind: calcBind, open: open, close: close, fld: fld, section: section, row: row, esc: esc, ic: ic, img: img, money: money, bgDate: bgDate, bgDateTime: bgDateTime, boot: boot, bank: bank, group: group, filebox: filebox };
})();

/* ---------- 5.9 Дати: навсякъде дд.мм.гггг и стъклен календар на български (вместо системния mm/dd/yyyy) ----------
   Полето остава <input type="date"> със същата стойност (гггг-мм-дд) за кода; показва се само български вид. */
(function () {
  "use strict";
  if (window.NDDate) return;
  var MON = ["Януари", "Февруари", "Март", "Април", "Май", "Юни", "Юли", "Август", "Септември", "Октомври", "Ноември", "Декември"];
  var DOW = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Нд"];
  var css =
    ".nd-dw{position:relative;display:block;min-width:0}" +
    ".nd-dw>input[type=date]{color:transparent!important;-webkit-text-fill-color:transparent;caret-color:transparent;cursor:pointer}" +
    ".nd-dw>input[type=date]::-webkit-calendar-picker-indicator{opacity:0;cursor:pointer}" +
    ".nd-dw>input[type=date]::-webkit-datetime-edit{opacity:0}" +
    ".nd-dw>.nd-dv{position:absolute;left:0;right:0;top:0;bottom:0;display:flex;align-items:center;gap:10px;padding:0 16px 0 10px;pointer-events:none;font:inherit;font-family:var(--cond,'Roboto Condensed',Arial,sans-serif);color:#1f1111;white-space:nowrap;overflow:hidden}" +
    ".nd-dw>.nd-dv b{font-weight:700}.nd-dw>.nd-dv em{font-style:italic;color:#8c0d22;opacity:.75}" +
    ".nd-dw>.nd-dv svg{flex:none;width:1.05em;height:1.05em;margin-left:auto;color:#7b1020}" +
    "#nd-cal{position:fixed;z-index:9999;width:300px;padding:12px;border-radius:22px;font-family:'Roboto Condensed',Arial,sans-serif;color:#1f1111;user-select:none;" +
    "background:linear-gradient(180deg,rgba(255,250,244,.98),rgba(252,238,226,.98));box-shadow:0 0 0 1.5px rgba(226,176,120,.7),0 0 22px rgba(255,214,160,.9),0 16px 34px rgba(80,20,10,.32);animation:ndCalIn .16s ease}" +
    "@keyframes ndCalIn{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}" +
    "#nd-cal .h{display:flex;align-items:center;gap:6px;margin:0 0 8px;padding:6px 6px;border-radius:14px;color:#fff3dc;background:linear-gradient(100deg,#55071a,#8d1530 55%,#6a0c1f);box-shadow:inset 0 2px 3px rgba(255,170,180,.4),0 2px 0 #e6b866}" +
    "#nd-cal .h b{flex:1;text-align:center;font:700 17px/1 Georgia,'PT Serif',serif}" +
    "#nd-cal .h button{width:32px;height:32px;border:0;border-radius:50%;background:none;color:#fff3dc;font-size:20px;cursor:pointer}#nd-cal .h button:hover{background:rgba(255,255,255,.14)}" +
    "#nd-cal .g{display:grid;grid-template-columns:repeat(7,1fr);gap:3px}" +
    "#nd-cal .g i{font:700 12px/24px inherit;font-style:normal;text-align:center;color:#6b0a1c}" +
    "#nd-cal .g button{height:36px;border:0;border-radius:12px;background:none;font:400 15px/1 inherit;color:#1f1111;cursor:pointer}" +
    "#nd-cal .g button:hover{background:#f6e6d6}#nd-cal .g button.o{color:#b9a49b}" +
    "#nd-cal .g button.t{box-shadow:inset 0 0 0 1.5px #d9a95a;font-weight:700}" +
    "#nd-cal .g button.s{color:#fff;font-weight:700;background:linear-gradient(180deg,#a3213a,#6a0a1d);box-shadow:0 0 0 1.5px #edc47a,0 0 10px rgba(255,190,120,.7)}" +
    "#nd-cal .f{display:flex;gap:8px;margin-top:10px}" +
    "#nd-cal .f button{flex:1;height:36px;border-radius:18px;border:1.5px solid #e3b25e;background:linear-gradient(180deg,#fffcf9,#fbefe5);color:#6b0a1c;font:700 14px/1 inherit;cursor:pointer}" +
    "#nd-cal .f button.p{color:#fff3dc;border-color:#edc47a;background:linear-gradient(180deg,#b42446,#7a0f22 55%,#4f0716)}";
  var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
  var ICO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v4M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/></svg>';
  var D = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  var p2 = function (n) { return (n < 10 ? "0" : "") + n; };
  var iso = function (d) { return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate()); };
  function bg(v) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || ""); return m ? m[3] + "." + m[2] + "." + m[1] : ""; }
  function show(inp) {
    var dv = inp._ndv; if (!dv) return; var v = D.get.call(inp), t = bg(v);
    dv.innerHTML = (t ? "<b>" + t + "</b>" : "<em>" + (inp.getAttribute("placeholder") || "дд.мм.гггг") + "</em>") + ICO;
  }
  function wire(inp) {
    if (inp._ndw || inp.type !== "date") return; inp._ndw = 1;
    if (inp.readOnly || inp.disabled) inp.dataset.ndlock = "1"; else inp.readOnly = true; /* спира системния календар на телефона */
    var w = document.createElement("span"); w.className = "nd-dw";
    inp.parentNode.insertBefore(w, inp); w.appendChild(inp);
    var dv = document.createElement("span"); dv.className = "nd-dv"; w.appendChild(dv); inp._ndv = dv;
    try { Object.defineProperty(inp, "value", { configurable: true, get: function () { return D.get.call(this); }, set: function (v) { D.set.call(this, v); show(this); } }); } catch (e) {}
    inp.addEventListener("input", function () { show(inp); }); inp.addEventListener("change", function () { show(inp); });
    var cs = getComputedStyle(inp); dv.style.fontSize = cs.fontSize;
    show(inp);
  }
  var cal = null, cur = null, view = null;
  function close() { if (cal) { cal.remove(); cal = null; } cur = null; document.removeEventListener("pointerdown", onDoc, true); window.removeEventListener("resize", close); }
  function onDoc(e) { if (cal && !cal.contains(e.target) && !(cur && cur.parentNode && cur.parentNode.contains(e.target))) close(); }
  function setVal(v) { var i = cur; if (!i) return; i.value = v; i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })); close(); }
  function draw() {
    var y = view.getFullYear(), m = view.getMonth(), first = new Date(y, m, 1), start = (first.getDay() + 6) % 7, today = iso(new Date()), sel = cur ? D.get.call(cur) : "";
    var h = '<div class="h"><button type="button" data-n="-1" aria-label="Предишен месец">‹</button><b>' + MON[m] + " " + y + '</b><button type="button" data-n="1" aria-label="Следващ месец">›</button></div><div class="g">' + DOW.map(function (d) { return "<i>" + d + "</i>"; }).join("");
    for (var k = 0; k < 42; k++) { var d = new Date(y, m, 1 - start + k), v = iso(d); h += '<button type="button" data-v="' + v + '" class="' + (d.getMonth() !== m ? "o " : "") + (v === today ? "t " : "") + (v === sel ? "s" : "") + '">' + d.getDate() + "</button>"; }
    h += '</div><div class="f"><button type="button" data-c>Изчисти</button><button type="button" class="p" data-v="' + today + '">Днес</button></div>';
    cal.innerHTML = h;
  }
  function open(inp) {
    close(); cur = inp; var v = D.get.call(inp), m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || ""); view = m ? new Date(+m[1], +m[2] - 1, 1) : new Date(); view.setDate(1);
    cal = document.createElement("div"); cal.id = "nd-cal"; cal.setAttribute("role", "dialog"); cal.setAttribute("aria-label", "Избор на дата"); document.body.appendChild(cal); draw();
    var r = (inp.parentNode || inp).getBoundingClientRect(), W = 300, H = cal.offsetHeight, left = Math.min(Math.max(8, r.left), innerWidth - W - 8), top = r.bottom + 6;
    if (top + H > innerHeight - 8) top = Math.max(8, r.top - H - 6);
    cal.style.left = left + "px"; cal.style.top = top + "px";
    cal.addEventListener("click", function (e) {
      var n = e.target.closest("[data-n]"); if (n) { view.setMonth(view.getMonth() + (+n.getAttribute("data-n"))); draw(); return; }
      var b = e.target.closest("[data-v]"); if (b) { setVal(b.getAttribute("data-v")); return; }
      if (e.target.closest("[data-c]")) setVal("");
    });
    setTimeout(function () { document.addEventListener("pointerdown", onDoc, true); window.addEventListener("resize", close); }, 0);
  }
  function scan(root) { [].forEach.call((root || document).querySelectorAll('input[type="date"]'), wire); }
  document.addEventListener("click", function (e) {
    var w = e.target.closest && e.target.closest(".nd-dw"); if (!w) return; var inp = w.querySelector('input[type="date"]'); if (!inp || inp.disabled || inp.dataset.ndlock) return;
    e.preventDefault(); if (cal && cur === inp) { close(); return; } open(inp);
  }, true);
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && cal) { close(); return; }
    var t = e.target; if (t && t.type === "date" && t._ndw && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); open(t); }
  }, true);
  /* при отваряне на системния календар (мобилни браузъри) – спираме го, показваме нашия */
  document.addEventListener("mousedown", function (e) { var t = e.target; if (t && t.type === "date" && t._ndw) e.preventDefault(); }, true);
  var mo = new MutationObserver(function (ms) { for (var i = 0; i < ms.length; i++) for (var j = 0; j < ms[i].addedNodes.length; j++) { var n = ms[i].addedNodes[j]; if (n.nodeType === 1) { if (n.type === "date") wire(n); else if (n.querySelector) scan(n); } } });
  function boot() { scan(document); mo.observe(document.body, { childList: true, subtree: true }); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
  window.NDDate = { open: open, scan: scan };
})();
(function () {
  var s = document.createElement("script");
  s.src = "/mobile/nd-gold-ribbon.js";
  s.defer = true;
  document.head.appendChild(s);
})();

/* ---------- Филтри: сгъни/разгъни, памет по страница ---------- */
(function () {
  "use strict";
  if (window.NDFFold) return;
  var PAGE = (location.pathname.split("/").pop() || "page").split("#")[0];
  var KEY = "nd-crm-ffold:" + PAGE;
  var root = document.documentElement;
  function folded() { return root.classList.contains("nd-ffold"); }
  function save(on) {
    root.classList.toggle("nd-ffold", !!on);
    try { localStorage.setItem(KEY, on ? "1" : "0"); } catch (e) {}
    dispatchEvent(new Event("nd-ffold"));
    dispatchEvent(new Event("resize"));
  }
  var ICO = '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>';
  var CHEV = '<svg class="nd-ff-chev i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  function hasFilters() {
    return !!(document.querySelector(".ipanel .chips") || document.querySelector(".cpanel .filters") ||
      document.querySelector(".v3-filt") || document.querySelector(".v3-kfilt") || document.querySelector(".bchips") ||
      document.querySelector("#r-chips") || document.querySelector("#r-filt") || document.querySelector(".m-chips") ||
      document.querySelector(".o-city"));
  }
  function host() {
    return document.querySelector(".kdeal") || document.querySelector(".ipanel") ||
      (document.querySelector(".v3-filt") && document.querySelector(".v3-filt").parentNode) ||
      (document.querySelector(".v3-kfilt") && document.querySelector(".v3-kfilt").parentNode) ||
      document.querySelector(".btools") || document.querySelector(".otools");
  }
  function sync(b) {
    var open = !folded();
    b.setAttribute("aria-expanded", open ? "true" : "false");
    b.setAttribute("aria-label", open ? "Сгъни филтрите" : "Разгъни филтрите");
    b.classList.toggle("off", !open);
  }
  var ENABLED = false;   /* излишно падащо меню до собствените филтри на всяка страница – изключено */
  function mount() {
    if (!ENABLED || !hasFilters() || document.querySelector(".nd-ffold-btn")) return;
    var h = host(); if (!h) return;
    var b = document.createElement("button");
    b.type = "button"; b.className = "nd-ffold-btn";
    b.innerHTML = ICO + "<span>Филтри</span>" + CHEV;
    b.addEventListener("click", function (e) {
      e.preventDefault(); e.stopPropagation();
      if (window.NDMenuClose) try { window.NDMenuClose(); } catch (err) {}
      save(!folded()); sync(b);
    });
    sync(b);
    if (h.classList.contains("ipanel")) {
      var more = h.querySelector(".i-more");
      if (more) {
        var wrap = document.createElement("div"); wrap.className = "nd-ff-pair";
        more.parentNode.insertBefore(wrap, more); wrap.appendChild(b); wrap.appendChild(more);
      } else h.appendChild(b);
    } else if (h.classList.contains("kdeal") || h.classList.contains("otools") || h.classList.contains("btools")) {
      h.appendChild(b);
    } else {
      var filt = h.querySelector(".v3-filt, .v3-kfilt");
      if (filt) h.insertBefore(b, filt); else h.insertBefore(b, h.firstChild);
    }
  }
  function boot() { mount(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
  window.NDFFold = { save: save, folded: folded };
})();

/* ---------- Клавиатура и скрол за статус / .o-pop / VAT менюта ---------- */
(function () {
  "use strict";
  function items(b) {
    if (b.classList.contains("o-pop")) return b.querySelectorAll("li[role=option], li[data-c]");
    return b.querySelectorAll("button:not([disabled])");
  }
  function current() {
    return document.querySelector(".pm-smenu, .o-pop:not([hidden]), .cm-menu:not([hidden])");
  }
  function go(b, n) {
    var bs = items(b); if (!bs.length) return;
    n = Math.max(0, Math.min(bs.length - 1, n));
    [].forEach.call(bs, function (x) { x.classList.remove("hl"); });
    bs[n].classList.add("hl");
    if (bs[n].scrollIntoView) bs[n].scrollIntoView({ block: "nearest" });
    try { bs[n].focus({ preventScroll: true }); } catch (e) {}
  }
  document.addEventListener("keydown", function (e) {
    if (document.querySelector(".ndmenu")) return;
    var b = current(); if (!b) return;
    var k = e.key;
    if (k !== "ArrowDown" && k !== "ArrowUp" && k !== "Enter" && k !== "Escape" && k !== "Home" && k !== "End" && k !== " ") return;
    if (k === " " && e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
    e.preventDefault(); e.stopPropagation();
    var bs = items(b);
    if (k === "Escape") {
      if (b.classList.contains("pm-smenu")) b.remove();
      else {
        b.hidden = true;
        var t = document.querySelector("[aria-expanded='true']");
        if (t) t.setAttribute("aria-expanded", "false");
      }
      return;
    }
    var cur = [].findIndex.call(bs, function (x) { return x.classList.contains("hl") || x.classList.contains("on"); });
    if (cur < 0) cur = 0;
    if (k === "ArrowDown") go(b, cur + 1);
    else if (k === "ArrowUp") go(b, cur - 1);
    else if (k === "Home") go(b, 0);
    else if (k === "End") go(b, bs.length - 1);
    else if (k === "Enter" || k === " ") { var it = bs[Math.max(0, cur)]; if (it) it.click(); }
  }, true);
  function wire(b) {
    if (!b || b.__ndPop) return; b.__ndPop = 1;
    b.style.overscrollBehavior = "contain";
    b.addEventListener("wheel", function (e) { e.stopPropagation(); }, { passive: true });
    b.addEventListener("touchmove", function (e) { e.stopPropagation(); }, { passive: true });
    setTimeout(function () {
      var bs = items(b), on = b.querySelector(".on, .hl") || bs[0];
      if (on) go(b, [].indexOf.call(bs, on));
      else { b.tabIndex = -1; try { b.focus({ preventScroll: true }); } catch (e) {} }
    }, 0);
  }
  function scan() {
    var b = current(); if (b) wire(b);
  }
  var mo = new MutationObserver(scan);
  function start() { scan(); mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] }); }
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
})();
