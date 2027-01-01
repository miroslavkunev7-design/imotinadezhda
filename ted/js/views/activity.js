// Activity: everything Kapka did or tried to do, newest first. The input and the result come already redacted from the server and are shown as plain text.
import { T } from '../texts/control.js';
import { T as C } from '../texts/common.js';
import { T as Chat } from '../texts/chat.js';
import { badge, button, chip, emptyState, h, select, sheet, spinner } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { clock, dateTime, dayKey, dayLabel, duration } from '../ui/time.js';
import { own } from '../ui/approval-card.js';

const W = T.control.activity;
const PAGE = 50;
const WEEK = 7 * 86_400_000;
const MAX_TEXT = 9000;
/** Filter → the types of the log. */
const TYPES = {
  all: null, tools: ['tool_call', 'rule_decision'], approvals: ['approval'], messages: ['message_out', 'message_in'], tasks: ['task', 'run'],
  schedule: ['schedule'], control: ['control', 'signin', 'data'], errors: ['error'],
};
const ICONS = { tool_call: 'spark', rule_decision: 'shield', approval: 'hand', message_out: 'send', message_in: 'chat', run: 'play', task: 'act', schedule: 'cal', control: 'tune', signin: 'key', data: 'file', error: 'warn' };
/** What Kapka can have done by itself; the other rows only tell about it. */
const DONE = ['tool_call', 'message_out', 'approval', 'schedule', 'signin', 'data', 'task'];
const DECISION = { allow: 'done', ask: 'need', handoff: 'need', deny: 'err' };
let current = null;

const pretty = (value) => {
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  return text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) + W.cut : text;
};
const path = (screen, id) => `#/${screen}/${encodeURIComponent(id)}`;
/** Names of tools and channels in words; another name is shown as it came. */
export const toolName = (name) => own(Chat.chat.tool.names, name)?.[0] || name;
const appName = (name) => own(W.apps, name) || own(T.control.channelNames, name) || own(T.control.apps.providers, name) || name;

