// What every computer adapter shares: the shape of the calls, the commands that are never run, the paths a command may name, credential fields, and the public form of the rows.
import { KapkaError } from '../errors.mjs';
import { validate } from '../json.mjs';
import { cleanPath } from '../rules/classify.mjs';
import { insideRoots, isSecretPath } from '../rules/builtin-rules.mjs';

/** @typedef {import('../types.mjs').Computer} Computer */
/** @typedef {import('../types.mjs').ComputerPublic} ComputerPublic */
/** @typedef {import('../types.mjs').SigninRequest} SigninRequest */
/** @typedef {import('../types.mjs').AdapterStatus} AdapterStatus */
/** @typedef {{type:'click'|'double_click'|'right_click'|'type'|'key'|'scroll'|'move', x?:number, y?:number, text?:string, key?:string, dx?:number, dy?:number}} InputAction */
/** @typedef {{selector?:string, text?:string, label?:string, x?:number, y?:number}} BrowserTarget */
/** @typedef {{found:boolean, element_id:string, text:string, role:string, href?:string, input_type?:string, autocomplete?:string, name?:string, is_submit:boolean, form_action?:string, near_text?:string, page_url:string, origin:string}} Inspected */
/** Who asks. Optional everywhere. With run_id and tool_use_id a command that changes something is sent to a local computer at most once.
 * @typedef {{signal?:AbortSignal, run_id?:string, tool_use_id?:string, by?:'agent'|'owner'}} CallInfo */

/**
 * `browser` results: the table of CORE-INTERFACES §25, and where it says `file_b64` the adapter gives `png` (Uint8Array). Besides the table:
 *  - op 'state', input {blank?:boolean} → {url, title, origin, login_detected, needs_code}. blank:true first empties every password and code field of the page.
 *  - op 'type', input {origin, credentials:{username?, password?, code?}} → {result:'done'|'needs_code'|'failed'}. Only signin.mjs calls it. The adapter compares the origin of the page
 *    with `origin` in the same step in which it types, throws KapkaError('conflict') when it differs, and never repeats a value in a result, an error or a log.
 * @typedef {Object} ComputerAdapter
 * @property {Computer['provider']} provider
 * @property {() => AdapterStatus} status
 * @property {(computer:Computer) => Promise<Partial<Computer>>} start   boots or resumes, and applies computer.settings (also when it runs already); returns status 'ready'
 * @property {(computer:Computer) => Promise<Partial<Computer>>} stop
 * @property {(computer:Computer) => Promise<void>} destroy
 * @property {(computer:Computer, ms:number) => Promise<void>} [extend]
 * @property {(computer:Computer, cmd:{command:string, args?:string[], cwd?:string, timeout_ms?:number, background?:boolean}, signal?:AbortSignal, call?:CallInfo) => Promise<{exit_code:number|null, stdout:string, stderr:string, truncated:boolean, process_id?:string}>} run
 * @property {(computer:Computer, op:'list'|'output'|'stop', process_id?:string) => Promise<Array<{process_id:string, command:string, running:boolean, exit_code:number|null, output?:string}>>} [process]
 * @property {(computer:Computer, path:string, call?:CallInfo) => Promise<Array<{name:string, kind:'file'|'dir', size:number, modified:string}>>} listFiles
 * @property {(computer:Computer, path:string, opts?:{max_bytes?:number} & CallInfo) => Promise<{text?:string, bytes?:Uint8Array, mime:string, truncated:boolean}>} readFile
 * @property {(computer:Computer, path:string, content:string|Uint8Array, opts?:{append?:boolean} & CallInfo) => Promise<void>} writeFile
 * @property {(computer:Computer, from:string, to:string, call?:CallInfo) => Promise<void>} moveFile
 * @property {(computer:Computer, path:string, call?:CallInfo) => Promise<void>} deleteFile
 * @property {(computer:Computer, call?:CallInfo) => Promise<{png:Uint8Array, width:number, height:number}>} screenshot
 * @property {(computer:Computer, action:InputAction, opts?:{app?:string} & CallInfo) => Promise<void>} input
 * @property {(computer:Computer, op:'open'|'read'|'click'|'type'|'inspect'|'screenshot'|'clear'|'state', input:object, call?:CallInfo) => Promise<object>} browser
 * @property {(computer:Computer) => Promise<{url:string|null}>} viewer
 */

