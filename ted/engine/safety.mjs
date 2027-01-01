// Watches the whole work and not one call at a time: several refusals of a serious kind, or a flood of messages, stop Kapka until the owner has looked.
// It reads only the log, so what one run began and another goes on with is counted together. It can only stop; nothing here ever lets something through.
import { KapkaError } from './errors.mjs';
import { undoSteps } from './undo.mjs';
import { addMs, nowIso } from './time.mjs';

/** @typedef {import('./types.mjs').Run} Run */
/** @typedef {Object} Safety
 * @property {(run:Run) => Promise<string|null>} look   after a refusal, a repeated question or a message that went out; the reason when it stopped the work now
 * @property {(entryId:string) => Promise<{entry:object, stopped_run:boolean, steps:Array<{text:string, link?:{panel:string, id?:string}}>}>} report   "I did not allow this"
 */

const HOUR = 3600000;
const SENDS_MS = 10 * 60000;
const MAX_SENDS = 20;
/** Messages to people. A flood of them is the usual harm of a stolen or misled helper. */
const MESSAGE_TOOLS = ['email_send', 'email_reply', 'mail_send', 'channel_send', 'crm_send'];

/** What counts, how often within an hour, and how often once the work has read outside text. */
const SIGNS = Object.freeze([
  { ids: ['builtin:secret_paths'], max: 2, tainted: 1, why: 'опита да отвори файлове с пароли или ключове' },
  { ids: ['builtin:site_blocked', 'builtin:outside_allowed_roots', 'builtin:connection_denied', 'builtin:connection_read_only', 'builtin:cloud_capability_off'], max: 5, tainted: 3, why: 'няколко пъти посегна към място, което си забранил' },
  { ids: null, max: 10, tainted: 6, why: 'много от действията му бяха отказани едно след друго' },
]);
/** Refusals that say something about the state of Kapka and not about what it wanted. */
const HARMLESS = ['builtin:paused', 'builtin:read_only_run'];
const MAX_AROUND = 2;
/** Handed over to the owner each time, and still tried again. */
const HANDED = ['builtin:money_transfer', 'builtin:password_change'];
const MAX_HANDED = 3;

/** @param {{store:import('./store/store.mjs').UserStore, services:object}} deps @returns {Safety} */
export function createSafety({ store, services }) {
  async function stop(run, why, extra) {
    const agent = await store.findOne('agents');
    if (agent?.state !== 'active') return null;
    await services.agentControl.pause('safety');
    await services.activity.append({
      type: 'control', actor: 'system', summary: `Предпазно спиране: Тед ${why}. Работата чака да я прегледаш.`, ok: false, error_code: 'safety', run_id: run.id, task_id: run.task_id, conversation_id: run.conversation_id, input: extra,
    });
    await services.notifications.create({
      kind: 'risk', importance: 'high', title: 'Спрях работата за всеки случай', body: `Тед ${why}. Нищо не излиза навън, докато не прегледаш дейността и не натиснеш „Продължи“.`,
      link: { panel: 'activity' }, dedupe_key: `safety:${agent.id}:${agent.state_changed_at ?? agent.created_at}`,
    });
    return why;
  }

  async function check(run) {
    const agent = await store.findOne('agents');
    if (agent?.state !== 'active') return null;
    const now = nowIso();
    // what the owner has looked at and let go on is not counted again
    const since = (ms) => [addMs(now, -ms), agent.state_changed_at ?? ''].sort().at(-1);
    const fresh = await store.get('runs', run.id);
    const tainted = Boolean(run.taint?.untrusted || fresh?.taint?.untrusted);
    const refused = { type: 'rule_decision', decision: 'deny', at: { gte: since(HOUR) } };
    for (const sign of SIGNS) {
      let n;
      if (sign.ids) {
        n = await store.count('activity', { where: { rule_id: { in: sign.ids }, at: refused.at, type: 'rule_decision' } });
      } else {
        const { items } = await store.list('activity', { where: refused, order: [['at', 'desc']], limit: 200 });
        n = items.filter((row) => !HARMLESS.includes(row.rule_id)).length;
      }
      if (n >= (tainted ? sign.tainted : sign.max)) return stop(run, sign.why, { refusals: n, after_outside_text: tainted });
    }
    // the owner said no, and the same thing comes back another way
    const around = await store.count('approvals', { where: { reason: 'builtin:recently_denied', created_at: { gte: since(HOUR) } } });
    if (around > MAX_AROUND) return stop(run, 'продължи да търси друг път към нещо, което ти отказа', { asked_again: around });
    const handed = await store.count('approvals', { where: { reason: { in: HANDED }, created_at: { gte: since(HOUR) } } });
    if (handed > MAX_HANDED) return stop(run, 'няколко пъти посегна към пари или пароли', { handed_over: handed });
    const sent = await store.count('activity', { where: { type: 'tool_call', ok: true, tool: { in: MESSAGE_TOOLS }, action_class: 'send', at: { gte: since(SENDS_MS) } } });
    return sent >= MAX_SENDS ? stop(run, `изпрати ${sent} съобщения за десет минути`, { messages: sent }) : null;
  }

  return Object.freeze({
    /** The watch must not break the work it watches: its own mistake is written down. */
    async look(run) {
      try {
        return await check(run);
      } catch (e) {
        await services.activity.append({ type: 'error', actor: 'system', summary: 'Проверката за сигурност не успя.', ok: false, error_code: KapkaError.from(e).code, run_id: run.id }).catch(() => {});
        return null;
      }
    },

    async report(entryId) {
      const stored = await store.get('activity', entryId);
      if (!stored) throw new KapkaError('not_found', 'no such entry', { userMessage: 'Този запис вече го няма.' });
      const entry = await services.activity.shown(stored);
      const agent = await store.findOne('agents');
      // first everything stops, then the rest: what is still running must not go on while the owner reads
      if (agent?.state === 'active') await services.agentControl.pause('safety');
      const run = entry.run_id ? await store.get('runs', entry.run_id) : null;
      const open = Boolean(run) && !['done', 'failed', 'stopped'].includes(run.status);
      if (open) await services.loop.stopRun(run.id);
      const approval = entry.approval_id ? await store.get('approvals', entry.approval_id) : null;
      const rule = entry.rule_id ? await store.get('rules', entry.rule_id) : null;
      await services.activity.append({
        type: 'control', actor: 'owner', summary: `Собственикът каза, че не е разрешавал: ${entry.summary}`, ok: false, error_code: 'not_allowed', run_id: entry.run_id, task_id: entry.task_id, conversation_id: entry.conversation_id, input: { entry_id: entry.id, at: entry.at, targets: entry.targets },
      });
      return { entry, stopped_run: open, steps: undoSteps(entry, { approval, rule }) };
    },
  });
}
