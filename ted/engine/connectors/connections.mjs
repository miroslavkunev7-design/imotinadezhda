// The connected apps of one owner: sign-in, keys at rest, refresh, the list of tools the owner has seen, and the one door through which every app call goes.
import { KapkaError } from '../errors.mjs';
import { EVENTS } from '../events.mjs';
import { newId } from '../ids.mjs';
import { classify } from '../rules/classify.mjs';
import { sha256Hex } from '../secrets.mjs';
import { addMs, nowIso } from '../time.mjs';
import { readWebUrl } from '../web.mjs';
import { PROVIDERS, oneLine, signinNeeded, toolHash } from './base.mjs';

/** @typedef {import('../types.mjs').Connection} Connection */
/** @typedef {import('../types.mjs').ConnectionPublic} ConnectionPublic */
/** @typedef {import('./base.mjs').Connector} Connector */
/** @typedef {import('./base.mjs').ConnectorTool} ConnectorTool */
/** @typedef {import('./base.mjs').ConnectorResult} ConnectorResult */

/** @typedef {Object} Connections
 * @property {(input:{provider:Connection['provider'], label?:string, url?:string, access?:Connection['access'], bearer?:string}) => Promise<{connection:ConnectionPublic, auth_url?:string}>} create
 * @property {(connectionId:string, params:{code?:string, error?:string, iss?:string}) => Promise<ConnectionPublic>} finishAuth   the caller found the row with system.findConnectionByState(sha256Hex(state)); `iss` is the parameter of the same name in the callback address
 * @property {(id:string) => Promise<{auth_url:string}>} reconnect
 * @property {(id:string, patch:{enabled?:boolean, access?:Connection['access'], tool_permissions?:object, label?:string}) => Promise<ConnectionPublic>} update
 * @property {(id:string) => Promise<void>} remove
 * @property {() => Promise<ConnectionPublic[]>} list
 * @property {(id:string, opts?:{by?:'owner'|'agent', hashes?:string[]}) => Promise<Array<ConnectorTool & {changed:boolean}>>} tools   only `by:'owner'` accepts new and changed tools; `hashes`: only these versions, the ones the owner has read
 * @property {(id:string, name:string, input:object, opts:{signal:AbortSignal, idempotency_key:string}) => Promise<ConnectorResult & {read_only:boolean}>} call
 * @property {(kind:'mail'|'calendar'|'drive') => Promise<Connection|null>} shortcutTarget
 * @property {(id:string) => Promise<{ok:boolean, detail_bg:string}>} test   calls something that only reads
 * @property {(id:string, input:{op:string, item:object}) => Promise<void>} addSim   only for the simulated apps
 */

const AUTH_VALID_MS = 10 * 60000;
const REFRESH_BEFORE_MS = 60000;
const ACCESS = ['read', 'read_write'];
const DECISIONS = ['allow', 'ask', 'deny'];
const ONLY_READ = 'Това приложение е само за четене.';
const NEEDS_SIGNIN = new Set(['needs_signin', 'unauthorized']);

const bad = (message, userMessage) => new KapkaError('bad_request', message, { userMessage });
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** @param {Connection} row @returns {ConnectionPublic} */
export function publicConnection(row) {
  const { secret_enc: _secret, oauth_enc: _oauth, oauth_state: _state, ...rest } = row;
  return rest;
}

/**
 * @param {{store:import('../store/store.mjs').UserStore, connectors:Record<string, Connector>, cipher:ReturnType<typeof import('../secrets.mjs').createCipher>, services:any, publicApiUrl:string, emit:Function}} deps
 * @returns {Connections}
 */
