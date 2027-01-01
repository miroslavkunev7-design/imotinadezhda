// Where work goes on. A task keeps the computer it was given; choosing another one later moves nothing. The rules and the tools ask here, so both mean the same computer.
// When that computer is off, the owner is asked what to do, and the server carries out the answer.
import { KapkaError } from '../errors.mjs';
import { listAll } from '../rules/engine.mjs';
import { nowIso } from '../time.mjs';
import { OFFLINE_MS } from './base.mjs';

/** @typedef {import('../types.mjs').Computer} Computer */
/** @typedef {import('../types.mjs').Task} Task */
/** @typedef {import('../types.mjs').Run} Run */
/** @typedef {{run_on:Task['run_on'], computer_id:string|null}} Place */
/** @typedef {'local'|'cloud'|'browser'|'copy'} Family */

const ENDED = ['done', 'failed', 'stopped'];
const WAITING = ['waiting_approval', 'waiting_owner', 'waiting_signin', 'waiting_children', 'sleeping', 'paused'];
const MAX_NAME = 60;

const bad = (message, userMessage) => new KapkaError('bad_request', message, { userMessage });
const nameOf = (computer) => (computer?.name ? `„${[...computer.name].slice(0, MAX_NAME).join('')}“` : 'твоя компютър');

/** @param {string} tool @returns {Family|null} */
export function familyOf(tool) {
  if (tool.startsWith('local_')) return 'local';
  if (tool.startsWith('cloud_')) return 'cloud';
  if (tool.startsWith('browser_')) return 'browser';
  return /^file_(?:from|to)_computer$/.test(tool) ? 'copy' : null;
}

/** The computer the owner has selected, else the only one of their own. @returns {Promise<string|null>} */
async function usual(store, agent) {
  const row = agent ?? (await store.findOne('agents', {}));
  if (row?.selected_computer_id) return row.selected_computer_id;
  const own = await listAll(store, 'computers', { where: { kind: 'local', status: { neq: 'revoked' } } });
  return own.length === 1 ? own[0].id : null;
}

/** The computer an answer in a conversation has worked on already. */
async function usedBy(store, run) {
  if (!run?.id) return null;
  const { items } = await store.list('computer_commands', { where: { run_id: run.id }, order: [['created_at', 'desc']], limit: 1 });
  const row = items[0] ? await store.get('computers', items[0].computer_id) : null;
  return row?.kind === 'local' ? row.id : null;
}

/**
 * Which computer a call is for, by its id; null = nobody has said (for the cloud tools and the browser that is Kapka's own computer).
 * Throws when the task works on another computer.
 * @param {import('../store/store.mjs').UserStore} store @param {{tool:string, input:any, run:Run|undefined, agent?:any}} call @returns {Promise<string|null>}
 */
export async function computerFor(store, { tool, input, run, agent }) {
  // the owner's own browser is only on the owner's computer
  const family = input?.own_browser === true && familyOf(tool) === 'browser' ? 'local' : familyOf(tool);
  if (!family) return null;
  const asked = typeof input?.computer_id === 'string' ? input.computer_id : null;
  const task = run?.task_id ? await store.get('tasks', run.task_id) : null;
  if (task && task.run_on !== 'none') {
    const mine = task.run_on === 'local' ? task.computer_id : null;
    const kind = asked ? (await store.get('computers', asked))?.kind : family === 'cloud' || (family === 'browser' && !mine) ? 'cloud' : family === 'browser' ? 'local' : family;
    const fits = mine ? kind !== 'cloud' && (!asked || asked === mine) : kind === 'cloud' || kind === undefined;
    if (!fits) {
      const place = mine ? nameOf(await store.get('computers', mine)) : 'облачния компютър';
      throw new KapkaError('forbidden', 'the task works on another computer', {
        userMessage: `Тази задача работи само на ${place}. ${mine ? 'Ползвай local_* инструментите и browser_* без друг computer_id' : 'Ползвай cloud_* инструментите и browser_* без computer_id'}. На друг компютър я мести само собственикът, от екрана на задачата; за отделна работа там направи нова задача с task_create.`,
      });
    }
    return asked ?? mine;
  }
  if (asked) return asked;
  if (family !== 'local') return null;
  return task?.computer_id ?? (await usedBy(store, run)) ?? usual(store, agent);
}

/**
 * The place a new task gets, for good. A child works where its parent works.
 * @param {import('../store/store.mjs').UserStore} store @param {{run_on?:Task['run_on'], computer_id?:string|null}} wanted @param {Task|null} [parent] @returns {Promise<Place>}
 */
