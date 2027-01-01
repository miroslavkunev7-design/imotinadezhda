// The owner's pages: the list, one page with its versions, comments and links, and the page that keeps itself fresh. Screen 15 of UI.md.
// The editor itself is in ../shared.js, because the public page uses the same one.
import { T as C } from '../texts/common.js';
import { T } from '../texts/work.js';
import { badge, button, chip, dialog, emptyState, field, h, list, select, sheet, spinner, tabs, toggle } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { renderMarkdown } from '../ui/markdown.js';
import { dateTime, relative } from '../ui/time.js';
import { approvalCard, textChanges } from '../ui/approval-card.js';
import { asks, mentionMenu } from '../ui/mention.js';
import { filesView, talkHref } from '../ui/files.js';
import { chatPane } from './chat.js';
import { commentList, draftStore, keptField, ownFiles, pageEditor } from '../shared.js';

const W = T.work.pages;
const A = C.common.actions;
const KINDS = ['page', 'meeting_notes', 'brief', 'report', 'slides'];
const ICONS = { page: 'file', meeting_notes: 'mic', brief: 'list', report: 'check', slides: 'grid' };
const own = (table, key) => (typeof key === 'string' && Object.hasOwn(table, key) ? table[key] : undefined);
const drafts = draftStore(() => globalThis.localStorage);

let current = null;

