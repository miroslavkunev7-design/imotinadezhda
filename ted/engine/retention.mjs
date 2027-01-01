// How long things are kept, taking everything out (export), and the two big deletions: reset and delete (DATA-MODEL §9).
import { KapkaError } from './errors.mjs';
import { EVENTS } from './events.mjs';
import { COLLECTIONS, COLUMNS } from './store/store.mjs';
import { addMs, localParts, nowIso } from './time.mjs';

/** @typedef {import('./types.mjs').Conversation} Conversation */
/** @typedef {import('./types.mjs').Settings} Settings */

const HOUR = 3600000;
const DAY = 24 * HOUR;
const PAGE = 1000;
const TEMPORARY_MS = DAY;
const PROACTIVE_ARCHIVE_DAYS = 7;
const DONE_JOB_DAYS = 7;
const RETRY_MS = HOUR;
const LONG_AGO = '1970-01-01T00:00:00.000Z';
const OPEN_RUNS = ['queued', 'running', 'waiting_approval', 'waiting_owner', 'waiting_signin', 'waiting_children', 'sleeping', 'paused'];
const ENDED_MEETINGS = ['done', 'failed', 'cancelled'];
/** The wrapper of model/transcript.mjs, whole. */
const OUTSIDE_TEXT = /<external_content id=[\s\S]*<\/external_content id=/;
const CLOSED_TASKS = ['done', 'failed', 'stopped'];
/** Everything that belongs to one conversation and means nothing without it. */
const CONVERSATION_PARTS = ['messages', 'runs', 'approvals', 'signin_requests', 'followups'];

/** What survives. A table that is not named here is deleted, so a new one can never be forgotten. */
const KEEP = Object.freeze({
  reset: [
    'profiles', 'settings', 'agents', 'auth_tokens', 'connections', 'channels', 'channel_identities', 'files', 'pages', 'page_versions', 'page_comments', 'page_shares',
    'push_subscriptions', 'usage_daily',
  ],
  delete: ['profiles', 'settings'],
});

// ---------- export: what never leaves ----------

const SECRET_COLUMN = /_enc$|_hash$|secret|password|^(?:oauth_state|install_state|pairing|sha256|keys|endpoint|second_step)$/;
const SECRET_FIELD = /_enc$|_hash$|^hash$|^(?:access_token|refresh_token|id_token|bearer|client_secret|code_verifier|webhook_token|form_token|password)$/;

function withoutSecrets(value, pattern = SECRET_FIELD) {
  if (Array.isArray(value)) return value.map((item) => withoutSecrets(item));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !pattern.test(key)).map(([key, item]) => [key, withoutSecrets(item)]));
}

// ---------- zip ----------

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Little-endian numbers in a row: [value, how many bytes]. */
function packed(...fields) {
  const out = new Uint8Array(fields.reduce((sum, [, size]) => sum + size, 0));
  let at = 0;
  for (const [value, size] of fields) {
    let rest = value;
    for (let i = 0; i < size; i++) {
      out[at++] = rest % 256;
      rest = Math.floor(rest / 256);
    }
  }
  return out;
}

const MAX32 = 0xffffffff;
const MAX16 = 0xffff;

