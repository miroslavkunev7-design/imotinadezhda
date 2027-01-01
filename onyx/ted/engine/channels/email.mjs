// Kapka's own mailbox at AgentMail. Webhooks are signed by Svix; who really wrote a letter is decided only by the provider's results inside that signed body.
import { readAddressList } from '../connectors/base.mjs';
import { KapkaError } from '../errors.mjs';
import { sha256Hex } from '../secrets.mjs';
import { nowIso } from '../time.mjs';
import { readableHtml } from '../web.mjs';
import { CHANNEL_NAMES, checkCode, checkSignature, cleanAddress, fromBase64, isAutomatic, isForward, MAX_ATTACHMENT_BYTES, splitBlockquotes, splitQuoted } from './base.mjs';
import { accepted, callProvider, download, escapeHtml, hookUrl, needKeys, PLAIN, readHttps, readJson, rejected, renderMarkdown } from './sms.mjs';

/** @typedef {import('./base.mjs').ChannelAdapter} ChannelAdapter */

const API = 'https://api.agentmail.to/v0';
const ENV = ['AGENTMAIL_API_KEY', 'AGENTMAIL_WEBHOOK_SECRET'];
const NAME = CHANNEL_NAMES.email;
const MAX_TEXT = 200000;
const MAX_REQUEST = 6 * 1024 * 1024;
const MAX_RECIPIENTS = 50;

/** @type {import('./sms.mjs').TextStyle} */
const HTML = {
  text: escapeHtml, code: (s) => `<code>${escapeHtml(s)}</code>`, pre: (s) => `<pre style="white-space:pre-wrap">${escapeHtml(s)}</pre>`, link: (label, url) => `<a href="${escapeHtml(url)}">${escapeHtml(label)}</a>`,
  bold: (s) => `<b>${s}</b>`, italic: (s) => `<i>${s}</i>`, strike: (s) => `<s>${s}</s>`, heading: (s) => `<b style="font-size:1.15em">${s}</b>`, quote: (s) => `<span style="color:#666">&gt; ${s}</span>`, newline: '<br>\n',
};
const noticeHtml = (line) => `<p style="font-family:system-ui,Arial,sans-serif;font-size:13px;line-height:1.4;color:#555;margin:0 0 14px">${escapeHtml(line)}</p>\n`;
const htmlOf = (markdown) => `<div style="font-family:system-ui,Arial,sans-serif;font-size:15px;line-height:1.5">${renderMarkdown(markdown, HTML)}</div>`;

const listOf = (v) => (Array.isArray(v) ? v : v ? [v] : []);

/** One proven domain stands for the other: the same, or one is above the other. A single label ("bg") stands for nobody. @param {unknown} proven @param {string} from */
function aligned(proven, from) {
  const d = String(proven ?? '').trim().toLowerCase().replace(/\.$/, '');
  return d.includes('.') && !/^(?:com?|org|net|gov|edu|ac)\.[a-z]{2}$/.test(d) && (d === from || from.endsWith(`.${d}`) || d.endsWith(`.${from}`));
}

/**
 * 'yes' only for DMARC, or DKIM of the domain in From. SPF alone says nothing about the visible sender. Results copied from a forwarder are its word, not a check of this letter.
 * @param {string} type of the event @param {string|null} from @param {any} results
 */
export function senderOf(type, from, results) {
  if (type === 'message.received.unauthenticated' || !from) return { sender_verified: /** @type {const} */ ('no') };
  if (!results || typeof results !== 'object' || (results.dmarc === undefined && results.dkim === undefined)) return { sender_verified: /** @type {const} */ ('unknown') };
  const domain = from.slice(from.lastIndexOf('@') + 1);
  const dkim = results.dkim === 'pass' && aligned(results.dkim_domain, domain);
  const dmarc = results.dmarc === 'pass' && (results.dmarc_domain === undefined || aligned(results.dmarc_domain, domain));
  return {
    sender_verified: /** @type {'yes'|'unknown'} */ ((dkim || dmarc) && !results.arc_sealer ? 'yes' : 'unknown'),
    ...(typeof results.dmarc === 'string' && { dmarc: results.dmarc.slice(0, 20) }), ...(results.dkim !== undefined && { dkim_aligned: dkim }),
  };
}

/** A quote keeps its mark, so that splitQuoted finds it. */
const plainOf = (html) => {
  try {
    const read = (part) => readableHtml(part, 'https://mail.invalid/').text;
    const { own, quote } = splitBlockquotes(String(html));
    return quote ? `${read(own)}\n${read(quote).split('\n').map((line) => `> ${line}`).join('\n')}` : read(own);
  } catch {
    return '';
  }
};

