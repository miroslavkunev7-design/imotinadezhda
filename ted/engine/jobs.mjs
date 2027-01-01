// The worker of every host: takes jobs, keeps their lease while they run, hands them to the right service and decides what happens when one fails.
// A job may be seen twice (a crash, a lost lease), so every service it calls must bear that; the runner takes care that no job runs for ever.
import { KapkaError } from './errors.mjs';
import { newId } from './ids.mjs';
import { redactText } from './secrets.mjs';
import { addMs, fromLocal, localParts, nowIso } from './time.mjs';

/** @typedef {import('./types.mjs').Job} Job */
/** @typedef {import('./services.mjs').Services} Services */
/** @typedef {Object} JobRunner
 * @property {(workerId:string, opts?:{limit?:number, leaseSeconds?:number, budgetMs?:number}) => Promise<{claimed:number, done:number, failed:number, left:boolean}>} runOnce
 *   works until no job is due; at most `limit` jobs side by side. `failed` counts every try that did not end well. `left` = stopped because of budgetMs, so call again. May be called while another call is still working
 * @property {(nowIso:string) => Promise<void>} enqueueDue   what time brings: schedules, follow-ups, expiries, and the periodic jobs. A user or a part that fails does not stop the others
 */

const MINUTE = 60000;
const DAY = 24 * 60 * MINUTE;
const EXTEND_EVERY_MS = 25000;
const MIN_LEFT_MS = 30000;
/** Every service has its own, much shorter limits. This one is for a call that never comes back: it would hold its lease for ever. */
const MAX_JOB_MS = 30 * MINUTE;
const USERS_AT_ONCE = 5;
const DIGEST_FROM = '08:00';
const OPEN_RUN = ['queued', 'running', 'waiting_approval', 'waiting_owner', 'waiting_signin', 'waiting_children', 'sleeping', 'paused'];

/** @type {Record<Job['kind'], (s:Services, job:Job) => Promise<unknown>>} */
const DISPATCH = {
  run_step: (s, job) => s.loop.step(job.ref_id),
  approval_execute: (s, job) => s.loop.executeDetached(job.ref_id),
  async reconcile(s) {
    await s.agentControl.settle();
    await s.loop.recoverRuns(nowIso());
  },
  // without the time it would be the button "Пусни сега", which starts another run every time
  async schedule_fire(s, job) {
    // два отворени раздела имат един и същ график: един час тръгва само в единия
    // при събитията ключът е един и същ всеки път: там графикът сам отбелязва кое събитие е взето
    const claim = job.payload?.occurrence_at && job.dedupe_key && !job.dedupe_key.startsWith('sched-ev:') ? s.adapters?.claim : null;
    const got = claim ? await claim(job.dedupe_key) : 'mine';
    if (got === 'done') return null;
    if (got === 'busy') throw new KapkaError('conflict', 'another tab is starting this occurrence'); // ако той се затвори, този я поема
    const run = await s.scheduler.runNow(job.ref_id, { ...job.payload, occurrence_at: job.payload?.occurrence_at ?? job.run_at });
    if (claim) await claim(job.dedupe_key, true);
    return run;
  },
  followup_fire: (s, job) => s.followups.fire(job.ref_id),
  proactive_check: (s) => s.proactive.maybeRun(nowIso()),
  async inbound_message(s, job) {
    const { reason } = await s.channels.processInbound(job.ref_id);
    // somebody else holds the message, perhaps a worker that has died: look again later instead of losing it
    if (reason === 'in_progress') throw new KapkaError('conflict', 'the message is being worked on');
  },
  notify_deliver: (s, job) => s.notifications.deliverById(job.ref_id),
  notify_digest: (s) => s.notifications.digest(nowIso()),
  calendar_tick: (s) => s.meetings.tickReminders(nowIso()),
  meeting_finalize: (s, job) => s.meetings.finalize(job.ref_id),
  computer_maintain: (s) => s.computers.maintain(nowIso()),
  retention_sweep: (s) => s.retention.sweep(nowIso()),
  memory_digest: (s) => s.memory.digest(),
  alarm_ring: (s, job) => s.notifications.ring(job),
};

