// The document module: every work with files besides translating, splitting and counting. Onyx does it; here are only the forms, and the ready files come back as files.
import { KapkaError } from '../errors.mjs';
import { bareName, mimeOf, nameFrom, needFile, pagesOf, shortFile, size, translatorOf } from './file-tools.mjs';
import { bad, choice, cut, flag, id, int, list, longText, object, ownTool, resolved, str } from './owner-tools.mjs';

const fileIds = (what, most = 20) => list(what, id('Id of a file.'), most);
const num = (description, minimum, maximum) => ({ type: 'number', minimum, maximum, description });
const map = (description) => ({ type: 'object', additionalProperties: { type: ['string', 'number', 'boolean', 'null'] }, description });
const cell = { type: ['string', 'number', 'boolean', 'null'] };
const table = (description) => list(description, { type: 'array', items: cell, maxItems: 100 }, 2000);
const texts = (description, most = 50) => list(description, str('Text.', 2000), most);
const newName = str('Name of the new file without ending.', 120);
const COLORS = ['black', 'red', 'blue', 'green', 'grey', 'yellow', 'orange', 'white'];
const PLACES = ['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right'];
const PRIVATE = ['egn', 'iban', 'phone', 'email', 'money', 'card', 'id_card', 'date'];

/** Sends the files, keeps what comes back and says what was done in the words of the program, not of the model. */
async function work(ctx, job, ids, args, { verb, name } = {}) {
  const tool = translatorOf(ctx);
  const files = [];
  for (const one of ids ?? []) {
    const row = await needFile(ctx, one);
    const bytes = await ctx.services.files.bytes(row.id);
    if (!bytes) throw new KapkaError('not_found', 'the bytes are gone', { userMessage: 'Съдържанието на файла вече го няма.' });
    files.push({ row, bytes });
  }
  if (files.reduce((sum, { bytes }) => sum + bytes.length, 0) > 25 * 1024 * 1024) throw bad('the files are too big', 'Файловете са над 25 MB заедно. Дай ги на части.');
  const got = await tool.work({ work: job, files: files.map(({ row, bytes }) => ({ name: row.name, bytes })), args: Object.fromEntries(Object.entries(args).filter(([, value]) => value !== undefined)) }, ctx.signal);
  const untrusted = files.some(({ row }) => row.untrusted === true);
  const made = [];
  for (const [n, file] of got.files.entries()) {
    const own = name ? `${nameFrom(name, 'файл')}${got.files.length > 1 ? ` ${n + 1}` : ''}.${file.ending}` : file.name;
    const row = await ctx.services.files.put(file.bytes, {
      name: own, mime: mimeOf(file.ending) ?? 'application/octet-stream', origin: 'agent', conversation_id: ctx.run.conversation_id, task_id: ctx.run.task_id ?? undefined, untrusted,
    });
    made.push({ row, pages: file.pages });
  }
  const ready = made.length ? `Готово. ${made.slice(0, 40).map(({ row, pages }) => `${row.id}, „${row.name}“, ${size(row.size)}${pages ? `, страници: ${pages}` : ''}`).join('; ')}${made.length > 40 ? ` и още ${made.length - 40}` : ''}.\n` : '';
  return { ok: true, ...longText(`${ready}${got.text}`, 60000), data: { files: made.map(({ row }) => shortFile(row)) }, taint: { untrusted }, ...(made.length && { summary: `${verb} „${cut(files[0]?.row.name ?? made[0].row.name, 120)}“` }) };
}

