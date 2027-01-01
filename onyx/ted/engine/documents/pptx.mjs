// Markdown → a PowerPoint presentation (PresentationML). A heading of level 1 or 2, or a line "---", begins a slide; "Бележки:" begins the notes for whoever speaks.
// No pictures, no addresses, no actions: nothing in it runs or loads by itself.
import { KapkaError } from '../errors.mjs';
import { blocksOf, columnWidths, plain, xml } from './blocks.mjs';
import { CORE_REL, CORE_TYPE, XML, contentTypes, core, relations, zipOf } from './zip.mjs';

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.';
const W = 12192000;
const H = 6858000;
const LEFT = 700000;
const WIDE = W - 2 * LEFT;
const TOP = 1650000;
const LINES = 11; // of 20 points under the title
const PER_LINE = 88;
const MAX_SLIDES = 100;
const INK = '12394A';

const run = (p, more = '') => `<a:r><a:rPr lang="bg-BG"${p.bold ? ' b="1"' : ''}${p.italic ? ' i="1"' : ''}${p.strike ? ' strike="sngStrike"' : ''}${more} dirty="0">${p.code ? '<a:latin typeface="Consolas"/><a:cs typeface="Consolas"/>' : ''}</a:rPr><a:t>${xml(p.text).replace(/[\t\n]/g, ' ')}</a:t></a:r>`;
const para = (pieces, props = '<a:buNone/>', attrs = ' marL="0" indent="0"', more = '') => `<a:p><a:pPr${attrs}>${props}</a:pPr>${pieces.map((p) => run(p, more)).join('')}</a:p>`;
const box = (x, y, w, h) => `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`;
const holder = (id, name, type, place, body) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="${type}"${type === 'body' ? ' idx="1"' : ''}/></p:nvPr></p:nvSpPr><p:spPr>${place}</p:spPr><p:txBody>${body}</p:txBody></p:sp>`;
const ROOT = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

const height = (text) => Math.max(1, Math.ceil(text.length / PER_LINE));

/** @typedef {{title:object[], body:Array<{xml:string, lines:number}>, table:object|null, notes:string[]}} Slide */

/** @param {string} markdown @returns {Slide[]} */
export function slidesOf(markdown) {
  /** @type {Slide[]} */ const slides = [];
  let notes = false;
  const begin = (title) => {
    notes = false;
    slides.push({ title, body: [], table: null, notes: [] });
    if (slides.length > MAX_SLIDES) throw new KapkaError('bad_request', 'too many slides', { userMessage: `Най-много ${MAX_SLIDES} слайда в една презентация.` });
    return slides.at(-1);
  };
  const here = () => slides.at(-1) ?? begin([]);
  /** What does not fit goes on the next slide under the same title. */
  const add = (part, lines) => {
    let slide = here();
    const used = slide.body.reduce((n, b) => n + b.lines, 0);
    if (slide.table || (used && used + lines > LINES)) slide = begin(slide.title);
    slide.body.push({ xml: part, lines });
  };
  for (const b of blocksOf(markdown)) {
    if (b.type === 'rule') begin([]);
    else if (b.type === 'heading' && b.level <= 2) {
      const last = slides.at(-1);
      if (last && !last.title.length && !last.body.length && !last.table) last.title = b.pieces; // "---" and then its heading
      else begin(b.pieces);
    } else if (b.type === 'table') {
      const slide = here();
      const [head, ...rest] = b.rows;
      const widths = columnWidths(b.rows, WIDE);
      const linesOf = (row) => Math.max(...row.map((pieces, c) => Math.ceil((plain(pieces).length * 100000) / Math.max(100000, widths[c] - 180000)) || 1));
      let part = [];
      let used = 0;
      let first = true;
      const place = () => {
        const target = first && !slide.body.length && !slide.table ? slide : begin(slide.title);
        first = false;
        target.table = { align: b.align, widths, rows: [head, ...part] };
        part = [];
        used = 0;
      };
      for (const row of rest) {
        const height_ = 0.45 + 0.55 * linesOf(row);
        if (part.length && used + height_ > LINES) place();
        part.push(row);
        used += height_;
      }
      if (part.length || first) place();
    } else if (b.type === 'text' && /^(?:Бележки|Notes):/i.test(plain(b.pieces))) {
      notes = true;
      const text = plain(b.pieces).replace(/^[^:]+:\s*/, '');
      if (text) here().notes.push(text);
    } else if (notes) here().notes.push(b.type === 'code' ? b.lines.join('\n') : `${b.type === 'item' ? `${b.mark} ` : ''}${plain(b.pieces)}`);
    else if (b.type === 'code') for (let i = 0; i < b.lines.length; i += LINES) add(b.lines.slice(i, i + LINES).map((l) => para([{ text: l || ' ', code: true }], undefined, undefined, ' sz="1600"')).join(''), Math.min(LINES, b.lines.length - i));
    else {
      const text = plain(b.pieces);
      if (b.type === 'heading') add(para(b.pieces.map((p) => ({ ...p, bold: true }))), 1);
      else if (b.type === 'item') {
        const isNumber = b.ordered && /^\d/.test(b.mark);
        const mark = isNumber ? `<a:buFont typeface="+mj-lt"/><a:buAutoNum type="arabicPeriod" startAt="${Math.min(32767, Math.max(1, Number.parseInt(b.mark, 10) || 1))}"/>` : `<a:buFont typeface="Arial"/><a:buChar char="${b.mark === '•' && b.level % 2 ? '–' : b.mark}"/>`;
        add(para(b.pieces, mark, ` marL="${342900 * (b.level + 1)}" lvl="${b.level}" indent="-342900"`), height(text));
      } else add(para(b.type === 'quote' ? b.pieces.map((p) => ({ ...p, italic: true })) : b.pieces), height(text));
    }
  }
  if (!slides.length) begin([]);
  return slides;
}

function tableXml({ rows, align, widths }) {
  const side = (n) => `<a:${n} w="9525"><a:solidFill><a:srgbClr val="B8C4CA"/></a:solidFill></a:${n}>`;
  const cell = (pieces, c, head) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${para(head ? pieces.map((p) => ({ ...p, bold: true })) : pieces, '', align[c] === 'left' ? '' : ` algn="${align[c] === 'right' ? 'r' : 'ctr'}"`, ' sz="1400"')}</a:txBody><a:tcPr>${['lnL', 'lnR', 'lnT', 'lnB'].map(side).join('')}${head ? '<a:solidFill><a:srgbClr val="E6EEF1"/></a:solidFill>' : '<a:noFill/>'}</a:tcPr></a:tc>`;
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Таблица"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${LEFT}" y="${TOP}"/><a:ext cx="${widths.reduce((a, b) => a + b, 0)}" cy="${370840 * rows.length}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${
    widths.map((w) => `<a:gridCol w="${w}"/>`).join('')}</a:tblGrid>${rows.map((row, r) => `<a:tr h="370840">${row.map((pieces, c) => cell(pieces, c, !r)).join('')}</a:tr>`).join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
}

