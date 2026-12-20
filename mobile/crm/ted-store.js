/* Each save creates a new file and a new row using the authenticated CRM client.
   Only the explicitly selected client receives a document entry. */
(function (w) {
  'use strict';
  const FORMAT = 'ted-contract-v1';
  const MAX_FILE = 2 * 1024 * 1024;
  const keys = ['kind','date','client_id','client','seller_id','seller','prop_id','prop','prop_code','source_document_id'];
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
  function html({title = '', text, header = '', sheet = null}) {
    if (typeof text !== 'string' || typeof title !== 'string' || text.length > 100000 || title.length > 512) {
      throw new Error('Максималната дължина е 100 000 знака за договора и 512 за името.');
    }
    if (text.includes('\0') || title.includes('\0')) throw new Error('В текста има недопустим нулев знак.');
    const img = header ? '<img alt="Шапка" src="' + validHeader(header) + '">' : '';
    let form='', extra='', extraStyle='';
    // Layout metadata contains only slot coordinates and labels. Keep the
    // canonical plain-text representation so older drafts still open safely.
    if(sheet&&w.DocForms&&w.DocForms.text(sheet)===text) {
      form=w.DocForms.markup(sheet);
      extra='<meta name="nd-contract-slots" content="'+escaped(w.DocForms.positions(sheet))+'">';
      extraStyle=w.DocForms.printCSS+'#contract{display:none}';
    }
    return '<!doctype html><html lang="bg"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<meta name="generator" content="' + FORMAT + '"><title>' + escaped(title) + '</title>'+extra+'<style>' + style + extraStyle +
      '</style></head><body>' + img + form + '<div id="contract">' + escaped(text) + '</div></body></html>';
  }
  const folder = m => (m.client_id || m.seller_id ? 'clients/' + (m.client_id || m.seller_id) + '/' : '') + 'contracts/';
  // The deed lives in private CRM storage. No file, attachment path or signed
  // link is inserted into the HTML, the printable copy or the client document.
  const MAX_DEED=25*1024*1024;
  const deedTypes={pdf:'application/pdf',jpg:'image/jpeg',png:'image/png',webp:'image/webp',
    heic:'image/heic',heif:'image/heif',avif:'image/avif'};
  const deedPath=/^((?:clients\/[a-zA-Z0-9_-]{1,128}\/)?contracts\/)\d{13}-ted-[a-zA-Z0-9_-]{1,128}-deed\.(pdf|jpg|png|webp|heic|heif|avif)$/;
  const deedName=(name,ext)=>(String(name||'').replace(/\.[^.]*$/,'')
    .replace(/[\\/:*?"<>|\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'-').trim().slice(0,120)
    .replace(/^\.*$/,'')||'Нотариален акт')+'.'+ext;
  async function validateDeed(file) {
    if(!(file instanceof File)||!file.size)throw Error('Избери непразен файл за нотариалния акт.');
    if(file.size>MAX_DEED)throw Error('Нотариалният акт е над 25 MB.');
    const ext=(/\.([a-z0-9]+)$/i.exec(file.name)?.[1]||'').toLowerCase().replace(/^jpeg$/,'jpg');
    const mime=file.type.toLowerCase().replace(/^image\/jpg$/,'image/jpeg');
    const sig=String.fromCharCode(...new Uint8Array(await file.slice(0,40).arrayBuffer()));
    const brands=sig.slice(4,8)==='ftyp'?sig.slice(8):'';
    const valid=Object.hasOwn(deedTypes,ext)&&({
      pdf:/^%PDF-\d\.\d/.test(sig), jpg:sig.startsWith('\xff\xd8\xff'),
      png:sig.startsWith('\x89PNG\r\n\x1a\n'), webp:sig.startsWith('RIFF')&&sig.slice(8,12)==='WEBP',
      heic:/heic|heix|heim|heis|hevc|hevx|hevm|hevs/.test(brands),
      heif:/mif1|msf1|heic|heix/.test(brands), avif:/avif|avis/.test(brands)
    })[ext];
    if(!valid||mime&&mime!=='application/octet-stream'&&mime!==deedTypes[ext]&&
       !(/^hei[cf]$/.test(ext)&&/^image\/hei[cf]$/.test(mime)))
      throw Error('Избери нотариален акт в PDF, JPG, PNG, WebP, HEIC, HEIF или AVIF.');
    return new File([file],deedName(file.name,ext),{type:deedTypes[ext],lastModified:file.lastModified});
  }
  function deedReference(value,scope) {
    const match=typeof value?.path==='string'&&value.path.match(deedPath);
    if(!match||match[1]!==scope||deedTypes[match[2]]!==value.mime||!Number.isSafeInteger(value.size)||
       value.size<1||value.size>MAX_DEED||typeof value.name!=='string')
      throw Error('Невалидна връзка към нотариалния акт. Прикачи го отново за избрания клиент.');
    return {path:value.path,name:deedName(value.name,match[2]),mime:value.mime,size:value.size};
  }
  function supported(r) {
    try {
      if (!r || r.editor !== FORMAT || !idOf(r.id) || typeof r.path !== 'string') return false;
      const prefix = folder(context(r));
      return r.path.startsWith(prefix) && /^\d{13}-ted-[a-zA-Z0-9_-]+\.html$/.test(r.path.slice(prefix.length))
        && r.path.endsWith('-ted-' + r.id + '.html');
    } catch (_) { return false; }
  }
  async function save({title, text, header = '', meta = {}, parentId = '', sheet = null, deed = null}) {
    const D = w.ND;
    await D.ready();
    const m = context(meta), id = idOf(D.newId()), now = new Date();
    title = title || 'Нов договор';
    const name = title.replace(/[\\/:*?"<>|\x00-\x1F]+/g, '-').slice(0, 110) + '.html';
    const file = new File([html({title,text,header,sheet})], name, {type:'text/html'});
    if (file.size > MAX_FILE) throw new Error('Файлът е твърде голям. Изберете по-малка шапка.');
    const row = {...m, id, editor:FORMAT, parentId:idOf(parentId), title, at:now.toISOString(),
      date:m.date || now.toLocaleDateString('sv-SE'), kind:m.kind || 'custom',
      path:folder(m) + now.getTime() + '-ted-' + id + '.html',
      document_id:'', fields:{}, by:(D.user && D.user.email) || ''};
    if (!supported(row) || id === row.parentId) failed();
    let upload=null;
    if(deed!=null) {
      if(row.kind!=='pre'||sheet&&sheet.kind!=='pre')throw Error('Нотариален акт се прикачва само към предварителен договор.');
      if(deed instanceof File){
        upload=await validateDeed(deed);
        const path=row.path.slice(0,-5)+'-deed.'+ext(upload);
        row.fields.deed=deedReference({path,name:upload.name,mime:upload.type,size:upload.size},folder(m));
      }else row.fields.deed=deedReference(deed,folder(m));
    }
    await D.upload(row.path, file);
    if(upload){
      try { await D.upload(row.fields.deed.path,upload); }
      catch (_) {
        // No registry write has started. Only this version's newly allocated
        // paths are eligible for cleanup, never a previous version's files.
        await Promise.allSettled([row.path,row.fields.deed.path].map(async path=>D.removeFile(path)));
        throw Error('Нотариалният акт не се качи. Договорът не е записан в регистъра. Опитай отново.');
      }
    }
    try { await D.put('contracts', row); }
    catch (_) {
      // Upsert errors can also mean the response was lost. Never delete a possibly referenced file.
      throw new Error('Файлът е качен, но няма потвърждение от регистъра. Проверете списъка преди повторен запис.');
    }
    if (m.client_id || m.seller_id) {
      let doc;
      try {
        doc = await D.put('documents', {client_id:m.client_id || m.seller_id, client:m.client_id ? m.client : m.seller,
          name, folder:section(row)==='receipts'?'Разписки':'Договори', path:row.path, mime:file.type, size:file.size, at:row.at});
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

  async function loadEditor(row) {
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
    const head = /<body>(?:<img alt="Шапка" src="([^"]+)">)?/.exec(src);
    const b = /<div id="contract">([^<]*)<\/div><\/body><\/html>$/.exec(src);
    if (!t || !b || !head) failed();
    const text=decoded(b[1]), slots=/<meta name="nd-contract-slots" content="([^"]+)">/.exec(src);
    const sheet=slots&&w.DocForms?.restore(text,decoded(slots[1]));
    const saved={title:decoded(t[1]),text,sheet,header:validHeader(head[1]),meta:context(row),parentId:row.id};
    if(row.kind==='pre')saved.deed=row.fields?.deed==null?null:deedReference(row.fields.deed,folder(saved.meta));
    return saved;
  }
  function section(r) {
    if (/^(deposit|deposit-rent|receipt)$/.test(r.kind)||/^разписк/i.test(r.folder||'')) return 'receipts';
    if (/^(Преводи?|Легализиран превод|Оригинали за превод|ab_apost|fa_apost|s_poa_tr)$/i.test(r.folder||'')) return 'translations';
    if (/^receipts?$/i.test(r.folder||'')||/(?:^|[^\p{L}])(?:разписк[аи]|receipt)(?![\p{L}])/iu.test(String(r.title||r.name||''))) return 'receipts';
    return 'contracts';
  }
  async function records(table) {
    const all=[], page=300;let offset=0;
    for(;;) {
      const {data,error}=await w.ND.sb().from(table).select('id,data,created_at').order('created_at',{ascending:false}).order('id').range(offset,offset+page-1);
      if(error)throw Error('Неуспешно зареждане на документите.');
      for(const row of data)all.push({...row.data,id:row.id,_created:row.created_at});
      if(data.length<page)break;offset+=data.length;
    }
    return all;
  }
  function combine(contracts,docs){
    const paths=new Set(),ids=new Set(),seen=new Set(),rows=[];
    const append=(row,source)=>{
      const key=source+'-'+row.id;
      if(seen.has(key)||row.path&&paths.has(row.path))return;
      seen.add(key);if(row.path)paths.add(row.path);
      if(row.document_id)ids.add(row.document_id);
      const title=String(row.title||row.name||'Без заглавие').replace(/\.(?:html?|pdf|docx?|txt|jpe?g|png)$/i,'');
      rows.push({...row,key,source,title,at:row.at||row._created||row.date||'',section:section(row)});
    };
    contracts.forEach(r=>append(r,'contract'));
    docs.forEach(r=>{
      if(!r.path||ids.has(r.id))return;
      const category=/^(Договори?|Разписк[аи]|Преводи?|Легализиран превод|Оригинали за превод|ab_apost|fa_apost|s_poa_tr|contracts?|receipts?|prelim|s_lease)$/i.test(r.folder||'');
      const named=/(?:^|[^\p{L}])(?:договор(?:и|ът|а)?|анекс(?:и)?|разписк[аи]|contract|receipt)(?![\p{L}])/iu.test(r.name||'');
      if(!category&&!named)return;
      append({...r,document_id:r.id},'document');
    });
    return rows.sort((a,b)=>String(b.at).localeCompare(String(a.at)));
  }
  async function archive(){
    await w.ND.ready();
    const [contracts,docs]=await Promise.all([records('nd_contracts'),records('nd_documents')]);
    return {rows:combine(contracts,docs),docs};
  }
  async function list(scope='contracts'){
    const {rows}=await archive();return rows.filter(r=>r.section===scope);
  }
  function ext(row) {
    const match=/\.([a-z0-9]{2,6})$/i.exec(row.path||'')||/\.([a-z0-9]{2,6})$/i.exec(row.name||'');
    return match?match[1].toLowerCase():({'application/pdf':'pdf','text/html':'html','text/plain':'txt','image/png':'png','image/jpeg':'jpg'})[row.mime]||'';
  }
  async function original(row){
    if(!row.path||row.path.includes('..')||/^(?:\w+:|\/)/.test(row.path))throw Error('Липсва файл за този запис.');
    await w.ND.ready();
    const signed=await w.ND.fileUrl(row.path);
    if(!signed||!/^https:\/\//i.test(signed))throw Error('Файлът не е достъпен.');
    const res=await fetch(signed,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
    if(!res.ok)throw Error('Файлът не се зареди. Проверете достъпа си.');
    if(Number(res.headers.get('content-length'))>52428800)throw Error('Файлът е над 50 MB.');
    const match=row.path.match(deedPath);
    if(match){
      const ref=deedReference(row,match[1]);
      const blob=await res.blob();
      if(blob.size!==ref.size)throw Error('Размерът на нотариалния акт не съвпада със записа.');
      return validateDeed(new File([blob],ref.name,{type:ref.mime}));
    }
    return res.blob();
  }
  // Inert template only. External markup is never attached to the live page.
  function bodyText(markup){
    if(markup.length>MAX_FILE)failed();
    const t=document.createElement('template');t.innerHTML=markup;
    const root=t.content;
    root.querySelectorAll('style,title,link,meta,script,svg,iframe,object,embed,noscript,.lg,template').forEach(el=>el.remove());
    root.querySelectorAll('br').forEach(el=>el.replaceWith('\n'));
    const direct=root.querySelector('#contract');
    if(direct)return direct.textContent;
    for(const node of root.querySelectorAll('p,h1,h2,h3,h4,li,tr,div,section,td,th')){
      if(node.classList.contains('ln'))node.append('_______________');
      node.after(node.matches('td,th')?'   ':'\n');
    }
    return (root.textContent||'').replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
  }
  async function load(row,blob){
    if(supported(row))return loadEditor(row);
    const type=ext(row);
    const f=blob||await original(row);
    const text=type==='html'||type==='htm'?bodyText(await f.text()):await w.TedFiles.read(new File([f],'document.'+type,{type:f.type}));
    if(!text.trim())throw Error('Документът няма четим текст.');
    const m=context({...row,source_document_id:row.source==='document'?row.id:row.source_document_id||'',kind:row.kind||(section(row)==='receipts'?'receipt':'custom')});
    return {title:row.title||row.name||'',text,header:'',meta:m,parentId:row.source==='document'?'':idOf(row.id)};
  }
  w.TedStore = Object.freeze({save,list,load,html,archive,combine,section,ext,original,supported,validateDeed});
})(window);
