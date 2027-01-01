// The agent loop. One job is one phase of a run: a model call, or the tools it asked for. Everything that must survive a crash is a row, and every
// change of `runs.pending` is a compare-and-set on its old value, so two workers, the owner's buttons and a step never overwrite each other.
import { KapkaError } from '../errors.mjs';
import { EVENTS } from '../events.mjs';
import { newId, randomToken } from '../ids.mjs';
import { canonical, validate } from '../json.mjs';
import { extractSources, hasOpenServerTool, normalizeAssistant, plainText, toModelMessages, toolUses, withCacheMark, wrapExternal } from '../model/transcript.mjs';
import { alwaysNeedsOwner, callClass } from '../rules/classify.mjs';
import { listAll } from '../rules/engine.mjs';
import { redact, redactText, sha256Hex } from '../secrets.mjs';
import { COLUMNS } from '../store/store.mjs';
import { addMs, localParts, nowIso } from '../time.mjs';
import { prompts } from './content.mjs';
import { buildContext } from './context.mjs';
import { skillIndex, systemPrompt } from './prompt.mjs';

/** @typedef {import('../types.mjs').Run} Run */
/** @typedef {import('../types.mjs').Message} Message */
/** @typedef {import('../types.mjs').Conversation} Conversation */
/** @typedef {import('../types.mjs').Taint} Taint */
/** @typedef {import('../types.mjs').Effort} Effort */
/** @typedef {import('../types.mjs').ActionClass} ActionClass */
/** @typedef {import('../types.mjs').Decision} Decision */
/** @typedef {import('../events.mjs').EventName} EventName */
/** @typedef {import('../store/store.mjs').UserStore} UserStore */
/** @typedef {import('../model/model.mjs').ModelClient} ModelClient */
/** @typedef {import('../tools/registry.mjs').ToolResult} ToolResult */

/** @typedef {Object} LoopDeps
 * @property {UserStore} store
 * @property {ModelClient} model
 * @property {import('../tools/registry.mjs').ToolRegistry} tools
 * @property {any} services
 * @property {{encrypt(plain:string, aad?:string):Promise<string>, decrypt(enc:string, aad?:string):Promise<string>}} cipher
 * @property {number} stepBudgetMs
 * @property {(type:EventName, data:object, transient?:boolean) => Promise<unknown>} emit
 */
/** @typedef {{run:Run, status:Run['status'], message?:Message}} StepResult */
/** `until` is the time of a 'time' wait. @typedef {{type:'approval'|'answer'|'computer'|'signin'|'children'|'owner'|'time', ref?:string, until?:string, computer_id?:string}} Wait */
/** @typedef {Object} PendingCall
 * @property {string} tool_use_id
 * @property {string} name
 * @property {object} input
 * @property {ActionClass} [action_class]
 * @property {Decision} [decision]
 * @property {'new'|'waiting'|'approved'|'executing'|'done'|'denied'|'handed_off'|'expired'|'cancelled'} status
 * @property {Wait} [wait]            only while status is 'waiting'
 * @property {string} [approval_id]
 * @property {ToolResult} [result]    stored as soon as it is known; present for every final status
 */
// `runs.pending` with an empty `calls` list means: the model has finished its turn, only the end of the run is left.

const TERMINAL = ['done', 'failed', 'stopped'];
const WAITING = ['waiting_approval', 'waiting_owner', 'waiting_signin', 'waiting_children', 'sleeping'];
const FINAL = new Set(['done', 'denied', 'handed_off', 'expired', 'cancelled']);
/** Runs that talk with the owner: what went wrong is told in the conversation itself. */
const TALKS = new Set(['chat', 'page', 'channel']);
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

const LOCK_MS = 60000;
const LOCK_RETRY_MS = 2000;
const WATCH_MS = 2000;
const TOOL_RESERVE_MS = 70000;
const MAX_TOKENS = 32000;
const SHORT_TOKENS = 16000;
const LONG_TOKENS = 64000;
const COMPACT_AT_TOKENS = 120000;
const MAX_PAUSE_RESUMES = 5;
const MAX_MODEL_RETRIES = 2;
const MAX_RECOVERIES = 3;
const MAX_CONTINUATIONS = 5;
const DAY_MS = 86400000;
const DETACHED_MAX_MS = 120000;
const TRIES = 40;

/** `runs.model_retries`: 1 and 2 count a failed connection; these mark the one special second try of a model call. */
const RETRY = Object.freeze({ timeout: 10, max_tokens: 20, schema: 30 });

const UNSURE = 'Не е сигурно дали действието е изпълнено. Провери, преди да опиташ пак.';
const REFUSED = 'Не мога да помогна с това. Мога да опитам, ако го формулираш по друг начин или ми кажеш каква е целта.';
const CLOSED = {
  stopped: 'Работата беше спряна. Това не е изпълнено.',
  failed: 'Работата беше прекъсната заради грешка. Това не е изпълнено.',
  run_cap: 'Работата стигна границата си за едно пускане. Това не е изпълнено.',
  cancelled: 'Отменено. Това не е изпълнено.',
};
const CHANGED = 'Условията се промениха, поискай ново одобрение.';
const DEFAULT_LIMITS = COLUMNS.settings.limits.default;
const NO_TAINT = Object.freeze({ untrusted: false, private: false });

/** Another worker has the run now: this step ends without a word. */
class LockLost extends Error {}

const text = (value) => ({ type: 'text', text: value });
const plain = (value) => JSON.parse(JSON.stringify(value));
const cut = (value, max) => {
  const chars = [...String(value ?? '').trim()];
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : chars.join('');
};
const union = (...taints) => ({ untrusted: taints.some((t) => t?.untrusted === true), private: taints.some((t) => t?.private === true) });
const same = (a, b) => canonical(a) === canonical(b);
const isTerminal = (run) => TERMINAL.includes(run.status);
/** What the owner has to be told on another channel is written down as a job in the same batch, so a crash cannot swallow it. */
const tellJob = (runId, what) => ({ kind: 'run_step', ref_id: runId, dedupe_key: `run:${runId}:${what}` });
const stepJob = (runId, runAt) => ({ kind: 'run_step', ref_id: runId, dedupe_key: runAt ? `run:${runId}:${runAt}` : `run:${runId}`, ...(runAt ? { run_at: runAt } : {}) });
const refusal = (value) => ({ ok: false, text: value });

/** A log line, a notification or a status on a screen must never stop the work. */
const quietly = async (work) => {
  try {
    return await work();
  } catch {
    return null;
  }
};

const log = (deps, run, entry) => quietly(() => deps.services.activity.append({
  actor: 'agent', run_id: run.id, task_id: run.task_id, conversation_id: run.conversation_id, ...entry,
}));

async function conversationOf(store, id) {
  const row = await store.get('conversations', id);
  if (!row) throw new KapkaError('not_found', 'no such conversation', { userMessage: 'Този разговор вече го няма.' });
  return row;
}

/** The same, for whoever wants to write in it. */
async function openConversation(store, id) {
  const row = await conversationOf(store, id);
  if (row.read_only) throw new KapkaError('invalid_state', 'the conversation is only kept', { userMessage: 'Този разговор е запазен само за четене. Започни нов.' });
  return row;
}

// ---------- events ----------

const waitingOn = (run) => {
  const wait = run.pending?.calls.find((c) => c.status === 'waiting')?.wait;
  return wait ? { waiting_on: { type: wait.type, id: wait.ref ?? null } } : {};
};
const tellStatus = (deps, run) => quietly(() => deps.emit(EVENTS.RUN_STATUS, { run_id: run.id, status: run.status, iterations: run.iterations, ...(WAITING.includes(run.status) ? waitingOn(run) : {}) }));
const tellMessage = (deps, message) => quietly(() => deps.emit(EVENTS.MESSAGE_DONE, { conversation_id: message.conversation_id, message }));

/** The task shows what its run does. What the owner stopped or paused stays as it is: tasks.update refuses or is not asked. */
async function showOnTask(deps, run, status) {
  if (!run.task_id) return;
  await quietly(async () => {
    const task = await deps.store.get('tasks', run.task_id);
    if (!task || task.status === status || task.status === 'paused' || (task.status === 'stopped' && status !== 'running')) return;
    await deps.services.tasks.update(task.id, { status });
  });
}

// ---------- rows ----------

/** Everything the model may see, oldest first. */
async function loadRows(store, conversation) {
  return listAll(store, 'messages', { where: { conversation_id: conversation.id, seq: { gte: conversation.context_from_seq } }, order: [['seq', 'asc']] });
}

/** Whether toModelMessages would send this row. */
const isSent = (row) => !row.display_only && !['queued', 'streaming', 'error', 'refused'].includes(row.status) && row.content.length > 0;

function resultBlock(call) {
  const result = call.result ?? refusal('Не е изпълнено.');
  const words = result.text || (result.ok ? 'Готово.' : 'Не е изпълнено.');
  return { type: 'tool_result', tool_use_id: call.tool_use_id, content: [text(words), ...(result.blocks ?? [])], ...(result.ok ? {} : { is_error: true }) };
}

/** The ONE row that answers every call of an assistant row, in call order. */
const resultsRow = (run, calls, seq) => ({
  conversation_id: run.conversation_id, seq, role: 'user', origin: 'tool_results', hidden: true, run_id: run.id, status: 'complete', content: calls.map(resultBlock),
});

/** Queued texts of the owner and notes, in the order they were written. @returns {Promise<Message[]>} */
const queuedRows = (store, conversationId) => listAll(store, 'messages', { where: { conversation_id: conversationId, status: 'queued' }, order: [['created_at', 'asc']] });

/** Gives the queued rows their place after everything that is there. */
async function flushOps(store, run) {
  const ops = [];
  for (const row of await queuedRows(store, run.conversation_id)) {
    ops.push({ op: 'update', collection: 'messages', id: row.id, patch: { status: 'complete', seq: await store.nextSeq(run.conversation_id), run_id: run.id }, expect: { status: 'queued' } });
  }
  return ops;
}

/** Tells the screens about the rows that a batch has put into the conversation. */
async function tellRows(deps, rows) {
  for (const row of rows) if (row && row.seq !== undefined && row.role === 'user' && !row.hidden) await tellMessage(deps, row);
}

const openServerTool = async (store, run) => hasOpenServerTool((await store.get('messages', run.pending.assistant_message_id))?.content ?? []);

// ---------- what a decision gives to the model ----------

/** The answer of an approval row that is decided already. null = still open. @returns {Promise<{status:PendingCall['status'], result?:ToolResult}|null>} */
function outcomeOfApproval(row) {
  if (!row) return { status: 'cancelled', result: refusal(CLOSED.cancelled) };
  switch (row.status) {
    case 'pending': return null;
    case 'approved': return { status: 'approved' };
    case 'denied': return { status: 'denied', result: refusal('Отказано от собственика') };
    case 'handed_off': return { status: 'handed_off', result: { ok: true, text: 'Собственикът го направи сам' } };
    case 'answered': return { status: 'done', result: { ok: true, text: `Собственикът отговори: ${row.answer?.text ?? ''}` } };
    case 'expired': return { status: 'expired', result: refusal('Няма отговор, не е изпълнено') };
    default: return { status: 'cancelled', result: refusal(CLOSED.cancelled) };
  }
}

function outcomeOfSignin(row) {
  if (!row) return { status: 'cancelled', result: refusal(CLOSED.cancelled) };
  if (row.status === 'pending' || row.status === 'filling') return null;
  if (row.status === 'done') return { status: 'done', result: { ok: true, text: 'Входът е направен.' } };
  if (row.status === 'skipped') return { status: 'done', result: { ok: true, text: 'Собственикът пропусна входа.' } };
  return { status: row.status === 'expired' ? 'expired' : 'cancelled', result: refusal('Няма вход') };
}

/** What a waiting call has got meanwhile, read from the row it waits for. null = nothing yet. */
async function outcomeOfWait(store, call) {
  const { type, ref } = call.wait ?? {};
  if ((type === 'approval' || type === 'answer') && ref) {
    const row = await store.get('approvals', ref);
    // a "yes" given while Kapka is paused is kept for after the pause
    if (row?.status === 'approved' && (await store.findOne('agents', {}))?.state === 'paused') return null;
    return outcomeOfApproval(row);
  }
  if (type === 'signin' && ref) return outcomeOfSignin(await store.get('signin_requests', ref));
  return null;
}

const settled = (call, { status, result }) => {
  const { wait: _wait, ...rest } = call;
  return { ...rest, status, ...(result ? { result } : {}) };
};

/**
 * Compare-and-set of one call. `change` gets the stored call and gives the new one, or null for "leave it".
 * @param {(call:PendingCall, run:Run) => PendingCall|null} change
 * @param {(run:Run) => object} [more] other fields of the run that change with it
 * @returns {Promise<Run|null>} null when nothing was changed
 */
async function patchCall(store, runId, toolUseId, change, more) {
  for (let i = 0; i < TRIES; i++) {
    const run = await store.get('runs', runId);
    const at = run?.pending?.calls.findIndex((c) => c.tool_use_id === toolUseId) ?? -1;
    if (at < 0 || isTerminal(run)) return null;
    const next = change(run.pending.calls[at], run);
    if (!next) return null;
    const pending = { ...run.pending, calls: run.pending.calls.with(at, plain(next)) };
    const saved = await store.updateIf('runs', runId, { pending, ...more?.(run) }, { pending: run.pending, usage: run.usage, denials: run.denials });
    if (saved) return saved;
  }
  throw new KapkaError('conflict', `the pending calls of ${runId} keep changing`);
}

