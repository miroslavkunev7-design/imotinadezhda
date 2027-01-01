// Connecting an app right where it is needed: in the chat, in a task and at the end of the setup. A connection starts with reading only.
// The sign-in is on the page of the app and opens from a link the owner presses. Nothing is sent or continued by itself afterwards.
import { T } from '../texts/chat.js';
import { T as X } from '../texts/control.js';
import { badge, button, h, spinner } from './components.js';
import { icon } from './icons.js';
import { own } from './approval-card.js';

const W = T.chat.connect;
const NAMES = X.control.apps.providers;
const S = X.control.adapterStatus;
/** What serves an area. Simulations are last and always say what they are. */
export const AREAS = Object.freeze({
  mail: ['gmail', 'outlook_mail', 'sim_mail'], calendar: ['google_calendar', 'outlook_calendar', 'sim_calendar'], drive: ['google_drive', 'onedrive', 'sim_drive'],
  docs: ['google_docs'], contacts: ['google_contacts', 'sim_contacts'], home: ['home_assistant', 'sim_home'],
});
const TOOLS = {
  mail_search: 'mail', mail_read: 'mail', mail_draft: 'mail', mail_send: 'mail', calendar_list: 'calendar', calendar_create: 'calendar',
  drive_search: 'drive', drive_read: 'drive', drive_write: 'drive', drive_edit: 'docs', contact_search: 'contacts', home_list: 'home', home_control: 'home',
};
const KEYED = ['home_assistant', 'onepassword']; // an address and a key are typed in the screen "Apps"
const ICONS = { mail: 'mail', calendar: 'cal', drive: 'fold', docs: 'file', contacts: 'people', home: 'plug' };
const areaOf = (tool) => own(TOOLS, tool) ?? null;
/** Can this connection be used now? */
const works = (c) => c.status === 'connected' && c.enabled !== false;
/** The simulated drive edits its own documents, so for them "docs" needs nothing more. */
const serves = (area, c) => AREAS[area].includes(c.provider) || (area === 'docs' && c.provider === 'sim_drive');

/** Only a real https address may be opened for signing in. */
export function loginUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(u.hostname) ? u.href : null;
  } catch {
    return null;
  }
}

/** The area whose missing connection stopped this step, or null: the server says it in the entry of the log. @param {{tool?:string, ok?:boolean, error_code?:string|null}} entry */
export const missingArea = (entry) => (entry.ok === false && entry.error_code === 'not_connected' ? areaOf(entry.tool) : null);

/**
 * The apps of some areas, each with its state and one button.
 * @param {{api:object, bus?:object, areas?:string[], onConnected?:(connection:object)=>void}} o
 * @returns {{el:HTMLElement, load:()=>Promise<void>, ready:Promise<void>, has:()=>boolean, destroy:()=>void}} `has`: something that works is connected
 */
