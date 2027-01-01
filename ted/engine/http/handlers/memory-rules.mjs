// What Kapka remembers, and the rules of the owner.
import { KapkaError } from '../../errors.mjs';
import { readImport } from '../../memory.mjs';
import { BUILTIN_RULES } from '../../rules/builtin-rules.mjs';
import { within } from '../../rules/engine.mjs';
import { newId } from '../../ids.mjs';
import { COLUMNS } from '../../store/store.mjs';
import { nowIso } from '../../time.mjs';
import { EMPTY, bool, closed, id, line, mine, oneOf, orNull, readPage, readQuery, text, time, whole, wordsOf } from '../input.mjs';
import { checkBody, ok } from '../router.mjs';
import { shape, shapePage } from '../shapes.mjs';

const KINDS = wordsOf('memories', 'kind');
const TAGS = { type: 'array', maxItems: 20, items: text(60, 1) };
const NO_MEMORY = 'Тази бележка вече я няма.';
const NO_RULE = 'Това правило вече го няма.';
const RESOLVE_MS = 15000;

const RULE = {
  title: line(200), effect: oneOf(...wordsOf('rules', 'effect')), match: { type: 'object' }, priority: whole(-1000, 1000), note: orNull(text(1000)), expires_at: orNull(time),
};

/** What a rule would say about a call, without doing it. */
async function tryRules(services, { tool: name, input, connection_id: connectionId }) {
  const { store, tools, rules } = services;
  const tool = tools.get(name);
  if (!tool) throw new KapkaError('bad_request', 'no such tool', { userMessage: 'Няма такова действие.' });
  if (connectionId) await mine(store, 'connections', connectionId, 'Няма такова свързано приложение.');
  const given = { ...input, ...(connectionId && input.connection_id === undefined && tool.input_schema.properties?.connection_id && { connection_id: connectionId }) };
  checkBody(tool.input_schema, given);
  const [agent, settings, profile] = await Promise.all([store.findOne('agents'), store.get('settings', store.userId), store.get('profiles', store.userId)]);
  if (!agent) throw new KapkaError('not_found', 'there is no agent yet', { userMessage: 'Тед още не е настроен.' });
  // a chat of the owner in which nothing from outside has been read; it is never written
  const columns = Object.entries(COLUMNS.runs).map(([key, c]) => [key, typeof c.default === 'function' ? null : structuredClone(c.default ?? null)]);
  const run = { ...Object.fromEntries(columns), id: newId('run'), user_id: store.userId, kind: 'chat', status: 'running', conversation_id: agent.main_conversation_id, trigger: { type: 'owner_message', ref: null }, created_at: nowIso() };
  const resolved = await within(RESOLVE_MS, (signal) => tool.resolve(given, {
    store, services, run, task: null, agent, settings, profile, tool_use_id: 'rules_test', idempotency_key: `rules_test:${run.id}`, signal, approval_id: null, emit: async () => {},
  }));
  const { decision, reason, rule_id, floor } = await rules.decide({ tool, input: given, resolved, run, task: null, agent, settings });
  return { decision, reason, rule_id, floor };
}

