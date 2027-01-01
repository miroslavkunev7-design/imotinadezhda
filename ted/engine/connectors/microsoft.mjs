// Outlook mail, Outlook calendar and OneDrive through Microsoft Graph, with the same tools and the same words as the Google apps.
// A read-only connection asks Microsoft only for reading. New documents go into Kapka's own folder; the rest of the drive can only be read.
import { KapkaError } from '../errors.mjs';
import { extractText } from '../file-text.mjs';
import { hashCanonical, sha256Hex } from '../secrets.mjs';
import { addMs, nowIso } from '../time.mjs';
import { PROVIDERS, checkAddresses, cleanText, expiry, needId, needText, needTime, newPkce, oneLine, readAddress, shareRefresh, signinNeeded } from './base.mjs';
import { DRAFT_CHANGED, EVENT_CHANGED, FILE_CHANGED, areaParts, calendarEvent, draftText, eventsText, fileText, filesText, mailEvent, mailListText, mailText } from './google.mjs';

/** @typedef {import('../types.mjs').Connection} Connection */
/** @typedef {import('./base.mjs').Connector} Connector */

const GRAPH = 'https://graph.microsoft.com/v1.0';
const TIMEOUT_MS = 25000;
const MAX_BYTES = 12 * 1024 * 1024;
const MAX_TEXT = 25000;
const POLL_MAX = 50;
const DAY = 86400000;

/** `covers`: a wider right that reads as well. */
const SCOPES = {
  outlook_mail: { read: ['Mail.Read'], write: ['Mail.ReadWrite', 'Mail.Send'], covers: 'Mail.ReadWrite' },
  outlook_calendar: { read: ['Calendars.Read'], write: ['Calendars.ReadWrite'], covers: 'Calendars.ReadWrite' },
  onedrive: { read: ['Files.Read'], write: ['Files.Read', 'Files.ReadWrite.AppFolder'], covers: null },
};
const SIGNIN = ['openid', 'email', 'offline_access'];
const EVENTS = { mail: ['mail.new'], calendar: ['event.changed'], drive: [] };

const has = (scopes, name) => (scopes ?? []).some((s) => s.toLowerCase() === name.toLowerCase());
const quote = (s) => String(s).replaceAll("'", "''");
/** OneDrive ids hold "!", so they need a rule of their own. */
function needItem(value) {
  if (typeof value !== 'string' || !/^[\w!.-]{1,300}$/.test(value) || /^\.+$/.test(value)) throw new KapkaError('bad_request', 'wrong file_id', { userMessage: 'Липсва или е грешно: file_id.' });
  return encodeURIComponent(value);
}

/**
 * @param {{provider?:'outlook_mail'|'outlook_calendar'|'onedrive', clientId?:string, clientSecret?:string, tenant?:string, fetch?:typeof fetch}} opts
 *   `tenant`: "common" takes personal and work accounts @returns {Connector}
 */
