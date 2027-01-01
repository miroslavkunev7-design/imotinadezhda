// Memory: Kapka's own notes. The owner reads, searches, corrects and removes them; nothing here is a full history of the conversations.
import { T } from '../texts/chat.js';
import { T as C } from '../texts/common.js';
import { badge, button, chip, emptyState, field, h, select, sheet, spinner, toggle } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { dayLabel } from '../ui/time.js';
import { own } from '../ui/approval-card.js';

const W = T.chat.memory;
const A = C.common.actions;
const PAGE = 60;
let current = null;

export async function mount(el, params, ctx) {
  const here = { off: [] };
  current = here;
  const { api, bus, state } = ctx;
  const tz = state.get('profile')?.timezone;
  let items = [];
  let apps = new Map();
  let kind = '';
  let cursor = null;
  let turn = 0;
  let timer = null;
  const query = () => search.value.trim();
  const body = h('div', null, spinner());
  const search = h('input', { type: 'search', placeholder: W.search, 'aria-label': W.search, value: params.query?.q || '', onInput: () => { clearTimeout(timer); timer = setTimeout(() => { load().catch(failed); }, 250); } });
  const filters = h('div', { class: 'chips', style: { marginBottom: '16px' }, role: 'group', 'aria-label': W.kind });
  const drawFilters = () => filters.replaceChildren(...[['', W.all], ...Object.entries(W.kinds)].map(([id, label]) => chip({ label, pressed: kind === id, onClick: () => { kind = id; drawFilters(); return load(); } })));
  here.off.push(() => clearTimeout(timer));
  el.append(h('div', null,
    h('div', { class: 'kt' }, h('span', null, h('h1', { class: 'ttl' }, W.title)), button({ label: W.add, icon: 'plus', kind: 'primary', onClick: () => editor(null) })),
    h('p', { class: 'txt' }, W.note), h('div', { class: 'sf' }, icon('find'), search), filters, body,
    h('div', { class: 'btns' }, button({ label: W.digest, icon: 'spark', onClick: digest }), button({ label: W.bring.open, icon: 'down', onClick: bring }))));

  const failed = (e) => { if (e?.status !== 401) ctx.toast(e?.user_message || C.common.errors.internal, 'error'); };
  async function digest() {
    const { summary_bg: text } = await api.memories.digest();
    sheet({ title: W.digestTitle, content: h('p', { class: 'cc', style: { whiteSpace: 'pre-line' } }, text || W.digestNothing), actions: [{ label: A.ok, kind: 'primary' }] });
    if (current === here) await load();
  }
  /** From another assistant: paste or a file, then look through every line, and only then save. */
  function bring() {
    const X = W.bring;
    const ask = field({ label: X.ask.split(':')[0], multiline: true, rows: 4, value: X.ask });
    ask.input.readOnly = true;
    const text = field({ label: X.paste, multiline: true, rows: 7 });
    const file = h('input', { type: 'file', accept: '.txt,.md,.json,text/plain,text/markdown,application/json', 'aria-label': X.file, onChange: async () => {
      const chosen = file.files?.[0];
      if (!chosen) return;
      if (chosen.size > 800000) return void text.setError(X.big);
      text.input.value = await chosen.text();
      text.setError('');
    } });
    const copy = button({ label: X.copy, icon: 'copy', onClick: async () => {
      try {
        await navigator.clipboard.writeText(X.ask);
        ctx.toast(X.copied);
      } catch {
        ctx.toast(X.copyFailed, 'error');
      }
    } });
    const window_ = sheet({ title: X.title, text: X.how, locked: true, content: [ask, h('div', { class: 'btns' }, copy), text, h('label', { class: 'txt' }, X.file, file)], actions: [{ label: A.cancel }, { label: X.next, kind: 'primary', keep: true, onClick: async () => {
      const value = text.input.value.trim();
      if (!value) return void text.setError(X.empty);
      if (value.length > 200000) return void text.setError(X.big);
      const { items: found, left_out: left } = await api.memories.readImport(value);
      if (!found.length) return void text.setError(X.none);
      window_.close();
      choose(found, left);
      return undefined;
    } }] });
  }
  function choose(found, left) {
    const X = W.bring;
    const rows = found.map((item) => ({ item, box: h('input', { type: 'checkbox', checked: true }) }));
    const list = h('div', { class: 'list' }, rows.map(({ item, box }) => h('label', { class: 'row' }, box, h('span', null, item.about ? h('small', null, item.about) : null, h('span', { style: { whiteSpace: 'pre-line' } }, item.text)))));
    const window_ = sheet({ title: X.choose(found.length), text: X.chooseText, locked: true, content: [left ? h('p', { class: 'txt' }, X.left(left)) : null, list, h('p', { class: 'txt' }, X.trust)].filter(Boolean), actions: [{ label: A.cancel }, { label: X.save, kind: 'primary', keep: true, onClick: async () => {
      const chosen = rows.filter(({ box }) => box.checked).map(({ item }) => item);
      if (!chosen.length) return void ctx.toast(X.nothing, 'error');
      const { saved } = await api.memories.import(chosen);
      window_.close();
      ctx.toast(X.done(saved));
      if (current === here) await load();
      return undefined;
    } }] });
  }
  function sourceOf(m) {
    const s = m.source || {};
    if (s.type === 'conversation') return W.source.conversation(dayLabel(m.created_at, { tz }));
    if (s.type === 'app' && apps.has(s.connection_id)) return W.source.appNamed(apps.get(s.connection_id));
    return own(W.source, s.type) || '';
  }
  function editor(m) {
    const type = m ? null : select({ label: W.kind, value: 'note', options: Object.entries(W.kinds).map(([value, label]) => ({ value, label })) });
    const text = field({ label: W.text, multiline: true, rows: 4, maxlength: 2000, value: m?.text || '' });
    const tags = field({ label: W.tags, hint: W.tagsHint, maxlength: 300, value: (m?.tags || []).join(', ') });
    const weight = select({ label: W.importanceLabel, value: String(m?.importance ?? 3), options: [1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) })) });
    const pin = toggle({ label: W.pinLabel, checked: m?.pinned });
    const window_ = sheet({ title: m ? W.edit : W.add, locked: true, content: [type, text, tags, weight, pin], actions: [{ label: A.cancel }, { label: A.save, kind: 'primary', keep: true, onClick: async () => {
      const value = text.input.value.trim();
      if (!value) return void text.setError(W.textEmpty);
      const row = { text: value, tags: [...new Set(tags.input.value.split(',').map((t) => t.trim()).filter(Boolean))], importance: Number(weight.input.value), pinned: pin.checked };
      const { memory } = m ? await api.memories.update(m.id, row) : await api.memories.create({ kind: type.input.value, ...row });
      window_.close();
      ctx.toast(W.saved);
      if (memory) take(memory);
      return undefined;
    } }] });
  }
  function take(memory, op) {
    const known = items.some((x) => x.id === memory.id);
    if (op === 'forget') items = items.filter((x) => x.id !== memory.id);
    else if (known) items = items.map((x) => (x.id === memory.id ? { ...x, ...memory } : x));
    else if (!query() && (!kind || memory.kind === kind)) items = [memory, ...items];
    draw();
  }
  function card(m) {
    const weight = Math.max(1, Math.min(5, Number(m.importance) || 1));
    return h('article', { class: 'card' },
      h('div', { class: 'kt' }, h('span', null, h('small', null, [own(W.kinds, m.kind), sourceOf(m)].filter(Boolean).join(' · '))),
        h('span', { class: 'pill', role: 'img', 'aria-label': W.importance(weight), title: W.importance(weight) }, '●'.repeat(weight) + '○'.repeat(5 - weight)), m.pinned ? badge({ text: W.pinned, kind: 'done' }) : null),
      h('p', { class: 'cc', style: { whiteSpace: 'pre-line' } }, m.text),
      m.taint?.untrusted ? h('p', { class: 'txt' }, W.untrusted) : null,
      m.tags?.length ? h('div', { class: 'chips' }, m.tags.map((label) => chip({ label }))) : null,
      h('div', { class: 'btns' },
        button({ label: m.pinned ? W.unpin : W.pin, icon: 'pin', kind: 'quiet', onClick: async () => take((await api.memories.update(m.id, { pinned: !m.pinned })).memory) }),
        button({ label: W.edit, icon: 'pen', kind: 'quiet', onClick: () => editor(m) }),
        button({ label: W.forget, icon: 'bin', kind: 'danger', onClick: async () => {
          const short = m.text.length > 160 ? `${m.text.slice(0, 160)}…` : m.text;
          if (!(await ctx.confirm({ title: W.forgetTitle, text: W.forgetText(short), ok: W.forget, danger: true }))) return;
          await api.memories.remove(m.id);
          ctx.toast(W.forgotten);
          take(m, 'forget');
        } })));
  }
  function draw() {
    if (current !== here) return;
    // a search comes ranked by the server; without one the pinned notes are first
    const rows = query() ? items : [...items].sort((a, b) => Number(b.pinned) - Number(a.pinned) || String(b.updated_at).localeCompare(String(a.updated_at)));
    if (!rows.length) return body.replaceChildren(query() || kind ? h('p', { class: 'txt' }, W.nothing) : emptyState({ icon: 'brain', title: W.empty, text: W.emptyText }));
    return body.replaceChildren(h('div', { class: 'gg' }, rows.map(card)), ...(cursor ? [button({ label: W.more, onClick: () => load(true) })] : []));
  }
  async function load(next = false) {
    const mine = ++turn;
    const answer = await api.memories.list({ q: query(), kind, limit: PAGE, ...(next && cursor ? { cursor } : {}) });
    if (mine !== turn || current !== here) return;
    items = next ? [...items, ...answer.items.filter((m) => !items.some((x) => x.id === m.id))] : answer.items;
    cursor = answer.next_cursor || null;
    draw();
  }
  here.off.push(bus.on('memory.updated', ({ memory, op }) => { if (memory) take(memory, op); }));
  let online = true;
  here.off.push(state.subscribe('connection', (s) => { if (s === 'online' && !online) load().catch(() => {}); online = s === 'online'; }));
  drawFilters();
  api.connections.list().then(({ items: rows }) => { apps = new Map(rows.map((c) => [c.id, c.label || c.provider])); draw(); }, () => {});
  await load();
}

export function unmount() {
  const old = current;
  current = null;
  old?.off.forEach((fn) => fn());
}
