// The owner's own computer. Every call becomes one row in computer_commands; the program on that computer takes it with its next heartbeat and sends the result back.
// A command is given to the device at most once. When the answer is lost, nobody knows whether it ran, and the error says exactly that.
import { KapkaError } from '../errors.mjs';
import { hashCanonical, redactText } from '../secrets.mjs';
import { addMs, nowIso } from '../time.mjs';
import { insideRoots, isSecretPath } from '../rules/builtin-rules.mjs';
import { OFFLINE_MS, OWNER_DRIVES, checkInputAction, checkLocalCommand, inputTrace, isCredentialField, pause, refuse, toBase64 } from './base.mjs';

/** @typedef {import('../types.mjs').Computer} Computer */
/** @typedef {import('../types.mjs').ComputerCommand} ComputerCommand */
/** @typedef {import('./base.mjs').ComputerAdapter} ComputerAdapter */
/** @typedef {import('./base.mjs').CallInfo} CallInfo */

const WAIT_MS = 60000;
const MAX_WRITE = 10 * 1024 * 1024;
export const FINAL = Object.freeze(['done', 'failed', 'expired', 'cancelled']);
/** They change something, so the same call must never be given out twice. */
const CHANGES = new Set(['file_write', 'file_move', 'file_delete', 'run', 'input', 'app_open', 'browser_click', 'browser_type']);
const NEEDS = (action) => (action.startsWith('file_') ? 'files' : action.startsWith('browser_') ? 'browser' : action === 'run' || action === 'process' ? 'commands' : action === 'app_open' ? 'input' : action === 'skills' ? 'files' : action);

export const NOT_SURE = 'Не е сигурно дали е изпълнено: компютърът взе командата, но не отговори. Провери, преди да опиташ пак.';
const NOT_DONE = 'Компютърът не взе командата навреме. Не е изпълнена.';

/** What stays in the row after the command is over: what was done, without the content. @param {string} action @param {any} input @returns {object} */
export function trimInput(action, input) {
  if (action === 'file_write') {
    const { content, content_b64: b64, ...rest } = input;
    return { ...rest, length: input.length ?? (content ?? b64 ?? '').length };
  }
  if (action === 'input') return { app: input.app, action: input.action?.length === undefined ? inputTrace(input.action ?? {}) : input.action };
  if (action === 'browser_type') {
    const { text, ...rest } = input;
    return { ...rest, length: input.length ?? (text ?? '').length };
  }
  return input;
}

/** The result of a call that may be asked for again after a restart is kept; what was only read is not. */
const trimResult = (action, result) => (CHANGES.has(action) ? result : {});

const DEVICE_ERRORS = {
  outside_allowed_roots: ['denied_by_rule', 'Файлът е извън разрешените папки на този компютър.'],
  not_confirmed: ['denied_by_rule', 'Папката още не е потвърдена на самия компютър.'],
  secret_path: ['denied_by_rule', 'Файлове с пароли и ключове никога не се отварят.'],
  app_not_allowed: ['denied_by_rule', 'Отпред не е разрешена програма. Нищо не е натиснато.'],
  refused_command: ['denied_by_rule', 'Компютърът отказа тази команда.'],
  not_allowed_here: ['denied_by_rule', 'Програмата чака „да“ в прозореца на Тед на самия компютър, а такъв отговор не дойде. Не е пусната. Опитай пак, когато собственикът е пред него.'],
  own_browser_off: ['adapter_unavailable', 'Твоят браузър не е пуснат за мен. Пуска го само собственикът, в прозореца на Тед на компютъра: точка 5 от менюто.'],
  site_not_listed: ['denied_by_rule', 'Този сайт не е сред сайтовете, които собственикът е написал за своя браузър.'],
  too_many: ['conflict', 'Вече работят три програми във фона. Спри някоя с local_process.'],
  not_found: ['not_found', 'Няма такъв файл или папка на компютъра.'],
  exists: ['conflict', 'На новото място вече има такъв файл. Нищо не е променено.'],
  conflict: ['conflict', 'Страницата се промени междувременно. Нищо не е натиснато.'],
  needs_signin: ['needs_signin', 'Това поле е за парола или код. Попълва го само собственикът.'],
  timeout: ['timeout', 'Отне твърде много време и беше прекъснато на компютъра.'],
  too_large: ['payload_too_large', 'Файлът е твърде голям.'],
  bad_result: ['upstream', 'Компютърът върна неразбираем отговор. Не е сигурно дали е изпълнено.'],
};

