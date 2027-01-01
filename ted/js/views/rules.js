// Rules: the standing instructions, who decides, the floors nobody can switch off, and the owner's own rules with an editor and a dry run.
// The server decides; this screen only builds the exact `match` object and says in words what a choice allows.
import { T } from '../texts/control.js';
import { T as C } from '../texts/common.js';
import { T as Chat } from '../texts/chat.js';
import { badge, button, chip, field, h, select, sheet, spinner, toggle } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { dateTime } from '../ui/time.js';
import { own } from '../ui/approval-card.js';

const W = T.control.rules;
const F = W.form;
const A = C.common.actions;
const EFFECT = { allow: 'done', ask: 'need', when_asked: 'warn', handoff: 'plain', deny: 'err' };
const RESULT = { allow: 'done', ask: 'need', handoff: 'plain', deny: 'err' };
/** The editor starts from asking: nothing is allowed or forbidden before the owner picks it. */
const EFFECTS = ['ask', 'when_asked', 'handoff', 'deny', 'allow'];
const LISTS = ['tools', 'classes', 'apps', 'app_tools', 'targets', 'run_kinds', 'task_ids', 'schedule_ids', 'content_has', 'content_lacks'];
const PHRASES = ['content_has', 'content_lacks'];
/** Only what lets something through can say "not when the text has this". */
const LETS_THROUGH = ['allow', 'when_asked'];
const CHANNELS = ['email', 'telegram', 'viber', 'sms', 'slack', 'teams', 'phone'];
/** Built-in lines that describe the usual behaviour and are not floors. */
const USUAL = ['builtin:to_owner', 'builtin:connection_permission', 'builtin:tool_default'];
const FIRST = ['builtin:spend_always_asks', 'builtin:delete_asks', 'builtin:owner_only_signin', 'builtin:money_transfer', 'builtin:password_change', 'builtin:secret_paths', 'builtin:new_recipient', 'builtin:read_only_run', 'builtin:connection_read_only'];
const GROUPS = [
  ['owner', /^(message_owner|ask_owner|notify_owner|suggest|rules_list|instructions_update|approval_list|activity_summary)$/], ['memory', /^(memory|conversation)_/], ['tasks', /^(task|schedule|followup)_/],
  ['web', /^(web_|browser_|site_signin)/], ['cloud', /^cloud_/], ['local', /^(local_|file_(from|to)_computer$)/], ['mail', /^(mail|email)_/], ['calendar', /^calendar_/], ['drive', /^drive_/],
  ['apps', /^app_/], ['channels', /^channel_/], ['pages', /^(page|file)_/], ['meetings', /^meeting_/], ['other', /./],
];
const TOOLS = Object.keys(Chat.chat.tool.names);
const toolName = (name) => own(Chat.chat.tool.names, name)?.[0] || name;
let current = null;

/** datetime-local ↔ ISO in the browser's own zone. */
const toIso = (local) => (local ? new Date(local).toISOString() : null);
const toLocal = (iso) => {
  const d = new Date(iso);
  return iso && !Number.isNaN(d.getTime()) ? new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : '';
};

/**
 * The `match` object of a rule, exactly as POST /v1/rules takes it: only lists that hold something, no repeats, and target_match only next to targets.
 * An empty list would mean "any" and make the rule wider than what the owner sees, so it is left out.
 * @param {{tools?:string[], classes?:string[], apps?:string[], app_tools?:string[], targets?:string[], run_kinds?:string[], task_ids?:string[], schedule_ids?:string[], content_has?:string[], content_lacks?:string[], target_match?:'exact'|'glob'}} form
 */
export function buildMatch(form) {
  const match = {};
  for (const key of LISTS) {
    const values = [...new Set((form[key] || []).map((v) => String(v).trim()).filter(Boolean))];
    if (values.length) match[key] = values;
  }
  if (match.targets) match.target_match = form.target_match === 'glob' ? 'glob' : 'exact';
  return match;
}