// ---------- starting ----------

/** What the rules need to know about the server tool `web_search`, which the registry does not hold. */
const WEB_SEARCH = Object.freeze({
  name: 'web_search', description: '', input_schema: {}, action_class: 'read', adapter: 'model', default_decision: 'allow', parallel: false, read_only_ok: true, reviewable: false,
  always_scope: 'none', recipients: false, returns_untrusted: true, returns_private: false,
});

/** Decided before the run starts, because the search runs at the provider. Anything unclear means "no search". */
async function mayFindInWeb(deps, run, task) {
  const { store, services } = deps;
  try {
    const [settings, agent] = await Promise.all([store.get('settings', store.userId), store.findOne('agents', {})]);
    if (settings?.features?.web_search === false) return false;
    const resolved = { action_class: 'read', default_decision: null, targets: [], summary: 'Търсене в интернет' };
    const { decision } = await services.rules.decide({ tool: WEB_SEARCH, input: {}, resolved, run, task, agent, settings });
    if (decision !== 'allow') return false;
    await services.limits.checkQuota('web_search');
    return true;
  } catch (e) {
    if (e instanceof KapkaError) return false;
    throw e;
  }
}

const EFFORT_FIELD = { chat: 'effort_chat', page: 'effort_chat', channel: 'effort_chat', proactive: 'effort_proactive' };

/** The row of a new run; nothing is written. `input` keeps the text until the run has its turn. */
async function newRunRow(deps, conversation, input) {
  const { store } = deps;
  const settings = await store.get('settings', store.userId);
  const task = input.task_id ? await store.get('tasks', input.task_id) : null;
  if (input.task_id && !task) throw new KapkaError('not_found', 'no such task', { userMessage: 'Няма такава задача.' });
  // the model always sees something of the owner's: the context block, notes, earlier words, files. Any page may want exactly that.
  const taint = union(input.taint, conversation.taint, task?.taint, input.external ? { untrusted: true } : null, { private: true });
  const models = { ...COLUMNS.settings.model.default, ...settings?.model };
  const row = {
    id: newId('run'), kind: input.kind, status: 'queued', conversation_id: conversation.id, task_id: input.task_id ?? null, schedule_id: input.schedule_id ?? null,
    trigger: { type: input.trigger.type, ref: input.trigger.ref ?? null }, occurrence_key: input.occurrence_key ?? null, read_only: input.read_only === true, skill: input.skill ?? null,
    taint, effort: input.effort ?? models[EFFORT_FIELD[input.kind] ?? 'effort_task'],
    input: input.text === undefined && !input.external && !input.file_ids?.length ? null : {
      text: input.text ?? '', external: input.external ? wrapExternal(input.trigger.type, input.external) : null, file_ids: input.file_ids ?? [], via: input.via ?? 'system',
    },
  };
  row.web_search = await mayFindInWeb(deps, row, task);
  return row;
}

const isOwnerText = (run) => run.trigger.type === 'owner_message';

/** The row that starts a run. Only words the owner really wrote get the origin 'owner': briefs, schedules and notes never speak with the owner's authority. */
async function firstRow(store, run, seq) {
  const { text: words, external, file_ids: fileIds, via } = run.input;
  const files = [];
  for (const id of fileIds) {
    const file = await store.get('files', id);
    files.push({ type: 'kapka_file', file_id: id, name: file?.name ?? 'файл', mime: file?.mime ?? 'application/octet-stream' });
  }
  const outside = run.trigger.type === 'channel_message';
  const said = isOwnerText(run) || outside || run.trigger.type === 'page_comment' || (run.trigger.type === 'meeting' && via !== 'system');
  return {
    conversation_id: run.conversation_id, seq, role: 'user', origin: isOwnerText(run) ? 'owner' : outside ? 'channel_in' : 'note', hidden: !said, run_id: run.id, via, file_ids: fileIds, text: words,
    content: [...(words ? [text(words)] : []), ...(external ? [text(external)] : []), ...files],
  };
}

const titleOf = (conversation, words) => (conversation.kind === 'chat' && !conversation.title && words ? { title: cut(words.replace(/\s+/g, ' '), 60) } : {});

/** Gives a queued run its turn: one batch, so a crash leaves either nothing or a run that works. @returns {Promise<Run|null>} null when another run was faster */
async function activate(deps, run) {
  const { store } = deps;
  const conversation = await conversationOf(store, run.conversation_id);
  if (conversation.active_run_id !== null) return null;
  const taint = union(run.taint, conversation.taint);
  const ops = [
    { op: 'update', collection: 'conversations', id: conversation.id, patch: { active_run_id: run.id, taint, last_message_at: nowIso(), ...(isOwnerText(run) ? titleOf(conversation, run.input?.text) : {}) }, expect: { active_run_id: null, taint: conversation.taint } },
    { op: 'update', collection: 'runs', id: run.id, patch: { taint }, expect: { status: 'queued' } },
  ];
  if (run.input) ops.push({ op: 'insert', collection: 'messages', row: await firstRow(store, run, await store.nextSeq(conversation.id)) });
  // what was written while another run was still at work comes along
  ops.push(...await flushOps(store, run), { op: 'enqueue', job: stepJob(run.id) });
  const { ok, rows } = await store.batch(ops);
  if (!ok) return null;
  await quietly(() => deps.emit(EVENTS.CONVERSATION_UPDATED, { conversation: rows[0] }));
  await tellRows(deps, rows.slice(2, -1));
  await tellStarted(deps, rows[1]);
  return rows[1];
}

const tellStarted = (deps, run) => quietly(() => deps.emit(EVENTS.RUN_STARTED, { run_id: run.id, kind: run.kind, conversation_id: run.conversation_id, task_id: run.task_id }));

const CONVERSATION_KIND = { task: 'task', meeting: 'meeting', page: 'page', proactive: 'proactive', channel: 'channel' };

/**
 * Creates a run and, when nobody else works in its conversation, starts it. Otherwise it waits as 'queued'; a run that only waits is let go of its waits so it can end.
 * @param {LoopDeps} deps
 * @param {{kind:Run['kind'], conversation_id?:string, task_id?:string, schedule_id?:string, trigger:Run['trigger'], text?:string, external?:string, file_ids?:string[], via?:Message['via'], effort?:Effort, read_only?:boolean, skill?:string, occurrence_key?:string, taint?:Taint}} input
 * @returns {Promise<Run>}
 */
export async function startRun(deps, input) {
  const { store } = deps;
  const existing = async () => {
    const run = input.occurrence_key ? await store.findOne('runs', { where: { occurrence_key: input.occurrence_key } }) : null;
    // the first call may have been cut off between the row and its turn
    if (run?.status === 'queued') await drain(deps, run.conversation_id);
    return run ? store.get('runs', run.id) : null;
  };
  const before = await existing();
  if (before) return before;
  if (!input.text?.trim() && !input.external && !input.file_ids?.length) throw new KapkaError('bad_request', 'a run needs a text', { userMessage: 'Напиши какво да направя.' });

  let made = null;
  if (!input.conversation_id) {
    made = await store.insert('conversations', { kind: CONVERSATION_KIND[input.kind] ?? 'chat', ...(input.task_id ? { task_id: input.task_id } : {}) });
  }
  const conversation = made ?? await openConversation(store, input.conversation_id);
  let run;
  try {
    run = await store.insert('runs', await newRunRow(deps, conversation, input));
  } catch (e) {
    if (made) await quietly(() => store.remove('conversations', made.id));
    const other = e?.code === 'conflict' ? await existing() : null;
    if (other) return other;
    throw e;
  }
  const active = conversation.active_run_id ? await store.get('runs', conversation.active_run_id) : null;
  if (active && WAITING.includes(active.status)) await detachPending(deps, active);
  await drain(deps, conversation.id);
  return store.get('runs', run.id);
}

/**
 * Called after every end and after every queued text: queued words → a new run that reads them; else the oldest queued run gets its turn. Safe from two workers.
 * @param {LoopDeps} deps @param {string} conversationId @returns {Promise<void>}
 */
export async function drain(deps, conversationId) {
  await giveTurn(deps, conversationId);
}

async function giveTurn(deps, conversationId, opts = {}) {
  const { store } = deps;
  for (let i = 0; i < TRIES; i++) {
    const conversation = await store.get('conversations', conversationId);
    if (!conversation) return;
    if (conversation.active_run_id !== null) {
      const active = await store.get('runs', conversation.active_run_id);
      if (active && !isTerminal(active)) return;
      // a crash between the end of a run and the end of its bookkeeping
      if (active) await leave(deps, active);
      await store.updateIf('conversations', conversationId, { active_run_id: null }, { active_run_id: conversation.active_run_id });
      continue;
    }
    const waiting = await queuedRows(store, conversationId);
    if (waiting.length) {
      if (await startForQueued(deps, conversation, waiting, opts)) return;
      continue;
    }
    const next = await store.findOne('runs', { where: { conversation_id: conversationId, status: 'queued' }, order: [['created_at', 'asc']] });
    if (!next || await activate(deps, next)) return;
  }
  throw new KapkaError('conflict', `the conversation ${conversationId} keeps changing`);
}

/** One run for all words that wait. Everything is one batch, so two workers cannot both make a run. */
async function startForQueued(deps, conversation, waiting, { effort, trigger } = {}) {
  const { store } = deps;
  const owner = waiting.find((row) => row.origin === 'owner');
  const last = await store.findOne('runs', { where: { conversation_id: conversation.id }, order: [['created_at', 'desc']] });
  const taskId = conversation.task_id ?? null;
  const base = owner
    ? { kind: taskId ? 'task' : 'chat', trigger: { type: 'owner_message', ref: owner.id } }
    : { kind: last?.kind ?? (taskId ? 'task' : 'chat'), trigger: trigger ?? last?.trigger ?? { type: 'approval', ref: null }, read_only: last?.read_only === true, schedule_id: last?.schedule_id ?? undefined };
  const row = await newRunRow(deps, conversation, { ...base, effort, task_id: taskId ?? (owner ? undefined : last?.task_id ?? undefined) });
  const flush = await flushOps(store, row);
  if (!flush.length) return false;
  const { ok, rows } = await store.batch([
    { op: 'update', collection: 'conversations', id: conversation.id, patch: { active_run_id: row.id, last_message_at: nowIso(), ...titleOf(conversation, owner?.text) }, expect: { active_run_id: null, taint: conversation.taint } },
    { op: 'insert', collection: 'runs', row },
    ...flush,
    { op: 'enqueue', job: stepJob(row.id) },
  ]);
  if (!ok) return false;
  await quietly(() => deps.emit(EVENTS.CONVERSATION_UPDATED, { conversation: rows[0] }));
  await tellRows(deps, rows.slice(2, -1));
  await tellStarted(deps, rows[1]);
  return true;
}

/** Writes a row that waits for its place. Its time is always later than that of the ones before it, because the time gives the order. */
async function queueRow(store, row) {
  const before = await store.findOne('messages', { where: { conversation_id: row.conversation_id, status: 'queued' }, order: [['created_at', 'desc']] });
  const now = nowIso();
  return store.insert('messages', { ...row, seq: null, status: 'queued', created_at: before && before.created_at >= now ? addMs(before.created_at, 1) : now });
}

/** Puts outside text next to a conversation: the conversation and the run that works in it are marked for good. */
async function raiseTaint(store, collection, id, taint) {
  for (let i = 0; i < TRIES; i++) {
    const row = id ? await store.get(collection, id) : null;
    if (!row || same(union(row.taint, taint), union(row.taint))) return;
    if (await store.updateIf(collection, id, { taint: union(row.taint, taint) }, { taint: row.taint })) return;
  }
}

/** The owner's text as a decision, when the run waits for one or a question of this conversation is still open. @returns {Promise<{id:string, decision:object}|null>} */
async function asDecision(deps, conversation, active, input) {
  const { store, services } = deps;
  if (input.file_ids?.length || input.external) return null;
  const via = input.via === 'voice' || input.via === 'system' ? 'web' : input.via;
  if (active && ['waiting_owner', 'waiting_approval'].includes(active.status)) {
    const rows = [];
    for (const call of active.pending?.calls ?? []) {
      if (call.status !== 'waiting' || !['approval', 'answer', 'computer'].includes(call.wait?.type) || !call.wait.ref) continue;
      const row = await store.get('approvals', call.wait.ref);
      if (row?.status === 'pending' && !rows.some((r) => r.id === row.id)) rows.push(row);
    }
    // a waiting question takes any text as its answer; a waiting action only a clear yes or no
    const found = rows.length ? services.approvals.parseOwnerReply(input.text, active.status === 'waiting_owner' ? rows.filter((r) => r.kind === 'question') : rows) : null;
    if (found) return { id: found.approval_id, decision: { status: found.status, via, ...(found.answer ? { answer: found.answer } : {}) } };
  }
  // a question the conversation has left behind: only its number or the exact text of an option answers it
  const { items } = await store.list('approvals', { where: { conversation_id: conversation.id, status: 'pending', kind: 'question', detached: true, expires_at: { gt: nowIso() } }, limit: 2 });
  if (items.length !== 1 || !Array.isArray(items[0].preview?.options)) return null;
  const said = input.text.trim().toLowerCase().replace(/[.!)]+$/, '');
  const options = items[0].preview.options.map((o) => String(o).trim().toLowerCase());
  const index = options.includes(said) ? options.indexOf(said) : /^\d{1,2}$/.test(said) ? Number(said) - 1 : -1;
  return index >= 0 && index < options.length ? { id: items[0].id, decision: { status: 'answered', via, answer: { option_index: index } } } : null;
}