const NAMES = {
  run_step: 'Стъпка от работата', approval_execute: 'Изпълнението на одобрено действие', reconcile: 'Проверката на прекъснатата работа', schedule_fire: 'Изпълнението на график',
  followup_fire: 'Напомнянето', proactive_check: 'Проверката по собствена инициатива', inbound_message: 'Получаването на съобщение', notify_deliver: 'Изпращането на известие',
  notify_digest: 'Дневното обобщение', calendar_tick: 'Проверката на календара', meeting_finalize: 'Бележките от среща', computer_maintain: 'Поддръжката на компютрите',
  retention_sweep: 'Чистенето на старите данни', memory_digest: 'Прегледът на бележките', alarm_ring: 'Алармата',
};
/** Here the owner waits for something that will not come, so a line in the log is not enough. */
const TELL_OWNER = new Set(['approval_execute', 'inbound_message', 'meeting_finalize', 'schedule_fire', 'alarm_ring']);

/** For logs and rows: the code and the words, never a secret or a stack. */
const wordsOf = (e) => `${KapkaError.from(e).code}: ${redactText(String(e?.message ?? '')).replace(/\s+/g, ' ').slice(0, 300)}`;

/**
 * @param {{store:import('./store/store.mjs').Store, services:(userId:string, opts?:{signal?:AbortSignal}) => Promise<Services>, log?:(line:string) => void}} deps
 *   `services` gets a signal for each job: with createServices({…, signal}) a worker that has lost its job writes nothing more. A host must not keep services made with a signal
 * @returns {JobRunner}
 */
