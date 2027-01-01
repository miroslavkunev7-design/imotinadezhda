// Tasks, responsibilities and background agents. A task made here is never freer than the task that makes it.
import { KapkaError } from '../errors.mjs';
import { nowIso } from '../time.mjs';
import { anyTaintedTask, bad, choice, cut, flag, id, int, list, longText, need, object, ownTool, resolved, str, taintNow, time, toIso, when } from './owner-tools.mjs';

/** @typedef {import('./registry.mjs').ToolSpec} ToolSpec */
/** @typedef {import('./registry.mjs').ToolContext} ToolContext */

const NO_TASK = 'Няма такава задача.';
const OPEN = ['draft', 'queued', 'running', 'waiting_owner', 'waiting_approval', 'sleeping', 'paused'];
const ENDED = ['done', 'failed', 'stopped'];
/** Work that will still end by itself. */
const AT_WORK = ['queued', 'running', 'waiting_owner', 'waiting_approval', 'sleeping', 'paused'];
const STATUS_BG = {
  draft: 'чернова', queued: 'чака ред', running: 'работи', waiting_owner: 'чака собственика', waiting_approval: 'чака одобрение', sleeping: 'спи до следващата проверка', paused: 'на пауза',
  done: 'готова', failed: 'не успя', stopped: 'спряна',
};
const KIND_BG = { responsibility: 'отговорност', task: 'задача', agent: 'фонов агент' };
const AUTONOMY = ['plan', 'draft', 'act'];
const AUTONOMY_BG = { plan: 'само план', draft: 'само чернови', act: 'действа по правилата' };
const RUN_ON = ['none', 'cloud', 'local'];

// ---------- schemas ----------

const briefFields = {
  goal: str('What has to be achieved and for what, clear without this conversation: names, addresses and dates included.', 4000),
  sources: list('Where to look: mail, folders, pages, sites, people.', str('One source.', 500), 50, 0),
  done_when: str('How to tell that it is finished, or for a responsibility how to tell that all is well.', 1000),
  constraints: str('What must not be done, budget, tone, deadlines.', 2000, 0),
  autonomy: choice('plan = only look and write a plan; draft = prepare drafts, pages and files, ask for anything else (default); act = act within the rules of the owner. Never more than the task you work on.', AUTONOMY),
  notify_when: str('When to write to the owner.', 1000, 0),
  stop_when: str('When to give up or stop.', 1000, 0),
  check_every_hours: int('Responsibility: how often to look when nothing else wakes it. Default 24.', 1, 168),
};
const briefSchema = (description, required = ['goal', 'done_when']) => object(briefFields, required, { description });
const runOn = choice('Where the work goes on, decided once: cloud = only Kapka\'s own computer, local = only the owner\'s device, none (default) = no certain place. A part of a task always works where the task works.', RUN_ON);
const workComputer = id('Which computer of the owner, when there are several. The task stays on it, also when the owner selects another one later.');

// ---------- helpers ----------

/** The strictest autonomy of the task of this run and everything above it; a chat with the owner has none. */
async function ceiling(ctx) {
  let strictest = 'act';
  const seen = new Set();
  for (let taskId = ctx.run.task_id; taskId && !seen.has(taskId);) {
    seen.add(taskId);
    const task = await ctx.store.get('tasks', taskId);
    if (!task) return 'plan'; // the same careful answer as the rules engine
    const own = AUTONOMY.indexOf(task.brief?.autonomy ?? 'draft');
    if (own < AUTONOMY.indexOf(strictest)) strictest = AUTONOMY[Math.max(own, 0)];
    taskId = task.parent_id;
  }
  return strictest;
}

async function briefFor(brief, ctx) {
  const asked = brief.autonomy ?? 'draft';
  const top = await ceiling(ctx);
  return { ...brief, autonomy: AUTONOMY.indexOf(asked) <= AUTONOMY.indexOf(top) ? asked : top };
}

const checkDue = (due) => {
  if (due && toIso(due) <= nowIso()) throw bad('due_at is in the past', 'Крайният срок вече е минал.');
  return due ? toIso(due) : undefined;
};

/** The background agents that report to this run: those of its task, or of its conversation when there is no task. */
async function childrenOf(ctx, status) {
  const { items } = await ctx.store.list('tasks', { where: { kind: 'agent', parent_id: ctx.run.task_id ?? { isNull: true }, ...(status ? { status: { in: status } } : {}) }, order: [['created_at', 'desc']], limit: 1000 });
  if (ctx.run.task_id) return items;
  const runIds = [...new Set(items.map((t) => t.parent_run_id).filter(Boolean))];
  const here = new Set([ctx.run.id]);
  for (let i = 0; i < runIds.length; i += 100) {
    const page = await ctx.store.list('runs', { where: { id: { in: runIds.slice(i, i + 100) }, conversation_id: ctx.run.conversation_id }, limit: 100 });
    for (const run of page.items) here.add(run.id);
  }
  return items.filter((t) => here.has(t.parent_run_id));
}