/** @param {ReturnType<typeof import('../router.mjs').createRouter>} router */
export function register(router) {
  const { add } = router;

  add('GET', '/v1/memories', async ({ services: { memory }, url }) => {
    const { kind, pinned, q } = readQuery(url, { kind: KINDS, pinned: 'bool', q: 'text' });
    const page = readPage(url);
    if (q) {
      const found = await memory.search(q, { limit: Math.min(page.limit, 50), ...(kind && { kinds: kind }) });
      return ok({ items: found.filter((m) => pinned === undefined || m.pinned === pinned).map(shape.memory), next_cursor: null });
    }
    if (kind?.length > 1) throw new KapkaError('bad_request', 'one kind at a time');
    return ok(shapePage(await memory.list({ ...(kind && { kind: kind[0] }), ...(pinned !== undefined && { pinned }), ...page }), shape.memory));
  });

  add('POST', '/v1/memories', async ({ services: { memory }, body }) => (
    ok({ memory: shape.memory(await memory.save({ ...await body(), source: { type: 'owner', ref: null }, created_by: 'owner' })) }, 201)
  ), { body: closed(['kind', 'text'], { kind: oneOf(...KINDS), text: text(2000, 1), tags: TAGS, importance: whole(1, 5), pinned: bool }) });

  // From another assistant: first only read and shown, then the ones the owner chose are kept as notes from outside.
  add('POST', '/v1/memories/import/read', async ({ body }) => ok(readImport((await body()).text)), { body: closed(['text'], { text: text(200000, 1) }) });

  add('POST', '/v1/memories/import', async ({ services: { memory }, body }) => {
    const { items } = await body();
    const saved = new Set();
    for (const item of items) {
      const row = await memory.save({ kind: item.kind, text: item.text, ...(item.about && { tags: [item.about] }), source: { type: 'import', ref: null }, created_by: 'agent', taint: { untrusted: true, private: true } });
      saved.add(row.id);
    }
    return ok({ saved: saved.size }, 201);
  }, { body: closed(['items'], { items: { type: 'array', minItems: 1, maxItems: 300, items: closed(['kind', 'text'], { kind: oneOf('fact', 'note'), text: text(2000, 1), about: text(60, 1) }) } }) });

  add('POST', '/v1/memories/digest', async ({ services: { memory } }) => ok({ summary_bg: await memory.digest() }), { body: EMPTY });

  add('PATCH', '/v1/memories/:id', async ({ services: { memory, store }, params, body }) => {
    await mine(store, 'memories', params.id, NO_MEMORY);
    return ok({ memory: shape.memory(await memory.update(params.id, await body())) });
  }, { body: closed([], { text: text(2000, 1), tags: TAGS, pinned: bool, importance: whole(1, 5) }) });

  add('DELETE', '/v1/memories/:id', async ({ services: { memory }, params }) => {
    await memory.forget(params.id);
    return ok({ ok: true });
  });

  // ---------- rules ----------

  add('GET', '/v1/rules', async ({ services: { rules } }) => ok({ items: (await rules.list()).map(shape.rule), builtin: BUILTIN_RULES }));

  add('POST', '/v1/rules', async ({ services: { rules }, body }) => ok({ rule: shape.rule(await rules.create({ ...await body(), source: 'owner' })) }, 201), {
    body: closed(['title', 'effect', 'match'], { ...RULE, enabled: bool }),
  });

  add('POST', '/v1/rules/test', async ({ services, body }) => ok(await tryRules(services, await body())), {
    body: closed(['tool', 'input'], { tool: text(100, 1), input: { type: 'object' }, connection_id: id }),
  });

  add('PATCH', '/v1/rules/:id', async ({ services: { rules, store }, params, body }) => {
    await mine(store, 'rules', params.id, NO_RULE);
    return ok({ rule: shape.rule(await rules.update(params.id, await body())) });
  }, { body: closed([], { ...RULE, enabled: bool }) });

  add('DELETE', '/v1/rules/:id', async ({ services: { rules, store }, params }) => {
    await mine(store, 'rules', params.id, NO_RULE);
    await rules.remove(params.id);
    return ok({ ok: true });
  });

  add('GET', '/v1/site-permissions', async ({ services: { rules } }) => ok({ items: (await rules.sites()).map(shape.site) }));

  add('POST', '/v1/site-permissions', async ({ services: { rules }, body }) => {
    const { origin, effect } = await body();
    return ok({ site_permission: shape.site(await rules.setSite(origin, effect, 'owner')) });
  }, { body: closed(['origin', 'effect'], { origin: line(500), effect: oneOf('allow', 'ask', 'block') }) });

  add('DELETE', '/v1/site-permissions/:id', async ({ services: { rules, store }, params }) => {
    await mine(store, 'site_permissions', params.id, 'Този сайт вече го няма в списъка.');
    await rules.removeSite(params.id);
    return ok({ ok: true });
  });
}
