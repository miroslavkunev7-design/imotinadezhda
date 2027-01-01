// The ways to reach the owner outside the app, the people who may write to Kapka, and push.
import { CHANNEL_NAMES, cleanId, publicChannel } from '../../channels/base.mjs';
import { KapkaError } from '../../errors.mjs';
import { EVENTS } from '../../events.mjs';
import { listAll } from '../../rules/engine.mjs';
import { bool, closed, line, mine, oneOf, orNull, readPage, readQuery, text } from '../input.mjs';
import { ok } from '../router.mjs';
import { shape, shapePage } from '../shapes.mjs';

const KINDS = Object.keys(CHANNEL_NAMES);
const NOT_SET = 'Този канал още не е свързан.';

function kindOf({ params: { kind } }) {
  if (!KINDS.includes(kind)) throw new KapkaError('not_found', 'no such kind of channel', { userMessage: 'Няма такъв канал.' });
  return kind;
}

async function channelOf({ store }, kind) {
  const channel = await store.findOne('channels', { where: { kind } });
  if (!channel) throw new KapkaError('not_found', 'the channel is not set up', { userMessage: NOT_SET });
  return channel;
}

/** @param {ReturnType<typeof import('../router.mjs').createRouter>} router */
export function register(router) {
  const { add } = router;
  const told = async ({ emit, activity }, channel, summary) => {
    await emit(EVENTS.CHANNEL_UPDATED, { channel: publicChannel(channel) });
    await activity.append({ type: 'control', actor: 'owner', app: channel.kind, summary });
  };

  add('GET', '/v1/channels', async ({ services: { store, channels } }) => {
    const [rows, identities, mail] = await Promise.all([listAll(store, 'channels'), listAll(store, 'channel_identities'), channels.mailRules()]);
    return ok({ items: rows.map(shape.channel), identities: identities.map(shape.identity), statuses: channels.statuses(), mail });
  });

  add('GET', '/v1/channels/card', async ({ services: { channels } }) => ok(await channels.card()));

  add('POST', '/v1/channels/:kind/setup', async (ctx) => {
    const { channel, instructions_bg, pairing_code, auth_url } = await ctx.services.channels.setup(kindOf(ctx), await ctx.body());
    return ok({ channel: shape.channel(channel), instructions_bg, ...(pairing_code && { pairing_code }), ...(auth_url && { auth_url }) });
  }, { body: closed([], { handle: line(64), phone: line(40), pin: { type: 'string', pattern: '^\\d{6,8}$' } }), limit: { name: 'channel_setup', max: 20, per_ms: 60000 } });

  add('POST', '/v1/channels/:kind/verify', async (ctx) => {
    const { channel, identity } = await ctx.services.channels.verify(kindOf(ctx), (await ctx.body()).code);
    return ok({ channel: shape.channel(channel), identity: shape.identity(identity) });
  }, { body: closed(['code'], { code: line(40) }), limit: { name: 'channel_code', max: 10, per_ms: 60000 } });

  add('PATCH', '/v1/channels/:kind', async (ctx) => {
    const { services } = ctx;
    const { settings } = await ctx.body();
    const kind = kindOf(ctx);
    const only = (names, place) => {
      if (kind !== place && names.some((name) => settings?.[name] !== undefined)) throw new KapkaError('bad_request', `${names.join(', ')}: only for ${place}`);
    };
    only(['ai_line', 'copy_owner', 'sender_name'], 'email');
    only(['muted'], 'sms');
    if (settings?.ai_line === false && (await services.channels.mailRules()).ai_line_required) {
      throw new KapkaError('invalid_state', 'the line cannot be switched off in the EU', { userMessage: 'Часовата ти зона е в Европейския съюз или не показва къде си, затова редът остава: хората трябва да знаят, че им пише изкуствен интелект.' });
    }
    if (settings?.sender_name) settings.sender_name = settings.sender_name.trim();
    for (let i = 0; i < 10; i++) {
      const before = await channelOf(services, kind);
      if (!settings || !Object.keys(settings).length) return ok({ channel: shape.channel(before) });
      const channel = await services.store.updateIf('channels', before.id, { settings: { ...before.settings, ...settings } }, { settings: before.settings });
      if (!channel) continue;
      await told(services, channel, `Променени настройки на канал: ${CHANNEL_NAMES[kind]}`);
      return ok({ channel: shape.channel(channel) });
    }
    throw new KapkaError('conflict', 'the channel keeps changing');
  }, { body: closed([], { settings: closed([], { reply_to_others: bool, accept_from_others: bool, ai_line: bool, copy_owner: bool, muted: bool, sender_name: orNull({ type: 'string', maxLength: 60, pattern: '^[^<>",;:@\\p{C}]*[^<>",;:@\\s\\p{C}][^<>",;:@\\p{C}]*$' }), watched: { type: 'array', maxItems: 100, items: line(200) } }) }) });

  add('DELETE', '/v1/channels/:kind', async (ctx) => {
    const { forget = false } = readQuery(ctx.url, { forget: 'bool' });
    await ctx.services.channels.remove(kindOf(ctx), { forget });
    return ok({ ok: true });
  });

  add('GET', '/v1/channels/:kind/list', async (ctx) => {
    const { services } = ctx;
    const kind = kindOf(ctx);
    await channelOf(services, kind);
    return ok({ items: await services.channels.places(kind) });
  });

  add('GET', '/v1/channels/:kind/messages', async (ctx) => {
    const { thread_key } = readQuery(ctx.url, { thread_key: 'text' });
    return ok(shapePage(await ctx.services.channels.messages(kindOf(ctx), { ...(thread_key && { thread_key }), ...readPage(ctx.url) }), shape.channelMessage));
  });

  add('POST', '/v1/channel-messages/:id/confirm', async ({ services: { store, channels }, params, body }) => {
    await mine(store, 'channel_messages', params.id, 'Това съобщение вече го няма.');
    return ok({ message: shape.channelMessage(await channels.confirmHeld(params.id, (await body()).mine)) });
  }, { body: closed(['mine'], { mine: bool }) });

  add('DELETE', '/v1/channel-messages/:id', async ({ services: { store, channels }, params }) => {
    await mine(store, 'channel_messages', params.id, 'Това писмо вече го няма.');
    const { unsure } = await channels.deleteMessage(params.id);
    return ok({ ok: true, unsure });
  });

  // ---------- people ----------

  add('POST', '/v1/channels/:kind/identities', async (ctx) => {
    const { services } = ctx;
    const { store } = services;
    const kind = kindOf(ctx);
    const { external_id: given, display_name: name, role } = await ctx.body();
    const channel = await channelOf(services, kind);
    const externalId = cleanId(kind, given);
    if (!externalId) throw new KapkaError('bad_request', 'the address cannot be read', { userMessage: kind === 'email' ? 'Това не е имейл адрес.' : 'Напиши номера с кода на държавата, например +359888123456.' });
    // who the owner is, is proven with a code and never typed in here
    const notOwner = () => new KapkaError('invalid_state', 'this is the owner', { userMessage: 'Това си ти. Собственикът не може да се добави или спре оттук.' });
    const fields = { role, ...(name !== undefined && { display_name: name.trim() || null }) };
    let identity = null;
    for (let i = 0; i < 5 && !identity; i++) {
      const old = await store.findOne('channel_identities', { where: { channel_id: channel.id, external_id: externalId } });
      if (old?.role === 'owner') throw notOwner();
      try {
        identity = old ? await store.updateIf('channel_identities', old.id, fields, { role: old.role })
          : await store.insert('channel_identities', { channel_id: channel.id, kind, external_id: externalId, ...fields, verified_at: null });
      } catch (e) {
        if (e?.code !== 'conflict') throw e; // added from another screen at this moment
      }
    }
    if (!identity) throw new KapkaError('conflict', 'the identity keeps changing');
    await told(services, channel, `${role === 'allowed' ? 'Може да пише на Тед' : 'Спрян човек'} (${CHANNEL_NAMES[kind]}): ${identity.display_name ?? externalId}`);
    return ok({ identity: shape.identity(identity) }, 201);
  }, { body: closed(['external_id', 'role'], { external_id: line(200), display_name: text(100), role: oneOf('allowed', 'blocked') }) });

  add('DELETE', '/v1/channels/identities/:id', async ({ services, params }) => {
    const { store } = services;
    const row = await mine(store, 'channel_identities', params.id, 'Този човек вече го няма в списъка.');
    if (row.role === 'owner') throw new KapkaError('invalid_state', 'the owner is removed with the channel', { userMessage: 'Това си ти. За да спреш канала, използвай „Изключи“.' });
    await store.remove('channel_identities', row.id);
    const channel = await store.get('channels', row.channel_id);
    if (channel) await told(services, channel, `Махнат човек (${CHANNEL_NAMES[row.kind]}): ${row.display_name ?? row.external_id}`);
    return ok({ ok: true });
  });

  add('POST', '/v1/channels/:kind/sim-inbound', async (ctx) => {
    const { action, run_id, reason } = await ctx.services.channels.simInbound(kindOf(ctx), await ctx.body());
    return ok({ result: { action, ...(run_id && { run_id }), ...(reason && { reason }) } });
  }, { body: closed(['from', 'text'], { from: line(300), text: text(20000, 1), subject: text(500), thread_key: line(200) }) });

  // ---------- push ----------

  add('GET', '/v1/push/vapid', async ({ adapters }) => ok({ publicKey: (await adapters.push.vapidPublicKey()).publicKey }));

  add('POST', '/v1/push/subscribe', async ({ services: { store }, principal, body }) => {
    const { endpoint, keys, label } = await body();
    // without a name of the sign-in nobody could stop these notifications later
    if (!principal.token_id) throw new KapkaError('invalid_state', 'this sign-in has no name', { userMessage: 'Излез и влез наново.' });
    if (!URL.canParse(endpoint) || new URL(endpoint).protocol !== 'https:') throw new KapkaError('bad_request', 'the endpoint must be https', { userMessage: 'Браузърът даде неясен адрес за известия.' });
    const fields = { keys: { p256dh: keys.p256dh, auth: keys.auth }, ...(label !== undefined && { label: label.trim() }), failed_count: 0, token_id: principal.token_id };
    for (let i = 0; i < 5; i++) {
      const old = await store.findOne('push_subscriptions', { where: { endpoint } });
      try {
        const row = old ? await store.updateIf('push_subscriptions', old.id, { ...fields, last_ok_at: old.last_ok_at ?? null }, {}) : await store.insert('push_subscriptions', { endpoint, ...fields });
        if (row) return ok({ subscription: shape.push(row) }, old ? 200 : 201);
      } catch (e) {
        if (e?.code !== 'conflict') throw e;
      }
    }
    // the endpoint belongs to another account of this server: the browser must give a new one
    throw new KapkaError('conflict', 'the endpoint is taken', { userMessage: 'Този браузър вече е записан. Изключи известията и ги включи пак.' });
  }, { body: closed(['endpoint', 'keys'], { endpoint: line(2000), expirationTime: { type: ['number', 'null'] }, keys: closed(['p256dh', 'auth'], { p256dh: line(200), auth: line(100) }), label: text(100) }) });

  add('DELETE', '/v1/push/subscribe', async ({ services: { store }, body }) => {
    await store.removeWhere('push_subscriptions', { where: { endpoint: (await body()).endpoint } });
    return ok({ ok: true });
  }, { body: closed(['endpoint'], { endpoint: line(2000) }) });
}
