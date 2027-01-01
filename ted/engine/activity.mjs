// The log of everything the agent did or tried. Rows are only added, never changed.
import { EVENTS } from './events.mjs';
import { redact, redactText } from './secrets.mjs';
import { CLASS_ORDER } from './rules/classify.mjs';

/** @typedef {import('./types.mjs').ActivityEntry} ActivityEntry */
/** @typedef {import('./types.mjs').ActionClass} ActionClass */
/** @template T @typedef {import('./types.mjs').ResultPage<T>} ResultPage */

const MAX_JSON_BYTES = 8192;
const MAX_SUMMARY = 1000;
/** Steps the owner does not need on the task screen: they say how a decision was made, not what was done. */
const NOT_ON_TIMELINE = new Set(['rule_decision', 'data']);

const bytes = (text) => new TextEncoder().encode(text).length;

/** At most 8 KB of JSON; a longer value keeps its beginning. The secrets are removed before the cut, so half a secret cannot stay. */
function logged(value) {
  if (value === null || value === undefined) return null;
  const clean = redact(value);
  const json = JSON.stringify(clean);
  if (json === undefined) return null;
  const size = bytes(json);
  if (size <= MAX_JSON_BYTES) return clean;
  let end = Math.min(json.length, MAX_JSON_BYTES);
  const cut = () => ({ truncated: true, bytes: size, start: json.slice(0, end).toWellFormed() });
  while (bytes(JSON.stringify(cut())) > MAX_JSON_BYTES) end = Math.floor(end * 0.8);
  return cut();
}

/** @typedef {Object} Activity
 * @property {(entry:Partial<Omit<ActivityEntry,'id'|'user_id'|'at'|'created_at'>> & Pick<ActivityEntry,'type'|'actor'>) => Promise<ActivityEntry>} append   redacts, cuts input and result to 8 KB each, emits ACTIVITY_APPENDED
 * @property {(query?:{type?:string[], task_id?:string, run_id?:string, conversation_id?:string, from?:string, to?:string, ok?:boolean, cursor?:string, limit?:number}) => Promise<ResultPage<ActivityEntry>>} list   newest first; `from` is included, `to` is not
 * @property {(taskId:string) => Promise<Array<{at:string, text:string, type:string, ok:boolean}>>} timeline   oldest first
 * @property {(from:string, to:string) => Promise<{tool_calls:number, by_class:Record<ActionClass,number>, approvals:{asked:number, approved:number, denied:number}, errors:number, runs:number}>} summary
 */

/** @param {{store:import('./store/store.mjs').UserStore, emit:Function}} deps @returns {Activity} */
export function createActivity({ store, emit }) {
  return {
    async append(entry) {
      const { id: _id, user_id: _user, at: _at, created_at: _created, ...given } = /** @type {any} */ (entry);
      const row = await store.insert('activity', {
        ...given,
        summary: redactText(given.summary ?? '').slice(0, MAX_SUMMARY).toWellFormed(),
        targets: (given.targets ?? []).map((t) => redactText(t)),
        input: logged(given.input),
        result: logged(given.result),
      });
      await emit(EVENTS.ACTIVITY_APPENDED, { entry: row });
      return row;
    },

    async list(query = {}) {
      const where = {};
      for (const key of ['task_id', 'run_id', 'conversation_id', 'ok']) if (query[key] !== undefined) where[key] = query[key];
      if (query.type?.length) where.type = { in: query.type };
      if (query.from !== undefined || query.to !== undefined) {
        where.at = { ...(query.from !== undefined && { gte: query.from }), ...(query.to !== undefined && { lt: query.to }) };
      }
      return store.list('activity', { where, order: [['at', 'desc']], limit: query.limit ?? 50, ...(query.cursor && { cursor: query.cursor }) });
    },

    async timeline(taskId) {
      const steps = [];
      let cursor;
      do {
        const page = await store.list('activity', { where: { task_id: taskId }, order: [['at', 'asc']], limit: 1000, ...(cursor && { cursor }) });
        for (const row of page.items) {
          if (!NOT_ON_TIMELINE.has(row.type)) steps.push({ at: row.at, text: row.summary || row.tool || 'Стъпка без описание', type: row.type, ok: row.ok });
        }
        cursor = page.next_cursor;
      } while (cursor);
      return steps;
    },

    async summary(from, to) {
      const within = { gte: from, lt: to };
      const calls = { type: 'tool_call', at: within };
      const asked = { kind: { neq: 'question' } };
      const count = (collection, where) => store.count(collection, { where });
      const [toolCalls, askedCount, approved, denied, errors, runs, ...classes] = await Promise.all([
        count('activity', calls),
        count('approvals', { ...asked, created_at: within }),
        count('approvals', { ...asked, status: 'approved', decided_at: within }),
        count('approvals', { ...asked, status: 'denied', decided_at: within }),
        // a call that a rule refused is not an error
        count('activity', { ok: false, decision: { neq: 'deny' }, at: within }),
        count('runs', { created_at: within }),
        ...CLASS_ORDER.map((c) => count('activity', { ...calls, action_class: c })),
      ]);
      return {
        tool_calls: toolCalls,
        by_class: /** @type {Record<ActionClass, number>} */ (Object.fromEntries(CLASS_ORDER.map((c, i) => [c, classes[i]]))),
        approvals: { asked: askedCount, approved, denied },
        errors,
        runs,
      };
    },
  };
}