function deviceError(error, origin) {
  const known = /^[a-z_]+/.exec(error ?? '')?.[0];
  const [code, userMessage] = Object.hasOwn(DEVICE_ERRORS, known ?? '') ? DEVICE_ERRORS[known] : ['upstream', 'Компютърът върна грешка. Командата не е завършена.'];
  return new KapkaError(/** @type {any} */ (code), `local computer: ${redactText(error ?? 'failed').slice(0, 200)}`, { userMessage, ...(code === 'needs_signin' && origin && { details: { origin } }) });
}

const originOf = (url) => (URL.canParse(url ?? '') ? new URL(url).origin : '');

/** The id of the row says which call it is, so the same call finds its first row instead of making a second one. */
async function commandId(call, action, input) {
  const hex = await hashCanonical({ run: call.run_id, use: call.tool_use_id, action, input });
  const alphabet = '234567abcdefghijklmnopqrstuvwxyz';
  return `cmd_${Array.from({ length: 20 }, (_, i) => alphabet[parseInt(hex.slice(i * 2, i * 2 + 2), 16) & 31]).join('')}`;
}

/**
 * `secretDirs`: folders that are never opened besides the fixed list (KAPKA_DATA_DIR).
 * @param {{store:import('../store/store.mjs').Store, secretDirs?:string[], pollMs?:number, waitMs?:number}} deps @returns {ComputerAdapter}
 */