/** @param {object} spec  `ids(input)` are the files, `args(input)` what goes to the program */
function docTool({ name, description, fields, required = [], job, verb, doing, ids = (input) => input.file_ids, args, reads = false, timeout_ms = 900_000 }) {
  return ownTool({
    name, description, timeout_ms, input_schema: object(fields, required), ...(reads && { returns_private: true }),
    async resolve(input, ctx) {
      const names = [];
      for (const one of ids(input) ?? []) names.push((await needFile(ctx, one)).name);
      return resolved(names.length ? `${doing} ${names.slice(0, 5).map((one) => `„${cut(one, 80)}“`).join(', ')}${names.length > 5 ? ` и още ${names.length - 5}` : ''}` : doing);
    },
    handler: (input, ctx) => {
      const { file_ids: _files, name: own, ...rest } = input;
      return work(ctx, typeof job === 'function' ? job(input) : job, ids(input), args ? args(rest) : rest, { verb, name: own });
    },
  });
}

const fileConvert = docTool({
  name: 'file_convert', job: 'convert', verb: 'Преобразува', doing: 'Преобразува', required: ['file_ids', 'to'],
  description: 'Turn files into another format with the same content: PDF, Word, Excel, CSV, PowerPoint, pictures, text, web page. '
    + 'From PDF (also scanned), photos, Word, Excel, PowerPoint, old Office files, OpenDocument, text, HTML, e-mail (.eml), JSON, XML. Several photos or files into one PDF: to "pdf" with together true. Pages of a PDF as pictures: to "jpg" or "png". to "zip" puts all files in one archive. '
    + 'For another language use file_translate. Returns the ids of the new files.',
  fields: { file_ids: fileIds('The files, in order.'), to: choice('The new format.', ['pdf', 'docx', 'xlsx', 'pptx', 'csv', 'txt', 'md', 'html', 'jpg', 'png', 'webp', 'zip']), together: flag('For PDF: all files in one.'), pages: pagesOf('Only these pages of a PDF'), dpi: int('For pictures: how fine. Default 200.', 50, 400), name: newName },
});

const fileExtract = docTool({
  name: 'file_extract', job: 'inside', verb: 'Извади от', doing: 'Преглежда', required: ['file_ids', 'what'], reads: true,
  description: 'Look what a file is made of, or take a part out of it: facts, text, tables, pictures, contacts, links, notes, attached files. '
    + 'info: pages, size, scanned and blank pages, form fields, electronic signature, passwords, errors in formulas. tables: an Excel file with the tables. contacts: phones, e-mails, accounts. notes: comments and tracked changes. zip: the files of an archive. '
    + 'To understand or answer about the text read it with file_read; sums are for file_totals.',
  fields: { file_ids: fileIds('The files.'), what: choice('What to take out.', ['info', 'text', 'tables', 'pictures', 'contacts', 'links', 'notes', 'attachments', 'zip']), pages: pagesOf('Only for tables of a PDF: these pages') },
});

const fileCompare = docTool({
  name: 'file_compare', job: 'compare', verb: 'Сравни', doing: 'Сравнява', required: ['old_file_id', 'new_file_id'], reads: true, ids: (input) => [input.old_file_id, input.new_file_id], args: () => ({}),
  description: 'Compare two versions of a document or a table and find every difference, word by word or cell by cell. '
    + 'Works with PDF, scans, Word, Excel, text. Returns the list of the differences, a table with all of them and copies where they are marked. Then tell the owner in plain words which of them matter: sums, dates, duties, names.',
  fields: { old_file_id: id('The older file.'), new_file_id: id('The newer file.') },
});

