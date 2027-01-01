// Simulated mail, calendar, drive, contacts and home for trying Kapka without any account. Everything lives in connection.external and every answer says that it is a simulation.
import { KapkaError } from '../errors.mjs';
import { hashCanonical } from '../secrets.mjs';
import { addMs, nowIso } from '../time.mjs';
import { PROVIDERS, checkAddresses, cleanText, needText, needTime, oneLine } from './base.mjs';
import { HOME_CHANGED, homeAction, homeDevice, homeFind, homeText } from './home.mjs';
import {
  DRAFT_CHANGED, EVENT_CHANGED, FILE_CHANGED, areaParts, calendarEvent, contactsText, draftText, driveEvent, eventsText, fileText, filesText, mailEvent, mailListText, mailText,
} from './google.mjs';

/** @typedef {import('../types.mjs').Connection} Connection */
/** @typedef {import('./base.mjs').Connector} Connector */

const MARK = '(симулация) ';
const ME = 'az@example.bg';
const MAX_ITEMS = 500;
const HOUR = 3600000;
const DAY = 24 * HOUR;

/** The same data for every new connection; the times count from the day it was made. */
const SEED = {
  mail: (at) => [
    { from: 'Мария Иванова <maria@example.bg>', subject: 'Среща във вторник', text: 'Здравей,\n\nУдобно ли ти е да се видим във вторник в 10:00 в офиса? Нося новата оферта.\n\nПоздрави,\nМария', date: addMs(at, -5 * HOUR), unread: true },
    { from: 'Счетоводна къща Баланс <office@balans.example>', subject: 'Липсващи фактури за месеца', text: 'Добър ден,\n\nЛипсват ни фактурите за ток и за интернет. Моля, изпратете ги до петък.\n\nБаланс', date: addMs(at, -DAY), unread: true },
    { from: 'Петър Димитров <petar@example.bg>', subject: 'Снимките от събота', text: 'Качих снимките в общата папка. Кажи, ако не се отварят.\n\nПетър', date: addMs(at, -3 * DAY), unread: false },
  ],
  calendar: (at) => [
    { title: 'Седмична среща на екипа', start: addMs(at, DAY), end: addMs(at, DAY + HOUR), attendees: ['maria@example.bg', 'petar@example.bg'], location: 'Офисът', description: 'Преглед на задачите.', join_url: 'https://meet.example/ekip' },
    { title: 'Зъболекар', start: addMs(at, 2 * DAY + 3 * HOUR), end: addMs(at, 2 * DAY + 4 * HOUR), attendees: [], location: 'ул. „Шипка“ 10', description: '' },
  ],
  drive: (at) => [
    { name: 'Оферта за ремонт', text: '# Оферта за ремонт\n\n- Боядисване: 1200 лв.\n- Подова настилка: 2300 лв.\n\nСрок: 3 седмици.', modified: addMs(at, -2 * DAY) },
    { name: 'Списък за пътуване', text: '# За пътуването\n\n- паспорти\n- зарядни\n- билети', modified: addMs(at, -6 * DAY) },
  ],
  contacts: () => [
    { name: 'Мария Иванова', emails: ['maria@example.bg'], phones: ['+359 88 000 0001'], company: 'Пример ООД' },
    { name: 'Петър Димитров', emails: ['petar@example.bg'], phones: ['+359 88 000 0002'], company: '' },
    { name: 'Счетоводна къща Баланс', emails: ['office@balans.example'], phones: ['+359 2 000 0003'], company: 'Баланс' },
  ],
  home: () => [
    { id: 'light.hol', name: 'Лампа в хола', state: 'off', level: null },
    { id: 'light.spalnya', name: 'Лампа в спалнята', state: 'on', level: 60 },
    { id: 'climate.hol', name: 'Климатик в хола', state: 'heat', level: 21 },
    { id: 'cover.shtora', name: 'Щора в хола', state: 'open', device_class: 'blind' },
    { id: 'cover.garazh', name: 'Гаражна врата', state: 'closed', device_class: 'garage' },
    { id: 'lock.vhod', name: 'Входна врата', state: 'locked' },
    { id: 'sensor.temperatura', name: 'Температура навън', state: '4', unit: '°C' },
  ],
};

