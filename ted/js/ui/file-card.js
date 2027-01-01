// A document in the conversation. It always stands there as a file and never as its text: a white sheet that says what it is, its name, its exact kind, and the buttons.
// What is inside is seen only in the window that „Преглед“ opens.
import { h, sheet, spinner, toast } from './components.js';
import { saveFile, sizeText } from './files.js';
import { icon } from './icons.js';
import { renderMarkdown } from './markdown.js';
import { pagesOf } from '../onyx.js';

const W = {
  open: 'Преглед', save: 'Изтегли', share: 'Сподели', more: 'Още', visit: 'Отвори', copy: 'Копирай името', copyLink: 'Копирай адреса', copied: 'Копирано.', ready: 'Готов',
  failed: 'Прегледът не се отвори. Файлът може да се изтегли.', none: 'За този вид файл няма преглед. Изтегли го.', noShare: 'Тук не може да се сподели. Изтеглих файла.',
  plain: 'Файл', link: 'Линк', page: (n, all) => `Страница ${n} от ${all}`, sheetOf: (n) => `Лист ${n}`,
};
const PICTURE = /^image\/(png|jpeg|gif|webp)$/;
// what is written on the sheet, what is written under the name, and the colour of the square
const KINDS = {
  pdf: ['PDF', 'PDF документ', '#e11d2e'], docx: ['Word', 'Word документ', '#2563eb'], doc: ['Word', 'Word документ', '#2563eb'],
  xlsx: ['Excel', 'Excel таблица', '#15803d'], xls: ['Excel', 'Excel таблица', '#15803d'], csv: ['CSV', 'CSV таблица', '#0f766e'],
  odt: ['Word', 'Документ OpenDocument', '#2563eb'], rtf: ['Word', 'Документ RTF', '#2563eb'], ods: ['Excel', 'Таблица OpenDocument', '#15803d'], odp: ['PowerPoint', 'Презентация OpenDocument', '#d9480f'],
  eml: ['Имейл', 'Имейл', '#0369a1'], xml: ['XML', 'XML файл', '#475569'], heic: ['Снимка', 'Снимка HEIC', '#be185d'],
  pptx: ['PowerPoint', 'PowerPoint презентация', '#d9480f'], ppt: ['PowerPoint', 'PowerPoint презентация', '#d9480f'],
  txt: ['Текст', 'Текстов файл', '#475569'], md: ['Текст', 'Текстов файл', '#475569'], html: ['HTML', 'Уеб страница', '#7c3aed'], json: ['JSON', 'JSON файл', '#475569'], zip: ['ZIP', 'Архив', '#a16207'],
  png: ['Снимка', 'Снимка PNG', '#be185d'], jpg: ['Снимка', 'Снимка JPG', '#be185d'], jpeg: ['Снимка', 'Снимка JPG', '#be185d'], webp: ['Снимка', 'Снимка WEBP', '#be185d'], gif: ['Снимка', 'Снимка GIF', '#be185d'],
};
const endOf = (name) => /\.([a-z0-9]{1,8})$/i.exec(name || '')?.[1].toLowerCase() || '';
const MAX_SHOWN = 25_000_000;
/** @returns {[string, string, string]} */
export const kindOf = (name) => (Object.hasOwn(KINDS, endOf(name)) ? KINDS[endOf(name)] : [endOf(name).toUpperCase() || W.plain, W.plain, '#475569']);

/** CSV with quotes; the separator is the one that the first line has most of. */
export function cells(text, given) {
  const first = text.split('\n', 1)[0];
  const mark = given ?? ['\t', ';', ',', '|'].map((m) => [first.split(m).length, m]).sort((a, b) => b[0] - a[0])[0][1];
  const rows = [[]];
  let word = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') word += c;
      else if (text[i + 1] === '"') { word += '"'; i += 1; } else quoted = false;
    } else if (c === '"' && !word) quoted = true;
    else if (c === mark) { rows.at(-1).push(word); word = ''; } else if (c === '\n') { rows.at(-1).push(word); word = ''; rows.push([]); } else if (c !== '\r') word += c;
  }
  rows.at(-1).push(word);
  return rows.filter((r) => r.some((x) => x.trim()));
}
const table = (rows) => h('div', { class: 'ftab', tabindex: '0' }, h('table', null, rows.map((r, n) => h('tr', null, r.map((x) => h(n ? 'td' : 'th', null, x.trim()))))));

