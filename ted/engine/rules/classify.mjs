// What a call really is: its class, and how two targets are compared. Everything here is pure; when something is unclear, the stricter answer wins.

/** @typedef {import('../types.mjs').ActionClass} ActionClass */
/** @typedef {import('../types.mjs').Connection} Connection */
/** @typedef {import('../tools/registry.mjs').ToolSpec} ToolSpec */
/** @typedef {import('../tools/registry.mjs').Resolved} Resolved */

/** From the mildest to the strictest. */
export const CLASS_ORDER = Object.freeze(['internal', 'read', 'write', 'send', 'spend', 'delete']);

/** An unknown class counts as the strictest. @param {...(ActionClass|null|undefined)} classes @returns {ActionClass} */
export function strictestClass(...classes) {
  const ranks = classes.filter((c) => c !== null && c !== undefined).map((c) => CLASS_ORDER.indexOf(c));
  if (!ranks.length || ranks.includes(-1)) return 'delete';
  return /** @type {ActionClass} */ (CLASS_ORDER[Math.max(...ranks)]);
}

// ---------- tools of connected apps ----------

const set = (words) => new Set(words.split(' '));
/** Verbs that always mean the class. */
const SPEND = set('pay pays paying buy buys buying charge charges charging order checkout purchase purchasing prepay repay payout payouts topup transfer transfers wire remit withdraw donate subscribe refund tip bid trade');
/** Nouns that are harmless only in a tool that clearly just reads ("list_orders", "get_payment"). */
const MONEY_NOUNS = set('orders ordering payment payments purchases checkouts subscription subscriptions donation donations refunds withdrawal withdrawals trades');
const DELETE = set('delete deletes deleting remove removes removing trash purge erase destroy wipe drop unlink');
const SEND = set('send sends sending mail email post posts reply replies publish publishes share shares sharing invite invites forward broadcast tweet comment message notify submit');
const WRITE = set('create creates update updates set add adds write writes move edit edits put patch insert upsert modify change replace rename copy save upload append archive restore cancel close approve accept merge enable disable start stop run execute draft');
const READ = set('get gets list lists search searches read reads find finds fetch query lookup view show describe count');
/** Next to one reading verb these are what is read, not what is done: get_mail, mail_search, list_posts. */
const READ_OBJECTS = set('mail email posts post replies message comment shares invites draft');

/** 'getAndDelete', 'get-and-delete' and 'mail.get_and_delete' give the same words. */
function wordsOf(name) {
  return plainText(name)
    .replace(/(\p{Ll}|\d)(\p{Lu})/gu, '$1 $2').replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
    .toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
}

/** "charge", "v1/payments", "POST /v1/charges", but not a sentence such as "Buy milk". */
const COMMAND_LIKE = /^(?:(?:get|post|put|patch|delete)\s+)?\S{1,200}$/i;
/** Keys whose short value says what a general tool ("execute", "call_api") is about to do. */
const ACTION_KEYS = /^(?:action|method|operation|op|type|command|event|tool|tool_name|name|function|endpoint|path|resource)$/i;

/** What the input of an app tool says about money and removal. */
function inputClass(input, depth = 0) {
  if (input === null || typeof input !== 'object' || depth > 6) return null;
  const found = [];
  const keys = new Set(Array.isArray(input) ? [] : Object.keys(input).flatMap(wordsOf));
  const has = (...names) => names.some((n) => keys.has(n));
  if (has('iban', 'cvv', 'cvc') || (has('card') && has('number', 'token')) || (has('payment') && has('method', 'token', 'id', 'source'))
    || (has('amount', 'price', 'total', 'sum') && has('currency'))) found.push('spend');
  for (const [key, value] of Object.entries(input)) {
    if (typeof value === 'string' && ACTION_KEYS.test(key) && COMMAND_LIKE.test(value)) {
      const words = wordsOf(value);
      if (words.some((w) => SPEND.has(w) || MONEY_NOUNS.has(w) || w === 'charges')) found.push('spend');
      else if (words.some((w) => DELETE.has(w))) found.push('delete');
    } else found.push(inputClass(value, depth + 1));
  }
  return found.includes('spend') ? 'spend' : found.includes('delete') ? 'delete' : null;
}

