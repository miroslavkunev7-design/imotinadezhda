// A finished file in the conversation: what is in it, at once, and one press to keep it on the owner's disk.
import { button, h, sheet, spinner } from './components.js';
import { saveFile, sizeText } from './files.js';
import { icon } from './icons.js';
import { renderMarkdown } from './markdown.js';

const W = { open: 'Отвори', save: 'Изтегли', failed: 'Прегледът не се отвори. Файлът може да се изтегли.', none: 'За този вид файл няма преглед. Изтегли го.', plain: 'Файл', empty: 'Файлът е празен.', more: 'Това е началото. Отвори файла за останалото.' };
const PICTURE = /^image\/(png|jpeg|gif|webp)$/;
const KINDS = { docx: 'Word', xlsx: 'Excel', pptx: 'PowerPoint', pdf: 'PDF', csv: 'Таблица', txt: 'Текст', md: 'Текст', html: 'Страница', json: 'JSON', zip: 'Архив', png: 'Снимка', jpg: 'Снимка', jpeg: 'Снимка', webp: 'Снимка', gif: 'Снимка' };
const endOf = (name) => /\.([a-z0-9]{1,8})$/i.exec(name || '')?.[1].toLowerCase() || '';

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

/** @returns {Promise<HTMLElement>} few: only the beginning */
async function look({ api, file, few }) {
  const end = endOf(file.name);
  const cut = (text) => (few && text.length > 1200 ? `${text.slice(0, 1200).replace(/\s+\S*$/, '')}…` : text);
  if (PICTURE.test(file.mime)) {
    const url = URL.createObjectURL(await api.files.blob(file.id));
    const img = h('img', { class: 'big', src: url, alt: file.name });
    img.addEventListener('load', () => setTimeout(() => URL.revokeObjectURL(url), 1000), { once: true });
    return img;
  }
  const raw = /^(text\/|application\/json)/.test(file.mime) || ['csv', 'txt', 'md', 'html', 'json'].includes(end);
  const text = raw ? await (await api.files.blob(file.id)).text() : (await api.files.text(file.id))?.text ?? '';
  if (!text.trim()) return h('p', { class: 'txt' }, raw ? W.empty : W.none);
  if (end === 'xlsx' || end === 'csv') {
    // a workbook comes as „# Name of the sheet“ and its rows under it
    const sheets = end === 'csv' ? [{ rows: cells(text) }] : text.split(/^(?=# )/m).filter((x) => x.trim()).map((part) => {
      const [, title, body] = /^(?:# (.*)\n?)?([^]*)$/.exec(part);
      return { title, rows: cells(body, '\t') };
    });
    const shown = few ? sheets.slice(0, 1) : sheets;
    return h('div', null, shown.map(({ title, rows }) => {
      const some = rows.slice(0, few ? 8 : 2000);
      return [title && sheets.length > 1 ? h('p', { class: 'sec' }, title) : null, table(some), some.length < rows.length ? h('p', { class: 'txt' }, W.more) : null];
    }));
  }
  if (end === 'html' && !few) return h('iframe', { title: file.name, sandbox: '', srcdoc: text, style: { width: '100%', height: '60vh', border: '0', borderRadius: '12px', background: '#fff' } });
  if (['docx', 'pdf', 'pptx', 'md'].includes(end)) return renderMarkdown(cut(text), {});
  return h('pre', { class: 'fpre' }, cut(text));
}

/** @param {{file:object, api:object}} o @returns {HTMLElement} */
export function fileCard({ file, api }) {
  const name = file.name || W.plain;
  const save = async () => saveFile(await api.files.blob(file.id), name);
  const open = () => {
    const body = h('div', { class: 'fview' }, spinner());
    sheet({ title: name, wide: true, content: body, actions: [{ label: W.save, kind: 'primary', keep: true, onClick: save }] });
    look({ api, file }).then((el) => body.replaceChildren(el), () => body.replaceChildren(h('p', { class: 'txt' }, W.failed)));
  };
  const view = h('div', { class: 'fview few' }, spinner());
  look({ api, file, few: true }).then((el) => {
    view.replaceChildren(el);
    requestAnimationFrame(() => view.classList.toggle('cut', view.scrollHeight > view.clientHeight + 4)); // faded only where something is hidden
  }, () => view.replaceChildren(h('p', { class: 'txt' }, W.failed)));
  return h('article', { class: 'fcard', dataset: { file: file.id } },
    h('div', { class: 'kt' }, h('span', { class: 'ic' }, icon(PICTURE.test(file.mime) ? 'pic' : 'file')), h('span', null, h('b', null, name), h('small', null, [KINDS[endOf(name)], sizeText(file.size)].filter(Boolean).join(' · ')))),
    view,
    h('div', { class: 'btns' }, button({ label: W.save, icon: 'down', kind: 'primary', onClick: save }), button({ label: W.open, onClick: open })));
}