export function createJobRunner({ store, services, log = (line) => console.error(line) }) {
  // ---------- one job ----------

  /** Keeps the lease while the job runs. `lost` fires when another worker may have it. */
  function keepLease(job, worker, leaseSeconds) {
    const control = new AbortController();
    const leaseMs = leaseSeconds * 1000;
    let goodUntil = performance.now() + leaseMs;
    let asking = false;
    let gone = false;
    const drop = () => {
      gone = true;
      control.abort();
    };
    const timer = setInterval(async () => {
      if (performance.now() >= goodUntil) return drop();
      if (asking) return undefined;
      asking = true;
      const asked = performance.now();
      try {
        if (await store.extendLease(job.id, worker, leaseSeconds)) goodUntil = asked + leaseMs;
        else drop();
      } catch {
        // the store did not answer: the lease is still ours until it runs out
      } finally {
        asking = false;
      }
      return undefined;
    }, Math.min(EXTEND_EVERY_MS, leaseMs / 3));
    return { control, isLost: () => gone, stop: () => clearInterval(timer) };
  }

  /** The work, or the end of it: a call that does not listen to the signal is left alone, and can write nothing any more. */
  async function within(control, work) {
    let onAbort;
    let timer;
    const ended = new Promise((_resolve, reject) => {
      onAbort = () => reject(new KapkaError('conflict', 'another worker has this job'));
      control.signal.addEventListener('abort', onAbort, { once: true });
      timer = setTimeout(() => {
        reject(new KapkaError('timeout', 'the job did not end'));
        control.abort();
      }, MAX_JOB_MS);
    });
    try {
      const running = work();
      running.catch(() => {}); // when it is left alone, its late error has nobody to go to
      return await Promise.race([running, ended]);
    } finally {
      clearTimeout(timer);
      control.signal.removeEventListener('abort', onAbort);
    }
  }

  /** The job is given up: its run ends, and the owner can see it. None of this may keep the job alive. */
  async function giveUp(job, error, code) {
    const attempt = async (work) => {
      try {
        await work();
      } catch (e) {
        log(`[kapka] job ${job.kind} ${job.id}, giving up: ${wordsOf(e)}`);
      }
    };
    await attempt(async () => {
      const s = await services(job.user_id);
      if (job.kind === 'run_step') {
        await attempt(async () => {
          const run = await s.store.get('runs', job.ref_id);
          if (run) await s.loop.finishRun(run, 'failed', { code, message: KapkaError.from(error).userMessage });
        });
      }
      await attempt(() => s.activity.append({
        type: 'error', actor: 'system', summary: `${NAMES[job.kind] ?? 'Работа на заден план'} не успя след няколко опита`, ok: false, error_code: code, ...(job.kind === 'run_step' && { run_id: job.ref_id }),
      }));
      if (TELL_OWNER.has(job.kind)) {
        await attempt(() => s.notifications.create({
          kind: 'system', title: `${NAMES[job.kind]} не успя`, body: 'Опитах няколко пъти. Виж „Дейност“ за подробности.', link: { panel: 'activity' }, dedupe_key: `job-failed:${job.id}`,
        }));
      }
    });
  }

  /** @returns {Promise<'done'|'failed'|'lost'>} */
  async function runJob(job, worker, leaseSeconds) {
    const lease = keepLease(job, worker, leaseSeconds);
    // counted before the work: a job that kills the whole process cannot count itself afterwards
    const attempts = job.attempts + 1;
    try {
      let error = null;
      if (job.attempts >= job.max_attempts) error = new KapkaError('internal', 'the worker died every time it took this job');
      else {
        const mine = await store.forUser(job.user_id).updateIf('jobs', job.id, { attempts }, { status: 'leased', leased_by: worker, attempts: job.attempts });
        if (!mine) return 'lost';
        try {
          if (!Object.hasOwn(DISPATCH, job.kind)) throw new KapkaError('internal', `unknown job kind ${job.kind}`);
          await within(lease.control, async () => DISPATCH[job.kind](await services(job.user_id, { signal: lease.control.signal }), job));
        } catch (e) {
          error = e ?? new Error('nothing was thrown');
        }
      }
      if (lease.isLost()) return 'lost';
      if (!error) return (await store.finishJob(job.id, worker, { status: 'done', last_error: null })) ? 'done' : 'lost';

      const words = wordsOf(error);
      log(`[kapka] job ${job.kind} ${job.id}, try ${Math.min(attempts, job.max_attempts)} of ${job.max_attempts}: ${words}`);
      if (attempts < job.max_attempts) {
        const kept = await store.finishJob(job.id, worker, { status: 'queued', run_at: addMs(nowIso(), 2 ** attempts * 10000), last_error: words });
        return kept ? 'failed' : 'lost';
      }
      if (!await store.extendLease(job.id, worker, leaseSeconds)) return 'lost';
      const known = KapkaError.from(error).code;
      await giveUp(job, error, job.attempts >= job.max_attempts ? 'lost' : known);
      await store.finishJob(job.id, worker, { status: 'failed', last_error: words });
      return 'failed';
    } catch (e) {
      // the store itself does not answer: the lease runs out and the job is taken again
      log(`[kapka] job ${job.kind} ${job.id}: ${wordsOf(e)}`);
      return 'lost';
    } finally {
      lease.stop();
    }
  }

  // ---------- the pool ----------

  async function runOnce(workerId, { limit = 5, leaseSeconds = 90, budgetMs = Infinity } = {}) {
    // its own name for every call: a lease that ran out and was taken again under the same name would look as if it were still ours
    const worker = `${workerId}:${newId('job').slice(-8)}`;
    const until = performance.now() + budgetMs;
    const result = { claimed: 0, done: 0, failed: 0, left: false };
    const running = new Set();
    for (;;) {
      const late = until - performance.now() < MIN_LEFT_MS;
      const free = Math.max(1, limit) - running.size;
      let jobs = [];
      if (late) result.left = true;
      else if (free > 0) {
        try {
          jobs = await store.claimJobs(worker, free, leaseSeconds);
        } catch (e) {
          if (!running.size) throw e;
          log(`[kapka] no new jobs: ${wordsOf(e)}`); // what is running must still be waited for
        }
      }
      for (const job of jobs) {
        result.claimed++;
        const work = runJob(job, worker, leaseSeconds).then((end) => {
          running.delete(work);
          if (end !== 'lost') result[end]++;
        });
        running.add(work);
      }
      if (!running.size) return result;
      await Promise.race(running);
    }
  }

  // ---------- what time brings ----------

  async function periodic(s, now) {
    const { store: mine } = s;
    const agent = await mine.findOne('agents');
    if (!agent) return;
    const [settings, profile] = await Promise.all([mine.get('settings', mine.userId), mine.get('profiles', mine.userId)]);
    const features = settings?.features ?? {};
    const isActive = agent.state === 'active';
    /** When this kind was last asked for; a row that only counts a run (limits.mjs) has a ref_id. */
    const last = async (kind) => (await mine.findOne('jobs', { where: { kind, ref_id: null }, order: [['created_at', 'desc']] }))?.created_at ?? '';
    const every = async (kind, ms, isNeeded = async () => true) => {
      if (await last(kind) > addMs(now, -ms) || !await isNeeded()) return;
      await mine.enqueue({ kind, run_at: now, dedupe_key: kind });
    };
    const some = async (collection, where) => (await mine.count(collection, { where })) > 0;

    // a little less than the minute, so that a tick which comes a moment early does not leave out a round
    await every('reconcile', MINUTE - 5000, async () => await some('runs', { status: { in: OPEN_RUN } }) || await some('conversations', { active_run_id: { isNull: false } })
      || await some('messages', { status: 'queued' }) || await some('approvals', { status: 'approved', consumed_at: null, detached: true }));
    await every('computer_maintain', 5 * MINUTE - 5000, () => some('computers', {}));
    await every('retention_sweep', DAY);
    if (!isActive) return;
    if (features.proactive !== false) await every('proactive_check', Math.max(1, Number(features.proactive_interval_minutes) || 180) * MINUTE);
    if (features.meeting_reminders !== false) {
      await every('calendar_tick', 5 * MINUTE - 5000, () => some('connections', { enabled: true, status: 'connected', provider: { in: ['google_calendar', 'outlook_calendar', 'sim_calendar', 'mcp'] } }));
    }
    if (settings?.notifications?.digest === 'daily') {
      const zone = profile?.timezone ?? 'Europe/Sofia';
      const { date, time } = localParts(now, zone);
      if (time >= DIGEST_FROM && await last('notify_digest') < fromLocal(`${date}T${DIGEST_FROM}`, zone)) await mine.enqueue({ kind: 'notify_digest', run_at: now, dedupe_key: 'notify_digest' });
    }
    // in the first week there is nothing to tidy up yet
    if (agent.setup_done_at && agent.setup_done_at <= addMs(now, -7 * DAY)) await every('memory_digest', 7 * DAY);
  }

  async function dueFor(userId, now) {
    let s;
    const attempt = async (what, work) => {
      try {
        await work();
      } catch (e) {
        log(`[kapka] ${what}: ${wordsOf(e)}`);
      }
    };
    await attempt('services', async () => { s = await services(userId); });
    if (!s) return;
    // what has run out first: an approval that is too late must not be used by what fires now
    await attempt('approvals.expireDue', () => s.approvals.expireDue(now));
    await attempt('signin.expireDue', () => s.signin.expireDue(now));
    await attempt('scheduler.tick', () => s.scheduler.tick(now));
    await attempt('followups.tick', () => s.followups.tick(now));
    await attempt('periodic', () => periodic(s, now));
    // these two ask the network, so everything else is in the queue already
    await attempt('scheduler.tickApps', () => s.scheduler.tickApps(now));
    await attempt('scheduler.tickWatches', () => s.scheduler.tickWatches(now));
  }

  async function enqueueDue(at) {
    const now = new Date(Date.parse(at)).toISOString();
    const users = [...await store.system.listDueUsers(now)];
    await Promise.all(Array.from({ length: Math.min(USERS_AT_ONCE, users.length) }, async () => {
      while (users.length) await dueFor(users.shift(), now);
    }));
  }

  return Object.freeze({ runOnce, enqueueDue });
}
