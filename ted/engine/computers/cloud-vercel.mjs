// The real cloud computer: one named Vercel Sandbox for the owner. The disk stays when it is stopped; every running minute costs money, so nothing is left running by mistake.
import { KapkaError } from '../errors.mjs';
import { randomToken } from '../ids.mjs';
import { cleanPath } from '../rules/classify.mjs';
import { sha256Hex } from '../secrets.mjs';
import { nowIso } from '../time.mjs';
import { checkInputAction, fromBase64, isPng, pause, refuse, refusedCommand } from './base.mjs';

/** @typedef {import('../types.mjs').Computer} Computer */
/** @typedef {import('./base.mjs').ComputerAdapter} ComputerAdapter */

const HOME = '/home/kapka';
const TRASH = `${HOME}/.trash`;
const OPT = '/opt/kapka';
/** Commands and files of the agent belong to one user, the browser and its token to another. Neither may use sudo. */
const SHELL_USER = 'kapka';
const DRIVER_USER = 'kapka-driver';
const PORT = 7788;
const PLAYWRIGHT = '1.66.1';
/** Without news from the server the computer switches itself off after this long. The smallest plan allows 45 minutes. */
const SESSION_MS = 30 * 60000;
const DAY = 86400000;
const MAX_STREAM = 100 * 1024; // of each of the two outputs: together 200 KB
const MAX_FILE = 25 * 1024 * 1024;
const PREPARING_MS = 35000;

/** Out to the internet, never into a private network. The denied ranges win over the allowed ones. */
const OPEN_NETWORK = Object.freeze({
  allow: ['*'],
  subnets: { allow: ['0.0.0.0/0'], deny: ['10.0.0.0/8', '100.64.0.0/10', '169.254.0.0/16', '172.16.0.0/12', '192.168.0.0/16'] },
});

// ---------- scripts that run in the sandbox ----------

/** Safe to repeat. Runs as the first user of the image, who may use sudo. */
const SETUP = `set -eu
sudo -n mkdir -p ${OPT}/bin
sudo -n chown "$(id -un)" ${OPT} ${OPT}/bin
chmod 755 ${OPT} ${OPT}/bin
for u in ${SHELL_USER} ${DRIVER_USER}; do
  id "$u" >/dev/null 2>&1 || sudo -n useradd -m -s /bin/bash "$u"
  sudo -n chown "$u:$u" "/home/$u"
  sudo -n chmod 700 "/home/$u"
done
[ -x ${OPT}/bin/node ] || { cp "$(readlink -f "$(command -v node)")" ${OPT}/bin/node; chmod 755 ${OPT}/bin/node; }`;

/** The browser is not in the image. It is fetched once and stays on the disk; the lock lets only one do it. */
const INSTALL = `exec 9>${OPT}/install.lock
flock -n 9 || exit 0
[ -f ${OPT}/browser-${PLAYWRIGHT} ] && exit 0
cd ${OPT} || exit 1
export PLAYWRIGHT_BROWSERS_PATH=${OPT}/browsers
npm install --no-audit --no-fund --no-save playwright@${PLAYWRIGHT} && npx playwright install --with-deps --only-shell chromium && chmod -R a+rX ${OPT} && touch ${OPT}/browser-${PLAYWRIGHT}`;

/** $1 driver, $2 token, both just written under names nobody can guess. The old browser gets time to save its profile. */
const PLACE = `set -eu
sudo -n pkill -TERM -u ${DRIVER_USER} || true
for i in 1 2 3 4 5 6 7 8 9 10; do pgrep -u ${DRIVER_USER} >/dev/null || break; sleep 0.5; done
sudo -n pkill -KILL -u ${DRIVER_USER} || true
sudo -n install -o root -g root -m 644 "$1" ${OPT}/driver.mjs
sudo -n install -o ${DRIVER_USER} -g ${DRIVER_USER} -m 400 "$2" /home/${DRIVER_USER}/token
rm -f "$1" "$2"`;
const CLOSE_BROWSER = `sudo -n pkill -TERM -u ${DRIVER_USER} || exit 0
for i in 1 2 3 4 5 6 7 8 9 10; do pgrep -u ${DRIVER_USER} >/dev/null || break; sleep 0.5; done`;

/**
 * How every shell of the agent starts: with these variables only (no BASH_ENV, NODE_OPTIONS, GIT_*, LD_*), and without a profile or rc file,
 * so a file that Kapka wrote cannot change a command that the owner approved later.
 */
