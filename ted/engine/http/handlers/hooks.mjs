// What the providers send us: the signature is checked, the message is stored, a job is queued, and the answer goes out at once. All thinking happens in the job.
import { KapkaError } from '../../errors.mjs';
import { sha256Hex } from '../../secrets.mjs';
import { ok } from '../router.mjs';

/** @typedef {import('../../types.mjs').Channel} Channel */
/** @typedef {import('../router.mjs').Ctx} Ctx */
/** @typedef {{user_id:string, channel:Channel, services:import('../../services.mjs').Services}} Place */

const LOCAL_OWNER = 'usr_local';
const XML = '<?xml version="1.0" encoding="UTF-8"?><Response/>';

/** Kapka has one owner. The provider's own id may be unknown to us: a first pairing, or another person in a watched channel. */
const soleOwner = ({ auth, env }) => (auth.mode === 'local' ? LOCAL_OWNER : env.KAPKA_OWNER_ID?.trim() || null);

const secretOf = async ({ services, channel }) => (channel.secret_enc ? JSON.parse(await services.cipher.decrypt(channel.secret_enc, channel.id)) : null);

/** @returns {Promise<Place|null>} */
async function placeOf({ servicesFor }, found) {
  if (!found) return null;
  const services = await servicesFor(found.user_id);
  const channel = found.row ?? await services.store.findOne('channels', { where: { kind: found.kind } });
  return channel ? { user_id: found.user_id, channel, services } : null;
}

async function byChannelId(ctx, kind) {
  const found = await ctx.store.system.findChannel(ctx.params.channel_id);
  return found?.row.kind === kind ? placeOf(ctx, found) : null;
}

/** Whose channel is this, when the address of the webhook does not say it. */
async function bySender(ctx, kind, from, tenant) {
  const known = from ? await ctx.store.system.findOwnerIdentity(kind, from, tenant ?? '') : null;
  const userId = known?.user_id ?? soleOwner(ctx);
  const place = userId ? await placeOf(ctx, { user_id: userId, kind }) : null;
  // the app may be installed in more workspaces than the one that was connected
  const team = place?.channel.external?.team_id;
  return place && team && tenant && team !== tenant ? null : place;
}

async function byInbox(ctx, message) {
  const inbox = message.to_ids[0]; // the adapter puts our own address first
  return inbox ? placeOf(ctx, await ctx.store.system.findChannelByAddress('email', inbox)) : null;
}

/** The address the provider knows, not the one behind a proxy: for SMS it is a part of the signature. */
function publicUrl({ url, env }) {
  const root = (env.KAPKA_PUBLIC_API_URL?.trim() || env.KAPKA_PUBLIC_URL?.trim() || url.origin).replace(/\/+$/, '');
  return new URL(`${root}${url.pathname}${url.search}`);
}

const REFUSED = {
  simulation: () => new KapkaError('needs_key', 'this channel has no keys and is only simulated'),
  bad_payload: () => new KapkaError('bad_request', 'the body cannot be read'),
  no_channel: () => new KapkaError('not_found', 'no such channel'),
};

/**
 * Checks and stores one call. A message for which there is no channel is dropped with 200: the provider would only bring it again.
 * @param {Ctx} ctx @param {import('../../types.mjs').ChannelKind} kind
 * @param {{place?:Place|null, find:(ctx:Ctx, item:any) => Promise<Place|null>}} how
 */
async function accept(ctx, kind, { place = null, find }) {
  const adapter = ctx.adapters.channels[kind];
  if (adapter.simulated) throw REFUSED.simulation();
  const parsed = await adapter.parseWebhook({ headers: ctx.req.headers, body: await ctx.rawBody(), url: publicUrl(ctx) }, place?.channel ?? null, place ? await secretOf(place) : null, kind === 'phone' && place ? place.services.channels.pinGuard(place.channel) : null);
  if (!parsed.ok) throw (REFUSED[parsed.reject_reason] ?? (() => new KapkaError('unauthorized', `refused: ${parsed.reject_reason ?? 'bad_signature'}`)))();

  let received = 0;
  const each = async (items, work) => {
    for (const item of items ?? []) {
      const to = place ?? await find(ctx, item);
      if (!to) continue;
      await work(to, item);
      received += 1;
    }
  };
  await each(parsed.pairing ? [parsed.pairing] : [], ({ services, channel }, pairing) => services.channels.pair(pairing, channel));
  await each(parsed.messages, ({ services, channel }, message) => services.channels.receive(message, channel));
  await each(parsed.actions, ({ services, channel }, action) => services.channels.receiveAction(action, channel));
  return { received, challenge: parsed.challenge };
}

/** @param {ReturnType<typeof import('../router.mjs').createRouter>} router */
export function registerHookRoutes(router) {
  const { add } = router;
  const opts = { auth: 'webhook' };

  add('POST', '/v1/hooks/email', async (ctx) => ok({ received: (await accept(ctx, 'email', { find: byInbox })).received }), opts);

  for (const kind of ['telegram', 'viber', 'phone']) {
    add('POST', `/v1/hooks/${kind}/:channel_id`, async (ctx) => {
      if (ctx.adapters.channels[kind].simulated) throw REFUSED.simulation();
      const place = await byChannelId(ctx, kind);
      if (!place) throw REFUSED.no_channel();
      return ok({ received: (await accept(ctx, kind, { place, find: async () => null })).received });
    }, opts);
  }

  const find = (kind) => (ctx, { from_id, tenant }) => bySender(ctx, kind, from_id, tenant);

  add('POST', '/v1/hooks/sms', async (ctx) => {
    await accept(ctx, 'sms', { find: find('sms') });
    return new Response(XML, { headers: { 'Content-Type': 'text/xml; charset=utf-8' } }); // empty: the answer comes later as a message of its own
  }, opts);

  for (const kind of ['slack', 'teams']) {
    add('POST', `/v1/hooks/${kind}`, async (ctx) => {
      const { received, challenge } = await accept(ctx, kind, { find: find(kind) });
      return ok(challenge === undefined ? { received } : { challenge });
    }, opts);
  }

  // the end of "Add to Slack": the browser of the owner comes back here
  add('GET', '/v1/hooks/slack/callback', async ({ url, store, servicesFor, env }) => {
    const query = (name, max) => {
      const value = url.searchParams.get(name);
      return value && value.length <= max && !value.includes('\0') ? value : undefined;
    };
    const back = (part) => new Response(null, { status: 302, headers: { Location: `${(env.KAPKA_PUBLIC_URL?.trim() || url.origin).replace(/\/+$/, '')}/#/channels/slack?${part}` } });
    const state = query('state', 500);
    const hash = state ? await sha256Hex(state) : null;
    const found = hash ? await store.system.findChannelByState(hash) : null;
    if (!found) return back('error=invalid_state');
    try {
      const services = await servicesFor(found.user_id);
      await services.channels.completeInstall(found.row.id, hash, { code: query('code', 4000), error: query('error', 200) });
      return back('connected=slack');
    } catch (e) {
      return back(`error=${encodeURIComponent(KapkaError.from(e).code)}`); // only our own word, never the provider's
    }
  }, { auth: 'none', limit: { name: 'callback', max: 30, per_ms: 60000 } });
}
