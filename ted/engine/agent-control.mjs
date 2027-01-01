// The owner's big buttons: setup, changes, pause, resume, stop, reset, delete. The commands of the channels come here too.
// Each of them can break off in the middle and be pressed again: what is done already is not done twice.
import { KapkaError } from './errors.mjs';
import { EVENTS } from './events.mjs';
import { validate } from './json.mjs';
import { listAll } from './rules/engine.mjs';
import { addMs, localParts, nowIso } from './time.mjs';

/** @typedef {import('./types.mjs').Agent} Agent */
/** @typedef {import('./types.mjs').Conversation} Conversation */
/** @typedef {import('./types.mjs').Run} Run */
/** @typedef {Object} AgentControl
 * @property {() => Promise<Agent|null>} get
 * @property {(input:object) => Promise<{agent:Agent, conversation:Conversation, run:Run}>} setup   body of POST /v1/agent/setup; invalid_state when Kapka is set up already
 * @property {(patch:object) => Promise<{agent:Agent, suggested_handle?:string}>} patch   custom_instructions keeps the old text in custom_instructions_prev
 * @property {() => Promise<{agent:Agent}>} restoreInstructions   swaps the instructions with the text before the last change
 * @property {(handle:string) => Promise<{available:boolean, suggestion?:string}>} handleCheck
 * @property {(by:'owner'|'safety') => Promise<Agent>} pause
 * @property {() => Promise<{agent:Agent, resumed:{runs:number, tasks:number}}>} resume   also right when nothing is paused: it finishes a resume that broke off
 * @property {() => Promise<void>} settle   for the regular check: what a pause, a resume or a decision left half done
 * @property {(opts?:{end_schedules?:boolean}) => Promise<{agent:Agent, stopped:{runs:number, tasks:number}, schedules_active:number}>} stop
 * @property {(opts?:{keep_memories?:boolean, keep_activity?:boolean}) => Promise<{deleted:Record<string,number>, not_done:string[]}>} reset
 * @property {(opts?:{session_id?:string}) => Promise<{deleted:Record<string,number>, not_done:string[]}>} remove   `session_id`: the browser session that asked stays signed in
 */

const MAX_INSTRUCTIONS = 8000;
const HANDLE = /^[a-z0-9-]{3,40}$/;
const OPEN_RUN = ['queued', 'running', 'waiting_approval', 'waiting_owner', 'waiting_signin', 'waiting_children', 'sleeping', 'paused'];
const OPEN_TASK = ['queued', 'running', 'waiting_owner', 'waiting_approval', 'sleeping', 'paused'];
const MAX_ROUNDS = 10;
const SETUP_MS = 20000;
/** A tool that is just running notices Stop within two seconds. */
const LET_GO_MS = 10000;