export async function mount(el, params, ctx) {
  const here = { off: [] };
  current = here;
  const { api, bus, state } = ctx;
  const tz = state.get('profile')?.timezone;
  const filter = { type: 'all', failed: false, task: params.query?.task || '', run: params.query?.run || '' };
  let items = [];
  let cursor = null;
  let turn = 0;
  let rules = null; // id → title, loaded with the first opened row
  const rows = new Map(); // id → element: a new entry must not close what the owner has open

  const tiles = h('div', { class: 'tiles', role: 'group', 'aria-label': W.week });
  const byClass = h('div', { class: 'chips', style: { marginBottom: '16px' } });
  const filters = h('div', { class: 'chips', role: 'group', 'aria-label': W.type, style: { marginBottom: '12px' } });
  const more = h('div', { class: 'chips', style: { marginBottom: '16px', alignItems: 'center' } });
  const tasks = select({ label: W.task, value: filter.task, options: [{ value: '', label: W.allTasks }, ...(filter.task ? [{ value: filter.task, label: W.thisTask }] : [])], onChange: (id) => { filter.task = id; return reload(); } });
  const body = h('div', null, spinner());
  const reload = () => load().catch(failed);
  const failed = (e) => { if (e?.status !== 401) ctx.toast(e?.user_message || C.common.errors.internal, 'error'); };

  function drawFilters() {
    filters.replaceChildren(...Object.entries(W.types).map(([id, label]) => chip({ label, pressed: filter.type === id, onClick: () => { filter.type = id; drawFilters(); return reload(); } })));
    more.replaceChildren(...[
      chip({ label: W.onlyErrors, icon: 'warn', pressed: filter.failed, onClick: () => { filter.failed = !filter.failed; drawFilters(); return reload(); } }),
      filter.run ? chip({ label: W.thisRun, onRemove: () => { filter.run = ''; drawFilters(); void reload(); } }) : null,
    ].filter(Boolean));
  }
  el.append(h('div', null, h('h1', { class: 'ttl' }, W.title), h('p', { class: 'txt' }, W.note), h('p', { class: 'sec' }, W.week), tiles, byClass, filters, more, tasks, body));
  drawFilters();

  async function summary() {
    const to = new Date();
    const s = await api.activity.summary({ from: new Date(to.getTime() - WEEK).toISOString(), to: to.toISOString() });
    if (current !== here) return;
    const numbers = { tool_calls: s.tool_calls, runs: s.runs, asked: s.approvals?.asked, approved: s.approvals?.approved, denied: s.approvals?.denied, errors: s.errors };
    tiles.replaceChildren(...Object.entries(numbers).map(([key, n]) => h('div', { class: 'tile' }, h('strong', null, String(n ?? 0)), h('b', null, W.tiles[key]))));
    byClass.replaceChildren(...Object.entries(s.by_class || {}).filter(([, n]) => n).map(([key, n]) => chip({ label: W.byClass(own(W.classes, key) || key, n) })));
  }

  const loadRules = () => {
    rules ??= api.rules.list().then((r) => new Map([...(r.builtin || []).map((b) => [b.id, b.title_bg]), ...r.items.map((x) => [x.id, x.title])]), () => { rules = null; return new Map(); });
    return rules;
  };
  /** Stops first, then shows exactly what it was and what is left to do. */
  async function report(entry) {
    const what = entry.summary || toolName(entry.tool) || W.noSummary;
    if (!(await ctx.confirm({ title: W.reportTitle, text: W.reportText(what, dateTime(entry.at, { tz })), ok: W.reportOk, danger: true }))) return;
    const { agent, stopped_run: stopped, steps } = await api.activity.report(entry.id);
    if (agent) state.set('agent', { ...state.get('agent'), ...agent });
    const targets = (entry.targets || []).filter(Boolean).map(String);
    sheet({
      title: W.reported, text: `${W.reportedText}${stopped ? ` ${W.stoppedRun}` : ''}`, wide: true,
      content: [h('p', { class: 'sec' }, W.whatHappened), h('dl', { class: 'kv' }, [[W.facts.tool, what], [W.facts.at, dateTime(entry.at, { tz })], [W.facts.targets, targets.join(', ')], [W.facts.app, entry.app && appName(entry.app)]].filter(([, v]) => v).map(([k, v]) => [h('dt', null, k), h('dd', null, v)])),
        h('p', { class: 'sec' }, W.whatNow), h('ol', { class: 'ls' }, steps.map((s) => h('li', null, s.text, s.link && own(W.go, s.link.panel) ? [' ', h('a', { href: `#/${s.link.panel}` }, W.go[s.link.panel])] : null)))],
      actions: [{ label: C.common.actions.close }],
    });
  }
  function details(entry) {
    const targets = (Array.isArray(entry.targets) ? entry.targets : []).filter(Boolean).map(String);
    const rule = h('dd', null, '…');
    if (entry.rule_id) void loadRules().then((known) => { rule.textContent = known.get(entry.rule_id) || W.ruleGone; });
    const facts = [
      [W.facts.at, dateTime(entry.at, { tz })], [W.facts.who, own(W.actors, entry.actor)], [W.facts.tool, entry.tool && toolName(entry.tool)], [W.facts.app, entry.app && appName(entry.app)],
      [W.facts.kind, own(W.classes, entry.action_class)], [W.facts.targets, targets.length ? h('ul', { class: 'ls' }, targets.map((t) => h('li', null, t))) : null],
      [W.facts.took, Number.isFinite(entry.duration_ms) ? duration(entry.duration_ms) : null], [W.facts.error, entry.error_code && (own(C.common.errors, entry.error_code) || entry.error_code)],
    ].filter(([, v]) => v);
    const part = (heading, value) => (value === null || value === undefined ? null : [h('p', { class: 'sec' }, heading), h('div', { class: 'code' }, h('pre', { tabindex: '0' }, h('code', null, pretty(value))))]);
    const links = [
      entry.approval_id && button({ label: W.openApproval, icon: 'hand', href: path('approvals', entry.approval_id) }),
      entry.task_id && button({ label: W.openTask, icon: 'act', href: path('tasks', entry.task_id) }),
      entry.conversation_id && button({ label: W.openTalk, icon: 'chat', href: path('chat', entry.conversation_id) }),
      entry.run_id && filter.run !== entry.run_id && button({ label: W.openRun, icon: 'list', kind: 'quiet', onClick: () => { Object.assign(filter, { run: entry.run_id, type: 'all', failed: false, task: '' }); tasks.input.value = ''; drawFilters(); return reload(); } }),
      DONE.includes(entry.type) && entry.decision !== 'deny' && !['safety', 'not_allowed'].includes(entry.error_code) && button({ label: W.report, icon: 'warn', kind: 'danger', onClick: () => report(entry) }),
    ].filter(Boolean);
    return [h('dl', { class: 'kv' }, facts.map(([k, v]) => [h('dt', null, k), h('dd', null, v)]), entry.rule_id ? [h('dt', null, W.facts.rule), rule] : null),
      part(W.input, entry.input), part(W.result, entry.result), links.length ? h('div', { class: 'btns' }, links) : null];
  }
  function row(entry) {
    const inside = h('div', { class: 'ab' });
    const targets = (Array.isArray(entry.targets) ? entry.targets : []).filter(Boolean);
    const line = [clock(entry.at, tz), entry.app && appName(entry.app), targets[0] && (targets.length > 1 ? `${targets[0]} +${targets.length - 1}` : targets[0]), Number.isFinite(entry.duration_ms) ? duration(entry.duration_ms) : ''].filter(Boolean).join(' · ');
    const box = h('details', { class: 'grp', style: { marginBottom: '8px' } },
      h('summary', { class: 'row' }, icon(own(ICONS, entry.type) || 'spark'),
        h('span', null, h('b', null, entry.summary || (entry.tool && toolName(entry.tool)) || W.noSummary), h('small', null, line),
          h('span', { style: { display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '5px' } },
            own(W.decisions, entry.decision) ? badge({ text: W.decisions[entry.decision], kind: DECISION[entry.decision] }) : null,
            badge({ text: entry.ok === false ? W.failed : W.ok, kind: entry.ok === false ? 'err' : 'plain' }))),
        icon('chev')), inside);
    box.addEventListener('toggle', () => { if (box.open && !inside.childNodes.length) inside.append(...details(entry).flat(Infinity).filter(Boolean)); });
    return box;
  }
  function draw() {
    if (current !== here) return;
    if (!items.length) {
      const chosen = filter.type !== 'all' || filter.failed || filter.task || filter.run;
      body.replaceChildren(chosen ? h('p', { class: 'txt' }, W.nothing) : emptyState({ icon: 'act', title: W.empty, text: W.emptyText }));
      return;
    }
    const days = new Map();
    for (const entry of items) {
      const key = dayKey(entry.at, tz);
      if (!days.has(key)) days.set(key, []);
      if (!rows.has(entry.id)) rows.set(entry.id, row(entry));
      days.get(key).push(entry);
    }
    body.replaceChildren(...[...days.values()].map((day) => h('section', null, h('h2', { class: 'sec' }, dayLabel(day[0].at, { tz })), day.map((e) => rows.get(e.id)))),
      ...(cursor ? [button({ label: W.more, onClick: () => load(true) })] : []));
  }
  const query = () => ({ type: TYPES[filter.type], ok: filter.failed ? false : undefined, task_id: filter.task, run_id: filter.run });
  async function load(next = false) {
    const mine = ++turn;
    const answer = await api.activity.list({ ...query(), limit: PAGE, ...(next && cursor ? { cursor } : {}) });
    if (mine !== turn || current !== here) return;
    if (!next) rows.clear();
    items = next ? [...items, ...answer.items.filter((x) => !items.some((y) => y.id === x.id))] : answer.items;
    cursor = answer.next_cursor || null;
    draw();
  }
  const fits = (e) => (!TYPES[filter.type] || TYPES[filter.type].includes(e.type)) && (!filter.failed || e.ok === false) && (!filter.task || e.task_id === filter.task) && (!filter.run || e.run_id === filter.run);
  here.off.push(bus.on('activity.appended', ({ entry }) => {
    if (!entry || !fits(entry) || items.some((x) => x.id === entry.id)) return;
    items = [entry, ...items];
    draw();
  }));
  let online = true;
  here.off.push(state.subscribe('connection', (s) => { if (s === 'online' && !online) { load().catch(() => {}); summary().catch(() => {}); } online = s === 'online'; }));
  summary().catch(() => { if (current === here) tiles.replaceChildren(h('p', { class: 'txt' }, C.common.now.failed)); });
  api.tasks.list({ limit: 100 }).then(({ items: all }) => {
    if (current !== here) return;
    const known = all.some((t) => t.id === filter.task);
    tasks.input.replaceChildren(h('option', { value: '' }, W.allTasks), ...(filter.task && !known ? [h('option', { value: filter.task }, W.thisTask)] : []), ...all.map((t) => h('option', { value: t.id }, t.title)));
    tasks.input.value = filter.task;
  }, () => {});
  await load();
}

export function unmount() {
  const old = current;
  current = null;
  old?.off.forEach((fn) => fn());
}
