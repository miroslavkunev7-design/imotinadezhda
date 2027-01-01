// The files Kapka keeps: one row, saving to the owner's disk, the whole list, and the deletion that also offers the conversations where the file was shown.
import { T } from '../texts/common.js';
import { annotate, canAnnotate } from './annotate.js';
import { badge, button, emptyState, h, select, sheet, spinner, toast } from './components.js';
import { icon } from './icons.js';
import { saveBlob } from '../caps.js';
import { dateTime } from './time.js';

const W = T.common.files;
const PICTURE = /^image\/(png|jpeg|gif|webp)$/;
const FIXED = ['main', 'task', 'meeting']; // conversations that are not deleted from here
const own = (table, key) => (typeof key === 'string' && Object.hasOwn(table, key) ? table[key] : undefined);

/** Saves text or a file of Kapka to the owner's disk. Never opened in this window: a page from outside must not run here. */
export const saveFile = (blob, name) => saveBlob(blob, name);

export function sizeText(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return W.bytes(n);
  if (n < 1024 * 1024) return W.kb(Math.round(n / 1024));
  return W.mb((n / 1024 / 1024).toLocaleString('bg-BG', { maximumFractionDigits: 1 }));
}

export const talkHref = (c) => (c.kind === 'main' ? '#/chat' : `#/chat/${encodeURIComponent(c.id)}`);

/**
 * One file: its name saves it, the bin deletes it. The name was chosen by whoever sent it, so it is only text.
 * @param {{file:object, api:object, tz?:string, onRemove?:()=>any}} o @returns {HTMLElement}
 */
export function fileRow({ file, api, tz, onRemove, onMark }) {
  const about = [own(W.origins, file.origin), sizeText(file.size), file.created_at && dateTime(file.created_at, { tz })].filter(Boolean).join(', ');
  return h('div', { class: 'cr', dataset: { file: file.id } },
    h('button', { type: 'button', style: { minHeight: '58px', padding: '9px 0', textAlign: 'start' }, 'aria-label': W.save(file.name), title: W.save(file.name), onClick: async () => saveFile(await api.files.blob(file.id), file.name || W.plain) },
      h('span', { class: 'ic', style: { flex: 'none' } }, icon(PICTURE.test(file.mime) ? 'pic' : 'file')),
      h('span', { style: { flex: '1', minWidth: '0', whiteSpace: 'normal' } }, h('b', { style: { display: 'block', overflowWrap: 'anywhere', fontWeight: '650' } }, file.name || W.plain), h('small', { style: { color: 'var(--mist)' } }, about)),
      file.untrusted ? h('span', { style: { flex: 'none' } }, badge({ text: W.outside })) : null),
    onMark && canAnnotate(file) ? h('button', { class: 'cm', type: 'button', 'aria-label': W.markLabel(file.name), title: W.markLabel(file.name), onClick: onMark }, icon('pen')) : null,
    onRemove ? h('button', { class: 'cm', type: 'button', 'aria-label': W.removeLabel(file.name), title: W.removeLabel(file.name), onClick: onRemove }, icon('bin')) : null);
}

/**
 * Asks before the deletion and shows where the file was used: its name, and what Kapka said about it, stay there until the conversation goes too.
 * Nothing is ticked in advance. @param {{api:object, file:object}} o @returns {Promise<boolean>} true when the file is gone
 */
export async function deleteFile({ api, file }) {
  const places = h('div', null, spinner());
  const chosen = new Map(); // conversation → its checkbox
  const el = sheet({
    title: W.removeTitle, text: W.removeText(file.name || W.plain), locked: true, content: places,
    actions: [{ label: T.common.actions.cancel }, { label: W.remove, kind: 'danger', keep: true, onClick: async () => {
      const gone = [...chosen].filter(([, box]) => box.checked).map(([c]) => c);
      await api.files.remove(file.id);
      const kept = [];
      for (const c of gone) {
        try {
          await api.conversations.remove(c.id);
        } catch (e) {
          if (e?.status === 401) throw e;
          if (e?.status !== 404) kept.push(`${c.title || W.untitled}: ${e?.user_message || T.common.errors.internal}`);
        }
      }
      el.close(true);
      if (kept.length) toast({ text: W.talksKept(kept.join(' ')), kind: 'error' });
      else toast({ text: gone.length ? W.removedBoth(gone.length) : W.removed });
    } }],
  });
  api.files.places(file.id).then(({ conversations }) => {
    if (!conversations.length) return places.replaceChildren(h('p', { class: 'txt' }, W.nowhere));
    places.replaceChildren(h('p', { class: 'txt' }, W.places), h('div', { class: 'grp' }, conversations.map((c) => {
      const words = h('span', null, h('b', { style: { whiteSpace: 'normal', overflowWrap: 'anywhere' } }, c.kind === 'main' ? W.main : c.title || W.untitled), h('small', { style: { whiteSpace: 'normal' } }, FIXED.includes(c.kind) ? W.fixed : W.alsoTalk));
      const open = h('a', { class: 'b q0', href: talkHref(c), 'aria-label': W.openTalk(c.title || W.untitled), onClick: () => el.close(false) }, icon('go'));
      if (FIXED.includes(c.kind)) return h('div', { class: 'row s' }, icon('chat'), words, open);
      const box = h('input', { type: 'checkbox' });
      chosen.set(c, box);
      return h('div', { class: 'row s' }, h('label', { style: { display: 'flex', flex: '1', alignItems: 'center', gap: '12px' } }, box, words), open);
    })));
    return undefined;
  }).catch(() => places.replaceChildren(h('p', { class: 'txt', role: 'alert' }, W.placesFailed)));
  return Boolean(await el.closed);
}