const badItem = (what) => new KapkaError('bad_request', `a wrong ${what}`, { userMessage: `Липсва или е грешно: ${what}.` });
const missing = () => new KapkaError('not_found', 'no such item', { userMessage: 'Няма такова нещо в симулацията.' });

const make = {
  mail: (i) => ({
    folder: i.folder ?? 'inbox', from: oneLine(i.from, 300), to: i.to ?? [ME], cc: i.cc ?? [], subject: oneLine(i.subject, 500), text: cleanText(i.text, 100000), date: i.date, unread: i.unread === true,
  }),
  calendar: (i) => ({
    title: oneLine(i.title, 500), start: i.start, end: i.end, attendees: i.attendees ?? [], location: oneLine(i.location, 500), description: cleanText(i.description, 8000), join_url: i.join_url ?? null, updated: i.updated,
  }),
  drive: (i) => ({ name: oneLine(i.name, 300), text: cleanText(i.text, 200000), modified: i.modified }),
  contacts: (i) => ({ name: oneLine(i.name, 200), emails: i.emails ?? [], phones: i.phones ?? [], company: oneLine(i.company, 200) }),
  home: (i) => ({ ...(i.id && { id: i.id }), name: oneLine(i.name, 200), state: oneLine(i.state, 100), device_class: i.device_class ?? null, unit: i.unit ?? null, level: i.level ?? null }),
};