/** The row of tools_cache the owner has accepted, or null when the tool is missing, new or changed. @returns {object|null} */
export function knownAppTool(connection, name) {
  const found = (connection?.tools_cache ?? []).filter((t) => t?.name === name);
  return found.length === 1 && found[0].changed !== true ? found[0] : null;
}

function classifyAppTool(input, connection) {
  const name = String(input?.tool ?? '');
  const words = wordsOf(name);
  const cached = knownAppTool(connection, name);
  const reads = words.some((w) => READ.has(w));
  const verbs = reads && words.length === 2 ? words.filter((w) => !READ_OBJECTS.has(w)) : words;
  const any = (list) => verbs.some((w) => list.has(w));

  if (any(SPEND)) return 'spend';
  if (any(MONEY_NOUNS) && !(reads && cached?.read_only === true && !any(DELETE) && !any(SEND) && !any(WRITE))) return 'spend';
  const byName = any(DELETE) ? 'delete' : any(SEND) ? 'send' : any(WRITE) ? 'write' : null;
  if (byName === null && any(READ) && cached?.read_only === true) return 'read';
  return strictestClass('write', byName, inputClass(input?.input));
}

/**
 * Fixed class for most tools. An app_call is judged by the whole words of the tool name in the order spend, delete, send, write, read, and by what its input says about money.
 * 'read' only when no other verb is there AND tools_cache says read_only. A tool that is missing from tools_cache, or changed since the owner accepted it, is at least 'write'.
 * @param {ToolSpec} tool @param {object} input @param {{connection?:Connection|null}} [opts] @returns {ActionClass}
 */
export function classify(tool, input, opts = {}) {
  if (tool.name === 'app_call') return classifyAppTool(input, opts.connection ?? null);
  if (tool.name === 'calendar_create') return Array.isArray(input?.attendees) && input.attendees.length ? 'send' : 'write';
  if (tool.name === 'browser_type' && input?.submit === true) return strictestClass(tool.action_class, 'send');
  return tool.action_class;
}

/** The class every check uses: what resolve() found, but never milder than what the tool is. @param {ToolSpec} tool @param {object} input @param {Resolved} resolved @param {Connection|null} [connection] @returns {ActionClass} */
export function callClass(tool, input, resolved, connection = null) {
  return strictestClass(resolved?.action_class ?? 'delete', classify(tool, input, { connection }));
}

/** Removal inside Kapka's own data: no adapter and no app is involved. @param {ToolSpec} tool @param {Resolved} resolved */
export const isOwnData = (tool, resolved) => !tool.adapter && !resolved.app;

/** Payments always, and every removal outside Kapka's own data. @param {ActionClass} actionClass @param {ToolSpec} tool @param {Resolved} resolved */
export const alwaysNeedsOwner = (actionClass, tool, resolved) => actionClass === 'spend' || (actionClass === 'delete' && !isOwnData(tool, resolved));

// ---------- buttons, links and forms ----------

const LIKE_CYRILLIC = { a: 'а', b: 'в', c: 'с', e: 'е', h: 'н', k: 'к', m: 'м', o: 'о', p: 'р', t: 'т', x: 'х', y: 'у' };
const LIKE_LATIN = Object.fromEntries(Object.entries(LIKE_CYRILLIC).map(([latin, cyrillic]) => [cyrillic, latin]));

/** Without invisible characters, so a zero-width space inside "Плати" changes nothing. @param {unknown} s @returns {string} */
function plainText(s) {
  return String(s ?? '').normalize('NFKC').replace(/[\p{Cf}\u034f\u115f\u1160\u3164]/gu, '');
}

