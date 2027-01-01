// What Kapka wrote on a computer since the last command the owner said yes to. A command may run or read such a file, so the question about the command names them.
import { nowIso } from '../time.mjs';
import { cleanPath } from '../rules/classify.mjs';
import { setCurrent } from './base.mjs';

/** @typedef {import('../types.mjs').Computer} Computer */
/** @typedef {{path:string, at:string, n:number}} Change */

const CLOUD_HOME = '/home/kapka';
/** More than this are only counted. A command can hardly be judged with so many, and the question says so. */
const MAX_KEPT = 100;
const MAX_NAMED = 20;

/** Whether this call writes such a file on the cloud computer. @param {string} tool @param {{app?:string|null, targets:string[]}} resolved */
export const writesStarter = (tool, resolved) => (tool === 'cloud_file_write' || tool === 'file_to_computer') && resolved.app === 'cloud_computer' && resolved.targets.some(startsByItself);

/** The same form for every way to write a path, so that one file is not listed twice. */
function clean(computer, path) {
  const text = String(path).trim();
  if (computer.kind !== 'cloud') return cleanPath(text).path || text;
  return cleanPath(/^~(?=\/|$)/.test(text) ? `${CLOUD_HOME}${text.slice(1)}` : text.startsWith('/') ? text : `${CLOUD_HOME}/${text}`).path;
}

const PROGRAM_FOLDER = /^(?:s?bin|libexec|site-packages|dist-packages|node_modules)$/i;

/**
 * Files of the cloud computer that a program reads or runs without being told to: names that begin with a dot, folders with programs, and everything outside the home and /tmp.
 * @param {string} path
 */
export function startsByItself(path) {
  const full = clean(/** @type {any} */ ({ kind: 'cloud' }), path);
  if (!full.startsWith(`${CLOUD_HOME}/`) && !full.startsWith('/tmp/')) return true;
  return full.split('/').some((part) => part.startsWith('.') || PROGRAM_FOLDER.test(part));
}

/** Written down before the change itself: a write that broke in the middle has changed the file too. @param {import('../store/store.mjs').UserStore} store @param {Computer} computer @param {string} path */
export async function noteChange(store, computer, path) {
  const name = clean(computer, path);
  await setCurrent(store, computer.id, (current) => {
    const old = current.changed ?? { files: [], more: 0, n: 0 };
    const n = old.n + 1;
    const files = [...old.files.filter((f) => f.path !== name), { path: name, at: nowIso(), n }];
    return { changed: { files: files.slice(-MAX_KEPT), more: old.more + Math.max(0, files.length - MAX_KEPT), n } };
  });
}

/** What the question about a command must say. `n` goes into what the approval is tied to: a file written after the question makes the "yes" void. @param {Computer} computer */
export function changesFor(computer) {
  const { files = [], more = 0, n = 0 } = /** @type {any} */ (computer.current)?.changed ?? {};
  if (!files.length && !more) return { n: 0, targets: [], note: '' };
  // the ones written last come first
  const names = files.map((f) => f.path).reverse();
  const hidden = more + Math.max(0, names.length - MAX_NAMED);
  const count = names.length + more;
  const list = names.slice(0, MAX_NAMED).join(' ; ') + (hidden ? ` ; и още ${hidden}` : '');
  return {
    n,
    targets: [`Файлове, записани от Тед след последната одобрена команда. Тази команда може да ги ползва: ${list}`],
    note: ` Може да ползва ${count === 1 ? 'файл, записан' : `${count} файла, записани`} от Тед: ${list.length > 300 ? `${list.slice(0, 300).toWellFormed()}… (всички са в приложението)` : list}`,
  };
}

/** After the owner saw them and said yes. What was written later stays on the list. @param {import('../store/store.mjs').UserStore} store @param {string} id @param {number} n */
export async function forgetChanges(store, id, n) {
  if (!n) return;
  await setCurrent(store, id, ({ changed }) => {
    if (!changed) return {};
    const files = changed.files.filter((f) => f.n > n);
    return { changed: { files, more: 0, n: changed.n } }; // the number never starts again: an old "yes" must not fit a new list
  });
}
