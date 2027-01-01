// Kapka's files: the bytes in the blob store, one row for each, and the text inside for search and for the model.
import { KapkaError } from './errors.mjs';
import { detectMime, extractText } from './file-text.mjs';
import { newId } from './ids.mjs';
import { escapeLike } from './store/store.mjs';
import { nowIso } from './time.mjs';

/** @typedef {import('./types.mjs').File} File */
/** @template T @typedef {import('./types.mjs').ResultPage<T>} ResultPage */

const MAX_BYTES = 25 * 1024 * 1024;
/** Only these are the owner's own. Everything else may hold words from outside, unless the caller knows better: a forgotten mark must not make a text trusted. */
const OWN = new Set(['upload', 'export']);
const MAX_TRIES = 8;

const tooLarge = (max) => new KapkaError('payload_too_large', `file larger than ${max} bytes`, { userMessage: `Файлът е твърде голям. Най-много ${Math.floor(max / 1048576)} MB.` });

/** Only a name: no folders, no line breaks, no characters that make "exe.png" look like something else. */
function cleanName(name) {
  const last = String(name ?? '').split(/[/\\]/).at(-1);
  const clean = last.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim();
  if (!clean || /^\.+$/.test(clean)) return 'файл';
  if (clean.length <= 200) return clean;
  const extension = /\.[\p{L}\p{N}]{1,10}$/u.exec(clean)?.[0] ?? '';
  return clean.slice(0, 200 - extension.length).toWellFormed() + extension;
}