const filePdf = docTool({
  name: 'file_pdf', job: 'pdf', verb: 'Подготви', doing: 'Работи по', required: ['file_ids', 'action'],
  description: 'Put things on the pages of a PDF or prepare it: page numbers, header, stamp, watermark, signature picture, text, marks, size, order. '
    + 'number, header_footer, watermark (text or picture), stamp (text such as "ПЛАТЕНО\\n{date}"), picture (signature, seal or logo: second file is the picture; near = the word beside which it goes), write_text (entries), mark (words), crop, paper, many_on_one, add_blank, drop_blank, compress (kb), grey, reverse, straighten, searchable (text under a scan), flatten, bookmarks (entries, contents), clean, describe, links, repair, split (by), attach, interleave (fronts and backs), letterhead (second file is the sheet). Split by pages, join, turn and replace words: file_change.',
  fields: {
    file_ids: fileIds('The PDF first, then the picture or the other files.', 30),
    action: choice('What to do.', ['number', 'header_footer', 'watermark', 'stamp', 'picture', 'write_text', 'mark', 'crop', 'paper', 'many_on_one', 'add_blank', 'drop_blank', 'compress', 'grey', 'reverse', 'straighten', 'searchable', 'flatten', 'bookmarks', 'clean', 'describe', 'links', 'repair', 'split', 'attach', 'interleave', 'letterhead']),
    pages: pagesOf('Only on these pages'), text: str('The text. {page}, {pages}, {date} and {name} are filled in.', 1000), header: str('Text at the top.', 300), footer: str('Text at the bottom.', 300),
    near: str('Words that stand on the page: the thing goes beside them.', 200), side: choice('On which side of near. Default right.', ['right', 'left', 'above', 'below', 'on']), every: flag('At every place of near, not only the first.'),
    position: choice('Where on the page.', PLACES), color: choice('Colour.', COLORS), size: num('Size of the letters.', 5, 300), width_mm: num('Width of the picture in mm. Default 45.', 3, 300), opacity: num('How strong, 0.03 to 1.', 0.03, 1), angle: num('Turn of the watermark.', -90, 90),
    words: texts('For mark: the words to mark.', 100), how: choice('For mark.', ['highlight', 'underline', 'strikeout', 'box']), note: str('For mark: a note beside it.', 500),
    entries: list('For write_text: near and text. For bookmarks: title and page.', object({ near: str('Words before the place.', 200), text: str('What to write.', 1000), title: str('Title of the bookmark.', 200), page: int('Page.', 1, 2000) }), 200),
    contents: flag('For bookmarks: also a page with contents.'), start: int('First page number.', 0, 100000),
    paper: choice('Size of the paper.', ['a3', 'a4', 'a5', 'letter', 'legal']), way: choice('Direction of the paper.', ['portrait', 'landscape']), mm: num('For crop and paper: the edge in mm.', 0, 200), each: int('Pages on one sheet, or pages in one part.', 1, 500), booklet: flag('For many_on_one: a booklet to fold.'),
    kb: int('For compress: at most so many KB.', 20, 25000), quality: choice('For compress.', ['low', 'medium', 'high']), by: choice('For split.', ['page', 'count', 'bookmark', 'document', 'size']), mb: num('For split by size: at most MB.', 0.1, 25),
    url: str('For links: the address.', 1000), title: str('Title.', 200), author: str('Author.', 200), name: newName,
  },
});

const fileForm = docTool({
  name: 'file_form', job: 'form', verb: 'Попълни', doing: 'Попълва', required: ['file_id'], ids: (input) => [input.file_id], args: ({ file_id: _id, ...rest }) => rest,
  description: 'Fill a PDF form, see its fields, or make fields in a PDF so that others can fill it. '
    + 'With only file_id it lists the fields: do this first. values: {"name of the field": "value"}; for a box yes or no. Write only what the owner said or what stands in their files; leave the signature to the owner. entries makes new fields beside words. A form without fields: file_pdf write_text. A Word sample with {{places}}: file_template.',
  fields: {
    file_id: id('The PDF.'), values: map('The fields and what to write, for example {"Име": "Иван Петров", "Съгласен": true}.'), flatten: flag('After filling it cannot be changed.'),
    entries: list('New fields.', object({ near: str('Words beside which the field goes.', 200), name: str('Name of the field.', 100), kind: choice('Default text.', ['text', 'checkbox', 'choice', 'date']), choices: texts('For choice.', 50) }, ['near']), 200), name: newName,
  },
});