/** Whether the task of this run is `task` or lies below it. */
async function isAbove(task, ctx) {
  const seen = new Set();
  for (let taskId = ctx.run.task_id; taskId && !seen.has(taskId);) {
    if (taskId === task.id) return true;
    seen.add(taskId);
    taskId = (await ctx.store.get('tasks', taskId))?.parent_id;
  }
  return false;
}

/** What a run with outside text writes into a task makes the task untrusted too. The mark is there before the words. */
async function markTask(taskId, ctx) {
  const taint = await taintNow(ctx);
  if (!taint.untrusted) return;
  for (let i = 0; i < 20; i++) {
    const row = await need(ctx, 'tasks', taskId, NO_TASK);
    if (row.taint?.untrusted) return;
    if (await ctx.store.updateIf('tasks', taskId, { taint: { untrusted: true, private: Boolean(row.taint?.private || taint.private) } }, { taint: row.taint })) return;
  }
  throw new KapkaError('conflict', 'the mark of the task could not be saved');
}

const describe = (task, ctx) => [
  `- [${task.id}] ${KIND_BG[task.kind]} „${cut(task.title, 120)}“: ${STATUS_BG[task.status]}${task.needs_owner ? ', иска нещо от собственика' : ''}`,
  task.progress?.summary && `  докъде е: ${cut(task.progress.summary, 300)}${Number.isFinite(task.progress.percent) ? ` (${task.progress.percent}%)` : ''}`,
  task.blocked_reason && `  пречи: ${cut(task.blocked_reason, 300)}`,
  task.result?.summary && `  резултат: ${cut(task.result.summary, 500)}`,
  `  ${task.due_at ? `срок ${when(task.due_at, ctx)}, ` : ''}променена ${when(task.updated_at, ctx)}`,
].filter(Boolean).join('\n');

const shortTask = ({ id: taskId, title, kind, status }) => ({ id: taskId, title, kind, status });

// ---------- the tools ----------

const taskCreate = ownTool({
  name: 'task_create',
  description: 'Create lasting work that goes on in its own conversation after this answer. kind "task" ends when its goal is reached; kind "responsibility" has no end and is checked again and again ("следи", "поддържай", "отговаряй за"). '
    + 'Use it when the owner gives you work that will take long or must continue later. Do not use it for something you can finish now, for a single later check (followup_create), for work at fixed hours (schedule_create), or to split your own present work (task_delegate). '
    + 'Look at task_list first so you do not create the same task twice. It starts at once unless start is false. When you work inside a task, the new one never gets more autonomy than yours. '
    + 'Returns the id and the state; the task reports to the owner by itself.',
  input_schema: object({
    kind: choice('task = has an end; responsibility = goes on until the owner stops it.', ['responsibility', 'task']),
    title: str('Short name in Bulgarian.', 120),
    brief: briefSchema('What the work is. The task sees only this, not your conversation.'),
    start: flag('false = only save it as a draft. Default true.'),
    due_at: time('Deadline.'),
    run_on: runOn,
    computer_id: workComputer,
  }, ['kind', 'title', 'brief']),
  async resolve(input, ctx) {
    const { autonomy } = await briefFor(input.brief, ctx);
    return resolved(`Създава ${input.kind === 'responsibility' ? 'отговорност' : 'задача'} „${cut(input.title, 120)}“ (${AUTONOMY_BG[autonomy]}): ${cut(input.brief.goal, 200)}`);
  },
  async handler(input, ctx) {
    const task = await ctx.services.tasks.create({
      kind: input.kind, title: input.title, brief: await briefFor(input.brief, ctx), created_by: 'agent', start: input.start ?? true, due_at: checkDue(input.due_at), run_on: input.run_on, computer_id: input.computer_id, taint: await taintNow(ctx),
    });
    return {
      ok: true, text: `Създадена е ${KIND_BG[task.kind]} ${task.id}, състояние: ${STATUS_BG[task.status]}, свобода: ${AUTONOMY_BG[task.brief.autonomy]}. Тя работи отделно, не върши същото и тук.`,
      data: { task: shortTask(task) }, summary: `Създаде ${KIND_BG[task.kind]} „${cut(task.title, 120)}“`,
    };
  },
});

