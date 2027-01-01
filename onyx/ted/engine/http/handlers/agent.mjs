// The one Kapka of this owner: setup, changes, pause, stop, reset.
import { EMPTY, bool, closed, readQuery } from '../input.mjs';
import { ok } from '../router.mjs';
import { shape } from '../shapes.mjs';
import { KapkaError } from '../../errors.mjs';

const YES = { const: true };

/** @param {ReturnType<typeof import('../router.mjs').createRouter>} router */
export function register(router) {
  const { add } = router;
  const agentOf = (answer) => ({ ...answer, agent: shape.agent(answer.agent) });

  add('GET', '/v1/agent', async ({ services }) => {
    const agent = await services.agentControl.get();
    if (!agent) throw new KapkaError('not_found', 'there is no agent yet', { userMessage: 'Тед още не е настроен.' });
    return ok({ agent: shape.agent(agent) });
  }, { auth: 'embed' });

  // the service has the closed list of fields for these two
  add('POST', '/v1/agent/setup', async ({ services, body }) => {
    const { agent, conversation } = await services.agentControl.setup((await body()) ?? {});
    return ok({ agent: shape.agent(agent), conversation: shape.conversation(conversation) });
  }, { body: { type: 'object' } });
  add('PATCH', '/v1/agent', async ({ services, body }) => ok(agentOf(await services.agentControl.patch(await body()))), { body: { type: 'object' } });

  add('GET', '/v1/agent/handle-check', async ({ services, url }) => ok(await services.agentControl.handleCheck(readQuery(url, { handle: 'text' }).handle ?? '')));

  add('POST', '/v1/agent/pause', async ({ services }) => ok({ agent: shape.agent(await services.agentControl.pause('owner')) }), { body: EMPTY });
  add('POST', '/v1/agent/resume', async ({ services }) => ok(agentOf(await services.agentControl.resume())), { body: EMPTY });
  add('POST', '/v1/agent/instructions/restore', async ({ services }) => ok(agentOf(await services.agentControl.restoreInstructions())), { body: EMPTY });

  add('POST', '/v1/agent/stop', async ({ services, body }) => {
    const { end_schedules = false } = await body();
    return ok(agentOf(await services.agentControl.stop({ end_schedules })));
  }, { body: closed(['confirm'], { confirm: YES, end_schedules: bool }) });

  add('POST', '/v1/agent/reset', async ({ services, body }) => {
    const { confirm: _yes, ...keep } = await body();
    return ok({ ok: true, ...await services.agentControl.reset(keep) });
  }, { body: closed(['confirm'], { confirm: YES, keep_memories: bool, keep_activity: bool, keep_main: bool, keep_chats: bool }) });

  add('DELETE', '/v1/agent', async ({ services, principal, streams, body }) => {
    const { confirm: _word, ...keep } = await body();
    const { deleted, not_done } = await services.agentControl.remove({ ...keep, session_id: principal.token_id });
    // the sign-ins of all other devices are gone with the rest
    streams.closeUser(principal.user_id);
    return ok({ ok: true, deleted, not_done });
  }, { body: closed(['confirm'], { confirm: { const: 'ИЗТРИЙ' }, keep_main: bool, keep_chats: bool, keep_files: bool, keep_pages: bool }) });
}
