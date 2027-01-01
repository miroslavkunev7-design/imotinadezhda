// Viber bot. The signature has no time in it, so an old message sent again is stopped by its id, not by its age.
import { KapkaError } from '../errors.mjs';
import { nowIso } from '../time.mjs';
import { CHANNEL_NAMES, checkCode, checkSignature, codeIn } from './base.mjs';
import { accepted, buttonValue, callProvider, cardUrl, download, escapeHtml, hookUrl, needKeys, partsOf, PLAIN, readButton, readJson, refusal, refuseFiles, rejected, renderMarkdown } from './sms.mjs';

/** @typedef {import('./base.mjs').ChannelAdapter} ChannelAdapter */

const API = 'https://chatapi.viber.com/pa';
const ENV = ['VIBER_BOT_TOKEN'];
const NAME = CHANNEL_NAMES.viber;
const MAX_TEXT = 7000;
const MAX_BYTES = 24000; // the whole request may have 30 KB, and a Cyrillic letter takes two
const SENDER = 'Тед';

/** Viber answers 200 and says in `status` what happened → the HTTP status that means the same. */
const STATUS = { 1: 400, 2: 401, 3: 400, 4: 400, 5: 404, 6: 403, 7: 403, 8: 401, 9: 400, 10: 400, 12: 429, 23: 429, 24: 429 };

/** The ids are 64-bit numbers, and JSON.parse would change the last digits. Inside a text the quotes are escaped, so this fits only the real field. @param {string} raw */
const tokenIn = (raw) => /"message_token"\s*:\s*"?(\d{1,20})/.exec(raw)?.[1] ?? null;

const FILE_KINDS = { picture: ['снимка.jpg', 'image/jpeg'], video: ['видео.mp4', 'video/mp4'], file: ['файл', 'application/octet-stream'] };

