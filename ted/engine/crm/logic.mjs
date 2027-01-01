// Чистата сметка върху записите на CRM: търсене, проверка на промените, правилата на страниците за имоти, сделки и ангажименти. Нищо тук не говори с мрежата.
import { KapkaError } from '../errors.mjs';
import { describeKind, EVENT_FIRST, EVENT_TYPES, fieldOf, KINDS, nameFieldOf } from './kinds.mjs';

export const bad = (userMessage) => new KapkaError('bad_request', 'crm', { userMessage });
export const low = (s) => String(s ?? '').toLocaleLowerCase('bg');
const isEmpty = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length);
export const clip = (text, max) => {
  const chars = [...String(text ?? '').replace(/\s+/g, ' ').trim()];
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : chars.join('');
};
const WORDS = { sale: 'продажба', rent: 'наем', sales: 'търси покупка', in: 'получени', sent: 'изпратени', trash: 'кошче', bank: 'банка', build: 'строител', interior: 'интериор', invest: 'инвеститор', service: 'услуги', property: 'имот', wanted: 'търси', seller: 'собственик', free: 'свободен', rented: 'отдаден' };
const WORD_FIELDS = new Set(['deal', 'folder', 'cat', 'kind', 'listed', 'saved_as']);

// ---------- дати по българско време ----------

