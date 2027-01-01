// Signing in to a site for Kapka: the only code that ever holds a password, only in memory and only for one call.
// Nothing here puts a value into a row, an event, an error or a log line. Errors from below are thrown away and written anew, because they could repeat what was typed.
import { KapkaError } from './errors.mjs';
import { EVENTS } from './events.mjs';
import { randomToken } from './ids.mjs';
import { redactText, sha256Hex } from './secrets.mjs';
import { addMs, nowIso } from './time.mjs';
import { isPng, publicSignin, screenAllowed, setCurrent, toBase64 } from './computers/base.mjs';
import { maskUsername } from './passwords/base.mjs';
import { webUrl } from './rules/classify.mjs';
import { listAll } from './rules/engine.mjs';

/** @typedef {import('./types.mjs').SigninRequest} SigninRequest */
/** @typedef {import('./types.mjs').SiteLogin} SiteLogin */
/** @typedef {import('./types.mjs').Computer} Computer */
/** @typedef {'owner_typed'|'password_manager'|'takeover'} Method */

/** @typedef {Object} Signin
 * @property {(run:import('./types.mjs').Run, input:{origin:string, url:string, reason:string, computer_id?:string}, tool_use_id:string) => Promise<SigninRequest>} request
 * @property {(id:string, method:Method) => Promise<{request:SigninRequest, computer:Computer, viewer:{url:string|null}, form_url?:string, items?:Array<{vault_ref:string, title:string, username_hint:string}>}>} start
 * @property {(token:string) => Promise<{origin:string, url:string, needs_code:boolean, expires_at:string, can_save:boolean}>} form   `can_save`: a real password manager is connected and switched on
 * @property {(id:string) => Promise<{url:string|null, title:string, on_site:boolean, png_base64:string|null}>} preview   the page as it is now in the computer, before anything is typed
 * @property {(id:string|null, by:{token?:string}, values:{username?:string, password?:string, code?:string, vault_ref?:string, save?:boolean}) => Promise<{result:'done'|'needs_code'|'failed', saved?:'saved'|'exists'|'failed'}>} fill   with a token the id may be null: the token names the request
 * @property {(id:string, opts?:{save_reference?:boolean, label?:string, username_hint?:string}) => Promise<{request:SigninRequest, site_login?:SiteLogin}>} done
 * @property {(id:string) => Promise<SigninRequest>} skip
 * @property {(nowIso:string) => Promise<number>} expireDue
 * @property {(query?:{status?:string, limit?:number, cursor?:string}) => Promise<import('./types.mjs').ResultPage<SigninRequest>>} listRequests
 * @property {() => Promise<SiteLogin[]>} listLogins
 * @property {(id:string) => Promise<void>} removeLogin
 */

const FORM_MS = 10 * 60000;
/** After the owner has started, there is always at least this much time left. */
const FILL_MS = 15 * 60000;
const OPEN = ['pending', 'filling'];
const METHODS = ['owner_typed', 'password_manager', 'takeover'];
const MAX_VALUE = 1000;

/** The private form belongs to nobody who is signed in, so the token itself says whose request it is. @param {string} token @returns {string|null} the user id */
export function formTokenUser(token) {
  return /^[\w-]{32}-([\w-]{1,100})$/.exec(token ?? '')?.[1] ?? null;
}

const bad = (message, userMessage) => new KapkaError('bad_request', message, { userMessage });
const closedForm = () => new KapkaError('unauthorized', 'the form is used or expired', { userMessage: 'Този адрес е използван или е изтекъл. Отвори нов от Тед.' });
const notOpen = () => new KapkaError('invalid_state', 'the sign-in request is closed', { userMessage: 'Тази молба за вход вече е приключила.' });

/** What the owner reads when a fill does not work. Only the code of the real error is looked at. */
const SAFE_ERRORS = {
  conflict: 'Страницата вече не е на този сайт. Нищо не е попълнено.',
  not_found: 'Няма такъв запис за точно този сайт.',
  needs_key: 'Мениджърът на пароли не е свързан.',
  needs_signin: 'Връзката с 1Password вече не важи. Свържи го отново от „Приложения“.',
  not_connected: 'Връзката с 1Password вече не важи. Свържи го отново от „Приложения“.',
  invalid_state: 'Връзката с 1Password е изключена в „Приложения“.',
  adapter_unavailable: 'Компютърът не отговаря. Опитай пак.',
  timeout: 'Компютърът не отговори навреме. Виж страницата, преди да опиташ пак.',
};
function safeError(e) {
  const code = Object.hasOwn(SAFE_ERRORS, e?.code ?? '') ? e.code : 'upstream';
  return new KapkaError(code, 'the sign-in could not be filled', { userMessage: SAFE_ERRORS[code] ?? 'Входът не можа да се попълни. Опитай пак.' });
}