/** @param {{botToken?:string, appUrl?:string, fetch?:typeof fetch}} [opts] @returns {ChannelAdapter} */
export function createViberChannel({ botToken, appUrl, fetch = globalThis.fetch } = {}) {
  const need = () => needKeys(Boolean(botToken), NAME, ENV);

  async function call(method, json, more = {}) {
    const res = await callProvider({ fetch, name: NAME, url: `${API}/${method}`, headers: { 'x-viber-auth-token': botToken }, json, ...more });
    if (res.lost) return res;
    const status = res.data?.status;
    if (status === 0) return res;
    if (Object.hasOwn(STATUS, status)) throw refusal(NAME, STATUS[status], { code: status });
    if (more.send) return { lost: true }; // "general error" and codes that are not in the list
    throw refusal(NAME, 502, { code: status });
  }

  return Object.freeze({
    kind: 'viber',
    supportsButtons: true,
    maxTextLength: MAX_TEXT,
    status: () => ({ status: botToken ? 'работи' : 'нужен е ключ', name: NAME, kind: 'viber', env: ENV }),

    async setup(channel, _secret, { public_url: base, pairing_code: code }) {
      need();
      const url = hookUrl(base, `viber/${channel.id}`, NAME);
      const account = (await call('get_account_info', {})).data;
      await call('set_webhook', { url, event_types: ['conversation_started', 'failed'], send_name: true, send_photo: false });
      const uri = typeof account.uri === 'string' ? account.uri : '';
      return {
        channel_patch: { address: uri || account.name || NAME, external: { bot_id: String(account.id ?? ''), bot_name: String(account.name ?? ''), uri } },
        instructions_bg: `Отвори бота „${account.name ?? SENDER}“ във Viber и му изпрати: /start ${code}`,
      };
    },

    async verify(channel, input) {
      if (!input.from_id || !await checkCode(channel, input.code)) return { ok: false };
      return { ok: true, identity: { external_id: input.from_id, display_name: input.display_name ?? null } };
    },

    async parseWebhook({ headers, body }, channel) {
      need();
      const problem = await checkSignature({ secret: botToken, data: [body], signatures: [headers.get('x-viber-content-signature') ?? ''], encoding: 'hex' });
      if (problem) return rejected(problem);
      if (!channel) return rejected('no_channel');
      const event = readJson(body);
      if (!event) return rejected('bad_payload');

      if (event.event === 'conversation_started') {
        const code = codeIn(event.context);
        return code && event.user?.id ? accepted({ pairing: { code, from_id: event.user.id, ...(event.user.name && { display_name: event.user.name }) } }) : accepted();
      }
      const id = tokenIn(new TextDecoder().decode(body));
      const from = event.sender?.id;
      if (event.event !== 'message' || !id || !from || !event.message) return accepted(); // "webhook" while it is being set, "delivered", "seen", …
      const m = event.message;
      const name = event.sender.name || null;
      const button = m.type === 'text' ? readButton(m.text) : null;
      if (button) return accepted({ actions: [{ ...button, from_id: from, thread_key: from, external_id: id }] });
      const code = /^\s*\/start\s+\S/i.test(m.text ?? '') ? codeIn(m.text) : null;
      if (code) return accepted({ pairing: { code, from_id: from, ...(name && { display_name: name }) } });
      const attachments = [];
      if (Object.hasOwn(FILE_KINDS, m.type) && m.media) {
        const [fallback, mime] = FILE_KINDS[m.type];
        attachments.push({ name: m.file_name || fallback, mime, url: m.media, ...(m.size && { size: m.size }) });
      }
      const more = m.type === 'url' && m.media !== m.text ? m.media : Number.isFinite(m.location?.lat) && Number.isFinite(m.location.lon) ? `Място: ${m.location.lat}, ${m.location.lon}` : '';
      // the name on a card was written by whoever made the card. That a message was forwarded or answers another one Viber does not say
      const quoted = m.contact ? `Контакт: ${[m.contact.name, m.contact.phone_number].filter(Boolean).join(' ')}` : null;
      const text = [m.text, more].filter(Boolean).join('\n');
      if (!text && !quoted && !attachments.length) return accepted({ reject_reason: 'nothing_to_read' });
      return accepted({
        messages: [{
          kind: 'viber', external_id: id, thread_key: from, from_id: from, from_name: name, to_ids: [], subject: null, text, quoted, attachments,
          auth: { sender_verified: 'yes', signature_ok: true }, direct: true, at: Number.isFinite(event.timestamp) ? new Date(event.timestamp).toISOString() : nowIso(),
        }],
      });
    },

    async send(_channel, _secret, msg) {
      need();
      refuseFiles(msg, NAME);
      const encoder = new TextEncoder();
      const plain = (piece) => renderMarkdown(piece, PLAIN);
      const parts = partsOf(msg, (piece) => plain(piece).length <= MAX_TEXT && encoder.encode(JSON.stringify(plain(piece))).length <= MAX_BYTES, NAME);
      if (!parts.length) throw new KapkaError('bad_request', 'an empty message');
      const buttons = (msg.buttons ?? []).map((b) => {
        const url = b.action === 'open' ? cardUrl(appUrl, b.ref) : null;
        if (b.action === 'open' && !url) return null;
        return { Columns: 6, Rows: 1, ActionType: url ? 'open-url' : 'reply', ActionBody: url ?? buttonValue(b), Text: escapeHtml(b.label) };
      }).filter(Boolean);
      let id = '';
      for (const [i, part] of parts.entries()) {
        const last = i === parts.length - 1;
        let res;
        try {
          res = await call('send_message', {
            receiver: msg.to_id, min_api_version: 1, sender: { name: SENDER }, type: 'text', text: plain(part), ...(last && buttons.length && { keyboard: { Type: 'keyboard', DefaultHeight: false, Buttons: buttons } }),
          }, { send: true });
        } catch (e) {
          if (i === 0) throw e;
          res = { lost: true }; // the beginning is already there
        }
        const token = res.lost ? null : tokenIn(res.text);
        if (!token) return { external_id: id, status: 'unknown', thread_key: msg.to_id };
        id = token;
      }
      return { external_id: id, status: 'sent', thread_key: msg.to_id };
    },

    async fetchAttachment(_channel, _secret, ref) {
      const got = await download({ fetch, name: NAME, url: ref.url }); // the address works for one hour and needs no key
      return { bytes: got.bytes, mime: got.mime === 'application/octet-stream' ? ref.mime : got.mime };
    },

    async teardown() {
      if (botToken) await call('set_webhook', { url: '' });
    },
  });
}