const RECEIPTS = { 'message.delivered': ['delivery', 'delivered'], 'message.bounced': ['bounce', 'failed'], 'message.rejected': ['reject', 'failed'], 'message.complained': ['complaint', 'complained'] };
/** News about a letter that Kapka sent. The words of the other mail server stay out: only short codes come in. @returns {import('./base.mjs').InboundMessage|null} */
function receiptOf(event) {
  const [field, status] = RECEIPTS[event.event_type];
  const news = event[field];
  if (!event.event_id || !news?.inbox_id || !news.message_id) return null;
  const code = [news.type, news.sub_type, news.reason].filter((x) => typeof x === 'string' && /^[\w.-]{1,40}$/.test(x)).join('/');
  const recipients = listOf(news.recipients).map((r) => cleanAddress(typeof r === 'string' ? r : r?.address)).filter(Boolean);
  return {
    kind: 'email', external_id: String(event.event_id), thread_key: String(news.thread_id ?? news.message_id), from_id: '', from_name: null, to_ids: [cleanAddress(news.inbox_id)].filter(Boolean), subject: null, text: '', quoted: null, attachments: [],
    auth: { sender_verified: 'unknown', signature_ok: true }, direct: false, at: nowIso(), automatic: true, receipt: { status, message_id: String(news.message_id), recipients, ...(code && { reason: code }) },
  };
}

/** The new words of the sender, and apart from them what somebody else wrote. @param {any} m @param {string|null|undefined} subject @returns {{text:string, quoted:string|null}} */
function wordsOf(m, subject) {
  const full = String(m.text ?? (m.html ? plainOf(m.html) : '')).trim();
  const own = String(m.extracted_text ?? (m.extracted_html ? plainOf(m.extracted_html) : '')).trim();
  // the provider cuts the forwarded letter out, and it is exactly what the owner wants read
  if (!own || isForward(subject)) return splitQuoted(full || own);
  const parts = splitQuoted(own);
  const rest = full === own || !full ? null : full.startsWith(own) ? full.slice(own.length).trim() : splitQuoted(full).quoted;
  return { text: parts.text, quoted: [parts.quoted, rest].filter(Boolean).join('\n\n') || null };
}

