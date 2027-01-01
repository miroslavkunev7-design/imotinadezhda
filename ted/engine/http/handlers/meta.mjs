// Health, sign-in, profile, settings, usage, export and the live stream.
import { clientOf } from '../../auth.mjs';
import { KapkaError } from '../../errors.mjs';
import { EVENTS } from '../../events.mjs';
import { COLUMNS } from '../../store/store.mjs';
import { localParts, nowIso } from '../../time.mjs';
import { EFFORT, EMPTY, bool, closed, id, line, oneOf, orNull, readQuery, text, whole } from '../input.mjs';
import { ok } from '../router.mjs';
import { shape } from '../shapes.mjs';
import { EMBED_TYPES, checkPosition, readPosition, sseResponse, visibleEvent } from '../sse.mjs';

/** The same as in package.json; the test compares them. */
export const VERSION = '0.1.0';
const DAY = 86400000;
const POLL_PAGE = 500;

// ---------- what may stand in the settings ----------

const hour = { type: 'string', pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$' };
const kinds = { type: 'array', maxItems: 9, items: oneOf(...COLUMNS.channels.kind.values) };
const routes = Object.keys(COLUMNS.settings.notifications.default.routes);
const days = (min = 1) => whole(min, 3650);
const group = (properties) => closed([], properties);

const SETTINGS = group({
  notifications: group({
    routes: group(Object.fromEntries(routes.map((name) => [name, kinds]))), quiet_hours: group({ enabled: bool, from: hour, to: hour }),
    on_complete: bool, on_question: bool, on_approval: bool, digest: oneOf('off', 'daily'),
  }),
  retention: group({
    conversations_days: orNull(days()), activity_days: days(), events_days: whole(1, 90), transient_events_minutes: whole(5, 1440), meeting_audio_hours: whole(0, 720),
    meeting_transcript_days: orNull(days(0)), files_days: orNull(days()), cloud_snapshot_days: days(), deleted_grace_days: whole(0, 365),
  }),
  limits: group({
    runs_per_day: whole(1, 10000), model_tokens_per_day: whole(10000, 1000000000), max_iterations_per_run: whole(1, 200), tool_calls_per_run: whole(1, 1000), max_parallel_agents: whole(1, 10),
    cloud_minutes_per_day: whole(0, 1440), emails_per_day: whole(0, 1000), messages_per_day: whole(0, 5000), max_denials_per_run: whole(1, 20), web_searches_per_day: whole(0, 10000),
    chat_reserve_tokens: whole(0, 1000000000),
  }),
  features: group({
    proactive: bool, proactive_interval_minutes: whole(15, 10080), meetings: bool, meeting_sounds: bool, meeting_reminders: bool, meeting_reminder_minutes: whole(1, 120), meeting_autostart: bool, web_search: bool, voice: bool, open_in_chat: bool,
  }),
  model: group({ effort_chat: EFFORT, effort_task: EFFORT, effort_proactive: EFFORT }),
  cloud: group({ browser: bool, network: bool, computer_use: bool, password_manager: bool, site_access: oneOf('ask', 'auto', 'always') }),
});

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const merge = (base, patch) => Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(patch)])].map((key) => [
  key, patch[key] === undefined ? base[key] : isPlain(base[key]) && isPlain(patch[key]) ? merge(base[key], patch[key]) : patch[key],
]));

async function patchSettings({ store, activity, emit }, patch) {
  for (let i = 0; i < 10; i++) {
    const before = await store.get('settings', store.userId);
    const names = Object.keys(patch);
    if (!names.length) return before;
    const change = Object.fromEntries(names.map((name) => [name, merge(merge(COLUMNS.settings[name].default, before[name] ?? {}), patch[name])]));
    const saved = await store.updateIf('settings', store.userId, change, Object.fromEntries(names.map((name) => [name, before[name]])));
    if (!saved) continue; // changed from another screen at this moment
    await emit(EVENTS.SETTINGS_UPDATED, { settings: saved });
    await activity.append({ type: 'control', actor: 'owner', summary: 'Настройките са променени', input: patch });
    return saved;
  }
  throw new KapkaError('conflict', 'the settings keep changing');
}

// ---------- the cookie of the browser ----------

