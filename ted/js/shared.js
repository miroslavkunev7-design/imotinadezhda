// The public page behind a share link, and what it has in common with the owner's own screen of pages:
// the editor that never loses text, the merge of two versions, the comments. shared.html starts it by itself; views/pages.js imports the parts.
import { T as C } from './texts/common.js';
import { T } from './texts/work.js';
import { createApi } from './api.js';
import { badge, button, chip, confirmDialog, dialog, emptyState, field, h, spinner, tabs, toast } from './ui/components.js';
import { icon } from './ui/icons.js';
import { renderMarkdown } from './ui/markdown.js';
import { sameLines } from './ui/diff.js';
import { mentionMenu, requestAt } from './ui/mention.js';
import { dateTime, relative } from './ui/time.js';

const P = T.work.pages;
const S = T.work.shared;
const A = C.common.actions;
const MAX_TEXT = 200_000;
const MAX_TITLE = 300;
const errorText = (e) => e?.user_message || C.common.errors.internal;
const own = (table, key) => (typeof key === 'string' && Object.hasOwn(table, key) ? table[key] : undefined);
/** The save may still have arrived, or may work a moment later. */
const isLost = (e) => ['offline', 'timeout', 'bad_response'].includes(e?.code) || e?.status >= 500;

// ---- two versions of one text ----

/**
 * Joins two changed texts over the one both came from, line by line. Where both changed the same place, both stay, between marks.
 * @param {string|null} base null when the old text is not known @param {string} mine @param {string} theirs
 * @returns {{text:string, conflicts:number}}
 */
export function mergeText(base, mine, theirs, marks = P.conflict) {
  if (mine === theirs) return { text: mine, conflicts: 0 };
  const [o, a, b] = [base ?? '', mine, theirs].map((s) => s.split('\n'));
  const inMine = sameLines(o, a);
  const inTheirs = sameLines(o, b);
  const out = [];
  let conflicts = 0;
  let [i, x, y] = [0, 0, 0];
  const part = (toO, toA, toB) => {
    const [was, one, two] = [o.slice(i, toO), a.slice(x, toA), b.slice(y, toB)];
    const same = (p, q) => p.length === q.length && p.every((line, n) => line === q[n]);
    if (same(one, two) || same(two, was)) out.push(...one);
    else if (same(one, was)) out.push(...two);
    else {
      conflicts += 1;
      out.push(marks.markTheirs, ...two, marks.markMine, ...one, marks.markEnd);
    }
  };
  for (let k = 0; k < o.length; k += 1) {
    if (!inMine.has(k) || !inTheirs.has(k)) continue;
    part(k, inMine.get(k), inTheirs.get(k));
    out.push(o[k]);
    [i, x, y] = [k + 1, inMine.get(k) + 1, inTheirs.get(k) + 1];
  }
  part(o.length, a.length, b.length);
  return { text: out.join('\n'), conflicts };
}

// ---- unsaved text ----

/**
 * Unsaved text by page: in memory, and in the browser when it allows it, so closing the tab does not lose it.
 * @param {() => Storage} where @returns {{get:(id:string)=>object|null, set:(id:string, draft:object)=>boolean, drop:(id:string)=>void}} set tells whether it will survive the tab
 */
export function draftStore(where) {
  const memory = new Map();
  const key = (id) => `kapka.draft.${id}`;
  return {
    get(id) {
      if (memory.has(id)) return memory.get(id);
      try {
        const kept = JSON.parse(where().getItem(key(id)));
        return kept && typeof kept.content_md === 'string' && Number.isInteger(kept.base) ? kept : null;
      } catch {
        return null;
      }
    },
    set(id, draft) {
      memory.set(id, draft);
      try {
        where().setItem(key(id), JSON.stringify(draft));
        return true;
      } catch {
        return false; // full or forbidden: it lives until the tab is closed, and the browser asks before that
      }
    },
    drop(id) {
      memory.delete(id);
      try {
        where().removeItem(key(id));
      } catch {
        // nothing was kept there
      }
    },
  };
}