const pagePicture = (b64, label) => h('img', { class: 'big', src: `data:image/jpeg;base64,${b64}`, alt: label });
async function picture(api, file) {
  const url = URL.createObjectURL(await api.files.blob(file.id));
  const img = h('img', { class: 'big', src: url, alt: file.name });
  img.addEventListener('load', () => setTimeout(() => URL.revokeObjectURL(url), 1000), { once: true });
  return img;
}

/** All pages, a few at a time as the owner goes down. */
async function allPages(api, file, body) {
  const bytes = new Uint8Array(await (await api.files.blob(file.id)).arrayBuffer());
  const list = h('div', { class: 'fpages' });
  body.replaceChildren(list);
  for (let at = 0, all = 1; at < all;) {
    const wait = spinner();
    list.append(wait);
    if (at) {
      const near = await new Promise((ok) => {
        const eye = new IntersectionObserver((seen) => { if (seen.some((x) => x.isIntersecting)) { eye.disconnect(); ok(true); } }, { rootMargin: '900px' });
        eye.observe(wait);
      });
      if (!near || !list.isConnected) return;
    }
    const got = await pagesOf(bytes, at, 4);
    wait.remove();
    all = got.pages;
    list.append(...got.pictures.map((p, n) => pagePicture(p, W.page(at + n + 1, all))));
    if (!got.pictures.length) return;
    at += got.pictures.length;
  }
}