export function createLocalComputer({ store, secretDirs = [], pollMs = 300, waitMs = WAIT_MS }) {
  /** The row as it is now: the one the caller holds may be from before the access was taken away. */
  async function reachable(computer, action, by) {
    const rows = store.forUser(computer.user_id);
    const now = await rows.get('computers', computer.id);
    if (!now || now.kind !== 'local') throw new KapkaError('not_found', 'no such local computer', { userMessage: 'Няма такъв компютър.' });
    if (now.status === 'revoked') throw new KapkaError('forbidden', 'the access to this computer was revoked', { userMessage: 'Достъпът до този компютър е отнет.' });
    if (!now.access_granted_at) throw new KapkaError('invalid_state', 'this computer is not confirmed', { userMessage: 'Компютърът още не е потвърден от собственика.' });
    if (by === 'agent' && now.control === 'owner') throw new KapkaError('invalid_state', 'the owner drives this computer', { userMessage: OWNER_DRIVES });
    if (action && !now.capabilities.includes(/** @type {any} */ (NEEDS(action)))) {
      throw new KapkaError('adapter_unavailable', `capability is off: ${NEEDS(action)}`, { userMessage: 'Тази възможност не е включена на този компютър.' });
    }
    if (!now.last_seen_at || now.last_seen_at < addMs(nowIso(), -OFFLINE_MS)) {
      throw new KapkaError('adapter_unavailable', 'the local computer is offline', { userMessage: 'Компютърът е офлайн; достъпът остава. Опитай, когато е включен.' });
    }
    return now;
  }

  /** The second door after the rules: the folders may have changed since the question was asked. */
  function checkPaths(computer, paths) {
    for (const path of paths) {
      if (!insideRoots(path, computer.allowed_roots)) throw refuse('path outside the allowed folders', DEVICE_ERRORS.outside_allowed_roots[1]);
      if (isSecretPath(path, secretDirs)) throw refuse('secret path', DEVICE_ERRORS.secret_path[1]);
    }
  }

  /** @returns {Promise<{result:any, bytes:Uint8Array|null, mime:string|null}>} */
  async function send(computer, action, input, call = {}) {
    const by = call.by ?? 'agent';
    const rows = store.forUser(computer.user_id);
    const once = CHANGES.has(action) && call.run_id && call.tool_use_id;
    const row = {
      computer_id: computer.id, action, input, by, run_id: call.run_id ?? null, tool_use_id: call.tool_use_id ?? null, expires_at: addMs(nowIso(), waitMs),
      ...(once && { id: await commandId(call, action, input) }),
    };
    let command;
    try {
      command = await rows.insert('computer_commands', row);
    } catch (e) {
      const first = once && e?.code === 'conflict' ? await rows.get('computer_commands', row.id) : null;
      if (first?.computer_id !== computer.id) throw e;
      command = first; // the same call after a restart: its first command is waited for, a second one is never made
    }
    const drop = (status) => rows.updateIf('computer_commands', command.id, { status, input: trimInput(action, input) }, { status: 'queued' });
    // the access or the control may have been taken away between the check and the insert
    const still = await rows.get('computers', computer.id);
    if ((still?.status ?? 'revoked') === 'revoked' || (by === 'agent' && still.control === 'owner')) {
      if (await drop('cancelled')) await reachable(computer, action, by);
    }
    return take(rows, await waitFor(rows, command, call.signal, drop));
  }

  async function waitFor(rows, command, signal, drop) {
    const until = performance.now() + waitMs;
    let now = command;
    while (now && !FINAL.includes(now.status) && !signal?.aborted && performance.now() < until) {
      await pause(pollMs, signal);
      now = await rows.get('computer_commands', command.id);
    }
    if (now && FINAL.includes(now.status)) return now;
    if (await drop(signal?.aborted ? 'cancelled' : 'expired')) throw new KapkaError('timeout', 'the command was not taken by the device', { userMessage: NOT_DONE, details: { unknown: false } });
    now = await rows.get('computer_commands', command.id);
    if (now && FINAL.includes(now.status)) return now;
    throw new KapkaError('timeout', 'the device took the command and did not answer', { userMessage: NOT_SURE, details: { unknown: true } });
  }

  async function take(rows, command) {
    if (command.status === 'cancelled') throw new KapkaError('timeout', 'the command was cancelled', { userMessage: 'Командата е отменена, преди компютърът да я вземе. Не е изпълнена.', details: { unknown: false } });
    if (command.status === 'expired') {
      const unknown = command.error === 'unknown';
      throw new KapkaError('timeout', 'the command expired', { userMessage: unknown ? NOT_SURE : NOT_DONE, details: { unknown } });
    }
    if (command.status === 'failed') throw deviceError(command.error, originOf(command.input?.expect?.origin)); // a device that refuses sends no page, but we know where the field was
    const { blob, mime, ...result } = command.result ?? {};
    const bytes = blob ? await rows.getBlob(command.id) : null;
    // private content does not stay in the log of commands
    await rows.updateIf('computer_commands', command.id, { result: trimResult(command.action, result) }, { status: 'done' });
    if (blob) await rows.deleteBlob(command.id);
    return { result, bytes, mime: mime ?? null };
  }

  async function files(computer, action, paths, input, call) {
    checkPaths(await reachable(computer, action, call?.by ?? 'agent'), paths);
    return send(computer, action, input, call);
  }

  return Object.freeze({
    provider: /** @type {'local_agent'} */ ('local_agent'),
    status: () => ({ status: /** @type {'работи'} */ ('работи'), name: 'Моят компютър', kind: 'local', detail: 'Работи с програмата kapka-local на твоя компютър.' }),
    start: async (computer) => {
      await reachable(computer, null, 'owner');
      return {};
    },
    stop: async () => ({}),
    /** Nothing of the owner's computer is ever wiped from here; revoke takes the access away. */
    destroy: async () => {},
    viewer: async () => ({ url: null }),

    async run(computer, { command, args = [], cwd, timeout_ms: timeout = 45000, background }, signal, call = {}) {
      const folder = checkLocalCommand(await reachable(computer, 'run', call.by ?? 'agent'), { command, args, cwd }, secretDirs);
      const { result } = await send(computer, 'run', { command, args, cwd: folder, timeout_ms: Math.min(Math.max(timeout, 1000), 50000), ...(background && { background: true }) }, { ...call, signal: signal ?? call.signal });
      return { exit_code: result.exit_code ?? null, stdout: result.stdout, stderr: result.stderr, truncated: result.truncated, ...(background && { process_id: result.process_id }) };
    },

    /** The programs that this adapter has left running on that computer. */
    async process(computer, op, processId, call = {}) {
      await reachable(computer, 'process', call.by ?? 'agent');
      return (await send(computer, 'process', { op, ...(processId && { process_id: processId }) }, call)).result.processes;
    },

    async openApp(computer, app, call = {}) {
      const now = await reachable(computer, 'app_open', call.by ?? 'agent');
      const allowed = now.allowed_apps.find((a) => a.toLowerCase() === String(app ?? '').trim().toLowerCase());
      if (!allowed) throw refuse('app is not allowed', 'Тази програма не е сред разрешените на този компютър.');
      await send(computer, 'app_open', { app: allowed }, call);
    },

    /** Files that the owner keeps for Kapka. Only for the owner's screen. */
    async skills(computer, call = {}) {
      await reachable(computer, 'skills', call.by ?? 'agent');
      return (await send(computer, 'skills', {}, call)).result;
    },

    listFiles: async (computer, path, call) => (await files(computer, 'file_list', [path], { path }, call)).result.items,

    async readFile(computer, path, { max_bytes: max = 1000000, ...call } = {}) {
      const { result, bytes, mime } = await files(computer, 'file_read', [path], { path, max_bytes: max }, call);
      if (bytes) return { bytes, mime: mime ?? 'application/octet-stream', truncated: result.truncated === true };
      return { text: result.text ?? '', mime: 'text/plain', truncated: result.truncated === true };
    },

    async writeFile(computer, path, content, { append = false, ...call } = {}) {
      if (content.length > MAX_WRITE) throw new KapkaError('payload_too_large', 'too much for one command');
      await files(computer, 'file_write', [path], { path, append, ...(typeof content === 'string' ? { content } : { content_b64: toBase64(content) }) }, call);
    },

    moveFile: async (computer, from, to, call) => { await files(computer, 'file_move', [from, to], { from, to }, call); },
    deleteFile: async (computer, path, call) => { await files(computer, 'file_delete', [path], { path }, call); },

    async screenshot(computer, call = {}) {
      await reachable(computer, 'screen', call.by ?? 'agent');
      const { result, bytes } = await send(computer, 'screen', {}, call);
      if (!bytes) throw deviceError('bad_result');
      return { png: bytes, width: result.width, height: result.height };
    },

    async input(computer, action, { app, ...call } = {}) {
      checkInputAction(action);
      const now = await reachable(computer, 'input', call.by ?? 'agent');
      const allowed = now.allowed_apps.find((a) => a.toLowerCase() === String(app ?? '').trim().toLowerCase());
      if (!allowed) throw refuse('app is not allowed', 'Тази програма не е сред разрешените на този компютър.');
      await send(computer, 'input', { app: allowed, action }, call);
    },

    async browser(computer, op, input = {}, call = {}) {
      if (op === 'type' && /** @type {any} */ (input).credentials) {
        throw new KapkaError('forbidden', 'credentials never go through the command queue', { userMessage: 'На твоя компютър въведи паролата направо в прозореца на Тед.' });
      }
      if (op === 'type' && isCredentialField(/** @type {any} */ (input).expect ?? {})) throw deviceError('needs_signin', /** @type {any} */ (input).expect?.origin);
      const by = call.by ?? 'agent';
      const action = op === 'state' ? 'browser_read' : `browser_${op}`;
      await reachable(computer, action, by);
      const { result, bytes } = await send(computer, action, { ...(op === 'state' ? { max_chars: 1 } : input), ...(call.own && { own: true }) }, call);
      // the program on the device never returns what is in a password field, so there is nothing to blank from here
      if (op === 'state') return { url: result.url, title: result.title, origin: originOf(result.url), login_detected: false, needs_code: false };
      return bytes ? { ...result, png: bytes } : result;
    },
  });
}