const appName = (id) => own(W.places, id) || own(T.control.channelNames, id) || own(T.control.apps.providers, id) || (id.startsWith('mcp:') ? id.slice(4) : id);
/** What a rule covers, in words. @param {object} match @param {{apps:Map<string,string>, tasks:Map<string,string>, schedules:Map<string,string>}} names */
function matchWords(match, names) {
  const say = {
    tools: (v) => toolName(v), classes: (v) => own(W.classes, v)?.[0] || v, apps: appName, targets: (v) => v, run_kinds: (v) => own(W.runKinds, v) || v,
    app_tools: (v) => { const at = v.indexOf('/'); return `${names.apps.get(v.slice(0, at)) || v.slice(0, at)}: ${v.slice(at + 1)}`; },
    task_ids: (v) => names.tasks.get(v) || F.unknown(v), schedule_ids: (v) => names.schedules.get(v) || F.unknown(v), content_has: F.quoted, content_lacks: F.quoted,
  };
  const parts = LISTS.filter((key) => match?.[key]?.length).map((key) => `${W.match[key]}: ${match[key].map(say[key]).join(', ')}`);
  return parts.length ? parts.join(' · ') : W.everything;
}

const folded = (title, content, open = false) => {
  const note = h('small');
  const el = h('details', { class: 'grp', open }, h('summary', { class: 'row s' }, h('span', null, title), note, icon('chev')), h('div', { class: 'ab' }, content));
  el.count = (n) => { note.textContent = n ? F.selected(n) : ''; };
  return el;
};
/** Checkboxes with a set behind them. */
function picker(options, chosen, onChange) {
  return options.map(({ value, label, hint }) => h('label', { class: 'row' },
    h('input', { type: 'checkbox', value, checked: chosen.has(value), onChange: (e) => { if (e.target.checked) chosen.add(value); else chosen.delete(value); onChange(); } }),
    h('span', null, h('b', null, label), hint ? h('small', null, hint) : null)));
}
/** @returns {HTMLElement} el.value; onPick may refuse by returning false */
function radios({ label, options, value, onPick }) {
  const name = `r${Math.random().toString(36).slice(2)}`;
  const inputs = new Map();
  const el = h('div', { role: 'radiogroup', 'aria-label': label }, h('p', { class: 'sec' }, label), options.map(([id, title, hint]) => {
    const input = h('input', { type: 'radio', name, value: id, checked: id === value, onChange: () => { value = id; return onPick?.(id); } });
    inputs.set(id, input);
    return h('label', { class: 'row' }, input, h('span', null, h('b', null, title), hint ? h('small', null, hint) : null));
  }));
  el.set = (id) => { value = id; for (const [key, input] of inputs) input.checked = key === id; };
  Object.defineProperty(el, 'value', { get: () => value });
  return el;
}

