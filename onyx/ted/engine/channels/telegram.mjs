// Telegram bot: private chats only. Webhooks carry a random token that only this channel knows.
import { KapkaError } from '../errors.mjs';
import { randomToken } from '../ids.mjs';
import { nowIso } from '../time.mjs';
import { CHANNEL_NAMES, checkCode, codeIn, sameText } from './base.mjs';
import { accepted, buttonValue, callProvider, cardUrl, download, escapeHtml, hookUrl, needKeys, partsOf, PLAIN, readButton, readJson, rejected, renderMarkdown } from './sms.mjs';

/** @typedef {import('./base.mjs').ChannelAdapter} ChannelAdapter */

const API = 'https://api.telegram.org';
const ENV = ['TELEGRAM_BOT_TOKEN'];
const NAME = CHANNEL_NAMES.telegram;
const MAX_TEXT = 4096;
const MAX_DOWNLOAD = 20 * 1024 * 1024; // the limit of getFile

/** @type {import('./sms.mjs').TextStyle} */
const HTML = {
  text: escapeHtml, code: (s) => `<code>${escapeHtml(s)}</code>`, pre: (s) => `<pre>${escapeHtml(s)}</pre>`, link: (label, url) => `<a href="${escapeHtml(url)}">${escapeHtml(label)}</a>`,
  bold: (s) => `<b>${s}</b>`, italic: (s) => `<i>${s}</i>`, strike: (s) => `<s>${s}</s>`, heading: (s) => `<b>${s}</b>`, quote: (s) => `<blockquote>${s}</blockquote>`,
};

/** What is attached, as something getFile understands. The address of a file holds the key of the bot, so it is never stored. */
function filesOf(m) {
  const photo = m.photo?.at(-1);
  const all = [
    m.document && [m.document, m.document.file_name ?? 'файл', m.document.mime_type], photo && [photo, 'снимка.jpg', 'image/jpeg'], m.voice && [m.voice, 'глас.ogg', m.voice.mime_type ?? 'audio/ogg'],
    m.audio && [m.audio, m.audio.file_name ?? 'звук.mp3', m.audio.mime_type ?? 'audio/mpeg'], m.video && [m.video, m.video.file_name ?? 'видео.mp4', m.video.mime_type ?? 'video/mp4'], m.video_note && [m.video_note, 'видео.mp4', 'video/mp4'],
  ];
  return all.filter(Boolean).map(([file, name, mime]) => ({ name, mime: mime ?? 'application/octet-stream', telegram_file: file.file_id, ...(file === m.voice && { voice: true }), ...(file.file_size && { size: file.file_size }) }));
}

const nameOf = (u) => [u?.first_name, u?.last_name].filter(Boolean).join(' ') || u?.username || null;

/**
 * `appUrl`: address of the app, for the button that opens a card; without it there is no such button.
 * @param {{botToken?:string, appUrl?:string, fetch?:typeof fetch}} [opts] @returns {ChannelAdapter}
 */
