// The apps that Kapka may use for the owner.
import { PROVIDERS } from '../../connectors/base.mjs';
import { EMPTY, bool, closed, mine, oneOf, text, wordsOf } from '../input.mjs';
import { ok } from '../router.mjs';
import { shape } from '../shapes.mjs';

const ACCESS = oneOf('read', 'read_write');
const NOT_THERE = 'Няма такова свързано приложение.';

/** @param {ReturnType<typeof import('../router.mjs').createRouter>} router */
export function register(router) {
  const { add } = router;
  const known = ({ services: { store }, params }) => mine(store, 'connections', params.id, NOT_THERE);

  add('GET', '/v1/connections', async ({ services: { connections }, adapters }) => ok({
    items: (await connections.list()).map(shape.connection),
    available: Object.entries(PROVIDERS).filter(([provider]) => adapters.connectors[provider]).map(([provider, { title_bg, kind, read_only }]) => ({ provider, title_bg, kind, read_only: read_only === true, status: adapters.connectors[provider].status() })),
  }));

  add('POST', '/v1/connections', async ({ services: { connections }, body }) => {
    const { connection, auth_url } = await connections.create(await body());
    return ok({ connection: shape.connection(connection), ...(auth_url && { auth_url }) }, 201);
  }, {
    body: closed(['provider'], { provider: oneOf(...wordsOf('connections', 'provider')), label: text(100), url: text(2000), access: ACCESS, bearer: text(8000) }),
    limit: { name: 'connect', max: 20, per_ms: 60000 },
  });

  add('POST', '/v1/connections/:id/reconnect', async (ctx) => {
    await known(ctx);
    return ok({ auth_url: (await ctx.services.connections.reconnect(ctx.params.id)).auth_url });
  }, { body: EMPTY });

  add('PATCH', '/v1/connections/:id', async (ctx) => {
    await known(ctx);
    return ok({ connection: shape.connection(await ctx.services.connections.update(ctx.params.id, await ctx.body())) });
  }, { body: closed([], { enabled: bool, access: ACCESS, tool_permissions: { type: 'object', additionalProperties: oneOf('allow', 'ask', 'deny') }, label: text(100) }) });

  add('DELETE', '/v1/connections/:id', async (ctx) => {
    await known(ctx);
    await ctx.services.connections.remove(ctx.params.id);
    return ok({ ok: true });
  });

  // reading changes nothing; the owner takes on new and changed tools with a button of its own
  add('GET', '/v1/connections/:id/tools', async (ctx) => {
    await known(ctx);
    return ok({ items: await ctx.services.connections.tools(ctx.params.id) });
  });
  add('POST', '/v1/connections/:id/tools/accept', async (ctx) => {
    await known(ctx);
    return ok({ items: await ctx.services.connections.tools(ctx.params.id, { by: 'owner', hashes: (await ctx.body()).hashes }) });
    // the app may show another list a second later: only the versions the owner has read are taken on
  }, { body: closed(['hashes'], { hashes: { type: 'array', maxItems: 1000, items: text(100, 1) } }) });

  add('POST', '/v1/connections/:id/test', async (ctx) => {
    await known(ctx);
    const { ok: works, detail_bg } = await ctx.services.connections.test(ctx.params.id);
    return ok({ ok: works, detail_bg });
  }, { body: EMPTY });

  add('POST', '/v1/connections/:id/sim', async (ctx) => {
    await known(ctx);
    await ctx.services.connections.addSim(ctx.params.id, await ctx.body());
    return ok({ ok: true });
  }, { body: closed(['op', 'item'], { op: oneOf('add_mail', 'add_event', 'add_file', 'add_contact', 'add_device'), item: { type: 'object' } }) });
}
