// Daily limits and usage. The counters are raised first and compared afterwards, so two jobs at the same moment cannot both take the last place.
import { KapkaError } from './errors.mjs';
import { EVENTS } from './events.mjs';
import { COLUMNS, emptyUsage } from './store/store.mjs';
import { fromLocal, localParts, nowIso } from './time.mjs';

/** @typedef {import('./types.mjs').Run} Run */
/** @typedef {import('./types.mjs').UsageDay} UsageDay */

const DAY = 86400000;
const LIMIT_TEXT = 'Дневният лимит е достигнат. Фоновата работа продължава в 00:00.';
/** A conversation keeps working when the background has used up the day. */
const CONVERSATION_KINDS = new Set(['chat', 'page', 'channel']);
const MAX_HISTORY_DAYS = 366;

/** reserve 'always' = the place is taken by checkQuota; 'amount' = only when the caller says how many; 'never' = measured afterwards */
const QUOTAS = {
  email: { field: 'emails_sent', max: (l) => l.emails_per_day, reserve: 'always', text: 'Дневният лимит за писма е достигнат. Утре продължавам.' },
  message: { field: 'messages_sent', max: (l) => l.messages_per_day, reserve: 'always', text: 'Дневният лимит за съобщения е достигнат. Утре продължавам.' },
  web_search: { field: 'web_searches', max: (l) => l.web_searches_per_day, reserve: 'amount', text: 'Дневният лимит за търсения в интернет е достигнат. Утре продължавам.' },
  cloud_seconds: { field: 'cloud_seconds', max: (l) => l.cloud_minutes_per_day * 60, reserve: 'never', text: 'Дневното време на облачния компютър е изчерпано. Утре продължавам.' },
};

/** What the day's token limit counts. Repeated reads from the cache are left out: they cost a tenth and would eat the limit in a few long steps. */
const tokensOf = (usage) => usage.input_tokens + usage.output_tokens + usage.cache_write_tokens;

const shiftDay = (day, days) => new Date(Date.parse(day) + days * DAY).toISOString().slice(0, 10);

/**
 * @typedef {Object} Limits
 * @property {(run:Run) => Promise<{ok:true}|{blocked_until:string}|{run_cap:'iterations'|'tool_calls'}>} checkRun
 *   Also counts the run in usage_daily.runs, once, the first time it is let through; nobody else counts runs. A run that was let in is not stopped by runs_per_day later.
 *   Meeting runs are not counted. chat, page and channel runs: KapkaError('limit_reached') above the tokens of the day plus the reserve.
 * @property {(kind:'email'|'message'|'cloud_seconds'|'web_search', amount?:number) => Promise<void>} checkQuota
 *   email and message (and web_search with an amount) are taken from the day at once. The `record` that follows does not count them a second time;
 *   `record` with a negative number gives them back when nothing was sent. cloud_seconds and web_search without an amount: only asks if something is left.
 * @property {(delta:Partial<UsageDay>) => Promise<UsageDay>} record
 * @property {(day?:string) => Promise<UsageDay & {blocked_until:string|null}>} today
 * @property {(days:number) => Promise<UsageDay[]>} history   oldest first, days without work are zeros
 * @property {() => Promise<number>} runningAgents
 */

