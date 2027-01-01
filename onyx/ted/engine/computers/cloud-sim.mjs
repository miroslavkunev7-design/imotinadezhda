// The simulated cloud computer. Its files are a small tree kept in one blob, its shell knows a few commands, its browser reads pages through the WebAdapter. Nothing here touches a real disk or runs a real program.
import { KapkaError } from '../errors.mjs';
import { cleanPath } from '../rules/classify.mjs';
import { addMs, nowIso } from '../time.mjs';
import { checkInputAction, fromBase64, isCredentialField, refuse, refusedCommand, toBase64 } from './base.mjs';

/** @typedef {import('../types.mjs').Computer} Computer */
/** @typedef {import('./base.mjs').ComputerAdapter} ComputerAdapter */
/** @typedef {import('./base.mjs').Inspected} Inspected */

const HOME = '/home/kapka';
const TRASH = `${HOME}/.trash`;
const BACKGROUND_MS = 2000;
const MAX_OUTPUT = 200 * 1024;
const MAX_DISK = 20 * 1024 * 1024;
const decoder = new TextDecoder('utf-8', { fatal: true });
const encoder = new TextEncoder();

const missing = (path) => new KapkaError('not_found', 'no such file in the simulated computer', { userMessage: `Няма такъв файл или папка: ${path}` });

// ---------- a picture with text ----------

/** Seven rows of five dots for each character, one character of 0-9a-v per row. */
const FONT = Object.fromEntries((
  'A=ehhvhhh B=uhhuhhu C=ehgggHe D=uhhhhhu E=vggugGv F=vggugGg G=ehgnhhf H=hhhvhhh I=e44444e J=72222ic K=hikokih L=ggggggv M=hrllhhh N=hpljhhh O=ehhhhhe P=uhhuggg Q=ehhhlid R=uhhukih S=fgge11u T=v444444 '
  + 'U=hhhhhhe V=hhhhha4 W=hhhllla X=hha4ahh Y=hhha444 Z=v1248gv 0=ehjlphe 1=4c4444e 2=eh1248v 3=v2421he 4=26aiv22 5=vgu11he 6=68guhhe 7=v124888 8=ehhehhe 9=ehhf12c '
  + 'Б=vgguhhu Г=vgggggg Д=6aaaavh Ж=lllelll З=eh161he И=hhjlphh Й=lhjlphh Л=799999h П=vhhhhhh Ф=4ellle4 Ц=iiiiiv1 Ч=hhhf111 Ш=llllllv Щ=lllllv1 Ъ=o88e99e Ь=ggguhhu Ю=illtlli Я=fhhf59h Э=eh171he Ы=hhhpllp У=hhhf11e '
  + '.=00000cc ,=0000c48 :=0cc0cc0 -=000v000 _=000000v /=01248g0 (=2488842 )=8422248 !=4444404 ?=eh12404 @=eh1dlle +=044v440 •=0evvve0 [=e88888e ]=e22222e %=op248j3 >=8421248 "=aaa0000'
).split(' ').map((item) => [item[0], [...item.slice(2).toLowerCase()].map((c) => parseInt(c, 32))]));
const LATIN_TWIN = { А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', Х: 'X' };
const BOX = [31, 17, 17, 17, 17, 17, 31];

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function chunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(encoder.encode(type), 4);
  out.set(data, 8);
  let crc = 0xffffffff;
  for (const b of out.subarray(4, 8 + data.length)) crc = crcTable[(crc ^ b) & 255] ^ (crc >>> 8);
  view.setUint32(8 + data.length, (crc ^ 0xffffffff) >>> 0);
  return out;
}

const WIDTH = 800;
const HEIGHT = 600;
const LINE = 24;

