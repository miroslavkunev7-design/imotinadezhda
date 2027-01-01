// What the owner is told, where it goes and when: routes, switches, quiet hours, and silence while the owner is looking at the app.
// Also the alarms, and what the buttons of a notification may do without opening the app.
import { approvalText } from './approval-text.mjs';
import { KapkaError } from './errors.mjs';
import { EVENTS } from './events.mjs';
import { newId, prefixOf, randomToken } from './ids.mjs';
import { sha256Hex } from './secrets.mjs';
import { signInOf } from './sign-ins.mjs';
import { COLUMNS } from './store/store.mjs';
import { addMs, fromLocal, localParts, nowIso } from './time.mjs';

/** @typedef {import('./types.mjs').Notification} Notification */
/** @typedef {import('./types.mjs').Approval} Approval */
/** @typedef {import('./types.mjs').ChannelKind} ChannelKind */
/** @template T @typedef {import('./types.mjs').ResultPage<T>} ResultPage */

const DAY = 86400000;
const DELIVER_DELAY_MS = 20000;
const PRESENCE_MS = 60000;
const MAX_PUSH_FAILURES = 5;
/** These two never wait for the morning. */
const IGNORES_QUIET = new Set(['decision', 'risk']);
/** Trying again changes nothing for these: the channel is not set up or refuses the message itself. */
const PERMANENT = new Set(['adapter_unavailable', 'needs_key', 'not_found', 'invalid_state', 'bad_request', 'forbidden']);
const KIND_BG = { decision: 'решения', result: 'резултати', update: 'новости', reminder: 'напомняния', risk: 'рискове', system: 'системни' };
const DIGEST_TITLES = 5;
/** Most of the letters a phone shows without opening the notification. An action that does not fit in them cannot be approved from there. */
const PUSH_WHOLE = 240;
const PUSH_LINES = 6;
const REDACTED = '[скрито]';
const ACT_TTL_MS = DAY;
const SNOOZE_MS = 10 * 60000;
const MAX_ALARMS = 100;
const ALARM_MAX_MS = 366 * DAY;
const ALARM_LATE_MS = 5 * 60000;
/** Sign-ins with Supabase that are remembered for presence. */
const MAX_SCREENS = 20;

const isAlarm = (notification) => notification.ref?.type === 'alarm';
/** Their ids come from outside this database. */
const NOT_ROWS = new Set(['alarm', 'calendar_event']);

/**
 * The whole action as the text of a push, or null when a "yes" may not come from there: money, removal, something long, or something hidden.
 * @param {Approval} approval @returns {string|null}
 */
