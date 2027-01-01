// The smart home of the owner through Home Assistant (its REST API), and the rules about what in a home is harmless and what opens it.
import { KapkaError } from '../errors.mjs';
import { PROVIDERS, cleanText, needId, needText, oneLine } from './base.mjs';
import { areaParts } from './google.mjs';

/** @typedef {import('./base.mjs').Connector} Connector */
/** @typedef {{device_id:string, name:string, kind:string, state:string, device_class:string|null, unit:string|null, level:number|null, actions:string[]}} Device */

/** kind → action → [service, what it needs]. Scripts, scenes, automations, groups, valves and alarms are not here on purpose: nobody can tell from the name what they set in motion. */
const ACTIONS = {
  light: { on: ['turn_on'], off: ['turn_off'], brightness: ['turn_on', 'brightness_pct', 1, 100] },
  switch: { on: ['turn_on'], off: ['turn_off'] },
  input_boolean: { on: ['turn_on'], off: ['turn_off'] },
  fan: { on: ['turn_on'], off: ['turn_off'] },
  climate: { off: ['turn_off'], temperature: ['set_temperature', 'temperature', 5, 35] },
  cover: { open: ['open_cover'], close: ['close_cover'], stop: ['stop_cover'] },
  lock: { lock: ['lock'], unlock: ['unlock'] },
};
export const HOME_ACTIONS = Object.freeze(['on', 'off', 'brightness', 'temperature', 'open', 'close', 'stop', 'lock', 'unlock']);
const ACTION_BG = { on: 'Включва', off: 'Изключва', brightness: 'Променя светлината на', temperature: 'Променя температурата на', open: 'Отваря', close: 'Затваря', stop: 'Спира', lock: 'Заключва', unlock: 'Отключва' };
/** Read, never changed. */
const SENSORS = new Set(['sensor', 'binary_sensor']);

const INDOOR_COVERS = new Set(['awning', 'blind', 'curtain', 'shade', 'shutter']);
/** A plain switch often drives a door opener, a siren or a cooker. */
const RISKY_NAME = /врат|порт(?:а|и|ал)|гараж|ключалк|брав|бариер|домофон|аларм|сирен|котлон|печк|фурн|котел|бойлер|door|gate|garage|lock|barrier|intercom|alarm|siren|stove|oven|cooker|heater|boiler/i;

const LOOKS = { light: 'write', switch: 'write', input_boolean: 'write', fan: 'write', climate: 'write' };

/**
 * 'write' for what stays inside the room. 'delete' for everything that can let somebody in or do harm, and for whatever is not known for sure:
 * that class is always shown to the owner, each time, and no rule can switch the question off.
 * @param {Pick<Device, 'device_id'|'name'|'kind'|'device_class'>} device @param {string} action @returns {'write'|'delete'}
 */
export function homeRisk(device, action) {
  const named = RISKY_NAME.test(`${device.name} ${device.device_id.replaceAll('_', ' ')}`);
  if (device.kind === 'lock') return action === 'lock' ? 'write' : 'delete';
  if (device.kind === 'cover') return INDOOR_COVERS.has(device.device_class ?? '') && !named ? 'write' : 'delete';
  return LOOKS[device.kind] === 'write' && (!named || device.kind === 'climate') ? 'write' : 'delete';
}

/** @param {Device} device @param {string} action @param {number|undefined} value @returns {{service:string, data:object}} */
export function homeAction(device, action, value) {
  const known = Object.hasOwn(ACTIONS, device.kind) && Object.hasOwn(ACTIONS[device.kind], action) ? ACTIONS[device.kind][action] : null;
  if (!known || !device.actions.includes(action)) {
    const can = device.actions.length ? `Може: ${device.actions.join(', ')}.` : 'То само се чете.';
    throw new KapkaError('bad_request', 'this device has no such action', { userMessage: `„${device.name}“ не може това. ${can}` });
  }
  const [service, field, min, max] = known;
  if (!field) {
    if (value !== undefined) throw new KapkaError('bad_request', 'a value that is not needed', { userMessage: 'Това действие няма стойност.' });
    return { service, data: {} };
  }
  if (typeof value !== 'number' || !(value >= min && value <= max)) throw new KapkaError('bad_request', 'a wrong value', { userMessage: `Стойността трябва да е от ${min} до ${max}.` });
  return { service, data: { [field]: value } };
}

