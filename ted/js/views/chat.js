// The chat: a living conversation. chatPane() is one conversation (also used inside a task); mount() adds the list of conversations and the bar above.
// What the owner writes goes through an outbox: it is on the screen at once, waits for a lost connection and is never sent twice.
// All text from the model, from tools and from other people reaches the page only as text nodes (h, renderMarkdown).
import { T as C } from '../texts/common.js';
import { T } from '../texts/chat.js';
import { Live, hero, lookOf } from '../avatar.js';
import { badge, button, chip, field, h, iconButton, list, sheet, spinner, tabs } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { renderMarkdown, safeUrl } from '../ui/markdown.js';
import { clock, dateTime, dayKey, dayLabel } from '../ui/time.js';
import { canDictate, canSpeak, createDictation, createSpeaker } from '../ui/voice.js';
import { createVoiceNote } from '../ui/voice-note.js';
import { canRecord } from '../ui/recorder.js';
import { now } from '../caps.js';
import { approvalCard, own } from '../ui/approval-card.js';
import { toolCard } from '../ui/tool-card.js';
import { signinCard } from '../ui/signin-card.js';
import { saveFile } from '../ui/files.js';
import { fileCard, linkCard } from '../ui/file-card.js';
import { dropShared, takeShared } from '../ui/shared-inbox.js';
import { connectCard, missingArea } from '../ui/connect-card.js';
import { livePicture } from '../ui/live-picture.js';
import { reportSheet } from '../ui/report.js';

export { saveFile };

