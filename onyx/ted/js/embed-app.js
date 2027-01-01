// The frame of the widget, and the small window of Kapka that signs it in.
// The key goes window → frame by postMessage, only to Kapka's own address, and lives only in the memory of the frame: never in an address, in storage or on the owner's site.
import { createApi } from './api.js';
import { startApp, supabaseSession } from './app.js';
import { button, emptyState, h, spinner } from './ui/components.js';

const W = {
  title: 'Тед в този сайт', signIn: 'Влез', signInText: (site) => `Ще се отвори малък прозорец на Тед. Там потвърждаваш, че искаш да говориш с Тед от ${site}.`,
  waiting: 'Чакам те в малкия прозорец…', again: 'Отвори прозореца пак', blocked: 'Браузърът не отвори прозореца. Разреши изскачащите прозорци за този сайт и натисни пак.',
  notAllowed: 'Тед не е разрешен тук', notAllowedText: (site) => `Собственикът още не е добавил ${site} към разрешените сайтове (KAPKA_ALLOWED_ORIGINS).`,
  noHost: 'Тед не разбра кой сайт го отвори. Презареди страницата.', openFull: 'Отвори Тед', directText: 'Тази страница работи само вътре в друг сайт. Самият Тед е тук:',
  connectTitle: 'Да свържа ли Тед с този сайт?', connectText: (site) => `В ${site} ще се появи твоят Тед: разговорът, одобренията и известията. Самият сайт не вижда нищо от тях. Свържи само сайт, на който вярваш.`,
  connect: (site) => `Свържи с ${site}`, cancel: 'Откажи', connecting: 'Свързвам…', done: 'Готово. Можеш да затвориш този прозорец.', lost: 'Сайтът не отговори, затова ключът е отказан. Затвори прозореца и опитай пак.',
  first: 'Първо влез в Тед', firstText: 'Отвори Тед, влез и се върни в този прозорец.', back: 'Влязох, продължи', noServer: 'Тед не отговаря.', retry: 'Опитай пак', stale: 'Затвори този прозорец и натисни „Влез“ в сайта отново.',
};
const TOKEN = /^[\w.-]{16,500}$/;

const hostOf = (origin) => new URL(origin).host;

/** May a page of `site` hold this frame, according to the header of our own page? An address that is not in the list, or no list at all, means no. @param {string|null} csp @param {string} site @param {string} own */
export function framingAllowed(csp, site, own) {
  const list = /(?:^|[;,])\s*frame-ancestors\s+([^;,]*)/i.exec(csp ?? '')?.[1].trim().split(/\s+/) ?? [];
  return list.some((one) => {
    if (one === "'self'") return site === own;
    const star = /^(https?:\/\/)\*\.([a-z0-9.-]+(?::\d+)?)$/i.exec(one);
    if (star) return site.startsWith(star[1]) && site.slice(star[1].length).endsWith(`.${star[2].toLowerCase()}`);
    return URL.canParse(one) && one !== '*' && new URL(one).origin === site;
  });
}

const link = (label) => h('a', { class: 'b l', href: '/', target: '_blank', rel: 'noopener' }, label);
const isWebOrigin = (origin) => typeof origin === 'string' && /^https?:\/\/[^/]+$/.test(origin);

// ---------- inside the other site ----------

/**
 * @param {{root:HTMLElement, win?:Window, start?:typeof startApp, readPolicy?:() => Promise<string|null>}} o
 * @returns {{stop:() => void}}
 */
export function startFrame({ root, win = window, start = startApp, readPolicy = async () => (await fetch(win.location.pathname, { cache: 'no-store', credentials: 'omit' })).headers.get('content-security-policy') }) {
  const own = win.location.origin;
  let site = null; // the exact address of the page around us
  let app = null;
  let popup = null;
  let nonce = null;
  const show = (o) => root.replaceChildren(h('div', { class: 'screen mid' }, emptyState(o)));
  const tell = (message) => { if (site) win.parent.postMessage(message, site); };

  function askSignIn(problem = '') {
    app?.stop();
    app = null;
    tell({ type: 'kapka:unread', count: 0 });
    root.className = '';
    show({ icon: 'lock', title: W.title, text: problem || W.signInText(hostOf(site)), role: problem ? 'alert' : undefined, actions: [button({ label: W.signIn, kind: 'primary', onClick: openWindow })] });
  }

  function openWindow() {
    nonce = crypto.randomUUID();
    popup = win.open(`${win.location.pathname}#connect`, 'kapka-connect', 'popup,width=440,height=640');
    if (!popup) { askSignIn(W.blocked); return; }
    show({ icon: 'lock', title: W.title, text: W.waiting, actions: [button({ label: W.again, onClick: openWindow })] });
  }

  function begin(token) {
    let mine = token; // the only place where the key is
    root.replaceChildren();
    app = start({ mode: 'embed', root, getToken: async () => mine, onUnauthorized: () => { if (mine) { mine = null; askSignIn(); } } });
    app.state.subscribe('unread', (n) => tell({ type: 'kapka:unread', count: Number.isInteger(n) ? n : 0 }));
    app.state.subscribe('agent', (agent) => { if (agent?.look?.kind) tell({ type: 'kapka:look', look: { kind: agent.look.kind, ice: agent.look.ice } }); });
  }

  async function hello(origin) {
    if (site || !isWebOrigin(origin)) return;
    const around = win.location.ancestorOrigins;
    if (around?.length && around[0] !== origin) return;
    site = origin;
    let policy = null;
    try {
      policy = await readPolicy();
    } catch {
      // no answer means no permission
    }
    if (!framingAllowed(policy, origin, own)) {
      show({ icon: 'shield', title: W.notAllowed, text: W.notAllowedText(origin), role: 'alert' });
      site = null;
      return;
    }
    askSignIn();
  }

  function onMessage(event) {
    const data = event.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'kapka:hello' && event.source === win.parent) { void hello(event.origin); return; }
    // a key is taken only from the window we opened ourselves, on our own address, and only for the question we asked
    if (!popup || event.source !== popup || event.origin !== own) return;
    if (data.type === 'kapka:ready' && site) popup.postMessage({ type: 'kapka:ask', site, nonce }, own);
    else if (data.type === 'kapka:token' && nonce && data.nonce === nonce && TOKEN.test(data.token ?? '')) {
      popup.postMessage({ type: 'kapka:got', nonce }, own);
      nonce = null;
      popup = null;
      begin(data.token);
    }
  }
  function onKey(event) {
    if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) tell({ type: 'kapka:close' });
  }
  win.addEventListener('message', onMessage);
  document.addEventListener('keydown', onKey);
  root.replaceChildren(h('div', { class: 'screen mid' }, spinner()));
  const late = setTimeout(() => { if (!site && !root.querySelector('[role=alert]')) show({ icon: 'warn', title: W.title, text: W.noHost, role: 'alert' }); }, 8000);
  return {
    stop() {
      clearTimeout(late);
      app?.stop();
      win.removeEventListener('message', onMessage);
      document.removeEventListener('keydown', onKey);
    },
  };
}

