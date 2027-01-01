// The shell of the web app: layout, hash router, state store, event bus, banners, hero mood, presence, and the views loaded one by one.
// index.html starts it by itself; embed-app.js calls startApp({ mode: 'embed', getToken, … }).
import { T } from './texts/common.js';
import { createApi, ApiError } from './api.js';
import { Av, Live, startLive, hero, lookOf } from './avatar.js';
import { Sea, startSea } from './sea.js';
import { h, badge, button, closeAll, confirmDialog, emptyState, heroPicker, iconButton, list, sheet, spinner, tabs, toast } from './ui/components.js';
import { icon } from './ui/icons.js';
import { alarmButtons, createBell, isAlarm, isMeeting, isRinging, meetingButtons } from './ui/ring.js';
import { sounds } from './ui/sound-store.js';
import { dropShared } from './ui/shared-inbox.js';
import { resultsView } from './ui/files.js';

const W = T.common;
/** Every screen is views/<name>.js with mount(el, params, ctx) and unmount(). */
export const SCREENS = Object.freeze(Object.keys(W.screens));
const EMBED_SCREENS = ['chat', 'approvals', 'notifications'];
const BARE = ['signin', 'setup', 'call']; // full screen, bright sea, no menus
const ICON = {
  chat: 'chat', estate: 'home', tasks: 'act', schedule: 'clock', meetings: 'people', pages: 'file', memory: 'brain', approvals: 'shield', activity: 'list', rules: 'lock',
  apps: 'plug', channels: 'mail', computer: 'pc', skills: 'bolt', settings: 'gear', notifications: 'bell',
};
/** Everything that is not the conversation stays behind Ted's picture. */
const PROFILE = [
  [W.groups.customize, ['channels', 'apps', 'memory', 'rules', 'skills', 'computer', 'settings']],
  [W.groups.made, ['tasks', 'pages', 'meetings', 'estate', 'approvals', 'activity', 'notifications']],
];
const RAIL_KEY = 'kapka.rail';
const ACTIVE_RUNS = ['queued', 'running'];
const PRESENCE_MS = 30_000;
const TIDY_MS = 10 * 60_000; // how often sound older than 24 hours is looked for
const RING_MS = 3 * 60_000;
const AFTER_MS = 10 * 60_000; // how long after the beginning of a meeting its reminder stays
const LAST_KEY = 'kapka.last'; // {hash, chat}: where the owner was, for opening Kapka without a place in the address
const SESSION_KEY = 'kapka.session'; // Supabase only; the local server uses a cookie the page cannot read

