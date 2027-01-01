// The addresses that work without a sign-in, each with its own key: a share link, a private form for one sign-in, a pairing code, the way back from an app.
// The webhooks of the providers are in hooks.mjs.
import { KapkaError } from '../../errors.mjs';
import { sha256Hex } from '../../secrets.mjs';
import { formTokenUser } from '../../signin.mjs';
import { cleanCode } from '../../channels/base.mjs';
import { addMs, nowIso } from '../../time.mjs';
import { bool, closed, line, orNull, text, whole } from '../input.mjs';
import { ok } from '../router.mjs';
import { CAPS, OS } from './computers.mjs';

const MINUTE = 60000;
const TOKEN = /^[A-Za-z0-9_-]{20,300}$/;
/** For one page, whoever writes them: the count stands in the store, so a restart or a second server does not clear it. */
const COMMENTS_PER_HOUR = 60;
const PAGE_BODY = 4 * 1024 * 1024;

const deadLink = () => new KapkaError('not_found', 'no such share link', { userMessage: 'Тази връзка не важи. Може да е изтекла или да е спряна.' });
const deadForm = () => new KapkaError('unauthorized', 'no such private form', { userMessage: 'Този формуляр вече не важи. Отвори нов от Тед.' });

/** Only what a guest may see of the page and of the comments. */
const guestPage = ({ id, title, content_md, version, updated_at }) => ({ id, title, content_md, version, updated_at });
const guestComment = ({ id, parent_id, anchor, author, author_name, text: words, resolved_at, created_at }) => ({ id, parent_id, anchor, author, author_name, text: words, resolved_at, created_at });

/** The page behind a link, with the services of its owner. The owner is known only from the row that the token opens. */
async function openShare({ store, servicesFor, params }, needs) {
  if (!TOKEN.test(params.token)) throw deadLink();
  const found = await store.system.findShare(await sha256Hex(params.token));
  if (!found) throw deadLink();
  const services = await servicesFor(found.user_id);
  const open = await services.pages.resolveShare(params.token);
  if (!open) throw deadLink();
  if (needs && !needs.includes(open.share.access)) {
    throw new KapkaError('forbidden', `the link allows only ${open.share.access}`, { userMessage: needs.length > 1 ? 'С тази връзка страницата само се чете.' : 'С тази връзка страницата не може да се променя.' });
  }
  return { services, ...open };
}

/** The services behind a private form. The token names a user, but only a request that is really open counts: a made-up name must not create anything. */
async function openForm({ store, servicesFor, params }) {
  const userId = TOKEN.test(params.token) ? formTokenUser(params.token) : null;
  if (!userId) throw deadForm();
  const row = await store.forUser(userId).findOne('signin_requests', { where: { form_token_hash: await sha256Hex(params.token) } });
  if (!row) throw deadForm();
  return servicesFor(userId);
}

const noIndex = (res) => {
  res.headers.set('X-Robots-Tag', 'noindex');
  return res;
};