const taskUpdate = ownTool({
  name: 'task_update',
  description: 'Record how a task is going: progress, result, what blocks it, or a clearer title or brief. Use it inside a task after every important step, and once at the end with status "done" and a result. '
    + 'status "failed" needs blocked_reason; "waiting_owner" means that only the owner can move it on. You cannot pause, stop or restart a task here: task_stop stops, and the rest is for the owner. '
    + 'A step is added to the steps that are there; fields you leave out stay as they are. A brief may be changed, but never to more autonomy. After outside text was read, changing the title or brief needs the owner. '
    + 'Do not use it to give another task new work (task_instruct). Returns the new state.',
  parallel: true,
  input_schema: object({
    task_id: id('Id of the task, for example tsk_….'),
    status: choice('running = back to work; sleeping = nothing to do until the next check; done, failed or waiting_owner as said above.', ['running', 'waiting_owner', 'sleeping', 'done', 'failed']),
    progress: object({ summary: str('Where the work is now, in one or two sentences.', 1000), step: str('One new line for the list of steps: what was just done.', 500), percent: int('How much is done.', 0, 100) }, ['summary'], { description: 'What the owner sees as progress.' }),
    result: object({
      summary: str('The result itself, not only that it is ready.', 4000),
      file_ids: list('Files that belong to the result.', id('Id of a file.'), 50, 0), page_ids: list('Pages that belong to the result.', id('Id of a page.'), 50, 0),
      links: list('Web addresses that belong to the result.', object({ title: str('What it is.', 200), url: { type: 'string', format: 'uri', pattern: '^[hH][tT][tT][pP][sS]?://', maxLength: 2000, description: 'Address that starts with http or https.' } }, ['title', 'url']), 50, 0),
    }, ['summary'], { description: 'What came out of the work.' }),
    blocked_reason: str('What stops the work, in words the owner understands.', 1000),
    needs_owner: flag('Mark or unmark the task as waiting for something from the owner.'),
    title: str('New name.', 120),
    brief: briefSchema('Only the parts of the brief that change.', []),
  }, ['task_id']),
  async resolve(input, ctx) {
    const task = await need(ctx, 'tasks', input.task_id, NO_TASK);
    const what = input.status ? `: ${STATUS_BG[input.status]}` : input.title || input.brief ? ': променя описанието' : input.result ? ': записва резултат' : ': записва напредък';
    return resolved(`Обновява „${cut(task.title, 120)}“${what}`);
  },
  async handler(input, ctx) {
    const { task_id: taskId, ...patch } = input;
    if (!Object.values(patch).some((v) => v !== undefined)) throw bad('nothing to change', 'Не е казано какво да се промени.');
    const task = await need(ctx, 'tasks', taskId, NO_TASK);
    if (patch.status === 'failed' && !patch.blocked_reason && !task.blocked_reason) throw bad('failed needs blocked_reason', 'Кажи какво е попречило: blocked_reason.');
    for (const fileId of patch.result?.file_ids ?? []) await need(ctx, 'files', fileId, `Няма такъв файл: ${cut(fileId, 64)}.`);
    for (const pageId of patch.result?.page_ids ?? []) await need(ctx, 'pages', pageId, `Няма такава страница: ${cut(pageId, 64)}.`);
    await markTask(taskId, ctx);
    const saved = await ctx.services.tasks.update(taskId, patch, { by: 'agent' });
    return {
      ok: true, text: `Записано. Състояние: ${STATUS_BG[saved.status]}.${patch.brief?.autonomy && saved.brief.autonomy !== patch.brief.autonomy ? ` Свободата остава: ${AUTONOMY_BG[saved.brief.autonomy]}; повече дава само собственикът.` : ''}`,
      data: { task: shortTask(saved) }, summary: `„${cut(saved.title, 120)}“: ${cut(patch.result?.summary ?? patch.progress?.step ?? patch.progress?.summary ?? STATUS_BG[saved.status], 200)}`,
    };
  },
});