export const day = (at = new Date(), tz = 'Europe/Sofia') => new Intl.DateTimeFormat('sv-SE', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));
export function realDate(text) {
  const s = String(text).trim();
  const bg = /^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s*г\.?)?$/.exec(s);
  const iso = bg ? `${bg[3]}-${bg[2].padStart(2, '0')}-${bg[1].padStart(2, '0')}` : /^\d{4}-\d{2}-\d{2}/.exec(s)?.[0];
  if (!iso) return null;
  const at = new Date(`${iso}T12:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === iso ? iso : null;
}
/** „120 000,50 €“, „1.250.000“ и 120000 → число; неясното е null, никога нула. */
export function realNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v ?? '').replace(/[\s\u00a0\u202f]/g, '').replace(/(?:€|eur|евро|лв\.?|%|м²|кв\.?м\.?|m2)$/i, '');
  if (/^-?\d{1,3}(?:[.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, '');
  else if (/^-?\d{1,3}(?:\.\d{3})+,\d+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(',', '.');
  return /^-?\d+(?:\.\d+)?$/.test(s) ? Number(s) : null;
}
const YES = /^(?:true|да|1|yes)$/i;
const NO = /^(?:false|не|0|no)$/i;
export const digits = (s) => String(s ?? '').replace(/\D/g, '').replace(/^00/, '').replace(/^359/, '0');

// ---------- какво се показва ----------

export function show(kind, key, value) {
  if (isEmpty(value)) return '';
  if (key === 'type' && kind === 'event') return EVENT_TYPES[value] ?? String(value);
  if (typeof value === 'boolean') return value ? 'да' : 'не';
  if (typeof value === 'string' && WORD_FIELDS.has(key) && Object.hasOwn(WORDS, value)) return WORDS[value];
  if (Array.isArray(value)) return value.every((x) => typeof x !== 'object' || x === null) ? value.join(', ') : value.map((x) => (typeof x === 'object' ? JSON.stringify(x) : x)).join('; ');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}
const NAMES = {
  comm_total: 'Комисионна без ДДС', comm_gross: 'Комисионна с ДДС', paid: 'Платена комисионна', commission_pct: 'Комисионна %', comm_from: 'Комисионна от', code: 'Код', num: 'Номер', log: 'История', attachments: 'Прикачени', to: 'До', cc: 'Копие', message: 'Съобщение', kind: 'Вид', text: 'Текст',
  last_text: 'Последно съобщение', last_dir: 'Последно от', unread: 'Непрочетени', mime: 'Файл', size: 'Размер', at: 'Дата', days_since_contact: 'Дни без контакт', folder: 'Папка', doneAt: 'Изпълнен на', assignee_name: 'Възложен на', by: 'От', receipts: 'Разписки', files: 'Файлове', docs: 'Документи', videos: 'Видеа',
};
export const labelOf = (kind, key) => KINDS[kind].fields[key]?.label ?? NAMES[key] ?? key;
const HIDDEN = new Set(['user_id', 'assignee', 'html', 'photoHashes', 'resend_id', 'message_id', 'auth', 'sha256', 'lid', 'notified', 'fields_enc']);

/** Дните, откакто с клиента не е говорено. */
export const daysSince = (iso, now = new Date()) => {
  const at = Date.parse(iso ?? '');
  return Number.isNaN(at) ? null : Math.max(0, Math.floor((new Date(now).getTime() - at) / 86400000));
};
export function valueOf(kind, row, key, now) {
  if (key === 'days_since_contact') return daysSince(row.contact_at ?? row._created, now);
  if (key === 'attachments') return Array.isArray(row.attachments) && row.attachments.length ? row.attachments.map((a) => a.name) : null;
  if (key === 'created') return row._created ?? null;
  if (kind === 'deal' && ['comm_total', 'comm_gross'].includes(key) && row[key] == null && row.amount && row.commission_pct) return commission({ ...row, ...oldCommission(row) })[key];
  return row[key];
}

export function shortRow(kind, row, now) {
  const spec = KINDS[kind];
  const parts = spec.short.filter((key) => key !== 'archived' || row.archived).map((key) => {
    const value = valueOf(kind, row, key, now);
    const text = show(kind, key, key === 'at' || key === 'last_at' ? String(value ?? '').slice(0, 16).replace('T', ' ') : value);
    return text ? `${labelOf(kind, key)}: ${clip(text, 60)}` : '';
  }).filter(Boolean);
  return `[${row.id}] ${clip(row[spec.title] || 'без име', 90)}${parts.length ? ` · ${parts.join(' · ')}` : ''}`;
}

/** Колко знака от едно поле се показват. */
export const shownOf = (key) => (key === 'desc' || key === 'notes' ? 900 : 400);
/** Целият запис, без празното и без служебното. */
export function fullRow(kind, row, { max = 2200 } = {}) {
  const lines = [];
  for (const [key, value] of Object.entries(row)) {
    if (key === 'id' || key.startsWith('_') || HIDDEN.has(key) || isEmpty(value)) continue;
    if (typeof value === 'string' && /^data:/.test(value)) continue;
    let text;
    if (key === 'pics') text = `${value.length} бр.: ${value.slice(0, 12).join(', ')}${value.length > 12 ? ` … още ${value.length - 12}, остават си при всяка промяна` : ''}`;
    else if (['docs', 'videos', 'files'].includes(key) && Array.isArray(value)) text = `${value.length} бр.: ${value.slice(0, 10).map((f) => `${f.name ?? ''} (${f.path ?? ''})`).join(', ')}`;
    else if (key === 'log' && Array.isArray(value)) text = value.slice(0, 6).map((l) => `${String(l.at ?? '').slice(0, 10)} ${l.text}`).join('; ');
    else if (key === 'attachments' && Array.isArray(value)) text = value.map((a) => `${a.name} (${a.path})`).join(', ');
    else text = show(kind, key, value);
    lines.push(`${labelOf(kind, key)} (${key}): ${key === 'text' || key === 'message' ? String(text).slice(0, max) : clip(text, shownOf(key))}${!['pics', 'text', 'message'].includes(key) && [...String(text)].length > shownOf(key) ? ` [показано е началото, общо ${[...String(text)].length} знака; допълва се с ${key}_add]` : ''}`);
  }
  return lines.join('\n');
}

// ---------- търсене ----------

const OPS = [['!=', 'ne'], ['<>', 'ne'], ['>=', 'ge'], ['<=', 'le'], ['=', 'eq'], ['>', 'gt'], ['<', 'lt'], ['~', 'has']];
const EMPTY = /^(.+?)\s+(?:is\s+)?(не\s?празно|not\s+empty|има|празно|empty|няма)$/i;
const VIRTUAL = new Set(['created', 'attachments', 'comm_total', 'comm_gross', 'paid', 'code', 'num', 'unread', 'last_text', 'last_dir', 'size', 'mime', 'message', 'kind', 'text', 'at', 'id']);
const BG_WORD = { deal: { продажба: 'sale', продажби: 'sale', 'за продажба': 'sale', продава: 'sale', sales: 'sale', наем: 'rent', наеми: 'rent', 'под наем': 'rent', 'за наем': 'rent' }, cat: { покупка: 'sales', продажба: 'sales', купува: 'sales', купувач: 'sales', купувачи: 'sales', sale: 'sales', 'търси покупка': 'sales', наем: 'rent', 'под наем': 'rent', наемател: 'rent', наематели: 'rent', банка: 'bank', банки: 'bank', строител: 'build', интериор: 'interior', инвеститор: 'invest' }, folder: { получени: 'in', входящи: 'in', изпратени: 'sent', кошче: 'trash' } };

/** Стойност от изброените: самата тя, думата на български или името на вида ангажимент. */
function optionOf(kind, field, value) {
  const s = low(value).trim();
  return field.options.find((o) => low(o) === s) ?? (Object.hasOwn(BG_WORD[field.key] ?? {}, s) ? field.options.find((o) => o === BG_WORD[field.key][s]) : undefined)
    ?? (kind === 'event' && field.key === 'type' ? field.options.find((o) => low(EVENT_TYPES[o]) === s) : undefined);
}
const optionsText = (kind, field) => (kind === 'event' && field.key === 'type' ? field.options.map((o) => `${o} (${EVENT_TYPES[o]})`).join(', ') : field.options.join(', '));
const NEAR_DAYS = { днес: 0, today: 0, утре: 1, tomorrow: 1, вчера: -1, yesterday: -1 };
const dayOf = (text, now) => (Object.hasOwn(NEAR_DAYS, low(text).trim()) ? day(new Date(new Date(now).getTime() + NEAR_DAYS[low(text).trim()] * 86400000)) : realDate(text));

/** „цена <= 120000“, „Град = Шумен“, „телефон празно“ → условие. */
/** ids: какви номера има даденото име, намерени предварително (вид:име → номера). */
export function condition(kind, text, now = new Date(), ids = new Map()) {
  const s = String(text ?? '').trim();
  const none = !/[=<>~]/.test(s) && EMPTY.exec(s);
  const find = (name) => {
    const key = fieldOf(kind, name) ?? (VIRTUAL.has(name.trim()) || (kind === 'client' && name.trim() === 'days_since_contact') ? name.trim() : null);
    if (!key) throw bad(`Няма поле „${clip(name, 60)}“. Полетата са: ${Object.keys(KINDS[kind].fields).join(', ')}${kind === 'client' ? ', days_since_contact' : ''}, created.`);
    return key;
  };
  if (none) {
    const key = find(none[1]);
    const wants = /^(?:не|not|има)/i.test(none[2]);
    return { key, test: (v) => isEmpty(v) !== wants };
  }
  const hit = OPS.map(([sign, op]) => ({ at: s.indexOf(sign), sign, op })).filter((o) => o.at > 0).sort((a, b) => a.at - b.at || b.sign.length - a.sign.length)[0];
  if (!hit) throw bad(`Условието „${clip(s, 80)}“ не се чете. Пиши го като „city = Шумен“, „price <= 120000“, „title ~ тераса“ или „phone празно“.`);
  const key = find(s.slice(0, hit.at));
  const raw = s.slice(hit.at + hit.sign.length).trim().replace(/^["„“']+|["„“']+$/g, '');
  const field = KINDS[kind].fields[key];
  const type = field?.type ?? (['comm_total', 'comm_gross', 'paid', 'days_since_contact', 'unread', 'size', 'num'].includes(key) ? 'n' : ['at', 'created'].includes(key) ? 'm' : 's');
  if (['ge', 'le', 'gt', 'lt'].includes(hit.op)) {
    const isDay = type === 'd' || type === 'm';
    const want = isDay ? dayOf(raw, now) : type === 'h' ? raw.padStart(5, '0') : realNumber(raw);
    if (want === null) throw bad(`„${clip(raw, 40)}“ не е ${isDay ? 'дата (ГГГГ-ММ-ДД)' : 'число'} в условието „${clip(s, 80)}“.`);
    return { key, test: (v) => {
      if (isEmpty(v)) return false;
      const have = isDay ? (type === 'm' && /T/.test(String(v)) ? day(v) : realDate(v)) : type === 'h' ? String(v) : realNumber(v);
      if (have === null) return false;
      return { ge: have >= want, le: have <= want, gt: have > want, lt: have < want }[hit.op];
    } };
  }
  const wrong = (what) => bad(`„${clip(raw, 40)}“ не е ${what} в условието „${clip(s, 80)}“.`);
  const parts = raw.split('|').map((w) => w.trim());
  let hint = '';
  if (hit.op !== 'has') {
    if (type === 'n' && parts.some((w) => realNumber(w) === null)) throw wrong('число');
    if ((type === 'd' || type === 'm') && parts.some((w) => dayOf(w, now) === null)) throw wrong('дата (ГГГГ-ММ-ДД, днес, утре)');
    if (type === 'b' && !YES.test(raw) && !NO.test(raw)) throw wrong('да или не');
    if (type === 'e' && parts.some((w) => optionOf(kind, field, w) === undefined)) throw bad(`„${clip(raw, 40)}“ го няма в ${field.label}. Може: ${optionsText(kind, field)}.`);
    if (type === 'o' && parts.some((w) => optionOf(kind, field, w) === undefined)) hint = `Познатите стойности на ${key} са: ${field.options.join(', ')}.`;
  }
  if (type === 'r' && hit.op !== 'has') {
    const by = KINDS[kind].fields[nameFieldOf(kind, key)] ? nameFieldOf(kind, key) : null;
    const wanted = new Set(parts.flatMap((w) => [w, ...(ids.get(`${field.options[0]}:${low(w)}`) ?? [])]));
    // несвързан запис пази само името
    const fit = (v, row) => wanted.has(String(v ?? '')) || (isEmpty(v) && by !== null && parts.some((w) => low(row?.[by]).trim() === low(w) || low(row?.[by]).startsWith(`${low(w)} · `)));
    const unknown = parts.filter((w) => ids.get(`${field.options[0]}:${low(w)}`)?.length === 0);
    return { key, hint: unknown.length ? `В CRM няма ${KINDS[field.options[0]].bg} с точно това име или номер: ${clip(unknown.join(', '), 80)}. Провери го с crm_find kind=${field.options[0]}.` : '', test: hit.op === 'eq' ? fit : (v, row) => !fit(v, row) };
  }
  const same = (v) => {
    if (type === 'n') return !isEmpty(v) && parts.some((w) => realNumber(v) === realNumber(w));
    if (type === 'b') return Boolean(v) === YES.test(raw);
    if (type === 'd' || type === 'm') return !isEmpty(v) && (type === 'm' && /T/.test(String(v)) ? day(v) : realDate(v)) !== null && parts.some((w) => (type === 'm' && /T/.test(String(v)) ? day(v) : realDate(v)) === dayOf(w, now));
    if (['phone', 'tenantPhone', 'ownerPhone'].includes(key)) return digits(v) === digits(raw);
    const wants = parts.map((w) => low((field?.options && type !== 'r' ? optionOf(kind, field, w) : undefined) ?? (Object.hasOwn(BG_WORD[key] ?? {}, low(w)) ? BG_WORD[key][low(w)] : w)));
    return wants.includes(low(Array.isArray(v) ? v.join(', ') : v).trim());
  };
  if (hit.op === 'has') return { key, test: (v) => low(show(kind, key, v)).includes(low(raw)) };
  return { key, hint, test: hit.op === 'eq' ? same : (v) => !same(v) };
}

const plain = (s) => low(s).replace(/[„“"'.,;:()]/g, ' ').replace(/\s+/g, ' ').trim();
const root = (w) => (w.length > 6 ? w.slice(0, -3) : w.length > 4 ? w.slice(0, -2) : w);
function wordsIn(kind, row, text, loose) {
  const hay = plain(KINDS[kind].text.map((key) => show(kind, key, row[key])).join(' '));
  const number = digits(text);
  const nums = digits(KINDS[kind].fields.phone || KINDS[kind].fields.ownerPhone ? [row.phone, row.ownerPhone, row.tenantPhone].filter(Boolean).join(' ') : '');
  if (number.length >= 6 && /^[\d\s+()/-]+$/.test(text.trim())) return nums.includes(number);
  const hash = /^[кикKI]?\s?#\s?(\d+)$/i.exec(text.trim());
  if (hash) return String(row.num ?? '') === hash[1];
  return plain(text).split(' ').filter(Boolean).every((w) => hay.includes(w) || (loose && hay.includes(root(w))) || (w.length >= 6 && /^\d+$/.test(w) && nums.includes(digits(w))));
}

const ordered = (kind, key, down) => (a, b) => {
  const [x, y] = [a, b].map((row) => valueOf(kind, row, key));
  if (isEmpty(x) || isEmpty(y)) return Number(isEmpty(x)) - Number(isEmpty(y));
  const number = typeof x === 'number' && typeof y === 'number' ? x - y : realNumber(x) !== null && realNumber(y) !== null ? realNumber(x) - realNumber(y) : String(x).localeCompare(String(y), 'bg');
  return down ? -number : number;
};

/** @returns {{rows:object[], total:number, loose:boolean, notes:string[]}} */
export function search(kind, all, { text = '', where = [], sort, ids } = {}, now = new Date()) {
  const spec = KINDS[kind];
  const tests = where.map((w) => condition(kind, w, now, ids));
  const keys = new Set(tests.map((t) => t.key));
  const notes = [];
  let rows = all.filter((row) => !spec.hide?.(row) && tests.every((t) => t.test(valueOf(kind, row, t.key, now), row)));
  let loose = false;
  if (text.trim()) {
    const exact = rows.filter((row) => row.id === text.trim() || wordsIn(kind, row, text, false));
    loose = !exact.length;
    rows = exact.length ? exact : rows.filter((row) => wordsIn(kind, row, text, true));
  }
  if (kind === 'property' && !['archived', 'status', 'stage', 'code'].some((k) => keys.has(k))) {
    const live = rows.filter((p) => !p.archived && p.status !== 'Архивиран' && p.status !== 'Продаден');
    if (live.length !== rows.length) notes.push(`Още ${rows.length - live.length} са в архива или продадени (условие archived = да или status = Продаден).`);
    if (live.length || !text.trim()) rows = live;
    else notes.length = 0;
  }
  let latest = false;
  if (kind === 'event' && !['date', 'done', 'id'].some((k) => keys.has(k))) {
    const today = day(now);
    const next = rows.filter((e) => String(e.date ?? '') >= today);
    if (next.length !== rows.length) notes.push(`Показани са от днес нататък; минали: ${rows.length - next.length} (условие date < ${today}).`);
    if (!next.length && rows.length && (text.trim() || keys.size)) {
      notes.splice(0, notes.length, 'Няма предстоящи. Показани са минали, последният е първи.');
      latest = true;
    } else rows = next;
  }
  if (kind === 'mail' && !keys.has('folder')) rows = rows.filter((m) => m.folder !== 'trash');
  if (!rows.length) notes.push(...tests.map((t) => t.hint).filter(Boolean));
  const order = sort ? [sort] : latest ? ['-date'] : spec.sort ?? ['-created'];
  for (const one of [...order].reverse()) {
    const down = /^-|(?:\s+(?:desc|низходящо))$/i.test(one);
    const name = one.replace(/^[-+]/, '').replace(/\s+(?:desc|asc|низходящо|възходящо)$/i, '').trim();
    const key = fieldOf(kind, name) ?? (VIRTUAL.has(name) || name === 'days_since_contact' || name === 'last_at' ? name : null);
    if (!key) throw bad(`Не може да се подреди по „${clip(name, 40)}“.`);
    rows = [...rows].sort(ordered(kind, key, down));
  }
  return { rows, total: rows.length, loose, notes };
}

// ---------- проверка на нови стойности ----------

function clean(kind, field, value) {
  const wrong = (why) => bad(`${field.label} (${field.key}): ${why}`);
  if (value === null || value === '') return field.type === 'b' ? false : field.type === 'l' || field.type === 'j' ? null : field.type === 's' || field.type === 't' || field.type === 'o' || field.type === 'e' ? '' : null;
  switch (field.type) {
    case 'n': {
      const n = realNumber(value);
      if (n === null) throw wrong(`„${clip(value, 40)}“ не е число.`);
      if (n < 0) throw wrong('не може да е отрицателно.');
      return n;
    }
    case 'd': {
      const d = realDate(value);
      if (!d) throw wrong(`„${clip(value, 40)}“ не е истинска дата. Пиши ГГГГ-ММ-ДД.`);
      return d;
    }
    case 'h': {
      const m = /^(\d{1,2})[:.](\d{2})$/.exec(String(value).trim());
      if (!m || +m[1] > 23 || +m[2] > 59) throw wrong('пиши часа като 15:30.');
      return `${m[1].padStart(2, '0')}:${m[2]}`;
    }
    case 'b':
      if (typeof value === 'boolean') return value;
      if (YES.test(value)) return true;
      if (NO.test(value)) return false;
      throw wrong('само да или не.');
    case 'm': {
      const at = new Date(value);
      if (Number.isNaN(at.getTime())) throw wrong('не е дата и час.');
      return at.toISOString();
    }
    case 'e': {
      const hit = optionOf(kind, field, value);
      if (!hit) throw wrong(`„${clip(value, 40)}“ го няма. Може: ${optionsText(kind, field)}.`);
      return hit;
    }
    case 'o': return field.options.find((o) => low(o) === low(value).trim()) ?? String(value).trim();
    case 'l': {
      const list = Array.isArray(value) ? value : String(value).split(/\s*[,;]\s*/);
      if (!list.every((x) => typeof x === 'string')) throw wrong('трябва да е списък от текстове.');
      return list.filter(Boolean);
    }
    case 'j':
      if (typeof value === 'string') {
        try { value = JSON.parse(value); } catch { throw wrong('трябва да е структура (JSON).'); }
      }
      if (value === null || typeof value !== 'object') throw wrong('трябва да е структура (JSON).');
      return value;
    default:
      if (typeof value === 'object') throw wrong('трябва да е текст.');
      return field.type === 't' ? String(value) : String(value).trim();
  }
}

const MAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/;
/** Само познатите полета, с правилния вид. Грешното се казва, преди нещо да е записано. */
export function checkSet(kind, set) {
  const spec = KINDS[kind];
  const patch = {};
  for (const [name, value] of Object.entries(set ?? {})) {
    const key = fieldOf(kind, name);
    const no = Object.hasOwn(spec.locked, name) ? spec.locked[name] : key && Object.hasOwn(spec.locked, key) ? spec.locked[key] : null;
    if (no) throw bad(`${name}: ${no}`);
    if (!key) throw bad(`Полето „${clip(name, 60)}“ го няма при ${spec.bg}. ${describeKind(kind)}`);
    patch[key] = clean(kind, spec.fields[key], value);
  }
  for (const key of ['email', 'tenantMail', 'ownerEmail']) if (patch[key] && !MAIL.test(patch[key])) throw bad(`${labelOf(kind, key)}: „${clip(patch[key], 60)}“ не е имейл адрес.`);
  return patch;
}

export const needed = (kind, row) => KINDS[kind].needs.filter((key) => isEmpty(row[key]));

// ---------- правилата на страниците ----------

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
/** Старите сделки пазят само общ процент: превежда се към сегашните полета, преди да се смята. */
export function oldCommission(deal) {
  if (deal.comm_buyer_pct != null || deal.comm_seller_val != null || !deal.commission_pct) return {};
  return { [/Продавача|Наемодателя/.test(deal.comm_from || '') ? 'comm_seller_val' : 'comm_buyer_pct']: deal.commission_pct, ...(deal.paid && deal.paid_buyer == null && { paid_buyer: deal.paid }) };
}
/** Комисионната на сделка, точно както я смята страницата (NDUI.commSave). */
export function commission(deal) {
  const price = num(deal.amount);
  const { comm_buyer_pct: cb, comm_seller_val: sv, paid_buyer: pb } = deal;
  const mode = deal.comm_seller_mode || 'pct';
  const buyer = (price * num(cb)) / 100;
  const seller = mode === 'sqm' ? num(sv) * num(deal.area) : mode === 'eur' ? num(sv) : (price * num(sv)) / 100;
  const net = buyer + seller;
  const k = 1 + num(deal.vat) / 100;
  return {
    comm_buyer_pct: cb ?? null, comm_seller_mode: mode, comm_seller_val: sv ?? null, vat: deal.vat ?? 0, paid_buyer: pb ?? null, paid_seller: deal.paid_seller ?? null,
    comm_total: r2(net), comm_gross: r2(net * k), paid: r2(Math.min(num(pb), buyer * k) + Math.min(num(deal.paid_seller), seller * k)),
    commission_pct: price ? Math.round((net / price) * 10000) / 100 : null, comm_from: cb && seller ? 'Двете страни' : seller ? 'Продавача' : cb ? 'Купувача' : '',
  };
}
const COMMISSION = ['amount', 'comm_buyer_pct', 'comm_seller_mode', 'comm_seller_val', 'area', 'vat', 'paid_buyer', 'paid_seller'];

const PHONE = /(?:\+|00)?(?:359[\s\-/.]*|0)\(?\d{2,3}\)?(?:[\s\-/.]*\d){5,7}/g;
const AGENCY = ['0898977370', '0899620262', '0884872266'];
/** В публичния текст стоят само телефоните на агенцията (NDScan.publicText). */
export function publicText(text) {
  let put = false;
  return String(text ?? '').replace(PHONE, (m) => {
    if (AGENCY.includes(m.replace(/[^\d+]/g, '').replace(/^(?:\+|00)359/, '0'))) return m;
    if (put) return '\u0000';
    put = true;
    return '0898 977 370, 0899 620 262, 0884 872 266';
  }).replace(/(?:\s*[,;/·|]|\s+(?:или|и))?\s*\u0000/g, '');
}
export const isPublic = (p) => p?.status === 'Публикуван';
const addLog = (p, icon, text, at) => { p.log = [{ icon, text, at }, ...(Array.isArray(p.log) ? p.log : [])].slice(0, 50); };

/** Статус, етап и архив вървят заедно; връща и какво да стане с публикацията във Facebook. */
function property(before, next, patch, at) {
  let fb = null;
  for (const key of ['desc', 'title']) if (patch[key]) next[key] = publicText(patch[key]);
  if (patch.pics && before) {
    const had = new Set(before.pics ?? []);
    if (patch.pics.some((path) => !had.has(path))) throw bad('В pics може да се реди или маха, но не и да се добавя. Нова снимка се качва с crm_file_put.');
  }
  const stage = Object.hasOwn(patch, 'stage') && patch.stage !== (before?.stage ?? '');
  const gone = stage && ['Капариран', 'Продаден'].includes(patch.stage);
  if (gone) {
    next.status = 'Архивиран';
    next.archived = true;
  } else if (patch.status === 'Архивиран') next.archived = true;
  else if (patch.archived === true && !isPublic(next)) next.status = 'Архивиран';
  else if (patch.archived === false && next.status === 'Архивиран') next.status = 'Чернова';
  else if (patch.status && patch.status !== 'Архивиран' && patch.status !== 'Продаден') next.archived = patch.archived ?? false;
  if (isPublic(next) && isEmpty(next.city)) throw bad('Без град имотът не може да се публикува.');
  const changed = next.status !== before?.status;
  if (before && stage) addLog(next, patch.stage === 'Продаден' ? 'archive' : 'tag', patch.stage ? `Статус: ${patch.stage}${gone ? ' · обявата е свалена от сайта и е в архива' : ' · обявата остава публикувана'}` : 'Статусът на сделката е изчистен', at);
  else if (before && patch.archived === true && !before.archived) addLog(next, 'archive', isPublic(next) ? 'Запазен в архива – обявата остава публикувана' : 'Статус: Архивиран', at);
  else if (before && patch.archived === false && before.archived) addLog(next, 'archive', `Върнат от архив · ${next.status}`, at);
  else if (before && changed) addLog(next, isPublic(next) ? 'megaphone' : 'archive', `Статус: ${next.status}`, at);
  else if (before) addLog(next, 'pencil', 'Променени данни (Тед)', at);
  else addLog(next, 'pencil', 'Създаден от Тед', at);
  if (next.fb?.post_id) {
    const hide = !isPublic(next);
    if (changed && Boolean(next.fb.hidden) !== hide) {
      fb = hide ? 'hide' : 'show';
      next.fb = { ...next.fb, hidden: hide };
    }
  }
  return { fb };
}

const later = (time, minutes) => {
  const [h, m] = time.split(':').map(Number);
  const all = Math.min(h * 60 + m + minutes, 23 * 60 + 59);
  return `${String(Math.floor(all / 60)).padStart(2, '0')}:${String(all % 60).padStart(2, '0')}`;
};
function event(before, next, patch, at) {
  if (patch.from && !patch.to) {
    const long = before?.from && before.to && before.to > before.from ? before.to.split(':').reduce((h, m) => +h * 60 + +m) - before.from.split(':').reduce((h, m) => +h * 60 + +m) : 60;
    next.to = later(patch.from, long);
  }
  if (next.from && next.to && next.to <= next.from) throw bad('Краят трябва да е след началото.');
  if (Object.hasOwn(patch, 'done')) {
    if (patch.done) next.doneAt = at;
    else delete next.doneAt;
  }
  if (patch.fields) {
    if (Array.isArray(patch.fields)) throw bad('fields е структура: {ключ: текст}.');
    next.fields = Object.fromEntries(Object.entries({ ...(before?.fields ?? {}), ...patch.fields }).filter(([, v]) => !isEmpty(v)).map(([k, v]) => [k, String(v)]));
  }
  const first = EVENT_FIRST[next.type];
  if ((patch.fields || patch.type) && first) {
    if (!isEmpty(next.fields?.[first])) next.extra = next.fields[first];
    else if (patch.fields && Object.hasOwn(patch.fields, first)) next.extra = '';
  }
  next.extra ??= '';
}

/** Списък или структура, дадени като JSON текст. strict: името на полето, когато друг текст не се приема. */
function structure(value, strict) {
  if (typeof value !== 'string' || (!strict && !/^\s*\[/.test(value))) return value;
  try { return JSON.parse(value); } catch { if (!strict) return value; throw bad(`${strict}: трябва да е структура (JSON).`); }
}
/** Файлове, които са били при записа, а вече ги няма. */
const pathsOf = (v) => (Array.isArray(v) ? v : []).map((x) => (typeof x === 'string' ? x : x?.path)).filter(Boolean);
export const dropsFiles = (before, next) => Boolean(before) && ['pics', 'docs', 'videos', 'files'].some((key) => { const left = new Set(pathsOf(next[key])); return pathsOf(before[key]).some((p) => !left.has(p)); });
/** Условията по свързан запис, дадени с име вместо с номер: [{other, name}] */
export function namesIn(kind, where = []) {
  return where.flatMap((w) => {
    const s = String(w ?? '');
    const m = /^\s*([^=<>~!]+?)\s*(?:!=|<>|=)\s*(.+)$/.exec(s);
    const field = m && KINDS[kind].fields[fieldOf(kind, m[1])];
    if (field?.type !== 'r') return [];
    return m[2].split('|').map((n) => ({ other: field.options[0], name: n.trim().replace(/^["„“']+|["„“']+$/g, '') })).filter((n) => n.name);
  });
}

/**
 * Допълване вместо замяна: notes_add, pics_cover, pics_remove; структурите се сливат по ключ, а непоменатите снимки си остават.
 * @returns {{set:object, asks:boolean}} asks: маха снимки
 */
export function gentle(kind, before, given) {
  const set = {};
  let asks = false;
  for (let [name, value] of Object.entries(given ?? {})) {
    name = fieldOf(kind, name) ?? name; // и „Снимки“, и pics минават през същата защита
    const add = /^(.+)_add$/.exec(name);
    const key = add && fieldOf(kind, add[1]);
    const type = key && KINDS[kind].fields[key].type;
    if (!key || !['t', 'l', 'j'].includes(type)) { set[name] = value; continue; }
    const old = before?.[key];
    if (type !== 't') value = structure(value, type === 'j' ? key : null);
    if (type === 't') set[key] = [old, value].filter((x) => !isEmpty(x)).join('\n');
    else if (old && !Array.isArray(old)) set[key] = value;
    else {
      const more = Array.isArray(value) ? value : [value];
      if (type === 'j' && more.some((x) => !x || typeof x !== 'object' || Array.isArray(x))) throw bad(`${name}: всеки ред трябва да е структура с полета.`);
      set[key] = [...(old ?? []), ...more];
    }
  }
  if (kind === 'property' && before) {
    const have = before.pics ?? [];
    const { pics_cover: cover, pics_remove: gone, ...rest } = set;
    const list = (v) => [].concat(structure(v, null)).filter((x) => !isEmpty(x));
    if (Object.hasOwn(rest, 'pics') && !list(rest.pics).length) throw bad('Снимките не се махат с празно поле. Дай pics_remove със списък от пътищата им.');
    for (const p of [...list(cover), ...list(gone)]) if (!have.includes(p)) throw bad(`Тази снимка не е при имота: ${clip(p, 120)}. Пътят се взима от crm_read.`);
    if (rest.pics || cover || gone) {
      const order = [...list(cover), ...list(rest.pics)];
      rest.pics = [...new Set([...order, ...have])].filter((p) => !list(gone).includes(p));
      asks = list(gone).length > 0;
    }
    return { set: rest, asks };
  }
  return { set, asks };
}
/** Замества дълга стойност, от която моделът е видял само началото. */
export const loses = (kind, before, patch) => Object.keys(patch).some((key) => {
  if (!before || key === 'pics' || !['t', 'l', 'j'].includes(KINDS[kind].fields[key]?.type)) return false;
  const plain = (v) => v && typeof v === 'object' && !Array.isArray(v);
  // структурите се сливат по ключ: губи се само дълга стойност, която се заменя
  if (plain(before[key]) && plain(patch[key])) return Object.entries(patch[key]).some(([k, v]) => { const was = JSON.stringify(before[key][k] ?? ''); return was.length > shownOf(key) && !JSON.stringify(v ?? '').includes(was.replace(/^"|["\]}]+$/g, '')); });
  const old = show(kind, key, before[key]);
  return [...old].length > shownOf(key) && !show(kind, key, patch[key]).includes(KINDS[kind].fields[key].type === 't' ? old : old.replace(/[\]}]+$/, ''));
});

/** Новият вид на записа. Нищо друго не се пипа: непознатите полета си остават. @returns {{next:object, fb:null|'show'|'hide'}} */
export function applySet(kind, before, patch, now = new Date()) {
  const at = new Date(now).toISOString();
  const spec = KINDS[kind];
  const next = { ...(before ? structuredClone(before) : structuredClone(spec.start)), ...structuredClone(patch) };
  for (const key of Object.keys(patch)) if (patch[key] === null && ['l', 'j'].includes(spec.fields[key].type)) next[key] = Array.isArray(before?.[key]) ? [] : null;
  for (const key of Object.keys(patch)) if (key !== 'fields' && spec.fields[key].type === 'j' && [patch[key], before?.[key]].every((v) => v && typeof v === 'object' && !Array.isArray(v))) next[key] = { ...structuredClone(before[key]), ...structuredClone(patch[key]) };
  let fb = null;
  if (kind === 'property') ({ fb } = property(before, next, patch, at));
  if (kind === 'event') event(before, next, patch, at);
  if (kind === 'deal' && (COMMISSION.some((key) => Object.hasOwn(patch, key)) || !before)) {
    Object.assign(next, oldCommission(before ?? next), structuredClone(patch));
    Object.assign(next, commission(next));
  }
  if (kind === 'client' && !before) next.contact_at ??= at;
  if (kind === 'company' && Array.isArray(next.emps)) next.emps = next.emps.map((e, i) => ({ id: e.id || `${Date.parse(at).toString(36)}${i}`, name: '', role: '', phone: '', email: '', ...e }));
  if (kind === 'broker' && patch.clientRefs) next.clients = patch.clientRefs.map((c) => c.name);
  if (kind === 'rental') {
    if (next.payDay && (next.payDay < 1 || next.payDay > 31)) throw bad('Падежът е ден от 1 до 31.');
    if (next.start && next.end && next.end < next.start) throw bad('Краят на наема е преди началото.');
  }
  if (!before && ['inquiry', 'activity'].includes(kind)) next.at ??= at;
  const lacks = needed(kind, next);
  if (!before && lacks.length) throw bad(`Липсва: ${lacks.map((key) => `${labelOf(kind, key)} (${key})`).join(', ')}. Питай собственика, не измисляй.`);
  if (before && lacks.some((key) => Object.hasOwn(patch, key))) throw bad(`${labelOf(kind, lacks[0])} не може да остане празно.`);
  return { next, fb };
}

/** Какво се промени, с думи: „Цена: 120000 → 115000“. */
export function changes(kind, before, next) {
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(next)])].filter((k) => k !== 'id' && !k.startsWith('_') && k !== 'log' && !HIDDEN.has(k));
  return keys.filter((k) => JSON.stringify(before?.[k] ?? '') !== JSON.stringify(next[k] ?? '') && !(isEmpty(before?.[k]) && isEmpty(next[k])))
    .map((k) => `${labelOf(kind, k)}: ${before ? `${clip(show(kind, k, before[k]), 120) || '(празно)'} → ` : ''}${clip(show(kind, k, next[k]), 200) || '(празно)'}`);
}

/** Каквото се пази в колоната data. */
export const dataOf = (row) => Object.fromEntries(Object.entries(row).filter(([k, v]) => k !== 'id' && !k.startsWith('_') && v !== undefined));
/** P-1043: следващият свободен номер. */
export const nextCode = (rows) => `P-${Math.max(1000, ...rows.map((p) => Number(/^P-(\d+)$/.exec(p.code ?? '')?.[1] ?? 0))) + 1}`;
