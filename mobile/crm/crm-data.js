/* Imoti Nadezhda CRM — shared data layer.
   Real data lives in Supabase (project bxtxygakafwusstpptkg.supabase.co). Every CRM page loads this file,
   waits for ND.ready() (sign-in), loads its records with ND.load(kind) and writes changes with
   ND.sync(kind, array) / ND.put / ND.del. Row Level Security allows CRM staff only. */
(function () {
  "use strict";
  var URL = "https://bxtxygakafwusstpptkg.supabase.co";
  var KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJ4dHh5Z2FrYWZ3dXNzdHBwdGtnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk2NzM3MDYsImV4cCI6MjA5NTI0OTcwNn0.bf6lLdApnbICmMEyOvTOy7KEsBBeT5hCsjM_M6aElXg";
  var TABLE = {
    clients: "nd_clients", properties: "nd_properties", brokers: "nd_brokers", events: "nd_events",
    companies: "nd_companies", deals: "nd_deals", activities: "nd_activities", documents: "nd_documents", leads: "nd_leads", collected: "nd_collected", prefs: "nd_prefs", inquiries: "nd_inquiries", rentals: "nd_rentals", mail: "nd_mail", chats: "nd_chats", chatmsgs: "nd_chat_msgs", contracts: "nd_contracts"
  };
  var sb = null, session = null, readyP = null, snap = {};
  var fileUrlCache = {};
  try { fileUrlCache = JSON.parse(sessionStorage.getItem("nd-file-urls") || "{}") || {}; } catch (e) { fileUrlCache = {}; }

  function lib() {
    if (window.supabase && window.supabase.createClient) return Promise.resolve();
    /* първо собственото копие (същият домейн – работи и когато CDN е блокиран от мрежа/рекламен филтър), после два CDN адреса */
    var SRC = ["/mobile/crm/assets/vendor/supabase.js", "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js", "https://unpkg.com/@supabase/supabase-js@2.45.4/dist/umd/supabase.js"];
    return new Promise(function (ok, bad) {
      (function tryAt(i) {
        var s = document.createElement("script");
        s.src = SRC[i];
        s.onload = ok;
        s.onerror = function () { s.remove(); if (i + 1 < SRC.length) tryAt(i + 1); else bad(new Error("Няма връзка с базата. Проверете интернета.")); };
        document.head.appendChild(s);
      })(0);
    });
  }
  /* ---------- сесията никога не „изтича“ на екрана (09.12.2026) ----------
     Supabase решава дали ключът за влизане още важи по часовника на компютъра. Ако той изостава,
     ключът изтича на сървъра, без браузърът да го поднови → „JWT expired“ и празни страници.
     1) разликата сървър–компютър се смята от „iat“ на всеки нов ключ;
     2) ключът се подновява навреме по часа на сървъра (всяка минута и при връщане към страницата);
     3) ако все пак базата откаже с „JWT expired“, взима се нов ключ и заявката се повтаря веднъж. */
  var skew = 0, refreshing = null;
  try { skew = +localStorage.getItem("nd-clock-skew") || 0; } catch (e) {}
  function jwtClaims(t) { try { var p = String(t).split(".")[1].replace(/-/g, "+").replace(/_/g, "/"); while (p.length % 4) p += "="; return JSON.parse(decodeURIComponent(escape(atob(p)))); } catch (e) { return null; } }
  /* само за току-що издаден ключ (подновяване) – тогава „iat“ е часът на сървъра в момента */
  function learnSkew(s) { var c = s && jwtClaims(s.access_token); if (c && c.iat) { var d = c.iat * 1000 - Date.now(); skew = Math.abs(d) > 5000 ? d : 0; try { localStorage.setItem("nd-clock-skew", String(skew)); } catch (e) {} } }
  function serverNow() { return Date.now() + skew; }
  function forceRefresh() {
    if (!sb) return Promise.resolve(null);
    if (!refreshing) refreshing = sb.auth.refreshSession().then(function (r) { refreshing = null; var s = r && r.data && r.data.session; if (s) learnSkew(s); return s || null; }, function () { refreshing = null; return null; });
    return refreshing;
  }
  function staleSoon(s) { var c = s && jwtClaims(s.access_token); return !!(c && c.exp && c.exp * 1000 - serverNow() < 120000); }
  function keepFresh() {
    if (!sb) return Promise.resolve(null);
    return sb.auth.getSession().then(function (r) { var s = r && r.data && r.data.session; if (!s) return null; return staleSoon(s) ? forceRefresh().then(function (n) { return n || s; }) : s; }, function () { return null; });
  }
  var JWT_BAD = /jwt expired|token is expired|invalid claims|PGRST30[13]|InvalidJWT|"exp" claim/i;
  function ndFetch(input, init) {
    var url = typeof input === "string" ? input : (input && input.url) || "";
    return fetch(input, init).then(function (res) {
      if ((res.status !== 401 && res.status !== 403) || /\/auth\/v1\//.test(url) || !sb) return res;
      return res.clone().text().then(function (t) {
        if (!JWT_BAD.test(t)) return res;
        return forceRefresh().then(function (s) {
          if (!s || !s.access_token) return res;
          var h = new Headers((init && init.headers) || (input && input.headers) || {});
          h.set("Authorization", "Bearer " + s.access_token);
          return fetch(typeof input === "string" ? input : input.url, Object.assign({}, init || {}, { headers: h }));
        });
      }, function () { return res; });
    });
  }
  function client() {
    if (!sb) {
      sb = window.supabase.createClient(URL, KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "nd-crm-auth" }, global: { fetch: ndFetch } });
      sb.auth.onAuthStateChange(function (ev, s) { if (s && ev === "TOKEN_REFRESHED") learnSkew(s); });
      setInterval(keepFresh, 60000);
      document.addEventListener("visibilitychange", function () { if (!document.hidden) keepFresh(); });
      window.addEventListener("focus", function () { keepFresh(); });
    }
    return sb;
  }

  /* ---------- toast (uses the page's own #toast when present) ---------- */
  var tTimer;
  /* без интернет/база: едно кратко съобщение вместо грешки в конзолата от всяка секция */
  var offlineShown = false;
  window.addEventListener("unhandledrejection", function (e) {
    var m = String((e.reason && e.reason.message) || e.reason || "");
    if (/Няма връзка с базата|Failed to fetch|NetworkError|Load failed|network error/i.test(m)) { e.preventDefault(); if (!offlineShown) { offlineShown = true; try { say("Няма връзка с базата – проверете интернета."); } catch (x) {} setTimeout(function () { offlineShown = false; }, 15000); } }
  });
  function say(msg) {
    var t = document.getElementById("toast");
    if (!t) { t = document.createElement("div"); t.id = "nd-toast"; t.className = "nd-toast"; document.body.appendChild(t); }
    t.textContent = msg; t.classList.add("show");
    clearTimeout(tTimer); tTimer = setTimeout(function () { t.classList.remove("show"); }, 2600);
  }

  /* ---------- sign-in window (same wine / gold / cream glass look) ---------- */
  var css =
    ".nd-auth{position:fixed;inset:0;z-index:200;display:block;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:18px;background:radial-gradient(120% 90% at 50% 0%,rgba(154,26,51,.55),rgba(40,4,12,.82));-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);font-family:'Roboto Condensed',system-ui,sans-serif}" +
    ".nd-auth[hidden]{display:none}" +
    /* картата за вход с фоново изображение: вилата горе, плавно преливане към стъклен крем под полетата */
    ".nd-card{position:relative;overflow:hidden;isolation:isolate}" +
    ".nd-card:before{content:'';position:absolute;inset:0;z-index:-2;background:url(/mobile/crm/assets/hero-villa.webp) center 28%/cover no-repeat}" +
    ".nd-card:after{content:'';position:absolute;inset:0;z-index:-1;background:linear-gradient(180deg,rgba(46,6,16,.18) 0,rgba(46,6,16,.38) 150px,rgba(255,248,242,.9) 236px,rgba(255,247,240,.95) 320px,rgba(252,238,226,.97) 100%)}" +
    ".nd-card>img{box-sizing:content-box;padding:8px 16px;border-radius:18px;background:linear-gradient(180deg,#fffaf5,#fbe9d9);border:1.5px solid #e3b25e;box-shadow:0 0 18px rgba(246,217,147,.75),0 6px 16px rgba(30,0,8,.45)}" +
    ".nd-card h2{color:#fff1c9!important;text-shadow:0 2px 4px rgba(30,0,8,.85),0 0 16px rgba(30,0,8,.6)}" +
    ".nd-card p.s{display:table;margin:0 auto 22px!important;padding:6px 14px;border-radius:14px;color:#fff6e8!important;background:rgba(46,6,16,.42);-webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px);box-shadow:0 0 0 1px rgba(246,217,147,.35)}" +
    ".nd-card{width:min(420px,100%);margin:max(2vh,env(safe-area-inset-top,0px)) auto 2vh;box-sizing:border-box;border-radius:28px;padding:26px 22px 22px;background:linear-gradient(160deg,rgba(255,250,246,.96),rgba(251,236,224,.92));border:1.5px solid #e3b25e;box-shadow:0 0 0 1px rgba(243,207,134,.55) inset,0 0 26px rgba(227,178,94,.55),0 24px 60px rgba(30,0,8,.55);color:#1f1111}" +
    ".nd-card img{display:block;width:auto;height:58px;margin:0 auto 10px}" +
    ".nd-card h2{margin:0 0 4px;text-align:center;font:700 26px/1.15 Georgia,'PT Serif',serif;color:#6b0a1c}" +
    ".nd-card p.s{margin:0 0 16px;text-align:center;font-size:15px;color:#6b4a40}" +
    ".nd-card label{display:block;font-weight:700;font-size:14px;color:#6b0a1c;margin:10px 2px 5px}" +
    ".nd-card input{width:100%;box-sizing:border-box;height:46px;border-radius:14px;border:1.5px solid rgba(227,178,94,.85);background:rgba(255,255,255,.8);padding:0 14px;font:16px 'Roboto Condensed',system-ui,sans-serif;color:#1f1111;outline:none;box-shadow:0 0 0 0 rgba(227,178,94,0);transition:box-shadow .2s}" +
    ".nd-card input:focus{box-shadow:0 0 0 3px rgba(227,178,94,.45)}" +
    ".nd-card button{margin-top:18px;width:100%;height:50px;border-radius:16px;border:1.5px solid #e3b25e;background:linear-gradient(180deg,#b42446,#9a1a33 45%,#4f0716);color:#fff3dc;font:700 18px 'Roboto Condensed',system-ui,sans-serif;letter-spacing:.3px;cursor:pointer;box-shadow:0 0 18px rgba(227,178,94,.55),inset 0 1px 0 rgba(255,255,255,.35)}" +
    ".nd-card button:disabled{opacity:.6}" +
    ".nd-card .err{min-height:20px;margin:10px 2px 0;color:#b4142e;font-weight:700;font-size:14px}" +
    ".nd-card select{width:100%;box-sizing:border-box;height:46px;border-radius:14px;border:1.5px solid rgba(227,178,94,.85);background:rgba(255,255,255,.8);padding:0 10px;font:16px 'Roboto Condensed',system-ui,sans-serif;color:#2b1414}" +
    ".nd-card .nd-reg[hidden],.nd-card .nd-reg2[hidden],.nd-card .nd-otp[hidden],.nd-card .lnk[hidden],.nd-card label[hidden],.nd-card input[hidden],.nd-card .nd-apps[hidden]{display:none}" +
    ".nd-card .lnk{display:block;margin:12px auto 0;background:none;border:0;box-shadow:none;height:auto;width:auto;color:#6b0a1c;font:700 14px 'Roboto Condensed',sans-serif;text-decoration:underline;cursor:pointer}" +
    ".nd-apps{margin:16px 2px 0;text-align:center}" +
    ".nd-apps>span{display:block;font-weight:700;font-size:14px;color:#6b0a1c;margin-bottom:9px}" +
    ".nd-apps .row{display:flex;justify-content:center;gap:14px}" +
    ".nd-card .nd-apps button.app{margin:0;width:62px;height:62px;padding:0;border-radius:50%;display:grid;place-items:center;color:#6b0a1c;background:radial-gradient(circle at 35% 28%,#fffdf9 0%,#fbefe5 55%,#f3d9bd 100%);border:1.5px solid #e3b25e;box-shadow:0 0 14px rgba(227,178,94,.6),0 4px 10px rgba(90,20,10,.25),inset 0 1px 0 #fff}" +
    ".nd-card .nd-apps button.app svg{width:30px;height:30px}" +
    ".nd-card .nd-apps button.app:active{transform:scale(.94)}" +
    ".nd-apps small{display:block;margin-top:5px;font:700 12px 'Roboto Condensed',sans-serif;color:#6b4a40}" +
    ".nd-howto{margin-top:12px;padding:12px 14px;border-radius:16px;text-align:left;font-size:14px;line-height:1.4;color:#3a1a14;background:rgba(255,255,255,.75);box-shadow:0 0 0 1px rgba(227,178,94,.6),0 0 12px rgba(227,178,94,.35)}" +
    ".nd-howto b{color:#6b0a1c}" +
    ".nd-howto[hidden]{display:none}" +
    ".nd-toast{position:fixed;left:50%;bottom:110px;transform:translateX(-50%) translateY(20px);z-index:210;max-width:90vw;padding:12px 18px;border-radius:16px;background:linear-gradient(180deg,#9a1a33,#4f0716);color:#fff3dc;border:1px solid #e3b25e;box-shadow:0 0 16px rgba(227,178,94,.5);font:700 15px 'Roboto Condensed',sans-serif;opacity:0;transition:.25s;pointer-events:none}" +
    ".nd-toast.show{opacity:1;transform:translateX(-50%)}" +
    ".nd-loading{position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:190;padding:6px 14px;border-radius:12px;background:rgba(79,7,22,.85);color:#f3cf86;font:700 13px 'Roboto Condensed',sans-serif;border:1px solid rgba(227,178,94,.7)}";
  function injectCss() {
    if (document.getElementById("nd-css")) return;
    var s = document.createElement("style"); s.id = "nd-css"; s.textContent = css; document.head.appendChild(s);
  }
  var box;
  function authBox(msg) {
    injectCss();
    if (!box) {
      box = document.createElement("div");
      box.className = "nd-auth"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", "Вход в CRM");
      var tedLogin = /^\/mobile\/ted(?:\/|$)/.test(location.pathname);
      var logoSrc = tedLogin ? "/mobile/ted/assets/logo-v2.png" : "/mobile/crm/assets/logo-v2.png";
      var logoAlt = tedLogin ? "DeepShark" : "Недвижими имоти Надежда";
      box.innerHTML =
        '<form class="nd-card" novalidate><img src="' + logoSrc + '" width="' + (tedLogin ? "256" : "1174") + '" height="' + (tedLogin ? "256" : "610") + '" alt="' + logoAlt + '"' + (tedLogin ? "" : ' data-home role="link" tabindex="0" title="Начална страница на сайта" style="cursor:pointer"') + '><h2>Вход в CRM</h2><p class="s">Влезте с имейла и паролата си</p>' +
        '<label for="nd-em">Имейл или телефон</label><input id="nd-em" name="username" type="text" inputmode="email" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="ime@example.com" required>' +
        '<label for="nd-pw">Парола</label><input id="nd-pw" type="password" autocomplete="current-password" required>' +
        '<div class="nd-apps"><span>Изтегли приложението</span><div class="row">' +
        '<div><button type="button" class="app" data-app="ios" aria-label="Изтегли за iOS"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16.37 12.6c-.03-2.7 2.2-4 2.3-4.07-1.26-1.84-3.21-2.09-3.9-2.12-1.66-.17-3.24.98-4.08.98-.85 0-2.14-.96-3.52-.93-1.81.03-3.48 1.05-4.41 2.67-1.88 3.26-.48 8.08 1.35 10.73.9 1.29 1.96 2.75 3.36 2.7 1.35-.05 1.86-.87 3.49-.87 1.63 0 2.09.87 3.52.84 1.45-.02 2.37-1.32 3.26-2.62 1.03-1.5 1.45-2.95 1.47-3.03-.03-.01-2.82-1.08-2.84-4.28zM13.7 4.7c.74-.9 1.24-2.15 1.1-3.4-1.07.04-2.36.71-3.13 1.61-.69.79-1.29 2.07-1.13 3.3 1.19.09 2.41-.61 3.16-1.51z"/></svg></button><small>iOS</small></div>' +
        '<div><button type="button" class="app" data-app="android" aria-label="Изтегли за Android"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M17.6 9.48l1.84-3.18a.38.38 0 0 0-.66-.38l-1.86 3.22A11.5 11.5 0 0 0 12 8.08c-1.78 0-3.46.38-4.92 1.06L5.22 5.92a.38.38 0 0 0-.66.38L6.4 9.48C3.2 11.22 1.04 14.46.75 18.25h22.5c-.29-3.79-2.45-7.03-5.65-8.77zM7 15.25a1 1 0 1 1 0-2 1 1 0 0 1 0 2zm10 0a1 1 0 1 1 0-2 1 1 0 0 1 0 2z"/></svg></button><small>Android</small></div>' +
        '<div><button type="button" class="app" data-app="windows" aria-label="Изтегли за Windows"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M2 4.3l8.2-1.1v7.9H2zm9.2-1.3L22 1.5v9.6H11.2zM2 12.1h8.2V20L2 18.9zm9.2 0H22v9.6l-10.8-1.5z"/></svg></button><small>Windows</small></div>' +
        '</div><div class="nd-howto" role="status" hidden></div></div>' +
        '<div class="nd-reg" hidden><label for="nd-code">Кодово изречение</label><input id="nd-code" type="password" autocomplete="off" placeholder="Въведете кодовото изречение">' +
        '<div class="nd-reg2" hidden><label for="nd-name">Име и фамилия</label><input id="nd-name" type="text" autocomplete="name" placeholder="Иван Петров"><label for="nd-phone">Телефонен номер</label><input id="nd-phone" type="tel" autocomplete="tel" inputmode="tel" placeholder="0888 123 456"><label for="nd-regemail">Имейл за вход и възстановяване</label><input id="nd-regemail" type="email" autocomplete="email" placeholder="email@example.com"><label for="nd-title">Длъжност</label><select id="nd-title"><option>Брокер</option><option>Старши брокер</option><option>Консултант</option><option>Управител</option></select><label for="nd-pwn">Парола (поне 8 символа)</label><input id="nd-pwn" type="password" autocomplete="new-password"><label for="nd-pw2">Повторете паролата</label><input id="nd-pw2" type="password" autocomplete="new-password"></div>' +
        '<div class="nd-otp" hidden><label for="nd-otp">Код за потвърждение</label><input id="nd-otp" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="6 цифри" style="letter-spacing:6px;font-weight:700;text-align:center"><button type="button" class="lnk" data-resend>Изпрати нов код</button></div></div>' +
        '<div class="err" role="alert"></div><button type="submit">Вход</button><button type="button" class="lnk" data-reset>Забравена парола</button><button type="button" class="lnk" data-reg>Регистрация на брокер</button></form>';
      document.body.appendChild(box);
      var toSite = box.querySelector("[data-home]");
      if (toSite) toSite.addEventListener("click", function () { location.href = "/"; });
      if (toSite) toSite.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); location.href = "/"; } });
      box.querySelector(".nd-apps").addEventListener("click", function (e) { var b = e.target.closest("[data-app]"); if (b) install(b.getAttribute("data-app"), box.querySelector(".nd-howto")); });
    }
    box.hidden = false;
    box.querySelector(".err").textContent = msg || "";
    setTimeout(function () { var e = box.querySelector("#nd-em"); if (e) e.focus(); }, 50);
    return box;
  }
  function waitLogin(msg) {
    return new Promise(function (ok) {
      var b = authBox(msg), f = b.querySelector("form"), err = b.querySelector(".err"), btn = b.querySelector('button[type="submit"]');
      var mode = "login", reg = b.querySelector(".nd-reg"), reg2 = b.querySelector(".nd-reg2"), otpBox = b.querySelector(".nd-otp"), regBtn = b.querySelector("[data-reg]"), pend = null, rsT = null;
      /* телефон → служебният адрес за вход (същото правило като в /api/register) */
      function phoneLogin(v) { var d = String(v || "").replace(/[^\d+]/g, ""); if (d.charAt(0) === "+") d = d.slice(1); else if (d.indexOf("00") === 0) d = d.slice(2); else if (/^0[89]\d{8}$/.test(d)) d = "359" + d.slice(1); else if (/^[89]\d{8}$/.test(d)) d = "359" + d; return /^\d{10,15}$/.test(d) ? "p" + d + "@tel.imotinadezhda.bg" : ""; }
      function resendIn(sec) { var rb = b.querySelector("[data-resend]"); clearInterval(rsT); var t = sec; rb.disabled = true; rb.textContent = "Нов код след " + t + " с"; rsT = setInterval(function () { t--; if (t <= 0) { clearInterval(rsT); rb.disabled = false; rb.textContent = "Изпрати нов код"; } else rb.textContent = "Нов код след " + t + " с"; }, 1000); }
      function setMode(m) {
        mode = m; err.textContent = "";
        b.querySelector("h2").textContent = m === "login" ? "Вход в CRM" : "Регистрация на брокер";
        b.querySelector("p.s").textContent = m === "login" ? "Влезте с имейла и паролата си" : m === "code" ? "Въведете кодовото изречение на агенцията" : m === "otp" ? (pend && pend.via === "manager" ? "Кодът за потвърждение е изпратен на управителя – поискайте го от него и го въведете тук." : "Изпратихме 6-цифрен код за потвърждение. Въведете го, за да активирате профила.") : "Двете имена, телефонен номер и парола – после въвеждате кода за потвърждение";
        reg.hidden = m === "login"; reg2.hidden = m !== "form"; otpBox.hidden = m !== "otp"; b.querySelector(".nd-apps").hidden = m !== "login";
        b.querySelector('label[for="nd-em"]').hidden = b.querySelector("#nd-em").hidden = m !== "login";
        b.querySelector('label[for="nd-pw"]').hidden = b.querySelector("#nd-pw").hidden = m !== "login";
        b.querySelector("#nd-code").parentNode.querySelector('label[for="nd-code"]').hidden = b.querySelector("#nd-code").hidden = m !== "code";
        b.querySelector("#nd-pw").autocomplete = m === "form" ? "new-password" : "current-password";
        btn.textContent = m === "login" ? "Вход" : m === "code" ? "Продължи" : m === "otp" ? "Потвърди и влез" : "Изпрати код";
        regBtn.textContent = m === "login" ? "Регистрация на брокер" : "Назад към вход";
        b.querySelector("[data-reset]").hidden = m !== "login";
        setTimeout(function () { var x = b.querySelector(m === "code" ? "#nd-code" : m === "form" ? "#nd-name" : m === "otp" ? "#nd-otp" : "#nd-em"); if (x) x.focus(); }, 40);
      }
      regBtn.onclick = function () { setMode(mode === "login" ? "code" : "login"); };
      f.onsubmit = function (e) {
        e.preventDefault();
        var em = b.querySelector("#nd-em").value.trim(), pw = b.querySelector("#nd-pw").value;
        if (mode === "code") {
          var code = b.querySelector("#nd-code").value.trim(); if (!code) { err.textContent = "Въведете кодовото изречение."; return; }
          btn.disabled = true; err.textContent = "";
          fetch("/api/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "check", code: code }) }).then(function (r) { return r.json(); }).then(function (j) { btn.disabled = false; if (!j.ok) { err.textContent = j.error || "Невярно кодово изречение."; return; } setMode("form"); }).catch(function () { btn.disabled = false; err.textContent = "Няма връзка със сървъра."; });
          return;
        }
        if (mode === "otp") {
          var otp = b.querySelector("#nd-otp").value.replace(/\D/g, ""); if (otp.length !== 6) { err.textContent = "Въведете 6-цифрения код за потвърждение."; return; }
          btn.disabled = true; err.textContent = "Проверка…";
          fetch("/api/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "verify", id: pend.id, otp: otp }) }).then(function (r) { return r.json(); }).then(function (j) {
            if (!j.ok) { btn.disabled = false; err.textContent = j.error || "Грешен код."; return; }
            return client().auth.signInWithPassword({ email: j.login, password: pend.pw }).then(function (r) {
              btn.disabled = false;
              if (r.error) { setMode("login"); b.querySelector("#nd-em").value = pend.email || pend.phoneRaw; err.textContent = "Профилът е активен. Въведете паролата си за вход."; return; }
              say("Профилът е активен – добре дошли!"); session = r.data.session; b.hidden = true; pend.pw = null; ok(session);
              /* веднага показваме новия профил в „Брокери“ */
              if (j.broker_id) setTimeout(function () { var u = "crm-brokeri.html#" + j.broker_id; if (window.goTo) window.goTo(u); else location.href = u; }, 600);
            });
          }).catch(function () { btn.disabled = false; err.textContent = "Няма връзка със сървъра."; });
          return;
        }
        if (mode === "form") {
          var name = b.querySelector("#nd-name").value.trim().replace(/\s+/g, " "), phone = b.querySelector("#nd-phone").value.trim(), title = b.querySelector("#nd-title").value, pw2 = b.querySelector("#nd-pw2").value; pw = b.querySelector("#nd-pwn").value;
          if (name.split(" ").length < 2) { err.textContent = "Въведете двете си имена."; return; }
          if (!phoneLogin(phone)) { err.textContent = "Въведете валиден телефонен номер (напр. 0888 123 456)."; return; }
          if (pw.length < 8) { err.textContent = "Паролата трябва да е поне 8 символа."; return; }
          if (pw !== pw2) { err.textContent = "Паролите не съвпадат."; return; }
          btn.disabled = true; err.textContent = "Изпращаме кода…";
          fetch("/api/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "start", code: b.querySelector("#nd-code").value.trim(), name: name, phone: phone, email: b.querySelector("#nd-regemail").value.trim(), title: title, password: pw }) }).then(function (r) { return r.json(); }).then(function (j) {
            btn.disabled = false;
            if (!j.id) { err.textContent = j.error || "Регистрацията не успя."; return; }
            pend = { id: j.id, phone: j.phone, pw: pw, phoneRaw: phone, email: b.querySelector("#nd-regemail").value.trim(), via: j.via };
            setMode("otp"); resendIn(45);
            if (!j.ok) err.textContent = j.error || "Кодът не можа да се изпрати – натиснете „Изпрати нов код“.";
          }).catch(function () { btn.disabled = false; err.textContent = "Няма връзка със сървъра."; });
          return;
        }
        var login = em.indexOf("@") > 0 ? em : phoneLogin(em);
        if (!login || (em.indexOf("@") > 0 && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em))) { err.textContent = "Въведете валиден имейл или телефонен номер."; return; }
        if (!pw) { err.textContent = "Въведете парола."; return; }
        btn.disabled = true; err.textContent = "";
        fetch("/api/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({action:"auth-login", identifier:em, password:pw}) }).then(function(r){return r.json();}).then(function(j){ if(!j.ok)return {error:{message:j.error||"Неуспешен вход."}};return client().auth.setSession({access_token:j.access_token,refresh_token:j.refresh_token}); }).catch(function(){return {error:{message:"Няма връзка със сървъра."}};}).then(function (r) {
          btn.disabled = false;
          if (r.error) { err.textContent = /invalid/i.test(r.error.message) ? "Грешен имейл, телефон или парола." : /not confirmed/i.test(r.error.message) ? "Имейлът не е потвърден – използвайте „Забравена парола“ или регистрацията с кодовото изречение." : r.error.message; return; }
          session = r.data.session; b.hidden = true; ok(session);
        });
      };
      b.querySelector("[data-resend]").onclick = function () {
        if (!pend) return; err.textContent = "Изпращаме нов код…";
        fetch("/api/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "resend", id: pend.id }) }).then(function (r) { return r.json(); }).then(function (j) { if (j.via) pend.via = j.via; err.textContent = j.ok ? (pend.via === "manager" ? "Нов код е изпратен на управителя." : "Изпратихме нов код.") : (j.error || "Кодът не можа да се изпрати."); resendIn(45); }).catch(function () { err.textContent = "Няма връзка със сървъра."; });
      };
      b.querySelector("[data-reset]").onclick = function () {
        var em = b.querySelector("#nd-em").value.trim();
        if (!em) { err.textContent = "Въведете имейл или телефон и натиснете отново."; return; }
        err.textContent = "Изпращаме заявката…";
        fetch("/api/register", {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"auth-reset",identifier:em})}).then(function(r){return r.json();}).then(function(j){err.textContent=j.message||j.error||"Опитайте отново.";}).catch(function(){err.textContent="Няма връзка със сървъра.";});
      };
    });
  }
  /* ---------- installable app (iOS / Android / Windows) ---------- */
  var deferred = null;
  addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); deferred = e; });
  addEventListener("appinstalled", function () { deferred = null; say("Приложението е инсталирано"); });
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(function () {});
  var ua = navigator.userAgent;
  var isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var isAndroid = /Android/i.test(ua), isWin = /Windows/i.test(ua);
  function install(os, howto) {
    var standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
    var show = function (h) { howto.innerHTML = h; howto.hidden = false; };
    if (standalone) { show("<b>Приложението вече е инсталирано</b> и е отворено като приложение."); return; }
    if (os === "ios") {
      if (!isIOS) { show("<b>За iPhone / iPad:</b> отворете <b>imotinadezhda.bg/mobile/crm</b> в <b>Safari</b> на телефона и натиснете отново бутона с ябълката."); return; }
      show("<b>Инсталиране на iPhone / iPad:</b><br>1. Натиснете бутона <b>Сподели</b> (квадрат със стрелка нагоре) долу в Safari.<br>2. Изберете <b>„Добави към началния екран“</b>.<br>3. Натиснете <b>„Добави“</b> – иконата „Надежда CRM“ се появява на екрана.");
      return;
    }
    if (deferred && ((os === "android" && isAndroid) || (os === "windows" && !isAndroid && !isIOS))) {
      deferred.prompt();
      deferred.userChoice.then(function (c) { if (c.outcome === "accepted") show("<b>Готово!</b> Приложението се инсталира."); deferred = null; });
      return;
    }
    if (os === "android") {
      if (!isAndroid) { show("<b>За Android:</b> отворете <b>imotinadezhda.bg/mobile/crm</b> в <b>Chrome</b> на телефона и натиснете отново бутона с Android."); return; }
      show("<b>Инсталиране на Android:</b><br>1. Натиснете менюто <b>⋮</b> горе вдясно в Chrome.<br>2. Изберете <b>„Инсталиране на приложението“</b> (или „Добавяне към началния екран“).<br>3. Потвърдете с <b>„Инсталиране“</b>.");
      return;
    }
    if (!isWin) { show("<b>За Windows:</b> отворете <b>imotinadezhda.bg/mobile/crm</b> в <b>Microsoft Edge</b> или <b>Chrome</b> на компютъра и натиснете отново бутона с Windows."); return; }
    show("<b>Инсталиране на Windows:</b><br>1. В <b>Edge</b> или <b>Chrome</b> натиснете иконата <b>„Инсталиране“</b> вдясно в адресната лента (монитор със стрелка).<br>2. Или от менюто <b>⋯</b> → <b>Приложения</b> → <b>„Инсталиране на този сайт като приложение“</b>.<br>3. Приложението се отваря в собствен прозорец и се появява в менюто Старт.");
  }
  function newPassword() {
    var b = authBox(""), f = b.querySelector("form"), err = b.querySelector(".err");
    b.querySelector("h2").textContent = "Нова парола";
    b.querySelector("p.s").textContent = "Въведете новата си парола";
    b.querySelector('label[for="nd-em"]').hidden = true; b.querySelector("#nd-em").hidden = true;
    b.querySelector("[data-reset]").hidden = true;
    var pw = b.querySelector("#nd-pw"); pw.autocomplete = "new-password";
    f.onsubmit = function (e) {
      e.preventDefault();
      if (pw.value.length < 8) { err.textContent = "Паролата трябва да е поне 8 символа."; return; }
      client().auth.updateUser({ password: pw.value }).then(function (r) {
        if (r.error) { err.textContent = r.error.message; return; }
        b.hidden = true; say("Паролата е сменена");
        try { history.replaceState(null, "", location.pathname); } catch (x) {}
      });
    };
  }
  function checkStaff() {
    return client().rpc("nd_is_staff").then(function (r) {
      /* вход, издаден от друга база (след смяна на базата) или невалиден ключ: чисти се и се иска нов вход */
      if (r.error && /suitable key|wrong key type|JWSError|JWSInvalid|PGRST30[13]|invalid signature|bad_jwt/i.test([r.error.message, r.error.code, r.error.details].join(" "))) {
        return client().auth.signOut({ scope: "local" }).catch(function () {}).then(function () { try { localStorage.removeItem("nd-crm-auth"); } catch (e) {} return waitLogin("Влезте отново – сесията е изтекла."); }).then(checkStaff);
      }
      if (r.error) throw r.error;
      if (!r.data) {
        return client().auth.signOut().then(function () { return waitLogin("Този акаунт няма достъп до CRM. Използвайте „Регистрация на брокер“ с кодовото изречение."); }).then(checkStaff);
      }
      return session;
    });
  }

  var ND = (window.ND = {
    say: say,
    ready: function () {
      if (readyP) return readyP;
      readyP = lib().then(function () {
        client().auth.onAuthStateChange(function (ev) { if (ev === "PASSWORD_RECOVERY") newPassword(); });
        return client().auth.getSession();
      }).then(function (r) {
        session = r.data && r.data.session;
        /* при отваряне: ако ключът вече е изтекъл по часа на сървъра, подновява се преди първата заявка */
        if (session) { if (staleSoon(session)) return forceRefresh().then(function (n) { session = n || session; return session; }); }
        return session || waitLogin();
      }).then(checkStaff).then(function (s) {
        ND.user = s && s.user;
        try { localStorage.setItem("nd-staff-device", "1"); } catch (e) {} /* публичният сайт не брои посещенията от това устройство */
        /* и от друг браузър на същото устройство и мрежа (напр. Safari до приложението CRM): отпечатъкът IP + устройство се пази
           (nd_staff_seen) и вече записаните посещения от него се махат. Най-много веднъж на 20 мин. */
        try { var ls = +localStorage.getItem("nd-staff-seen") || 0; if (s && Date.now() - ls > 1200000) { localStorage.setItem("nd-staff-seen", String(Date.now())); Promise.resolve(client().rpc("nd_staff_seen")).catch(function () {}); } } catch (e) {}
        return s;
      });
      readyP.catch(function (e) { say(e.message || "Грешка при връзка с базата"); });
      return readyP;
    },
    signOut: function () {
      return client().auth.signOut().then(function () { location.reload(); });
    },
    resetPassword: function (email) {
      return client().auth.resetPasswordForEmail(email, { redirectTo: location.origin + "/mobile/crm/crm-nachalo.html" }).then(function (r) {
        return r.error ? r.error.message : "Изпратихме ви имейл за нова парола.";
      });
    },
    /* small settings kept in the database (favourites, bank margins, saved offers) – shared between devices */
    pref: function (key, fallback) {
      return client().from("nd_prefs").select("data").eq("id", key).maybeSingle().then(function (r) { return r.error || !r.data ? fallback : r.data.data; }).catch(function () { return fallback; });
    },
    setPref: function (key, data) {
      return client().from("nd_prefs").upsert({ id: key, data: data }).then(function (r) { if (r.error) throw r.error; return data; });
    },
    token: function () {
      return keepFresh().then(function (s) { return s ? s.access_token : null; });
    },
    /* rows -> page objects ({...data, id}) */
    load: function (kind, opts) {
      if (kind === "mail" && !(opts && opts.full)) return ND.loadMailList(opts);
      var q = client().from(TABLE[kind]).select("id,data,created_at,updated_at").order("created_at", { ascending: true }).limit(opts && opts.limit ? opts.limit : 5000);
      if (opts && opts.client_id) q = q.eq("client_id", opts.client_id);
      return q.then(function (r) {
        if (r.error) throw r.error;
        var list = r.data.map(function (row) {
          var o = Object.assign({}, row.data, { id: row.id });
          o._created = row.created_at; o._updated = row.updated_at;
          return o;
        });
        snap[kind] = {};
        list.forEach(function (o) { snap[kind][o.id] = clean(o); });
        return list;
      });
    },
    loadMailList: function (opts) {
      var lim = (opts && opts.limit) || 120;
      var q = client().from("nd_mail").select("id,created_at,updated_at,folder:data->>folder,read:data->>read,answered:data->>answered,subject:data->>subject,from:data->>from,from_name:data->>from_name,to:data->to,cc:data->cc,at:data->>at,attachments:data->attachments,event_id:data->>event_id,client_id:data->>client_id,prop_id:data->>prop_id,deal_id:data->>deal_id").order("created_at", { ascending: false }).limit(lim);
      return q.then(function (r) {
        if (r.error) throw r.error;
        var list = (r.data || []).map(function (row) {
          return {
            id: row.id, folder: row.folder || "in", read: row.read === true || row.read === "true", answered: row.answered === true || row.answered === "true",
            subject: row.subject || "", from: row.from || "", from_name: row.from_name || "", to: row.to || [], cc: row.cc || [],
            at: row.at || row.created_at, attachments: row.attachments || [], event_id: row.event_id || "", client_id: row.client_id || "",
            prop_id: row.prop_id || "", deal_id: row.deal_id || "", _created: row.created_at, _updated: row.updated_at, _light: true
          };
        });
        snap.mail = snap.mail || {};
        list.forEach(function (o) { if (!snap.mail[o.id] || snap.mail[o.id].indexOf('"_light"') >= 0) snap.mail[o.id] = clean(o); });
        return list;
      });
    },
    mailFull: function (id) {
      return client().from("nd_mail").select("id,data,created_at,updated_at").eq("id", String(id)).maybeSingle().then(function (r) {
        if (r.error) throw r.error;
        if (!r.data) return null;
        var o = Object.assign({}, r.data.data, { id: r.data.id });
        o._created = r.data.created_at; o._updated = r.data.updated_at;
        (snap.mail = snap.mail || {})[o.id] = clean(o);
        return o;
      });
    },
    put: function (kind, obj, options) {
      var write = function (dataObj) {
        var data = JSON.parse(clean(dataObj));
        var row = { data: data };
        if (dataObj.id) row.id = String(dataObj.id);
        var table = client().from(TABLE[kind]), request;
        if (options && options.existing) {
          // A stale form must not recreate a removed row or overwrite a newer revision.
          if (!row.id) return Promise.reject(new Error("Липсва номер на записа."));
          request = table.update({ data: data }).eq("id", row.id);
          if (dataObj._updated) request = request.eq("updated_at", dataObj._updated);
        } else request = table.upsert(row);
        return request.select("id,created_at,updated_at").single().then(function (r) {
          if (r.error || !r.data) {
            var err = r.error || new Error("Записът не е потвърден.");
            if (!options || !options.form) say("Не е записано: " + err.message);
            throw err;
          }
          dataObj.id = r.data.id;
          if (options && r.data.updated_at) dataObj._updated = r.data.updated_at;
          (snap[kind] = snap[kind] || {})[dataObj.id] = clean(dataObj);
          return dataObj;
        });
      };
      if (kind === "mail" && obj && obj._light && obj.id) {
        return ND.mailFull(obj.id).then(function (full) {
          if (!full) throw new Error("Писмото не е достъпно. Обновете пощата.");
          ["folder", "read", "answered", "answered_at"].forEach(function (k) { if (obj[k] !== undefined) full[k] = obj[k]; });
          return write(full);
        });
      }
      return write(obj);
    },
    del: function (kind, id, options) {
      var request = client().from(TABLE[kind]).delete().eq("id", String(id));
      if (options && options.updated) request = request.eq("updated_at", options.updated);
      if (options && options.verify) request = request.select("id").single();
      return request.then(function (r) {
        if (r.error || (options && options.verify && String(r.data && r.data.id) !== String(id))) {
          var err = r.error || new Error("Изтриването не е потвърдено.");
          if (!options || !options.form) say("Не е изтрито: " + err.message);
          throw err;
        }
        if (snap[kind]) delete snap[kind][id];
      });
    },
    /* write only what changed in a page array since the last load/sync */
    sync: function (kind, arr) {
      var prev = snap[kind] || {}, seen = {}, jobs = [];
      arr.forEach(function (o) {
        if (!o.id) o.id = newId();
        seen[o.id] = 1;
        var c = clean(o);
        if (prev[o.id] !== c) jobs.push(ND.put(kind, o));
      });
      Object.keys(prev).forEach(function (id) { if (!seen[id]) jobs.push(ND.del(kind, id)); });
      return Promise.all(jobs);
    },
    upload: function (path, file) {
      return client().storage.from("nd-files").upload(path, file, { upsert: true, contentType: file.type || undefined, cacheControl: "31536000" }).then(function (r) {
        if (r.error) { say("Файлът не е качен: " + r.error.message); throw r.error; }
        return r.data.path;
      });
    },
    fileUrl: function (path) {
      return ND.fileUrls([path]).then(function (m) { return m[path]; });
    },
    shareUrls: function (paths, secs) {
      if (!paths.length) return Promise.resolve({});
      return client().storage.from("nd-files").createSignedUrls(paths, secs || 604800).then(function (r) { var m = {}; (r.data || []).forEach(function (x) { if (x.signedUrl) m[x.path] = x.signedUrl; }); return m; });
    },
    fileUrls: function (paths) {
      if (!paths.length) return Promise.resolve({});
      var now = Date.now(), hit = {}, miss = [];
      paths.forEach(function (p) {
        var c = fileUrlCache[p];
        if (c && c.exp > now + 60000) hit[p] = c.url;
        else miss.push(p);
      });
      if (!miss.length) return Promise.resolve(hit);
      return client().storage.from("nd-files").createSignedUrls(miss, 604800).then(function (r) {
        (r.data || []).forEach(function (x) {
          if (!x.signedUrl) return;
          hit[x.path] = x.signedUrl;
          fileUrlCache[x.path] = { url: x.signedUrl, exp: now + 6 * 86400000 };
        });
        try { sessionStorage.setItem("nd-file-urls", JSON.stringify(fileUrlCache)); } catch (e) {}
        return hit;
      });
    },
    removeFile: function (path) {
      return client().storage.from("nd-files").remove([path]);
    },
    newId: function () { return newId(); },
    /* директен достъп до клиента (CRM Чат: филтри по разговор и realtime) */
    sb: function () { return client(); },
    busy: function (on) {
      injectCss();
      var el = document.getElementById("nd-loading");
      if (on && !el) { el = document.createElement("div"); el.id = "nd-loading"; el.className = "nd-loading"; el.textContent = "Зареждане…"; document.body.appendChild(el); }
      if (!on && el) el.remove();
    }
  });
  function newId() { return (Date.now().toString(36) + Math.random().toString(36).slice(2, 10)); }
  function clean(o) {
    // Only the row ID lives outside "data". Nested IDs identify employees, files, etc.
    return JSON.stringify(o, function (k, v) { return (this === o && k === "id") || k.charAt(0) === "_" ? undefined : v; });
  }

  /* "Моят профил" on every page: shows the signed-in account and offers sign-out */
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest('[data-msg="Моят профил"]');
    if (!b || !window.NDGlobal) return;
    e.stopImmediatePropagation(); e.preventDefault();
    window.NDGlobal.profile();
  }, true);
})();
