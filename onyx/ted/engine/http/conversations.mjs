// Work on whole conversations that no service offers: taking back what came after a message, a copy up to a message, and removal without a trace.
import { KapkaError } from '../errors.mjs';
import { EVENTS } from '../events.mjs';
import { listAll } from '../rules/engine.mjs';
import { newId } from '../ids.mjs';
import { nowIso } from '../time.mjs';
import { mine } from './input.mjs';

/** @typedef {import('../services.mjs').Services} Services */
/** @typedef {import('../types.mjs').Conversation} Conversation */
/** @typedef {import('../types.mjs').Message} Message */

const NO_CONVERSATION = 'Този разговор вече го няма.';
const NO_MESSAGE = 'Това съобщение вече го няма.';
const CHANGES = ['write', 'send', 'spend', 'delete'];
const PARTS = ['messages', 'runs', 'approvals', 'signin_requests', 'followups'];
const STOP_WAIT_MS = 5000;
const BATCH = 200;
/** Doing these once more changes nothing that stays: the answer to the owner, a note about progress, the wait for something. */
const REPEATABLE = new Set(['message_owner', 'ask_owner', 'notify_owner', 'task_update', 'task_wait', 'site_signin_request']);

const refuse = (message, userMessage) => new KapkaError('invalid_state', message, { userMessage });
const isOwnerWords = (row) => row.role === 'user' && row.origin === 'owner' && !row.display_only;

export const findConversation = (store, id) => mine(store, 'conversations', id, NO_CONVERSATION);
export const findMessage = (store, id) => mine(store, 'messages', id, NO_MESSAGE);

/** The copies in the event log would bring back what was removed. @param {Services['store']} store @param {(data:any) => boolean} belongs */
async function removeEvents(store, belongs) {
  const seqs = (await listAll(store, 'events')).filter((event) => belongs(event.data)).map((event) => event.seq);
  for (let i = 0; i < seqs.length; i += 100) await store.removeWhere('events', { where: { seq: { in: seqs.slice(i, i + 100) } } });
}

const conversationOfEvent = (data) => data.conversation_id
  ?? (data.message ?? data.followup ?? data.approval ?? data.request ?? data.entry)?.conversation_id ?? data.conversation?.id;

/** Whether something was really done in these rows: it would be done a second time. Not sure counts as done. */
async function holdsAction({ store, tools }, rows) {
  const results = new Map();
  for (const row of rows) for (const block of row.content) if (block?.type === 'tool_result') results.set(block.tool_use_id, block);
  for (const row of rows) {
    for (const block of row.content) {
      if (block?.type !== 'tool_use' || REPEATABLE.has(block.name)) continue;
      const spec = tools.get(block.name);
      if (spec && (spec.read_only_ok || spec.action_class === 'read')) continue;
      const result = results.get(block.id);
      const said = (Array.isArray(result?.content) ? result.content.map((b) => b?.text ?? '').join(' ') : String(result?.content ?? ''));
      if (result && (!result.is_error || /не е сигурно/i.test(said))) return true;
    }
  }
  // an app call may read or change; only the log knows which
  const runs = [...new Set(rows.map((row) => row.run_id).filter(Boolean))];
  for (let i = 0; i < runs.length; i += 100) {
    const where = { run_id: { in: runs.slice(i, i + 100) }, type: 'tool_call', tool: 'app_call', action_class: { in: CHANGES }, ok: true };
    if (rows.some((row) => row.content.some((b) => b?.type === 'tool_use' && b.name === 'app_call')) && await store.count('activity', { where })) return true;
  }
  return false;
}

/** Approvals and sign-ins that belong only to the removed part: nobody would hear the answer. */
async function letGo({ store, services }, where) {
  for (const row of await listAll(store, 'approvals', { where: { ...where, status: { in: ['pending', 'approved'] }, consumed_at: null } })) await services.approvals.cancel(row.id);
  for (const row of await listAll(store, 'signin_requests', { where: { ...where, status: { in: ['pending', 'filling'] } } })) {
    const request = await store.updateIf('signin_requests', row.id, { status: 'cancelled', form_token_hash: null }, { status: row.status });
    if (request) await services.emit(EVENTS.SIGNIN_UPDATED, { request });
  }
}

