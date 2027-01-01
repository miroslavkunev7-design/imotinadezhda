// What a file really is (by its first bytes) and the text inside it. Everything here reads files from outside, so every loop is linear and every size is capped.
import { KapkaError } from './errors.mjs';

export const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const UNKNOWN = 'application/octet-stream';
const MAX_CHARS = 200000;
const MAX_UNPACKED = 50 * 1024 * 1024;
const MAX_ENTRIES = 10000;
const MAX_CELL_GAP = 50;

// ---------- type ----------

const latin = (bytes, from, to) => String.fromCharCode(...bytes.subarray(from, to));

const TEXT_BY_EXTENSION = {
  txt: 'text/plain', log: 'text/plain', md: 'text/markdown', markdown: 'text/markdown', csv: 'text/csv', tsv: 'text/tab-separated-values', json: 'application/json',
  html: 'text/html', htm: 'text/html', svg: 'image/svg+xml', xml: 'application/xml', ics: 'text/calendar', vcf: 'text/vcard',
};
const TEXT_MIMES = new Set([...Object.values(TEXT_BY_EXTENSION), 'text/xml']);

/** The type that the bytes prove, or null. @param {Uint8Array} bytes @param {string} claimed */
function magicType(bytes, claimed) {
  const head = latin(bytes, 0, 16);
  if (head.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (head.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (/^GIF8[79]a/.test(head)) return 'image/gif';
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return 'image/webp';
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WAVE') return 'audio/wav';
  if (head.startsWith('%PDF-')) return 'application/pdf';
  if (head.startsWith('PK\x03\x04') || head.startsWith('PK\x05\x06')) return zipType(bytes);
  const media = claimed.startsWith('audio/') ? 'audio' : 'video';
  if (head.startsWith('\x1aE\xdf\xa3')) return `${media}/webm`;
  if (head.startsWith('OggS')) return `${media}/ogg`;
  if (head.slice(4, 8) === 'ftyp') return /^(heic|heix|mif1|msf1)/.test(head.slice(8)) ? 'image/heic' : head.startsWith('avif', 8) ? 'image/avif' : `${media}/mp4`;
  if (head.startsWith('ID3') || (bytes[0] === 0xff && [0xfb, 0xf3, 0xf2].includes(bytes[1]))) return 'audio/mpeg';
  if (head.startsWith('fLaC')) return 'audio/flac';
  return null;
}

function zipType(bytes) {
  try {
    const names = new Set(readDirectory(bytes).map((entry) => entry.name));
    if (names.has('word/document.xml')) return DOCX;
    if (names.has('xl/workbook.xml')) return XLSX;
    if (names.has('ppt/presentation.xml')) return PPTX;
  } catch { /* a damaged archive is still only an archive */ }
  return 'application/zip';
}

/** UTF-8, UTF-16 with its mark, or (only when it is said to be text) the old Bulgarian Windows encoding; null = not text. */
function decodeText(bytes, saidToBeText) {
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : null;
  if (utf16) return new TextDecoder(utf16).decode(bytes);
  // eslint-disable-next-line no-control-regex
  const binary = /[\x00-\x08\x0e-\x1a\x1c-\x1f]/;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return binary.test(text) ? null : text;
  } catch {
    if (!saidToBeText) return null;
    const text = new TextDecoder('windows-1251').decode(bytes);
    return binary.test(text) ? null : text;
  }
}

const plainMime = (mime) => String(mime ?? '').split(';')[0].trim().toLowerCase();

/**
 * The type comes from the bytes. The name and the claimed type only choose between kinds of plain text.
 * @param {Uint8Array} bytes @param {{name?:string, mime?:string}} [claim] @returns {string}
 */
export function detectMime(bytes, { name = '', mime = '' } = {}) {
  const claimed = plainMime(mime);
  const proven = magicType(bytes, claimed);
  if (proven) return proven;
  const byName = TEXT_BY_EXTENSION[/\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase()];
  if (/\.eml$/i.test(name) && bytes.length) return 'message/rfc822'; // its words are encoded, so Onyx reads it
  const isTextMime = TEXT_MIMES.has(claimed) || claimed.startsWith('text/');
  if (!bytes.length || decodeText(bytes, Boolean(byName) || isTextMime) === null) return UNKNOWN;
  if (isTextMime && claimed !== 'text/plain') return claimed;
  return byName ?? 'text/plain';
}

// ---------- zip ----------

const damaged = (what) => new KapkaError('bad_request', `not a readable zip: ${what}`, { userMessage: 'Файлът е повреден и не може да се отвори.' });
const bomb = () => new KapkaError('payload_too_large', 'the archive unpacks to more than the allowed size', { userMessage: 'Файлът е твърде голям, след като се разархивира. Не го отварям.' });

/** @param {Uint8Array} bytes @returns {Array<{name:string, method:number, flags:number, packed:number, size:number, offset:number}>} */
function readDirectory(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  const lowest = Math.max(0, end - 65535);
  while (end >= lowest && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < lowest) throw damaged('no end record');
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  if (count > MAX_ENTRIES) throw bomb();
  const entries = [];
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) throw damaged('directory');
    const nameEnd = at + 46 + view.getUint16(at + 28, true);
    entries.push({
      name: new TextDecoder().decode(bytes.subarray(at + 46, nameEnd)), flags: view.getUint16(at + 8, true), method: view.getUint16(at + 10, true),
      packed: view.getUint32(at + 20, true), size: view.getUint32(at + 24, true), offset: view.getUint32(at + 42, true),
    });
    at = nameEnd + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return entries;
}

