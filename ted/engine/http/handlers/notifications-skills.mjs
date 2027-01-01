// What the owner should notice, and the skills of Kapka.
import { KapkaError } from '../../errors.mjs';
import { bool, closed, id, line, oneOf, readPage, readQuery, text, wordsOf } from '../input.mjs';
import { ok } from '../router.mjs';
import { shape, shapePage } from '../shapes.mjs';

const TEXTS = { title: text(120, 1), description: text(500, 1), when_to_use: text(500), body_md: text(20000, 1) };

/** @param {ReturnType<typeof import('../router.mjs').createRouter>} router */
export function register(router) {
  const { add } = router;

  add('GET', '/v1/notifications', async ({ services: { notifications }, url }) => {
    const { unread, kind } = readQuery(url, { unread: 'bool', kind: wordsOf('notifications', 'kind') });
    if (kind?.length > 1) throw new KapkaError('bad_request', 'one kind at a time');
    const page = await notifications.list({ ...(unread !== undefined && { unread }), ...(kind && { kind: kind[0] }), ...readPage(url) });
    return ok({ ...shapePage(page, shape.notification), unread: await notifications.unreadCount() });
  }, { auth: 'embed' });

  add('POST', '/v1/notifications/read', async ({ services: { notifications }, body }) => ok({ count: await notifications.markRead((await body()).ids) }), {
    auth: 'embed', body: closed(['ids'], { ids: { oneOf: [{ const: 'all' }, { type: 'array', maxItems: 500, items: id }] } }),
  });

  // a button or a reply on the notification itself: the service worker calls it with the one-time key from the push
  add('POST', '/v1/notifications/act', async ({ services: { notifications }, principal, body }) => {
    const [, notification_id, subscription_id] = principal.scopes;
    return ok(await notifications.act({ token_id: principal.token_id, notification_id, subscription_id }, await body()));
  }, {
    auth: 'notice', max_bytes: 32 * 1024, limit: { name: 'notice', max: 60, per_ms: 60000 },
    body: closed(['action'], { action: oneOf('approve', 'deny', 'reply', 'option:0', 'option:1', 'stop', 'snooze'), text: text(4000) }),
  });

  // ---------- alarms ----------

  add('GET', '/v1/alarms', async ({ services: { notifications } }) => ok({ items: await notifications.alarmList() }));
  add('POST', '/v1/alarms', async ({ services: { notifications }, body }) => ok({ alarm: await notifications.alarmSet(await body()) }, 201), {
    body: closed(['title', 'at'], { title: text(80, 1), at: line(40) }),
  });
  add('DELETE', '/v1/alarms/:id', async ({ services: { notifications }, params }) => ok({ alarm: await notifications.alarmCancel(params.id) }));

  // ---------- skills ----------

  add('GET', '/v1/skills', async ({ services: { skills } }) => (
    ok({ items: (await skills.list()).map(({ name, title, description, when_to_use, enabled, builtin, module }) => ({ name, title, description, when_to_use, enabled, builtin, module: module ?? null })) })
  ));
  add('GET', '/v1/skills/:name', async ({ services: { skills }, params }) => ok({ skill: await skills.get(params.name) }));
  add('POST', '/v1/skills', async ({ services: { skills }, body }) => ok({ skill: await skills.create(await body()) }, 201), {
    body: closed(['name', 'title', 'description', 'when_to_use', 'body_md'], { name: line(40), ...TEXTS }),
  });
  add('PATCH', '/v1/skills/:name', async ({ services: { skills }, params, body }) => ok({ skill: await skills.update(params.name, await body()) }), { body: closed([], { enabled: bool, ...TEXTS }) });
  add('DELETE', '/v1/skills/:name', async ({ services: { skills }, params }) => {
    await skills.remove(params.name);
    return ok({ ok: true });
  });
}