const fileHide = docTool({
  name: 'file_hide', job: 'hide', verb: 'Скри лични данни в', doing: 'Скрива лични данни в', required: ['file_id'], ids: (input) => [input.file_id], args: ({ file_id: _id, ...rest }) => rest,
  description: 'Hide private data in a file for ever, so that it can be shown to others: the words are taken out, not only covered. '
    + 'PDF, scans, photos, Word, Excel, PowerPoint. kinds finds all of a kind by itself; words are names and other words exactly as they stand. Afterwards ask the owner to look at the file before it is sent.',
  fields: { file_id: id('The file.'), kinds: list('What to find by itself: ЕГН, bank accounts, phones and so on.', { type: 'string', enum: PRIVATE }, 8), words: texts('Names, addresses and other words to hide.', 200), pages: pagesOf('Only on these pages of a PDF'), color: choice('Colour of the cover.', ['black', 'white']), name: newName },
});

const fileTable = docTool({
  name: 'file_table', job: 'table', verb: 'Обработи таблицата', doing: 'Работи по таблицата', required: ['file_ids', 'action'], reads: true,
  description: 'Work in an Excel or CSV table, also in one from a PDF: cells, formulas, rows, sorting, filters, sums by group, charts, joining, cleaning. '
    + 'summary: sums by column, across another one, of value, group month or week for dates. join: many tables into one. lookup: adds the columns of the second table by a common column. split_by: a sheet or file for every value. unique, tidy (text to numbers and dates), chart, paint (condition), sheet_work (do), turn. '
    + 'update_cell, set_range, set_formula, clear_range, add_row, delete_row, delete_column, add_total, sort, filter, number_format, replace, add_sheet. The program counts: never count by yourself.',
  fields: {
    file_ids: fileIds('The table, then the others for join and lookup.'),
    action: choice('What to do.', ['summary', 'join', 'lookup', 'split_by', 'unique', 'tidy', 'chart', 'paint', 'sheet_work', 'turn', 'update_cell', 'set_range', 'set_formula', 'clear_range', 'add_row', 'delete_row', 'delete_column', 'add_total', 'sort', 'filter', 'number_format', 'replace', 'add_sheet']),
    sheet: str('Name of the sheet. Default the first.', 100), column: str('Name of the column as in the first row, or its letter.', 200), column2: str('For lookup: the same column in the second table.', 200), columns: texts('For unique: which columns make a row the same.', 50),
    value: { type: ['string', 'number', 'boolean'], description: 'For summary and chart the column with the numbers; for update_cell and filter the value.' }, across: str('For summary: the column that goes across.', 200), how: choice('For summary. Default sum.', ['sum', 'count', 'average', 'min', 'max']), group: choice('For summary by a date.', ['day', 'week', 'month', 'year']),
    cell: str('For example C5.', 20), range: str('For example A2:C10.', 40), formula: str('For example =SUM(C2:C10).', 2000), row: { type: 'array', items: cell, maxItems: 200, description: 'For add_row: the cells in order.' }, rows: table('For set_range and add_sheet: rows of cells.'), index: int('Number of the row.', 1, 1048576),
    find: str('For replace.', 1000), replace: str('For replace.', 1000, 0), descending: flag('For sort: from the biggest.'), format: str('For number_format, for example 0.00 or dd.mm.yyyy.', 60),
    condition: str('For paint: >1000, <0, =платено, duplicates, scale or bars.', 100), color: choice('For paint.', ['red', 'green', 'yellow']), kind: choice('For chart. Default column.', ['column', 'bar', 'line', 'pie']), title: str('Title of the chart.', 200), values: texts('For chart: several columns with numbers.', 6),
    do: choice('For sheet_work.', ['rename', 'copy', 'delete', 'first', 'hide', 'show', 'freeze', 'print', 'values']), new_name: str('For sheet_work: the new name of the sheet.', 31), as_sheets: flag('For join and split_by: every part as a sheet of its own; false for separate files.'), name: newName,
  },
  // names of the program: set_range takes values, a sheet takes its name
  args: ({ new_name: title, rows, values, action, ...rest }) => ({ ...rest, action, ...(title && { name: title }), ...(action === 'set_range' ? { values: rows } : { rows, values }) }),
});

