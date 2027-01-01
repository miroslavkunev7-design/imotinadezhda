// Canonical JSON and a small JSON-schema validator that never half-checks a schema.
import { KapkaError } from './errors.mjs';

/**
 * Same rules as JSON.stringify (undefined and functions are left out of objects and are null in arrays, toJSON is used), but keys are sorted.
 * So a value gives the same text before it is stored and after it is read back.
 * @param {unknown} v @returns {string}
 */
export function canonical(v) {
  const plain = JSON.stringify(v);
  return plain === undefined ? 'null' : write(JSON.parse(plain));
}

function write(v) {
  if (Array.isArray(v)) return `[${v.map(write).join(',')}]`;
  if (v !== null && typeof v === 'object') {
    return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${write(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

const TYPES = {
  object: isObject,
  array: Array.isArray,
  string: (v) => typeof v === 'string',
  number: (v) => typeof v === 'number' && Number.isFinite(v),
  integer: (v) => Number.isInteger(v),
  boolean: (v) => typeof v === 'boolean',
  null: (v) => v === null,
};

const FORMATS = {
  uri: (s) => /^[a-z][a-z0-9+.-]*:[^\s]+$/i.test(s) && URL.canParse(s),
  'date-time': isDateTime,
};

const isCount = (v) => Number.isInteger(v) && v >= 0;
const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);
const isText = (v) => typeof v === 'string';

/** Every keyword we know, with the check of its own value. Anything else in a schema throws. */
const KEYWORDS = {
  type: (v) => [].concat(v).length > 0 && [].concat(v).every((t) => Object.hasOwn(TYPES, t)),
  properties: isObject,
  required: (v) => Array.isArray(v) && v.every(isText),
  additionalProperties: (v) => typeof v === 'boolean' || isObject(v),
  items: isObject,
  minItems: isCount,
  maxItems: isCount,
  enum: (v) => Array.isArray(v) && v.length > 0,
  const: (v) => v !== undefined,
  minLength: isCount,
  maxLength: isCount,
  pattern: (v) => isText(v) && isRegExp(v),
  minimum: isNumber,
  maximum: isNumber,
  format: (v) => Object.hasOwn(FORMATS, v),
  oneOf: (v) => Array.isArray(v) && v.length > 0,
  anyOf: (v) => Array.isArray(v) && v.length > 0,
  title: isText,
  description: isText,
  default: () => true,
};

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isRegExp(source) {
  try {
    new RegExp(source, 'u');
    return true;
  } catch {
    return false;
  }
}

/** RFC 3339: a real calendar date with a time and a zone. */
function isDateTime(s) {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-](\d{2}):(\d{2}))$/i.exec(s);
  if (!m) return false;
  const day = new Date(`${m[1]}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === m[1]
    && Number(m[2]) < 24 && Number(m[3]) < 60 && Number(m[4]) < 60 && Number(m[5] ?? 0) < 24 && Number(m[6] ?? 0) < 60;
}

/** Walks the WHOLE schema, also the parts this data would not reach. */
function assertSchema(schema, at) {
  if (!isObject(schema)) throw new KapkaError('internal', `schema at ${at} is not an object`);
  for (const [key, value] of Object.entries(schema)) {
    if (!Object.hasOwn(KEYWORDS, key)) throw new KapkaError('internal', `unsupported schema keyword "${key}" at ${at}`);
    if (!KEYWORDS[key](value)) throw new KapkaError('internal', `bad value of schema keyword "${key}" at ${at}`);
  }
  for (const [name, sub] of Object.entries(schema.properties ?? {})) assertSchema(sub, `${at}.properties.${name}`);
  if (schema.items) assertSchema(schema.items, `${at}.items`);
  if (isObject(schema.additionalProperties)) assertSchema(schema.additionalProperties, `${at}.additionalProperties`);
  for (const key of ['oneOf', 'anyOf']) schema[key]?.forEach((sub, i) => assertSchema(sub, `${at}.${key}[${i}]`));
}

const same = (a, b) => canonical(a) === canonical(b);
const childPath = (path, key) => (/^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`);

/** @returns {string[]} */
function check(schema, data, path) {
  if (data === undefined) return [`${path}: is missing`];
  if (schema.type !== undefined) {
    const types = [].concat(schema.type);
    if (!types.some((t) => TYPES[t](data))) return [`${path}: must be ${types.join(' or ')}`];
  }
  const errors = [];
  if (schema.const !== undefined && !same(schema.const, data)) errors.push(`${path}: must be ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.some((v) => same(v, data))) {
    errors.push(`${path}: must be one of ${schema.enum.map((v) => JSON.stringify(v)).join(', ')}`);
  }
  if (typeof data === 'string') checkString(schema, data, path, errors);
  if (typeof data === 'number') {
    if (schema.minimum !== undefined && data < schema.minimum) errors.push(`${path}: must be at least ${schema.minimum}`);
    if (schema.maximum !== undefined && data > schema.maximum) errors.push(`${path}: must be at most ${schema.maximum}`);
  }
  if (Array.isArray(data)) {
    if (schema.minItems !== undefined && data.length < schema.minItems) errors.push(`${path}: must have at least ${schema.minItems} items`);
    if (schema.maxItems !== undefined && data.length > schema.maxItems) errors.push(`${path}: must have at most ${schema.maxItems} items`);
    if (schema.items) data.forEach((item, i) => errors.push(...check(schema.items, item, `${path}[${i}]`)));
  }
  if (isObject(data)) checkObject(schema, data, path, errors);
  if (schema.anyOf) errors.push(...checkBranches(schema.anyOf, data, path, false));
  if (schema.oneOf) errors.push(...checkBranches(schema.oneOf, data, path, true));
  return errors;
}

function checkString(schema, data, path, errors) {
  if (schema.minLength !== undefined || schema.maxLength !== undefined) {
    const length = [...data].length;
    if (length < (schema.minLength ?? 0)) errors.push(`${path}: must have at least ${schema.minLength} characters`);
    if (length > (schema.maxLength ?? Infinity)) errors.push(`${path}: must have at most ${schema.maxLength} characters`);
  }
  if (schema.pattern !== undefined && !new RegExp(schema.pattern, 'u').test(data)) errors.push(`${path}: must match ${schema.pattern}`);
  if (schema.format !== undefined && !FORMATS[schema.format](data)) errors.push(`${path}: must be a valid ${schema.format}`);
}

function checkObject(schema, data, path, errors) {
  const properties = schema.properties ?? {};
  // a key that is present with the value undefined counts as absent: JSON has no undefined
  const has = (key) => Object.hasOwn(data, key) && data[key] !== undefined;
  for (const key of schema.required ?? []) if (!has(key)) errors.push(`${childPath(path, key)}: is required`);
  for (const key of Object.keys(data)) {
    if (!has(key)) continue;
    if (Object.hasOwn(properties, key)) errors.push(...check(properties[key], data[key], childPath(path, key)));
    else if (schema.additionalProperties === false) errors.push(`${childPath(path, key)}: is not allowed`);
    else if (isObject(schema.additionalProperties)) errors.push(...check(schema.additionalProperties, data[key], childPath(path, key)));
  }
}

function checkBranches(branches, data, path, exactlyOne) {
  const results = branches.map((branch) => check(branch, data, path));
  const matched = results.filter((errors) => errors.length === 0).length;
  if (matched === 1 || (matched > 1 && !exactlyOne)) return [];
  if (matched > 1) return [`${path}: matches ${matched} of the allowed forms, must match exactly one`];
  // The useful errors are those of the form the caller meant: the one whose const fields (kind, op …) agree, then the one with the fewest errors.
  const wrongKind = (branch) => Object.entries(branch.properties ?? {})
    .some(([key, sub]) => sub.const !== undefined && isObject(data) && !same(sub.const, data[key])) ? 1 : 0;
  const best = results
    .map((errors, i) => ({ errors, rank: wrongKind(branches[i]) }))
    .sort((a, b) => a.rank - b.rank || a.errors.length - b.errors.length)[0];
  return [`${path}: matches none of the ${branches.length} allowed forms`, ...best.errors];
}

/**
 * Validates data against a JSON-schema subset: type (also a list of types), properties, required, enum, const, items, minItems, maxItems,
 * minLength, maxLength, pattern, minimum, maximum, additionalProperties (boolean or a schema), oneOf, anyOf, format 'uri' and 'date-time'.
 * title, description and default are ignored. ANY other keyword throws KapkaError('internal').
 * Errors look like `$.trigger.any[0].source: is required`.
 * @param {object} schema @param {unknown} data @returns {{ok:true}|{ok:false, errors:string[]}}
 */
export function validate(schema, data) {
  assertSchema(schema, '#');
  const errors = check(schema, data, '$');
  return errors.length ? { ok: false, errors } : { ok: true };
}