/** Counts what really comes out: the sizes written in the archive may lie. */
async function inflate(packed, budget) {
  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  const fed = writer.write(packed).then(() => writer.close()).catch(() => {}); // the reader below reports the error
  const reader = stream.readable.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > budget) {
        reader.cancel().catch(() => {});
        throw bomb();
      }
      chunks.push(value);
    }
  } catch (e) {
    throw e instanceof KapkaError ? e : damaged('packed data');
  }
  await fed;
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/**
 * Opens a zip for reading single files as text. Refuses archives that say or turn out to be larger than 50 MB unpacked.
 * @param {Uint8Array} bytes @returns {{names:string[], text:(name:string) => Promise<string|null>}}
 */
export function openZip(bytes) {
  const entries = new Map(readDirectory(bytes).map((entry) => [entry.name, entry]));
  let budget = MAX_UNPACKED;
  let promised = 0;
  for (const entry of entries.values()) promised += entry.size;
  if (promised > budget) throw bomb();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    names: [...entries.keys()],
    async text(name) {
      const entry = entries.get(name);
      if (!entry) return null;
      const { offset, packed, method } = entry;
      if (entry.flags & 1) throw damaged('encrypted');
      if (offset + 30 > bytes.length || view.getUint32(offset, true) !== 0x04034b50) throw damaged('entry');
      const start = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
      if (start + packed > bytes.length) throw damaged('entry size');
      const data = bytes.subarray(start, start + packed);
      if (method !== 0 && method !== 8) throw damaged('packing method');
      const plain = method === 0 ? data : await inflate(data, budget);
      budget -= plain.length;
      if (budget < 0) throw bomb();
      return new TextDecoder().decode(plain);
    },
  };
}

// ---------- xml and html ----------

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', bdquo: '„', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’',
  copy: '©', reg: '®', euro: '€', bull: '•', middot: '·', deg: '°', times: '×', shy: '',
};

function decodeEntities(text) {
  return text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,8}));/gi, (all, decimal, hex, name) => {
    if (name) return Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : all;
    const code = decimal ? Number(decimal) : Number.parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '';
  });
}

/** Tags and texts one after another, by hand: a regular expression over a hostile file can take hours. Names come without a prefix, in lower case. */
function* tokens(xml) {
  let at = 0;
  while (at < xml.length) {
    const open = xml.indexOf('<', at);
    if (open !== at) yield { text: xml.slice(at, open < 0 ? undefined : open) };
    if (open < 0) return;
    const special = xml.startsWith('<!--', open) ? ['-->', 4] : xml.startsWith('<![CDATA[', open) ? [']]>', 9] : null;
    const close = xml.indexOf(special ? special[0] : '>', open + (special?.[1] ?? 1));
    if (close < 0) return;
    at = close + (special ? 3 : 1);
    if (special?.[1] === 9) yield { raw: xml.slice(open + 9, close) };
    if (special) continue;
    const inside = xml.slice(open + 1, close);
    const name = /^(\/?)(?:[\w.-]{1,40}:)?([\w.-]{1,60})/.exec(inside);
    if (!name) continue;
    const tag = { name: name[2].toLowerCase(), end: name[1] === '/', empty: inside.endsWith('/'), inside };
    const jump = yield tag;
    if (jump !== undefined) {
      // the content of <script> and <style> is not markup
      at = jump(xml, at);
      yield { text: '' };
    }
  }
}