const fileEdit = docTool({
  name: 'file_edit', job: 'edit', verb: 'Поправи', doing: 'Поправя', required: ['file_ids', 'action'],
  description: 'Change a Word or PowerPoint file in its own look: text, tables, pictures, slides, font, margins, contents, tracked changes, comments. '
    + 'Word: replace (find, replace), add_paragraph, add_section (title, paragraphs), add_table (rows), add_row (row, table), delete_paragraph (find), insert_picture (second file, near), layout (font, size, spacing, align, margin_mm, way), header_footer, contents, accept_changes, reject_changes, remove_comments, join (many Word files). '
    + 'PowerPoint: replace, set_slide, add_slide, delete_slide, move_slide. compress makes Word, Excel or PowerPoint smaller. A few words in any file: file_change.',
  fields: {
    file_ids: fileIds('The file, then the picture or the other files.'),
    action: choice('What to do.', ['replace', 'add_paragraph', 'add_section', 'add_table', 'add_row', 'delete_paragraph', 'insert_picture', 'layout', 'header_footer', 'contents', 'accept_changes', 'reject_changes', 'remove_comments', 'join', 'set_slide', 'add_slide', 'delete_slide', 'move_slide', 'compress']),
    find: str('The old words, or words of the paragraph to delete.', 2000), replace: str('The new words.', 5000, 0), title: str('Title of the section or slide.', 300), paragraphs: texts('The new paragraphs.', 200), rows: table('Rows of the new table, the first are the names.'), row: { type: 'array', items: cell, maxItems: 100, description: 'Cells of the new row.' }, table: int('Which table, from 1. Default the last.', 1, 500),
    near: str('For insert_picture: after the paragraph with these words.', 300), width_mm: num('Width of the picture.', 5, 260), font: str('Name of the font.', 60), size: num('Size of the letters.', 6, 96), spacing: num('Between the rows, for example 1.15.', 0.8, 3), align: choice('Alignment.', ['left', 'right', 'center', 'justify']), margin_mm: num('Margins.', 5, 60), way: choice('Direction of the paper.', ['portrait', 'landscape']),
    header: str('Text at the top of every page.', 300), footer: str('Text at the bottom.', 300), page_numbers: flag('Number of the page at the bottom.'), index: int('Number of the slide.', 1, 500), to: int('For move_slide: its new place.', 1, 500), bullets: texts('For a slide: its points.', 20), notes: str('For a slide: notes of the speaker.', 3000), quality: choice('For compress.', ['low', 'medium', 'high']), name: newName,
  },
});

const fileTemplate = docTool({
  name: 'file_template', job: 'template', verb: 'Попълни', doing: 'Попълва образец',
  description: 'Make ready documents from a sample: contract, offer, protocol, or the owner\'s own Word file with places such as {{име}}. '
    + 'Without values it lists the samples or the places in the given file: do this first. With a table (Excel or CSV) as a second file it makes one document for every row, as for invitations, letters and certificates; together puts them all in one PDF. Write only what the owner said or what stands in their files and tell them what stayed empty.',
  fields: { file_ids: fileIds('The owner\'s own sample and, or only, the table with the rows.', 2), template: str('Name of a ready sample, for example договор-за-наем.', 120), values: map('The places and what to write, for example {"наемател": "Иван Петров"}.'), to: choice('Default Word.', ['docx', 'pdf']), together: flag('All in one PDF.'), name: newName },
});

