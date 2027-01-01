// Settings: the big buttons (pause, stop, reset, delete), notifications, what is kept and for how long, limits and use, the model, the cloud, keys and the state of every link.
// Each part is filled when it is opened. What widens access or deletes asks first and says what follows; nothing risky is chosen in advance.
import { saveBlob } from '../caps.js';
import { T } from '../texts/control.js';
import { T as C } from '../texts/common.js';
import { lookOf } from '../avatar.js';
import { accordion, badge, button, chip, field, h, heroPicker, iconButton, progress, select, sheet, spinner, table, toggle } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { dateTime, dayLabel, relative } from '../ui/time.js';
import { own } from '../ui/approval-card.js';
import { meetingOptions } from '../ui/meeting-options.js';

const W = T.control.settings;
const S = T.control.adapterStatus;
const A = C.common.actions;
const HANDLE = /^[a-z0-9-]{3,40}$/;
const ICONS = { kapka: 'spark', notifications: 'bell', data: 'file', limits: 'tune', model: 'brain', cloud: 'pc', access: 'key', phone: 'phone', status: 'plug' };
const CHIP = { [S.ok]: 'done', [S.needs_key]: 'need', [S.sim]: 'warn', [S.off]: 'plain' };
const HINT = { [S.ok]: 'ok', [S.needs_key]: 'needs_key', [S.sim]: 'sim', [S.off]: 'off' };
/** Channels a notification can go to; the list on the screen "Notifications" always has it. */
const ROUTES = ['web', 'push', 'email', 'telegram', 'viber', 'sms', 'slack', 'teams', 'phone'];
/** Retention: [smallest, largest, may be "until deleted"]. */
const KEEP = {
  conversations_days: [1, 3650, true], meeting_transcript_days: [1, 3650, true], files_days: [1, 3650, true], activity_days: [1, 3650, false], meeting_audio_hours: [0, 720, false],
  cloud_snapshot_days: [1, 365, false], deleted_grace_days: [0, 365, false], events_days: [1, 90, false], transient_events_minutes: [5, 1440, false],
};
const EVERY = [30, 60, 120, 180, 360, 720, 1440];
const SVG = 'http://www.w3.org/2000/svg';
const number = (n) => Math.round(Number(n) || 0).toLocaleString('bg-BG');
/** What counts towards the daily limit: everything the model was paid for except reading from its cache. */
const tokensOf = (d) => (d?.input_tokens || 0) + (d?.output_tokens || 0) + (d?.cache_write_tokens || 0);
let current = null;

/** The adapters as a table; also used by the test as the reference of the colours. */
export function adaptersTable(adapters) {
  const X = W.status;
  const kind = (s) => own(CHIP, s) || 'plain';
  return table({
    caption: W.sections.status[0], empty: h('p', { class: 'txt' }, X.empty), rows: adapters,
    columns: [
      { key: 'name', label: X.columns.name, render: (a) => h('b', null, a.name) },
      { key: 'status', label: X.columns.status, render: (a) => h('span', { style: { whiteSpace: 'nowrap' } }, badge({ text: a.status, kind: kind(a.status) })) },
      { key: 'env', label: X.columns.env, render: (a) => (a.env?.length ? h('span', { style: { font: '13px/1.5 ui-monospace, Consolas, monospace', whiteSpace: 'pre' } }, a.env.join('\n')) : X.none) },
      { key: 'hint', label: X.columns.hint, render: (a) => h('span', null, a.detail || X.hints[own(HINT, a.status)] || '') },
    ],
  });
}

/** Thirty days as plain bars. The numbers are also in the table under it. */
function bars(days, label) {
  const make = (tag, attrs) => { const el = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v)); return el; };
  const top = Math.max(1, ...days.map((d) => d.n));
  const svg = make('svg', { viewBox: `0 0 ${days.length * 10} 100`, preserveAspectRatio: 'none', role: 'img', 'aria-label': label });
  Object.assign(svg.style, { display: 'block', width: '100%', height: '120px' });
  days.forEach((d, i) => {
    const tall = d.n ? Math.max(2, (d.n / top) * 96) : 1;
    const bar = make('rect', { x: i * 10 + 1.5, y: 100 - tall, width: 7, height: tall, rx: 1.5, fill: d.n ? 'var(--c)' : '#ffffff40' });
    const title = make('title', {});
    title.textContent = d.text;
    bar.append(title);
    svg.append(bar);
  });
  return svg;
}
const radio = ({ label, options, value, onPick }) => {
  const name = `s${Math.random().toString(36).slice(2)}`;
  const inputs = Object.entries(options).map(([id, [title, hint]]) => {
    const input = h('input', { type: 'radio', name, value: id, checked: id === value, onChange: () => onPick(id) });
    return [id, input, h('label', { class: 'row' }, input, h('span', null, h('b', null, title), h('small', null, hint)))];
  });
  const el = h('div', { role: 'radiogroup', 'aria-label': label }, h('p', { class: 'sec' }, label), inputs.map(([, , row]) => row));
  el.set = (id) => { for (const [key, input] of inputs) input.checked = key === id; };
  return el;
};
const zones = (now) => {
  let all = [];
  try {
    all = Intl.supportedValuesOf('timeZone');
  } catch {
    // an older browser: only the current one
  }
  return [...new Set([now, ...all].filter(Boolean))].map((value) => ({ value, label: value.replaceAll('_', ' ') }));
};