const BASE_PATH = '/usr/local/bin:/usr/bin:/bin';
const CLEAN_ENV = [`HOME=${HOME}`, `USER=${SHELL_USER}`, `LOGNAME=${SHELL_USER}`, 'SHELL=/bin/bash', 'LANG=C.UTF-8', `PATH=${BASE_PATH}`];
const BASH = ['bash', '--noprofile', '--norc', '-c'];
const cleanBash = (script, args) => ({ cmd: 'env', args: ['-i', ...CLEAN_ENV, ...BASH, script, 'bash', ...args] });

/** The folders with programs of the image, as its own /etc/profile names them (read with no home folder), without any folder that the agent may write in. */
const FIND_PROGRAMS = `PATH=$(all=$(HOME=/nonexistent bash --login -c 'printf "\\n%s" "$PATH"' 2>/dev/null </dev/null | tail -n 1); IFS=:; set -f
for d in $all; do case $d in /home/*|/tmp/*|/var/tmp/*) ;; /*) [ -w "$d" ] || printf %s: "$d";; esac; done; echo ${BASE_PATH})
export PATH
`;

/** $1 seconds, then the command. Each output is cut here, so an endless one cannot fill the memory of the server. */
const RUN = `${FIND_PROGRAMS}t=$(mktemp); trap 'rm -f "$t"' EXIT; s=$1; shift
{ { timeout --kill-after=2 "$s" "$@" </dev/null; echo $? >"$t"; } 2>&1 1>&3 | { head -c ${MAX_STREAM + 1} >&2; cat >/dev/null; }; } 3>&1 | { head -c ${MAX_STREAM + 1}; cat >/dev/null; }
exit "$(cat "$t")"`;

const JOBS = `${HOME}/.kapka-jobs`;
/** $1 id, $2 the line to show, then the command. */
const JOB = `${FIND_PROGRAMS}d="${JOBS}/$1"; mkdir -p "$d"; printf %s "$2" >"$d/cmd"; shift 2
exec setsid -w bash --noprofile --norc -c 'd=$1; shift; echo $$ >"$d/pid"; "$@" >"$d/out" 2>&1 </dev/null; echo $? >"$d/exit"' bash "$d" "$@"`;
/** $1 the id or nothing, $2 = 1 with the output. One line for each: id, exit code or -, running, command, output. */
const JOB_LIST = `cd ${JOBS} 2>/dev/null || exit 0
for d in $(ls -t | head -n 50); do
  [ -z "$1" ] || [ "$1" = "$d" ] || continue
  [ -f "$d/cmd" ] || continue
  e=$(cat "$d/exit" 2>/dev/null || echo -); r=0
  [ "$e" = - ] && kill -0 "$(cat "$d/pid" 2>/dev/null || echo 0)" 2>/dev/null && [ -s "$d/pid" ] && r=1
  o=; [ "$2" = 1 ] && o=$(tail -c ${MAX_STREAM * 2} "$d/out" 2>/dev/null | base64 -w0)
  echo "$d $e $r $(base64 -w0 <"$d/cmd") $o"
done`;
const JOB_STOP = `d="${JOBS}/$1"; p=$(cat "$d/pid" 2>/dev/null) || exit 0; [ -f "$d/exit" ] && exit 0
kill -TERM -- "-$p" 2>/dev/null; for i in 1 2 3 4 5 6; do kill -0 -- "-$p" 2>/dev/null || break; sleep 0.5; done
kill -KILL -- "-$p" 2>/dev/null; [ -f "$d/exit" ] || echo 137 >"$d/exit"`;

const LIST = `[ -d "$1" ] || exit 44; [ -r "$1" ] || exit 46
find "$1" -mindepth 1 -maxdepth 1 -printf '%y\\t%s\\t%T@\\t%f\\0' | head -z -n 5000 | base64 -w0`;
const READ = `[ -e "$1" ] || exit 44; [ -f "$1" ] || exit 47; [ -r "$1" ] || exit 46
stat -L -c %s -- "$1"; head -c "$2" -- "$1" | base64 -w0`;
const WRITE = `[ "$(readlink -m -- "$2")" = "$2" ] || exit 48; [ -d "$2" ] && exit 47; mkdir -p -- "$(dirname -- "$2")" || exit 46
if [ "$3" = 1 ]; then cat -- "$1" >>"$2" || exit 46; else cat -- "$1" >"$2" || exit 46; fi`;
const MOVE = `[ -e "$1" ] || [ -L "$1" ] || exit 44; { [ -e "$2" ] || [ -L "$2" ]; } && exit 45
mkdir -p -- "$(dirname -- "$2")" && mv -n -T -- "$1" "$2" || exit 46`;
const REMOVE = `[ -e "$1" ] || [ -L "$1" ] || exit 44; rm -rf -- "$1" || exit 46`;

