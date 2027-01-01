// The computers Kapka works on: its own cloud computer and the owner's paired ones. Who drives, what is allowed, pairing, the heartbeat of the local program and the time limits.
import { KapkaError } from '../errors.mjs';
import { EVENTS } from '../events.mjs';
import { randomPairingCode, randomToken } from '../ids.mjs';
import { redactText, sha256Hex } from '../secrets.mjs';
import { addMs, nowIso } from '../time.mjs';
import { cleanPath } from '../rules/classify.mjs';
import { isSecretPath } from '../rules/builtin-rules.mjs';
import { listAll } from '../rules/engine.mjs';
import { COLUMNS } from '../store/store.mjs';
import { CAPABILITIES, OFFLINE_MS, OWNER_DRIVES, checkCommandResult, checkInputAction, fromBase64, inputTrace, isPng, pause, publicComputer, screenAllowed, setCurrent } from './base.mjs';
import { noteChange, startsByItself } from './changes.mjs';
import { FINAL, trimInput } from './local.mjs';

/** @typedef {import('../types.mjs').Computer} Computer */
/** @typedef {import('../types.mjs').ComputerCommand} ComputerCommand */
/** @typedef {import('./base.mjs').ComputerAdapter} ComputerAdapter */
/** @typedef {import('./base.mjs').InputAction} InputAction */
/** @typedef {{allowed_roots:string[], allowed_apps:string[], settings:object, config_version:number}} LocalConfigPublic */

/** Rows come back whole; whatever leaves the server goes through publicComputer (base.mjs).
 * @typedef {Object} Computers
 * @property {() => Promise<Computer>} cloud
 * @property {(id:string) => Promise<Computer>} get
 * @property {(id:string) => Promise<Computer>} start   cloud: switches it on, or applies changed settings when it runs. Tools call it before every use
 * @property {(id:string) => Promise<Computer>} stop
 * @property {(id:string, control:'agent'|'owner') => Promise<Computer>} takeOver
 * @property {(id:string, ctx:object) => Promise<object|null>} ownerWait   for every tool that touches a computer: null = go on; else the ToolResult to return
 * @property {(id:string) => Promise<{url:string|null}>} viewer
 * @property {(id:string, action:InputAction) => Promise<{png:Uint8Array, width:number, height:number}>} ownerInput
 * @property {(id:string) => Promise<{png:Uint8Array, at:string}>} screen
 * @property {(id:string, path:string) => Promise<{path:string, items:object[]}>} files
 * @property {(id:string, origin?:string) => Promise<void>} clearBrowser
 * @property {(input:{name:string, os:Computer['os'], capabilities:string[]}) => Promise<{computer:Computer, pairing_code:string}>} registerLocal
 * @property {(code:string, device:{name:string, os:string, capabilities:string[]}) => Promise<{token:string, computer:Computer, config:LocalConfigPublic}>} pair   a wrong code counts against every open pairing of this owner
 * @property {(id:string) => Promise<Computer>} confirmPairing
 * @property {(id:string, patch:{allowed_roots?:string[], allowed_apps?:string[], settings?:object, name?:string}) => Promise<Computer>} update
 * @property {(id:string) => Promise<Computer>} revoke
 * @property {(id:string, body:{status:'ready'|'busy', current?:object, screenshot_b64?:string, config_version:number}, opts?:{signal?:AbortSignal, wait_ms?:number}) => Promise<{commands:ComputerCommand[], config?:LocalConfigPublic}>} heartbeat
 * @property {(commandId:string, result:{ok:boolean, result?:object, error?:string, file_b64?:string, mime?:string}, opts?:{computer_id?:string}) => Promise<void>} commandResult   `computer_id` of the device token: a device may answer only its own commands
 * @property {() => Promise<Computer[]>} list
 * @property {(computer:Computer) => ComputerAdapter} adapter
 * @property {(nowIso:string) => Promise<{stopped:number, expired:number}>} maintain
 */

const MINUTE = 60000;
const DAY = 86400000;
const PAIRING_MS = 10 * MINUTE;
const MAX_ATTEMPTS = 5;
const IDLE_MS = 10 * MINUTE;
/** The owner may think longer over a page than Kapka does. */
const OWNER_IDLE_MS = 60 * MINUTE;
/** Work left in the background keeps the computer on, but not for ever. */
const BACKGROUND_MS = 120 * MINUTE;
const START_STUCK_MS = 3 * MINUTE;
const LONG_POLL_MS = 25000;
const COMMANDS_DAYS = 7;
const MAX_SCREEN = 5 * 1024 * 1024;
const RUNNING = ['ready', 'busy'];
const CLOUD_SWITCHES = ['browser', 'network', 'computer_use'];
const BACK_TEXT = 'Собственикът управляваше компютъра и го върна. Огледай екрана отново.';
const GONE_TEXT = 'Достъпът до този компютър е отнет от собственика.';

/** In such a window Kapka could answer the question "Да добавя ли папката?" itself, or read passwords. */
const NEVER_APPS = /terminal|терминал|console|конзола|cmd|command prompt|команден ред|powershell|pwsh|bash|mintty|wezterm|alacritty|kitty|konsole|iterm|putty|conemu|1password|keepass|bitwarden|lastpass|dashlane|keychain|proton ?pass|credential/i;