/** '#/tasks/tsk_1?x=1' → {screen:'tasks', id:'tsk_1', rest:[], query:{x:'1'}} */
export function parseHash(hash) {
  const [path, search = ''] = String(hash || '').replace(/^#\/?/, '').split(/\?(.*)/s);
  const decode = (s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  };
  const [screen = '', id, ...rest] = path.split('/').filter(Boolean).map(decode);
  return { screen: screen || 'chat', id, rest, query: Object.fromEntries(new URLSearchParams(search)) };
}

/** Where the owner was the last time in this browser. @returns {{hash?:string, chat?:string}} */
function lastPlace() {
  try {
    const last = JSON.parse(localStorage.getItem(LAST_KEY));
    return last && typeof last === 'object' ? last : {};
  } catch {
    return {};
  }
}
function keepPlace(place) {
  try {
    if (place) localStorage.setItem(LAST_KEY, JSON.stringify(place));
    else localStorage.removeItem(LAST_KEY);
  } catch {
    // no storage in this window: the main conversation opens
  }
}

/** A notification's link {panel, id} → the hash of its screen. */
export function linkHash(link) {
  const { screen, rest } = parseHash(String(link?.panel || ''));
  if (!SCREENS.includes(screen)) return '#/notifications';
  return `#/${[screen, parseHash(link.panel).id, ...rest, link.id].filter(Boolean).map(encodeURIComponent).join('/')}`;
}

export function createState() {
  const values = new Map();
  const subs = new Map();
  return {
    get: (key) => values.get(key),
    set(key, value) {
      if (Object.is(values.get(key), value)) return;
      values.set(key, value);
      for (const fn of [...(subs.get(key) || [])]) run(fn, value);
    },
    subscribe(key, fn) {
      if (!subs.has(key)) subs.set(key, new Set());
      subs.get(key).add(fn);
      return () => subs.get(key).delete(fn);
    },
  };
}
export function createBus() {
  const subs = new Map();
  return {
    on(type, fn) {
      if (!subs.has(type)) subs.set(type, new Set());
      subs.get(type).add(fn);
      return () => subs.get(type).delete(fn);
    },
    emit(type, data) {
      for (const fn of [...(subs.get(type) || [])]) run(fn, data);
    },
  };
}
/** One broken listener must not stop the others. */
function run(fn, value) {
  try {
    fn(value);
  } catch (e) {
    console.error(e);
  }
}

/** Keeps the Supabase session of this browser and renews it before it ends. */
export function supabaseSession(getApi) {
  let renewing = null;
  const read = () => {
    try {
      return JSON.parse(localStorage.getItem(SESSION_KEY)) || null;
    } catch {
      return null;
    }
  };
  const write = (s) => {
    try {
      if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
      else localStorage.removeItem(SESSION_KEY);
    } catch {
      // private window without storage: the session lives until the page closes
      memory = s;
    }
  };
  let memory = null;
  const keep = (s) => ({ access_token: s.access_token, refresh_token: s.refresh_token, expires_at: Number(s.expires_at) || Math.floor(Date.now() / 1000) + (Number(s.expires_in) || 3600) });
  return {
    clear() { memory = null; write(null); },
    /** The link from the mail comes back with the session in the # part: take it and wipe the address at once. */
    capture() {
      if (/^#(?!\/).*\berror(_code)?=/.test(location.hash)) return history.replaceState(null, '', `${location.pathname}${location.search}#/signin?error=1`); // an old or used link
      if (!/^#(?!\/).*access_token=/.test(location.hash)) return undefined;
      const p = Object.fromEntries(new URLSearchParams(location.hash.slice(1)));
      history.replaceState(null, '', `${location.pathname}${location.search}#/chat`);
      if (p.access_token && p.refresh_token) write(keep(p));
      return undefined;
    },
    async token() {
      const s = read() || memory;
      if (!s?.access_token) return null;
      if (s.expires_at * 1000 - Date.now() > 60_000) return s.access_token;
      renewing ??= getApi().auth.refresh(s.refresh_token).then((n) => {
        write(keep(n));
        return n.access_token;
      }, (e) => {
        if (e.status >= 400 && e.status < 500) {
          write(null);
          return null;
        }
        throw e;
      }).finally(() => { renewing = null; });
      return renewing;
    },
  };
}

/**
 * @param {{mode?:'full'|'embed', root?:HTMLElement, getToken?:()=>Promise<string|null>, onUnauthorized?:()=>void}} [o]
 *   embed: chat, approvals and notifications only; the frame gives the token and is told when it no longer works
 * @returns {{api:import('./api.js').Api, state:object, bus:object, navigate:(hash:string)=>void, reload:()=>Promise<void>, stop:()=>void}}
 */
export function startApp({ mode = 'full', root = document.getElementById('app'), getToken, onUnauthorized } = {}) {
  const config = window.KAPKA_CONFIG || {};
  const embed = mode === 'embed';
  const phone = matchMedia('(max-width: 759px)');
  const cleanup = [];
  const listen = (target, type, fn, options) => {
    target.addEventListener(type, fn, options);
    cleanup.push(() => target.removeEventListener(type, fn, options));
  };
  const state = createState();
  const bus = createBus();
  const session = !embed && config.supabaseUrl ? supabaseSession(() => api) : null;
  session?.capture();

  const api = createApi({
    base: config.apiBase || '', supabaseUrl: config.supabaseUrl, supabaseKey: config.supabaseKey,
    getToken: getToken || (session ? () => session.token() : undefined),
    onEvent, onReset, onStatus: (s) => state.set('connection', s), onUnauthorized: signedOut, onSecondStep: () => { if (parseHash(location.hash).screen !== 'signin') navigate('#/signin?code=1'); },
    onDemo: () => state.set('demo', true),
  });

  const allowed = embed ? EMBED_SCREENS : SCREENS;
  const agentName = () => state.get('agent')?.name || W.app;
  const navigate = (hash) => {
    const to = hash.startsWith('#') ? hash : `#${hash.startsWith('/') ? '' : '/'}${hash}`;
    if (to === location.hash) void route();
    else location.hash = to;
  };
  const ctx = {
    api, state, bus, navigate, mode,
    toast: (text, kind = 'ok') => { toast({ text, kind }); },
    confirm: confirmDialog,
    openPanel, closePanel, // the right column (a full screen on a phone); used when a view wants to show something beside itself
  };

  // ---- layout ----
  const face = hero({ look: { kind: 'ted' }, size: '46px', class: 'mini' });
  const nameEl = h('b', null, W.app);
  const handleEl = h('small');
  const stateEl = h('span', { class: 'chipst', role: 'status' });
  const bell = iconButton({ icon: 'bell', label: W.screens.notifications, onClick: () => navigate('#/notifications') });
  const nowButton = iconButton({ icon: 'act', label: W.nav.now, onClick: toggleNow });
  const railButton = iconButton({ icon: 'menu', label: W.nav.main, onClick: toggleRail, class: 'railb' });
  const backButton = h('a', { class: 'rb backb', href: '#/chat', 'aria-label': W.nav.back, title: W.nav.back, hidden: true }, icon('back'));
  const callButton = iconButton({ icon: 'phone', label: W.nav.call, onClick: () => navigate('#/call') });
  const topbar = h('header', { class: 'top' }, embed ? null : railButton, embed ? null : backButton,
    h('button', { class: 'who', type: 'button', title: embed ? null : W.nav.profile, disabled: embed, onClick: toggleProfile }, face, h('span', null, nameEl, handleEl), embed ? null : icon('chev')),
    stateEl, h('span', { class: 'sp' }), embed ? null : callButton, embed ? null : nowButton, bell,
    embed ? h('a', { class: 'rb', href: '/', target: '_blank', rel: 'noopener', 'aria-label': W.nav.openFull, title: W.nav.openFull }, icon('out'))
      : null);
  const banners = h('div', { class: 'bans', 'aria-live': 'polite' });
  const place = h('div', { class: 'view', id: 'view', tabindex: '-1', role: 'region' });
  const dots = h('ul', { class: 'sts' });
  const narrow = matchMedia('(max-width: 999px)'); // the menu lies over the conversation
  const railList = h('div', { class: 'sl scr' });
  // долу в менюто: „Нов“ вляво, търсенето и настройките вдясно; същите действия не се повтарят горе
  const railFresh = h('button', { class: 'nov', type: 'button', onClick: () => { closeRail(); void newChat(); } }, icon('pen'), h('span', null, W.nav.fresh));
  const railFind = iconButton({ icon: 'find', label: W.nav.search, onClick: () => railView?.toggleSearch?.() });
  const railGear = h('a', { class: 'rb', href: '#/settings', 'aria-label': W.screens.settings, title: W.screens.settings, onClick: closeRail }, icon('gear'));
  const rail = embed ? null : h('nav', { class: 'side', 'aria-label': W.nav.main },
    h('div', { class: 'brand' }, h('a', { class: 'hm', href: '/', 'aria-label': W.nav.site, title: W.nav.site }, h('img', { src: new URL('../img/logo.webp', import.meta.url).href, alt: '' })), h('span', null, W.app), iconButton({ icon: 'tuck', label: W.nav.hideMenu, onClick: toggleRail, class: 'fold' })),
    railList,
    h('div', { class: 'sb' }, railFresh, h('div', { class: 'caps' }, railFind, railGear)));
  const shade = embed ? null : h('div', { class: 'shade', onClick: closeRail });
  const skip = h('button', { class: 'skip', type: 'button', onClick: () => place.focus() }, W.nav.skip);
  const main = h('main', null, topbar, banners, place);
  const panelHead = h('h2');
  const panelBody = h('div', { class: 'pb scr' });
  const panel = h('aside', { class: 'pan', 'aria-label': W.nav.panel, hidden: true }, h('div', { class: 'ph' }, panelHead, iconButton({ icon: 'x', label: W.actions.close, onClick: () => closePanel() })), panelBody);

  let canvas = root.querySelector('#sea');
  if (!canvas) canvas = h('canvas', { id: 'sea', 'aria-hidden': 'true' });
  root.replaceChildren(canvas, skip, ...[rail, shade, main, panel].filter(Boolean));
  root.classList.add('app');
  root.classList.toggle('embed', embed);
  try { root.classList.toggle('norail', localStorage.getItem(RAIL_KEY) === '0'); } catch { /* no storage: the menu starts open */ }
  startSea(canvas);
  startLive();

  // ---- the look follows the agent ----
  const runs = new Map(); // run id → status
  const speaking = new Set(); // messages being written now
  function mood() {
    const agent = state.get('agent');
    if (agent?.state === 'paused') return 'sleep';
    if (state.get('listening')) return 'hear';
    if (speaking.size) return 'talk';
    return [...runs.values()].some((s) => ACTIVE_RUNS.includes(s)) ? 'work' : 'idle';
  }
  function paintMood() {
    const m = mood();
    state.set('hero', m); // views that draw their own hero subscribe to this
    face.setState(m);
    const agent = state.get('agent');
    const lost = ['offline', 'reconnecting'].includes(state.get('connection'));
    const key = lost ? 'offline' : agent?.state === 'paused' ? 'paused' : !agent || agent.state === 'setup' ? 'setup' : m === 'idle' ? 'active' : 'busy';
    if (stateEl.dataset.key !== key) {
      stateEl.dataset.key = key;
      stateEl.replaceChildren(h('i', { 'aria-hidden': 'true' }), h('span', null, W.agentState[key]));
    }
  }
  function paintAgent() {
    const agent = state.get('agent');
    const look = lookOf(agent);
    face.setLook(look);
    nameEl.textContent = agentName();
    handleEl.textContent = agent ? 'Onyx 7.3' : '';
    scene();
    paintMood();
    paintBanners();
    paintTitle();
  }
  function scene() {
    Sea.set(BARE.includes(state.get('screen')) ? 'open' : 'chat', Av.hex(lookOf(state.get('agent'))));
  }
  function paintTitle() {
    const n = (state.get('unread') || 0);
    const screen = W.screens[state.get('screen')];
    document.title = `${n ? `(${n}) ` : ''}${screen ? `${screen} · ` : ''}${agentName()}`;
  }
  function paintBanners() {
    const out = [];
    const alarms = state.get('alarms') || [];
    const meeting = state.get('reminder');
    const talking = Boolean(state.get('call')) && state.get('screen') !== 'call';
    const wrap = { flexWrap: 'wrap' };
    const words = { style: { flex: '1 1 170px', overflowWrap: 'anywhere' } };
    for (const n of alarms) out.push(h('div', { class: 'ban warn', role: 'alert', style: wrap }, icon('bell'), h('span', words, W.banners.alarm(n.title)), alarmButtons({ n, api, onDone: answered })));
    if (meeting) out.push(h('div', { class: 'ban', style: wrap }, icon('cal'), h('span', words, h('b', null, meeting.title), ' ', meeting.body), meetingButtons({ n: meeting, onDone: seen }), button({ label: W.banners.hide, kind: 'quiet', onClick: () => seen(meeting) })));
    if (talking) out.push(h('div', { class: 'ban', style: wrap }, icon('wave'), h('span', words, W.banners.call(agentName())), button({ label: W.banners.callBack, kind: 'primary', href: '#/call' }), button({ label: W.banners.callEnd, icon: 'x', kind: 'danger', onClick: () => state.get('call')?.end() })));
    if (state.get('lost')) out.push(h('p', { class: 'ban warn' }, icon('warn'), h('span', null, W.banners.offline)));
    if (state.get('agent')?.state === 'paused') {
      out.push(h('p', { class: state.get('agent').state_reason === 'safety' ? 'ban warn' : 'ban', style: wrap }, icon('pause'), h('span', words, state.get('agent').state_reason === 'safety' ? W.banners.safety(agentName()) : W.banners.paused(agentName())), state.get('agent').state_reason === 'safety' && !embed ? button({ label: W.banners.look, href: '#/activity' }) : null, embed ? null : button({ label: W.banners.resume, kind: 'primary', onClick: resume })));
    }
    const onyx = W.banners.onyx[state.get('onyx')];
    if (onyx && !embed) out.push(h('p', { class: 'ban warn', style: wrap }, icon('warn'), h('span', words, onyx), state.get('onyx') === 'signin' ? button({ label: W.banners.signIn, kind: 'primary', onClick: () => import('./ui/onyx-signin.js').then(({ askSignIn }) => askSignIn()) }) : button({ label: W.view.retry, onClick: () => import('./onyx.js').then(({ checkOnyx }) => checkOnyx()) })));
    const key = JSON.stringify([state.get('lost'), state.get('agent')?.state, state.get('agent')?.state_reason, agentName(), state.get('onyx'), alarms.map((n) => n.id), meeting?.id, talking]);
    if (banners.dataset.key === key) return; // a rebuilt banner would be read out again and lose the focus
    banners.dataset.key = key;
    banners.replaceChildren(...out);
  }
  function paintDots() {
    const line = (label, text, kind) => h('li', { title: `${label}: ${text}` }, h('i', { class: kind, 'aria-hidden': 'true' }), h('span', null, `${label}: ${text}`));
    const lost = state.get('lost');
    const cloud = (state.get('computers') || []).find((c) => c.kind === 'cloud');
    dots.replaceChildren(...[
      line(W.nav.server, lost ? W.status.offline : W.status.online, lost ? 'err' : 'ok'),
      line(W.nav.model, W.status.model[state.get('onyx')] ?? W.status.model.unknown, state.get('onyx') === 'ready' ? 'ok' : 'warn'),
      cloud && line(W.nav.cloud, W.computerStatus[cloud.status] || cloud.status, { ready: 'ok', busy: 'ok', starting: 'warn', error: 'err' }[cloud.status]),
    ].filter(Boolean));
  }
  // ---- alarms and reminders while the page is open ----
  const bellSound = createBell();
  let ringTimer = null;
  let reminderTimer = null;
  function ring(n) {
    if (!isRinging(n) || (state.get('alarms') || []).some((x) => x.id === n.id)) return;
    state.set('alarms', [...(state.get('alarms') || []), n]);
    bellSound.start();
    clearTimeout(ringTimer);
    ringTimer = setTimeout(() => bellSound.stop(), RING_MS); // the banner stays until it is answered
  }
  function hushAlarm(id) {
    const left = (state.get('alarms') || []).filter((n) => n.id !== id);
    state.set('alarms', left);
    if (!left.length) bellSound.stop();
  }
  /** The banner and the row in the list are one thing: answering either one answers both. */
  const answered = (n) => bus.emit('notification.answered', { id: n.id });
  cleanup.push(bus.on('notification.answered', ({ id }) => {
    hushAlarm(id);
    if (state.get('reminder')?.id === id) state.set('reminder', null);
    navigator.serviceWorker?.controller?.postMessage({ type: 'kapka:quiet', id }); // the other pages and the notification of the device
  }));
  function remind(n) {
    state.set('reminder', n);
    clearTimeout(reminderTimer);
    reminderTimer = setTimeout(() => state.set('reminder', null), Math.max(60_000, Date.parse(n.ref.starts_at) - Date.now() + AFTER_MS) || AFTER_MS);
  }
  function seen(n) {
    answered(n);
    if (!n.read_at) api.notifications.read([n.id]).then(loadUnread).catch(() => {}); // a failed mark only leaves it unread
  }
  /** Nothing private stays running or stored after a sign-out: the call, the microphone, kept sound, alarms. */
  function forget() {
    bus.emit('signed.out', {});
    clearTimeout(ringTimer);
    clearTimeout(reminderTimer);
    bellSound.stop();
    state.set('alarms', []);
    state.set('reminder', null);
  }

  let lostTimer = null;
  const paintCall = () => { callButton.hidden = state.get('settings')?.features?.voice === false; };
  const reactions = {
    profile(p) { railGear.title = [W.screens.settings, p?.display_name].filter(Boolean).join(' · '); },
    settings: paintCall, alarms: paintBanners, reminder: paintBanners, call: paintBanners,
    agent: paintAgent,
    connection(s) {
      clearTimeout(lostTimer);
      // a short hiccup is not worth a banner
      if (s === 'online' || !s) state.set('lost', false);
      else lostTimer = setTimeout(() => state.set('lost', true), s === 'offline' ? 0 : 1500);
      paintMood();
    },
    lost() { paintBanners(); paintDots(); },
    onyx() { paintBanners(); paintDots(); },
    computers: paintDots,
    listening: paintMood,
    unread(n) {
      bell.hidden = !n && !embed; // like the rest: it shows only when there is something to see
      bell.setBadge(n, n ? W.nav.unread(n) : '');
      paintTitle();
    },
    pending_approvals(n) {
      nowButton.setBadge(n, n ? `${W.nav.now}: ${W.nav.waiting(n)}` : '');
    },
    screen() { scene(); paintTitle(); paintBanners(); },
  };
  for (const [key, fn] of Object.entries(reactions)) cleanup.push(state.subscribe(key, fn));
  paintAgent();
  paintDots();

  // ---- live events ----
  const later = new Map();
  const soon = (key, fn) => { // several events in a row ask the server once
    clearTimeout(later.get(key));
    later.set(key, setTimeout(() => fn().catch(() => {}), 250));
  };
  const loadUnread = async () => { state.set('unread', (await api.notifications.list({ unread: true, limit: 1 })).unread ?? 0); };
  /** The decision may have been made on its card, so the notification about it has nothing more to say. */
  const seenDecision = async (id) => {
    const { items } = await api.notifications.list({ unread: true, limit: 100 });
    const ids = items.filter((n) => n.ref?.type === 'approval' && n.ref.id === id).map((n) => n.id);
    if (ids.length) await api.notifications.read(ids);
    await loadUnread();
  };
  const loadPending = async () => { state.set('pending_approvals', (await api.approvals.list({ status: 'pending', limit: 100 })).items.length); };
  const loadComputers = async () => { state.set('computers', (await api.computers.list()).items); };
  const loadHealth = async () => {
    const { model } = await api.meta.health();
    if (model) state.set('demo', model.name === 'demo');
  };
  const loadRuns = async () => {
    const { items } = await api.runs.list({ status: ACTIVE_RUNS });
    runs.clear();
    for (const r of items) runs.set(r.id, r.status);
    paintMood();
  };
  const cheer = (gesture, n) => {
    Live.play(gesture, n);
    if (n) {
      const box = (place.querySelector('.hero') || face).getBoundingClientRect();
      Sea.burst(box.left + box.width / 2, box.top + box.height / 2, n, box.width / 2);
    }
  };
  function onEvent({ type, data }) {
    switch (type) {
      case 'agent.state': {
        const agent = state.get('agent');
        if (agent) state.set('agent', { ...agent, state: data.state, state_reason: data.state_reason });
        if (data.state === 'setup' && !embed) void reload().then(route);
        break;
      }
      case 'run.started': runs.set(data.run_id, 'running'); break;
      case 'run.status': runs.set(data.run_id, data.status); break;
      case 'run.done':
        runs.delete(data.run_id);
        if (data.status === 'done') cheer('happy', 14);
        else if (data.status === 'failed') cheer('sad');
        break;
      case 'message.start': if (data.role === 'assistant') speaking.add(data.message_id); break;
      case 'message.done': speaking.delete(data.message?.id); break;
      case 'approval.created': soon('pending', loadPending); cheer('tilt'); break;
      case 'approval.decided':
        soon('pending', loadPending);
        if (data.approval_id) soon(`decided:${data.approval_id}`, () => seenDecision(data.approval_id));
        break;
      case 'notification.created':
        soon('unread', loadUnread);
        if (!embed && isAlarm(data.notification)) ring(data.notification);
        else if (!embed && isMeeting(data.notification)) remind(data.notification);
        break;
      case 'settings.updated': state.set('settings', data.settings); break;
      case 'adapters.status': state.set('adapters', data.adapters); soon('health', loadHealth); break;
      case 'computer.updated': case 'computer.control': if (!embed) soon('computers', loadComputers); break;
      default:
    }
    if (type.startsWith('run.') && data.status && !ACTIVE_RUNS.includes(data.status)) speaking.clear(); // a stopped run sends no message.done
    if (/^(run|message)\./.test(type)) paintMood();
    bus.emit(type, data);
  }
  /** The server no longer has what we missed: everything on the screen is loaded again. */
  function onReset() {
    speaking.clear();
    void reload().then(() => { bus.emit('reset', {}); return route(); }).catch(() => {});
  }

  // ---- session ----
  let ready = null; // promise of the first load
  let retryTimer = null;
  async function load() {
    const me = await api.auth.me();
    state.set('profile', me.profile);
    state.set('settings', me.settings);
    state.set('server_mode', me.mode);
    state.set('agent', me.agent);
    paintAgent();
    return me;
  }
  let counted = false;
  async function numbers() {
    counted = true;
    const jobs = [loadUnread(), loadPending(), loadHealth()];
    if (!embed) jobs.push(loadRuns(), loadComputers());
    await Promise.allSettled(jobs); // a missing number must not close the app
  }
  async function reload() {
    await load();
    await numbers();
  }
  /** Notifications belong to a sign-in. A browser that had them on before this sign-in is bound to it again. */
  async function keepPush() {
    if (embed || window.Notification?.permission !== 'granted') return;
    try {
      const made = await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription();
      if (made) await api.push.subscribe(made.toJSON());
    } catch {
      // the channel screen shows it; opening Kapka must not fail because of it
    }
  }
  function begin() {
    ready ??= load().then((me) => {
      api.connectEvents(me.last_event_seq);
      presence();
      void keepPush();
    }).catch((e) => {
      ready = null;
      throw e;
    });
    return ready;
  }
  function signedOut() {
    ready = null;
    counted = false;
    api.disconnectEvents();
    state.set('connection', undefined);
    if (embed) return onUnauthorized?.();
    session?.clear();
    forget();
    void sounds.clear();
    void dropShared();
    keepPlace(null);
    for (const key of ['unread', 'pending_approvals']) state.set(key, 0);
    state.set('agent', undefined);
    if (parseHash(location.hash).screen !== 'signin') navigate('#/signin');
    return undefined;
  }

  // ---- router ----
  let turn = 0;
  let mounted = null; // {module, el, screen}
  let firstView = true;
  let shownHash = '#/chat';
  const attempts = new Map();
  function unmount() {
    const old = mounted;
    mounted = null;
    if (!old) return;
    try {
      old.module.unmount?.();
    } catch (e) {
      console.error(e);
    }
    old.el.remove();
  }
  function showMessage(el) {
    unmount();
    place.replaceChildren(h('div', { class: 'screen' }, el));
  }
  const sad = () => hero({ ...pickLook(), state: 'sleep', size: '150px', class: 'hh' });
  const pickLook = () => ({ look: lookOf(state.get('agent')), color: state.get('agent')?.color });

  /** Which screen may be shown now: sign-in and setup come before the rest. */
  async function guard(screen) {
    if (screen === 'signin' && !embed) return screen;
    await begin();
    const needsSetup = () => { const a = state.get('agent'); return !a || a.state === 'setup'; };
    if (needsSetup() && screen !== 'setup') await load(); // it may have been made a moment ago
    if (needsSetup()) return embed ? 'embed-setup' : 'setup';
    return screen === 'setup' ? 'chat' : screen;
  }

  async function route() {
    const mine = ++turn;
    clearTimeout(retryTimer);
    // the icon of the app has no place of its own: an open app stays where it is, a closed one opens where the settings say
    const bare = !embed && /^#?\/?$/.test(location.hash);
    if (bare && mounted) return history.replaceState(null, '', shownHash);
    const params = parseHash(location.hash);
    if (!allowed.includes(params.screen)) {
      if (embed) return navigate('#/chat');
      return showMessage(emptyState({ hero: sad(), title: W.view.unknownTitle, text: W.view.unknownText, actions: [button({ label: W.view.toChat, kind: 'primary', href: '#/chat' })] }));
    }
    let screen;
    try {
      screen = await guard(params.screen);
    } catch (e) {
      if (mine !== turn || e.status === 401) return undefined;
      showMessage(emptyState({ hero: sad(), role: 'alert', title: W.view.serverTitle, text: e.code === 'offline' ? W.view.serverText : e.user_message || W.errors.internal, actions: [button({ label: W.view.retry, kind: 'primary', onClick: route })] }));
      retryTimer = setTimeout(route, 5000);
      return undefined;
    }
    if (mine !== turn) return undefined;
    if (screen === 'embed-setup') {
      return showMessage(emptyState({ hero: sad(), title: W.view.embedSetupTitle, text: W.view.embedSetupText, actions: [h('a', { class: 'b l', href: '/', target: '_blank', rel: 'noopener' }, W.nav.openFull)] }));
    }
    if (screen !== params.screen) {
      history.replaceState(null, '', `#/${screen}`);
      Object.assign(params, { screen, id: undefined, rest: [], query: {} });
    }
    if (bare && screen === 'chat') {
      const last = lastPlace();
      const to = state.get('settings')?.features?.open_in_chat === false ? last.hash : last.chat;
      const place_ = parseHash(to);
      if (typeof to === 'string' && to.startsWith('#/') && allowed.includes(place_.screen) && !BARE.includes(place_.screen)) {
        history.replaceState(null, '', to);
        return show(place_.screen, place_, mine);
      }
      history.replaceState(null, '', '#/chat');
    }
    return show(screen, params, mine);
  }

  async function show(screen, params, mine) {
    closeAll();
    if (phone.matches) closePanel();
    if (!counted && !['signin', 'setup'].includes(screen)) void numbers();
    state.set('screen', screen);
    root.classList.toggle('bare', BARE.includes(screen));
    backButton.hidden = screen === 'chat';
    if (!embed && !BARE.includes(screen)) void fillRail();
    closeRail();
    if (screen !== 'chat') closeProfile();
    place.setAttribute('aria-label', W.screens[screen]);
    const wait = setTimeout(() => { if (mine === turn) { unmount(); place.replaceChildren(h('div', { class: 'screen mid' }, spinner())); } }, 180);
    const attempt = attempts.get(screen) || 0;
    let module;
    try {
      // a failed import is remembered by the browser under its address, so a retry needs a new one
      module = await import(`./views/${screen}.js${attempt ? `?retry=${attempt}` : ''}`);
      if (typeof module.mount !== 'function') throw new TypeError(`views/${screen}.js has no mount()`);
    } catch (e) {
      clearTimeout(wait);
      if (mine === turn) viewFailed(screen, e, W.view.failText);
      return;
    }
    clearTimeout(wait);
    if (mine !== turn) return;
    unmount();
    const el = h('div', { class: `screen s-${screen}` });
    place.replaceChildren(el);
    mounted = { module, el, screen };
    shownHash = `#/${[screen, params.id, ...(params.rest || [])].filter(Boolean).map(encodeURIComponent).join('/')}`;
    if (!embed && !BARE.includes(screen)) keepPlace({ ...lastPlace(), hash: shownHash, ...(screen === 'chat' && { chat: shownHash }) });
    try {
      await module.mount(el, params, ctx);
      if (mine === turn) attempts.delete(screen);
    } catch (e) {
      if (mine === turn && e?.status !== 401) viewFailed(screen, e, W.view.failMount);
      return;
    }
    // after a change of screen the keyboard and the screen reader start from the new content
    if (mine === turn && !firstView && !place.contains(document.activeElement) && !document.querySelector('dialog[open]')) place.focus({ preventScroll: true });
    firstView = false;
  }

  function viewFailed(screen, error, text) {
    console.error(error);
    const again = (attempts.get(screen) || 0) + 1;
    attempts.set(screen, again);
    showMessage(emptyState({
      hero: sad(), role: 'alert', title: W.view.failTitle, text: error instanceof ApiError ? error.user_message : text(W.screens[screen]),
      actions: [
        button({ label: W.view.retry, kind: 'primary', icon: 're', onClick: route }),
        again > 1 && button({ label: W.view.reload, onClick: () => location.reload() }),
        screen !== 'chat' && button({ label: W.view.toChat, href: '#/chat' }),
        h('details', { class: 'why' }, h('summary', null, W.view.details), h('code', null, `views/${screen}.js: ${error?.message || error}`)),
      ].filter(Boolean),
    }));
  }

  // ---- right panel ----
  let panelClose = null;
  let panelFrom = null;
  const panelModal = () => {
    const over = !panel.hidden && phone.matches;
    main.inert = over;
    panel.setAttribute('role', over ? 'dialog' : 'complementary');
  };
  /** @param {{title:string, content:any, wide?:boolean, onClose?:()=>void}} o @returns {() => void} closes it, if it is still the same one */
  function openPanel({ title, content, wide = false, onClose }) {
    closePanel(true);
    panelFrom = document.activeElement;
    panelClose = { onClose };
    const mine = panelClose;
    panelHead.textContent = title;
    panelBody.replaceChildren(...[content].flat(Infinity).filter(Boolean));
    panel.classList.toggle('wide', wide);
    panel.hidden = false;
    root.classList.add('withpan');
    panelModal();
    if (phone.matches) panel.querySelector('button').focus();
    return () => { if (panelClose === mine) closePanel(); };
  }
  function closePanel(keepFocus = false) {
    if (!panelClose) return;
    const { onClose } = panelClose;
    panelClose = null;
    const hadFocus = panel.contains(document.activeElement);
    panel.hidden = true;
    root.classList.remove('withpan');
    panelBody.replaceChildren();
    panelModal();
    if (hadFocus && !keepFocus && panelFrom?.isConnected) panelFrom.focus();
    if (onClose) run(onClose);
  }
  listen(phone, 'change', panelModal);

  /** What Kapka does now: what waits for the owner and why, working tasks, computers. Follows the events while it is open. */
  function nowContent() {
    const box = h('div', null, spinner());
    const row = (href, name, title, sub, mark) => h('a', { class: 'row', href }, h('span', { class: 'ic' }, icon(name)), h('span', null, h('b', null, title), sub && h('small', null, sub)), mark);
    const part = (title, result, empty, draw) => [
      h('p', { class: 'sec' }, title),
      result.status === 'rejected' ? h('p', { class: 'txt' }, W.now.failed)
        : result.value.items.length ? list({ class: 'grp', items: result.value.items, render: draw }) : h('p', { class: 'txt' }, empty),
    ];
    const fill = async () => {
      const [waiting, signins, links_, tasks, computers] = await Promise.allSettled([api.approvals.list({ status: 'pending', limit: 10 }), api.signin.list({ status: 'pending' }), api.connections.list(), api.tasks.list({ status: ['running', 'queued', 'waiting_approval', 'waiting_owner'], limit: 10 }), api.computers.list()]);
      box.replaceChildren(
        ...part(W.now.waiting, waiting.status === 'rejected' ? waiting : { value: { items: [
          ...waiting.value.items.map((a) => (a.kind === 'question' ? ['decision', `#/approvals/${a.id}`, 'chat', a.summary || W.screens.approvals] : ['approval', `#/approvals/${a.id}`, 'shield', a.summary || W.screens.approvals])),
          ...(signins.value?.items || []).map((r) => ['signin', r.task_id ? `#/tasks/${encodeURIComponent(r.task_id)}` : r.conversation_id ? `#/chat/${encodeURIComponent(r.conversation_id)}` : '#/computer/cloud', 'key', W.now.signin(String(r.origin || '').replace(/^https?:\/\//, ''))]),
          ...(links_.value?.items || []).filter((c) => c.enabled !== false && ['needs_auth', 'expired'].includes(c.status)).map((c) => ['connection', '#/apps', 'plug', W.now.connection(c.label || c.provider)]),
        ] } }, W.now.nothingWaiting, ([kind, href, name, title]) => row(href, name, title, null, badge({ text: W.now.kinds[kind], kind: 'need' }))),
        ...part(W.now.working, tasks, W.now.nothingWorking, (t) => row(`#/tasks/${t.id}`, 'act', t.title, t.progress?.summary)),
        h('a', { class: 'row s', href: '#/tasks' }, icon('act'), h('span', null, W.now.allTasks)),
        h('a', { class: 'row s', href: '#/activity' }, icon('list'), h('span', null, W.now.wholeLog)),
        ...part(W.now.computers, computers, W.now.noComputers, (c) => row(`#/computer/${c.kind === 'cloud' ? 'cloud' : c.id}`, c.kind === 'cloud' ? 'pc' : 'lap', c.name || W.nav[c.kind], W.computerStatus[c.status] || c.status)),
      );
    };
    void fill();
    const off = ['approval.created', 'approval.decided', 'signin.requested', 'signin.updated', 'connection.updated', 'task.updated', 'computer.updated'].map((type) => bus.on(type, () => soon('now', fill)));
    return { box, off: () => { clearTimeout(later.get('now')); off.forEach((f) => f()); } };
  }
  let closeNow = null;
  function toggleNow() {
    if (closeNow) return closeNow();
    let part = null; // {el, off}
    const place_ = h('div');
    const choose = (id) => {
      part?.off();
      if (id === 'now') {
        const { box, off } = nowContent();
        part = { off };
        place_.replaceChildren(box);
      } else {
        const view = resultsView({ ctx });
        part = { off: view.destroy };
        place_.replaceChildren(view.el);
      }
    };
    const pick = tabs({ label: W.now.partsLabel, active: 'now', items: Object.entries(W.now.parts).map(([id, label]) => ({ id, label })), onChange: choose });
    choose('now');
    nowButton.setAttribute('aria-expanded', 'true');
    closeNow = openPanel({ title: W.nav.now, content: [pick, place_], onClose: () => { part.off(); closeNow = null; nowButton.setAttribute('aria-expanded', 'false'); } });
    return undefined;
  }

  // ---- actions of the bars ----
  let railView = null;
  async function fillRail() {
    if (railView) return;
    railView = {};
    try {
      const { conversationList } = await import('./views/chat.js');
      railView = conversationList({ ctx, onPick: closeRail, onMore: () => { closeRail(); toggleProfile(); } });
      railList.replaceChildren(railView.el);
    } catch (e) {
      railView = null; // the next screen tries again
      console.error(e);
    }
  }
  function closeRail() { root.classList.remove('railopen'); }
  function toggleRail() {
    if (narrow.matches) return void root.classList.toggle('railopen');
    const hidden = root.classList.toggle('norail');
    try { localStorage.setItem(RAIL_KEY, hidden ? '0' : '1'); } catch { /* no storage: it opens again next time */ }
  }
  let closeProfile_ = null;
  function closeProfile() { closeProfile_?.(); }
  /** Ted's profile: his picture, the call, the pause and everything that is set up or made. */
  function toggleProfile() {
    if (closeProfile_) return closeProfile_();
    const agent = state.get('agent');
    if (!agent) return undefined;
    const paused = agent.state === 'paused';
    const pauseIt = async () => {
      if (paused) await resume();
      else state.set('agent', (await api.agent.pause()).agent);
      closeProfile();
    };
    const waiting = { approvals: state.get('pending_approvals'), notifications: state.get('unread') };
    const line = (n) => h('a', { class: 'row s', href: `#/${n}`, 'aria-current': state.get('screen') === n ? 'page' : null }, icon(ICON[n]), h('span', null, W.profile.names[n] || W.screens[n]), waiting[n] ? h('i', { class: 'nb' }, waiting[n]) : null);
    const content = [
      h('div', { class: 'prof' }, hero({ ...pickLook(), size: '118px', state: mood() }), h('h3', null, agentName()), agent.handle ? h('small', null, `@${agent.handle}`) : null,
        h('div', { class: 'btns' },
          state.get('settings')?.features?.voice === false ? null : button({ label: W.nav.call, icon: 'phone', kind: 'primary', href: '#/call' }),
          button({ label: W.profile.edit, icon: 'pen', onClick: changeLook }),
          button({ label: paused ? W.banners.resume : W.profile.pause, icon: paused ? 'play' : 'pause', onClick: pauseIt }))),
      PROFILE.map(([title, names]) => [h('p', { class: 'sec' }, title), names.map(line)]),
      h('p', { class: 'sec' }, W.profile.state), dots,
    ];
    closeProfile_ = openPanel({ title: W.nav.profile, content, onClose: () => { closeProfile_ = null; } });
    return undefined;
  }
  async function newChat() {
    const { conversation } = await api.conversations.create({ kind: 'chat' });
    navigate(`#/chat/${encodeURIComponent(conversation.id)}`);
    Live.play('hello');
  }
  async function resume() {
    const { agent } = await api.agent.resume();
    state.set('agent', agent);
    ctx.toast(W.banners.resumed(agentName()));
    Live.play('jump');
  }
  function changeLook() {
    const agent = state.get('agent');
    if (!agent) return;
    const picker = heroPicker({ look: agent.look, color: agent.color });
    sheet({
      title: W.look.title, content: picker, wide: true, locked: true,
      actions: [{ label: W.actions.cancel }, { label: W.actions.save, kind: 'primary', onClick: async () => {
        const { agent: saved } = await api.agent.update(picker.value);
        state.set('agent', saved);
        ctx.toast(W.look.saved);
        cheer('spin', 24);
      } }],
    });
  }

  // ---- presence: push stays quiet while the owner is looking ----
  function presence() {
    if (!ready) return;
    const visible = document.visibilityState === 'visible';
    const id = state.get('conversation_id'); // set by the chat view
    api.auth.presence({ visible, ...(id ? { conversation_id: id } : {}) }).catch(() => {});
  }
  const pulse = setInterval(() => { if (document.visibilityState === 'visible') presence(); }, PRESENCE_MS);
  cleanup.push(() => clearInterval(pulse));
  listen(document, 'visibilitychange', () => {
    presence();
    if (document.visibilityState === 'visible') api.wake();
  });
  cleanup.push(state.subscribe('conversation_id', presence));

  // ---- kept sound: never older than a day, never of a signed-out owner ----
  if (!embed) {
    void sounds.list(); // reading deletes what is too old
    const tidy = setInterval(() => void sounds.list(), TIDY_MS);
    cleanup.push(() => clearInterval(tidy), state.subscribe('agent', (agent) => {
      if (agent) return;
      forget();
      void sounds.clear();
    }));
  }

  // ---- page-wide listeners ----
  listen(window, 'hashchange', () => void route());
  listen(window, 'keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented && panelClose && !document.querySelector('dialog[open]')) closePanel(); });
  // figures drawn with parts look towards the pointer; ice heroes do it by themselves
  let frame = 0;
  listen(window, 'pointermove', (e) => {
    if (frame || e.pointerType === 'touch') return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      document.documentElement.style.setProperty('--lx', `${((e.clientX / innerWidth - 0.5) * 7).toFixed(1)}px`);
      document.documentElement.style.setProperty('--ly', `${((e.clientY / innerHeight - 0.5) * 6).toFixed(1)}px`);
    });
  });
  // a handler that failed with a message for the owner shows it, wherever it was
  listen(window, 'unhandledrejection', (e) => {
    const error = e.reason;
    if (!error?.user_message) return;
    e.preventDefault();
    if (error.status !== 401) ctx.toast(error.user_message, 'error');
  });
  if (config.serviceWorker && !embed && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register(new URL('../sw.js', import.meta.url)).catch((e) => console.warn('service worker', e));
    listen(navigator.serviceWorker, 'message', (e) => {
      if (e.data?.type === 'kapka:open' && typeof e.data.hash === 'string') navigate(e.data.hash);
      if (e.data?.type === 'kapka:quiet') hushAlarm(e.data.id);
    });
  }

  void route();
  return {
    api, state, bus, navigate, reload,
    stop() {
      turn += 1;
      forget();
      clearTimeout(retryTimer);
      clearTimeout(lostTimer);
      for (const t of later.values()) clearTimeout(t);
      unmount();
      api.disconnectEvents();
      cleanup.splice(0).forEach((fn) => fn());
    },
  };
}

if (typeof document !== 'undefined' && document.getElementById('app')?.dataset.kapka === 'full') startApp();
