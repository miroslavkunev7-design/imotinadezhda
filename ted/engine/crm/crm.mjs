// Работата на Тед в CRM: намира, чете, записва, трие, изпраща и пуска действията. Говори с базата само през gateway, затова се изпробва и без мрежа.
import { KapkaError } from '../errors.mjs';
import { ACTIONS } from './actions.mjs';
import { applySet, bad, changes, checkSet, clip, dataOf, day, digits, dropsFiles, fullRow, gentle, loses, low, namesIn, nextCode, search, shortRow, show, valueOf, realNumber } from './logic.mjs';
import { describeKind, EVENT_TYPES, fieldOf, KINDS, nameFieldOf } from './kinds.mjs';

const MAIL_LIGHT = 'id,created_at,updated_at,folder:data->>folder,read:data->>read,answered:data->>answered,subject:data->>subject,from:data->>from,from_name:data->>from_name,to:data->to,cc:data->cc,at:data->>at,attachments:data->attachments,client_id:data->>client_id,prop_id:data->>prop_id,deal_id:data->>deal_id';
const FULL = 'id,data,created_at,updated_at';
const OWN_ACTIONS = Object.freeze({
  'mail.sync': { class: 'write', about: 'Взима новите писма от общата поща на агенцията.', input: '{}' },
  'chats.mark_read': { class: 'write', about: 'Отбелязва разговор в CRM Чат като прочетен.', input: '{id}' },
  'facebook.post': { class: 'send', about: 'Публикува имот със снимките му на Facebook страницата на агенцията. force=true публикува пак, ако вече е публикуван.', input: '{id: id на имота, force?}', slow: true },
  'facebook.remove': { class: 'delete', about: 'Изтрива публикацията на имот от Facebook страницата.', input: '{id: id на имота}' },
  'deal_card.open': { class: 'read', about: 'Отваря картата на сделката при клиент: карти, задачи, срокове, съобщения. Без deal отваря последната.', input: '{client: id, deal?: id}' },
  'deal_card.do': { class: 'write', about: 'Променя картата на сделката: create_interactive_card{node}, add_card_section{parent,node}, add_card_component{parent,node}, update_card_component{id,patch}, move_card_component{id,index,parent?}, remove_card_component{id}, set_checkbox_status{id,done}, set_task_status{id,state}, set_deadline{id,due,time?,remind?}, create_reminder{id,due,time?}, add_card_note{parent,text,label?}, create_monthly_checklist{id,start,count}, create_yearly_checklist{id,start,count}, duplicate_card_structure{id,label?}, save_card_template{id,label?}, undo_card_change{}, redo_card_change{}, chat{text}.', input: '{client: id, deal: id, tool, args: {}}' },
  'favourites.list': { class: 'read', about: 'Любимите имоти и брокери.', input: '{}' },
  'favourites.set': { class: 'write', about: 'Слага или маха имот или брокер от любимите.', input: '{kind: property|broker, id, on: true|false}' },
  'client_docs.read': { class: 'read', about: 'Страницата с нужните документи на клиент: данни за кредита, избрани редове, доходи, бележки.', input: '{client: id}' },
  'client_docs.save': { class: 'write', about: 'Променя страницата с нужните документи на клиент. Останалото се пази.', input: '{client: id, set: {loan?, income?, notes?, chosenRows?, custom?}}' },
});
/** Действията, които си имат по-точен път: същите правила като страниците на CRM. */
const INSTEAD = Object.freeze({
  'clients.search': 'crm_find kind=client', 'clients.get': 'crm_read kind=client', 'clients.create': 'crm_save kind=client', 'clients.update': 'crm_save kind=client', 'clients.add_note': 'crm_save kind=activity с client_id и text', 'clients.delete': 'crm_delete kind=client',
  'properties.search': 'crm_find kind=property', 'properties.create': 'crm_save kind=property', 'properties.update': 'crm_save kind=property', 'properties.set_status': 'crm_save kind=property със set {status}',
  'calendar.list': 'crm_find kind=event', 'calendar.create': 'crm_save kind=event', 'calendar.update': 'crm_save kind=event', 'calendar.done': 'crm_save kind=event със set {done: true}', 'calendar.assign': 'crm_save kind=event със set {broker_id}', 'calendar.delete': 'crm_delete kind=event',
  'deals.list': 'crm_find kind=deal', 'deals.create': 'crm_save kind=deal', 'deals.update': 'crm_save kind=deal', 'companies.create': 'crm_save kind=company', 'rentals.create': 'crm_save kind=rental', 'rentals.update': 'crm_save kind=rental',
  'email.preview': 'crm_send', 'email.send': 'crm_send', 'mail.list': 'crm_find kind=mail', 'mail.read': 'crm_read kind=mail', 'chats.list': 'crm_find kind=chat',
  'inquiries.list': 'crm_find kind=inquiry', 'collected.list': 'crm_find kind=listing', 'rentals.list': 'crm_find kind=rental', 'companies.search': 'crm_find kind=company', 'brokers.list': 'crm_find kind=broker', 'documents.list': 'crm_find kind=document', 'documents.find': 'crm_find kind=document',
  'files.attach': 'crm_file_put', 'documents.attach': 'crm_file_put', 'documents.download_link': 'crm_file_get',
});
const CARD_TOOLS = new Set('create_interactive_card add_card_section add_subsection add_card_component update_card_component move_card_component remove_card_component set_checkbox_status set_task_status set_deadline create_reminder add_card_note create_monthly_checklist create_yearly_checklist duplicate_card_structure save_card_template undo_card_change redo_card_change chat'.split(' '));
const WHERE = Object.freeze({ client: 'клиента', property: 'имота', deal: 'сделката', rental: 'наема', general: 'общите документи' });
/** Така сървърът на CRM крива телефони, пътища и сметки в отговорите си. */
const MASKED = /\[(?:EGN|CARD|IBAN|JWT)\]/;
const OWNER_FROM = { ownerPhone: 'phone', ownerEmail: 'email', ownerEgn: 'egn', ownerIdNo: 'idNo', ownerIdDate: 'idDate', ownerIdIssuer: 'idIssuer', ownerAddr: 'address', ownerIban: 'ownerIban' };
const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/;
const asciiName = (name) => {
  const map = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sht', ъ: 'a', ь: 'y', ю: 'yu', я: 'ya' };
  return [...String(name)].map((c) => { const l = map[c.toLowerCase()]; return l === undefined ? c : c === c.toLowerCase() ? l : l.toUpperCase(); }).join('').replace(/[^\w.-]+/g, '_').slice(-80) || 'file';
};
const missing = (kind, id) => new KapkaError('not_found', 'crm: no such record', { userMessage: `Няма ${KINDS[kind].bg} с номер ${clip(id, 60)} или нямаш права да го видиш. Намери го с crm_find.` });
const nameOf = (kind, row) => `${KINDS[kind].bg} „${clip(row[KINDS[kind].title] || row.code || row.id, 80)}“`;

