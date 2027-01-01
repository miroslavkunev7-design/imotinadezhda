// Markdown → a PDF file with the font inside, so Bulgarian text looks the same everywhere and can be searched and copied. No links, scripts, forms or attachments.
import { blocksOf, clean } from './blocks.mjs';
import { FONTS } from './font-data.mjs';
import { join, pack } from './zip.mjs';

const PAGE = { w: 595.28, h: 841.89, side: 62, top: 62, bottom: 66 };
const WIDTH = PAGE.w - 2 * PAGE.side;
const BODY = 10.5;
const LEAD = 1.45;
const HEADINGS = [20, 16, 13.5, 12, 11, 10.5];
const INK = '0.106 0.165 0.192';
const DARK = '0.071 0.224 0.290';
const LINE = '0.722 0.769 0.792';
const SOFT = '0.902 0.933 0.945';
const NONE = '□';

/** @type {Record<string, {data:Uint8Array, size:number, chars:Map<number, number>, widths:number[], ascent:number, descent:number, cap:number, box:number[]}>|null} */
let loaded = null;
function fonts() {
  loaded ??= Object.fromEntries(Object.entries(FONTS).map(([name, f]) => [name, {
    ...f, data: Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0)), chars: new Map(f.chars.split(',').map((pair) => pair.split(' ').map((n) => parseInt(n, 36)))),
  }]));
  return loaded;
}

const n = (value) => String(Math.round(value * 100) / 100);
const latin = (text) => new TextEncoder().encode(text);
const utf16 = (text) => `FEFF${[...Array(text.length).keys()].map((i) => text.charCodeAt(i).toString(16).padStart(4, '0')).join('')}`.toUpperCase();