/** Not compressed, names in UTF-8, ZIP64 when there is more than 4 GB or 65 535 files. Each file comes whole, so its size and checksum stand before it. */
async function* zip(files, at) {
  const { date, time } = at;
  const [year, month, day] = date.split('-').map(Number);
  const [hours, minutes] = time.split(':').map(Number);
  const dosTime = [hours * 2048 + minutes * 32, 2];
  const dosDate = [(Math.max(year, 1980) - 1980) * 512 + month * 32 + day, 2];
  const directory = [];
  let offset = 0;
  for await (const { name, bytes } of files) {
    const path = new TextEncoder().encode(name);
    const common = [[0x0800, 2], [0, 2], dosTime, dosDate, [crc32(bytes), 4], [bytes.length, 4], [bytes.length, 4], [path.length, 2]];
    yield packed([0x04034b50, 4], [20, 2], ...common, [0, 2]);
    yield path;
    yield bytes;
    const far = offset >= MAX32;
    const extra = far ? packed([1, 2], [8, 2], [offset, 8]) : new Uint8Array();
    directory.push(packed([0x02014b50, 4], [45, 2], [far ? 45 : 20, 2], ...common, [extra.length, 2], [0, 2], [0, 2], [0, 2], [0, 4], [far ? MAX32 : offset, 4]), path, extra);
    offset += 30 + path.length + bytes.length;
  }
  const count = directory.length / 3;
  let size = 0;
  for (const part of directory) {
    size += part.length;
    yield part;
  }
  if (count >= MAX16 || offset >= MAX32 || size >= MAX32) {
    yield packed([0x06064b50, 4], [44, 8], [45, 2], [45, 2], [0, 4], [0, 4], [count, 8], [count, 8], [size, 8], [offset, 8]);
    yield packed([0x07064b50, 4], [0, 4], [offset + size, 8], [1, 4]);
  }
  const small = Math.min(count, MAX16);
  yield packed([0x06054b50, 4], [0, 2], [0, 2], [small, 2], [small, 2], [Math.min(size, MAX32), 4], [Math.min(offset, MAX32), 4], [0, 2]);
}

function streamOf(parts) {
  return new ReadableStream({
    async pull(controller) {
      try {
        for (;;) {
          const { done, value } = await parts.next();
          if (done) return controller.close();
          if (value.length) return controller.enqueue(value);
        }
      } catch (e) {
        controller.error(e);
      }
    },
    async cancel() {
      await parts.return();
    },
  });
}

/**
 * @typedef {Object} Retention
 * @property {(nowIso:string) => Promise<{deleted:Record<string,number>}>} sweep   every part is tried even when another one fails; then the first error is thrown, so the job runs again
 * @property {() => ReadableStream} exportAll   zip: data/<collection>.json (large ones in parts: <collection>-2.json …) and files/<id>-<name>
 * @property {(mode:'reset'|'delete', opts?:{keep_memories?:boolean, keep_activity?:boolean, session_id?:string}) => Promise<{deleted:Record<string,number>, not_done:string[]}>} purgeUser
 *   `session_id`: the session that stays signed in after 'delete'; without it the one used last. `not_done`: what an outside service refused ('channel:email', 'connection:<id>', 'computer:<id>', 'file:<id>');
 *   files and the cloud computer are tried again by the sweep
 */