/** The text as it stands, and as it would look with letters of only one alphabet: "Kупи" with a Latin K is still "Купи". */
function looksLike(s) {
  let text = plainText(s).toLowerCase().replace(/\s+/g, ' ').trim();
  if (/^\p{L}(?: \p{L}){2,}$/u.test(text)) text = text.replaceAll(' ', '');
  const mapped = (map) => [...text].map((c) => map[c] ?? c).join('');
  return `${text}\n${mapped(LIKE_CYRILLIC)}\n${mapped(LIKE_LATIN)}`;
}

const words = (source) => new RegExp(`(?<!\\p{L})(?:${source})(?!\\p{L})`, 'u');
const SPEND_WORDS = words(
  'плати|платете|плащам|плащай|плащане|плащането|заплати|заплатете|заплащане|доплати|поръчай|поръчайте|поръчвам|поръчка|поръчката|купи|купете|купувам|купуване|закупи|закупете|покупка|покупката'
  + '|абонирай(?: се)?|абонирайте(?: се)?|дари|дарете|наддай|pay|payment|buy|order|check ?out|purchase|subscribe|donate|bid|top ?up',
);
const DELETE_WORDS = words('изтрий|изтрийте|изтриване|изтрий\\p{L}*|премахни|премахнете|премахване|закрий|delete|remove|erase|discard|destroy');
const SEND_WORDS = words(
  'изпрати|изпратете|изпращане|прати|публикувай|публикувайте|публикуване|потвърди|потвърдете|потвърждавам|потвърждение|сподели|send|post|publish|submit|confirm|share|reply|tweet',
);
/** Harmless words that finish a payment when money stands next to them. */
const GO_ON_WORDS = words('продължи|продължете|напред|готово|завърши|завършете|приемам|съгласен|съгласна|да|ок|преведи|прехвърли|превод|continue|next|proceed|finish|complete|done|accept|agree|yes|ok|transfer|book|reserve|резервирай');
const MONEY = /(?:\d[\d\s.,]*\s*(?:лв|лева|bgn|eur|евро|usd|€|\$|£)|(?:€|\$|£|bgn|eur|usd)\s*\d)/u;
const SPEND_URL = /(?:^|[/._?&=-])(?:pay|payment|payments|checkout|buy|purchase|plashtane|plati|porachka)(?:$|[/._?&=-])/i;
const DELETE_URL = /(?:^|[/._?&=-])(?:delete|remove|destroy)(?:$|[/._?&=-])/i;
/** Things that are filled in, not pressed. */
const FIELD_ROLES = new Set(['textbox', 'searchbox', 'combobox', 'listbox', 'option', 'checkbox', 'radio', 'switch', 'slider', 'spinbutton', 'input', 'textarea', 'select']);

/**
 * What pressing this element does, from its words in Bulgarian and English, its address and the text next to it.
 * An element that cannot be identified (null, or a button without any text) counts as 'send'.
 * @param {{text:string, role:string, href?:string, form_action?:string, is_submit:boolean, near_text?:string}|null} element @returns {ActionClass|null}
 */
export function classifyElement(element) {
  if (!element || typeof element !== 'object') return 'send';
  const text = looksLike(element.text);
  const near = looksLike(element.near_text);
  const field = FIELD_ROLES.has(String(element.role ?? '').toLowerCase());
  const submits = element.is_submit === true;
  const target = [element.href, submits || !field ? element.form_action : ''].map((u) => String(u ?? '').split('#')[0]).join(' ');
  const path = target.replace(/https?:\/\/[^/\s]*/gi, '');

  if (!field || submits) {
    if (SPEND_WORDS.test(text) || SPEND_URL.test(path)) return 'spend';
    const nameless = !text.trim();
    if ((submits || nameless || GO_ON_WORDS.test(text) || SEND_WORDS.test(text)) && (MONEY.test(near) || SPEND_WORDS.test(near))) return 'spend';
    if (MONEY.test(text) && (submits || GO_ON_WORDS.test(text) || SEND_WORDS.test(text))) return 'spend';
    if (DELETE_WORDS.test(text) || DELETE_URL.test(path)) return 'delete';
    if (submits || SEND_WORDS.test(text)) return 'send';
    if (nameless && !element.href) return 'send';
  }
  return null;
}