/** @param {'sim_mail'|'sim_calendar'|'sim_drive'|'sim_contacts'|'sim_home'} provider @param {{store:import('../store/store.mjs').Store}} deps @returns {Connector} */
export function createSimConnector(provider, { store }) {
  const spec = PROVIDERS[provider];
  if (spec?.kind !== 'sim') throw new KapkaError('internal', `not a simulated app: ${provider}`);
  const { area, title_bg: title } = spec;
  const parts = areaParts(area, area);
  if (area === 'drive') {
    // here one app does both: the documents of the simulated drive can be edited in place
    const more = areaParts('docs', 'drive');
    parts.tools.push(...more.tools);
    parts.shortcuts = { ...parts.shortcuts, ...more.shortcuts };
  }

  /** @returns {{items:object[], seq:number}} */
  function begin(connection) {
    if (Array.isArray(connection.external?.items)) return structuredClone({ items: connection.external.items, seq: connection.external.seq ?? 0 });
    const items = SEED[area](connection.created_at).map((i, n) => named({ ...make[area]({ updated: connection.created_at, ...i }) }, n + 1));
    return { items, seq: items.length };
  }

  /** `seq` grows with every change, so poll() sees each one once. */
  const named = (item, seq) => {
    const id = item.id ?? `sim-${area}-${String(seq).padStart(4, '0')}`;
    return { ...item, id, ...(area === 'mail' && { thread_id: item.thread_id ?? id }), seq };
  };

  const load = async (connection) => begin((await store.forUser(connection.user_id).get('connections', connection.id)) ?? connection);

  /** Reads, changes and writes; two changes at the same moment do not lose each other. @template T @param {(state:{items:object[], put:(item:object) => object}) => T} work @returns {Promise<T>} */
  async function change(connection, work) {
    const own = store.forUser(connection.user_id);
    for (let tries = 0; tries < 20; tries++) {
      const row = await own.get('connections', connection.id);
      if (!row) throw missing();
      const state = begin(row);
      const put = (item) => {
        state.seq += 1;
        const next = named(item, state.seq);
        state.items = [...state.items.filter((i) => i.id !== next.id), next].slice(-MAX_ITEMS);
        return next;
      };
      const answer = await work({ items: state.items, put });
      if (await own.updateIf('connections', connection.id, { external: { ...row.external, items: state.items, seq: state.seq } }, { external: row.external })) return answer;
    }
    throw new KapkaError('conflict', 'the simulated app is busy');
  }

  const byKey = (items, key) => (key ? items.find((i) => i.key === key) : undefined);
  const find = (items, id) => items.find((i) => i.id === id) ?? (() => { throw missing(); })();
  /** Every word must be there; "from:maria" is looked for as "maria". */
  const fits = (query, text) => String(query ?? '').toLowerCase().split(/\s+/).map((w) => w.replace(/^[a-z]+:/, '').replace(/["()]/g, '')).filter(Boolean).every((w) => text.toLowerCase().includes(w));

  const briefMail = (m) => ({ message_id: m.id, thread_id: m.thread_id, from: m.from, to: m.to.join(', '), subject: m.subject, date: m.date, unread: m.unread, snippet: m.text.replace(/\s+/g, ' ').slice(0, 200) });
  const readEvent = (e) => ({
    event_id: e.id, title: e.title, start: e.start, end: e.end, all_day: false, attendees: e.attendees.map((email) => ({ email, name: null, status: 'needsAction', self: false })), organizer: ME,
    location: e.location || null, description: e.description || null, join_url: e.join_url, status: 'confirmed', version: String(e.seq), updated: e.updated, guests_hidden: false,
  });
  const readFile = (f) => ({ file_id: f.id, name: f.name, mime: 'text/markdown', size: f.text.length, modified: f.modified, version: String(f.seq), link: null, shared: f.shared === true });
  const readDevice = (d) => homeDevice(d);
  /** One change in a text, the same three ways as in Google Docs. */
  function changed(file, input) {
    if (input.range !== undefined) throw new KapkaError('bad_request', 'no tables here', { userMessage: 'В симулацията няма таблици, само документи.' });
    const text = needText(input.text, 'нов текст', 50000);
    const { mode = 'append' } = input;
    if (mode === 'append') return { mode, old: '', text, whole: `${file.text}\n${text}` };
    const old = needText(input.find, 'старият текст', 5000);
    const at = file.text.indexOf(old);
    if (at < 0) throw new KapkaError('not_found', 'the old text is not there', { userMessage: 'Този текст го няма в документа. Прочети го отново и дай точните думи.' });
    if (file.text.indexOf(old, at + 1) >= 0) throw new KapkaError('bad_request', 'the old text is there more than once', { userMessage: 'Този текст се среща повече от веднъж. Дай по-дълъг откъс.' });
    return { mode, old, text, whole: file.text.slice(0, at) + (mode === 'after' ? old : '') + text + file.text.slice(at + old.length) };
  }
  const draftHash = ({ to, cc, subject, text }) => hashCanonical({ to, cc, subject, text });

  function letter(items, input) {
    const [to, cc] = [checkAddresses(input.to), checkAddresses(input.cc)];
    if (!to.length) throw new KapkaError('bad_request', 'no recipient', { userMessage: 'Няма получател.' });
    const old = input.reply_to_message_id ? find(items, input.reply_to_message_id) : null;
    const subject = input.subject?.trim() ? input.subject : old ? old.subject.replace(/^(?!re:)/i, 'Re: ') : '';
    return { ...make.mail({ from: ME, to, cc, subject, text: needText(input.body_md, 'текст на писмото'), date: nowIso() }), ...(old && { thread_id: old.thread_id }) };
  }

  const doers = {
    mail: {
      async search(connection, input) {
        const since = input.newer_than_days ? addMs(nowIso(), -input.newer_than_days * DAY) : '';
        const found = (await load(connection)).items.filter((m) => m.folder !== 'draft' && m.date >= since && fits(input.query, [m.from, ...m.to, m.subject, m.text].join(' '))).sort((a, b) => (a.date < b.date ? 1 : -1));
        const items = found.slice(0, input.max ?? 20).map(briefMail);
        return { text: mailListText(items, found.length > items.length), data: { items } };
      },
      async read(connection, input) {
        if (Boolean(input.message_id) === Boolean(input.thread_id)) throw new KapkaError('bad_request', 'give message_id or thread_id', { userMessage: 'Трябва точно едно от двете: писмо или разговор.' });
        const found = (await load(connection)).items.filter((m) => m.folder !== 'draft' && (input.message_id ? m.id === input.message_id : m.thread_id === input.thread_id));
        if (!found.length) throw missing();
        const items = found.map((m) => ({ ...briefMail(m), cc: m.cc.join(', '), reply_to: m.from, text: m.text, files: [] }));
        return { text: mailText(items), data: { items: items.map((m) => ({ ...m, text: m.text.slice(0, 2000) })) } };
      },
      async draft(connection, input, key) {
        const draft = await change(connection, ({ items, put }) => byKey(items, key) ?? put({ ...letter(items, input), folder: 'draft', key }));
        return { text: `Черновата е записана. draft_id: ${draft.id}`, data: { draft_id: draft.id, message_id: draft.id } };
      },
      async draft_read(connection, input) {
        const d = find((await load(connection)).items.filter((m) => m.folder === 'draft'), input.draft_id);
        const draft = { to: d.to, cc: d.cc, bcc: [], subject: d.subject, text: d.text, files: [], hash: await draftHash(d) };
        return { text: draftText(draft), data: draft };
      },
      async send(connection, input, key) {
        const sent = await change(connection, async ({ items, put }) => {
          const done = byKey(items, `sent:${key}`);
          if (done) return done;
          if (!input.draft_id) return put({ ...letter(items, input), folder: 'sent', key: `sent:${key}` });
          const draft = find(items.filter((m) => m.folder === 'draft'), input.draft_id);
          if (!input.expected_hash || (await draftHash(draft)) !== input.expected_hash) return null;
          return put({ ...draft, folder: 'sent', date: nowIso(), key: `sent:${key}` });
        });
        if (!sent) return DRAFT_CHANGED;
        return { text: 'Писмото е отбелязано като изпратено, но никъде не е отишло.', data: { message_id: sent.id, thread_id: sent.thread_id } };
      },
    },
    calendar: {
      async list(connection, input) {
        const { items: all } = await load(connection);
        if (input.event_id) {
          const event = readEvent(find(all, input.event_id));
          return { text: eventsText([event], false), data: { items: [event] } };
        }
        const [from, to] = [needTime(input.from, 'начало'), needTime(input.to, 'край')];
        const items = all.filter((e) => e.end > from && e.start < to && fits(input.query, `${e.title} ${e.location} ${e.description}`)).sort((a, b) => (a.start < b.start ? -1 : 1)).map(readEvent);
        return { text: eventsText(items, false), data: { items } };
      },
      async create(connection, input, key) {
        const fields = eventFields(input);
        const event = readEvent(await change(connection, ({ items, put }) => byKey(items, key) ?? put({ ...fields, key })));
        return { text: `Събитието е записано. Покани не са изпращани. ${eventsText([event], false)}`, data: { items: [event] } };
      },
      async update(connection, input) {
        const saved = await change(connection, ({ items, put }) => {
          const old = find(items, input.event_id);
          if (input.expected_version !== undefined && String(old.seq) !== input.expected_version) return null;
          return put({ ...old, ...eventFields({ ...old, ...input }) });
        });
        if (!saved) return EVENT_CHANGED;
        return { text: `Събитието е променено. ${eventsText([readEvent(saved)], false)}`, data: { items: [readEvent(saved)] } };
      },
    },
    drive: {
      async search(connection, input) {
        needText(input.query, 'какво да търся', 300);
        const found = (await load(connection)).items.filter((f) => fits(input.query, `${f.name} ${f.text}`)).sort((a, b) => (a.modified < b.modified ? 1 : -1));
        const items = found.slice(0, input.max ?? 20).map(readFile);
        return { text: filesText(items, found.length > items.length), data: { items } };
      },
      async read(connection, input) {
        const f = find((await load(connection)).items, input.file_id);
        return input.details_only ? { text: filesText([readFile(f)], false), data: { file: readFile(f) } } : fileText(readFile(f), f.text, input.max_chars ?? 25000);
      },
      async write(connection, input, key) {
        const saved = await change(connection, ({ items, put }) => {
          const done = byKey(items, key);
          if (done) return done;
          const old = input.file_id ? find(items, input.file_id) : null;
          if (old && input.expected_version !== undefined && String(old.seq) !== input.expected_version) return null;
          const name = input.name ?? old?.name;
          return put({ ...old, ...make.drive({ name: needText(name, 'име на документа', 300), text: needText(input.content_md, 'съдържание'), modified: nowIso() }), key });
        });
        if (!saved) return FILE_CHANGED;
        return { text: `Документът е записан. ${filesText([readFile(saved)], false)}`, data: { file: readFile(saved) } };
      },
      async state(connection, input) {
        const f = find((await load(connection)).items, input.file_id);
        const { mode, old, text } = changed(f, input);
        return { text: `„${f.name}“`, data: { kind: 'document', name: f.name, mode, old, text, version: String(f.seq) } };
      },
      async edit(connection, input, key) {
        const saved = await change(connection, ({ items, put }) => {
          const done = byKey(items, key);
          if (done) return done;
          const f = find(items, input.file_id);
          return String(f.seq) === input.expected_version ? put({ ...f, text: changed(f, input).whole, modified: nowIso(), key }) : null;
        });
        return saved ? { text: `Документът е променен: „${saved.name}“.`, data: { file_id: saved.id, name: saved.name } } : FILE_CHANGED;
      },
    },
    contacts: {
      async search(connection, input) {
        const found = (await load(connection)).items.filter((c) => fits(input.query, [c.name, ...c.emails, ...c.phones, c.company].join(' '))).slice(0, input.max ?? 10);
        const items = found.map(({ name, emails, phones, company }) => ({ name, emails, phones, company: company || null }));
        return { text: contactsText(items), data: { items } };
      },
    },
    home: {
      async list(connection, input) {
        const { items, more } = homeFind((await load(connection)).items.map(readDevice), input.query);
        return { text: homeText(items, more), data: { items } };
      },
      async state(connection, input) {
        const device = readDevice(find((await load(connection)).items, input.device_id));
        return { text: homeText([device]), data: { device } };
      },
      async control(connection, input) {
        const saved = await change(connection, ({ items, put }) => {
          const old = find(items, input.device_id);
          if (input.expected_state !== undefined && old.state !== input.expected_state) return null;
          homeAction(readDevice(old), input.action, input.value);
          const state = { on: 'on', off: 'off', brightness: 'on', temperature: old.state, open: 'open', close: 'closed', stop: old.state, lock: 'locked', unlock: 'unlocked' }[input.action];
          return put({ ...old, state, ...(input.value !== undefined && { level: input.value }) });
        });
        if (!saved) return HOME_CHANGED;
        return { text: `Никое истинско устройство не е пипнато. Състояние: ${homeText([readDevice(saved)]).slice(2)}`, data: { device: readDevice(saved) } };
      },
    },
  }[area];

  function eventFields(input) {
    const [start, end] = [needTime(input.start, 'начало'), needTime(input.end, 'край')];
    if (end <= start) throw new KapkaError('bad_request', 'the end is before the start', { userMessage: 'Краят трябва да е след началото.' });
    return make.calendar({ ...input, title: needText(input.title, 'заглавие', 500), start, end, attendees: checkAddresses(input.attendees), updated: nowIso() });
  }

  const OPS = {
    add_mail: ['mail', (i) => ({ from: needText(i.from ?? 'Мария Иванова <maria@example.bg>', 'подател', 300), subject: needText(i.subject, 'тема', 500), text: needText(i.text ?? i.body ?? i.body_md ?? i.subject, 'текст', 100000), date: i.date ? needTime(i.date, 'дата') : nowIso(), unread: true })],
    add_event: ['calendar', (i) => {
      const start = needTime(i.start, 'начало');
      return eventFields({ ...i, start, end: i.end ?? addMs(start, HOUR), join_url: null });
    }],
    add_file: ['drive', (i) => ({ name: needText(i.name, 'име', 300), text: needText(i.text ?? i.content_md ?? i.content, 'съдържание'), modified: nowIso() })],
    add_contact: ['contacts', (i) => ({ name: needText(i.name, 'име', 200), emails: i.email ? checkAddresses([i.email]) : [], phones: i.phone ? [oneLine(needText(i.phone, 'телефон', 60), 60)] : [] })],
    add_device: ['home', (i) => {
      const [kind, state] = { light: ['light', 'off'], switch: ['switch', 'off'], lock: ['lock', 'locked'], door: ['cover', 'closed'] }[i.kind ?? 'light'] ?? (() => { throw badItem('вид устройство'); })();
      return { id: `${kind}.proba_${crypto.randomUUID().slice(0, 8)}`, name: needText(i.name, 'име', 200), state, ...(i.kind === 'door' && { device_class: 'door' }) };
    }],
  };

  const events = {
    mail: (items) => items.filter((m) => m.folder === 'inbox').map((m) => mailEvent(briefMail(m))),
    calendar: (items) => items.map((e) => calendarEvent(readEvent(e))),
    drive: (items) => items.map((f) => driveEvent(readFile(f), f.modified, false)),
    contacts: () => [],
    home: () => [],
  }[area];

  return {
    provider,
    own_tools: true,
    supported_events: parts.supported_events,
    shortcuts: parts.shortcuts,
    status: () => ({ status: 'симулация', name: title, kind: 'connector', detail: 'Измислени данни за проба. Нищо не излиза навън.' }),

    async authStart() {
      throw new KapkaError('invalid_state', 'a simulated app has no sign-in', { userMessage: 'Симулираното приложение не иска вход.' });
    },
    async authFinish() {
      throw new KapkaError('invalid_state', 'a simulated app has no sign-in', { userMessage: 'Симулираното приложение не иска вход.' });
    },

    listTools: async () => structuredClone(parts.tools),

    async callTool(connection, _secret, name, input, { signal, idempotency_key: key } = {}) {
      signal?.throwIfAborted();
      if (!parts.tools.some((t) => t.name === name)) throw new KapkaError('not_found', 'no such tool', { userMessage: 'Това приложение няма такъв инструмент.' });
      const answer = await doers[name.split('.')[1]](connection, input ?? {}, key);
      return { ok: true, ...answer, text: MARK + answer.text, ...(answer.data && { data: { ...answer.data, simulated: true } }) };
    },

    async poll(connection, _secret, cursor) {
      const { items, seq } = await load(connection);
      if (cursor === null) return { cursor: String(seq), events: [] };
      const fresh = items.filter((i) => i.seq > (Number(cursor) || 0)).sort((a, b) => a.seq - b.seq);
      return { cursor: String(Math.max(seq, Number(cursor) || 0)), events: events(fresh).map((e) => ({ ...e, summary: MARK + e.summary })) };
    },

    async addItem(connection, op, item) {
      const [forArea, read] = Object.hasOwn(OPS, op) ? OPS[op] : [];
      if (forArea !== area) throw new KapkaError('bad_request', 'this app has no such operation', { userMessage: 'Това не може да се добави в тази симулация.' });
      if (item === null || typeof item !== 'object' || Array.isArray(item)) throw badItem('съдържание');
      const ready = make[area](read(item));
      await change(connection, ({ put }) => put(area === 'calendar' ? { ...ready, updated: nowIso() } : ready));
    },
  };
}
