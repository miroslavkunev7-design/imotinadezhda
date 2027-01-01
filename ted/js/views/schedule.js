// Schedule: what runs by the clock, once, or after an event. The editor shows the next five times before anything is saved.
import { T } from '../texts/chat.js';
import { T as C } from '../texts/common.js';
import { badge, button, emptyState, field, h, list, select, sheet, spinner, tabs } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { dateTime } from '../ui/time.js';
import { own } from '../ui/approval-card.js';

const W = T.chat.schedule;
const F = W.form;
const A = C.common.actions;
const LAST_KIND = { done: 'done', failed: 'err', skipped: 'warn', missed: 'warn' };
const RUN_KIND = { done: 'done', failed: 'err', queued: 'run', running: 'run', waiting_owner: 'need', waiting_approval: 'need', waiting_signin: 'need' };
/** What each app can report (CORE-INTERFACES, connectors): the connection itself does not carry it. */
const EVENTS_BY_PROVIDER = {
  gmail: ['mail.new'], google_calendar: ['event.changed'], google_drive: ['file.changed'], outlook_mail: ['mail.new'], outlook_calendar: ['event.changed'], sim_mail: ['mail.new'], sim_calendar: ['event.changed'], sim_drive: ['file.changed'],
};
let current = null;

const appWord = (event) => own(W.eventWords.app, event) || W.eventWords.other;
const eventWords = (any) => (any || []).map((s) => (s.source === 'watch' ? W.eventWords.watch(s.url) : s.source === 'app' ? appWord(s.event) : own(W.eventWords, s.source) || W.eventWords.other)).join(W.eventWords.or);

/** datetime-local ↔ ISO in the browser's own zone. */
const toIso = (local) => (local ? new Date(local).toISOString() : '');
const toLocal = (iso) => {
  const d = new Date(iso);
  return iso && !Number.isNaN(d.getTime()) ? new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : '';
};

/**
 * The editor. @param {{ctx:object, schedule?:object|null, onSaved?:(schedule:object)=>void}} o
 * @returns {HTMLElement} the sheet
 */