// ---------- the small window of Kapka ----------

/** @param {{root:HTMLElement, win?:Window, api?:any, ackMs?:number}} o */
export function startConnect({ root, win = window, api, ackMs = 5000 }) {
  const own = win.location.origin;
  const opener = win.opener;
  const config = win.KAPKA_CONFIG || {};
  // the same sign-in as the app in this browser; the local server uses a cookie and needs none of this
  const session = supabaseSession(() => calls);
  const calls = api ?? createApi({
    base: config.apiBase || '', supabaseUrl: config.supabaseUrl, supabaseKey: config.supabaseKey, onEvent() {}, onReset() {}, onStatus() {},
    ...(config.supabaseUrl && { getToken: () => session.token() }),
  });
  const show = (o) => root.replaceChildren(h('main', { class: 'screen mid' }, emptyState(o)));
  let asked = null;
  let acknowledged = null;

  async function ask() {
    const { site } = asked;
    root.replaceChildren(h('main', { class: 'screen mid' }, spinner()));
    try {
      await calls.auth.me();
    } catch (e) {
      const out = e?.status === 401;
      show({ icon: out ? 'lock' : 'warn', title: out ? W.first : W.title, text: out ? W.firstText : e?.user_message || W.noServer, role: 'alert', actions: [out && link(W.openFull), button({ label: out ? W.back : W.retry, onClick: ask })].filter(Boolean) });
      return;
    }
    show({ icon: 'share', title: W.connectTitle, text: W.connectText(site), actions: [button({ label: W.connect(hostOf(site)), kind: 'primary', onClick: connect }), button({ label: W.cancel, onClick: () => win.close() })] });
  }

  async function connect() {
    const { site, nonce } = asked;
    let made;
    try {
      made = await calls.auth.createToken({ kind: 'embed', label: hostOf(site).slice(0, 100), ttl_days: 1 });
    } catch (e) {
      show({ icon: 'warn', title: W.title, text: e?.user_message || W.noServer, role: 'alert', actions: [button({ label: W.retry, onClick: ask })] });
      return;
    }
    show({ icon: 'share', title: W.connecting, text: hostOf(site) });
    const got = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), ackMs);
      acknowledged = (n) => { if (n === nonce) { clearTimeout(timer); resolve(true); } };
      if (opener.closed) resolve(false);
      else opener.postMessage({ type: 'kapka:token', token: made.token, nonce }, own);
    });
    made.token = null;
    if (got) {
      show({ icon: 'ok', title: W.done, text: '' });
      win.close();
      return;
    }
    // nobody took it, so it must not stay valid
    await calls.auth.revokeToken(made.row.id).catch(() => {});
    show({ icon: 'warn', title: W.title, text: W.lost, role: 'alert' });
  }

  function onMessage(event) {
    // another site that opened this window is not answered: only a frame of our own address
    if (event.source !== opener || event.origin !== own || !event.data || typeof event.data !== 'object') return;
    const { type, site, nonce } = event.data;
    if (type === 'kapka:ask' && !asked && isWebOrigin(site) && typeof nonce === 'string') {
      asked = { site, nonce };
      void ask();
    } else if (type === 'kapka:got') acknowledged?.(nonce);
  }
  win.addEventListener('message', onMessage);
  show({ icon: 'lock', title: W.title, text: W.stale });
  opener.postMessage({ type: 'kapka:ready' }, own);
  return { stop: () => win.removeEventListener('message', onMessage) };
}

/** Decides which of the three this page is. @param {{root:HTMLElement, win?:Window}} o */
export function startEmbed({ root, win = window }) {
  if (win.top !== win.self) return startFrame({ root, win });
  if (win.location.hash === '#connect' && win.opener) return startConnect({ root, win });
  root.replaceChildren(h('main', { class: 'screen mid' }, emptyState({ icon: 'info', title: 'Тед', text: W.directText, actions: [link(W.openFull)] })));
  return { stop() {} };
}

const place = typeof document === 'undefined' ? null : document.getElementById('app');
if (place?.dataset.kapka === 'embed') startEmbed({ root: place });
