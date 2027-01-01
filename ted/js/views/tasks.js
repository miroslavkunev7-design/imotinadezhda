// Tasks: what Kapka follows, does and has handed to background agents. The list by kind, and one task with its brief, work and conversation.
import { T } from '../texts/chat.js';
import { T as C } from '../texts/common.js';
import { badge, button, chip, emptyState, field, h, list, progress, select, sheet, spinner, tabs, toggle } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { renderMarkdown, safeUrl } from '../ui/markdown.js';
import { dateTime, relative } from '../ui/time.js';
import { approvalCard, own } from '../ui/approval-card.js';
import { signinCard } from '../ui/signin-card.js';
import { ownComputers, placeWords, whereField } from '../ui/where.js';
import { isCodeEnv } from '../ui/code-env.js';
import { T as P } from '../texts/work.js';
import { connectCard, missingArea } from '../ui/connect-card.js';
import { chatPane, saveFile } from './chat.js';

const W = T.chat.tasks;
const F = W.form;
const A = C.common.actions;
const CLOSED = ['done', 'failed', 'stopped'];
const STATUS_KIND = { queued: 'run', running: 'run', waiting_owner: 'need', waiting_approval: 'need', done: 'done', failed: 'err', paused: 'warn', stopped: 'warn' };
const RUN_KIND = { queued: 'run', running: 'run', waiting_approval: 'need', waiting_owner: 'need', waiting_signin: 'need', done: 'done', failed: 'err' };
const waitsForMe = (t) => t.needs_owner || ['waiting_owner', 'waiting_approval'].includes(t.status);
const link = (t) => `#/tasks/${encodeURIComponent(t.id)}`;
let lastTab = 'task';
let current = null;

const statusBadge = (t, tz, wake) => badge({ text: t.status === 'sleeping' && wake ? W.sleepUntil(dateTime(wake, { tz })) : own(W.status, t.status) || '', kind: own(STATUS_KIND, t.status) });

/** datetime-local ↔ ISO, in the browser's own zone, which is what the control shows. */
const toLocal = (iso) => {
  const d = new Date(iso);
  return iso && !Number.isNaN(d.getTime()) ? new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : '';
};
const toIso = (local) => (local ? new Date(local).toISOString() : null);

