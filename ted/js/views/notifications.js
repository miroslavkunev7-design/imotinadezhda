// Notifications: unread first. A click marks the row as read and opens what it is about.
import { T } from '../texts/control.js';
import { T as C } from '../texts/common.js';
import { badge, button, chip, emptyState, field, h, spinner } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { alarmButtons, isAlarm, isMeeting, isRinging, meetingButtons } from '../ui/ring.js';
import { dateTime, relative } from '../ui/time.js';
import { own } from '../ui/approval-card.js';
import { linkHash } from '../app.js';

const W = T.control.notifications;
const PAGE = 50;
const ICONS = { decision: 'hand', result: 'ok', update: 'info', reminder: 'clock', risk: 'warn', system: 'tune' };
const COLORS = { decision: 'need', result: 'done', risk: 'err', reminder: 'warn' };
let current = null;

export async function mount(el, params, ctx) {
  const here = { off: [] };
  current = here;
  const { api, bus, state } = ctx;
  const embed = ctx.mode === 'embed';
  const tz = state.get('profile')?.timezone;
  let items = [];
  let cursor = null;
  let unreadOnly = false;
  let kind = '';
  let turn = 0;
  const body = h('div', null, spinner());
  const filters = h('div', { class: 'chips', role: 'group', 'aria-label': W.filter, style: { marginBottom: '16px' } });
  const failed = (e) => { if (e?.status !== 401) ctx.toast(e?.user_message || C.common.errors.internal, 'error'); };
  const all = button({ label: W.markAll, icon: 'ok', disabled: true, onClick: async () => {
    await api.notifications.read('all');
    const at = new Date().toISOString();
    items = items.map((n) => ({ ...n, read_at: n.read_at || at }));
    state.set('unread', 0);
    ctx.toast(W.marked);
    draw();
  } });
  el.append(h('div', null, h('div', { class: 'kt', style: { flexWrap: 'wrap', marginBottom: '10px' } }, h('span', { style: { flex: '1 1 auto' } }, h('h1', { class: 'ttl', style: { margin: '6px 0' } }, W.title)), all), filters, body, embed ? null : alarmsPart(),
    embed ? null : h('div', { class: 'btns' }, button({ label: W.routes, icon: 'tune', kind: 'quiet', href: '#/settings/notifications' }))));

  function drawFilters() {
    const again = () => { drawFilters(); return load(); };
    filters.replaceChildren(chip({ label: W.onlyUnread, icon: 'bell', pressed: unreadOnly, onClick: () => { unreadOnly = !unreadOnly; return again(); } }),
      ...Object.entries(W.kinds).map(([id, label]) => chip({ label, pressed: kind === id, onClick: () => { kind = kind === id ? '' : id; return again(); } })));
  }
  /** Alarms: what is set, a new one, and taking one back. */
  function alarmsPart() {
    const X = W.alarms;
    const box = h('div', null, spinner());
    const name = field({ label: X.name, maxlength: 120, placeholder: X.nameValue });
    const at = field({ label: X.at, type: 'datetime-local' });
    const fill = async () => {
      let rows;
      try {
        ({ items: rows } = await api.alarms.list());
      } catch (e) {
        if (current === here) box.replaceChildren(h('p', { class: 'txt', role: 'alert' }, e?.user_message || C.common.errors.internal), button({ label: C.common.view.retry, onClick: fill }));
        return;
      }
      if (current !== here) return;
      box.replaceChildren(rows.length ? h('ul', { class: 'grp', style: { listStyle: 'none' } }, rows.map((a) => h('li', { class: 'row' }, h('span', { class: 'ic' }, icon('clock')), h('span', null, h('b', null, a.title), h('small', null, dateTime(a.at, { tz }))),
        button({ label: X.remove, kind: 'quiet', onClick: async () => { await api.alarms.remove(a.id); ctx.toast(X.removed); await fill(); } })))) : h('p', { class: 'txt' }, X.none));
    };
    const add = button({ label: X.add, icon: 'plus', onClick: async () => {
      const when = new Date(at.input.value); // the hour of this device, as its owner reads it
      const good = when.getTime() > Date.now();
      at.setError(good ? '' : X.bad);
      if (!good) return void at.input.focus();
      await api.alarms.create({ title: name.input.value.trim() || X.nameValue, at: when.toISOString() });
      name.input.value = '';
      at.input.value = '';
      ctx.toast(X.added);
      return fill();
    } });
    void fill();
    // an alarm set in words, or one that has just rung, changes the list
    here.off.push(bus.on('activity.appended', ({ entry }) => { if (entry?.tool?.startsWith('alarm_')) void fill(); }), bus.on('notification.created', ({ notification: n }) => { if (isAlarm(n)) void fill(); }));
    return h('div', null, h('h2', { class: 'sec' }, X.title), box, h('div', { class: 'card' }, h('div', { class: 'f2' }, name, at), h('div', { class: 'btns' }, add), h('p', { class: 'txt' }, X.hint)));
  }
  const answered = (n) => bus.emit('notification.answered', { id: n.id });
  here.off.push(bus.on('notification.answered', ({ id }) => {
    if (!items.some((x) => x.id === id && !x.read_at)) return;
    items = items.map((x) => (x.id === id ? { ...x, read_at: new Date().toISOString() } : x));
    state.set('unread', Math.max(0, (state.get('unread') || 0) - 1));
    draw();
  }));
  /** The same buttons as on the banner and on the device. */
  function answers(n) {
    if (embed || n.read_at) return null;
    if (isRinging(n)) return h('div', { class: 'btns', style: { margin: '0 14px 12px' } }, alarmButtons({ n, api, onDone: answered }));
    if (isMeeting(n) && !(Date.parse(n.ref.starts_at) < Date.now() - 30 * 60_000)) return h('div', { class: 'btns', style: { margin: '0 14px 12px' } }, meetingButtons({ n }));
    return null;
  }
  async function open(n) {
    if (!n.read_at) {
      const before = state.get('unread') || 0;
      items = items.map((x) => (x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x));
      state.set('unread', Math.max(0, before - 1));
      // the place it leads to matters more than the mark: a failed mark only leaves it unread
      api.notifications.read([n.id]).catch(() => { state.set('unread', before); });
      draw();
      answered(n); // opened: its banner goes too
    }
    const to = linkHash(n.link);
    if (to !== '#/notifications') ctx.navigate(to);
  }
  const row = (n) => h('li', null, h('button', { type: 'button', class: 'row', onClick: () => open(n) },
    h('span', { class: 'ic' }, icon(own(ICONS, n.kind) || 'bell')),
    h('span', null, h('b', null, n.title), n.body ? h('small', { style: { whiteSpace: 'pre-line' } }, n.body) : null,
      h('span', { style: { display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center', marginTop: '5px' } },
        badge({ text: own(W.kinds, n.kind) || n.kind, kind: own(COLORS, n.kind) || 'plain' }), n.read_at ? null : badge({ text: W.isNew, kind: 'plain' }), h('small', null, relative(n.created_at, { tz }))))), answers(n));
  function draw() {
    if (current !== here) return;
    const fresh = items.filter((n) => !n.read_at);
    const old = items.filter((n) => n.read_at);
    all.disabled = !fresh.length && !state.get('unread');
    if (!items.length) {
      body.replaceChildren(unreadOnly || kind ? h('p', { class: 'txt' }, W.nothing) : emptyState({ icon: 'bell', title: W.empty, text: W.emptyText }));
      return;
    }
    const group = (title, rows) => (rows.length ? [h('h2', { class: 'sec' }, title), h('ul', { class: 'grp', style: { listStyle: 'none' } }, rows.map(row))] : []);
    body.replaceChildren(...group(W.unread, fresh), ...group(W.read, old), ...(cursor ? [button({ label: W.more, onClick: () => load(true) })] : []));
  }
  async function load(next = false) {
    const mine = ++turn;
    const answer = await api.notifications.list({ ...(unreadOnly && { unread: true }), kind, limit: PAGE, ...(next && cursor ? { cursor } : {}) });
    if (mine !== turn || current !== here) return;
    items = next ? [...items, ...answer.items.filter((n) => !items.some((x) => x.id === n.id))] : answer.items;
    cursor = answer.next_cursor || null;
    if (Number.isFinite(answer.unread)) state.set('unread', answer.unread);
    draw();
  }
  here.off.push(bus.on('notification.created', ({ notification: n }) => {
    if (!n || (kind && n.kind !== kind) || items.some((x) => x.id === n.id)) return;
    items = [n, ...items];
    draw();
  }));
  let online = true;
  here.off.push(state.subscribe('connection', (s) => { if (s === 'online' && !online) load().catch(failed); online = s === 'online'; }));
  drawFilters();
  await load();
}

export function unmount() {
  const old = current;
  current = null;
  old?.off.forEach((fn) => fn());
}
