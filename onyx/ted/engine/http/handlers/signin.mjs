// The owner signs in to a site himself; Kapka never sees the password.
import { closed, bool, EMPTY, mine, oneOf, readPage, readQuery, text, wordsOf } from '../input.mjs';
import { ok } from '../router.mjs';
import { shape, shapePage } from '../shapes.mjs';

const GONE = 'Тази молба за вход вече я няма.';

/** @param {ReturnType<typeof import('../router.mjs').createRouter>} router */
export function register(router) {
  const { add } = router;
  const known = ({ services: { store }, params }) => mine(store, 'signin_requests', params.id, GONE);

  add('GET', '/v1/signin-requests', async ({ services: { store }, url }) => {
    const { status } = readQuery(url, { status: wordsOf('signin_requests', 'status') });
    return ok(shapePage(await store.list('signin_requests', { where: { ...(status && { status: { in: status } }) }, order: [['created_at', 'desc']], ...readPage(url) }), shape.signin));
  });

  add('POST', '/v1/signin-requests/:id/start', async (ctx) => {
    await known(ctx);
    const { request, computer, viewer, form_url, items } = await ctx.services.signin.start(ctx.params.id, (await ctx.body()).method);
    return ok({
      request: shape.signin(request), computer: shape.computer(computer), viewer: { url: viewer.url }, ...(form_url && { form_url }),
      ...(items && { items: items.map(({ vault_ref, title, username_hint }) => ({ vault_ref, title, username_hint })) }),
    });
  }, { body: closed(['method'], { method: oneOf('owner_typed', 'password_manager', 'takeover') }) });

  // it may open the page in the computer, so it is not a GET
  add('POST', '/v1/signin-requests/:id/preview', async (ctx) => {
    await known(ctx);
    const { url, title, on_site, png_base64 } = await ctx.services.signin.preview(ctx.params.id);
    return ok({ url, title, on_site, png_base64 });
  }, { body: EMPTY, limit: { name: 'signin_preview', max: 20, per_ms: 60000 } });

  // a password never comes this way: only the choice of a saved item, or the code from the phone
  add('POST', '/v1/signin-requests/:id/fill', async (ctx) => {
    await known(ctx);
    const { result } = await ctx.services.signin.fill(ctx.params.id, {}, await ctx.body());
    return ok({ result });
  }, { body: { oneOf: [closed(['vault_ref'], { vault_ref: text(500, 1) }), closed(['code'], { code: text(100, 1) })] } });

  add('POST', '/v1/signin-requests/:id/done', async (ctx) => {
    await known(ctx);
    const { request, site_login: login } = await ctx.services.signin.done(ctx.params.id, await ctx.body());
    return ok({ request: shape.signin(request), ...(login && { site_login: shape.siteLogin(login) }) });
  }, { body: closed([], { save_reference: bool, label: text(200), username_hint: text(200) }) });

  add('POST', '/v1/signin-requests/:id/skip', async (ctx) => {
    await known(ctx);
    return ok({ request: shape.signin(await ctx.services.signin.skip(ctx.params.id)) });
  }, { body: EMPTY });

  add('GET', '/v1/site-logins', async ({ services: { signin } }) => ok({ items: (await signin.listLogins()).map(shape.siteLogin), next_cursor: null }));

  add('DELETE', '/v1/site-logins/:id', async ({ services: { signin, store }, params }) => {
    await mine(store, 'site_logins', params.id, 'Този вход вече го няма.');
    await signin.removeLogin(params.id);
    return ok({ ok: true });
  });
}