/** All fields of a brief. read() gives the brief, or null after showing what is missing. */
function briefForm({ ctx, brief = {} }) {
  const { api } = ctx;
  const sources = [...(brief.sources || [])];
  const goal = field({ label: F.goal, placeholder: F.goalPlaceholder, multiline: true, rows: 3, maxlength: 4000, value: brief.goal || '' });
  const shown = h('div', { class: 'chips' });
  const draw = () => shown.replaceChildren(...sources.map((s, n) => chip({ label: s, icon: 'file', onRemove: () => { sources.splice(n, 1); draw(); } })));
  const add = (text) => {
    if (text && !sources.includes(text) && sources.length < 50) sources.push(text.slice(0, 500));
    draw();
  };
  const source = field({ label: F.sources, hint: F.sourcesHint, maxlength: 500 });
  const addTyped = () => { add(source.input.value.trim()); source.input.value = ''; };
  source.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addTyped(); } });
  const picker = h('input', { type: 'file', hidden: true, onChange: async () => {
    const file = picker.files[0];
    picker.value = '';
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) return void ctx.toast(T.chat.file.tooBig(file.name), 'error');
    upload.disabled = true;
    try {
      const { file: saved } = await api.files.upload(file);
      add(W.fileSource(saved.name, saved.id));
    } finally {
      upload.disabled = false;
    }
  } });
  const upload = button({ label: F.uploadSource, icon: 'file', onClick: () => picker.click() });
  const pages = h('div');
  const choosePage = async () => {
    const { items } = await api.pages.list({ limit: 50 });
    pages.replaceChildren(items.length ? h('div', { class: 'grp' }, items.map((p) => h('button', { class: 'row s', type: 'button', onClick: () => { add(W.pageSource(p.title, p.id)); pages.replaceChildren(); } }, icon('file'), h('span', null, p.title)))) : h('p', { class: 'txt' }, F.noPages));
  };
  const done = field({ label: F.doneWhen, maxlength: 1000, value: brief.done_when || '' });
  const limits = field({ label: F.constraints, placeholder: F.constraintsPlaceholder, multiline: true, rows: 2, maxlength: 2000, value: brief.constraints || '' });
  let autonomy = Object.hasOwn(F.autonomies, brief.autonomy || '') ? brief.autonomy : 'draft';
  const group = `aut${Math.random().toString(36).slice(2)}`;
  const levels = h('div', { role: 'radiogroup', 'aria-label': F.autonomy }, h('p', { class: 'sec' }, F.autonomy),
    Object.entries(F.autonomies).map(([id, [label, hint]]) => h('label', { class: 'row' }, h('input', { type: 'radio', name: group, value: id, checked: id === autonomy, onChange: () => { autonomy = id; } }), h('span', null, h('b', null, label), h('small', null, hint)))));
  const notify = field({ label: F.notify, maxlength: 1000, value: brief.notify_when || '' });
  const stop = field({ label: F.stop, maxlength: 1000, value: brief.stop_when || '' });
  const every = field({ label: F.every, type: 'number', min: 1, max: 168, inputmode: 'numeric', value: brief.check_every_hours ?? '' });
  draw();
  return {
    main: [goal, done, limits, levels],
    more: [shown, source, h('div', { class: 'btns' }, button({ label: F.addSource, icon: 'plus', onClick: addTyped }), upload, button({ label: F.pageSource, icon: 'file', onClick: choosePage })), picker, pages, notify, stop, every],
    /** @returns {object|null} */
    read() {
      addTyped();
      const hours = every.input.value.trim();
      goal.setError(goal.input.value.trim() ? '' : F.goalEmpty);
      const bad = hours && !(Number(hours) >= 1 && Number(hours) <= 168);
      every.setError(bad ? F.everyBad : '');
      if (!goal.input.value.trim()) goal.input.focus();
      if (!goal.input.value.trim() || bad) return null;
      const text = (f) => f.input.value.trim();
      return { goal: text(goal), sources: [...sources], done_when: text(done), constraints: text(limits), autonomy, notify_when: text(notify), stop_when: text(stop), ...(hours ? { check_every_hours: Number(hours) } : {}) };
    },
  };
}
const folded = (title, content) => h('details', { class: 'grp' }, h('summary', { class: 'row s' }, h('span', null, title), icon('chev')), h('div', { class: 'ab' }, content));

/** The sheet for a new task. */
export function newTaskSheet(ctx, kind = 'task') {
  const type = select({ label: F.kind, value: kind === 'responsibility' ? kind : 'task', options: Object.entries(F.kinds).map(([value, label]) => ({ value, label })) });
  const name = field({ label: F.name, placeholder: F.namePlaceholder, required: true, maxlength: 200 });
  const brief = briefForm({ ctx });
  const due = field({ label: F.due, type: 'datetime-local' });
  const where = whereField({ api: ctx.api });
  const E = P.work.codeEnv;
  const env = select({ label: E.pick, value: '', options: [{ value: '', label: E.none }] });
  env.hidden = true;
  const envs = new Map();
  void ctx.api.skills.list().then(({ items }) => {
    for (const s of items.filter((x) => x.enabled && isCodeEnv(x))) {
      envs.set(s.name, s.title);
      env.input.append(h('option', { value: s.name }, s.title));
    }
    env.hidden = !envs.size;
  }).catch(() => {});
  const start = toggle({ label: F.start, checked: true });
  const window_ = sheet({
    title: W.create, wide: true, locked: true,
    content: [type, name, ...brief.main, where, env, folded(F.more, [...brief.more, due]), start],
    actions: [{ label: A.cancel }, { label: F.submit, kind: 'primary', keep: true, onClick: async () => {
      const read = brief.read();
      const title = name.input.value.trim();
      name.setError(title ? '' : F.nameEmpty);
      if (!title) name.input.focus();
      if (!title || !read) return;
      const dueAt = toIso(due.input.value);
      const chosen = env.input.value;
      if (envs.has(chosen)) read.constraints = [read.constraints, E.useIt(envs.get(chosen), chosen)].filter(Boolean).join('\n');
      const { task } = await ctx.api.tasks.create({ kind: type.input.value, title, brief: read, ...(start.checked ? { start: true } : {}), ...(dueAt ? { due_at: dueAt } : {}), ...(where.read().run_on !== 'none' ? where.read() : {}) });
      window_.close();
      ctx.toast(F.created);
      ctx.navigate(link(task));
    } }],
  });
  return window_;
}

