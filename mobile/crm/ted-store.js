/* Each save creates a new file and a new row using the authenticated CRM client.
   Only the explicitly selected client receives a document entry. */
(function (w) {
  'use strict';
  const FORMAT = 'ted-contract-v1';
  const MAX_FILE = 2 * 1024 * 1024;
  const keys = ['kind','date','client_id','client','seller_id','seller','prop_id','prop','prop_code'];
  const entities = {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;', '\r':'&#13;'};
  const escaped = s => s.replace(/[&<>"'\r]/g, c => entities[c]);
  const decoded = s => s.replace(/&(?:amp|lt|gt|quot|#39|#13);/g, a =>
    ({'&amp;':'&', '&lt;':'<', '&gt;':'>', '&quot;':'"', '&#39;':"'", '&#13;':'\r'})[a]);
  const failed = () => { throw new Error('Файлът не е валиден договор от редактора.'); };
  function idOf(v) {
    if (v == null || v === '' || v === '@manual') return '';
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(String(v))) failed();
    return String(v);
  }
  function context(raw = {}) {
    const m = {};
    for (const k of keys) {
      m[k] = k.endsWith('_id') ? idOf(raw[k]) : String(raw[k] == null ? '' : raw[k]);
    }
    return m;
  }
  function validHeader(src) {
    if (!src) return '';
    if (typeof src !== 'string' || src.length > 500000 ||
        !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(src)) failed();
    const [mime, data] = src.split(',');
    const magic = atob(data.slice(0, 16));
    if (data.length % 4 || !(mime.includes('/jpeg') ? magic.startsWith('\xff\xd8\xff') :
        mime.includes('/png') ? magic.startsWith('\x89PNG\r\n\x1a\n') :
        magic.startsWith('RIFF') && magic.slice(8,12) === 'WEBP')) failed();
    return src;
  }
  const style = [
    '@page{size:A4;margin:16mm 18mm 19mm}',
    'html{background:#eee9e4}body{box-sizing:border-box;margin:14px auto;max-width:210mm;padding:16mm 18mm 19mm;min-height:297mm;background:white;color:#191415;font:12pt/1.5 "Times New Roman",Times,serif}',
    'img{display:block;width:100%;height:auto;max-height:45mm;object-fit:contain;object-position:center top;margin:0 auto 6mm;break-inside:avoid;break-after:avoid}',
    '#contract{white-space:pre-wrap;white-space:break-spaces;overflow-wrap:anywhere;tab-size:4;orphans:2;widows:2}',
    '@media screen and (max-width:640px){body{margin:0;padding:16px}}',
    '@media print{html{background:white}body{max-width:none;min-height:0;margin:0;padding:0}}'
  ].join('');
  function html({title = '', text, header = ''}) {
    if (typeof text !== 'string' || typeof title !== 'string' || text.length > 100000 || title.length > 512) {
      throw new Error('Максималната дължина е 100 000 знака за договора и 512 за името.');
    }
    if (text.includes('\0') || title.includes('\0')) throw new Error('В текста има недопустим нулев знак.');
    const img = header ? '<img alt="Шапка" src="' + validHeader(header) + '">' : '';
    return '<!doctype html><html lang="bg"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<meta name="generator" content="' + FORMAT + '"><title>' + escaped(title) + '</title><style>' + style +
      '</style></head><body>' + img + '<div id="contract">' + escaped(text) + '</div></body></html>';
  }
  const folder = m => (m.client_id || m.seller_id ? 'clients/' + (m.client_id || m.seller_id) + '/' : '') + 'contracts/';
  function supported(r) {
    try {
      if (!r || r.editor !== FORMAT || !idOf(r.id) || typeof r.path !== 'string') return false;
      const prefix = folder(context(r));
      return r.path.startsWith(prefix) && /^\d{13}-ted-[a-zA-Z0-9_-]+\.html$/.test(r.path.slice(prefix.length))
        && r.path.endsWith('-ted-' + r.id + '.html');
    } catch (_) { return false; }
  }
  async function save({title, text, header = '', meta = {}, parentId = ''}) {
    const D = w.ND;
    await D.ready();
    const m = context(meta), id = idOf(D.newId()), now = new Date();
    title = title || 'Нов договор';
    const name = title.replace(/[\\/:*?"<>|\x00-\x1F]+/g, '-').slice(0, 110) + '.html';
    const file = new File([html({title,text,header})], name, {type:'text/html'});
    if (file.size > MAX_FILE) throw new Error('Файлът е твърде голям. Изберете по-малка шапка.');
    const row = {...m, id, editor:FORMAT, parentId:idOf(parentId), title, at:now.toISOString(),
      date:m.date || now.toLocaleDateString('sv-SE'), kind:m.kind || 'custom',
      path:folder(m) + now.getTime() + '-ted-' + id + '.html',
      document_id:'', fields:{}, by:(D.user && D.user.email) || ''};
    if (!supported(row) || id === row.parentId) failed();
    await D.upload(row.path, file);
    try { await D.put('contracts', row); }
    catch (_) {
      // Upsert errors can also mean the response was lost. Never delete a possibly referenced file.
      throw new Error('Файлът е качен, но няма потвърждение от регистъра. Проверете списъка преди повторен запис.');
    }
    if (m.client_id || m.seller_id) {
      let doc;
      try {
        doc = await D.put('documents', {client_id:m.client_id || m.seller_id, client:m.client_id ? m.client : m.seller,
          name, folder:'Договори', path:row.path, mime:file.type, size:file.size, at:row.at});
      } catch (_) {
        return {...row, warning:'Запазено в регистъра. Няма потвърждение за добавяне към документите на клиента.'};
      }
      row.document_id = doc.id;
      try { await D.put('contracts', row); }
      catch (_) {
        return {...row, warning:'Договорът е в регистъра и при клиента. Връзката между записите не е потвърдена.'};
      }
    }
    return row;
  }
  async function list() {
    await w.ND.ready();
    return (await w.ND.load('contracts')).filter(supported).sort((a,b) => String(b.at).localeCompare(String(a.at)));
  }
  async function load(row) {
    if (!supported(row)) failed();
    const D = w.ND;
    await D.ready();
    const signed = await D.fileUrl(row.path);
    if (!signed || !/^https:\/\//i.test(signed)) throw new Error('Няма достъп до избрания файл.');
    const response = await fetch(signed, {cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer'});
    if (!response.ok) throw new Error('Договорът не се зареди. Опитайте отново.');
    if (Number(response.headers.get('content-length')) > MAX_FILE) failed();
    const src = await response.text();
    if (src.length > MAX_FILE) failed();
    // Read only literal text and the raster source. Never insert or execute remotely supplied HTML.
    const t = /<title>([^<]*)<\/title>/.exec(src);
    const b = /<body>(?:<img alt="Шапка" src="([^"]+)">)?<div id="contract">([^<]*)<\/div><\/body><\/html>$/.exec(src);
    if (!t || !b) failed();
    return {title:decoded(t[1]), text:decoded(b[2]), header:validHeader(b[1]), meta:context(row), parentId:row.id};
  }
  w.TedStore = Object.freeze({save,list,load,html});
})(window);