export const CAPABILITIES = Object.freeze(['files', 'commands', 'browser', 'screen', 'input']);
export const OWNER_DRIVES = 'Собственикът управлява компютъра. Чакам да ми го върне.';
/** A local computer that has not been heard from for this long is offline. */
export const OFFLINE_MS = 60000;

export const refuse = (message, userMessage) => new KapkaError('denied_by_rule', message, { userMessage });

// ---------- rows ----------

/** The only form that may leave the server. @param {Computer} row @returns {ComputerPublic} */
export function publicComputer(row) {
  const { secret_enc: _secret, pairing: _pairing, current, ...rest } = row;
  const { signin: _signin, waiting: _waiting, counted_at: _counted, changed: _changed, ...shown } = /** @type {any} */ (current ?? {});
  return { ...rest, current: shown };
}

/** @param {SigninRequest} row @returns {import('../types.mjs').SigninRequestPublic} */
export function publicSignin(row) {
  const { form_token_hash: _hash, ...rest } = row;
  return rest;
}

/**
 * Changes only the given keys of computers.current; undefined removes one. The others belong to somebody else (the browser, the sign-in, the time count).
 * @param {import('../store/store.mjs').UserStore} store @param {string} id @param {object | ((current:object) => object)} change @returns {Promise<Computer|null>}
 */
export async function setCurrent(store, id, change) {
  for (let tries = 0; tries < 20; tries++) {
    const row = await store.get('computers', id);
    if (!row) return null;
    const current = JSON.parse(JSON.stringify({ ...row.current, ...(typeof change === 'function' ? change(row.current) : change) }));
    const saved = await store.updateIf('computers', id, { current }, { current: row.current });
    if (saved) return saved;
  }
  throw new KapkaError('conflict', 'computers.current could not be saved');
}

/** Whether a picture of this computer may be kept or shown live: never while the owner drives or a sign-in is being filled. */
export async function screenAllowed(store, computerId) {
  const row = await store.get('computers', computerId);
  if (row?.control !== 'agent') return false;
  return (await store.count('signin_requests', { where: { computer_id: computerId, status: 'filling' } })) === 0;
}

// ---------- bytes and time ----------

/** @param {Uint8Array} bytes */
export function toBase64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x6000) out += btoa(String.fromCharCode(...bytes.subarray(i, i + 0x6000)));
  return out;
}

/** @param {string} text @returns {Uint8Array} */
export function fromBase64(text) {
  try {
    return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  } catch {
    throw new KapkaError('bad_request', 'not base64');
  }
}

export const isPng = (bytes) => bytes?.length > 24 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i] === b);

/** Waits `ms`, or less when the signal fires. */
export function pause(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve(undefined);
      return;
    }
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve(undefined);
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });
}

// ---------- fields that hold a password, a code or a card ----------

const CREDENTIAL_NAME = /парол|passw|passcode|pwd|otp|код за|еднократ|cvv|cvc|card|карта|(?<!\p{L})(?:pin|пин)(?!\p{L})/iu;

/** @param {{input_type?:string, autocomplete?:string, name?:string, text?:string, label?:string}} field @returns {boolean} */
export function isCredentialField(field) {
  if (String(field?.input_type ?? '').toLowerCase() === 'password') return true;
  if (/(?:^|\s)(?:cc-[a-z-]+|one-time-code|current-password|new-password)(?:\s|$)/i.test(field?.autocomplete ?? '')) return true;
  return [field?.name, field?.text, field?.label].some((s) => CREDENTIAL_NAME.test(s ?? ''));
}

// ---------- input ----------

const number = { type: 'number', minimum: -100000, maximum: 100000 };
export const INPUT_ACTION_SCHEMA = Object.freeze({
  type: 'object',
  properties: {
    type: { type: 'string', enum: ['click', 'double_click', 'right_click', 'type', 'key', 'scroll', 'move'] },
    x: number, y: number, dx: number, dy: number, text: { type: 'string', maxLength: 5000 }, key: { type: 'string', maxLength: 50 },
  },
  required: ['type'],
  additionalProperties: false,
});