/**
 * Takes away everything after one message of the owner and lets Kapka answer it anew. The message keeps its id.
 * @param {Services} services @param {string} messageId @param {{text?:string}} [edit]   with a text the message itself is changed; then it must be the owner's
 * @returns {Promise<{message:Message, run:import('../types.mjs').Run}>}
 */
export async function answerAgain(services, messageId, { text } = {}) {
  const { store, loop } = services;
  const given = await findMessage(store, messageId);
  const conversation = await findConversation(store, given.conversation_id);
  if (conversation.read_only) throw refuse('the conversation is only kept', 'Този разговор е запазен само за четене.');
  if (text !== undefined && !isOwnerWords(given)) throw refuse('only words of the owner can be edited', 'Може да промениш само свое съобщение.');
  const busy = () => refuse('a run is active', 'Тед още работи по този разговор. Спри го или го изчакай.');
  if (conversation.active_run_id || given.seq === null) throw busy();
  const from = isOwnerWords(given) ? given
    : await store.findOne('messages', { where: { conversation_id: conversation.id, role: 'user', origin: 'owner', display_only: false, seq: { lt: given.seq } }, order: [['seq', 'desc']] });
  if (!from) throw refuse('no message of the owner before it', 'Преди този отговор няма твое съобщение, от което да започна.');
  const removed = await listAll(store, 'messages', { where: { conversation_id: conversation.id, seq: { gt: from.seq } }, order: [['seq', 'asc']] });
  if (await holdsAction(services, removed)) throw refuse('the removed part holds an action that was done', 'След това съобщение Тед вече е направил нещо, което не може да се върне. Напиши му ново съобщение.');

  const words = text === undefined ? {} : {
    text, content: [{ type: 'text', text }, ...(from.text.trim() ? from.content.slice(1) : from.content)], feedback: null,
  };
  const isBeforeSummary = from.seq < conversation.context_from_seq;
  const { ok, rows } = await store.batch([
    // `last_seq` tells whether anybody has written since we looked
    { op: 'update', collection: 'conversations', id: conversation.id, patch: { last_context_hash: null, ...(isBeforeSummary && { summary: null, context_from_seq: 0 }) }, expect: { active_run_id: null, last_seq: conversation.last_seq } },
    ...removed.map((row) => ({ op: 'remove', collection: 'messages', id: row.id })),
    // it waits for its turn like any other word of the owner, so the loop starts the run
    { op: 'update', collection: 'messages', id: from.id, patch: { ...words, status: 'queued', seq: null, run_id: null }, expect: { seq: from.seq } },
  ]);
  if (!ok) throw busy();
  const gone = new Set([...removed.map((row) => row.id), from.id]);
  const runs = [...new Set(removed.map((row) => row.run_id).filter((id) => id && id !== from.run_id).concat(from.run_id ?? []))];
  for (let i = 0; i < runs.length; i += 100) await letGo({ store, services }, { run_id: { in: runs.slice(i, i + 100) }, conversation_id: conversation.id });
  await removeEvents(store, (data) => gone.has(data.message_id ?? data.message?.id));
  await loop.drain(conversation.id);
  const message = await store.get('messages', from.id) ?? rows.at(-1);
  const run = message.run_id ? await store.get('runs', message.run_id) : await store.findOne('runs', { where: { conversation_id: conversation.id }, order: [['created_at', 'desc']] });
  return { message, run };
}

/**
 * A new chat with everything up to one message.
 * @param {Services} services @param {string} id @param {string} fromId @returns {Promise<Conversation>}
 */
