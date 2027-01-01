// Slack: direct messages, mentions and watched channels. The person who installs the app becomes the owner.
import { KapkaError } from '../errors.mjs';
import { randomToken } from '../ids.mjs';
import { sha256Hex } from '../secrets.mjs';
import { nowIso } from '../time.mjs';
import { CHANNEL_NAMES, checkCode, checkSignature, splitMarked } from './base.mjs';
import { accepted, buttonValue, callProvider, cardUrl, download, hookUrl, isHostOf, needKeys, partsOf, readButton, readHttps, readJson, refusal, rejected, renderMarkdown } from './sms.mjs';

/** @typedef {import('./base.mjs').ChannelAdapter} ChannelAdapter */

const API = 'https://slack.com/api';
const ENV = ['SLACK_CLIENT_ID', 'SLACK_CLIENT_SECRET', 'SLACK_SIGNING_SECRET'];
const NAME = CHANNEL_NAMES.slack;
const MAX_TEXT = 40000;
const MAX_EARLIER = 50; // messages of a thread that are read when Kapka is called into it
const PIECE = 2900; // a section of a card takes 3000 signs
const SCOPES = ['app_mentions:read', 'channels:history', 'channels:read', 'chat:write', 'files:read', 'files:write', 'groups:history', 'groups:read', 'im:history', 'im:write'];

const escape = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
/** Escaped text cannot call a whole channel with <!channel>. @type {import('./sms.mjs').TextStyle} */
const MRKDWN = {
  text: escape, code: (s) => `\`${escape(s)}\``, pre: (s) => `\`\`\`\n${escape(s)}\n\`\`\``, link: (label, url) => (label === url ? `<${escape(url)}>` : `<${escape(url).replaceAll('|', '%7C')}|${escape(label).replaceAll('|', '/')}>`),
  bold: (s) => `*${s}*`, italic: (s) => `_${s}_`, strike: (s) => `~${s}~`, heading: (s) => `*${s}*`, quote: (s) => `> ${s}`,
};

const ERRORS = {
  ratelimited: 429, rate_limited: 429, message_limit_exceeded: 429, invalid_auth: 401, not_authed: 401, token_revoked: 401, token_expired: 401, account_inactive: 401, invalid_client_id: 401, bad_client_secret: 401,
  channel_not_found: 404, user_not_found: 404, missing_scope: 403, not_in_channel: 403, is_archived: 403, restricted_action: 403, access_denied: 403, no_permission: 403, msg_too_long: 413,
};
const UNSURE = new Set(['internal_error', 'fatal_error', 'service_unavailable', 'request_timeout']);

/** What Slack writes in <…> as words. @param {unknown} text */
function readText(text) {
  return String(text ?? '')
    .replace(/<([^<>|]+)(?:\|([^<>]*))?>/g, (_all, what, label) => {
      if (what.startsWith('@')) return what; // the name is chosen by that person
      if (what.startsWith('#')) return `#${label || what.slice(1)}`;
      if (what.startsWith('!')) return label || `@${what.slice(1).split('^')[0]}`;
      const url = what.replace(/^mailto:/, '');
      return label && label !== url ? `${label} (${url})` : url;
    })
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
}

const timeOf = (ts) => (/^\d+(?:\.\d+)?$/.test(ts ?? '') ? new Date(Number(ts) * 1000).toISOString() : nowIso());