/** The error never repeats what was typed. @param {unknown} action @returns {InputAction} */
export function checkInputAction(action) {
  const bad = () => new KapkaError('bad_request', 'not a valid input action', { userMessage: 'Това действие не е ясно.' });
  if (!validate(INPUT_ACTION_SCHEMA, action).ok) throw bad();
  const a = /** @type {InputAction} */ (action);
  if (['click', 'double_click', 'right_click', 'move'].includes(a.type) && (a.x === undefined || a.y === undefined)) throw bad();
  if (a.type === 'type' && a.text === undefined) throw bad();
  if (a.type === 'key' && !a.key) throw bad();
  return a;
}

/** All that is ever kept of what the owner did. @param {InputAction} action */
export const inputTrace = (action) => ({ type: action.type, length: action.type === 'type' ? [...(action.text ?? '')].length : action.type === 'key' ? 1 : 0 });

// ---------- commands ----------

const quote = (arg) => (arg === '' || /[\s"'\\]/.test(arg) ? JSON.stringify(arg) : arg);

/** @param {string} command @param {string[]} [args] */
export const commandLine = (command, args = []) => [args.length ? quote(command) : command, ...args.map(quote)].join(' ');

/** The target of cloud_run and local_run for the rules: the whole line and the folder. @param {string} command @param {string[]} [args] @param {string} [cwd] */
export const commandTarget = (command, args, cwd) => `${commandLine(command, args).trim()}${cwd ? ` [в ${cwd}]` : ''}`;

const HOME_WORD = /^(?:~|\$\{?home\}?|%(?:userprofile|homepath|homedrive|systemroot|systemdrive|windir|programfiles|appdata|localappdata)%|\$env:(?:userprofile|home|systemroot|systemdrive|windir|programfiles|appdata|localappdata))(?=[\\/]|$)/i;
const SYSTEM_TREE = /^\/(?:bin|boot|dev|etc|lib(?:32|64)?|proc|sbin|sys|usr|system|library)(?:\/|$)|^[a-z]:\/(?:windows|program files[^/]*|programdata)(?:\/|$)/;
const SYSTEM_TOP = /^\/?$|^[a-z]:\/?$|^\/(?:home|root|opt|srv|var|users|applications|mnt|media|volumes)(?:\/[^/]*)?$|^[a-z]:\/users(?:\/[^/]*)?$/;

/** A folder whose loss breaks the system or takes everything of somebody. */
function precious(target, cwd) {
  const t = target.replace(/\*+$/, '');
  // "~/a" is a top folder of the owner, "~/a/b" is somewhere inside
  if (HOME_WORD.test(t)) return !/^[\\/][^\\/]+[\\/][^\\/]+/.test(t.replace(HOME_WORD, '')) || t.includes('..');
  if (/^[a-z]:$/i.test(t)) return true;
  const absolute = /^(?:[a-z]:)?[\\/]/i.test(t);
  if (!absolute && cwd === null) return false;
  const path = cleanPath(absolute ? t : `${cwd}/${t}`).path.toLowerCase();
  return SYSTEM_TREE.test(path) || SYSTEM_TOP.test(path);
}

const SHELLS = /^(?:cmd|powershell|pwsh|bash|sh|zsh|dash|fish|ksh|csh|tcsh|wsl|busybox)$/;
/** Words that only start the program that comes after them. */
const STARTERS = /^(?:sudo|doas|env|nohup|time|exec|command|xargs|start|call|nice|timeout|eval|start-process|invoke-expression|iex)$/;
const ALWAYS_REFUSED = /^(?:format|diskpart|fdisk|sfdisk|gdisk|parted|wipefs|mkfs(?:\..+)?|mkswap|shutdown|reboot|halt|poweroff|telinit|bcdedit|bootrec|stop-computer|restart-computer|format-volume|clear-disk|remove-partition|initialize-disk)$/;
const REMOVERS = new Set(['rm', 'del', 'erase', 'rd', 'rmdir', 'ri', 'remove-item', 'chmod', 'chown', 'icacls', 'takeown']);
const programOf = (token) => token.replaceAll('\\', '/').split('/').at(-1).toLowerCase().replace(/\.(?:exe|cmd|bat|com)$/, '');

function badSegment(tokens, cwd) {
  let rest = tokens;
  // "sudo -n env A=1 bash -c rm …" is about the last program
  for (let i = 0; i < 12 && rest.length; i++) {
    const program = programOf(rest[0]);
    if (!/^\w+=/.test(rest[0]) && !SHELLS.test(program) && !STARTERS.test(program)) break;
    // the text of an encoded command cannot be read
    if (/^(?:powershell|pwsh)$/.test(program) && rest.some((t) => /^[-/]e(?:nc|c|ncodedcommand)?$/i.test(t))) return true;
    rest = rest.slice(1);
    while (rest.length && /^(?:-|\/[a-z]$|\d+[smh]?$)/i.test(rest[0])) rest = rest.slice(1);
  }
  if (!rest.length) return false;
  const program = programOf(rest[0]);
  const args = rest.slice(1).map((t) => t.toLowerCase());
  const has = (...words) => words.some((w) => args.includes(w));
  const recursive = args.some((a) => /^-[a-z]*r/.test(a) || a === '--recursive' || a === '/s');
  const hits = () => args.some((a) => !/^(?:-|\/[a-z]$)/.test(a) && precious(a, cwd));

  if (ALWAYS_REFUSED.test(program)) return true;
  if (program === 'init' && has('0', '6')) return true;
  if (program === 'systemctl' && has('poweroff', 'reboot', 'halt', 'kexec')) return true;
  if (program === 'reg' && has('delete') && !args.some((a) => /^(?:hkcu|hkey_current_user)(?:\\|\/|$)/.test(a))) return true;
  if (['vssadmin', 'wbadmin', 'wmic'].includes(program) && has('delete')) return true;
  if (program === 'cipher' && args.some((a) => a.startsWith('/w'))) return true;
  if (program === 'dd' && args.some((a) => /^of=(?:\/dev\/(?!null)|\\\\[.?]\\)/.test(a))) return true;
  if (program === 'shred' && args.some((a) => a.startsWith('/dev/'))) return true;
  if (REMOVERS.has(program) && (recursive || has('/t', '/r')) && hits()) return true;
  if (program === 'rm' && has('--no-preserve-root')) return true;
  if (program === 'find' && has('-delete', 'rm') && hits()) return true;
  return ['mv', 'move'].includes(program) && precious(args.find((a) => !a.startsWith('-')) ?? 'x', cwd);
}

const TOO_DANGEROUS = 'Тази команда може да унищожи данни или да изключи компютъра. Не се изпълнява, дори с одобрение.';

/**
 * The commands that nobody can approve: they wipe a disk, a system folder or a whole home, or switch the computer off. Used for cloud_run and local_run.
 * It reads the line the way a shell would, without running anything. It is a safety net under the approval, not a sandbox.
 * @param {string} command @param {string[]} [args] @param {string} [cwd] @returns {string|null} a Bulgarian sentence, or null
 */
export function refusedCommand(command, args = [], cwd) {
  const line = [command, ...args].join(' ').normalize('NFKC').replace(/[\\^]\r?\n/g, ' ').replace(/["'^]/g, '').replace(/\$\{?ifs\}?/gi, ' ').replace(/\$\{(\w+)\}/g, '$$$1');
  if (/:\s*\(\s*\)\s*\{/.test(line) || />\s*\/dev\/(?:sd|hd|vd|nvme|mmcblk|disk)/i.test(line)) return TOO_DANGEROUS;
  let folder = cwd ?? null;
  for (const part of line.split(/[;&|\n\r`(){}]+/)) {
    const tokens = part.trim().split(/\s+/).filter(Boolean).map((t) => t.replace(/^@/, ''));
    if (!tokens.length) continue;
    if (/^(?:cd|chdir|pushd|set-location)$/i.test(tokens[0])) {
      const to = tokens.slice(1).find((t) => !/^(?:-|\/d$)/i.test(t)) ?? '~';
      if (HOME_WORD.test(to)) folder = `/home/x${to.replace(HOME_WORD, '')}`;
      else if (/^(?:[a-z]:|[\\/])/i.test(to)) folder = to;
      else if (folder !== null) folder = `${folder}/${to}`;
    } else if (badSegment(tokens, folder)) return TOO_DANGEROUS;
  }
  return null;
}

/** Programs that run other programs: with them the check of the arguments would mean nothing. */
const NOT_A_PROGRAM = /^(?:cmd|command|powershell|pwsh|bash|sh|zsh|dash|fish|ksh|csh|tcsh|wsl|busybox|wscript|cscript|mshta|rundll32|regsvr32|osascript|schtasks|at|crontab|launchctl|sudo|su|doas|runas|env|xargs)$/;

/** Every place that an argument may name. */
function placesIn(arg, windows) {
  const found = [];
  const eq = arg.indexOf('=');
  for (const part of eq >= 0 ? [arg, arg.slice(eq + 1)] : [arg]) {
    if (/^file:/i.test(part)) found.push(part.replace(/^file:\/*(?=[a-z]:)/i, '').replace(/^file:\/*/i, '/'));
    if (/^[a-z][a-z0-9+.-]+:\/\//i.test(part) || part.startsWith('-') || /\s/.test(part)) continue;
    if (windows && /^\/[a-z0-9?]{1,2}$/i.test(part)) continue; // "/c" is a switch there
    if (/^~|[\\/]|^\.\.$/.test(part) || (windows && /~\d|^[a-z]:/i.test(part))) found.push(part);
  }
  // a program text or a path glued to a switch: python -c "open('C:/…')", -IC:/…
  const inside = /(?<![a-z]{2})[a-z]:[\\/][^\s"'`;,()<>|]*|(?<![\p{L}\p{N}_.:/\\~])[\\/][^\s"'`;,()<>|]*|(?<![\p{L}\p{N}_/\\~])~[\\/][^\s"'`;,()<>|]*/giu;
  for (const [place] of arg.matchAll(inside)) if (!(windows && /^\/[a-z0-9?]{0,2}$/i.test(place))) found.push(place);
  if (/^-|[\s"'`()]/.test(arg)) for (const [place] of arg.matchAll(/(?<!\.)\.\.(?:[\\/][^\s"'`;,()<>|]*|(?=["'`)\s]|$))/g)) found.push(place);
  return found;
}

/**
 * Whether this command may go to the owner's own computer: one program without a shell, its folder and every path it names inside the allowed folders.
 * The local agent checks again with the real paths (links are visible only there).
 * @param {Computer} computer @param {{command:string, args?:string[], cwd?:string}} cmd @param {string[]} [secretDirs] @returns {string} the folder it runs in; throws when refused
 */
export function checkLocalCommand(computer, { command, args = [], cwd }, secretDirs = []) {
  const roots = computer.allowed_roots;
  if (!roots.length) throw refuse('no allowed folder', 'На този компютър още няма разрешена папка.');
  const folder = cwd ?? roots[0];
  const windows = cleanPath(roots[0]).windows;
  const allowed = (path) => {
    const full = /^(?:[a-z]:|[\\/~])/i.test(path) ? path : `${folder}/${path}`;
    return insideRoots(full, roots) && !isSecretPath(full, secretDirs);
  };
  if (!allowed(folder)) throw refuse('cwd is outside the allowed folders', 'Командата може да работи само в разрешените папки.');
  if ([command, ...args].some((part) => part.includes('\0'))) throw refuse('NUL in a command', 'Командата не е ясна.');
  const no = refusedCommand(command, args, folder);
  if (no) throw refuse('command on the deny list', no);
  if (/[\\/]/.test(command)) {
    if (!allowed(command)) throw refuse('the program is outside the allowed folders', 'Програмата е извън разрешените папки. Дай само името ѝ или файл в разрешена папка.');
  } else if (!/^[\p{L}\p{N}_.+-]+$/u.test(command)) {
    throw refuse('not the name of one program', 'Дай само името на програмата, а аргументите отделно в args.');
  }
  if (NOT_A_PROGRAM.test(programOf(command.replace(/[. ]+$/, '')))) throw refuse('a shell or a starter of other programs', 'На твоя компютър Тед пуска само отделни програми, не команден ред.');
  for (const arg of args) {
    if (arg.split(/[\s=;,"'`()<>|]+/).some((piece) => piece && isSecretPath(piece, secretDirs))) throw refuse('an argument names a secret file', 'Файлове с пароли и ключове никога не се отварят.');
    if (placesIn(arg, windows).some((place) => !allowed(place))) throw refuse('an argument names a path outside the allowed folders', 'Командата сочи към място извън разрешените папки.');
  }
  return folder;
}

// ---------- what the local agent sends back ----------

const text = { type: 'string' };
const int = { type: 'integer' };
const bool = { type: 'boolean' };
const object = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required });
const listOf = (items, maxItems) => ({ type: 'array', maxItems, items });
const PAGE = object({ url: text, title: text });
const SIZE = object({ width: int, height: int });

/** The table of CORE-INTERFACES §25. */
const RESULTS = {
  file_list: object({ items: listOf(object({ name: text, kind: { type: 'string', enum: ['file', 'dir'] }, size: { type: 'number' }, modified: text }), 5000) }),
  file_read: object({ text, truncated: bool }, []),
  file_write: object({ size: { type: 'number' } }),
  file_move: object({}),
  file_delete: object({ trash_path: text }),
  run: object({ exit_code: { type: ['integer', 'null'] }, stdout: text, stderr: text, truncated: bool, process_id: text }, ['exit_code', 'stdout', 'stderr', 'truncated']),
  process: object({ processes: listOf(object({ process_id: text, command: text, running: bool, exit_code: { type: ['integer', 'null'] }, started_at: text, output: text }, ['process_id', 'command', 'running', 'exit_code']), 20) }),
  app_open: object({}),
  skills: object({ skills: listOf(object({ name: { type: 'string', pattern: '^[a-z0-9-]{3,40}$' }, text: { type: 'string', maxLength: 70000 } }), 50), skipped: listOf(text, 50) }),
  screen: SIZE,
  input: object({}),
  browser_open: PAGE,
  browser_read: object({ url: text, title: text, text, links: listOf(object({ text, href: text }), 5000), forms: listOf(object({ name: text, fields: listOf(text, 500) }), 500) }),
  browser_inspect: object({
    found: bool, element_id: text, text, role: text, href: text, input_type: text, autocomplete: text, name: text, is_submit: bool, form_action: text, near_text: text, page_url: text, origin: text,
  }, ['found', 'element_id', 'text', 'role', 'is_submit', 'page_url', 'origin']),
  browser_click: PAGE,
  browser_type: object({}),
  browser_screenshot: SIZE,
  browser_clear: object({}),
};
const PICTURE = new Set(['screen', 'browser_open', 'browser_click', 'browser_type', 'browser_screenshot']);
const MAX_RESULT_BYTES = 25 * 1024 * 1024;

/**
 * The one check of a result, used by the server and by the tests of the local agent.
 * @param {string} action @param {{ok:boolean, result?:object, error?:string, file_b64?:string, mime?:string}} body
 * @returns {{ok:boolean, result:object|null, error:string|null, bytes:Uint8Array|null, mime:string|null}} throws bad_request
 */
export function checkCommandResult(action, body) {
  const bad = (what) => new KapkaError('bad_request', `result of ${action}: ${what}`);
  if (!Object.hasOwn(RESULTS, action)) throw bad('unknown action');
  if (!body || typeof body !== 'object' || typeof body.ok !== 'boolean') throw bad('ok is missing');
  if (!body.ok) return { ok: false, result: null, error: String(body.error ?? 'failed').slice(0, 500), bytes: null, mime: null };
  const result = body.result ?? {};
  const schema = RESULTS[action];
  const checked = validate(schema, result);
  if (!checked.ok) throw bad(checked.errors[0]);
  const clean = Object.fromEntries(Object.keys(schema.properties).filter((k) => result[k] !== undefined).map((k) => [k, result[k]]));
  let bytes = null;
  if (body.file_b64 !== undefined && body.file_b64 !== null) {
    if (typeof body.file_b64 !== 'string' || body.file_b64.length > (MAX_RESULT_BYTES * 4) / 3 + 4) throw bad('the file is too large');
    if (!PICTURE.has(action) && action !== 'file_read') throw bad('no file is expected');
    bytes = fromBase64(body.file_b64);
  }
  if (PICTURE.has(action) && !isPng(bytes)) throw bad('a PNG picture is expected');
  if (action === 'file_read' && !bytes && typeof result.text !== 'string') throw bad('text or a file is expected');
  const mime = !bytes ? null : PICTURE.has(action) ? 'image/png' : /^[\w.+-]+\/[\w.+-]+$/.test(body.mime ?? '') ? body.mime : 'application/octet-stream';
  return { ok: true, result: clean, error: null, bytes, mime };
}