/** The editor of one rule. `lists` = what the owner can choose from. */
function ruleSheet({ ctx, rule, lists, names, onSaved }) {
  const { api } = ctx;
  const m = rule?.match || {};
  const sets = Object.fromEntries(LISTS.filter((k) => k !== 'targets' && !PHRASES.includes(k)).map((k) => [k, new Set(m[k] || [])]));
  const folds = {};
  const title = field({ label: F.title, required: true, maxlength: 200, placeholder: F.titlePlaceholder, value: rule?.title || '' });
  const effect = radios({ label: W.effectLabel, value: own(W.effects, rule?.effect) ? rule.effect : 'ask', options: EFFECTS.map((id) => [id, W.effects[id], W.effectHints[id]]), onPick: refresh });
  const targets = field({ label: F.targets, hint: F.targetsHint, placeholder: F.targetsPlaceholder, multiline: true, rows: 3, value: (m.targets || []).join('\n'), autocapitalize: 'none', spellcheck: 'false', onInput: refresh });
  const phrases = Object.fromEntries(PHRASES.map((key) => [key, field({ label: F[key], hint: F[`${key}Hint`], multiline: true, rows: 2, value: (m[key] || []).join('\n'), onInput: refresh })]));
  const matching = radios({ label: F.matching, value: m.target_match === 'glob' ? 'glob' : 'exact', options: [['exact', F.exact, F.exactHint], ['glob', F.glob, F.globHint]], onPick: refresh });
  const priority = field({ label: F.priority, hint: F.priorityHint, type: 'number', step: 1, min: -1000, max: 1000, value: String(rule?.priority ?? 0) });
  const expires = field({ label: F.expires, type: 'datetime-local', value: toLocal(rule?.expires_at) });
  const note = field({ label: F.note, multiline: true, rows: 2, maxlength: 1000, value: rule?.note || '' });
  const covers = h('p', { class: 'note', 'aria-live': 'polite' });
  const problem = h('p', { class: 'txt', role: 'alert', hidden: true });
  const say = (text) => { problem.textContent = text || ''; problem.hidden = !text; };
  const read = () => buildMatch({ ...Object.fromEntries(Object.entries(sets).map(([k, set]) => [k, [...set]])), targets: targets.input.value.split('\n'), content_has: phrases.content_has.input.value.split('\n'), content_lacks: LETS_THROUGH.includes(effect.value) ? phrases.content_lacks.input.value.split('\n') : [], target_match: matching.value });
  /** A permission that names nobody, no place and no work: it reaches everything of its kind. */
  const isWide = (match) => effect.value === 'allow' && !match.targets && !match.task_ids && !match.schedule_ids;

  function refresh() {
    const match = read();
    for (const [key, el] of Object.entries(folds)) el.count(key === 'more' ? sets.run_kinds.size + sets.task_ids.size + sets.schedule_ids.size : key === 'apps' ? sets.apps.size + sets.app_tools.size : sets[key].size);
    matching.hidden = !match.targets;
    phrases.content_lacks.hidden = !LETS_THROUGH.includes(effect.value);
    covers.textContent = [`${W.covers}: ${matchWords(match, names)}`, Object.keys(match).length && isWide(match) ? F.wide : ''].filter(Boolean).join('. ');
    say('');
  }
  const known = (set, options) => [...options, ...[...set].filter((id) => !options.some((o) => o.value === id)).map((id) => ({ value: id, label: F.unknown(id) }))];
  const byGroup = new Map(GROUPS.map(([id]) => [id, []]));
  for (const name of [...TOOLS, ...[...sets.tools].filter((t) => !TOOLS.includes(t))]) byGroup.get(GROUPS.find(([, test]) => test.test(name))[0]).push({ value: name, label: toolName(name) });
  const apps = known(sets.apps, [...new Set([...lists.connections.map((c) => (c.kind === 'mcp' ? `mcp:${c.label}` : c.provider)), 'cloud_computer', 'local_computer', ...CHANNELS])].map((value) => ({ value, label: appName(value) })));
  const appTools = known(sets.app_tools, lists.connections.flatMap((c) => (c.tools_cache || []).map((t) => ({ value: `${c.id}/${t.name}`, label: `${c.label || appName(c.provider)}: ${t.name}`, hint: t.description }))));
  folds.tools = folded(F.tools, [...byGroup].filter(([, rows]) => rows.length).map(([id, rows]) => [h('p', { class: 'sec' }, W.groups[id]), picker(rows, sets.tools, refresh)]), sets.tools.size > 0);
  folds.classes = folded(F.classes, picker(Object.entries(W.classes).map(([value, [label, hint]]) => ({ value, label, hint })), sets.classes, refresh), sets.classes.size > 0);
  folds.apps = folded(F.apps, [picker(apps, sets.apps, refresh), h('p', { class: 'sec' }, F.app_tools), appTools.length ? picker(appTools, sets.app_tools, refresh) : h('p', { class: 'txt' }, F.noAppTools)], sets.apps.size + sets.app_tools.size > 0);
  const works = (key, rows, none) => { const all = known(sets[key], rows.map((r) => ({ value: r.id, label: r.title }))); return [h('p', { class: 'sec' }, F[key]), all.length ? picker(all, sets[key], refresh) : h('p', { class: 'txt' }, none)]; };
  folds.more = folded(F.more, [h('p', { class: 'sec' }, F.run_kinds), picker(Object.entries(W.runKinds).map(([value, label]) => ({ value, label })), sets.run_kinds, refresh),
    works('task_ids', lists.tasks, F.noTasks), works('schedule_ids', lists.schedules, F.noSchedules)], sets.run_kinds.size + sets.task_ids.size + sets.schedule_ids.size > 0);

  async function save() {
    say('');
    const match = read();
    const name = title.input.value.trim();
    const rank = Number(priority.input.value.trim() || '0');
    const until = toIso(expires.input.value);
    title.setError(name ? '' : F.titleEmpty);
    priority.setError(Number.isInteger(rank) && Math.abs(rank) <= 1000 ? '' : F.priorityBad);
    const past = until && until !== rule?.expires_at && Date.parse(until) <= Date.now();
    expires.setError(past ? F.expiresPast : '');
    const wrong = [[!name, title], [!(Number.isInteger(rank) && Math.abs(rank) <= 1000), priority], [past, expires]].find(([is]) => is);
    if (wrong) return void wrong[1].input.focus();
    const empty = !Object.keys(match).length;
    if (effect.value === 'allow' && (empty || Object.keys(match).every((key) => PHRASES.includes(key)))) return say(F.needOne);
    if (match.targets && match.target_match === 'exact' && match.targets.some((t) => t.includes('*')) && !(rule?.match?.targets || []).some((t) => t.includes('*'))) return say(F.globMissing);
    if (effect.value === 'allow' && match.target_match === 'glob' && match.targets.some((t) => /^[*@./]+$/.test(t))) return say(F.globAll);
    if (isWide(match) && !(await ctx.confirm({ title: F.wideTitle, text: F.wideText(matchWords(match, names)), ok: F.wideOk, danger: true }))) return undefined;
    if (effect.value === 'deny' && empty && !(await ctx.confirm({ title: F.denyAllTitle, text: F.denyAllText, ok: F.denyAllOk, danger: true }))) return undefined;
    const row = { title: name, effect: effect.value, match, priority: rank, note: note.input.value.trim(), expires_at: until };
    if (rule) {
      // only what changed: a rule made from an approval stays one while its cover and effect are the same
      if (row.effect === rule.effect) delete row.effect;
      if (JSON.stringify(buildMatch(rule.match || {})) === JSON.stringify(match)) delete row.match;
      if (toLocal(rule.expires_at) === expires.input.value) delete row.expires_at;
      await api.rules.update(rule.id, row);
    } else {
      if (!row.note) delete row.note;
      if (!row.expires_at) delete row.expires_at;
      await api.rules.create(row);
    }
    window_.close();
    ctx.toast(W.ruleSaved);
    return onSaved();
  }
  refresh();
  const window_ = sheet({
    title: rule ? F.edit : F.create, wide: true, locked: true,
    content: [rule?.source === 'approval' ? h('p', { class: 'note' }, F.fromApproval) : null, title, effect, h('p', { class: 'sec' }, F.what), h('p', { class: 'txt' }, F.whatHint),
      folds.tools, folds.classes, folds.apps, targets, matching, phrases.content_has, phrases.content_lacks, folds.more, priority, expires, note, covers, problem],
    actions: [{ label: A.cancel }, { label: A.save, kind: 'primary', keep: true, onClick: save }],
  });
  return window_;
}