/** @param {{clientId?:string, clientSecret?:string, signingSecret?:string, appUrl?:string, fetch?:typeof fetch}} [opts] @returns {ChannelAdapter} */
export function createSlackChannel({ clientId, clientSecret, signingSecret, appUrl, fetch = globalThis.fetch } = {}) {
  const ready = Boolean(clientId && clientSecret && signingSecret);

  /** Slack says "no" with status 200 and {ok:false, error}. */
  async function call(method, token, more = {}) {
    const res = await callProvider({ fetch, name: NAME, url: `${API}/${method}`, ...more, headers: { ...(token && { authorization: `Bearer ${token}` }), ...more.headers } });
    if (res.lost || res.data?.ok === true) return res;
    const error = String(res.data?.error ?? '');
    if (!error || UNSURE.has(error)) {
      if (more.send) return { lost: true };
      throw refusal(NAME, 502, { code: error });
    }
    throw refusal(NAME, ERRORS[error] ?? 400, { code: error });
  }
  const tokenOf = (secret) => {
    if (!secret?.bot_token) throw new KapkaError('needs_key', 'Slack is not installed', { userMessage: 'Тед още не е добавен в Slack. Натисни „Добави в Slack“.' });
    return secret.bot_token;
  };

  /** The bytes go up first and are seen by nobody; only the last call shows them. */
  async function upload(token, file) {
    const { data } = await call('files.getUploadURLExternal', token, { form: { filename: file.name, length: String(file.bytes.length) } });
    const url = readHttps(data.upload_url);
    if (!url || !isHostOf(url.hostname, ['slack.com'])) throw new KapkaError('upstream', 'Slack gave no address for the file');
    await callProvider({ fetch, name: NAME, url: url.href, body: file.bytes, headers: { 'content-type': 'application/octet-stream' }, timeout: 20000 });
    return { id: data.file_id, title: file.name };
  }

  return Object.freeze({
    kind: 'slack',
    supportsButtons: true,
    maxTextLength: MAX_TEXT,
    status: () => ({ status: ready ? 'работи' : 'нужен е ключ', name: NAME, kind: 'slack', env: ENV }),

    async setup(channel, _secret, { public_url: base }) {
      needKeys(ready, NAME, ENV);
      const events = hookUrl(base, 'slack', NAME);
      const back = `${events}/callback`;
      const state = randomToken();
      const url = `https://slack.com/oauth/v2/authorize?${new URLSearchParams({ client_id: clientId, scope: SCOPES.join(','), redirect_uri: back, state })}`;
      return {
        channel_patch: { install_state: await sha256Hex(state), external: { ...channel.external, redirect_uri: back } }, auth_url: url,
        instructions_bg: `Натисни „Добави в Slack“ и разреши. Който го направи, става собственик на Тед в Slack. В настройките на приложението в Slack адресът за Event Subscriptions и Interactivity е ${events}, а Redirect URL е ${back}. Събитията са app_mention, message.im, message.channels и message.groups.`,
      };
    },

    async install(channel, _secret, input) {
      needKeys(ready, NAME, ENV);
      if (input?.error || typeof input?.code !== 'string' || !input.code) throw new KapkaError('forbidden', 'the installation was refused', { userMessage: 'Slack не даде разрешение. Опитай пак.' });
      const { data } = await call('oauth.v2.access', null, {
        headers: { authorization: `Basic ${btoa(`${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`)}` },
        form: { code: input.code, ...(channel.external?.redirect_uri && { redirect_uri: channel.external.redirect_uri }) },
      });
      if (!data.team?.id || !data.authed_user?.id || !data.access_token || !data.bot_user_id) {
        throw new KapkaError('bad_request', 'the answer has no workspace, bot or user', { userMessage: 'Добави Тед в едно работно пространство на Slack, не в цялата организация.' });
      }
      return {
        identity: { external_id: data.authed_user.id, tenant: data.team.id }, secret: { bot_token: data.access_token },
        channel_patch: { address: data.team.name || data.team.id, external: { team_id: data.team.id, team_name: data.team.name ?? '', bot_user_id: data.bot_user_id, app_id: data.app_id ?? '' } },
      };
    },

    /** Not the usual way (that is install), but a code written to the bot proves the same. */
    async verify(channel, input) {
      if (!input.from_id || !await checkCode(channel, input.code)) return { ok: false };
      return { ok: true, identity: { external_id: input.from_id, display_name: input.display_name ?? null, ...(input.tenant && { tenant: input.tenant }) } };
    },

    async parseWebhook({ headers, body }) {
      needKeys(Boolean(signingSecret), NAME, ENV);
      const timestamp = headers.get('x-slack-request-timestamp');
      const problem = await checkSignature({
        secret: signingSecret, data: [`v0:${timestamp ?? ''}:`, body], signatures: [(headers.get('x-slack-signature') ?? '').replace(/^v0=/, '')], encoding: 'hex', timestamp,
      });
      if (problem) return rejected(problem);

      const isForm = (headers.get('content-type') ?? '').includes('x-www-form-urlencoded');
      const data = isForm ? readJson(new TextEncoder().encode(new URLSearchParams(new TextDecoder().decode(body)).get('payload') ?? '')) : readJson(body);
      if (!data) return rejected('bad_payload');
      if (data.type === 'url_verification') return accepted({ challenge: String(data.challenge ?? '') });

      if (data.type === 'block_actions') {
        const place = data.channel?.id ?? data.container?.channel_id;
        const ts = data.message?.thread_ts ?? data.message?.ts ?? data.container?.message_ts;
        const tenant = data.team?.id ?? data.user?.team_id;
        const actions = (data.actions ?? []).flatMap((a) => {
          const button = readButton(a.value);
          return button && data.user?.id && place ? [{ ...button, from_id: data.user.id, thread_key: `${place}:${ts}`, external_id: `press:${data.user.id}:${a.action_ts}`, ...(tenant && { tenant }) }] : [];
        });
        return accepted({ actions });
      }

      const e = data.type === 'event_callback' ? data.event : null;
      if (!['message', 'app_mention'].includes(e?.type)) return accepted({ reject_reason: 'not_for_us' });
      const plain = [undefined, 'file_share', 'thread_broadcast'].includes(e.subtype);
      if (!plain || e.hidden || e.bot_id || !e.user || !e.ts || !e.channel) return accepted({ reject_reason: 'not_a_person' });
      const bots = (data.authorizations ?? []).filter((a) => a.is_bot).map((a) => a.user_id);
      const mentions = bots.filter((id) => String(e.text ?? '').includes(`<@${id}`));
      const dm = e.channel_type === 'im';
      // the same words come a second time as app_mention
      if (e.type === 'message' && !dm && mentions.length) return accepted({ reject_reason: 'comes_as_mention' });
      let raw = String(e.text ?? '');
      for (const id of mentions) raw = raw.replaceAll(new RegExp(`<@${id}(?:\\|[^>]*)?>`, 'g'), ' ');
      const attachments = (e.files ?? []).filter((f) => f.mode !== 'external' && !f.is_external && (f.url_private_download ?? f.url_private))
        .map((f) => ({ name: f.name ?? 'файл', mime: f.mimetype || 'application/octet-stream', url: f.url_private_download ?? f.url_private, ...(f.size && { size: f.size }), ...(f.subtype === 'slack_audio' && f.user === e.user && { voice: true }) }));
      // messages of other people that were shared or unfurled stand in e.attachments, and that is not read
      const { text, quoted } = splitMarked(readText(raw).replace(/ {2,}/g, ' '));
      return accepted({
        messages: [{
          kind: 'slack', external_id: `${e.channel}:${e.ts}`, thread_key: `${e.channel}:${e.thread_ts ?? e.ts}`, from_id: e.user, from_name: null, to_ids: [e.channel], subject: null, text, quoted, attachments,
          auth: { sender_verified: 'yes', signature_ok: true }, direct: dm || e.type === 'app_mention', ...(!dm && { shared: true }), at: timeOf(e.ts), tenant: data.team_id,
        }],
      });
    },

    async send(_channel, secret, msg) {
      const token = tokenOf(secret);
      const [, room, ts] = /^([A-Z0-9]+)(?::(\d+\.\d+))?$/.exec(msg.thread_key ?? '') ?? [];
      const to = room ?? msg.to_id;
      const parts = partsOf(msg, (piece) => renderMarkdown(piece, MRKDWN).length <= PIECE, NAME);
      if (!parts.length && !msg.files?.length) throw new KapkaError('bad_request', 'an empty message');
      const buttons = (msg.buttons ?? []).map((b, i) => {
        const url = b.action === 'open' ? cardUrl(appUrl, b.ref) : null;
        if (b.action === 'open' && !url) return null;
        return { type: 'button', action_id: `kapka_${b.action}_${i}`, text: { type: 'plain_text', text: b.label.slice(0, 75) }, ...(url ? { url } : { value: buttonValue(b) }), ...(b.action === 'approve' && { style: 'primary' }), ...(b.action === 'deny' && { style: 'danger' }) };
      }).filter(Boolean);
      const files = [];
      for (const file of msg.files ?? []) files.push(await upload(token, file));

      let conversation = to;
      let thread = ts;
      let id = '';
      const steps = parts.map((part, i) => async () => {
        const text = renderMarkdown(part, MRKDWN);
        const res = await call('chat.postMessage', token, {
          send: true, json: {
            channel: conversation, text, mrkdwn: true, unfurl_links: false, unfurl_media: false, ...(thread && { thread_ts: thread }),
            ...(i === parts.length - 1 && buttons.length && { blocks: [{ type: 'section', text: { type: 'mrkdwn', text } }, { type: 'actions', elements: buttons }] }),
          },
        });
        if (res.lost || !res.data.ts) return false;
        conversation = res.data.channel ?? conversation;
        id = `${conversation}:${res.data.ts}`;
        thread ??= res.data.ts;
        return true;
      });
      if (files.length) {
        steps.push(async () => {
          if (!parts.length && /^[UW]/.test(conversation)) conversation = (await call('conversations.open', token, { json: { users: conversation } })).data.channel.id;
          const res = await call('files.completeUploadExternal', token, { send: true, json: { files, channel_id: conversation, ...(thread && { thread_ts: thread }) } });
          return !res.lost;
        });
      }
      const where = () => (thread ? { thread_key: `${conversation}:${thread}` } : {});
      for (const [i, step] of steps.entries()) {
        const done = await step().catch((e) => {
          if (i === 0) throw e;
          return false; // a part is already there
        });
        if (!done) return { external_id: id, status: 'unknown', ...where() };
      }
      return { external_id: id, status: 'sent', ...where() };
    },

    async fetchAttachment(_channel, secret, ref) {
      const url = readHttps(ref.url);
      if (!url || !isHostOf(url.hostname, ['slack.com'])) throw new KapkaError('forbidden', 'the file is not at Slack');
      const got = await download({ fetch, name: NAME, url: ref.url, headers: { authorization: `Bearer ${tokenOf(secret)}` }, keyHosts: ['slack.com'] });
      // without the right to read files Slack shows its sign-in page instead
      if (got.mime === 'text/html' && ref.mime !== 'text/html') throw new KapkaError('forbidden', 'Slack gave a page and not the file');
      return { bytes: got.bytes, mime: ref.mime || got.mime };
    },

    /** Earliest first is the order of Slack, so the newest ones are at the end of the last page. An app that is not in its Marketplace may get only 15 messages and one page a minute: then it is not complete. */
    async fetchThread(_channel, secret, { thread_key: threadKey, before, after }) {
      const token = tokenOf(secret);
      const [, room, ts] = /^([A-Z0-9]+):(\d+\.\d+)$/.exec(threadKey) ?? [];
      if (!room) throw new KapkaError('bad_request', 'this is no thread');
      let found = [];
      let cursor = '';
      let complete = true;
      for (let page = 0; page < 5; page++) {
        const query = new URLSearchParams({ channel: room, ts, limit: '200', latest: before, ...(after && { oldest: after }), ...(cursor && { cursor }) });
        let data;
        try {
          ({ data } = await call(`conversations.replies?${query}`, token, { method: 'GET', timeout: 8000 }));
        } catch (e) {
          if (page === 0) throw e;
          complete = false;
          break;
        }
        // the first message of the thread comes with every page, whatever the times say
        found.push(...(data.messages ?? []).filter((m) => m.ts && Number(m.ts) < Number(before) && (!after || Number(m.ts) > Number(after)) && !found.some((x) => x.ts === m.ts)));
        cursor = data.has_more ? data.response_metadata?.next_cursor ?? '' : '';
        if (!cursor) {
          complete &&= !data.has_more;
          break;
        }
        if (page === 4) complete = false;
      }
      if (found.length > MAX_EARLIER) complete = false;
      found = found.slice(-MAX_EARLIER);
      return { complete, messages: found.map((m) => ({ from: m.user ?? m.username ?? m.bot_id ?? '?', text: [readText(m.text), m.files?.length ? `[файлове: ${m.files.length}]` : ''].filter(Boolean).join(' '), at: timeOf(m.ts) })).filter((m) => m.text) };
    },

    async listChannels(_channel, secret) {
      const token = tokenOf(secret);
      const out = [];
      let cursor = '';
      for (let page = 0; page < 10; page++) {
        const { data } = await call('conversations.list', token, { form: { types: 'public_channel,private_channel', exclude_archived: 'true', limit: '200', ...(cursor && { cursor }) } });
        // messages come only from the places where the bot is a member
        out.push(...(data.channels ?? []).filter((c) => c.is_member).map((c) => ({ id: c.id, name: c.name })));
        cursor = data.response_metadata?.next_cursor ?? '';
        if (!cursor) break;
      }
      return out;
    },

    async teardown(_channel, secret) {
      if (!secret?.bot_token) return;
      await call('auth.revoke', secret.bot_token, { form: {} }).catch((e) => {
        if (e?.code !== 'needs_key') throw e; // already revoked
      });
    },
  });
}