/** The whole list, newest first, with a search and a filter by where the file came from. @param {{ctx:object}} o @returns {{el:HTMLElement, load:()=>Promise<void>, destroy:()=>void}} */
export function filesView({ ctx }) {
  const { api, state } = ctx;
  const tz = state.get('profile')?.timezone;
  let rows = [];
  let cursor = null;
  let origin = '';
  let turn = 0;
  let timer = null;
  let dead = false;
  const body = h('div', null, spinner());
  const more = button({ label: W.more, onClick: () => load(true) });
  more.hidden = true;
  const search = h('input', { type: 'search', placeholder: W.search, 'aria-label': W.search, onInput: () => { clearTimeout(timer); timer = setTimeout(() => { load().catch(() => {}); }, 250); } });
  const from = select({ label: W.from, value: '', options: [{ value: '', label: W.any }, ...Object.entries(W.origins).map(([value, label]) => ({ value, label }))], onChange: (value) => { origin = value; return load(); } });
  const el = h('div', null, h('p', { class: 'txt' }, W.text), h('div', { class: 'sf' }, icon('find'), search), from, body, more);

  function draw() {
    more.hidden = !cursor;
    if (!rows.length) {
      body.replaceChildren(search.value.trim() || origin ? h('p', { class: 'txt' }, W.nothing) : emptyState({ icon: 'fold', title: W.empty, text: W.emptyText }));
      return;
    }
    body.replaceChildren(h('div', { class: 'grp' }, rows.map((file) => fileRow({ file, api, tz, onMark: () => annotate({ ctx, file }), onRemove: async () => {
      if (!(await deleteFile({ api, file })) || dead) return;
      rows = rows.filter((x) => x.id !== file.id);
      draw();
    } }))));
  }
  async function load(next = false) {
    const mine = (turn += 1);
    const q = search.value.trim();
    const answer = await api.files.list({ ...(q ? { q } : {}), ...(origin ? { origin } : {}), limit: 50, ...(next && cursor ? { cursor } : {}) });
    if (dead || mine !== turn) return;
    rows = next ? [...rows, ...answer.items] : answer.items;
    cursor = answer.next_cursor || null;
    draw();
  }
  return { el, load, destroy() { dead = true; clearTimeout(timer); } };
}

/** What came out lately: files and pages Kapka made, those of the open conversation first. Follows the events while it is shown. @returns {{el:HTMLElement, destroy:()=>void}} */
export function resultsView({ ctx }) {
  const { api, bus, state } = ctx;
  const tz = state.get('profile')?.timezone;
  const el = h('div', null, spinner());
  let dead = false;
  let timer = null;
  const settled = (work) => work.then((x) => x.items, (e) => { if (e?.status === 401) throw e; return null; });
  async function fill() {
    const here = state.get('conversation_id');
    const [pages, made, ofTalk] = await Promise.all([
      settled(api.pages.list({ limit: 8 })), settled(api.files.list({ origin: 'agent', limit: 8 })), here ? settled(api.files.list({ conversation_id: here, limit: 8 })) : null,
    ]);
    if (dead) return;
    const shown = new Set((ofTalk || []).map((f) => f.id));
    const block = (title, items, empty, draw) => [h('p', { class: 'sec' }, title), !items ? h('p', { class: 'txt' }, T.common.now.failed) : items.length ? h('div', { class: 'grp' }, items.map(draw)) : h('p', { class: 'txt' }, empty)];
    const file = (f) => fileRow({ file: f, api, tz, onMark: () => annotate({ ctx, file: f }) });
    el.replaceChildren(...[
      ...(ofTalk?.length ? block(W.ofTalk, ofTalk, '', file) : []),
      ...block(W.latestPages, pages, W.noPages, (p) => h('a', { class: 'row', href: `#/pages/${encodeURIComponent(p.id)}` }, h('span', { class: 'ic' }, icon('file')), h('span', null, h('b', null, p.title || W.untitledPage), h('small', null, dateTime(p.updated_at || p.created_at, { tz }))), icon('go'))),
      ...block(W.latestFiles, made?.filter((f) => !shown.has(f.id)) ?? null, W.noFiles, file),
      h('div', { class: 'btns' }, button({ label: W.allPages, href: '#/pages' }), button({ label: W.allFiles, href: '#/pages?kind=files' })),
    ]);
  }
  const soon = () => { clearTimeout(timer); timer = setTimeout(() => { fill().catch(() => {}); }, 400); };
  const off = ['page.updated', 'message.done', 'task.updated', 'reset'].map((type) => bus.on(type, soon));
  off.push(state.subscribe('conversation_id', soon));
  void fill().catch(() => {});
  return { el, destroy() { dead = true; clearTimeout(timer); off.forEach((fn) => fn()); } };
}