export function createConnections({ store, connectors, cipher, services, publicApiUrl, emit }) {
  const redirectUri = `${String(publicApiUrl).replace(/\/+$/, '')}/v1/connections/callback`;

  const tell = async (row) => {
    await emit(EVENTS.CONNECTION_UPDATED, { connection: publicConnection(row) });
    return row;
  };

  async function need(id) {
    const row = typeof id === 'string' ? await store.get('connections', id) : null;
    if (!row) throw new KapkaError('not_found', 'no such connection', { userMessage: 'Няма такава връзка.' });
    return row;
  }

  function connectorOf(provider) {
    const connector = Object.hasOwn(connectors, provider) ? connectors[provider] : null;
    if (!connector) throw new KapkaError('adapter_unavailable', `no connector for ${provider}`, { userMessage: 'Това приложение не е налично тук.' });
    return connector;
  }

  async function allRows(where = {}) {
    const rows = [];
    let cursor;
    do {
      const page = await store.list('connections', { where, limit: 1000, cursor });
      rows.push(...page.items);
      cursor = page.next_cursor;
    } while (cursor);
    return rows;
  }

  const nameOf = (row) => row.label || PROVIDERS[row.provider].title_bg;

  const appOf = (row, label = row.label) => (row.kind === 'mcp' ? `mcp:${label}` : row.provider);

  /** A rule was given for one app. It must not pass to another one that later has the same name. @param {{apps?:string[], connection_id?:string}} gone @param {string} why */
  async function endRules(gone, why) {
    const off = await services.rules.switchOffFor(gone);
    if (!off.length) return;
    const titles = off.slice(0, 5).map((r) => `„${oneLine(r.title, 100)}“`).join(', ');
    await services.notifications.create({
      kind: 'system', title: off.length === 1 ? 'Изключих едно правило' : `Изключих ${off.length} правила`, link: { panel: 'rules' }, dedupe_key: `rules-off:${newId('con')}`,
      body: `${why} Затова спрях ${titles}${off.length > 5 ? ` и още ${off.length - 5}` : ''}. Ако искаш да важи пак, прегледай го и го включи от „Правила“.`,
    });
  }

  /** Rules name an MCP server by its label (`mcp:<label>`), so two servers must not share one. */
  async function freeLabel(provider, wanted, exceptId) {
    const label = oneLine(wanted, 100);
    if (!label) throw bad('the label is empty', 'Връзката трябва да има име.');
    if (provider !== 'mcp') return label;
    const taken = new Set((await allRows({ provider: 'mcp' })).filter((r) => r.id !== exceptId).map((r) => r.label.toLowerCase()));
    let free = label;
    for (let n = 2; taken.has(free.toLowerCase()); n++) free = `${label} ${n}`;
    return free;
  }

  // ---------- keys ----------

  const open = async (row) => (row.secret_enc ? JSON.parse(await cipher.decrypt(row.secret_enc, row.id)) : {});
  const seal = (secret, id) => cipher.encrypt(JSON.stringify(secret), id);

  /** The access has ended, unless somebody has signed in again in the meantime. */
  async function markExpired(row) {
    const marked = await store.updateIf('connections', row.id, { status: 'expired' }, { status: 'connected', secret_enc: row.secret_enc });
    if (!marked) return;
    await tell(marked);
    await services.notifications.create({
      kind: 'system', title: `Връзката с ${nameOf(row)} изтече`, body: 'Свържи приложението отново, за да мога да го ползвам.',
      link: { panel: 'apps', id: row.id }, dedupe_key: `connection-expired:${row.id}:${nowIso().slice(0, 10)}`,
    });
  }

  /**
   * New tokens for this row. When another job refreshed first, its tokens are taken: a refresh token often works only once.
   * @returns {Promise<{row:Connection, secret:object}>}
   */
  async function refresh(row, secret) {
    const connector = connectorOf(row.provider);
    if (!connector.refresh || !secret.refresh_token) throw signinNeeded('the access has ended');
    let fresh;
    try {
      fresh = await connector.refresh(row, secret);
    } catch (e) {
      if (!NEEDS_SIGNIN.has(e?.code)) throw e;
      // the other job may have its answer and be just about to store it
      for (let tries = 0; tries < 4; tries++) {
        if (tries) await wait(150 * tries);
        const now = await store.get('connections', row.id);
        if (!now) throw e;
        if (now.secret_enc !== row.secret_enc) return { row: now, secret: await open(now) };
      }
      throw e;
    }
    const next = { ...fresh.secret, ...(fresh.expires_at && { expires_at: fresh.expires_at }) };
    const saved = await store.updateIf('connections', row.id, { secret_enc: await seal(next, row.id) }, { secret_enc: row.secret_enc });
    // a lost race: the newer row stays as it is, and the tokens in hand are good too
    return { row: saved ?? { ...row }, secret: next };
  }

  /** Runs `work` with valid keys. A refusal (401) means the request was not taken, so it is tried once more with new tokens. */
  async function withSecret(row, work) {
    let current = { row, secret: await open(row) };
    try {
      let refreshed = false;
      if (current.secret.expires_at && Date.parse(current.secret.expires_at) <= Date.parse(nowIso()) + REFRESH_BEFORE_MS) {
        current = await refresh(current.row, current.secret);
        refreshed = true;
      }
      try {
        return await work(current.secret, current.row);
      } catch (e) {
        if (!NEEDS_SIGNIN.has(e?.code) || refreshed || !current.secret.refresh_token) throw e;
        current = await refresh(current.row, current.secret);
        return await work(current.secret, current.row);
      }
    } catch (e) {
      if (!NEEDS_SIGNIN.has(e?.code)) throw e;
      await markExpired(current.row);
      throw new KapkaError('not_connected', 'the access to the app has ended', { userMessage: `Връзката с ${nameOf(row)} изтече. Свържи я отново от „Приложения“.` });
    }
  }

  function checkUsable(row) {
    if (!row.enabled || row.status === 'disabled') throw new KapkaError('invalid_state', 'the connection is switched off', { userMessage: `Връзката с ${nameOf(row)} е изключена.` });
    if (row.status === 'needs_auth' || row.status === 'expired') {
      throw new KapkaError('not_connected', `the connection is ${row.status}`, { userMessage: `Връзката с ${nameOf(row)} чака вход. Свържи я отново от „Приложения“.` });
    }
  }

  // ---------- sign-in ----------

  async function begin(row) {
    const { url, oauth_state: state, code_verifier: verifier, external, client_secret: clientSecret } = await connectorOf(row.provider).authStart(row, redirectUri);
    if (!URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)) throw new KapkaError('upstream', 'the sign-in address is not a web address');
    // what the sign-in needs waits encrypted; the working connection does not change before the new one is ready
    const pending = { code_verifier: verifier, external: external ?? {}, expires_at: addMs(nowIso(), AUTH_VALID_MS), ...(clientSecret && { client_secret: clientSecret }) };
    const saved = await store.update('connections', row.id, { oauth_state: await sha256Hex(state), oauth_enc: await seal(pending, row.id) });
    return { row: saved, url };
  }

  const stale = () => new KapkaError('invalid_state', 'the sign-in is unknown, used or too old', { userMessage: 'Този вход вече не важи. Започни свързването отначало.' });

  async function finishAuth(id, { code, error, iss } = {}) {
    const row = await need(id);
    if (!row.oauth_state || !row.oauth_enc) throw stale();
    // first of all: this answer can never be used again, whatever happens next
    const taken = await store.updateIf('connections', id, { oauth_state: null, oauth_enc: null }, { oauth_state: row.oauth_state });
    if (!taken) throw stale();
    const fail = async (e) => {
      const known = KapkaError.from(e);
      const now = await store.get('connections', id);
      if (now) await tell(await store.update('connections', id, { last_error: known.code }));
      throw known;
    };
    try {
      const pending = JSON.parse(await cipher.decrypt(row.oauth_enc, id));
      if (!(pending.expires_at > nowIso())) throw stale();
      const { issuer, iss_required: issRequired } = pending.external;
      // RFC 9207: an answer of another sign-in server must not be taken for this one
      if ((iss !== undefined && iss !== null && iss !== '' && issuer && iss !== issuer) || (issRequired && !iss)) {
        throw new KapkaError('forbidden', 'the answer is from another issuer', { userMessage: 'Отговорът за вход идва от друго място. Спрях свързването.' });
      }
      if (error) throw new KapkaError('forbidden', 'the sign-in was refused', { userMessage: error === 'access_denied' ? 'Отказа достъпа, затова нищо не е свързано.' : 'Входът не беше завършен. Опитай пак.' });
      if (typeof code !== 'string' || !code || code.length > 4096) throw bad('no code', 'Входът не беше завършен. Опитай пак.');
      const connector = connectorOf(row.provider);
      const { secret, account, scopes } = await connector.authFinish(taken, { code, code_verifier: pending.code_verifier, redirectUri, external: pending.external, client_secret: pending.client_secret });
      const patch = { secret_enc: await seal(secret, id), account: oneLine(account, 320) || null, scopes, external: pending.external, status: 'connected', last_error: null };
      const now = await store.get('connections', id);
      if (!now) {
        await connector.revoke?.({ ...taken, external: pending.external }, secret).catch(() => {});
        throw new KapkaError('not_found', 'the connection was removed during the sign-in', { userMessage: 'Връзката беше премахната междувременно.' });
      }
      await store.update('connections', id, patch);
    } catch (e) {
      return fail(e);
    }
    await refreshTools(await need(id), false).catch(() => {}); // the list can be read later too
    return publicConnection(await tell(await need(id)));
  }

  // ---------- tools ----------

  /** @returns {Promise<Array<ConnectorTool & {changed:boolean}>>} */
  async function refreshTools(row, accept, hashes) {
    const connector = connectorOf(row.provider);
    const listed = await withSecret(row, (secret, now) => connector.listTools(now, secret));
    return saveTools(row.id, connector, listed, accept, hashes);
  }

  async function saveTools(id, connector, listed, accept, hashes) {
    for (let tries = 0; tries < 20; tries++) {
      const row = await need(id);
      const before = new Map((row.tools_cache ?? []).map((t) => [t.name, t]));
      const shown = [];
      for (const { name, description, input_schema: schema, read_only: readOnly } of listed) {
        const tool = { name, description, input_schema: schema, read_only: readOnly === true };
        const hash = await toolHash(tool);
        const old = before.get(name);
        shown.push({ ...tool, hash, changed: !connector.own_tools && (!old || old.changed === true || old.hash !== hash) });
      }
      const cache = accept ? shown.map((t) => ({ ...t, changed: t.changed && Boolean(hashes) && !hashes.includes(t.hash) })) : shown;
      const saved = await store.updateIf('connections', id, { tools_cache: cache }, { tools_cache: row.tools_cache });
      if (saved) {
        await tell(saved);
        return hashes ? cache : shown;
      }
    }
    throw new KapkaError('conflict', 'the tools could not be saved');
  }

  /** Whether this call only reads. For our own connectors it is written in the code; for a remote server its word is not enough. @returns {{read_only:boolean}|null} */
  async function describe(row, connector, name, input) {
    if (connector.own_tools) {
      const tool = (await connector.listTools(row, {})).find((t) => t.name === name);
      return tool ? { read_only: tool.read_only } : null;
    }
    if (!row.tools_cache.some((t) => t.name === name)) return null;
    return { read_only: classify(/** @type {any} */ ({ name: 'app_call' }), { tool: name, input }, { connection: row }) === 'read' };
  }

  async function call(id, name, input, { signal, idempotency_key: key } = {}) {
    const row = await need(id);
    checkUsable(row);
    const connector = connectorOf(row.provider);
    const tool = await describe(row, connector, name, input);
    if (!tool) throw new KapkaError('not_found', 'no such tool in this connection', { userMessage: `${nameOf(row)} няма такъв инструмент. Виж списъка с app_list_tools.` });
    if (!tool.read_only && row.access !== 'read_write') {
      throw new KapkaError('forbidden', 'the connection only reads', { userMessage: `Връзката с ${nameOf(row)} е само за четене. Нищо не е променено.` });
    }
    if (row.tool_permissions?.[name] === 'deny') throw new KapkaError('denied_by_rule', 'the owner has forbidden this tool', { userMessage: 'Забранил си това действие за тази връзка.' });
    const result = await withSecret(row, (secret, now) => connector.callTool(now, secret, name, input ?? {}, { signal, idempotency_key: key }));
    await store.updateIf('connections', id, { last_used_at: nowIso(), last_error: null }, {});
    return { ...result, read_only: tool.read_only };
  }

  // ---------- the owner's screen ----------

  async function create({ provider, label, url, access = 'read', bearer } = {}) {
    if (!Object.hasOwn(PROVIDERS, provider ?? '')) throw bad('unknown provider', 'Не познавам такова приложение.');
    if (!ACCESS.includes(access)) throw bad('unknown access', 'Достъпът е или само за четене, или за четене и промяна.');
    const { kind, title_bg: title, read_only: readOnly } = PROVIDERS[provider];
    if (kind !== 'mcp' && kind !== 'key' && (url !== undefined || bearer !== undefined)) throw bad('url and bearer are only for mcp', 'Адрес и ключ се дават само за MCP сървър, умен дом и 1Password.');
    if (readOnly && access !== 'read') throw bad('this app is only read', ONLY_READ);
    const connector = connectorOf(provider);
    const { status, detail } = connector.status();
    if (status === 'нужен е ключ') throw new KapkaError('needs_key', `${provider} is not set up`, { userMessage: `${title} още не е настроен. ${detail ?? ''}`.trim() });
    if (status === 'изключено') throw new KapkaError('adapter_unavailable', `${provider} is switched off`, { userMessage: `${title} е изключен.` });
    let address = null;
    if (kind === 'mcp' || kind === 'key') {
      const u = readWebUrl(url);
      if (u.hash) throw bad('an address with a fragment', 'Адресът на сървъра не трябва да съдържа #.');
      address = u.href;
      if (bearer !== undefined && (typeof bearer !== 'string' || !/^[\x21-\x7e]{1,8192}$/.test(bearer))) throw bad('an unreadable key', 'Ключът съдържа непозволени знаци.');
      if (kind === 'key' && !bearer) throw bad('no key', 'Липсва ключът за достъп.');
    }
    // two password managers or two homes would leave it unclear which one is used
    if (kind === 'key' && (await allRows({ provider })).length) throw new KapkaError('invalid_state', 'already connected', { userMessage: `${title} вече е свързан. Първо прекъсни старата връзка.` });
    const id = newId('con');
    const row = {
      id, provider, kind, access, url: address, label: await freeLabel(provider, label || (kind === 'mcp' ? new URL(address).host : title)),
      ...(bearer && { secret_enc: await seal({ bearer }, id) }), ...(kind === 'sim' && { status: 'connected', account: 'Симулация' }),
    };

    if (kind === 'sim') {
      const saved = await store.insert('connections', row);
      await saveTools(id, connector, await connector.listTools(saved, {}), false);
      return { connection: publicConnection(await need(id)) };
    }
    if (kind === 'key') {
      // nothing is stored before the other side has really answered to this key
      let checked;
      try {
        checked = await connector.check({ ...row, user_id: store.userId, external: {}, tools_cache: [] }, { bearer });
      } catch (e) {
        if (NEEDS_SIGNIN.has(e?.code)) throw bad('the key was refused', `${title} не прие този ключ. Провери го и опитай пак.`);
        throw e;
      }
      await store.insert('connections', { ...row, status: 'connected', account: oneLine(checked.account, 320) || null });
      await saveTools(id, connector, await connector.listTools(row, {}), false);
      return { connection: publicConnection(await need(id)) };
    }
    if (kind === 'mcp') {
      // a server that opens with the key, or without any, needs no sign-in
      let listed = null;
      try {
        listed = await connector.listTools({ ...row, user_id: store.userId, external: {}, tools_cache: [] }, bearer ? { bearer } : {});
      } catch (e) {
        if (!NEEDS_SIGNIN.has(e?.code)) throw e;
        if (bearer) throw bad('the server refused the key', 'Сървърът не прие този ключ. Провери го и опитай пак.');
      }
      if (listed) {
        await endRules({ apps: [appOf(row)] }, `Свърза ново приложение с име „${row.label}“, а правилото беше отпреди него.`);
        await store.insert('connections', { ...row, status: 'connected' });
        await saveTools(id, connector, listed, false);
        return { connection: publicConnection(await need(id)) };
      }
    }
    if (kind === 'mcp') await endRules({ apps: [appOf(row)] }, `Свърза ново приложение с име „${row.label}“, а правилото беше отпреди него.`);
    const inserted = await store.insert('connections', { ...row, status: 'needs_auth' });
    try {
      const started = await begin(inserted);
      await tell(started.row);
      return { connection: publicConnection(started.row), auth_url: started.url };
    } catch (e) {
      await store.remove('connections', id); // nothing the owner could do with it
      throw e;
    }
  }

  async function reconnect(id) {
    const row = await need(id);
    if (row.kind === 'sim') throw new KapkaError('invalid_state', 'a simulated app has no sign-in', { userMessage: 'Симулираното приложение не иска вход.' });
    const started = await begin(row);
    await tell(started.row);
    return { auth_url: started.url };
  }

  /** The address and the provider of a connection never change: another address is another app, with a new row and without the old rules. */
  async function update(id, patch) {
    const row = await need(id);
    if (!isObject(patch)) throw bad('no patch', 'Не е казано какво да се промени.');
    const change = {};
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) continue;
      if (key === 'enabled' && typeof value === 'boolean') change.enabled = value;
      else if (key === 'access' && ACCESS.includes(value)) {
        if (value !== 'read' && PROVIDERS[row.provider].read_only) throw bad('this app is only read', ONLY_READ);
        change.access = value;
      }
      else if (key === 'label' && typeof value === 'string') change.label = await freeLabel(row.provider, value, id);
      else if (key === 'tool_permissions' && isObject(value) && Object.keys(value).length <= 1000 && Object.entries(value).every(([name, d]) => name.length <= 200 && DECISIONS.includes(d))) change.tool_permissions = value;
      else throw bad(`wrong ${oneLine(key, 40)}`, 'Тази промяна не може да се направи.');
    }
    if (!Object.keys(change).length) return publicConnection(row);
    if (row.kind === 'mcp' && change.label !== undefined && change.label !== row.label) {
      await endRules({ apps: [appOf(row), appOf(row, change.label)] }, `Приложението „${row.label}“ вече се казва „${change.label}“, а правилата го познават по името.`);
    }
    return publicConnection(await tell(await store.update('connections', id, change)));
  }

  async function remove(id) {
    const row = await need(id);
    const others = row.kind === 'google' ? (await allRows({ kind: 'google' })).filter((r) => r.id !== id && r.secret_enc) : [];
    const lastOfKind = row.kind === 'mcp' || !(await allRows({ provider: row.provider })).some((r) => r.id !== id);
    await endRules({ ...(lastOfKind && { apps: [appOf(row)] }), connection_id: id }, `Премахна приложението „${nameOf(row)}“.`);
    // here the access ends at once; the provider is told after that
    await store.remove('connections', id);
    // Google takes back the access of all its apps together, so it is asked only with the last one
    if (!row.secret_enc || others.length || !connectors[row.provider]?.revoke) return;
    try {
      await connectors[row.provider].revoke(row, await open(row));
    } catch {
      await services.notifications.create({
        kind: 'system', title: `Премахнах ${nameOf(row)}`, body: 'Ключът тук е изтрит, но приложението не потвърди, че достъпът е спрян. Провери го и в настройките на самото приложение.',
        link: { panel: 'apps' }, dedupe_key: `connection-revoke:${id}`,
      });
    }
  }

  async function shortcutTarget(area) {
    const fits = (await allRows({ enabled: true })).filter((r) => PROVIDERS[r.provider]?.area === area && connectors[r.provider]?.shortcuts);
    const real = fits.filter((r) => r.kind !== 'sim');
    // when the real one waits for a sign-in, invented data must not take its place
    return (real.length ? real : fits).find((r) => r.status === 'connected' || r.status === 'error') ?? null;
  }

  async function test(id) {
    const row = await need(id);
    const { area } = PROVIDERS[row.provider];
    try {
      checkUsable(row);
      const opts = { signal: AbortSignal.timeout(20000), idempotency_key: `test:${id}` };
      const { check } = connectorOf(row.provider);
      let detail;
      if (check) {
        const { account } = await withSecret(row, (secret, now) => check(now, secret));
        await store.updateIf('connections', id, { last_used_at: nowIso(), last_error: null, ...(account && { account: oneLine(account, 320) }) }, {});
        detail = `Връзката работи.${account ? ` ${oneLine(account, 200)}.` : ''}`;
      } else if (area) {
        const { shortcuts } = connectorOf(row.provider);
        const now = nowIso();
        const [name, input] = { mail: [shortcuts.search, { query: '', max: 1 }], calendar: [shortcuts.list, { from: now, to: addMs(now, 86400000) }], drive: [shortcuts.search, { query: 'а', max: 1 }], contacts: [shortcuts.search, { query: 'а', max: 1 }], home: [shortcuts.list, {}] }[area];
        await call(id, name, input, opts);
        detail = row.kind === 'sim' ? 'Симулацията работи. Данните са измислени.' : 'Връзката работи.';
      } else detail = `Връзката работи. Инструменти: ${(await refreshTools(row, false)).length}.`;
      return { ok: true, detail_bg: detail };
    } catch (e) {
      const { code: problem, userMessage } = KapkaError.from(e);
      await store.updateIf('connections', id, { last_error: problem }, {}); // seen until the next call that works
      return { ok: false, detail_bg: userMessage };
    }
  }

  return {
    create,
    finishAuth,
    reconnect,
    update,
    remove,
    list: async () => (await allRows()).map(publicConnection),
    async tools(id, { by = 'agent', hashes } = {}) {
      const row = await need(id);
      checkUsable(row);
      return refreshTools(row, by === 'owner', hashes);
    },
    call,
    shortcutTarget,
    /**
     * The password manager the owner has connected, for one piece of work. Null when there is none; an owner who has switched it off means it.
     * Only signin.mjs asks for it: what it gives never goes to a tool. @template T @param {(adapter:import('../passwords/base.mjs').PasswordAdapter) => Promise<T>} work @returns {Promise<{value:T}|null>}
     */
    async withPasswords(work) {
      const [row] = await allRows({ provider: 'onepassword' });
      if (!row) return null;
      checkUsable(row);
      return { value: await withSecret(row, (secret, now) => work(connectorOf('onepassword').passwords(now, secret))) };
    },
    /** For the scheduler: what is new in the app since `cursor`. */
    async poll(row, cursor) {
      const connector = connectorOf(row.provider);
      if (!connector.poll) throw new KapkaError('adapter_unavailable', `${row.provider} cannot be watched`);
      return withSecret(row, (secret, now) => connector.poll(now, secret, cursor));
    },
    test,
    async addSim(id, { op, item } = {}) {
      const row = await need(id);
      const connector = connectorOf(row.provider);
      if (!connector.addItem) throw bad('not a simulated app', 'Това може само в симулирано приложение.');
      await connector.addItem(row, op, item);
      await tell(await need(id));
    },
  };
}