/** Dark text on white. @param {string[]} lines @returns {Promise<Uint8Array>} */
async function drawPng(lines) {
  const rows = new Uint8Array((WIDTH + 1) * HEIGHT).fill(255);
  for (let y = 0; y < HEIGHT; y++) rows[y * (WIDTH + 1)] = 0;
  lines.slice(0, Math.floor(HEIGHT / LINE)).forEach((line, n) => {
    [...line].slice(0, 64).forEach((char, i) => {
      const upper = char.toUpperCase();
      if (/\s/.test(upper)) return;
      const glyph = FONT[LATIN_TWIN[upper] ?? upper] ?? BOX;
      for (let y = 0; y < 14; y++) for (let x = 0; x < 10; x++) if ((glyph[y >> 1] >> (4 - (x >> 1))) & 1) rows[(n * LINE + 5 + y) * (WIDTH + 1) + 1 + 10 + i * 12 + x] = 30;
    });
  });
  const packed = new Uint8Array(await new Response(new Blob([rows]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const head = new Uint8Array(13);
  const view = new DataView(head.buffer);
  view.setUint32(0, WIDTH);
  view.setUint32(4, HEIGHT);
  head.set([8, 0, 0, 0, 0], 8);
  const parts = [Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), chunk('IHDR', head), chunk('IDAT', packed), chunk('IEND', new Uint8Array(0))];
  const png = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const p of parts) {
    png.set(p, at);
    at += p.length;
  }
  return png;
}

// ---------- files ----------

/** `~` and relative paths start at `cwd`; the tree has one form of each path. */
function locate(path, cwd = HOME) {
  const text = String(path ?? '').replace(/^~(?=\/|$)/, HOME);
  const { path: full, absolute, windows } = cleanPath(text.startsWith('/') ? text : `${cwd}/${text}`);
  if (!absolute || windows) throw new KapkaError('bad_request', 'not a path of the simulated computer', { userMessage: 'Пътят не е верен.' });
  return full;
}

const parentOf = (path) => path.slice(0, path.lastIndexOf('/')) || '/';
const nameOf = (path) => path.slice(path.lastIndexOf('/') + 1);
const isUnder = (path, dir) => path.startsWith(dir === '/' ? '/' : `${dir}/`);

/** `nodes`: path → {dir:true} or {b64, modified}. */
function disk(state) {
  const { nodes } = state;
  const get = (path) => (Object.hasOwn(nodes, path) ? nodes[path] : null);
  const need = (path) => get(path) ?? (() => { throw missing(path); })();
  function mkdir(path) {
    if (path === '/') return;
    const node = get(path);
    if (node && !node.dir) throw new KapkaError('conflict', 'a file is in the way', { userMessage: `Това е файл, не папка: ${path}` });
    if (node) return;
    mkdir(parentOf(path));
    nodes[path] = { dir: true, modified: nowIso() };
  }
  function put(path, bytes, append) {
    const old = get(path);
    if (old?.dir || path === '/') throw new KapkaError('conflict', 'a folder is in the way', { userMessage: `Това е папка, не файл: ${path}` });
    let all = bytes;
    if (append && old) {
      const before = fromBase64(old.b64);
      all = new Uint8Array(before.length + bytes.length);
      all.set(before);
      all.set(bytes, before.length);
    }
    mkdir(parentOf(path));
    nodes[path] = { b64: toBase64(all), modified: nowIso() };
    if (Object.values(nodes).reduce((sum, n) => sum + (n.b64?.length ?? 0), 0) > (MAX_DISK * 4) / 3) throw new KapkaError('payload_too_large', 'the simulated disk is full', { userMessage: 'Дискът на симулирания компютър е пълен.' });
  }
  const subtree = (path) => Object.keys(nodes).filter((p) => p === path || isUnder(p, path));
  function move(from, to) {
    need(from);
    if (get(to)) throw new KapkaError('conflict', 'the target exists', { userMessage: 'На новото място вече има такъв файл.' });
    if (from === '/' || to === from || isUnder(to, from)) throw new KapkaError('bad_request', 'a folder cannot move into itself');
    mkdir(parentOf(to));
    for (const path of subtree(from)) {
      nodes[to + path.slice(from.length)] = nodes[path];
      delete nodes[path];
    }
  }
  return {
    get,
    need,
    mkdir,
    put,
    move,
    isDir: (path) => path === '/' || get(path)?.dir === true,
    remove: (path) => { for (const p of subtree(path)) delete nodes[p]; },
    list(path) {
      if (path !== '/' && !need(path).dir) throw missing(path);
      return Object.keys(nodes).filter((p) => parentOf(p) === path && p !== '/').sort().map((p) => ({
        name: nameOf(p), kind: /** @type {'file'|'dir'} */ (nodes[p].dir ? 'dir' : 'file'), size: nodes[p].dir ? 0 : fromBase64(nodes[p].b64).length, modified: nodes[p].modified,
      }));
    },
  };
}

// ---------- the shell ----------

/** Words, quotes, `;`, `&&`, `||`, `>`, `>>` and `$((…))`. Everything else a real shell can do is refused, not guessed. */
function parse(line) {
  const steps = [];
  let words = [];
  let word = null;
  let after = ';';
  const endWord = () => {
    if (word !== null) words.push(word);
    word = null;
  };
  const endStep = (next) => {
    endWord();
    if (words.length) steps.push({ words, after });
    words = [];
    after = next;
  };
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    const sum = c === '$' ? /^\$\(\(([\d\s+*/%()-]+)\)\)/.exec(line.slice(i)) : null;
    if (sum) {
      word = { text: (word?.text ?? '') + String(calculate(sum[1])) };
      i += sum[0].length - 1;
    } else if (c === "'" || c === '"') {
      const end = line.indexOf(c, i + 1);
      if (end < 0) throw new KapkaError('bad_request', 'unclosed quote');
      word = { text: (word?.text ?? '') + line.slice(i + 1, end) };
      i = end;
    } else if (/\s/.test(c) && c !== '\n') endWord();
    else if (c === ';' || c === '\n') endStep(';');
    else if (line.startsWith('&&', i) || line.startsWith('||', i)) {
      endStep(line.slice(i, i + 2));
      i++;
    } else if (c === '>') {
      endWord();
      const twice = line[i + 1] === '>';
      words.push({ op: twice ? '>>' : '>' });
      if (twice) i++;
    } else if (/[|&<`$(){}]/.test(c)) throw new KapkaError('bad_request', 'not supported by the simulated shell');
    else word = { text: (word?.text ?? '') + c };
  }
  endStep(';');
  return steps;
}

/** + - * / % and brackets on whole numbers. */
function calculate(text) {
  const tokens = text.match(/\d+|[-+*/%()]/g) ?? [];
  let at = 0;
  const fail = () => new KapkaError('bad_request', 'cannot calculate this');
  function atom() {
    const t = tokens[at++];
    if (t === '-') return -atom();
    if (t === '(') {
      const v = sum();
      if (tokens[at++] !== ')') throw fail();
      return v;
    }
    if (!/^\d+$/.test(t ?? '')) throw fail();
    return Number(t);
  }
  function product() {
    let v = atom();
    while (['*', '/', '%'].includes(tokens[at])) {
      const op = tokens[at++];
      const right = atom();
      if (op !== '*' && right === 0) throw fail();
      v = op === '*' ? v * right : op === '/' ? Math.trunc(v / right) : v % right;
    }
    return v;
  }
  function sum() {
    let v = product();
    while (['+', '-'].includes(tokens[at])) v = tokens[at++] === '+' ? v + product() : v - product();
    return v;
  }
  const value = sum();
  if (at !== tokens.length || !Number.isSafeInteger(value)) throw fail();
  return value;
}

function runStep(words, fs, session) {
  let args = words;
  let target = null;
  const at = words.findIndex((w) => w.op);
  if (at >= 0) {
    if (at !== words.length - 2 || words[at + 1].op) return { code: 2, out: '', err: 'неясно пренасочване' };
    target = { path: locate(words[at + 1].text, session.cwd), append: words[at].op === '>>' };
    args = words.slice(0, at);
  }
  const [name, ...rest] = args.map((w) => w.text);
  const flags = rest.filter((a) => /^-[a-z]+$/i.test(a)).join('');
  const paths = rest.filter((a) => !/^-[a-z]+$/i.test(a));
  const where = (p) => locate(p, session.cwd);
  const into = (from, to) => (fs.isDir(where(to)) ? `${where(to) === '/' ? '' : where(to)}/${nameOf(where(from))}` : where(to));
  let out = '';
  switch (name) {
    case undefined: break;
    case 'echo': out = `${(rest[0] === '-n' ? rest.slice(1) : rest).join(' ')}${rest[0] === '-n' ? '' : '\n'}`; break;
    case 'pwd': out = `${session.cwd}\n`; break;
    case 'date': out = `${nowIso()}\n`; break;
    case 'true': break;
    case 'false': return { code: 1, out: '', err: '' };
    case 'sleep': session.ms += Math.min(Number(rest[0]) || 0, 86400) * 1000; break;
    case 'cd': {
      const to = where(paths[0] ?? '~');
      if (!fs.isDir(to)) throw missing(to);
      session.cwd = to;
      break;
    }
    case 'ls': for (const p of paths.length ? paths : ['.']) {
      const full = where(p);
      const items = fs.isDir(full) ? fs.list(full) : [{ name: nameOf(full), kind: 'file', size: fs.need(full).b64.length }];
      out += items.filter((i) => flags.includes('a') || !i.name.startsWith('.')).map((i) => (flags.includes('l') ? `${i.kind === 'dir' ? 'd' : '-'} ${i.size} ${i.name}\n` : `${i.name}\n`)).join('');
    } break;
    case 'cat': for (const p of paths) {
      const node = fs.need(where(p));
      if (node.dir) throw missing(p);
      out += new TextDecoder().decode(fromBase64(node.b64));
    } break;
    case 'mkdir': for (const p of paths) {
      if (!flags.includes('p') && (fs.get(where(p)) || !fs.isDir(parentOf(where(p))))) return { code: 1, out, err: `не може да се направи папка: ${p}` };
      fs.mkdir(where(p));
    } break;
    case 'touch': for (const p of paths) if (!fs.get(where(p))) fs.put(where(p), new Uint8Array(0), false); break;
    case 'mv':
      if (paths.length !== 2) return { code: 1, out, err: 'mv: нужни са две имена' };
      fs.move(where(paths[0]), into(paths[0], paths[1]));
      break;
    case 'cp': {
      if (paths.length !== 2) return { code: 1, out, err: 'cp: нужни са две имена' };
      const node = fs.need(where(paths[0]));
      if (node.dir) return { code: 1, out, err: 'cp: копират се само файлове' };
      fs.put(into(paths[0], paths[1]), fromBase64(node.b64), false);
      break;
    }
    case 'rm': for (const p of paths) {
      const full = where(p);
      if (!fs.get(full)) {
        if (flags.includes('f')) continue;
        throw missing(p);
      }
      if (fs.isDir(full) && !/r/i.test(flags)) return { code: 1, out, err: `това е папка: ${p}` };
      fs.remove(full);
    } break;
    case 'expr': out = `${calculate(rest.join(' '))}\n`; break;
    default: return { code: 127, out: '', err: `(симулация) Командата „${name}“ я няма в симулирания компютър. Тя не е изпълнена.` };
  }
  if (target) {
    fs.put(target.path, encoder.encode(out), target.append);
    out = '';
  }
  return { code: 0, out, err: '' };
}

function runShell(state, { command, args, cwd }) {
  const fs = disk(state);
  const session = { cwd: locate(cwd ?? HOME), ms: 0 };
  let stdout = '';
  let stderr = '';
  let code = 0;
  try {
    if (!fs.isDir(session.cwd)) throw missing(session.cwd);
    const steps = args ? [{ words: [command, ...args].map((text) => ({ text })), after: ';' }] : parse(command);
    for (const { words, after } of steps) {
      if ((after === '&&' && code !== 0) || (after === '||' && code === 0)) continue;
      try {
        const step = runStep(words, fs, session);
        stdout += step.out;
        stderr += step.err && `${step.err}\n`;
        code = step.code;
      } catch (e) {
        if (!(e instanceof KapkaError)) throw e;
        stderr += `${e.userMessage}\n`;
        code = 1;
      }
    }
  } catch (e) {
    if (!(e instanceof KapkaError)) throw e;
    return { exit_code: 2, stdout, stderr: `(симулация) Симулираният компютър не разбира тази команда. ${e.code === 'not_found' ? e.userMessage : ''}`.trim(), truncated: false, ms: 0 };
  }
  const cut = (s) => (s.length > MAX_OUTPUT ? s.slice(0, MAX_OUTPUT).toWellFormed() : s);
  return { exit_code: code, stdout: cut(stdout), stderr: cut(stderr), truncated: stdout.length > MAX_OUTPUT || stderr.length > MAX_OUTPUT, ms: session.ms };
}

// ---------- the browser ----------

const EMPTY_PAGE = Object.freeze({ url: 'about:blank', title: '', text: '', elements: [], code_required: false });
const originOf = (url) => (/^https?:/i.test(url) && URL.canParse(url) ? new URL(url).origin : '');

/** What the WebAdapter read, as a list of things that can be pressed or filled. `forms` and `buttons` are extras of the simulated web; the real one gives only links. */
function toPage(got) {
  const elements = [];
  const add = (e) => elements.push({ element_id: `el_${elements.length + 1}`, is_submit: false, ...e });
  for (const l of got.links ?? []) add({ role: 'link', text: l.text ?? '', href: l.href });
  for (const b of got.buttons ?? []) add({ role: 'button', text: b.text ?? '', near_text: b.near_text, form_action: b.form_action, is_submit: b.is_submit === true });
  for (const f of got.forms ?? []) {
    for (const field of f.fields ?? []) {
      const o = typeof field === 'string' ? { name: field } : field;
      add({ role: 'textbox', text: o.label ?? '', name: o.name ?? '', input_type: o.type ?? 'text', autocomplete: o.autocomplete ?? '', form: f.name ?? '', form_action: f.action });
    }
    if (f.submit) add({ role: 'button', text: f.submit, is_submit: true, form: f.name ?? '', form_action: f.action });
  }
  return { url: got.url, title: got.title ?? '', text: got.text ?? '', elements, code_required: got.code_required === true };
}

const fold = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

/** By coordinates each element is one line of the picture. */
function findElement(page, target = {}) {
  const { elements } = page;
  if (typeof target.x === 'number' && typeof target.y === 'number') return elements[Math.floor((target.y - LINE) / LINE)] ?? null;
  if (target.selector) {
    const s = target.selector.trim();
    const attribute = /^(\w*)\[(name|type|autocomplete)=["']?([^"'\]]+)["']?\]$/.exec(s);
    if (attribute) return elements.find((e) => ({ name: e.name, type: e.input_type, autocomplete: e.autocomplete })[attribute[2]] === attribute[3]) ?? null;
    return elements.find((e) => e.element_id === s.replace(/^#/, '')) ?? null;
  }
  const wanted = fold(target.text ?? target.label);
  if (!wanted) return null;
  const pool = target.text === undefined ? elements.filter((e) => e.role === 'textbox') : elements;
  const exact = pool.filter((e) => fold(e.text) === wanted || fold(e.name) === wanted);
  const near = exact.length ? exact : pool.filter((e) => fold(e.text).includes(wanted));
  return near.length === 1 || exact.length ? near[0] : null;
}

/** @returns {Inspected} */
function inspected(page, element) {
  const where = { page_url: page.url, origin: originOf(page.url) };
  if (!element) return { found: false, element_id: '', text: '', role: '', is_submit: false, ...where };
  const { form: _form, ...shown } = element;
  return /** @type {Inspected} */ ({ found: true, ...JSON.parse(JSON.stringify(shown)), ...where });
}

const SAME = ['element_id', 'text', 'role', 'href', 'form_action', 'is_submit', 'page_url', 'origin'];

/** `shell`: a real place for the commands. It gets the files of the home folder with each command and gives back what changed; the disk stays here.
 * @param {{store:import('../store/store.mjs').Store, web:{fetch:Function}, shell?:(body:object, signal?:AbortSignal)=>Promise<object>}} deps @returns {ComputerAdapter} */
export function createSimCloud({ store, web, shell }) {
  const mark = shell ? '' : '(симулация) ';
  async function realShell(state, { command, args, cwd }, signal) {
    const fs = disk(state);
    const files = Object.entries(state.nodes).filter(([path]) => isUnder(path, HOME) && path !== TRASH && !isUnder(path, TRASH)).map(([path, node]) => (node.dir ? { path, dir: true } : { path, b64: node.b64 }));
    const quoted = (args ?? []).map((a) => `'${String(a).replaceAll("'", `'\\''`)}'`);
    const got = await shell({ command: [command, ...quoted].join(' '), cwd: locate(cwd ?? HOME), files }, signal);
    for (const path of got.removed ?? []) fs.remove(locate(path));
    for (const f of got.files ?? []) {
      const path = locate(f.path);
      if (!isUnder(path, HOME)) continue;
      if (f.dir) fs.mkdir(path);
      else fs.put(path, fromBase64(f.b64), false);
    }
    return { exit_code: got.exit_code, stdout: got.stdout, stderr: got.stderr, truncated: got.truncated, made: (got.files ?? []).filter((f) => !f.dir).map((f) => locate(f.path)), ms: 0 };
  }
  /** One change of one computer at a time. */
  const queues = new Map();

  const fresh = () => ({ nodes: { '/home': { dir: true, modified: nowIso() }, [HOME]: { dir: true, modified: nowIso() }, '/tmp': { dir: true, modified: nowIso() } }, processes: [], page: { ...EMPTY_PAGE }, values: {}, dots: {}, focus: null, signed_in: [] });

  /** Reads the state, lets `work` change it, and stores it only when `work` ends well. The disk lives in one blob with the id of the computer. */
  function withState(computer, work) {
    const rows = store.forUser(computer.user_id);
    const next = (queues.get(computer.id) ?? Promise.resolve()).then(async () => {
      const bytes = await rows.getBlob(computer.id);
      const before = bytes ? new TextDecoder().decode(bytes) : '';
      const state = before ? JSON.parse(before) : fresh();
      const result = await work(state);
      const after = JSON.stringify(state);
      if (after !== before) await rows.putBlob(computer.id, encoder.encode(after), 'application/json');
      return result;
    });
    const settled = next.catch(() => {});
    queues.set(computer.id, settled);
    settled.then(() => { if (queues.get(computer.id) === settled) queues.delete(computer.id); });
    return next;
  }

  function draw(state) {
    const lines = state.page.elements.map((e) => {
      if (e.role !== 'textbox') return `${e.role === 'button' ? '[' : ''}${e.text}${e.role === 'button' ? ']' : ''}`;
      const value = state.dots[e.element_id] ? '•'.repeat(Math.min(state.dots[e.element_id], 12)) : state.values[e.element_id] ?? '';
      return `${e.text || e.name}: ${isCredentialField(e) ? '' : value}`;
    });
    // the first line belongs to the address, so element n is at (n + 1) * LINE
    return drawPng([`${mark}${state.page.title} ${state.page.url}`, ...lines, '', ...state.page.text.split('\n')].map((l) => l.slice(0, 64)));
  }

  async function go(state, computer, url) {
    if (computer.settings?.network === false) throw new KapkaError('forbidden', 'the network of the cloud computer is off', { userMessage: 'Мрежата на облачния компютър е изключена.' });
    if (!originOf(url)) throw new KapkaError('bad_request', 'only http and https', { userMessage: 'Отварят се само адреси с http и https.' });
    Object.assign(state, { page: toPage(await web.fetch(url, {})), values: {}, dots: {}, focus: null });
  }

  /** The owner's name and password: used for this one step and forgotten. Only that the site is open is kept. */
  function signIn(state, { origin, credentials }) {
    if (originOf(state.page.url) !== origin) throw new KapkaError('conflict', 'the page is on another site', { userMessage: 'Страницата вече не е на този сайт. Нищо не е попълнено.' });
    const has = (test) => state.page.elements.some((e) => e.role === 'textbox' && test(e));
    const enter = () => {
      state.signed_in = [...new Set([...state.signed_in, origin])];
      state.page = { ...state.page, elements: state.page.elements.filter((e) => e.role !== 'textbox' && !e.is_submit), code_required: false, waits_code: false };
      return { result: 'done' };
    };
    if (state.page.waits_code) return credentials.code ? enter() : { result: 'needs_code' };
    if (!credentials.password || !has((e) => e.input_type === 'password')) return { result: 'failed' };
    if (!state.page.code_required || credentials.code) return enter();
    state.page.waits_code = true;
    return { result: 'needs_code' };
  }

  const OPS = {
    async open(state, computer, { url }) {
      await go(state, computer, url);
      return { url: state.page.url, title: state.page.title, png: await draw(state) };
    },
    async read(state, _computer, { selector, max_chars: max = 20000 }) {
      const { url, title, elements } = state.page;
      const only = selector ? findElement(state.page, { selector }) : null;
      const names = [...new Set(elements.filter((e) => e.role === 'textbox').map((e) => e.form))];
      return {
        url, title, text: (selector ? only?.text ?? '' : state.page.text).slice(0, max).toWellFormed(),
        links: elements.filter((e) => e.role === 'link').map((e) => ({ text: e.text, href: e.href ?? '' })),
        forms: names.map((name) => ({ name, fields: elements.filter((e) => e.role === 'textbox' && e.form === name).map((e) => e.text || e.name) })),
      };
    },
    inspect: async (state, _computer, { target }) => inspected(state.page, findElement(state.page, target)),
    async click(state, computer, { target, expect }) {
      const element = findElement(state.page, target);
      const now = inspected(state.page, element);
      if (!element || (expect && SAME.some((k) => (now[k] ?? '') !== (expect[k] ?? '')))) throw new KapkaError('conflict', 'the element changed', { userMessage: 'Страницата се промени междувременно. Нищо не е натиснато.' });
      state.focus = element.role === 'textbox' ? element.element_id : null;
      if (element.href) await go(state, computer, new URL(element.href, state.page.url).href);
      else if (element.role === 'button') state.page.text = `(симулация) Натиснат е бутонът „${element.text}“. Нищо не е изпратено наистина.\n${state.page.text}`.slice(0, 100000);
      return { url: state.page.url, title: state.page.title, png: await draw(state) };
    },
    async type(state, computer, input) {
      if (input.credentials) return signIn(state, input);
      const element = findElement(state.page, input.target);
      const now = inspected(state.page, element);
      if (!element || element.role !== 'textbox' || (input.expect && SAME.some((k) => (now[k] ?? '') !== (input.expect[k] ?? '')))) throw new KapkaError('conflict', 'the field changed', { userMessage: 'Полето се промени междувременно. Нищо не е написано.' });
      if (isCredentialField(element)) throw new KapkaError('needs_signin', 'a credential field', { userMessage: 'Това поле е за парола или код. Попълва го само собственикът.', details: { origin: now.origin } });
      state.values[element.element_id] = String(input.text ?? '');
      if (input.submit) state.page.text = `(симулация) Формата е попълнена. Нищо не е изпратено наистина.\n${state.page.text}`.slice(0, 100000);
      return { png: await draw(state) };
    },
    screenshot: async (state) => ({ width: WIDTH, height: HEIGHT, png: await draw(state) }),
    async clear(state, _computer, { origin }) {
      state.signed_in = origin ? state.signed_in.filter((o) => o !== origin) : [];
      Object.assign(state, { values: {}, dots: {}, focus: null });
      if (!origin || originOf(state.page.url) === origin) state.page = { ...EMPTY_PAGE };
      return {};
    },
    async state(state, _computer, { blank }) {
      if (blank) Object.assign(state, { dots: {}, focus: null });
      const { url, title, elements } = state.page;
      const fields = elements.filter((e) => e.role === 'textbox');
      return { url, title, origin: originOf(url), login_detected: fields.some((e) => e.input_type === 'password'), needs_code: state.page.waits_code === true };
    },
  };

  const settle = (state) => {
    const now = nowIso();
    return state.processes.map((p) => ({
      process_id: p.id, command: p.command, running: !p.stopped && p.ends_at > now, exit_code: p.stopped ? 137 : p.ends_at > now ? null : p.exit_code,
      output: !p.stopped && p.ends_at <= now ? p.output : '',
    }));
  };

  return Object.freeze({
    provider: /** @type {'sim'} */ ('sim'),
    status: () => (shell ? { status: /** @type {'работи'} */ ('работи'), name: 'Облачен компютър', kind: 'cloud', detail: 'Командите вървят в заключената среда на Onyx 7.3, без интернет. Браузърът чете истински страници, но не изпраща форми.' } : {
      status: /** @type {'симулация'} */ ('симулация'), name: 'Облачен компютър', kind: 'cloud', env: ['VERCEL_TOKEN', 'VERCEL_TEAM_ID', 'VERCEL_PROJECT_ID'],
      detail: 'Малък симулиран компютър: няколко команди и опростен браузър. Не пуска истински програми.',
    }),
    async start(computer) {
      await withState(computer, async (state) => state);
      return { status: 'ready', provider_ref: computer.id };
    },
    async stop(computer) {
      await withState(computer, async (state) => {
        Object.assign(state, { page: { ...EMPTY_PAGE }, values: {}, dots: {}, focus: null });
        // a real machine that is switched off does not finish its work either
        const now = nowIso();
        for (const p of state.processes) if (p.ends_at > now) p.stopped = true;
      });
      return { status: 'off', snapshot_ref: computer.id, snapshot_at: nowIso() };
    },
    async destroy(computer) {
      await (queues.get(computer.id) ?? Promise.resolve());
      await store.forUser(computer.user_id).deleteBlob(computer.id);
    },
    extend: async () => {},
    viewer: async () => ({ url: null }),

    async run(computer, { command, args, cwd, background }, signal) {
      if (signal?.aborted) throw new KapkaError('timeout', 'stopped before the start', { userMessage: 'Командата е спряна, преди да започне.' });
      const no = refusedCommand(command, args, cwd ?? HOME);
      if (no) throw refuse('command on the deny list', no);
      return withState(computer, async (state) => {
        const { ms, ...result } = shell ? await realShell(state, { command, args, cwd }, signal) : runShell(state, { command, args, cwd });
        if (!background) return result;
        const id = `p${state.processes.length + 1}`;
        state.processes.push({ id, command: [command, ...(args ?? [])].join(' '), ends_at: addMs(nowIso(), Math.max(ms, BACKGROUND_MS)), exit_code: result.exit_code, output: result.stdout + result.stderr, stopped: false });
        return { exit_code: null, stdout: '', stderr: '', truncated: false, process_id: id };
      });
    },

    process: (computer, op, id) => withState(computer, async (state) => {
      const all = settle(state);
      if (op === 'list') return all.map(({ output: _output, ...p }) => p);
      const one = all.find((p) => p.process_id === id);
      if (!one) throw new KapkaError('not_found', 'no such process', { userMessage: 'Няма такъв процес.' });
      if (op === 'stop' && one.running) state.processes.find((p) => p.id === id).stopped = true;
      return [op === 'stop' && one.running ? { ...one, running: false, exit_code: 137 } : one];
    }),

    listFiles: (computer, path) => withState(computer, async (state) => disk(state).list(locate(path))),
    readFile: (computer, path, { max_bytes: max = 1000000 } = {}) => withState(computer, async (state) => {
      const node = disk(state).need(locate(path));
      if (node.dir) throw missing(path);
      const all = fromBase64(node.b64);
      const truncated = all.length > max;
      let bytes = all;
      if (truncated) {
        let end = max;
        while (end > 0 && (all[end] & 0xc0) === 0x80) end--; // not in the middle of a letter
        bytes = all.slice(0, end);
      }
      if (!bytes.includes(0)) {
        try {
          return { text: decoder.decode(bytes), mime: 'text/plain', truncated };
        } catch {
          // not text
        }
      }
      return { bytes, mime: 'application/octet-stream', truncated };
    }),
    writeFile: (computer, path, content, { append = false } = {}) => withState(computer, async (state) => {
      disk(state).put(locate(path), typeof content === 'string' ? encoder.encode(content) : content, append);
    }),
    moveFile: (computer, from, to) => withState(computer, async (state) => disk(state).move(locate(from), locate(to))),
    deleteFile: (computer, path) => withState(computer, async (state) => {
      const fs = disk(state);
      const full = locate(path);
      if (full === '/' || isUnder(HOME, full) || full === HOME) throw refuse('a top folder', 'Тази папка не се изтрива.');
      fs.need(full);
      if (full === TRASH || isUnder(full, TRASH)) return fs.remove(full);
      const stamp = nowIso().replace(/[:.]/g, '-');
      let to = `${TRASH}/${stamp}/${nameOf(full)}`;
      for (let n = 2; fs.get(to); n++) to = `${TRASH}/${stamp}-${n}/${nameOf(full)}`;
      return fs.move(full, to);
    }),

    screenshot: (computer) => withState(computer, async (state) => ({ png: await draw(state), width: WIDTH, height: HEIGHT })),

    /** Of a typed text only its length is kept, whoever types. */
    input: (computer, action) => withState(computer, async (state) => {
      checkInputAction(action);
      if (action.type === 'click' || action.type === 'double_click') {
        const element = findElement(state.page, { x: action.x, y: action.y });
        state.focus = element?.role === 'textbox' ? element.element_id : null;
        if (element?.href) await go(state, computer, new URL(element.href, state.page.url).href);
      }
      if (action.type === 'type' && state.focus) state.dots[state.focus] = (state.dots[state.focus] ?? 0) + [...action.text].length;
      if (action.type === 'key' && action.key === 'Backspace' && state.dots[state.focus]) state.dots[state.focus]--;
    }),

    browser(computer, op, input = {}) {
      if (!Object.hasOwn(OPS, op)) return Promise.reject(new KapkaError('bad_request', 'unknown browser operation'));
      return withState(computer, (state) => OPS[op](state, computer, input));
    },
  });
}