/** The name at the beginning of a remembered line about a person: up to three words with a capital letter. */
const personOf = (text) => /^(\p{Lu}[\p{L}'’-]+(?:\s+\p{Lu}[\p{L}'’-]+){0,2})/u.exec(String(text ?? '').trim())?.[1] ?? null;
const inLink = (title) => String(title).replace(/[[\]()\\*_~`]/g, ' ').replace(/\s+/g, ' ').trim();

/** What "@" offers. A list that does not come is left out; the others still work. */
async function mentions({ api, names, pageId }) {
  const items = (promise) => promise.then((answer) => answer?.items ?? [], () => []);
  const [people, pages, chats] = await Promise.all([items(api.memories.list({ kind: 'person', limit: 100 })), items(api.pages.list({ limit: 100 })), items(api.conversations.list({ limit: 100 }))]);
  const M = W.mention;
  return [
    { title: M.agent, icon: 'drop', items: names.slice(0, 1).map((name) => ({ label: name, insert: `@${name} ` })) },
    { title: M.people, icon: 'people', items: [...new Set(people.map((m) => personOf(m.text)).filter(Boolean))].map((name) => ({ label: name, insert: `@${name} ` })) },
    { title: M.pages, icon: 'file', items: pages.filter((p) => p.id !== pageId && inLink(p.title)).map((p) => ({ label: p.title, insert: `[${inLink(p.title)}](#/pages/${encodeURIComponent(p.id)}) ` })) },
    { title: M.chats, icon: 'chat', items: chats.filter((c) => c.kind !== 'main' && inLink(c.title ?? '')).map((c) => ({ label: c.title, insert: `[${inLink(c.title)}](${talkHref(c)}) ` })) },
  ];
}

/**
 * Access, a new link shown once, and the links that work now. meetings.js opens it too.
 * @param {{ctx:object, page:{id:string}, shares:object[], onChange?:(shares:object[])=>void}} o
 */
export function shareSheet({ ctx, page, shares, onChange }) {
  const { api, state } = ctx;
  const tz = state.get('profile')?.timezone;
  let links = [...(shares || [])];
  const live = () => links.filter((s) => !s.revoked_at && !(s.expires_at && s.expires_at <= new Date().toISOString()));
  const access = select({ label: W.access, value: 'view', options: Object.entries(W.accesses).map(([value, label]) => ({ value, label })) });
  const who = field({ label: W.shareLabel, maxlength: 200 });
  const until = field({ label: W.expires, type: 'date' });
  const fresh = h('div');
  const rows = h('div');
  const change = (next) => { links = next; onChange?.(links); draw(); };
  function draw() {
    rows.replaceChildren(list({
      items: live(), empty: h('p', { class: 'txt' }, W.noLinks),
      render: (s) => h('div', { class: 'row s' }, icon('link'), h('span', null, h('b', null, own(W.accesses, s.access) || ''), h('small', { style: { whiteSpace: 'normal', overflowWrap: 'anywhere' } }, [s.label, s.last_opened_at ? W.opened(relative(s.last_opened_at, { tz })) : W.notOpened, s.expires_at && W.until(dateTime(s.expires_at, { tz }))].filter(Boolean).join(' · '))),
        button({ label: W.revoke, kind: 'danger', onClick: async () => {
          if (!(await ctx.confirm({ title: W.revokeTitle, text: W.revokeText, ok: W.revoke, danger: true }))) return;
          await api.pages.revokeShare(s.id);
          change(links.filter((x) => x.id !== s.id));
          fresh.replaceChildren();
          ctx.toast(W.revoked);
        } })),
    }));
  }
  draw();
  return sheet({ title: W.share, text: W.shareText, content: [access, who, until, h('div', { class: 'btns', style: { marginTop: '0' } }, button({ label: W.makeLink, icon: 'link', kind: 'primary', onClick: async () => {
    const [y, m, d] = until.input.value.split('-').map(Number);
    const end = until.input.value ? new Date(y, m - 1, d, 23, 59, 59) : null;
    until.setError(end && !(end.getTime() > Date.now()) ? W.expiresPast : '');
    if (end && !(end.getTime() > Date.now())) return;
    const { share, url } = await api.pages.share(page.id, { access: access.input.value, ...(who.input.value.trim() ? { label: who.input.value.trim() } : {}), ...(end ? { expires_at: end.toISOString() } : {}) });
    const address = new URL(url, location.origin && location.origin !== 'null' ? location.origin : undefined).href;
    change([share, ...links]);
    const shown = h('input', { class: 'fld', readOnly: true, value: address, 'aria-label': W.link, onFocus: (e) => e.target.select() });
    fresh.replaceChildren(h('div', { class: 'card need', role: 'status', style: { marginTop: '12px' } }, h('p', { class: 'txt', style: { marginTop: '0' } }, W.linkOnce), shown, h('div', { class: 'btns' }, button({ label: A.copy, icon: 'copy', kind: 'primary', onClick: async () => { await navigator.clipboard.writeText(address); ctx.toast(A.copied); } }))));
  } })), fresh, h('h3', { class: 'sec' }, W.links), rows] });
}

/** A page made of text that was not saved anywhere else. */
async function rescue(ctx, id, draft) {
  // it began as the text of a page that may have held words of others, and that cannot be looked up any more
  const { page } = await ctx.api.pages.create({ title: String(draft.title || '').trim() || W.untitled, content_md: draft.content_md, untrusted: true });
  drafts.drop(id);
  ctx.navigate(`#/pages/${encodeURIComponent(page.id)}`);
}
const rescueCard = (ctx, id, draft) => h('div', { class: 'card need' }, h('b', null, W.goneDraft), h('div', { class: 'quote0', style: { maxHeight: '30vh', overflowY: 'auto' } }, draft.content_md),
  h('div', { class: 'btns' }, button({ label: W.rescue, icon: 'plus', kind: 'primary', onClick: () => rescue(ctx, id, draft) }), button({ label: W.stashCopy, icon: 'copy', onClick: async () => { await navigator.clipboard.writeText(draft.content_md); ctx.toast(A.copied); } })));

export async function mount(el, params, ctx) {
  const here = { off: [], destroy: [], windows: [] };
  current = here;
  const { api, bus, state } = ctx;
  const tz = state.get('profile')?.timezone;
  const agentName = state.get('agent')?.name || C.common.app;
  const alive = () => current === here;
  if (params.id) await onePage(params.id);
  else await listOfPages();

  // ---- the list ----
  async function listOfPages() {
    let kind = own(W.kinds, params.query?.kind) ? params.query.kind : ['trash', 'files'].includes(params.query?.kind) ? params.query.kind : 'all';
    let shelf = null; // the list of files, while it is shown
    let task = params.query?.task_id || '';
    let rows = [];
    let cursor = null;
    let turn = 0;
    const body = h('div', null, spinner());
    const more = button({ label: W.more, onClick: () => load(true) });
    const tasks = select({ label: W.task, value: '', options: [{ value: '', label: W.anyTask }], onChange: (value) => { task = value; return load(); } });
    tasks.hidden = true;
    const create = () => {
      const name = keptField('page:new', { label: W.name, maxlength: 300 });
      const go = async () => {
        const title = name.input.value.trim();
        name.setError(title ? '' : W.nameNeeded);
        if (!title) return;
        const { page } = await api.pages.create({ title, content_md: '', ...(['brief', 'report', 'slides'].includes(kind) && { kind }) });
        name.sent();
        win.close();
        ctx.navigate(`#/pages/${encodeURIComponent(page.id)}`);
      };
      name.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); void go(); } });
      const win = dialog({ title: W.create, content: name, actions: [{ label: A.cancel }, { label: W.create, kind: 'primary', keep: true, onClick: go }] });
      here.windows.push(win);
    };
    const add = () => button({ label: W.create, icon: 'plus', kind: 'primary', onClick: create });
    el.append(h('div', null, h('div', { class: 'kt' }, h('span', null, h('h1', { class: 'ttl' }, W.title)), add()),
      tabs({ label: W.kindLabel, active: kind, items: [{ id: 'all', label: W.all }, ...KINDS.map((id) => ({ id, label: W.kinds[id] })), { id: 'files', label: W.files }, { id: 'trash', label: W.trash }], onChange: (id) => { kind = id; return load(); } }), tasks, body, h('div', { class: 'btns' }, more)));
    more.hidden = true;

    function draw() {
      more.hidden = !cursor;
      if (!rows.length) {
        body.replaceChildren(kind === 'all' && !task ? emptyState({ icon: 'file', title: W.empty, text: W.emptyText, actions: [add()] }) : h('p', { class: 'txt' }, kind === 'trash' ? W.trashEmpty : W.nothing));
        return;
      }
      body.replaceChildren(h('div', { class: 'grp' }, rows.map((p) => {
        const words = [h('span', { class: 'ic' }, icon(own(ICONS, p.kind) || 'file')), h('span', null, h('b', { style: { overflowWrap: 'anywhere', whiteSpace: 'normal' } }, p.title || W.untitled), h('small', null, [own(W.kinds, p.kind), relative(p.updated_at, { tz })].filter(Boolean).join(' · ')))];
        return h('a', { class: 'row', href: `#/pages/${encodeURIComponent(p.id)}` }, words, drafts.get(p.id) ? badge({ text: W.unsavedMark, kind: 'need' }) : null, icon('go'));
      })));
    }
    async function load(next = false) {
      const mine = (turn += 1);
      if (kind === 'files') {
        // files have a list of their own, with a search and with the deletion that asks about the conversations
        if (!shelf) {
          shelf = filesView({ ctx });
          body.replaceChildren(shelf.el);
          more.hidden = true;
          tasks.hidden = true;
          el.querySelector('[role=tab][aria-selected=true]')?.scrollIntoView?.({ block: 'nearest', inline: 'center' }); // on a phone it is outside the row
        }
        return shelf.load();
      }
      shelf?.destroy();
      shelf = null;
      tasks.hidden = tasks.input.querySelectorAll('option').length < 2;
      const answer = await api.pages.list({ ...(kind === 'trash' ? { trashed: true } : kind !== 'all' ? { kind } : {}), ...(task ? { task_id: task } : {}), limit: 50, ...(next && cursor ? { cursor } : {}) });
      if (!alive() || mine !== turn) return;
      rows = next ? [...rows, ...answer.items] : answer.items;
      cursor = answer.next_cursor || null;
      draw();
    }
    let soon = null;
    here.off.push(bus.on('page.updated', () => { clearTimeout(soon); soon = setTimeout(() => { void load().catch(() => {}); }, 400); }), bus.on('reset', () => { void load().catch(() => {}); }));
    here.destroy.push(() => { clearTimeout(soon); shelf?.destroy(); });
    onReconnect(load);
    api.tasks.list({ limit: 100 }).then(({ items }) => {
      if (!alive() || !items.length) return;
      tasks.input.append(...items.map((t) => h('option', { value: t.id }, t.title)));
      tasks.input.value = task;
      tasks.hidden = kind === 'files';
    }, () => {});
    await load();
  }

  function onReconnect(fn) {
    let lost = false;
    here.off.push(state.subscribe('connection', (now) => { if (now !== 'online') lost = true; else if (lost) { lost = false; void Promise.resolve(fn()).catch(() => {}); } }));
  }

  // ---- one page ----
  async function onePage(id) {
    el.append(spinner());
    let data;
    try {
      data = await api.pages.get(id);
    } catch (e) {
      const draft = drafts.get(id);
      if (e?.status !== 404 && !draft) throw e;
      if (!alive()) return;
      const gone = e?.status === 404;
      el.replaceChildren(h('div', null, emptyState({ icon: 'file', title: gone ? W.gone : T.work.shared.failed, text: gone ? W.goneText : e?.user_message || C.common.errors.internal, role: 'alert', actions: [button({ label: W.toList, href: '#/pages' })] }), draft ? rescueCard(ctx, id, draft) : null));
      onReconnect(() => { if (!gone) { el.replaceChildren(); return onePage(id); } return undefined; });
      return;
    }
    if (!alive()) return;
    let { page } = data;
    let comments = data.comments || [];
    let shares = data.shares || [];
    let schedule = data.schedule || null;
    const files = ownFiles((fid) => api.files.blob(fid));
    here.destroy.push(files.free);
    const back = h('a', { class: 'b q0', href: '#/pages' }, icon('back'), W.toList);

    if (page.trashed_at) {
      const draft = drafts.get(id);
      el.replaceChildren(h('div', null, h('p', null, back), h('h1', { class: 'ttl' }, page.title || W.untitled), h('div', { class: 'ban', style: { marginBottom: '12px', flexWrap: 'wrap' } }, icon('bin'), h('span', null, W.inTrash),
        button({ label: W.restore, kind: 'primary', onClick: async () => { await api.pages.restore(id); ctx.toast(W.restored); if (alive()) { el.replaceChildren(); await onePage(id); } } })),
      draft && draft.content_md !== draft.base_md ? rescueCard(ctx, id, draft) : null, h('div', { class: 'res', onClick: files.onClick }, page.content_md?.trim() ? renderMarkdown(page.content_md, { fileUrl: files.url }) : h('p', { class: 'txt' }, W.blank))));
      return;
    }

    const versionButton = button({ label: W.version(page.version), icon: 'clock', kind: 'quiet', onClick: () => history() });
    const fresh = h('div');
    const rail = h('div');
    // under the text, so that it does not move the words while they are being chosen
    const pickBar = h('div', { class: 'ban', style: { position: 'sticky', bottom: '8px', zIndex: '3', flexWrap: 'wrap', background: '#530e1f' }, onPointerdown: (e) => e.preventDefault() });
    pickBar.hidden = true;
    let picked = null; // chosen in the text right now
    let anchor = null; // what the comment is about
    const names = [...new Set([agentName, C.common.app, state.get('agent')?.handle].filter(Boolean).map(String))];
    const sections = () => mentions({ api, names, pageId: id });
    const waiting = new Map(); // the lines "@name …" that were sent a moment ago
    const editor = pageEditor({
      page, drafts, files, tz, confirm: ctx.confirm,
      save: async (patch) => (await api.pages.update(id, patch)).page,
      latest: async () => (await api.pages.get(id)).page,
      onVersion: (p) => { page = { ...page, ...p }; drawOutside(); versionButton.querySelector('span').textContent = W.version(page.version); },
      onSelect: (a) => { picked = a; pickBar.hidden = !a; },
      mention: { names, sections, onAsk: (a, text) => { void askHere(a, text).catch((e) => ctx.toast(e?.user_message || C.common.errors.internal, 'error')); } },
      onSlide: (a) => { picked = a; about(false); },
    });
    here.destroy.push(editor.destroy);

    // -- words that are not the owner's --
    const outside = h('div');
    function drawOutside() {
      outside.replaceChildren(...(page.untrusted ? [h('div', { class: 'ban', role: 'status', style: { flexWrap: 'wrap', marginBottom: '12px' } }, icon('warn'), h('span', { style: { flex: '1 1 220px' } }, h('b', null, W.outside.title), h('small', { style: { display: 'block', whiteSpace: 'normal' } }, W.outside.text(agentName))),
        button({ label: W.outside.read, onClick: readOutside }))] : []));
    }
    /** The text is shown as it is stored, so an address behind a word is seen too. The yes is for this version only. */
    async function readOutside() {
      if (!(await saved())) return;
      const { page: seen } = await api.pages.get(id);
      if (!alive()) return;
      if (seen.version > page.version) await editor.remote(seen.version);
      const win = dialog({
        title: W.outside.dialog, text: W.outside.dialogText(agentName, seen.version), wide: true,
        content: h('div', { class: 'quote0', tabindex: '0', role: 'region', 'aria-label': W.content, style: { maxHeight: '46vh', overflowY: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, `${seen.title}\n\n${seen.content_md}`),
        actions: [{ label: A.cancel }, { label: W.outside.accept, kind: 'primary', keep: true, onClick: async () => {
          try {
            const { page: mine } = await api.pages.takeAsOwn(id, seen.version);
            if (mine.version === page.version) page = { ...page, untrusted: mine.untrusted };
            ctx.toast(W.outside.accepted);
          } catch (e) {
            if (e?.code !== 'conflict') throw e;
            ctx.toast(W.outside.changed, 'error');
          }
          win.close();
          if (alive()) drawOutside();
        } }],
      });
      here.windows.push(win);
    }
    drawOutside();

    // -- comments --
    const words = keptField(`new:${id}`, { label: W.commentText, multiline: true, rows: 3, maxlength: 5000 });
    const toAgent = toggle({ label: W.toAgent(agentName), hint: W.toAgentHint, onChange: () => relabel() });
    const place = h('div', { class: 'chips' });
    const relabel = () => { words.querySelector('label').textContent = toAgent.checked ? W.askText(agentName) : W.commentText; };
    const setAnchor = (a) => { anchor = a; place.replaceChildren(...(a ? [chip({ label: a.quote.slice(0, 120), icon: 'link', onRemove: () => setAnchor(null) })] : [])); };
    const about = (ask) => {
      setAnchor(picked);
      toAgent.set(ask);
      relabel();
      pickBar.hidden = true;
      words.scrollIntoView?.({ block: 'center' });
      words.input.focus();
    };
    pickBar.append(icon('pen'), h('span', null, W.selected), button({ label: W.askChange, kind: 'primary', onClick: () => about(true) }), button({ label: W.comment, onClick: () => about(false) }));
    const put = (c) => {
      const at = comments.findIndex((x) => x.id === c.id);
      comments = at < 0 ? [...comments, c] : comments.map((x, n) => (n === at ? { ...x, ...c } : x));
      drawComments();
    };
    /** The comment points at a place in the saved text, so what is typed is saved first. */
    const send = async (body) => {
      if (editor.dirty) {
        ctx.toast(W.saveFirst);
        if (!(await editor.flush())) return null;
      }
      const answer = await api.pages.comment(id, body);
      put(answer.comment);
      return answer;
    };
    const drawComments = () => rail.replaceChildren(commentList({
      comments, tz, agentName, onPlace: (a) => { if (!editor.reveal(a)) ctx.toast(W.anchorGone, 'error'); },
      onReply: async (root, text) => { if (!(await send({ text, parent_id: root.id, ...(root.to_agent ? { to_agent: true } : {}) }))) throw Object.assign(new Error('not saved'), { user_message: W.state.dirty }); },
      onResolve: async (c) => put((await api.pages.resolveComment(c.id)).comment),
    }));
    drawComments();
    words.input.after(mentionMenu({ input: words.input, label: W.mention.label, sections }).el);
    /** "@name …" in the text itself: the line is the request, and the answer is proposed in its place. */
    const askHere = async (a, text) => {
      if (Date.now() - (waiting.get(a.quote) ?? 0) < 30_000) return void ctx.toast(W.askedAlready);
      waiting.set(a.quote, Date.now());
      try {
        if (!(await send({ text, anchor: a, to_agent: true }))) waiting.delete(a.quote);
        else ctx.toast(W.sent(agentName));
      } catch (e) {
        waiting.delete(a.quote);
        throw e;
      }
      return undefined;
    };

    // -- what is proposed for this page and waits for a yes or a no --
    const offers = h('div');
    const cards = new Map();
    const offer = (a) => {
      if (a?.tool !== 'page_update' || a.input?.page_id !== id) return;
      if (cards.has(a.id)) return void cards.get(a.id).update(a);
      if (a.status !== 'pending') return;
      const card = approvalCard({ approval: a, api, tz, paused: state.get('agent')?.status === 'paused', onChange: () => gone(a.id) });
      cards.set(a.id, card);
      drawOffers();
    };
    const gone = (approvalId) => { waiting.clear(); if (cards.delete(approvalId)) drawOffers(); };
    const drawOffers = () => offers.replaceChildren(...(cards.size ? [h('h2', { class: 'sec' }, W.proposals), ...cards.values()] : []));
    const loadOffers = async () => {
      const { items } = await api.approvals.list({ status: 'pending', limit: 100 });
      if (!alive()) return;
      for (const key of [...cards.keys()]) if (!items.some((a) => a.id === key)) cards.delete(key);
      drawOffers();
      items.forEach(offer);
    };
    void loadOffers().catch(() => {}); // the approvals screen has them too
    const submit = async () => {
      const text = words.input.value.trim();
      words.setError(text ? '' : C.common.form.required);
      if (!text) return;
      const ask = toAgent.checked || asks(text, names) !== null;
      let answer;
      try {
        answer = await send({ text, ...(anchor ? { anchor } : {}), ...(ask ? { to_agent: true } : {}) });
      } catch (e) {
        words.setError(e?.user_message || C.common.errors.internal); // the words stay
        return;
      }
      if (!answer) return;
      words.sent();
      setAnchor(null);
      toAgent.set(false);
      relabel();
      ctx.toast(ask ? W.sent(agentName) : W.added);
    };

    // -- a page that keeps itself fresh --
    function drawSchedule() {
      const on = schedule && ['active', 'paused'].includes(schedule.status);
      fresh.replaceChildren(on ? h('p', { class: 'txt' }, schedule.status === 'paused' ? W.refreshPaused : W.refreshOn(schedule.next_run_local || (schedule.next_run_at ? dateTime(schedule.next_run_at, { tz }) : '')), ' ', h('a', { href: '#/schedule' }, W.refreshOpen)) : '');
    }
    drawSchedule();
    function refreshSheet() {
      const old = schedule && schedule.status !== 'ended' ? schedule : null;
      const phrase = keptField(`refresh:${id}`, { label: W.phrase, placeholder: W.phraseExample, maxlength: 300, hint: old ? W.phraseKeep : undefined });
      const what = keptField(`refresh-what:${id}`, { label: W.instructions, multiline: true, rows: 4, maxlength: 4000, value: old?.instructions || '' });
      const keep = keptField(`refresh-keep:${id}`, { label: W.keep, multiline: true, rows: 2, maxlength: 4000, value: old?.keep || '' });
      const win = sheet({ title: W.refresh, content: [phrase, what, keep], locked: true, actions: [{ label: A.cancel }, { label: A.save, kind: 'primary', keep: true, onClick: async () => {
        const when = phrase.input.value.trim();
        const instructions = what.input.value.trim();
        const reuse = !when && old?.trigger;
        phrase.setError(when || reuse ? '' : W.phraseNeeded);
        what.setError(instructions ? '' : W.instructionsNeeded);
        if (!(when || reuse) || !instructions) return;
        let answer;
        try {
          answer = reuse ? await api.schedules.update(old.id, { instructions, keep: keep.input.value.trim() }) : await api.pages.autoRefresh(id, { phrase: when, ...(tz ? { timezone: tz } : {}), instructions, keep: keep.input.value.trim() });
        } catch (e) {
          if (e?.details?.could_not_parse === undefined) throw e;
          phrase.setError(e.user_message); // never guessed: the words of the refusal come with an example
          phrase.input.focus();
          return;
        }
        schedule = answer.schedule;
        for (const f of [phrase, what, keep]) f.sent();
        win.close();
        if (alive()) drawSchedule();
        ctx.toast(W.refreshSaved);
      } }] });
      here.windows.push(win);
    }

    // -- versions --
    async function history() {
      const shown = h('div', null, h('p', { class: 'txt' }, W.choose));
      const rows = h('div', null, spinner());
      const win = sheet({ title: W.history, text: W.historyText, wide: true, content: h('div', { class: 'cols' }, shown, rows) });
      here.windows.push(win);
      let turn = 0;
      let sorted = [];
      try {
        const { items } = await api.pages.versions(id);
        sorted = [...items].sort((a, b) => b.version - a.version);
        rows.replaceChildren(h('div', { class: 'grp' }, sorted.map((v) => h('button', { class: 'row s', type: 'button', onClick: (e) => open(v, e.currentTarget) }, h('span', null, h('b', null, W.version(v.version)), h('small', null, W.updated((v.by === 'agent' ? agentName : own(W.who, v.by)) || '', dateTime(v.created_at, { tz })))), v.version === page.version ? badge({ text: W.current, kind: 'done' }) : null))));
      } catch (e) {
        win.close();
        throw e;
      }
      async function open(v, row) {
        const mine = (turn += 1);
        for (const r of rows.querySelectorAll('[aria-pressed]')) r.removeAttribute('aria-pressed');
        row?.setAttribute('aria-pressed', 'true');
        shown.replaceChildren(spinner());
        const { version } = await api.pages.version(id, v.version);
        if (mine !== turn) return;
        const text = h('div', { class: 'quote0', style: { whiteSpace: 'normal' }, onClick: files.onClick }, version.content_md?.trim() ? renderMarkdown(version.content_md, { fileUrl: files.url }) : W.blank);
        const place = h('div', null, text);
        let asked = 0;
        const others = sorted.filter((x) => x.version !== v.version);
        /** Reads the other version and shows the changed lines, always from the older to the newer. It saves nothing. */
        const compare = async (value) => {
          const now = (asked += 1);
          if (!value) return place.replaceChildren(text);
          place.replaceChildren(spinner());
          let other;
          try {
            ({ version: other } = await api.pages.version(id, Number(value)));
          } catch (e) {
            if (now === asked) { pick.input.value = ''; place.replaceChildren(text); }
            throw e;
          }
          if (mine !== turn || now !== asked) return undefined;
          const [from, to] = other.version < version.version ? [other, version] : [version, other];
          const names = [W.version(from.version), W.version(to.version)]; // both are saved versions: neither is „now“
          return place.replaceChildren(h('p', { class: 'txt' }, W.compared(from.version, to.version)), from.title === to.title ? '' : textChanges(from.title, to.title, names), textChanges(from.content_md ?? '', to.content_md ?? '', names));
        };
        const pick = others.length ? select({ label: W.compare, value: '', options: [{ value: '', label: W.noCompare }, ...others.map((x) => ({ value: String(x.version), label: W.version(x.version) }))],
          onChange: (value) => compare(value).catch((e) => ctx.toast(e?.user_message || C.common.errors.internal, 'error')) }) : null;
        shown.replaceChildren(h('div', { class: 'kt', style: { flexWrap: 'wrap', marginBottom: '8px' } }, h('span', null, h('b', null, version.title || W.untitled), h('small', null, W.version(v.version))),
          v.version === page.version ? '' : button({ label: W.restoreVersion, icon: 're', kind: 'primary', onClick: async () => {
            if (editor.dirty && !(await editor.flush())) { win.close(); return; } // unsaved text becomes a version of its own first
            const { page: saved } = await api.pages.update(id, { title: version.title, content_md: version.content_md, base_version: editor.base.version });
            win.close();
            await editor.remote(saved.version);
            ctx.toast(W.restoredVersion(v.version));
          } })), pick ?? '', place);
      }
    }

    /** The talk stands beside the page; what is typed in the page is saved first, so Kapka reads the newest text. */
    let closeTalk = null;
    const saved = async () => {
      if (!editor.dirty || (await editor.flush())) return true;
      ctx.toast(W.saveFirst, 'error');
      return false;
    };
    const talk = async () => {
      if (closeTalk) return closeTalk();
      if (!(await saved())) return undefined;
      const { conversation } = await api.pages.conversation(id);
      if (!alive() || closeTalk) return undefined;
      const pane = chatPane({ ctx, conversationId: conversation.id, compact: true, beforeSend: saved });
      pane.el.style.height = '100%';
      pane.ready.catch((e) => { if (e?.status !== 401) ctx.toast(e?.user_message || C.common.errors.internal, 'error'); });
      closeTalk = ctx.openPanel({ title: W.talkTitle(page.title || W.untitled), content: pane.el, onClose: () => { closeTalk = null; pane.destroy(); } });
      return undefined;
    };
    here.destroy.push(() => closeTalk?.());

    const trash = async () => {
      if (editor.dirty && !(await editor.flush())) return;
      if (!(await ctx.confirm({ title: W.trashTitle, text: W.trashText, ok: W.toTrash, danger: true }))) return;
      await api.pages.trash(id);
      ctx.toast(W.trashed);
      ctx.navigate('#/pages');
    };
    el.replaceChildren(h('div', null,
      h('div', { class: 'kt', style: { flexWrap: 'wrap' } }, back, h('span'), badge({ text: own(W.kinds, page.kind) || W.kinds.page }), versionButton),
      h('div', { class: 'btns', style: { margin: '4px 0 12px' } },
        button({ label: W.share, icon: 'share', onClick: async () => { if (editor.dirty && !(await editor.flush())) return; here.windows.push(shareSheet({ ctx, page, shares, onChange: (next) => { shares = next; } })); } }),
        button({ label: W.talk, icon: 'chat', onClick: talk }), button({ label: W.refresh, icon: 're', onClick: refreshSheet }), button({ label: W.toTrash, icon: 'bin', kind: 'quiet', onClick: trash })),
      outside, fresh, offers, h('div', { class: 'cols' }, h('div', null, editor.el, pickBar),
        h('div', null, h('h2', { class: 'sec' }, W.comments), rail, h('div', { class: 'card' }, h('p', { class: 'txt', style: { margin: '0 0 8px' } }, W.selectHint), place, words, toAgent, h('div', { class: 'btns' }, button({ label: W.send, icon: 'send', kind: 'primary', onClick: submit })))))));

    const reload = async () => {
      const next = await api.pages.get(id);
      if (!alive()) return;
      comments = next.comments || [];
      shares = next.shares || [];
      schedule = next.schedule || null;
      drawComments();
      drawSchedule();
      await editor.remote(next.page.version);
      editor.online();
      await loadOffers();
    };
    here.off.push(
      bus.on('page.updated', (e) => {
        if (e.page_id !== id) return;
        void editor.remote(e.version).catch(() => {});
        // the same version again: the mark may have been taken away in another window
        if (e.version === page.version && page.untrusted) void api.pages.get(id).then(({ page: now }) => { if (alive() && now.version === page.version) { page = { ...page, untrusted: now.untrusted }; drawOutside(); } }).catch(() => {});
      }),
      bus.on('approval.created', (e) => offer(e.approval)), bus.on('approval.decided', (e) => gone(e.approval_id)),
      bus.on('page.comment', (e) => { if (e.comment?.page_id === id) put(e.comment); }),
      bus.on('schedule.updated', (e) => { if (e.schedule && e.schedule.id === schedule?.id) { schedule = { ...e.schedule, next_run_local: undefined }; drawSchedule(); } }),
      bus.on('reset', () => { void reload().catch(() => {}); }));
    onReconnect(reload);
  }
}

export function unmount() {
  const old = current;
  current = null;
  old?.off.forEach((fn) => fn());
  old?.windows.forEach((w) => w.close());
  old?.destroy.forEach((fn) => fn());
}
