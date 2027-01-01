// Pages: Markdown documents of the owner and Kapka, with versions, comments, share links and automatic refresh.
// The text is stored and returned as plain text, never as HTML; the screens build it with the safe renderer.
import { KapkaError } from './errors.mjs';
import { EVENTS } from './events.mjs';
import { newId, randomToken } from './ids.mjs';
import { sha256Hex } from './secrets.mjs';
import { fromLocal, localParts, nowIso } from './time.mjs';

/** @typedef {import('./types.mjs').Page} Page */
/** @typedef {import('./types.mjs').PageVersion} PageVersion */
/** @typedef {import('./types.mjs').PageComment} PageComment */
/** @typedef {import('./types.mjs').PageShare} PageShare */
/** @typedef {import('./types.mjs').Schedule} Schedule */

const MAX_CONTENT = 200000;
const MAX_TITLE = 300;
const MAX_COMMENT = 5000;
const MAX_QUOTE = 2000;
const MAX_EDITS = 50;
const KEEP_VERSIONS = 50;
const MAX_GUEST_COMMENTS = 500;
const OPENED_EVERY_MS = 60000;
const KINDS = ['page', 'meeting_notes', 'brief', 'report', 'slides'];
const WHO = ['owner', 'agent', 'guest'];
const ACCESS = ['view', 'comment', 'edit'];
const TOKEN = /^[A-Za-z0-9_-]{32}$/;

const bad = (message, userMessage, details) => new KapkaError('bad_request', message, { userMessage, details });
const missing = (what) => new KapkaError('not_found', `no such ${what}`);
const oneLine = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max).toWellFormed();

function checkWho(by) {
  if (!WHO.includes(by)) throw bad('by must be owner, agent or guest');
}

function checkTitle(title) {
  if (typeof title !== 'string') throw bad('the title must be text');
  const clean = title.replace(/\s+/g, ' ').trim();
  if (clean.length > MAX_TITLE) throw bad('the title is too long', `Заглавието е до ${MAX_TITLE} знака.`);
  return clean;
}

function checkContent(content) {
  if (typeof content !== 'string') throw bad('content_md must be text');
  if (content.length > MAX_CONTENT) throw new KapkaError('payload_too_large', 'the page is too long', { userMessage: `Страницата е до ${MAX_CONTENT} знака.` });
  return content;
}

function checkBase(version) {
  if (!Number.isInteger(version) || version < 1) throw bad('base_version is needed');
}

function assertOpen(page) {
  if (page.trashed_at) throw new KapkaError('invalid_state', 'the page is in the trash', { userMessage: 'Страницата е в кошчето. Първо я възстанови.' });
}

const conflict = (version) => new KapkaError('conflict', 'the page has a newer version', {
  userMessage: 'Страницата е променена междувременно.', details: { current_version: version },
});

/** Whether a text by this writer may hold words from outside. Kapka says it for each write; when it says nothing, the text is not trusted. */
const isOutside = (by, untrusted) => (by === 'owner' ? false : by === 'guest' || untrusted !== false);

/** @param {PageShare} share @returns {PageShare} without the hash */
function publicShare({ token_hash: _hash, ...share }) {
  return share;
}