/** Example input per tool, so the owner changes a value instead of writing a structure from nothing. */
function exampleInput(tool) {
  const e = W.tester.examples;
  const start = new Date(Date.now() + 86_400_000).toISOString().slice(0, 16);
  const made = {
    email_send: { to: [e.email], subject: e.subject, body_md: e.text }, mail_send: { to: [e.email], subject: e.subject, body_md: e.text }, channel_send: { kind: 'telegram', to: '123456789', text: e.text },
    web_fetch: { url: e.url }, browser_open: { url: e.url }, cloud_run: { command: e.command }, local_run: { command: e.command },
    local_file_read: { path: e.path }, local_file_write: { path: e.path, content: e.text }, local_file_delete: { path: e.path }, cloud_file_delete: { path: e.path },
    calendar_create: { title: e.title, start, end: start, attendees: [e.email] }, app_call: { connection_id: '', tool: '', input: {} },
  }[tool];
  return JSON.stringify(made || {}, null, 2);
}
function testSheet({ ctx, lists, builtin, rules }) {
  const { api, state } = ctx;
  const X = W.tester;
  const names = [...TOOLS].sort((a, b) => toolName(a).localeCompare(toolName(b), 'bg'));
  const tool = select({ label: X.tool, value: 'email_send', options: names.map((value) => ({ value, label: `${toolName(value)} (${value})` })), onChange: (v) => { input.input.value = exampleInput(v); input.setError(''); out.replaceChildren(); } });
  const via = select({ label: X.connection, value: '', options: [{ value: '', label: X.noConnection }, ...lists.connections.map((c) => ({ value: c.id, label: c.label || appName(c.provider) }))] });
  const input = field({ label: X.input, hint: X.inputHint, multiline: true, rows: 6, value: exampleInput('email_send'), autocapitalize: 'none', spellcheck: 'false' });
  const out = h('div', { 'aria-live': 'polite' });
  async function run() {
    let given;
    try {
      given = JSON.parse(input.input.value || '{}');
    } catch {
      given = null;
    }
    const good = given !== null && typeof given === 'object' && !Array.isArray(given);
    input.setError(good ? '' : X.badInput);
    if (!good) return;
    out.replaceChildren();
    if (tool.input.value === 'app_call' && !given.connection_id && via.input.value) given.connection_id = via.input.value;
    const r = await api.rules.test({ tool: tool.input.value, input: given, ...(via.input.value ? { connection_id: via.input.value } : {}) });
    const id = r.rule_id || r.reason;
    const mine = rules.find((x) => x.id === r.rule_id);
    const what = mine?.title || builtin.find((b) => b.id === id || b.id === r.reason)?.title_bg || W.tester.byDefault;
    out.replaceChildren(h('div', { class: 'card' }, h('div', { class: 'kt' }, h('span', null, h('b', null, own(X.results, r.decision) || String(r.decision))), badge({ text: own(W.effects, r.decision) || String(r.decision), kind: own(RESULT, r.decision) })),
      h('dl', { class: 'kv' }, h('dt', null, X.why), h('dd', null, `${r.floor ? X.floor : mine ? X.rule : X.byDefault}: ${what}`)),
      r.decision === 'ask' && state.get('agent')?.approval_mode === 'review_for_me' ? h('p', { class: 'note' }, X.reviewer) : null));
  }
  return sheet({ title: X.title, text: X.text, wide: true, content: [tool, via, input, out], actions: [{ label: A.close }, { label: X.run, kind: 'primary', keep: true, onClick: run }] });
}

