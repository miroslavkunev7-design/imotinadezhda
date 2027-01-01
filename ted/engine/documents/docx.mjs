// Markdown → a Word document (WordprocessingML). No macros, no fields, no addresses outside the file: nothing in it runs or loads by itself.
import { blocksOf, columnWidths, xml } from './blocks.mjs';
import { CORE_REL, CORE_TYPE, XML, contentTypes, core, relations, zipOf } from './zip.mjs';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.';
/** Text width of A4 with margins of 2.2 cm, in twentieths of a point. */
const WIDTH = 9411;

const run = (p) => {
  const style = `${p.bold ? '<w:b/>' : ''}${p.italic ? '<w:i/>' : ''}${p.strike ? '<w:strike/>' : ''}`;
  const props = `${p.code ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>' : ''}${style}${p.code ? '<w:shd w:val="clear" w:color="auto" w:fill="EEF3F5"/>' : ''}`;
  return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${xml(p.text).replace(/[\t\n]/g, ' ')}</w:t></w:r>`;
};
const paragraph = (pieces, props = '') => `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${pieces.map(run).join('')}</w:p>`;

function table({ rows, align }) {
  const widths = columnWidths(rows, WIDTH);
  const border = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="B8C4CA"/>`).join('');
  const cell = (pieces, c, head) => `<w:tc><w:tcPr><w:tcW w:w="${widths[c]}" w:type="dxa"/>${head ? '<w:shd w:val="clear" w:color="auto" w:fill="E6EEF1"/>' : ''}</w:tcPr>${paragraph(head ? pieces.map((p) => ({ ...p, bold: true })) : pieces, `<w:spacing w:before="40" w:after="40"/>${align[c] === 'left' ? '' : `<w:jc w:val="${align[c]}"/>`}`)}</w:tc>`;
  return `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a, b) => a + b, 0)}" w:type="dxa"/><w:tblBorders>${border}</w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${
    rows.map((row, r) => `<w:tr><w:trPr><w:cantSplit/>${r ? '' : '<w:tblHeader/>'}</w:trPr>${row.map((pieces, c) => cell(pieces, c, !r)).join('')}</w:tr>`).join('')}</w:tbl><w:p><w:pPr><w:spacing w:after="60"/></w:pPr></w:p>`;
}

/** Every numbered list is a list of its own, or the second one would go on from the number of the first. */
function bodyOf(blocks, lists) {
  let out = '';
  let open = null;
  for (const b of blocks) {
    if (b.type !== 'item') open = null;
    if (b.type === 'heading') out += paragraph(b.pieces, `<w:pStyle w:val="Heading${b.level}"/>`);
    else if (b.type === 'text') out += paragraph(b.pieces);
    else if (b.type === 'quote') out += paragraph(b.pieces, '<w:pStyle w:val="Quote"/>');
    else if (b.type === 'rule') out += '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="B8C4CA"/></w:pBdr></w:pPr></w:p>';
    else if (b.type === 'code') out += b.lines.map((line) => `<w:p><w:pPr><w:pStyle w:val="Code"/></w:pPr><w:r><w:t xml:space="preserve">${xml(line)}</w:t></w:r></w:p>`).join('');
    else if (b.type === 'table') out += table(b);
    else if (b.mark === '☐' || b.mark === '☑') out += paragraph([{ text: `${b.mark} ` }, ...b.pieces], `<w:spacing w:after="60"/><w:ind w:left="${360 * (b.level + 1)}" w:hanging="360"/>`);
    else {
      if (b.ordered && (open === null || (b.level === 0 && b.mark === '1.'))) {
        lists.push(Math.max(1, Number.parseInt(b.mark, 10) || 1));
        open = lists.length + 1;
      }
      out += paragraph(b.pieces, `<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="${b.level}"/><w:numId w:val="${b.ordered ? open : 1}"/></w:numPr>`);
    }
  }
  return out;
}

function numbering(lists) {
  const levels = (make) => Array.from({ length: 6 }, (_, i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/>${make(i)}<w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${360 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`).join('');
  return `${XML}<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${levels((i) => `<w:numFmt w:val="bullet"/><w:lvlText w:val="${i % 2 ? '–' : '•'}"/>`)}</w:abstractNum>`
    + `<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${levels((i) => `<w:numFmt w:val="decimal"/><w:lvlText w:val="%${i + 1}."/>`)}</w:abstractNum>`
    + `<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${lists.map((start, i) => `<w:num w:numId="${i + 2}"><w:abstractNumId w:val="1"/>${Array.from({ length: 6 }, (_, l) => `<w:lvlOverride w:ilvl="${l}"><w:startOverride w:val="${l ? 1 : start}"/></w:lvlOverride>`).join('')}</w:num>`).join('')}</w:numbering>`;
}

const SIZES = [34, 28, 24, 22, 22, 22];
const STYLES = `${XML}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="bg-BG"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>`
  + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
  + SIZES.map((size, i) => `<w:style w:type="paragraph" w:styleId="Heading${i + 1}"><w:name w:val="heading ${i + 1}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="${i ? 260 : 120}" w:after="100"/><w:outlineLvl w:val="${i}"/></w:pPr><w:rPr><w:b/><w:color w:val="12394A"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`).join('')
  + '<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="60"/></w:pPr></w:style>'
  + '<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:pBdr><w:left w:val="single" w:sz="18" w:space="10" w:color="7FB5C6"/></w:pBdr><w:ind w:left="300"/></w:pPr><w:rPr><w:color w:val="46606B"/></w:rPr></w:style>'
  + '<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="EEF3F5"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="19"/></w:rPr></w:style></w:styles>';

/** @param {string} markdown @param {{title:string, at:string}} about @returns {Promise<Uint8Array>} */
export async function docxOf(markdown, { title, at }) {
  const lists = [];
  const body = bodyOf(blocksOf(markdown), lists) || '<w:p/>';
  return zipOf({
    '[Content_Types].xml': contentTypes([['word/document.xml', `${TYPE}document.main+xml`], ['word/styles.xml', `${TYPE}styles+xml`], ['word/numbering.xml', `${TYPE}numbering+xml`], ['docProps/core.xml', CORE_TYPE]]),
    '_rels/.rels': relations([['rId1', 'officeDocument', 'word/document.xml'], ['rId2', CORE_REL, 'docProps/core.xml']]),
    'word/document.xml': `${XML}<w:document ${W}><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1247" w:right="1247" w:bottom="1247" w:left="1247" w:header="600" w:footer="600" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    'word/styles.xml': STYLES, 'word/numbering.xml': numbering(lists), 'word/_rels/document.xml.rels': relations([['rId1', 'styles', 'styles.xml'], ['rId2', 'numbering', 'numbering.xml']]),
    'docProps/core.xml': core(xml(title), at),
  });
}