export function scheduleSheet({ ctx, schedule = null, onSaved }) {
  const { api, state } = ctx;
  const tz = state.get('profile')?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const old = schedule?.trigger || null;
  let kind = old?.kind === 'phrase' ? 'time' : old?.kind || 'time';
  let turn = 0;
  let timer = null;

  const name = field({ label: F.name, required: true, maxlength: 200, value: schedule?.title || '' });
  const what = field({ label: F.instructions, placeholder: F.instructionsPlaceholder, multiline: true, rows: 4, maxlength: 8000, value: schedule?.instructions || '' });

  // ---- when ----
  const shown = h('div', { class: 'cc', 'aria-live': 'polite' });
  const phrase = field({ label: W.phrase, hint: W.phraseHint, placeholder: W.phrasePlaceholder, maxlength: 300, onInput: later });
  const rrule = field({ label: F.rrule, placeholder: 'FREQ=WEEKLY;BYDAY=MO;BYHOUR=9;BYMINUTE=0', maxlength: 500, autocapitalize: 'none', spellcheck: 'false', value: old?.kind === 'time' ? old.rrule : '', onInput: later });
  const from = field({ label: F.dtstart, type: 'datetime-local', value: old?.kind === 'time' ? (old.dtstart || '').slice(0, 16) : '', onInput: later });
  const exact = h('details', { class: 'grp', open: old?.kind === 'time' }, h('summary', { class: 'row s' }, h('span', null, F.advanced), icon('chev')), h('div', { class: 'ab' }, rrule, from));
  const once = field({ label: F.at, type: 'datetime-local', value: old?.kind === 'once' ? toLocal(old.at) : '', onInput: later });
  const events = h('div');
  const addEvent = button({ label: F.addSource, icon: 'plus', onClick: () => addSource() });
  const place = h('div');
  const types = tabs({ label: F.type, active: kind, items: Object.entries(F.types).map(([id, label]) => ({ id, label })), onChange: (id) => { kind = id; drawWhen(); later(); } });

  /** @returns {{trigger?:object, field?:object, error?:string}} the phrase wins over the exact rule when both are filled in */
  function readTime() {
    if (kind === 'once') {
      const at = toIso(once.input.value);
      if (!at) return { field: once, error: F.needWhen };
      return Date.parse(at) <= Date.now() ? { field: once, error: F.past } : { trigger: { kind: 'once', at, timezone: tz } };
    }
    const text = phrase.input.value.trim();
    if (text) return { trigger: { kind: 'phrase', text } };
    const rule = rrule.input.value.trim().replace(/^RRULE:/i, '');
    if (!rule) return { field: phrase, error: F.needWhen };
    return { trigger: { kind: 'time', rrule: rule, ...(from.input.value ? { dtstart: from.input.value } : {}), timezone: old?.timezone || tz } };
  }
  function later() {
    clearTimeout(timer);
    turn += 1;
    for (const f of [phrase, rrule, from, once]) f.setError('');
    if (kind === 'event') return;
    if (!readTime().trigger) shown.replaceChildren();
    else timer = setTimeout(preview, 350);
  }
  async function preview() {
    const { trigger } = readTime();
    const mine = ++turn;
    if (!trigger) return;
    try {
      const answer = await api.schedules.preview({ trigger, count: 5 });
      if (mine !== turn) return;
      const times = (answer.occurrences || []).slice(0, 5);
      shown.replaceChildren(h('p', null, h('b', null, answer.description_bg)), times.length ? h('p', { class: 'sec' }, W.previewTitle) : h('p', { class: 'txt' }, W.previewNone),
        h('ol', { class: 'tl' }, times.map((at) => h('li', null, h('time', { datetime: at }, dateTime(at, { tz }))))));
    } catch (e) {
      if (mine !== turn || e?.status === 401) return;
      shown.replaceChildren();
      const target = kind === 'once' ? once : trigger.kind === 'phrase' ? phrase : rrule;
      if (e?.code === 'bad_request') target.setError(trigger.kind === 'phrase' && e.details?.could_not_parse ? W.phraseBad : e.user_message);
      else shown.replaceChildren(h('p', { class: 'txt' }, W.previewFailed));
    }
  }

  // ---- events ----
  const sources = [];
  let apps = [];
  let channels = [];
  let hasMail = true;
  const sourceOptions = () => [
    { value: 'email', label: F.email, disabled: !hasMail }, { value: 'channel', label: F.channel, disabled: !channels.length }, { value: 'watch', label: F.watch },
    ...apps.flatMap((c) => (own(EVENTS_BY_PROVIDER, c.provider) || []).map((event) => ({ value: `app:${c.id}:${event}`, label: `${own(F.appEvents, event) || event} (${c.label || c.provider})` }))),
  ];
  const keyOf = (s) => (s.source === 'app' ? `app:${s.connection_id}:${s.event}` : s.source);
  function addSource(value = { source: hasMail ? 'email' : 'watch' }) {
    if (sources.length >= 5) return;
    sources.push({ key: keyOf(value), value });
    drawSources();
  }
  function drawSources() {
    events.replaceChildren(...sources.map((s, n) => {
      const options = sourceOptions();
      if (!options.some((o) => o.value === s.key)) options.push({ value: s.key, label: s.value.source === 'app' ? own(F.appEvents, s.value.event) || String(s.value.event) : own(F, s.value.source) || s.key });
      const pick = select({ label: `${F.source} ${n + 1}`, options, value: s.key, onChange: (key) => { s.key = key; s.value = {}; drawSources(); } });
      const f = s.value.filter || {};
      const set = (k) => (t) => { s.value.filter = { ...s.value.filter, [k]: t.trim() || undefined }; };
      const parts = s.key === 'watch' ? [
        s.url = field({ label: F.url, type: 'url', placeholder: 'https://', maxlength: 2000, value: s.value.url || '', onInput: (t) => { s.value.url = t.trim(); } }),
        s.every = field({ label: F.every, type: 'number', min: 15, max: 43200, value: s.value.check_every_minutes ?? 60, onInput: (t) => { s.value.check_every_minutes = Number(t); } }),
      ] : [
        s.key === 'channel' ? field({ label: F.channelName, value: f.channel || '', maxlength: 300, onInput: set('channel') }) : null,
        field({ label: F.from, value: f.from || '', maxlength: 300, onInput: set('from') }), field({ label: F.contains, value: f.contains || '', maxlength: 300, onInput: set('contains') }),
      ];
      return h('div', { class: 'res' }, pick, parts, sources.length > 1 ? button({ label: A.remove, icon: 'x', kind: 'quiet', onClick: () => { sources.splice(n, 1); drawSources(); } }) : null);
    }));
    addEvent.hidden = sources.length >= 5;
  }
  /** @returns {object|null} null after showing what is wrong */
  function readEvents() {
    let bad = null;
    const any = sources.map((s) => {
      if (s.key === 'watch') {
        const every = s.value.check_every_minutes ?? 60;
        const url = /^https?:\/\/[^\s/]+/i.test(s.value.url || '');
        s.url.setError(url ? '' : F.needUrl);
        s.every.setError(every >= 15 ? '' : F.badEvery);
        if (!url || !(every >= 15)) bad ??= url ? s.every : s.url;
        return { source: 'watch', url: s.value.url, check_every_minutes: Math.round(every) };
      }
      const filter = Object.fromEntries(Object.entries(s.value.filter || {}).filter(([, v]) => v));
      const extra = Object.keys(filter).length ? { filter } : {};
      if (s.key.startsWith('app:')) {
        const [, connection_id, event] = s.key.split(':');
        return { source: 'app', connection_id, event, ...extra };
      }
      return { source: s.key, ...(s.key === 'channel' ? { channel_id: s.value.channel_id || channels[0]?.id } : {}), ...extra };
    });
    if (bad) bad.input.focus();
    return bad ? null : { kind: 'event', any };
  }
  for (const s of old?.kind === 'event' ? old.any : [{ source: 'email' }]) sources.push({ key: keyOf(s), value: structuredClone(s) });
  // what can be watched is known only after two questions; the form does not wait for them
  void Promise.allSettled([api.connections.list(), api.channels.list()]).then(([c, ch]) => {
    apps = (c.value?.items || []).filter((x) => x.status === 'connected' && x.enabled !== false);
    channels = (ch.value?.items || []).filter((x) => x.status === 'active' && ['slack', 'teams'].includes(x.kind));
    // without a mailbox of Kapka such a schedule would never start; an old one is shown as it is
    hasMail = !ch.value || (ch.value.items || []).some((x) => x.kind === 'email' && ['active', 'error'].includes(x.status));
    if (!hasMail && old?.kind !== 'event') for (const s of sources) if (s.key === 'email') Object.assign(s, { key: 'watch', value: {} });
    drawSources();
  });
  function drawWhen() {
    place.replaceChildren(...(kind === 'time' ? [phrase, exact, shown] : kind === 'once' ? [once, shown] : [h('p', { class: 'txt' }, F.sourcesHint), events, addEvent]));
  }

  // ---- the rest ----
  const d = schedule?.deliver || { to: 'main', notify: 'always' };
  const deliver = select({ label: F.deliver, value: d.to, options: Object.entries(F.deliverTo).filter(([v]) => v !== 'conversation' || d.to === 'conversation').map(([value, label]) => ({ value, label })) });
  const notify = select({ label: F.notify, value: d.notify, options: Object.entries(F.notifies).map(([value, label]) => ({ value, label })) });
  const ends = field({ label: F.ends, type: 'date', value: toLocal(schedule?.ends_at).slice(0, 10) });
  const max = field({ label: F.max, type: 'number', min: 1, value: schedule?.max_runs ?? '' });
  const missed = select({ label: F.missed, value: schedule?.missed_policy || 'run_once', options: Object.entries(F.missedOptions).map(([value, label]) => ({ value, label })) });
  // the habit is chosen once: the change call has no such field
  const skill = schedule ? null : select({ label: F.skill, value: '', options: [{ value: '', label: F.noSkill }] });
  if (skill) {
    api.skills.list().then(({ items }) => {
      const chosen = skill.input.value;
      skill.input.replaceChildren(h('option', { value: '' }, F.noSkill), ...items.filter((s) => s.enabled !== false).map((s) => h('option', { value: s.name }, s.title || s.name)));
      skill.input.value = chosen;
    }, () => {});
  }
  const more = h('details', { class: 'grp' }, h('summary', { class: 'row s' }, h('span', null, F.more), icon('chev')), h('div', { class: 'ab' }, h('div', { class: 'f2' }, ends, max), missed, skill));

  async function save() {
    const title = name.input.value.trim();
    const instructions = what.input.value.trim();
    const count = max.input.value.trim();
    name.setError(title ? '' : F.needName);
    what.setError(instructions ? '' : F.needInstructions);
    max.setError(count && !(Number.isInteger(Number(count)) && Number(count) > 0) ? F.badMax : '');
    let trigger = null;
    if (kind === 'event') trigger = readEvents();
    else {
      const read = readTime();
      if (read.error) read.field.setError(read.error);
      trigger = read.trigger || null;
    }
    const wrong = [name, what, phrase, rrule, once, max].find((f) => f.isConnected !== false && f.input.getAttribute('aria-invalid'));
    if (wrong || !trigger) {
      wrong?.input.focus();
      return;
    }
    const same = old && JSON.stringify(trigger) === JSON.stringify(old);
    const body = {
      title, instructions, ...(same ? {} : { trigger }), deliver: { ...d, to: deliver.input.value, notify: notify.input.value }, missed_policy: missed.input.value,
      ends_at: ends.input.value ? toIso(`${ends.input.value}T23:59`) : null, max_runs: count ? Number(count) : null, ...(skill?.input.value ? { skill: skill.input.value } : {}),
    };
    if (!schedule) for (const k of ['ends_at', 'max_runs']) if (body[k] === null) delete body[k];
    try {
      const answer = schedule ? await api.schedules.update(schedule.id, body) : await api.schedules.create(body);
      window_.close();
      ctx.toast(F.saved);
      onSaved?.(answer.schedule);
    } catch (e) {
      if (e?.details?.could_not_parse) {
        phrase.setError(W.phraseBad);
        phrase.input.focus();
      } else if (e?.details?.unsupported_event) ctx.toast(F.unsupported, 'error');
      else throw e;
    }
  }
  drawSources();
  drawWhen();
  const window_ = sheet({
    title: schedule ? F.editTitle : W.create, wide: true, locked: true,
    content: [name, what, h('p', { class: 'sec' }, F.type), types, place, h('div', { class: 'f2' }, deliver, notify), more],
    actions: [{ label: A.cancel }, { label: A.save, kind: 'primary', keep: true, onClick: save }],
    onClose: () => { clearTimeout(timer); turn += 1; },
  });
  if (kind !== 'event' && old) void preview();
  return window_;
}
export async function mount(el, params, ctx) {
  const here = { off: [] };
  current = here;
  const { api, bus, state } = ctx;
  const tz = state.get('profile')?.timezone;
  const schedules = new Map();
  const words = new Map(); // schedule → its description in Bulgarian
  let followups = [];
  const body = h('div', null, spinner());
  const later = h('div');
  let group = 'active';
  const bar = tabs({ label: W.title, active: group, items: Object.entries(W.groups).map(([id, label]) => ({ id, label })), onChange: (id) => { group = id; draw(); } });
  const edit = (schedule) => { scheduleSheet({ ctx, schedule, onSaved: (s) => { if (s) take(s); draw(); } }); };
  el.append(h('div', null, h('div', { class: 'kt' }, h('span', null, h('h1', { class: 'ttl' }, W.title)), button({ label: W.create, icon: 'plus', kind: 'primary', onClick: () => edit(null) })), bar, body, later));

  function take(s) {
    const before = schedules.get(s.id);
    if (before && JSON.stringify(before.trigger) !== JSON.stringify(s.trigger)) words.delete(s.id);
    // an event of the stream has no ready text for the next time, and the old one may be wrong
    schedules.set(s.id, { ...s, next_run_local: s.next_run_local ?? (before?.next_run_at === s.next_run_at ? before?.next_run_local : undefined) });
    describe(s);
  }
  function describe(s) {
    if (words.has(s.id)) return;
    if (s.trigger.kind === 'event') words.set(s.id, eventWords(s.trigger.any));
    else if (s.trigger.kind === 'once') words.set(s.id, W.onceWords(dateTime(s.trigger.at, { tz })));
    else {
      words.set(s.id, '');
      api.schedules.preview({ trigger: s.trigger, count: 1 }).then(({ description_bg }) => { words.set(s.id, description_bg); if (current === here) draw(); }, () => words.delete(s.id));
    }
  }
  const act = (fn, text) => async () => {
    const answer = await fn();
    if (answer?.schedule) take(answer.schedule);
    if (text) ctx.toast(text);
    if (current === here) draw();
  };
  function runsSheet(s) {
    const content = h('div', null, spinner());
    const window_ = sheet({ title: W.runs, text: s.title, content });
    return api.schedules.get(s.id).then(({ runs }) => {
      content.replaceChildren(list({ items: runs || [], empty: h('p', { class: 'txt' }, W.noRuns), render: (r) => h('a', { class: 'row', href: `#/chat/${encodeURIComponent(r.conversation_id)}`, onClick: () => window_.close() },
        h('span', null, h('b', null, dateTime(r.started_at || r.created_at, { tz })), h('small', null, W.openRun)), badge({ text: own(T.chat.tasks.runStatus, r.status) || '', kind: own(RUN_KIND, r.status) })) }));
    }, (e) => { window_.close(); throw e; });
  }
  function card(s) {
    const next = s.status !== 'active' ? '' : s.next_run_local || (s.next_run_at ? dateTime(s.next_run_at, { tz }) : W.noNext);
    const facts = [[W.next, next], [W.last, s.last_run_at ? dateTime(s.last_run_at, { tz }) : W.never], [F.deliver, own(W.deliver, s.deliver?.to)]].filter(([, v]) => v);
    return h('article', { class: 'card' },
      h('div', { class: 'kt' }, h('span', { class: 'ic' }, icon(s.trigger.kind === 'event' ? 'bolt' : 'cal')), h('span', null, h('b', null, s.title), h('small', null, words.get(s.id))), s.last_run_status ? badge({ text: own(W.lastStatus, s.last_run_status) || '', kind: own(LAST_KIND, s.last_run_status) }) : null),
      s.status === 'paused' && s.paused_reason ? h('p', { class: 'txt' }, s.paused_reason) : null,
      h('dl', { class: 'kv' }, facts.map(([k, v]) => [h('dt', null, k), h('dd', null, v)])),
      h('div', { class: 'btns' },
        s.status === 'active' ? button({ label: W.runNow, icon: 'play', onClick: act(() => api.schedules.runNow(s.id), W.started) }) : null,
        s.status === 'active' ? button({ label: W.pause, icon: 'pause', onClick: act(() => api.schedules.pause(s.id)) }) : null,
        s.status === 'paused' ? button({ label: W.resume, icon: 'play', kind: 'primary', onClick: act(() => api.schedules.resume(s.id)) }) : null,
        s.status !== 'ended' ? button({ label: W.edit, icon: 'pen', onClick: () => edit(s) }) : null,
        button({ label: W.runs, icon: 'list', kind: 'quiet', onClick: () => runsSheet(s) }),
        s.status !== 'ended' ? button({ label: W.end, kind: 'danger', onClick: async () => { if (await ctx.confirm({ title: W.endTitle, text: W.endText(s.title), ok: W.end, danger: true })) await act(() => api.schedules.end(s.id))(); } }) : null));
  }
  function draw() {
    const rows = [...schedules.values()].filter((s) => s.status === group).sort((a, b) => String(a.next_run_at || '9').localeCompare(String(b.next_run_at || '9')) || a.title.localeCompare(b.title, 'bg'));
    body.replaceChildren(rows.length ? h('div', { class: 'gg' }, rows.map(card)) : emptyState({ icon: 'cal', title: schedules.size ? W.groups[group] : W.empty, text: schedules.size ? undefined : W.emptyText, actions: group === 'active' ? [button({ label: W.create, kind: 'primary', onClick: () => edit(null) })] : [] }));
    later.replaceChildren(h('h2', { class: 'sec' }, W.followups), followups.length ? h('div', { class: 'grp' }, followups.map((f) => h('div', { class: 'row' }, icon('clock'), h('span', null, h('b', null, f.note), h('small', null, dateTime(f.due_at, { tz }))),
      button({ label: W.cancelFollowup, kind: 'quiet', onClick: async () => { await api.followups.cancel(f.id); followups = followups.filter((x) => x.id !== f.id); ctx.toast(W.cancelled); draw(); } })))) : h('p', { class: 'txt' }, W.noFollowups));
  }
  const byDue = (a, b) => String(a.due_at).localeCompare(String(b.due_at));
  async function load() {
    const [s, f] = await Promise.all([api.schedules.list({ limit: 200 }), api.followups.list({ status: 'pending', limit: 100 }).catch(() => ({ items: followups }))]);
    if (current !== here) return;
    schedules.clear();
    s.items.forEach(take);
    followups = f.items.filter((x) => x.status === 'pending').sort(byDue);
    draw();
  }
  here.off.push(bus.on('schedule.updated', ({ schedule }) => { if (schedule) { take(schedule); draw(); } }));
  here.off.push(bus.on('followup.updated', ({ followup }) => {
    if (!followup) return;
    followups = followups.filter((x) => x.id !== followup.id);
    if (followup.status === 'pending') followups.push(followup);
    followups.sort(byDue);
    draw();
  }));
  let online = true;
  here.off.push(state.subscribe('connection', (x) => { if (x === 'online' && !online) load().catch(() => {}); online = x === 'online'; }));
  await load();
}

export function unmount() {
  const old = current;
  current = null;
  old?.off.forEach((fn) => fn());
}