export async function mount(el, params, ctx) {
  const here = { off: [] };
  current = here;
  const { api, state } = ctx;
  const tz = state.get('profile')?.timezone;
  let rules = [];
  let builtin = [];
  const lists = { connections: [], tasks: [], schedules: [] };
  const names = { apps: new Map(), tasks: new Map(), schedules: new Map() };
  const agent = () => state.get('agent') || {};
  const patch = async (body) => {
    const { agent: now } = await api.agent.update(body);
    if (now) state.set('agent', { ...agent(), ...now });
  };

  // ---- how Kapka works ----
  const text = field({ label: W.instructions, hint: W.instructionsHint, placeholder: W.instructionsPlaceholder, multiline: true, rows: 5, maxlength: 8000, value: agent().custom_instructions || '', onInput: () => { save.disabled = text.input.value.trim() === (agent().custom_instructions || ''); } });
  const save = button({ label: A.save, kind: 'primary', disabled: true, onClick: async () => {
    await patch({ custom_instructions: text.input.value.trim() });
    ctx.toast(W.saved);
    showAgent();
  } });
  const back = button({ label: W.restore, icon: 'back', onClick: async () => {
    if (!(await ctx.confirm({ title: W.restoreTitle, text: W.restoreText(agent().custom_instructions_prev), ok: W.restore }))) return;
    const { agent: now } = await api.agent.restoreInstructions();
    if (now) state.set('agent', { ...agent(), ...now });
    text.input.value = agent().custom_instructions || '';
    ctx.toast(W.restored);
    showAgent();
  } });
  const mode = radios({ label: W.mode, value: agent().approval_mode || 'ask_me', options: Object.entries(W.modes).map(([id, [label, hint]]) => [id, label, hint]), onPick: async (id) => {
    const before = agent().approval_mode || 'ask_me';
    if (id === before) return;
    if (id === 'review_for_me' && !(await ctx.confirm({ title: W.modeTitle, text: W.modeText, ok: W.modeOk }))) return void mode.set(before);
    try {
      await patch({ approval_mode: id });
      ctx.toast(W.modeSaved);
    } catch (e) {
      mode.set(before);
      throw e;
    }
  } });
  let shown = agent().custom_instructions || '';
  /** News from elsewhere (Kapka may change the instructions herself) reaches the box unless the owner is writing in it. */
  function showAgent() {
    const now = agent().custom_instructions || '';
    if (text.input.value.trim() === shown) text.input.value = now;
    shown = now;
    save.disabled = text.input.value.trim() === now;
    back.hidden = agent().custom_instructions_prev === null || agent().custom_instructions_prev === undefined;
    mode.set(agent().approval_mode || 'ask_me');
  }

  // ---- rules ----
  const floors = h('div', null, spinner());
  const mine = h('div');
  const test = button({ label: W.test, icon: 'find', onClick: async () => { await loadLists(); if (current === here) testSheet({ ctx, lists, builtin, rules }); } });
  el.append(h('div', null, h('h1', { class: 'ttl' }, W.title),
    h('section', null, h('h2', { class: 'sec' }, W.how), h('div', { class: 'card' }, text, h('div', { class: 'btns' }, save, back)), h('div', { class: 'grp' }, mode)),
    h('section', null, h('div', { class: 'kt' }, h('span', null, h('h2', { class: 'sec' }, W.own)), button({ label: W.add, icon: 'plus', kind: 'primary', onClick: () => edit(null) })), h('p', { class: 'txt' }, W.ownNote), mine, h('div', { class: 'btns', style: { marginBottom: '16px' } }, test)),
    h('section', null, h('h2', { class: 'sec' }, W.floors), h('p', { class: 'txt' }, W.floorsNote), floors)));
  showAgent();

  async function edit(rule) {
    await loadLists();
    if (current === here) ruleSheet({ ctx, rule, lists, names, onSaved: load });
  }
  function card(r) {
    const over = r.expires_at && Date.parse(r.expires_at) <= Date.now();
    const marks = [r.priority ? W.priority(r.priority) : '', own(W.sources, r.source), over ? W.expired : r.expires_at ? W.expires(dateTime(r.expires_at, { tz })) : ''].filter(Boolean);
    return h('article', { class: 'card' },
      h('div', { class: 'kt' }, h('span', null, h('b', null, r.title), marks.length ? h('small', null, marks.join(' · ')) : null), badge({ text: own(W.effects, r.effect) || r.effect, kind: own(EFFECT, r.effect) })),
      h('p', { class: 'cc' }, `${W.covers}: ${matchWords(r.match, names)}`), r.note ? h('p', { class: 'txt' }, r.note) : null,
      toggle({ label: W.enabled, checked: r.enabled, onChange: async (enabled) => { await api.rules.update(r.id, { enabled }); r.enabled = enabled; } }),
      h('div', { class: 'btns' }, button({ label: W.edit, icon: 'pen', kind: 'quiet', onClick: () => edit(r) }),
        button({ label: W.remove, icon: 'bin', kind: 'danger', onClick: async () => {
          if (!(await ctx.confirm({ title: W.removeTitle, text: (r.effect === 'deny' ? W.removeDeny : W.removeText)(r.title), ok: W.remove, danger: true }))) return;
          await api.rules.remove(r.id);
          ctx.toast(W.removed);
          await load();
        } })));
  }
  function draw() {
    if (current !== here) return;
    mine.replaceChildren(rules.length ? h('div', { class: 'gg' }, rules.map(card)) : h('p', { class: 'txt' }, W.empty));
    const line = (b) => h('li', { class: 'row s' }, icon('lock'), h('span', { style: { whiteSpace: 'normal' } }, b.title_bg), badge({ text: own(W.effects, b.effect) || b.effect, kind: own(EFFECT, b.effect) }));
    const real = builtin.filter((b) => !USUAL.includes(b.id));
    const first = FIRST.map((id) => real.find((b) => b.id === id)).filter(Boolean);
    const rest = real.filter((b) => !first.includes(b));
    const usual = builtin.filter((b) => USUAL.includes(b.id));
    const fold = (title, rows) => (rows.length ? h('details', { class: 'grp' }, h('summary', { class: 'row s' }, h('span', null, title), icon('chev')), h('ul', { class: 'ls' }, rows.map(line))) : null);
    floors.replaceChildren(...[h('ul', { class: 'grp', style: { listStyle: 'none' } }, first.map(line)), fold(W.floorsMore(real.length), rest), fold(W.behaviours, usual)].filter(Boolean));
  }
  /** Names for the ids in the rules, and what the editor offers. A list that does not load leaves the ids. */
  async function loadLists() {
    const [c, t, s] = await Promise.allSettled([api.connections.list(), api.tasks.list({ limit: 100 }), api.schedules.list({ limit: 100 })]);
    if (c.value) lists.connections = c.value.items;
    if (t.value) lists.tasks = t.value.items;
    if (s.value) lists.schedules = s.value.items;
    names.apps = new Map(lists.connections.map((x) => [x.id, x.label || appName(x.provider)]));
    names.tasks = new Map(lists.tasks.map((x) => [x.id, x.title]));
    names.schedules = new Map(lists.schedules.map((x) => [x.id, x.title]));
  }
  async function load() {
    const answer = await api.rules.list();
    if (current !== here) return;
    rules = answer.items;
    builtin = answer.builtin || [];
    draw();
  }
  here.off.push(state.subscribe('agent', showAgent));
  let online = true;
  here.off.push(state.subscribe('connection', (s) => { if (s === 'online' && !online) load().catch(() => {}); online = s === 'online'; }));
  loadLists().then(draw, () => {});
  await load();
}

export function unmount() {
  const old = current;
  current = null;
  old?.off.forEach((fn) => fn());
}
