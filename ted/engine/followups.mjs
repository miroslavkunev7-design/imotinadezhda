// One-off wake-ups that Kapka sets for itself ("ще проверя пак в четвъртък").
import { KapkaError } from './errors.mjs';
import { EVENTS } from './events.mjs';
import { addMs, nowIso } from './time.mjs';

/** @typedef {import('./types.mjs').Followup} Followup */
/** @typedef {import('./types.mjs').Run} Run */
/** @typedef {import('./types.mjs').Taint} Taint */
/** @template T @typedef {import('./types.mjs').ResultPage<T>} ResultPage */
/** @typedef {Object} Followups
 * @property {(input:{task_id?:string, conversation_id:string, run_id?:string, note:string, due_at:string, reason:Followup['reason'], created_by:Followup['created_by'], read_only?:boolean, taint?:Taint}) => Promise<Followup>} create   due_at must be in the future and ≤ 180 days; a follow-up made by a read_only run is read_only
 * @property {(id:string, patch:{due_at?:string, note?:string}) => Promise<Followup>} update
 * @property {(id:string) => Promise<Followup>} cancel
 * @property {(query?:{status?:string[], task_id?:string, cursor?:string, limit?:number}) => Promise<ResultPage<Followup>>} list
 * @property {(nowIso:string) => Promise<string[]>} tick   the ids that got a job now
 * @property {(id:string) => Promise<Run|null>} fire   null when there is nothing to do (any more, or yet)
 */

const MAX_AHEAD = 180 * 86400000;
const MAX_NOTE = 1000;

const bad = (message, userMessage) => new KapkaError('bad_request', message, { userMessage });

/** @param {{store:import('./store/store.mjs').UserStore, services:object, emit:Function}} deps @returns {Followups} */
export function createFollowups({ store, services, emit }) {
  const changed = async (followup) => {
    await emit(EVENTS.FOLLOWUP_UPDATED, { followup });
    return followup;
  };

  function readDue(dueAt) {
    const ms = typeof dueAt === 'string' ? Date.parse(dueAt) : NaN;
    if (Number.isNaN(ms)) throw bad('due_at is not a time', 'Кога да проверя? Часът не е ясен.');
    const due = new Date(ms).toISOString();
    const now = nowIso();
    if (due <= now) throw bad('due_at is in the past', 'Този час вече е минал.');
    if (due > addMs(now, MAX_AHEAD)) throw bad('due_at is more than 180 days ahead', 'Най-далечното напомняне е след 180 дни. За по-късно направи график.');
    return due;
  }

  function readNote(note) {
    if (typeof note !== 'string' || !note.trim() || note.length > MAX_NOTE) throw bad(`note must have 1 to ${MAX_NOTE} characters`, 'Напиши какво да проверя, най-много 1000 знака.');
    return note.trim();
  }

  async function agentActive() {
    return (await store.findOne('agents'))?.state === 'active';
  }

  async function taskPaused(followup) {
    return Boolean(followup.task_id) && (await store.get('tasks', followup.task_id))?.status === 'paused';
  }

  async function create(input) {
    const note = readNote(input.note);
    const due_at = readDue(input.due_at);
    if (!await store.get('conversations', input.conversation_id ?? '')) throw bad('unknown conversation');
    if (input.task_id && !await store.get('tasks', input.task_id)) throw bad('unknown task');
    // read-only and taint come from the run itself: whoever calls may forget them, and they may only get stricter
    const run = input.run_id ? await store.get('runs', input.run_id) : null;
    const mark = (key) => Boolean(input.taint?.[key] || run?.taint?.[key]);
    return changed(await store.insert('followups', {
      task_id: input.task_id ?? null, conversation_id: input.conversation_id, run_id: input.run_id ?? null, note, due_at, reason: input.reason, created_by: input.created_by,
      read_only: Boolean(input.read_only || run?.read_only), taint: { untrusted: mark('untrusted'), private: mark('private') },
    }));
  }

  /** Changes a row only while it still waits. */
  async function whilePending(id, patch) {
    const row = await store.updateIf('followups', id, patch, { status: 'pending' });
    if (row) return changed(row);
    if (!await store.get('followups', id)) throw new KapkaError('not_found', `no follow-up ${id}`);
    throw new KapkaError('invalid_state', 'the follow-up is not pending', { userMessage: 'Това напомняне вече е минало или е отменено.' });
  }

  async function update(id, patch) {
    const fields = {};
    if (patch.note !== undefined) fields.note = readNote(patch.note);
    if (patch.due_at !== undefined) fields.due_at = readDue(patch.due_at);
    return whilePending(id, fields);
  }

  async function cancel(id) {
    const row = await store.get('followups', id);
    return row?.status === 'cancelled' ? row : whilePending(id, { status: 'cancelled' });
  }

  async function list(query = {}) {
    const where = {};
    if (query.status?.length) where.status = { in: query.status };
    if (query.task_id) where.task_id = query.task_id;
    return store.list('followups', { where, order: [['due_at', 'asc']], limit: query.limit, cursor: query.cursor });
  }

  async function tick(at) {
    const now = new Date(Date.parse(at)).toISOString();
    const queued = [];
    if (!await agentActive()) return queued; // they stay pending, so each fires once after the pause
    let cursor;
    do {
      const page = await store.list('followups', { where: { status: 'pending', due_at: { lte: now } }, order: [['due_at', 'asc']], limit: 500, cursor });
      for (const row of page.items) {
        if (await taskPaused(row)) continue;
        if (await store.enqueue({ kind: 'followup_fire', ref_id: row.id, run_at: now, dedupe_key: `fup:${row.id}` })) queued.push(row.id);
      }
      cursor = page.next_cursor ?? undefined;
    } while (cursor);
    return queued;
  }

  async function fire(id) {
    const row = await store.get('followups', id);
    // between tick and this job the owner may have moved it, or paused the task or Kapka: then it stays pending and tick finds it again
    if (row?.status !== 'pending' || row.due_at > nowIso() || !await agentActive() || await taskPaused(row)) return null;
    let run;
    try {
      const settings = await store.get('settings', store.userId);
      run = await services.loop.startRun({
        kind: 'followup', conversation_id: row.conversation_id, ...(row.task_id ? { task_id: row.task_id } : {}), trigger: { type: 'followup', ref: row.id },
        occurrence_key: `fup:${row.id}`, read_only: row.read_only, taint: row.taint, effort: settings?.model?.effort_task ?? 'high', text: `Напомняне за проверка: ${row.note}`,
      });
    } catch (e) {
      // its conversation or task is gone for good: without this, tick would try again every minute for ever
      if (!(e instanceof KapkaError) || !['not_found', 'bad_request'].includes(e.code)) throw e;
      const dead = await store.updateIf('followups', id, { status: 'cancelled' }, { status: 'pending' });
      if (dead) {
        await changed(dead);
        await services.activity.append({ type: 'error', actor: 'system', summary: `Напомнянето „${row.note.slice(0, 120)}“ не може да се изпълни и е отменено.`, ok: false, error_code: e.code, task_id: row.task_id });
      }
      return null;
    }
    // only now: a crash before this line repeats startRun with the same key, which gives the same run
    const fired = await store.updateIf('followups', id, { status: 'fired', fired_run_id: run.id }, { status: 'pending' });
    if (fired) await changed(fired);
    return run;
  }

  return Object.freeze({ create, update, cancel, list, tick, fire });
}
