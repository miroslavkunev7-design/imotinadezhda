/* Per-page local import. Only pinned libraries and language packs are requested.
   Neither document bytes nor their names are passed to fetch. */
type IntakeOptions = {lang?:string, maxPages?:number, progress?:(message:string)=>void, signal?:AbortSignal}
type IntakeResult = {pages:string[], estimated:boolean, warning?:string}
;(function(w:any){
'use strict';
const maxPages=400, maxChars=4000000, MB=1024*1024;
const languages:Record<string,string>={nl:'nld',bg:'bul',en:'eng',de:'deu',fr:'fra',es:'spa',it:'ita',tr:'tur',ru:'rus',uk:'ukr',el:'ell',ro:'ron',pl:'pol',pt:'por',cs:'ces',sr:'srp',mk:'mkd',ar:'ara',hu:'hun',sv:'swe',da:'dan',no:'nor',hr:'hrv',zh:'chi_sim'};
function fail(message:string):never {throw new Error(message)}
function check(signal?:AbortSignal){if(signal?.aborted)throw new DOMException('Четенето е прекратено.','AbortError')}
function validate(text:string){
 if(text.length>maxChars)fail('Раздели документа на части до 4 000 000 знака.');
 if(text.includes('\0'))fail('Файлът съдържа невалиден текст.');
 return text.replace(/\r\n?/g,'\n').trim();
}
function pagesLimit(n:number,remaining=maxPages){
 if(n<1||n>maxPages)fail('Избери документ с до 400 страници.');
 if(n>remaining)fail('Общият брой надхвърля 400 страници. Раздели файловете на няколко групи.');
}
// TXT and DOCX have no reliable fixed layout. Keep explicit page breaks and
// estimate any further overflows. Do not lose characters at soft boundaries.
function flow(raw:string){
 const result:string[]=[];
 for(let block of validate(raw).split('\f')){
  while(block.length>2400){
   let end=block.lastIndexOf('\n',2400);
   if(end<1500)end=block.lastIndexOf(' ',2400);
   if(end<1500)end=/[\uD800-\uDBFF]/.test(block[2399])?2399:2400;
   result.push(block.slice(0,end).trim());
   pagesLimit(result.length);
   block=block.slice(end).trimStart();
  }
  result.push(block.trim());pagesLimit(result.length);
 }
 if(!result.some(Boolean))fail('Не е намерен текст. За сканиран документ избери PDF или снимка.');
 return result;
}
async function fromWord(file:File){
 const zip=await w.TedFiles.word(file),doc=await zip.xml('word/document.xml');
 const order=doc.createTreeWalker(doc,1,{acceptNode:(n:any)=>['del','moveFrom','fallback'].includes(n.localName.toLowerCase())?2:1});
 let raw='',boundary='',images=false;
 const br=(type:string)=>{
  // A rendered marker directly next to a manual page break is not a second page.
  if((!boundary||boundary===type)&&!(type==='before'&&!raw.trim()))raw+='\f';
  boundary=type;
 };
 for(let el:any=order.nextNode();el;el=order.nextNode()){
  const attr=(name:string)=>el.getAttributeNS(el.namespaceURI,name)||el.getAttribute('w:'+name)||el.getAttribute(name);
  if(el.localName==='blip'||el.localName==='imagedata')images=true;
  if(el.prefix&&el.prefix!=='w'&&!el.namespaceURI?.includes('wordprocessingml'))continue;
  switch(el.localName){
   case 'p': if(raw)raw+='\n';break;
   case 't': raw+=el.textContent;if(el.textContent.trim())boundary='';break;
   case 'tab':raw+='\t';break;
   case 'cr':raw+='\n';break;
   case 'br':if(attr('type')==='page')br('manual');else raw+='\n';break;
   case 'lastRenderedPageBreak':br('rendered');break;
   case 'pageBreakBefore':if(!/^(?:off|false|0)$/.test(attr('val')))br('before');break;
  }
 }
 const extras=[...zip.files.keys()].some(n=>/^word\/(?:header|footer|footnotes|endnotes)\d*\.xml$/.test(n));
 return {pages:flow(raw),estimated:true,warning:'Броят страници в DOCX е приблизителен. '+(images||extras?'Прочетен е основният текст. За изображения, колонтитули и бележки използвай PDF.':'За точно броене използвай PDF.')};
}
const cdn='https://cdn.jsdelivr.net/npm/', mirror='https://unpkg.com/';
const noOCR='Локалният четец не се зареди. Провери връзката или въведи текста ръчно.';
async function resource(urls:string[],signal?:AbortSignal,integrity?:string){
 for(const url of urls){
  check(signal);
  const c=new AbortController(),cancel=()=>c.abort(),timer=setTimeout(cancel,26000);
  signal?.addEventListener('abort',cancel,{once:true});
  try{
   const res=await fetch(url,{signal:c.signal,credentials:'omit',referrerPolicy:'no-referrer',integrity:integrity||''});
   if(res.ok&&Number(res.headers.get('content-length'))<24*MB){
    const bytes=await res.arrayBuffer();if(bytes.byteLength>0&&bytes.byteLength<24*MB)return bytes;
   }
  }catch{check(signal)}
  finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel)}
 }
 return fail(noOCR);
}
// Pinned classic worker protocol. Supplying the core and trained data locally
// avoids loading remote code in the DOM and allows termination mid-recognition.
async function recognizer(lang:string,signal?:AbortSignal){
 if(lang!=='auto'&&!Object.hasOwn(languages,lang))fail('Избери изходния език за разчитане на снимката.');
 const codes=lang==='auto'?['nld','fra','eng']:[languages[lang]];
 // Probe a tiny module with i8x16.splat before loading the faster SIMD build.
 const simd=typeof WebAssembly!=='undefined'&&WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,8,1,6,0,65,0,253,15,11]));
 const coreFile=simd?'tesseract-core-simd-lstm.wasm.js':'tesseract-core-lstm.wasm.js';
 const sri=simd?'sha256-nXxD+yBtyfSEdSKLRr81+Ij6nmJZ2i5n1adcdwSfLcc=':'sha256-d1o1328q4QDgJglEPmvVyvzQeYPdYXVFTKSkMqdzBoc=';
 const [workerBytes,coreBytes,trained]=await Promise.all([
  resource(['https://cdnjs.cloudflare.com/ajax/libs/tesseract.js/6.0.1/worker.min.js',cdn+'tesseract.js@6.0.1/dist/worker.min.js'],signal,'sha256-OGRVmQQyOcDrbbCKZQSpLc3CkiAFNfPpM5zXfERDuEI='),
  resource([cdn+'tesseract.js-core@6.0.0/'+coreFile,'https://cdn.jsdelivr.net/gh/naptha/tesseract.js-core@v6.0.0/'+coreFile,mirror+'tesseract.js-core@6.0.0/'+coreFile],signal,sri),
  Promise.all(codes.map(async code=>{
   const pack='@tesseract.js-data/'+code+'@1.0.0/4.0.0_best_int/'+code+'.traineddata.gz';
   return {code,data:new Uint8Array(await resource([cdn+pack,mirror+pack],signal))};
  }))
 ]);
 check(signal);
 const url=URL.createObjectURL(new Blob([coreBytes,'\n;\n',workerBytes],{type:'text/javascript'}));
 let worker:Worker;try{worker=new Worker(url)}finally{URL.revokeObjectURL(url)}
 const close=()=>worker.terminate();
 let id=0;
 function run(action:string,payload:any):Promise<any>{
  check(signal);
  return new Promise((resolve,reject)=>{
   const jobId=String(++id);
   const finish=(error?:Error,data?:any)=>{
    clearTimeout(timer);signal?.removeEventListener('abort',cancel);worker.onmessage=null;worker.onerror=null;
    if(error)reject(error);else resolve(data);
   };
   const cancel=()=>finish(new DOMException('Прекратено.','AbortError'));
   const failed=()=>finish(Error(action==='recognize'?'Страницата не се разчете.':noOCR));
   const timer=setTimeout(failed,90000);
   worker.onerror=failed;signal?.addEventListener('abort',cancel,{once:true});
   worker.onmessage=({data})=>{
    if(data?.jobId!==jobId||data.action!==action)return;
    if(data.status==='resolve')finish(undefined,data.data);
    else if(data.status==='reject')failed();
   };
   try{worker.postMessage({workerId:'nd-local',jobId,action,payload})}catch{failed()}
  });
 }
 try{
  await run('load',{options:{lstmOnly:true,logging:false}});
  await run('loadLanguage',{langs:trained,options:{cacheMethod:'none',lstmOnly:true}});
  await run('initialize',{langs:codes.join('+'),oem:1,config:{}});
 }catch(e){close();throw e}
 async function recognize(c:HTMLCanvasElement){
  const image=await new Promise<Blob>((resolve,reject)=>c.toBlob(blob=>blob?resolve(blob):reject(Error('Нечетлива снимка.')),'image/png'));
  return run('recognize',{image:new Uint8Array(await image.arrayBuffer()),options:{tessedit_pageseg_mode:'3'},output:{text:true}});
 }
 return {recognize,close};
}
function canvas(width:number,height:number,cap:number){
 const scale=Math.min(cap,2900/Math.max(width,height),Math.sqrt(5100000/(width*height)));
 if(!(width>0&&height>0&&scale>0&&Number.isFinite(scale)))fail('Невалидни размери на страницата.');
 const c=document.createElement('canvas');
 c.width=Math.max(1,Math.ceil(width*scale)); c.height=Math.max(1,Math.ceil(height*scale));
 const ctx=c.getContext('2d',{alpha:false});if(!ctx)fail('Няма достатъчно памет за разчитане на снимката.');
 ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);
 return {c,ctx,scale};
}
async function read(file:File,{lang='auto',maxPages:remaining=maxPages,progress=()=>{},signal}:IntakeOptions={}):Promise<IntakeResult>{
 check(signal);
 pagesLimit(1,remaining);
 if(!file?.size)fail('Файлът е празен.');
 const ext=file.name.split('.').pop()?.toLowerCase();
 if(!ext||!/^(pdf|txt|docx|jpe?g|png|webp)$/.test(ext))fail('Избери PDF, DOCX, TXT, JPG, PNG или WebP.');
 const limit=ext==='pdf'?150:20;
 if(file.size>limit*MB)fail('Максималният размер за този формат е '+limit+' MB.');
 if(!w.TedFiles?.pdfLib)fail('Презареди страницата за актуалната версия на четеца.');
 if(ext==='txt'){
  const pages=flow(w.TedFiles.decode(new Uint8Array(await file.arrayBuffer())));check(signal);pagesLimit(pages.length,remaining);
  return {pages,estimated:true,warning:'Приблизителен брой страници за TXT. Използвай PDF за точно броене.'};
 }
 if(ext==='docx'){
  try{const result=await fromWord(file);check(signal);pagesLimit(result.pages.length,remaining);return result}
  catch(e:any){check(signal);if(/^[А-Я]/.test(e.message))throw e;fail('Неуспешен прочит на DOCX. Използвай PDF.')}
 }
 const pages:string[]=[], warnings=new Set<string>();
 let engine:Awaited<ReturnType<typeof recognizer>>|undefined,disabled=false,total=0,failures=0;
 function add(value:string){
  const text=validate(value);total+=text.length;if(total>maxChars)fail('Раздели документа на части до 4 000 000 знака.');
  pages.push(text);
 }
 async function scan(c:HTMLCanvasElement,label:string,fallback=''){
  if(disabled)return fallback;
  try{
   if(!engine){progress('Зареждам локалния четец…');engine=await recognizer(lang,signal)}
   progress('Разчитам '+label+' на устройството…');
   const data=await engine.recognize(c);check(signal);failures=0;
   const text=String(data?.text||'').trim();
   warnings.add('Провери разчетения текст, особено имената, числата и датите.');
   return text.length>=fallback.length?text:fallback;
  }catch(e:any){
   check(signal);disabled=!engine||++failures>=2;
   engine?.close();engine=undefined;
   warnings.add(/^[А-Я]/.test(e.message)?e.message:noOCR);
   return fallback;
  }
 }
 try{
  if(ext==='pdf'){
   progress('Отварям PDF…');
   const lib=await w.TedFiles.pdfLib();check(signal);
   const bytes=new Uint8Array(await file.arrayBuffer());check(signal);
   const task=lib.getDocument({data:bytes,isEvalSupported:false,maxImageSize:50000000,enableXfa:false,useWasm:false});
   const stop=()=>task.destroy().catch(()=>{});
   signal?.addEventListener('abort',stop,{once:true});
   try{
    const doc=await task.promise;pagesLimit(doc.numPages,remaining);
    for(let i=1;i<=doc.numPages;i++){
     check(signal);
     const label='страница '+i+' от '+doc.numPages;progress('Проверявам '+label+'…');
     const pg=await doc.getPage(i);
     let text='';
     try{
      const data=await pg.getTextContent().catch(()=>null);
      for(const token of data?.items||[]){
       if(typeof token.str!=='string')continue;
       text+=token.str+(token.hasEOL?'\n':'');
      }
      text=text.trim();
      if(!disabled&&(text.replace(/[^\p{L}\d]/gu,'').length<8||text.includes('\uFFFD'))){
       check(signal);
       const unit=pg.getViewport({scale:1}),{c,ctx,scale}=canvas(unit.width,unit.height,3.3);
       try{
        await pg.render({canvasContext:ctx,viewport:pg.getViewport({scale})}).promise;
        text=await scan(c,label,text);
       }catch{check(signal);warnings.add('Част от страниците не се разчетоха изцяло.')}
       finally{c.width=c.height=1}
      }
      add(text);
     }finally{pg.cleanup()}
    }
   }catch(e:any){
    check(signal);
    if(e.name==='PasswordException')fail('Избери PDF без парола.');
    if(/^[А-Я]/.test(e.message))throw e;
    fail('PDF файлът не се прочете. Провери дали е валиден.');
   }finally{signal?.removeEventListener('abort',stop);await stop()}
  }else{
   const magic=new Uint8Array(await file.slice(0,12).arrayBuffer());
   if(!(magic[0]===255&&magic[1]===216&&magic[2]===255||magic[0]===137&&magic[1]===80&&magic[2]===78&&magic[3]===71||String.fromCharCode(...magic.slice(8,12))==='WEBP'))fail('Избери валидна снимка в JPG, PNG или WebP.');
   const src=await w.TedFiles.image(file);
   try{
    check(signal);
    const {c,ctx}=canvas(src.width,src.height,2);
    try{ctx.drawImage(src,0,0,c.width,c.height);add(await scan(c,'снимката'))}
    finally{c.width=c.height=1}
   }finally{src.close?.()}
  }
  check(signal);
  const blank=pages.flatMap((v,i)=>v?[]:[i+1]);
  if(blank.length)warnings.add('Без четим текст на стр. '+blank.slice(0,8).join(', ')+(blank.length>8?'…':'.')+' Провери оригинала.');
  return {pages,estimated:false,warning:[...warnings].join(' ')};
 }finally{engine?.close()}
}
w.NDIntake=Object.freeze({read});
})(window);