async function sha256(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The files that the stored content shows to the model, also inside tool results. @param {unknown} value @param {Set<string>} [found] */
function filesIn(value, found = new Set()) {
  if (Array.isArray(value)) for (const item of value) filesIn(item, found);
  else if (value && typeof value === 'object') {
    if (value.type === 'kapka_file') found.add(value.file_id);
    else for (const item of Object.values(value)) if (item && typeof item === 'object') filesIn(item, found);
  }
  return found;
}

/**
 * @typedef {Object} Files
 * @property {(bytes:Uint8Array, meta:{name:string, mime:string, origin:File['origin'], conversation_id?:string, task_id?:string, untrusted?:boolean, text?:string}) => Promise<File>} put   `text`: what it says, for a kind that cannot be read here (a PDF of our own)
 * @property {(id:string) => Promise<File>} get   not_found also for a deleted one
 * @property {(id:string) => Promise<Uint8Array|null>} bytes
 * @property {(query?:{q?:string, task_id?:string, conversation_id?:string, origin?:string, cursor?:string, limit?:number}) => Promise<ResultPage<File>>} list   newest first; with `q` the best matches by name, then by text, in one page
 * @property {(id:string) => Promise<void>} remove   the bytes go after retention.deleted_grace_days
 * @property {(ids:string[]) => Promise<number>} removeMany   the same for many at once; missing ones are skipped
 * @property {(bytes:Uint8Array, mime:string) => Promise<string|null>} extractText
 */

/** @param {{store:import('./store/store.mjs').UserStore, maxBytes?:number, emit?:Function}} deps @returns {Files} */
export function createFiles({ store, maxBytes = MAX_BYTES }) {
  async function find(id) {
    const file = await store.get('files', id);
    return file && !file.deleted_at ? file : null;
  }

  async function put(bytes, meta) {
    if (!(bytes instanceof Uint8Array)) throw new KapkaError('bad_request', 'a file must be a Uint8Array');
    if (bytes.length > maxBytes) throw tooLarge(maxBytes);
    const name = cleanName(meta.name);
    const mime = detectMime(bytes, { name, mime: meta.mime });
    let text = null;
    try {
      text = await extractText(bytes, mime);
    } catch (e) {
      if (!(e instanceof KapkaError)) throw e; // a damaged document or a zip bomb is kept as a file, but never opened
    }
    text ??= meta.text ? String(meta.text).slice(0, 200000).toWellFormed() : null;
    const id = newId('fil');
    await store.putBlob(id, bytes, mime);
    try {
      return await store.insert('files', {
        id, name, mime, size: bytes.length, sha256: await sha256(bytes), origin: meta.origin, untrusted: meta.untrusted ?? !OWN.has(meta.origin),
        conversation_id: meta.conversation_id, task_id: meta.task_id, text_extract: text,
      });
    } catch (e) {
      await store.deleteBlob(id).catch(() => {});
      throw e;
    }
  }

  async function get(id) {
    const file = await find(id);
    if (!file) throw new KapkaError('not_found', `file ${String(id)} not found`, { userMessage: 'Няма такъв файл.' });
    return file;
  }

  async function list({ q, task_id: taskId, conversation_id: conversationId, origin, cursor, limit } = {}) {
    const where = { deleted_at: null, ...(taskId && { task_id: taskId }), ...(conversationId && { conversation_id: conversationId }), ...(origin && { origin }) };
    if (!q?.trim()) return store.list('files', { where, order: [['created_at', 'desc']], ...(limit && { limit }), ...(cursor && { cursor }) });
    const max = Math.min(limit ?? 50, 200);
    const [byName, byText] = await Promise.all([
      store.list('files', { where: { ...where, name: { like: `%${escapeLike(q.trim())}%` } }, order: [['created_at', 'desc']], limit: max }),
      store.search('files', q, { where, limit: max }),
    ]);
    const known = new Set(byName.items.map((file) => file.id));
    const more = await Promise.all(byText.filter((hit) => !known.has(hit.id)).slice(0, max - known.size).map((hit) => find(hit.id)));
    return { items: [...byName.items, ...more.filter(Boolean)], next_cursor: null };
  }

  /** The newest place in each conversation where one of the files was shown to the model. @returns {Promise<Map<string, number>>} */
  async function shownIn(files) {
    const ids = new Set(files.map((file) => file.id));
    const oldest = files.map((file) => file.created_at).sort()[0];
    const shown = new Map();
    let cursor;
    do {
      // a message cannot show a file that did not exist yet
      const page = await store.list('messages', { where: { created_at: { gte: oldest }, seq: { isNull: false } }, limit: 500, ...(cursor && { cursor }) });
      for (const message of page.items) {
        if (![...filesIn(message.content)].some((id) => ids.has(id))) continue;
        shown.set(message.conversation_id, Math.max(shown.get(message.conversation_id) ?? 0, message.seq));
      }
      cursor = page.next_cursor;
    } while (cursor);
    return shown;
  }

  async function removeMany(ids) {
    const files = (await Promise.all([...new Set(ids)].map(find))).filter(Boolean);
    if (!files.length) return 0;
    const shown = await shownIn(files);
    for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
      const ops = [];
      for (const [conversationId, seq] of shown) {
        const conversation = await store.get('conversations', conversationId);
        // From now on the model sees "the file is gone", so its older thinking no longer fits the history (CORE-INTERFACES §3).
        if (!conversation || seq < conversation.context_from_seq) continue;
        ops.push({
          op: 'update', collection: 'conversations', id: conversationId, patch: { thinking_valid_from_seq: conversation.last_seq + 1 },
          expect: { last_seq: conversation.last_seq, thinking_valid_from_seq: conversation.thinking_valid_from_seq },
        });
      }
      const left = (await Promise.all(files.map((file) => find(file.id)))).filter(Boolean);
      for (const file of left) ops.push({ op: 'update', collection: 'files', id: file.id, patch: { deleted_at: nowIso() }, expect: { deleted_at: null } });
      if (!left.length || (await store.batch(ops)).ok) return left.length;
    }
    throw new KapkaError('conflict', 'the conversation keeps changing while its file is being deleted');
  }

  /** The conversations where this file was shown, newest first: a deleted file leaves its name there, and what was said about it. */
  async function places(id) {
    const file = await get(id);
    const ids = new Set([...(await shownIn([file])).keys(), ...(file.conversation_id ? [file.conversation_id] : [])]);
    const found = (await Promise.all([...ids].map((conversationId) => store.get('conversations', conversationId)))).filter(Boolean);
    return found.sort((a, b) => String(b.last_message_at ?? b.created_at).localeCompare(String(a.last_message_at ?? a.created_at)));
  }

  return {
    put,
    get,
    list,
    places,
    removeMany,
    extractText,
    bytes: async (id) => (await find(id) ? store.getBlob(id) : null),
    async remove(id) {
      await get(id);
      await removeMany([id]);
    },
  };
}