/** What is inside, for the window of the preview. */
async function look(api, file, body) {
  const end = endOf(file.name);
  if (PICTURE.test(file.mime)) return body.replaceChildren(await picture(api, file));
  if (end === 'pdf' && !(file.size > MAX_SHOWN)) return allPages(api, file, body);
  const raw = /^(text\/|application\/json)/.test(file.mime) || ['csv', 'txt', 'md', 'html', 'json'].includes(end);
  const text = raw ? await (await api.files.blob(file.id)).text() : (await api.files.text(file.id))?.text ?? '';
  if (!text.trim()) return body.replaceChildren(h('p', { class: 'txt' }, W.none));
  const paper = (...inside) => h('div', { class: 'fpaper' }, ...inside);
  if (end === 'xlsx' || end === 'csv') {
    // a workbook comes as „# Name of the sheet“ and its rows under it
    const sheets = end === 'csv' ? [{ rows: cells(text) }] : text.split(/^(?=# )/m).filter((x) => x.trim()).map((part) => {
      const [, title, rows] = /^(?:# (.*)\n?)?([^]*)$/.exec(part);
      return { title, rows: cells(rows, '\t') };
    });
    return body.replaceChildren(h('div', { class: 'fpages' }, sheets.map(({ title, rows }, n) => paper(sheets.length > 1 ? h('p', { class: 'fname' }, title || W.sheetOf(n + 1)) : null, table(rows.slice(0, 2000))))));
  }
  if (end === 'html') return body.replaceChildren(h('iframe', { title: file.name, sandbox: '', srcdoc: text, style: { width: '100%', height: '60vh', border: '0', borderRadius: '12px', background: '#fff' } }));
  return body.replaceChildren(paper(['docx', 'pdf', 'pptx', 'md'].includes(end) ? renderMarkdown(text, {}) : h('pre', { class: 'fpre' }, text)));
}

const copyText = (text) => navigator.clipboard.writeText(text).then(() => toast({ text: W.copied }));
const small = (name, label, onClick) => h('button', { type: 'button', class: 'fsq', 'aria-label': label, title: label, onClick: (e) => { e.stopPropagation(); return onClick(); } }, icon(name));

/** The one look of every document: the same for a file that was made, a file that was sent and a link. */
function card({ name, kind, size, attrs, onShare, more, view, main }) {
  const [short, long, color] = kind;
  const menu = () => {
    const el = sheet({ title: name, content: h('div', null, more.map(([i, label, run]) => h('button', { class: 'row', type: 'button', onClick: () => { el.close(); return run(); } }, icon(i), h('span', null, h('b', null, label))))) });
  };
  return h('article', { class: 'fcard', ...attrs },
    h('button', { type: 'button', class: 'fsheet', 'aria-label': `${view.label} ${name}`, onClick: view.run }, h('b', null, short), h('i'), h('i'), h('i'), h('i'), h('span', { style: { background: color } }, short.slice(0, 1))),
    h('div', { class: 'fabout' },
      h('div', { class: 'fhead' },
        h('div', null, h('b', { title: name }, name, h('span', { class: 'fok', role: 'img', 'aria-label': W.ready }, icon('ok'))), h('small', null, [long, size].filter(Boolean).join(' · '))),
        small('share', W.share, onShare), small('more', W.more, menu)),
      h('div', { class: 'fbtns' },
        h('button', { type: 'button', class: 'fb', onClick: view.run }, icon(view.icon), h('span', null, view.label)),
        h('button', { type: 'button', class: 'fb main', onClick: main.run }, icon(main.icon), h('span', null, main.label)))));
}

/** @param {{file:object, api:object}} o @returns {HTMLElement} */
export function fileCard({ file, api }) {
  const name = file.name || W.plain;
  const save = async () => saveFile(await api.files.blob(file.id), name);
  const open = () => {
    const body = h('div', { class: 'fview' }, spinner());
    sheet({ title: name, wide: true, content: body, actions: [{ label: W.save, kind: 'primary', keep: true, onClick: save }] });
    look(api, file, body).catch(() => body.replaceChildren(h('p', { class: 'txt' }, W.failed)));
  };
  const share = async () => {
    const blob = await api.files.blob(file.id);
    const files = [new File([blob], name, { type: file.mime || blob.type })];
    if (navigator.canShare?.({ files })) return navigator.share({ files, title: name }).catch(() => {}); // the owner may close the window of the phone
    await saveFile(blob, name);
    return toast({ text: W.noShare });
  };
  const made = card({
    name, kind: kindOf(name), size: file.size ? sizeText(file.size) : '', attrs: { dataset: { file: file.id } }, onShare: share,
    view: { label: W.open, icon: 'eye', run: open }, main: { label: W.save, icon: 'down', run: save },
    more: [['eye', W.open, open], ['down', W.save, save], ['share', W.share, share], ['copy', W.copy, () => copyText(name)]],
  });
  if (!PICTURE.test(file.mime)) return made;
  // a picture is seen at once in the conversation; the card under it keeps it
  const seen = h('button', { type: 'button', class: 'fseen', 'aria-label': `${W.open} ${name}`, onClick: open }, spinner());
  picture(api, file).then((img) => seen.replaceChildren(img), () => seen.remove());
  return h('div', { class: 'fpic' }, seen, made);
}

/** A link that stands alone in an answer looks like every other document. @param {{url:string, title?:string}} o */
export function linkCard({ url, title }) {
  const host = new URL(url).hostname.replace(/^www\./, '');
  const visit = () => { window.open(url, '_blank', 'noopener,noreferrer'); };
  const copy = () => copyText(url);
  const share = () => (navigator.share ? navigator.share({ url, title: title || host }).catch(() => {}) : copy());
  return card({
    name: title && title !== url ? title : host, kind: [W.link, `${W.link} · ${host}`, '#0284c7'], attrs: { title: url }, onShare: share,
    view: { label: W.copyLink.split(' ')[0], icon: 'copy', run: copy }, main: { label: W.visit, icon: 'out', run: visit },
    more: [['out', W.visit, visit], ['copy', W.copyLink, copy], ['share', W.share, share]],
  });
}
