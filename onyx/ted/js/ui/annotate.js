// Showing Kapka a place: a rectangle on a picture (also of the browser it works in), lines of a text, Word or Excel file, or a page of a PDF, with a few words about it.
// The file itself goes along as it is kept, with its mark for outside content. The owner's message says only where to look: nothing is copied from the file into it.
import { T } from '../texts/work.js';
import { button, field, h, select, sheet, spinner } from './components.js';
import { saveFile } from './files.js';

const W = T.work.annotate;
const PICTURE = /^image\/(png|jpeg|gif|webp)$/;
const WORDS = /^(text\/|application\/(json|xml|javascript)$)/;
const DOCUMENT = /^application\/vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet)$/;
const PDF = 'application/pdf';
const MOST_LINES = 2000;
const MOST_BYTES = 1024 * 1024;

export const canAnnotate = (file) => PICTURE.test(file?.mime || '') || DOCUMENT.test(file?.mime || '') || file?.mime === PDF || (WORDS.test(file?.mime || '') && Number(file.size) <= MOST_BYTES);

/** @returns {{el:HTMLElement, where:()=>string}} */
function pictureMark(blob) {
  const url = URL.createObjectURL(blob);
  const img = h('img', { src: url, alt: W.picture, draggable: 'false', style: { display: 'block', width: '100%' } });
  const frame = h('div', { hidden: true, style: { position: 'absolute', border: '3px solid #d3263a', boxShadow: '0 0 0 2px #fff', borderRadius: '4px', pointerEvents: 'none' } });
  const area = h('div', { style: { position: 'relative', cursor: 'crosshair', touchAction: 'none', userSelect: 'none' } }, img, frame);
  let box = null; // parts of the picture, from 0 to 1
  let from = null;
  const at = (e) => {
    const r = img.getBoundingClientRect();
    const part = (v, start, size) => Math.min(1, Math.max(0, (v - start) / (size || 1)));
    return { x: part(e.clientX, r.left, r.width), y: part(e.clientY, r.top, r.height) };
  };
  const draw = (to) => {
    box = { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), x2: Math.max(from.x, to.x), y2: Math.max(from.y, to.y) };
    const pc = (v) => `${v * 100}%`;
    Object.assign(frame.style, { left: pc(box.x), top: pc(box.y), width: pc(box.x2 - box.x), height: pc(box.y2 - box.y) });
    frame.hidden = false;
  };
  area.addEventListener('pointerdown', (e) => { e.preventDefault(); area.setPointerCapture?.(e.pointerId); from = at(e); });
  area.addEventListener('pointermove', (e) => { if (from) draw(at(e)); });
  area.addEventListener('pointerup', (e) => {
    if (!from) return;
    draw(at(e));
    from = null;
    if (box.x2 - box.x < 0.005 && box.y2 - box.y < 0.005) { box = null; frame.hidden = true; } // a press without a drag takes the mark away
  });
  area.addEventListener('pointercancel', () => { from = null; });
  return {
    el: area,
    free: () => URL.revokeObjectURL(url),
    where() {
      if (!box) return W.wholePicture;
      const [w, high] = [img.naturalWidth || 0, img.naturalHeight || 0];
      const pc = (v) => Math.round(v * 100);
      const exact = w && high ? W.pixels(Math.round(box.x * w), Math.round(box.y * high), Math.round(box.x2 * w), Math.round(box.y2 * high), w, high) : '';
      return W.place(pc(box.x), pc(box.y), pc(box.x2), pc(box.y2), exact);
    },
  };
}

/** The first press marks a line, the second one ends the passage. */
function textMark(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let first = null;
  let last = null;
  const rows = lines.slice(0, MOST_LINES).map((line, n) => h('button', { type: 'button', 'aria-pressed': 'false', style: { display: 'block', width: '100%', textAlign: 'start', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontFamily: 'ui-monospace, Consolas, monospace', fontSize: '13px', padding: '1px 6px' },
    onClick: () => {
      if (first === null || first !== last) first = last = n + 1;
      else [first, last] = [Math.min(first, n + 1), Math.max(first, n + 1)];
      rows.forEach((row, k) => { const on = k + 1 >= first && k + 1 <= last; row.setAttribute('aria-pressed', String(on)); row.style.background = on ? 'rgba(200,255,0,.28)' : ''; });
    } }, `${n + 1}  ${line}`));
  return {
    el: h('div', { role: 'group', 'aria-label': W.lines, style: { maxHeight: '46vh', overflow: 'auto' } }, rows, lines.length > MOST_LINES ? h('p', { class: 'note' }, W.moreLines(MOST_LINES)) : null),
    free() {},
    where: () => (first === null ? W.wholeFile : first === last ? W.line(first) : W.passage(first, last)),
  };
}

/** Kapka sees the pages themselves; this window may not show a PDF, so the owner names the page. */
function pdfMark(save) {
  const page = field({ label: W.page, type: 'number', min: '1', step: '1', inputmode: 'numeric' });
  const part = select({ label: W.part, value: 'all', options: Object.entries(W.parts).map(([value, label]) => ({ value, label })) });
  return {
    el: h('div', null, h('div', { class: 'btns' }, button({ label: W.openPdf, onClick: save })), page, part),
    free() {},
    check() {
      const good = !page.input.value.trim() ? !page.input.validity?.badInput : /^[1-9]\d{0,4}$/.test(page.input.value.trim());
      page.setError(good ? '' : W.pageBad);
      return good;
    },
    where: () => (page.input.value.trim() ? W.onPage(Number(page.input.value), part.input.value) : W.wholeFile),
  };
}

/** @param {{ctx:any, file:{id:string, name?:string, mime?:string, size?:number}}} o */
export async function annotate({ ctx, file }) {
  const talk = ctx.state.get('agent')?.main_conversation_id;
  const body = h('div', null, spinner());
  const words = field({ label: W.words, multiline: true, rows: 2, maxlength: 4000, required: true });
  let mark = null;
  const el = sheet({ title: W.title, text: W.text, wide: true, locked: true, content: [body, words], onClose: () => mark?.free(), actions: [{ label: W.cancel }, { label: W.send, kind: 'primary', keep: true, onClick: async () => {
    const said = words.input.value.trim();
    words.setError(said ? '' : W.empty);
    if (!said || !mark || mark.check?.() === false) return;
    await ctx.api.chat.send({ conversation_id: talk, text: `${said}\n\n${mark.where()}`, file_ids: [file.id] });
    el.close();
    ctx.toast(W.sent);
  } }] });
  try {
    let how = W.howText;
    if (file.mime === PDF) {
      [mark, how] = [pdfMark(async () => saveFile(await ctx.api.files.blob(file.id), file.name || 'file.pdf')), W.howPdf];
    } else if (DOCUMENT.test(file.mime || '')) {
      [mark, how] = [textMark((await ctx.api.files.text(file.id)).text), W.howDocument];
    } else {
      const blob = await ctx.api.files.blob(file.id);
      const picture = PICTURE.test(blob.type || file.mime || '');
      [mark, how] = picture ? [pictureMark(blob), W.howPicture] : [textMark(await blob.text()), W.howText];
    }
    body.replaceChildren(h('p', { class: 'note' }, how), mark.el);
  } catch (e) {
    body.replaceChildren(h('p', { class: 'txt', role: 'alert' }, e?.user_message || W.failed));
  }
}

export const annotateButton = (o) => button({ label: W.button, icon: 'pen', onClick: () => annotate(o()) });