function taskCard(t, tz) {
  const line = t.blocked_reason || (CLOSED.includes(t.status) && t.result?.summary) || t.progress?.summary || t.brief?.goal || '';
  const marks = [t.due_at && !CLOSED.includes(t.status) ? W.due(dateTime(t.due_at, { tz })) : '', placeWords(t)].filter(Boolean);
  return h('article', { class: `card${waitsForMe(t) ? ' need' : ''}` },
    h('a', { class: 'kt', href: link(t) }, h('span', { class: 'ic' }, icon(t.kind === 'responsibility' ? 'eye' : t.kind === 'agent' ? 'people' : 'act')), h('span', null, h('b', null, t.title), h('small', null, relative(t.updated_at, { tz }))), statusBadge(t, tz)),
    line ? h('p', { class: 'cc' }, line) : null,
    Number.isFinite(t.progress?.percent) && !CLOSED.includes(t.status) ? progress({ value: t.progress.percent, label: W.progress }) : null,
    marks.length ? h('div', { class: 'chips' }, marks.map((label) => chip({ label }))) : null);
}

// ---- the list ----
async function mountList(el, params, ctx, here) {
  const { api, bus, state } = ctx;
  const tz = state.get('profile')?.timezone;
  const tasks = new Map();
  let tab = Object.hasOwn(W.tabs, params.query?.tab || '') ? params.query.tab : lastTab;
  let mineOnly = params.query?.waiting === '1';
  let archivedLoaded = false;
  const body = h('div');
  const bar = tabs({ label: W.title, active: tab, items: Object.entries(W.tabs).map(([id, label]) => ({ id, label })), onChange: (id) => { tab = id; lastTab = id; draw(); if (id === 'closed') return loadArchived(); return undefined; } });
  const filter = chip({ label: W.waitingMe, icon: 'hand', pressed: mineOnly, onClick: () => { mineOnly = !mineOnly; filter.setAttribute('aria-pressed', String(mineOnly)); draw(); } });
  el.append(h('div', null, h('div', { class: 'kt' }, h('span', null, h('h1', { class: 'ttl' }, W.title)), button({ label: W.create, icon: 'plus', kind: 'primary', onClick: () => { newTaskSheet(ctx, tab); } })), bar, h('div', { class: 'chips', style: { marginBottom: '16px' } }, filter), body));

  const inTab = (t, id) => (id === 'closed' ? CLOSED.includes(t.status) || t.archived : t.kind === id && !CLOSED.includes(t.status) && !t.archived);
  function draw() {
    const all = [...tasks.values()];
    for (const id of Object.keys(W.tabs)) if (id !== 'closed') bar.setBadge(id, all.filter((t) => inTab(t, id) && waitsForMe(t)).length);
    const rows = all.filter((t) => (mineOnly ? waitsForMe(t) && !t.archived && !CLOSED.includes(t.status) : inTab(t, tab))).sort((a, b) => waitsForMe(b) - waitsForMe(a) || (b.priority || 0) - (a.priority || 0) || String(b.updated_at).localeCompare(String(a.updated_at)));
    bar.hidden = mineOnly;
    if (rows.length) return body.replaceChildren(h('div', { class: 'gg' }, rows.map((t) => taskCard(t, tz))));
    const [title, text] = W.empty[mineOnly ? 'waiting' : tab];
    return body.replaceChildren(emptyState({ icon: 'act', title, text, actions: mineOnly || ['closed', 'agent'].includes(tab) ? [] : [button({ label: W.create, kind: 'primary', onClick: () => { newTaskSheet(ctx, tab); } })] }));
  }
  async function loadArchived() {
    if (archivedLoaded) return;
    archivedLoaded = true;
    try {
      for (const t of (await api.tasks.list({ archived: true, limit: 100 })).items) tasks.set(t.id, t);
      if (current === here) draw();
    } catch (e) {
      archivedLoaded = false;
      throw e;
    }
  }
  const load = async () => {
    const { items } = await api.tasks.list({ limit: 200 });
    if (current !== here) return;
    for (const [id, t] of tasks) if (!t.archived) tasks.delete(id);
    for (const t of items) tasks.set(t.id, t);
    draw();
    if (items.some((t) => t.run_on === 'local')) void ownComputers(api).then(() => { if (current === here) draw(); }, () => {});
  };
  here.off.push(bus.on('task.updated', ({ task }) => { if (task) { tasks.set(task.id, task); draw(); } }));
  let online = true;
  here.off.push(state.subscribe('connection', (s) => { if (s === 'online' && !online) load().catch(() => {}); online = s === 'online'; }));
  body.append(spinner());
  await load();
  if (tab === 'closed') await loadArchived();
}