/** @param {ReturnType<typeof import('../router.mjs').createRouter>} router */
export function registerPublicRoutes(router) {
  const { add } = router;
  const shareLimit = { name: 'share', max: 120, per_ms: MINUTE };

  add('GET', '/v1/shared/:token', async (ctx) => {
    const { services, page, share } = await openShare(ctx);
    return noIndex(ok({ page: guestPage(page), access: share.access, comments: (await services.pages.comments(page.id, { guest: true })).map(guestComment) }));
  }, { auth: 'none', limit: shareLimit });

  add('POST', '/v1/shared/:token/comments', async (ctx) => {
    const { services, page } = await openShare(ctx, ['comment', 'edit']);
    const { text: words, author_name, anchor } = await ctx.body();
    const lately = await services.store.count('page_comments', { where: { page_id: page.id, author: 'guest', created_at: { gte: addMs(nowIso(), -60 * MINUTE) } } });
    if (lately >= COMMENTS_PER_HOUR) throw new KapkaError('rate_limited', 'too many guest comments in this hour', { userMessage: 'Твърде много коментари за кратко време. Опитай пак по-късно.', details: { retry_after: 600 } });
    return noIndex(ok({ comment: guestComment(await services.pages.comment(page.id, { text: words, author_name, anchor, author: 'guest' })) }, 201));
    // `to_agent` is known only to be ignored: a guest cannot give work to Kapka
  }, { auth: 'none', limit: { name: 'guest_comment', max: 10, per_ms: MINUTE }, body: closed(['text'], { text: text(5000, 1), author_name: text(80), anchor: orNull({ type: 'object' }), to_agent: { type: 'boolean' } }), max_bytes: 64 * 1024 });

  add('PATCH', '/v1/shared/:token', async (ctx) => {
    const { services, page } = await openShare(ctx, ['edit']);
    const { content_md, base_version } = await ctx.body();
    return noIndex(ok({ page: guestPage(await services.pages.update(page.id, { content_md, base_version, by: 'guest' })) }));
  }, { auth: 'none', limit: { name: 'guest_edit', max: 60, per_ms: MINUTE }, body: closed(['content_md', 'base_version'], { content_md: text(1000000), base_version: whole(1, 2147483647) }), max_bytes: PAGE_BODY });

  // ---------- the way back from the sign-in of an app ----------

  add('GET', '/v1/connections/callback', async ({ url, store, servicesFor, env }) => {
    const query = (name, max) => {
      const value = url.searchParams.get(name);
      return value && value.length <= max && !value.includes('\0') ? value : undefined;
    };
    const back = (part) => new Response(null, { status: 302, headers: { Location: `${String(env.KAPKA_PUBLIC_URL || url.origin).replace(/\/+$/, '')}/#/apps?${part}` } });
    const state = query('state', 500);
    const found = state ? await store.system.findConnectionByState(await sha256Hex(state)) : null;
    if (!found) return back('error=invalid_state');
    try {
      const services = await servicesFor(found.user_id);
      await services.connections.finishAuth(found.row.id, { code: query('code', 4000), error: query('error', 200), iss: query('iss', 500) });
      return back(`connected=${encodeURIComponent(found.row.id)}`);
    } catch (e) {
      // the address gets only one of our own words, never what the provider wrote
      return back(`error=${encodeURIComponent(KapkaError.from(e).code)}`);
    }
  }, { auth: 'none', limit: { name: 'callback', max: 30, per_ms: MINUTE } });

  // ---------- the private form ----------

  add('GET', '/v1/private-signin/:token', async (ctx) => {
    const { origin, url, needs_code, expires_at, can_save } = await (await openForm(ctx)).signin.form(ctx.params.token);
    return noIndex(ok({ origin, url, needs_code, expires_at, can_save }));
  }, { auth: 'none', limit: { name: 'private_form', max: 60, per_ms: MINUTE } });

  add('POST', '/v1/private-signin/:token', async (ctx) => {
    const services = await openForm(ctx);
    const { result, saved } = await services.signin.fill(null, { token: ctx.params.token }, await ctx.body());
    return noIndex(ok({ result, ...(saved && { saved }) }));
  }, {
    auth: 'none', own_page: true, limit: { name: 'private_form_send', max: 10, per_ms: MINUTE }, max_bytes: 16384,
    body: closed([], { username: text(1000), password: text(1000), code: text(100), save: bool }),
  });

  // ---------- a computer that shows its code ----------

  add('POST', '/v1/computers/local/pair', async ({ store, servicesFor, body }) => {
    const { pairing_code: code, name, os, capabilities } = await body();
    const found = await store.system.findPairing(await sha256Hex(cleanCode(code)));
    // the same answer for a wrong, a used and an old code
    if (!found) throw new KapkaError('unauthorized', 'wrong, used or expired pairing code', { userMessage: 'Кодът е грешен, използван или изтекъл. Вземи нов от „Компютър“.' });
    const { token, computer, config } = await (await servicesFor(found.user_id)).computers.pair(code, { name, os, capabilities });
    return ok({ token, computer_id: computer.id, config, capabilities: computer.capabilities }, 201);
  }, {
    auth: 'none', limit: { name: 'pairing', max: 5, per_ms: MINUTE }, max_bytes: 8192,
    body: closed(['pairing_code', 'name', 'os', 'capabilities'], { pairing_code: line(40), name: line(100), os: OS, capabilities: CAPS }),
  });
}