const unauthorized = () => new KapkaError('unauthorized', 'this device has no access');
const wrongCode = () => new KapkaError('unauthorized', 'wrong, used or expired pairing code', { userMessage: 'Кодът е грешен, използван или изтекъл. Направи нов код.' });
const bad = (message, userMessage) => new KapkaError('bad_request', message, { userMessage });
const configOf = (row) => ({ allowed_roots: row.allowed_roots, allowed_apps: row.allowed_apps, settings: row.settings, config_version: row.config_version });
const line = (s, max) => String(s ?? '').replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, max).toWellFormed();

function checkRoots(roots, os) {
  if (!Array.isArray(roots) || roots.length > 50) throw bad('allowed_roots must be a list', 'Списъкът с папки не е верен.');
  return [...new Set(roots.map((root) => {
    if (typeof root !== 'string' || !root.trim() || root.length > 1000) throw bad('an allowed root must be a path', 'Папката не е вярна.');
    const { path, absolute, windows } = cleanPath(root.trim());
    if (!absolute || /[*?"<>|\p{Cc}]/u.test(path) || (os === 'windows') !== windows || (windows && (/~\d/.test(path) || path.slice(2).includes(':')))) {
      throw bad('an allowed root must be a full plain path', `Напиши целия път до папката, например ${os === 'windows' ? 'D:/Проекти' : '/home/ime/proekti'}.`);
    }
    if (/^(?:\/|[a-z]:\/)$/i.test(path)) throw bad('a whole disk cannot be allowed', 'Цял диск не може да се разреши. Избери папка.');
    if (isSecretPath(path)) throw bad('a secret folder cannot be allowed', 'В тази папка има пароли или ключове. Тя не може да се разреши.');
    return path;
  }))];
}

function checkApps(apps) {
  if (!Array.isArray(apps) || apps.length > 50 || apps.some((a) => typeof a !== 'string' || !line(a, 101) || line(a, 101).length > 100)) throw bad('allowed_apps must be a list of names', 'Списъкът с програми не е верен.');
  const clean = [...new Set(apps.map((a) => line(a, 100)))];
  if (clean.some((a) => NEVER_APPS.test(a.normalize('NFKC')))) throw bad('this app cannot be allowed', 'Команден ред и програми за пароли не могат да се разрешат.');
  return clean;
}

function checkSettings(settings) {
  const known = Object.keys(COLUMNS.computers.settings.default);
  if (!settings || typeof settings !== 'object' || Object.entries(settings).some(([k, v]) => !known.includes(k) || typeof v !== 'boolean')) throw bad('unknown setting of a computer', 'Настройката не е вярна.');
  return settings;
}

/**
 * @param {{store:import('../store/store.mjs').UserStore, adapters:any, services:any, emit:Function, pollMs?:number}} deps
 * @returns {Computers}
 */
export function createComputers({ store, adapters, services, emit, pollMs = 1000 }) {
  /** computer id → when this process last wrote last_seen_at / last cleaned the commands */
  const touched = new Map();
  const tidied = new Map();

  const changed = (row) => emit(EVENTS.COMPUTER_UPDATED, { computer: publicComputer(row) });
  const log = (summary, extra) => services.activity.append({ type: 'control', actor: 'owner', summary, ...extra });

  async function need(id) {
    const row = typeof id === 'string' ? await store.get('computers', id) : null;
    if (!row) throw new KapkaError('not_found', 'no such computer', { userMessage: 'Няма такъв компютър.' });
    return row;
  }

  /** A local computer that stopped calling is offline, whatever its row says. */
  async function current(row) {
    if (row.kind !== 'local' || !RUNNING.includes(row.status) || row.last_seen_at >= addMs(nowIso(), -OFFLINE_MS)) return row;
    const off = await store.updateIf('computers', row.id, { status: 'offline' }, { last_seen_at: row.last_seen_at, status: row.status });
    if (off) await changed(off);
    return off ?? need(row.id);
  }

  const get = async (id) => current(await need(id));

  /** Every use of the cloud computer puts its switching off further away. */
  async function touch(id) {
    if (performance.now() - (touched.get(id) ?? -Infinity) < 30000) return;
    touched.set(id, performance.now());
    await store.updateIf('computers', id, { last_seen_at: nowIso() }, { status: { in: RUNNING } });
  }

  function rawAdapter(row) {
    if (row.kind === 'local') return adapters.local;
    if (row.provider !== adapters.cloud.provider) {
      throw new KapkaError('needs_key', 'the cloud computer belongs to another provider', { userMessage: 'Облачният компютър е при доставчик, чийто ключ сега липсва (VERCEL_TOKEN).' });
    }
    return adapters.cloud;
  }

  function adapter(row) {
    const inner = rawAdapter(row);
    const out = { ...inner };
    // every way to write a file passes here, whichever tool asked for it
    out.writeFile = async (computer, path, content, opts) => {
      if (row.kind === 'cloud' && startsByItself(path) && opts?.asked !== true) {
        throw new KapkaError('forbidden', 'a file that programs read by themselves needs its own question', { userMessage: 'Програмите могат да изпълнят или прочетат този файл сами. Записва се само с cloud_file_write, където питам собственика.' });
      }
      await noteChange(store, row, path);
      return inner.writeFile(computer, path, content, opts);
    };
    out.moveFile = async (computer, from, to, opts) => {
      await noteChange(store, row, to);
      return inner.moveFile(computer, from, to, opts);
    };
    if (row.kind === 'local') return out;
    for (const name of ['run', 'process', 'listFiles', 'readFile', 'writeFile', 'moveFile', 'deleteFile', 'screenshot', 'input', 'browser']) {
      const work = out[name];
      if (work) out[name] = async (...args) => {
        await touch(row.id);
        return work(...args);
      };
    }
    return out;
  }

  // ---------- the cloud computer ----------

  async function wantedSettings(row) {
    const settings = await store.get('settings', store.userId);
    const cloud = { ...COLUMNS.settings.cloud.default, ...settings?.cloud };
    const days = { ...COLUMNS.settings.retention.default, ...settings?.retention }.cloud_snapshot_days;
    return { ...row.settings, ...Object.fromEntries(CLOUD_SWITCHES.map((k) => [k, cloud[k] !== false])), snapshot_days: days };
  }

  async function cloud() {
    const found = await store.findOne('computers', { where: { kind: 'cloud' } });
    if (!found) {
      try {
        return await store.insert('computers', { kind: 'cloud', name: 'Облачен компютър', provider: adapters.cloud.provider, os: 'linux', capabilities: [...CAPABILITIES], access_granted_at: nowIso() });
      } catch (e) {
        if (e?.code !== 'conflict') throw e;
        return store.findOne('computers', { where: { kind: 'cloud' } });
      }
    }
    // the simulation gives way when a real provider is set up; the other way round the real one must not be forgotten
    if (found.provider === 'sim' && adapters.cloud.provider !== 'sim' && !found.current?.purge) {
      return (await store.updateIf('computers', found.id, { provider: adapters.cloud.provider, provider_ref: null, secret_enc: null, status: 'off', snapshot_ref: null, snapshot_at: null, snapshot_expires_at: null }, { provider: 'sim' })) ?? need(found.id);
    }
    return found;
  }

  const pick = (patch) => Object.fromEntries(['provider_ref', 'secret_enc', 'snapshot_ref', 'snapshot_at', 'snapshot_expires_at', 'os'].filter((k) => patch?.[k] !== undefined).map((k) => [k, patch[k]]));

  async function start(id) {
    const row = await get(id);
    if (row.kind === 'local') {
      await rawAdapter(row).start(row);
      return row;
    }
    if (row.current?.purge) throw new KapkaError('adapter_unavailable', 'the old cloud computer is still being deleted', { userMessage: 'Старият облачен компютър още се изтрива. Опитай след малко.' });
    await services.limits.checkQuota('cloud_seconds');
    const settings = await wantedSettings(row);
    const same = JSON.stringify(settings) === JSON.stringify({ ...settings, ...row.settings }) && row.settings.snapshot_days === settings.snapshot_days;
    if (RUNNING.includes(row.status) && same) {
      await touch(id);
      return row;
    }
    const stuck = row.status === 'starting' && row.updated_at < addMs(nowIso(), -START_STUCK_MS);
    if (row.status === 'starting' && !stuck) return started(id);
    const inner = rawAdapter(row);
    const mine = await store.updateIf('computers', id, { status: 'starting', settings }, { status: row.status, updated_at: row.updated_at });
    if (!mine) return started(id);
    await changed(mine);
    try {
      const patch = await inner.start(mine);
      const ready = await store.updateIf('computers', id, { ...pick(patch), status: 'ready', last_seen_at: nowIso(), snapshot_expires_at: null }, { status: 'starting' });
      if (!ready) {
        await inner.stop(mine);
        throw new KapkaError('conflict', 'the computer was switched off while it was starting', { userMessage: 'Компютърът беше спрян, докато тръгваше.' });
      }
      const counted = await setCurrent(store, id, (c) => ({ counted_at: c.counted_at ?? nowIso() }));
      await changed(counted ?? ready);
      return counted ?? ready;
    } catch (e) {
      const broken = await store.updateIf('computers', id, { status: 'error' }, { status: 'starting' });
      if (broken) await changed(broken);
      throw e;
    }
  }

  /** Somebody else is switching it on. */
  async function started(id) {
    const until = performance.now() + 45000;
    for (;;) {
      const row = await need(id);
      if (RUNNING.includes(row.status)) return row;
      if (row.status !== 'starting' || performance.now() > until) throw new KapkaError('adapter_unavailable', 'the cloud computer did not start', { userMessage: 'Облачният компютър не тръгна. Опитай пак след малко.' });
      await pause(Math.min(pollMs, 500));
    }
  }

  /** The seconds since the last count. Whoever moves the mark counts them, so nobody counts them twice. */
  async function countSeconds(row, last) {
    const from = row.current?.counted_at;
    if (!from) return;
    const now = nowIso();
    const seconds = Math.max(0, Math.round((Date.parse(now) - Date.parse(from)) / 1000));
    const { counted_at: _old, ...rest } = row.current;
    const won = await store.updateIf('computers', row.id, { current: last ? rest : { ...rest, counted_at: now } }, { current: row.current });
    if (won && seconds) await services.limits.record({ cloud_seconds: seconds });
  }

  async function stop(id) {
    const row = await need(id);
    if (row.kind !== 'cloud') throw new KapkaError('invalid_state', 'a local computer is not stopped from here', { userMessage: 'Твоят компютър не се спира оттук. Можеш да отнемеш достъпа.' });
    if (!['starting', ...RUNNING].includes(row.status)) return row;
    let patch;
    try {
      patch = await rawAdapter(row).stop(row);
    } catch (e) {
      const broken = await store.updateIf('computers', id, { status: 'error' }, { status: row.status });
      if (broken) await changed(broken);
      throw e;
    }
    await countSeconds(await need(id), true);
    const { snapshot_days: days } = await wantedSettings(row);
    const off = await store.update('computers', id, { ...pick(patch), status: 'off', secret_enc: null, snapshot_expires_at: addMs(nowIso(), (days ?? 30) * DAY) });
    await changed(off);
    return off;
  }

  // ---------- who drives ----------

  async function dropCommands(id, where, status, error) {
    for (const cmd of await listAll(store, 'computer_commands', { where: { computer_id: id, ...where } })) {
      await store.updateIf('computer_commands', cmd.id, { status, error, input: trimInput(cmd.action, cmd.input) }, { status: cmd.status });
      if (cmd.result?.blob) await store.deleteBlob(cmd.id);
    }
  }

  async function takeByOwner(id) {
    let row = await get(id);
    if (row.kind === 'cloud') row = await start(id);
    else if (row.status === 'revoked' || !row.access_granted_at) throw new KapkaError('invalid_state', 'no access to this computer', { userMessage: 'Няма достъп до този компютър.' });
    if (row.control === 'owner') return row;
    const taken = await store.updateIf('computers', id, { control: 'owner' }, { control: 'agent', status: { neq: 'revoked' } });
    if (!taken) return need(id);
    await dropCommands(id, { status: 'queued', by: 'agent' }, 'cancelled', 'owner_control');
    await emit(EVENTS.COMPUTER_CONTROL, { computer_id: id, control: 'owner' });
    await changed(taken);
    await log(`Ти пое управлението: ${taken.name}`, { app: `${taken.kind}_computer` });
    return taken;
  }

  /** Nothing the owner typed may be left on a page that Kapka will look at. When the fields cannot be emptied, the computer is switched off and the page is gone. */
  async function blankFields(row) {
    if (row.kind !== 'cloud' || !RUNNING.includes(row.status)) return;
    try {
      await rawAdapter(row).browser(row, 'state', { blank: true });
    } catch {
      try {
        await stop(row.id);
      } catch {
        await store.updateIf('computers', row.id, { status: 'error' }, {});
      }
    }
  }

  async function giveBack(id, result = { ok: true, text: BACK_TEXT }) {
    let row = await need(id);
    if (row.control === 'owner') {
      await blankFields(row);
      const back = await store.updateIf('computers', id, { control: 'agent' }, { control: 'owner' });
      if (back) {
        row = (await setCurrent(store, id, { signin: undefined })) ?? back;
        await emit(EVENTS.COMPUTER_CONTROL, { computer_id: id, control: 'agent' });
        await changed(row);
        await log(`Ти върна управлението на Тед: ${row.name}`, { app: `${row.kind}_computer` });
      }
    }
    await release(id, result);
    return need(id);
  }

  /** Every run that waited for the owner goes on. A run that was left aside meanwhile gets a note instead. */
  async function release(id, result) {
    const waits = (call) => call.status === 'waiting' && call.wait?.type === 'owner' && call.wait.ref === id;
    const freed = new Set();
    const runs = await listAll(store, 'runs', { where: { status: { in: ['waiting_owner', 'waiting_approval', 'waiting_signin', 'waiting_children', 'paused'] } } });
    for (const run of runs) {
      for (const call of (run.pending?.calls ?? []).filter(waits)) {
        await services.loop.resolvePending(run.id, call.tool_use_id, { status: 'done', result });
        freed.add(`${run.id}:${call.tool_use_id}`);
      }
    }
    for (const entry of (await store.get('computers', id))?.current?.waiting ?? []) {
      const key = `${entry.run_id}:${entry.tool_use_id}`;
      const call = async () => (await store.get('runs', entry.run_id))?.pending?.calls?.find((c) => c.tool_use_id === entry.tool_use_id);
      if (!freed.has(key)) {
        // the tool has said "I wait" and the loop is just writing it down
        let now = await call();
        for (let i = 0; i < 10 && now?.status === 'executing'; i++) {
          await pause(200);
          now = await call();
        }
        if (now?.status === 'executing') continue; // maintain comes back to it
        if (now && waits(now)) await services.loop.resolvePending(entry.run_id, entry.tool_use_id, { status: 'done', result });
        else await tellLater(entry, result);
      }
      await setCurrent(store, id, (c) => {
        const left = (c.waiting ?? []).filter((e) => `${e.run_id}:${e.tool_use_id}` !== key);
        return { waiting: left.length ? left : undefined };
      });
    }
  }

  async function tellLater(entry, result) {
    const [run, task] = await Promise.all([store.get('runs', entry.run_id), entry.task_id ? store.get('tasks', entry.task_id) : null]);
    if (!run || run.stop_requested || run.status === 'stopped' || (entry.task_id && (!task || task.status === 'stopped'))) return;
    await services.loop.continueWithNote({
      conversation_id: run.conversation_id, note: result.text, ...(entry.task_id && { task_id: entry.task_id }), trigger: { type: 'approval', ref: null },
    });
  }

  /** The control taken for a sign-in ends with it, also when the request was cancelled elsewhere. */
  async function endStaleSignin(row) {
    const request = row.control === 'owner' && row.current?.signin ? await store.get('signin_requests', row.current.signin.request_id) : undefined;
    if (request === undefined || ['pending', 'filling'].includes(request?.status)) return row;
    return giveBack(row.id);
  }

  async function ownerWait(id, ctx) {
    const row = await endStaleSignin(await get(id));
    if (row.control !== 'owner') return null;
    const entry = { run_id: ctx.run.id, tool_use_id: ctx.tool_use_id, task_id: ctx.run.task_id ?? null };
    const others = (c) => (c.waiting ?? []).filter((e) => !(e.run_id === entry.run_id && e.tool_use_id === entry.tool_use_id));
    const saved = await setCurrent(store, id, (c) => ({ waiting: [...others(c), entry].slice(-50) }));
    if (saved?.control === 'owner') return { ok: true, waiting: { type: 'owner', ref: id }, text: OWNER_DRIVES };
    await setCurrent(store, id, (c) => ({ waiting: others(c).length ? others(c) : undefined }));
    return null;
  }

  async function ownerInput(id, action) {
    const row = await get(id);
    if (row.kind === 'local') throw new KapkaError('invalid_state', 'the owner types on the own computer directly', { userMessage: 'Това е твоят компютър: пиши и натискай направо на него.' });
    if (row.control !== 'owner') throw new KapkaError('invalid_state', 'the owner does not drive', { userMessage: 'Първо поеми управлението.' });
    if (!RUNNING.includes(row.status)) throw new KapkaError('invalid_state', 'the computer is off', { userMessage: 'Компютърът е спрян.' });
    checkInputAction(action);
    const tool = adapter(row);
    let ok = true;
    let picture;
    try {
      await tool.input(row, action);
      picture = await tool.screenshot(row);
    } catch {
      ok = false; // the error of the adapter could repeat what was typed
    }
    const trace = inputTrace(action);
    await store.insert('computer_commands', { computer_id: id, action: 'input', input: trace, by: 'owner', status: ok ? 'done' : 'failed' });
    await log('Ти работи на облачния компютър', { app: 'cloud_computer', input: trace, ok });
    if (!ok) throw new KapkaError('upstream', 'the input did not reach the computer', { userMessage: 'Компютърът не прие действието. Опитай пак.' });
    return picture;
  }

  async function screen(id) {
    const row = await get(id);
    if (row.kind === 'cloud' && RUNNING.includes(row.status)) {
      // looking on does not keep the computer running; driving does
      const { png } = await (row.control === 'owner' ? adapter(row) : rawAdapter(row)).screenshot(row);
      return { png, at: nowIso() };
    }
    const file = row.last_screen_file_id && row.control === 'agent' ? await store.get('files', row.last_screen_file_id) : null;
    const png = file && !file.deleted_at ? await services.files.bytes(file.id) : null;
    if (!png) throw new KapkaError('not_found', 'no picture of this computer', { userMessage: 'Още няма снимка от този компютър.' });
    return { png, at: file.created_at };
  }

  // ---------- pairing ----------

  const cleanCaps = (list) => CAPABILITIES.filter((c) => Array.isArray(list) && list.includes(c));
  const checkOs = (os) => {
    if (!['windows', 'macos', 'linux'].includes(os)) throw bad('unknown os', 'Непозната операционна система.');
    return os;
  };
  const openPairings = () => listAll(store, 'computers', { where: { kind: 'local', status: 'off' } });

  async function registerLocal({ name, os, capabilities }) {
    const caps = cleanCaps(capabilities);
    checkOs(os);
    // one open code at a time: an older one that nobody used is of no use to the owner
    for (const old of await openPairings()) await store.remove('computers', old.id);
    const code = randomPairingCode();
    const row = await store.insert('computers', {
      kind: 'local', provider: 'local_agent', status: 'off', name: line(name, 100) || 'Моят компютър', os, capabilities: caps.length ? caps : [...CAPABILITIES],
      pairing: { code_hash: await sha256Hex(code), expires_at: addMs(nowIso(), PAIRING_MS), attempts: 0 },
    });
    await changed(row);
    return { computer: row, pairing_code: code };
  }

  async function countWrongCode() {
    for (const row of await openPairings()) {
      for (let now = row; now?.pairing && now.pairing.attempts < MAX_ATTEMPTS; now = await store.get('computers', row.id)) {
        if (await store.updateIf('computers', row.id, { pairing: { ...now.pairing, attempts: now.pairing.attempts + 1 } }, { pairing: now.pairing })) break;
      }
    }
  }

  async function pair(code, device) {
    const hash = await sha256Hex(String(code ?? '').toLowerCase().replace(/[^2-7a-z]/g, ''));
    checkOs(device?.os);
    const caps = cleanCaps(device.capabilities);
    for (let tries = 0; tries < 10; tries++) {
      const row = (await openPairings()).find((r) => r.pairing?.code_hash === hash);
      if (!row) {
        await countWrongCode();
        throw wrongCode();
      }
      if (row.pairing.attempts >= MAX_ATTEMPTS || row.pairing.expires_at <= nowIso()) throw wrongCode();
      const token = randomToken();
      const name = line(device.name, 100) || row.name;
      // together: a used code always has its token, and the code works once
      const { ok, rows } = await store.batch([
        {
          op: 'update', collection: 'computers', id: row.id, expect: { pairing: row.pairing, status: 'off' },
          patch: { pairing: null, status: 'pending_owner', name, os: device.os, capabilities: row.capabilities.filter((c) => caps.includes(c)), last_seen_at: nowIso() },
        },
        { op: 'insert', collection: 'auth_tokens', row: { kind: 'device', token_hash: await sha256Hex(token), label: name, scopes: ['device'], computer_id: row.id } },
      ]);
      if (!ok) continue; // a wrong guess was counted at the same moment
      await changed(rows[0]);
      await services.activity.append({ type: 'control', actor: 'system', summary: `Компютър иска достъп: ${name}`, app: 'local_computer' });
      return { token, computer: rows[0], config: configOf(rows[0]) };
    }
    throw wrongCode();
  }

  async function confirmPairing(id) {
    const row = await need(id);
    const now = nowIso();
    const online = row.last_seen_at && row.last_seen_at >= addMs(now, -OFFLINE_MS);
    const done = await store.updateIf('computers', id, { status: online ? 'ready' : 'offline', access_granted_at: now }, { status: 'pending_owner' });
    if (!done) throw new KapkaError('invalid_state', 'nothing to confirm', { userMessage: 'Този компютър не чака потвърждение.' });
    await changed(done);
    await log(`Разреши достъп до компютър: ${done.name}`, { app: 'local_computer' });
    return done;
  }

  async function update(id, patch) {
    for (let tries = 0; tries < 10; tries++) {
      const row = await need(id);
      if (row.status === 'revoked') throw new KapkaError('invalid_state', 'the access was revoked', { userMessage: 'Достъпът до този компютър е отнет.' });
      const next = {};
      if (patch.name !== undefined) {
        next.name = line(patch.name, 100);
        if (!next.name) throw bad('a computer needs a name', 'Напиши име на компютъра.');
      }
      if (row.kind === 'cloud' && (patch.allowed_roots ?? patch.allowed_apps ?? patch.settings) !== undefined) throw bad('the cloud computer is set up in the settings', 'Облачният компютър се настройва в Настройки → Облак.');
      if (patch.allowed_roots !== undefined) next.allowed_roots = checkRoots(patch.allowed_roots, row.os);
      if (patch.allowed_apps !== undefined) next.allowed_apps = checkApps(patch.allowed_apps);
      if (patch.settings !== undefined) next.settings = { ...row.settings, ...checkSettings(patch.settings) };
      if (!Object.keys(next).length) return row;
      const saved = await store.updateIf('computers', id, { ...next, config_version: row.config_version + 1 }, { config_version: row.config_version, status: { neq: 'revoked' } });
      if (!saved) continue;
      await changed(saved);
      const roots = next.allowed_roots ? `, папки: ${saved.allowed_roots.join(', ') || 'няма'}` : '';
      const apps = next.allowed_apps ? `, програми: ${saved.allowed_apps.join(', ') || 'няма'}` : '';
      await log(`Променен достъп до компютър: ${saved.name}${roots}${apps}`, { app: `${row.kind}_computer` });
      return saved;
    }
    throw new KapkaError('conflict', 'the computer keeps changing');
  }

  async function revoke(id) {
    const row = await need(id);
    if (row.kind !== 'local') throw new KapkaError('invalid_state', 'only a local computer is revoked', { userMessage: 'Отнема се достъп само до твой компютър.' });
    const now = nowIso();
    // the row first: from here on neither a heartbeat nor a command gets through
    const gone = (await store.updateIf('computers', id, { status: 'revoked', access_revoked_at: now, pairing: null, last_screen_file_id: null }, { status: { neq: 'revoked' } })) ?? row;
    for (const token of await listAll(store, 'auth_tokens', { where: { computer_id: id, kind: 'device', revoked_at: null } })) await store.updateIf('auth_tokens', token.id, { revoked_at: now }, { revoked_at: null });
    await dropCommands(id, { status: 'queued' }, 'cancelled', 'revoked');
    await dropCommands(id, { status: 'sent' }, 'expired', 'unknown');
    if (row.last_screen_file_id) await services.files.remove(row.last_screen_file_id).catch(() => {});
    if (row.status === 'revoked') return gone;
    const agent = await store.findOne('agents', {});
    if (agent?.selected_computer_id === id) await store.updateIf('agents', agent.id, { selected_computer_id: null }, { selected_computer_id: id });
    await changed(gone);
    await log(`Отне достъпа до компютър: ${gone.name}`, { app: 'local_computer' });
    await services.places?.back(id); // work that waited for it is told, and the owner chooses again
    for (const request of await listAll(store, 'signin_requests', { where: { computer_id: id, status: { in: ['pending', 'filling'] } } })) await services.signin.skip(request.id);
    return giveBack(id, { ok: false, text: GONE_TEXT });
  }

  // ---------- the program on the owner's computer ----------

  async function keepScreen(row, b64) {
    if (typeof b64 !== 'string' || b64.length > (MAX_SCREEN * 4) / 3 || !row.access_granted_at || !row.capabilities.includes('screen') || !(await screenAllowed(store, row.id))) return;
    const png = fromBase64(b64);
    if (!isPng(png)) return;
    const file = await services.files.put(png, { name: 'screen.png', mime: 'image/png', origin: 'computer', untrusted: true });
    // asked again: the owner may have taken over while the picture was being stored
    const saved = (await screenAllowed(store, row.id)) ? await store.updateIf('computers', row.id, { last_screen_file_id: file.id }, { control: 'agent', status: { neq: 'revoked' } }) : null;
    if (!saved) {
      await services.files.remove(file.id);
      return;
    }
    if (row.last_screen_file_id) await services.files.remove(row.last_screen_file_id).catch(() => {});
    // the conversation that works there now; without one the picture is only for the screen of the computer
    const run = saved.current.run_id ? await store.get('runs', saved.current.run_id) : null;
    await emit(EVENTS.COMPUTER_SCREEN, { computer_id: row.id, conversation_id: run?.status === 'running' ? run.conversation_id : null, file_id: file.id, url: saved.current.url ?? null, title: saved.current.title ?? null, at: file.created_at }, true);
  }

  /** Old rows go away, and content that nobody came for does not stay. */
  async function tidyCommands(id, now) {
    let expired = 0;
    for (const cmd of await listAll(store, 'computer_commands', { where: { computer_id: id, status: { in: ['queued', 'sent'] }, expires_at: { lte: now } } })) {
      const input = trimInput(cmd.action, cmd.input);
      if (await store.updateIf('computer_commands', cmd.id, { status: 'expired', input, error: cmd.status === 'sent' ? 'unknown' : 'not_taken' }, { status: cmd.status })) expired++;
    }
    for (const cmd of await listAll(store, 'computer_commands', { where: { computer_id: id, status: 'done', updated_at: { lte: addMs(now, -5 * MINUTE) } } })) {
      const left = Object.keys(cmd.result ?? {}).length > 0;
      if (cmd.result?.blob) await store.deleteBlob(cmd.id);
      if (left && (cmd.result.blob || ['file_list', 'file_read', 'browser_read', 'browser_inspect', 'process', 'skills'].includes(cmd.action))) await store.updateIf('computer_commands', cmd.id, { result: {} }, { status: 'done' });
    }
    await store.removeWhere('computer_commands', { where: { computer_id: id, status: { in: [...FINAL] }, created_at: { lte: addMs(now, -COMMANDS_DAYS * DAY) } } });
    return expired;
  }

  async function heartbeat(id, body, { signal, wait_ms: wait = LONG_POLL_MS } = {}) {
    const row = typeof id === 'string' ? await store.get('computers', id) : null;
    if (!row || row.kind !== 'local' || ['revoked', 'off'].includes(row.status)) throw unauthorized();
    if (!body || typeof body !== 'object' || !Number.isInteger(body.config_version)) throw bad('config_version is missing', 'Програмата на компютъра изпрати неясни данни.');
    const status = row.status === 'pending_owner' ? 'pending_owner' : body.status === 'busy' ? 'busy' : 'ready';
    const seen = await store.updateIf('computers', id, { last_seen_at: nowIso(), status }, { status: row.status });
    if (!seen && (await store.get('computers', id))?.status === 'revoked') throw unauthorized();
    if (seen && status !== row.status) await changed(seen);
    if (seen && row.status === 'offline') await services.places?.back(id);
    if (body.current && typeof body.current === 'object') {
      const page = { url: line(redactText(body.current.url), 2000) || undefined, title: line(redactText(body.current.title), 300) || undefined };
      if (page.url !== row.current.url || page.title !== row.current.title) await setCurrent(store, id, page);
    }
    // only for the owner's screen: what may really be used is decided on the device, every time
    if (Array.isArray(body.confirmed_apps)) {
      const apps = row.allowed_apps.filter((a) => body.confirmed_apps.includes(a));
      if (JSON.stringify(apps) !== JSON.stringify(row.current.confirmed_apps)) {
        const saved = await setCurrent(store, id, { confirmed_apps: apps });
        if (saved) await changed(saved);
      }
    }
    if (body.screenshot_b64) await keepScreen(row, body.screenshot_b64).catch((e) => { if (e?.code !== 'bad_request') throw e; });
    if (performance.now() - (tidied.get(id) ?? -Infinity) > 60 * MINUTE) {
      tidied.set(id, performance.now());
      await tidyCommands(id, nowIso());
    }

    const until = performance.now() + wait;
    for (;;) {
      const now = await store.get('computers', id);
      if (!now || now.status === 'revoked') throw unauthorized();
      const config = body.config_version < now.config_version ? configOf(now) : undefined;
      const commands = now.access_granted_at && !signal?.aborted ? await handOut(now) : [];
      if (commands.length || config || signal?.aborted || performance.now() >= until) return { commands, ...(config && { config }), tasks: now.access_granted_at ? await tasksOn(id) : [] };
      await pause(Math.min(pollMs, Math.max(until - performance.now(), 1)), signal);
    }
  }

  /** For the window of the program on that computer: what is being worked on there. Only the name and how far it is. */
  async function tasksOn(id) {
    const { items } = await store.list('tasks', { where: { run_on: 'local', computer_id: id, status: { in: ['queued', 'running', 'waiting_owner', 'waiting_approval', 'sleeping', 'paused'] } }, order: [['updated_at', 'desc']], limit: 20 });
    return items.map((t) => ({ title: line(redactText(t.title), 160), status: t.status }));
  }

  /** queued → sent, once. A lost answer is never sent again: the device may have done the work already. */
  async function handOut(row) {
    const { items } = await store.list('computer_commands', {
      where: { computer_id: row.id, status: 'queued', expires_at: { gt: nowIso() }, ...(row.control === 'owner' && { by: 'owner' }) }, order: [['created_at', 'asc']], limit: 10,
    });
    const taken = [];
    for (const cmd of items) {
      const sent = await store.updateIf('computer_commands', cmd.id, { status: 'sent' }, { status: 'queued' });
      if (sent) taken.push(sent);
    }
    if (!taken.length) return taken;
    const now = await store.get('computers', row.id);
    if (now?.status !== 'revoked') return taken;
    for (const cmd of taken) await store.updateIf('computer_commands', cmd.id, { status: 'cancelled', error: 'revoked', input: trimInput(cmd.action, cmd.input) }, { status: { in: ['sent', 'expired'] } });
    throw unauthorized();
  }

  async function commandResult(commandId, body, { computer_id: from } = {}) {
    const cmd = typeof commandId === 'string' ? await store.get('computer_commands', commandId) : null;
    if (!cmd || (from !== undefined && cmd.computer_id !== from)) throw new KapkaError('not_found', 'no such command');
    const computer = await store.get('computers', cmd.computer_id);
    if (!computer?.access_granted_at || computer.status === 'revoked') throw unauthorized();
    if (FINAL.includes(cmd.status)) return; // sent again after a lost answer, or too late: the first word stays
    if (cmd.status !== 'sent') throw new KapkaError('invalid_state', 'this command was not given out');
    let checked;
    try {
      checked = checkCommandResult(cmd.action, body);
    } catch (e) {
      if (e?.code !== 'bad_request') throw e;
      checked = { ok: false, result: null, error: 'bad_result', bytes: null, mime: null };
    }
    if (checked.bytes) await store.putBlob(cmd.id, checked.bytes, checked.mime);
    const saved = await store.updateIf('computer_commands', cmd.id, {
      status: checked.ok ? 'done' : 'failed', input: trimInput(cmd.action, cmd.input), error: checked.error && redactText(checked.error),
      result: checked.result && { ...checked.result, ...(checked.bytes && { blob: true, mime: checked.mime }) },
    }, { status: 'sent' });
    // two copies of the same answer at once: the bytes belong to the winner, which has just stored the same ones
    if (!saved && checked.bytes && !(await store.get('computer_commands', cmd.id))?.result?.blob) await store.deleteBlob(cmd.id);
    await store.updateIf('computers', computer.id, { last_seen_at: nowIso() }, { status: { in: RUNNING } });
  }

  // ---------- once in five minutes ----------

  async function maintain(now) {
    let stopped = 0;
    let expired = 0;
    for (const found of await listAll(store, 'computers')) {
      let row = await endStaleSignin(await current(found));
      if (row.control === 'agent') await release(row.id, { ok: true, text: BACK_TEXT });
      expired += await tidyCommands(row.id, now);
      if (row.kind === 'local') {
        if (row.status === 'off' && row.pairing && row.pairing.expires_at <= now) await store.remove('computers', row.id);
        else if (RUNNING.includes(row.status)) await services.places?.back(row.id);
        continue;
      }
      if (row.status === 'starting' && row.updated_at < addMs(now, -START_STUCK_MS)) {
        await stop(row.id);
        stopped++;
      } else if (RUNNING.includes(row.status)) {
        await countSeconds(row, false);
        row = await need(row.id);
        if (await shouldStop(row, now)) {
          await stop(row.id);
          stopped++;
        } else await rawAdapter(row).extend?.(row, 2 * IDLE_MS);
      } else if (row.status === 'off' && row.snapshot_expires_at && row.snapshot_expires_at <= now) {
        await rawAdapter(row).destroy(row);
        await store.update('computers', row.id, { provider_ref: null, snapshot_ref: null, snapshot_at: null, snapshot_expires_at: null, secret_enc: null });
        await endSessions(row.id);
        expired++;
      }
    }
    return { stopped, expired };
  }

  async function shouldStop(row, now) {
    try {
      await services.limits.checkQuota('cloud_seconds');
    } catch (e) {
      if (e?.code === 'limit_reached') return true;
      throw e;
    }
    const idle = Date.parse(now) - Date.parse(row.last_seen_at ?? row.updated_at);
    if (idle < (row.control === 'owner' ? OWNER_IDLE_MS : IDLE_MS)) return false;
    if (idle >= BACKGROUND_MS || row.control === 'owner') return true;
    const work = await rawAdapter(row).process?.(row, 'list').catch(() => []);
    return !(work ?? []).some((p) => p.running);
  }

  async function endSessions(id, origin) {
    for (const login of await listAll(store, 'site_logins', { where: { computer_id: id, session_active: true, ...(origin && { origin }) } })) await store.update('site_logins', login.id, { session_active: false });
  }

  return {
    cloud,
    get,
    start,
    stop,
    adapter,
    ownerWait,
    ownerInput,
    screen,
    registerLocal,
    pair,
    confirmPairing,
    update,
    revoke,
    heartbeat,
    commandResult,
    maintain,

    async takeOver(id, control) {
      if (control !== 'owner' && control !== 'agent') throw bad('control must be agent or owner', 'Неясно кой да управлява.');
      return control === 'owner' ? takeByOwner(id) : giveBack(id);
    },

    async viewer(id) {
      const row = await get(id);
      return row.kind === 'cloud' && RUNNING.includes(row.status) ? rawAdapter(row).viewer(row) : { url: null };
    },

    async files(id, path) {
      const row = await get(id);
      if (row.kind === 'local' && !path) return { path: '', items: row.allowed_roots.map((name) => ({ name, kind: 'dir', size: 0, modified: row.updated_at })) };
      if (row.kind === 'cloud' && !RUNNING.includes(row.status)) throw new KapkaError('invalid_state', 'the computer is off', { userMessage: 'Компютърът е спрян. Стартирай го, за да видиш файловете.' });
      const where = path || '~';
      return { path: where, items: await adapter(row).listFiles(row, where, { by: 'owner' }) };
    },

    async clearBrowser(id, origin) {
      let site;
      if (origin !== undefined) {
        if (!URL.canParse(origin) || !/^https?:$/.test(new URL(origin).protocol)) throw bad('origin must be a site', 'Това не е адрес на сайт.');
        site = new URL(origin).origin;
      }
      let row = await get(id);
      if (row.kind === 'cloud') row = await start(id); // the cookies are on its disk, so it has to run
      await adapter(row).browser(row, 'clear', site ? { origin: site } : {}, { by: 'owner' });
      await endSessions(id, site);
      await log(`Изчистени данни на браузъра: ${site ?? 'всички сайтове'}`, { app: `${row.kind}_computer` });
    },

    async list() {
      await cloud();
      const rows = await listAll(store, 'computers', { order: [['created_at', 'asc']] });
      return Promise.all(rows.map(current));
    },
  };
}