/** @param {{store:import('./store/store.mjs').UserStore, services:object}} deps @returns {Retention} */
export function createRetention({ store, services }) {
  /** Row by row over a whole table, also while rows disappear behind us. */
  async function* rowsOf(collection, where = {}) {
    let cursor;
    do {
      const page = await store.list(collection, { where, limit: PAGE, ...(cursor && { cursor }) });
      yield* page.items;
      cursor = page.next_cursor;
    } while (cursor);
  }

  async function collect(collection, where) {
    const rows = [];
    for await (const row of rowsOf(collection, where)) rows.push(row);
    return rows;
  }

  // ----- things that need more than deleting a row -----

  async function eraseFile(id) {
    await store.deleteBlob(id);
    await store.remove('files', id);
  }

  /** What could not be deleted stays as an empty shell that the sweep finds. */
  const leaveFileForLater = (id) => store.updateIf('files', id, { name: '', text_extract: null, sha256: '', deleted_at: LONG_AGO }, {});

  async function destroyCloud(computer) {
    await services.computers.adapter(computer).destroy(computer);
    await store.remove('computers', computer.id);
  }

  const retryLater = () => store.enqueue({ kind: 'retention_sweep', run_at: addMs(nowIso(), RETRY_MS), dedupe_key: 'retention_retry' });

  // ----- sweep -----

  /** Conversations that something still needs, whatever their age. */
  async function neededConversations() {
    const needed = new Set();
    const agent = await store.findOne('agents');
    if (agent?.main_conversation_id) needed.add(agent.main_conversation_id);
    for (const run of await collect('runs', { status: { in: OPEN_RUNS } })) needed.add(run.conversation_id);
    for (const approval of await collect('approvals', { status: 'pending' })) needed.add(approval.conversation_id);
    for (const followup of await collect('followups', { status: 'pending' })) needed.add(followup.conversation_id);
    for (const task of await collect('tasks')) if (!CLOSED_TASKS.includes(task.status)) needed.add(task.conversation_id);
    for (const schedule of await collect('schedules', { status: { neq: 'ended' } })) if (schedule.deliver?.conversation_id) needed.add(schedule.deliver.conversation_id);
    for (const meeting of await collect('meetings', { status: { in: ['listening', 'processing'] } })) needed.add(meeting.conversation_id).add(meeting.notes_conversation_id);
    return needed;
  }

  async function eraseConversation(conversation, add) {
    // the parts first: after a crash the conversation is still there and the next sweep goes on
    for (const part of CONVERSATION_PARTS) add(part, await store.removeWhere(part, { where: { conversation_id: conversation.id } }));
    add('conversations', Number(await store.remove('conversations', conversation.id)));
  }

  const lastUse = (conversation) => conversation.last_message_at ?? conversation.created_at;

  async function sweepTemporary(now, needed, add) {
    for (const conversation of await collect('conversations', { temporary: true })) {
      if (needed.has(conversation.id) || lastUse(conversation) > addMs(now, -TEMPORARY_MS)) continue;
      const files = await collect('files', { conversation_id: conversation.id, deleted_at: null });
      await services.files.removeMany(files.map((file) => file.id));
      await eraseConversation(conversation, add);
    }
  }

  /** The conversations without an end (the main one, a mail thread) never grow old as a whole, so their old messages go. */
  async function trimConversation(conversation, cutoff, add) {
    const old = await store.findOne('messages', { where: { conversation_id: conversation.id, created_at: { lt: cutoff }, seq: { isNull: false } } });
    if (!old || conversation.active_run_id) return;
    // the history may begin only with a plain message of the owner
    const first = await store.findOne('messages', {
      where: { conversation_id: conversation.id, created_at: { gte: cutoff }, seq: { isNull: false }, role: 'user', origin: 'owner' }, order: [['seq', 'asc']],
    });
    const next = conversation.last_seq + 1;
    const start = first?.seq ?? next;
    if (start > conversation.context_from_seq) {
      const moved = await store.updateIf('conversations', conversation.id, { context_from_seq: start, thinking_valid_from_seq: next, summary: null }, {
        last_seq: conversation.last_seq, context_from_seq: conversation.context_from_seq, active_run_id: null,
      });
      if (!moved) return; // somebody is writing in it; tomorrow is soon enough
    }
    add('messages', await store.removeWhere('messages', { where: { conversation_id: conversation.id, seq: { lt: start }, created_at: { lt: cutoff } } }));
  }

  async function sweepConversations(now, days, needed, add) {
    const cutoff = addMs(now, -days * DAY);
    for (const conversation of await collect('conversations', { temporary: false, pinned: false })) {
      const needsIt = needed.has(conversation.id) || conversation.kind === 'main';
      if (!needsIt && lastUse(conversation) < cutoff) await eraseConversation(conversation, add);
      else if (conversation.kind === 'main' || conversation.kind === 'channel') await trimConversation(conversation, cutoff, add);
    }
  }

  /** Meetings removes what belongs to a meeting; one that fails does not hold back the others. */
  async function eachMeeting(rows, work) {
    let failed = null;
    for (const row of rows) {
      try {
        await work(row);
      } catch (e) {
        failed ??= e;
      }
    }
    if (failed) throw failed;
  }

  /** A recording is many files, one for each piece of sound; audio_file_id names only the first. A recording gets no days of grace. */
  async function sweepRecordings(now, hours, add) {
    const pieces = new Map();
    for (const file of await collect('files', { origin: 'meeting' })) pieces.set(file.conversation_id, [...(pieces.get(file.conversation_id) ?? []), file]);
    const meetings = await collect('meetings');
    await eachMeeting(meetings, async (meeting) => {
      const files = pieces.get(meeting.notes_conversation_id) ?? [];
      pieces.delete(meeting.notes_conversation_id);
      if (!ENDED_MEETINGS.includes(meeting.status) || (!files.length && !meeting.audio_file_id)) return;
      if ((meeting.audio_delete_at ?? addMs(meeting.ended_at ?? meeting.created_at, hours * HOUR)) > now) return;
      await services.meetings.remove(meeting.id, 'audio');
      add('files', files.length);
    });
    // a reset keeps the files but not the meetings, so nothing else would ever delete these
    await eachMeeting([...pieces.values()].flat(), async (file) => {
      if (addMs(file.created_at, hours * HOUR) > now) return;
      await eraseFile(file.id);
      add('files', 1);
    });
  }

  /** The words are in the segments and, as copies, in the messages, the runs and the events of the two conversations of the meeting. Meetings removes them all. */
  async function sweepTranscripts(cutoff, add) {
    const due = (await collect('meetings', { status: { in: ENDED_MEETINGS } })).filter((meeting) => (meeting.ended_at ?? meeting.created_at) < cutoff);
    if (!due.length) return;
    const copied = new Set();
    for await (const event of rowsOf('events', { type: { in: [EVENTS.MESSAGE_DONE, EVENTS.MESSAGE_QUEUED] } })) {
      const { message } = event.data;
      if (message && holdsWords(message)) copied.add(event.data.conversation_id ?? message.conversation_id);
    }
    await eachMeeting(due, async (meeting) => {
      const conversations = [meeting.notes_conversation_id, meeting.conversation_id].filter(Boolean);
      const segments = await store.count('meeting_segments', { where: { meeting_id: meeting.id } });
      // looking only at the segments would miss a removal that was cut off after them
      if (!segments && !conversations.some((id) => copied.has(id)) && !(await wordsLeft(conversations))) return;
      await services.meetings.remove(meeting.id, 'transcript');
      add('meeting_segments', segments);
    });
  }

  const holdsWords = (message) => Boolean(message.origin === 'other_person' ? message.text : OUTSIDE_TEXT.test(JSON.stringify([message.content, message.text])));

  async function wordsLeft(conversations) {
    const where = { conversation_id: { in: conversations } };
    if (await store.count('runs', { where: { ...where, input: { isNull: false } } })) return true;
    for await (const message of rowsOf('messages', where)) if (holdsWords(message)) return true;
    return false;
  }

  async function sweepDeletedFiles(cutoff, add) {
    let left = false;
    for (const file of await collect('files', { deleted_at: { lt: cutoff } })) {
      try {
        await eraseFile(file.id);
        add('files', 1);
      } catch {
        left = true;
      }
    }
    // only a purge leaves a cloud computer with this mark
    for (const computer of await collect('computers', { kind: 'cloud' })) {
      if (!computer.current?.purge) continue;
      try {
        await destroyCloud(computer);
        add('computers', 1);
      } catch {
        left = true;
      }
    }
    if (left) await retryLater();
  }

  async function sweep(now) {
    const settings = await store.get('settings', store.userId);
    /** @type {Settings['retention']} */
    const keep = { ...COLUMNS.settings.retention.default, ...settings?.retention };
    const ago = (days) => addMs(now, -days * DAY);
    const isSet = (value) => typeof value === 'number' && value >= 0; // null = kept until the owner deletes it
    const deleted = {};
    const add = (collection, count) => { if (count) deleted[collection] = (deleted[collection] ?? 0) + count; };
    const removeOld = async (collection, where) => add(collection, await store.removeWhere(collection, { where }));
    const errors = [];
    const part = async (wanted, work) => {
      if (!wanted) return;
      try {
        await work();
      } catch (e) {
        errors.push(e);
      }
    };

    await part(isSet(keep.transient_events_minutes), () => removeOld('events', { transient: true, created_at: { lt: addMs(now, -keep.transient_events_minutes * 60000) } }));
    await part(isSet(keep.events_days), () => removeOld('events', { created_at: { lt: ago(keep.events_days) } }));
    await part(isSet(keep.activity_days), () => removeOld('activity', { at: { lt: ago(keep.activity_days) } }));
    await part(true, () => removeOld('jobs', { status: 'done', updated_at: { lt: ago(DONE_JOB_DAYS) } }));
    let needed;
    await part(true, async () => { needed = await neededConversations(); });
    await part(needed, () => sweepTemporary(now, needed, add));
    await part(needed && isSet(keep.conversations_days), () => sweepConversations(now, keep.conversations_days, needed, add));
    await part(true, async () => {
      for (const conversation of await collect('conversations', { kind: 'proactive', archived: false })) {
        if (lastUse(conversation) < ago(PROACTIVE_ARCHIVE_DAYS)) await store.updateIf('conversations', conversation.id, { archived: true }, {});
      }
    });
    await part(isSet(keep.meeting_audio_hours), () => sweepRecordings(now, keep.meeting_audio_hours, add));
    await part(isSet(keep.meeting_transcript_days), () => sweepTranscripts(ago(keep.meeting_transcript_days), add));
    await part(isSet(keep.files_days), async () => {
      const old = await collect('files', { deleted_at: null, created_at: { lt: ago(keep.files_days) } });
      await services.files.removeMany(old.map((file) => file.id));
    });
    // what a purge could not delete is marked LONG_AGO and is tried again also when deleted files are kept without an end
    await part(true, () => sweepDeletedFiles(isSet(keep.deleted_grace_days) ? ago(keep.deleted_grace_days) : addMs(LONG_AGO, 1), add));
    if (errors.length) throw KapkaError.from(errors[0]);
    return { deleted };
  }

  // ----- export -----

  async function* exportFiles() {
    const json = (rows) => new TextEncoder().encode(JSON.stringify(rows, null, 1));
    for (const collection of COLLECTIONS) {
      let cursor;
      let part = 1;
      do {
        const page = await store.list(collection, { limit: PAGE, ...(cursor && { cursor }) });
        yield { name: `data/${collection}${part > 1 ? `-${part}` : ''}.json`, bytes: json(page.items.map((row) => withoutSecrets(row, SECRET_COLUMN))) };
        cursor = page.next_cursor;
        part++;
      } while (cursor);
    }
    const missing = [];
    for await (const file of rowsOf('files', { deleted_at: null })) {
      const bytes = await store.getBlob(file.id).catch(() => null);
      const name = file.name.replace(/[\\/:*?"<>|\p{Cc}]/gu, '_').replace(/[. ]+$/, '');
      if (bytes) yield { name: `files/${file.id}-${name}`, bytes };
      else missing.push(`${file.id} ${file.name}`);
    }
    if (missing.length) yield { name: 'files/ЛИПСВАЩИ.txt', bytes: new TextEncoder().encode(`Тези файлове не можаха да бъдат прочетени:\n${missing.join('\n')}\n`) };
  }

  const exportAll = () => streamOf(zip(exportFiles(), localParts(nowIso(), COLUMNS.profiles.timezone.default)));

  // ----- reset and delete -----

  /** The one session that stays signed in. */
  async function sessionToKeep(wantedId) {
    const now = nowIso();
    const live = (await collect('auth_tokens', { kind: { in: ['session', 'supabase'] }, revoked_at: null })).filter((t) => !t.expires_at || t.expires_at > now);
    const usedAt = (t) => [t.last_used_at, t.presence?.at, t.created_at].filter(Boolean).sort().at(-1);
    return live.find((t) => t.id === wantedId) ?? live.sort((a, b) => (usedAt(a) < usedAt(b) ? 1 : -1))[0] ?? null;
  }

  /**
   * What the owner wants to go on reading: the conversation is archived, nobody can write in it, and only its words and the names of its files stay.
   * @returns {Promise<Set<string>>} the kept conversations
   */
  async function keepToRead({ main, chats }) {
    const ids = new Set();
    if (!main && !chats) return ids;
    const mainId = (await store.findOne('agents'))?.main_conversation_id;
    const [year, month, day] = nowIso().slice(0, 10).split('-');
    for (const row of await collect('conversations')) {
      const isMain = row.kind === 'main' || row.id === mainId;
      if (!(row.read_only || (main && isMain) || (chats && !isMain && row.kind === 'chat' && !row.temporary))) continue;
      ids.add(row.id);
      if (row.read_only) continue;
      for (const message of await collect('messages', { conversation_id: row.id })) {
        const content = message.content.filter((b) => b?.type === 'text' || b?.type === 'kapka_file');
        const isSeen = !message.hidden && message.status !== 'queued' && ['owner', 'agent', 'channel_in', 'other_person'].includes(message.origin);
        if (!isSeen || !(content.length || message.text.trim())) await store.remove('messages', message.id);
        else await store.update('messages', message.id, { content, run_id: null, ...(message.status === 'streaming' && { status: 'stopped' }) });
      }
      await store.update('conversations', row.id, {
        kind: 'chat', archived: true, read_only: true, pinned: false, temporary: false, ...(isMain && { title: `Основният разговор до ${day}.${month}.${year} г.` }),
        summary: null, context_from_seq: 0, last_context_hash: null, prefix_hash: null, active_run_id: null, channel_id: null, channel_thread: null, task_id: null, meeting_id: null, page_id: null,
      });
    }
    return ids;
  }

  /** @param {'reset'|'delete'} mode @param {{session_id?:string, keep_memories?:boolean, keep_activity?:boolean, keep_main?:boolean, keep_chats?:boolean, keep_files?:boolean, keep_pages?:boolean}} [opts]   only a real `true` keeps something; files and pages stay after a reset anyway */
  async function purgeUser(mode, { session_id: sessionId, ...keep } = {}) {
    if (!Object.hasOwn(KEEP, mode)) throw new KapkaError('bad_request', `unknown purge: ${String(mode)}`);
    const isReset = mode === 'reset';
    const kept = new Set(KEEP[mode]);
    if (isReset && keep.keep_memories === true) kept.add('memories');
    if (isReset && keep.keep_activity === true) kept.add('activity');
    const keepsPages = !isReset && keep.keep_pages === true;
    if (keepsPages) for (const collection of ['pages', 'page_versions', 'page_comments']) kept.add(collection);
    const staysFile = (file) => keep.keep_files === true && file.deleted_at === null && file.origin !== 'meeting';
    const doomed = COLLECTIONS.filter((collection) => !kept.has(collection));
    const before = new Map();
    for (const collection of doomed) before.set(collection, await store.count(collection));

    const notDone = [];
    /** An outside service that does not answer must not keep the owner's data alive. */
    const attempt = async (what, work) => {
      try {
        await work();
        return true;
      } catch {
        notDone.push(what);
        return false;
      }
    };

    // 1. what lives outside, while its row and its secret still exist
    for (const computer of await collect('computers')) {
      if (computer.kind === 'cloud') {
        const gone = await attempt(`computer:${computer.id}`, () => destroyCloud(computer));
        if (!gone) await store.updateIf('computers', computer.id, { status: 'error', secret_enc: null, current: { purge: true } }, {});
      } else if (computer.status !== 'revoked') await attempt(`computer:${computer.id}`, () => services.computers.revoke(computer.id));
    }
    // the device tokens go here too, whatever the computers service answered
    for (const token of await collect('auth_tokens', { kind: 'device', revoked_at: null })) await store.updateIf('auth_tokens', token.id, { revoked_at: nowIso() }, {});
    let session = null;
    if (!isReset) {
      session = await sessionToKeep(sessionId);
      // the rows of ended Supabase sessions go too, so the time takes their place: only the kept one and new ones come in
      if (await store.count('auth_tokens', { where: { kind: 'supabase' } })) await store.update('profiles', store.userId, { sessions_ended_at: nowIso() });
      for (const channel of await collect('channels')) await attempt(`channel:${channel.kind}`, () => services.channels.remove(channel.kind, { forget: true }));
      for (const connection of await collect('connections')) await attempt(`connection:${connection.id}`, () => services.connections.remove(connection.id));
    }

    const toRead = await keepToRead({ main: keep.keep_main === true, chats: keep.keep_chats === true });

    // 2. the rows; again when a job that was just ending wrote something meanwhile
    const stuckFiles = new Set();
    const removeAll = async (collection) => {
      if (collection === 'auth_tokens' && session) return store.removeWhere(collection, { where: { id: { neq: session.id } } });
      if (collection === 'computers') {
        let count = await store.removeWhere(collection, { where: { kind: { neq: 'cloud' } } });
        for (const cloud of await collect(collection)) if (!cloud.current?.purge) count += Number(await store.remove(collection, cloud.id));
        return count;
      }
      if (toRead.size && (collection === 'conversations' || collection === 'messages')) {
        const gone = (await collect(collection)).filter((row) => !toRead.has(row.conversation_id ?? row.id)).map((row) => row.id);
        for (let i = 0; i < gone.length; i += 100) await store.removeWhere(collection, { where: { id: { in: gone.slice(i, i + 100) } } });
        return gone.length;
      }
      if (collection !== 'files') return store.removeWhere(collection, { where: {} });
      let count = 0;
      for (const file of await collect(collection)) {
        if (stuckFiles.has(file.id) || staysFile(file)) continue;
        if (await attempt(`file:${file.id}`, () => eraseFile(file.id))) count++;
        else {
          stuckFiles.add(file.id);
          await leaveFileForLater(file.id);
        }
      }
      return count;
    };
    for (let pass = 0; pass < 3; pass++) {
      let removed = 0;
      for (const collection of doomed) removed += await removeAll(collection);
      if (!removed) break;
    }

    // 3. what stays must not point to what is gone
    if (isReset || keepsPages) await clearPageReferences();
    if (isReset) await clearReferences();
    if (notDone.some((what) => /^(?:file|computer):/.test(what))) await retryLater();

    const deleted = {};
    for (const collection of doomed) {
      const count = before.get(collection) - (collection === 'jobs' ? 0 : await store.count(collection));
      if (count > 0) deleted[collection] = count;
    }
    if (isReset) {
      await services.activity.append({ type: 'control', actor: 'owner', targets: [], summary: 'Тед беше нулиран', ok: true, result: { deleted, ...(notDone.length && { not_done: notDone }) } });
    }
    return { deleted, not_done: notDone };
  }

  async function clearPageReferences() {
    for (const page of await collect('pages')) {
      if (page.schedule_id || page.task_id || page.meeting_id) await store.updateIf('pages', page.id, { schedule_id: null, task_id: null, meeting_id: null }, {});
    }
  }

  async function clearReferences() {
    for (const channel of await collect('channels', { status: { neq: 'off' } })) await store.updateIf('channels', channel.id, { status: 'off' }, {});
    const agent = await store.findOne('agents');
    if (!agent) return;
    await store.update('agents', agent.id, {
      state: 'setup', state_reason: null, state_changed_at: nowIso(), main_conversation_id: null, selected_computer_id: null, first_responsibility: null, setup_done_at: null,
    });
  }

  return { sweep, exportAll, purgeUser };
}