function readValues(values, allowed) {
  const given = Object.entries(values ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== '');
  if (!given.length || given.some(([k, v]) => !allowed.includes(k) || typeof v !== 'string' || v.length > MAX_VALUE)) throw bad('the fields of the sign-in are not valid', 'Попълни полетата за вход.');
  return Object.fromEntries(given);
}

/**
 * `publicUrl` is the address of the web app; without it form_url is relative to it.
 * @param {{store:import('./store/store.mjs').UserStore, services:any, passwords:import('./passwords/base.mjs').PasswordAdapter, emit:Function, publicUrl?:string}} deps @returns {Signin}
 */
export function createSignin({ store, services, passwords, emit, publicUrl = '' }) {
  const updated = (row) => emit(EVENTS.SIGNIN_UPDATED, { request: publicSignin(row) });
  const log = (row, summary, extra) => services.activity.append({
    type: 'signin', actor: 'owner', summary, app: 'browser', targets: [row.origin], run_id: row.run_id, task_id: row.task_id, conversation_id: row.conversation_id, ...extra,
  });

  async function need(id) {
    const row = typeof id === 'string' ? await store.get('signin_requests', id) : null;
    if (!row) throw new KapkaError('not_found', 'no such sign-in request', { userMessage: 'Няма такава молба за вход.' });
    return row;
  }

  async function needOpen(id) {
    const row = await need(id);
    if (!OPEN.includes(row.status) || row.expires_at <= nowIso()) throw notOpen();
    return row;
  }

  async function byToken(token) {
    if (formTokenUser(token) !== store.userId) throw closedForm();
    const row = await store.findOne('signin_requests', { where: { form_token_hash: await sha256Hex(token), status: 'filling', method: 'owner_typed' } });
    if (!row || !row.form_expires_at || row.form_expires_at <= nowIso()) throw closedForm();
    return row;
  }

  // ---------- the request ----------

  async function request(run, input, toolUseId) {
    const [site, page] = [webUrl(input?.origin), webUrl(input?.url)];
    if (!site || !page || site.origin !== page.origin || page.username || page.password) throw bad('origin and url must be one site', 'Страницата за вход трябва да е на същия сайт.');
    if (site.protocol !== 'https:') throw bad('only https', 'Този сайт не е защитен (няма https). Там не се въвеждат пароли.');
    const before = await store.findOne('signin_requests', { where: { run_id: run.id, tool_use_id: toolUseId } });
    if (before) return before; // the same call after a restart

    const { computers } = services;
    const computer = input.computer_id ? await computers.get(input.computer_id) : await computers.cloud();
    if (computer.status === 'revoked' || !computer.access_granted_at) throw new KapkaError('forbidden', 'no access to this computer', { userMessage: 'Няма достъп до този компютър.' });
    const row = await store.insert('signin_requests', {
      run_id: run.id, tool_use_id: toolUseId, conversation_id: run.conversation_id, task_id: run.task_id ?? null, computer_id: computer.id,
      origin: site.origin, url: page.href, reason: redactText(input.reason).slice(0, 1000).toWellFormed(),
    });
    await emit(EVENTS.SIGNIN_REQUESTED, { request: publicSignin(row) });
    await log(row, `Тед моли за вход в ${row.origin}`, { actor: 'agent' });
    await services.notifications.create({
      kind: 'decision', title: `Нужен е вход в ${new URL(row.origin).host}`, body: row.reason, link: { panel: 'computer', id: computer.id }, importance: 'high',
      ref: { type: 'signin_request', id: row.id }, dedupe_key: `signin:${row.id}`,
    });
    return row;
  }

  // ---------- the owner begins ----------

  const isCurrent = (computer, id) => computer?.current?.signin?.request_id === id;

  /** The page of the request in the browser of the computer, when it is not there already. */
  async function openPage(computer, row, call = { by: 'owner' }) {
    const { computers, browser } = services;
    const adapter = computers.adapter(computer);
    const state = await adapter.browser(computer, 'state', {}, call);
    if (state.origin === row.origin) return;
    if (computer.kind === 'cloud' && browser) await browser.open(computer, row.url);
    else await adapter.browser(computer, 'open', { url: row.url }, call);
  }

  async function start(id, method) {
    if (!METHODS.includes(method)) throw bad('unknown method', 'Неясен начин за вход.');
    const row = await needOpen(id);
    const { computers } = services;
    const target = await computers.get(row.computer_id);
    let items;
    if (method === 'password_manager') {
      if (target.kind !== 'cloud') throw new KapkaError('invalid_state', 'the password manager works only on the cloud computer', { userMessage: 'На твоя компютър въведи паролата направо в прозореца на Тед.' });
      const settings = await store.get('settings', store.userId);
      // off until the owner switches it on
      if (!settings?.cloud?.password_manager) throw new KapkaError('forbidden', 'the password manager is off', { userMessage: 'Мениджърът на пароли е изключен в Настройки → Облак.' });
      const saved = await store.findOne('site_logins', { where: { origin: row.origin, computer_id: row.computer_id } });
      items = (await passwords.find(row.origin)).map(({ vault_ref: ref, title, username_hint: hint }) => ({ vault_ref: ref, title, username_hint: hint }));
      items.sort((a, b) => Number(b.vault_ref === saved?.vault_ref) - Number(a.vault_ref === saved?.vault_ref));
    }

    const now = nowIso();
    const token = method === 'owner_typed' && target.kind === 'cloud' ? `${randomToken()}-${store.userId}` : null;
    const patch = {
      status: 'filling', method, needs_code: false, form_token_hash: token && await sha256Hex(token), form_expires_at: token && addMs(now, FORM_MS),
      ...(row.expires_at < addMs(now, FILL_MS) && { expires_at: addMs(now, FILL_MS) }),
    };
    // first the request, so that no picture is kept from here on; then the control
    const started = await store.updateIf('signin_requests', id, patch, { status: row.status, updated_at: row.updated_at });
    if (!started) throw new KapkaError('conflict', 'the request changed', { userMessage: 'Молбата току-що се промени. Опитай пак.' });
    let computer;
    try {
      computer = await computers.takeOver(row.computer_id, 'owner');
      computer = (await setCurrent(store, computer.id, { signin: { request_id: id } })) ?? computer;
      await openPage(computer, row);
    } catch (e) {
      // the request stays, the owner can try another way
      await store.updateIf('signin_requests', id, { status: 'pending', method: null, form_token_hash: null, form_expires_at: null }, { status: 'filling' });
      if (isCurrent(await store.get('computers', row.computer_id), id)) await computers.takeOver(row.computer_id, 'agent');
      throw e;
    }
    await updated(started);
    return {
      request: started, computer: await computers.get(computer.id), viewer: await computers.viewer(computer.id),
      ...(token && { form_url: `${publicUrl.replace(/\/+$/, '')}${publicUrl ? '/' : ''}private-signin.html#${token}` }), ...(items && { items }),
    };
  }

  // ---------- the values ----------

  const mayUseManager = async () => (await store.get('settings', store.userId))?.cloud?.password_manager === true;

  async function form(token) {
    const row = await byToken(token);
    return {
      origin: row.origin, url: row.url, needs_code: row.needs_code, expires_at: row.form_expires_at,
      can_save: !row.needs_code && await mayUseManager() && await passwords.canSave?.() === true,
    };
  }

  /** The owner looks at the page before deciding. Once somebody is filling it in, there is no picture any more. */
  async function preview(id) {
    const row = await needOpen(id);
    const free = async () => (await store.get('signin_requests', id))?.status === 'pending' && await screenAllowed(store, row.computer_id);
    if (row.status !== 'pending' || !await free()) throw new KapkaError('invalid_state', 'the page is private now', { userMessage: 'Сега страницата е лична и не се показва тук. Виж я в компютъра.' });
    const { computers } = services;
    const computer = await computers.get(row.computer_id);
    if (computer.status === 'revoked' || !computer.access_granted_at) throw new KapkaError('forbidden', 'no access to this computer', { userMessage: 'Няма достъп до този компютър.' });
    const adapter = computers.adapter(computer);
    const call = { by: 'agent' }; // the owner has not taken the control, so nothing on the page may count as private
    const worker = computer.current?.run_id;
    if (worker && worker !== row.run_id && (await store.get('runs', worker))?.status === 'running') {
      throw new KapkaError('conflict', 'another task uses the browser', { userMessage: 'Сега друга задача ползва браузъра. Опитай пак след малко.' });
    }
    await openPage(computer, row, call);
    const state = await adapter.browser(computer, 'state', {}, call);
    const shot = await adapter.browser(computer, 'screenshot', {}, call).catch(() => null);
    if (!await free()) throw new KapkaError('conflict', 'the sign-in has begun', { userMessage: 'Входът вече започна. Страницата не се показва.' });
    const png = shot?.png instanceof Uint8Array && isPng(shot.png) ? toBase64(shot.png) : null;
    const page = webUrl(state.url);
    // the address as the browser has it, without its parameters: they may hold one-time keys
    return { url: page ? `${page.origin}${page.pathname}` : null, title: redactText(String(state.title ?? shot?.title ?? '')).slice(0, 200).toWellFormed(), on_site: state.origin === row.origin, png_base64: png };
  }

  /** Hands the values to the browser of the computer, only while its page is on the asked site. The adapter compares the site once more while it types. */
  async function type(row, credentials) {
    const { computers } = services;
    const computer = await computers.get(row.computer_id);
    if (!isCurrent(computer, row.id) || computer.control !== 'owner') throw new KapkaError('conflict', 'the control was given back');
    const adapter = computers.adapter(computer);
    const state = await adapter.browser(computer, 'state', {}, { by: 'owner' });
    if (state.origin !== row.origin || !row.origin.startsWith('https://')) throw new KapkaError('conflict', 'the page is on another site');
    const { result } = await adapter.browser(computer, 'type', { origin: row.origin, credentials }, { by: 'owner' });
    return ['done', 'needs_code'].includes(result) ? result : 'failed';
  }

  async function finishFill(row, result, patch = {}, saved = null) {
    const now = await store.updateIf('signin_requests', row.id, { needs_code: result === 'needs_code', ...patch }, { status: 'filling', method: row.method });
    if (now) await updated(now);
    await log(row, result === 'done' ? 'Входът е попълнен' : result === 'needs_code' ? 'Сайтът поиска код за потвърждение' : 'Сайтът не прие входа', { ok: result !== 'failed' });
    if (saved === 'saved') await log(row, 'Входът е запазен в 1Password');
    return { result, ...(saved && { saved }) };
  }

  /** Into the owner's own 1Password, never here. A failure does not spoil the sign-in: only that it was not kept is said. */
  async function keep(row, { username, password }) {
    if (!username || !password) return 'failed';
    try {
      if (!await mayUseManager() || !await passwords.canSave?.()) return 'failed';
      return await passwords.save({ origin: row.origin, username, password });
    } catch {
      return 'failed';
    }
  }

  /** The private form. While the values are on their way the token works for nobody else; after a success it is gone. */
  async function fillForm(id, token, { save, ...values } = {}) {
    const row = await byToken(token);
    if (id && id !== row.id) throw closedForm();
    const credentials = readValues(values, ['username', 'password', 'code']);
    const { form_token_hash: hash } = row;
    if (!await store.updateIf('signin_requests', row.id, { form_token_hash: null }, { form_token_hash: hash, status: 'filling' })) throw closedForm();
    let result;
    try {
      result = await type(row, credentials);
    } catch (e) {
      await store.updateIf('signin_requests', row.id, { form_token_hash: hash }, { form_token_hash: null, status: 'filling', method: 'owner_typed', form_expires_at: row.form_expires_at });
      throw safeError(e);
    }
    const saved = save === true && result !== 'failed' && !row.needs_code ? await keep(row, credentials) : null;
    return finishFill(row, result, result === 'done' ? { form_expires_at: null } : { form_token_hash: hash }, saved);
  }

  /** The owner has picked an item of the password manager, or types the code that the site asked for. */
  async function fillFromVault(id, values) {
    const row = await needOpen(id);
    if (row.status !== 'filling' || row.method !== 'password_manager') throw new KapkaError('invalid_state', 'not started with a password manager', { userMessage: 'Първо избери вход с мениджър на пароли.' });
    const { vault_ref: ref, code } = readValues(values, ['vault_ref', 'code']);
    if (!ref && !row.needs_code) throw bad('an item is needed', 'Избери запис от мениджъра на пароли.');
    let result;
    let item;
    try {
      let credentials = { code };
      if (ref) {
        item = (await passwords.find(row.origin)).find((i) => i.vault_ref === ref);
        if (!item) throw new KapkaError('not_found', 'the item is not for this site');
        const { username, password, code: own } = await passwords.reveal(ref, row.origin);
        credentials = { username, password, ...((code ?? own) && { code: code ?? own }) };
      }
      result = await type(row, credentials);
    } catch (e) {
      throw safeError(e);
    }
    if (item) await setCurrent(store, row.computer_id, (c) => ({ signin: { ...c.signin, vault_ref: ref, username_hint: item.username_hint } }));
    return finishFill(row, result);
  }

  // ---------- the end ----------

  /** The computer goes back to Kapka, and the run that asked goes on. In a conversation that went on meanwhile the answer comes as a note. */
  async function finish(row, { status, result }) {
    await updated(row);
    if (isCurrent(await store.get('computers', row.computer_id), row.id)) await services.computers.takeOver(row.computer_id, 'agent');
    if (!row.detached) return services.loop.resolvePending(row.run_id, row.tool_use_id, { status, result });
    const task = row.task_id ? await store.get('tasks', row.task_id) : null;
    if (row.task_id && (!task || task.status === 'stopped')) return undefined;
    return services.loop.continueWithNote({
      conversation_id: row.conversation_id, note: `${result.text} (${row.origin})`, ...(row.task_id && { task_id: row.task_id }), trigger: { type: 'approval', ref: null },
    });
  }

  const close = (row, status, patch) => store.updateIf('signin_requests', row.id, { ...patch, status, form_token_hash: null, form_expires_at: null }, { status: { in: OPEN } });

  async function saveLogin(row, opts, signin) {
    const where = { origin: row.origin, computer_id: row.computer_id };
    const seen = { method: row.method, session_active: true, last_used_at: nowIso() };
    for (let tries = 0; tries < 3; tries++) {
      const old = await store.findOne('site_logins', { where });
      if (!old && !opts.save_reference) return undefined;
      const chosen = opts.save_reference ? {
        label: redactText(opts.label ?? old?.label ?? '').trim().slice(0, 200).toWellFormed() || new URL(row.origin).host,
        username_hint: maskUsername(opts.username_hint) || signin?.username_hint || old?.username_hint || null, vault_ref: signin?.vault_ref ?? null,
      } : {};
      if (old) return store.update('site_logins', old.id, { ...seen, ...chosen });
      try {
        return await store.insert('site_logins', { ...where, ...seen, ...chosen });
      } catch (e) {
        if (e?.code !== 'conflict') throw e;
      }
    }
    return undefined;
  }

  async function done(id, opts = {}) {
    const row = await need(id);
    if (row.status === 'done') return { request: row };
    if (row.status !== 'filling') throw row.status === 'pending' ? new KapkaError('invalid_state', 'nobody has started the sign-in', { userMessage: 'Първо избери как да влезеш.' }) : notOpen();
    const computer = await store.get('computers', row.computer_id);
    const closed = await close(row, 'done');
    if (!closed) throw notOpen();
    const login = await saveLogin(row, opts, isCurrent(computer, id) ? computer.current.signin : null);
    const request = login ? await store.update('signin_requests', id, { site_login_id: login.id }) : closed;
    await log(row, `Влезе в ${row.origin}`);
    await finish(request, { status: 'done', result: { ok: true, text: 'Входът е направен.' } });
    return { request, ...(login && { site_login: login }) };
  }

  async function skip(id) {
    const row = await need(id);
    if (row.status === 'skipped') return row;
    const closed = await close(row, 'skipped');
    if (!closed) throw notOpen();
    await log(row, `Пропусна входа в ${row.origin}`);
    await finish(closed, { status: 'done', result: { ok: true, text: 'Собственикът пропусна входа.' } });
    return closed;
  }

  async function expireDue(now) {
    let count = 0;
    for (const row of await listAll(store, 'signin_requests', { where: { status: { in: OPEN }, expires_at: { lte: now } } })) {
      const closed = await store.updateIf('signin_requests', row.id, { status: 'expired', form_token_hash: null, form_expires_at: null }, { status: { in: OPEN }, expires_at: { lte: now } });
      if (!closed) continue;
      count++;
      await finish(closed, { status: 'expired', result: { ok: false, text: 'Няма вход.' } });
    }
    return count;
  }

  return {
    request,
    start,
    preview,
    form,
    fill: async (id, by, values) => (by?.token === undefined ? fillFromVault(id, values) : fillForm(id, by.token, values)),
    done,
    skip,
    expireDue,
    async listRequests({ status, limit, cursor } = {}) {
      const page = await store.list('signin_requests', { ...(status && { where: { status } }), order: [['created_at', 'desc']], ...(limit && { limit }), ...(cursor && { cursor }) });
      return { ...page, items: page.items.map(publicSignin) };
    },
    listLogins: () => listAll(store, 'site_logins', { order: [['created_at', 'desc']] }),
    async removeLogin(id) {
      const row = await store.get('site_logins', id);
      if (!row) throw new KapkaError('not_found', 'no such saved sign-in', { userMessage: 'Няма такъв запазен вход.' });
      await store.remove('site_logins', id);
      await services.activity.append({ type: 'signin', actor: 'owner', summary: `Премахнат запазен вход: ${row.origin}`, app: 'browser', targets: [row.origin] });
    },
  };
}
