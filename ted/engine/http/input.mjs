// What a caller may send: small pieces of JSON schema, and the reading of the query.
import { KapkaError } from '../errors.mjs';
import { COLUMNS } from '../store/store.mjs';

/** Every body is closed: a field we do not know is a mistake, not something to pass on. */
export const closed = (required, properties) => ({ type: 'object', additionalProperties: false, required, properties });
export const text = (maxLength, minLength = 0) => ({ type: 'string', minLength, maxLength });
/** One line that is not empty. */
export const line = (maxLength) => ({ ...text(maxLength, 1), pattern: '^[^\\n\\r]*\\S[^\\n\\r]*$' });
export const list = (items, maxItems) => ({ type: 'array', maxItems, items });
export const id = text(64, 1);
export const ids = (max) => list(id, max);
export const time = { type: 'string', format: 'date-time', maxLength: 40 };
export const orNull = (schema) => ({ ...schema, type: [schema.type, 'null'] });
export const bool = { type: 'boolean' };
export const whole = (minimum, maximum) => ({ type: 'integer', minimum, maximum });
export const oneOf = (...values) => ({ enum: values });
/** `{}` or nothing. */
export const EMPTY = closed([], {});
export const EFFORT = oneOf('low', 'medium', 'high', 'xhigh', 'max');
export const CONFIRM = closed(['confirm'], { confirm: { const: true } });

const bad = (message) => new KapkaError('bad_request', message);

const FLAGS = { 1: true, true: true, 0: false, false: false };
const TYPES = {
  text: (value) => {
    if (value.length > 1000 || value.includes('\0') || !value.isWellFormed()) throw new Error('is not readable text');
    return value;
  },
  bool: (value) => {
    if (!Object.hasOwn(FLAGS, value)) throw new Error('must be 1 or 0');
    return FLAGS[value];
  },
  int: (value) => {
    if (!/^\d{1,10}$/.test(value)) throw new Error('must be a whole number');
    return Number(value);
  },
  time: (value) => {
    if (!/^\d{4}-\d{2}-\d{2}/.test(value) || Number.isNaN(Date.parse(value))) throw new Error('must be a time');
    return new Date(Date.parse(value)).toISOString();
  },
};

/**
 * Reads the known filters; an empty one counts as not given.
 * @param {URL} url @param {Record<string, 'text'|'bool'|'int'|'time'|readonly string[]>} spec   a list of words = a comma list of them
 * @returns {Record<string, any>}
 */
export function readQuery(url, spec) {
  const out = {};
  for (const [name, type] of Object.entries(spec)) {
    const value = url.searchParams.get(name);
    if (value === null || value === '') continue;
    try {
      if (typeof type === 'string') out[name] = TYPES[type](value);
      else {
        const words = [...new Set(value.split(',').map((w) => w.trim()).filter(Boolean))];
        const wrong = words.find((w) => !type.includes(w));
        if (wrong !== undefined) throw new Error(`must be one of ${type.join(', ')}`);
        if (words.length) out[name] = words;
      }
    } catch (e) {
      throw bad(`${name} ${e.message}`);
    }
  }
  return out;
}

/** `limit` is 1–200 (50 when left out); a wrong cursor is refused by the store. @param {URL} url */
export function readPage(url, max = 200) {
  const { limit = 50, cursor } = readQuery(url, { limit: 'int', cursor: 'text' });
  if (limit < 1) throw bad('limit must be above 0');
  return { limit: Math.min(limit, max), ...(cursor && { cursor }) };
}

/** The words a column allows. @param {string} collection @param {string} name @returns {readonly string[]} */
export const wordsOf = (collection, name) => COLUMNS[collection][name].values;

/** A row of this owner, or not_found. Nobody learns whether somebody else has it. @param {import('../store/store.mjs').UserStore} store @param {string} collection @param {unknown} rowId @param {string} [userMessage] */
export async function mine(store, collection, rowId, userMessage) {
  const row = typeof rowId === 'string' ? await store.get(collection, rowId) : null;
  if (!row) throw new KapkaError('not_found', `no such row in ${collection}`, userMessage ? { userMessage } : {});
  return row;
}
