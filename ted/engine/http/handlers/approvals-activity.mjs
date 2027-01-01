// The questions of Kapka to the owner, the log, and the suggestions.
import { checkEmbed } from '../../approval-text.mjs';
import { addMs, nowIso } from '../../time.mjs';
import { EMPTY, bool, closed, mine, oneOf, readPage, readQuery, text, time, whole, wordsOf } from '../input.mjs';
import { ok } from '../router.mjs';
import { shape, shapePage } from '../shapes.mjs';

const WEEK = 7 * 86400000;

/** @param {ReturnType<typeof import('../router.mjs').createRouter>} router */
export function register(router) {
  const { add } = router;

  add('GET', '/v1/approvals', async ({ services: { store }, url }) => {
    const { status, task_id: taskId } = readQuery(url, { status: wordsOf('approvals', 'status'), task_id: 'text' });
    const where = { ...(status && { status: { in: status } }), ...(taskId && { task_id: taskId }) };
    return ok(shapePage(await store.list('approvals', { where, order: [['created_at', 'desc']], ...readPage(url) }), shape.approval));
  }, { auth: 'embed' });

  add('GET', '/v1/approvals/:id', async ({ services: { store }, params }) => {
    const approval = await mine(store, 'approvals', params.id, 'Този въпрос вече го няма.');
    const [run, task] = await Promise.all([store.get('runs', approval.run_id), approval.task_id ? store.get('tasks', approval.task_id) : null]);
    return ok({ approval: shape.approval(approval), run: shape.run(run), ...(task && { task: shape.task(task) }) });
  }, { auth: 'embed' });

  add('POST', '/v1/approvals/:id/decide', async ({ services: { store, approvals }, params, body, principal }) => {
    const waiting = await mine(store, 'approvals', params.id, 'Този въпрос вече го няма.');
    const decision = await body();
    if (principal.kind === 'embed') checkEmbed(waiting, decision);
    const approval = await approvals.decide(params.id, { ...decision, via: 'web' });
    const rule = approval.created_rule_id ? await store.get('rules', approval.created_rule_id) : null;
    return ok({ approval: shape.approval(approval), ...(rule && { rule: shape.rule(rule) }) });
  }, {
    auth: 'embed',
    body: closed(['status'], {
      status: oneOf('approved', 'denied', 'handed_off', 'answered'), scope: oneOf('once', 'task', 'always'), answer: closed([], { option_index: whole(0, 100), text: text(4000) }), note: text(1000),
    }),
  });

  add('GET', '/v1/activity', async ({ services: { activity }, url }) => {
    const query = readQuery(url, { type: wordsOf('activity', 'type'), task_id: 'text', run_id: 'text', conversation_id: 'text', from: 'time', to: 'time', ok: 'bool' });
    return ok(shapePage(await activity.list({ ...query, ...readPage(url) }), shape.activity));
  });

  add('GET', '/v1/activity/summary', async ({ services: { activity }, url }) => {
    const { to = nowIso(), from = addMs(to, -WEEK) } = readQuery(url, { from: 'time', to: 'time' });
    return ok(await activity.summary(from, to));
  });

  add('POST', '/v1/activity/:id/report', async ({ services: { safety, agentControl }, params }) => {
    const { entry, stopped_run, steps } = await safety.report(params.id);
    return ok({ entry: shape.activity(entry), agent: shape.agent(await agentControl.get()), stopped_run, steps });
  }, { body: EMPTY });

  add('GET', '/v1/suggestions', async ({ services: { proactive }, url }) => {
    const query = readQuery(url, { status: wordsOf('suggestions', 'status') });
    return ok(shapePage(await proactive.list({ ...query, ...readPage(url) }), shape.suggestion));
  });

  const made = { task: shape.task, schedule: shape.schedule, rule: shape.rule, run: shape.run, memory: shape.memory, agent: shape.agent };
  for (const [action, schema] of Object.entries({ accept: closed([], { confirm: bool }), dismiss: EMPTY, snooze: closed([], { until: time }) })) {
    add('POST', `/v1/suggestions/:id/${action}`, async ({ services: { store, proactive }, params, body }) => {
      await mine(store, 'suggestions', params.id, 'Това предложение вече го няма.');
      const { suggestion, created } = await proactive.act(params.id, action, await body());
      // only what we know how to show leaves the server
      const shown = created && Object.fromEntries(Object.entries(created).flatMap(([key, row]) => (made[key] && row ? [[key, made[key](row)]] : [])));
      return ok({ suggestion: shape.suggestion(suggestion), ...(shown && { created: shown }) });
    }, { body: schema });
  }
}