export async function fork(services, id, fromId) {
  const { store, emit } = services;
  const source = await findConversation(store, id);
  const last = await findMessage(store, fromId);
  if (last.conversation_id !== id) throw new KapkaError('not_found', 'the message is in another conversation', { userMessage: NO_MESSAGE });
  if (last.seq === null) throw refuse('the message is not finished', 'Изчакай съобщението да е готово.');
  const rows = await listAll(store, 'messages', { where: { conversation_id: id, seq: { lte: last.seq } }, order: [['seq', 'asc']] });
  const calls = last.content.filter((b) => b?.type === 'tool_use').map((b) => b.id);
  if (calls.length) {
    // a call without its result cannot be sent to the model
    const answer = (await listAll(store, 'messages', { where: { conversation_id: id, seq: { gt: last.seq }, origin: 'tool_results' }, order: [['seq', 'asc']] }))
      .find((row) => row.content.some((b) => calls.includes(b?.tool_use_id)));
    if (answer) rows.push(answer);
    else rows[rows.length - 1] = { ...last, content: last.content.filter((b) => b?.type === 'text') };
  }
  const isSummed = source.summary !== null && source.context_from_seq <= last.seq;
  const first = rows.findIndex((row) => row.seq >= source.context_from_seq) + 1;
  const now = nowIso();
  const made = await store.insert('conversations', {
    kind: 'chat', title: source.title.slice(0, 200).toWellFormed(), temporary: source.temporary, taint: source.taint, last_seq: rows.length, last_message_at: now,
    // Kapka's earlier thinking belongs to the other conversation
    thinking_valid_from_seq: rows.length + 1, ...(isSummed && { summary: source.summary, context_from_seq: first }),
  });
  try {
    for (let i = 0; i < rows.length; i += BATCH) {
      const { ok } = await store.batch(rows.slice(i, i + BATCH).map((row, n) => {
        const { id: _id, user_id: _user, updated_at: _at, run_id: _run, usage: _usage, feedback: _feedback, ...rest } = row;
        return { op: 'insert', collection: 'messages', row: { ...rest, id: newId('msg'), conversation_id: made.id, seq: i + n + 1, status: row.status === 'streaming' ? 'stopped' : row.status } };
      }));
      if (!ok) throw new KapkaError('conflict', 'the copy was not written');
    }
  } catch (e) {
    await store.removeWhere('messages', { where: { conversation_id: made.id } });
    await store.remove('conversations', made.id);
    throw e;
  }
  await emit(EVENTS.CONVERSATION_UPDATED, { conversation: made });
  return made;
}

/** @param {Services} services @param {string} id */
export async function removeConversation(services, id) {
  const { store, loop, followups, files } = services;
  const conversation = await findConversation(store, id);
  const agent = await store.findOne('agents');
  if (conversation.kind === 'main' || agent?.main_conversation_id === id) throw refuse('the main conversation stays', 'Основният разговор не се трие.');
  if (await store.findOne('tasks', { where: { conversation_id: id } })) throw refuse('the conversation of a task', 'Това е разговорът на задача. Архивирай задачата.');
  if (conversation.meeting_id && await store.get('meetings', conversation.meeting_id)) throw refuse('the conversation of a meeting', 'Това е разговорът на среща. Изтрий срещата.');
  const until = performance.now() + STOP_WAIT_MS;
  for (;;) {
    // a waiting text may start one more run when the first one ends
    await store.removeWhere('messages', { where: { conversation_id: id, status: 'queued' } });
    const open = await listAll(store, 'runs', { where: { conversation_id: id, status: { in: ['queued', 'running', 'waiting_approval', 'waiting_owner', 'waiting_signin', 'waiting_children', 'sleeping', 'paused'] } } });
    if (!open.length) break;
    for (const run of open) if (!run.stop_requested || !run.lock_owner) await loop.stopRun(run.id, 'owner');
    if (performance.now() > until) throw refuse('a step is still at work', 'Тед още довършва последната стъпка. Опитай пак след малко.');
    await new Promise((resolve) => { setTimeout(resolve, 100); });
  }
  await letGo({ store, services }, { conversation_id: id });
  for (const row of await listAll(store, 'followups', { where: { conversation_id: id, status: 'pending' } })) await followups.cancel(row.id);
  if (conversation.temporary) await files.removeMany((await listAll(store, 'files', { where: { conversation_id: id, deleted_at: null } })).map((file) => file.id));
  // the parts first: after a crash the conversation is still there and can be deleted again
  for (const part of PARTS) await store.removeWhere(part, { where: { conversation_id: id } });
  await removeEvents(store, (data) => conversationOfEvent(data) === id);
  await store.remove('conversations', id);
}