export function createMicrosoftConnector({ provider = 'outlook_mail', clientId, clientSecret, tenant = 'common', fetch = globalThis.fetch }) {
  if (!SCOPES[provider]) throw new KapkaError('internal', `not a Microsoft app: ${provider}`);
  const { area, title_bg: title } = PROVIDERS[provider];
  const parts = areaParts(area, area);
  const wanted = SCOPES[provider];
  const ready = Boolean(clientId && clientSecret) && /^[\w.-]{1,200}$/.test(tenant);
  const login = `https://login.microsoftonline.com/${tenant}/oauth2/v2.0`;

  // ---------- requests ----------

  async function http(url, init, signal) {
    const limit = AbortSignal.any([AbortSignal.timeout(TIMEOUT_MS), ...(signal ? [signal] : [])]);
    try {
      const response = await fetch(url, { ...init, signal: limit });
      const chunks = [];
      let size = 0;
      for await (const chunk of response.body ?? []) {
        size += chunk.length;
        if (size > MAX_BYTES) throw new KapkaError('payload_too_large', 'the answer is too large');
        chunks.push(chunk);
      }
      const bytes = new Uint8Array(size);
      let at = 0;
      for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.length; }
      return { status: response.status, ok: response.ok, bytes };
    } catch (e) {
      if (e instanceof KapkaError) throw e;
      if (limit.aborted) throw new KapkaError('timeout', 'Microsoft did not answer in time');
      throw new KapkaError('upstream', 'Microsoft cannot be reached', { details: { reason: 'network' } });
    }
  }

  const json = (bytes) => {
    try {
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      return null;
    }
  };

  function failure({ status, bytes }) {
    const said = json(bytes)?.error?.code;
    const reason = /^[\w.]{1,80}$/.test(said ?? '') ? said : '';
    const make = (code, userMessage) => new KapkaError(code, `Microsoft answered ${status} ${reason}`.trim(), { ...(userMessage && { userMessage }), details: { http_status: status, ...(reason && { reason }) } });
    if (status === 401) return signinNeeded(`Microsoft answered 401 ${reason}`.trim());
    if (status === 403) return make('forbidden', area === 'drive' ? 'Microsoft отказа. Тед може да променя само документи в своята папка в OneDrive.' : `Microsoft не е дал това право. Свържи ${title} отново.`);
    if (status === 404 || status === 410) return make('not_found');
    if (status === 409 || status === 412) return make('conflict', 'Междувременно това се е променило. Провери го и опитай пак.');
    if (status === 429) return make('rate_limited', 'Microsoft казва, че заявките са твърде много. Опитай пак след малко.');
    if (status === 400) return make('bad_request', 'Microsoft не прие заявката. Провери данните.');
    return make('upstream');
  }

  /** One request, never repeated: a lost answer does not mean that the letter was not sent. */
  async function raw(secret, path, { method = 'GET', query = {}, headers = {}, body, signal } = {}) {
    const url = new URL(path.startsWith('https://') ? path : GRAPH + path);
    if (url.origin !== 'https://graph.microsoft.com') throw new KapkaError('upstream', 'a next page on another site');
    for (const [name, value] of Object.entries(query)) if (value !== undefined) url.searchParams.set(name, String(value));
    const answer = await http(url.href, { method, headers: { ...headers, authorization: `Bearer ${secret.access_token}` }, body }, signal);
    if (!answer.ok) throw failure(answer);
    return answer;
  }

  async function api(secret, path, { body, headers, ...init } = {}) {
    const { bytes } = await raw(secret, path, { ...init, headers: { ...headers, ...(body !== undefined && { 'content-type': 'application/json' }) }, ...(body !== undefined && { body: JSON.stringify(body) }) });
    if (!bytes.length) return {}; // 202 and 204 say nothing more
    const value = json(bytes);
    if (value === null) throw new KapkaError('upstream', 'Microsoft gave an answer that is not JSON', { details: { reason: 'unreadable' } });
    return value;
  }

  // ---------- mail ----------

  const AS_TEXT = { prefer: 'outlook.body-content-type="text"' };
  const BRIEF = 'id,conversationId,from,toRecipients,ccRecipients,replyTo,subject,receivedDateTime,isRead,bodyPreview,webLink,isDraft,hasAttachments';
  const person = (r) => {
    const { name, address } = r?.emailAddress ?? {};
    return oneLine(name && name !== address ? `${String(name).replace(/[<>",;]/g, ' ')} <${address}>` : address, 300);
  };
  const persons = (list) => oneLine((list ?? []).map(person).join(', '), 500);
  const linkOf = (value) => (typeof value === 'string' && /^https:\/\//.test(value) && value.length < 2000 ? value : null);

  function brief(m) {
    const link = linkOf(m.webLink);
    return {
      ...(link && { link }), message_id: m.id, thread_id: m.conversationId, from: person(m.from), to: persons(m.toRecipients), subject: oneLine(m.subject, 500), date: m.receivedDateTime ?? null, unread: m.isRead === false,
      snippet: cleanText(m.bodyPreview, 500),
    };
  }

  /** The words the model uses are those of Gmail; here they become what Outlook understands. */
  function searchWords(query) {
    let sent = false;
    let unread = false;
    const words = String(query ?? '').replace(/\bin:sent\b/gi, () => { sent = true; return ' '; }).replace(/\bis:unread\b/gi, () => { unread = true; return ' '; })
      .replace(/\bin:(?:inbox|anywhere)\b/gi, ' ').replace(/\bhas:attachment\b/gi, 'hasAttachments:true').replace(/\s+/g, ' ').trim();
    return { sent, unread, words };
  }

  async function filesOf(secret, id, signal) {
    const { value } = await api(secret, `/me/messages/${needId(id, 'message_id')}/attachments`, { query: { $select: 'name' }, signal });
    return (value ?? []).map((a) => oneLine(a.name, 200));
  }

  const recipients = (list) => list.map((address) => ({ emailAddress: { address } }));
  const messageOf = (mail) => ({ ...(mail.subject !== undefined && { subject: oneLine(mail.subject, 500) }), body: { contentType: 'text', content: mail.text }, toRecipients: recipients(mail.to), ccRecipients: recipients(mail.cc) });

  function letter(input) {
    const [to, cc] = [checkAddresses(input.to), checkAddresses(input.cc)];
    if (!to.length) throw new KapkaError('bad_request', 'no recipient', { userMessage: 'Няма получател.' });
    return { to, cc, text: needText(input.body_md, 'текст на писмото'), ...(input.subject?.trim() && { subject: input.subject }) };
  }

  /** An answer keeps its conversation only when Outlook itself makes it. @returns {Promise<string>} id of the draft */
  async function makeDraft(secret, input, signal) {
    const mail = letter(input);
    if (!input.reply_to_message_id) return (await api(secret, '/me/messages', { method: 'POST', body: messageOf({ ...mail, subject: mail.subject ?? '' }), signal })).id;
    const { subject, ...message } = messageOf(mail);
    const draft = await api(secret, `/me/messages/${needId(input.reply_to_message_id, 'message_id')}/createReply`, { method: 'POST', body: { message }, signal });
    if (subject !== undefined) await api(secret, `/me/messages/${needId(draft.id, 'message_id')}`, { method: 'PATCH', body: { subject }, signal });
    return draft.id;
  }

  async function readDraft(secret, id, signal) {
    const m = await api(secret, `/me/messages/${needId(id, 'draft_id')}`, { headers: AS_TEXT, signal });
    if (m.isDraft !== true) throw new KapkaError('not_found', 'not a draft', { userMessage: 'Няма такава чернова.' });
    const read = (list) => (list ?? []).map((r) => {
      const address = readAddress(r?.emailAddress?.address);
      if (!address) throw new KapkaError('bad_request', 'a recipient cannot be read', { userMessage: 'Не мога да прочета сигурно всички получатели. Не изпращам.' });
      return address;
    });
    const draft = { to: read(m.toRecipients), cc: read(m.ccRecipients), bcc: read(m.bccRecipients), subject: oneLine(m.subject, 500), text: cleanText(m.body?.content, 100000), files: m.hasAttachments ? await filesOf(secret, id, signal) : [] };
    return { ...draft, hash: await hashCanonical({ ...draft, version: m.changeKey ?? '' }) };
  }

  const sendDraft = (secret, id, signal) => api(secret, `/me/messages/${needId(id, 'draft_id')}/send`, { method: 'POST', signal });

  const mail = {
    async search(secret, input, { signal }) {
      const { sent, unread, words } = searchWords(input.query);
      const max = input.max ?? 20;
      const since = input.newer_than_days ? addMs(nowIso(), -input.newer_than_days * DAY) : null;
      const query = { $select: BRIEF, $top: max };
      if (words) query.$search = `"${words.replace(/[\\"]/g, '\\$&')}"`; // no order and no filter next to it: the rest is done here
      else Object.assign(query, { $orderby: 'receivedDateTime desc', $filter: `receivedDateTime ge ${since ?? '1970-01-01T00:00:00Z'}${unread ? ' and isRead eq false' : ''}` });
      const found = await api(secret, `${sent ? '/me/mailFolders/sentitems' : '/me'}/messages`, { query, signal });
      const items = (found.value ?? []).filter((m) => m.isDraft !== true).map(brief).filter((m) => (!since || Date.parse(m.date) >= Date.parse(since)) && (!unread || m.unread));
      return { ok: true, text: mailListText(items, Boolean(found['@odata.nextLink'])), data: { items } };
    },
    async read(secret, input, { signal }) {
      if (Boolean(input.message_id) === Boolean(input.thread_id)) throw new KapkaError('bad_request', 'give message_id or thread_id', { userMessage: 'Трябва точно едно от двете: писмо или разговор.' });
      const select = `${BRIEF},body`;
      const messages = input.message_id
        ? [await api(secret, `/me/messages/${needId(input.message_id, 'message_id')}`, { query: { $select: select }, headers: AS_TEXT, signal })]
        : (await api(secret, '/me/messages', { query: { $filter: `conversationId eq '${quote(needText(input.thread_id, 'thread_id', 1000))}'`, $select: select, $top: 30 }, headers: AS_TEXT, signal })).value ?? [];
      const items = [];
      for (const m of messages.filter((x) => input.message_id || x.isDraft !== true).sort((a, b) => (a.receivedDateTime < b.receivedDateTime ? -1 : 1))) {
        items.push({ ...brief(m), cc: persons(m.ccRecipients), reply_to: persons(m.replyTo?.length ? m.replyTo : [m.from]), text: cleanText(m.body?.content, 100000).trim(), files: m.hasAttachments ? await filesOf(secret, m.id, signal) : [] });
      }
      return { ok: true, text: mailText(items), data: { items: items.map((m) => ({ ...m, text: m.text.slice(0, 2000) })) } };
    },
    async draft(secret, input, { signal }) {
      const id = await makeDraft(secret, input, signal);
      return { ok: true, text: `Черновата е записана. draft_id: ${id}`, data: { draft_id: id, message_id: id } };
    },
    async draft_read(secret, input, { signal }) {
      const draft = await readDraft(secret, input.draft_id, signal);
      return { ok: true, text: draftText(draft), data: draft };
    },
    async send(secret, input, { signal }) {
      if (input.draft_id) {
        const draft = await readDraft(secret, input.draft_id, signal);
        if (!input.expected_hash || draft.hash !== input.expected_hash) return DRAFT_CHANGED;
        await sendDraft(secret, input.draft_id, signal);
        return { ok: true, text: 'Черновата е изпратена.', data: {} };
      }
      if (!input.reply_to_message_id) {
        const mailOut = letter(input);
        await api(secret, '/me/sendMail', { method: 'POST', body: { message: messageOf({ ...mailOut, subject: mailOut.subject ?? '' }) }, signal });
        return { ok: true, text: 'Писмото е изпратено.', data: {} };
      }
      const id = await makeDraft(secret, input, signal);
      // Outlook has made the answer, so its recipients are compared with the approved ones before anything leaves
      const [draft, approved] = [await readDraft(secret, id, signal), letter(input)];
      const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
      if (!same(draft.to, approved.to) || !same(draft.cc, approved.cc) || draft.bcc.length) return { ok: false, text: 'Outlook сложи други получатели в отговора. Не е изпратен, остана като чернова.' };
      await sendDraft(secret, id, signal);
      return { ok: true, text: 'Отговорът е изпратен.', data: {} };
    },
  };

  /** cursor = the time of the last seen letter. The same moment is asked for again; a letter seen twice is recognised by its ref. */
  async function pollMail(secret, cursor) {
    if (cursor === null) return { cursor: nowIso(), events: [] };
    const { value = [] } = await api(secret, '/me/mailFolders/inbox/messages', { query: { $filter: `receivedDateTime ge ${needTime(cursor, 'cursor')}`, $orderby: 'receivedDateTime', $top: POLL_MAX, $select: BRIEF } });
    const items = value.filter((m) => m.isDraft !== true).map(brief);
    return { cursor: items.at(-1)?.date ?? cursor, events: items.map(mailEvent) };
  }

  // ---------- calendar ----------

  const EVENT = 'id,subject,start,end,isAllDay,attendees,organizer,isOrganizer,location,body,onlineMeeting,isOnlineMeeting,isCancelled,changeKey,lastModifiedDateTime,hideAttendees,webLink';
  const eventPath = (id) => `/me/events/${needId(id, 'event_id')}`;
  /** Without another wish the times come in UTC, but without the letter Z. */
  const utc = (t) => (t?.dateTime ? new Date(`${String(t.dateTime).replace(/Z$/, '').slice(0, 23)}Z`).toISOString() : null);

  function readEvent(e, account) {
    const own = readAddress(account ?? '');
    return {
      event_id: e.id, title: oneLine(e.subject, 500), start: e.isAllDay ? utc(e.start)?.slice(0, 10) ?? null : utc(e.start), end: e.isAllDay ? utc(e.end)?.slice(0, 10) ?? null : utc(e.end), all_day: e.isAllDay === true,
      attendees: (e.attendees ?? []).filter((a) => a?.emailAddress?.address && a.type !== 'resource').map((a) => ({ email: a.emailAddress.address, name: oneLine(a.emailAddress.name, 200) || null, status: a.status?.response ?? null, self: own !== null && readAddress(a.emailAddress.address) === own })),
      organizer: e.organizer?.emailAddress?.address ?? null, location: oneLine(e.location?.displayName, 500) || null, description: cleanText(e.body?.content, 4000).trim() || null, join_url: linkOf(e.onlineMeeting?.joinUrl),
      status: e.isCancelled ? 'cancelled' : 'confirmed', version: e.changeKey ?? null, updated: e.lastModifiedDateTime ?? null, guests_hidden: e.hideAttendees === true && e.isOrganizer !== true,
    };
  }

  const eventBody = (input) => ({
    ...(input.title !== undefined && { subject: oneLine(input.title, 500) }),
    ...(input.start !== undefined && { start: { dateTime: needTime(input.start, 'начало').replace('Z', ''), timeZone: 'UTC' }, isAllDay: false }),
    ...(input.end !== undefined && { end: { dateTime: needTime(input.end, 'край').replace('Z', ''), timeZone: 'UTC' } }),
    ...(input.location !== undefined && { location: { displayName: oneLine(input.location, 500) } }),
    ...(input.description !== undefined && { body: { contentType: 'text', content: cleanText(input.description, 8000) } }),
  });

  /** Everything between two moments, also the single days of a repeated event. */
  async function view(secret, from, to, signal) {
    const items = [];
    let page = await api(secret, '/me/calendarView', { query: { startDateTime: from, endDateTime: to, $top: 100, $orderby: 'start/dateTime', $select: EVENT }, headers: AS_TEXT, signal });
    for (;;) {
      items.push(...(page.value ?? []));
      const next = page['@odata.nextLink'];
      if (!next || items.length >= 500) return { items, more: Boolean(next) };
      page = await api(secret, next, { headers: AS_TEXT, signal });
    }
  }

  const calendar = {
    async list(secret, input, { signal, account }) {
      if (input.event_id) {
        const event = readEvent(await api(secret, eventPath(input.event_id), { query: { $select: EVENT }, headers: AS_TEXT, signal }), account);
        return { ok: true, text: eventsText([event], false), data: { items: [event] } };
      }
      const [from, to] = [needTime(input.from, 'начало'), needTime(input.to, 'край')];
      if (to <= from) throw new KapkaError('bad_request', 'an empty range', { userMessage: 'Краят трябва да е след началото.' });
      const { items: found, more } = await view(secret, from, to, signal);
      const words = String(input.query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
      const items = found.map((e) => readEvent(e, account)).filter((e) => e.status !== 'cancelled' && words.every((w) => `${e.title} ${e.location ?? ''} ${e.description ?? ''} ${e.attendees.map((a) => `${a.email} ${a.name ?? ''}`).join(' ')}`.toLowerCase().includes(w)));
      return { ok: true, text: eventsText(items, more), data: { items } };
    },
    async create(secret, input, { signal, account, idempotency_key: key }) {
      needText(input.title, 'заглавие');
      if (needTime(input.end, 'край') <= needTime(input.start, 'начало')) throw new KapkaError('bad_request', 'the end is before the start', { userMessage: 'Краят трябва да е след началото.' });
      const attendees = checkAddresses(input.attendees).map((address) => ({ emailAddress: { address }, type: 'required' }));
      // the same call has the same transactionId, so Outlook does not make a second event
      const body = { ...eventBody(input), attendees, transactionId: (await sha256Hex(`kapka-event:${key}`)).slice(0, 40) };
      const saved = readEvent(await api(secret, '/me/events', { method: 'POST', body, headers: AS_TEXT, signal }), account);
      return { ok: true, text: `Събитието е записано. ${eventsText([saved], false)}`, data: { items: [saved] } };
    },
    async update(secret, input, { signal, account }) {
      const old = await api(secret, eventPath(input.event_id), { query: { $select: EVENT }, headers: AS_TEXT, signal });
      if (input.expected_version !== undefined && old.changeKey !== input.expected_version) return EVENT_CHANGED;
      if (input.description !== undefined && old.isOnlineMeeting) return { ok: false, text: 'Това е онлайн среща и връзката за влизане е в описанието. Не сменям описанието, за да не се загуби.' };
      const body = eventBody(input);
      if (input.attendees !== undefined) {
        const before = new Map((old.attendees ?? []).map((a) => [String(a.emailAddress?.address).toLowerCase(), a]));
        body.attendees = checkAddresses(input.attendees).map((address) => before.get(address) ?? { emailAddress: { address }, type: 'required' });
      }
      if (!Object.keys(body).length) throw new KapkaError('bad_request', 'nothing to change', { userMessage: 'Няма какво да се промени.' });
      const event = readEvent(await api(secret, eventPath(input.event_id), { method: 'PATCH', body, headers: AS_TEXT, signal }), account);
      return { ok: true, text: `Събитието е променено. ${eventsText([event], false)}`, data: { items: [event] } };
    },
  };

  /** cursor = the last seen change among the events of the next 60 days. An event that is deleted is not reported. */
  async function pollCalendar(secret, cursor) {
    const now = nowIso();
    if (cursor === null) return { cursor: now, events: [] };
    const { items } = await view(secret, addMs(now, -DAY), addMs(now, 60 * DAY));
    const fresh = items.map((e) => readEvent(e, null)).filter((e) => Date.parse(e.updated ?? '') > Date.parse(cursor)).sort((a, b) => Date.parse(a.updated) - Date.parse(b.updated));
    return { cursor: fresh.at(-1)?.updated ?? cursor, events: fresh.map(calendarEvent) };
  }

  // ---------- OneDrive ----------

  const readFile = (f) => ({ file_id: f.id, name: oneLine(f.name, 300), mime: f.file?.mimeType ?? (f.folder ? 'папка' : null), size: f.size ?? null, modified: f.lastModifiedDateTime ?? null, version: f.eTag ?? null, link: linkOf(f.webUrl), shared: f.shared ? true : null });
  const itemPath = (id) => `/me/drive/items/${needItem(id)}`;

  /** The mark on the file says only "shared"; without it the file may still be seen through its folder, so the list of rights is asked. @returns {Promise<boolean|null>} null = not known */
  async function sharedWith(secret, id, signal) {
    const list = await api(secret, `${itemPath(id)}/permissions`, { signal }).catch(() => null);
    if (!Array.isArray(list?.value)) return null;
    // the owner alone may stand there once; a second one is somebody else
    if (list.value.length > 1 || list.value.some((p) => p?.link || !p?.roles?.includes('owner'))) return true;
    return list['@odata.nextLink'] ? null : false;
  }

  const drive = {
    async search(secret, input, { signal }) {
      const words = needText(input.query, 'какво да търся', 300).trim();
      const found = await api(secret, `/me/drive/root/search(q='${encodeURIComponent(quote(words))}')`, { query: { $top: input.max ?? 20 }, signal });
      const items = (found.value ?? []).filter((f) => f.file).map(readFile);
      return { ok: true, text: filesText(items, Boolean(found['@odata.nextLink'])), data: { items } };
    },
    async read(secret, input, { signal }) {
      const meta = await api(secret, itemPath(input.file_id), { signal });
      const file = readFile(meta);
      if (input.details_only) {
        file.shared ??= await sharedWith(secret, input.file_id, signal);
        return { ok: true, text: filesText([file], false), data: { file } };
      }
      if (!meta.file) return { ok: false, text: `„${file.name}“ не е файл с текст.`, data: { file } };
      if (file.size > MAX_BYTES) return { ok: false, text: `„${file.name}“ е твърде голям, за да го прочета.`, data: { file } };
      // the answer sends the reader to another address that needs no key; fetch leaves the key behind on the way
      const { bytes } = await raw(secret, `${itemPath(input.file_id)}/content`, { signal });
      const text = /\.(?:md|txt|csv)$/i.test(file.name) ? new TextDecoder().decode(bytes) : await extractText(bytes, meta.file.mimeType);
      if (text === null || text === undefined) return { ok: false, text: `Не мога да прочета „${file.name}“ като текст.`, data: { file } };
      return { ok: true, ...fileText(file, text, input.max_chars ?? MAX_TEXT) };
    },
    async write(secret, input, { signal }) {
      const content = needText(input.content_md, 'съдържание', 1000000);
      if (input.folder_id) return { ok: false, text: 'В OneDrive Тед пише само в своята папка. Не давай друга папка.' };
      let path;
      if (input.file_id) {
        const old = await api(secret, itemPath(input.file_id), { signal });
        if (input.expected_version !== undefined && old.eTag !== input.expected_version) return FILE_CHANGED;
        if (!/^text\//.test(old.file?.mimeType ?? '') && !/\.(?:md|txt)$/i.test(old.name ?? '')) return { ok: false, text: `„${oneLine(old.name, 300)}“ не е текстов файл. Не го променям, за да не го разваля.` };
        path = `${itemPath(input.file_id)}/content`;
      } else {
        const name = `${oneLine(needText(input.name, 'име на документа'), 200).replace(/["*:<>?/\\|#%]/g, ' ').replace(/\s+/g, ' ').replace(/^[ .~]+|[ .]+$/g, '') || 'Документ'}.md`;
        path = `/me/drive/special/approot:/${encodeURIComponent(name)}:`;
        try {
          await api(secret, path, { signal });
          return { ok: false, text: `В папката на Тед вече има „${name}“. Избери друго име или дай file_id.` };
        } catch (e) {
          if (e?.code !== 'not_found') throw e;
        }
        path += '/content';
      }
      const { bytes } = await raw(secret, path, { method: 'PUT', headers: { 'content-type': 'text/plain' }, body: new TextEncoder().encode(content), signal });
      const file = readFile(json(bytes) ?? {});
      return { ok: true, text: `Документът е записан. ${filesText([file], false)}`, data: { file } };
    },
  };

  // ---------- sign-in ----------

  function checkReady() {
    if (!ready) throw new KapkaError('needs_key', 'MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET are not set', { userMessage: `За ${title} трябват ключове от Microsoft Entra: MICROSOFT_CLIENT_ID и MICROSOFT_CLIENT_SECRET.` });
  }

  async function token(form) {
    const answer = await http(`${login}/token`, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams({ ...form, client_id: clientId, client_secret: clientSecret }).toString(),
    });
    const value = json(answer.bytes);
    if (!answer.ok) {
      const kind = /^\w{1,40}$/.test(value?.error ?? '') ? value.error : '';
      if (['invalid_grant', 'interaction_required', 'consent_required'].includes(kind)) throw signinNeeded(`Microsoft refused the grant (${kind})`);
      if (['invalid_client', 'unauthorized_client'].includes(kind)) {
        throw new KapkaError('needs_key', `Microsoft refused the client (${kind})`, { userMessage: 'Ключовете за Microsoft не са правилни. Провери MICROSOFT_CLIENT_ID и MICROSOFT_CLIENT_SECRET.' });
      }
      throw new KapkaError(answer.status === 429 ? 'rate_limited' : 'upstream', `the token request was refused (${answer.status} ${kind})`);
    }
    if (typeof value?.access_token !== 'string' || !/^[\x21-\x7e]+$/.test(value.access_token)) throw new KapkaError('upstream', 'Microsoft gave no token');
    return value;
  }

  /** Only for the name on the screen: the token came straight from Microsoft, so its signature is not checked. */
  function accountOf(idToken) {
    try {
      const claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(String(idToken).split('.')[1].replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))));
      return oneLine(claims.email ?? claims.preferred_username, 320);
    } catch {
      return '';
    }
  }

  const secretOf = (answer, old = {}) => {
    const expires = expiry(answer.expires_in, nowIso());
    const refreshToken = answer.refresh_token ?? old.refresh_token;
    return { access_token: answer.access_token, ...(refreshToken && { refresh_token: refreshToken }), ...(expires && { expires_at: expires }) };
  };

  const doers = { mail, calendar, drive }[area];
  const poller = { mail: pollMail, calendar: pollCalendar }[area];

  return {
    provider,
    own_tools: true,
    supported_events: EVENTS[area],
    shortcuts: parts.shortcuts,
    status: () => (ready ? { status: /** @type {const} */ ('работи'), name: title, kind: 'connector' }
      : { status: /** @type {const} */ ('нужен е ключ'), name: title, kind: 'connector', detail: 'Трябват ключове от Microsoft Entra.', env: ['MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET'] }),

    async authStart(connection, redirectUri) {
      checkReady();
      const { state, verifier, challenge } = await newPkce();
      const url = new URL(`${login}/authorize`);
      const params = {
        client_id: clientId, response_type: 'code', redirect_uri: redirectUri, response_mode: 'query', scope: [...SIGNIN, ...(connection.access === 'read_write' ? wanted.write : wanted.read)].join(' '), state,
        code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account',
      };
      for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
      return { url: url.href, oauth_state: state, code_verifier: verifier, external: {} };
    },

    async authFinish(_connection, { code, code_verifier: verifier, redirectUri }) {
      checkReady();
      const answer = await token({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirectUri });
      const scopes = String(answer.scope ?? '').split(/\s+/).filter(Boolean).map((s) => s.replace(/^https:\/\/graph\.microsoft\.com\//i, ''));
      if (!has(scopes, wanted.read[0]) && !(wanted.covers && has(scopes, wanted.covers))) {
        throw new KapkaError('forbidden', 'the owner did not grant reading', { userMessage: `Без право за четене ${title} не може да се ползва. Опитай пак.` });
      }
      return { secret: secretOf(answer), account: accountOf(answer.id_token), scopes };
    },

    listTools: async () => structuredClone(parts.tools),

    async callTool(connection, secret, name, input, opts) {
      const tool = parts.tools.find((t) => t.name === name);
      if (!tool) throw new KapkaError('not_found', 'no such tool', { userMessage: 'Това приложение няма такъв инструмент.' });
      if (!tool.read_only && !wanted.write.every((s) => has(connection.scopes, s))) {
        throw new KapkaError('forbidden', 'the token has no right to write', { userMessage: `Връзката с ${title} е само за четене. За промени я свържи отново с право за промяна.` });
      }
      return doers[name.split('.')[1]](secret, input ?? {}, { ...opts, account: connection.account });
    },

    refresh: shareRefresh(async (_connection, secret) => {
      checkReady();
      if (!secret.refresh_token) throw signinNeeded('the access has ended and there is no refresh token');
      const next = secretOf(await token({ grant_type: 'refresh_token', refresh_token: secret.refresh_token }), secret);
      return { secret: next, ...(next.expires_at && { expires_at: next.expires_at }) };
    }),

    /** Microsoft has no address that ends the access of one app only. The key here is deleted, and the owner is told to finish it at Microsoft. */
    async revoke() {
      throw new KapkaError('adapter_unavailable', 'Microsoft cannot take back one app');
    },

    ...(poller && { poll: (_connection, secret, cursor) => poller(secret, cursor) }),
  };
}

/** @param {{clientId?:string, clientSecret?:string, tenant?:string, fetch?:typeof fetch}} opts @returns {Record<'outlook_mail'|'outlook_calendar'|'onedrive', Connector>} */
export function createMicrosoftConnectors(opts) {
  return /** @type {any} */ (Object.fromEntries(Object.keys(SCOPES).map((provider) => [provider, createMicrosoftConnector({ ...opts, provider: /** @type {any} */ (provider) })])));
}