const W = T.chat;
const OVER = ['done', 'failed', 'stopped'];
const HIDDEN_ORIGINS = ['context', 'tool_results', 'note'];
const OWN_CARD = ['ask_owner', 'site_signin_request', 'message_owner']; // these steps have their own card or message
const MAX_FILE = 25 * 1024 * 1024;
const FILE_TYPES = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'pdf', 'docx', 'xlsx', 'pptx', 'txt', 'md', 'csv', 'heic', 'heif', 'bmp', 'tif', 'tiff', 'doc', 'xls', 'ppt', 'odt', 'ods', 'odp', 'rtf', 'json', 'xml', 'html', 'htm', 'eml', 'zip'];
const COLUMN = { width: '100%', maxWidth: '760px', marginInline: 'auto' }; // the width of the messages
const PAINT_MS = 45;
const NEAR_END = 90;
const TASK_KIND = { running: 'run', queued: 'run', waiting_owner: 'need', waiting_approval: 'need', done: 'done', failed: 'err', paused: 'warn' };
/** The wrapper of the server around outside text (transcript.mjs, wrapExternal), and our own tags that it escapes. */
const OUTSIDE = /^<external_content id="([^"]*)" source="[^"]*">([\s\S]*)<\/external_content id="\1">$/;
const OUR_TAGS = /&lt;(?=\s*\/?\s*(?:external_content|kapka_context|kapka_check|summary))/gi;
const errorText = (e) => e?.user_message || C.common.errors.internal;
const wait = (ms, fn) => {
  const timer = setTimeout(fn, ms);
  timer.unref?.();
  return timer;
};

// ---- outbox: one per app, it goes on while another screen is open ----
const outboxes = new WeakMap();
const drafts = new Map(); // conversation → {text, outside, files, effort}; survives a change of screen and a reload of the views
let localId = 0;

export function outboxOf({ api, state }) {
  if (outboxes.has(api)) return outboxes.get(api);
  const items = [];
  const listeners = new Set();
  const busy = new Set();
  let timer = null;
  let delay = 3000;
  const tell = (item, result) => { for (const fn of [...listeners]) fn(item, result); };
  const finish = (item, result) => {
    if (item.over) return;
    item.over = true;
    items.splice(items.indexOf(item), 1);
    // the next one with the same words must not take this message for its own
    for (const other of items) other.known.add(result?.message?.id);
    tell(item, result);
  };
  const set = (item, state_, error = '') => {
    item.state = state_;
    item.error = error;
    tell(item);
  };

  /** @returns {Promise<boolean>} true when this one is settled and the next may go */
  async function attempt(item) {
    set(item, 'sending');
    try {
      if (item.doubt) {
        // the last try may have arrived without its answer
        const { items: rows } = await api.conversations.messages(item.conversation_id, { limit: 30 });
        const found = rows.find((m) => m.role === 'user' && !m.hidden && !item.known.has(m.id) && (m.text || '') === item.text);
        if (item.over) return true;
        if (found) {
          finish(item, { message: found, queued: found.status === 'queued' });
          return true;
        }
      }
      const result = item.page ? await api.pages.ask(item.page.id, { text: item.text, mode: item.page.mode, key: item.page.key }) : await api.chat.send({ conversation_id: item.conversation_id, text: item.text, ...(item.outside ? { shared_text: item.outside } : {}), ...(item.file_ids.length ? { file_ids: item.file_ids } : {}), via: item.via, ...(item.effort ? { effort: item.effort } : {}) });
      delay = 3000;
      finish(item, result);
      return true;
    } catch (e) {
      if (item.over) return true; // an event already brought it
      const lost = ['offline', 'timeout'].includes(e?.code);
      if (lost || !e?.status || e.status >= 500) item.doubt = true;
      if (lost || e?.status === 401) {
        set(item, 'waiting');
        if (lost) again();
        return false;
      }
      set(item, 'failed', errorText(e));
      return true;
    }
  }
  function again() {
    clearTimeout(timer);
    timer = wait(delay, flushAll);
    delay = Math.min(30_000, delay * 2);
  }
  async function flush(id) {
    if (busy.has(id)) return;
    busy.add(id);
    try {
      for (;;) {
        const item = items.find((x) => x.conversation_id === id && x.state !== 'failed');
        if (!item || !(await attempt(item))) break; // the order of the words is kept
      }
    } finally {
      busy.delete(id);
    }
  }
  function flushAll() {
    for (const id of new Set(items.map((x) => x.conversation_id))) void flush(id);
  }
  state.subscribe('connection', (s) => { if (s === 'online') { delay = 3000; flushAll(); } });

  const box = {
    of: (id) => items.filter((x) => x.conversation_id === id),
    listen(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    /** @param {{conversation_id:string, text:string, outside?:string, files?:object[], effort?:string, via?:string, known?:Iterable<string>, page?:{id:string, mode:'answer'|'edit', key:string}}} o page: the talk beside a page */
    add({ conversation_id, text, outside = '', files = [], effort, via = 'web', known = [], page = null }) {
      const item = { page, key: `out_${(localId += 1)}`, conversation_id, text, outside, files, file_ids: files.map((f) => f.id), effort, via, known: new Set(known), state: 'sending', error: '', doubt: false, over: false, at: new Date().toISOString() };
      items.push(item);
      tell(item);
      void flush(conversation_id);
      return item;
    },
    retry(item) {
      if (item.state === 'sending') return;
      set(item, 'waiting');
      void flush(item.conversation_id);
    },
    drop(item) { finish(item, null); },
    /** An event brought the message before the answer of the request did. */
    adopt(message) {
      const item = items.find((x) => x.conversation_id === message.conversation_id && x.state === 'sending' && !x.known.has(message.id) && x.text === (message.text || ''));
      if (item) finish(item, { message, queued: message.status === 'queued' });
      return Boolean(item);
    },
  };
  outboxes.set(api, box);
  return box;
}

const draftOf = (id) => {
  if (!drafts.has(id)) drafts.set(id, { text: '', outside: '', files: [], effort: '', painted: null });
  return drafts.get(id);
};

/** A list of choices in a sheet; each closes it. @param {{title:string, items:Array<{icon:string, label:string, hint?:string, danger?:boolean, onClick:()=>any}>}} o */
export function menuSheet({ title, items }) {
  const el = sheet({
    title,
    content: list({ items: items.filter(Boolean), render: (i) => h('button', { class: 'row', type: 'button', onClick: () => { el.close(); return i.onClick(); } }, icon(i.icon), h('span', null, h('b', null, i.label), i.hint && h('small', null, i.hint))) }),
  });
  return el;
}

/** One field in a sheet. @returns {Promise<string|null>} */
async function askText({ title, text, label, value = '', ok, multiline = false, maxlength }) {
  const input = field({ label, value, multiline, rows: 5, maxlength });
  const el = sheet({
    title, text, content: input, locked: true,
    actions: [{ label: C.common.actions.cancel }, { label: ok, kind: 'primary', keep: true, onClick: () => {
      const typed = input.input.value.trim();
      if (!typed) input.setError(C.common.form.required);
      else el.close(typed);
    } }],
  });
  return el.closed;
}

// ---- one conversation ----
/**
 * @param {{ctx:object, conversationId:string, compact?:boolean, onConversation?:(conversation:object)=>void, beforeSend?:()=>Promise<boolean>}} o  compact: inside another screen (no first page with ideas); beforeSend: false keeps the words in the field
 * @returns {{el:HTMLElement, ready:Promise<void>, conversation:()=>object|null, offer:(node:Element|null)=>void, quote:(text:string)=>void, addFiles:(files:File[], o?:{outside?:boolean})=>void, dictate:()=>void, focus:()=>void, destroy:()=>void}}
 */
export function chatPane({ ctx, conversationId: cid, compact = false, onConversation, beforeSend }) {
  const { api, state, bus } = ctx;
  const full = ctx.mode !== 'embed'; // the widget's token opens only the conversation itself and the approvals
  const outbox = outboxOf(ctx);
  const tz = state.get('profile')?.timezone;
  const agentName = () => state.get('agent')?.name || C.common.app;
  const voiceOn = () => state.get('settings')?.features?.voice !== false;

  const entries = new Map(); // key → {key, kind, order, late, el, at, …}
  const runs = new Map(); // run → {status, kind, waiting_on}
  const files = new Map(); // file id → promise of a blob address
  const days = new Map();
  const folds = new Map(); // first step of a hidden group → its button
  const unfolded = new Set();
  const activityAsked = new Map();
  let conversation = null;
  let top = 0;
  let bottom = 0;
  let cursor = null;
  let older = false;
  let loaded = false;
  let dead = false;
  let stick = true;
  let stopping = false;
  let saying = null;
  let early = []; // events that came before the first load
  const timers = new Map();
  const soon = (key, ms, fn) => {
    clearTimeout(timers.get(key));
    timers.set(key, wait(ms, () => { timers.delete(key); if (!dead) fn(); }));
  };

  // ---- frame ----
  const msgs = h('div', { class: 'msgs', role: 'log', 'aria-live': 'off', 'aria-label': W.log });
  const scroller = h('div', { class: 'list', tabindex: '0' }, msgs);
  const voiceLine = h('div', { class: 'vh', 'aria-live': 'polite' });
  const strip = h('div', { class: 'bans' });
  const slot = h('div', { class: 'offer', style: { ...COLUMN, flex: 'none', padding: '0 12px' } }); // what waits for a press of the owner, right above the place for writing
  let pageMode = 'answer'; // beside a page: only answer, or also change it
  const pageOf = () => (full && conversation?.kind === 'page' && conversation.page_id ? conversation.page_id : null);
  const el = h('section', { class: 'view chat', 'aria-label': W.title }, strip, scroller, voiceLine, slot);
  const face = hero({ look: lookOf(state.get('agent')), class: 'da', state: state.get('hero') });
  const thinkText = h('span');
  const thinkDots = h('span', { class: 'dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'));
  const think = h('div', { class: 'mw a' }, h('div', { class: 'm a' }, h('span', { class: 'think' }, thinkDots, thinkText)));
  const jump = button({ label: W.latest, icon: 'chev', class: 'jmp', onClick: () => toEnd(true) });
  jump.style.whiteSpace = 'nowrap';
  jump.hidden = true;
  const speaker = createSpeaker({ onState: (on) => { if (!on) setSaying(null); } });
  const composer = createComposer();
  el.append(composer.el);

  const fileUrl = (id) => {
    if (!files.has(id)) files.set(id, api.files.blob(id).then((b) => URL.createObjectURL(b)).catch((e) => { files.delete(id); throw e; }));
    return files.get(id);
  };
  async function download(id, name) {
    saveFile(await api.files.blob(id), name || W.file.plain);
  }
  // links to Kapka's own files need the session, so they are fetched, not followed
  scroller.addEventListener('click', (e) => {
    const link = e.target?.closest?.('a[href]');
    const id = /\/v1\/files\/([\w-]+)$/.exec(link?.getAttribute('href') || '')?.[1];
    if (!id) return;
    e.preventDefault();
    void download(id, link.textContent.trim().slice(0, 120));
  });

  // ---- scrolling ----
  const atEnd = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < NEAR_END;
  function toEnd(force) {
    if (force) stick = true;
    if (!stick) return;
    scroller.scrollTop = scroller.scrollHeight;
    jump.hidden = true;
  }
  scroller.addEventListener('scroll', () => {
    stick = atEnd();
    if (stick) jump.hidden = true;
    else if (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight > 400) showJump(W.latest);
    if (scroller.scrollTop < 300) void loadOlder();
  }, { passive: true });
  function showJump(text) {
    jump.lastElementChild.textContent = text;
    jump.hidden = false;
  }
  const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(() => toEnd()) : null; // the keyboard, a picture, a card that opened
  sizes?.observe(scroller);
  sizes?.observe(msgs);

  // ---- entries ----
  const isMessage = (e) => e.kind === 'message';
  const sorted = () => [...entries.values()].sort((a, b) => a.late - b.late || a.order - b.order);
  const active = () => [...runs.values()].filter((r) => !OVER.includes(r.status));
  const put = (entry) => {
    entry.late ??= 0;
    entry.order ??= (top += 1);
    entry.touched = Date.now();
    entries.set(entry.key, entry);
    return entry;
  };
  const drop = (entry) => {
    entries.delete(entry.key);
    entry.el.remove();
  };
  const cards = () => [...entries.values()].flatMap((e) => (isMessage(e) ? [...e.cards.values()].map((c) => ({ card: c, run: e.msg.run_id, entry: e })) : []));
  const streaming = () => [...entries.values()].filter((e) => isMessage(e) && e.msg.role === 'assistant' && e.msg.status === 'streaming');

  /** Puts everything in its place: days, the hero over the last answer, folded steps, the line that says what is going on. */
  function layout() {
    if (dead) return;
    const all = sorted();
    const running = active();
    const lastUser = all.findLastIndex((e) => isMessage(e) && e.msg.role === 'user' && !e.late);
    const answers = all.filter((e, n) => n > lastUser && isMessage(e) && e.msg.role === 'assistant');
    const nodes = [];
    const lastByRun = new Map();
    for (const e of all) if (isMessage(e) && e.msg.role === 'assistant' && e.msg.run_id) lastByRun.set(e.msg.run_id, e);
    const line = statusLine(running);
    let day = '';
    let host = null;
    let group = [];
    const endGroup = () => {
      const id = group[0]?.key;
      const count = group.reduce((n, e) => n + e.cards.size, 0);
      // a long finished work shows its last two steps; the rest opens with one press
      if (count > 4 && !running.length) {
        const open = unfolded.has(id);
        const hide = group.slice(0, -2);
        if (!folds.has(id)) folds.set(id, chip({ label: '', icon: 'list', onClick: () => { if (unfolded.has(id)) unfolded.delete(id); else unfolded.add(id); layout(); } }));
        const b = folds.get(id);
        b.lastElementChild.textContent = open ? W.stepsHide : W.steps(hide.reduce((n, e) => n + e.cards.size, 0));
        b.setAttribute('aria-expanded', String(open));
        nodes.splice(nodes.indexOf(group[0].el), 0, h('div', null, b));
        for (const e of hide) e.el.hidden = !open;
      } else for (const e of group) e.el.hidden = false;
      group = [];
    };
    for (const e of all) {
      if (e.late && nodes.at(-1) !== think && line && !nodes.includes(think)) { endGroup(); nodes.push(think); }
      if (isMessage(e) && e.msg.role === 'assistant') {
        const replaced = e.msg.status === 'error' && lastByRun.get(e.msg.run_id) !== e;
        e.el.hidden = replaced || !e.parts.length;
        if (e.el.hidden) continue;
        if (answers.includes(e)) host ??= e.el;
      }
      const key = dayKey(e.created, tz);
      if (key && key !== day) {
        endGroup();
        day = key;
        if (!days.has(key)) days.set(key, h('div', { class: 'day' }, ''));
        days.get(key).textContent = dayLabel(e.created, { tz });
        nodes.push(days.get(key));
      }
      nodes.push(e.el);
      if (isMessage(e) && e.msg.role === 'assistant' && e.cards.size && !e.parts.some((p) => p.type === 'text')) group.push(e);
      else endGroup();
    }
    endGroup();
    if (line && !nodes.includes(think)) nodes.push(think);
    if (line) {
      thinkText.textContent = line.text;
      thinkDots.hidden = !line.busy;
      host ??= think;
    }
    const first = !all.length && loaded && !compact;
    scroller.classList.toggle('first', first);
    if (first) nodes.push(...welcome());
    // only what moved is touched, so an open card and the selected text stay
    let at = msgs.firstChild;
    for (const node of nodes) {
      if (node === at) at = at.nextSibling;
      else msgs.insertBefore(node, at);
    }
    while (at) {
      const next = at.nextSibling;
      at.remove();
      at = next;
    }
    if (host && face.parentNode !== host) {
      host.prepend(face);
      Live.redraw();
    } else if (!host) face.remove();
    if (loaded) composer.setBusy(running.length > 0);
    toEnd();
  }

  function statusLine(running) {
    if (!running.length) return null;
    if (state.get('lost')) return { text: W.state.lost, busy: false };
    const has = (s) => running.some((r) => r.status === s);
    if (has('running') || has('queued')) {
      if (streaming().some((e) => e.parts.some((p) => p.type === 'text' && p.text))) return null; // the words themselves show it
      if (cards().some(({ card }) => card.state === 'running')) return null;
      return { text: has('running') ? (running.some((r) => r.kind === 'chat') ? W.state.thinking : W.state.working) : W.state.queued, busy: true };
    }
    const status = running[0].status;
    const open = [...entries.values()].some((e) => (e.kind === 'approval' && e.el.approval.status === 'pending') || (e.kind === 'signin' && ['pending', 'filling'].includes(e.el.request.status)));
    if (open && status.startsWith('waiting_')) return null; // the card says it better
    return { text: own(W.state, status) || W.state.working, busy: false };
  }

  let ideas = null;
  function welcome() {
    if (!ideas) {
      const temporary = conversation?.temporary;
      ideas = [
        hero({ look: lookOf(state.get('agent')), class: 'hh', state: state.get('hero') }),
        h('div', { class: 'hi' }, h('h2', null, temporary ? W.helloTemporary : W.hello), h('p', null, temporary ? W.helloTemporaryText : W.helloText)),
      ];
      ideas[0].addEventListener('click', () => Live.play('hello'));
      wait(0, () => Live.redraw());
    }
    return ideas;
  }

  // ---- a message ----
  const blocksOf = (msg) => (Array.isArray(msg.content) ? msg.content.filter((b) => b?.type === 'text').map((b) => String(b.text ?? '')) : []);
  const textOf = (msg) => msg.text || (msg.role === 'user' && msg.origin === 'owner' ? blocksOf(msg).filter((t) => !OUTSIDE.test(t)).join('') : blocksOf(msg).join(''));
  /** What somebody else wrote and the owner sent along. It is never shown, edited or copied as the owner's words. */
  const outsideOf = (msg) => (msg.role === 'user' && msg.origin === 'owner' ? blocksOf(msg).map((t) => OUTSIDE.exec(t)?.[2].replace(OUR_TAGS, '<')).filter(Boolean).join('\n\n') : '');
  const quoteBox = (text) => (text ? h('div', { class: 'quote0', style: { textAlign: 'start', maxHeight: '40vh', overflowY: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, h('b', { style: { display: 'block' } }, W.outside.title), text) : null);
  const visible = (msg) => msg && !msg.hidden && msg.role !== 'system' && !HIDDEN_ORIGINS.includes(msg.origin);

  function addMessage(msg, { late = 0, order, fresh = false } = {}) {
    const held = msg.role === 'user' && msg.run_id ? entries.get(`wait_${msg.run_id}`) : null;
    if (held && held.key !== msg.id) drop(held); // words that waited for their turn are now a message
    const known = entries.get(msg.id);
    if (known) {
      if (!late && known.late) Object.assign(known, { late: 0, order: (top += 1) });
      known.touched = Date.now();
      setMessage(known, msg);
      return known;
    }
    const entry = put({ key: msg.id, kind: 'message', msg: {}, parts: [], cards: new Map(), created: msg.created_at || new Date().toISOString(), late, order, el: h('div', { class: `mw ${msg.role === 'user' && msg.origin !== 'other_person' ? 'u' : 'a'}${fresh ? ' new' : ''}` }) });
    setMessage(entry, msg);
    return entry;
  }

  /** Content blocks → text and steps, in the order they were written. Cards and their state are kept. */
  function setMessage(entry, msg) {
    const longer = entry.msg.status === 'streaming' && msg.status === 'streaming' ? entry.parts : null;
    entry.msg = { ...entry.msg, ...msg };
    if (msg.created_at) entry.created = msg.created_at;
    if (entry.msg.role === 'assistant' && !(longer && longer.some((p) => p.text))) {
      const parts = [];
      for (const block of Array.isArray(msg.content) ? msg.content : []) {
        if (block?.type === 'text' && block.text) {
          if (parts.at(-1)?.type === 'text') parts.at(-1).text += block.text;
          else parts.push({ type: 'text', text: block.text });
        } else if (block?.type === 'tool_use' || block?.type === 'server_tool_use') {
          const card = stepCard(entry, block, 'past');
          if (card) parts.push({ type: 'tool', card });
        }
      }
      if (!parts.some((p) => p.type === 'text') && msg.text) parts.unshift({ type: 'text', text: msg.text });
      // the same words keep their element: nothing blinks when the answer is finished
      const before = entry.parts.filter((p) => p.type === 'text');
      parts.filter((p) => p.type === 'text').forEach((p, n) => { p.node = before[n]?.node; });
      entry.parts = parts;
    }
    paint(entry);
  }

  function stepCard(entry, block, fallback) {
    if (OWN_CARD.includes(block.name)) return null;
    const id = block.id || `${block.name}_${entry.cards.size}`;
    let card = entry.cards.get(id);
    if (card) card.setInput(block.input);
    else {
      card = toolCard({ block, state: fallback, tz, loadEntry: full ? async () => { await loadActivity(entry.msg.run_id, true); return card.entry; } : undefined });
      entry.cards.set(id, card);
    }
    return card;
  }

  /** The new Markdown replaces only the blocks that changed; the finished ones above stay as they are. */
  function writeText(part, live) {
    const next = renderMarkdown(part.text, live ? {} : { fileUrl });
    // a link alone on its line is a document too: it gets the same card as a file
    if (!live) for (const p of next.querySelectorAll(':scope > p')) {
      const link = p.children.length === 1 && p.firstElementChild.matches('a[target="_blank"]') ? p.firstElementChild : null;
      const url = link && p.textContent.trim() === link.textContent.trim() && safeUrl(link.getAttribute('href'));
      if (url && /^https?:/.test(url)) p.replaceWith(linkCard({ url, title: link.textContent.trim() }));
    }
    if (!part.node) part.node = h('div', { class: 'm a' });
    const old = part.node.querySelector('.md');
    if (!old || !live) {
      if (old) old.replaceWith(next);
      else part.node.prepend(next);
      return;
    }
    const fresh = [...next.children];
    let same = 0;
    while (same < fresh.length - 1 && old.children[same]?.isEqualNode?.(fresh[same])) same += 1;
    while (old.children.length > same) old.lastElementChild.remove();
    old.append(...fresh.slice(same));
  }

  function paint(entry) {
    const { msg } = entry;
    if (msg.role === 'user') return paintOwner(entry);
    const live = msg.status === 'streaming';
    const texts = entry.parts.filter((p) => p.type === 'text');
    for (const p of texts) if (p.painted !== p.text || p.live !== live) {
      writeText(p, live);
      p.painted = p.text;
      p.live = live;
    }
    for (const node of entry.el.querySelectorAll('.srcs')) node.remove();
    const last = texts.at(-1);
    const links = (Array.isArray(msg.sources) ? msg.sources : []).map((s) => ({ url: safeUrl(s?.url), title: String(s?.title || '') })).filter((s) => s.url);
    if (last && links.length) {
      last.node.append(h('div', { class: 'srcs', role: 'group', 'aria-label': W.sources }, links.map((s, n) => h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer', title: s.url }, h('b', null, n + 1), h('span', null, s.title || new URL(s.url).hostname)))));
    }
    const notice = live || msg.status === 'complete' || (msg.status === 'refused' && last) ? null : own(W.status, msg.status);
    if (entry.parts.length === 0 && msg.status === 'refused') {
      entry.parts.push({ type: 'text', text: W.status.refused });
      return paint(entry);
    }
    entry.el.classList.toggle('live', live);
    entry.el.replaceChildren(...[
      face.parentNode === entry.el ? face : null,
      ...entry.parts.map((p) => (p.type === 'text' ? p.node : p.card)),
      notice && h('p', { class: 'fl' }, icon(msg.status === 'stopped' ? 'stop' : 'warn'), notice),
      last && !live ? actions(entry) : null,
    ].filter(Boolean));
    return undefined;
  }

  const fileList = (msg) => {
    const rows = (Array.isArray(msg.content) ? msg.content : []).filter((b) => b?.type === 'kapka_file' && b.file_id).map((b) => ({ id: b.file_id, name: String(b.name || W.file.plain), mime: String(b.mime || '') }));
    if (rows.length) return rows;
    return (msg.file_ids || []).map((id) => ({ id, name: W.file.plain, mime: '' }));
  };
  function filesBox(rows) {
    if (!rows.length) return null;
    const pictures = rows.filter((f) => /^image\/(png|jpeg|gif|webp)$/.test(f.mime));
    const rest = rows.filter((f) => !pictures.includes(f));
    return [
      pictures.length ? h('div', { class: 'th' }, pictures.map((f) => {
        const img = h('img', { alt: f.name || W.file.picture, title: f.name });
        fileUrl(f.id).then((url) => img.setAttribute('src', url), () => {});
        return img;
      })) : null,
      rest.map((f) => fileCard({ file: f, api })),
    ];
  }

  function paintOwner(entry) {
    const { msg } = entry;
    const text = textOf(msg);
    if (msg.origin === 'other_person') {
      entry.el.replaceChildren(h('div', { class: 'm a' }, h('p', { class: 'fl' }, icon('mail'), W.other), h('div', { class: 'quote0' }, text), filesBox(fileList(msg))));
      return;
    }
    const caption = msg.status === 'queued' ? W.status.queued : own(W.via, msg.via);
    entry.el.replaceChildren(...ownerBubble(text, [quoteBox(outsideOf(msg)), filesBox(fileList(msg))], { faint: msg.status === 'queued', caption, more: () => messageMenu(entry) }));
  }
  function ownerBubble(text, attachments, { faint, caption, more, tools }) {
    const bubble = h('div', { class: `m u${faint ? ' q' : ''}` }, attachments, text);
    return [
      h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'flex-end' } }, more ? iconButton({ icon: 'more', label: W.menu.message, onClick: more }) : null, bubble),
      caption || tools ? h('div', { class: 'fl', style: { justifyContent: 'flex-end', flexWrap: 'wrap', color: 'var(--mist)' } }, caption ? h('span', null, caption) : null, tools) : null,
    ].filter(Boolean);
  }

  function actions(entry) {
    const { msg } = entry;
    const act = (name, label, fn, on) => h('button', { type: 'button', 'aria-label': label, title: label, class: on ? 'on' : null, 'aria-pressed': on === undefined ? null : String(on), onClick: fn }, icon(name));
    const speaks = saying === msg.id;
    return h('div', { class: 'ac' },
      act('copy', W.menu.copy, () => copy(textOf(msg))),
      canSpeak() ? act(speaks ? 'stop' : 'vol', speaks ? W.menu.speakStop : W.menu.speak, () => speak(entry), speaks) : null,
      full ? [
        act('up', W.menu.up, () => rate(entry, msg.feedback?.value === 'up' ? null : 'up'), msg.feedback?.value === 'up'),
        act('dn', W.menu.down, () => (msg.feedback?.value === 'down' ? rate(entry, null) : askFeedback(entry)), msg.feedback?.value === 'down'),
        act('more', W.menu.message, () => messageMenu(entry)),
      ] : null);
  }

  // ---- what the owner can do with a message ----
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      ctx.toast(W.menu.copied);
    } catch {
      ctx.toast(W.menu.copyFailed, 'error');
    }
  }
  function setSaying(id) {
    const before = saying;
    saying = id;
    for (const key of [before, id]) if (key && entries.has(key)) paint(entries.get(key));
  }
  function speak(entry) {
    if (saying === entry.key) return speaker.stop();
    speaker.stop();
    setSaying(entry.key);
    void speaker.speak(textOf(entry.msg));
    return undefined;
  }
  async function rate(entry, value, note) {
    const { message } = await api.chat.feedback(entry.key, { value, ...(note ? { note } : {}) });
    entry.msg.feedback = message?.feedback ?? (value ? { value, note } : null);
    paint(entry);
    if (value && !note) ctx.toast(W.feedback.saved);
  }
  /** "Only now" is an ordinary message that asks for another try; "from now on" becomes a note the owner confirms among the suggestions. */
  function askFeedback(entry) {
    const note = field({ label: W.feedback.label, placeholder: W.feedback.placeholder, multiline: true, rows: 3, maxlength: 1000 });
    const read = () => {
      const text = note.input.value.trim();
      if (!text) note.setError(C.common.form.required);
      return text;
    };
    const box = sheet({
      title: W.feedback.title,
      content: [note, h('p', { class: 'txt' }, `${W.feedback.once}: ${W.feedback.onceHint} ${W.feedback.always}: ${W.feedback.alwaysHint}`),
        h('p', { class: 'txt' }, W.report.offerHint), h('div', { class: 'btns', style: { marginTop: '0' } }, button({ label: W.report.offer, icon: 'pen', onClick: () => { box.close(); report(entry); } }))],
      actions: [
        { label: W.feedback.always, keep: true, onClick: async () => {
          const text = read();
          if (!text) return;
          await rate(entry, 'down', text);
          box.close();
          ctx.toast(W.feedback.proposed);
          void loadSuggestions();
        } },
        { label: W.feedback.once, kind: 'primary', keep: true, onClick: async () => {
          const text = read();
          if (!text) return;
          await rate(entry, 'down');
          box.close();
          send(W.feedback.message(text));
        } },
      ],
    });
  }
  /** What was asked, what came out and what was done: the owner reads it, changes it and keeps it as a page. */
  function report(entry, error) {
    const all = sorted();
    const at = entry ? all.indexOf(entry) : all.length;
    const from = all.findLastIndex((e, n) => n < at && isMessage(e) && e.msg.role === 'user' && !e.late);
    const answers = all.filter((e, n) => n > from && (!entry || n <= at) && isMessage(e) && e.msg.role === 'assistant');
    const steps = answers.flatMap((e) => [...e.cards.values()]).slice(-12).map((card) => [card.querySelector('b')?.textContent, card.querySelector('.pill')?.textContent, card.entry?.ok === false && card.entry.summary].filter(Boolean).join(', '));
    reportSheet({ ctx, request: from >= 0 ? textOf(all[from].msg) : '', result: answers.map((e) => textOf(e.msg)).filter(Boolean).join('\n\n'), error, steps });
  }
  const after = (entry) => sorted().filter((e) => !e.late && e.order > entry.order);
  function removeAll(gone) {
    for (const e of gone) if (entries.get(e.key) === e) drop(e);
  }
  async function regenerate(entry) {
    const all = sorted();
    const at = all.indexOf(entry);
    const from = all.findLastIndex((e, n) => n < at && isMessage(e) && e.msg.role === 'user');
    const gone = all.filter((e, n) => n > from && !e.late);
    const later = after(entry).some(isMessage);
    if (later && !(await ctx.confirm({ title: W.menu.againTitle, text: W.menu.againText, ok: W.menu.again, danger: true }))) return;
    const { run } = await api.chat.regenerate(entry.key);
    removeAll(gone);
    began(run);
  }
  /** Sends the words again from the same place; also the way back after a failed run. */
  async function resend(entry, text) {
    const gone = after(entry);
    if (!text) { // only files or a text of others: there are no words to change
      const { run } = await api.chat.regenerate(entry.key);
      removeAll(gone);
      return began(run);
    }
    const { message, run } = await api.chat.edit(entry.key, text);
    removeAll(gone);
    addMessage({ ...entry.msg, ...message, text });
    return began(run);
  }
  function messageMenu(entry) {
    const { msg } = entry;
    const mine = msg.role === 'user';
    const saved = msg.status !== 'queued';
    menuSheet({
      title: W.menu.message,
      items: [
        { icon: 'copy', label: W.menu.copy, onClick: () => copy(textOf(msg) || outsideOf(msg)) },
        full && mine && saved && !pageOf() && !conversation?.read_only && msg.origin === 'owner' && { icon: 'pen', label: W.menu.edit, onClick: async () => {
          const text = await askText({ title: W.menu.editTitle, text: W.menu.editText, label: W.menu.editLabel, value: textOf(msg), ok: W.menu.editSend, multiline: true, maxlength: 20000 });
          if (text) await resend(entry, text);
        } },
        full && !mine && saved && !pageOf() && !conversation?.read_only && { icon: 're', label: W.menu.again, onClick: () => regenerate(entry) },
        full && saved && { icon: 'fork', label: W.menu.fork, hint: W.menu.forkHint, onClick: async () => {
          const { conversation: next } = await api.conversations.fork(cid, entry.key);
          ctx.navigate(`#/chat/${encodeURIComponent(next.id)}`);
          ctx.toast(W.menu.forked);
        } },
      ],
    });
  }

  // ---- what the owner writes ----
  function paintLocal(item) {
    let entry = entries.get(item.key);
    if (!entry) entry = put({ key: item.key, kind: 'local', created: item.at, late: active().length ? 1 : 0, el: h('div', { class: 'mw u new' }) });
    const stuck = item.state === 'failed';
    const caption = stuck ? [item.doubt ? W.status.unknown : W.status.failed, item.error].filter(Boolean).join(' ') : item.state === 'waiting' ? W.status.waiting : W.status.sending;
    const small = (label, fn) => h('button', { type: 'button', style: { textDecoration: 'underline', minHeight: '36px' }, onClick: fn }, label);
    entry.el.replaceChildren(...ownerBubble(item.text, [quoteBox(item.outside), filesBox(item.files)], {
      faint: true, caption,
      tools: item.state === 'sending' ? null : [small(W.retry, () => outbox.retry(item)), small(W.discard, () => { composer.fill(item.text); composer.quote(item.outside); outbox.drop(item); })],
    }));
  }
  function onOutbox(item, result) {
    if (item.conversation_id !== cid) return;
    if (!item.over) paintLocal(item);
    else {
      const local = entries.get(item.key);
      if (local) drop(local);
      if (item.page && result?.run && !result.message && !entries.has(`wait_${result.run.id}`)) {
        addMessage({ id: `wait_${result.run.id}`, conversation_id: cid, role: 'user', origin: 'owner', status: 'queued', text: item.text, created_at: item.at }, { late: 1 });
        began(result.run);
      }
      if (result?.message) {
        const late = result.queued || result.message.status === 'queued' ? 1 : 0;
        if (!entries.has(result.message.id)) addMessage({ origin: 'owner', role: 'user', ...result.message, text: result.message.text ?? item.text }, { late, order: late ? undefined : local?.order });
        if (result.run) began(result.run);
      }
    }
    layout();
  }
  function send(text, sent = [], effort, outside = '') {
    const known = [...entries.values()].filter((e) => isMessage(e) && e.msg.role === 'user').map((e) => e.key);
    speaker.stop();
    stick = true;
    const page = pageOf();
    outbox.add({ conversation_id: cid, text, outside, files: sent, effort, known, ...(page && { page: { id: page, mode: pageMode, key: crypto.randomUUID() } }) });
    toEnd(true);
  }
  async function stop() {
    if (stopping) return;
    stopping = true;
    composer.setBusy(true);
    try {
      const { run } = await api.chat.stop(cid);
      if (run) onRun(run.id, run.status, run);
      else {
        runs.clear();
        endSteps(null, 'stopped');
      }
      soon('tail', 400, refreshTail);
    } catch (e) {
      if (e?.status !== 401) ctx.toast(e?.code === 'offline' ? W.stopFailed : errorText(e), 'error');
    } finally {
      stopping = false;
      layout();
    }
  }

  // ---- runs and their steps ----
  function began(run) {
    if (!run?.id) return;
    if (!runs.has(run.id) || !OVER.includes(runs.get(run.id).status)) runs.set(run.id, { status: run.status, kind: run.kind });
    layout();
  }
  function onRun(id, status, more = {}) {
    const old = runs.get(id);
    if (old && OVER.includes(old.status)) return; // a late answer of a request must not wake a finished run
    runs.set(id, { ...old, ...(more.kind ? { kind: more.kind } : {}), status });
    if (!OVER.includes(status)) return;
    if (entries.has(`wait_${id}`)) drop(entries.get(`wait_${id}`));
    if (!active().length) entries.get('live')?.el.card.setLive(false);
    endSteps(id, status);
    if (status === 'failed') void explain(id);
    soon('tail', 500, refreshTail);
  }
  /** Nothing goes on after the end of the run: half-written words and open steps say so. */
  function endSteps(runId, status) {
    for (const e of streaming()) {
      if (runId && e.msg.run_id && e.msg.run_id !== runId) continue;
      e.msg.status = status === 'done' ? 'complete' : status === 'failed' ? 'error' : 'stopped';
      paint(e);
    }
    let unknown = false;
    for (const { card, run } of cards()) {
      if (!['running', 'waiting'].includes(card.state) || (runId && run && run !== runId)) continue;
      card.setState(status === 'stopped' ? 'stopped' : 'past');
      unknown = true;
    }
    if (unknown && runId && status !== 'stopped') soon(`act:${runId}`, 700, () => loadActivity(runId, true).catch(() => {}));
  }
  async function explain(runId) {
    let error = null;
    try {
      const answer = await api.conversations.get(cid);
      error = answer.runs?.find((r) => r.id === runId)?.error;
    } catch {
      // the card says only that it failed
    }
    if (!dead) failCard(runId, error?.code);
  }
  function failCard(runId, code) {
    if (entries.has(`fail:${runId}`)) return;
    const last = sorted().findLast((e) => isMessage(e) && e.msg.role === 'user' && e.msg.origin === 'owner' && !e.late);
    const card = h('article', { class: 'card', role: 'alert' }, h('div', { class: 'kt' }, h('span', { class: 'ic' }, icon('warn')), h('span', null, h('b', null, W.failed.title), h('small', null, own(W.failed.codes, code) || W.failed.text))),
      full ? h('div', { class: 'btns' }, last ? button({ label: W.failed.again, icon: 're', kind: 'primary', onClick: () => (pageOf() ? send(textOf(last.msg)) : resend(last, textOf(last.msg))) }) : null,
        button({ label: W.report.offer, icon: 'pen', onClick: () => report(null, [own(W.failed.codes, code) || W.failed.title, code].filter(Boolean).join(' · ')) })) : null);
    put({ key: `fail:${runId}`, kind: 'fail', el: h('div', { class: 'mw a' }, card), created: new Date().toISOString() });
    layout();
  }

  const isStep = (a) => a.tool && (a.type === 'tool_call' || (a.type === 'rule_decision' && a.decision === 'deny') || a.type === 'error');
  /** The log has no id of the call, so entries go to the cards of the same tool in the order they happened. */
  function matchEntry(entry) {
    if (!isStep(entry)) return false;
    const taken = cards().some(({ card }) => card.entry?.id === entry.id);
    const free = !taken && cards().find(({ card, run }) => card.tool === entry.tool && !card.entry && (!run || !entry.run_id || run === entry.run_id));
    if (free) {
      free.card.setEntry(entry);
      needApp(entry);
      const shot = entry.result?.data?.screenshot_file_id;
      if (shot && active().length) showScreen({ computer_id: entries.get('live')?.el.card.computer || 'cloud', file_id: shot, url: entry.result.data.url, at: entry.at });
    }
    return Boolean(free);
  }

  // ---- an app that is missing ----
  /** A step failed. When nothing is connected for it, the owner can connect right here; what goes on afterwards is again up to the owner. */
  function needApp(entry) {
    const area = full ? missingArea(entry) : null;
    const key = `connect:${area}`;
    const latest = sorted().findLast((e) => isMessage(e) && e.msg.role === 'assistant' && e.msg.run_id)?.msg.run_id;
    if (!area || entries.has(key) || (entry.run_id && latest && entry.run_id !== latest)) return;
    addCard(key, 'connect', connectCard({ api, bus, area, agentName: agentName(), onContinue: () => { drop(entries.get(key)); send(W.connect.message); }, onStale: () => { if (!dead && entries.has(key)) drop(entries.get(key)); }, onChange: () => layout() }));
    layout();
  }

  // ---- the browser, while Kapka works in it ----
  function showScreen(shot) {
    if (!full || dead) return;
    let entry = entries.get('live');
    if (!entry) {
      const card = livePicture({ api, agentName: agentName(), tz, onShow: () => { entry.el.hidden = false; layout(); } });
      addCard('live', 'live', card);
      entry = entries.get('live');
      entry.el.hidden = true; // until the first picture is here
    }
    const run = [...runs].findLast(([, r]) => !OVER.includes(r.status))?.[0];
    if (run && entry.run !== run) Object.assign(entry, { run, order: (top += 1) }); // new work: the picture comes down to it
    entry.el.card.setLive(active().length > 0);
    void entry.el.card.show(shot);
  }
  /** Only the server knows whose picture it is: two conversations can work at once, so nothing is guessed here. */
  const isOurs = (d) => d.conversation_id === cid;
  function loadActivity(runId, again) {
    if (!runId || !full) return Promise.resolve();
    if (again) activityAsked.delete(runId);
    if (!activityAsked.has(runId)) {
      activityAsked.set(runId, api.runs.get(runId).then(({ activity = [] }) => {
        for (const a of [...activity].sort((x, y) => String(x.at).localeCompare(String(y.at)))) matchEntry(a);
      }).catch((e) => { activityAsked.delete(runId); throw e; }));
    }
    return activityAsked.get(runId);
  }

  // ---- cards between the messages ----
  function addCard(key, kind, node, created, order) {
    put({ key, kind, el: h('div', { class: 'mw a' }, h('div', { class: 'm a k' }, node)), created: created || new Date().toISOString(), order });
    Object.defineProperties(entries.get(key).el, { approval: { get: () => node.approval }, request: { get: () => node.request }, card: { value: node } });
  }
  function onApproval(a, order) {
    if (a.conversation_id !== cid) return;
    const known = entries.get(a.id);
    if (known) known.el.card.update(a);
    else {
      addCard(a.id, 'approval', approvalCard({ approval: a, api, tz, compact: true, embed: ctx.mode === 'embed', paused: state.get('agent')?.state === 'paused', onChange: () => layout() }), a.created_at, order);
      if (a.status === 'pending') stepOf(a.tool_use_id)?.setState('waiting');
    }
  }
  /** Every file that was made here stands in the conversation with its content and a button to keep it; nobody has to ask for it. */
  const isMade = (f) => f.origin === 'agent' || (f.origin === 'computer' && !/^(screen|browser)\.png$/.test(f.name || ''));
  const onFile = (f) => {
    if (!isMade(f) || entries.has(`file:${f.id}`)) return;
    // right under the step that made it, also when the words after it came first
    const maker = [...entries.values()].filter((e) => isMessage(e) && !e.late && e.created <= f.created_at && [...e.cards.values()].some((c) => /^(file_|cloud_)/.test(c.tool))).sort((a, b) => a.order - b.order).at(-1);
    addCard(`file:${f.id}`, 'file', fileCard({ file: f, api }), f.created_at, maker && maker.order + 0.4);
  };
  const madeFiles = () => api.files.list({ conversation_id: cid, limit: 50 }).then((x) => x.items.filter(isMade), () => []);
  async function newFiles() {
    const items = await madeFiles();
    if (dead) return;
    const from = entries.size ? sorted()[0].created : '';
    items.filter((f) => f.created_at >= from).reverse().forEach(onFile);
    layout();
  }
  const stepOf = (id) => (id ? cards().find(({ entry }) => entry.cards.has(id))?.entry.cards.get(id) : null);
  function onSignin(r, order) {
    if (r.conversation_id !== cid) return;
    const known = entries.get(r.id);
    if (known) known.el.card.update(r);
    else addCard(r.id, 'signin', signinCard({ request: r, api, agentName: agentName(), tz, compact: true, computerHref: r.computer_id ? `#/computer/${encodeURIComponent(r.computer_id)}` : undefined, onChange: () => layout() }), r.created_at, order);
  }
  function onTask(task, order) {
    const key = `task:${task.id}`;
    const known = entries.get(key);
    if (!known) {
      if (task.conversation_id === cid || task.created_by !== 'agent') return;
      const made = cards().find(({ card, entry }) => ['task_create', 'task_delegate'].includes(card.tool) && (entry.msg.content || []).some((b) => b?.name === card.tool && b.input?.title === task.title));
      if (!(task.parent_run_id && runs.has(task.parent_run_id)) && !made) return;
    }
    const node = h('article', null, h('a', { class: 'kt', href: `#/tasks/${encodeURIComponent(task.id)}` }, h('span', { class: 'ic' }, icon('act')),
      h('span', null, h('b', null, task.title), h('small', null, task.progress?.summary || W.taskCard.open)), badge({ text: own(W.tasks.status, task.status) || '', kind: own(TASK_KIND, task.status) }), icon('go')));
    if (known) known.el.firstElementChild.replaceChildren(node);
    else addCard(key, 'task', node, task.created_at, order);
  }

  // ---- suggestions ----
  async function loadSuggestions() {
    if (!full || compact) return;
    const { items } = await api.suggestions.list({ status: 'new', limit: 10 }).catch(() => ({ items: null }));
    if (items && !dead) drawSuggestions(items);
  }
  function drawSuggestions(items) {
    if (!items.length) return strip.replaceChildren();
    const open = strip.querySelector('details')?.open || false;
    const answer = async (s, call, text) => {
      const result = await call();
      ctx.toast(text);
      drawSuggestions(items.filter((x) => x !== s));
      return result;
    };
    const accept = async (s) => {
      let result;
      try {
        result = await answer(s, () => api.suggestions.accept(s.id, {}), W.suggestions.accepted);
      } catch (e) {
        if (e?.code !== 'needs_approval') throw e;
        const sure = await ctx.confirm({ title: W.suggestions.confirmTitle, text: W.suggestions.confirmText(s.title), ok: W.suggestions.confirmOk });
        if (sure) result = await answer(s, () => api.suggestions.accept(s.id, { confirm: true }), W.suggestions.accepted);
      }
      if (result?.created?.task) ctx.navigate(`#/tasks/${encodeURIComponent(result.created.task.id)}`);
    };
    strip.replaceChildren(h('details', { class: 'grp', open, style: { ...COLUMN, marginBottom: '0' } }, h('summary', { class: 'row s' }, icon('spark'), h('span', null, h('b', null, W.suggestions.title(items.length))), icon('chev')),
      h('div', { class: 'ab scr', style: { maxHeight: '42vh' } }, h('p', { class: 'txt' }, W.suggestions.hint), items.map((s) => h('article', { class: 'card' },
        h('div', { class: 'kt' }, h('span', null, h('b', null, s.title)), s.proposed?.kind ? badge({ text: own(W.suggestions.kinds, s.proposed.kind) || '' }) : null),
        h('div', { class: 'cc' }, s.body, s.why ? h('p', { class: 'txt' }, `${W.suggestions.why}: ${s.why}`) : null,
          s.sources?.length ? h('p', { class: 'txt' }, `${W.suggestions.sources}: `, s.sources.map((x, n) => [n ? ', ' : '', safeUrl(x.ref) ? h('a', { href: safeUrl(x.ref), target: '_blank', rel: 'noopener noreferrer' }, x.label) : x.label])) : null),
        h('div', { class: 'btns' }, button({ label: W.suggestions.accept, kind: 'primary', onClick: () => accept(s) }),
          button({ label: W.suggestions.snooze, onClick: () => answer(s, () => api.suggestions.snooze(s.id, new Date(Date.now() + 86_400_000).toISOString()), W.suggestions.snoozed) }),
          button({ label: W.suggestions.dismiss, kind: 'quiet', onClick: () => answer(s, () => api.suggestions.dismiss(s.id), W.suggestions.dismissed) })))))));
    return undefined;
  }

  // ---- live events ----
  const mine = (d) => d?.conversation_id === cid;
  const startLiveMessage = (id) => entries.get(id) || addMessage({ id, conversation_id: cid, role: 'assistant', origin: 'agent', status: 'streaming', content: [], run_id: [...runs].findLast(([, r]) => !OVER.includes(r.status))?.[0] }, { fresh: true });
  const handlers = {
    'message.start': (d) => {
      if (!mine(d) || d.role !== 'assistant') return;
      // the next step has begun, so the ones before it are over
      for (const { card } of cards()) if (card.state === 'running') card.setState('past');
      startLiveMessage(d.message_id);
      if ([...entries.values()].some((e) => isMessage(e) && e.late)) soon('tail', 300, refreshTail);
      layout();
    },
    'message.delta': (d) => {
      if (!mine(d) || typeof d.text !== 'string') return;
      const entry = startLiveMessage(d.message_id);
      if (entry.msg.status !== 'streaming') return; // a late piece after the end
      if (entry.parts.at(-1)?.type === 'text') entry.parts.at(-1).text += d.text;
      else entry.parts.push({ type: 'text', text: d.text });
      if (timers.has('paint')) return;
      timers.set('paint', wait(entry.parts.at(-1).text.length > 12_000 ? PAINT_MS * 4 : PAINT_MS, () => {
        timers.delete('paint');
        if (dead) return;
        for (const e of streaming()) paint(e);
        layout();
        if (!stick) showJump(W.fresh);
      }));
    },
    'message.block': (d) => {
      if (!mine(d) || !d.block) return;
      const entry = startLiveMessage(d.message_id);
      if (d.block.type === 'sources') entry.msg.sources = d.block.sources || d.block.items || [];
      else if (['tool_use', 'server_tool_use'].includes(d.block.type)) {
        const known = entry.cards.size;
        const card = stepCard(entry, d.block, 'running');
        if (card && entry.cards.size > known) entry.parts.push({ type: 'tool', card });
      }
      paint(entry);
      layout();
    },
    'message.done': (d) => {
      const msg = d.message;
      if ((d.conversation_id || msg?.conversation_id) !== cid || !visible(msg)) return;
      if (msg.role === 'user' && !entries.has(msg.id) && outbox.adopt({ conversation_id: cid, ...msg })) return;
      const streamed = entries.get(msg.id)?.msg.status === 'streaming';
      const entry = addMessage(msg, { fresh: true });
      if (msg.role === 'assistant') {
        // the called tools start only now
        if (streamed && active().length) for (const card of entry.cards.values()) if (card.state === 'past' && !card.entry) card.setState('running');
        const text = textOf(msg);
        if (text) voiceLine.textContent = `${agentName()}: ${text.slice(0, 600)}`;
      }
      layout();
      if (!stick && msg.role === 'assistant') showJump(W.fresh);
    },
    'message.queued': (d) => {
      if (!mine(d) || !visible(d.message)) return;
      if (!entries.has(d.message.id) && outbox.adopt({ conversation_id: cid, ...d.message, status: 'queued' })) return;
      addMessage({ ...d.message, status: 'queued' }, { late: 1 });
      layout();
    },
    'run.started': (d) => {
      if (!mine(d)) return;
      onRun(d.run_id, 'running', d);
      layout();
    },
    'run.status': (d) => {
      if (!runs.has(d.run_id)) return;
      onRun(d.run_id, d.status);
      layout();
    },
    'run.done': (d) => {
      if (!runs.has(d.run_id)) return;
      onRun(d.run_id, d.status);
      layout();
      soon('files', 60, newFiles);
    },
    'approval.created': (d) => { if (d.approval) { onApproval(d.approval); layout(); } },
    'approval.decided': (d) => {
      const known = entries.get(d.approval_id);
      if (!known) return;
      known.el.card.update({ status: d.status, decision_scope: d.decision_scope, answer: d.answer });
      const step = stepOf(known.el.approval.tool_use_id);
      if (step?.state === 'waiting') step.setState(d.status === 'approved' ? 'running' : d.status === 'denied' ? 'denied' : 'past');
      layout();
    },
    'computer.screen': (d) => { if (d.file_id && active().length && isOurs(d)) showScreen(d); },
    'computer.control': (d) => { const card = entries.get('live')?.el.card; if (card && d.computer_id === card.computer) card.setPrivate(d.control === 'owner'); },
    'signin.requested': (d) => { if (d.request) { onSignin(d.request); layout(); } },
    'signin.updated': (d) => { if (d.request) { onSignin(d.request); layout(); } },
    'suggestion.created': () => soon('suggestions', 300, loadSuggestions),
    'task.updated': (d) => { if (d.task) { onTask(d.task); layout(); } },
    'activity.appended': (d) => { if (d.entry && (mine(d.entry) || runs.has(d.entry.run_id)) && matchEntry(d.entry)) layout(); if (d.entry && mine(d.entry) && /^(file_|cloud_run|cloud_file)/.test(d.entry.tool || '')) soon('files', 60, newFiles); },
    'conversation.updated': (d) => {
      if (d.conversation?.id !== cid) return;
      conversation = { ...conversation, ...d.conversation };
      onConversation?.(conversation);
    },
    'reset': () => { if (entries.has('live')) drop(entries.get('live')); },
  };
  const off = Object.entries(handlers).map(([type, fn]) => bus.on(type, (d) => { if (loaded) fn(d); else early.push(() => fn(d)); }));
  off.push(outbox.listen(onOutbox));
  off.push(state.subscribe('hero', (m) => { face.setState(m); ideas?.[0].setState(m); }));
  off.push(state.subscribe('agent', (a) => { face.setLook(lookOf(a)); ideas?.[0].setLook(lookOf(a)); composer.name(); }));
  off.push(state.subscribe('lost', layout));
  let wasOnline = state.get('connection') !== 'offline';
  off.push(state.subscribe('connection', (s) => {
    // words that were spoken while there was no connection are fetched, not guessed
    if (s === 'online' && !wasOnline && loaded) soon('tail', 200, refreshTail);
    wasOnline = s === 'online';
  }));

  // ---- loading ----
  const bySeq = (a, b) => (a.seq ?? Infinity) - (b.seq ?? Infinity) || String(a.created_at).localeCompare(String(b.created_at));
  async function load() {
    const [info, page, waiting, decided, signins] = await Promise.all([
      api.conversations.get(cid), api.conversations.messages(cid, { limit: 50 }),
      api.approvals.list({ status: 'pending', limit: 100 }).catch(() => ({ items: [] })),
      api.approvals.list({ limit: 100 }).catch(() => ({ items: [] })),
      full ? api.signin.list({ status: 'pending' }).catch(() => ({ items: [] })) : { items: [] },
    ]);
    if (dead) return;
    conversation = info.conversation;
    for (const r of info.runs || []) runs.set(r.id, { status: r.status, kind: r.kind });
    if (conversation.active_run_id && !runs.has(conversation.active_run_id)) runs.set(conversation.active_run_id, { status: 'running' });
    cursor = page.next_cursor;
    const messages = page.items.filter(visible).sort(bySeq);
    const approvals = new Map([...decided.items, ...waiting.items].filter((a) => a.conversation_id === cid).map((a) => [a.id, a]));
    const oldest = cursor ? messages[0]?.created_at || '' : ''; // an older card belongs to a page that is not loaded
    const rows = [
      ...messages.map((m) => ({ at: m.created_at, add: () => addMessage(m, { late: m.status === 'queued' ? 1 : 0 }) })),
      ...[...approvals.values()].filter((a) => a.status === 'pending' || a.created_at >= oldest).map((a) => ({ at: a.created_at, add: () => onApproval(a) })),
      ...signins.items.map((r) => ({ at: r.created_at, add: () => onSignin(r) })),
      ...(await madeFiles()).filter((f) => f.created_at >= oldest).map((f) => ({ at: f.created_at, add: () => onFile(f) })),
    ];
    rows.map((r, n) => ({ ...r, n })).sort((a, b) => String(a.at).localeCompare(String(b.at)) || a.n - b.n).forEach((r) => r.add());
    for (const e of streaming()) {
      const run = runs.get(e.msg.run_id);
      if (run ? OVER.includes(run.status) : !active().length) { e.msg.status = 'stopped'; paint(e); }
    }
    for (const item of outbox.of(cid)) paintLocal(item);
    loaded = true;
    const missed = early;
    early = [];
    missed.forEach((fn) => fn());
    onConversation?.(conversation);
    layout();
    toEnd(true);
    if (conversation.read_only) composer.el.replaceChildren(h('p', { class: 'note' }, W.readOnly.replace('{fork}', W.menu.fork)));
    else composer.enable();
    if (pageOf()) {
      const hint = h('small', { class: 'txt', style: { display: 'block', margin: '-8px 10px 8px' } }, W.page.hints[pageMode]);
      slot.before(h('div', { style: { ...COLUMN, flex: 'none', padding: '6px 2px 0' } }, tabs({ label: W.page.label, active: pageMode, items: Object.entries(W.page.modes).map(([id, label]) => ({ id, label })), onChange: (id) => { pageMode = id; hint.textContent = W.page.hints[id]; } }), hint));
    }
    void loadSuggestions();
    const last = info.runs?.[0];
    const newest = sorted().findLast(isMessage);
    if (last?.status === 'failed' && (!newest || newest.msg.run_id === last.id || newest.msg.role === 'user')) failCard(last.id, last.error?.code);
    void fillSteps();
  }
  /** No connection at the first look: the screen stays, says so, and fills itself when the server answers. */
  async function open() {
    for (;;) {
      try {
        return await load();
      } catch (e) {
        if (dead) return undefined;
        if (!['offline', 'timeout'].includes(e?.code)) throw e;
        msgs.replaceChildren(h('div', { class: 'day', role: 'status' }, errorText(e)));
        await new Promise((resolve) => { wait(3000, resolve); });
        if (dead) return undefined;
      }
    }
  }
  /** After the first look: how the latest steps ended, and the tasks that were made here. */
  async function fillSteps() {
    if (!full) return;
    const ids = [...new Set(cards().filter(({ card }) => !card.entry).map(({ run }) => run).filter(Boolean))].slice(-3);
    await Promise.allSettled(ids.map((id) => loadActivity(id)));
    if (dead) return;
    if (cards().some(({ card }) => ['task_create', 'task_delegate'].includes(card.tool))) {
      const { items } = await api.tasks.list({ limit: 100 }).catch(() => ({ items: [] }));
      if (dead) return;
      for (const t of items) {
        const maker = [...entries.values()].find((e) => isMessage(e) && (e.msg.content || []).some((b) => ['task_create', 'task_delegate'].includes(b?.name) && b.input?.title === t.title));
        if (maker) onTask(t, maker.order + 0.5);
      }
    }
    layout();
  }

  /** The newest messages as the server has them: after a lost connection, at the end of a run, when queued words were taken. */
  async function refreshTail() {
    const began_ = Date.now();
    let page;
    try {
      page = await api.conversations.messages(cid, { limit: 30 });
    } catch {
      return; // the next event or connection tries again
    }
    if (dead) return;
    const rows = page.items.filter(visible).sort(bySeq);
    for (const msg of rows) {
      const known = entries.get(msg.id);
      if (known) {
        if (msg.status === 'streaming' && known.msg.status !== 'streaming') continue; // we already know more
        const taken = known.late && msg.status !== 'queued';
        if (taken || msg.status !== known.msg.status || (msg.status !== 'streaming' && textOf(msg) !== textOf(known.msg)) || (msg.seq && !known.msg.seq)) addMessage(msg, { late: msg.status === 'queued' ? 1 : 0 });
        continue;
      }
      if (msg.role === 'user' && outbox.adopt({ conversation_id: cid, ...msg })) continue;
      // an answer that is still being written has no number yet, and it is the newest
      const next = sorted().find((e) => isMessage(e) && !e.late && msg.seq && (e.msg.seq > msg.seq || (!e.msg.seq && e.msg.status === 'streaming')));
      const prev = next && sorted().findLast((e) => !e.late && e.order < next.order);
      addMessage(msg, { late: msg.status === 'queued' ? 1 : 0, order: next ? ((prev?.order ?? next.order - 1) + next.order) / 2 : undefined });
    }
    // removed on another screen
    const first = rows.find((m) => m.seq)?.seq;
    const ids = new Set(rows.map((m) => m.id));
    if (first) for (const e of [...entries.values()]) if (isMessage(e) && e.msg.seq >= first && !ids.has(e.key) && e.touched < began_) drop(e);
    layout();
  }

  async function loadOlder() {
    if (older || !cursor || !loaded) return;
    older = true;
    const oldest = Math.min(...[...entries.values()].filter((e) => isMessage(e) && e.msg.seq).map((e) => e.msg.seq));
    const note = h('div', { class: 'day' }, W.older);
    msgs.prepend(note);
    try {
      const page = await api.conversations.messages(cid, { before_seq: oldest, limit: 50 });
      if (dead) return;
      const height = scroller.scrollHeight - scroller.scrollTop;
      const rows = page.items.filter((m) => visible(m) && !entries.has(m.id)).sort(bySeq);
      for (const m of rows.reverse()) addMessage(m, { order: (bottom -= 1) });
      cursor = page.next_cursor;
      note.remove();
      stick = false;
      layout();
      scroller.scrollTop = scroller.scrollHeight - height; // the text under the eyes does not move
    } catch {
      note.textContent = W.olderFailed;
      await new Promise((resolve) => { wait(3000, resolve); });
    } finally {
      note.remove();
      older = false;
    }
  }

  // ---- the place for writing ----
  function createComposer() {
    const draft = draftOf(cid);
    if (state.get('draftText')) { draft.text = state.get('draftText'); state.set('draftText', null); }
    let busy = false;
    let ready = false;
    const input = h('textarea', { class: 'q', rows: 1, 'aria-label': W.placeholder(agentName()), placeholder: W.placeholder(agentName()), maxlength: 20000, enterkeyhint: 'send', value: draft.text });
    const picker = h('input', { type: 'file', multiple: true, hidden: true, accept: FILE_TYPES.map((x) => `.${x}`).join(',') });
    const row = h('div', { class: 'att' });
    const round = (name, label, cls, fn) => h('button', { type: 'button', class: `ib ${cls}`.trim(), 'aria-label': label, title: label, onClick: fn }, icon(name));
    const mic = round('mic', W.dictate, '', () => toggleMic());
    const stopButton = round('stop', W.stop, 'go', stop);
    const go = round('send', W.send, 'go', submit);
    const call = round('wave', W.call, 'go vo', () => ctx.navigate('#/call'));
    const voice = createVoiceNote({
      onState: (s) => {
        const on = s !== 'off';
        box.classList.toggle('rec', on);
        state.set('listening', s === 'recording');
        if (!on) mic.focus({ preventScroll: true });
      },
      onText: (text, { send: now }) => {
        input.value = `${input.value}${input.value && !/\s$/.test(input.value) ? ' ' : ''}${text}`;
        changed();
        input.focus();
        if (now && !busy) submit();
      },
      onError: (text) => ctx.toast(text, 'error'),
    });
    const box = h('div', { class: 'box' }, row, input, mic, stopButton, go, call, voice.el);
    const plus = iconButton({ icon: 'plus', label: W.add, onClick: openAdd });
    const takesFiles = () => full && !pageOf(); // the talk beside a page is only words
    let checking = false;
    const note = h('p', { class: 'note' }, W.note(agentName()));
    const root = h('div', { class: 'composer' }, jump, h('div', { class: 'cmp' }, plus, box, picker), note);
    const dictation = createDictation({
      continuous: true,
      onInterim: (text) => { input.setAttribute('placeholder', text || W.listening); },
      onFinal: (text) => { input.value = `${input.value}${input.value && !/\s$/.test(input.value) ? ' ' : ''}${text}`; changed(); },
      onState: (on) => {
        state.set('listening', on);
        mic.classList.toggle('on', on);
        mic.setAttribute('aria-label', on ? W.dictateStop : W.dictate);
        mic.setAttribute('aria-pressed', String(on));
        input.setAttribute('placeholder', on ? W.listening : W.placeholder(agentName()));
      },
      onError: (text) => ctx.toast(text, 'error'),
    });
    // с Onyx: гласово съобщение с вълна; без него диктува браузърът
    const toggleMic = () => (dictation.on ? dictation.stop() : now('dictation') && canRecord() ? voice.start() : dictation.start());

    function changed() {
      draft.text = input.value;
      input.style.height = 'auto';
      input.style.height = `${Math.max(44, Math.min(150, input.scrollHeight || 44))}px`;
      buttons();
    }
    function buttons() {
      const something = Boolean(input.value.trim() || draft.files.length || draft.outside);
      mic.hidden = !voiceOn() || !canDictate();
      stopButton.hidden = !busy;
      stopButton.disabled = stopping;
      stopButton.classList.toggle('go', !something);
      const canCall = full && !compact && voiceOn();
      call.hidden = busy || something || !canCall;
      go.hidden = something ? false : busy || canCall;
      go.disabled = !ready || !something;
    }
    function drawFiles() {
      row.replaceChildren(...[
        draft.effort ? chip({ label: `${W.effort}: ${W.efforts[draft.effort]}`, icon: 'tune', onRemove: () => { draft.effort = ''; drawFiles(); } }) : null,
        draft.outside ? h('span', { title: W.outside.hint }, chip({ label: `${W.outside.title}: ${draft.outside.replace(/\s+/g, ' ').slice(0, 60)}`, icon: 'share', onRemove: () => { draft.outside = ''; drawFiles(); } })) : null,
        ...draft.files.map((f) => {
          const c = chip({ label: f.state === 'done' ? f.name : `${f.name}, ${f.state === 'failed' ? W.file.failed : W.file.uploading}`, icon: f.state === 'failed' ? 'warn' : /^image\//.test(f.file.type) ? 'pic' : 'file', onRemove: () => removeFile(f) });
          if (f.state === 'failed') c.insertBefore(h('button', { type: 'button', class: 'cx', 'aria-label': W.file.retry, title: W.file.retry, onClick: () => upload(f) }, icon('re')), c.lastElementChild);
          return c;
        }),
      ].filter(Boolean));
      buttons();
    }
    draft.painted = drawFiles;
    async function upload(f) {
      f.state = 'up';
      draft.painted?.();
      try {
        const { file } = await api.files.upload(f.file, { conversation_id: cid, ...(f.outside && { outside: true }) });
        if (f.gone) return void api.files.remove(file.id).catch(() => {}); // taken away while it was going up
        Object.assign(f, { state: 'done', id: file.id, mime: file.mime || f.file.type });
      } catch (e) {
        f.state = 'failed';
        if (e?.status !== 401 && !f.gone) ctx.toast(`${f.name}: ${errorText(e)}`, 'error');
      }
      draft.painted?.();
      return undefined;
    }
    function removeFile(f) {
      f.gone = true;
      draft.files = draft.files.filter((x) => x !== f);
      if (f.id) void api.files.remove(f.id).catch(() => {});
      drawFiles();
    }
    /** `outside`: they came from another app, so what is in them counts as outside text. */
    function addFiles(chosen, { outside = false } = {}) {
      if (!takesFiles()) return;
      for (const file of chosen) {
        const name = file.name || W.file.picture;
        const problem = file.size > MAX_FILE ? W.file.tooBig(name) : !file.size ? W.file.empty(name) : !FILE_TYPES.includes(name.split('.').pop().toLowerCase()) ? W.file.badType(name) : '';
        if (problem) ctx.toast(problem, 'error');
        else {
          const f = { file, name, outside, state: 'up' };
          draft.files.push(f);
          void upload(f);
        }
      }
      drawFiles();
    }
    function openAdd() {
      const start = draft.effort || state.get('settings')?.model?.effort_chat;
      const choice = tabs({ label: W.effort, active: Object.hasOwn(W.efforts, start || '') ? start : 'medium', items: Object.entries(W.efforts).map(([id, label]) => ({ id, label })), onChange: (id) => { draft.effort = id; drawFiles(); } });
      const s = sheet({
        title: W.addTitle,
        content: [
          full ? h('button', { class: 'row', type: 'button', onClick: () => { s.close(); picker.click(); } }, h('span', { class: 'ic' }, icon('file')), h('span', null, h('b', null, W.addFile), h('small', null, W.addFileHint))) : null,
          h('p', { class: 'sec' }, W.effort), choice, h('p', { class: 'txt' }, W.effortHint),
        ],
      });
    }
    function submit() {
      if (!beforeSend) return sendNow();
      if (checking || !ready || !input.value.trim()) return undefined;
      checking = true;
      return beforeSend().then((yes) => { if (yes && !dead) sendNow(); }).finally(() => { checking = false; });
    }
    function sendNow() {
      const text = input.value.trim();
      const { outside } = draft;
      if (!ready || (!text && !draft.files.length && !outside)) return;
      if (draft.files.some((f) => f.state === 'up')) return void ctx.toast(W.file.wait);
      if (draft.files.some((f) => f.state === 'failed')) return void ctx.toast(W.file.fix, 'error');
      const sent = draft.files.map((f) => ({ id: f.id, name: f.name, mime: f.mime }));
      dictation.stop();
      input.value = '';
      draft.files = [];
      draft.outside = '';
      drawFiles();
      changed();
      send(text, sent, draft.effort || undefined, outside);
      input.focus();
      return undefined;
    }
    input.addEventListener('input', changed);
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      submit();
    });
    input.addEventListener('paste', (e) => {
      const pasted = [...(e.clipboardData?.files || [])];
      if (!pasted.length || !takesFiles()) return;
      e.preventDefault();
      addFiles(pasted);
    });
    picker.addEventListener('change', () => { addFiles([...picker.files]); picker.value = ''; });
    const over = (on) => { note.textContent = on ? W.dropHere : W.note(agentName()); box.style.borderColor = on ? 'var(--el)' : ''; };
    el.addEventListener('dragover', (e) => { if (takesFiles() && [...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); over(true); } });
    el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) over(false); });
    el.addEventListener('drop', (e) => {
      if (!e.dataTransfer?.files?.length || !takesFiles()) return;
      e.preventDefault();
      over(false);
      addFiles([...e.dataTransfer.files]);
    });
    drawFiles();
    return {
      el: root,
      fill(text) {
        input.value = text;
        changed();
        input.focus();
        input.setSelectionRange?.(text.length, text.length);
      },
      setBusy(on) { busy = on; buttons(); },
      enable() { ready = true; plus.hidden = Boolean(pageOf()); changed(); },
      /** Text of somebody else that goes along in its own field, never among the words of the owner; it is sent only by the owner. */
      quote(text) {
        if (!text || !takesFiles()) return;
        draft.outside = [draft.outside, text].filter(Boolean).join('\n\n').slice(0, 20000);
        drawFiles();
        input.focus();
      },
      addFiles,
      focus() { input.focus(); },
      dictate() {
        if (!voiceOn() || !canDictate()) ctx.toast(C.common.voice.unsupported, 'error');
        else if (!dictation.on && !voice.on) void toggleMic();
      },
      name() {
        input.setAttribute('placeholder', W.placeholder(agentName()));
        input.setAttribute('aria-label', W.placeholder(agentName()));
        note.textContent = W.note(agentName());
      },
      stop() { dictation.stop(); voice.cancel(); state.set('listening', false); if (draft.painted === drawFiles) draft.painted = null; },
    };
  }

  msgs.append(h('div', { class: 'day' }, spinner()));
  return {
    el,
    ready: open(),
    conversation: () => conversation,
    offer: (node) => { slot.replaceChildren(...[node].filter(Boolean)); },
    quote: composer.quote, addFiles: composer.addFiles, dictate: composer.dictate, focus: composer.focus,
    messageCount: () => [...entries.values()].filter(isMessage).length,
    destroy() {
      dead = true;
      for (const t of timers.values()) clearTimeout(t);
      for (const e of entries.values()) e.el.card?.destroy?.();
      off.forEach((fn) => fn());
      sizes?.disconnect();
      speaker.stop();
      composer.stop();
      for (const address of files.values()) address.then((url) => URL.revokeObjectURL(url), () => {});
    },
  };
}