const taskList = ownTool({
  name: 'task_list',
  description: 'List tasks, responsibilities and background agents with their state, last progress and result. Use it before creating a task, in overviews, and to find the id of a task the owner speaks about. '
    + 'Without filters it shows everything that has not ended. For what was done in a period use activity_summary, for work at fixed hours schedule_list. '
    + 'Returns one entry for each with its id; it says when there are more than shown.',
  parallel: true, read_only_ok: true,
  input_schema: object({
    status: list('Only these states.', { type: 'string', enum: [...OPEN, ...ENDED], description: 'State of a task.' }, 10),
    kind: list('Only these kinds; agent = a background agent.', { type: 'string', enum: ['responsibility', 'task', 'agent'], description: 'Kind of task.' }, 3),
    needs_owner: flag('true = only those that wait for something from the owner, failed ones included.'),
    limit: int('How many. Default 20.', 1, 50),
  }),
  async resolve() {
    return resolved('Преглежда задачите');
  },
  async handler(input, ctx) {
    const { items, next_cursor: more } = await ctx.services.tasks.list({
      status: input.status ?? (input.needs_owner ? undefined : OPEN), kind: input.kind, needs_owner: input.needs_owner, limit: input.limit ?? 20,
    });
    if (!items.length) return { ok: true, text: 'Няма такива задачи.', data: { items: [] } };
    return {
      ok: true, ...longText(items.map((task) => describe(task, ctx)).join('\n') + (more ? '\n(има и още, стесни търсенето)' : '')), data: { items: items.map(shortTask) },
      // titles and results of such tasks were written after outside text was read
      taint: { untrusted: await anyTaintedTask(ctx, items) },
    };
  },
});

const taskDelegate = ownTool({
  name: 'task_delegate',
  description: 'Start a background agent for one separate part of your present work, with its own conversation, so that several parts go on at the same time. Use it for independent parts that take long, such as research on three suppliers. '
    + 'Do not use it for small steps or for parts that need each other. The agent sees only the brief and the messages you name, so write everything it needs and nothing personal that it does not need: leave out names, addresses, numbers, health and family when the part can be done without them. It never gets more autonomy than you have. '
    + 'With wait:true you stop until it ends and get its result; without it you go on, and the result arrives by itself. To wait for several, start them without wait and then call task_wait once. '
    + 'The number of agents at work is limited; at the limit nothing is started and you are told to wait with task_wait. Returns the id of the agent, or its result.',
  timeout_ms: 30000,
  input_schema: object({
    title: str('Short name in Bulgarian.', 120),
    brief: briefSchema('What the agent has to do and what it must bring back.'),
    context_message_ids: list('Messages of THIS conversation that the agent has to see.', id('Id of a message, for example msg_….'), 10, 0),
    wait: flag('true = stop until this agent ends. Default false.'),
    run_on: runOn,
    computer_id: workComputer,
  }, ['title', 'brief']),
  async resolve(input) {
    return resolved(`Пуска фонов агент „${cut(input.title, 120)}“: ${cut(input.brief.goal, 200)}`);
  },
  async handler(input, ctx) {
    if (input.computer_id) await need(ctx, 'computers', input.computer_id, 'Няма такъв компютър.');
    let child;
    try {
      child = await ctx.services.tasks.delegate(ctx.run, {
        title: input.title, brief: await briefFor(input.brief, ctx), context_message_ids: input.context_message_ids, run_on: input.run_on, computer_id: input.computer_id,
      });
    } catch (e) {
      if (e?.code === 'limit_reached') return { ok: false, text: `${e.userMessage} Нищо не е пуснато. Извикай task_wait с for_children: true и опитай пак след това, или свърши тази част сам.` };
      if (e?.code === 'not_found' && input.context_message_ids?.length) throw new KapkaError('not_found', e.message, { userMessage: 'Някое от съобщенията в context_message_ids не е от този разговор.' });
      throw e;
    }
    const base = { ok: true, data: { task: shortTask(child) }, summary: `Пусна фонов агент „${cut(child.title, 120)}“` };
    if (input.wait) return { ...base, text: `Чакам фоновия агент ${child.id}.`, waiting: { type: 'children', ref: child.id } };
    return { ...base, text: `Фоновият агент ${child.id} започна. Резултатът ще дойде сам; за да го изчакаш, извикай task_wait с for_children: true.` };
  },
});

const taskInstruct = ownTool({
  name: 'task_instruct',
  description: 'Give an existing task or background agent an additional instruction: new information, a correction, more work on the same goal. A finished task starts working again. '
    + 'Use it instead of creating a second task on the same subject. It does not work for a task the owner has stopped or paused, nor for the task you are working on now. To change only the record of a task use task_update. '
    + 'The instruction does not widen what the task is allowed to do. Returns a confirmation; the answer arrives later in that task.',
  input_schema: object({ task_id: id('Id of the task or agent, from task_list or task_delegate.'), text: str('The instruction, clear without this conversation.', 4000) }, ['task_id', 'text']),
  async resolve(input, ctx) {
    const task = await need(ctx, 'tasks', input.task_id, NO_TASK);
    return resolved(`Дава указание на „${cut(task.title, 120)}“: ${cut(input.text, 200)}`);
  },
  async handler(input, ctx) {
    if (input.task_id === ctx.run.task_id) throw bad('a task cannot instruct itself', 'Това е задачата, по която работиш сега. Просто го направи.');
    const task = await need(ctx, 'tasks', input.task_id, NO_TASK);
    await ctx.services.tasks.instruct(task.id, input.text, { by: 'agent', taint: await taintNow(ctx) });
    return { ok: true, text: `Указанието е предадено на ${task.id}.`, data: { task_id: task.id }, summary: `Указание към „${cut(task.title, 120)}“: ${cut(input.text, 160)}` };
  },
});