export async function mount(el, params, ctx) {
  const here = { off: [] };
  current = here;
  const { api, bus, state } = ctx;
  const live = () => current === here;
  const tz = () => state.get('profile')?.timezone;
  const agent = () => state.get('agent') || {};
  const settings = () => state.get('settings') || {};
  const part = (name) => settings()[name] || {};
  /** Only the changed part goes to the server, which keeps the rest. */
  async function save(name, patch) {
    const { settings: now } = await api.settings.update({ [name]: patch });
    if (now) state.set('settings', now);
    ctx.toast(W.saved);
  }
  /** The notifications of this browser end with its sign-in. What fails here must not hold the owner back. */
  async function forgetPush() {
    try {
      const made = await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription();
      if (!made) return;
      await Promise.allSettled([api.push.unsubscribe(made.endpoint), made.unsubscribe()]);
    } catch {
      // no notifications in this browser
    }
  }
  const takeAgent = (now) => { if (now) state.set('agent', { ...agent(), ...now }); };
  const paints = {}; // section → repaint, only for the opened ones
  const block = (id, paint) => () => {
    const box = h('div');
    paints[id] = () => { if (live()) box.replaceChildren(...[paint()].flat(Infinity).filter(Boolean)); };
    paints[id]();
    return box;
  };
  /** A part that asks the server: a spinner, then the content, or a line with a new try. */
  const remote = (load, draw) => {
    const box = h('div', null, spinner());
    const again = async () => {
      try {
        const data = await load();
        if (live()) box.replaceChildren(...[draw(data, again)].flat(Infinity).filter(Boolean));
      } catch (e) {
        if (e?.status === 401) throw e;
        if (live()) box.replaceChildren(h('p', { class: 'txt', role: 'alert' }, e?.user_message || C.common.errors.internal), button({ label: C.common.view.retry, icon: 're', onClick: again }));
      }
    };
    void again();
    return box;
  };
  const asked = async (question, input, before, run) => {
    // a refused question leaves the choice as it was
    if (question && !(await ctx.confirm(question))) return void input.set(before);
    try {
      await run();
    } catch (e) {
      input.set(before);
      throw e;
    }
    return undefined;
  };

  // ---------- Kapka ----------
  let offered = ''; // an address that goes with the new name; it outlives the repaint that the new name causes
  function kapka() {
    const X = W.kapka;
    const a = agent();
    const name = field({ label: X.name, required: true, maxlength: 40, value: a.name || '' });
    const note = h('small', { role: 'status' });
    const take = h('div', { class: 'chips' });
    let timer = null;
    let turn = 0;
    const handle = field({ label: X.handle, hint: X.handleHint, maxlength: 40, value: a.handle || '', autocapitalize: 'none', spellcheck: 'false', autocomplete: 'off', onInput: () => {
      clearTimeout(timer);
      turn += 1;
      note.textContent = '';
      take.replaceChildren();
      handle.setError('');
      if (typed() && typed() !== a.handle) timer = setTimeout(() => { check().catch(() => {}); }, 400);
    } });
    handle.append(note, take);
    const typed = () => handle.input.value.trim().toLowerCase();
    async function check() {
      const mine = ++turn;
      const value = typed();
      if (!HANDLE.test(value)) return handle.setError(X.handleBad);
      const { available, suggestion } = await api.agent.checkHandle(value);
      if (!live() || mine !== turn) return undefined;
      if (available) note.textContent = X.handleFree;
      else {
        handle.setError(X.handleTaken);
        if (suggestion) take.replaceChildren(chip({ label: X.handleUse(suggestion), onClick: () => { handle.input.value = suggestion; return check(); } }));
      }
      return undefined;
    }
    const names = button({ label: X.save, kind: 'primary', onClick: async () => {
      clearTimeout(timer);
      const called = name.input.value.trim();
      const address = typed();
      name.setError(called ? '' : X.nameEmpty);
      const bad = address !== (a.handle || '') && !HANDLE.test(address);
      if (bad) handle.setError(X.handleBad);
      if (!called) return void name.input.focus();
      if (bad) return void handle.input.focus();
      const answer = await api.agent.update({ name: called, ...(address !== (a.handle || '') && { handle: address }) });
      offered = answer.suggested_handle || '';
      takeAgent(answer.agent);
      paints.kapka?.();
      ctx.toast(W.saved);
      return undefined;
    } });
    // the address is where mail comes in, so it changes only when the owner says so
    if (offered && offered !== a.handle) {
      take.replaceChildren(h('p', { class: 'txt', style: { margin: '4px 0' } }, X.handleNew(offered)), chip({ label: X.handleUse(offered), onClick: async () => {
        const { agent: now } = await api.agent.update({ handle: offered });
        offered = '';
        takeAgent(now);
        paints.kapka?.();
        ctx.toast(W.saved);
      } }));
    }
    const look = button({ label: X.look, icon: 'spark', onClick: () => {
      const now = lookOf(agent());
      const picker = heroPicker({ look: now, color: now.color });
      sheet({ title: C.common.look.title, wide: true, content: picker, actions: [{ label: A.cancel }, { label: A.save, kind: 'primary', onClick: async () => {
        takeAgent((await api.agent.update({ look: picker.value.look, color: picker.value.color })).agent);
        ctx.toast(X.lookSaved);
      } }] });
    } });
    const profile = state.get('profile') || {};
    const you = field({ label: X.yourName, maxlength: 80, value: profile.display_name || '', autocomplete: 'given-name' });
    const zone = select({ label: X.timezone, hint: X.timezoneHint, options: zones(profile.timezone), value: profile.timezone });
    const about = button({ label: X.profileSave, onClick: async () => {
      const { profile: now } = await api.profile.update({ display_name: you.input.value.trim(), timezone: zone.input.value });
      if (now) state.set('profile', { ...profile, ...now });
      ctx.toast(W.saved);
    } });
    const paused = a.state === 'paused';
    const run = button(paused ? { label: X.resume, icon: 'play', kind: 'primary', onClick: async () => {
      const { agent: now, resumed } = await api.agent.resume();
      takeAgent(now);
      ctx.toast(X.resumed(resumed));
    } } : { label: X.pause, icon: 'pause', onClick: async () => {
      takeAgent((await api.agent.pause()).agent);
      ctx.toast(X.paused);
    } });
    const call = part('features').voice === false ? null : button({ label: X.call, icon: 'wave', href: '#/call' });
    return [h('div', { class: 'f2' }, name, handle), h('div', { class: 'btns' }, names, look, call), h('div', { class: 'f2', style: { marginTop: '16px' } }, you, zone), h('div', { class: 'btns' }, about),
      h('p', { class: 'sec' }, X.run), h('p', { class: 'txt' }, paused ? X.pausedHint : X.pauseHint), h('div', { class: 'btns' }, run),
      h('p', { class: 'sec' }, X.danger), h('div', { class: 'btns' }, button({ label: X.stop, icon: 'stop', kind: 'danger', onClick: stop }), button({ label: X.reset, icon: 're', kind: 'danger', onClick: reset }), button({ label: X.remove, icon: 'bin', kind: 'danger', onClick: remove }))];
  }
  function stop() {
    const X = W.kapka;
    const schedules = toggle({ label: X.stopSchedules, hint: X.stopSchedulesHint, checked: false });
    sheet({ title: X.stopTitle, text: X.stopText, locked: true, content: [h('p', null, h('b', null, X.done)), schedules], actions: [{ label: A.cancel }, { label: X.stop, kind: 'danger', onClick: async () => {
      const { agent: now, stopped, schedules_active: left } = await api.agent.stop({ confirm: true, end_schedules: schedules.checked });
      takeAgent(now);
      ctx.toast(X.stopped(stopped, left));
    } }] });
  }
  /** Names for the ids of leftovers: after the deletion the server no longer has them. */
  const outside = new Map();
  let wasCloud = null;
  function rememberNames() {
    for (const c of state.get('computers') || []) {
      outside.set(c.id, c.name);
      if (c.kind === 'cloud') wasCloud = c.id;
    }
    api.connections.list().then(({ items }) => { for (const c of items) outside.set(c.id, c.label || own(T.control.apps.providers, c.provider) || c.provider); }, () => {});
  }
  /** What an outside service refused stays said, not hidden: some of it the owner has to close alone. */
  async function leftovers(rows) {
    if (!Array.isArray(rows) || !rows.length) return;
    const X = W.kapka;
    const swept = (id) => id.startsWith('file:') || id === `computer:${wasCloud}`;
    const words = (id) => {
      const at = id.indexOf(':');
      const [kind, rest] = [id.slice(0, at), id.slice(at + 1)];
      return `${own(X.notDoneNames, kind) || kind}: ${kind === 'channel' ? own(T.control.channelNames, rest) || rest : outside.get(rest) || rest}`;
    };
    const list = (title, ids) => (ids.length ? [h('p', null, title), h('ul', { class: 'ls' }, ids.map((id) => h('li', null, words(id))))] : null);
    await sheet({ title: X.notDoneTitle, locked: true, content: [list(X.notDone, rows.filter((id) => !swept(id))), list(X.notDoneSweep, rows.filter(swept))], actions: [{ label: A.ok, kind: 'primary' }] }).closed;
  }
  /** After a reset or a deletion everything on the screen is old: the app starts again from the server. */
  const restart = () => { state.set('agent', undefined); ctx.navigate('#/setup'); };
  function reset() {
    rememberNames();
    const X = W.kapka;
    const memories = toggle({ label: X.keepMemories, checked: true });
    const activity = toggle({ label: X.keepActivity, checked: true });
    const main = toggle({ label: X.keepMain, hint: X.keepMainHint, checked: true });
    const chats = toggle({ label: X.keepChats, checked: false });
    sheet({ title: X.resetTitle, locked: true, content: [h('p', null, X.resetGone), h('p', null, X.resetKept), h('p', null, h('b', null, X.done)), memories, activity, main, chats], actions: [{ label: A.cancel }, { label: X.resetOk, kind: 'danger', onClick: async () => {
      const answer = await api.agent.reset({ confirm: true, keep_memories: memories.checked, keep_activity: activity.checked, keep_main: main.checked, keep_chats: chats.checked });
      ctx.toast(X.resetDone);
      void leftovers(answer?.not_done).then(restart);
    } }] });
  }
  function remove() {
    rememberNames();
    const X = W.kapka;
    let go = null;
    const word = field({ label: X.removeType, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: 20, onInput: (v) => { go.disabled = v.trim() !== X.removeWord; } });
    const keep = { keep_files: toggle({ label: X.keepFiles, hint: X.keepFilesHint }), keep_pages: toggle({ label: X.keepPages, hint: X.keepPagesHint }), keep_main: toggle({ label: X.keepMain, hint: X.keepMainHint }), keep_chats: toggle({ label: X.keepChats }) };
    sheet({ title: X.removeTitle, text: X.removeText, locked: true, content: [h('p', null, h('b', null, X.done)), h('p', { class: 'txt' }, X.removeFirst), h('p', { class: 'sec' }, X.keepTitle), Object.values(keep), word], actions: [{ label: A.cancel }, { label: X.remove, kind: 'danger', disabled: true, ref: (b) => { go = b; }, onClick: async () => {
      const typed = word.input.value.trim();
      if (typed !== X.removeWord) return;
      const answer = await api.agent.remove(typed, Object.fromEntries(Object.entries(keep).map(([k, t]) => [k, t.checked])));
      ctx.toast(X.removed);
      void leftovers(answer?.not_done).then(restart);
    } }] });
  }

  // ---------- notifications ----------
  let linked = null; // kinds that are connected; null while unknown
  let simulated = new Set(); // kinds that only pretend
  const channelName = (kind) => (simulated.has(kind) ? `${T.control.channelNames[kind]} (${S.sim})` : T.control.channelNames[kind]);
  function notify() {
    const X = W.notify;
    const n = part('notifications');
    const routes = n.routes || {};
    const shown = ROUTES.filter((k) => k === 'web' || k === 'push' || linked?.has(k) || Object.values(routes).some((r) => r?.includes(k)));
    const cell = (kind, channel) => h('input', { type: 'checkbox', 'aria-label': X.to(X.kinds[kind], channelName(channel)), checked: (routes[kind] || []).includes(channel), onChange: async (e) => {
      const before = part('notifications').routes?.[kind] || [];
      const next = e.target.checked ? [...new Set([...before, channel])] : before.filter((c) => c !== channel);
      try {
        await save('notifications', { routes: { ...part('notifications').routes, [kind]: next } });
        if (!next.length && (kind === 'decision' || kind === 'risk')) ctx.toast(X.noRoute(X.kinds[kind]), 'error');
      } catch (err) {
        e.target.checked = before.includes(channel);
        throw err;
      }
    } });
    const quiet = n.quiet_hours || {};
    const hours = (patch) => save('notifications', { quiet_hours: { ...part('notifications').quiet_hours, ...patch } });
    const at = (key, label) => field({ label, type: 'time', value: quiet[key] || '', required: true, onChange: (v) => (v ? hours({ [key]: v }) : undefined) });
    const flag = (key, label) => toggle({ label, checked: n[key] !== false, onChange: (v) => save('notifications', { [key]: v }) });
    return [h('p', { class: 'txt' }, X.routesHint),
      table({ caption: X.routes, rows: Object.keys(X.kinds), columns: [{ key: 'kind', label: X.kind, render: (k) => X.kinds[k] }, ...shown.map((c) => ({ key: c, label: channelName(c), render: (k) => h('label', { style: { display: 'grid', placeItems: 'center start', minWidth: '44px', minHeight: '36px' } }, cell(k, c)) }))] }),
      h('div', { class: 'btns' }, button({ label: X.connectMore, icon: 'plug', kind: 'quiet', href: '#/channels' })),
      toggle({ label: X.quiet, hint: X.quietHint, checked: quiet.enabled, onChange: (enabled) => hours({ enabled }) }), h('div', { class: 'f2' }, at('from', X.from), at('to', X.to2)),
      flag('on_complete', X.onComplete), flag('on_question', X.onQuestion), flag('on_approval', X.onApproval),
      select({ label: X.digest, value: n.digest || 'off', options: Object.entries(X.digests).map(([value, label]) => ({ value, label })), onChange: (digest) => save('notifications', { digest }) })];
  }

  // ---------- data ----------
  function data() {
    const X = W.data;
    const now = part('retention');
    const rows = Object.entries(KEEP).map(([key, [min, max, open]]) => {
      const [label, unit] = X.fields[key];
      const n = field({ label: `${label}, ${unit}`, type: 'number', min, max, step: 1, inputmode: 'numeric', value: now[key] ?? '', disabled: open && (now[key] ?? null) === null });
      const forever = open ? toggle({ label: `${label}: ${X.forever}`, checked: now[key] === null || now[key] === undefined, onChange: (v) => { n.hidden = v; n.input.disabled = v; if (!v && !n.input.value) n.input.value = '365'; } }) : null;
      n.hidden = Boolean(forever?.checked);
      return { key, label, min, max, n, forever };
    });
    const store = button({ label: A.save, kind: 'primary', onClick: async () => {
      const patch = {};
      let bad = null;
      const shorter = [];
      for (const r of rows) {
        const old = part('retention')[r.key] ?? null;
        const text = r.n.input.value.trim();
        const value = r.forever?.checked ? null : Number(text);
        const wrong = value !== null && (!text || !Number.isInteger(value) || value < r.min || value > r.max);
        r.n.setError(wrong ? X.bad(r.min, r.max) : '');
        if (wrong) bad ??= r;
        else if (value !== old) {
          patch[r.key] = value;
          if (value !== null && (old === null || value < old)) shorter.push(r.label);
        }
      }
      if (bad) return void bad.n.input.focus();
      if (!Object.keys(patch).length) return ctx.toast(W.saved);
      if (shorter.length && !(await ctx.confirm({ title: X.shorterTitle, text: X.shorterText(shorter.join(', ')), ok: X.shorterOk, danger: true }))) return undefined;
      return save('retention', patch);
    } });
    const out = button({ label: X.export, icon: 'down', onClick: async () => {
      ctx.toast(X.exporting);
      const { blob, filename } = await api.agent.exportAll();
      if (!(await saveBlob(blob, filename || 'ted-export.zip'))) return;
      ctx.toast(X.exported);
    } });
    return [h('p', { class: 'txt' }, X.text), rows.map((r) => h('div', { style: { borderBottom: '1px solid var(--line)', marginBottom: '12px' } }, r.forever, r.n)), h('div', { class: 'btns' }, store),
      h('p', { class: 'sec' }, X.export), h('p', { class: 'txt' }, X.exportHint), h('div', { class: 'btns' }, out),
      h('p', { class: 'sec' }, X.encryptTitle), h('p', { class: 'txt' }, X.encryptHint),
      h('p', { class: 'sec' }, X.deletingTitle), h('ul', { class: 'ls' }, X.deleting.map((t) => h('li', { class: 'txt' }, t))),
      h('p', { class: 'sec' }, X.modelTitle), h('ul', { class: 'ls' }, X.model.map((t) => h('li', { class: 'txt' }, t))),
      h('p', { class: 'sec' }, X.servicesTitle), h('p', { class: 'txt' }, X.servicesText),
      state.get('adapters') ? services(state.get('adapters')) : remote(() => api.meta.adapters(), ({ adapters }) => services(adapters))];
  }
  /** Every outside service, what it gets, and whether it is switched on: the owner decides by this what to connect. */
  function services(adapters) {
    const X = W.data;
    const on = (test) => (adapters.some((a) => test(a) && a.status === S.ok) ? 'on' : 'off');
    const stateOf = (key) => (['page', 'depends', 'yours'].includes(key) ? key
      : key === 'google' ? on((a) => (a.env || []).includes('GOOGLE_CLIENT_ID'))
        : key === 'microsoft' ? on((a) => (a.env || []).includes('MICROSOFT_CLIENT_ID')) : on((a) => a.kind === key));
    return h('div', { class: 'grp' }, X.services.map(([name, key, what]) => {
      const now = stateOf(key);
      return h('div', { class: 'row s', style: { alignItems: 'flex-start', flexWrap: 'wrap' } }, h('span', { style: { flex: '1 1 210px' } }, h('b', null, name), h('small', { style: { whiteSpace: 'normal' } }, what)), badge({ text: X.serviceState[now], kind: now === 'on' ? 'done' : 'plain' }));
    }));
  }

  // ---------- the phone: sharing and quick actions ----------
  function phonePart() {
    const X = W.phone;
    const steps = (lines) => h('ol', { style: { margin: '0 0 14px', paddingInlineStart: '30px', color: 'var(--mist)' } }, lines.map((t) => h('li', { style: { marginBottom: '6px' } }, t)));
    const home = new URL('../../', import.meta.url);
    const address = { write: '#/chat?mode=write', dictate: '#/chat?mode=dictate', call: '#/call' };
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
    return [
      local ? h('p', { class: 'ban' }, icon('info'), h('span', null, X.local)) : null,
      h('p', { class: 'sec' }, X.install), h('ul', { class: 'ls' }, X.installSteps.map((t) => h('li', { class: 'txt' }, t))),
      h('p', { class: 'sec' }, X.share), h('p', { class: 'txt' }, X.shareAndroid), h('p', { class: 'txt' }, X.shareApple, ' ', h('a', { href: '#/channels' }, X.shareChannels)),
      h('p', { class: 'sec' }, X.quick), h('p', { class: 'txt' }, X.quickText),
      h('div', { class: 'grp' }, Object.entries(address).map(([id, hash]) => {
        const url = new URL(hash, home).href;
        return h('div', { class: 'row s' }, icon({ write: 'pen', dictate: 'mic', call: 'phone' }[id]), h('span', null, h('b', null, X.links[id]), h('small', { style: { whiteSpace: 'normal', overflowWrap: 'anywhere', userSelect: 'all' } }, url)),
          iconButton({ icon: 'copy', label: X.copy(X.links[id]), onClick: async () => {
            try {
              await navigator.clipboard.writeText(url);
              ctx.toast(X.copied);
            } catch {
              ctx.toast(X.copyFailed, 'error');
            }
          } }));
      })),
      h('p', { class: 'sec' }, X.apple), steps(X.appleSteps), h('p', { class: 'txt' }, X.microphone)];
  }

  // ---------- limits ----------
  let usage = null; // {today, history, limits}
  const loadUsage = async () => { usage = await api.usage.get(30); return usage; };
  function usageBars(u) {
    const X = W.limits;
    const max = { ...u.limits, ...part('limits') };
    const t = u.today || {};
    const rows = [['runs', t.runs, max.runs_per_day], ['tokens', tokensOf(t), max.model_tokens_per_day], ['cloud', (t.cloud_seconds || 0) / 60, max.cloud_minutes_per_day], ['emails', t.emails_sent, max.emails_per_day], ['messages', t.messages_sent, max.messages_per_day], ['searches', t.web_searches, max.web_searches_per_day]];
    return [h('p', { class: 'sec' }, X.today), t.blocked_until ? h('p', { class: 'note', role: 'status' }, X.blocked(dateTime(t.blocked_until, { tz: tz() }))) : null,
      rows.map(([key, n = 0, limit = 0]) => progress({ label: X.usage[key], value: Math.round(n || 0), max: limit, text: X.of(number(n), number(limit)), kind: n >= limit && limit ? 'err' : n >= limit * 0.8 && limit ? 'warn' : undefined }))];
  }
  function limits() {
    const X = W.limits;
    const now = part('limits');
    const fields = Object.entries(X.fields).map(([key, [label, min, max]]) => ({ key, min, max, f: field({ label, type: 'number', min, max, step: 1, inputmode: 'numeric', value: now[key] ?? '' }) }));
    return [h('p', { class: 'txt' }, X.text), remote(loadUsage, usageBars), h('details', { class: 'grp' }, h('summary', { class: 'row s' }, icon('tune'), h('span', null, X.change), icon('chev')), h('div', { class: 'ab' }, h('p', { class: 'txt', style: { margin: '0 0 10px' } }, X.higher),
      h('div', { class: 'f2', style: { flexWrap: 'wrap' } }, fields.map(({ f }) => f)), h('div', { class: 'btns' }, button({ label: X.save, kind: 'primary', onClick: async () => {
        const patch = {};
        let bad = null;
        for (const { key, min, max, f } of fields) {
          const text = f.input.value.trim();
          const value = Number(text);
          const wrong = !text || !Number.isInteger(value) || value < min || value > max;
          f.setError(wrong ? W.data.bad(number(min), number(max)) : '');
          if (wrong) bad ??= f;
          else if (value !== part('limits')[key]) patch[key] = value;
        }
        if (bad) return void bad.input.focus();
        return Object.keys(patch).length ? save('limits', patch) : ctx.toast(W.saved);
      } }))))];
  }

  // ---------- model ----------
  function model() {
    const X = W.model;
    const f = part('features');
    const demo = state.get('onyx') !== 'ready';
    const flag = (key, label, hint) => toggle({ label, hint, checked: f[key] === true, onChange: (v) => save('features', { [key]: v }) });
    const minutes = f.proactive_interval_minutes ?? 180;
    return [h('div', { class: 'kt', style: { marginBottom: '8px' } }, h('span', null, h('b', null, X.status)), badge({ text: demo ? X.demo : X.claude, kind: demo ? 'warn' : 'done' })),
      h('p', { class: 'txt', style: { margin: '0' } }, demo ? X.demoText : X.claudeText),
      h('p', { class: 'sec' }, X.effort), h('p', { class: 'txt' }, X.effortHint),
      h('div', { class: 'f2', style: { flexWrap: 'wrap' } }, Object.entries(X.fields).map(([key, label]) => select({ label, value: part('model')[key], options: Object.entries(X.efforts).map(([value, text]) => ({ value, label: text })), onChange: (v) => save('model', { [key]: v }) }))),
      flag('web_search', X.search, X.searchHint), flag('proactive', X.proactive, X.proactiveHint),
      f.proactive ? select({ label: X.every, value: String(minutes), options: [...new Set([...EVERY, minutes])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: X.everyOf(n) })), onChange: (v) => save('features', { proactive_interval_minutes: Number(v) }) }) : null,
      flag('voice', X.voice, X.voiceHint), flag('open_in_chat', X.openInChat, X.openInChatHint), flag('meetings', X.meetings, X.meetingsHint),
      f.meetings ? [flag('meeting_sounds', X.meetingSounds), ...meetingOptions({ features: f, save: (patch) => save('features', patch) })] : null,
      remote(loadUsage, (u) => {
        const days = [...(u.history || [])].sort((a, b) => String(a.day).localeCompare(String(b.day))).slice(-30).map((d) => ({ day: d.day, n: tokensOf(d), runs: d.runs || 0, text: X.chartLine(dayLabel(`${d.day}T12:00:00Z`, { tz: 'UTC' }), number(tokensOf(d))) }));
        return [h('p', { class: 'sec' }, X.tokensToday), h('dl', { class: 'kv' }, Object.entries(X.tokenParts).map(([key, label]) => [h('dt', null, label), h('dd', null, number(u.today?.[key]))])), h('p', { class: 'txt', style: { marginTop: '8px' } }, X.costUnknown),
          h('p', { class: 'sec' }, X.chart), days.some((d) => d.n) ? [bars(days, X.chart), h('details', { class: 'grp', style: { marginTop: '10px' } }, h('summary', { class: 'row s' }, h('span', null, X.table), icon('chev')),
            h('div', { class: 'ab' }, table({ caption: X.chart, rows: [...days].reverse(), columns: [{ key: 'day', label: X.day }, { key: 'n', label: X.tokens, align: 'end', render: (d) => number(d.n) }, { key: 'runs', label: X.runs, align: 'end' }] })))] : h('p', { class: 'txt' }, X.noUsage)];
      })];
  }

  // ---------- cloud ----------
  /** The state of 1Password as it was last checked, with the button that asks it again. */
  function passwordManager([{ items, available = [] }, { adapters = [] }], again) {
    const X = W.cloud.manager;
    const c = items.find((i) => i.provider === 'onepassword');
    const server = adapters.some((a) => a.kind === 'passwords' && a.status === X.serverWorks) ? h('p', { class: 'txt' }, X.server) : null;
    if (!c) return h('div', null, server, h('div', { class: 'kt', style: { flexWrap: 'wrap', margin: '8px 0' } }, h('span', null, h('b', null, '1Password')), badge({ text: X.none, kind: 'plain' }), available.some((a) => a.provider === 'onepassword') ? button({ label: X.connect, icon: 'key', href: '#/apps?add=onepassword' }) : null));
    const works = c.status === 'connected' && c.enabled !== false && !c.last_error;
    return h('div', { style: { margin: '8px 0' } }, h('div', { class: 'kt' }, h('span', null, h('b', null, '1Password'), c.account ? h('small', null, c.account) : null), badge({ text: works ? X.connected : X.broken, kind: works ? 'done' : 'warn' })),
      h('div', { class: 'btns' }, button({ label: X.test, icon: 'ok', kind: 'quiet', onClick: async () => {
        const { ok, detail_bg: detail } = await api.connections.test(c.id);
        ctx.toast(detail, ok ? 'ok' : 'error');
        again();
      } }), button({ label: X.disconnect, icon: 'bin', kind: 'danger', onClick: async () => {
        if (!(await ctx.confirm({ title: X.disconnectTitle, text: X.disconnectText, ok: X.disconnect, danger: true }))) return;
        await api.connections.remove(c.id);
        ctx.toast(X.disconnected);
        again();
      } })), server);
  }
  function cloud() {
    const X = W.cloud;
    const now = part('cloud');
    const access = radio({ label: X.sites, options: X.access, value: own(X.access, now.site_access) ? now.site_access : 'ask', onPick: (id) => {
      const before = part('cloud').site_access || 'ask';
      return asked(id === 'always' ? { title: X.alwaysTitle, text: X.alwaysText, ok: X.alwaysOk, danger: true } : null, access, before, () => save('cloud', { site_access: id }));
    } });
    const passwords = toggle({ label: X.passwords, hint: X.passwordsHint, checked: now.password_manager === true, onChange: async (v) => {
      if (v && !(await ctx.confirm({ title: X.passwordsTitle, text: X.passwordsText, ok: X.passwordsOk }))) return void passwords.set(false);
      return save('cloud', { password_manager: v });
    } });
    return [Object.entries(X.fields).map(([key, [label, hint]]) => toggle({ label, hint, checked: now[key] === true, onChange: (v) => save('cloud', { [key]: v }) })), passwords, remote(() => Promise.all([api.connections.list(), api.meta.adapters()]), passwordManager), access,
      h('p', { class: 'sec' }, X.list), remote(() => api.sites.list(), ({ items }, again) => {
        const effects = Object.entries(X.effects).map(([value, label]) => ({ value, label }));
        const site = field({ label: X.site, hint: X.siteHint, type: 'url', maxlength: 500, autocapitalize: 'none', spellcheck: 'false' });
        const effect = select({ label: X.effectLabel, value: 'block', options: effects });
        return [items.length ? h('div', { class: 'grp' }, items.map((s) => {
          const pick = select({ label: s.origin, value: s.effect, hint: s.source === 'approval' ? X.sourceApproval : undefined, options: effects, onChange: async (v) => {
            try {
              await api.sites.set(s.origin, v);
              s.effect = v;
              ctx.toast(W.saved);
            } catch (e) {
              pick.input.value = s.effect;
              throw e;
            }
          } });
          const drop = button({ label: A.remove, kind: 'quiet', title: X.removeLabel(s.origin), onClick: async () => { await api.sites.remove(s.id); await again(); } });
          drop.setAttribute('aria-label', X.removeLabel(s.origin));
          return h('div', { class: 'row', style: { alignItems: 'center' } }, h('span', null, pick), drop);
        })) : h('p', { class: 'txt' }, X.none), h('div', { class: 'f2' }, site, effect), h('div', { class: 'btns' }, button({ label: X.add, icon: 'plus', onClick: async () => {
          let origin = null;
          try {
            const text = site.input.value.trim();
            const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
            if (['http:', 'https:'].includes(u.protocol) && u.hostname) origin = u.origin;
          } catch {
            // not an address
          }
          site.setError(origin ? '' : X.siteBad);
          if (!origin) return void site.input.focus();
          await api.sites.set(origin, effect.input.value);
          return again();
        } }))];
      })];
  }

  // ---------- access ----------
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      ctx.toast(W.access.copied);
    } catch {
      ctx.toast(W.access.copyFailed, 'error');
    }
  }
  function newKey(again) {
    const X = W.access;
    const label = field({ label: X.keyName, required: true, maxlength: 80 });
    const days = select({ label: X.keyDays, value: '30', options: Object.entries(X.days).map(([value, text]) => ({ value, label: text })) });
    const s = sheet({ title: X.newKey, text: X.keyText, locked: true, content: [label, days], actions: [{ label: A.cancel }, { label: X.create, kind: 'primary', keep: true, onClick: async () => {
      const name = label.input.value.trim();
      label.setError(name ? '' : X.keyNameEmpty);
      if (!name) return void label.input.focus();
      const { token } = await api.auth.createToken({ kind: 'api', label: name, ttl_days: Number(days.input.value) });
      s.close();
      // shown once and kept nowhere: not in the state, not in the address
      const shown = field({ label: X.keyLabel, value: token, readOnly: true, autocomplete: 'off', spellcheck: 'false' });
      const window_ = sheet({ title: X.newKey, text: X.once, locked: true, content: shown, actions: [{ label: X.copy, icon: 'copy', keep: true, onClick: () => copy(token) }, { label: X.closeKey, kind: 'primary' }], onClose: () => { shown.input.value = ''; } });
      shown.input.select?.();
      void window_.closed.then(again);
      return undefined;
    } }] });
  }
  /** The second step: a key for the phone, then a code from it, then the recovery codes, shown once. */
  function secondStep() {
    const X = W.access;
    const ask = (title, text, extra, ok, run) => {
      const code = field({ label: X.stepCode, hint: X.stepCodeHint, required: true, maxLength: 24, autocomplete: 'one-time-code', spellcheck: 'false' });
      const s = sheet({ title, text, content: [...extra, code], actions: [{ label: C.common.actions.cancel, kind: 'quiet' }, { label: ok, kind: 'primary', keep: true, onClick: async () => {
        const typed = code.input.value.trim();
        code.setError(typed ? '' : X.stepCodeEmpty);
        if (!typed) return code.input.focus();
        try {
          await run(typed, s);
        } catch (e) {
          code.setError(e?.user_message || C.common.errors.internal);
        }
        return undefined;
      } }] });
    };
    return remote(() => api.auth.secondStep(), ({ second_step: step }, again) => h('div', { class: 'grp' }, h('div', { class: 'row', style: { flexWrap: 'wrap' } }, icon('lock'),
      h('span', { style: { flex: '1 1 190px' } }, h('b', null, X.step), h('small', null, step.enabled ? X.stepOn(step.recovery_left) : X.stepOff)),
      step.enabled ? button({ label: X.stepEnd, kind: 'danger', onClick: () => ask(X.stepOffTitle, X.stepOffText, [], X.stepEnd, async (code, s) => {
        await api.auth.disableSecondStep(code);
        s.close();
        ctx.toast(X.stepOffDone);
        await again();
      }) }) : button({ label: X.stepBegin, kind: 'primary', onClick: async () => {
        const { secret, uri } = await api.auth.beginSecondStep();
        const key = field({ label: X.stepKey, value: secret, readOnly: true, autocomplete: 'off', spellcheck: 'false' });
        ask(X.stepTitle, X.stepText, [key, h('p', null, h('a', { href: uri }, X.stepOpen))], X.stepConfirm, async (code, s) => {
          const { recovery_codes: codes } = await api.auth.confirmSecondStep(code);
          key.input.value = '';
          s.close();
          const list = h('pre', { tabindex: '0' }, h('code', null, codes.join('\n')));
          const shown = sheet({ title: X.recoveryTitle, text: X.recoveryText, locked: true, content: h('div', { class: 'code' }, list), actions: [{ label: X.copy, icon: 'copy', keep: true, onClick: () => copy(codes.join('\n')) }, { label: X.recoveryDone, kind: 'primary' }], onClose: () => list.replaceChildren() });
          void shown.closed.then(again);
        });
      } }))));
  }
  function access() {
    const X = W.access;
    const host = location.origin;
    const line = `<script src="${host}/embed.js" data-kapka="${host}" data-color="#fac32e" data-position="right"></script>`;
    return [secondStep(), h('p', { class: 'txt' }, X.text), remote(() => api.auth.tokens(), ({ items }, again) => {
      const over = (t) => t.revoked_at || (t.expires_at && Date.parse(t.expires_at) <= Date.now());
      const row = (t) => h('div', { class: 'row', style: { flexWrap: 'wrap' } }, icon({ session: 'web', supabase: 'web', device: 'lap', embed: 'share' }[t.kind] || 'key'),
        h('span', { style: { flex: '1 1 190px' } }, h('b', null, t.label || own(X.kinds, t.kind) || t.kind), h('small', null, [own(X.kinds, t.kind), t.last_used_at ? X.used(relative(t.last_used_at, { tz: tz() })) : X.unused, t.revoked_at ? X.revoked : t.expires_at ? X.until(dateTime(t.expires_at, { tz: tz() })) : X.noEnd].filter(Boolean).join(' · '))),
        over(t) ? null : button({ label: X.revoke, kind: 'danger', onClick: async () => {
          if (!(await ctx.confirm({ title: X.revokeTitle, text: [X.revokeText(t.label || own(X.kinds, t.kind) || t.kind), ['session', 'supabase'].includes(t.kind) ? X.revokeSession : ''].filter(Boolean).join(' '), ok: X.revoke, danger: true }))) return;
          await api.auth.revokeToken(t.id);
          ctx.toast(X.revokeDone);
          await again();
        } }));
      const live_ = items.filter((t) => !over(t));
      const old = items.filter(over);
      return [live_.length ? h('div', { class: 'grp' }, live_.map(row)) : h('p', { class: 'txt' }, X.none), old.length ? h('details', { class: 'grp' }, h('summary', { class: 'row s' }, h('span', null, X.shownOld(old.length)), icon('chev')), old.map(row)) : null,
        h('div', { class: 'btns' }, button({ label: X.newKey, icon: 'key', onClick: () => newKey(again) }), button({ label: X.signout, icon: 'out', kind: 'quiet', onClick: async () => {
          if (!(await ctx.confirm({ title: X.signoutTitle, text: X.signoutText, ok: X.signout }))) return;
          await forgetPush(); // while the sign-in still works: a signed-out browser must not show what is private
          const out = await api.auth.signout();
          if (out?.supabase_ended === false) ctx.toast(X.supabaseFailed, 'error');
          state.set('agent', undefined);
          ctx.navigate('#/signin');
        } }), button({ label: X.others, icon: 'out', kind: 'quiet', onClick: async () => {
          const { ended, supabase_ended: sure } = await api.auth.signoutAll({ keep_this: true });
          if (sure === false) ctx.toast(X.supabaseFailed, 'error');
          else ctx.toast(X.othersDone(ended));
          await again();
        } }), button({ label: X.all, icon: 'out', kind: 'danger', onClick: async () => {
          if (!(await ctx.confirm({ title: X.allTitle, text: X.allText, ok: X.allOk, danger: true }))) return;
          await forgetPush();
          const out = await api.auth.signoutAll({});
          if (out?.supabase_ended === false) ctx.toast(X.supabaseFailed, 'error');
          state.set('agent', undefined);
          ctx.navigate('#/signin');
        } }))];
    }), h('p', { class: 'sec' }, X.embed), h('p', { class: 'txt' }, X.embedText), h('div', { class: 'code' }, h('pre', { tabindex: '0' }, h('code', null, line))), h('div', { class: 'btns' }, button({ label: X.copy, icon: 'copy', onClick: () => copy(line) }))];
  }

  // ---------- adapters ----------
  const status = () => {
    const known = state.get('adapters');
    const draw = (rows) => [h('p', { class: 'txt' }, W.status.text), adaptersTable(rows)];
    return known ? draw(known) : remote(() => api.meta.adapters(), ({ adapters }) => draw(adapters));
  };

  const views = { kapka, notifications: notify, data, limits, model, cloud, access, phone: phonePart, status };
  const wanted = Object.hasOwn(views, params.id || '') ? params.id : '';
  el.append(h('div', null, h('h1', { class: 'ttl' }, W.title),
    accordion({ items: Object.entries(W.sections).map(([id, [title, subtitle]]) => ({ id: `set-${id}`, title, subtitle, icon: ICONS[id], open: id === wanted, content: block(id, views[id]) })) })));
  if (wanted) el.querySelector(`#set-${wanted}`)?.scrollIntoView?.({ block: 'start' });

  /** News from the server repaints an opened part, but never under the owner's hands. */
  const repaint = (...ids) => {
    for (const id of ids) {
      const box = el.querySelector(`#set-${id}`);
      if (paints[id] && !box?.contains(document.activeElement)) paints[id]();
    }
  };
  let before = JSON.stringify(settings());
  let phase = JSON.stringify([agent().state, agent().name, agent().handle]);
  here.off.push(state.subscribe('settings', () => {
    const now = JSON.stringify(settings());
    if (now === before) return;
    before = now;
    repaint('notifications', 'model', 'cloud', 'data', 'limits');
  }), state.subscribe('agent', () => {
    const now = JSON.stringify([agent().state, agent().name, agent().handle]);
    if (now === phase || !agent().id) return;
    phase = now;
    paints.kapka?.(); // the button itself was pressed: its words must change
  }), state.subscribe('adapters', () => repaint('status')), state.subscribe('onyx', () => repaint('model')));
  let timer = null;
  here.off.push(() => clearTimeout(timer), bus.on('usage.updated', () => { clearTimeout(timer); timer = setTimeout(() => repaint('limits'), 2000); }));
  api.channels.list().then(({ items, statuses }) => { if (live()) { simulated = new Set((statuses || []).filter((a) => a.status === S.sim).map((a) => a.kind)); linked = new Set(items.filter((c) => c.status === 'active').map((c) => c.kind)); repaint('notifications'); } }, () => {});
}

export function unmount() {
  const old = current;
  current = null;
  old?.off.forEach((fn) => fn());
}