/**
 * The one way for the owner's words into a conversation. They are stored first and only then given a place, so nothing is lost.
 * `external`: something quoted, forwarded or shared with them; it is wrapped and marks the conversation. It never becomes a part of `text`.
 * @param {LoopDeps} deps @param {{conversation_id:string, text:string, file_ids?:string[], via:Message['via'], effort?:Effort, external?:string}} input
 * @returns {Promise<{message:Message, run:Run, queued:boolean}>}
 */
export async function submitOwnerText(deps, input) {
  const { store, services } = deps;
  const words = typeof input.text === 'string' ? input.text : '';
  if (!words.trim() && !input.file_ids?.length && !input.external?.trim()) throw new KapkaError('bad_request', 'an empty message', { userMessage: 'Напиши нещо или приложи файл.' });
  const conversation = await openConversation(store, input.conversation_id);
  const activeOf = async () => {
    const id = (await conversationOf(store, conversation.id)).active_run_id;
    const run = id ? await store.get('runs', id) : null;
    return run && !isTerminal(run) ? run : null;
  };
  const files = [];
  for (const id of input.file_ids ?? []) {
    const file = await store.get('files', id);
    if (!file) throw new KapkaError('not_found', 'no such file', { userMessage: 'Файлът не е намерен.' });
    files.push({ type: 'kapka_file', file_id: id, name: file.name, mime: file.mime });
    if (file.untrusted) input = { ...input, taintedFile: true };
  }
  const row = {
    conversation_id: conversation.id, role: 'user', origin: 'owner', via: input.via ?? 'web', text: words, file_ids: input.file_ids ?? [],
    content: [...(words.trim() ? [text(words)] : []), ...(input.external ? [text(wrapExternal(input.via ?? 'web', input.external))] : []), ...files],
  };

  const active = await activeOf();
  // an answer is only shown, so what is shared from the app together with it would be lost to the model: then it is a message (a channel quotes the question itself)
  const isShared = Boolean(input.external) && ['web', 'voice'].includes(row.via);
  const answer = isShared ? null : await asDecision(deps, conversation, active, { ...input, text: words });
  if (answer) {
    const decided = await services.approvals.decide(answer.id, answer.decision).then(() => true, (e) => {
      // decided a moment ago, or not allowed from here: then the text is just a text, and the model explains
      if (e instanceof KapkaError && ['invalid_state', 'forbidden', 'bad_request', 'conflict'].includes(e.code)) return false;
      throw e;
    });
    if (decided) {
      // the model hears it as the result of its call, so the words themselves are only shown
      const message = await store.insert('messages', { ...row, seq: await store.nextSeq(conversation.id), status: 'complete', display_only: true, run_id: active?.id ?? null });
      await tellMessage(deps, message);
      const run = await activeOf() ?? active ?? await store.findOne('runs', { where: { conversation_id: conversation.id }, order: [['created_at', 'desc']] });
      return { message, run, queued: false };
    }
  }

  if (input.external || input.taintedFile) {
    await raiseTaint(store, 'conversations', conversation.id, { untrusted: true });
    if (active) await raiseTaint(store, 'runs', active.id, { untrusted: true });
  }
  const { id } = await queueRow(store, row);
  // it may be waiting: then it lets go of the waits (approvals stay open) and reads the text now
  for (let i = 0; i < 3; i++) {
    const waiting = await activeOf();
    if (!waiting || !WAITING.includes(waiting.status)) break;
    await detachPending(deps, waiting);
  }
  await giveTurn(deps, conversation.id, { effort: input.effort });
  const message = await store.get('messages', id);
  const queued = message.status === 'queued';
  if (queued) await quietly(() => deps.emit(EVENTS.MESSAGE_QUEUED, { conversation_id: conversation.id, message }));
  const run = (message.run_id ? await store.get('runs', message.run_id) : null) ?? await activeOf();
  return { message, run, queued };
}

/**
 * A hidden row for the model: what became of something that had been let go. Read by the active run at its next step, or by a new one.
 * @param {LoopDeps} deps @param {{conversation_id:string, note:string, task_id?:string, trigger:Run['trigger']}} input @returns {Promise<Run>}
 */
export async function continueWithNote(deps, input) {
  const { store } = deps;
  const conversation = await conversationOf(store, input.conversation_id);
  const { id } = await queueRow(store, { conversation_id: conversation.id, role: 'user', origin: 'note', hidden: true, text: input.note, content: [text(input.note)] });
  const active = conversation.active_run_id ? await store.get('runs', conversation.active_run_id) : null;
  // news about one background agent must not end the wait for the others
  const letGo = active && WAITING.includes(active.status) && !(input.trigger.type === 'child_done' && ['waiting_children', 'sleeping'].includes(active.status));
  if (letGo) await detachPending(deps, active);
  await giveTurn(deps, conversation.id, { trigger: input.trigger });
  const row = await store.get('messages', id);
  const now = await conversationOf(store, conversation.id);
  return store.get('runs', row?.run_id ?? now.active_run_id);
}

// ---------- waiting calls ----------

/**
 * Stores the outcome of one waiting call; when nothing waits any more, the run goes on. Nothing happens to a call that is final already.
 * @param {LoopDeps} deps @param {string} runId @param {string} toolUseId
 * @param {{status:'new'|'approved'|'denied'|'handed_off'|'expired'|'cancelled'|'done', result?:ToolResult}} r 'new' = judge the call again from the beginning @returns {Promise<void>}
 */
export async function resolvePending(deps, runId, toolUseId, r) {
  const { store } = deps;
  const result = r.status === 'approved' || r.status === 'new' ? undefined : r.result ?? refusal('Не е изпълнено.');
  for (let i = 0; i < TRIES; i++) {
    const run = await store.get('runs', runId);
    const at = run?.pending?.calls.findIndex((c) => c.tool_use_id === toolUseId) ?? -1;
    if (at < 0 || isTerminal(run) || run.pending.calls[at].status !== 'waiting') return;
    const pending = { ...run.pending, calls: run.pending.calls.with(at, plain(settled(run.pending.calls[at], { status: r.status, result }))) };
    const goesOn = run.status !== 'paused' && !pending.calls.some((c) => c.status === 'waiting');
    const wakes = goesOn && WAITING.includes(run.status);
    const { ok, rows } = await store.batch([
      { op: 'update', collection: 'runs', id: runId, patch: { pending, ...(wakes ? { status: 'queued', wake_at: null } : {}) }, expect: { pending: run.pending, status: run.status } },
      ...(goesOn ? [{ op: 'enqueue', job: stepJob(runId) }] : []),
    ]);
    if (!ok) continue;
    if (wakes) await tellStatus(deps, rows[0]);
    return;
  }
  throw new KapkaError('conflict', `the pending calls of ${runId} keep changing`);
}

const LET_GO = {
  children: 'Изчакването на фоновите агенти беше прекъснато от ново съобщение. Те продължават да работят и ще се обадят, когато свършат.',
  computer: 'Компютърът на тази задача още е изключен и това не е изпълнено. Въпросът към собственика какво да се прави остава отворен.',
  time: 'Изчакването беше прекъснато от ново съобщение. Ако още е нужно, изчакай отново или направи напомняне.',
};

/**
 * The run lets go of what it waits for, so the conversation can go on. Approvals, questions and sign-ins stay open; their answer comes later as a note.
 * @param {LoopDeps} deps @param {Run} given @returns {Promise<void>}
 */
export async function detachPending(deps, given) {
  const { store } = deps;
  for (let i = 0; i < TRIES; i++) {
    const run = await store.get('runs', given.id);
    if (!run?.pending || !WAITING.includes(run.status)) return;
    const ops = [];
    const calls = [];
    for (const call of run.pending.calls) {
      if (call.status !== 'waiting') {
        calls.push(call);
        continue;
      }
      // decided at this very moment: then it is a result, or an approval that must still run
      const outcome = await outcomeOfWait(store, call);
      if (outcome) {
        calls.push(settled(call, outcome));
        continue;
      }
      const { type, ref } = call.wait;
      if (type === 'approval' || type === 'answer' || type === 'computer') {
        const row = await store.get('approvals', ref);
        // two calls may wait for one question about a computer
        if (!ops.some((o) => o.id === ref)) ops.push({ op: 'update', collection: 'approvals', id: ref, patch: { detached: true }, expect: { status: row.status, detached: row.detached } });
      } else if (type === 'signin') {
        const row = await store.get('signin_requests', ref);
        ops.push({ op: 'update', collection: 'signin_requests', id: ref, patch: { detached: true }, expect: { status: row.status } });
      }
      calls.push(settled(call, { status: 'done', result: { ok: true, text: LET_GO[type] ?? `Чака собственика (${ref}); още не е изпълнено.` } }));
    }
    const pending = plain({ ...run.pending, calls });
    const over = calls.every((c) => FINAL.has(c.status));
    const patch = { status: 'queued', wake_at: null, pending: over ? null : pending, ...(over ? { iterations: run.iterations + 1 } : {}) };
    const rows = [];
    if (over) {
      rows.push({ op: 'insert', collection: 'messages', row: resultsRow(run, calls, await store.nextSeq(run.conversation_id)) });
      if (!await openServerTool(store, run)) rows.push(...await flushOps(store, run));
    }
    const done = await store.batch([
      { op: 'update', collection: 'runs', id: run.id, patch, expect: { status: run.status, pending: run.pending } },
      ...ops, ...rows, { op: 'enqueue', job: stepJob(run.id) },
    ]);
    if (!done.ok) continue;
    await tellStatus(deps, done.rows[0]);
    await tellRows(deps, done.rows.slice(1 + ops.length, -1));
    return;
  }
  throw new KapkaError('conflict', `the run ${given.id} keeps changing`);
}

// ---------- ending ----------

/** Answers for every open call. A call that was started and never reported back is not called "not done". */
function closeCalls(calls, reason) {
  const unsure = [];
  const closed = calls.map((call) => {
    if (FINAL.has(call.status)) return call;
    if (call.status === 'executing') {
      unsure.push(call);
      return settled(call, { status: 'done', result: refusal(UNSURE) });
    }
    return settled(call, { status: 'cancelled', result: refusal(CLOSED[reason]) });
  });
  return { closed, unsure };
}

/** The "yes" that nobody will use, and what still asks for one. */
async function cancelWaits(deps, calls) {
  for (const call of calls) {
    if (FINAL.has(call.status) || call.status === 'executing') continue;
    const id = call.approval_id ?? (['approval', 'answer', 'computer'].includes(call.wait?.type) ? call.wait.ref : null);
    if (id) await quietly(() => deps.services.approvals.cancel(id));
    if (call.wait?.type === 'signin') {
      await quietly(async () => {
        const row = await deps.store.updateIf('signin_requests', call.wait.ref, { status: 'cancelled', form_token_hash: null }, { status: { in: ['pending', 'filling'] } });
        if (row) {
          const { form_token_hash: _secret, ...request } = row;
          await deps.emit(EVENTS.SIGNIN_UPDATED, { request });
        }
      });
    }
  }
}

const CHANGES = new Set(['write', 'send', 'spend', 'delete']);

/** The owner hears about an action nobody can vouch for. */
async function tellUnsure(deps, run, call) {
  await log(deps, run, {
    type: 'error', actor: 'system', tool: call.name, action_class: call.action_class ?? null, summary: `Прекъснато по средата: ${call.name}. ${UNSURE}`, input: call.input, ok: false, error_code: 'unknown_outcome', approval_id: call.approval_id ?? null,
  });
  if (call.action_class && !CHANGES.has(call.action_class)) return;
  await quietly(() => deps.services.notifications.create({
    kind: 'risk', importance: 'high', title: 'Провери едно действие', body: `Работата прекъсна точно докато Тед изпълняваше „${call.name}“. Не е сигурно дали е станало. Тед няма да го повтори сам.`,
    link: run.task_id ? { panel: 'tasks', id: run.task_id } : { panel: 'chat', id: run.conversation_id }, ref: { type: 'run', id: run.id }, dedupe_key: `unsure:${run.id}:${call.tool_use_id}`,
  }));
}

/**
 * One batch: every open call is answered, `pending` is empty and, when `patch` says so, the run has ended.
 * @returns {Promise<Run|null>} null when the run has ended already
 */