const filePhoto = docTool({
  name: 'file_photo', job: 'photo', verb: 'Обработи снимката', doing: 'Обработва снимка', required: ['action'],
  description: 'Work on photos, make a photo of a paper look scanned, cut, turn, resize, make smaller, lighter, black and white, join, write on it, hide, or make a QR code. '
    + 'scan: cuts the paper out, sets it straight and takes the shadow away. compress (kb), crop (left, top, right, bottom in percent, or shape "1:1"), rotate (angle to the right), light, grey, text, hide (words, kinds), clean (takes out place, date and device), join (way), qr (text or address; for a payment iban, name, amount, reason). It cannot draw new things. Photo to PDF: file_convert. Photo in another language: file_translate.',
  fields: {
    file_ids: fileIds('The photos. None for qr.'), action: choice('What to do.', ['scan', 'crop', 'rotate', 'resize', 'compress', 'light', 'grey', 'text', 'hide', 'clean', 'join', 'qr']),
    width: int('Width in dots.', 8, 12000), height: int('Height in dots.', 8, 12000), left: num('Percent to cut.', 0, 95), top: num('Percent to cut.', 0, 95), right: num('Percent to cut.', 0, 95), bottom: num('Percent to cut.', 0, 95), shape: str('For example 1:1, 4:3, 16:9.', 12),
    angle: num('To the right. Default 90.', -360, 360), mirror: flag('As in a mirror.'), kb: int('At most so many KB.', 5, 25000), brightness: num('100 is as now.', 0, 400), contrast: num('100 is as now.', 0, 400), sharpness: num('100 is as now.', 0, 400), saturation: num('100 is as now.', 0, 400), grey: flag('For scan: without colours.'), two_colours: flag('For grey: only black and white.'),
    text: str('The text on the photo or in the code.', 1000), position: choice('Where.', PLACES), color: choice('Colour.', COLORS), size: num('Size of the letters in dots.', 8, 600), opacity: num('0.05 to 1.', 0.05, 1), words: texts('For hide.', 100), kinds: list('For hide.', { type: 'string', enum: PRIVATE }, 8), way: choice('For join.', ['row', 'column', 'grid']),
    iban: str('For a payment code: the account of who receives.', 40), receiver: str('For a payment code: who receives.', 70), amount: num('In euro.', 0, 999999999), reason: str('For a payment code.', 140), name: newName,
  },
  args: ({ receiver, ...rest }) => ({ ...rest, ...(receiver && { name: receiver }) }),
});

const filePassword = ownTool({
  name: 'file_password',
  description: 'Put a password on a PDF or open a locked one. '
    + 'The owner types the password alone in a window that opens now; you never see it, so never ask for it in the chat and never write one. It opens only with the right password. Word and Excel files: first file_convert to PDF.',
  timeout_ms: 600_000,
  input_schema: object({ file_id: id('The PDF.'), action: choice('lock puts a password, unlock takes it off.', ['lock', 'unlock']), copy: flag('For lock: may the text be copied. Default yes.'), print: flag('For lock: may it be printed. Default yes.') }, ['file_id', 'action']),
  async resolve(input, ctx) {
    const file = await needFile(ctx, input.file_id);
    return resolved(`${input.action === 'lock' ? 'Слага парола на' : 'Отключва'} „${cut(file.name, 160)}“`);
  },
  async handler({ file_id: file, action, ...rest }, ctx) {
    const row = await needFile(ctx, file);
    const password = await translatorOf(ctx).password?.({ action, name: row.name }, ctx.signal);
    if (!password) return { ok: false, text: 'Собственикът не написа парола. Нищо не е променено.' };
    return work(ctx, 'pdf', [file], { ...rest, action, password }, { verb: action === 'lock' ? 'Заключи' : 'Отключи', name: `${bareName(row.name)} (${action === 'lock' ? 'с парола' : 'отключен'})` });
  },
});

/** @type {import('./registry.mjs').ToolSpec[]} */
export const tools = [fileConvert, fileExtract, fileCompare, filePdf, fileForm, fileHide, fileTable, fileEdit, fileTemplate, filePhoto, filePassword];
