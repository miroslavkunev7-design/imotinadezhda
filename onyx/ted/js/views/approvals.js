// The approvals inbox: the same cards as in the chat. In the widget (embed) only the approvals routes are used and nothing links outside.
import { T } from '../texts/control.js';
import { T as C } from '../texts/common.js';
import { button, emptyState, h, spinner, tabs } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { approvalCard } from '../ui/approval-card.js';

const W = T.control.approvals;
const PAGE = 50;
const DECIDED = ['approved', 'denied', 'handed_off', 'answered', 'expired', 'cancelled'];
let current = null;

export async function mount(el, params, ctx) {
  const here = { off: [] };
  current = here;
  const { api, bus, state } = ctx;
  const embed = ctx.mode === 'embed';
  const tz = state.get('profile')?.timezone;
  const paused = () => state.get('agent')?.state === 'paused';
  const cards = new Map(); // id → card; a decided card stays where it was until the tab changes
  const titles = new Map(); // task id → title
  let tab = 'pending';
  let order = [];
  let cursor = null;
  let turn = 0;
  const body = h('div', null, spinner());
  const bar = tabs({ label: W.title, active: tab, items: Object.entries(W.tabs).map(([id, label]) => ({ id, label })), onChange: (id) => { tab = id; load().catch(failed); } });
  el.append(h('div', null, h('h1', { class: 'ttl' }, W.title), h('p', { class: 'txt' }, W.note), bar, body));
  const failed = (e) => { if (e?.status !== 401) ctx.toast(e?.user_message || C.common.errors.internal, 'error'); };

  function linkOf(a) {
    if (embed) return null;
    const row = (to, id, picture, text) => h('a', { class: 'row s', href: `#/${to}/${encodeURIComponent(id)}` }, icon(picture), h('span', null, text));
    if (a.task_id) return row('tasks', a.task_id, 'act', W.openTask(titles.get(a.task_id)));
    return a.conversation_id ? row('chat', a.conversation_id, 'chat', W.openTalk) : null;
  }
  function take(a, first = false) {
    if (cards.has(a.id)) cards.get(a.id).update(a);
    else {
      cards.set(a.id, approvalCard({ approval: a, api, tz, embed, link: linkOf(a), paused: paused(), onChange: (now, { rule } = {}) => { if (rule) ctx.toast(W.ruleMade); count(); } }));
    }
    if (!order.includes(a.id)) order = first ? [a.id, ...order] : [...order, a.id];
  }
  const count = () => { if (tab === 'pending') bar.setBadge('pending', cursor ? 0 : order.filter((id) => cards.get(id)?.approval.status === 'pending').length); };
  function draw() {
    if (current !== here) return;
    count();
    if (!order.length) {
      body.replaceChildren(tab === 'pending' ? emptyState({ icon: 'ok', title: W.empty, text: W.emptyText }) : h('p', { class: 'txt' }, W.emptyDecided));
      return;
    }
    body.replaceChildren(...order.map((id) => cards.get(id)), ...(cursor ? [button({ label: W.more, onClick: () => load(true) })] : []));
  }
  async function load(next = false) {
    const mine = ++turn;
    const answer = await api.approvals.list({ status: tab === 'pending' ? 'pending' : DECIDED, limit: PAGE, ...(next && cursor ? { cursor } : {}) });
    if (mine !== turn || current !== here) return;
    const items = answer.items.filter((a) => (a.status === 'pending') === (tab === 'pending'));
    if (!next) {
      const typed = document.activeElement; // a reload must not take away the card the owner is writing in
      for (const [id, card] of cards) if (!items.some((a) => a.id === id) || !card.contains(typed)) cards.delete(id);
      order = [];
    }
    cursor = answer.next_cursor || null;
    for (const a of items) take(a);
    draw();
  }
  /** Opened from a notification: this one card comes first, also when it is already decided. */
  async function show(id) {
    const { approval, task } = await api.approvals.get(id);
    if (current !== here || !approval) return;
    if (task?.id) titles.set(task.id, task.title);
    if (approval.status !== 'pending') {
      tab = 'decided';
      bar.select(tab);
      await load();
      if (current !== here) return;
    }
    order = order.filter((x) => x !== id);
    if (task?.id) cards.delete(id); // drawn again with the name of its task
    take(approval, true);
    draw();
    const card = cards.get(id);
    card.setAttribute('tabindex', '-1');
    card.scrollIntoView?.({ block: 'start' });
    card.focus?.();
  }

  here.off.push(bus.on('approval.created', ({ approval }) => { if (approval && tab === 'pending') { take(approval, true); draw(); } }));
  here.off.push(bus.on('approval.decided', (d) => {
    const card = cards.get(d.approval_id);
    if (card) card.update({ status: d.status, ...(d.decision_scope && { decision_scope: d.decision_scope }), ...(d.answer && { answer: d.answer }) });
    count();
  }));
  let online = true;
  here.off.push(state.subscribe('connection', (s) => { if (s === 'online' && !online) load().catch(() => {}); online = s === 'online'; }));
  if (!embed) {
    api.tasks.list({ limit: 100 }).then(({ items }) => {
      if (current !== here) return;
      for (const t of items) {
        titles.set(t.id, t.title);
        for (const card of cards.values()) if (card.approval.task_id === t.id) { const at = card.querySelector('a.row span'); if (at) at.textContent = W.openTask(t.title); }
      }
    }, () => {});
  }
  await load();
  if (params.id && current === here) {
    await show(params.id).catch((e) => {
      if (e?.code !== 'not_found') throw e;
      ctx.toast(W.gone, 'error');
    });
  }
}

export function unmount() {
  const old = current;
  current = null;
  old?.off.forEach((fn) => fn());
}