// ---------- small things ----------

const decode = (text) => new TextDecoder().decode(fromBase64(text.trim()));
const statusOf = (e) => e?.response?.status ?? null;
const down = (message, userMessage = 'Облачният компютър не отговаря. Опитай пак след малко.') => new KapkaError('adapter_unavailable', message, { userMessage });

/** Errors of the service may repeat what was sent to it, so only the number stays. */
function upstream(e, signal) {
  if (e instanceof KapkaError) return e;
  if (signal?.aborted) return signal.reason instanceof KapkaError ? signal.reason : new KapkaError('timeout', 'the request to the cloud computer was stopped', { details: { reason: 'aborted' } });
  const status = statusOf(e);
  if (status === 401 || status === 403) return new KapkaError('needs_key', `the sandbox service refused the key (${status})`, { userMessage: 'Доставчикът на облачния компютър не прие ключа (VERCEL_TOKEN). Провери го.' });
  if (status === 402) return new KapkaError('limit_reached', 'the sandbox plan is used up', { userMessage: 'Включеното в плана на Vercel време за облачния компютър е изчерпано.' });
  if (status === 429) return new KapkaError('rate_limited', 'too many requests to the sandbox service');
  return down(`the sandbox service failed${status ? ` (${status})` : ''}`);
}

/** The full path in the sandbox; "~" and a relative path start at the home folder. */
function locate(path, cwd = HOME) {
  const text = String(path ?? '').trim();
  if (!text || text.includes('\0')) throw new KapkaError('bad_request', 'not a path', { userMessage: 'Това не е път до файл.' });
  const full = /^~(?=\/|$)/.test(text) ? `${HOME}${text.slice(1)}` : text.startsWith('/') ? text : `${cwd}/${text}`;
  const { path: clean, absolute } = cleanPath(full);
  if (!absolute) throw new KapkaError('bad_request', 'not a path', { userMessage: 'Този път излиза извън диска.' });
  return clean;
}

const IMAGES = [[/^\x89PNG\r\n\x1a\n/, 'image/png'], [/^\xff\xd8\xff/, 'image/jpeg'], [/^GIF8[79]a/, 'image/gif'], [/^RIFF[\s\S]{4}WEBP/, 'image/webp'], [/^%PDF-/, 'application/pdf']];
const mimeOf = (bytes) => IMAGES.find(([shape]) => shape.test(String.fromCharCode(...bytes.subarray(0, 16))))?.[1] ?? 'application/octet-stream';

/** The text of driver.mjs, which is copied into the sandbox. In the functions of Supabase that file is not there, only its copy as a module (`npm run sync-agent`). */
async function readDriver() {
  const place = new URL('../../../../sandbox/driver.mjs', import.meta.url);
  if ('Deno' in globalThis) return (await import('./driver-source.mjs')).driverSource;
  return globalThis.process.getBuiltinModule('node:fs/promises').readFile(place, 'utf8');
}

/** What the owner and the model read for each answer of the driver. */
const DRIVER_ERRORS = {
  covered: ['conflict', 'Нещо закрива този елемент. Прочети страницата отново. Нищо не е натиснато.'],
  not_pressed: ['conflict', 'Страницата не прие натискането. Прочети я отново.'],
  origin: ['conflict', 'Страницата вече не е на този сайт. Нищо не е попълнено.'],
  not_field: ['bad_request', 'Това не е поле за писане. Отметки и бутони се натискат с browser_click.'],
  read_only: ['bad_request', 'Това поле не може да се променя.'],
  no_option: ['bad_request', 'В списъка няма такъв избор.'],
  selector: ['bad_request', 'Този CSS селектор не е верен.'],
  unknown_key: ['bad_request', 'Непознат клавиш.'],
  private_address: ['forbidden', 'Този адрес води към вътрешна мрежа. Не го отварям.'],
  port: ['forbidden', 'Този порт не е разрешен.'],
  download: ['forbidden', 'Този адрес сваля файл. Свалянето в браузъра не е разрешено.'],
  dns: ['upstream', 'Не намирам такъв сайт.'],
  not_opened: ['upstream', 'Страницата не се отвори.'],
  screenshot: ['upstream', 'Снимката не стана.'],
};
const DRIVER_CODES = {
  conflict: ['conflict', 'Страницата се промени междувременно. Нищо не е направено.'], timeout: ['timeout', 'Страницата не се отвори навреме.'],
  bad_request: ['bad_request', 'Тази стъпка в браузъра не е ясна.'], forbidden: ['forbidden', 'Тази стъпка в браузъра не е разрешена.'], too_large: ['payload_too_large', undefined],
};