// ---- one task ----
async function mountDetail(el, params, ctx, here) {
  const { api, bus, state } = ctx;
  const id = params.id;
  const tz = state.get('profile')?.timezone;
  let data = await api.tasks.get(id);
  if (current !== here) return;
  let timer = null;
  let pane = null;
  const cards = new Map(); // approval → its card; what the owner types in it survives a refresh
  const signins = new Map(); // sign-in request → its card
  const missing = new Map(); // area → the card for connecting an app
  const head = h('div');
  const side = h('div');
  const mainPart = h('div');
  const talk = h('details', { class: 'grp' }, h('summary', { class: 'row s' }, icon('chat'), h('span', null, W.conversation), icon('chev')));
  talk.addEventListener('toggle', () => {
    if (!talk.open || pane || !data.task.conversation_id) return;
    pane = chatPane({ ctx, conversationId: data.task.conversation_id, compact: true });
    // the height is its own: a chat scrolls inside, not with the page
    pane.el.style.height = 'min(72vh, 660px)';
    talk.append(pane.el);
    pane.ready.catch((e) => { if (e?.status !== 401) ctx.toast(e?.user_message || C.common.errors.internal, 'error'); });
  });
  here.off.push(() => { clearTimeout(timer); pane?.destroy(); });
  el.append(h('div', null, head, h('div', { class: 'cols' }, mainPart, side), talk));

  const reload = async () => {
    const next = await api.tasks.get(id);
    if (current !== here) return;
    data = next;
    draw();
    await waits();
  };
  const takeSignin = (r) => {
    if (signins.has(r.id)) signins.get(r.id).update(r);
    else signins.set(r.id, signinCard({ request: r, api, agentName: state.get('agent')?.name || C.common.app, tz, compact: true, computerHref: r.computer_id ? `#/computer/${encodeURIComponent(r.computer_id)}` : undefined, onChange: soon }));
  };
  /** A step that failed because no app is connected: it can be connected here, and the task goes on when the owner says so. */
  function needApp(entry) {
    const area = missingArea(entry);
    if (!area || CLOSED.includes(data.task.status) || missing.has(area)) return;
    missing.set(area, connectCard({ api, bus, area, agentName: state.get('agent')?.name || C.common.app, onChange: () => draw(), onStale: () => { missing.get(area)?.destroy(); missing.delete(area); draw(); }, onContinue: async () => {
      missing.get(area).destroy();
      missing.delete(area);
      await api.tasks.instruct(id, { text: T.chat.connect.message });
      soon();
    } }));
    draw();
  }
  /** The sign-ins and the missing apps of this task: they come from their own lists, not with the task. */
  async function waits() {
    const [open, failed] = await Promise.all([api.signin.list({ status: 'pending' }).catch(() => ({ items: [] })), api.activity.list({ task_id: id, ok: false, limit: 5 }).catch(() => ({ items: [] }))]);
    if (current !== here) return;
    for (const r of open.items.filter(related)) takeSignin(r);
    draw();
    failed.items.forEach(needApp);
  }
  const related = (x) => x && (x.task_id === id || x.conversation_id === data.task.conversation_id);
  const soon = () => { clearTimeout(timer); timer = setTimeout(() => { reload().catch(() => {}); }, 400); };
  const act = (fn) => async () => {
    const answer = await fn();
    if (answer?.task) data = { ...data, task: { ...data.task, ...answer.task } };
    draw();
    soon();
  };
  const openTalk = () => { talk.open = true; talk.scrollIntoView?.({ block: 'start' }); };

  function askInstruct() {
    const text = field({ label: W.instructLabel, multiline: true, rows: 4, maxlength: 20000 });
    const s = sheet({ title: W.instruct, content: text, locked: true, actions: [{ label: A.cancel }, { label: T.chat.send, kind: 'primary', keep: true, onClick: async () => {
      const value = text.input.value.trim();
      if (!value) return text.setError(C.common.form.required);
      await api.tasks.instruct(id, { text: value });
      s.close();
      ctx.toast(W.instructSent);
      openTalk();
      soon();
      return undefined;
    } }] });
  }
  function askBrief(change) {
    const before = data.task.brief || {};
    const title = change ? null : field({ label: F.name, value: data.task.title, maxlength: 200 });
    const due = change ? null : field({ label: F.due, type: 'datetime-local', value: toLocal(data.task.due_at) });
    const form = briefForm({ ctx, brief: before });
    const note = change ? field({ label: W.redirectNote, multiline: true, rows: 2, maxlength: 4000 }) : null;
    const s = sheet({
      title: change ? W.redirect : W.brief, text: change ? W.redirectText : undefined, wide: true, locked: true,
      content: [note, title, ...form.main, folded(F.more, [...form.more, due])],
      actions: [{ label: A.cancel }, { label: change ? W.redirect : A.save, kind: 'primary', keep: true, onClick: async () => {
        const brief = form.read();
        if (!brief) return;
        if (change) {
          // only what is different travels, so the work sees what changed
          const diff = Object.fromEntries(Object.entries(brief).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(before[k] ?? (k === 'sources' ? [] : ''))));
          const text = note.input.value.trim();
          if (!Object.keys(diff).length && !text) return void note.setError(W.redirectNothing);
          const answer = await api.tasks.redirect(id, { brief: diff, ...(text ? { text } : {}) });
          data = { ...data, task: { ...data.task, ...answer.task } };
          ctx.toast(W.redirectSent);
        } else {
          const name = title.input.value.trim();
          if (!name) return void title.setError(F.nameEmpty);
          data = { ...data, task: { ...data.task, ...(await api.tasks.update(id, { title: name, brief, due_at: toIso(due.input.value) })).task } };
          ctx.toast(W.briefSaved);
        }
        s.close();
        draw();
        soon();
      } }],
    });
  }

  /** Another computer for this task: only the owner does this. */
  function askMove() {
    const where = whereField({ api, task: data.task });
    const s = sheet({ title: W.move, content: [h('p', { class: 'txt' }, W.moveText), where], actions: [{ label: A.cancel }, { label: W.moveDo, kind: 'primary', keep: true, onClick: async () => {
      data = { ...data, task: { ...data.task, ...(await api.tasks.update(id, where.read())).task } };
      s.close();
      ctx.toast(W.moved);
      draw();
      soon();
    } }] });
  }

  const part = (title, ...content) => h('section', { class: 'card' }, h('div', { class: 'kt' }, h('span', null, h('b', null, title))), ...content);
  function draw() {
    const t = data.task;
    const closed = CLOSED.includes(t.status);
    const wake = (data.runs || []).find((r) => r.status === 'sleeping')?.wake_at;
    const marks = [t.due_at ? W.due(dateTime(t.due_at, { tz })) : '', placeWords(t)].filter(Boolean);
    head.replaceChildren(...[
      h('a', { class: 'row s', href: t.parent_id ? `#/tasks/${encodeURIComponent(t.parent_id)}` : '#/tasks' }, icon('back'), h('span', null, t.parent_id ? W.openParent : W.back)),
      h('div', { class: 'kt' }, h('span', null, h('h1', { class: 'ttl' }, t.title)), statusBadge(t, tz, wake)),
      t.blocked_reason ? h('p', { class: 'txt' }, t.blocked_reason) : null,
      marks.length ? h('div', { class: 'chips' }, marks.map((label) => chip({ label }))) : null,
      h('div', { class: 'btns', style: { marginBottom: '16px' } },
        t.status === 'draft' ? button({ label: W.start, icon: 'play', kind: 'primary', onClick: act(() => api.tasks.instruct(id, { text: W.start })) }) : null,
        t.status === 'paused' ? button({ label: W.resume, icon: 'play', kind: 'primary', onClick: act(() => api.tasks.resume(id)) }) : null,
        button({ label: W.instruct, icon: 'chat', kind: ['draft', 'paused'].includes(t.status) ? 'plain' : 'primary', onClick: askInstruct }),
        closed ? null : button({ label: W.redirect, icon: 'fork', onClick: () => askBrief(true) }),
        closed || t.parent_id ? null : button({ label: W.move, icon: 'pc', onClick: askMove }),
        closed || ['paused', 'draft'].includes(t.status) ? null : button({ label: W.pause, icon: 'pause', onClick: act(() => api.tasks.pause(id)) }),
        closed ? null : button({ label: W.stop, icon: 'stop', kind: 'danger', onClick: async () => { if (await ctx.confirm({ title: W.stopTitle, text: W.stopText, ok: W.stop, danger: true })) await act(() => api.tasks.stop(id))(); } }),
        closed || t.archived ? button({ label: t.archived ? W.unarchive : W.archive, icon: 'box', kind: 'quiet', onClick: act(async () => { const r = await api.tasks.update(id, { archived: !t.archived }); if (!t.archived) ctx.toast(W.archived); return r; }) }) : null),
    ].filter(Boolean));

    const waiting = [...new Set([
      ...(data.approvals || []).filter((a) => a.status === 'pending').map((a) => (a.kind === 'question' ? 'decision' : 'approval')),
      ...([...signins.values()].some((card) => ['pending', 'filling', 'failed'].includes(card.request.status)) ? ['signin'] : []), ...(missing.size ? ['connection'] : []),
    ])];
    if (waiting.length) head.append(h('p', { class: 'chips', role: 'status', style: { margin: '-6px 8px 14px', alignItems: 'center' } }, C.common.now.waiting, waiting.map((kind) => badge({ text: C.common.now.kinds[kind], kind: 'need' }))));

    const open = (data.approvals || []).filter((a) => a.status === 'pending' || cards.has(a.id));
    for (const a of open) {
      if (cards.has(a.id)) cards.get(a.id).update(a);
      else cards.set(a.id, approvalCard({ approval: a, api, tz, compact: true, paused: state.get('agent')?.state === 'paused', onChange: soon }));
    }
    const b = t.brief || {};
    const rows = [[F.goal, b.goal], [F.doneWhen, b.done_when], [F.constraints, b.constraints], [F.autonomy, own(F.autonomies, b.autonomy)?.join(': ')], [F.sources, (b.sources || []).join('\n')], [F.notify, b.notify_when], [F.stop, b.stop_when], [F.every, b.check_every_hours]].filter(([, v]) => v);
    const result = t.result;
    const made = [
      ...(data.pages || []).map((p) => h('a', { class: 'row s', href: `#/pages/${encodeURIComponent(p.id)}` }, icon('file'), h('span', null, p.title))),
      ...(data.files || []).map((f) => h('button', { class: 'row s', type: 'button', 'aria-label': T.chat.file.open(f.name), onClick: async () => saveFile(await api.files.blob(f.id), f.name) }, icon('down'), h('span', null, f.name))),
      ...(result?.links || []).filter((l) => safeUrl(l.url)).map((l) => h('a', { class: 'row s', href: safeUrl(l.url), target: '_blank', rel: 'noopener noreferrer' }, icon('link'), h('span', null, l.title || l.url))),
    ];
    const steps = [...(data.timeline || [])].sort((x, y) => String(y.at).localeCompare(String(x.at)));
    fill(mainPart, [
      ...open.map((a) => cards.get(a.id)), ...signins.values(), ...missing.values(),
      result?.summary ? part(W.result, renderMarkdown(result.summary, {})) : null,
      made.length ? part(W.made, made) : null,
      t.progress?.summary || Number.isFinite(t.progress?.percent) ? part(W.progress, h('p', { class: 'cc' }, t.progress.summary), Number.isFinite(t.progress.percent) ? progress({ value: t.progress.percent, label: W.progress }) : null) : null,
      part(W.timeline, steps.length ? h('ol', { class: 'tl' }, steps.slice(0, 60).map((s) => h('li', { class: s.ok === false ? 'bad' : null }, h('time', { datetime: s.at }, dateTime(s.at, { tz })), ' ', s.text))) : h('p', { class: 'txt' }, W.noTimeline), steps.length > 60 ? h('p', { class: 'txt' }, W.timelineCut(60, steps.length)) : null),
    ]);
    fill(side, [
      part(W.brief, h('dl', { class: 'kv' }, rows.map(([k, v]) => [h('dt', null, k), h('dd', { style: { whiteSpace: 'pre-line' } }, String(v))])), h('div', { class: 'btns' }, button({ label: W.editBrief, icon: 'pen', onClick: () => askBrief(false) }))),
      data.children?.length ? part(W.children, data.children.map((c) => h('a', { class: 'row', href: link(c) }, h('span', null, h('b', null, c.title), h('small', null, c.progress?.summary || c.result?.summary)), statusBadge(c, tz)))) : null,
      data.runs?.length ? part(W.runs, list({ items: data.runs.slice(0, 10), render: (r) => h('div', { class: 'row s' }, h('span', null, own(W.runKinds, r.kind) || '', h('small', null, [dateTime(r.started_at || r.created_at, { tz }), r.usage ? W.runUsage(r.usage) : ''].filter(Boolean).join(' · '))), badge({ text: own(W.runStatus, r.status) || '', kind: own(RUN_KIND, r.status) })) })) : null,
    ]);
  }
  /** Keeps nodes that are already in place, so a card being filled in does not lose the focus. */
  function fill(place, nodes) {
    const next = nodes.filter(Boolean);
    for (const old of [...place.children]) if (!next.includes(old)) old.remove();
    next.forEach((node, n) => { if (place.children[n] !== node) place.insertBefore(node, place.children[n] || null); });
  }

  here.off.push(bus.on('task.updated', ({ task }) => {
    if (task?.id === id) data = { ...data, task: { ...data.task, ...task } };
    else if (task?.parent_id !== id) return;
    draw();
    soon();
  }));
  for (const type of ['signin.requested', 'signin.updated']) here.off.push(bus.on(type, ({ request }) => { if (related(request)) { takeSignin(request); draw(); } }));
  here.off.push(() => { for (const card of missing.values()) card.destroy(); });
  here.off.push(bus.on('approval.created', ({ approval }) => { if (related(approval)) soon(); }));
  here.off.push(bus.on('approval.decided', (d) => { cards.get(d.approval_id)?.update({ status: d.status, decision_scope: d.decision_scope, answer: d.answer }); }));
  here.off.push(bus.on('activity.appended', ({ entry }) => { if (!related(entry)) return; void needApp(entry).catch(() => {}); soon(); }));
  here.off.push(bus.on('run.started', (d) => { if (related(d)) soon(); }));
  here.off.push(bus.on('run.done', (d) => { if (data.runs?.some((r) => r.id === d.run_id)) soon(); }));
  let online = true;
  here.off.push(state.subscribe('connection', (s) => { if (s === 'online' && !online) soon(); online = s === 'online'; }));
  draw();
  if (data.task.run_on === 'local') void ownComputers(api).then(() => { if (current === here) draw(); }, () => {});
  void waits().catch(() => {});
  if (params.query?.chat === '1') openTalk();
}

export async function mount(el, params, ctx) {
  const here = { off: [] };
  current = here;
  await (params.id ? mountDetail : mountList)(el, params, ctx, here);
}

export function unmount() {
  const old = current;
  current = null;
  old?.off.forEach((fn) => fn());
}