/** @param {string} markdown @param {{title:string, at:string}} about @returns {Promise<{bytes:Uint8Array, pages:number, missing:string[]}>} `missing`: signs the font does not have, shown as a small square */
export async function pdfOf(markdown, { title, at }) {
  const font = fonts();
  const missing = new Set();
  const pages = [];
  const outline = [];
  let page;
  let y;
  const newPage = () => {
    page = [];
    pages.push(page);
    y = PAGE.h - PAGE.top;
  };
  newPage();
  const room = (height) => { if (y - height < PAGE.bottom) newPage(); };

  const fontOf = (p) => (p.bold ? 'bold' : 'regular');
  const glyphs = (text, name) => Array.from(text.replace(/[\u202F\u2009]/g, ' ').replace(/[\u200B-\u200D\uFE0E\uFE0F\u00AD\u2060]/g, ''), (c) => {
    const found = font[name].chars.get(c.codePointAt(0));
    if (found !== undefined) return found;
    missing.add(c);
    return font[name].chars.get(NONE.codePointAt(0)) ?? 0;
  });
  const widthOf = (text, name, size) => (glyphs(text, name).reduce((sum, g) => sum + font[name].widths[g], 0) * size) / 1000;

  /** Words into lines; a word that is longer than the line is cut. @returns {Array<Array<{text:string, piece:object, w:number}>>} */
  function wrap(pieces, width, size) {
    const lines = [[]];
    let used = 0;
    // a word can change its style in the middle: what has no space between stays together
    const words = [];
    let glued = false;
    for (const piece of pieces) {
      for (const text of piece.text.replace(/\s/g, (c) => (c === '\u00A0' ? c : ' ')).split(/( +)/)) {
        if (!text) continue;
        const part = { text, piece, w: widthOf(text, fontOf(piece), size) };
        const isSpace = text.trim() === '' && !text.includes('\u00A0');
        if (isSpace || !glued) words.push([part]);
        else words.at(-1).push(part);
        glued = !isSpace;
      }
    }
    const put = (part) => {
      lines.at(-1).push(part);
      used += part.w;
    };
    const next = () => {
      lines.push([]);
      used = 0;
    };
    for (const word of words) {
      const w = word.reduce((sum, p) => sum + p.w, 0);
      const isSpace = word[0].text.trim() === '' && !word[0].text.includes('\u00A0');
      if (isSpace) {
        if (used) put(word[0]);
        continue;
      }
      if (used && used + w > width) next();
      if (w <= width) {
        word.forEach(put);
        continue;
      }
      for (const part of word) {
        let rest = '';
        for (const c of part.text) {
          if (used + widthOf(rest + c, fontOf(part.piece), size) > width && (rest || used)) {
            if (rest) put({ ...part, text: rest, w: widthOf(rest, fontOf(part.piece), size) });
            next();
            rest = '';
          }
          rest += c;
        }
        if (rest) put({ ...part, text: rest, w: widthOf(rest, fontOf(part.piece), size) });
      }
    }
    for (const line of lines) while (line.length && line.at(-1).text.trim() === '') line.pop();
    return lines;
  }

  const rect = (x, top, w, h, color) => page.push(`${color} rg ${n(x)} ${n(top - h)} ${n(w)} ${n(h)} re f`);
  const stroke = (x1, y1, x2, y2, color = LINE, width = 0.6) => page.push(`${color} RG ${width} w ${n(x1)} ${n(y1)} m ${n(x2)} ${n(y2)} l S`);

  function write(line, x, base, size, color) {
    for (const { text, piece, w } of line) {
      const name = fontOf(piece);
      if (piece.code) rect(x - 1, base + size * 0.85, w + 2, size * 1.15, SOFT);
      const slant = piece.italic ? 0.21 : 0; // the font inside has no italic: the letters are leaned
      page.push(`BT ${color} rg /${name === 'bold' ? 'F2' : 'F1'} ${n(size)} Tf 1 0 ${slant} 1 ${n(x)} ${n(base)} Tm <${glyphs(text, name).map((g) => g.toString(16).padStart(4, '0')).join('')}> Tj ET`);
      if (piece.strike) stroke(x, base + size * 0.28, x + w, base + size * 0.28, color, 0.6);
      x += w;
    }
  }

  function text(pieces, { x = PAGE.side, width = WIDTH, size = BODY, color = INK, after = 7, before = 0, bar = false, mark = null } = {}) {
    const lead = size * LEAD;
    y -= before;
    wrap(pieces, width, size).forEach((line, i) => {
      room(lead);
      const base = y - size;
      if (bar) rect(x - 10, y + 1, 2.4, lead, '0.498 0.710 0.776');
      if (i === 0 && (mark === '☐' || mark === '☑')) { // drawn: the font has no such sign
        const [bx, side] = [x - 17, size * 0.8];
        page.push(`${color} RG 0.8 w ${n(bx)} ${n(base - 0.5)} ${n(side)} ${n(side)} re S`);
        if (mark === '☑') page.push(`${color} RG 1.2 w ${n(bx + 1.6)} ${n(base + 3)} m ${n(bx + 3.4)} ${n(base + 1.2)} l ${n(bx + side - 1.2)} ${n(base + side - 2)} l S`);
      } else if (mark && i === 0) write([{ text: mark, piece: {}, w: 0 }], x - 6 - widthOf(mark, 'regular', size), base, size, color);
      write(line, x, base, size, color);
      y -= lead;
    });
    y -= after;
  }

  function table({ rows, align }) {
    const size = align.length > 6 ? 8 : 9.5;
    const lead = size * 1.35;
    const pad = 5;
    // every column gets what its longest word and its text ask for
    const wish = align.map((_, c) => Math.min(Math.max(...rows.map((r) => r[c].reduce((sum, p) => sum + widthOf(p.text, 'bold', size), 0))), WIDTH * 0.6) + 2 * pad + 1);
    const all = wish.reduce((a, b) => a + b, 0);
    const least = Math.min(WIDTH / align.length, 46);
    const raw = wish.map((w) => (all > WIDTH ? Math.max(least, (w / all) * WIDTH) : w));
    const total = raw.reduce((a, b) => a + b, 0);
    const widths = raw.map((w) => (total > WIDTH ? (w / total) * WIDTH : w));
    const full = widths.reduce((a, b) => a + b, 0);
    const cellLines = (row, isHead) => row.map((pieces, c) => wrap(isHead ? pieces.map((p) => ({ ...p, bold: true })) : pieces, widths[c] - 2 * pad, size));
    const head = cellLines(rows[0], true);
    const deep = PAGE.h - PAGE.top - PAGE.bottom;
    const draw = (lines, isHead) => {
      const h = Math.max(...lines.map((l) => l.length)) * lead + 2 * pad - 2;
      if (isHead) rect(PAGE.side, y, full, h, SOFT);
      let x = PAGE.side;
      lines.forEach((cell, c) => {
        cell.forEach((line, i) => {
          const w = line.reduce((sum, p) => sum + p.w, 0);
          const free = widths[c] - 2 * pad - w;
          write(line, x + pad + (align[c] === 'right' ? free : align[c] === 'center' ? free / 2 : 0), y - pad - size * 0.86 - i * lead, size, INK);
        });
        x += widths[c];
      });
      stroke(PAGE.side, y, PAGE.side + full, y);
      stroke(PAGE.side, y - h, PAGE.side + full, y - h);
      let at = PAGE.side;
      for (const w of [0, ...widths]) {
        at += w;
        stroke(at, y, at, y - h);
      }
      y -= h;
    };
    const height = (lines) => Math.max(...lines.map((l) => l.length)) * lead + 2 * pad - 2;
    const headHeight = height(head);
    const most = Math.max(1, Math.floor((deep - headHeight - 2 * pad) / lead));
    room(Math.min(deep, headHeight + lead + 2 * pad));
    draw(head, true);
    for (const row of rows.slice(1)) {
      let lines = cellLines(row, false);
      while (lines.some((l) => l.length)) { // a cell longer than a page goes on in the next one
        const part = lines.map((l) => l.slice(0, most));
        if (y - height(part) < PAGE.bottom) {
          newPage();
          if (headHeight < deep / 3) draw(head, true);
        }
        draw(part, false);
        lines = lines.map((l) => l.slice(most));
      }
    }
    y -= 12;
  }

  for (const b of blocksOf(markdown)) {
    if (b.type === 'heading') {
      const size = HEADINGS[b.level - 1];
      const first = pages.length === 1 && y === PAGE.h - PAGE.top;
      room(size * LEAD + BODY * LEAD * 2 + 12); // never alone at the end of a page
      const pieces = b.pieces.map((p) => ({ ...p, bold: true }));
      outline.push({ title: b.pieces.map((p) => p.text).join(''), page: pages.length - 1, y });
      text(pieces, { size, color: DARK, before: first ? 0 : 8, after: 5 });
    } else if (b.type === 'text') text(b.pieces);
    else if (b.type === 'quote') text(b.pieces, { x: PAGE.side + 14, width: WIDTH - 14, color: '0.275 0.376 0.420', bar: true });
    else if (b.type === 'item') {
      const x = PAGE.side + 20 + b.level * 18;
      text(b.pieces, { x, width: WIDTH - (x - PAGE.side), after: 3, mark: b.mark === '•' && b.level % 2 ? '–' : b.mark });
    } else if (b.type === 'rule') {
      room(14);
      stroke(PAGE.side, y - 4, PAGE.side + WIDTH, y - 4);
      y -= 14;
    } else if (b.type === 'code') {
      for (const line of b.lines) {
        for (const part of wrap([{ text: line.replace(/ /g, '\u00A0') || '\u00A0' }], WIDTH - 12, 9)) {
          room(12.5);
          rect(PAGE.side, y, WIDTH, 12.6, SOFT);
          write(part, PAGE.side + 6, y - 9.2, 9, INK);
          y -= 12.5;
        }
      }
      y -= 8;
    } else table(b);
  }
  pages.forEach((content, i) => {
    if (pages.length === 1) return;
    page = content;
    const label = `${i + 1} / ${pages.length}`;
    write([{ text: label, piece: {}, w: 0 }], PAGE.w - PAGE.side - widthOf(label, 'regular', 8.5), 34, 8.5, '0.4 0.47 0.5');
  });

  // ---------- the file ----------

  const objects = [];
  const add = (body) => objects.push(body);
  const stream = async (bytes, more = '') => {
    const data = await pack(bytes, 'deflate');
    return join([latin(`<< /Length ${data.length} /Filter /FlateDecode ${more}>>\nstream\n`), data, latin('\nendstream')]);
  };
  // 1 catalog, 2 pages, 3 info, then five objects for each font, then the pages
  const firstPage = 4 + 10;
  const kids = pages.map((_, i) => `${firstPage + i * 2} 0 R`);
  const firstMark = firstPage + pages.length * 2;
  const marks = outline.filter((o) => o.title.trim());
  add(`<< /Type /Catalog /Pages 2 0 R /Lang (bg-BG) /ViewerPreferences << /DisplayDocTitle true >>${marks.length ? ` /Outlines ${firstMark} 0 R` : ''} >>`);
  add(`<< /Type /Pages /Count ${pages.length} /Kids [${kids.join(' ')}] >>`);
  add(`<< /Title <${utf16(clean(title))}> /Creator <${utf16('Тед')}> /CreationDate (D:${at.replace(/\D/g, '').slice(0, 14)}Z) >>`);
  for (const [i, name] of ['regular', 'bold'].entries()) {
    const f = font[name];
    const base = 4 + i * 5;
    const own = `KAPKAA+KapkaText-${name === 'bold' ? 'Bold' : 'Regular'}`;
    const unicode = [...f.chars].map(([c, g]) => `<${g.toString(16).padStart(4, '0')}> <${c.toString(16).padStart(4, '0')}>`);
    const maps = [];
    for (let k = 0; k < unicode.length; k += 100) maps.push(`${Math.min(100, unicode.length - k)} beginbfchar\n${unicode.slice(k, k + 100).join('\n')}\nendbfchar`);
    add(`<< /Type /Font /Subtype /Type0 /BaseFont /${own} /Encoding /Identity-H /DescendantFonts [${base + 1} 0 R] /ToUnicode ${base + 4} 0 R >>`);
    add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${own} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${base + 2} 0 R /CIDToGIDMap /Identity /DW 500 /W [0 [${f.widths.join(' ')}]] >>`);
    add(`<< /Type /FontDescriptor /FontName /${own} /Flags 32 /FontBBox [${f.box.join(' ')}] /ItalicAngle 0 /Ascent ${f.ascent} /Descent ${f.descent} /CapHeight ${f.cap} /StemV ${name === 'bold' ? 140 : 85} /FontFile2 ${base + 3} 0 R >>`);
    add(join([latin(`<< /Length ${f.data.length} /Length1 ${f.size} /Filter /FlateDecode >>\nstream\n`), f.data, latin('\nendstream')]));
    add(await stream(latin(`/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${maps.join('\n')}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`)));
  }
  for (const [i, content] of pages.entries()) {
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.w} ${PAGE.h}] /Resources << /Font << /F1 4 0 R /F2 9 0 R >> >> /Contents ${firstPage + i * 2 + 1} 0 R >>`);
    add(await stream(latin(content.join('\n'))));
  }
  if (marks.length) {
    add(`<< /Type /Outlines /First ${firstMark + 1} 0 R /Last ${firstMark + marks.length} 0 R /Count ${marks.length} >>`);
    marks.forEach((m, i) => add(`<< /Title <${utf16(m.title)}> /Parent ${firstMark} 0 R${i ? ` /Prev ${firstMark + i} 0 R` : ''}${i < marks.length - 1 ? ` /Next ${firstMark + i + 2} 0 R` : ''} /Dest [${kids[m.page]} /XYZ null ${n(m.y)} null] >>`));
  }
  const out = [Uint8Array.from([...latin('%PDF-1.7\n%'), 0xe2, 0xe3, 0xcf, 0xd3, 10])];
  let offset = out[0].length;
  const places = [];
  objects.forEach((body, i) => {
    const bytes = join([latin(`${i + 1} 0 obj\n`), typeof body === 'string' ? latin(body) : body, latin('\nendobj\n')]);
    places.push(offset);
    offset += bytes.length;
    out.push(bytes);
  });
  out.push(latin(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${places.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${offset}\n%%EOF\n`));
  return { bytes: join(out), pages: pages.length, missing: [...missing] };
}