/**
 * @param {{token?:string, teamId?:string, projectId?:string, sdk?:() => Promise<any>, fetch?:typeof fetch, cipher:{encrypt(plain:string, aad?:string):Promise<string>, decrypt(enc:string, aad?:string):Promise<string>}, driverSource?:() => Promise<string>, pollMs?:number}} deps
 *   `driverSource` for a host where server/sandbox/driver.mjs cannot be read as a file; `pollMs` only for tests
 * @returns {ComputerAdapter}
 */
export function createVercelCloud({ token, teamId, projectId, sdk = () => import('@vercel/sandbox'), fetch: request = globalThis.fetch, cipher, driverSource = readDriver, pollMs = 1000 }) {
  const ENV = ['VERCEL_TOKEN', 'VERCEL_TEAM_ID', 'VERCEL_PROJECT_ID'];
  const ready = Boolean(token && teamId && projectId);
  /** computer id → {box, until, driver}: a few calls in a row need only one look-up; `driver` once it has answered */
  const known = new Map();

  async function service() {
    if (!ready) throw new KapkaError('needs_key', 'the keys of the sandbox service are missing', { userMessage: `За облачния компютър са нужни ${ENV.join(', ')}.` });
    let loaded;
    try {
      loaded = await sdk();
    } catch {
      throw down('@vercel/sandbox cannot be loaded', 'Пакетът @vercel/sandbox липсва на сървъра.');
    }
    return { Sandbox: loaded.Sandbox, keys: { token, teamId, projectId } };
  }

  const policy = (computer) => (computer.settings?.network === false ? 'deny-all' : OPEN_NETWORK);
  const statusOfBox = (box) => {
    try {
      return box.status;
    } catch {
      return 'stopped'; // it has no session at all
    }
  };

  /** The sandbox as it is, without switching it on. @returns {Promise<any|null>} */
  async function look(computer, signal) {
    const { Sandbox, keys } = await service();
    try {
      return await Sandbox.get({ name: computer.id, resume: false, signal, ...keys });
    } catch (e) {
      if (statusOf(e) === 404 || (statusOf(e) === 410 && e.json?.error?.code === 'snapshot_not_found')) return null;
      throw upstream(e, signal);
    }
  }

  /** For work: the computer is on in our books. If its time ran out meanwhile, it is switched on again with the disk as it was. */
  async function use(computer, signal) {
    const held = known.get(computer.id);
    if (held && held.until > performance.now()) return held.box;
    let box = await look(computer, signal);
    if (!box) throw down('the sandbox does not exist', 'Облачният компютър го няма при доставчика. Спри го и го пусни отново от панела „Компютър“.');
    if (statusOfBox(box) !== 'running') {
      const { Sandbox, keys } = await service();
      try {
        box = await Sandbox.get({ name: computer.id, resume: true, signal, ...keys });
      } catch (e) {
        throw upstream(e, signal);
      }
    }
    known.set(computer.id, { box, until: performance.now() + 15000, driver: false });
    return box;
  }

  // ---------- commands ----------

  async function finished(command, signal) {
    const [stdout, stderr] = await Promise.all([command.stdout({ signal }), command.stderr({ signal })]);
    return { code: command.exitCode, stdout, stderr };
  }

  /** As the first user of the image: only for our own fixed scripts. */
  async function admin(box, script, args = [], timeoutMs = 60000) {
    const done = await finished(await box.runCommand({ cmd: 'bash', args: ['-c', script, 'bash', ...args], timeoutMs }));
    if (done.code !== 0) throw down(`a setup step of the cloud computer ended with ${done.code}`, 'Облачният компютър не можа да се подготви. Опитай пак.');
    return done.stdout;
  }

  const FILE_ERRORS = {
    44: ['not_found', 'Няма такъв файл или папка'], 45: ['conflict', 'Там вече има нещо с това име'], 46: ['forbidden', 'Няма достъп до това място'], 47: ['bad_request', 'Тук се очаква файл, а не папка'],
    48: ['forbidden', 'Пътят минава през връзка към друго място. Дай истинския път'],
  };
  /** File work goes through the user of the shell, so the system itself guards everything that is not his. */
  async function onFiles(computer, script, args, signal, path) {
    try {
      const box = await use(computer, signal);
      const done = await finished(await box.asUser(SHELL_USER).runCommand({ ...cleanBash(script, args), cwd: '/', signal, timeoutMs: 55000 }), signal);
      if (done.code === 0) return done.stdout;
      const [code, text] = FILE_ERRORS[done.code] ?? ['upstream', 'Работата с файла не стана'];
      throw new KapkaError(code, `a file step ended with ${done.code}`, { userMessage: `${text}: ${path}` });
    } catch (e) {
      throw upstream(e, signal);
    }
  }

  // ---------- the driver ----------

  const secretOf = async (computer) => {
    if (!computer.secret_enc) throw down('the driver has no token', 'Браузърът на облачния компютър не е пуснат. Опитай пак.');
    return cipher.decrypt(computer.secret_enc, computer.id);
  };
  const install = (box) => box.runCommand({ cmd: 'bash', args: ['-c', INSTALL], detached: true, timeoutMs: 15 * 60000 });

  function addressOf(box) {
    try {
      return box.domain(PORT);
    } catch {
      throw down('the sandbox has no route to the driver');
    }
  }

  /** Asks without showing the token: a command of the agent could have taken the port while the driver was down. */
  async function healthy(box, secret) {
    try {
      const challenge = randomToken();
      const res = await request(`${addressOf(box)}/health`, { headers: { 'x-kapka-challenge': challenge }, redirect: 'manual', signal: AbortSignal.timeout(5000) });
      await res.body?.cancel();
      const encoder = new TextEncoder();
      const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
      const proof = Uint8Array.from((res.headers.get('x-kapka-proof') ?? '').match(/[0-9a-f]{2}/g) ?? [], (h) => parseInt(h, 16));
      return await crypto.subtle.verify('HMAC', key, proof, encoder.encode(`driver ${challenge}`));
    } catch {
      return false;
    }
  }

  /** The token travels in a file that only its reader may open: arguments and variables of a program are visible to every user of the machine. */
  async function startDriver(box, secret) {
    const [driver, tokenFile] = [`/tmp/kapka-${randomToken()}`, `/tmp/kapka-${randomToken()}`];
    await box.writeFiles([{ path: driver, content: await driverSource(), mode: 0o600 }, { path: tokenFile, content: secret, mode: 0o600 }]);
    await admin(box, PLACE, [driver, tokenFile]);
    await box.asUser(DRIVER_USER).runCommand({
      cmd: `${OPT}/bin/node`, args: [`${OPT}/driver.mjs`], cwd: `/home/${DRIVER_USER}`, detached: true,
      env: { KAPKA_PORT: String(PORT), KAPKA_TOKEN_FILE: `/home/${DRIVER_USER}/token`, KAPKA_PROFILE: `/home/${DRIVER_USER}/profile`, PLAYWRIGHT_BROWSERS_PATH: `${OPT}/browsers` },
    });
    for (let i = 0; i < 20; i++) {
      if (await healthy(box, secret)) return;
      await pause(pollMs);
    }
    throw down('the driver did not start', 'Браузърът на облачния компютър не тръгна. Опитай пак.');
  }

  /** One request, never repeated: a click that may have reached the page is not sent twice. */
  async function send(box, secret, op, input, signal) {
    const limit = AbortSignal.timeout(55000);
    let res;
    let body;
    try {
      res = await request(`${addressOf(box)}/browser/${op}`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-kapka-token': secret }, body: JSON.stringify(input), redirect: 'manual', signal: signal ? AbortSignal.any([signal, limit]) : limit,
      });
      body = await res.json();
    } catch (e) {
      if (e instanceof KapkaError) throw e;
      const changes = ['click', 'type', 'input'].includes(op);
      const stopped = signal?.aborted || limit.aborted;
      throw new KapkaError(stopped ? 'timeout' : 'upstream', `the driver did not answer (${op})`, {
        userMessage: changes ? 'Браузърът не отговори. Не е сигурно дали стъпката е изпълнена. Провери страницата, преди да опиташ пак.' : 'Браузърът на облачния компютър не отговори. Опитай пак.', details: { reason: 'timeout', unknown: changes },
      });
    }
    if (res.status === 200) return body;
    const { code, reason, origin, typed } = body?.error ?? {};
    if (code === 'installing') return null;
    if (code === 'needs_signin') throw new KapkaError('needs_signin', 'a field for a password, a code or a card', { userMessage: 'Това поле е за парола, код или карта. Попълва го само собственикът.', details: { origin: String(origin ?? '') } });
    const known_ = Object.hasOwn(DRIVER_ERRORS, reason ?? '') ? DRIVER_ERRORS[reason] : Object.hasOwn(DRIVER_CODES, code ?? '') ? DRIVER_CODES[code] : ['upstream', 'Стъпката в браузъра не стана. Прочети страницата отново.'];
    const [name, userMessage] = /** @type {[any, string|undefined]} */ (known_);
    throw new KapkaError(name, `the driver answered ${String(code)}`, { userMessage: typed ? 'Полето е попълнено, но страницата се промени и формата не е изпратена.' : userMessage });
  }

  async function drive(computer, op, input, signal) {
    if (computer.settings?.browser === false) throw new KapkaError('forbidden', 'the browser of the cloud computer is off', { userMessage: 'Браузърът на облачния компютър е изключен в настройките.' });
    try {
      const secret = await secretOf(computer);
      const box = await use(computer, signal);
      const held = known.get(computer.id);
      if (!held?.driver) {
        // after its time ran out the computer is on again, but its programs are not
        // asked twice: a new start closes the open page
        if (!(await healthy(box, secret)) && !(await healthy(box, secret))) await startDriver(box, secret);
        if (held) held.driver = true;
      }
      const until = performance.now() + PREPARING_MS;
      for (let first = true; ; first = false) {
        const got = await send(box, secret, op, input, signal);
        if (got) return got;
        if (computer.settings?.network === false) throw new KapkaError('forbidden', 'the browser cannot be installed without network', { userMessage: 'Мрежата на облачния компютър е изключена, а браузърът още не е инсталиран.' });
        if (first) await install(box);
        if (signal?.aborted || performance.now() + pollMs * 3 > until) throw down('the browser is still being installed', 'Браузърът на облачния компютър се подготвя за първи път. Отнема няколко минути. Опитай пак след малко.');
        await pause(pollMs * 3, signal);
      }
    } catch (e) {
      known.delete(computer.id);
      throw upstream(e, signal);
    }
  }

  const pictured = ({ png, ...rest }) => {
    const bytes = typeof png === 'string' ? fromBase64(png) : null;
    return { ...rest, png: isPng(bytes) ? bytes : null };
  };

  async function switchOff(box) {
    if (['stopped', 'stopping', 'snapshotting', 'failed', 'aborted'].includes(statusOfBox(box))) return null;
    return (await box.stop())?.snapshot ?? null;
  }

  return Object.freeze({
    provider: /** @type {'vercel_sandbox'} */ ('vercel_sandbox'),
    status: () => ({
      status: /** @type {any} */ (ready ? 'работи' : 'нужен е ключ'), name: 'Облачен компютър', kind: 'cloud', env: ENV,
      detail: ready ? 'Vercel Sandbox. Плаща се за времето, в което е включен, и за запазения диск.' : 'Нужни са ключове от Vercel.',
    }),

    async start(computer) {
      const { Sandbox, keys } = await service();
      known.delete(computer.id);
      const days = computer.settings?.snapshot_days;
      const keep = { snapshotExpiration: Number.isFinite(days) && days > 0 ? days * DAY : 30 * DAY, keepLastSnapshots: { count: 1, deleteEvicted: true } };
      let box = null;
      try {
        box = await Sandbox.getOrCreate({ name: computer.id, resume: true, persistent: true, timeout: SESSION_MS, ports: [PORT], networkPolicy: policy(computer), ...keep, ...keys });
        // the options above count only for a new sandbox
        await box.update({ networkPolicy: policy(computer), ports: [PORT], timeout: SESSION_MS, ...keep });
        await admin(box, SETUP);
        const patch = { status: /** @type {'ready'} */ ('ready'), provider_ref: computer.id, os: /** @type {'linux'} */ ('linux') };
        if (computer.settings?.browser === false) return patch;
        const old = computer.secret_enc ? await cipher.decrypt(computer.secret_enc, computer.id).catch(() => null) : null;
        if (old && await healthy(box, old)) return patch; // only the settings changed: the open page stays
        if (computer.settings?.network !== false) await install(box);
        const secret = randomToken();
        await startDriver(box, secret);
        return { ...patch, secret_enc: await cipher.encrypt(secret, computer.id) };
      } catch (e) {
        // our books now say "error", so nobody else would ever switch it off
        const left = box ?? await look(computer).catch(() => null);
        if (left) await switchOff(left).catch(() => {});
        throw upstream(e);
      }
    },

    async stop(computer) {
      known.delete(computer.id);
      const box = await look(computer);
      if (!box) return { status: 'off' };
      try {
        if (statusOfBox(box) === 'running') await admin(box, CLOSE_BROWSER, [], 15000).catch(() => {});
        const snapshot = await switchOff(box);
        const ref = snapshot?.id ?? box.currentSnapshotId;
        return { status: 'off', ...(ref && { snapshot_ref: ref, snapshot_at: nowIso() }) };
      } catch (e) {
        throw upstream(e);
      }
    },

    async destroy(computer) {
      known.delete(computer.id);
      const { Sandbox, keys } = await service();
      let box;
      try {
        box = await Sandbox.get({ name: computer.id, resume: false, ...keys });
      } catch (e) {
        if (statusOf(e) === 404) return;
        throw upstream(e);
      }
      try {
        await switchOff(box);
        await box.delete({ deleteOrphanSnapshots: true });
      } catch (e) {
        if (statusOf(e) !== 404) throw upstream(e);
      }
    },

    /** So that at least `ms` are left; called again and again it does not add up. A sandbox that is off stays off. */
    async extend(computer, ms) {
      const box = await look(computer);
      if (!box || statusOfBox(box) !== 'running') return;
      const left = (box.expiresAt?.getTime() ?? 0) - Date.now();
      if (left >= ms) return;
      try {
        await box.extendTimeout(Math.ceil(ms - Math.max(left, 0)));
      } catch (e) {
        // the longest session of the plan is reached: it stops by itself and the next use switches it on again
        if (![400, 402, 403, 410, 422].includes(statusOf(e))) throw upstream(e);
      }
    },

    viewer: async () => ({ url: null }),

    async run(computer, { command, args, cwd, timeout_ms: timeout = 60000, background = false }, signal) {
      const folder = locate(cwd ?? HOME);
      const no = refusedCommand(command, args, folder);
      if (no) throw refuse('command on the deny list', no);
      if ([command, ...(args ?? [])].some((part) => part.includes('\0'))) throw refuse('NUL in a command', 'Командата не е ясна.');
      const line = args ? [command, ...args] : [...BASH, command];
      try {
        const user = (await use(computer, signal)).asUser(SHELL_USER);
        if (background) {
          const id = (await sha256Hex(randomToken())).slice(0, 12);
          await user.runCommand({ ...cleanBash(JOB, [id, [command, ...(args ?? [])].join(' '), ...line]), cwd: folder, detached: true, signal });
          return { exit_code: null, stdout: '', stderr: '', truncated: false, process_id: id };
        }
        const ms = Math.min(Math.max(timeout, 1000), 60000);
        const began = performance.now();
        const done = await finished(await user.runCommand({ ...cleanBash(RUN, [String(ms / 1000), ...line]), cwd: folder, signal, timeoutMs: ms + 5000 }), signal);
        const stopped = [124, 137].includes(done.code) && performance.now() - began >= ms - 50;
        const cut = (s) => (s.length > MAX_STREAM ? s.slice(0, MAX_STREAM).toWellFormed() : s);
        const long = (s) => new TextEncoder().encode(s).length > MAX_STREAM;
        return { exit_code: stopped ? null : done.code, stdout: cut(done.stdout), stderr: cut(done.stderr), truncated: long(done.stdout) || long(done.stderr) };
      } catch (e) {
        throw upstream(e, signal);
      }
    },

    async process(computer, op, id) {
      const box = await look(computer);
      if (!box || statusOfBox(box) !== 'running') return []; // looking must not switch it on
      if (op !== 'list' && !/^[0-9a-f]{12}$/.test(id ?? '')) throw new KapkaError('not_found', 'no such process', { userMessage: 'Няма такъв процес.' });
      if (op === 'stop') await onFiles(computer, JOB_STOP, [id], undefined, id);
      const text = await onFiles(computer, JOB_LIST, [op === 'list' ? '' : id, op === 'list' ? '0' : '1'], undefined, id ?? '');
      const rows = text.split('\n').filter(Boolean).map((row) => {
        const [process_id, exit, running, command, output] = row.split(' ');
        return { process_id, command: decode(command), running: running === '1', exit_code: exit === '-' ? null : Number(exit), ...(op !== 'list' && { output: output ? decode(output) : '' }) };
      });
      if (op !== 'list' && !rows.length) throw new KapkaError('not_found', 'no such process', { userMessage: 'Няма такъв процес.' });
      return rows;
    },

    async listFiles(computer, path, call) {
      const found = decode(await onFiles(computer, LIST, [locate(path)], call?.signal, path));
      return found.split('\0').filter(Boolean).map((row) => {
        const [kind, size, modified, ...name] = row.split('\t');
        return { name: name.join('\t'), kind: /** @type {'file'|'dir'} */ (kind === 'd' ? 'dir' : 'file'), size: Number(size), modified: new Date(Number(modified) * 1000).toISOString() };
      }).sort((a, b) => (a.name < b.name ? -1 : 1));
    },

    async readFile(computer, path, { max_bytes: max = 1000000, signal } = {}) {
      const [size, data = ''] = (await onFiles(computer, READ, [locate(path), String(Math.min(max, MAX_FILE))], signal, path)).split('\n');
      let bytes = fromBase64(data.trim());
      const truncated = Number(size) > bytes.length;
      if (!bytes.includes(0)) {
        // not in the middle of a letter
        let end = bytes.length;
        if (truncated) while (end > 0 && end > bytes.length - 4 && (bytes[end - 1] & 0xc0) === 0x80) end--;
        const whole = truncated && end > 0 && bytes[end - 1] >= 0xc0 ? end - 1 : end;
        for (const part of truncated ? [bytes, bytes.subarray(0, whole)] : [bytes]) {
          try {
            return { text: new TextDecoder('utf-8', { fatal: true }).decode(part), mime: 'text/plain', truncated };
          } catch {
            // not text, or cut inside a letter
          }
        }
      }
      bytes = Uint8Array.from(bytes);
      return { bytes, mime: mimeOf(bytes), truncated };
    },

    async writeFile(computer, path, content, { append = false, signal } = {}) {
      const full = locate(path);
      const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
      if (bytes.length > MAX_FILE) throw new KapkaError('payload_too_large', 'the file is too big');
      const box = await use(computer, signal);
      const aside = `/tmp/kapka-${randomToken()}`;
      try {
        await box.writeFiles([{ path: aside, content: bytes, mode: 0o644 }], { signal });
        await onFiles(computer, WRITE, [aside, full, append ? '1' : '0'], signal, path);
      } catch (e) {
        throw upstream(e, signal);
      } finally {
        await box.runCommand({ cmd: 'rm', args: ['-f', aside], timeoutMs: 10000 }).catch(() => {});
      }
    },

    async moveFile(computer, from, to, call) {
      await onFiles(computer, MOVE, [locate(from), locate(to)], call?.signal, from);
    },

    async deleteFile(computer, path, call) {
      const full = locate(path);
      if (full === '/' || HOME === full || HOME.startsWith(`${full}/`)) throw refuse('a top folder', 'Тази папка не се изтрива.');
      if (full === TRASH || full.startsWith(`${TRASH}/`)) return void await onFiles(computer, REMOVE, [full], call?.signal, path);
      return void await onFiles(computer, MOVE, [full, `${TRASH}/${nowIso().replace(/[:.]/g, '-')}-${randomToken().slice(0, 6)}/${full.split('/').at(-1)}`], call?.signal, path);
    },

    /** The computer has no desktop: what it shows is the window of the browser. */
    async screenshot(computer, call) {
      const got = pictured(await drive(computer, 'screenshot', {}, call?.signal));
      if (!got.png) throw new KapkaError('upstream', 'no picture', { userMessage: 'Снимката не стана.' });
      return got;
    },

    /** `expect`: what was seen under the mouse when the owner was asked. Without it only the owner may press. */
    async input(computer, action, opts = {}) {
      checkInputAction(action);
      const owner = computer.control === 'owner' && !opts.run_id;
      await drive(computer, 'input', { action, by: owner ? 'owner' : 'agent', ...(opts.expect && { expect: opts.expect }) }, opts.signal);
    },

    async browser(computer, op, input = {}, call) {
      if (!['open', 'read', 'click', 'type', 'inspect', 'screenshot', 'clear', 'state'].includes(op)) throw new KapkaError('bad_request', 'unknown browser operation');
      const got = await drive(computer, op, input, call?.signal);
      return ['open', 'click', 'screenshot'].includes(op) || (op === 'type' && !input.credentials) ? pictured(got) : got;
    },
  });
}