const text = (maxLength, minLength = 0) => ({ type: 'string', minLength, maxLength });
const line = (maxLength) => ({ ...text(maxLength, 1), pattern: '^[^\\n\\r]*\\S[^\\n\\r]*$' });
const LOOK = {
  type: 'object', additionalProperties: false, required: ['kind'],
  properties: { kind: { enum: ['ted', 'ice', 'char', 'pet', 'ring'] }, ice: text(60), shape: text(60), eyes: text(60), glasses: text(60), acc: text(60), petId: text(60),
    // a pet that was made up here: twelve rows of eight points (the other half is their mirror) and four colours
    pet: {
      type: 'object', additionalProperties: false, required: ['rows', 'pal'],
      properties: {
        rows: { type: 'string', pattern: '^[abcpkw.]{8}(/[abcpkw.]{8}){11}$' },
        pal: { type: 'object', additionalProperties: false, required: ['a', 'b', 'c', 'p'], properties: Object.fromEntries(['a', 'b', 'c', 'p'].map((name) => [name, { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' }])) },
      },
    } },
};
const SHARED = {
  name: line(40), handle: { type: 'string', pattern: HANDLE.source }, look: LOOK, color: { enum: ['ice', 'sky', 'azure', 'blue', 'violet', 'pink', 'coral', 'orange', 'green'] },
  custom_instructions: text(MAX_INSTRUCTIONS),
};
const SETUP = {
  type: 'object', additionalProperties: false, required: ['name', 'look', 'color'],
  properties: { ...SHARED, first_responsibility: text(2000), timezone: text(64), display_name: text(100) },
};
const PATCH = {
  type: 'object', additionalProperties: false, required: [],
  properties: { ...SHARED, approval_mode: { enum: ['ask_me', 'review_for_me'] }, selected_computer_id: { type: ['string', 'null'], maxLength: 64 } },
};

const LETTERS = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h',
  ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sht', ъ: 'a', ь: 'y', ю: 'yu', я: 'ya',
};

/** 'Моята Тед' → 'moyata-kapka'. @param {string} name */
export function handleFrom(name) {
  const latin = String(name ?? '').toLowerCase().replace(/[а-я]/g, (c) => LETTERS[c] ?? '').normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
  if (!latin) return 'ted';
  return latin.length >= 3 ? latin : `kapka-${latin}`;
}

const cut = (s, max) => (s.length > max ? `${s.slice(0, max - 1).toWellFormed()}…` : s);
const bad = (message, userMessage, details) => new KapkaError('bad_request', message, { userMessage, details });

function check(schema, value) {
  const { ok, errors } = validate(schema, value);
  if (!ok) throw bad(`wrong data: ${errors.join('; ')}`, 'Нещо в данните не е наред. Провери името, адреса и текста.', { errors });
}

/** @param {{store:import('./store/store.mjs').UserStore, services:any, emit:Function}} deps @returns {AgentControl} */
export function createAgentControl({ store, services, emit }) {
  const get = () => store.findOne('agents');

  async function need() {
    const agent = await get();
    if (!agent) throw new KapkaError('not_found', 'there is no agent yet', { userMessage: 'Тед още не е настроен.' });
    return agent;
  }

  const notSetUp = () => new KapkaError('invalid_state', 'the agent is not set up', { userMessage: 'Тед още не е настроен.' });
  const tellState = (agent) => emit(EVENTS.AGENT_STATE, { state: agent.state, state_reason: agent.state_reason });
  const note = (summary, more = {}) => services.activity.append({ type: 'control', actor: 'owner', summary, ...more });

  /** One thing that fails must not keep the others from being done. */
  function collector() {
    const errors = [];
    return {
      errors,
      async try(work) {
        try {
          return await work();
        } catch (e) {
          errors.push(e);
          return null;
        }
      },
    };
  }

  // ---------- setup and changes ----------

  const taken = (handle) => new KapkaError('conflict', 'the handle is taken', { userMessage: `Адресът @${handle} вече е зает. Избери друг.`, details: { suggestion: `${handle.slice(0, 35)}-${Math.floor(Math.random() * 900) + 100}` } });

  async function setup(input) {
    check(SETUP, input);
    const { timezone } = input;
    if (timezone !== undefined) {
      try {
        localParts(nowIso(), timezone);
      } catch {
        throw bad('unknown timezone', 'Не познавам такава часова зона.');
      }
    }
    const done = () => new KapkaError('invalid_state', 'the agent is set up already', { userMessage: 'Тед вече е настроен. Промени го от „Настройки“.' });
    const name = input.name.trim();
    const handle = input.handle ?? handleFrom(name);
    // one window at a time, or everything below would be there twice; the mark of a setup that has died does not count for long
    const mark = { state_reason: 'owner', state_changed_at: nowIso() };
    let agent = await get();
    if (agent && agent.state !== 'setup') throw done();
    let isMine = false;
    if (!agent) {
      try {
        agent = await store.insert('agents', { name, handle, state: 'setup', ...mark });
        isMine = true;
      } catch (e) {
        if (e?.code !== 'conflict') throw e;
        agent = await get(); // the other window was faster, or somebody else has this handle
        if (!agent) throw taken(handle);
        if (agent.state !== 'setup') throw done();
      }
    }
    if (!isMine) {
      agent = await store.updateIf('agents', agent.id, mark, { state: 'setup', state_reason: null }) ?? await store.updateIf('agents', agent.id, mark, { state: 'setup', state_changed_at: { lte: addMs(nowIso(), -SETUP_MS) } });
      if (!agent) throw new KapkaError('conflict', 'another window is doing the setup', { userMessage: 'Тед се настройва в друг прозорец. Опитай пак след няколко секунди.' });
    }
    try {
      return await finishSetup(input, agent, { name, handle, mark });
    } catch (e) {
      await store.updateIf('agents', agent.id, { state_reason: null }, { state: 'setup', ...mark }).catch(() => {});
      throw e;
    }
  }

  async function finishSetup(input, agent, { name, handle, mark }) {
    const { timezone, display_name: displayName } = input;
    // what a broken-off setup has made already is used again
    const conversation = await store.findOne('conversations', { where: { kind: 'main' }, order: [['created_at', 'asc']] }) ?? await store.insert('conversations', { kind: 'main', title: 'Тед' });
    await services.rules.seedDefaults();
    await services.channels.setup('web', {});
    if (timezone !== undefined || displayName !== undefined) {
      await store.update('profiles', store.userId, { ...(timezone !== undefined && { timezone }), ...(displayName !== undefined && { display_name: displayName.trim() }) });
    }
    const goal = input.first_responsibility?.trim() || null;
    const now = nowIso();
    let ready;
    try {
      ready = await store.updateIf('agents', agent.id, {
        name, handle, look: input.look, color: input.color, state: 'active', state_reason: null, state_changed_at: now, setup_done_at: now, first_responsibility: goal, main_conversation_id: conversation.id,
        ...(input.custom_instructions !== undefined && { custom_instructions: input.custom_instructions.trim(), custom_instructions_prev: agent.custom_instructions || null }),
      }, { state: 'setup', ...mark });
    } catch (e) {
      if (e?.code === 'conflict') throw taken(handle);
      throw e;
    }
    if (!ready) throw new KapkaError('conflict', 'another window has taken over the setup');
    await tellState(ready);
    await note('Тед беше настроен');

    let task = null;
    if (goal) {
      task = await services.tasks.create({
        kind: 'responsibility', title: cut(goal.replace(/\s+/g, ' '), 120), brief: { goal, sources: [], done_when: '', constraints: '', autonomy: 'draft', notify_when: '', stop_when: '' }, created_by: 'owner', start: true,
      });
    }
    const run = await services.loop.startRun({
      kind: 'chat', conversation_id: conversation.id, trigger: { type: 'task_start', ref: ready.id }, skill: 'onboarding', occurrence_key: `setup:${ready.id}:${now}`,
      text: [
        'Собственикът току-що те настрои и отвори разговора за първи път. Поздрави го и започни опознаването по умението „onboarding“.',
        task && `Първата отговорност, която избра, вече е създадена (${task.id}): ${goal}. Не прави втора: уточни я с task_update, когато научиш повече.`,
      ].filter(Boolean).join('\n'),
    });
    return { agent: await need(), conversation: await store.get('conversations', conversation.id), run };
  }

  async function patch(input) {
    check(PATCH, input);
    const given = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
    if (given.selected_computer_id) {
      const computer = await store.get('computers', given.selected_computer_id);
      if (!computer || computer.status === 'revoked') throw new KapkaError('not_found', 'no such computer', { userMessage: 'Няма такъв компютър.' });
    }
    if (given.name !== undefined) given.name = given.name.trim();
    for (let tries = 0; tries < 10; tries++) {
      const before = await need();
      const change = { ...given };
      if (given.custom_instructions !== undefined) {
        // the same text again must not push the real previous one out
        if (given.custom_instructions === before.custom_instructions) delete change.custom_instructions;
        else change.custom_instructions_prev = before.custom_instructions;
      }
      const agent = Object.keys(change).length ? await store.updateIf('agents', before.id, change, { custom_instructions: before.custom_instructions, name: before.name }).catch((e) => {
        throw e?.code === 'conflict' && given.handle ? taken(given.handle) : e;
      }) : before;
      if (!agent) continue; // changed at this very moment: look again
      if (given.approval_mode && given.approval_mode !== before.approval_mode) {
        await note(given.approval_mode === 'review_for_me' ? 'Дребните промени вече минават през автоматична проверка' : 'Тед пита за всяка промяна');
      }
      const wanted = handleFrom(agent.name);
      return { agent, ...(given.name !== undefined && given.name !== before.name && given.handle === undefined && wanted !== agent.handle && { suggested_handle: wanted }) };
    }
    throw new KapkaError('conflict', 'the agent keeps changing');
  }

  async function restoreInstructions() {
    for (let tries = 0; tries < 10; tries++) {
      const { id, custom_instructions: now, custom_instructions_prev: before } = await need();
      if (before === null) throw new KapkaError('invalid_state', 'there is no earlier text', { userMessage: 'Няма предишни указания, към които да се върна.' });
      const agent = await store.updateIf('agents', id, { custom_instructions: before, custom_instructions_prev: now }, { custom_instructions: now, custom_instructions_prev: before });
      if (!agent) continue;
      await note('Предишните постоянни указания са върнати');
      return { agent };
    }
    throw new KapkaError('conflict', 'the instructions keep changing');
  }

  /** Only the form can be checked here: a user sees only their own rows. A handle that somebody else has is refused when it is saved. */
  async function handleCheck(handle) {
    const given = String(handle ?? '').trim();
    return HANDLE.test(given) ? { available: true } : { available: false, suggestion: handleFrom(given) };
  }

  // ---------- pause and resume ----------

  const openRuns = (more = {}) => listAll(store, 'runs', { where: { status: { in: OPEN_RUN }, ...more } });
  const tellRun = (run) => emit(EVENTS.RUN_STATUS, { run_id: run.id, status: run.status, iterations: run.iterations });

  async function pause(by) {
    if (by !== 'owner' && by !== 'safety') throw bad(`unknown reason: ${String(by)}`);
    const before = await need();
    if (before.state === 'setup') throw notSetUp();
    const changed = await store.updateIf('agents', before.id, { state: 'paused', state_reason: by, state_changed_at: nowIso() }, { state: 'active' });
    const all = collector();
    // a run whose step is working right now is paused by the loop itself, between two phases
    for (const run of await openRuns({ kind: { neq: 'chat' }, lock_owner: null })) {
      if (run.status === 'paused') continue;
      await all.try(async () => {
        const paused = await store.updateIf('runs', run.id, { status: 'paused' }, { status: run.status, lock_owner: null });
        if (!paused) return;
        await tellRun(paused);
        const task = run.task_id ? await store.get('tasks', run.task_id) : null;
        if (task && OPEN_TASK.includes(task.status) && task.status !== 'paused') await services.tasks.update(task.id, { status: 'paused' }, { paused_by: 'agent_pause' });
      });
    }
    if (changed) {
      await tellState(changed);
      await services.activity.append({ type: 'control', actor: by === 'owner' ? 'owner' : 'system', summary: by === 'owner' ? 'Фоновата работа е на пауза' : 'Фоновата работа е спряна за проверка' });
    }
    if (all.errors.length) throw all.errors[0];
    return need();
  }

  /** What waits because of the pause of the whole agent; what the owner paused himself stays. @returns {Promise<{runs:number, tasks:number}>} */
  async function wake(all) {
    const count = { runs: 0, tasks: 0 };
    const before = await openRuns({ status: 'paused' });
    for (const task of await listAll(store, 'tasks', { where: { status: 'paused', paused_by: 'agent_pause' } })) {
      await all.try(async () => {
        await services.tasks.resume(task.id);
        count.tasks++;
        count.runs += before.filter((r) => r.task_id === task.id).length;
      });
    }
    for (const run of await openRuns({ status: 'paused' })) {
      await all.try(async () => {
        const task = run.task_id ? await store.get('tasks', run.task_id) : null;
        if (task && ['paused', 'stopped'].includes(task.status)) return;
        const queued = await store.updateIf('runs', run.id, { status: 'queued' }, { status: 'paused' });
        if (!queued) return;
        count.runs++;
        await tellRun(queued);
        const conversation = await store.get('conversations', run.conversation_id);
        if (conversation?.active_run_id === run.id) await store.enqueue({ kind: 'run_step', ref_id: run.id, dedupe_key: `run:${run.id}` });
        else await services.loop.drain(run.conversation_id); // it never had its turn
      });
    }
    return count;
  }

  /** The agent runs again whatever happens here; what did not work is written down and tried again by the regular check. */
  async function tellErrors(errors) {
    for (const e of errors.slice(0, 5)) await services.activity.append({ type: 'error', actor: 'system', summary: 'Нещо не се поднови веднага след паузата. Ще опитам пак.', ok: false, error_code: KapkaError.from(e).code });
  }

  async function resume() {
    const before = await need();
    if (before.state === 'setup') throw notSetUp();
    const changed = await store.updateIf('agents', before.id, { state: 'active', state_reason: null, state_changed_at: nowIso() }, { state: 'paused' });
    if (changed) {
      await tellState(changed);
      // first of all: if this breaks off, or a step pauses its run a moment too late, the check brings the rest
      await store.enqueue({ kind: 'reconcile', run_at: addMs(nowIso(), 90000), dedupe_key: 'reconcile:resume' });
    }
    const all = collector();
    const resumed = await wake(all);
    await all.try(() => services.approvals.applyDecided());
    const now = nowIso();
    await all.try(() => services.followups.tick(now));
    await all.try(() => services.scheduler.tick(now));
    if (changed) await note(`Работата продължава. Подновени задачи: ${resumed.tasks}`);
    await tellErrors(all.errors);
    return { agent: await need(), resumed };
  }

  async function settle() {
    if ((await get())?.state !== 'active') return;
    const all = collector();
    await wake(all);
    // a "yes" whose job was lost between the two writes; one that has a job already is not started from here
    for (const row of await listAll(store, 'approvals', { where: { status: 'approved', consumed_at: null, detached: true, expires_at: { gt: nowIso() } } })) {
      await all.try(async () => {
        if (await store.count('jobs', { where: { kind: 'approval_execute', ref_id: row.id } })) return;
        await store.enqueue({ kind: 'approval_execute', ref_id: row.id, dedupe_key: `approval_execute:${row.id}` });
      });
    }
    if (all.errors.length) throw all.errors[0];
  }

  // ---------- stop, reset, delete ----------

  /** @returns {Promise<{runs:number, tasks:number}>} */
  async function stopWork(all) {
    const runs = new Set();
    const tasks = new Set();
    for (let round = 0; round < MAX_ROUNDS; round++) {
      let news = false;
      for (const task of await listAll(store, 'tasks', { where: { status: { in: OPEN_TASK } } })) {
        if (tasks.has(task.id)) continue;
        tasks.add(task.id);
        news = true;
      }
      const open = await openRuns({ stop_requested: false });
      for (const run of open) runs.add(run.id);
      if (!news && !open.length) break; // a waiting text may start one more run when the first one ends
      // the tasks first: a run that ends then finds its task stopped and plans nothing new
      for (const id of tasks) {
        await all.try(async () => {
          if (OPEN_TASK.includes((await store.get('tasks', id))?.status)) await services.tasks.stop(id, 'owner');
        });
      }
      for (const run of open) await all.try(() => services.loop.stopRun(run.id, 'owner'));
    }
    // nothing that was asked before the stop may still act after it
    for (const row of await listAll(store, 'approvals', { where: { status: { in: ['pending', 'approved'] }, consumed_at: null } })) await all.try(() => services.approvals.cancel(row.id));
    for (const row of await listAll(store, 'followups', { where: { status: 'pending' } })) {
      if (runs.has(row.run_id) || tasks.has(row.task_id)) await all.try(() => services.followups.cancel(row.id));
    }
    for (const id of runs) {
      await all.try(async () => {
        // while a step still works, its job must stay: if that worker dies, the job finds the mark
        if (OPEN_RUN.includes((await store.get('runs', id))?.status)) return;
        await store.removeWhere('jobs', { where: { kind: 'run_step', ref_id: id, status: 'queued', dedupe_key: `run:${id}` } });
      });
    }
    return { runs: runs.size, tasks: tasks.size };
  }

  async function stop({ end_schedules: endSchedules = false } = {}) {
    const before = await need();
    if (before.state === 'setup') throw notSetUp();
    const all = collector();
    if (endSchedules) for (const row of await listAll(store, 'schedules', { where: { status: { in: ['active', 'paused'] } } })) await all.try(() => services.scheduler.end(row.id));
    const stopped = await stopWork(all);
    const active = await store.count('schedules', { where: { status: 'active' } });
    await note(`Всичко, което вървеше, е спряно. Задачи: ${stopped.tasks}. Графици, които остават: ${active}`, { ok: !all.errors.length });
    if (all.errors.length) throw all.errors[0];
    return { agent: await need(), stopped, schedules_active: active };
  }

  /** Stops everything and waits until no step works any more: a step that is still writing would leave rows behind. */
  async function clearTheTable() {
    const agent = await get();
    // from now on nothing fires, and no second window can start work
    if (agent && agent.state !== 'setup') await store.updateIf('agents', agent.id, { state: 'setup', state_reason: null, state_changed_at: nowIso() }, {});
    await stopWork(collector()); // what cannot be stopped is deleted all the same
    const until = performance.now() + LET_GO_MS;
    while ((await store.count('runs', { where: { lock_owner: { isNull: false }, lock_until: { gt: nowIso() } } })) && performance.now() < until) await new Promise((resolve) => { setTimeout(resolve, 100); });
  }

  async function reset(keep = {}) {
    await need();
    await clearTheTable();
    const result = await services.retention.purgeUser('reset', keep);
    await tellState(await need());
    return result;
  }

  /** @param {{session_id?:string, keep_main?:boolean, keep_chats?:boolean, keep_files?:boolean, keep_pages?:boolean}} [opts] */
  async function remove(opts = {}) {
    await clearTheTable();
    return services.retention.purgeUser('delete', opts);
  }

  return Object.freeze({ get, setup, patch, restoreInstructions, handleCheck, pause, resume, settle, stop, reset, remove });
}