/** @param {object} gw gateway: виж js/crm.js */
export function createCrm(gw) {
  const toRow = (kind, raw) => {
    const row = { ...(raw.data ?? Object.fromEntries(Object.entries(raw).filter(([k]) => !['created_at', 'updated_at'].includes(k)))), id: raw.id, _created: raw.created_at, _updated: raw.updated_at };
    for (const col of KINDS[kind].columns ?? []) if (raw[col] !== undefined && raw[col] !== null) row[col] = raw[col];
    if (kind === 'mail') for (const k of ['read', 'answered']) row[k] = row[k] === true || row[k] === 'true';
    row._raw = raw.data ?? null;
    return row;
  };
  const columnsOf = (kind) => (kind === 'chat' ? 'id,platform,ext_id,data,last_at' : FULL);
  const all = async (kind, opts = {}) => {
    const raws = await gw.rows(KINDS[kind].table, { columns: kind === 'mail' ? MAIL_LIGHT : columnsOf(kind), ...(kind === 'mail' && { order: 'created_at', limit: 1500 }), ...(kind === 'chat' && { order: 'last_at', limit: 1000 }), ...opts });
    return raws.map((r) => toRow(kind, r));
  };
  async function one(kind, id) {
    const raw = await gw.row(KINDS[kind].table, String(id), columnsOf(kind));
    if (!raw || KINDS[kind].hide?.({ id: raw.id })) throw missing(kind, id);
    return toRow(kind, raw);
  }
  /** По номер, по код (P-1043) или по име, ако е само един такъв. */
  async function locate(kind, ref, { loose = false } = {}) {
    const text = String(ref ?? '').trim();
    if (!text) throw bad(`Кой ${KINDS[kind].bg}? Намери го с crm_find.`);
    const raw = /^[\w-]{1,80}$/.test(text) ? await gw.row(KINDS[kind].table, text, columnsOf(kind)) : null;
    if (raw && !KINDS[kind].hide?.({ id: raw.id })) return toRow(kind, raw);
    const rows = (await all(kind)).filter((r) => !KINDS[kind].hide?.(r));
    const title = KINDS[kind].title;
    const flat = (s) => low(s).replace(/\s+/g, ' ').trim();
    const phone = /^[\d\s+()/-]+$/.test(text) && digits(text).length >= 8 ? digits(text) : null;
    const exact = rows.filter((r) => flat(r[title]) === flat(text) || (r.code && low(r.code) === low(text)) || (phone && digits(r.phone) === phone));
    const near = exact.length ? exact : search(kind, rows, { text }, gw.now()).rows;
    // списъкът с писма е без съдържанието им, затова се взима целият запис
    if (near.length === 1 && (exact.length || loose)) return one(kind, near[0].id);
    if (!near.length) throw missing(kind, text);
    const names = near.slice(0, 6).map((r) => (KINDS[kind].outside ? `[${r.id}]` : shortRow(kind, r, gw.now()))).join('\n');
    if (!exact.length) throw bad(`Няма точно такъв ${KINDS[kind].bg}: „${clip(text, 60)}“. Близки са тези; ако е някой от тях, повтори с номера му от [ ], иначе питай:\n${names}`);
    throw bad(`Има ${near.length} ${KINDS[kind].many} за „${clip(text, 60)}“. Питай кой е:\n${names}`);
  }

  async function find({ kind, text, where, sort, limit = 8, offset = 0, sum }) {
    let rows = await all(kind);
    if (kind === 'mail' && text?.trim()) {
      const have = new Set(rows.map((r) => r.id));
      const inside = await gw.rows(KINDS.mail.table, { columns: MAIL_LIGHT, order: 'created_at', limit: 60, ilike: ['data->>text', text.trim()] });
      const found = new Set(inside.map((r) => r.id));
      rows = [...rows, ...inside.filter((r) => !have.has(r.id)).map((r) => toRow('mail', r))].map((r) => (found.has(r.id) ? { ...r, text } : r));
    }
    const ids = new Map();
    const flat = (s) => low(s).replace(/\s+/g, ' ').trim();
    for (const { other, name } of namesIn(kind, where)) ids.set(`${other}:${low(name)}`, (await all(other)).filter((r) => r.id === name || flat(r[KINDS[other].title]) === flat(name) || (r.code && low(r.code) === low(name))).map((r) => r.id));
    const got = search(kind, rows, { text, where, sort, ids }, gw.now());
    const shown = got.rows.slice(offset, offset + limit);
    const lines = [`Намерени: ${got.total} ${got.total === 1 ? KINDS[kind].bg : KINDS[kind].many}.${got.loose && text ? ' Няма точно съвпадение, показани са близките.' : ''}${kind === 'mail' && rows.length >= 1500 ? ' Гледани са последните 1500 писма.' : ''}`];
    if (sum) {
      const field = Object.hasOwn(KINDS[kind].fields, sum) || ['comm_total', 'comm_gross', 'paid'].includes(sum) ? sum : null;
      if (!field) throw bad(`Полето „${clip(sum, 40)}“ не може да се събере.`);
      const values = got.rows.map((r) => realNumber(valueOf(kind, r, field, gw.now()))).filter((v) => v !== null);
      lines.push(`Сбор на ${field}: ${Math.round(values.reduce((a, b) => a + b, 0) * 100) / 100} (от ${values.length} записа с това число).`);
    }
    let size = lines.join('\n').length;
    let count = 0;
    for (const row of shown) {
      const line = shortRow(kind, row, gw.now());
      if (size + line.length > 3300) break;
      lines.push(line);
      size += line.length;
      count += 1;
    }
    const left = got.total - offset - count;
    if (left > 0) lines.push(`Още ${left}. За следващите повтори същото с offset=${offset + count}.`);
    lines.push(...got.notes);
    return { text: lines.join('\n'), rows: got.rows, total: got.total, outside: KINDS[kind].outside === true };
  }

  async function read({ kind, id }) {
    const row = await locate(kind, id, { loose: true });
    const parts = [`${nameOf(kind, row)} [${row.id}]`, fullRow(kind, row)];
    let outside = KINDS[kind].outside === true;
    const related = async (other, column, value) => {
      const rows = (await all(other, { eq: [`data->>${column}`, value] })).sort((a, b) => String(b.date ?? b.at ?? b._created).localeCompare(String(a.date ?? a.at ?? a._created)));
      if (rows.length && KINDS[other].outside) outside = true;
      if (rows.length) parts.push(`\n${KINDS[other].many.toLocaleUpperCase('bg').slice(0, 1)}${KINDS[other].many.slice(1)} (${rows.length}):\n${rows.slice(0, 6).map((r) => shortRow(other, r, gw.now())).join('\n')}`);
    };
    if (kind === 'client') for (const other of ['deal', 'event', 'document', 'activity']) await related(other, 'client_id', row.id);
    if (kind === 'property') {
      await related('deal', 'prop_id', row.id);
      await related('event', 'prop_id', row.id);
      if (row.status === 'Публикуван') parts.push(`\nНа сайта: https://imotinadezhda.bg/mobile/ilj.html#/property/${encodeURIComponent(row.id)}`);
    }
    if (kind === 'deal') await related('document', 'deal_id', row.id);
    if (kind === 'chat') {
      const messages = await gw.rows('nd_chat_msgs', { columns: 'id,data,at', eq: ['chat_id', row.id], order: 'at', limit: 20 });
      parts.push(`\nПоследни съобщения:\n${messages.reverse().map((m) => `${String(m.at).slice(0, 16).replace('T', ' ')} ${m.data?.dir === 'out' ? 'Ние' : 'Човекът'}: ${clip(m.data?.text || '(файл)', 300)}`).join('\n')}`);
      outside = true;
    }
    return { text: clipLines(parts.join('\n'), 3800), row, outside };
  }

  // ---------- записване ----------

  /** Свързаните записи: номерът се проверява, а името се попълва от самия запис. */
  async function link(kind, patch, before) {
    const notes = [];
    const fields = KINDS[kind].fields;
    // написано е само името: търси се записът с точно това име, за да не остане връзката към друг човек
    for (const field of Object.values(fields).filter((f) => f.type === 'r')) {
      const name = nameFieldOf(kind, field.key);
      if (!name || !fields[name] || !patch[name] || Object.hasOwn(patch, field.key) || low(patch[name]).trim() === low(before?.[name]).trim()) continue;
      const wanted = low(patch[name]).split(' · ')[0].replace(/\s+/g, ' ').trim();
      const spec = KINDS[field.options[0]];
      const hits = (await all(field.options[0])).filter((r) => low(r[spec.title]).replace(/\s+/g, ' ').trim() === wanted || (r.code && low(r.code) === wanted));
      if (hits.length > 1) throw bad(`Има ${hits.length} ${spec.many} „${clip(patch[name], 60)}“. Питай кой е и дай ${field.key}:\n${hits.slice(0, 6).map((r) => shortRow(field.options[0], r, gw.now())).join('\n')}`);
      const [hit] = hits;
      const phone = digits(patch.ownerPhone ?? patch.phone ?? patch.fields?.client_phone);
      const differ = (a, b) => Boolean(a) && Boolean(b) && low(a).trim() !== low(b).trim();
      if (hit && field.options[0] === 'client' && (differ(phone, digits(hit.phone)) || differ(patch.ownerEmail, hit.email) || differ(patch.ownerEgn, hit.egn))) throw bad(`В CRM има ${nameOf('client', hit)} [${hit.id}], но с друг телефон, имейл или ЕГН. Ако е същият човек, дай ${field.key}=${hit.id}. Ако е друг със същото име, първо го запиши с crm_save kind=client и дай неговия номер. Ако не е ясно, питай.`);
      if (hits.length) {
        patch[field.key] = hits[0].id;
        delete patch[name];
      } else {
        if (before?.[field.key]) patch[field.key] = '';
        if (field.key === 'broker_id') patch.__free = true;
        notes.push(`„${clip(patch[name], 60)}“ не е свързан със запис в CRM: няма ${spec.bg} с точно това име.`);
      }
    }
    for (const [key, value] of Object.entries(patch)) {
      if (key.startsWith('__')) continue;
      const field = fields[key];
      if (field.type !== 'r') continue;
      const other = field.options[0];
      const companion = nameFieldOf(kind, key);
      if (!value) {
        if (companion && fields[companion] && !patch[companion]) patch[companion] = '';
        if (key === 'broker_id') patch.__free = true;
        continue;
      }
      const row = await locate(other, value);
      patch[key] = row.id;
      if (companion && fields[companion] && !patch[companion]) patch[companion] = key === 'propertyId' ? row.code ?? '' : other === 'property' ? [row.code, row.title].filter(Boolean).join(' · ') : row[KINDS[other].title];
      if (key === 'owner_id') patch.__owner = row;
      if (key === 'broker_id') {
        patch.__broker = row;
        if (!row.user_id) notes.push(`${row.name} няма вход в CRM и няма да види ангажимента в своя календар.`);
      }
    }
    if (kind === 'property') await owner(patch, before, fields, notes);
    return notes;
  }
  /** Телефонът, ЕГН и сметката вървят с човека: старите не остават под новото име, защото влизат в договорите. */
  async function owner(patch, before, fields, notes) {
    const row = patch.__owner ?? null;
    if (!row && !Object.hasOwn(patch, 'owner_id') && !Object.hasOwn(patch, 'client')) return;
    const same = (a, b) => low(a).replace(/\s+/g, ' ').trim() === low(b).replace(/\s+/g, ' ').trim();
    const other = Boolean(before) && (row && before.owner_id ? row.id !== before.owner_id : Boolean(before.client || before.owner_id) && !same(patch.client ?? before.client, before.client));
    const old = before?.owner_id ? (await all('client')).find((r) => r.id === before.owner_id) : null;
    const flat = (mine, v) => (mine === 'ownerPhone' ? digits(v) : low(v).replace(/\s+/g, ' ').trim());
    const gone = [];
    for (const [mine, his] of Object.entries(OWNER_FROM)) {
      if (!fields[mine] || Object.hasOwn(patch, mine)) continue;
      if (row?.[his] && (!before || other || row.id !== before.owner_id)) patch[mine] = row[his];
      else if (other && before[mine]) patch[mine] = fields[mine].type === 'd' ? null : '';
      if (!Object.hasOwn(patch, mine) || !before?.[mine] || flat(mine, patch[mine]) === flat(mine, before[mine])) continue;
      gone.push(fields[mine].label);
      if (flat(mine, old?.[his]) !== flat(mine, before[mine])) patch.__lost = true; // стояло е само тук, затова се пита
    }
    if (gone.length) notes.push(`Сменени или махнати са данните на предишния собственик: ${gone.join(', ')}. Ако човекът е същият, запиши ги пак.`);
  }

  async function planOne(kind, before, given, more) {
    if (MASKED.test(JSON.stringify(given))) throw bad('В данните има [EGN], [CARD] или [IBAN]: така сървърът скрива истинската стойност. Прочети я с crm_read и дай истинската.');
    const { set, asks: drops } = gentle(kind, before, given);
    const patch = checkSet(kind, set);
    if (kind === 'mail' && before && !before._raw) throw bad('Писмото не е прочетено цялото. Дай номера му от crm_find.');
    const notes = await link(kind, patch, before);
    const broker = patch.__broker;
    const free = patch.__free;
    const lost = patch.__lost === true;
    for (const key of ['__owner', '__lost']) delete patch[key];
    delete patch.__broker;
    delete patch.__free;
    if (before && kind === 'event' && (/^nddw/.test(before.id) || before.dw_deal || before.dw_task)) throw bad('Този ангажимент идва от картата на сделката. Промени го с crm_do deal_card.do.');
    const { next, fb } = applySet(kind, before, patch, gw.now());
    if (broker) Object.assign(next, broker.user_id ? { assignee: broker.user_id, assignee_name: broker.name } : { assignee: undefined, assignee_name: undefined });
    if (free) Object.assign(next, { assignee: undefined, assignee_name: undefined });
    if (kind === 'property' && !before) {
      next.code = nextCode(await all('property'));
      if (!next.broker) next.broker = (await all('broker')).find((b) => b.user_id && b.user_id === gw.user()?.id)?.id ?? '';
      next.pics = [];
      next.docs = [];
    }
    if (kind === 'rental' && next.files === undefined) next.files = [];
    const lines = changes(kind, before, next);
    const unveil = before && kind === 'property' && before.exclusive && patch.exclusive === false ? next.pics ?? [] : [];
    return { before, next, fb, lines, notes, unveil, goesPublic: kind === 'property' && next.status === 'Публикуван' && before?.status !== 'Публикуван', asks: drops || lost || dropsFiles(before, next) || loses(kind, before, patch) || (KINDS[kind].asks ?? []).some((key) => before && JSON.stringify(before[key] ?? '') !== JSON.stringify(next[key] ?? '') && !(!before[key] && !next[key])), ...more };
  }

  /** Какво точно ще се запише. Нищо не се променя. */
  async function planSave({ kind, id, ids, set, restore }) {
    const spec = KINDS[kind];
    if (restore) {
      const bin = gw.trash.list();
      const asked = low(restore).trim();
      const hits = bin.filter((e) => e.key === restore);
      if (!hits.length) hits.push(...(/^последн|^last$/.test(asked) ? bin.slice(0, 1) : bin.filter((e) => e.row.id === restore || low(e.row.code) === asked || low(e.row[KINDS[e.kind].title]).trim() === asked)));
      if (hits.length !== 1) throw bad(bin.length ? `${hits.length ? 'Има няколко такива' : 'Няма такъв изтрит запис'}. Могат да се върнат (restore = ключа отпред):\n${bin.slice(0, 10).map((e) => `${e.key}: ${nameOf(e.kind, e.row)}, изтрит ${String(e.at).slice(0, 16).replace('T', ' ')}`).join('\n')}` : 'В този браузър няма изтрити от Тед записи за връщане.');
      const [kept] = hits;
      restore = kept.key;
      if (await gw.row(KINDS[kept.kind].table, kept.row.id, 'id')) throw bad('Записът вече е върнат.');
      return { kind: kept.kind, restore, items: [{ before: null, next: kept.row, lines: [nameOf(kept.kind, kept.row)], notes: kept.files ? ['Файловете му са изтрити и не се връщат.'] : [], fb: null, unveil: [], goesPublic: kept.kind === 'property' && kept.row.status === 'Публикуван', asks: false }] };
    }
    if (spec.readOnly) throw bad(spec.readOnly);
    if (!set || !Object.keys(set).length) throw bad(`Какво да се запише? ${describeKind(kind)}`);
    const wanted = [...new Set([...(ids ?? []), ...(id ? [id] : [])])];
    if (!wanted.length) {
      if (spec.noCreate) throw bad(spec.noCreate);
      return { kind, items: [await planOne(kind, null, set, { twin: await twinOf(kind, set) })] };
    }
    if (spec.appendOnly) throw bad(spec.appendOnly);
    const items = [];
    for (const ref of wanted) items.push(await planOne(kind, await locate(kind, ref), set));
    return { kind, items };
  }
  /** Същият човек или същата компания вече е записана. */
  async function twinOf(kind, set) {
    if (kind !== 'client' && kind !== 'company') return null;
    const key = (s) => String(s ?? '').replace(/\D/g, '').replace(/^00/, '').replace(/^359/, '0');
    const phone = key(set.phone ?? set['Телефон']);
    const email = low(set.email ?? set['Имейл']).trim();
    if (phone.length < 8 && !email) return null;
    return (await all(kind)).find((r) => (phone.length >= 8 && key(r.phone) === phone) || (email && low(r.email).trim() === email)) ?? null;
  }

  const note = (row, icon, text) => gw.insert(KINDS.activity.table, { id: gw.newId(), data: { client_id: row.client_id, client: row.client ?? '', icon, text, at: gw.now().toISOString() } });
  async function touchClient(id) {
    const c = await gw.row(KINDS.client.table, id, FULL);
    if (c) await gw.update(KINDS.client.table, id, { updated_at: c.updated_at }, { data: { ...c.data, contact_at: gw.now().toISOString() } });
  }
  const aside = async (warnings, what, work) => { try { await work(); } catch (e) { warnings.push(`${what}: ${KapkaError.from(e).userMessage}`); } };

  async function facebook(row, op, warnings) {
    if (!row.fb?.post_id) return;
    await aside(warnings, 'Имотът е записан, но публикацията във Facebook не се смени', async () => {
      const r = await gw.post('/api/fb', { action: 'sync', op, postId: row.fb.post_id });
      if (!r?.ok) throw bad(r?.error || 'Facebook отказа.');
    });
  }

  async function write(kind, item) {
    const { table } = KINDS[kind];
    const warnings = [...item.notes];
    let { next } = item;
    if (item.unveil.length) {
      const pics = [];
      for (const path of item.unveil) pics.push(await gw.protectPhoto(path));
      next = { ...next, pics };
    }
    let id;
    if (item.before) {
      ({ id } = item.before);
      if (kind === 'chat') await gw.update(table, id, { last_at: item.before.last_at }, { data: { ...item.before._raw, ...Object.fromEntries(['client_id', 'name', 'phone'].filter((k) => next[k] !== undefined).map((k) => [k, next[k]])) } });
      else {
        const data = kind === 'mail' ? { ...item.before._raw, ...dataOf(Object.fromEntries(Object.keys(KINDS.mail.fields).filter((k) => next[k] !== undefined).map((k) => [k, next[k]]))) } : dataOf(next);
        await gw.update(table, id, { updated_at: item.before._updated }, { data });
      }
    } else {
      id = next.id ?? (kind === 'event' ? `e${gw.newId()}` : gw.newId());
      await gw.insert(table, { id, data: dataOf(next) });
    }
    const saved = { ...next, id };
    if (item.fb) await facebook(saved, item.fb, warnings);
    await aside(warnings, 'Записано е, но не влезе в историята на клиента', async () => {
      if (kind === 'client') await note({ client_id: id, client: saved.name }, item.before ? 'square-pen' : 'user-plus', item.before ? 'Променени данни (Тед)' : 'Нов клиент (Тед)');
      else if (kind === 'deal' && saved.client_id && (!item.before || item.before.stage !== saved.stage)) await note(saved, 'handshake', `Сделка – ${saved.title} (${saved.stage})`);
      else if (kind === 'event' && saved.client_id && !item.before) await note(saved, 'calendar-check', `${EVENT_TYPES[saved.type] ?? 'Ангажимент'} – ${saved.title}, ${saved.date}${saved.from ? ` ${saved.from}` : ''}`);
      else if (kind === 'activity' && saved.client_id) await touchClient(saved.client_id);
    });
    return { row: saved, warnings };
  }

  async function save(plan) {
    const done = [];
    const failed = [];
    for (const item of plan.items) {
      if (item.before && !item.lines.length) {
        done.push({ text: `Без промяна: ${nameOf(plan.kind, item.before)} [${item.before.id}] вече е така.`, row: item.before });
        continue;
      }
      try {
        const { row, warnings } = await write(plan.kind, item);
        if (plan.restore) gw.trash.drop(plan.restore);
        done.push({ row, text: [`${plan.restore ? 'Върнат' : item.before ? 'Записано' : 'Създаден'}: ${nameOf(plan.kind, row)} [${row.id}]${row.code && !item.before ? `, код ${row.code}` : ''}`, ...(plan.restore ? [] : item.lines.slice(0, 20)), ...warnings].join('\n') });
      } catch (e) {
        if (plan.items.length === 1) throw e;
        failed.push(`НЕ е записано: ${nameOf(plan.kind, item.before ?? item.next)}: ${KapkaError.from(e).userMessage}`);
      }
    }
    return { text: clipLines([...failed, ...done.map((d) => d.text)].join('\n'), 3500), rows: done.map((d) => d.row), failed: failed.length };
  }

  // ---------- триене ----------

  const filesOf = (kind, row) => (kind === 'document' ? [row.path] : kind === 'property' ? [...(row.pics ?? []), ...[...(row.docs ?? []), ...(row.videos ?? [])].map((d) => d?.path)] : kind === 'rental' ? (row.files ?? []).map((f) => f?.path) : []).filter((p) => typeof p === 'string' && /^(?:clients|properties|general|deals|rentals)\//.test(p));

  async function planDelete({ kind, ids }) {
    const spec = KINDS[kind];
    if (spec.noDelete) throw bad(spec.noDelete);
    const items = [];
    for (const ref of [...new Set(ids)]) {
      const row = await one(kind, ref);
      if (kind === 'event' && /^nddw/.test(row.id)) throw bad('Този ангажимент идва от картата на сделката и се маха от нея.');
      const ties = [];
      for (const [other, column] of { client: [['deal', 'client_id'], ['event', 'client_id'], ['document', 'client_id'], ['contract', 'client_id']], property: [['deal', 'prop_id'], ['event', 'prop_id'], ['contract', 'prop_id']], deal: [['document', 'deal_id']] }[kind] ?? []) {
        const n = (await gw.rows(KINDS[other].table, { columns: 'id', eq: [`data->>${column}`, row.id] })).length;
        if (n) ties.push(`${n} ${n === 1 ? KINDS[other].bg : KINDS[other].many}`);
      }
      const spaces = kind === 'client' || kind === 'deal' ? (await gw.rows('nd_deal_spaces', { columns: 'deal_id', key: 'deal_id', eq: [kind === 'deal' ? 'deal_id' : 'client_id', row.id] })).length : 0;
      items.push({ row, ties, spaces, files: filesOf(kind, row).length });
    }
    return { kind, items };
  }

  /** Файл се маха само ако никой друг запис не го ползва. */
  async function dropFiles(paths) {
    if (!paths.length) return [];
    const used = new Set();
    for (const kind of ['document', 'contract', 'property', 'rental']) for (const row of await all(kind)) {
      const seen = JSON.stringify(row._raw ?? row);
      for (const p of paths) if (seen.includes(JSON.stringify(p).slice(1, -1))) used.add(p);
    }
    const free = paths.filter((p) => !used.has(p));
    if (free.length) await gw.removeFiles(free);
    return free;
  }

  async function remove(plan) {
    const out = [];
    let failed = 0;
    for (const { row, spaces } of plan.items) {
      const warnings = [];
      try {
        if (plan.kind === 'property') await facebook(row, 'delete', warnings);
        const files = filesOf(plan.kind, row);
        const key = gw.trash.put({ kind: plan.kind, row: { ...dataOf(row), id: row.id }, files: files.length, at: gw.now().toISOString() });
        try {
          await gw.remove(KINDS[plan.kind].table, row.id, { updated_at: row._updated });
        } catch (e) {
          const sure = ['conflict', 'forbidden', 'needs_key'].includes(e?.code);
          let still = sure;
          if (!sure) {
            try { still = Boolean(await gw.row(KINDS[plan.kind].table, row.id, 'id')); } catch { throw bad(`Не е сигурно дали ${nameOf(plan.kind, row)} е изтрит: връзката прекъсна. Копие се пази, връща се с crm_save restore=${key}.`); }
          }
          if (still) {
            gw.trash.drop(key);
            throw e;
          }
        }
        await aside(warnings, 'Записът е изтрит, но файловете му останаха', () => dropFiles(files));
        out.push([`Изтрит: ${nameOf(plan.kind, row)}. Може да се върне с crm_save restore=${key}${files.length || spaces ? `, но без ${[files.length && 'файловете', spaces && 'картата на сделката'].filter(Boolean).join(' и ')}` : ''}.`, ...warnings].join('\n'));
      } catch (e) {
        if (plan.items.length === 1) throw e;
        failed += 1;
        out.unshift(`НЕ е изтрит: ${nameOf(plan.kind, row)}: ${KapkaError.from(e).userMessage}`);
      }
    }
    return { text: out.join('\n'), failed };
  }

  // ---------- действия ----------

  function actionOf(name, input) {
    const key = String(name ?? '').trim();
    if (Object.hasOwn(INSTEAD, key)) throw bad(`За „${key}“ ползвай ${INSTEAD[key]}.`);
    const spec = Object.hasOwn(OWN_ACTIONS, key) ? OWN_ACTIONS[key] : Object.hasOwn(ACTIONS, key) ? ACTIONS[key] : null;
    if (!spec) throw bad(`Няма действие „${clip(key, 60)}“. Най-близки: ${helpActions(key.replace(/[._]/g, ' ')).slice(0, 6).map(([n]) => n).join(', ') || 'виж crm_help'}.`);
    const cls = key === 'deal_card.do' && (input?.tool === 'remove_card_component' || (input?.tool === 'chat' && input?.sure)) ? 'delete' : key === 'images.download' && input?.property_code ? 'send' : spec.class;
    return { name: key, spec: { ...spec, class: cls } };
  }
  function helpActions(text) {
    const words = low(text).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2).map((w) => (w.length > 5 ? w.slice(0, -2) : w));
    return Object.entries({ ...OWN_ACTIONS, ...ACTIONS }).filter(([n]) => !Object.hasOwn(INSTEAD, n)).map(([n, a]) => {
      const name = low(n);
      const about = low(a.about);
      return [n, a, words.reduce((s, w) => s + (name.includes(w) ? 3 : 0) + (about.slice(0, 200).includes(w) ? 2 : about.includes(w) ? 1 : 0), 0)];
    }).filter((x) => x[2] > 0).sort((a, b) => b[2] - a[2]);
  }
  function help({ kind, about }) {
    if (kind) return describeKind(kind);
    const exact = about && (Object.hasOwn(OWN_ACTIONS, about) ? OWN_ACTIONS[about] : ACTIONS[about]);
    if (exact) return `${about}${INSTEAD[about] ? ` (ползвай ${INSTEAD[about]})` : ''}: ${clip(exact.about, 3000)}${exact.input ? `\nВход: ${exact.input}` : ''}`;
    if (!about?.trim()) return `Действия за crm_do:\n${Object.keys({ ...OWN_ACTIONS, ...ACTIONS }).filter((n) => !Object.hasOwn(INSTEAD, n)).join(', ')}\nПитай с about за някое от тях.`;
    const hits = helpActions(about).slice(0, 4);
    return hits.length ? hits.map(([n, a]) => `${n}: ${clip(a.about, 650)}${a.input ? `\nВход: ${a.input}` : ''}`).join('\n\n') : 'Няма такова действие. Виж crm_help без about за целия списък.';
  }

  /** Отговорът на действие → текст за модела: без дългите и без служебните неща. */
  function tell(result) {
    if (result === null || result === undefined) return 'Готово.';
    if (typeof result === 'string') return clipLines(result, 3500);
    const trim = (v, depth) => {
      if (typeof v === 'string') return /^data:/.test(v) ? '(файл)' : v.length > 1500 ? `${v.slice(0, 1500)}…` : v;
      if (Array.isArray(v)) return v.length > 15 ? [...v.slice(0, 15).map((x) => trim(x, depth + 1)), `… още ${v.length - 15}`] : v.map((x) => trim(x, depth + 1));
      if (v && typeof v === 'object') return depth > 6 ? '…' : Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== null && x !== '' && x !== undefined && !/^(?:user_id|created_by|photoHashes)$/.test(k)).map(([k, x]) => [k, trim(x, depth + 1)]));
      return v;
    };
    const text = clipLines(JSON.stringify(trim(result, 0), null, 1).replace(/^\s+/gm, ''), 3600);
    return MASKED.test(text) ? `${text}\nСървърът е скрил стойностите [EGN], [CARD], [IBAN]: често това са телефони и пътища. Не ги показвай и не ги записвай. Истинските се виждат с crm_find и crm_read (kind=listing за обяви, kind=document за файлове).` : text;
  }

  async function tool(name, input, { signal, slow } = {}) {
    const r = await gw.post('/api/tools', { tool: name, input }, { signal, timeout: slow ? 290_000 : 60_000 });
    if (r?.ok) return r.result;
    const issues = (r?.issues ?? []).slice(0, 4).map((i) => `${(i.path ?? []).join('.')}: ${i.message}`).join('; ');
    throw bad(r?.error === 'Invalid input' ? `Входът на ${name} не е верен (${clip(issues, 300)}). Виж crm_help about=${name}.` : clip(r?.error || `${name} не успя.`, 400));
  }

  async function prefs(id, change) {
    const raw = await gw.row('nd_prefs', id, 'id,data,updated_at');
    if (!change) return raw?.data ?? null;
    const data = change(raw?.data ?? null);
    if (raw) await gw.update('nd_prefs', id, { updated_at: raw.updated_at }, { data });
    else await gw.insert('nd_prefs', { id, data });
    return data;
  }

  async function ownAction(name, input, signal, sure) {
    switch (name) {
      case 'mail.sync': {
        const r = await gw.post('/api/email', { action: 'mail_sync' }, { signal, timeout: 120_000 });
        if (!r?.ok) throw bad(r?.needSetup ? 'Общата поща не е настроена в CRM.' : r?.error || 'Пощата не се обнови.');
        return `Пощата е обновена. Нови писма: ${r.fresh ?? 0}.`;
      }
      case 'chats.mark_read':
        await gw.rpc('nd_chat_read', { p_id: (await one('chat', input.id)).id });
        return 'Разговорът е отбелязан като прочетен.';
      case 'facebook.post': {
        const p = await locate('property', input.id);
        const r = await gw.post('/api/fb', { action: 'post', id: p.id, force: input.force === true }, { signal, timeout: 290_000 });
        if (!r?.ok) throw bad(r?.error || 'Facebook не публикува имота.');
        const now = await one('property', p.id);
        const warnings = [];
        await aside(warnings, 'Публикувано е, но не се отбеляза при имота', () => gw.update('nd_properties', p.id, { updated_at: now._updated }, { data: { ...dataOf(now), fb: { ...(now.fb ?? {}), ...(r.postId && { post_id: r.postId }), hidden: false }, portals: { ...(now.portals ?? {}), facebook: { at: gw.now().toISOString(), link: r.link ?? '' } } } }));
        return [`Публикуван във Facebook: ${nameOf('property', p)}, снимки: ${r.photos ?? 0}. ${r.link ?? ''}`, ...warnings].join('\n');
      }
      case 'facebook.remove': {
        const p = await locate('property', input.id);
        if (!p.fb?.post_id) return 'Имотът няма публикация във Facebook.';
        const r = await gw.post('/api/fb', { action: 'sync', op: 'delete', postId: p.fb.post_id }, { signal });
        if (!r?.ok) throw bad(r?.error || 'Facebook не изтри публикацията.');
        const { fb, ...rest } = dataOf(p);
        const { facebook: _gone, ...portals } = rest.portals ?? {};
        await gw.update('nd_properties', p.id, { updated_at: p._updated }, { data: { ...rest, portals } });
        return `Изтрита е публикацията на ${nameOf('property', p)} от Facebook.`;
      }
      case 'deal_card.open': return card(input, 'open_deal', {}, signal);
      case 'deal_card.do': {
        if (!CARD_TOOLS.has(input.tool)) throw bad(`Няма такава команда за картата. Може: ${[...CARD_TOOLS].join(', ')}.`);
        return card(input, input.tool, input.args ?? {}, signal, sure);
      }
      case 'favourites.list': {
        const [p, b] = [await prefs('favs-properties'), await prefs('favs-brokers')];
        const on = (map) => Object.entries(map ?? {}).filter(([, v]) => v).map(([id]) => id);
        const names = async (kind, ids) => (ids.length ? (await all(kind)).filter((x) => ids.includes(x.id)).map((x) => shortRow(kind, x, gw.now())) : []);
        return { имоти: await names('property', on(p)), брокери: await names('broker', on(b)) };
      }
      case 'favourites.set': {
        if (!['property', 'broker'].includes(input.kind)) throw bad('kind е property или broker.');
        const row = await locate(input.kind, input.id);
        await prefs(input.kind === 'property' ? 'favs-properties' : 'favs-brokers', (old) => ({ ...(old ?? {}), [row.id]: input.on !== false }));
        return `${input.on === false ? 'Махнат от' : 'Сложен в'} любимите: ${nameOf(input.kind, row)}.`;
      }
      case 'client_docs.read': return (await prefs(`client-docs-${(await locate('client', input.client)).id}`)) ?? 'Още няма нищо записано.';
      case 'client_docs.save': {
        const c = await locate('client', input.client);
        const keys = ['loan', 'income', 'notes', 'chosenRows', 'custom'];
        const set = Object.entries(input.set ?? {});
        if (!set.length || set.some(([k]) => !keys.includes(k))) throw bad(`set може да има: ${keys.join(', ')}.`);
        await prefs(`client-docs-${c.id}`, (old) => ({ ...(old ?? {}), ...Object.fromEntries(set) }));
        return `Записано в документите на ${c.name}: ${set.map(([k]) => k).join(', ')}.`;
      }
      default: throw bad('Непознато действие.');
    }
  }

  /** Картата на сделката пази версия: отваря се, после се променя. */
  async function card({ client, deal }, name, args, signal, sure) {
    const c = await locate('client', client);
    if (!deal) {
      // без сделка сървърът би създал празна: само поглеждане не бива да записва
      const [last] = (await all('deal', { eq: ['data->>client_id', c.id] })).sort((a, b) => String(b._updated).localeCompare(String(a._updated)));
      if (!last) throw bad(`${c.name} няма сделка. Създай я с crm_save kind=deal.`);
      deal = last.id;
    } else deal = (await locate('deal', deal)).id;
    const ask = (body) => gw.post('/api/assistant', { skill: 'universal-interactive-card-manager', client: c.id, ...(deal && { deal }), ...body }, { signal, timeout: 120_000 });
    const good = (r) => { if (!r?.ok) throw bad(r?.error === 'STALE' ? 'Картата се промени междувременно. Отвори я пак.' : r?.error || 'Картата на сделката не се отвори.'); return r; };
    const open = good(await ask({ tool: 'open_deal', args: {} }));
    if (name === 'open_deal') return { deal: open.deal, сделки: (open.deals ?? []).map((d) => ({ id: d.id, title: d.title, stage: d.stage })), карти: open.state?.cards, съобщения: (open.state?.messages ?? []).slice(-5) };
    let r = good(await ask({ deal: open.deal, version: open.version, tool: name, args }));
    const nonce = r.result?.pending ? r.state?.pending?.nonce : null;
    if (nonce) {
      // картата сама иска потвърждение за плащания, одобрения и махане: само ако собственикът го е одобрил
      r = good(await ask({ deal: open.deal, version: r.version, tool: 'confirm_change', args: { nonce, accept: sure === true } }));
      if (!sure) throw bad('Това засяга плащане, одобрение или край на сделка и иска твоето „да“. Тед трябва да повтори действието със sure: true.');
    }
    if (name === 'chat') return { ...r.result, отговор: (r.state?.messages ?? []).filter((m) => m.role === 'assistant').at(-1)?.text };
    return r.result ?? 'Готово.';
  }

  async function act(name, input = {}, signal, sure = false) {
    const { spec } = actionOf(name);
    if (Object.hasOwn(OWN_ACTIONS, name)) return { text: tell(await ownAction(name, input, signal, sure)), outside: name.startsWith('deal_card.') };
    if (MASKED.test(JSON.stringify(input))) throw bad('Във входа има скрита от сървъра стойност ([EGN], [CARD], [IBAN]). Вземи истинската с crm_read.');
    const unknown = Object.keys(input).filter((k) => !['confirm', 'blank'].includes(k) && spec.keys && !spec.keys.includes(k));
    if (unknown.length) throw bad(`${name} няма вход „${unknown.slice(0, 4).join('“, „')}“. Входът е: ${spec.input}`);
    if (name === 'contracts.generate' && !input.client_id && !input.client_name && input.blank !== true) throw bad('За кого е договорът? Дай client_id (и property_id или property_code). Празен образец се прави с blank: true, само ако собственикът го поиска.');
    const { confirm: _said, blank: _blank, ...clean } = input; // потвърждението идва от собственика през картата, не от модела
    let result;
    if (spec.twice) {
      result = await tool(name, clean, { signal, slow: spec.slow });
      if (result?.draft_saved === true) result = await tool(name, { ...clean, confirm: true }, { signal, slow: spec.slow });
    } else result = await tool(name, spec.confirm ? { ...clean, confirm: true } : clean, { signal, slow: spec.slow });
    return { text: tell(result), outside: spec.outside === true, result };
  }

  // ---------- изпращане ----------

  async function planSend({ via, to, cc, subject, text, reply_to, forward, mailbox }) {
    if (via === 'chat') {
      const chat = await locate('chat', to?.[0]);
      if (!text?.trim()) throw bad('Съобщението е празно.');
      if ([...text].length > 4000) throw bad('Съобщението в чата е до 4000 знака.');
      return { via, chat, text };
    }
    const original = reply_to ?? forward ? await one('mail', reply_to ?? forward) : null;
    const clean = (list) => (list ?? []).map((a) => String(a).replace(/^.*<([^<>]+)>\s*$/, '$1').trim()).filter(Boolean);
    const people = clean(to);
    if (!people.length && reply_to) people.push(original.folder === 'sent' ? clean([].concat(original.to ?? []))[0] : original.from);
    if (!people.length) throw bad('До кого? Дай имейл адрес. Намира се с crm_find или contacts.resolve.');
    for (const a of [...people, ...clean(cc)]) if (!EMAIL.test(a)) throw bad(`„${clip(a, 60)}“ не е имейл адрес.`);
    if (mailbox === 'own' && people.length > 1) throw bad('От личната поща се праща на един получател. Ползвай общата или прати поотделно.');
    const title = subject?.trim() || (original ? `${reply_to ? 'Re' : 'Fwd'}: ${String(original.subject ?? '').replace(/^(?:(?:re|fwd?|отг|пр)\s*:\s*)+/i, '')}` : '');
    if (!title) throw bad('Липсва тема на писмото.');
    if (!text?.trim() && !forward) throw bad('Писмото е празно.');
    const body = forward ? `${text ?? ''}\n\n---------- Препратено писмо ----------\nОт: ${original.from_name ?? ''} <${original.from ?? ''}>\nДата: ${String(original.at ?? '').slice(0, 16).replace('T', ' ')}\nТема: ${original.subject ?? ''}\n\n${original.text ?? ''}`.trim() : text;
    return { via, to: people, cc: clean(cc), subject: title, text: body, reply_to, mailbox: mailbox ?? 'agency', carried: forward ? (original.attachments ?? []).filter((a) => a.path) : [] };
  }

  async function send(plan, files, signal) {
    if (plan.via === 'chat') {
      const r = await gw.post('/api/fb', { action: 'chatsend', chatId: plan.chat.id, text: plan.text }, { signal });
      if (!r?.ok) throw bad(r?.error || 'Съобщението не е изпратено.');
      return `Изпратено в чата на ${plan.chat.name || 'човека'}.`;
    }
    const attachments = plan.carried.map(({ path, name, mime }) => ({ path, name, mime }));
    for (const f of files) {
      const path = `ted-chat/${day(gw.now()).slice(0, 7)}/${gw.now().getTime()}-${asciiName(f.name)}`;
      await gw.upload(path, f.bytes, f.mime);
      attachments.push({ path, name: f.name, mime: f.mime });
    }
    if (attachments.length > 15) throw bad('До 15 прикачени файла в едно писмо.');
    const r = await gw.post('/api/email', { action: plan.mailbox === 'own' ? 'send' : 'mail_send', to: plan.to.join(', '), ...(plan.cc.length && { cc: plan.cc.join(', ') }), subject: plan.subject, text: plan.text, ...(attachments.length && { attachments }), ...(plan.reply_to && { reply_to_id: plan.reply_to }) }, { signal, timeout: 120_000 });
    if (!r?.ok) throw bad(r?.restricted ? 'Нямаш права за общата поща. Опитай с mailbox=own.' : r?.needSetup ? 'Тази поща не е настроена в CRM (Настройки → Моята поща).' : r?.error || 'Писмото не е изпратено.');
    return `Изпратено до ${[r.to ?? plan.to].flat().join(', ')}${r.from ? ` от ${r.from}` : ''}: „${plan.subject}“${attachments.length ? `, прикачени: ${attachments.length}` : ''}.`;
  }

  // ---------- файлове ----------

  async function fileAt({ document, path, name }) {
    if (document) {
      const d = await locate('document', document);
      if (!d.path) throw bad('Този документ няма файл.');
      return { path: d.path, name: d.name, mime: d.mime };
    }
    if (!/^(?:clients|properties|general|deals|rentals|mail|ted-chat|ted|contracts|translations|brokers|projects)\/[^\n]{1,380}$/.test(path ?? '') || path.includes('..')) throw bad('Дай document (номер от crm_find kind=document) или path точно както го показва crm_read.');
    return { path, name: name ?? path.split('/').pop().replace(/^\d{10,}-/, '') };
  }
  const getFile = async (input) => { const at = await fileAt(input); return { ...at, bytes: await gw.download(at.path) }; };

  async function planPut({ to, id, as, folder }) {
    const row = to === 'general' ? null : await locate(to, id);
    if (as === 'photo' && to !== 'property') throw bad('Снимки се слагат само при имот.');
    return { to, row, as: as ?? 'document', folder, goesPublic: as === 'photo' && row.status === 'Публикуван' };
  }
  async function putFile(plan, files) {
    const { to, row, folder } = plan;
    const at = gw.now();
    const done = [];
    const append = async (kind, key, entries) => {
      const fresh = await one(kind, row.id);
      await gw.update(KINDS[kind].table, row.id, { updated_at: fresh._updated }, { data: { ...dataOf(fresh), [key]: [...(fresh[key] ?? []), ...entries] } });
    };
    const entries = [];
    for (const [i, f] of files.entries()) {
      let { bytes, mime, name } = f;
      if (plan.as === 'photo') {
        if (!/^image\//.test(mime)) throw bad(`„${name}“ не е снимка.`);
        ({ bytes, mime, name } = await gw.photo(f, { exclusive: row.exclusive === true }));
      }
      const where = to === 'general' ? 'general' : to === 'client' ? `clients/${row.id}` : to === 'property' ? `properties/${String(row.code || row.id).replace(/[^\w-]/g, '_')}${plan.as === 'photo' ? '' : '/docs'}` : `${to}s/${row.id}`;
      const path = `${where}/${at.getTime()}-${i}-${asciiName(name)}`;
      await gw.upload(path, bytes, mime);
      if (to === 'property' || to === 'rental') entries.push(plan.as === 'photo' ? path : { name, path, mime, size: bytes.length, at: at.toISOString(), ...(to === 'rental' ? { kind: ['contract', 'rent', 'receipt'].includes(folder) ? folder : 'other' } : { by: 'ted' }) });
      else {
        const docId = gw.newId();
        await gw.insert(KINDS.document.table, { id: docId, data: { client_id: to === 'client' ? row.id : row?.client_id ?? null, client: to === 'client' ? row.name ?? '' : row?.client ?? '', ...(to === 'deal' && { deal_id: row.id }), name, folder: folder || (to === 'deal' ? 'Сделка' : 'Друго'), path, mime, size: bytes.length, at: at.toISOString(), by: 'ted' } });
      }
      done.push(name);
    }
    if (entries.length) await append(to, plan.as === 'photo' ? 'pics' : to === 'rental' ? 'files' : 'docs', entries);
    const warnings = [];
    if (to === 'client') await aside(warnings, 'Качено е, но не влезе в историята', () => note({ client_id: row.id, client: row.name }, 'file-text', `Добавени документи: ${done.join(', ')}`));
    return [`Качено при ${row ? nameOf(to, row) : WHERE.general}: ${done.join(', ')}.`, ...warnings].join('\n');
  }

  return { ready: (signal) => gw.ready(signal), state: () => gw.state(), user: () => gw.user(), all, one, locate, find, read, help, planSave, save, planDelete, remove, actionOf, act, planSend, send, fileAt, getFile, planPut, putFile, nameOf, photoOf: (path) => gw.download(path), trash: () => gw.trash.list() };
}

export function clipLines(text, max) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf('\n'), max - 300))}\n[съкратено]`;
}
export { show };