export function createTelegramChannel({ botToken, appUrl, fetch = globalThis.fetch } = {}) {
  const need = () => needKeys(Boolean(botToken), NAME, ENV);
  const call = (method, json, more = {}) => callProvider({ fetch, name: NAME, url: `${API}/bot${botToken}/${method}`, ...(json && { json }), ...more });

  return Object.freeze({
    kind: 'telegram',
    supportsButtons: true,
    maxTextLength: MAX_TEXT,
    status: () => ({ status: botToken ? 'работи' : 'нужен е ключ', name: NAME, kind: 'telegram', env: ENV }),

    async setup(channel, _secret, { public_url: base, pairing_code: code }) {
      need();
      const url = hookUrl(base, `telegram/${channel.id}`, NAME);
      const bot = (await call('getMe', {})).data?.result;
      if (!bot?.username) throw new KapkaError('upstream', 'getMe gave no bot');
      const token = randomToken();
      await call('setWebhook', { url, secret_token: token, allowed_updates: ['message', 'callback_query'], drop_pending_updates: true });
      return {
        channel_patch: { address: `@${bot.username}`, external: { bot_id: String(bot.id), bot_username: bot.username } }, secret: { webhook_token: token },
        instructions_bg: `Отвори https://t.me/${bot.username}?start=${encodeURIComponent(code)} и натисни „Старт“. Или изпрати на @${bot.username}: /start ${code}`,
      };
    },

    async verify(channel, input) {
      if (!/^\d+$/.test(input.from_id ?? '') || !await checkCode(channel, input.code)) return { ok: false };
      return { ok: true, identity: { external_id: input.from_id, display_name: input.display_name ?? null } };
    },

    async parseWebhook({ headers, body }, channel, secret) {
      need();
      if (!channel || !secret?.webhook_token) throw new KapkaError('needs_key', 'this Telegram channel has no webhook token');
      if (!sameText(secret.webhook_token, headers.get('x-telegram-bot-api-secret-token') ?? '')) return rejected('bad_signature');
      const update = readJson(body);
      if (!update) return rejected('bad_payload');

      const press = update.callback_query;
      if (press) {
        // Telegram shows a waiting circle until this answer; it changes nothing else
        await call('answerCallbackQuery', { callback_query_id: press.id }, { timeout: 2000 }).catch(() => null);
        const button = readButton(press.data);
        const chat = press.message?.chat;
        if (!button || chat?.type !== 'private') return accepted({ reject_reason: 'not_for_us' });
        return accepted({ actions: [{ ...button, from_id: String(press.from.id), thread_key: String(chat.id), external_id: `press:${press.id}` }] });
      }

      const m = update.message;
      if (!m?.chat || !m.from || m.from.is_bot) return accepted({ reject_reason: 'not_for_us' });
      if (m.chat.type !== 'private') return accepted({ reject_reason: 'group' });
      const chat = String(m.chat.id);
      const words = m.text ?? m.caption ?? '';
      const code = /^\s*\/start(?:@\w+)?\s+\S/i.test(words) ? codeIn(words) : null;
      if (code) return accepted({ pairing: { code, from_id: chat, ...(nameOf(m.from) && { display_name: nameOf(m.from) }) } });
      const place = Number.isFinite(m.location?.latitude) && Number.isFinite(m.location.longitude) ? `Място: ${m.location.latitude}, ${m.location.longitude}` : '';
      // the name on a card was written by whoever made the card; the title of a venue, a sticker and a poll are not read at all
      const card = m.contact ? `Контакт: ${[m.contact.first_name, m.contact.last_name, m.contact.phone_number].filter(Boolean).join(' ')}` : '';
      const text = [words, place].filter(Boolean).join('\n');
      const foreign = Boolean(m.forward_origin ?? m.forward_date ?? m.via_bot); // via_bot: the person chose it, another bot wrote it
      const quoted = [foreign ? text : '', card].filter(Boolean).join('\n') || null;
      const attachments = filesOf(m).map((f) => (foreign ? { ...f, quoted: true } : f));
      if (!text && !quoted && !attachments.length) return accepted({ reject_reason: 'nothing_to_read' });
      return accepted({
        messages: [{
          kind: 'telegram', external_id: `${chat}:${m.message_id}`, thread_key: chat, from_id: chat, from_name: nameOf(m.from), to_ids: [], subject: null, text: foreign ? '' : text, quoted, attachments,
          auth: { sender_verified: 'yes', signature_ok: true }, direct: true, at: m.date ? new Date(m.date * 1000).toISOString() : nowIso(),
          ...(m.reply_to_message && { in_reply_to: [`${chat}:${m.reply_to_message.message_id}`] }),
        }],
      });
    },

    async send(_channel, _secret, msg) {
      need();
      const chat = String(msg.to_id);
      if (!/^\d+$/.test(chat)) throw new KapkaError('bad_request', 'only private chats', { userMessage: 'В Telegram пиша само в лични разговори.' });
      // the limit counts what is left after the marks are read, and that is never more than the plain form with its addresses
      const parts = partsOf(msg, (piece) => Math.max(piece.length, renderMarkdown(piece, PLAIN).length) <= MAX_TEXT, NAME);
      const rows = (msg.buttons ?? []).map((b) => {
        if (b.action !== 'open') return { text: b.label, callback_data: buttonValue(b) };
        const url = cardUrl(appUrl, b.ref);
        return url && { text: b.label, url };
      }).filter(Boolean);
      const jobs = parts.map((part, i) => async () => {
        const rest = { chat_id: chat, link_preview_options: { is_disabled: true }, ...(i === parts.length - 1 && rows.length && { reply_markup: { inline_keyboard: rows.map((b) => [b]) } }) };
        const first = await call('sendMessage', { ...rest, text: renderMarkdown(part, HTML), parse_mode: 'HTML' }, { send: true, accept: [400] });
        // the marks were not understood: the same words without them
        const res = first.status === 400 ? await call('sendMessage', { ...rest, text: renderMarkdown(part, PLAIN) }, { send: true }) : first;
        return res;
      });
      for (const file of msg.files ?? []) {
        jobs.push(() => {
          const form = new FormData();
          form.set('chat_id', chat);
          form.set('document', new Blob([file.bytes], { type: file.mime }), file.name);
          return call('sendDocument', undefined, { form, send: true, timeout: 20000 });
        });
      }
      if (!jobs.length) throw new KapkaError('bad_request', 'an empty message');
      let id = '';
      for (const [i, job] of jobs.entries()) {
        let res;
        try {
          res = await job();
        } catch (e) {
          if (i === 0) throw e;
          res = { lost: true }; // a part is already there: sending all of it again would repeat it
        }
        const messageId = res.lost ? null : res.data?.result?.message_id;
        if (!messageId) return { external_id: id, status: 'unknown', thread_key: chat };
        id = `${chat}:${messageId}`;
      }
      return { external_id: id, status: 'sent', thread_key: chat };
    },

    async fetchAttachment(_channel, _secret, ref) {
      need();
      if (ref.size > MAX_DOWNLOAD) throw new KapkaError('payload_too_large', 'Telegram gives bots files up to 20 MB');
      const path = (await call('getFile', { file_id: ref.telegram_file })).data?.result?.file_path;
      if (!path) throw new KapkaError('upstream', 'getFile gave no path');
      const got = await download({ fetch, name: NAME, url: `${API}/file/bot${botToken}/${path.split('/').map(encodeURIComponent).join('/')}` });
      return { bytes: got.bytes, mime: ref.mime || got.mime };
    },

    async teardown() {
      if (!botToken) return;
      await call('deleteWebhook', { drop_pending_updates: true }, { accept: [401, 404] }); // a bot that is gone calls nobody
    },
  });
}