export async function placeFor(store, wanted, parent = null) {
  let { run_on: runOn, computer_id: id } = wanted;
  if (parent && parent.run_on !== 'none') {
    const other = (runOn && runOn !== 'none' && runOn !== parent.run_on) || (id && id !== parent.computer_id && !(parent.run_on === 'cloud' && (await store.get('computers', id))?.kind === 'cloud'));
    if (other) throw bad('a part of a task works where the task works', 'Частите на една задача работят на нейния компютър. Остави run_on и computer_id празни.');
    return { run_on: parent.run_on, computer_id: parent.computer_id };
  }
  if (id) {
    const row = await store.get('computers', id);
    if (!row) throw new KapkaError('not_found', 'no such computer', { userMessage: 'Няма такъв компютър.' });
    if (runOn && runOn !== 'none' && runOn !== row.kind) throw bad('run_on and computer_id do not fit', 'Избраният компютър е друг вид от това, което е посочено.');
    runOn = row.kind;
  }
  if (!runOn || runOn === 'none') return { run_on: 'none', computer_id: parent?.computer_id ?? (await usual(store)) };
  if (runOn === 'cloud') return { run_on: 'cloud', computer_id: null };
  const own = await listAll(store, 'computers', { where: { kind: 'local', status: { neq: 'revoked' }, access_granted_at: { isNull: false } } });
  if (!own.length) throw new KapkaError('not_found', 'no local computer', { userMessage: 'Няма свързан твой компютър. Свържи го от „Компютър“ или избери облачния.' });
  const chosen = id ?? (await store.findOne('agents', {}))?.selected_computer_id;
  const row = own.find((c) => c.id === chosen) ?? (id || own.length > 1 ? null : own[0]);
  if (!row && id) throw bad('no access to this computer', 'Тед няма достъп до този компютър.');
  if (!row) throw bad('more than one local computer', `Има няколко твои компютъра. Посочи кой: ${own.map((c) => `${nameOf(c)} (${c.id})`).join(', ')}.`);
  return { run_on: 'local', computer_id: row.id };
}

/** Whether the program on this computer has not been heard for a while. @param {Computer|null} row */
export const isOff = (row) => !row || row.status === 'revoked' || row.status === 'offline' || (row.kind === 'local' && !(row.last_seen_at >= new Date(Date.parse(nowIso()) - OFFLINE_MS).toISOString()));

/** Thrown by the tools; for a task the loop turns it into the question of places.ask. @param {Computer} computer */
export const offError = (computer) => new KapkaError('adapter_unavailable', 'the local computer is offline', {
  userMessage: 'Компютърът е офлайн; достъпът остава. Кажи на собственика и попитай дали да чака, или да се работи в облачния компютър.', details: { computer_off: computer.id },
});

const WAIT = 'Изчакай го';
const MOVE = 'Работи в облачния компютър';
const STOP = 'Спри задачата';