const taskWait = ownTool({
  name: 'task_wait',
  description: 'Stop working and continue later in the same run: when your background agents end (for_children), at a certain time (until), or whichever comes first when both are given. '
    + 'Use it instead of asking again and again whether something is ready. Give at least one of the two. Call it alone, as the last thing of the step. '
    + 'For a check in another conversation, or after this work has ended, use followup_create; to wait for a decision of the owner use ask_owner. Returns the results of the agents, or says that the time has come.',
  input_schema: object({ until: time('Continue at this time at the latest; up to 180 days ahead.'), for_children: flag('true = continue when all background agents started by this work have ended.') }),
  async resolve(input, ctx) {
    return resolved(`Изчаква ${[input.for_children && 'фоновите агенти', input.until && `до ${when(toIso(input.until), ctx)}`].filter(Boolean).join(' или ') || 'нищо'}`);
  },
  async handler(input, ctx) {
    if (!input.until && !input.for_children) throw bad('until or for_children is needed', 'Кажи какво да чакам: until, for_children или и двете.');
    const until = input.until ? toIso(input.until) : null;
    if (until && until <= nowIso()) throw bad('until is in the past', 'Този час вече е минал. Продължи веднага.');
    if (until && Date.parse(until) - Date.parse(nowIso()) > 180 * 86400000) throw bad('until is too far', 'Най-много 180 дни напред. За по-късно направи график.');
    if (input.for_children && !(await childrenOf(ctx, AT_WORK)).length) {
      const ended = (await childrenOf(ctx, ENDED)).length;
      return { ok: true, text: ended ? 'Никой фонов агент не работи вече. Резултатите са в разговора или в task_list. Продължи.' : 'Няма фонови агенти, които да чакаш. Продължи.' };
    }
    const wait = { ...(until ? { sleep_until: until } : {}), ...(input.for_children && !until ? { waiting: { type: 'children' } } : {}) };
    return { ok: true, text: until ? `Чакам до ${when(until, ctx)}${input.for_children ? ' или докато приключат фоновите агенти' : ''}.` : 'Чакам фоновите агенти.', ...wait };
  },
});

const taskStop = ownTool({
  name: 'task_stop',
  description: 'Stop a task or background agent for good, together with everything below it: running work is cut off, its questions and follow-ups are cancelled. Use it when the owner says so, or when an agent you started is no longer needed. '
    + 'Your own background agents stop at once; for any other task the owner is asked first. Do not use it for a task that has reached its goal (task_update with status "done"), nor for the task you are working on now. '
    + 'To pause a schedule use schedule_pause. Returns the state after the stop.',
  default_decision: 'ask',
  input_schema: object({ task_id: id('Id of the task or agent.'), reason: str('Why, in a sentence the owner understands.', 500) }, ['task_id', 'reason']),
  async resolve(input, ctx) {
    const task = await need(ctx, 'tasks', input.task_id, NO_TASK);
    const mine = (await childrenOf(ctx)).some((child) => child.id === task.id);
    return resolved(`Спира „${cut(task.title, 120)}“ и всичко под нея. Защо: ${cut(input.reason, 200)}`, { default_decision: mine ? 'allow' : 'ask' });
  },
  async handler(input, ctx) {
    const task = await need(ctx, 'tasks', input.task_id, NO_TASK);
    if (await isAbove(task, ctx)) throw bad('a run cannot stop its own task', 'Това е задачата, по която работиш, или задачата над нея. Ако е свършена, извикай task_update със статус done.');
    if (task.status === 'stopped' || task.status === 'done') return { ok: true, text: `Задачата вече е приключила: ${STATUS_BG[task.status]}.` };
    const stopped = await ctx.services.tasks.stop(task.id, ctx.approval_id ? 'owner' : 'system');
    return { ok: true, text: `${stopped.id}: ${STATUS_BG[stopped.status]}.`, data: { task: shortTask(stopped) }, summary: `Спря „${cut(task.title, 120)}“: ${cut(input.reason, 200)}` };
  },
});

/** @type {ToolSpec[]} */
export const tools = [taskCreate, taskUpdate, taskList, taskDelegate, taskInstruct, taskWait, taskStop];