const attribute = (tag, name) => {
  const found = new RegExp(`(?:^|[\\s:])${name}\\s{0,5}=\\s{0,5}(?:"([^"]*)"|'([^']*)')`).exec(tag.inside);
  return found ? decodeEntities(found[1] ?? found[2]) : null;
};

/** Collects text and stops when there is enough. */
function collector() {
  const parts = [];
  let length = 0;
  return {
    add(text) {
      const part = text.slice(0, MAX_CHARS - length);
      parts.push(part);
      length += part.length;
    },
    get full() { return length >= MAX_CHARS; },
    toString: () => parts.join(''),
  };
}

const tidy = (text) => text.split('\n').map((line) => line.trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim();

const HTML_SKIP = new Set(['script', 'style', 'noscript', 'template', 'svg', 'textarea']);
const HTML_BLOCK = new Set(['p', 'div', 'br', 'li', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'section', 'article', 'header', 'footer', 'ul', 'ol', 'pre', 'blockquote', 'hr', 'title', 'dt', 'dd']);

function htmlText(html) {
  const out = collector();
  const lower = html.toLowerCase();
  // an alphabet where lower case has another length would move the positions
  const search = lower.length === html.length ? lower : html;
  const reader = tokens(html);
  let step = reader.next();
  while (!step.done && !out.full) {
    const token = step.value;
    if (token.text !== undefined) out.add(decodeEntities(token.text).replace(/\s+/g, ' '));
    else if (token.raw === undefined) {
      if (!token.end && !token.empty && HTML_SKIP.has(token.name)) {
        reader.next((xml, at) => {
          const end = search.indexOf(`</${token.name}`, at);
          return end < 0 ? xml.length : end;
        });
      } else if (HTML_BLOCK.has(token.name)) out.add('\n');
      else if (token.end && (token.name === 'td' || token.name === 'th')) out.add('\t');
    }
    step = reader.next();
  }
  return tidy(out.toString().replace(/\n[^\S\n]+/g, '\n'));
}

async function docxText(bytes) {
  const xml = await openZip(bytes).text('word/document.xml');
  if (xml === null) throw damaged('no document');
  const out = collector();
  let inText = false;
  let fallback = 0; // the same text a second time, for old programs
  for (const token of tokens(xml)) {
    if (out.full) break;
    if (token.text !== undefined || token.raw !== undefined) {
      if (inText && !fallback) out.add(token.raw ?? decodeEntities(token.text));
      continue;
    }
    if (token.name === 'fallback' && !token.empty) fallback = Math.max(0, fallback + (token.end ? -1 : 1));
    if (token.name === 't') inText = !token.end && !token.empty;
    else if (fallback) continue;
    else if (token.name === 'p' && (token.end || token.empty)) out.add('\n');
    else if (token.name === 'br' || token.name === 'cr') out.add('\n');
    else if (token.name === 'tab' && token.empty && !/\bval\b|:val=/.test(token.inside)) out.add('\t');
    else if (token.name === 'tc' && token.end) out.add('\t');
  }
  return tidy(out.toString());
}

/** Text of every <si>, without the reading help of Asian names. */
function sharedStrings(xml) {
  const strings = [];
  let current = null;
  let inText = false;
  let phonetic = false;
  for (const token of tokens(xml ?? '')) {
    if (token.text !== undefined || token.raw !== undefined) {
      if (inText && !phonetic && current !== null) current += token.raw ?? decodeEntities(token.text);
    } else if (token.name === 'si') {
      if (token.end || token.empty) strings.push(current ?? '');
      current = token.end || token.empty ? null : '';
    } else if (token.name === 't') inText = !token.end && !token.empty;
    else if (token.name === 'rph') phonetic = !token.end && !token.empty;
  }
  return strings;
}

/** Which cell styles are dates: in the file a date is only a number of days. @returns {boolean[]} */
function dateStyles(xml) {
  const custom = new Map();
  const styles = [];
  let inside = false;
  for (const token of tokens(xml ?? '')) {
    if (token.name === 'numfmt') custom.set(attribute(token, 'numFmtId'), attribute(token, 'formatCode') ?? '');
    else if (token.name === 'cellxfs') inside = !token.end;
    else if (token.name === 'xf' && !token.end && inside) {
      const id = attribute(token, 'numFmtId');
      const code = (custom.get(id) ?? '').replace(/"[^"]*"|\\.|\[[^\]]*\]/g, '');
      styles.push((Number(id) >= 14 && Number(id) <= 22) || /[dy]/i.test(code));
    }
  }
  return styles;
}

/** @param {number} days since the odd zero day of the format */
function dateText(days) {
  const iso = new Date(Math.round((days - 25569) * 86400) * 1000).toISOString();
  return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : days < 1 ? iso.slice(11, 16) : iso.slice(0, 16).replace('T', ' ');
}

const columnNumber = (ref) => [...(/^[A-Z]{1,3}/.exec(ref ?? '')?.[0] ?? '')].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0);