function cookie(url, env, value, maxAge) {
  const secure = url.protocol === 'https:' || /^https:/i.test(env.KAPKA_PUBLIC_API_URL ?? env.KAPKA_PUBLIC_URL ?? '');
  return `kapka_session=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

const CODE = closed(['code'], { code: line(40) });

function stepOf(auth) {
  if (!auth.second_step) throw new KapkaError('needs_key', 'no cipher for the second step');
  return auth.second_step;
}

/** A session that suddenly came from another browser. It has been ended already; the owner signs in again and sees why. */
export async function tellCopied({ activity, notifications }, row, client) {
  await activity.append({ type: 'signin', actor: 'system', summary: `Вход е прекратен: започнат е от ${row.client}, а се ползва от ${client}`, ok: false, error_code: 'copied_session' });
  await notifications.create({
    kind: 'risk', importance: 'high', title: 'Прекратих един вход в Тед', body: `Той е започнат от ${row.client}, а се ползва от ${client}. Някой може да го е копирал. Ако това не си ти, излез от всички браузъри в „Настройки“, „Достъп“.`,
    link: { panel: 'settings', id: 'access' }, dedupe_key: `copied:${row.id}`,
  });
}

/** Every new sign-in is told to the owner: one that is not his is seen at once. A notice that fails must not undo the sign-in. */
async function tellSignin({ store, activity, notifications }, { client, by, left }) {
  try {
    await activity.append({ type: 'signin', actor: 'owner', summary: `Нов вход${client ? ` от ${client}` : ''}${by === 'code' ? ' с код' : by === 'recovery' ? ' с резервен код' : ''}` });
    if (!(await store.findOne('agents'))?.setup_done_at) return; // the first sign-in of all
    await notifications.create({
      kind: by === 'recovery' ? 'risk' : 'system', importance: by === 'recovery' ? 'high' : 'normal', title: `Нов вход в Тед${client ? ` от ${client}` : ''}`,
      body: `${by === 'recovery' ? `Използван е резервен код, остават ${left}. ` : ''}Ако не си бил ти, излез от всички браузъри в „Настройки“, „Достъп“.`, link: { panel: 'settings', id: 'access' },
    });
  } catch {
    // the sign-in itself is good
  }
}

/** @param {ReturnType<typeof import('../router.mjs').createRouter>} router */
export function register(router) {
  const { add } = router;

  add('GET', '/v1/health', async ({ store, adapters, auth }) => {
    const health = await store.health().catch(() => ({ ok: false, kind: 'unknown' }));
    const { name, status } = adapters.model.status();
    return ok({ ok: health.ok === true, mode: auth.mode, version: VERSION, store: { ok: health.ok === true, kind: health.kind }, model: { name, status }, time: nowIso() }, health.ok === true ? 200 : 503);
  }, { auth: 'none' });

  add('GET', '/v1/adapters', ({ adapters }) => ok({ adapters: adapters.statuses() }));

  // ---------- sign-in ----------

  add('POST', '/v1/auth/exchange', async ({ auth, body, url, env, req, servicesFor }) => {
    const { token: link, code } = await body();
    const client = clientOf(req.headers.get('user-agent'));
    const { token, row, user_id: userId, by, recovery_left: left } = await auth.exchange(link, { code, client });
    await tellSignin(await servicesFor(userId), { client, by, left });
    const res = ok({ session: shape.token(row) });
    res.headers.set('Set-Cookie', cookie(url, env, token, Math.max(0, Math.floor((Date.parse(row.expires_at) - Date.parse(nowIso())) / 1000))));
    return res;
  }, { auth: 'none', body: closed(['token'], { token: text(200, 1), code: line(40) }), max_bytes: 4096, limit: { name: 'signin', max: 10, per_ms: 60000 } });

  // a browser that Supabase has let in and that still has to show its code; every other address refuses it until then
  add('POST', '/v1/auth/second-step', async ({ auth, body, req, servicesFor }) => {
    const principal = await auth.authenticate(req);
    if (!principal) auth.require(principal, 'owner');
    if (!principal.code_needed) return ok({ ok: true });
    if (!principal.session_ref) throw new KapkaError('invalid_state', 'this sign-in has no name', { userMessage: 'Излез и влез наново.' });
    const services = await servicesFor(principal.user_id);
    const { by, recovery_left: left } = await stepOf(auth).spend(services.store, (await body()).code, principal.session_ref);
    await tellSignin(services, { client: clientOf(req.headers.get('user-agent')), by, left });
    return ok({ ok: true });
  }, { auth: 'none', body: CODE, max_bytes: 4096, limit: { name: 'signin', max: 10, per_ms: 60000 } });

  add('GET', '/v1/auth/second-step', async ({ auth, services }) => ok({ second_step: await stepOf(auth).status(services.store) }));
  add('POST', '/v1/auth/second-step/begin', async ({ auth, services }) => ok(await stepOf(auth).begin(services.store)), { body: EMPTY });

  add('POST', '/v1/auth/second-step/confirm', async ({ auth, services, principal, body }) => {
    const done = await stepOf(auth).confirm(services.store, (await body()).code, principal.session_ref ?? null);
    await services.activity.append({ type: 'control', actor: 'owner', summary: 'Включена е втора стъпка при вход' });
    return ok({ ...done, second_step: await stepOf(auth).status(services.store) });
  }, { body: CODE, limit: { name: 'signin', max: 10, per_ms: 60000 } });

  add('POST', '/v1/auth/second-step/disable', async ({ auth, services, principal, body }) => {
    await stepOf(auth).disable(services.store, (await body()).code, principal.token_id);
    await services.activity.append({ type: 'control', actor: 'owner', summary: 'Втората стъпка при вход е изключена' });
    await services.notifications.create({ kind: 'risk', importance: 'high', title: 'Втората стъпка при вход е изключена', body: 'Ако не си бил ти, излез от всички браузъри и я включи отново.', link: { panel: 'settings', id: 'access' } });
    return ok({ second_step: await stepOf(auth).status(services.store) });
  }, { body: CODE, limit: { name: 'signin', max: 10, per_ms: 60000 } });

  add('POST', '/v1/auth/signout-all', async ({ auth, services, principal, streams, url, env, body }) => {
    const { keep_this: keep } = await body();
    const ended = await auth.revokeSessions(principal.user_id, keep ? principal.token_id ?? null : null);
    if (auth.mode === 'supabase' && auth.second_step) await auth.second_step.forgetPassed(services.store, keep ? principal.session_ref ?? null : null);
    for (const id_ of ended) streams.closeToken(principal.user_id, id_);
    await services.activity.append({ type: 'signin', actor: 'owner', summary: keep ? 'Изход от всички други браузъри' : 'Изход от всички браузъри', result: { ended: ended.length } });
    const res = ok({ ended: ended.length });
    if (!keep) res.headers.set('Set-Cookie', cookie(url, env, '', 0));
    return res;
  }, { body: closed([], { keep_this: bool }) });

  add('GET', '/v1/auth/me', async ({ services: { store }, auth }) => {
    // the position first: what happens while the rows are read comes again in the stream and is not lost
    const { newest } = await store.eventRange();
    const [profile, agent, settings] = await Promise.all([store.get('profiles', store.userId), store.findOne('agents'), store.get('settings', store.userId)]);
    return ok({ profile: shape.profile(profile), agent: shape.agent(agent), settings: shape.settings(settings), mode: auth.mode, last_event_seq: newest });
  }, { auth: 'embed' });

  add('POST', '/v1/auth/tokens', async ({ auth, principal, body }) => {
    const { kind, label, ttl_days: ttl } = await body();
    const { token, row } = await auth.issue(principal.user_id, kind, { label, ...(ttl && { ttl_ms: ttl * DAY }) });
    return ok({ token, row: shape.token(row) }, 201);
  }, { body: closed(['kind', 'label'], { kind: oneOf('api', 'embed'), label: line(100), ttl_days: whole(1, 3650) }) });

  add('GET', '/v1/auth/tokens', async ({ auth, principal }) => ok({ items: (await auth.list(principal.user_id)).map(shape.token) }));

  add('DELETE', '/v1/auth/tokens/:id', async ({ auth, principal, params, streams }) => {
    await auth.revoke(principal.user_id, params.id);
    streams.closeToken(principal.user_id, params.id);
    return ok({ ok: true });
  });

  add('POST', '/v1/auth/signout', async ({ auth, principal, streams, url, env }) => {
    // a session of Supabase is refused here from now on; the browser then ends it at Supabase too
    if (principal.token_id) {
      await auth.revoke(principal.user_id, principal.token_id);
      streams.closeToken(principal.user_id, principal.token_id);
    }
    const res = ok({ ok: true });
    res.headers.set('Set-Cookie', cookie(url, env, '', 0));
    return res;
  }, { body: EMPTY });

  add('POST', '/v1/presence', async ({ services, principal, body }) => {
    if (principal.token_id) await services.notifications.presence(principal.token_id, await body());
    return ok({ ok: true });
  }, { auth: 'embed', body: closed(['visible'], { visible: bool, conversation_id: id }) });

  // ---------- profile, settings, usage ----------

  add('GET', '/v1/profile', async ({ services: { store } }) => ok({ profile: shape.profile(await store.get('profiles', store.userId)) }));

  add('PATCH', '/v1/profile', async ({ services: { store }, auth, body }) => {
    const patch = await body();
    // it comes from the sign-in and decides who may come in: a change would close the door for the owner's own tokens
    if (auth.mode === 'supabase' && patch.email !== undefined && patch.email !== (await store.get('profiles', store.userId))?.email) {
      throw new KapkaError('invalid_state', 'the address comes from the sign-in', { userMessage: 'Имейлът е този, с който влизаш, и не се сменя оттук.' });
    }
    if (patch.timezone !== undefined) {
      try {
        localParts(nowIso(), patch.timezone);
      } catch {
        throw new KapkaError('bad_request', 'unknown timezone', { userMessage: 'Не познавам такава часова зона.' });
      }
    }
    if (patch.display_name !== undefined) patch.display_name = patch.display_name.trim();
    return ok({ profile: shape.profile(await store.update('profiles', store.userId, patch)) });
  }, {
    body: closed([], { display_name: text(100), timezone: line(64), locale: oneOf('bg'), email: { type: ['string', 'null'], maxLength: 254, pattern: '^[^\\s@,;]+@[^\\s@,;]+\\.[^\\s@,;]+$' } }),
  });

  add('GET', '/v1/settings', async ({ services: { store } }) => ok({ settings: shape.settings(await store.get('settings', store.userId)) }));
  add('PATCH', '/v1/settings', async ({ services, body }) => ok({ settings: shape.settings(await patchSettings(services, await body())) }), { body: SETTINGS });

  add('GET', '/v1/usage', async ({ services, url }) => {
    const { days: n = 30 } = readQuery(url, { days: 'int' });
    const [today, history, settings] = await Promise.all([
      services.limits.today(), services.limits.history(Math.min(Math.max(n, 1), 366)), services.store.get('settings', services.store.userId),
    ]);
    return ok({ today: shape.usage(today), history: history.map(shape.usage), limits: settings.limits });
  });

  add('GET', '/v1/export', async ({ services }) => new Response(await services.retention.exportAll(), {
    headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="kapka-export-${nowIso().slice(0, 10)}.zip"` },
  }), { limit: { name: 'export', max: 5, per_ms: 60000 } });

  // ---------- the live stream ----------

  add('GET', '/v1/events', ({ req, url, auth, principal, services: { store }, streams }) => {
    const { signal, release } = streams.take(principal.user_id, principal.token_id);
    const any = AbortSignal.any([signal, req.signal]);
    return sseResponse(store, readPosition(url.searchParams.get('after')), {
      signal: any, onClose: release, types: principal.kind === 'embed' ? EMBED_TYPES : undefined,
      // the token may be taken back by another process, or run out
      check: async () => (await auth.authenticate(req))?.user_id === principal.user_id,
    });
  }, { auth: 'embed' });

  add('GET', '/v1/events/poll', async ({ url, principal, services: { store } }) => {
    const after = readPosition(url.searchParams.get('after'));
    const { reset, last_seq: last } = await checkPosition(store, after);
    if (reset) return ok({ items: [], last_seq: last, reset: true });
    const events = await store.eventsAfter(after, POLL_PAGE);
    const types = principal.kind === 'embed' ? EMBED_TYPES : undefined;
    const items = events.flatMap(({ seq, type, data, at, transient }) => {
      const shown = visibleEvent({ seq, type, data, at, transient }, types);
      return shown ? [{ seq, type, data: shown, at, transient }] : [];
    });
    return ok({ items, last_seq: events.at(-1)?.seq ?? after, reset: false });
  }, { auth: 'embed' });
}
