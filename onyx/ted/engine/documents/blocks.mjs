// Markdown → the few blocks that a document, a presentation and a PDF are made of. Pictures and links become words: nothing in a made file loads or opens an address by itself.

/** @typedef {{text:string, bold?:boolean, italic?:boolean, code?:boolean, strike?:boolean}} Piece */
/** @typedef {{type:'heading', level:number, pieces:Piece[]} | {type:'text'|'quote', pieces:Piece[]} | {type:'item', level:number, mark:string, ordered:boolean, pieces:Piece[]} | {type:'code', lines:string[]}
 *   | {type:'table', rows:Piece[][][], align:Array<'left'|'center'|'right'>} | {type:'rule'}} Block */

/** What may not stand in XML 1.0, and halves of a character. */
export const clean = (text) => String(text ?? '').replace(/\r\n?/g, '\n').toWellFormed().replace(/[^\t\n\u0020-\uFFFD\u{10000}-\u{10FFFF}]|\uFFFE|\uFFFF/gu, '');
export const xml = (text) => clean(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const plain = (pieces) => pieces.map((p) => p.text).join('');

/** How wide each column of a table is: as much as its text asks for, and never less than a word needs. @param {Piece[][][]} rows @param {number} total @returns {number[]} */
export function columnWidths(rows, total) {
  const wish = rows[0].map((_, c) => Math.min(60, Math.max(5, ...rows.slice(0, 300).map((r) => plain(r[c]).length))) + 2);
  const least = Math.min(total / wish.length, total * 0.07);
  const all = wish.reduce((a, b) => a + b, 0);
  const raw = wish.map((w) => Math.max(least, (w / all) * total));
  const sum = raw.reduce((a, b) => a + b, 0);
  return raw.map((w) => Math.floor((w / sum) * total));
}

const MARKS = [['**', 'bold'], ['__', 'bold'], ['~~', 'strike'], ['*', 'italic'], ['_', 'italic']];
const isWord = (c) => c !== undefined && /[\p{L}\p{N}]/u.test(c);

/** @param {string} text @param {object} [style] @returns {Piece[]} */
export function inline(text, style = {}, depth = 0) {
  const out = [];
  let buffer = '';
  const flush = () => {
    if (buffer) out.push({ text: buffer, ...style });
    buffer = '';
  };
  for (let i = 0; i < text.length;) {
    const rest = text.slice(i, i + 4000);
    if (text[i] === '\\' && /[\\`*_{}[\]()#+\-.!|~>]/.test(text[i + 1] ?? '')) {
      buffer += text[i + 1];
      i += 2;
      continue;
    }
    const code = /^(`+)(?!`)([^\n]*?[^`])\1(?!`)/.exec(rest);
    if (code) {
      flush();
      out.push({ ...style, text: code[2].trim() || code[2], code: true });
      i += code[0].length;
      continue;
    }
    const link = /^!?\[([^\]\n]{0,1000})\]\(<?([^)\s>]{1,2000})>?(?:\s+"[^"\n]*")?\)/.exec(rest);
    if (link && depth < 6) {
      flush();
      const isPicture = rest[0] === '!';
      const label = link[1].trim();
      out.push(...inline(label, style, depth + 1));
      // the address stays readable: a label can say one thing and the address another
      if (!isPicture && label !== link[2] && !link[2].startsWith('#')) out.push({ ...style, text: label ? ` (${link[2]})` : link[2] });
      i += link[0].length;
      continue;
    }
    const mark = depth < 6 && MARKS.find(([m]) => rest.startsWith(m));
    if (mark) {
      const [m, name] = mark;
      const end = closing(text, i, m);
      if (end > 0) {
        flush();
        out.push(...inline(text.slice(i + m.length, end), { ...style, [name]: true }, depth + 1));
        i = end + m.length;
        continue;
      }
    }
    buffer += text[i];
    i += 1;
  }
  flush();
  return out;
}

function closing(text, at, mark) {
  const from = at + mark.length;
  if (/\s/.test(text[from] ?? ' ') || (mark[0] === '_' && isWord(text[at - 1]))) return -1;
  for (let end = text.indexOf(mark, from + 1); end > 0 && end - from < 4000; end = text.indexOf(mark, end + 1)) {
    if (/\s/.test(text[end - 1]) || (mark[0] === '_' && isWord(text[end + mark.length]))) continue;
    if (mark.length === 1 && (text[end + 1] === mark || text[end - 1] === mark)) continue;
    return end;
  }
  return -1;
}

const cells = (line) => line.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/).map((c) => inline(c.trim().replace(/\\\|/g, '|')));
const DIVIDER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
const STARTS = /^(?:#{1,6}\s|\s*(?:[-*+]|\d{1,9}[.)])\s|>|```|~~~|(?:\s*[-*_]){3,}\s*$)/;

/** @param {string} markdown @returns {Block[]} */
export function blocksOf(markdown) {
  const lines = clean(markdown).split('\n');
  /** @type {Block[]} */ const out = [];
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }
    const fence = /^\s*(```+|~~~+)/.exec(line);
    if (fence) {
      const code = [];
      for (i += 1; i < lines.length && !lines[i].trim().startsWith(fence[1]); i++) code.push(lines[i].replace(/\t/g, '    '));
      i += 1;
      out.push({ type: 'code', lines: code });
      continue;
    }
    const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      out.push({ type: 'heading', level: heading[1].length, pieces: inline(heading[2]) });
      i += 1;
      continue;
    }
    if (/^\s*(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/.test(line)) {
      out.push({ type: 'rule' });
      i += 1;
      continue;
    }
    if (line.includes('|') && DIVIDER.test(lines[i + 1] ?? '') && lines[i + 1].includes('-')) {
      const align = lines[i + 1].trim().replace(/^\||\|$/g, '').split('|').map((c) => (/^\s*:-+:\s*$/.test(c) ? 'center' : /-:\s*$/.test(c) ? 'right' : 'left'));
      const rows = [cells(line)];
      for (i += 2; i < lines.length && lines[i].includes('|') && lines[i].trim(); i++) rows.push(cells(lines[i]));
      const width = Math.min(rows[0].length, 63);
      out.push({ type: 'table', align: Array.from({ length: width }, (_, c) => align[c] ?? 'left'), rows: rows.map((r) => Array.from({ length: width }, (_, c) => r[c] ?? [])) });
      continue;
    }
    const item = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/.exec(line);
    if (item) {
      const level = Math.min(Math.floor(item[1].replace(/\t/g, '    ').length / 2), 5);
      let text = item[3];
      for (i += 1; i < lines.length && /^\s{2,}\S/.test(lines[i]) && !STARTS.test(lines[i]); i++) text += ` ${lines[i].trim()}`;
      const box = /^\[([ xXхХ])\]\s+/.exec(text);
      const ordered = /\d/.test(item[2]);
      out.push({ type: 'item', level, ordered, mark: box ? (box[1] === ' ' ? '☐' : '☑') : ordered ? item[2].replace(')', '.') : '•', pieces: inline(box ? text.slice(box[0].length) : text) });
      continue;
    }
    const isQuote = line.startsWith('>');
    const text = [];
    for (; i < lines.length && lines[i].trim() && (isQuote ? lines[i].startsWith('>') : !text.length || !STARTS.test(lines[i])); i++) text.push(lines[i].replace(isQuote ? /^>\s?/ : /^\s+/, '').trimEnd());
    out.push({ type: isQuote ? 'quote' : 'text', pieces: inline(text.join(' ')) });
  }
  return out;
}