async function close(deps, runId, reason, patch = {}, { lock, rows = () => [], jobs = async () => [] } = {}) {
  const { store } = deps;
  for (let i = 0; i < TRIES; i++) {
    const run = await store.get('runs', runId);
    if (!run || isTerminal(run)) return null;
    if (lock && run.lock_owner !== lock) throw new LockLost();
    const calls = run.pending?.calls ?? [];
    if (!calls.length && !run.pending && !Object.keys(patch).length) return run;
    const { closed, unsure } = closeCalls(calls, reason);
    const ops = [];
    if (calls.length) ops.push({ op: 'insert', collection: 'messages', row: resultsRow(run, closed, await store.nextSeq(run.conversation_id)) });
    for (const row of rows(run)) ops.push({ op: 'insert', collection: 'messages', row: { ...row, conversation_id: run.conversation_id, run_id: run.id, seq: await store.nextSeq(run.conversation_id) } });
    const outbox = (await jobs(run)).map((job) => ({ op: 'enqueue', job }));
    const done = await store.batch([
      { op: 'update', collection: 'runs', id: run.id, patch: { pending: null, wake_at: null, ...patch }, expect: { status: run.status, pending: run.pending, ...(lock ? { lock_owner: lock } : {}) } },
      ...ops, ...outbox,
    ]);
    if (!done.ok) continue;
    await cancelWaits(deps, calls);
    for (const call of unsure) await tellUnsure(deps, run, call);
    for (const row of done.rows.slice(1, 1 + ops.length)) if (!row.hidden) await tellMessage(deps, row);
    return done.rows[0];
  }
  throw new KapkaError('conflict', `the run ${runId} keeps changing`);
}

/**
 * ONE tool_results row answers every open call; approvals nobody will use are cancelled. After it the conversation can always be sent.
 * @param {LoopDeps} deps @param {Run} run @param {'stopped'|'failed'|'run_cap'|'cancelled'} reason @returns {Promise<void>}
 */
export async function closePending(deps, run, reason) {
  await close(deps, run.id, reason);
}

/** After the end of a run: the conversation is free, the task knows, the next one gets its turn. Every part may be repeated. */
async function leave(deps, run) {
  await deps.store.updateIf('conversations', run.conversation_id, { active_run_id: null }, { active_run_id: run.id });
  if (run.task_id) await deps.services.tasks.settleAfterRun(run);
}

const endPatch = (status, error) => ({ status, error: error ?? null, finished_at: nowIso(), lock_owner: null, lock_until: null });

/** Ends a run in one batch and does what follows from it. @returns {Promise<Run>} */
async function end(deps, runId, status, { error, reason, lock } = {}) {
  const why = reason ?? (status === 'stopped' ? 'stopped' : status === 'failed' ? 'failed' : 'cancelled');
  const rows = (run) => (status === 'failed' && TALKS.has(run.kind)
    ? [{ role: 'assistant', origin: 'agent', display_only: true, status: 'error', text: `Не успях да довърша: ${error.message}`, content: [text(`Не успях да довърша: ${error.message}`)] }]
    : []);
  const jobs = async (row) => (status !== 'stopped' && await outwardOf(deps, row) ? [tellJob(row.id, 'final')] : []);
  const run = await close(deps, runId, why, endPatch(status, error), { lock, rows, jobs });
  if (!run) {
    // it has ended before; what follows may still be missing
    const ended = await deps.store.get('runs', runId);
    if (ended) await afterEnd(deps, ended);
    return ended;
  }
  // a row that was being written when the run ended would "write" for ever
  await quietly(async () => {
    for (const row of await listAll(deps.store, 'messages', { where: { run_id: run.id, status: 'streaming' } })) await deps.store.updateIf('messages', row.id, { status: 'error' }, { status: 'streaming' });
  });
  if (status === 'failed') await log(deps, run, { type: 'error', actor: 'system', summary: `Работата спря: ${error.message}`, ok: false, error_code: error.code });
  await quietly(() => deps.emit(EVENTS.RUN_DONE, { run_id: run.id, status: run.status, usage: run.usage }));
  await afterEnd(deps, run);
  return run;
}

async function afterEnd(deps, run) {
  await leave(deps, run);
  await drain(deps, run.conversation_id);
}

/** Whether something that follows from the end of this run was cut off by a crash. */
async function isLeft(store, run) {
  const conversation = await store.get('conversations', run.conversation_id);
  if (conversation?.active_run_id === run.id) return true;
  const task = run.task_id ? await store.get('tasks', run.task_id) : null;
  return Boolean(task && task.last_run_id !== run.id && ['queued', 'running', 'waiting_owner', 'waiting_approval', 'sleeping'].includes(task.status)
    && (await store.findOne('runs', { where: { task_id: task.id }, order: [['created_at', 'desc']] }))?.id === run.id);
}

/**
 * @param {LoopDeps} deps @param {Run} run @param {'done'|'failed'|'stopped'} status @param {{code:string, message:string}} [error] @returns {Promise<void>}
 */
export async function finishRun(deps, run, status, error) {
  await end(deps, run.id, status, { error: error ?? (status === 'failed' ? { code: 'internal', message: 'Нещо се обърка.' } : undefined) });
}

/**
 * Takes effect at once when no step is at work; a step that is at work sees the mark at its next look.
 * @param {LoopDeps} deps @param {string} runId @param {'owner'|'system'} reason @returns {Promise<Run>}
 */
export async function stopRun(deps, runId, reason) {
  const { store } = deps;
  const marked = await store.updateIf('runs', runId, { stop_requested: true, stop_reason: reason }, { status: { in: ['queued', 'running', 'paused', ...WAITING] } });
  if (!marked) {
    const run = await store.get('runs', runId);
    if (!run) throw new KapkaError('not_found', 'no such run', { userMessage: 'Тази работа вече я няма.' });
    return run;
  }
  const lock = await takeLock(store, runId);
  if (!lock) {
    // if its worker is dead, this job finds the mark once the lock has run out
    await store.enqueue(stepJob(runId, addMs(nowIso(), LOCK_RETRY_MS)));
    return marked;
  }
  return end(deps, runId, 'stopped', { lock });
}

// ---------- the owner on another channel ----------