// ---------- targets ----------

/** `*` stays inside one part of a path, `**` crosses `/`; a pattern that is only `*` fits everything. `*` in a VALUE is a plain character. Upper and lower case are the same.
 * @param {string} pattern @param {string} value @returns {boolean} */
export function globMatch(pattern, value) {
  if (typeof pattern !== 'string' || typeof value !== 'string') return false;
  const p = pattern.normalize('NFC').toLowerCase();
  const v = value.normalize('NFC').toLowerCase();
  if (p === '*') return true;
  const parts = p.match(/\*{2,}|\*|[^*]/gu) ?? [];
  // row[i] = the parts so far fit the first i characters of the value; no backtracking, so a long pattern cannot hang the server
  let row = new Array(v.length + 1).fill(false);
  row[0] = true;
  for (const part of parts) {
    const next = new Array(v.length + 1).fill(false);
    if (part[0] === '*') {
      let open = false;
      for (let i = 0; i <= v.length; i++) {
        if (i > 0 && part.length === 1 && v[i - 1] === '/') open = false;
        open = open || row[i];
        next[i] = open;
      }
    } else {
      for (let i = part.length; i <= v.length; i++) next[i] = row[i - part.length] && v.startsWith(part, i - part.length);
    }
    row = next;
  }
  return row[v.length];
}

/** @param {unknown} s @returns {URL|null} only http and https */
export function webUrl(s) {
  if (typeof s !== 'string' || !/^\s*https?:/i.test(s) || !URL.canParse(s)) return null;
  const url = new URL(s);
  return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
}

/** The site without the scheme, the port, "www." and a last dot: what a person means by "this site". @param {URL} url */
export const siteOf = (url) => url.hostname.toLowerCase().replace(/\.$/, '').replace(/^www\./, '');

/**
 * One form of a file path: forward slashes, no `.` and `..`, no `\\?\`. A path that goes above its beginning, or that is not absolute, gives absolute:false.
 * @param {string} path @returns {{path:string, absolute:boolean, windows:boolean}}
 */
export function cleanPath(path) {
  let p = String(path ?? '').normalize('NFC').replaceAll('\\', '/').replace(/^\/\/[?.]\/(?:unc\/)?/i, '');
  const drive = /^([a-z]):(?=\/|$)/i.exec(p);
  const windows = Boolean(drive);
  const root = drive ? `${drive[1].toUpperCase()}:/` : p.startsWith('/') ? '/' : '';
  p = drive ? p.slice(2) : p;
  const out = [];
  let escaped = false;
  for (let part of p.split('/')) {
    if (windows) part = part.replace(/[. ]+$/, (end) => (part === '.' || part === '..' ? end : ''));
    if (part === '' || part === '.') continue;
    if (part !== '..') out.push(part);
    else if (out.length) out.pop();
    else escaped = true;
  }
  return { path: root + out.join('/'), absolute: root !== '' && !escaped, windows };
}

/** One form for comparing what a call touches with what the owner refused: spelling tricks must not make a new target. @param {string} target @returns {string} */
export function looseTarget(target) {
  const text = plainText(target).trim().toLowerCase();
  const url = webUrl(text);
  if (url) return siteOf(url);
  const address = /<\s*([^<>\s]+@[^<>\s]+)\s*>\s*$/.exec(text)?.[1] ?? text.replace(/^mailto:/, '');
  if (/^[^\s@/\\]+@[^\s@/\\]+$/.test(address)) return address;
  if (/^(?:[a-z]:)?[\\/]/.test(text) || text.startsWith('\\\\')) return cleanPath(text).path.toLowerCase();
  return text.replace(/\s+/g, ' ');
}