/** @param {{apiKey?:string, webhookSecret?:string, domain?:string, fetch?:typeof fetch}} [opts] @returns {ChannelAdapter} */
export function createEmailChannel({ apiKey, webhookSecret, domain, fetch = globalThis.fetch } = {}) {
  const ready = Boolean(apiKey && webhookSecret);
  const need = () => needKeys(Boolean(apiKey), NAME, ENV);
  const call = (path, more = {}) => callProvider({ fetch, name: NAME, url: `${API}${path}`, ...more, headers: { authorization: `Bearer ${apiKey}`, ...more.headers } });
  const inboxPath = (id) => `/inboxes/${encodeURIComponent(id)}`;
  const messagePath = (ref) => `${inboxPath(ref.inbox_id)}/messages/${encodeURIComponent(ref.message_id)}`;

  return Object.freeze({
    kind: 'email',
    supportsButtons: false,
    maxTextLength: MAX_TEXT,
    status: () => ({ status: ready ? 'работи' : 'нужен е ключ', name: NAME, kind: 'email', env: ENV, domain: domain || 'agentmail.to' }),

    async setup(channel, _secret, { public_url: base, input, name = 'Тед' }) {
      needKeys(ready, NAME, ENV);
      const url = hookUrl(base, 'email', NAME);
      const guide = `В AgentMail направи webhook към ${url} за събитията message.received, message.received.unauthenticated, message.delivered, message.bounced, message.rejected и message.complained. Тайната му е AGENTMAIL_WEBHOOK_SECRET.`;
      if (channel.external?.inbox_id && channel.address) return { channel_patch: { address: channel.address }, instructions_bg: `Адресът на Тед е ${channel.address}. ${guide}` };
      const handle = String(input?.handle ?? '').trim().toLowerCase();
      if (handle && !/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(handle)) throw new KapkaError('bad_request', 'a bad mailbox name', { userMessage: 'Името в адреса е от 3 до 40 знака: малки латински букви, цифри и тире.' });
      const res = await call('/inboxes', {
        json: { ...(handle && { username: handle }), ...(domain && { domain }), display_name: name, client_id: `kapka-${channel.id}${handle && `-${handle}`}` }, accept: [403, 409],
      });
      if (res.status === 409 || (res.status === 403 && /taken|exists/i.test(JSON.stringify(res.data ?? '')))) throw new KapkaError('conflict', 'the mailbox name is taken', { userMessage: 'Този адрес е зает. Избери друго име.' });
      if (res.status === 403) throw new KapkaError('forbidden', 'AgentMail refused a new mailbox', { userMessage: 'AgentMail не позволи нов адрес. Провери правата на ключа, домейна и броя адреси в плана.' });
      const id = res.data?.inbox_id;
      const address = cleanAddress(res.data?.email ?? id);
      if (!id || !address) throw new KapkaError('upstream', 'AgentMail gave no mailbox');
      return { channel_patch: { address, external: { inbox_id: id, display_name: name } }, instructions_bg: `Адресът на Тед е ${address}. ${guide}` };
    },

    async verify(channel, input) {
      const address = cleanAddress(input.from_id);
      if (!address || !await checkCode(channel, input.code)) return { ok: false };
      return { ok: true, identity: { external_id: address, display_name: input.display_name ?? null } };
    },

    async parseWebhook({ headers, body }) {
      const key = webhookSecret ? fromBase64(webhookSecret.trim().replace(/^whsec_/, '')) : null;
      if (!key?.length) throw new KapkaError('needs_key', 'the mail webhook secret is missing or not readable', { userMessage: 'Липсва AGENTMAIL_WEBHOOK_SECRET или не е правилна.' });
      const id = headers.get('svix-id') ?? '';
      const timestamp = headers.get('svix-timestamp');
      const signatures = (headers.get('svix-signature') ?? '').split(' ').filter((s) => s.startsWith('v1,')).map((s) => s.slice(3));
      const problem = await checkSignature({ secret: key, data: [`${id}.${timestamp ?? ''}.`, body], signatures: id ? signatures : [], encoding: 'base64', timestamp });
      if (problem) return rejected(problem);

      const event = readJson(body);
      const m = event?.message;
      if (Object.hasOwn(RECEIPTS, event?.event_type ?? '')) {
        const receipt = receiptOf(event);
        return receipt ? accepted({ messages: [receipt] }) : rejected('bad_payload');
      }
      if (!['message.received', 'message.received.unauthenticated'].includes(event?.event_type)) return accepted({ reject_reason: 'not_for_us' });
      if (!event.event_id || !m?.inbox_id || !m.message_id) return rejected('bad_payload');

      const sender = String(listOf(m.from).join(', '));
      let from = null;
      try {
        const all = readAddressList(sender);
        from = all.length === 1 ? cleanAddress(all[0]) : null;
      } catch {
        // two senders, or none that can be read: then nobody is proven
      }
      const name = /^\s*"?([^"<]+?)"?\s*</.exec(sender)?.[1] ?? null;
      const read = (values) => listOf(values).flatMap((one) => {
        try {
          return readAddressList(String(one));
        } catch {
          return [];
        }
      });
      const copies = read(m.cc);
      const others = [...read(m.to), ...copies];
      const inbox = cleanAddress(m.inbox_id);
      const cut = m.text == null && m.html == null && m.extracted_text == null && m.extracted_html == null;
      const words = cut ? { text: '', quoted: null } : wordsOf(m, m.subject);
      const place = { inbox_id: m.inbox_id, message_id: m.message_id };
      const answers = [m.in_reply_to, ...listOf(m.references)].filter((x) => typeof x === 'string');
      return accepted({
        messages: [{
          kind: 'email', external_id: String(event.event_id), thread_key: String(m.thread_id ?? m.message_id), from_id: from ?? sender.trim().toLowerCase(), from_name: name,
          // our own address comes first: a blind copy does not name it anywhere else
          to_ids: [...new Set([inbox, ...others].filter(Boolean))], subject: m.subject ?? null, ...words,
          attachments: listOf(m.attachments).filter((a) => a?.attachment_id).map((a) => ({
            name: a.filename || 'файл', mime: a.content_type || 'application/octet-stream', attachment_id: a.attachment_id, ...place, ...(a.size && { size: a.size }), ...(isForward(m.subject) && { quoted: true }),
          })),
          ...(copies.length && { cc_ids: copies }),
          auth: { ...senderOf(event.event_type, from, m.authentication_results), signature_ok: true }, direct: true, at: Number.isNaN(Date.parse(m.timestamp)) ? nowIso() : new Date(m.timestamp).toISOString(),
          automatic: isAutomatic({ headers: m.headers, from, subject: m.subject }), provider_ref: place,
          ...(answers.length && { in_reply_to: [...new Set(answers)].slice(-20) }), ...(cut && { body_ref: { ...place, ...(m.body_url && { url: m.body_url }), ...(isForward(m.subject) && { forward: true }) } }),
        }],
      });
    },

    async send(channel, _secret, msg) {
      need();
      const inbox = channel.external?.inbox_id;
      if (!inbox) throw new KapkaError('invalid_state', 'the mailbox is not made yet', { userMessage: 'Тед още няма имейл адрес.' });
      const to = (msg.to_ids?.length ? msg.to_ids : [msg.to_id]).map(cleanAddress);
      const cc = (msg.cc_ids ?? []).map(cleanAddress);
      if ([...to, ...cc].includes(null)) throw new KapkaError('bad_request', 'not an email address', { userMessage: 'Един от адресите не е имейл адрес.' });
      if (to.length + cc.length > MAX_RECIPIENTS) throw new KapkaError('bad_request', 'more than 50 recipients', { userMessage: 'Едно писмо може да има най-много 50 получатели.' });
      if (msg.text.length > MAX_TEXT) throw new KapkaError('payload_too_large', 'the mail is too long');
      const letter = {
        to, ...(cc.length && { cc }), text: `${msg.notice ? `${msg.notice}\n\n` : ''}${renderMarkdown(msg.text, PLAIN)}`, html: `${msg.notice ? noticeHtml(msg.notice) : ''}${htmlOf(msg.text)}`,
        ...(msg.files?.length && { attachments: msg.files.map((f) => ({ filename: f.name, content_type: f.mime, content: base64(f.bytes) })) }), ...(msg.automatic && { headers: { 'Auto-Submitted': 'auto-generated' } }),
      };
      const first = { ...letter, subject: msg.subject || 'Съобщение от Тед' };
      if (new TextEncoder().encode(JSON.stringify(first)).length > MAX_REQUEST) throw new KapkaError('payload_too_large', 'more than 6 MB in one mail', { userMessage: 'Файловете са твърде големи за имейл. Заедно могат да са около 4 MB.' });
      // the same key makes a second try safe: AgentMail gives back the first letter
      const headers = { 'idempotency-key': await sha256Hex(msg.idempotency_key) };
      const post = async (path, json, suffix = '') => {
        const request = { json, headers: { 'idempotency-key': headers['idempotency-key'] + suffix }, send: true, accept: [409], timeout: 9000 };
        const res = await call(path, request);
        return res.lost ? call(path, request).catch(() => res) : res;
      };
      let res;
      if (msg.reply_ref?.message_id) {
        res = await post(`${messagePath({ inbox_id: inbox, message_id: msg.reply_ref.message_id })}/reply`, letter).catch((e) => {
          if (e?.code !== 'not_found') throw e;
          return null; // the letter it answers is deleted: then as a new one
        });
      }
      res ??= await post(`${inboxPath(inbox)}/messages/send`, first, '-new');
      // 409: the first try with this key is still on its way
      if (res.lost || res.status === 409 || !res.data?.message_id) return { external_id: '', status: 'unknown', thread_key: msg.thread_key };
      return { external_id: res.data.message_id, status: 'sent', thread_key: res.data.thread_id ?? msg.thread_key };
    },

    async fetchAttachment(_channel, _secret, ref) {
      need();
      if (ref.size > MAX_ATTACHMENT_BYTES) throw new KapkaError('payload_too_large', 'the attachment is too large');
      const { data } = await call(`${messagePath(ref)}/attachments/${encodeURIComponent(ref.attachment_id)}`, { method: 'GET' });
      if (!data?.download_url) throw new KapkaError('upstream', 'AgentMail gave no address of the file');
      const got = await download({ fetch, name: NAME, url: data.download_url });
      return { bytes: got.bytes, mime: ref.mime || got.mime };
    },

    /** The address works for one hour; after that the letter is read again. */
    async fetchBody(_channel, _secret, ref) {
      let mail = null;
      if (readHttps(ref.url)) mail = await download({ fetch, name: NAME, url: ref.url }).then((got) => readJson(got.bytes), () => null);
      if (!mail || (mail.text == null && mail.html == null)) {
        need();
        mail = (await call(messagePath(ref), { method: 'GET', timeout: 30000 })).data;
      }
      if (!mail) throw new KapkaError('upstream', 'the letter has no body');
      return wordsOf(mail, ref.forward ? 'Fwd:' : '');
    },

    async setActive(channel, _secret, on) {
      if (!channel.external?.inbox_id) return;
      need();
      await call(inboxPath(channel.external.inbox_id), { method: 'PATCH', json: { status: on ? 'active' : 'deactivated' }, ...(!on && { accept: [404] }) });
    },

    async rename(channel, _secret, name) {
      if (!channel.external?.inbox_id) return;
      need();
      await call(inboxPath(channel.external.inbox_id), { method: 'PATCH', json: { display_name: name } });
    },

    async deleteMessage(channel, _secret, messageId) {
      need();
      if (!channel.external?.inbox_id) throw new KapkaError('invalid_state', 'the mailbox is not made yet', { userMessage: 'Тед още няма имейл адрес.' });
      await call(messagePath({ inbox_id: channel.external.inbox_id, message_id: messageId }), { method: 'DELETE', accept: [404] });
    },

    async teardown(channel) {
      if (!channel.external?.inbox_id) return;
      need();
      await call(inboxPath(channel.external.inbox_id), { method: 'DELETE', accept: [404] });
    },
  });
}

/** In pieces: one call with millions of arguments would break. @param {Uint8Array} bytes */
function base64(bytes) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