const APP_KINDS = new Set(['web', 'push', 'voice', 'system']);
/** These think in the background; what they have to say they say with a tool. */
const SILENT_KINDS = new Set(['proactive', 'meeting']);
/** Waits that only the owner can end. */
const ASKS = new Set(['approval', 'answer', 'computer', 'signin']);
/** Trying again changes nothing for these; the answer stands in the app anyway. */
const NO_USE = new Set(['adapter_unavailable', 'needs_key', 'not_found', 'invalid_state', 'bad_request', 'forbidden', 'limit_reached']);
/** Letters and digits only: how two copies of the same text are compared. */
const bare = (value) => String(value ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * The outside channel where the owner last wrote in this conversation, as the router sees it. null = the owner reads the app, where everything stands already.
 * @returns {Promise<import('../types.mjs').Channel|null>}
 */
async function outwardOf(deps, run) {
  const { store, services } = deps;
  if (!services.channels || SILENT_KINDS.has(run.kind)) return null;
  const conversation = await store.get('conversations', run.conversation_id);
  if (!conversation) return null;
  const last = await store.findOne('messages', { where: { conversation_id: conversation.id, origin: 'owner' }, order: [['created_at', 'desc']] });
  if (last ? APP_KINDS.has(last.via) : conversation.kind !== 'channel') return null;
  const channel = conversation.kind === 'channel' && conversation.channel_id ? await store.get('channels', conversation.channel_id) : last && await store.findOne('channels', { where: { kind: last.via } });
  return channel && ['active', 'error'].includes(channel.status) ? channel : null;
}

/** The router keeps one row per key, so the same words never leave twice. A failure that may pass goes up: the job comes again. */
async function sendOut(deps, run, channel, said, key, more = {}) {
  let subject;
  if (channel.kind === 'email') {
    const letter = await deps.store.findOne('channel_messages', { where: { channel_id: channel.id, conversation_id: run.conversation_id, direction: 'in' }, order: [['created_at', 'desc']] });
    if (letter?.subject) subject = /^\s*(?:re|отг)\s*:/i.test(letter.subject) ? letter.subject : `Re: ${letter.subject}`;
  }
  try {
    await deps.services.channels.sendToOwner(said, { conversation_id: run.conversation_id, ...(subject ? { subject } : {}), ...more, idempotency_key: key });
  } catch (e) {
    if (!NO_USE.has(e?.code)) throw e;
    await log(deps, run, { type: 'error', actor: 'system', app: channel.kind, summary: 'Отговорът до теб не стигна по канала. Той е в приложението.', ok: false, error_code: e.code });
  }
}

/** What the run said at the end of its turns, without what the owner has got already and without "nothing to say". */
async function lastWords(deps, run, channel) {
  const { store } = deps;
  const rows = (await listAll(store, 'messages', { where: { conversation_id: run.conversation_id, run_id: run.id }, order: [['seq', 'asc']] })).filter((r) => r.seq !== null && !r.display_only);
  const turns = [];
  let open = null;
  const told = [];
  for (const row of rows) {
    if (row.role !== 'assistant') {
      open = null;
      continue;
    }
    if (['error', 'streaming'].includes(row.status)) continue;
    if (!open) turns.push(open = { said: [], over: true });
    if (row.text.trim()) open.said.push(row.text.trim());
    const calls = toolUses(row.content);
    open.over = !calls.length;
    for (const call of calls.filter((c) => c.name === 'message_owner')) {
      const sent = await store.findOne('channel_messages', { where: { idempotency_key: `${run.id}:${call.id}` } });
      if (sent?.channel_id === channel.id && sent.status !== 'failed') told.push(bare(sent.text));
    }
  }
  const last = turns.at(-1);
  let answers = turns.filter((t) => t.over).map((t) => t.said.join('\n\n'));
  // it said it together with its last action and had nothing to add
  if (last?.over && !answers.some(Boolean)) answers = [turns.findLast((t) => t.said.length)?.said.join('\n\n') ?? ''];
  if (run.status === 'done' && last && !last.over && !await store.count('followups', { where: { run_id: run.id, reason: 'run_cap' } })) {
    answers.push('Работата става дълга и спрях, за да те питам. Да продължа ли?');
  }
  return answers.filter((said) => {
    const letters = bare(said);
    return said && letters !== 'noop' && !(letters && told.some((t) => t.includes(letters)));
  });
}

/** The run has ended: its answer goes back to where the owner asked. A stopped run says nothing, a failed one says so. */
async function tellEnd(deps, run) {
  if (run.status === 'stopped') return;
  const channel = await outwardOf(deps, run);
  if (!channel) return;
  const words = await lastWords(deps, run, channel);
  if (run.status === 'failed') words.push(`Не успях да довърша: ${run.error?.message ?? 'нещо се обърка.'}`);
  if (words.length) await sendOut(deps, run, channel, words.join('\n\n'), `${run.id}:final`);
}

/** The run waits for the owner: the card goes to the channel where they wrote, once, whether this or the notification brings it. */
async function tellWaiting(deps, run) {
  const { store, services } = deps;
  const asks = (run.pending?.calls ?? []).filter((c) => c.status === 'waiting' && ASKS.has(c.wait?.type) && c.wait.ref);
  const channel = asks.length ? await outwardOf(deps, run) : null;
  if (!channel) return;
  for (const call of asks) {
    const key = `${run.id}:${call.tool_use_id}:card`;
    if (call.wait.type === 'signin') {
      const row = await store.get('signin_requests', call.wait.ref);
      if (row && ['pending', 'filling'].includes(row.status)) await sendOut(deps, run, channel, `Трябва ти да влезеш в ${row.origin}. Отвори Тед и влез оттам; после продължавам сам.`, key);
      continue;
    }
    const row = await store.get('approvals', call.wait.ref);
    if (row?.status !== 'pending' || row.expires_at <= nowIso()) continue;
    const cards = await store.list('channel_messages', { where: { channel_id: channel.id, direction: 'out', approval_id: row.id } });
    // a card of our own that was cut off is settled by the router, which never sends it again
    if (cards.items.some((card) => card.status !== 'failed' && card.idempotency_key !== key)) continue;
    // the notification may be on its way to the same channel: it leaves out a channel that has been served
    const notification = await store.findOne('notifications', { where: { dedupe_key: `approval:${row.id}` } });
    if (notification && !notification.channels_sent.includes(channel.kind)) {
      await store.updateIf('notifications', notification.id, { channels_sent: [...notification.channels_sent, channel.kind] }, { channels_sent: notification.channels_sent });
    }
    const button = (label, action) => ({ label, action, ref: row.id });
    const mayApprove = !['spend', 'delete'].includes(row.action_class) || services.channels.adapter(channel.kind).supportsButtons;
    const buttons = [...(row.kind === 'approve' ? [...(mayApprove ? [button('Разреши', 'approve')] : []), button('Откажи', 'deny')] : []), button('Отвори в Тед', 'open')];
    const title = { approve: 'Тед чака решение', handoff: 'Тед чака ти да направиш нещо', question: 'Тед има въпрос' }[row.kind];
    const about = row.kind === 'question' ? [row.preview?.question ?? row.summary, row.preview?.context].filter(Boolean).join('\n\n') : row.summary;
    await sendOut(deps, run, channel, `**${title}**\n\n${about}`, key, { buttons });
  }
}

// ---------- the step ----------

/** @returns {Promise<string|null>} the name of the lock, or null when another worker holds it */
async function takeLock(store, runId) {
  const me = randomToken();
  const patch = { lock_owner: me, lock_until: addMs(nowIso(), LOCK_MS) };
  const got = await store.updateIf('runs', runId, patch, { lock_owner: null }) ?? await store.updateIf('runs', runId, patch, { lock_until: { lte: nowIso() } });
  return got ? me : null;
}

/** @typedef {Object} Step
 * @property {LoopDeps} deps
 * @property {string} lock
 * @property {Run} run               read again after every change; the registry marks its taint
 * @property {() => number} left     milliseconds of the budget
 * @property {boolean} worked        a tool has run in this step
 * @property {boolean} released      the lock was given back together with the last write
 * @property {Message} [message]
 */

/** Reads the run again and makes sure it is still ours. */
async function refresh(step) {
  const run = await step.deps.store.get('runs', step.run.id);
  if (!run || run.lock_owner !== step.lock) throw new LockLost();
  // the same object: a tool that is running holds it
  Object.assign(step.run, run);
  return step.run;
}

/**
 * The write that ends a phase: the run, its rows and the next job together, and the lock goes back with them.
 * @returns {Promise<{ok:boolean, rows:object[]}>} ok:false = the run has changed meanwhile, look again
 */
async function commit(step, patch, ops = [], { next = true, runAt, expect = {} } = {}) {
  const { store } = step.deps;
  const done = await store.batch([
    { op: 'update', collection: 'runs', id: step.run.id, patch: { ...patch, recoveries: 0, lock_owner: null, lock_until: null }, expect: { lock_owner: step.lock, pending: step.run.pending, ...expect } },
    ...ops,
    ...(next ? [{ op: 'enqueue', job: stepJob(step.run.id, runAt) }] : []),
  ]);
  if (!done.ok) {
    await refresh(step); // throws when it is no longer ours
    return done;
  }
  step.released = true;
  Object.assign(step.run, done.rows[0]);
  return done;
}

const finish = async (step, status, opts = {}) => {
  const run = await end(step.deps, step.run.id, status, { ...opts, lock: step.lock });
  step.released = true;
  Object.assign(step.run, run);
};
const fail = (step, code, message) => finish(step, 'failed', { error: { code, message } });

/**
 * @param {LoopDeps} deps @param {string} runId @returns {Promise<StepResult>}
 */
export async function step(deps, runId) {
  const { store } = deps;
  const began = Date.now();
  const before = await store.get('runs', runId);
  if (!before) return { run: null, status: 'stopped' };
  if (isTerminal(before)) {
    if (await isLeft(store, before)) await afterEnd(deps, before);
    await tellEnd(deps, before);
    return { run: before, status: before.status };
  }
  if (before.status === 'paused' && !before.stop_requested) return { run: before, status: 'paused' };
  if (WAITING.includes(before.status) && !before.stop_requested) await tellWaiting(deps, before);
  const lock = await takeLock(store, runId);
  if (!lock) {
    await store.enqueue(stepJob(runId, addMs(nowIso(), LOCK_RETRY_MS)));
    return { run: before, status: before.status };
  }
  const state = { deps, lock, run: { ...before }, left: () => deps.stepBudgetMs - (Date.now() - began), worked: false, released: false };
  // a long tool or model call keeps the lock alive
  const beat = setInterval(() => {
    quietly(() => store.updateIf('runs', runId, { lock_until: addMs(nowIso(), LOCK_MS) }, { lock_owner: lock }));
  }, LOCK_MS / 3);
  beat.unref?.();
  try {
    await refresh(state);
    await work(state);
  } catch (e) {
    if (!(e instanceof LockLost)) throw e;
  } finally {
    clearInterval(beat);
    if (!state.released) await quietly(() => store.updateIf('runs', runId, { lock_owner: null, lock_until: null }, { lock_owner: lock }));
  }
  const run = await store.get('runs', runId) ?? state.run;
  return { run, status: run.status, ...(state.message ? { message: await store.get('messages', state.message.id) ?? state.message } : {}) };
}

async function work(state) {
  const { deps, run } = state;
  const { store, services } = deps;
  if (run.stop_requested) return finish(state, 'stopped');
  const conversation = await store.get('conversations', run.conversation_id);
  if (!conversation) return finish(state, 'stopped', {});
  if (conversation.active_run_id !== run.id) {
    // not its turn: only drain may start it
    return drain(deps, run.conversation_id);
  }

  const agent = await store.findOne('agents', {});
  if (agent?.state === 'paused' && run.kind !== 'chat') {
    const paused = await store.updateIf('runs', run.id, { status: 'paused' }, { lock_owner: state.lock, status: { in: ['queued', 'running', ...WAITING] } });
    if (run.task_id) {
      await quietly(async () => {
        const task = await store.get('tasks', run.task_id);
        if (task && task.status !== 'paused') await services.tasks.update(task.id, { status: 'paused' }, { paused_by: 'agent_pause' });
      });
    }
    if (paused) await tellStatus(deps, paused);
    return undefined;
  }

  const calls = run.pending?.calls;
  // the end of a turn costs nothing, and what the owner has approved is not held back by a limit
  const free = calls && (!calls.length || calls.some((c) => c.status === 'approved' || c.status === 'executing'));
  if (!free) {
    let limit;
    try {
      limit = await services.limits.checkRun(run);
    } catch (e) {
      if (e?.code !== 'limit_reached') throw e;
      return fail(state, 'limit_reached', e.userMessage);
    }
    if (limit.blocked_until) return commit(state, {}, [], { runAt: limit.blocked_until });
    if (limit.run_cap) return reachedCap(state, limit.run_cap);
  }

  // a look at a run that waits already must not ask the owner again
  state.waited = WAITING.includes(run.status);
  if (run.status !== 'running') {
    const started = await store.updateIf('runs', run.id, { status: 'running', started_at: run.started_at ?? nowIso() }, { lock_owner: state.lock, status: run.status });
    if (!started) {
      await refresh(state);
      return state.run.status === 'paused' ? undefined : work(state);
    }
    Object.assign(run, started);
    // a look at a run that still waits is no news
    if (!calls?.some((c) => c.status === 'waiting')) await tellStatus(deps, run);
  }
  if (!calls?.some((c) => c.status === 'waiting')) await showOnTask(deps, run, 'running');
  state.agent = agent;
  return run.pending ? toolsPhase(state) : modelPhase(state, conversation);
}

/** The run has used up its rounds: the work goes on in a new run, at most five times a day, then the owner is asked. */
async function reachedCap(state, cap) {
  const { deps, run } = state;
  const { store, services } = deps;
  const said = await store.findOne('messages', { where: { run_id: run.id, role: 'assistant', status: 'complete', text: { neq: '' } }, order: [['seq', 'desc']] });
  const where = { reason: 'run_cap', created_at: { gte: addMs(nowIso(), -DAY_MS) }, ...(run.task_id ? { task_id: run.task_id } : { conversation_id: run.conversation_id }) };
  const planned = await store.count('followups', { where: { ...where, run_id: run.id } });
  const tired = !planned && (await store.count('followups', { where })) >= MAX_CONTINUATIONS;
  if (run.task_id) {
    await quietly(() => services.tasks.update(run.task_id, {
      progress: { step: `Стигнах границата за едно пускане (${cap === 'iterations' ? 'стъпки' : 'действия'}).${tired ? '' : ' Продължавам след минута.'}` },
      ...(tired ? { needs_owner: true, blocked_reason: 'Работата става твърде дълга за един ден. Кажи дали да продължа.' } : {}),
    }));
  }
  if (!planned && !tired) {
    await services.followups.create({
      ...(run.task_id ? { task_id: run.task_id } : {}), conversation_id: run.conversation_id, run_id: run.id, note: `Продължи от: ${cut(said?.text || 'мястото, до което стигна. Виж последните резултати по-горе.', 800)}`,
      due_at: addMs(nowIso(), 60000), reason: 'run_cap', created_by: 'agent', read_only: run.read_only, taint: run.taint,
    });
  }
  if (tired) {
    await quietly(() => services.notifications.create({
      kind: 'decision', importance: 'high', title: 'Работата става дълга', body: 'Тед продължи тази работа вече няколко пъти днес. Кажи дали да продължи.',
      link: run.task_id ? { panel: 'tasks', id: run.task_id } : { panel: 'chat', id: run.conversation_id }, ref: { type: 'run', id: run.id }, dedupe_key: `run_cap:${run.id}`,
    }));
  }
  return finish(state, 'done', { reason: 'run_cap' });
}

// ---------- tools ----------

/** What the registry and the rules need besides the call. */
async function surroundings(deps, run) {
  const { store } = deps;
  const [task, agent, settings, profile] = await Promise.all([
    run.task_id ? store.get('tasks', run.task_id) : null, store.findOne('agents', {}), store.get('settings', store.userId), store.get('profiles', store.userId),
  ]);
  return { store, services: deps.services, run, task, agent, settings, profile, emit: deps.emit };
}

const contextOf = (around, call, more) => ({ ...around, tool_use_id: call.tool_use_id, idempotency_key: `${around.run.id}:${call.tool_use_id}`, signal: new AbortController().signal, ...more });
const connectionOf = (store, call) => (call.name === 'app_call' && typeof call.input?.connection_id === 'string' ? store.get('connections', call.input.connection_id) : null);
const sentence = (error) => {
  const known = KapkaError.from(error);
  return { ...refusal(`Грешка (${known.code}): ${redactText(known.userMessage)}`), ...(known.code === 'not_connected' && { error_code: known.code }) };
};

/**
 * Step D: what may happen with one call. Nothing is changed here.
 * @returns {Promise<{kind:'refuse', result:ToolResult}|{kind:'deny'|'run'|'ask'|'handoff', spec:object, resolved:object, action_class:ActionClass, outcome:object, taint:string}>}
 */
async function judge(deps, around, call, approved = false) {
  const spec = deps.tools.get(call.name);
  if (!spec) return { kind: 'refuse', result: refusal('Няма такъв инструмент.') };
  const checked = validate(spec.input_schema, call.input);
  if (!checked.ok) return { kind: 'refuse', result: refusal(redactText(`Грешни данни за ${call.name}: ${checked.errors.slice(0, 10).join('; ')}`).slice(0, 2000)) };
  try {
    const resolved = await spec.resolve(call.input, contextOf(around, call, { decision: call.decision ?? 'ask', approval_id: call.approval_id ?? null, resolved: null }));
    const { run, task, agent, settings } = around;
    const outcome = await deps.services.rules.decide({ tool: spec, input: call.input, resolved, run, task, agent, settings, tool_use_id: call.tool_use_id, ...(approved ? { approved: true } : {}) });
    const actionClass = callClass(spec, call.input, resolved, await connectionOf(deps.store, call));
    let kind = { deny: 'deny', allow: 'run', ask: 'ask', handoff: 'handoff' }[outcome.decision];
    // money and removals outside Kapka need a stored yes, whatever a rule says
    if (kind === 'run' && !approved && alwaysNeedsOwner(actionClass, spec, resolved)) kind = 'ask';
    if ((kind === 'ask' || kind === 'handoff') && run.read_only) kind = 'deny';
    return { kind, spec, resolved, action_class: actionClass, outcome, taint: canonical(union(run.taint)) };
  } catch (e) {
    // the computer of a task is off: the owner chooses what happens, not the model
    const off = e instanceof KapkaError ? e.details?.computer_off : null;
    if (off && !approved && around.run.task_id && !around.run.read_only) return { kind: 'computer_off', spec, computer_id: off };
    return { kind: 'refuse', result: sentence(e) };
  }
}

async function toolsPhase(state) {
  const { deps, run } = state;
  const { store } = deps;
  const around = await surroundings(deps, run);
  const limits = { ...DEFAULT_LIMITS, ...around.settings?.limits };
  /** @type {Map<string, Awaited<ReturnType<typeof judge>>>} */
  const judged = new Map();
  const mine = new Set(); // started by this step
  await pickUp(state);

  for (;;) {
    await refresh(state);
    if (run.stop_requested) return finish(state, 'stopped');
    if (run.status === 'paused') return undefined;
    const calls = run.pending?.calls;
    if (!calls) return commit(state, {});
    if (!calls.length) return endTurn(state);
    if (run.denials >= limits.max_denials_per_run && calls.some((c) => c.status === 'denied')) {
      return fail(state, 'too_many_denials', 'Твърде много от действията бяха отказани от правилата.');
    }

    const interrupted = calls.find((c) => c.status === 'executing' && !mine.has(c.tool_use_id));
    if (interrupted) {
      await afterCrash(state, around, interrupted, mine);
      continue;
    }
    const due = calls.find((c) => c.status === 'waiting' && c.wait?.type === 'time' && c.wait.until <= nowIso());
    if (due) {
      const hour = localParts(nowIso(), around.profile?.timezone ?? COLUMNS.profiles.timezone.default).time;
      await patchCall(store, run.id, due.tool_use_id, (c) => (c.status === 'waiting' ? settled(c, { status: 'done', result: { ok: true, text: `Време е: ${hour}.` } }) : null));
      continue;
    }

    // all new calls are judged first, so the owner gets every question at once
    const unknown = calls.find((c) => c.status === 'new' && !judged.has(c.tool_use_id));
    if (unknown) {
      const verdict = await judge(deps, around, unknown);
      judged.set(unknown.tool_use_id, verdict);
      if (verdict.kind !== 'run' && !isSignin(unknown, verdict)) await holdBack(state, unknown, verdict);
      continue;
    }

    const ready = calls.filter((c) => c.status === 'new' || c.status === 'approved');
    if (ready.length) {
      if (state.left() < TOOL_RESERVE_MS && (state.worked || deps.stepBudgetMs >= TOOL_RESERVE_MS)) {
        if ((await commit(state, {})).ok) return undefined;
        continue;
      }
      const [first] = ready;
      // what another tool has brought in meanwhile may change the answer of the rules
      if (first.status === 'new' && judged.get(first.tool_use_id).taint !== canonical(union(run.taint))) {
        judged.delete(first.tool_use_id);
        continue;
      }
      const together = [first];
      const parallel = (c) => c.status === 'new' && judged.get(c.tool_use_id)?.spec?.parallel === true;
      if (parallel(first)) for (const c of ready.slice(1)) if (parallel(c)) together.push(c); else break;
      for (const c of together) mine.add(c.tool_use_id);
      state.worked = true;
      await Promise.all(together.map((c) => runCall(state, around, c, judged.get(c.tool_use_id))));
      continue;
    }

    if (calls.some((c) => c.status === 'waiting')) {
      if (await waitNow(state)) return undefined;
      continue;
    }

    // everything has its result: ONE row, then the words that came meanwhile
    const ops = [{ op: 'insert', collection: 'messages', row: resultsRow(run, calls, await store.nextSeq(run.conversation_id)) }];
    if (!await openServerTool(store, run)) ops.push(...await flushOps(store, run));
    const conversation = await store.get('conversations', run.conversation_id);
    const done = await commit(state, { pending: null, iterations: run.iterations + 1, taint: union(run.taint, conversation?.taint) }, ops, { expect: { taint: run.taint } });
    if (!done.ok) continue;
    await tellRows(deps, done.rows.slice(2, -1));
    return undefined;
  }
}

/** The sign-in tool makes its own request row, so its handler runs although the decision is 'handoff'. */
const isSignin = (call, verdict) => verdict.kind === 'handoff' && call.name === 'site_signin_request';

/** At the start of a phase: a decision that came while nobody listened, and a card that a crash kept from being shown. */
async function pickUp(state) {
  const { deps, run } = state;
  for (const call of run.pending?.calls ?? []) {
    if (call.status !== 'waiting') continue;
    if (await takeOutcome(deps.store, run.id, call)) continue;
    if (call.wait?.type === 'approval') await quietly(() => deps.services.approvals.announce(call.wait.ref));
  }
}

/** @returns {Promise<boolean>} true when what the call waited for has happened already */
async function takeOutcome(store, runId, call) {
  const outcome = await outcomeOfWait(store, call);
  if (!outcome) return false;
  await patchCall(store, runId, call.tool_use_id, (c) => (c.status === 'waiting' ? settled(c, outcome) : null));
  return true;
}

/** A call that was running when the worker died. Reading again harms nobody; anything else may have happened already. */
async function afterCrash(state, around, call, mine) {
  const { deps, run } = state;
  // a question or a sign-in may have been put before the crash: then the run simply waits for it
  const question = await deps.store.findOne('approvals', { where: { run_id: run.id, tool_use_id: call.tool_use_id, kind: 'question', reason: { neq: 'computer_off' } } });
  const signin = question ? null : await deps.store.findOne('signin_requests', { where: { run_id: run.id, tool_use_id: call.tool_use_id } });
  if (question || signin) {
    const wait = question ? { type: 'answer', ref: question.id } : { type: 'signin', ref: signin.id };
    await patchCall(deps.store, run.id, call.tool_use_id, (c) => (c.status === 'executing' ? { ...c, status: 'waiting', wait } : null));
    await takeOutcome(deps.store, run.id, { ...call, wait });
    return;
  }
  // the "yes" is used up right before the tool starts: when it is still unused, nothing has happened
  const approval = call.approval_id ? await deps.store.get('approvals', call.approval_id) : null;
  if (approval?.status === 'approved' && approval.consumed_at === null) {
    await patchCall(deps.store, run.id, call.tool_use_id, (c) => (c.status === 'executing' ? { ...c, status: 'approved' } : null));
    return;
  }
  const spec = deps.tools.get(call.name);
  if (call.action_class === 'read' && spec?.action_class === 'read') {
    const verdict = await judge(deps, around, call, Boolean(call.approval_id));
    if (verdict.kind === 'run') {
      mine.add(call.tool_use_id);
      await perform(state, around, call, verdict);
      return;
    }
  }
  const saved = await patchCall(deps.store, run.id, call.tool_use_id, (c) => (c.status === 'executing' ? settled(c, { status: 'done', result: refusal(UNSURE) }) : null));
  if (saved) await tellUnsure(deps, run, call);
}

/** The call does not run now: refused, or it waits for the owner. */
async function holdBack(state, call, verdict) {
  const { deps, run } = state;
  const { store, services } = deps;
  const store1 = (next, more) => patchCall(store, run.id, call.tool_use_id, (c) => (c.status === 'new' ? { ...c, ...next } : null), more);
  if (verdict.kind === 'refuse') {
    await store1({ status: 'done', result: verdict.result });
    await log(deps, run, { type: 'tool_call', tool: call.name, summary: verdict.result.text, input: call.input, ok: false, error_code: verdict.result.error_code ?? 'bad_request' });
    return;
  }
  if (verdict.kind === 'computer_off') {
    const wait = await services.places.ask({ run, call, spec: verdict.spec, computer_id: verdict.computer_id });
    await store1({ status: 'waiting', wait });
    if (wait.ref) await services.approvals.announce(wait.ref);
    return;
  }
  const { spec, resolved, outcome, action_class: actionClass } = verdict;
  if (verdict.kind === 'deny') {
    const saved = await store1(
      { status: 'denied', decision: 'deny', action_class: actionClass, result: refusal(`Не е разрешено: ${outcome.title_bg}. Не търси друг начин за същото; кажи на собственика, ако е нужно.`) },
      (row) => ({ denials: row.denials + 1 }),
    );
    if (saved) {
      await log(deps, run, {
        type: 'rule_decision', tool: call.name, action_class: actionClass, app: resolved.app ?? null, targets: resolved.targets, summary: `Спряно от правило: ${outcome.title_bg}. ${resolved.summary}`, input: call.input, decision: 'deny', rule_id: outcome.reason.replace(/^rule:/, ''), ok: false,
      });
      await services.safety?.look(run);
    }
    return;
  }

  const kind = verdict.kind === 'handoff' ? 'handoff' : 'approve';
  let approval;
  try {
    // shown only after the run knows that it waits, so an answer always finds the call
    approval = await services.approvals.create({ run, tool: spec, tool_use_id: call.tool_use_id, input: call.input, resolved, reason: outcome.reason, kind, announce: false });
  } catch (e) {
    if (!(e instanceof KapkaError)) throw e;
    await store1({ status: 'done', result: sentence(e) });
    return;
  }
  await store1({ status: 'waiting', wait: { type: 'approval', ref: approval.id }, approval_id: approval.id, decision: verdict.kind === 'handoff' ? 'handoff' : 'ask', action_class: actionClass });
  const agent = await store.findOne('agents', {});
  if (kind === 'approve' && agent?.approval_mode === 'review_for_me' && spec.reviewable === true) {
    const { outcome: answer } = await services.approvals.review(approval, run);
    if (answer === 'approve') {
      const decided = await quietly(() => services.approvals.decide(approval.id, { status: 'approved', via: 'system' }));
      if (decided) return;
    }
  }
  await services.approvals.announce(approval.id);
  if (['builtin:recently_denied', 'builtin:money_transfer', 'builtin:password_change'].includes(outcome.reason)) await services.safety?.look(run);
}

/** Marks the call as started, checks everything once more and lets the registry run it. */
async function runCall(state, around, call, verdict) {
  const { deps, run } = state;
  const { store, services } = deps;
  if (call.status === 'new') {
    const started = await patchCall(store, run.id, call.tool_use_id, (c) => (c.status === 'new' ? { ...c, status: 'executing', decision: verdict.outcome.decision, action_class: verdict.action_class } : null));
    return started ? perform(state, around, call, verdict) : undefined;
  }

  // approved: the pause of the whole agent keeps the "yes" for later
  const started = await patchCall(store, run.id, call.tool_use_id, (c) => (c.status === 'approved' ? { ...c, status: 'executing' } : null));
  if (!started) return undefined;
  const refuse = (result) => store1Final(state, call, { status: 'done', result });
  const now = await judgeApproved(deps, around, call);
  return now.verdict ? perform(state, around, call, now.verdict) : refuse(now.result);
}

/** The checks right before an approved action: the same action as the owner saw, used once, and no rule or pause against it. */
async function judgeApproved(deps, around, call) {
  const spec = deps.tools.get(call.name);
  if (!spec) return { result: refusal('Няма такъв инструмент.') };
  try {
    const resolved = await spec.resolve(call.input, contextOf(around, call, { decision: 'ask', approval_id: call.approval_id, resolved: null }));
    const used = await deps.services.approvals.consume({ approval_id: call.approval_id, run: around.run, tool: spec, tool_use_id: call.tool_use_id, input: call.input, resolved });
    if (!used.ok) return { result: refusal(used.text || CHANGED) };
    const verdict = await judge(deps, around, call, true);
    if (verdict.kind === 'run') return { verdict };
    if (verdict.kind === 'refuse') return { result: verdict.result };
    return { result: refusal(`Не е изпълнено: ${verdict.outcome.title_bg}.`) };
  } catch (e) {
    return { result: sentence(e) };
  }
}

/** Stores the end of a call that this step has started. When another worker has given it up meanwhile, its word stays. */
const store1Final = (state, call, next, more) => patchCall(state.deps.store, state.run.id, call.tool_use_id, (c) => (c.status === 'executing' ? { ...settled(c, next), ...(next.wait ? { wait: next.wait } : {}) } : null), more);

/** The tool itself. The result is stored before anything else is done with it. */
async function perform(state, around, call, verdict) {
  const { deps, run } = state;
  const { store, services } = deps;
  const { resolved, action_class: actionClass, spec, outcome } = verdict;
  const stop = new AbortController();
  // reading may be cut off by "Stop"; an action that has begun is left to finish, so its outcome is known
  const watch = actionClass === 'read' ? setInterval(async () => {
    const now = await quietly(() => store.get('runs', run.id));
    if (now?.stop_requested || (now && now.lock_owner !== state.lock)) stop.abort();
  }, WATCH_MS) : null;
  watch?.unref?.();
  const began = Date.now();
  let result;
  try {
    result = plain(await deps.tools.execute(call.name, call.input, contextOf(around, call, {
      decision: outcome.decision, approval_id: call.approval_id ?? null, resolved, signal: stop.signal,
    })));
  } finally {
    clearInterval(watch);
  }
  const ms = Date.now() - began;

  const waits = result.ok && (result.waiting || result.sleep_until);
  const wait = waits ? { ...(result.waiting ?? { type: 'time' }), ...(result.sleep_until ? { until: result.sleep_until } : {}) } : null;
  const count = (row) => ({ usage: { ...row.usage, tool_calls: (row.usage.tool_calls ?? 0) + 1 } });
  const saved = await store1Final(state, call, waits ? { status: 'waiting', wait } : { status: 'done', result }, count);
  await log(deps, run, {
    type: 'tool_call', tool: call.name, action_class: actionClass, app: resolved.app ?? null, targets: resolved.targets, summary: result.summary || resolved.summary, input: call.input,
    result: { text: cut(result.text, 2000), ...(result.data ? { data: result.data } : {}) }, decision: outcome.decision, rule_id: outcome.rule_id ?? outcome.reason, approval_id: call.approval_id ?? null, ok: result.ok,
    error_code: result.ok ? null : result.error_code ?? 'tool_failed', duration_ms: ms,
  });
  await quietly(() => services.limits.record({ tool_calls: 1 }));
  if (actionClass === 'send' && result.ok) await services.safety?.look(run);
  if (!saved || !waits) return;
  // the answer may have come before the run knew that it waits
  await takeOutcome(store, run.id, { ...call, wait });
  if (spec && (wait.type === 'children' || (wait.type === 'time' && call.input?.for_children === true))) {
    const ended = await listAll(store, 'tasks', { where: { parent_run_id: run.id, kind: 'agent', status: { in: TERMINAL } } });
    for (const child of ended) if (!wait.ref || wait.ref === child.id) await services.tasks.onChildFinished(child.id);
  }
}

const STATUS_BY_WAIT = [['approval', 'waiting_approval', 'waiting_approval'], ['answer', 'waiting_owner', 'waiting_owner'], ['computer', 'waiting_owner', 'waiting_owner'], ['signin', 'waiting_signin', 'waiting_owner'],
  ['owner', 'waiting_owner', 'waiting_owner'], ['children', 'waiting_children', 'running'], ['time', 'sleeping', 'sleeping']];

/** The run waits: no job is left, except the one that wakes it at a time. */
async function waitNow(state) {
  const { deps, run } = state;
  const waits = run.pending.calls.filter((c) => c.status === 'waiting').map((c) => c.wait);
  const [, status, taskStatus] = STATUS_BY_WAIT.find(([type]) => waits.some((w) => w.type === type));
  const wake = waits.map((w) => w.until).filter(Boolean).sort()[0] ?? null;
  const asks = !state.waited && waits.some((w) => ASKS.has(w.type)) && await outwardOf(deps, run);
  const done = await commit(state, { status, wake_at: wake }, asks ? [{ op: 'enqueue', job: tellJob(run.id, 'ask') }] : [], { next: wake !== null, runAt: wake, expect: { status: 'running' } });
  if (!done.ok) return false;
  await showOnTask(deps, run, taskStatus);
  await tellStatus(deps, run);
  return true;
}

// ---------- the model ----------

/** The model has said its last word. Texts that came meanwhile keep the run alive; otherwise it is done. */
async function endTurn(state) {
  const { deps, run } = state;
  for (;;) {
    if (run.stop_requested) return finish(state, 'stopped');
    if (run.status === 'paused') return undefined;
    const ops = await flushOps(deps.store, run);
    if (!ops.length) return finish(state, 'done');
    const conversation = await deps.store.get('conversations', run.conversation_id);
    const done = await commit(state, { pending: null, iterations: run.iterations + 1, taint: union(run.taint, conversation?.taint) }, ops);
    if (!done.ok) continue;
    await tellRows(deps, done.rows.slice(1, -1));
    return undefined;
  }
}

/** A rough size in tokens. Cyrillic takes about two characters per token, encrypted parts and JSON about four. */
function estimateTokens(content) {
  let tokens = 0;
  const count = (value) => {
    if (typeof value === 'string') {
      const wide = value.match(/[^\x00-\x7f]/g)?.length ?? 0;
      tokens += wide / 2 + (value.length - wide) / 4;
    } else if (Array.isArray(value)) value.forEach(count);
    else if (value && typeof value === 'object') {
      if (value.type === 'image') tokens += 1600;
      else if (value.type === 'document') tokens += (value.source?.data?.length ?? 0) / 40;
      else Object.values(value).forEach(count);
    }
  };
  count(content);
  return Math.ceil(tokens);
}

const isAnswer = (row) => row.role === 'assistant';

/** Where the conversation is sent from after a summary: a message of the owner in the last fifth, else the end. The last words that wait for an answer are always kept. */
function cutPoint(rows, sizes, nextSeq) {
  const total = sizes.reduce((a, b) => a + b, 0);
  const plainOwner = (row) => row.role === 'user' && row.origin === 'owner' && isSent(row);
  let seen = 0;
  for (const [i, row] of rows.entries()) {
    if (plainOwner(row) && seen >= total * 0.8) return row.seq;
    seen += sizes[i];
  }
  const answered = rows.findLastIndex((row) => isAnswer(row) && isSent(row));
  return rows.slice(answered + 1).find(plainOwner)?.seq ?? nextSeq;
}

/** One summarising call with the same front part, so it reads from the cache. @returns {Promise<boolean>} true when the phase is over */
async function compact(state, conversation, rows, front, transcript) {
  const { deps, run } = state;
  const { store } = deps;
  const request = { role: 'user', origin: 'note', status: 'complete', display_only: false, seq: Number.MAX_SAFE_INTEGER, content: [text(prompts.summarize)] };
  let response;
  try {
    const messages = withCacheMark(await toModelMessages([...rows, request], transcript));
    response = await callModel(state, { ...front, messages, effort: run.effort, max_tokens: SHORT_TOKENS }, () => {});
  } catch (e) {
    if (!(e instanceof KapkaError)) throw e;
    if (e.details?.reason === 'aborted') return stoppedOrLate(state);
    await log(deps, run, { type: 'error', actor: 'system', summary: 'Разговорът не можа да бъде обобщен, продължавам с целия', ok: false, error_code: 'compaction_failed' });
    return false;
  }
  await countUsage(state, response);
  const summary = response.stop_reason === 'end_turn' ? plainText(response.content).trim() : '';
  if (!summary) {
    await log(deps, run, { type: 'error', actor: 'system', summary: 'Обобщението на разговора излезе празно, продължавам с целия', ok: false, error_code: 'compaction_failed' });
    return false;
  }
  const next = conversation.last_seq + 1;
  const from = cutPoint(rows, rows.map((row) => (isSent(row) ? estimateTokens(row.content) : 0)), next);
  const done = await commit(state, { usage: run.usage }, [{
    op: 'update', collection: 'conversations', id: conversation.id, patch: { summary, context_from_seq: from, thinking_valid_from_seq: next, last_context_hash: null },
    expect: { last_seq: conversation.last_seq, context_from_seq: conversation.context_from_seq },
  }]);
  if (done.ok) await log(deps, run, { type: 'data', actor: 'system', summary: 'Дългият разговор е обобщен; последната част остава дословно' });
  return done.ok;
}

/** After an aborted call: either the owner pressed Stop, or the time of this step is over. @returns {Promise<boolean>} */
async function stoppedOrLate(state) {
  await refresh(state);
  if (state.run.stop_requested) await finish(state, 'stopped');
  else await commit(state, {});
  return true;
}

/** The model call with the time limit of the step; Stop and a lost lock cut it off. */
async function callModel(state, request, onEvent) {
  const { deps, run } = state;
  const stop = new AbortController();
  state.cut = null;
  const abort = (why) => {
    state.cut ??= why;
    stop.abort();
  };
  const limit = setTimeout(() => abort('budget'), Math.max(1, state.left()));
  const watch = setInterval(async () => {
    const now = await quietly(() => deps.store.get('runs', run.id));
    if (now && now.lock_owner !== state.lock) abort('lost');
    else if (now?.stop_requested) abort('stop');
  }, WATCH_MS);
  watch.unref?.();
  try {
    return await deps.model.stream({ ...request, signal: stop.signal }, onEvent);
  } finally {
    clearTimeout(limit);
    clearInterval(watch);
  }
}

/** Into the usage of the run (stored with the next write) and of the day. */
async function countUsage(state, response) {
  const { run, deps } = state;
  const u = response.usage;
  const searches = (response.content ?? []).filter((b) => b?.type === 'server_tool_use' && b.name === 'web_search').length;
  run.usage = {
    ...run.usage, input_tokens: run.usage.input_tokens + u.input_tokens, output_tokens: run.usage.output_tokens + u.output_tokens,
    cache_read_input_tokens: run.usage.cache_read_input_tokens + u.cache_read_input_tokens, cache_creation_input_tokens: run.usage.cache_creation_input_tokens + u.cache_creation_input_tokens, model_calls: run.usage.model_calls + 1,
  };
  await quietly(() => deps.services.limits.record({
    model_calls: 1, input_tokens: u.input_tokens, output_tokens: u.output_tokens, cache_read_tokens: u.cache_read_input_tokens, cache_write_tokens: u.cache_creation_input_tokens, ...(searches ? { web_searches: searches } : {}),
  }));
}

/** Writes the `<kapka_context>` row when it is due: once per run after its first message, and again after a new text of the owner when something has changed. */
async function addContext(state, conversation, rows) {
  const { deps, run } = state;
  const { store } = deps;
  const sent = rows.filter(isSent);
  const last = sent.at(-1);
  const afterSummary = !last && conversation.summary;
  if (!afterSummary && (!last || last.role !== 'user' || last.origin === 'tool_results')) return false;
  const first = !sent.some((row) => row.origin === 'context' && row.run_id === run.id);
  if (!first && last?.origin !== 'owner') return false;
  const { task: _task, ...around } = await surroundings(deps, run);
  const queryText = cut(rows.findLast((row) => row.role === 'user' && ['owner', 'note'].includes(row.origin) && row.text)?.text ?? '', 1000);
  const { text: words, hash } = await buildContext(store, { run, agent: around.agent, settings: around.settings, profile: around.profile, queryText });
  if (!first && hash === conversation.last_context_hash) return false;
  const { ok } = await store.batch([
    { op: 'update', collection: 'conversations', id: conversation.id, patch: { last_context_hash: hash }, expect: { active_run_id: run.id } },
    { op: 'update', collection: 'runs', id: run.id, patch: {}, expect: { lock_owner: state.lock } },
    { op: 'insert', collection: 'messages', row: { conversation_id: conversation.id, seq: await store.nextSeq(conversation.id), role: 'system', origin: 'context', hidden: true, run_id: run.id, content: [text(words)] } },
  ]);
  if (!ok) throw new LockLost();
  return true;
}

/** A gap in the history was filled for the model: said once in the log, although it is filled again at every request. */
async function reportRepairs(deps, run, repairs) {
  if (!repairs.length) return;
  await quietly(async () => {
    const { items } = await deps.store.list('activity', { where: { conversation_id: run.conversation_id, error_code: 'transcript_repaired' }, limit: 1000 });
    const known = new Set(items.map((row) => `${row.input?.problem}:${row.input?.tool_use_id}`));
    for (const { problem, tool_use_id: id } of repairs) {
      if (known.has(`${problem}:${id}`)) continue;
      known.add(`${problem}:${id}`);
      await log(deps, run, { type: 'error', actor: 'system', summary: 'Липсваща част от разговора беше допълнена, за да може работата да продължи', input: { problem, tool_use_id: id }, ok: false, error_code: 'transcript_repaired' });
    }
  });
}

/** The live text: one event at a time, so a slow connection gets bigger pieces and not a queue. */
function liveText(deps, ids) {
  let waiting = '';
  let sending = null;
  const send = () => {
    if (sending || !waiting) return;
    const piece = waiting;
    waiting = '';
    sending = quietly(() => deps.emit(EVENTS.MESSAGE_DELTA, { ...ids, text: piece }, true)).then(() => {
      sending = null;
      send();
    });
  };
  return {
    add(piece) {
      waiting += piece;
      send();
    },
    async flush() {
      while (sending || waiting) {
        send();
        await sending;
      }
    },
  };
}

/** What the screen shows while the answer is written. */
function liveMessage(deps, message) {
  const ids = { conversation_id: message.conversation_id, message_id: message.id };
  const live = liveText(deps, ids);
  const open = new Map();
  let order = Promise.resolve();
  const block = (shown) => {
    order = order.then(async () => {
      await live.flush();
      await quietly(() => deps.emit(EVENTS.MESSAGE_BLOCK, { ...ids, block: shown }));
    });
  };
  let said = '';
  return {
    onEvent(event) {
      if (event.type === 'text_delta') {
        said += event.text;
        live.add(event.text);
      } else if (event.type === 'block_start' && ['tool_use', 'server_tool_use'].includes(event.block?.type)) {
        if (said && !said.endsWith('\n')) said += '\n\n';
        open.set(event.index, { block: event.block, json: '' });
      } else if (event.type === 'input_json_delta' && open.has(event.index)) open.get(event.index).json += event.partial_json;
      else if (event.type === 'block_stop' && open.has(event.index)) {
        const { block: b, json } = open.get(event.index);
        open.delete(event.index);
        if (event.incomplete) return; // cut off: it was never called
        let input = b.input ?? {};
        try {
          if (json) input = JSON.parse(json);
        } catch {
          return;
        }
        block({ type: b.type, id: b.id, name: b.name, input: redact(input) });
      }
    },
    said: () => said.trim(),
    async flush() {
      await order;
      await live.flush();
    },
  };
}

async function modelPhase(state, conversation) {
  const { deps, run } = state;
  const { store, model } = deps;
  let rows = await loadRows(store, conversation);
  for (const row of rows.filter((r) => r.status === 'streaming')) {
    await store.updateIf('messages', row.id, { status: 'error' }, { status: 'streaming' });
    row.status = 'error';
  }

  // the front of the request: when one byte of it changes, the older thinking no longer fits
  const tools = deps.tools.definitions({ web_search: run.web_search });
  const system = [text(systemPrompt()), { ...text(skillIndex()), cache_control: { type: 'ephemeral' } }];
  const hash = await sha256Hex(JSON.stringify([system, tools]));
  if (conversation.prefix_hash !== hash) {
    const stale = rows.some(isAnswer);
    const saved = await store.updateIf('conversations', conversation.id, { prefix_hash: hash, ...(stale ? { thinking_valid_from_seq: conversation.last_seq + 1 } : {}) }, { prefix_hash: conversation.prefix_hash, last_seq: conversation.last_seq });
    if (!saved) return commit(state, {});
    conversation = saved;
  }

  const repairs = [];
  const transcript = () => ({ conversation, files: (id) => store.get('files', id), getBlob: (id) => store.getBlob(id), onRepair: (info) => repairs.push(info) });
  const front = { system, tools, ...(run.container_id ? { container_id: run.container_id } : {}) };
  const lastSent = rows.filter(isSent).at(-1);
  // an answer that paused is continued as it is; nothing may be put between
  const resumes = lastSent && isAnswer(lastSent) && lastSent.run_id === run.id && run.pause_resumes > 0;
  if (lastSent && isAnswer(lastSent) && !resumes) return finish(state, 'done');

  if (!resumes && estimateTokens(await toModelMessages(rows, transcript())) > COMPACT_AT_TOKENS) {
    if (await compact(state, conversation, rows, front, transcript())) return undefined;
  }
  if (await addContext(state, conversation, rows)) {
    conversation = await conversationOf(store, conversation.id);
    rows = await loadRows(store, conversation);
  }
  const messages = withCacheMark(await toModelMessages(rows, transcript()));
  await reportRepairs(deps, run, repairs);

  const special = run.model_retries - (run.model_retries % 10);
  const effort = special === RETRY.timeout ? EFFORTS[Math.max(0, EFFORTS.indexOf(run.effort) - 1)] : run.effort;
  const maxTokens = { [RETRY.timeout]: SHORT_TOKENS, [RETRY.max_tokens]: LONG_TOKENS }[special] ?? MAX_TOKENS;
  const via = rows.findLast((row) => row.role === 'user' && row.run_id === run.id && row.origin !== 'tool_results')?.via ?? 'system';
  const row = await store.insert('messages', {
    conversation_id: conversation.id, seq: await store.nextSeq(conversation.id), role: 'assistant', origin: 'agent', content: [], text: '', run_id: run.id, via, status: 'streaming',
  });
  state.message = row;
  await quietly(() => deps.emit(EVENTS.MESSAGE_START, { conversation_id: conversation.id, message_id: row.id, role: 'assistant', via }));
  const live = liveMessage(deps, row);
  let response;
  try {
    response = await callModel(state, { ...front, messages, effort, max_tokens: maxTokens }, live.onEvent);
  } catch (e) {
    await live.flush();
    return modelFailed(state, conversation, row, live, e, special, messages);
  }
  await live.flush();
  await countUsage(state, response);
  return readResponse(state, row, response, special);
}

const thinks = (messages) => messages.some((m) => m.role === 'assistant' && m.content.some((b) => b.type === 'thinking' || b.type === 'redacted_thinking'));

/** The message row of a call that gave nothing to keep. */
const dropRow = (row, status = 'error', more = {}) => ({ op: 'update', collection: 'messages', id: row.id, patch: { status, ...more } });

async function modelFailed(state, conversation, row, live, thrown, special, messages) {
  const { deps, run } = state;
  const error = KapkaError.from(thrown);
  if (error.details?.reason === 'aborted') {
    if (state.cut === 'lost') throw new LockLost();
    if (state.cut === 'stop') {
      const said = live.said();
      const done = await deps.store.update('messages', row.id, { status: said ? 'stopped' : 'error', text: said, content: said ? [text(said)] : [] });
      await tellMessage(deps, done);
      return finish(state, 'stopped');
    }
    await deps.store.update('messages', row.id, { status: 'error' });
    if (special) return fail(state, 'timeout', 'Отговорът отне твърде много време.');
    return commit(state, { model_retries: RETRY.timeout });
  }
  if (error.code === 'upstream' && error.details?.reason === 'bad_request' && thinks(messages)) {
    // once by itself: after this no older thinking is sent
    await log(deps, run, { type: 'error', actor: 'system', summary: 'Старите разсъждения на модела вече не важат и са оставени настрана', ok: false, error_code: 'thinking_dropped' });
    const { last_seq: last } = await conversationOf(deps.store, conversation.id);
    return commit(state, {}, [dropRow(row), { op: 'update', collection: 'conversations', id: conversation.id, patch: { thinking_valid_from_seq: last + 1 } }]);
  }
  await deps.store.update('messages', row.id, { status: 'error' });
  if (error.details?.retryable === true && run.model_retries % 10 < MAX_MODEL_RETRIES) {
    return commit(state, { model_retries: run.model_retries + 1 }, [], { runAt: addMs(nowIso(), 3000 * (1 + run.model_retries % 10)) });
  }
  return fail(state, error.code, error.userMessage);
}

/** One line in the log for every search, and the marks that outside text has come in. */
async function noteServerTools(deps, run, content) {
  for (const block of content.filter((b) => b.type === 'server_tool_use')) {
    const search = block.name === 'web_search';
    await log(deps, run, {
      type: 'tool_call', tool: block.name, action_class: 'read', app: 'web', summary: search ? `Търсене в интернет: ${cut(block.input?.query, 200)}` : `Обработка на резултати от търсене (${block.name})`, input: block.input, decision: 'allow',
    });
  }
}

async function readResponse(state, row, response, special) {
  const { deps, run } = state;
  const raw = response.content ?? [];
  const usage = run.usage;
  const reason = response.stop_reason;
  const base = { usage, ...(response.container_id ? { container_id: response.container_id } : {}) };
  const model = deps.model.name === 'demo' ? 'demo' : response.model;
  const meta = { usage: response.usage, model };

  if (reason === 'refusal') {
    await log(deps, run, { type: 'error', actor: 'system', summary: 'Моделът отказа да отговори', ok: false, error_code: 'refusal' });
    return turnOver(state, row, { ...meta, status: 'refused', text: REFUSED, content: [text(REFUSED)] }, base);
  }
  const wantedTool = raw.some((b) => b?.type === 'tool_use');
  if (reason === 'schema_enforcement_failed' || (reason === 'max_tokens' && wantedTool)) {
    const mark = reason === 'max_tokens' ? RETRY.max_tokens : RETRY.schema;
    if (!special) {
      const done = await commit(state, { ...base, model_retries: mark }, [dropRow(row, 'error', meta)]);
      return done.ok ? undefined : modelAgain(state);
    }
    const said = plainText(raw).trim();
    await deps.store.update('messages', row.id, reason === 'max_tokens' ? { ...meta, status: said ? 'truncated' : 'error', text: said, content: said ? [text(said)] : [] } : { ...meta, status: 'error' });
    return reason === 'max_tokens' ? fail(state, 'upstream', 'Отговорът беше твърде дълъг и прекъсна по средата.') : fail(state, 'upstream', 'Моделът не успя да състави правилно действието.');
  }

  const content = normalizeAssistant(raw, reason);
  const sources = extractSources(content);
  const message = { ...meta, status: reason === 'max_tokens' ? 'truncated' : 'complete', content, text: plainText(content).trim(), sources };
  // web pages have been read: everything after this is decided with that in mind
  const outside = content.some((b) => /_tool_result$/.test(b.type) && b.type !== 'tool_result');
  if (outside) await raiseTaint(deps.store, 'conversations', run.conversation_id, { untrusted: true });
  const taint = outside ? { taint: union(run.taint, { untrusted: true }) } : {};
  await noteServerTools(deps, run, content);
  if (sources.length) await quietly(() => deps.emit(EVENTS.MESSAGE_BLOCK, { conversation_id: run.conversation_id, message_id: row.id, block: { type: 'sources', sources } }));

  const calls = reason === 'tool_use' ? toolUses(content) : [];
  if (calls.length) {
    const pending = plain({ assistant_message_id: row.id, calls: calls.map((c) => ({ tool_use_id: c.id, name: c.name, input: c.input, status: 'new' })) });
    return store2(state, row, message, { ...base, ...taint, pending, model_retries: 0, pause_resumes: 0 });
  }
  if (reason === 'pause_turn') {
    if (run.pause_resumes >= MAX_PAUSE_RESUMES) {
      // it stays as it was said, without the search that never came back
      await deps.store.update('messages', row.id, { ...message, content: normalizeAssistant(raw, 'end_turn') });
      return fail(state, 'pause_turn_limit', 'Търсенето се проточи и не завърши.');
    }
    return store2(state, row, message, { ...base, ...taint, model_retries: 0, pause_resumes: run.pause_resumes + 1 });
  }
  return turnOver(state, row, message, { ...base, ...taint });
}

/** The answer and what follows from it, in one batch with the next job. */
async function store2(state, row, message, patch) {
  const { deps } = state;
  const done = await commit(state, patch, [{ op: 'update', collection: 'messages', id: row.id, patch: message }]);
  if (!done.ok) return modelAgain(state);
  await tellMessage(deps, done.rows[1]);
  return undefined;
}

/** Nobody but this step writes `pending` here, so a failed write means the lock is gone; refresh has thrown then. */
const modelAgain = (state) => commit(state, {});

/** The turn is over: stored first as such, so a pause or a crash right now does not make the model answer twice. */
async function turnOver(state, row, message, patch) {
  const { deps, run } = state;
  const done = await deps.store.batch([
    { op: 'update', collection: 'runs', id: run.id, patch: { ...patch, model_retries: 0, pause_resumes: 0, pending: { assistant_message_id: row.id, calls: [] } }, expect: { lock_owner: state.lock, pending: null } },
    { op: 'update', collection: 'messages', id: row.id, patch: message },
  ]);
  if (!done.ok) {
    await refresh(state);
    return modelAgain(state);
  }
  await tellMessage(deps, done.rows[1]);
  await refresh(state);
  return endTurn(state);
}

// ---------- detached approvals ----------

/**
 * Job 'approval_execute': the owner has approved something the conversation had left behind. Runs once, whatever happens; the result comes as a note.
 * @param {LoopDeps} deps @param {string} approvalId @returns {Promise<void>}
 */
export async function executeDetached(deps, approvalId) {
  const { store } = deps;
  const row = await store.get('approvals', approvalId);
  if (!row || row.status !== 'approved' || !row.detached) return;
  const run = await store.get('runs', row.run_id);
  if (!run) return;
  if ((await store.findOne('agents', {}))?.state === 'paused') return; // approvals.applyDecided brings it back after the pause
  const mark = `(${row.id})`;
  const tell = (result) => continueWithNote(deps, {
    conversation_id: row.conversation_id, ...(row.task_id ? { task_id: row.task_id } : {}), trigger: { type: 'approval', ref: row.id },
    note: `Собственикът одобри: ${row.summary} ${mark}. ${result.ok ? 'Изпълнено.' : 'Не е изпълнено.'} Резултат: ${result.text || (result.ok ? 'готово' : 'няма')}`,
  });

  if (row.consumed_at !== null) {
    // the job came a second time: the action has been started, so it is never started again; only the news may be missing
    const { items } = await store.list('messages', { where: { conversation_id: row.conversation_id, origin: 'note', text: { like: `%${mark}%` }, created_at: { gte: row.consumed_at } }, limit: 1 });
    if (items.length) return;
    const logged = await store.findOne('activity', { where: { approval_id: row.id, type: 'tool_call' } });
    if (logged) {
      await tell({ ok: logged.ok, text: logged.result?.text ?? '' });
      return;
    }
    if (row.consumed_at > addMs(nowIso(), -DETACHED_MAX_MS)) {
      // another worker may still be at it: look again when it must have ended
      await store.enqueue({ kind: 'approval_execute', ref_id: row.id, dedupe_key: `approval_execute:${row.id}:after`, run_at: addMs(row.consumed_at, DETACHED_MAX_MS + 1000) });
      return;
    }
    const call = { name: row.tool, tool_use_id: row.tool_use_id, input: row.input, action_class: row.action_class, approval_id: row.id };
    await tellUnsure(deps, run, call);
    await continueWithNote(deps, {
      conversation_id: row.conversation_id, ...(row.task_id ? { task_id: row.task_id } : {}), trigger: { type: 'approval', ref: row.id }, note: `Собственикът одобри: ${row.summary} ${mark}. ${UNSURE}`,
    });
    return;
  }

  const around = await surroundings(deps, run);
  // read before the approval is used up: using it erases the input
  const call = { tool_use_id: row.tool_use_id, name: row.tool, input: JSON.parse(await deps.cipher.decrypt(row.input_enc, row.id)), approval_id: row.id };
  const { verdict, result } = await judgeApproved(deps, around, call);
  if (!verdict) {
    await tell(result);
    return;
  }
  const began = Date.now();
  const got = await deps.tools.execute(call.name, call.input, contextOf(around, call, { decision: verdict.outcome.decision, approval_id: row.id, resolved: verdict.resolved }));
  await log(deps, run, {
    type: 'tool_call', tool: call.name, action_class: verdict.action_class, app: verdict.resolved.app ?? null, targets: verdict.resolved.targets, summary: got.summary || verdict.resolved.summary, input: call.input,
    result: { text: cut(got.text, 2000) }, decision: verdict.outcome.decision, rule_id: verdict.outcome.rule_id ?? verdict.outcome.reason, approval_id: row.id, ok: got.ok, error_code: got.ok ? null : got.error_code ?? 'tool_failed', duration_ms: Date.now() - began,
  });
  await quietly(() => deps.services.limits.record({ tool_calls: 1 }));
  await tell(got);
}

// ---------- after a crash ----------

/**
 * Finds work that nobody carries on: a job that was lost, a decision that did not reach its run, words that no run has read.
 * @param {LoopDeps} deps @param {string} now @returns {Promise<string[]>} the runs that got a new job
 */
export async function recoverRuns(deps, now) {
  const { store } = deps;
  const again = [];
  const open = await listAll(store, 'runs', { where: { status: { in: ['queued', 'running', ...WAITING] } } });
  for (const run of open) {
    if (run.lock_owner !== null && run.lock_until > now) continue;
    if (run.status.startsWith('waiting_')) {
      for (const call of run.pending?.calls ?? []) {
        if (call.status !== 'waiting') continue;
        const outcome = await outcomeOfWait(store, call);
        if (outcome) await resolvePending(deps, run.id, call.tool_use_id, outcome);
      }
      if (run.pending?.calls.some((c) => c.status === 'waiting')) continue;
    } else if (run.status === 'sleeping' && (run.wake_at === null || run.wake_at > now)) continue;
    const conversation = await store.get('conversations', run.conversation_id);
    if (run.status === 'queued' && conversation?.active_run_id !== run.id) {
      if (conversation) await drain(deps, conversation.id);
      continue;
    }
    if (await store.count('jobs', { where: { kind: 'run_step', ref_id: run.id, status: { in: ['queued', 'leased'] } } })) continue;
    if (run.recoveries >= MAX_RECOVERIES) {
      await end(deps, run.id, 'failed', { error: { code: 'lost', message: 'Работата прекъсва няколко пъти на едно и също място.' } });
      continue;
    }
    if (!await store.updateIf('runs', run.id, { recoveries: run.recoveries + 1 }, { recoveries: run.recoveries, status: run.status })) continue;
    if (await store.enqueue(stepJob(run.id))) again.push(run.id);
  }

  // conversations whose run has ended without giving the place back, and words nobody has read
  const stuck = new Set((await listAll(store, 'messages', { where: { status: 'queued' } })).map((row) => row.conversation_id));
  for (const conversation of await listAll(store, 'conversations', { where: { active_run_id: { isNull: false } } })) {
    const run = await store.get('runs', conversation.active_run_id);
    if (!run || isTerminal(run)) stuck.add(conversation.id);
  }
  for (const id of stuck) await drain(deps, id);
  return again;
}
