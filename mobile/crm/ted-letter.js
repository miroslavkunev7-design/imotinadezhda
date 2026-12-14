/* Local file helpers for the contract editor. Only the pinned PDF.js program is fetched.
   Source files, filenames and decoded pages never leave this module via a network call. */
(function (w) {
  'use strict';
  const MB = 1024 * 1024, textLimit = 240000, photoLimit = 50000000;
  const fail = message => { throw new Error(message); };
  const incorrect = 'Файлът не може да се прочете. Избери оригиналния документ или го запази като PDF.';
  function typeOf(file) {
    if (!file || !file.size) fail('Файлът е празен. Избери друг файл.');
    if (file.size > 20 * MB) fail('Избери файл с размер до 20 MB.');
    const n = (file.name || '').toLowerCase(), t = file.type || '';
    if (n.endsWith('.pdf') || t === 'application/pdf') return 'pdf';
    if (n.endsWith('.docx') || t.endsWith('wordprocessingml.document')) return 'docx';
    if (n.endsWith('.doc')) fail('Запази документа от Word като DOCX или PDF и опитай отново.');
    if (/\.(txt|csv|md)$/.test(n) || /^text\/(plain|csv|markdown)$/.test(t)) return 'txt';
    if (/\.(jpe?g|png|webp|heic|heif|avif|gif|bmp)$/.test(n) ||
        /^image\/(jpeg|png|webp|heic|heif|avif|gif|bmp)$/.test(t)) return 'image';
    fail('Избери снимка, PDF, DOCX или текстов файл.');
  }
  function limit(s) {
    if (s.length > textLimit) fail('Документът е прекалено дълъг. Избери откъс до 240 000 знака.');
    return s;
  }
  function decode(bytes) {
    const enc = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le' :
                bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8';
    try { return new TextDecoder(enc, {fatal:true}).decode(bytes); }
    catch (_) { return new TextDecoder('windows-1251').decode(bytes); }
  }
  function canvas(width, height) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(width)); c.height = Math.max(1, Math.round(height));
    const g = c.getContext('2d');
    if (!g) fail('Липсва памет за изображението. Опитай с по-малък файл.');
    g.fillStyle = '#fff'; g.fillRect(0,0,c.width,c.height);
    return c;
  }
  async function image(blob) {
    let source;
    if (w.createImageBitmap) {
      try { source = await w.createImageBitmap(blob, {imageOrientation:'from-image'}); }
      catch (_) { /* Safari may support a particular photo format only in HTMLImageElement. */ }
    }
    if (!source) {
      const url = URL.createObjectURL(blob);
      try {
        source = new Image();
        source.src = url;
        await source.decode();
      } catch (_) { fail('Не мога да отворя снимката. Използвай JPG, PNG или WebP.'); }
      finally { URL.revokeObjectURL(url); }
    }
    if (!source.width || !source.height || source.width * source.height > photoLimit) {
      if (source.close) source.close();
      fail('Снимката е твърде голяма или нечетлива. Избери по-малко изображение.');
    }
    return source;
  }
  // Draw only the selected fraction from the top, retaining the proportions of the visible area.
  function encode(source, percent, isCard=false) {
    const width = source.width, h = Math.max(1, Math.round(source.height * percent / 100));
    let scale = Math.min(1, 1800 / width, 1800 / h);
    for (let n = 0; n < 5; n++) {
      const c = canvas(width * scale, h * scale), g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(source,0,0,width,h,0,0,c.width,c.height);
      const data = c.toDataURL('image/jpeg', n === 0 ? 0.94 : 0.87);
      c.width = c.height = 1;
      if (data.startsWith('data:image/jpeg;base64,') && data.length <= (isCard?1400000:320000)) return data;
      scale *= 0.72;
    }
    fail(isCard?'Избери по-малка снимка на картата.':'Шапката е твърде голяма. Избери по-малка част от изображението.');
  }

  // Browser-native, bounded ZIP reads. Only requested Word XML parts and embedded images are expanded.
  async function word(file) {
    const bytes = new Uint8Array(await file.arrayBuffer()), v = new DataView(bytes.buffer);
    function u16(i) { return v.getUint16(i, true); }
    function u32(i) { return v.getUint32(i, true); }
    const files = new Map(), safe = () => fail('DOCX файлът е повреден, защитен или прекалено голям. Опитай с PDF.');
    let start = bytes.length - 22, total = 0;
    for (; start >= Math.max(0,bytes.length-65557); start--) {
      if (u32(start) === 0x06054b50 && start + 22 + u16(start+20) === bytes.length) break;
    }
    if (start < Math.max(0,bytes.length-65557) || u16(start+10) > 4000) safe();
    let p = u32(start+16);
    for (let i=0; i<u16(start+10); i++) {
      if (p+46 > start || u32(p) !== 0x02014b50) safe();
      const namesize=u16(p+28), name=decode(bytes.subarray(p+46,p+46+namesize));
      files.set(name,p);
      p += 46+namesize+u16(p+30)+u16(p+32);
    }
    async function part(path, cap) {
      const pos=files.get(path);
      if (pos == null || (u16(pos+8)&1)) safe();
      const offset=u32(pos+42), method=u16(pos+10), size=u32(pos+24);
      if (offset+30 > start || u32(offset)!==0x04034b50 || size>cap || (total+=size)>30*MB) safe();
      const a=offset+30+u16(offset+26)+u16(offset+28), b=a+u32(pos+20);
      if (b>start) safe();
      const data=bytes.subarray(a,b);
      if (method === 0 && data.length===size) return data;
      if (method !== 8) safe();
      let ds;
      try { ds=new DecompressionStream('deflate-raw'); }
      catch (_) { fail('За DOCX обнови браузъра или използвай PDF.'); }
      const reader = new Blob([data]).stream().pipeThrough(ds).getReader(), out = new Uint8Array(size);
      let count=0;
      try {
        for (;;) {
          const {value,done}=await reader.read();
          if (done) break;
          if (count+value.length>size) safe();
          out.set(value,count); count+=value.length;
        }
      } catch (_) { await reader.cancel().catch(()=>{}); safe(); }
      if (count!==size) safe();
      return out;
    }
    async function xml(path) {
      const raw=decode(await part(path, 6*MB));
      if (/<!DOCTYPE|<!ENTITY/i.test(raw)) safe();
      const doc=new DOMParser().parseFromString(raw,'application/xml');
      if (doc.getElementsByTagName('parsererror').length) safe();
      return doc;
    }
    return {files,part,xml};
  }
  const elements = (doc, key) => Array.from(doc.getElementsByTagNameNS('*',key));
  function paragraphs(doc) {
    return elements(doc,'p').map(p => elements(p,'*').map(el => {
      switch (el.localName) {
        case 't': return el.textContent;
        case 'tab': return '\t';
        case 'br': case 'cr': return '\n';
        default: return '';
      }
    }).join(''));
  }
  async function wordHead(file) {
    const {files,part,xml}=await word(file);
    const heads=Array.from(files.keys()).filter(n=>/^word\/header\d*\.xml$/.test(n));
    const toPDF='За точно оформление на шапката запази първата страница като PDF и я прикачи.';
    // Word drawings are referenced by the relationship table of their own header, never by remote URLs.
    for (const path of [...heads,'word/document.xml']) {
      const doc=await xml(path), body=path==='word/document.xml';
      const text=body ? [] : paragraphs(doc).join('\n').trim().split('\n').filter(Boolean);
      // Never pick a signature or unrelated image from somewhere inside the document.
      const area=body?elements(doc,'p').find(p=>elements(p,'blip').length||elements(p,'t').some(t=>t.textContent.trim())):doc;
      if (!area || (body && elements(area,'t').some(t=>t.textContent.trim()))) continue;
      const refs=elements(area,'blip').map(e=>e.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','embed') || e.getAttribute('r:embed')).filter(Boolean);
      if (!refs.length && !text.length) continue;
      if (refs.length>1 || text.length>10) fail(toPDF);
      let src;
      if (refs.length) {
        const rel=await xml('word/_rels/'+path.slice(5)+'.rels');
        const link=elements(rel,'Relationship').find(e=>e.getAttribute('Id')===refs[0] && e.getAttribute('TargetMode')!=='External');
        if (!link) fail(toPDF);
        const target=link.getAttribute('Target').replace(/^\/word\//,'');
        if (!/^media\/[\w.-]+\.(?:png|jpe?g|webp|gif|bmp)$/i.test(target)) fail(toPDF);
        src=await image(new Blob([await part('word/'+target,16*MB)]));
        if (!text.length) return src;
      }
      // A simple Word text header gets a neutral print layout. PDF preserves typography and positioning.
      try {
        const ratio=src?Math.min(1,1600/src.width,260/src.height):0, h=src?Math.round(src.height*ratio):0;
        const c=canvas(1600,h+text.length*46+24), g=c.getContext('2d');
        if (src) g.drawImage(src,(1600-src.width*ratio)/2,0,src.width*ratio,h);
        g.fillStyle='#1d1517'; g.textAlign='center'; g.font='32px serif';
        text.forEach((s,i)=>{ if (g.measureText(s).width>1570) fail(toPDF); g.fillText(s,800,h+40+i*46); });
        return c;
      } finally { if (src && src.close) src.close(); }
    }
    fail('В DOCX липсва шапка или изображение. '+toPDF);
  }

  let reader;
  async function pdfLib() {
    // The local module and worker are executed only after verifying the two npm build hashes.
    async function load(name,sha) {
      const path='pdfjs-dist@5.6.205/legacy/build/'+name+'.min.mjs';
      for (const host of ['https://cdn.jsdelivr.net/npm/','https://unpkg.com/']) {
        const ctrl=new AbortController(), timer=setTimeout(()=>ctrl.abort(),18000);
        try {
          const res=await fetch(host+path,{credentials:'omit',referrerPolicy:'no-referrer',signal:ctrl.signal,integrity:'sha384-'+sha});
          if (res.ok) return new Blob([await res.arrayBuffer()],{type:'text/javascript'});
        } catch (_) { /* Both mirrors must supply exactly the same integrity-checked bytes. */ }
        finally { clearTimeout(timer); }
      }
      throw new Error();
    }
    if (!reader) reader=Promise.all([
      load('pdf','6zU5bB1wEqUZzeK01BDZ2dc5AOrAbcMxbx0gu7x6eWz9+hNR0VYhfWaI/AkN+F++'),
      load('pdf.worker','QGrM6l+AboyGtbJadvQyoqHfn1ZWsw9wVXdUeqpGwaUGgXwageydCHusHcD4no2i')
    ]).then(async ([lib,worker])=>{
      const url=URL.createObjectURL(lib);
      try {
        const api=await import(url);
        api.GlobalWorkerOptions.workerSrc=URL.createObjectURL(worker);
        return api;
      } finally { URL.revokeObjectURL(url); }
    }).catch(()=>{ reader=null; fail('PDF четецът не се зареди. Провери връзката или използвай снимка за шапката.'); });
    return reader;
  }
  async function pdf(file, render, percent) {
    const lib=await pdfLib();
    const task=lib.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,maxImageSize:photoLimit,enableXfa:false,useWasm:false});
    try {
      const doc=await task.promise;
      if (render) {
        const pg=await doc.getPage(1), unit=pg.getViewport({scale:1});
        const viewport=pg.getViewport({scale:Math.min(1800/unit.width,3300/unit.height)});
        const c=canvas(viewport.width,viewport.height);
        try {
          await pg.render({canvasContext:c.getContext('2d'),viewport}).promise;
          return encode(c,percent??(c.width>=2*c.height?100:20));
        } finally { c.width=c.height=1; }
      }
      if (doc.numPages>80) fail('Избери PDF с до 80 страници.');
      let text='';
      for (let i=1;i<=doc.numPages;i++) {
        const pg=await doc.getPage(i), content=await pg.getTextContent();
        let line='';
        for (const item of content.items) {
          if (typeof item.str!=='string') continue;
          line+=item.str+(item.hasEOL?'\n':'');
        }
        text=limit(text+(i>1?'\n':'')+line);
        pg.cleanup();
      }
      return text;
    } catch (e) {
      if (e.name==='PasswordException') fail('Документът е защитен с парола. Избери незаключен PDF.');
      if (e.message && /^[А-Я]/.test(e.message)) throw e;
      fail('PDF документът не може да се прочете. Запази го отново като PDF или избери друг файл.');
    } finally { await task.destroy().catch(()=>{}); }
  }
  async function header(file,options={}) {
    const type=typeOf(file), percent=options.percent==null?undefined:Number(options.percent);
    if (percent!=null && (!Number.isFinite(percent)||percent<1||percent>100)) fail('За шапката избери между 1 и 100 процента от височината.');
    if (type==='pdf') return pdf(file,true,percent);
    if (type==='txt') fail('За шапка избери снимка, PDF или DOCX.');
    const src=type==='docx'?await wordHead(file):await image(file);
    try { return encode(src,percent??100,options.card===true); }
    finally { if (src.close) src.close(); }
  }
  async function read(file) {
    const type=typeOf(file);
    let s;
    if (type==='pdf') s=await pdf(file,false);
    else if (type==='docx') s=paragraphs(await (await word(file)).xml('word/document.xml')).join('\n');
    else if (type==='txt') s=decode(new Uint8Array(await file.arrayBuffer()));
    else fail('За разчитане на текст избери TXT, DOCX или PDF с текст.');
    if (!s.trim()) fail('Липсва четим текст. При сканиран документ копирай текста или използвай файл с разпознат текст.');
    if (s.includes('\u0000')) fail(incorrect);
    return limit(s);
  }
  w.TedFiles=Object.freeze({header,read,pdfLib,word,image,decode});
})(window);