/** @param {Device} device @param {string} action @param {number} [value] */
export const homeSummary = (device, action, value) => `${ACTION_BG[action] ?? action} „${device.name}“${value === undefined ? '' : action === 'brightness' ? ` на ${value}%` : ` на ${value}°`}`;

/** @param {{id:string, name:unknown, state:unknown, device_class?:unknown, unit?:unknown, level?:unknown}} d @returns {Device} */
export function homeDevice({ id, name, state, device_class: type, unit, level }) {
  const kind = id.split('.')[0];
  return {
    device_id: id, name: oneLine(name, 200) || id, kind, state: oneLine(state, 100), device_class: oneLine(type, 60) || null, unit: oneLine(unit, 20) || null, level: typeof level === 'number' ? level : null,
    actions: Object.hasOwn(ACTIONS, kind) && state !== 'unavailable' ? Object.keys(ACTIONS[kind]) : [],
  };
}

const MAX_LIST = 100;
/** Without a word only what can be switched is shown; the sensors come when they are looked for. @param {Device[]} all @param {unknown} query */
export function homeFind(all, query) {
  const words = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const found = all.filter((d) => (Object.hasOwn(ACTIONS, d.kind) || (words.length && SENSORS.has(d.kind))) && words.every((w) => `${d.name} ${d.device_id}`.toLowerCase().includes(w)));
  return { items: found.slice(0, MAX_LIST), more: found.length > MAX_LIST };
}

/** @param {Device[]} items @param {boolean} [more] */
export function homeText(items, more = false) {
  if (!items.length) return 'Няма такива устройства.';
  return items.map((d) => `- ${d.name}: ${d.state}${d.unit ? ` ${d.unit}` : ''}${d.level === null ? '' : ` (${d.level})`}, ${d.actions.length ? `може: ${d.actions.join(', ')}` : 'само се чете'}, device_id: ${d.device_id}`).join('\n') + (more ? '\nИма още устройства. Потърси по име.' : '');
}

export const HOME_CHANGED = Object.freeze({ ok: false, text: 'Състоянието на устройството се е променило междувременно. Нищо не е направено. Прочети го отново.' });

// ---------- Home Assistant ----------

/** The key travels with every request: https, or a neighbour that the person who runs the server has named in KAPKA_LAN_HOSTS. */
export function keyAddress(url, lanHosts = []) {
  const u = URL.canParse(url ?? '') ? new URL(url) : null;
  const near = u && (lanHosts.includes(u.host) || lanHosts.includes(u.hostname));
  if (!u || u.username || u.password || u.search || u.hash || !(u.protocol === 'https:' || (u.protocol === 'http:' && near))) {
    throw new KapkaError('bad_request', 'an address without https', { userMessage: 'Нужен е адрес с https://, без параметри. Адрес в домашната мрежа се разрешава с KAPKA_LAN_HOSTS във файла .env.' });
  }
  return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
}