export function connectList({ api, bus, areas = Object.keys(AREAS), onConnected }) {
  const el = h('div', null, spinner());
  const links = new Map(); // provider → {url, id}: a sign-in that has been started here
  let items = [];
  let available = [];
  let dead = false;
  const told = new Set();
  const take = (connection) => {
    items = items.some((c) => c.id === connection.id) ? items.map((c) => (c.id === connection.id ? { ...c, ...connection } : c)) : [...items, connection];
    draw();
    if (works(connection) && !told.has(connection.id)) {
      told.add(connection.id);
      onConnected?.(connection);
    }
  };
  async function start(provider, old) {
    const { connection, auth_url: url } = old ? await api.connections.reconnect(old.id) : await api.connections.create({ provider, access: 'read' });
    if (dead) return;
    const safe = url ? loginUrl(url) : null;
    if (safe) links.set(provider, safe);
    if (connection) take(connection);
  }
  function row(area, provider) {
    const offer = available.find((a) => a.provider === provider);
    const have = items.find((c) => c.provider === provider && c.enabled !== false);
    if (!offer && !have) return null;
    const sim = provider.startsWith('sim_');
    const blocked = !have && !sim && [S.needs_key, S.off].includes(offer?.status?.status);
    const env = (offer?.status?.env || []).join(', ');
    const url = links.get(provider);
    const name = own(NAMES, provider) || offer?.title_bg || provider;
    const sub = have && works(have) ? W.connected : url ? W.waiting(new URL(url).host) : blocked ? W.needsKey(env) : sim ? W.sim : have ? W.expired : W.readOnly;
    let action;
    if (have && works(have)) action = badge({ text: W.done, kind: 'done' });
    else if (url) {
      action = button({ label: W.signin, icon: 'out', kind: 'primary', href: url });
      action.setAttribute('target', '_blank');
      action.setAttribute('rel', 'noopener noreferrer');
    } else if (KEYED.includes(provider)) action = button({ label: W.setup, href: '#/apps' });
    else if (!blocked) action = button({ label: have ? W.again : W.connect, kind: sim ? 'plain' : 'primary', onClick: () => start(provider, have) });
    action?.setAttribute('aria-label', `${action.textContent}: ${name}`);
    return h('div', { class: 'row s', style: { flexWrap: 'wrap', alignItems: 'center' }, dataset: { provider, ...(blocked && { blocked: '1' }) } }, h('span', { class: 'ic' }, icon(ICONS[area])),
      h('span', { style: { flex: '1 1 150px' } }, h('b', null, name), h('small', { style: { whiteSpace: 'normal' } }, sub)), sim ? badge({ text: X.control.simulated, kind: 'warn' }) : null, action);
  }
  function draw() {
    if (dead) return;
    el.replaceChildren(...areas.flatMap((area) => {
      const rows = AREAS[area].map((provider) => row(area, provider)).filter(Boolean).sort((a, b) => (a.dataset.blocked || 0) - (b.dataset.blocked || 0)); // what can be pressed comes first
      return rows.length ? [areas.length > 1 ? h('p', { class: 'sec' }, W.areas[area]) : null, h('div', { class: 'grp', style: { marginBottom: '8px' } }, rows)] : [];
    }).filter(Boolean));
    if (!el.children.length) el.replaceChildren(h('p', { class: 'txt' }, W.none));
  }
  async function load() {
    try {
      const answer = await api.connections.list();
      items = answer.items;
      available = answer.available || [];
      draw();
    } catch (e) {
      if (e?.status === 401) throw e;
      if (!dead) el.replaceChildren(h('p', { class: 'txt', role: 'alert' }, W.failed), button({ label: W.retry, icon: 're', onClick: load }));
    }
  }
  // the sign-in ends in another window; the server says when
  const off = bus?.on('connection.updated', ({ connection }) => {
    if (!connection || dead) return;
    if (works(connection)) links.delete(connection.provider);
    if (areas.some((area) => serves(area, connection))) take(connection);
  });
  const ready = load().catch(() => {});
  return { el, load, ready, has: () => items.some((c) => works(c) && areas.some((area) => serves(area, c))), destroy() { dead = true; off?.(); } };
}

/**
 * The card in the conversation: Kapka needed an app that is not connected.
 * @param {{api:object, bus:object, area:string, agentName:string, onContinue:()=>any, onChange?:()=>void, onStale?:()=>void}} o onContinue runs only when the owner presses it; onStale: the entry is old and the app is connected by now
 * @returns {HTMLElement} el.destroy()
 */
export function connectCard({ api, bus, area, agentName, onContinue, onChange, onStale }) {
  const go = h('div', { class: 'btns', hidden: true }, button({ label: W.go, icon: 'play', kind: 'primary', onClick: async () => { go.hidden = true; await onContinue(); } }));
  const mark = h('span', null, badge({ text: W.need, kind: 'need' }));
  const words = h('span', { role: 'status' }, h('b', null, W.title(W.areas[area])), h('small', { style: { whiteSpace: 'normal' } }, W.text(agentName)));
  let live = false; // connected through this card, while it was open
  const listed = connectList({ api, bus, areas: [area], onConnected: () => {
    live = true;
    go.hidden = false;
    mark.replaceChildren(badge({ text: W.done, kind: 'done' }));
    words.replaceChildren(h('b', null, W.areas[area]), h('small', { style: { whiteSpace: 'normal' } }, W.doneText));
    onChange?.();
  } });
  const el = h('article', { class: 'cn', 'aria-label': W.title(W.areas[area]) },
    h('div', { class: 'kt' }, h('span', { class: 'ic' }, icon(ICONS[area])), words, mark),
    h('div', { class: 'cc' }, listed.el), go);
  el.destroy = listed.destroy;
  el.hidden = true;
  void listed.ready.then(() => {
    if (!live && listed.has()) onStale?.();
    else el.hidden = false;
  });
  return el;
}