/** @param {{store:import('./store/store.mjs').UserStore, services:object, emit:Function}} deps @returns {Limits} */
export function createLimits({ store, services, emit }) {
  /** Taken by checkQuota and not yet confirmed by record: `<day>/<field>` → amount. */
  const taken = new Map();

  async function context() {
    const [settings, profile] = await Promise.all([store.get('settings', store.userId), store.get('profiles', store.userId)]);
    const timezone = profile?.timezone ?? COLUMNS.profiles.timezone.default;
    const day = localParts(nowIso(), timezone).date;
    return { limits: { ...COLUMNS.settings.limits.default, ...settings?.limits }, day, midnight: fromLocal(`${shiftDay(day, 1)}T00:00`, timezone) };
  }

  const usageOf = async (day) => (await store.findOne('usage_daily', { where: { day } })) ?? emptyUsage(store.userId, day);

  async function bump(day, delta) {
    const usage = await store.bumpUsage(day, delta);
    await emit(EVENTS.USAGE_UPDATED, { usage });
    return usage;
  }

  /** Takes `amount` or nothing. Raised first, compared after, so of two jobs for the last place exactly one gets it. A crash in between counts too much, never too little. */
  async function take(day, field, amount, max) {
    if ((await usageOf(day))[field] + amount > max) return false;
    const usage = await store.bumpUsage(day, { [field]: amount });
    if (usage[field] <= max) {
      await emit(EVENTS.USAGE_UPDATED, { usage });
      return true;
    }
    await store.bumpUsage(day, { [field]: -amount });
    return false;
  }

  async function tellOnce(day) {
    try {
      await services.notifications.create({ kind: 'system', title: 'Дневният лимит е достигнат', body: LIMIT_TEXT, link: { panel: 'settings' }, dedupe_key: `limit:${day}` });
    } catch {
      // the limit holds also when the message about it fails; the next blocked run tries again
    }
  }

  // The mark that a run is counted: a finished job row, which no worker claims and retention removes after 7 days.
  const markId = (run) => `counted_${run.id}`;

  /** @returns {Promise<boolean>} false = the day is full */
  async function countRun(run, day, limits) {
    if (await store.get('jobs', markId(run))) return true;
    if (CONVERSATION_KINDS.has(run.kind)) await bump(day, { runs: 1 });
    else if (!await take(day, 'runs', 1, limits.runs_per_day)) return false;
    try {
      await store.insert('jobs', { id: markId(run), kind: 'reconcile', ref_id: run.id, status: 'done' });
    } catch (e) {
      await bump(day, { runs: -1 }); // another worker counted it meanwhile, or it could not be marked
      if (e?.code !== 'conflict') throw e;
    }
    return true;
  }

  async function checkRun(run) {
    const { limits, day, midnight } = await context();
    if (run.iterations >= limits.max_iterations_per_run) return { run_cap: 'iterations' };
    if ((run.usage?.tool_calls ?? 0) >= limits.tool_calls_per_run) return { run_cap: 'tool_calls' };

    const talks = CONVERSATION_KINDS.has(run.kind);
    const tokens = tokensOf(await usageOf(day));
    if (talks && tokens >= limits.model_tokens_per_day + limits.chat_reserve_tokens) {
      await tellOnce(day);
      throw new KapkaError('limit_reached', 'daily token limit and the chat reserve are used up', { userMessage: LIMIT_TEXT, details: { blocked_until: midnight } });
    }
    const free = (talks || tokens < limits.model_tokens_per_day) && (run.kind === 'meeting' || await countRun(run, day, limits));
    if (free) return { ok: true };
    await tellOnce(day);
    return { blocked_until: midnight };
  }

  async function checkQuota(kind, amount) {
    const quota = Object.hasOwn(QUOTAS, kind) ? QUOTAS[kind] : null;
    if (!quota) throw new KapkaError('bad_request', `unknown quota: ${String(kind)}`);
    const wanted = amount ?? 1;
    if (!Number.isSafeInteger(wanted) || wanted < 1) throw new KapkaError('bad_request', 'the amount must be a whole number above 0');
    const { limits, day, midnight } = await context();
    const max = quota.max(limits);
    const reserve = quota.reserve === 'always' || (quota.reserve === 'amount' && amount !== undefined);
    const ok = reserve ? await take(day, quota.field, wanted, max) : (await usageOf(day))[quota.field] + wanted <= max;
    if (!ok) throw new KapkaError('limit_reached', `daily limit reached: ${kind}`, { userMessage: quota.text, details: { kind, limit: max, blocked_until: midnight } });
    if (reserve) taken.set(`${day}/${quota.field}`, (taken.get(`${day}/${quota.field}`) ?? 0) + wanted);
  }

  async function record(delta) {
    const { day } = await context();
    for (const key of taken.keys()) if (!key.startsWith(day)) taken.delete(key);
    const rest = { ...delta };
    for (const [field, value] of Object.entries(delta)) {
      const open = taken.get(`${day}/${field}`) ?? 0;
      const settled = Math.min(open, Math.abs(value ?? 0));
      if (!settled) continue;
      taken.set(`${day}/${field}`, open - settled);
      if (value > 0) rest[field] = value - settled; // counted already by checkQuota
    }
    return bump(day, rest);
  }

  async function today(day) {
    const now = await context();
    const usage = await usageOf(day ?? now.day);
    const full = usage.day === now.day && (usage.runs >= now.limits.runs_per_day || tokensOf(usage) >= now.limits.model_tokens_per_day);
    return { ...usage, blocked_until: full ? now.midnight : null };
  }

  async function history(days) {
    if (!Number.isInteger(days) || days < 1) throw new KapkaError('bad_request', 'days must be a whole number above 0');
    const { day } = await context();
    const length = Math.min(days, MAX_HISTORY_DAYS);
    const wanted = Array.from({ length }, (_, i) => shiftDay(day, i + 1 - length));
    const { items } = await store.list('usage_daily', { where: { day: { gte: wanted[0], lte: day } }, limit: MAX_HISTORY_DAYS });
    const known = new Map(items.map((usage) => [usage.day, usage]));
    return wanted.map((d) => known.get(d) ?? emptyUsage(store.userId, d));
  }

  return {
    checkRun,
    checkQuota,
    record,
    today,
    history,
    runningAgents: () => store.count('tasks', { where: { kind: 'agent', status: { in: ['queued', 'running', 'waiting_owner', 'waiting_approval'] } } }),
  };
}
