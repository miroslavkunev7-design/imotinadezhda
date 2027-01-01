// CSV → an Excel workbook (SpreadsheetML). Every cell is a number, a date or plain text. There is no way to make a formula: "=1+1" stays the words "=1+1".
import { KapkaError } from '../errors.mjs';
import { clean, xml } from './blocks.mjs';
import { CORE_REL, CORE_TYPE, XML, contentTypes, core, relations, zipOf } from './zip.mjs';

const MAIN = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
const MAX_COLUMNS = 200;
const MAX_ROWS = 50000;
const MAX_CELL = 32767;
const MAX_SHEETS = 30;
const SHEET = /^===\s*(.+?)\s*===\s*$/;
const bad = (message, userMessage) => new KapkaError('bad_request', message, { userMessage });

/** @param {string} text @returns {string[][]} */
export function parseCsv(text, delimiter = delimiterOf(text)) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
    } else if (c === '"' && !cell.trim()) {
      quoted = true;
      cell = '';
    } else if (c === delimiter || c === '\n') {
      row.push(cell);
      cell = '';
      if (c === '\n') {
        rows.push(row);
        row = [];
      }
    } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  while (rows.length && rows.at(-1).every((x) => !x.trim())) rows.pop();
  return rows;
}

/** The sign that stands most often in the first line outside quotes. */
function delimiterOf(text) {
  const line = (/^\s*(\S[^\n]*)/.exec(text)?.[1] ?? '').replace(/"(?:[^"]|"")*"/g, '');
  const count = (d) => line.split(d).length;
  return [';', '\t', ','].reduce((best, d) => (count(d) > count(best) ? d : best), ',') ;
}

const columnName = (n) => (n >= 26 ? columnName(Math.floor(n / 26) - 1) : '') + String.fromCharCode(65 + (n % 26));

/** Long numbers and those with a zero in front are names (phones, codes, IBAN parts) and stay as they are written. */
function valueOf(text, decimalComma) {
  const t = text.trim();
  if (/^-?(?:0|[1-9]\d{0,14})(?:\.\d{1,10})?$/.test(t) && t.replace(/\D/g, '').length <= 15) return { n: t };
  if (decimalComma && /^-?(?:0|[1-9]\d{0,14}),\d{1,10}$/.test(t) && t.replace(/\D/g, '').length <= 15) return { n: t.replace(',', '.') };
  const day = /^(\d{4})-(\d\d)-(\d\d)$/.exec(t);
  if (day && Number(day[1]) >= 1901) {
    const at = Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]));
    if (new Date(at).toISOString().startsWith(t)) return { n: String(at / 86400000 + 25569), date: true };
  }
  return { t: text };
}

function sheetXml(rows, decimalComma) {
  const width = Math.max(1, ...rows.map((r) => r.length));
  const wide = Array.from({ length: width }, (_, c) => Math.min(60, Math.max(9, ...rows.slice(0, 500).map((r) => Math.max(...(r[c] ?? '').split('\n').map((l) => l.length)) + 2))));
  const cell = (text, r, c) => {
    if (text === '') return '';
    const at = `r="${columnName(c)}${r + 1}"`;
    const v = r === 0 ? { t: text } : valueOf(text, decimalComma);
    if (v.n !== undefined) return `<c ${at}${v.date ? ' s="2"' : ''}><v>${v.n}</v></c>`;
    return `<c ${at} s="${r === 0 ? 1 : 3}" t="inlineStr"><is><t xml:space="preserve">${xml(v.t)}</t></is></c>`;
  };
  return `${XML}<worksheet ${MAIN}><sheetViews><sheetView workbookViewId="0">${rows.length > 1 ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : ''}</sheetView></sheetViews><cols>${wide.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${
    rows.map((row, r) => `<row r="${r + 1}">${row.map((text, c) => cell(text, r, c)).join('')}</row>`).join('')}</sheetData></worksheet>`;
}

const STYLES = `${XML}<styleSheet ${MAIN}><numFmts count="1"><numFmt numFmtId="164" formatCode="dd\\.mm\\.yyyy"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE6EEF1"/></patternFill></fill></fills>`
  + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
  + '<xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
  + '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs></styleSheet>';

/** `=== Name ===` on a line of its own begins a sheet. @param {string} text @returns {Array<{name:string, rows:string[][], comma:boolean}>} */
export function sheetsOf(text) {
  const parts = [];
  for (const line of clean(text).replace(/^\uFEFF/, '').split('\n')) {
    const name = SHEET.exec(line)?.[1];
    if (name) parts.push({ name, lines: [] });
    else {
      if (!parts.length) {
        if (!line.trim()) continue;
        parts.push({ name: 'Лист 1', lines: [] });
      }
      parts.at(-1).lines.push(line);
    }
  }
  if (!parts.length) parts.push({ name: 'Лист 1', lines: [] });
  if (parts.length > MAX_SHEETS) throw bad('too many sheets', `Най-много ${MAX_SHEETS} листа в една таблица.`);
  const used = new Set();
  return parts.map(({ name, lines }, i) => {
    const body = lines.join('\n');
    const delimiter = delimiterOf(body);
    const rows = parseCsv(body, delimiter);
    if (rows.length > MAX_ROWS || rows.some((r) => r.length > MAX_COLUMNS)) throw bad('the table is too big', `Таблицата е твърде голяма: най-много ${MAX_ROWS} реда и ${MAX_COLUMNS} колони.`);
    if (rows.some((r) => r.some((c) => c.length > MAX_CELL))) throw bad('a cell is too long', `Една клетка побира най-много ${MAX_CELL} знака.`);
    const base = name.replace(/[[\]:*?/\\]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 27) || `Лист ${i + 1}`;
    let own = base;
    for (let n = 2; used.has(own.toLowerCase()) || own.toLowerCase() === 'history'; n++) own = `${base} ${n}`;
    used.add(own.toLowerCase());
    return { name: own, rows, comma: delimiter !== ',' };
  });
}

/** @param {string} text @param {{title:string, at:string}} about @returns {Promise<Uint8Array>} */
export async function xlsxOf(text, { title, at }) {
  const sheets = sheetsOf(text);
  const files = sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s.rows, s.comma)]);
  return zipOf({
    '[Content_Types].xml': contentTypes([['xl/workbook.xml', `${TYPE}sheet.main+xml`], ...files.map(([name]) => [name, `${TYPE}worksheet+xml`]), ['xl/styles.xml', `${TYPE}styles+xml`], ['docProps/core.xml', CORE_TYPE]]),
    '_rels/.rels': relations([['rId1', 'officeDocument', 'xl/workbook.xml'], ['rId2', CORE_REL, 'docProps/core.xml']]),
    'xl/workbook.xml': `${XML}<workbook ${MAIN} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': relations([...files.map(([name], i) => [`rId${i + 1}`, 'worksheet', name.slice(3)]), [`rId${files.length + 1}`, 'styles', 'styles.xml']]),
    'xl/styles.xml': STYLES, ...Object.fromEntries(files), 'docProps/core.xml': core(xml(title), at),
  });
}