function sheetText(xml, strings, dates, shift1904, out) {
  let cell = null;
  let reading = false;
  let column = 0;
  for (const token of tokens(xml)) {
    if (out.full) return;
    if (token.text !== undefined || token.raw !== undefined) {
      if (reading && cell) cell.value += token.raw ?? decodeEntities(token.text);
    } else if (token.name === 'row' && !token.end) column = 0;
    else if (token.name === 'row') out.add('\n');
    else if (token.name === 'c' && !token.end) {
      const at = columnNumber(attribute(token, 'r')) || column + 1;
      if (column) out.add('\t'.repeat(Math.max(1, Math.min(at - column, MAX_CELL_GAP))));
      else out.add('\t'.repeat(Math.min(at - 1, MAX_CELL_GAP)));
      column = at;
      cell = token.empty ? null : { type: attribute(token, 't'), style: Number(attribute(token, 's') ?? -1), value: '' };
    } else if (token.name === 'c' && cell) {
      out.add(cellText(cell, strings, dates, shift1904).replace(/\s+/g, ' '));
      cell = null;
    } else if (token.name === 'v' || token.name === 't') reading = !token.end && !token.empty;
  }
}

function cellText({ type, style, value }, strings, dates, shift1904) {
  if (type === 's') return strings[Number(value)] ?? '';
  if (type === 'b') return value === '1' ? 'TRUE' : 'FALSE';
  const number = Number(value);
  const isDate = (type === null || type === 'n') && dates[style] && value !== '' && number >= 0 && number < 2958466;
  return isDate ? dateText(number + shift1904) : value;
}

async function xlsxText(bytes) {
  const zip = openZip(bytes);
  const workbook = await zip.text('xl/workbook.xml');
  if (workbook === null) throw damaged('no workbook');
  const targets = new Map();
  for (const token of tokens(await zip.text('xl/_rels/workbook.xml.rels') ?? '')) {
    if (token.name === 'relationship') targets.set(attribute(token, 'Id'), attribute(token, 'Target') ?? '');
  }
  const sheets = [];
  let shift1904 = 0;
  for (const token of tokens(workbook)) {
    if (token.name === 'workbookpr' && /^(1|true)$/.test(attribute(token, 'date1904') ?? '')) shift1904 = 1462;
    if (token.name === 'sheet' && !token.end) sheets.push({ name: attribute(token, 'name') ?? '', target: targets.get(attribute(token, 'id')) ?? '' });
  }
  const strings = sharedStrings(await zip.text('xl/sharedStrings.xml'));
  const dates = dateStyles(await zip.text('xl/styles.xml'));
  const out = collector();
  for (const { name, target } of sheets) {
    if (out.full) break;
    const xml = await zip.text(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    if (xml === null) continue;
    out.add(`# ${name}\n`);
    sheetText(xml, strings, dates, shift1904, out);
    out.add('\n');
  }
  return tidy(out.toString());
}

// ---------- all together ----------

/**
 * txt, md, csv, json, html, docx, xlsx; at most 200 000 characters. null = there is no text to take (pictures, PDF, sound, unknown).
 * A damaged file → bad_request; an archive that unpacks to more than 50 MB → payload_too_large.
 * @param {Uint8Array} bytes @param {string} mime @returns {Promise<string|null>}
 */
export async function extractText(bytes, mime) {
  const type = plainMime(mime);
  let text = null;
  if (type === DOCX) text = await docxText(bytes);
  else if (type === XLSX) text = await xlsxText(bytes);
  else if (type.startsWith('text/') || type === 'application/json' || type === 'application/xml') {
    const plain = decodeText(bytes, true);
    text = plain === null ? null : type === 'text/html' ? htmlText(plain) : plain;
  }
  return text === null ? null : text.slice(0, MAX_CHARS).toWellFormed();
}