/** The local server has /p/:token; a static host has only files. The part after # never reaches an address log. */
function shareUrl(publicUrl, token) {
  const base = String(publicUrl ?? '').replace(/\/+$/, '');
  let local = false;
  try {
    local = /^(?:localhost|.+\.localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(new URL(base).hostname);
  } catch {
    // no address set: a relative link to the file
  }
  return local ? `${base}/p/${token}` : `${base}/shared.html#${token}`;
}

function applyEdits(content, edits) {
  if (!Array.isArray(edits) || !edits.length || edits.length > MAX_EDITS) throw bad(`edits must be a list of 1 to ${MAX_EDITS}`);
  let text = content;
  edits.forEach((edit, index) => {
    const { old_text: from, new_text: to } = edit ?? {};
    if (typeof from !== 'string' || !from || typeof to !== 'string') throw bad('an edit needs old_text and new_text', undefined, { index });
    const at = text.indexOf(from);
    if (at < 0) throw bad(`edit ${index}: old_text is not on the page`, 'Този текст го няма в страницата.', { index, found: 0 });
    if (text.indexOf(from, at + 1) >= 0) throw bad(`edit ${index}: old_text is there more than once, give more of the text around it`, 'Този текст се среща повече от веднъж.', { index, found: 2 });
    text = text.slice(0, at) + to + text.slice(at + from.length);
  });
  return text;
}

function readAnchor(anchor) {
  if (anchor === undefined || anchor === null) return null;
  const { quote, start, end } = anchor;
  if (typeof quote !== 'string' || quote.length > MAX_QUOTE || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start) {
    throw bad('anchor must be {quote, start, end}');
  }
  return { quote, start, end };
}

const linesOf = (s) => s.split('\n').map((l) => l.trim()).filter((l) => lettersOf(l));
const lettersOf = (s) => s.replace(/[^\p{L}\p{N}]+/gu, '');

/** Whether a comment is a line "@name …" of the text itself. */
const isTypedAsk = (anchor, text) => {
  const quote = anchor?.quote.trim() ?? '';
  return quote.startsWith('@') && quote.endsWith(text);
};

/** Whether the quote of a comment is still in the text. It was taken from the page as people see it, without the signs of Markdown. */
export const hasQuote = (page, quote) => lettersOf(page.content_md).includes(lettersOf(quote));

/** recurrence.mjs is a library without state; loaded only when a phrase has to be read. */
const readPhrase = async (phrase, tz, now) => (await import('./recurrence.mjs')).parseBulgarian(phrase, tz, now);

/**
 * @param {{store:import('./store/store.mjs').UserStore, services:object, publicUrl:string, emit:Function, parsePhrase?:(phrase:string, tz:string, nowIso:string) => unknown}} deps
 *   `parsePhrase` is for tests; the default is recurrence.parseBulgarian
 */
export function createPages({ store, services, publicUrl, emit, parsePhrase = readPhrase }) {
  async function get(id) {
    const page = await store.get('pages', id);
    if (!page) throw missing('page');
    return page;
  }

  const tell = (page, by) => emit(EVENTS.PAGE_UPDATED, { page_id: page.id, version: page.version, by });

  async function create(input) {
    checkWho(input?.by);
    const kind = input.kind ?? 'page';
    if (!KINDS.includes(kind)) throw bad('unknown kind of page');
    const id = newId('pag');
    const title = checkTitle(input.title);
    const content_md = checkContent(input.content_md);
    // the owner may say that a text holds words from outside; nobody can say here that it does not
    const untrusted = isOutside(input.by, input.untrusted) || input.untrusted === true;
    const { rows } = await store.batch([
      {
        op: 'insert', collection: 'pages',
        row: { id, title, content_md, kind, version: 1, task_id: input.task_id ?? null, meeting_id: input.meeting_id ?? null, created_by: input.by, updated_by: input.by, untrusted },
      },
      { op: 'insert', collection: 'page_versions', row: { page_id: id, version: 1, title, content_md, by: input.by, untrusted } },
    ]);
    await tell(rows[0], input.by);
    return rows[0];
  }

  /** Guests are counted apart: many edits through a link must not push the owner's versions out. */
  async function prune(pageId, by) {
    const where = { page_id: pageId, by: by === 'guest' ? 'guest' : { neq: 'guest' } };
    const extra = await store.count('page_versions', { where }) - KEEP_VERSIONS;
    if (extra <= 0) return;
    const { items } = await store.list('page_versions', { where, order: [['version', 'asc']], limit: extra });
    for (const row of items) await store.remove('page_versions', row.id);
  }

  /** The kept versions, one after another, without all their texts in the memory at once. */
  async function* rowsOf(where, order) {
    let cursor;
    do {
      const { items, next_cursor: next } = await store.list('page_versions', { where, order: [['version', order]], limit: 20, cursor });
      yield* items;
      cursor = next;
    } while (cursor);
  }

  /** No save takes the mark away, also not one of the owner: a changed letter is not a reading of the whole text. Only takeAsOwn does.
   * On a page without a mark, what the owner brings back from an older version is as trusted as it was in the newest version that had it. */
  async function markAfter(page, by, content_md, { rewritten, untrusted }) {
    if (page.untrusted) return true;
    if (by !== 'owner') return isOutside(by, untrusted);
    if (!rewritten || content_md === page.content_md) return false;
    const here = new Set(linesOf(page.content_md));
    const added = new Set(linesOf(content_md).filter((l) => !here.has(l)));
    if (!await store.count('page_versions', { where: { page_id: page.id, untrusted: true } })) return false;
    let whole = true;
    for await (const row of rowsOf({ page_id: page.id }, 'desc')) {
      if (whole && row.content_md === content_md) {
        if (row.untrusted) return true;
        whole = false;
      }
      for (const l of added.size ? linesOf(row.content_md) : []) {
        if (!added.has(l)) continue;
        if (row.untrusted) return true;
        added.delete(l);
      }
    }
    return false;
  }

  /**
   * The owner says: I have read exactly this version and its words are mine. Called only from the button of the owner, never by a tool.
   * @param {string} id @param {number} version   the one that was shown; any newer one is a conflict @returns {Promise<Page>}
   */
  async function takeAsOwn(id, version) {
    checkBase(version);
    const page = await get(id);
    assertOpen(page);
    if (page.version !== version) throw conflict(page.version);
    if (!page.untrusted) return page;
    const row = await store.findOne('page_versions', { where: { page_id: id, version } });
    const { ok, rows } = await store.batch([
      { op: 'update', collection: 'pages', id, expect: { version, trashed_at: null }, patch: { untrusted: false } },
      ...(row ? [{ op: 'update', collection: 'page_versions', id: row.id, patch: { untrusted: false } }] : []),
    ]);
    if (!ok) {
      const now = await get(id);
      assertOpen(now);
      throw conflict(now.version);
    }
    await services.activity?.append({ type: 'control', actor: 'owner', summary: `Прие текста на „${oneLine(page.title, 160)}“ (версия ${version}) като свой` }).catch(() => null);
    await tell(rows[0], 'owner');
    return rows[0];
  }

  /** Whether the owner wrote these words on a page that holds words of others: the oldest version that has them tells. */
  async function isOwnersLine(page, quote) {
    if (!page.untrusted) return true;
    const words = lettersOf(quote);
    let first = true;
    for await (const row of rowsOf({ page_id: page.id }, 'asc')) {
      // in the oldest one that is kept the words may have come from anybody: brought here by the owner, or standing there from before
      if (lettersOf(row.content_md).includes(words)) return !row.untrusted || (row.by === 'owner' && !first);
      first = false;
    }
    return false;
  }

  /** The page and its version are written together, and only over exactly the version the writer has seen.
   * @param {{rewritten:boolean, untrusted?:boolean, publish?:string[]}} how   rewritten = the writer gave the text, not only a title.
   *   publish = the live links that may show what Kapka writes; without all of them Kapka cannot write into a shared page */
  async function save(id, base, by, change, how) {
    checkWho(by);
    checkBase(base);
    const page = await get(id);
    assertOpen(page);
    if (page.version !== base) throw conflict(page.version);
    const { title, content_md } = change(page);
    if (title === page.title && content_md === page.content_md) return page;
    if (by === 'agent' && (await liveShares(id)).some((row) => !how.publish?.includes(row.id))) {
      throw new KapkaError('needs_approval', 'the page has a live link: a change by Kapka is a publication', { userMessage: 'Страницата е споделена с връзка. Промяната ще се види веднага от всеки, който я има, затова иска одобрение.' });
    }
    const version = base + 1;
    const untrusted = await markAfter(page, by, content_md, how);
    const { ok, rows } = await store.batch([
      {
        op: 'update', collection: 'pages', id, expect: { version: base, trashed_at: null },
        patch: { title, content_md, version, updated_by: by, untrusted },
      },
      { op: 'insert', collection: 'page_versions', row: { page_id: id, version, title, content_md, by, untrusted } },
    ]);
    if (!ok) {
      const now = await get(id);
      assertOpen(now);
      throw conflict(now.version);
    }
    await prune(id, by);
    await tell(rows[0], by);
    return rows[0];
  }

  async function update(id, patch) {
    const { title, content_md, base_version, by, untrusted, publish } = patch ?? {};
    if (title === undefined && content_md === undefined) throw bad('nothing to change');
    if (by === 'guest' && title !== undefined) throw new KapkaError('forbidden', 'a guest cannot rename the page');
    const next = { title: title === undefined ? undefined : checkTitle(title), content_md: content_md === undefined ? undefined : checkContent(content_md) };
    return save(id, base_version, by, (page) => ({ title: next.title ?? page.title, content_md: next.content_md ?? page.content_md }), { rewritten: content_md !== undefined, untrusted, publish });
  }

  const edit = (id, edits, base_version, by, { untrusted, publish } = {}) => save(id, base_version, by, (page) => ({
    title: page.title, content_md: checkContent(applyEdits(page.content_md, edits)),
  }), { rewritten: true, untrusted, publish });

  /** What the page would be after this change, for the owner to see it before it is written. Nothing is saved. */
  async function preview(id, { edits, content_md, title, base_version }) {
    const page = await get(id);
    assertOpen(page);
    if (page.version !== base_version) throw conflict(page.version);
    return {
      page, title: title === undefined ? page.title : checkTitle(title),
      content_md: edits ? checkContent(applyEdits(page.content_md, edits)) : content_md === undefined ? page.content_md : checkContent(content_md),
    };
  }

  async function versions(id) {
    await get(id);
    const { items } = await store.list('page_versions', { where: { page_id: id }, order: [['version', 'desc']], limit: 1000 });
    return items.map(({ version, by, created_at }) => ({ version, by, created_at }));
  }

  async function version(id, number) {
    if (!Number.isInteger(number)) throw bad('the version must be a number');
    const row = await store.findOne('page_versions', { where: { page_id: id, version: number } });
    if (!row) throw missing('version');
    return row;
  }

  const withoutContent = ({ content_md: _content, ...page }) => page;

  async function list({ q, kind, task_id, trashed = false, cursor, limit } = {}) {
    const where = { trashed_at: { isNull: !trashed } };
    if (kind) where.kind = kind;
    if (task_id) where.task_id = task_id;
    const order = [['updated_at', 'desc']];
    const text = String(q ?? '').trim();
    if (!text) {
      const found = await store.list('pages', { where, order, limit, cursor });
      return { items: found.items.map(withoutContent), next_cursor: found.next_cursor };
    }
    const max = limit ?? 50;
    const byTitle = await store.list('pages', { where: { ...where, title: { like: `%${text.replace(/[\\%_]/g, '\\$&')}%` } }, order, limit: max });
    const found = new Map(byTitle.items.map((page) => [page.id, page]));
    for (const { id } of await store.search('pages', text, { where, limit: max })) {
      if (found.size >= max) break;
      const page = found.has(id) ? null : await store.get('pages', id);
      if (page) found.set(id, page);
    }
    return { items: [...found.values()].map(withoutContent), next_cursor: null };
  }

  // ----- trash -----

  async function trash(id) {
    const page = await get(id);
    if (page.trashed_at) return page;
    const now = nowIso();
    const { items } = await store.list('page_shares', { where: { page_id: id, revoked_at: null }, limit: 1000 });
    const { rows } = await store.batch([
      { op: 'update', collection: 'pages', id, patch: { trashed_at: now } },
      ...items.map((share) => ({ op: 'update', collection: 'page_shares', id: share.id, patch: { revoked_at: now } })),
    ]);
    if (page.schedule_id) {
      const schedule = await store.get('schedules', page.schedule_id);
      if (schedule?.status === 'active') await services.scheduler.pause(schedule.id);
    }
    await tell(rows[0], 'owner');
    return rows[0];
  }

  async function restore(id) {
    const page = await get(id);
    if (!page.trashed_at) return page;
    const back = await store.update('pages', id, { trashed_at: null });
    await tell(back, 'owner');
    return back;
  }

  // ----- share links -----

  /** The links that work now. */
  async function liveShares(id) {
    const { items } = await store.list('page_shares', { where: { page_id: id, revoked_at: null }, order: [['created_at', 'asc']], limit: 1000 });
    const now = nowIso();
    return items.filter((row) => !row.expires_at || row.expires_at > now).map(publicShare);
  }

  /** @param {{access:string, label?:string, expires_at?:string, version?:number}} input   version = the one the owner has seen */
  async function share(id, input) {
    const { access, label, expires_at, version: seen } = input ?? {};
    const page = await get(id);
    assertOpen(page);
    if (seen !== undefined && page.version !== seen) throw conflict(page.version);
    if (!ACCESS.includes(access)) throw bad('access must be view, comment or edit');
    if (expires_at !== undefined && expires_at !== null && !(Date.parse(expires_at) > Date.parse(nowIso()))) {
      throw bad('expires_at must be in the future', 'Крайната дата на връзката трябва да е в бъдещето.');
    }
    const token = randomToken();
    const row = await store.insert('page_shares', { page_id: id, token_hash: await sha256Hex(token), access, label: oneLine(label, 200), expires_at: expires_at ?? null });
    // changed at the same moment: nobody has the address yet
    if (seen !== undefined && (await get(id)).version !== seen) {
      await store.remove('page_shares', row.id);
      throw conflict((await get(id)).version);
    }
    return { share: publicShare(row), url: shareUrl(publicUrl, token) };
  }

  async function shares(id) {
    await get(id);
    const { items } = await store.list('page_shares', { where: { page_id: id }, order: [['created_at', 'desc']], limit: 1000 });
    return items.map(publicShare);
  }

  async function revokeShare(shareId) {
    if (!await store.get('page_shares', shareId)) throw missing('share');
    await store.updateIf('page_shares', shareId, { revoked_at: nowIso() }, { revoked_at: null });
  }

  /** Asks the store every time, so a revoked link is dead at once. The page comes without its links to tasks, meetings and schedules. */
  async function resolveShare(token) {
    if (typeof token !== 'string' || !TOKEN.test(token)) return null;
    const row = await store.findOne('page_shares', { where: { token_hash: await sha256Hex(token) } });
    const now = nowIso();
    if (!row || row.revoked_at || (row.expires_at && row.expires_at <= now)) return null;
    const page = await store.get('pages', row.page_id);
    if (!page || page.trashed_at) return null;
    let seen = row;
    if (!row.last_opened_at || Date.parse(now) - Date.parse(row.last_opened_at) >= OPENED_EVERY_MS) {
      seen = await store.updateIf('page_shares', row.id, { last_opened_at: now }, { revoked_at: null });
      if (!seen) return null; // revoked this very moment
    }
    return { page: { ...page, task_id: null, meeting_id: null, schedule_id: null }, share: publicShare(seen) };
  }

  // ----- comments -----

  async function pageConversation(page) {
    const found = await store.findOne('conversations', { where: { kind: 'page', page_id: page.id }, order: [['created_at', 'asc']] });
    return found ?? store.insert('conversations', { kind: 'page', page_id: page.id, title: `Страница: ${page.title}`.slice(0, 200).toWellFormed() });
  }

  /** The talk beside the page. "answer" only reads, and that is a rule of the run, not a request to the model; "edit" may change the page by the usual rules. */
  async function ask(id, { text, mode, key } = {}) {
    const page = await get(id);
    assertOpen(page);
    if (typeof text !== 'string' || !text.trim()) throw bad('the message is empty', 'Напиши нещо.');
    if (!['answer', 'edit'].includes(mode)) throw bad('mode must be answer or edit');
    const conversation = await pageConversation(page);
    return services.loop.startRun({
      kind: 'page', conversation_id: conversation.id, trigger: { type: 'owner_message', ref: null }, via: 'web', text: text.trim(), read_only: mode === 'answer',
      ...(key && { occurrence_key: `pga:${id}:${key}` }),
    });
  }

  async function threadOf(pageId, parentId) {
    const parent = await store.get('page_comments', parentId);
    if (!parent || parent.page_id !== pageId) throw missing('comment');
    const root = parent.parent_id ? await store.get('page_comments', parent.parent_id) : parent;
    return { parent, root: root ?? parent };
  }

  async function comment(id, input) {
    const { text, author, parent_id } = input ?? {};
    checkWho(author);
    const page = await get(id);
    assertOpen(page);
    if (typeof text !== 'string' || !text.trim()) throw bad('the comment is empty', 'Напиши нещо в коментара.');
    if (text.length > MAX_COMMENT) throw bad('the comment is too long', `Коментарът е до ${MAX_COMMENT} знака.`);
    const anchor = readAnchor(input.anchor);
    const guest = author === 'guest';
    if (author === 'owner' && input.to_agent === true && isTypedAsk(anchor, text.trim()) && !await isOwnersLine(page, anchor.quote)) {
      throw new KapkaError('invalid_state', 'the line was written by somebody else', { userMessage: 'Този ред не е от теб, затова не го изпълнявам. Напиши молбата със свои думи на нов ред или в коментар.' });
    }
    const thread = parent_id ? await threadOf(id, parent_id) : null;
    // a guest does not see the owner's talk with Kapka, so no answer from a guest goes there either
    if (guest && thread && (thread.root.to_agent || thread.parent.to_agent)) throw missing('comment');
    if (guest && await store.count('page_comments', { where: { page_id: id, author: 'guest' } }) >= MAX_GUEST_COMMENTS) {
      throw new KapkaError('limit_reached', 'too many guest comments on this page', { userMessage: 'Страницата има твърде много коментари от гости.' });
    }
    let row = await store.insert('page_comments', {
      page_id: id, parent_id: thread?.root.id ?? null, anchor, author, text: text.trim(), to_agent: author === 'owner' && input.to_agent === true,
      author_name: oneLine(input.author_name, 80) || { owner: 'Собственик', agent: 'Тед', guest: 'Гост' }[author],
    });
    if (row.to_agent) {
      try {
        const run = await askAgent(page, row, thread);
        row = await store.update('page_comments', row.id, { run_id: run.id });
      } catch (e) {
        await store.remove('page_comments', row.id); // otherwise it would look like a request that is being worked on
        throw e;
      }
    }
    await emit(EVENTS.PAGE_COMMENT, { comment: row });
    return row;
  }

  /** Only the owner's own words are the request. Words of guests, and of a page with outside words, go along as outside text. */
  async function askAgent(page, row, thread) {
    const conversation = await pageConversation(page);
    const lines = [`Молба на собственика към страница ${page.id} (версия ${page.version}), коментар ${row.id}:`, row.text];
    const outside = [];
    // „@капка …“ typed in the text itself: the line is the request and the place for the answer
    if (isTypedAsk(row.anchor, row.text)) lines.push('', 'Молбата е написана на свой ред в самата страница. Замени целия този ред с резултата чрез page_update с edits; останалото не пипай.');
    if (row.anchor?.quote) {
      // words that are no longer on the page may be older than the moment its mark was taken away
      if (page.untrusted || !hasQuote(page, row.anchor.quote)) outside.push(`Избраното място в страницата:\n${row.anchor.quote}`);
      else lines.push('', `Избраното място: „${row.anchor.quote}“`);
    }
    for (const c of new Set(thread ? [thread.root, thread.parent] : [])) {
      if (c.author === 'guest') outside.push(`Коментар на гост (${c.author_name}):\n${c.text}`);
      else lines.push('', `Отговор на: „${c.text}“`);
    }
    return services.loop.startRun({
      kind: 'page', conversation_id: conversation.id, trigger: { type: 'page_comment', ref: row.id }, occurrence_key: `pgc:${row.id}`, via: 'web',
      text: lines.join('\n'), ...(outside.length ? { external: outside.join('\n\n'), taint: { untrusted: true, private: false } } : {}),
    });
  }

  /** @param {string} id @param {{guest?:boolean}} [opts] guest: what a person with a share link may see: not the owner's requests to Kapka and the answers to them */
  async function comments(id, { guest = false } = {}) {
    await get(id);
    const { items } = await store.list('page_comments', { where: { page_id: id }, order: [['created_at', 'asc']], limit: 1000 });
    if (!guest) return items;
    const hidden = new Set(items.filter((c) => c.to_agent).map((c) => c.id));
    return items.filter((c) => !hidden.has(c.id) && !hidden.has(c.parent_id)).map(({ user_id: _owner, ...c }) => ({ ...c, run_id: null }));
  }

  async function resolveComment(commentId) {
    const row = await store.get('page_comments', commentId);
    if (!row) throw missing('comment');
    if (row.resolved_at) return row;
    const done = await store.update('page_comments', commentId, { resolved_at: nowIso() });
    await emit(EVENTS.PAGE_COMMENT, { comment: done });
    return done;
  }

  // ----- automatic refresh -----

  async function readTrigger({ phrase, rrule, dtstart, timezone }) {
    if (Boolean(phrase) === Boolean(rrule)) throw bad('give either phrase or rrule', 'Напиши кога да се обновява страницата.');
    const tz = timezone || (await store.get('profiles', store.userId))?.timezone || 'Europe/Sofia';
    const now = nowIso();
    const local = localParts(now, tz); // also refuses an unknown time zone
    if (rrule) {
      if (dtstart) fromLocal(dtstart, tz);
      return { kind: 'time', rrule, dtstart: dtstart || `${local.date}T${local.time}`, timezone: tz };
    }
    const trigger = await parsePhrase(phrase, tz, now);
    if (!trigger) throw bad('the phrase cannot be read', 'Не разбрах кога. Опитай с „всеки делничен ден в 8:30“.', { could_not_parse: true });
    return trigger;
  }

  async function autoRefresh(id, input) {
    const page = await get(id);
    assertOpen(page);
    const { instructions, keep } = input ?? {};
    if (typeof instructions !== 'string' || !instructions.trim() || instructions.length > 4000) throw bad('instructions must be 1 to 4000 characters', 'Напиши какво да се обновява.');
    if (typeof keep !== 'string' || keep.length > 4000) throw bad('keep must be text up to 4000 characters');
    const trigger = await readTrigger(input);
    const old = page.schedule_id ? await store.get('schedules', page.schedule_id) : null;
    if (old && old.status !== 'ended') {
      const changed = await services.scheduler.update(old.id, { trigger, instructions, keep });
      return changed.status === 'paused' ? services.scheduler.resume(old.id) : changed;
    }
    const conversation = await pageConversation(page);
    const schedule = await services.scheduler.create({
      title: `Обновяване: ${page.title}`.slice(0, 200).toWellFormed(), instructions, trigger, deliver: { to: 'conversation', conversation_id: conversation.id, notify: 'on_change' },
      missed_policy: 'run_once', grace_minutes: 15, max_runs: null, ends_at: null, page_id: id, keep, taint: { untrusted: page.untrusted, private: false },
      task_id: page.task_id, skill: 'recurring-report', effort: null, created_by: 'owner',
    });
    await store.update('pages', id, { schedule_id: schedule.id });
    return schedule;
  }

  return Object.freeze({
    create, update, edit, takeAsOwn, get, versions, version, list, trash, restore, preview, liveShares, share, shares, revokeShare, resolveShare, comment, comments, resolveComment, autoRefresh, ask,
    conversation: async (id) => pageConversation(await get(id)),
  });
}