export function wholeForPush(approval) {
  if (approval.kind !== 'approve' || !['internal', 'read', 'write', 'send'].includes(approval.action_class)) return null;
  const { text, complete } = approvalText(approval, 'sms'); // the strictest of the channels
  const plain = text.replace(/^```$/gm, '').replace(/\n{2,}/g, '\n').trim();
  return complete && plain.length <= PUSH_WHOLE && plain.split('\n').length <= PUSH_LINES && !plain.includes(REDACTED) ? plain : null;
}

/**
 * What can be pressed on the notification itself. Chrome shows two buttons, so the more important ones come first.
 * `local` = the browser does it alone, by opening something; the rest goes to POST /v1/notifications/act.
 * @param {Notification} notification @param {Approval|null} approval @returns {Array<{action:string, title:string, type?:'text', placeholder?:string, local?:true}>}
 */
export function actionsOf(notification, approval) {
  const { kind, ref } = notification;
  const reply = (title = 'Отговори') => ({ action: 'reply', title, type: /** @type {const} */ ('text'), placeholder: 'Напиши отговор' });
  if (ref?.type === 'alarm') return [{ action: 'snooze', title: 'Отложи 10 минути' }, { action: 'stop', title: 'Спри' }];
  if (ref?.type === 'calendar_event') {
    return ref.join_url
      ? [{ action: 'notes', title: 'Влез и води бележки', local: true }, { action: 'join', title: 'Само влез', local: true }]
      : [{ action: 'notes', title: 'Води бележки', local: true }];
  }
  if (approval) {
    if (approval.kind === 'question') {
      const options = Array.isArray(approval.preview?.options) ? approval.preview.options.map(String) : [];
      const isShort = options.length === 2 && options.every((o) => o.length <= 25) && String(approval.preview?.question ?? '').length <= PUSH_WHOLE;
      return isShort ? options.map((title, i) => ({ action: `option:${i}`, title })) : [reply()];
    }
    return [...(wholeForPush(approval) ? [{ action: 'approve', title: 'Разреши' }] : []), { action: 'deny', title: 'Откажи' }];
  }
  if (!['result', 'update', 'reminder', 'risk'].includes(kind) || notification.dedupe_key?.startsWith('digest:')) return [];
  return [reply()];
}

const plainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const merged = (base, patch) => Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(patch)])].map((key) => [
  key, patch[key] === undefined ? base[key] : plainObject(base[key]) && plainObject(patch[key]) ? merged(base[key], patch[key]) : patch[key],
]));

/**
 * The end of the quiet hours that `now` falls in, or null when it is not quiet. Unreadable or equal times mean "no quiet hours", so nothing is held for ever.
 * @param {string} now @param {{enabled:boolean, from:string, to:string}} quiet @param {string} tz @returns {string|null} ISO UTC
 */
export function quietEnd(now, quiet, tz) {
  const isTime = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
  if (!quiet?.enabled || !isTime(quiet.from) || !isTime(quiet.to) || quiet.from === quiet.to) return null;
  const { date, time } = localParts(now, tz);
  const overnight = quiet.from > quiet.to;
  const inside = overnight ? time >= quiet.from || time < quiet.to : time >= quiet.from && time < quiet.to;
  if (!inside) return null;
  const endDate = overnight && time >= quiet.from ? new Date(Date.parse(date) + DAY).toISOString().slice(0, 10) : date;
  const end = fromLocal(`${endDate}T${quiet.to}`, tz);
  // on the autumn night an hour comes twice: the end has then passed once already, and once is enough
  return end > now ? end : null;
}

/** The screen that the notification opens; relative, because the app may live in a subfolder. @param {{panel?:string, id?:string}|null} link */
function urlOf(link) {
  const parts = [...String(link?.panel || 'notifications').split('/'), link?.id].filter(Boolean);
  return `./#/${parts.map((part) => encodeURIComponent(part)).join('/')}`;
}

const cut = (text, max) => (text.length > max ? `${text.slice(0, max - 1).toWellFormed()}…` : text);

/**
 * @typedef {Object} Notifications
 * @property {(input:{kind:Notification['kind'], title:string, body:string, link:Notification['link'], importance?:Notification['importance'], ref?:Notification['ref'], dedupe_key?:string}) => Promise<Notification|null>} create   null when the dedupe key exists already
 * @property {(id:string) => Promise<string[]>} deliverById   the channels it went to now. Throws when a channel failed for the moment, so the job tries again; what was sent is not sent twice
 * @property {(sessionId:string, input:{visible:boolean, conversation_id?:string}|null) => Promise<void>} presence   of a token row, or of a sign-in with Supabase (`sb_…`); null = this screen is gone
 * @property {(use:{token_id:string, notification_id:string, subscription_id:string}, input:{action:string, text?:string}) => Promise<{message:string, url:string}>} act   a button or a reply on the notification itself; works once
 * @property {(input:{title:string, at:string}) => Promise<Alarm>} alarmSet
 * @property {() => Promise<Alarm[]>} alarmList   the next one first
 * @property {(id:string) => Promise<Alarm>} alarmCancel
 * @property {(job:import('./types.mjs').Job) => Promise<Notification|null>} ring   job 'alarm_ring'
 * @property {() => Promise<{notifications:object, features:object}>} current   the settings with every field filled
 * @property {(patch:{notifications?:object, features?:object}, by?:'owner'|'agent') => Promise<object>} change   settings asked for in words; the list in the app stays a route
 * @property {(nowIso:string) => Promise<Notification|null>} digest
 * @property {(ids:string[]|'all') => Promise<number>} markRead
 * @property {(query?:{unread?:boolean, kind?:string, cursor?:string, limit?:number}) => Promise<ResultPage<Notification>>} list
 * @property {() => Promise<number>} unreadCount
 */
/** @typedef {{id:string, title:string, at:string}} Alarm */

/**
 * @param {{store:import('./store/store.mjs').UserStore, push:{status:Function, send:Function}, services:object, emit:Function}} deps
 * @returns {Notifications}
 */
export function createNotifications({ store, push, services, emit }) {
  async function preferences() {
    const [settings, profile] = await Promise.all([store.get('settings', store.userId), store.get('profiles', store.userId)]);
    const defaults = COLUMNS.settings.notifications.default;
    const own = settings?.notifications ?? {};
    return {
      ...defaults, ...own,
      routes: { ...defaults.routes, ...own.routes },
      quiet_hours: { ...defaults.quiet_hours, ...own.quiet_hours },
      timezone: profile?.timezone ?? COLUMNS.profiles.timezone.default,
    };
  }

  const deliverJob = (id, runAt) => ({ kind: 'notify_deliver', ref_id: id, dedupe_key: `ntf:${id}`, ...(runAt && { run_at: runAt }) });

  async function create({ kind, title, body, link, importance, ref, dedupe_key: dedupeKey }) {
    const id = newId('ntf');
    const row = { id, kind, title, body, link, importance, ref, dedupe_key: dedupeKey };
    let saved;
    try {
      // one batch: a stored notification always has its delivery job, also after a crash
      const result = await store.batch([
        { op: 'insert', collection: 'notifications', row },
        { op: 'enqueue', job: deliverJob(id, kind === 'risk' || ref?.type === 'alarm' ? undefined : addMs(nowIso(), DELIVER_DELAY_MS)) },
      ]);
      saved = result.rows[0];
    } catch (e) {
      if (e?.code === 'conflict' && dedupeKey != null && await store.findOne('notifications', { where: { dedupe_key: dedupeKey } })) return null;
      throw e;
    }
    await emit(EVENTS.NOTIFICATION_CREATED, { notification: saved });
    return saved;
  }

  /** What the notification asks for. `open` false = it is decided, expired or gone, so nobody needs to hear about it. */
  async function subjectOf(notification) {
    const { type, id } = notification.ref ?? {};
    if (typeof id !== 'string' || NOT_ROWS.has(type)) return { open: true, approval: null };
    if (type === 'approval' || prefixOf(id) === 'apr') {
      const approval = await store.get('approvals', id);
      return { open: approval?.status === 'pending' && approval.expires_at > nowIso(), approval };
    }
    if (type === 'signin_request' || prefixOf(id) === 'sir') {
      const request = await store.get('signin_requests', id);
      return { open: ['pending', 'filling'].includes(request?.status), approval: null };
    }
    return { open: true, approval: null };
  }

  /** The owner's three switches. */
  function wanted(notification, approval, prefs) {
    if (notification.kind === 'result') return prefs.on_complete;
    if (notification.kind === 'decision' && approval) return approval.kind === 'question' ? prefs.on_question : prefs.on_approval;
    return true;
  }

  async function ownerIsLooking() {
    const now = nowIso();
    const screens = Object.values((await store.get('profiles', store.userId))?.presence ?? {});
    if (screens.some((p) => p?.visible === true && p.at >= addMs(now, -PRESENCE_MS))) return true;
    // presence writes the row, so only recently written rows matter; the exact time is checked below
    const { items } = await store.list('auth_tokens', {
      where: { revoked_at: null, updated_at: { gte: addMs(now, -2 * PRESENCE_MS) } }, order: [['updated_at', 'desc']], limit: 1000,
    });
    return items.some(({ presence, expires_at: expires }) => presence?.visible === true && presence.at >= addMs(now, -PRESENCE_MS) && !(expires && expires <= now));
  }

  /** The key of the buttons: for this notification on this browser, once. It travels inside the encrypted push. */
  async function actToken(notification, sub) {
    const token = randomToken();
    await store.insert('auth_tokens', {
      kind: 'notice', token_hash: await sha256Hex(token), label: 'Бутони на известие', scopes: ['notice', notification.id, sub.id], expires_at: addMs(nowIso(), ACT_TTL_MS),
    });
    return token;
  }

  /** @returns {Promise<'sent'|'skipped'|'failed'>} failed = worth another try */
  async function sendPush(notification, approval) {
    if (push.status().status !== 'работи') return 'skipped';
    const { items } = await store.list('push_subscriptions', { limit: 1000 });
    const actions = actionsOf(notification, approval);
    const whole = approval && wholeForPush(approval);
    const payload = {
      title: cut(notification.title, 120), body: whole || cut(notification.body, 600), url: urlOf(notification.link), tag: notification.id,
      ...(actions.length && { actions }), ...(notification.ref?.type === 'calendar_event' && notification.ref.join_url && { join: notification.ref.join_url }), ...(isAlarm(notification) && { ring: true }),
    };
    const needsToken = actions.some((a) => !a.local);
    if (needsToken && items.length) await store.removeWhere('auth_tokens', { where: { kind: 'notice', expires_at: { lt: nowIso() } } });
    const results = await Promise.all(items.map(async (sub) => {
      const signIn = await signInOf(store, sub);
      if (signIn !== 'live') {
        if (signIn === 'ended') await store.remove('push_subscriptions', sub.id);
        return 'skipped';
      }
      let answer;
      try {
        answer = await push.send(sub, needsToken ? { ...payload, token: await actToken(notification, sub) } : payload);
      } catch (e) {
        if (PERMANENT.has(e?.code) && e.code !== 'not_found') return 'skipped';
        answer = { ok: false, gone: false };
      }
      if (answer.ok) {
        await store.updateIf('push_subscriptions', sub.id, { last_ok_at: nowIso(), failed_count: 0 }, {});
        return 'sent';
      }
      if (answer.gone || sub.failed_count + 1 >= MAX_PUSH_FAILURES) {
        await store.remove('push_subscriptions', sub.id);
        return 'skipped';
      }
      await store.updateIf('push_subscriptions', sub.id, { failed_count: sub.failed_count + 1 }, {});
      return 'failed';
    }));
    return results.includes('sent') ? 'sent' : results.includes('failed') ? 'failed' : 'skipped';
  }

  function buttonsFor(approval, kind, complete) {
    if (!approval) return undefined;
    const button = (label, action) => ({ label, action, ref: approval.id });
    const open = button('Отвори в Тед', 'open');
    if (approval.kind !== 'approve') return [open];
    // without real buttons a "1" in a text could pay or delete, so there it can only be refused
    const canApprove = complete && (!['spend', 'delete'].includes(approval.action_class) || services.channels.adapter(kind).supportsButtons);
    return [...(canApprove ? [button('Разреши', 'approve')] : []), button('Откажи', 'deny'), open];
  }

  /** @param {ChannelKind} kind @returns {Promise<'sent'|'skipped'|'failed'>} */
  async function sendChannel(kind, notification, approval) {
    const channel = await store.findOne('channels', { where: { kind } });
    if (channel?.status !== 'active') return 'skipped';
    try {
      const { text, complete } = approval ? approvalText(approval, kind) : { text: notification.body, complete: true };
      const buttons = buttonsFor(approval, kind, complete);
      const message = await services.channels.sendToOwner(`**${notification.title}**\n\n${text}`.trim(), {
        // the key is unique for all channels together, so it must name the channel too
        kind, subject: notification.title, idempotency_key: `${notification.id}:${kind}`, ...(buttons && { buttons }),
      });
      return message?.status === 'failed' ? 'skipped' : 'sent';
    } catch (e) {
      return PERMANENT.has(e?.code) ? 'skipped' : 'failed';
    }
  }

  async function deliverById(id) {
    const notification = await store.get('notifications', id);
    if (!notification || notification.read_at) return [];
    const prefs = await preferences();
    const { open, approval } = await subjectOf(notification);
    if (!open || !wanted(notification, approval, prefs)) return [];
    // quiet hours come before presence: what arrives at night while a tab is open is still delivered in the morning if nobody read it
    const alarm = isAlarm(notification); // the owner asked to be woken at this very minute
    if (!IGNORES_QUIET.has(notification.kind) && !alarm) {
      const end = quietEnd(nowIso(), prefs.quiet_hours, prefs.timezone);
      if (end) {
        await store.enqueue(deliverJob(id, end)); // null = a delivery is waiting already, which is just as good
        return [];
      }
    }
    if (notification.kind !== 'risk' && !alarm && await ownerIsLooking()) return [];

    const sent = [];
    const failed = [];
    for (const kind of new Set([...(alarm ? ['web', 'push'] : []), ...(prefs.routes[notification.kind] ?? [])])) {
      if (notification.channels_sent.includes(kind)) continue;
      // 'web' is the list in the app itself: the row and its event are the delivery
      const result = kind === 'web' ? 'sent' : kind === 'push' ? await sendPush(notification, approval) : await sendChannel(kind, notification, approval);
      if (result === 'failed') failed.push(kind);
      if (result !== 'sent') continue;
      sent.push(kind);
      // after each one, so a crash or a failure further on repeats only what has not gone out
      await store.updateIf('notifications', id, { channels_sent: [...notification.channels_sent, ...sent] }, {});
    }
    if (failed.length) throw new KapkaError('upstream', `notification ${id} could not be delivered to: ${failed.join(', ')}`, { details: { failed, sent } });
    return sent;
  }

  async function presence(sessionId, input) {
    if (typeof sessionId !== 'string' || !sessionId) return;
    const value = input && { visible: input.visible === true, ...(input.conversation_id && { conversation_id: input.conversation_id }), at: nowIso() };
    if (!sessionId.startsWith('sb_')) {
      await store.updateIf('auth_tokens', sessionId, { presence: value }, { revoked_at: null });
      return;
    }
    // a sign-in with Supabase has no row of its own, so its screens are kept together in the profile
    for (let i = 0; i < 5; i++) {
      const profile = await store.get('profiles', store.userId);
      if (!profile) return;
      const { [sessionId]: _old, ...others } = profile.presence ?? {};
      const newest = Object.entries(others).sort(([, a], [, b]) => (a.at < b.at ? 1 : -1)).slice(0, MAX_SCREENS - 1);
      if (await store.updateIf('profiles', store.userId, { presence: Object.fromEntries([...(value ? [[sessionId, value]] : []), ...newest]) }, { presence: profile.presence ?? null })) return;
    }
  }

  // ---------- the buttons on the notification ----------

  async function act({ token_id: tokenId, notification_id: notificationId, subscription_id: subscriptionId }, { action, text = '' }) {
    const gone = (message) => new KapkaError('invalid_state', message, { userMessage: 'Този бутон вече не важи. Отвори Тед.' });
    const [notification, sub] = await Promise.all([store.get('notifications', notificationId), store.get('push_subscriptions', subscriptionId)]);
    if (!notification || !sub) throw gone('the notification or the browser is gone');
    const signIn = await signInOf(store, sub);
    if (signIn !== 'live') {
      if (signIn === 'ended') await store.remove('push_subscriptions', sub.id);
      throw gone('this browser is not signed in');
    }
    const { open, approval } = await subjectOf(notification);
    if (!open) throw gone('it is decided already');
    // asked anew and not read from the push: what may be pressed is decided here
    if (!actionsOf(notification, approval).some((a) => a.action === action && !a.local)) throw new KapkaError('forbidden', `${action} is not offered here`, { userMessage: 'Това се прави само в приложението.' });
    const words = String(text).trim();
    if (action === 'reply' && !words) throw new KapkaError('bad_request', 'an empty reply', { userMessage: 'Отговорът е празен.' });
    if (!await store.updateIf('auth_tokens', tokenId, { used_at: nowIso() }, { used_at: null, revoked_at: null })) throw gone('the button was used already');

    const done = async (message, url = urlOf(notification.link)) => {
      await markRead([notification.id]);
      return { message, url };
    };
    if (action === 'stop') return done('Алармата е спряна.');
    if (action === 'snooze') {
      await alarmSet({ title: notification.title, at: addMs(nowIso(), SNOOZE_MS) });
      return done('Ще звънне пак след 10 минути.');
    }
    if (approval) {
      const decision = action === 'approve' ? { status: 'approved', scope: 'once' } : action === 'deny' ? { status: 'denied' }
        : { status: 'answered', answer: action === 'reply' ? { text: words } : { option_index: Number(action.slice('option:'.length)) } };
      await services.approvals.decide(approval.id, { ...decision, via: 'push' });
      return done(action === 'approve' ? 'Разрешено.' : action === 'deny' ? 'Отказано.' : 'Отговорът е предаден.');
    }
    const { panel, id } = notification.link ?? {};
    if (panel === 'tasks' && id && await store.get('tasks', id)) {
      await services.tasks.instruct(id, words, { by: 'owner', via: 'web' });
      return done('Отговорът е предаден.');
    }
    const talk = panel === 'chat' && id ? await store.get('conversations', id) : null;
    if (['main', 'chat', 'task'].includes(talk?.kind) && !talk.archived) {
      await services.loop.submitOwnerText({ conversation_id: talk.id, text: words, via: 'web' });
      return done('Отговорът е предаден.');
    }
    // its own conversation: the words of the notification may come from outside, and must not mark the main one
    const conversation = await store.insert('conversations', { kind: 'chat', title: cut(notification.title, 100), last_message_at: nowIso() });
    await services.loop.submitOwnerText({
      conversation_id: conversation.id, text: words, via: 'web', external: `Известие, на което собственикът отговаря.\nЗаглавие: ${notification.title}\nТекст: ${notification.body}`,
    });
    return done('Отговорът е предаден.', urlOf({ panel: 'chat', id: conversation.id }));
  }

  // ---------- alarms ----------

  const asAlarm = (job) => ({ id: job.id, title: job.payload.title, at: job.run_at });
  const waiting = { kind: 'alarm_ring', status: 'queued' };

  async function alarmList() {
    const { items } = await store.list('jobs', { where: waiting, order: [['run_at', 'asc']], limit: 1000 });
    return items.map(asAlarm);
  }

  async function alarmSet({ title, at }) {
    const bad = (message, userMessage) => new KapkaError('bad_request', message, { userMessage });
    const name = cut(String(title ?? '').replace(/\s+/g, ' ').trim(), 80);
    if (!name) throw bad('the alarm has no name', 'Напиши за какво е алармата.');
    if (typeof at !== 'string' || Number.isNaN(Date.parse(at))) throw bad('the time cannot be read', 'Часът не се разбира.');
    const time = new Date(at).toISOString();
    if (time <= nowIso()) throw bad('the time has passed', 'Този час вече е минал.');
    if (time > addMs(nowIso(), ALARM_MAX_MS)) throw bad('too far ahead', 'Аларма може да се сложи най-много година напред.');
    if (await store.count('jobs', { where: waiting }) >= MAX_ALARMS) throw new KapkaError('limit_reached', 'too many alarms', { userMessage: `Има вече ${MAX_ALARMS} аларми. Махни някоя.` });
    const key = `alarm:${time}:${name}`;
    const job = await store.enqueue({ kind: 'alarm_ring', payload: { title: name }, run_at: time, dedupe_key: key }) ?? await store.findOne('jobs', { where: { ...waiting, dedupe_key: key } });
    if (!job) throw new KapkaError('conflict', 'the alarm rang at this moment');
    return asAlarm(job);
  }

  async function alarmCancel(id) {
    const job = await store.get('jobs', id);
    if (job?.kind !== 'alarm_ring' || await store.removeWhere('jobs', { where: { id, ...waiting } }) === 0) throw new KapkaError('not_found', 'no such alarm', { userMessage: 'Тази аларма вече я няма.' });
    return asAlarm(job);
  }

  async function ring(job) {
    const { timezone } = await preferences();
    // run_at moves when a try fails, the key does not
    const at = /^alarm:([^Z]+Z):/.exec(job.dedupe_key ?? '')?.[1] ?? job.run_at;
    const { time } = localParts(at, timezone);
    const late = nowIso() > addMs(at, ALARM_LATE_MS);
    return create({
      kind: 'reminder', importance: 'high', title: job.payload.title, body: late ? `Алармата беше за ${time}, но звъни със закъснение: сървърът не е работил тогава.` : `Аларма за ${time}`,
      link: { panel: 'notifications' }, ref: { type: 'alarm', id: job.id }, dedupe_key: `alarm:${job.id}`,
    });
  }

  // ---------- settings in words ----------

  async function current() {
    const { timezone: _tz, ...notifications } = await preferences();
    return { notifications, features: { ...COLUMNS.settings.features.default, ...(await store.get('settings', store.userId))?.features } };
  }

  async function change(patch, by = 'owner') {
    const routes = patch.notifications?.routes;
    if (routes) {
      for (const [name, kinds] of Object.entries(routes)) {
        for (const kind of kinds) {
          if (kind === 'web' || kind === 'push') continue;
          const channel = await store.findOne('channels', { where: { kind } });
          if (channel?.status !== 'active') throw new KapkaError('invalid_state', `${kind} is not connected`, { userMessage: `Каналът „${kind}“ не е свързан. Първо го свържи от „Канали“.` });
        }
        // the list in the app always has everything
        routes[name] = [...new Set(['web', ...kinds])];
      }
    }
    for (let i = 0; i < 10; i++) {
      const before = await store.get('settings', store.userId);
      const names = ['notifications', 'features'].filter((name) => patch[name]);
      const next = Object.fromEntries(names.map((name) => [name, merged(merged(COLUMNS.settings[name].default, before[name] ?? {}), patch[name])]));
      const saved = await store.updateIf('settings', store.userId, next, Object.fromEntries(names.map((name) => [name, before[name]])));
      if (!saved) continue; // changed from a screen at this moment
      await emit(EVENTS.SETTINGS_UPDATED, { settings: saved });
      await services.activity.append({ type: 'control', actor: by, summary: 'Настройките за известия са променени', input: patch });
      return saved;
    }
    throw new KapkaError('conflict', 'the settings keep changing');
  }

  async function digest(now) {
    const prefs = await preferences();
    if (prefs.digest !== 'daily') return null;
    const end = quietEnd(now, prefs.quiet_hours, prefs.timezone);
    if (end) {
      await store.enqueue({ kind: 'notify_digest', run_at: end, dedupe_key: `digest:${end}` });
      return null;
    }
    const { items } = await store.list('notifications', { where: { read_at: null, created_at: { gt: addMs(now, -DAY) } }, order: [['created_at', 'desc']], limit: 1000 });
    const unread = items.filter((n) => !n.dedupe_key?.startsWith('digest:'));
    if (!unread.length) return null;
    const counts = Object.entries(KIND_BG).map(([kind, name]) => [name, unread.filter((n) => n.kind === kind).length]).filter(([, count]) => count);
    const lines = unread.slice(0, DIGEST_TITLES).map((n) => `• ${n.title}`);
    if (unread.length > DIGEST_TITLES) lines.push(`… и още ${unread.length - DIGEST_TITLES}`);
    return create({
      kind: 'update', title: `Дневно резюме: ${unread.length} непрочетени`, body: [counts.map(([name, count]) => `${name}: ${count}`).join(' · '), ...lines].join('\n'),
      link: { panel: 'notifications' }, dedupe_key: `digest:${localParts(now, prefs.timezone).date}`,
    });
  }

  async function markRead(ids) {
    const readAt = nowIso();
    const mark = async (list) => {
      const rows = await Promise.all(list.map((id) => store.updateIf('notifications', id, { read_at: readAt }, { read_at: null })));
      return rows.filter(Boolean).length;
    };
    if (ids !== 'all') return mark([...new Set(ids)]);
    let count = 0;
    for (;;) {
      // only what existed when the button was pressed
      const { items } = await store.list('notifications', { where: { read_at: null, created_at: { lte: readAt } }, limit: 200 });
      if (!items.length) return count;
      count += await mark(items.map((n) => n.id));
    }
  }

  return {
    create,
    deliverById,
    presence,
    act,
    alarmSet,
    alarmList,
    alarmCancel,
    ring,
    current,
    change,
    digest,
    markRead,
    list: ({ unread, kind, cursor, limit } = {}) => store.list('notifications', {
      where: { ...(unread && { read_at: null }), ...(kind && { kind }) }, order: [['created_at', 'desc']], ...(limit && { limit }), ...(cursor && { cursor }),
    }),
    unreadCount: () => store.count('notifications', { where: { read_at: null } }),
  };
}