/** @param {{store:import('../store/store.mjs').UserStore, services:any, emit:Function}} deps */
export function createPlaces({ store, services }) {
  const isWait = (call, computerId) => call.status === 'waiting' && call.wait?.type === 'computer' && (!computerId || call.wait.computer_id === computerId);
  const waitsOf = (run, computerId) => (run?.pending?.calls ?? []).filter((c) => isWait(c, computerId));

  /** Tasks that share the place of this one: its parts, and theirs. */
  async function partsOf(task) {
    const rows = await listAll(store, 'tasks', { where: { root_id: task.root_id } });
    const out = [task];
    for (const part of out) out.push(...rows.filter((r) => r.parent_id === part.id && !out.includes(r)));
    return out.filter((t) => t.id === task.id || (t.run_on === task.run_on && t.computer_id === task.computer_id));
  }

  async function announce(id) {
    await services.tasks.update(id, {}, { by: 'owner' }); // tells the screens
  }

  /** The call is judged again from the beginning: rules, question and all. */
  const again = (run, call) => services.loop.resolvePending(run.id, call.tool_use_id, { status: 'new' });

  return {
    /**
     * Asks the owner once for each task and computer. @param {{run:Run, call:{tool_use_id:string, input:any}, spec:any, computer_id:string}} input @returns {Promise<object>} what the call waits for
     */
    async ask({ run, call, spec, computer_id: computerId }) {
      const known = waitsOf(await store.get('runs', run.id), computerId)[0];
      if (known) return known.wait;
      const [computer, task] = await Promise.all([store.get('computers', computerId), store.get('tasks', run.task_id)]);
      const question = `${nameOf(computer)} е изключен, а задачата „${task.title}“ работи на него. Какво да правя?`;
      const approval = await services.approvals.create({
        run, tool: spec, tool_use_id: call.tool_use_id, input: call.input, kind: 'question', reason: 'computer_off', announce: false,
        resolved: { action_class: 'internal', default_decision: null, targets: [], summary: question, preview: { kind: 'question', question, options: [WAIT, MOVE, STOP], computer_off: { computer_id: computerId, task_id: task.id } } },
      });
      return { type: 'computer', ref: approval.id, computer_id: computerId };
    },

    /** The owner has answered, or the time for an answer is over. @returns {Promise<boolean>} false: this row is not about a computer that is off */
    async answered(row) {
      const about = row.preview?.computer_off;
      if (row.kind !== 'question' || row.reason !== 'computer_off' || !about) return false;
      const choice = row.status === 'answered' ? row.answer?.option_index ?? null : 0;
      const task = await store.get('tasks', about.task_id);
      if (!task || ENDED.includes(task.status)) return true;
      if (choice === 2) {
        await services.tasks.stop(task.id, 'owner');
        return true;
      }
      if (choice === 1) {
        await this.move(task.id, { run_on: 'cloud' });
        return true;
      }
      const run = await store.get('runs', row.run_id);
      const calls = waitsOf(run, about.computer_id).filter((c) => c.wait.ref === row.id);
      if (choice === null) {
        const text = `Компютърът още е изключен. Собственикът отговори: ${row.answer?.text ?? ''}`;
        for (const call of calls) await services.loop.resolvePending(run.id, call.tool_use_id, { status: 'done', result: { ok: false, text } });
        if (!calls.length) await services.loop.continueWithNote({ conversation_id: row.conversation_id, note: text, trigger: { type: 'approval', ref: row.id }, task_id: task.id });
        return true;
      }
      if (!isOff(await store.get('computers', about.computer_id))) {
        for (const call of calls) await again(run, call);
      } else if (calls.length && ['waiting_owner', 'waiting_approval'].includes(run.status) && await store.updateIf('runs', run.id, { status: 'sleeping', wake_at: null }, { status: run.status, pending: run.pending })) {
        await services.tasks.update(task.id, { status: 'sleeping', needs_owner: false }).catch(() => {});
      }
      return true;
    },

    /** The program on this computer calls again, or the access is gone: every call that waited for it is looked at anew. */
    async back(computerId) {
      for (const run of await listAll(store, 'runs', { where: { status: { in: WAITING } } })) {
        const calls = waitsOf(run, computerId);
        for (const call of calls) await again(run, call);
        for (const ref of new Set(calls.map((c) => c.wait.ref))) if ((await store.get('approvals', ref))?.status === 'pending') await services.approvals.cancel(ref);
      }
    },

    /** Only the owner moves a task. Its parts go with it; what waits for the old computer hears it at once. @param {string} taskId @param {{run_on:Task['run_on'], computer_id?:string|null}} to @returns {Promise<Task>} */
    async move(taskId, to) {
      const task = await store.get('tasks', taskId);
      if (!task) throw new KapkaError('not_found', 'no such task', { userMessage: 'Няма такава задача.' });
      const parent = task.parent_id ? await store.get('tasks', task.parent_id) : null;
      if (parent && parent.run_on !== 'none') throw bad('a part moves with its task', 'Това е част от друга задача. Премести нея.');
      const place = await placeFor(store, to);
      if (place.run_on === task.run_on && place.computer_id === task.computer_id) return task;
      const where = place.run_on === 'cloud' ? 'в облачния компютър' : place.run_on === 'local' ? `на ${nameOf(await store.get('computers', place.computer_id))}` : 'без определен компютър';
      const text = `Собственикът премести задачата: отсега се работи ${where}. Файловете и отворените програми на предишния компютър не са там. Продължи с инструментите за новото място; ако нещо липсва, кажи какво.`;
      const parts = await partsOf(task);
      for (const part of parts) await store.update('tasks', part.id, place);
      for (const part of parts) {
        await announce(part.id);
        for (const run of await listAll(store, 'runs', { where: { task_id: part.id, status: { in: WAITING } } })) {
          const calls = waitsOf(run);
          for (const call of calls) await services.loop.resolvePending(run.id, call.tool_use_id, { status: 'done', result: { ok: false, text } });
          for (const ref of new Set(calls.map((c) => c.wait.ref))) if ((await store.get('approvals', ref))?.status === 'pending') await services.approvals.cancel(ref);
        }
      }
      await services.activity.append({ type: 'control', actor: 'owner', summary: `Премести задачата „${task.title}“: ${where}`, task_id: task.id });
      return store.get('tasks', task.id);
    },
  };
}
