// Skills: written ways of doing something. They never widen what Kapka is allowed to do.
import { T } from '../texts/control.js';
import { T as C } from '../texts/common.js';
import { button, card, field, h, sheet, spinner, toggle } from '../ui/components.js';
import { renderMarkdown } from '../ui/markdown.js';
import { localSkills, newCodeEnv } from '../ui/code-env.js';
import { ownComputers } from '../ui/where.js';
import { T as P } from '../texts/work.js';

const W = T.control.skills;
const F = W.form;
const A = C.common.actions;
const NAME = /^[a-z0-9-]{3,40}$/;
let current = null;

export async function mount(el, params, ctx) {
  const here = { off: [] };
  current = here;
  const { api, state } = ctx;
  let items = [];
  const again = () => (current === here ? load() : undefined);
  const more = h('div', { class: 'btns' }, button({ label: P.work.codeEnv.create, icon: 'term', onClick: () => newCodeEnv({ ctx, onSaved: again }) }));
  void ownComputers(api).then((mine) => {
    if (current === here) more.append(...mine.filter((c) => c.status !== 'offline').map((computer) => button({ label: P.work.codeEnv.local.button(computer.name), icon: 'lap', onClick: () => localSkills({ ctx, computer, onSaved: again }) })));
  }).catch(() => {});
  const body = h('div', null, spinner());
  el.append(h('div', null, h('div', { class: 'kt', style: { flexWrap: 'wrap', marginBottom: '10px' } }, h('span', { style: { flex: '1 1 auto' } }, h('h1', { class: 'ttl', style: { margin: '6px 0' } }, W.title)), button({ label: W.add, icon: 'plus', kind: 'primary', onClick: () => editor(null) })), h('p', { class: 'txt' }, W.note), body));

  el.append(more);

  /** The steps come only for a skill that is switched on, except the owner's own that carry them in the list. */
  async function full(s) {
    if (typeof s.body_md === 'string') return s;
    try {
      return { ...s, ...(await api.skills.get(s.name)).skill };
    } catch (e) {
      if (e?.code === 'not_found' && !s.enabled) {
        ctx.toast(W.stepsOff, 'error');
        return null;
      }
      throw e;
    }
  }
  async function steps(s) {
    const whole = await full(s);
    if (!whole || current !== here) return;
    sheet({ title: whole.title, wide: true, content: [h('p', { class: 'txt' }, `${W.when}: ${whole.when_to_use}`), renderMarkdown(whole.body_md || '')], actions: [{ label: A.close }] });
  }
  async function editor(row) {
    const s = row ? await full(row) : null;
    if ((row && !s) || current !== here) return;
    const name = s ? null : field({ label: F.name, hint: F.nameHint, placeholder: F.namePlaceholder, maxlength: 40, required: true, autocapitalize: 'none', spellcheck: 'false', autocomplete: 'off' });
    const title = field({ label: F.title, maxlength: 120, required: true, value: s?.title || '' });
    const description = field({ label: F.description, maxlength: 500, required: true, multiline: true, rows: 2, value: s?.description || '' });
    const when = field({ label: F.when, maxlength: 500, placeholder: F.whenPlaceholder, multiline: true, rows: 2, value: s?.when_to_use || '' });
    const text = field({ label: F.steps, maxlength: 20000, required: true, placeholder: F.stepsPlaceholder, multiline: true, rows: 9, value: s?.body_md || '' });
    const window_ = sheet({ title: s ? F.edit : F.create, text: F.trust, wide: true, locked: true, content: [name, title, description, when, text], actions: [{ label: A.cancel }, { label: A.save, kind: 'primary', keep: true, onClick: async () => {
      let bad = null;
      const check = (f, wrong) => { f.setError(wrong); if (wrong) bad ??= f; };
      if (name) check(name, NAME.test(name.input.value.trim()) ? '' : F.nameBad);
      for (const f of [title, description, text]) check(f, f.input.value.trim() ? '' : F.empty);
      if (bad) return void bad.input.focus();
      const row_ = { title: title.input.value.trim(), description: description.input.value.trim(), when_to_use: when.input.value.trim(), body_md: text.input.value.trim() };
      if (s) await api.skills.update(s.name, row_);
      else await api.skills.create({ name: name.input.value.trim(), ...row_ });
      window_.close();
      ctx.toast(W.saved);
      if (current === here) await load();
      return undefined;
    } }] });
  }
  const view = (s) => card({
    title: s.title, icon: 'book',
    content: [h('p', { style: { margin: '0 0 6px' } }, s.description), s.when_to_use ? h('p', { class: 'txt', style: { margin: '0' } }, `${W.when}: ${s.when_to_use}`) : null,
      toggle({ label: W.enabled, checked: s.enabled, onChange: async (enabled) => { await api.skills.update(s.name, { enabled }); s.enabled = enabled; } })],
    actions: [button({ label: W.steps, icon: 'list', kind: 'quiet', onClick: () => steps(s) }),
      s.builtin ? null : button({ label: W.edit, icon: 'pen', kind: 'quiet', onClick: () => editor(s) }),
      s.builtin ? null : button({ label: W.remove, icon: 'bin', kind: 'danger', onClick: async () => {
        if (!(await ctx.confirm({ title: W.removeTitle, text: W.removeText(s.title), ok: W.remove, danger: true }))) return;
        await api.skills.remove(s.name);
        ctx.toast(W.removed);
        if (current === here) await load();
      } })].filter(Boolean),
  });
  async function load() {
    const { items: rows } = await api.skills.list();
    if (current !== here) return;
    items = rows;
    const mine = items.filter((s) => !s.builtin);
    const documents = items.filter((s) => s.builtin && s.module === 'documents');
    const given = items.filter((s) => s.builtin && s.module !== 'documents');
    body.replaceChildren(h('h2', { class: 'sec' }, W.own), mine.length ? h('div', { class: 'gg' }, mine.map(view)) : h('p', { class: 'txt' }, W.emptyOwn),
      ...(documents.length ? [h('h2', { class: 'sec' }, W.documents), h('p', { class: 'txt' }, W.documentsNote(documents.length)), h('div', { class: 'gg' }, documents.map(view))] : []),
      ...(given.length ? [h('h2', { class: 'sec' }, W.builtin), h('div', { class: 'gg' }, given.map(view))] : []));
  }
  let online = true;
  here.off.push(state.subscribe('connection', (s) => { if (s === 'online' && !online) load().catch(() => {}); online = s === 'online'; }));
  await load();
}

export function unmount() {
  const old = current;
  current = null;
  old?.off.forEach((fn) => fn());
}
