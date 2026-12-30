/* CRM · премиум визия (етап 1): златна лента докато се зареждат данни + кратка вибрация при важни действия (Android). */
(function () {
  if (window.__ndPremium) return; window.__ndPremium = 1;
  /* ---- златна лента: брои заявките към базата и показва тънка светеща линия горе ---- */
  var bar = null, busy = 0, hideT = null, showT = null;
  function ensure() { if (!bar && document.body) { bar = document.createElement("div"); bar.id = "nd-load"; bar.setAttribute("aria-hidden", "true"); document.body.appendChild(bar); } return bar; }
  function upd() {
    clearTimeout(hideT); clearTimeout(showT);
    if (busy > 0) showT = setTimeout(function () { var b = ensure(); if (b && busy > 0) b.classList.add("on"); }, 120); // кратки заявки не мигат
    else hideT = setTimeout(function () { if (bar) bar.classList.remove("on"); }, 180);
  }
  var of = window.fetch;
  if (of) window.fetch = function (input) {
    var u = typeof input === "string" ? input : (input && input.url) || "";
    var track = /(?:supabase\.co|db\.169-58-15-6\.sslip\.io)\/(rest|storage)\/|\/api\//.test(u) && !/realtime/.test(u);
    if (!track) return of.apply(this, arguments);
    busy++; upd();
    var done = function () { busy = Math.max(0, busy - 1); upd(); };
    return of.apply(this, arguments).then(function (r) { done(); return r; }, function (e) { done(); throw e; });
  };
  /* ---- вибрация при запис / изтриване / изпращане (само на телефони, които поддържат) ---- */
  document.addEventListener("click", function (e) {
    if (!navigator.vibrate) return;
    var b = e.target.closest && e.target.closest('#nd-f-save,[type="submit"],[data-del],.danger,.c-send,[data-haptic]');
    if (b) try { navigator.vibrate(12); } catch (x) {}
  }, true);
})();
/* The signed-in broker's actual portrait, refreshed after a saved card change. */
(function () {
  function matches(card) {
    var u = window.ND && ND.user; if (!u || !card) return false;
    if (card.user_id) return card.user_id === u.id;
    return !!(u.email && card.email && u.email.toLowerCase() === card.email.toLowerCase());
  }
  function paint(card) {
    if (!matches(card)) return;
    var path = card.photo || card.thumb;
    if (!path) return;
    var task = /^brokers\//.test(path) ? ND.fileUrl(path) : Promise.resolve(/^https?:\/\//.test(path) ? path : 'assets/' + path);
    task.then(function (url) {
      if (!url) return;
      [].forEach.call(document.querySelectorAll('.avatar img'), function (image) { image.src = url; image.alt = card.name || 'Моят профил'; image.decoding = 'async'; });
    }).catch(function () {});
  }
  function boot() {
    if (!window.ND) return;
    var initial=ND.ready().then(function () { return ND.load('brokers'); });
    // Вторият аватар на Начало и Клиенти споделя само започналото четене.
    window.NDInitialBrokerList=initial;
    setTimeout(function(){if(window.NDInitialBrokerList===initial)delete window.NDInitialBrokerList;},0);
    initial.then(function (cards) { var mine = cards.filter(matches); if (mine.length === 1) paint(mine[0]); }).catch(function () {});
  }
  addEventListener('nd-broker-updated', function (event) { paint(event.detail); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
/* Render only when the dashboard has a verified profile. */
(function () {
  if (!location.pathname.endsWith('/crm-nachalo.html')) return;
  function greet(card) {
    var user = window.ND && ND.user, label = document.querySelector('.hero-sub');
    if (!user || !label) return;
    if (card && (card.user_id ? card.user_id !== user.id :
        !card.email || card.email.toLowerCase() !== (user.email || '').toLowerCase())) return;
    var meta = user.user_metadata || {};
    var name = String(card?.name || meta.full_name || meta.name || '').trim().split(/\s+/)[0];
    var now = new Date(), hour = now.getHours();
    var text = hour < 5 || hour >= 18 ? 'Добър вечер' : hour < 11 ? 'Добро утро' : 'Добър ден';
    var date = now.toLocaleDateString('bg-BG', {weekday:'long',day:'numeric',month:'long'});
    var hello = document.createElement('span'), day = document.createElement('span');
    hello.className = 'nd-greet';
    hello.textContent = text + (name ? ', ' + name : '');
    day.className = 'nd-date';
    day.textContent = date.charAt(0).toUpperCase() + date.slice(1);
    label.replaceChildren(hello, day);
  }
  document.addEventListener('DOMContentLoaded', function () {
    if (window.ND) ND.ready().then(function () { greet(); }).catch(function () {});
  }, {once:true});
  addEventListener('nd-broker-updated', function (event) { greet(event.detail); });
})();