// ---- the list of conversations ----
let lastList = null; // shown at once when the screen is opened again
const titleOf = (c) => (c.kind === 'main' ? W.main : c.title || W.untitled);

/** The menu on the left: Ted, what is planned, the conversations. @param {{ctx:object, onPick?:()=>void}} o */
export function conversationList({ ctx, onPick = () => {}, onMore = null }) {
  const { api, bus, state } = ctx;
  const inChat = () => state.get('screen') === 'chat';
  const open = () => (inChat() ? state.get('conversation_id') : undefined);
  let items = lastList || [];
  let archived = false;
  let turn = 0;
  let timer = null;
  let dead = false;
  const results = h('div');
  const search = h('input', { type: 'search', placeholder: W.list.search, 'aria-label': W.list.search, onInput: () => { clearTimeout(timer); timer = wait(250, find); } });
  const finder = h('div', { class: 'sf', hidden: true }, icon('find'), search);
  const el = h('div', null,
    finder, results);
  const row = (c, sub, current = open()) => h('div', { class: `cr${c.id === current ? ' on' : ''}` },
    h('a', { href: c.kind === 'main' ? '#/chat' : `#/chat/${encodeURIComponent(c.id)}`, 'aria-current': c.id === current ? 'page' : null, onClick: onPick }, c.kind === 'main' ? icon('face') : c.pinned ? icon('pin') : c.temporary ? icon('ghost') : null, h('span', null, c.kind === 'main' ? state.get('agent')?.name || C.common.app : titleOf(c), sub ? h('small', { style: { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis' } }, sub) : null), c.active_run_id ? h('i', { class: 'bz', title: W.list.working }) : null),
    h('button', { class: 'cm', type: 'button', 'aria-label': `${W.manage.title}: ${titleOf(c)}`, onClick: () => manageMenu({ ctx, conversation: c, current: c.id === open(), changed: load }) }, icon('more')));
  const part = (title, rows) => (rows.length ? [title ? h('p', { class: 'sec' }, title) : null, h('div', null, rows)] : []);
  const failed = () => h('p', { class: 'txt' }, W.list.failed);

  function draw() {
    if (search.value.trim()) return;
    const main = items.filter((c) => c.kind === 'main');
    const rest = items.filter((c) => c.kind !== 'main');
    const of = (key) => rest.filter((c) => (key === 'pinned' ? c.pinned : !c.pinned && c.kind === key));
    const group = (key) => part(W.list.groups[key], of(key).map((c) => row(c)));
    const own = Object.keys(W.list.groups).filter((key) => !['pinned', 'chat'].includes(key)).flatMap(group);
    const wasOpen = results.querySelector('details.own:not(.pins)')?.open;
    const pinsOpen = results.querySelector('details.pins')?.open;
    const pinned = () => {
      const rows = of('pinned').map((c) => row(c));
      // много закачени се прибират под „Вижте всички“
      return rows.length > 3 ? [h('p', { class: 'sec' }, W.list.groups.pinned), h('details', { class: 'pins', open: Boolean(pinsOpen) }, h('summary', { class: 'row s' }, icon('chev'), h('span', null, W.list.all)), rows)] : part(W.list.groups.pinned, rows);
    };
    results.replaceChildren(...[
      ...(archived ? [] : [
        ...main.map((c) => row(c)),
        h('div', { class: `cr${state.get('screen') === 'schedule' ? ' on' : ''}` }, h('a', { href: '#/schedule', 'aria-current': state.get('screen') === 'schedule' ? 'page' : null, onClick: onPick }, icon('clock'), h('span', null, W.list.planned))),
        onMore ? h('button', { class: 'row s', type: 'button', onClick: onMore }, icon('four'), h('span', null, W.list.more)) : null,
      ]),
      ...pinned(), ...group('chat'),
      own.length ? h('details', { class: 'own', open: Boolean(wasOpen) }, h('summary', { class: 'sec' }, W.list.byTed(state.get('agent')?.name || C.common.app)), own) : null,
      archived && !rest.length ? h('p', { class: 'txt' }, W.list.noArchived) : null,
      archived ? null : h('button', { class: 'row s dim', type: 'button', onClick: () => { onPick(); return create(true); } }, icon('ghost'), h('span', null, W.list.temporary)),
      h('button', { class: 'row s dim', type: 'button', onClick: () => { archived = !archived; items = []; return load(); } }, icon(archived ? 'back' : 'box'), h('span', null, archived ? W.list.title : W.list.archived)),
    ].flat().filter(Boolean));
  }
  async function create(temporary) {
    const { conversation } = await api.conversations.create({ kind: 'chat', ...(temporary ? { temporary: true } : {}) });
    ctx.navigate(`#/chat/${encodeURIComponent(conversation.id)}`);
  }
  async function load() {
    const mine = ++turn;
    try {
      const answer = await api.conversations.list({ archived, limit: 100 });
      if (dead || mine !== turn) return;
      items = answer.items;
      if (!archived) lastList = items;
      draw();
    } catch (e) {
      if (!dead && mine === turn && !items.length && e?.status !== 401) results.replaceChildren(failed());
    }
  }
  async function find() {
    const q = search.value.trim();
    const mine = ++turn;
    if (!q) return void (items.length ? draw() : load());
    try {
      const found = await api.search.all(q, 20);
      if (dead || mine !== turn) return;
      const link = (href, i, title, sub) => h('a', { class: 'row s', href, onClick: onPick }, icon(i), h('span', null, title, sub ? h('small', { style: { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis' } }, sub) : null));
      const out = [
        ...part(W.list.results, (found.conversations || []).map((x) => row(x.conversation, x.snippet))),
        ...part(W.list.memories, (found.memories || []).map((m) => link(`#/memory?q=${encodeURIComponent(q)}`, 'brain', m.text))),
        ...part(W.list.pages, (found.pages || []).map((x) => link(`#/pages/${encodeURIComponent(x.page.id)}`, 'file', x.page.title, x.snippet))),
        ...part(W.list.files, (found.files || []).map((f) => h('button', { class: 'row s', type: 'button', 'aria-label': W.file.open(f.name), onClick: async () => saveFile(await api.files.blob(f.id), f.name) }, icon('down'), h('span', null, f.name)))),
      ];
      results.replaceChildren(...(out.length ? out.filter(Boolean) : [h('p', { class: 'txt' }, W.list.nothing)]));
    } catch (e) {
      if (!dead && mine === turn && e?.status !== 401) results.replaceChildren(failed());
    }
  }
  const later = () => { clearTimeout(timer); timer = wait(500, () => { if (!search.value.trim()) void load(); }); };
  const off = ['conversation.updated', 'run.started', 'run.done'].map((type) => bus.on(type, later));
  for (const key of ['conversation_id', 'screen', 'agent']) off.push(state.subscribe(key, () => { if (!search.value.trim()) draw(); }));
  if (items.length) draw();
  void load();
  const toggleSearch = () => {
    finder.hidden = !finder.hidden;
    if (!finder.hidden) search.focus();
    else if (search.value) { search.value = ''; void find(); }
  };
  return { el, load, toggleSearch, destroy() { dead = true; clearTimeout(timer); off.forEach((fn) => fn()); } };
}

/** Everything written in a conversation as one Markdown text. */
export async function exportMarkdown(api, conversation, agentName, tz) {
  const rows = [];
  let before;
  for (let page = 0; page < 200; page += 1) {
    const { items, next_cursor: more } = await api.conversations.messages(conversation.id, { limit: 100, ...(before ? { before_seq: before } : {}) });
    rows.push(...items);
    const lowest = Math.min(...items.map((m) => m.seq).filter(Number.isFinite));
    if (!more || !Number.isFinite(lowest) || lowest === before) break;
    before = lowest;
  }
  const seen = new Map(rows.filter((m) => m.text && !m.hidden).map((m) => [m.id, m]));
  const parts = [...seen.values()].sort((a, b) => (a.seq ?? Infinity) - (b.seq ?? Infinity)).map((m) => {
    const links = (m.sources || []).filter((s) => safeUrl(s.url)).map((s) => `- ${s.title || s.url}: ${s.url}`);
    return [W.exportWho(m.role === 'user' ? W.you : agentName, dateTime(m.created_at, { tz })), m.text, links.join('\n')].filter(Boolean).join('\n\n');
  });
  return `${W.exportHead(titleOf(conversation), dateTime(new Date().toISOString(), { tz }))}\n${parts.join('\n\n')}\n`;
}

function manageMenu({ ctx, conversation: c, current, changed }) {
  const { api } = ctx;
  const update = async (patch, text) => {
    await api.conversations.update(c.id, patch);
    if (text) ctx.toast(text);
    await changed?.();
  };
  const own_ = c.kind !== 'main';
  menuSheet({
    title: titleOf(c),
    items: [
      own_ && { icon: 'pen', label: W.manage.rename, onClick: async () => {
        const title = await askText({ title: W.manage.rename, label: W.manage.renameLabel, value: c.title, ok: C.common.actions.save, maxlength: 120 });
        if (title) await update({ title });
      } },
      own_ && { icon: 'pin', label: c.pinned ? W.manage.unpin : W.manage.pin, onClick: () => update({ pinned: !c.pinned }) },
      own_ && !c.read_only && { icon: 'box', label: c.archived ? W.manage.unarchive : W.manage.archive, onClick: async () => {
        await update({ archived: !c.archived }, c.archived ? W.manage.unarchived : W.manage.archived);
        if (current && !c.archived) ctx.navigate('#/chat');
      } },
      { icon: 'down', label: W.manage.export, onClick: async () => {
        const text = await exportMarkdown(api, c, ctx.state.get('agent')?.name || C.common.app, ctx.state.get('profile')?.timezone);
        saveFile(new Blob([text], { type: 'text/markdown;charset=utf-8' }), `${W.manage.exportName}-${dayKey(new Date().toISOString())}.md`);
      } },
      own_ && { icon: 'bin', label: W.manage.remove, onClick: async () => {
        if (!(await ctx.confirm({ title: W.manage.removeTitle, text: W.manage.removeText, ok: W.manage.remove, danger: true }))) return;
        await api.conversations.remove(c.id);
        ctx.toast(W.manage.removed);
        if (current) ctx.navigate('#/chat');
        await changed?.();
      } },
    ],
  });
}

// ---- the screen ----
let screen = null;

export async function mount(el, params, ctx) {
  const { api, state } = ctx;
  const full = ctx.mode !== 'embed';
  const cleanup = [];
  screen = { cleanup };
  const here = screen;
  el.classList.add('fill');
  let id = params.id || state.get('agent')?.main_conversation_id;
  if (!id) id = (await api.conversations.list({ kind: 'main', limit: 1 })).items[0]?.id;
  if (!id) id = (await api.conversations.create({ kind: 'chat' })).conversation.id;
  if (screen !== here) return;

  const temporary = h('p', { class: 'note', hidden: true }, W.temporary);

  const pane = chatPane({ ctx, conversationId: id, onConversation: (c) => {
    temporary.hidden = !c.temporary;
  } });
  cleanup.push(() => pane.destroy());
  pane.el.prepend(temporary);
  const row = h('div', { class: 'view', style: { flexDirection: 'row' } }, pane.el);
  el.append(row);

  state.set('conversation_id', id);
  cleanup.push(() => state.set('conversation_id', undefined));
  try {
    await pane.ready;
  } catch (e) {
    if (e?.status === 404 && screen === here && params.id) {
      ctx.toast(W.gone, 'error');
      ctx.navigate('#/chat');
      return;
    }
    throw e;
  }
  if (screen === here && full) await arrive({ pane, query: params.query || {}, ctx, alive: () => screen === here });
}

/** The owner came from the share menu of the phone or from a quick action of the icon. The address is cleaned, so a reload does not do it again. */
async function arrive({ pane, query, ctx, alive }) {
  const { shared, mode } = query;
  if (!shared && !mode) return;
  history.replaceState(null, '', location.hash.split('?')[0] || '#/chat');
  if (mode === 'write') pane.focus();
  if (mode === 'dictate') {
    // a browser gives the microphone only after a press on the page
    pane.offer(h('article', { class: 'card' }, h('div', { class: 'kt' }, h('span', { class: 'ic' }, icon('mic')), h('span', null, h('b', null, W.quick.dictateTitle), h('small', { style: { whiteSpace: 'normal' } }, W.quick.dictateText))),
      h('div', { class: 'btns' }, button({ label: W.quick.dictateGo, icon: 'mic', kind: 'primary', onClick: () => { pane.offer(null); pane.dictate(); } }))));
  }
  if (!shared) return;
  const got = shared === 'failed' ? null : await takeShared(shared);
  if (!alive()) return;
  if (!got || !(got.text || got.files.length || got.left)) return void ctx.toast(W.shared.failed, 'error');
  const done = () => { pane.offer(null); void dropShared(shared); };
  pane.offer(h('article', { class: 'card need', 'aria-label': W.shared.title },
    h('div', { class: 'kt' }, h('span', { class: 'ic' }, icon('share')), h('span', null, h('b', null, W.shared.title), h('small', { style: { whiteSpace: 'normal' } }, W.shared.text))),
    got.text ? h('div', { class: 'quote0', style: { maxHeight: '24vh', overflowY: 'auto' } }, got.text) : null,
    got.files.map((f) => h('p', { class: 'fl' }, icon(/^image\//.test(f.type) ? 'pic' : 'file'), h('span', { style: { overflowWrap: 'anywhere' } }, f.name))),
    got.left ? h('p', { class: 'txt' }, W.shared.left(got.left)) : null,
    h('div', { class: 'btns' }, button({ label: W.shared.use, icon: 'down', kind: 'primary', onClick: () => {
      if (got.text) pane.quote(got.text);
      if (got.files.length) pane.addFiles(got.files, { outside: true });
      done();
    } }), button({ label: W.shared.drop, onClick: done }))));
}

export function unmount() {
  const old = screen;
  screen = null;
  old?.cleanup.splice(0).forEach((fn) => fn());
}