function slideXml(slide, isFirst) {
  const cover = isFirst && slide.body.reduce((n, b) => n + b.lines, 0) <= 3 && !slide.table;
  const title = holder(2, 'Заглавие', 'title', cover ? box(LEFT, 2000000, WIDE, 1500000) : '', `<a:bodyPr${cover ? ' anchor="b"' : ''}><a:normAutofit/></a:bodyPr><a:lstStyle/>${slide.title.length ? `<a:p>${slide.title.map((p) => run(p, cover ? ' sz="4400"' : '')).join('')}</a:p>` : '<a:p><a:endParaRPr lang="bg-BG"/></a:p>'}`);
  const body = slide.body.length ? holder(3, 'Текст', 'body', cover ? box(LEFT, 3650000, WIDE, 1600000) : '', `<a:bodyPr><a:normAutofit/></a:bodyPr><a:lstStyle/>${slide.body.map((b) => b.xml).join('')}`) : '';
  return `${XML}<p:sld ${NS}><p:cSld><p:spTree>${ROOT}${title}${body}${slide.table ? tableXml(slide.table) : ''}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
}

const notesXml = (lines) => `${XML}<p:notes ${NS}><p:cSld><p:spTree>${ROOT}<p:sp><p:nvSpPr><p:cNvPr id="2" name="Слайд"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>${holder(3, 'Бележки', 'body', '', `<a:bodyPr/><a:lstStyle/>${lines.map((l) => `<a:p>${run({ text: l })}</a:p>`).join('')}`)}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`;

const COLORS = { dk1: '1B2A31', lt1: 'FFFFFF', dk2: INK, lt2: 'E6EEF1', accent1: '2E8BA6', accent2: '7FB5C6', accent3: 'E08A5B', accent4: '6B8E4E', accent5: '8A6FB0', accent6: 'C7A03C', hlink: '1F6F8B', folHlink: '6B5B8A' };
const theme = (name) => `${XML}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="${name}"><a:themeElements><a:clrScheme name="${name}">${Object.entries(COLORS).map(([n, c]) => `<a:${n}><a:srgbClr val="${c}"/></a:${n}>`).join('')}</a:clrScheme><a:fontScheme name="${name}">${['major', 'minor'].map((n) => `<a:${n}Font><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:${n}Font>`).join('')}</a:fontScheme><a:fmtScheme name="${name}"><a:fillStyleLst>${'<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${[6350, 12700, 19050].map((w) => `<a:ln w="${w}"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>`).join('')}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${'<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
const MAP = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';
const BACK = '<p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>';
const EMPTY_TEXT = '<a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="bg-BG"/></a:p>';
const shapes = `<p:sp><p:nvSpPr><p:cNvPr id="9" name="Линия"/><p:cNvSpPr/><p:nvPr userDrawn="1"/></p:nvSpPr><p:spPr>${box(0, 0, 160000, H)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:schemeClr val="accent1"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr><p:txBody>${EMPTY_TEXT}</p:txBody></p:sp>`;
const levels = Array.from({ length: 9 }, (_, i) => `<a:lvl${i + 1}pPr marL="${342900 * (i + 1)}" indent="-342900"><a:spcBef><a:spcPts val="600"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="•"/><a:defRPr sz="${i ? 1800 : 2000}"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl${i + 1}pPr>`).join('');
const MASTER = `${XML}<p:sldMaster ${NS}><p:cSld>${BACK}<p:spTree>${ROOT}${shapes}${holder(2, 'Заглавие', 'title', `${box(LEFT, 420000, WIDE, 1050000)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`, `<a:bodyPr anchor="ctr"><a:normAutofit/></a:bodyPr>${EMPTY_TEXT.replace('<a:bodyPr/>', '')}`)}${holder(3, 'Текст', 'body', `${box(LEFT, TOP, WIDE, 4600000)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`, `<a:bodyPr><a:normAutofit/></a:bodyPr>${EMPTY_TEXT.replace('<a:bodyPr/>', '')}`)}</p:spTree></p:cSld>${MAP}<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:buNone/><a:defRPr sz="3200" b="1"><a:solidFill><a:schemeClr val="tx2"/></a:solidFill><a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle>${levels}</p:bodyStyle><p:otherStyle/></p:txStyles></p:sldMaster>`;
const LAYOUT = `${XML}<p:sldLayout ${NS} type="obj" preserve="1"><p:cSld name="Заглавие и текст"><p:spTree>${ROOT}${holder(2, 'Заглавие', 'title', '', EMPTY_TEXT)}${holder(3, 'Текст', 'body', '', EMPTY_TEXT)}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
const NOTES_MASTER = `${XML}<p:notesMaster ${NS}><p:cSld>${BACK}<p:spTree>${ROOT}<p:sp><p:nvSpPr><p:cNvPr id="2" name="Слайд"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr>${box(685800, 1143000, 5486400, 3086100)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:sp>${holder(3, 'Бележки', 'body', `${box(685800, 4400550, 5486400, 3600450)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`, EMPTY_TEXT)}</p:spTree></p:cSld>${MAP}<p:notesStyle/></p:notesMaster>`;

/** @param {string} markdown @param {{title:string, at:string}} about @returns {Promise<{bytes:Uint8Array, slides:number}>} */
export async function pptxOf(markdown, { title, at }) {
  const slides = slidesOf(markdown);
  const n = slides.length;
  const noted = slides.flatMap((s, i) => (s.notes.length ? [i + 1] : []));
  const files = {
    '[Content_Types].xml': contentTypes([
      ['ppt/presentation.xml', `${TYPE}presentation.main+xml`], ['ppt/slideMasters/slideMaster1.xml', `${TYPE}slideMaster+xml`], ['ppt/slideLayouts/slideLayout1.xml', `${TYPE}slideLayout+xml`],
      ['ppt/theme/theme1.xml', 'application/vnd.openxmlformats-officedocument.theme+xml'], ...slides.map((_, i) => [`ppt/slides/slide${i + 1}.xml`, `${TYPE}slide+xml`]),
      ...(noted.length ? [['ppt/notesMasters/notesMaster1.xml', `${TYPE}notesMaster+xml`], ['ppt/theme/theme2.xml', 'application/vnd.openxmlformats-officedocument.theme+xml']] : []), ...noted.map((i) => [`ppt/notesSlides/notesSlide${i}.xml`, `${TYPE}notesSlide+xml`]),
      ['docProps/core.xml', CORE_TYPE],
    ]),
    '_rels/.rels': relations([['rId1', 'officeDocument', 'ppt/presentation.xml'], ['rId2', CORE_REL, 'docProps/core.xml']]),
    'ppt/presentation.xml': `${XML}<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>${noted.length ? `<p:notesMasterIdLst><p:notesMasterId r:id="rId${n + 3}"/></p:notesMasterIdLst>` : ''}<p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${W}" cy="${H}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': relations([['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'], ...slides.map((_, i) => [`rId${i + 2}`, 'slide', `slides/slide${i + 1}.xml`]), [`rId${n + 2}`, 'theme', 'theme/theme1.xml'], ...(noted.length ? [[`rId${n + 3}`, 'notesMaster', 'notesMasters/notesMaster1.xml']] : [])]),
    'ppt/slideMasters/slideMaster1.xml': MASTER, 'ppt/slideMasters/_rels/slideMaster1.xml.rels': relations([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'theme', '../theme/theme1.xml']]),
    'ppt/slideLayouts/slideLayout1.xml': LAYOUT, 'ppt/slideLayouts/_rels/slideLayout1.xml.rels': relations([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']]),
    'ppt/theme/theme1.xml': theme('Тед'),
  };
  if (noted.length) {
    files['ppt/notesMasters/notesMaster1.xml'] = NOTES_MASTER;
    files['ppt/notesMasters/_rels/notesMaster1.xml.rels'] = relations([['rId1', 'theme', '../theme/theme2.xml']]);
    files['ppt/theme/theme2.xml'] = theme('Тед бележки');
  }
  slides.forEach((slide, i) => {
    files[`ppt/slides/slide${i + 1}.xml`] = slideXml(slide, i === 0);
    files[`ppt/slides/_rels/slide${i + 1}.xml.rels`] = relations([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ...(slide.notes.length ? [['rId2', 'notesSlide', `../notesSlides/notesSlide${i + 1}.xml`]] : [])]);
    if (!slide.notes.length) return;
    files[`ppt/notesSlides/notesSlide${i + 1}.xml`] = notesXml(slide.notes);
    files[`ppt/notesSlides/_rels/notesSlide${i + 1}.xml.rels`] = relations([['rId1', 'notesMaster', '../notesMasters/notesMaster1.xml'], ['rId2', 'slide', `../slides/slide${i + 1}.xml`]]);
  });
  files['docProps/core.xml'] = core(xml(title), at);
  return { bytes: await zipOf(files), slides: n };
}