/** @param {{safeFetch:import('../web.mjs').SafeFetch, lanHosts?:string[]}} deps @returns {Connector} */
export function createHomeConnector({ safeFetch, lanHosts = [] }) {
  const parts = areaParts('home', 'home');
  const { title_bg: title } = PROVIDERS.home_assistant;

  async function api(connection, secret, path, { body, signal } = {}) {
    const response = await safeFetch(`${keyAddress(connection.url, lanHosts)}/api${path}`, {
      method: body === undefined ? 'GET' : 'POST', headers: { authorization: `Bearer ${secret.bearer}`, accept: 'application/json', ...(body !== undefined && { 'content-type': 'application/json' }) },
      ...(body !== undefined && { body: JSON.stringify(body) }), signal, max_bytes: 8 * 1024 * 1024, max_redirects: 0,
    });
    const text = await response.text();
    if (response.status === 401) throw new KapkaError('unauthorized', 'Home Assistant refused the key', { userMessage: 'Home Assistant не приема ключа. Махни връзката и я свържи с нов ключ.' });
    if (response.status === 404) throw new KapkaError('not_found', 'Home Assistant: no such thing', { userMessage: 'Няма такова устройство, или на този адрес няма Home Assistant.' });
    if (!response.ok) throw new KapkaError(response.status === 400 ? 'bad_request' : 'upstream', `Home Assistant answered ${response.status}`, { userMessage: 'Home Assistant отказа. Виж устройството там.' });
    try {
      return JSON.parse(text);
    } catch {
      throw new KapkaError('upstream', 'Home Assistant gave an answer that is not JSON', { userMessage: 'На този адрес не отговаря Home Assistant.' });
    }
  }

  const read = (s) => homeDevice({
    id: String(s.entity_id), name: cleanText(s.attributes?.friendly_name, 200), state: s.state, device_class: s.attributes?.device_class, unit: s.attributes?.unit_of_measurement,
    level: s.attributes?.temperature ?? (typeof s.attributes?.brightness === 'number' ? Math.round((s.attributes.brightness / 255) * 100) : null),
  });
  const one = async (connection, secret, id, signal) => read(await api(connection, secret, `/states/${encodeURIComponent(needId(id, 'device_id'))}`, { signal }));

  const doers = {
    async list(connection, secret, input, { signal }) {
      const states = await api(connection, secret, '/states', { signal });
      if (!Array.isArray(states)) throw new KapkaError('upstream', 'Home Assistant gave no list');
      const { items, more } = homeFind(states.filter((s) => /^[a-z_]+\.[\w]+$/.test(s?.entity_id ?? '')).map(read), input.query);
      return { ok: true, text: homeText(items, more), data: { items } };
    },
    async state(connection, secret, input, { signal }) {
      const device = await one(connection, secret, input.device_id, signal);
      return { ok: true, text: homeText([device]), data: { device } };
    },
    async control(connection, secret, input, { signal }) {
      const device = await one(connection, secret, input.device_id, signal);
      if (input.expected_state !== undefined && device.state !== input.expected_state) return HOME_CHANGED;
      const { service, data } = homeAction(device, needText(input.action, 'действие', 40), input.value);
      await api(connection, secret, `/services/${device.kind}/${service}`, { body: { entity_id: device.device_id, ...data }, signal });
      const now = await one(connection, secret, input.device_id, signal).catch(() => null);
      return { ok: true, text: `Домът прие командата. ${now ? `Състояние сега: ${homeText([now]).slice(2)}` : 'Не мога да прочета новото състояние.'} Бавно устройство може да се промени след малко.`, data: { ...(now && { device: now }) } };
    },
  };

  const noSignin = async () => { throw new KapkaError('invalid_state', 'connected with a key', { userMessage: 'Тук няма страница за вход. Махни връзката и я свържи отново с нов ключ.' }); };
  return {
    provider: 'home_assistant',
    own_tools: true,
    supported_events: [],
    shortcuts: parts.shortcuts,
    status: () => ({ status: 'работи', name: title, kind: 'connector', detail: 'Адресът и ключът се дават при свързване.' }),
    authStart: noSignin,
    authFinish: noSignin,
    listTools: async () => structuredClone(parts.tools),
    async check(connection, secret) {
      await api(connection, secret, '/');
      return {};
    },
    async callTool(connection, secret, name, input, opts = {}) {
      if (!parts.tools.some((t) => t.name === name)) throw new KapkaError('not_found', 'no such tool', { userMessage: 'Това приложение няма такъв инструмент.' });
      return doers[name.split('.')[1]](connection, secret, input ?? {}, opts);
    },
  };
}