/** Pictures and files of a page: fetched with the right key, freed together. @param {(id:string)=>Promise<Blob>} getBlob */
export function ownFiles(getBlob) {
  const urls = new Map();
  return {
    url(id) {
      if (!urls.has(id)) urls.set(id, getBlob(id).then((b) => URL.createObjectURL(b)).catch((e) => { urls.delete(id); throw e; }));
      return urls.get(id);
    },
    /** A link to one of our files needs the key, so it is fetched and saved, never opened here. */
    async onClick(event) {
      const a = event.target?.closest?.('a[href]');
      const id = /\/v1\/files\/([\w-]+)$/.exec(a?.getAttribute('href') || '')?.[1];
      if (!id) return;
      event.preventDefault();
      const url = URL.createObjectURL(await getBlob(id));
      const save = h('a', { href: url, download: a.textContent.trim().slice(0, 100) || id });
      document.body.append(save);
      save.click();
      save.remove();
      setTimeout(() => URL.revokeObjectURL(url), 20_000).unref?.();
    },
    free() {
      for (const p of urls.values()) p.then((url) => URL.revokeObjectURL(url), () => {});
      urls.clear();
    },
  };
}

const SLIDE_NOTES = new RegExp(`^(?:${P.slideNotes}|Notes):[ \\t]*`, 'im');
/** The slides of a text, cut as the PowerPoint file cuts them: "# ", "## " and "---" begin one. @returns {Array<{text:string, notes:string, anchor:{quote:string, start:number, end:number}}>} */
export function slidesOf(content) {
  const parts = [];
  let from = 0;
  let at = 0;
  let fence = false;
  for (const line of content.split('\n')) {
    if (/^\s*(?:```|~~~)/.test(line)) fence = !fence;
    const rule = !fence && /^\s*-{3,}\s*$/.test(line);
    if (rule || (!fence && /^#{1,2} /.test(line))) {
      parts.push([from, at]);
      from = rule ? at + line.length : at;
    }
    at += line.length + 1;
  }
  parts.push([from, content.length]);
  return parts.flatMap(([a, b]) => {
    const whole = content.slice(a, b);
    const body = whole.trim();
    if (!body) return [];
    const start = a + whole.indexOf(body);
    const quote = body.length <= 2000 ? body : body.split('\n')[0].slice(0, 2000);
    const note = SLIDE_NOTES.exec(body);
    return [{ text: note ? body.slice(0, note.index) : body, notes: note ? body.slice(note.index + note[0].length).trim() : '', anchor: { quote, start, end: start + quote.length } }];
  });
}

/**
 * Reading and writing one page. Typed text is kept at every step: a failed save, a lost connection, a newer version, a closed screen.
 * @param {{page:object, drafts:ReturnType<typeof draftStore>, save:(patch:object)=>Promise<object>, latest:()=>Promise<object>, files:ReturnType<typeof ownFiles>,
 *   titled?:boolean, guest?:boolean, tz?:string, confirm:(o:object)=>Promise<boolean>, onVersion?:(page:object)=>void, onSelect?:(anchor:object|null)=>void,
 *   mention?:{names:string[], sections:()=>Promise<object[]>, onAsk:(anchor:{quote:string, start:number, end:number}, text:string)=>void}, onSlide?:(anchor:object)=>void}} o
 *   mention: the list after "@", and Enter on a line "@name do this"; onSlide: a comment for one slide
 *   save answers with the saved page and throws `conflict` when base_version is old; latest gives the page as it is now
 */
export function pageEditor({ page, drafts, save, latest, files, titled = true, guest = false, tz, confirm, onVersion, onSelect, mention, onSlide }) {
  const id = page.id;
  const places = !guest; // only the owner has other pages and chats to go to
  const pick = (p) => ({ version: p.version, title: p.title ?? '', content_md: p.content_md ?? '' });
  let base = pick(page); // the version the typed text comes from
  let newer = null; // a version that came while there was unsaved text
  let stash = null; // text the owner put aside in a conflict
  let saving = null;
  let again = false; // the last save was cut off: try when the connection is back
  let announced = 0; // a version heard of while saving
  let asking = null;
  let dead = false;
  let timer = null;
  let mode = 'read';
  let note = '';

  const title = h('input', { class: 'fld', 'aria-label': P.name, placeholder: P.untitled, maxlength: MAX_TITLE, value: base.title, style: { fontSize: '19px', fontWeight: '650' }, onInput: typed });
  const text = h('textarea', { class: 'fld', 'aria-label': P.content, spellcheck: 'true', maxlength: MAX_TEXT, value: base.content_md, style: { minHeight: 'min(56vh, 620px)', lineHeight: '1.55' }, onInput: typed });
  const view = h('div', { class: 'res', tabindex: '-1', onClick: (e) => files.onClick(e) });
  const status = h('span', { class: 'pill', role: 'status' });
  const message = h('p', { class: 'txt', role: 'status', hidden: true });
  const bars = h('div', { class: 'bans', style: { padding: '0' } });
  const bar = tabs({ label: P.modeLabel, active: mode, items: Object.entries(P.modes).map(([key, label]) => ({ id: key, label })), onChange: (m) => setMode(m) });
  const saveButton = button({ label: A.save, icon: 'ok', kind: 'primary', onClick: () => flush() });
  const discard = button({ label: P.discard, kind: 'quiet', onClick: async () => {
    if (!(await confirm({ title: P.discardTitle, text: P.discardText, ok: P.discard, danger: true }))) return;
    if (newer) base = pick(newer);
    newer = null;
    put(base);
    note = '';
    keep();
    paint();
  } });
  const el = h('div', { class: 'ped' }, bars, titled ? h('div', { class: 'fw' }, title) : null,
    h('div', { class: 'kt', style: { flexWrap: 'wrap' } }, h('span', null, bar), status), message, view, h('div', { class: 'fw' }, text, h('small', null, P.contentHint)), h('div', { class: 'btns', style: { margin: '0 0 14px' } }, saveButton, discard));
  const textBox = text.parentNode;
  if (page.kind === 'slides') textBox.append(h('small', null, P.slidesHint));
  if (mention) {
    const menu = mentionMenu({ input: text, label: P.mention.label, sections: mention.sections });
    text.after(menu.el);
    textBox.append(h('small', null, P.contentHintAsk(mention.names[0])));
    text.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.defaultPrevented || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || text.selectionStart !== text.selectionEnd) return;
      const found = requestAt(text.value, text.selectionStart, mention.names);
      if (!found || text.selectionStart < found.end) return; // in the middle of a line Enter is only a new line
      e.preventDefault();
      mention.onAsk({ quote: found.quote, start: found.start, end: found.end }, found.text);
    });
  }

  const now = () => ({ title: titled ? title.value : base.title, content_md: text.value });
  const isDirty = () => { const n = now(); return n.title !== base.title || n.content_md !== base.content_md; };
  function put({ title: t, content_md }) {
    title.value = t;
    text.value = content_md;
  }
  let survives = true;
  function keep() {
    clearTimeout(timer);
    timer = null;
    if (!isDirty() && !stash) return drafts.drop(id);
    survives = drafts.set(id, { ...now(), base: base.version, base_title: base.title, base_md: base.content_md, stash, at: new Date().toISOString() });
    return undefined;
  }
  function typed() {
    if (timer === null) timer = setTimeout(keep, 250);
    if (!saving && !again) note = '';
    paint();
  }
  /** The newest thing the owner did wins the place under the buttons. */
  function paint() {
    if (dead) return;
    const dirty = isDirty();
    status.textContent = saving ? P.state.saving : dirty ? P.state.dirty : P.state.clean;
    status.className = `pill ${saving ? 'run' : dirty ? 'need' : 'done'}`;
    saveButton.hidden = !dirty && !saving;
    discard.hidden = !dirty || Boolean(saving);
    message.hidden = !note;
    if (message.textContent !== note) message.textContent = note;
    const key = JSON.stringify([newer?.version, Boolean(stash)]);
    if (bars.dataset.key === key) return;
    bars.dataset.key = key;
    bars.replaceChildren(...[
      newer && h('div', { class: 'ban warn', role: 'status' }, icon('warn'), h('span', null, P.changed(newer.version)), button({ label: P.compareTexts, kind: 'primary', onClick: () => ask() })),
      stash && h('div', { class: 'ban', style: { flexWrap: 'wrap' } }, icon('file'), h('span', null, P.stash),
        button({ label: P.stashBack, onClick: () => { const mine = stash; stash = isDirty() ? now() : null; put({ title: titled ? mine.title : base.title, content_md: mine.content_md }); setMode('write'); keep(); paint(); } }),
        button({ label: P.stashCopy, onClick: async () => { await navigator.clipboard.writeText(stash.content_md); toast({ text: A.copied }); } }),
        button({ label: P.stashDrop, kind: 'quiet', onClick: async () => { if (await confirm({ title: P.discardTitle, text: P.discardText, ok: P.stashDrop, danger: true })) { stash = null; keep(); paint(); } } })),
    ].filter(Boolean));
  }
  function setMode(next) {
    mode = next;
    bar.select(next);
    view.hidden = mode !== 'read';
    textBox.hidden = mode !== 'write';
    title.readOnly = mode !== 'write';
    if (mode === 'read') view.replaceChildren(...(!text.value.trim() ? [h('p', { class: 'txt' }, P.blank)] : page.kind === 'slides' ? slideCards() : [renderMarkdown(text.value, { fileUrl: files.url, places })]));
    onSelect?.(null);
  }
  const slideCards = () => slidesOf(text.value).map((s, n) => h('article', { class: 'card', 'aria-label': P.slide(n + 1), style: { minHeight: '180px' } },
    h('div', { class: 'kt' }, h('span', { style: { whiteSpace: 'nowrap' } }, h('small', null, P.slide(n + 1))), onSlide ? button({ label: P.slideComment, icon: 'chat', kind: 'quiet', onClick: () => onSlide(s.anchor) }) : null),
    renderMarkdown(s.text, { fileUrl: files.url, places }), s.notes ? h('details', { class: 'long' }, h('summary', null, P.slideNotes), renderMarkdown(s.notes, { fileUrl: files.url, places })) : null));
  /** A newer version with nothing unsaved here: simply show it. */
  function accept(fresh) {
    base = pick(fresh);
    newer = null;
    put(base);
    keep();
    setMode(mode);
    paint();
    onVersion?.(fresh);
  }

  async function attempt() {
    const sent = now();
    const patch = { base_version: base.version, ...(sent.content_md !== base.content_md ? { content_md: sent.content_md } : {}), ...(titled && sent.title !== base.title ? { title: sent.title } : {}) };
    try {
      const saved = await save(patch);
      const typedMore = now();
      base = pick(saved);
      if (typedMore.title === sent.title) title.value = base.title; // the server tidies spaces
      again = false;
      newer = null;
      note = '';
      keep();
      if (!dead) onVersion?.(saved);
      return true;
    } catch (e) {
      keep();
      again = false;
      if (e?.code === 'conflict') return conflict();
      again = isLost(e);
      note = again ? (guest ? P.state.lostGuest : P.state.lost) : P.state.failed(errorText(e));
      return false;
    }
  }
  /** The save met a newer version. If that is our own text, whose answer got lost on the way, all is well. */
  async function conflict() {
    let fresh;
    try {
      fresh = await latest();
    } catch (e) {
      again = isLost(e);
      note = again ? (guest ? P.state.lostGuest : P.state.lost) : P.state.failed(errorText(e));
      return false;
    }
    const mine = now();
    if (fresh.content_md === mine.content_md && (!titled || fresh.title === mine.title)) {
      accept(fresh);
      return true;
    }
    newer = fresh;
    if (!dead) void ask();
    return false;
  }

  /** The question after a conflict. Closing it changes nothing: the text stays and the bar above asks again. */
  function ask() {
    if (asking || !newer) return asking;
    const theirs = pick(newer);
    const full = newer;
    const box = (label, value) => h('div', null, h('p', { class: 'sec' }, label), h('div', { class: 'quote0', tabindex: '0', role: 'region', 'aria-label': label, style: { maxHeight: '32vh', overflowY: 'auto' } }, value));
    const mine = now();
    const question = dialog({
      title: P.conflict.title, text: P.conflict.text(theirs.version), wide: true, locked: true,
      content: [h('div', { class: 'cols' }, box(P.conflict.theirs, (titled && theirs.title !== mine.title ? `${theirs.title}\n\n` : '') + theirs.content_md), box(P.conflict.mine, (titled && theirs.title !== mine.title ? `${mine.title}\n\n` : '') + mine.content_md)), h('p', { class: 'txt' }, P.conflict.note)],
      actions: [{ label: P.conflict.takeTheirs, value: 'theirs' }, { label: P.conflict.keepMine, value: 'mine' }, { label: P.conflict.merge, kind: 'primary', value: 'merge' }],
    });
    asking = question.closed.then(async (choice) => {
      asking = null;
      if (dead || !choice) return;
      const current = now();
      if (choice === 'merge') {
        const { text: joined, conflicts } = mergeText(base.content_md, current.content_md, theirs.content_md);
        const name = current.title === base.title ? theirs.title : current.title;
        base = theirs;
        put({ title: name, content_md: joined });
        note = conflicts ? P.state.mergedWith(conflicts) : P.state.merged;
      } else if (choice === 'theirs') {
        stash = current;
        base = theirs;
        put(theirs);
        note = P.state.tookNew;
      } else base = theirs;
      newer = null;
      setMode(choice === 'theirs' ? mode : 'write');
      keep();
      paint();
      onVersion?.(full);
      if (choice === 'mine') await flush();
    });
    return asking;
  }

  /** Saves what is typed. @returns {Promise<boolean>} true when nothing unsaved is left */
  async function flush() {
    while (saving) await saving;
    if (!isDirty()) return true;
    if (newer) {
      void ask();
      return false;
    }
    saving = attempt();
    paint();
    let ok;
    try {
      ok = await saving;
    } finally {
      saving = null;
    }
    if (mode === 'read') setMode('read');
    paint();
    if (announced > base.version) void remote(announced);
    announced = 0;
    return ok && !isDirty();
  }

  /** News from the live stream: somebody saved this version. */
  async function remote(version) {
    if (dead || version <= base.version || version <= (newer?.version ?? 0)) return;
    if (saving) {
      announced = Math.max(announced, version);
      return;
    }
    const fresh = await latest();
    if (dead || fresh.version <= base.version) return;
    if (saving) announced = Math.max(announced, fresh.version);
    else if (isDirty()) {
      newer = fresh;
      paint();
    } else accept(fresh);
  }

  const anchorOf = (start, end) => {
    const quote = text.value.slice(start, end);
    return quote.trim() && quote.length <= 2000 ? { quote, start, end } : null;
  };
  /** The chosen part of the text, also when it is chosen in the finished page and stands in the text only once. */
  function selection() {
    if (mode === 'write') return anchorOf(text.selectionStart ?? 0, text.selectionEnd ?? 0);
    const chosen = globalThis.getSelection?.();
    const words = String(chosen ?? '').trim();
    if (!words || !view.contains(chosen.anchorNode) || !view.contains(chosen.focusNode)) return null;
    const at = text.value.indexOf(words);
    return at >= 0 && text.value.indexOf(words, at + 1) < 0 ? anchorOf(at, at + words.length) : null;
  }
  /** Shows the place of a comment. @returns {boolean} false when the words are gone */
  function reveal({ quote, start }) {
    const all = text.value;
    let at = all.startsWith(quote, start) ? start : -1;
    for (let n = all.indexOf(quote); at !== start && n >= 0; n = all.indexOf(quote, n + 1)) if (at < 0 || Math.abs(n - start) < Math.abs(at - start)) at = n;
    if (!quote || at < 0) return false;
    setMode('write');
    text.focus();
    text.setSelectionRange(at, at + quote.length);
    // a textarea does not scroll to a selection by itself
    text.scrollTop = Math.max(0, (all.slice(0, at).split('\n').length - 4) * 25);
    text.scrollIntoView?.({ block: 'nearest' });
    onSelect?.(selection());
    return true;
  }
  const chosen = () => { if (!dead) onSelect?.(selection()); };
  for (const type of ['select', 'keyup', 'pointerup']) text.addEventListener(type, chosen);
  document.addEventListener('selectionchange', chosen);
  el.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.code === 'KeyS') {
      e.preventDefault();
      if (!saving) void flush();
    }
  });
  const leaving = (e) => {
    keep();
    if (!isDirty() || (survives && !guest)) return;
    e.preventDefault();
    e.returnValue = true;
  };
  const hiding = () => keep();
  globalThis.addEventListener('beforeunload', leaving);
  globalThis.addEventListener('pagehide', hiding);

  // unsaved text from before
  const kept = drafts.get(id);
  if (kept) {
    stash = kept.stash && typeof kept.stash.content_md === 'string' ? { title: String(kept.stash.title ?? ''), content_md: kept.stash.content_md } : null;
    const mine = { title: titled ? String(kept.title ?? base.title) : base.title, content_md: kept.content_md };
    const untouched = mine.content_md === kept.base_md && (!titled || mine.title === kept.base_title);
    if (!untouched && (mine.title !== base.title || mine.content_md !== base.content_md)) {
      put(mine);
      mode = 'write';
      note = P.state.restored(relative(kept.at, { tz }));
      if (kept.base < base.version) {
        newer = page;
        base = { version: kept.base, title: String(kept.base_title ?? ''), content_md: String(kept.base_md ?? '') };
      }
    }
  } else if (!base.content_md.trim()) mode = 'write';
  setMode(mode);
  paint();

  return {
    el, flush, remote, selection, reveal, setMode,
    get dirty() { return isDirty(); },
    get base() { return base; },
    /** The connection is back: a save that was cut off goes again. */
    online() { if (again && !saving) void flush(); },
    destroy() {
      if (timer !== null) keep();
      dead = true;
      document.removeEventListener('selectionchange', chosen);
      globalThis.removeEventListener('beforeunload', leaving);
      globalThis.removeEventListener('pagehide', hiding);
    },
  };
}

// ---- comments ----

/** What was typed in a small box and not sent yet; it comes back when the box is opened again. */
const typedIn = new Map();
/** A text box that remembers. @param {string} key @param {object} o as for field() */
export function keptField(key, o) {
  const f = field({ ...o, value: typedIn.get(key) ?? o.value ?? '' });
  f.input.addEventListener('input', () => { typedIn.set(key, f.input.value); });
  f.sent = () => { typedIn.delete(key); f.input.value = ''; };
  return f;
}

/**
 * Comments with their answers. Everything in them is text.
 * @param {{comments:object[], tz?:string, agentName?:string, onReply?:(root:object, text:string)=>Promise<any>, onResolve?:(c:object)=>Promise<any>, onPlace?:(anchor:object)=>void}} o
 */
export function commentList({ comments, tz, agentName = C.common.app, onReply, onResolve, onPlace }) {
  const ids = new Set(comments.map((c) => c.id));
  const roots = comments.filter((c) => !c.parent_id || !ids.has(c.parent_id));
  const line = (c) => h('div', { class: 'cc' },
    h('p', { class: 'txt', style: { margin: '0' } }, h('b', null, c.author_name || (c.author === 'agent' ? agentName : own(P.who, c.author)) || ''), ` · ${relative(c.created_at, { tz })}`, c.to_agent ? [' · ', P.forAgent(agentName)] : null),
    c.author === 'agent' ? renderMarkdown(c.text) : h('p', { style: { margin: '2px 0 0', whiteSpace: 'pre-line' } }, c.text));
  const thread = (c) => {
    const answers = comments.filter((x) => x.parent_id === c.id);
    const box = h('div');
    const reply = () => {
      const f = keptField(`reply:${c.id}`, { label: P.reply, multiline: true, rows: 2, maxlength: 5000 });
      box.replaceChildren(f, button({ label: P.send, kind: 'primary', onClick: async () => {
        const words = f.input.value.trim();
        if (!words) return void f.setError(C.common.form.required);
        await onReply(c, words);
        f.sent();
        box.replaceChildren();
        return undefined;
      } }));
      f.input.focus();
    };
    if (typedIn.get(`reply:${c.id}`) && onReply) reply();
    return h('article', { class: 'card', dataset: { id: c.id } },
      c.anchor?.quote ? h(onPlace ? 'button' : 'div', { class: 'quote0', type: onPlace ? 'button' : null, title: onPlace ? P.selected : null, style: { margin: '0 0 6px', width: '100%', display: 'block', maxHeight: '96px', overflow: 'hidden' }, onClick: onPlace ? () => onPlace(c.anchor) : null }, c.anchor.quote) : null,
      line(c), answers.map(line),
      onReply || (onResolve && !c.resolved_at) ? h('div', { class: 'btns' }, onReply && button({ label: P.reply, kind: 'quiet', onClick: reply }), onResolve && !c.resolved_at ? button({ label: P.resolve, icon: 'ok', kind: 'quiet', onClick: () => onResolve(c) }) : null) : null, box);
  };
  const open = roots.filter((c) => !c.resolved_at);
  const closed = roots.filter((c) => c.resolved_at);
  return h('div', null,
    open.length ? open.map(thread) : h('p', { class: 'txt' }, P.noComments),
    closed.length ? h('details', { class: 'grp' }, h('summary', { class: 'row s' }, h('span', null, `${P.resolved} (${closed.length})`), icon('chev')), h('div', { class: 'ab' }, closed.map(thread))) : null);
}

// ---- the public page ----

/** /p/<token> on the local server, shared.html#<token> on a static host. */
export function tokenOf({ pathname = '', hash = '' }) {
  const found = /\/p\/([\w-]{16,200})\/?$/.exec(pathname)?.[1] ?? /^#([\w-]{16,200})$/.exec(hash)?.[1];
  return found || null;
}

/** @param {{root:HTMLElement, token:string|null, api:object, confirm?:(o:object)=>Promise<boolean>}} o @returns {Promise<{destroy:()=>void}>} */
export async function openShared({ root, token, api, confirm }) {
  let editor = null;
  let files = null;
  let dead = false;
  const destroy = () => { dead = true; editor?.destroy(); files?.free(); };
  const sorry = (title, text, actions = []) => { root.replaceChildren(emptyState({ icon: 'link', title, text, actions, role: 'alert' })); };
  if (!token) {
    sorry(S.gone, S.goneText);
    return { destroy };
  }
  root.replaceChildren(h('div', { class: 'empty' }, spinner({ label: S.loading })));
  let data;
  try {
    data = await api.shared.get(token);
  } catch (e) {
    if (dead) return { destroy };
    if ([400, 401, 403, 404].includes(e?.status)) sorry(S.gone, S.goneText);
    else sorry(S.failed, errorText(e), [button({ label: S.retry, kind: 'primary', onClick: () => openShared({ root, token, api, confirm }).then((next) => { ({ destroy: inner } = next); }) })]);
    let inner = () => {};
    return { destroy: () => { destroy(); inner(); } };
  }
  if (dead) return { destroy };
  const { page } = data;
  const access = ['view', 'comment', 'edit'].includes(data.access) ? data.access : 'view';
  let comments = Array.isArray(data.comments) ? data.comments : [];
  files = ownFiles((id) => api.shared.file(token, id));
  document.title = `${page.title || P.untitled} · ${C.common.app}`;
  const when = h('small', { style: { display: 'block', marginBottom: '10px' } });
  const showTime = (at) => { when.textContent = S.updated(dateTime(at)); };
  showTime(page.updated_at);
  const parts = [h('div', { class: 'kt' }, h('span', null, h('h1', { class: 'ttl' }, page.title || P.untitled), when), badge({ text: S.access[access] }))];

  if (access === 'edit') {
    editor = pageEditor({
      page, files, titled: false, guest: true, confirm, drafts: draftStore(() => globalThis.sessionStorage),
      // the answer has no title of its own to trust: a guest cannot change it
      save: async (patch) => ({ title: page.title, ...(await api.shared.save(token, patch)).page }),
      latest: async () => (await api.shared.get(token)).page,
      onVersion: (p) => { if (p.updated_at) showTime(p.updated_at); },
    });
    parts.push(editor.el);
  } else parts.push(h('div', { class: 'res', onClick: (e) => files.onClick(e) }, page.content_md?.trim() ? renderMarkdown(page.content_md, { fileUrl: files.url }) : h('p', { class: 'txt' }, P.blank)));

  const rail = h('div');
  const drawComments = () => rail.replaceChildren(commentList({ comments, onPlace: editor ? (a) => { if (!editor.reveal(a)) toast({ text: P.anchorGone, kind: 'error' }); } : undefined }));
  if (access !== 'view') {
    const name = keptField(`guest:${page.id}`, { label: S.name, autocomplete: 'name', maxlength: 80 });
    const words = keptField(`new:${page.id}`, { label: P.commentText, multiline: true, rows: 3, maxlength: 5000 });
    let anchor = null;
    const place = h('div', { class: 'chips' });
    const setAnchor = (a) => { anchor = a; place.replaceChildren(...(a ? [chip({ label: a.quote.slice(0, 120), icon: 'link', onRemove: () => setAnchor(null) })] : [])); };
    const from = () => {
      if (editor) return editor.selection();
      const text = String(globalThis.getSelection?.() ?? '').trim();
      const at = text ? page.content_md.indexOf(text) : -1;
      return at >= 0 && text.length <= 2000 && page.content_md.indexOf(text, at + 1) < 0 ? { quote: text, start: at, end: at + text.length } : null;
    };
    words.input.addEventListener('pointerdown', () => { const a = from(); if (a) setAnchor(a); });
    parts.push(h('h2', { class: 'sec' }, P.comments), rail, h('div', { class: 'card' }, h('p', { class: 'txt', style: { margin: '0 0 8px' } }, P.selectHint), place, words, name,
      button({ label: P.send, icon: 'send', kind: 'primary', onClick: async () => {
        const text = words.input.value.trim();
        const author = name.input.value.trim();
        words.setError(text ? '' : C.common.form.required);
        name.setError(author ? '' : S.nameNeeded);
        if (!text || !author) return;
        try {
          const { comment } = await api.shared.comment(token, { text, author_name: author, ...(anchor ? { anchor } : {}) });
          comments = [...comments, comment];
          words.sent();
          setAnchor(null);
          drawComments();
          toast({ text: P.added });
        } catch (e) {
          words.setError(errorText(e)); // the words stay in the box
        }
      } })));
    drawComments();
  } else if (comments.length) {
    parts.push(h('h2', { class: 'sec' }, P.comments), rail);
    drawComments();
  }
  parts.push(h('p', { class: 'note' }, S.product));
  root.replaceChildren(h('div', { class: 'wrap' }, parts));
  return { destroy };
}

function startShared(root) {
  const api = createApi({ base: globalThis.KAPKA_CONFIG?.apiBase || '', onEvent() {}, onReset() {}, onStatus() {} });
  let page = openShared({ root, token: tokenOf(location), api, confirm: confirmDialog });
  globalThis.addEventListener('hashchange', () => {
    void page.then((p) => p.destroy());
    page = openShared({ root, token: tokenOf(location), api, confirm: confirmDialog });
  });
}

const place = typeof document !== 'undefined' ? document.getElementById('shared') : null;
if (place) startShared(place);
