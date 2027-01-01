// Runs, tasks and follow-ups.
import { KapkaError } from '../../errors.mjs';
import { EMPTY, bool, closed, id, ids, line, mine, oneOf, orNull, readPage, readQuery, text, time, whole, wordsOf } from '../input.mjs';
import { ok } from '../router.mjs';
import { shape, shapePage } from '../shapes.mjs';

const NO_RUN = 'Тази работа вече я няма.';
const NO_TASK = 'Няма такава задача.';

const BRIEF = {
  goal: text(4000), sources: { type: 'array', maxItems: 50, items: text(1000) }, done_when: text(2000), constraints: text(4000), autonomy: oneOf('plan', 'draft', 'act'),
  notify_when: text(2000), stop_when: text(2000), check_every_hours: { type: 'number', minimum: 1, maximum: 168 },
};
const TITLE = line(200);

const lastRun = (store, taskId) => store.findOne('runs', { where: { task_id: taskId }, order: [['created_at', 'desc']] });

/** @param {ReturnType<typeof import('../router.mjs').createRouter>} router */
export function register(router) {
  const { add } = router;

  add('GET', '/v1/runs', async ({ services: { store }, url }) => {
    const { status, kind, task_id: taskId } = readQuery(url, { status: wordsOf('runs', 'status'), kind: wordsOf('runs', 'kind'), task_id: 'text' });
    const where = { ...(status && { status: { in: status } }), ...(kind && { kind: { in: kind } }), ...(taskId && { task_id: taskId }) };
    return ok(shapePage(await store.list('runs', { where, order: [['created_at', 'desc']], ...readPage(url) }), shape.run));
  });

  add('GET', '/v1/runs/:id', async ({ services: { store, activity }, params }) => {
    const run = await mine(store, 'runs', params.id, NO_RUN);
    const [approvals, log] = await Promise.all([
      store.list('approvals', { where: { run_id: run.id }, order: [['created_at', 'desc']], limit: 200 }), activity.list({ run_id: run.id, limit: 200 }),
    ]);
    return ok({ run: shape.run(run), approvals: approvals.items.map(shape.approval), activity: log.items.map(shape.activity) });
  });

  add('POST', '/v1/runs/:id/stop', async ({ services: { store, loop }, params }) => {
    await mine(store, 'runs', params.id, NO_RUN);
    return ok({ run: shape.run(await loop.stopRun(params.id, 'owner')) });
  }, { body: EMPTY });

  add('GET', '/v1/tasks', async ({ services, url }) => {
    const query = readQuery(url, { status: wordsOf('tasks', 'status'), kind: wordsOf('tasks', 'kind'), root_id: 'text', needs_owner: 'bool', archived: 'bool' });
    return ok(shapePage(await services.tasks.list({ ...query, ...readPage(url) }), shape.task));
  });

  add('POST', '/v1/tasks', async ({ services, body }) => {
    const { start = true, ...input } = await body();
    if (input.computer_id) await mine(services.store, 'computers', input.computer_id, 'Няма такъв компютър.');
    const task = await services.tasks.create({ ...input, start, created_by: 'owner' });
    const run = start ? await lastRun(services.store, task.id) : null;
    return ok({ task: shape.task(await services.store.get('tasks', task.id) ?? task), ...(run && { run: shape.run(run) }) }, 201);
  }, {
    body: closed(['kind', 'title', 'brief'], {
      kind: oneOf('responsibility', 'task'), title: TITLE, brief: closed(['goal'], BRIEF), start: bool, due_at: orNull(time), run_on: oneOf('none', 'cloud', 'local'), computer_id: orNull(id),
    }),
  });

  add('GET', '/v1/tasks/:id', async ({ services, params }) => {
    const { task, children, runs, approvals, timeline, pages, files } = await services.tasks.detail(params.id);
    return ok({
      task: shape.task(task), children: children.map(shape.task), runs: runs.map(shape.run), approvals: approvals.map(shape.approval), timeline, pages: pages.map(shape.page), files: files.map(shape.file),
    });
  });

  add('PATCH', '/v1/tasks/:id', async ({ services, params, body }) => {
    const { run_on: runOn, computer_id: computerId, ...rest } = await body();
    if (runOn !== undefined || computerId) await services.places.move(params.id, { run_on: runOn, computer_id: computerId });
    return ok({ task: shape.task(await services.tasks.update(params.id, rest, { by: 'owner' })) });
  }, {
    body: closed([], { title: TITLE, brief: closed([], BRIEF), priority: whole(-100, 100), due_at: orNull(time), archived: bool, run_on: oneOf('none', 'cloud', 'local'), computer_id: orNull(id) }),
  });

  add('POST', '/v1/tasks/:id/instruct', async ({ services, params, body }) => {
    const { text: words, file_ids: fileIds = [] } = await body();
    await mine(services.store, 'tasks', params.id, NO_TASK);
    for (const fileId of fileIds) await services.files.get(fileId);
    return ok({ run: shape.run(await services.tasks.instruct(params.id, words, { via: 'web', file_ids: [...new Set(fileIds)] })) });
  }, { body: closed(['text'], { text: text(20000, 1), file_ids: ids(20) }) });

  for (const [name, act] of Object.entries({ pause: (t, i) => t.pause(i), resume: (t, i) => t.resume(i), stop: (t, i) => t.stop(i, 'owner') })) {
    add('POST', `/v1/tasks/:id/${name}`, async ({ services, params }) => {
      await mine(services.store, 'tasks', params.id, NO_TASK);
      return ok({ task: shape.task(await act(services.tasks, params.id)) });
    }, { body: EMPTY });
  }

  add('POST', '/v1/tasks/:id/redirect', async ({ services, params, body }) => {
    const { brief, text: words } = await body();
    const { brief: old } = await mine(services.store, 'tasks', params.id, NO_TASK);
    const changed = Object.keys(brief).filter((name) => JSON.stringify(brief[name]) !== JSON.stringify(old[name]));
    if (!changed.length && !words?.trim()) throw new KapkaError('bad_request', 'nothing to change', { userMessage: 'Напиши какво да се промени.' });
    if (changed.length) await services.tasks.update(params.id, { brief }, { by: 'owner' });
    const names = { goal: 'цел', sources: 'източници', done_when: 'готово е, когато', constraints: 'ограничения', autonomy: 'самостоятелност', notify_when: 'кога да кажеш', stop_when: 'кога да спреш', check_every_hours: 'проверка на часове' };
    const lines = changed.map((name) => `${names[name]}: ${[brief[name]].flat().join('; ')}`);
    const run = await services.tasks.instruct(params.id, `Промяна на посоката: ${[words?.trim(), ...lines].filter(Boolean).join('\n')}`.slice(0, 20000).toWellFormed(), { via: 'web' });
    return ok({ task: shape.task(await services.store.get('tasks', params.id)), run: shape.run(run) });
  }, { body: closed(['brief'], { brief: closed([], BRIEF), text: text(8000) }) });

  // ---------- follow-ups ----------

  add('GET', '/v1/followups', async ({ services, url }) => {
    const query = readQuery(url, { status: wordsOf('followups', 'status'), task_id: 'text' });
    return ok(shapePage(await services.followups.list({ ...query, ...readPage(url) }), shape.followup));
  });

  add('POST', '/v1/followups', async ({ services, body }) => {
    const { store, followups } = services;
    const input = await body();
    const task = input.task_id ? await mine(store, 'tasks', input.task_id, NO_TASK) : null;
    const place = input.conversation_id ? (await mine(store, 'conversations', input.conversation_id, 'Няма такъв разговор.')).id : task?.conversation_id ?? (await store.findOne('agents'))?.main_conversation_id;
    if (!place) throw new KapkaError('invalid_state', 'the agent is not set up', { userMessage: 'Тед още не е настроен.' });
    return ok({ followup: shape.followup(await followups.create({ ...input, conversation_id: place, reason: 'owner', created_by: 'owner' })) }, 201);
  }, { body: closed(['note', 'due_at'], { note: text(2000, 1), due_at: time, task_id: id, conversation_id: id }) });

  add('PATCH', '/v1/followups/:id', async ({ services, params, body }) => ok({ followup: shape.followup(await services.followups.update(params.id, await body())) }), {
    body: closed([], { due_at: time, note: text(2000, 1) }),
  });
  add('DELETE', '/v1/followups/:id', async ({ services, params }) => ok({ followup: shape.followup(await services.followups.cancel(params.id)) }));
}
