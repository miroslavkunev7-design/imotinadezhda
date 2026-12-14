/* Per-page local import. Only pinned libraries and language packs are requested.
   Neither document bytes nor their names are passed to fetch. */
type PageInfo={ocr?:boolean,confidence?:number,vat?:boolean,vector?:boolean,error?:string}
type IntakeOptions = {only?:number[],forceOCR?:boolean,onPage?:(page:number,total:number,text:string,info:PageInfo)=>void,lang?:string, maxPages?:number, progress?:(message:string)=>void, signal?:AbortSignal}
type IntakeResult = {info?:PageInfo[],pages:string[], estimated:boolean, warning?:string}
;(function(w:any){
'use strict';
const maxPages=400, maxChars=4000000, MB=1024*1024;
const languages:Record<string,string>={nl:'nld',bg:'bul',en:'eng',de:'deu',fr:'fra',es:'spa',it:'ita',tr:'tur',ru:'rus',uk:'ukr',el:'ell',ro:'ron',pl:'pol',pt:'por',cs:'ces',sr:'srp',mk:'mkd',ar:'ara',hu:'hun',sv:'swe',da:'dan',no:'nor',hr:'hrv',zh:'chi_sim'};
function fail(message:string):never {throw new Error(message)}
function check(signal?:AbortSignal){if(signal?.aborted)throw new DOMException('Четенето е прекратено.','AbortError')}
// PDF.js may leave a page promise pending if its worker is destroyed
// mid-request. Release callers on abort and dispose of the worker only once.
function pdfJob(task:any,signal?:AbortSignal){
 let disposal:Promise<void>|undefined;
 const stop=()=>disposal||(disposal=Promise.resolve().then(()=>task.destroy()).catch(()=>{}));
 signal?.addEventListener('abort',stop,{once:true});
 function wait(value:Promise<any>){
  if(!signal)return value;
  return new Promise<any>((resolve,reject)=>{
   function cancel(){reject(new DOMException('Четенето е прекратено.','AbortError'))}
   signal!.addEventListener('abort',cancel,{once:true});
   if(signal!.aborted)cancel();
   Promise.resolve(value).then(resolve,reject).finally(()=>signal!.removeEventListener('abort',cancel));
  });
 }
 async function close(){
  signal?.removeEventListener('abort',stop);
  const end=stop();
  if(!signal?.aborted)await end;
 }
 return {wait,close};
}
// Feed large local PDFs in ranges. Avoid holding a second full copy in the UI.
async function openPDF(lib:any,file:Blob,signal?:AbortSignal){
 const common={isEvalSupported:false,maxImageSize:50000000,enableXfa:false,useWasm:false};
 if(file.size<=16*MB){
  const data=new Uint8Array(await file.arrayBuffer());check(signal);
  const task=lib.getDocument({...common,data});
  return {task,job:pdfJob(task,signal)};
 }
 const failed=new AbortController();
 const range=new lib.PDFDataRangeTransport(file.size,new Uint8Array(),true);
 const stop=signal?AbortSignal.any([failed.signal,signal]):failed.signal;
 let ended=false;
 range.abort=()=>{ended=true};
 range.requestDataRange=async(start:number,end:number)=>{
  try{
   if(start<0||end>file.size||end<=start)throw Error();
   const bytes=new Uint8Array(await file.slice(start,end).arrayBuffer());
   if(bytes.length!==end-start)throw Error();
   if(!ended&&!stop.aborted)range.onDataRange(start,bytes);
  }catch{if(!ended)failed.abort()}
 };
 check(stop);
 const task=lib.getDocument({...common,range,disableStream:true,disableAutoFetch:true,rangeChunkSize:MB});
 return {task,job:pdfJob(task,stop)};
}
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
async function fromWord(file:File,readImage:(blob:Blob)=>Promise<string>,signal?:AbortSignal){
 const zip=await w.TedFiles.word(file),doc=await zip.xml('word/document.xml');
 const walk=(xml:Document)=>xml.createTreeWalker(xml,1,{acceptNode:(n:any)=>['del','moveFrom','fallback'].includes(n.localName.toLowerCase())?2:1});
 const order=walk(doc);
 let raw='',boundary='',images=false,missing=false;
 const seen=new Map<string,string>();
 // Relationship IDs are local to a document part. A header can reuse the
 // same ID as the body for a different picture.
 async function media(part:string){
  const paths=new Map<string,string>(),name='word/_rels/'+part.slice(5)+'.rels';
  if(!zip.files.has(name))return paths;
  const rels=await zip.xml(name);
  for(const rel of rels.getElementsByTagNameNS('*','Relationship')){
   const path=(rel.getAttribute('Target')||'').replace(/^\/word\//,'');
   // Never resolve external references or fetch linked media.
   if(rel.getAttribute('TargetMode')!=='External'&&/^media\/[^/\\]+\.(?:png|jpe?g|webp)$/i.test(path))paths.set(rel.getAttribute('Id'),'word/'+path)
  }
  return paths;
 }
 const bodyMedia=await media('word/document.xml');
 async function embedded(el:Element,paths:Map<string,string>){
  check(signal);images=true;
  const ref=Array.from(el.attributes).find(a=>a.localName==='embed'||a.localName==='id');
  const path=ref&&paths.get(ref.value);
  if(!path||!zip.files.has(path)){missing=true;return ''}
  if(!seen.has(path)){
   try{
    const bytes=await zip.part(path,20*MB);
    const text=await readImage(new Blob([bytes],{type:/\.png$/i.test(path)?'image/png':/\.webp$/i.test(path)?'image/webp':'image/jpeg'}));
    seen.set(path,text.trim());
   }catch{check(signal);seen.set(path,'')}
  }
  const text=seen.get(path);
  if(!text){missing=true;return ''}
  return '\n'+text+'\n';
 }
 const br=(type:string)=>{
  // A rendered marker directly next to a manual page break is not a second page.
  if((!boundary||boundary===type)&&!(type==='before'&&!raw.trim()))raw+='\f';
  boundary=type;
 };
 for(let el:any=order.nextNode();el;el=order.nextNode()){
  const attr=(name:string)=>el.getAttributeNS(el.namespaceURI,name)||el.getAttribute('w:'+name)||el.getAttribute(name);
  if(el.localName==='blip'||el.localName==='imagedata'){
   const text=await embedded(el,bodyMedia);
   if(text){raw+=text;boundary=''}
   if(raw.length>maxChars)fail('Раздели документа на части.');
  }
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
 const extras=Array.from(zip.files.keys() as Iterable<string>).filter(n=>/^word\/(?:header|footer|footnotes|endnotes)\d*\.xml$/.test(n));
 const headers:string[]=[],footers:string[]=[],notes:string[]=[];
 let extraLength=0;
 for(const path of extras){
  const xml=await zip.xml(path),nodes=walk(xml),paths=await media(path);
  const target=/header/.test(path)?headers:/footer/.test(path)?footers:notes;
  let section='';
  for(let el=nodes.nextNode() as Element|null;el;el=nodes.nextNode() as Element|null){
   if(el.localName==='blip'||el.localName==='imagedata')section+=await embedded(el,paths);
   else if(el.localName==='t')section+=el.textContent;
   else if(el.localName==='tab')section+='\t';
   else if(/^(?:p|br|cr)$/.test(el.localName))section+='\n';
   if(section.length+extraLength>maxChars)fail('Раздели документа на части.');
  }
  extraLength+=section.length;
  if(section.trim())target.push(section.trim());
 }
 const body=flow([raw,...notes].join('\n'));
 const repeats=[...headers,...footers].join('\n').length;
 if(body.length*repeats+raw.length>maxChars)fail('Раздели документа на части.');
 const pages=body.map(t=>[...headers,t,...footers].join('\n'));
 if(pages.reduce((n,t)=>n+t.length,0)>maxChars)fail('Раздели документа на части.');
 return {pages,estimated:true,info:images?pages.map(()=>({ocr:!!seen.size,error:missing?'Свери вградените изображения или използвай PDF.':''})):undefined,warning:'Броят страници в DOCX е приблизителен. '+(images?'Провери разчетения текст от вградените изображения. ':'')+(extras.length?'Свери колонтитулите и бележките с оформлението в Word.':'За точно броене използвай PDF.')};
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
async function recognizer(lang:string,signal?:AbortSignal,mode:'normal'|'bilingual'|'scripts'='normal'){
 if(lang!=='auto'&&!Object.hasOwn(languages,lang))fail('Избери изходния език за разчитане на снимката.');
 const codes=mode==='bilingual'?['eng','bul']:mode==='scripts'?['bul','rus','ukr','ell']:lang==='auto'?['nld','fra','eng']:[languages[lang]];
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
 // WebKit can fetch a blob worker after its constructor returns.
 // Keep the URL alive until termination, including cancellation or failure.
 let worker:Worker;
 try{worker=new Worker(url)}catch(e){URL.revokeObjectURL(url);throw e}
 const close=()=>{worker.terminate();URL.revokeObjectURL(url)};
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
// A PDF can contain selectable amounts but outline-only currency symbols.
// Recognise the open bowl and two crossbars, never infer currency from locale.
function euroOutline(commands:Float32Array,bounds:Float32Array){
 const [x,y,r,t]=bounds,width=r-x,height=t-y;
 if(height<2||height>32||width/height<.52||width/height>.95||commands.length<36||commands.length>1500)return false;
 const path=new Path2D();
 for(let i=0;i<commands.length;){
  switch(commands[i++]){
   case 0:path.moveTo(commands[i++],commands[i++]);break;
   case 1:path.lineTo(commands[i++],commands[i++]);break;
   case 2:path.bezierCurveTo(commands[i++],commands[i++],commands[i++],commands[i++],commands[i++],commands[i++]);break;
   case 4:path.closePath();break;
   default:return false;
  }
 }
 const ctx=document.createElement('canvas').getContext('2d')!;
 function spans(f:number){
  const bands:number[]=[];
  let last=false;
  for(let i=0;i<=40;i++){
   const on=ctx.isPointInPath(path,x+f*width,y+i*height/40);
   if(on&&!last)bands.push(i);last=on;
  }
  return bands;
 }
 const left=spans(.06),mid=spans(.59),right=spans(.92);
 return left.length===2&&left[0]>9&&left[1]<29&&mid.length===4&&mid[0]<8&&mid[3]>28&&right.length===2&&right[0]<10&&right[1]>28;
}
// Dutch VAT IDs have nine digits, a B and two more digits. Resolve O/0 and
// 8/B only when the actual vector outlines on this page support the reading.
function outlineVat(text:string,ops:any,lib:any){
 const found=text.match(/(?:BTW[- ]?nummer|BTW-ID)\s*:?\s*_?(NL[0-9O]{9}[8B][0-9O]{2})\b/i);
 if(!found||/^NL\d{9}B\d{2}$/.test(found[1])||ops.fnArray.length>30000)return text;
 const token=found[1],glyphs:any[]=[],runs:any[][]=[];
 for(let i=0;i<ops.fnArray.length;i++){
  if(ops.fnArray[i]!==lib.OPS.constructPath)continue;
  const [op,paths,box]=ops.argsArray[i];
  if(op!==lib.OPS.fill||!box||!paths?.[0])continue;
  const [x,y,r,t]=box,h=t-y;
  if(h<2||h>28||r-x>h*1.4)continue;
  const a=paths[0],prev=glyphs.at(-1);
  if(prev&&(Math.abs(y-prev.y)>h*.09||Math.abs(h-prev.h)>h*.12||x<prev.x||x-prev.r>h*.55)){
   if(glyphs.length===token.length)runs.push(glyphs.slice());
   glyphs.length=0;
  }
  let vertical=false,yy=y;
  for(let k=0;k<a.length;){
   const code=a[k++];if(code===4)continue;
   if(code!==0&&code!==1&&code!==2)break;
   k+=code===2?6:2;
   if(code!==0&&a[k-2]-x<h*.13&&Math.abs(a[k-1]-yy)>h*.74)vertical=true;
   yy=a[k-1];
  }
  glyphs.push({x,y,h,r,a,vertical});
 }
 if(glyphs.length===token.length)runs.push(glyphs);
 const valid=runs.filter(run=>{
  if(!run[0].vertical||!run[1].vertical||!run[11].vertical)return false;
  const zero=run.find((g,i)=>token[i]==='0'&&!g.vertical);
  return [...token].every((c,j)=>{
   if(c!=='O')return true;
   const g=run[j];
   if(!zero||g.a.length!==zero.a.length||g.vertical)return false;
   // Compare the normalised curves with an unambiguous zero in the same ID.
   for(let i=0;i<g.a.length;){
    const op=g.a[i];if(op!==zero.a[i++])return false;
    if(op===4)continue;
    if(op!==0&&op!==1&&op!==2)return false;
    for(let n=0;n<(op===2?3:1);n++,i+=2)
     if(Math.abs((g.a[i]-g.x)-(zero.a[i]-zero.x))>g.h*.075||Math.abs((g.a[i+1]-g.y)-(zero.a[i+1]-zero.y))>g.h*.075)return false;
   }
   return true;
  });
 });
 if(valid.length!==1)return text;
 const id=token.slice(0,11).replace(/O/g,'0')+'B'+token.slice(12).replace(/O/g,'0');
 return text.replace(found[0],found[0].replace('_'+token,id).replace(token,id));
}
async function recoverCurrency(pg:any,lib:any,text:string,items:any[],meta:PageInfo){
 const ocr=meta.ocr;
 if(!/\d[.,]\d{2}\b/.test(text)||(!ocr&&/[€$£]|\b(?:USD|EUR|GBP)\b/i.test(text)))return text;
 const ops=await pg.getOperatorList(),marks:number[][]=[];
 if(ocr){
  const read=outlineVat(text,ops,lib);
  if(read!==text){meta.vat=true;text=read}
 }
 for(let i=0;i<ops.fnArray.length;i++){
  if(ops.fnArray[i]!==lib.OPS.constructPath)continue;
  const [op,paths,box]=ops.argsArray[i];
  if(box&&op===lib.OPS.fill&&paths?.[0]&&euroOutline(paths[0],box))marks.push([box[0],box[1]]);
 }
 if(!marks.length)return text;
 const lines=text.split('\n'),money=/(?:\d[\d.,]*[.,]\d{2}|-)\s*$/;
 if(ocr){
  const indices=lines.flatMap((s,i)=>money.test(s)&&(!/-\s*$/.test(s)||/€|^\s*btw\s+verlegd/i.test(s))?[i]:[]);
  // Require one aligned glyph per row, and agreement with already read signs.
  if(indices.length===marks.length&&marks.every(([x])=>Math.abs(x-marks[0][0])<2)&&text.includes('€')&&!/[$£]/.test(text))
   for(const i of indices)if(!lines[i].includes('€'))lines[i]=lines[i].replace(money,'€ $&');
 }else{
  let row=0;
  for(const item of items){
   if(typeof item.str!=='string')continue;
   const [, , , ,x,y]=item.transform;
   if(money.test(item.str)&&marks.some(([a,b])=>x>a&&x-a<95&&Math.abs(b-y)<1.5)&&lines[row]&&!lines[row].includes('€'))
    lines[row]=lines[row].replace(money,'€ $&');
   if(item.hasEOL)row++;
  }
 }
 return lines.join('\n');
}
async function renderPage(file:Blob,page:number,signal:AbortSignal,onTotal?:(n:number)=>void){
 const lib=await w.TedFiles.pdfLib();check(signal);
 const {task,job}=await openPDF(lib,file,signal);
 try{
  const doc=await job.wait(task.promise);check(signal);onTotal?.(doc.numPages);
  const pg=await job.wait(doc.getPage(page)),unit=pg.getViewport({scale:1});
  const {c,ctx,scale}=canvas(unit.width,unit.height,3);
  try{
   await job.wait(pg.render({canvasContext:ctx,viewport:pg.getViewport({scale})}).promise);
   return await new Promise<Blob>((ok,no)=>c.toBlob(b=>b?ok(b):no(Error('Грешка при преглед.')),'image/png'));
  }finally{c.width=c.height=1;pg.cleanup()}
 }finally{await job.close()}
}
async function read(file:File,{only,forceOCR,onPage,lang='auto',maxPages:remaining=maxPages,progress=()=>{},signal}:IntakeOptions={}):Promise<IntakeResult>{
 check(signal);
 pagesLimit(1,remaining);
 if(!file?.size)fail('Файлът е празен.');
 const ext=file.name.split('.').pop()?.toLowerCase();
 if(!ext||!/^(pdf|txt|docx|jpe?g|png|webp)$/.test(ext))fail('Избери PDF, DOCX, TXT, JPG, PNG или WebP.');
 const limit=ext==='pdf'?512:20;
 if(file.size>limit*MB)fail('Максималният размер за този формат е '+limit+' MB.');
 if(!w.TedFiles?.pdfLib)fail('Презареди страницата за актуалната версия на четеца.');
 if(ext==='txt'){
  const pages=flow(w.TedFiles.decode(new Uint8Array(await file.arrayBuffer())));check(signal);pagesLimit(pages.length,remaining);
  return {pages,estimated:true,warning:'Приблизителен брой страници за TXT. Използвай PDF за точно броене.'};
 }
 const pages:string[]=[],info:PageInfo[]=[], warnings=new Set<string>();
 let engine:Awaited<ReturnType<typeof recognizer>>|undefined,dual:typeof engine,disabled=false,total=0,failures=0;
 let meta:PageInfo={};
 let secondary='',secondaryUnavailable=new Set<string>();
 // Keep at most one extra OCR worker alive, even on a multilingual PDF.
 async function secondPass(key:string,c:HTMLCanvasElement){
  if(secondaryUnavailable.has(key))throw Error(noOCR);
  if(secondary!==key){
   dual?.close();dual=undefined;secondary=key;
  }
  try{
   if(!dual)dual=key==='bilingual'||key==='scripts'?await recognizer('auto',signal,key):await recognizer(key,signal);
   const result=await dual.recognize(c);check(signal);
   return result;
  }catch(e){
   if(!dual)secondaryUnavailable.add(key);
   dual?.close();dual=undefined;throw e;
  }
 }
 const lineCount=(s:string)=>s.split('\n').filter(l=>l.trim()).length;
 function add(value:string,page=1,count=1){
  const text=validate(value);total+=text.length;if(total>maxChars)fail('Раздели документа на части до 4 000 000 знака.');
  if(!text)meta.error='Без четим текст';
  pages.push(text);info.push(meta);onPage?.(page,count,text,meta);
 }
 async function scan(c:HTMLCanvasElement,label:string,fallback=''){
  meta.ocr=true;if(disabled){meta.error=noOCR;return fallback}
  try{
   if(!engine){progress('Зареждам локалния четец…');engine=await recognizer(lang,signal)}
   progress('Разчитам '+label+' на устройството…');
   const data=await engine.recognize(c);check(signal);failures=0;
   meta.confidence=Number(data?.confidence)||0;
   let text=String(data?.text||'').trim();
   const dualLabel=/\/\s*(?:surname|name|date of birth|issued by|signature|sex|personal no|nationality|identity card|republic of bulgaria|valid until|father['’]s name)\b/gi;
   const bilingual=(text.match(dualLabel)||[]).length;
   if((lang==='auto'||lang==='en')&&bilingual>=2){
    // Re-read bilingual forms locally. Do not mix glyphs from separate
    // attempts or accept a shorter pass that omits an entire row.
    try{
     progress('Проверявам двуезичните полета на '+label+'…');
     const again=await secondPass('bilingual',c);
     const candidate=String(again?.text||'').trim();
     if(/\p{Script=Cyrillic}{3}/u.test(candidate)&&lineCount(candidate)>=lineCount(text)&&again.confidence>=meta.confidence-3){
      // An OCR lookalike inside the left caption of a bilingual pair is not
      // a number in the field. Check every digit elsewhere, including codes.
      const digits=(s:string)=>s.split('\n').flatMap(line=>{
       const pos=line.search(dualLabel);
       const input=pos>=0&&/^[\p{L}\d ]+$/u.test(line.slice(0,pos))?
        line.slice(0,pos).replace(/(?<=\p{L})\d(?=\p{L})/gu,'')+line.slice(pos):line;
       return input.match(/\d+/g)||[];
      }).join('|');
      if(digits(text)!==digits(candidate))meta.error='Двете разчитания дават различни числа. Свери с оригинала.';
      text=candidate;meta.confidence=again.confidence;
     }
    }catch{check(signal);dual?.close();dual=undefined;meta.error='Неуспешна проверка на двуезичните полета. Свери оригинала.'}
   }else if(lang==='auto'&&w.NDTrStats&&/\p{L}{3}/u.test(text)){
    // The initial Latin pass can read Cyrillic or Greek as apparent Latin
    // letters. A second script pass needs independent evidence and enough
    // complete rows before it can replace the original reading.
    const S=w.NDTrStats;
    await S.prepareLanguage([text]);check(signal);
    const first=S.analyze(text).lang;
    const alternate=meta.confidence<78?'scripts':/^(?:de|es|it|tr|pl|ro)$/.test(first)?first:'';
    if(alternate){
     progress('Проверявам азбуката на '+label+'…');
     try{
      const data2=await secondPass(alternate,c);
      const candidate=String(data2?.text||'').trim();
      const different=alternate==='scripts';
      const hasScript=/[\p{Script=Cyrillic}\p{Script=Greek}]{3}/u.test(candidate);
      const moreReliable=data2.confidence>=meta.confidence+(different?8:1);
      const substantial=candidate.replace(/\s/g,'').length>=text.replace(/\s/g,'').length*.75;
      if(moreReliable&&substantial&&lineCount(candidate)>=lineCount(text)&&(!different||hasScript)){
       const digits=(s:string)=>(s.match(/\d+/g)||[]).join('|');
       // Digits in the middle of initial garbage words (3aB...) are not
       // trustworthy. Require manual review if any actual field may differ.
       const onlyNumbers=(s:string)=>digits(s.replace(/\S*\p{L}\S*/gu,''));
       if(digits(text)!==digits(candidate)&&(!different||onlyNumbers(text)!==onlyNumbers(candidate))){
        meta.error='Двете разчитания дават различни числа. Свери с оригинала.';
       }
       text=candidate;meta.confidence=data2.confidence;
      }else if(!first&&different)meta.error='Провери азбуката и избери изходен език за повторно OCR.';
     }catch{
      check(signal);
      meta.error='Второто разчитане не успя. Свери текста или избери изходния език за повторно OCR.';
     }
    }
   }
   warnings.add('Провери разчетения текст, особено имената, числата и датите.');
   if(!fallback)return text;
   // OCR a scanned body even if a PDF also has a selectable header or footer.
   // Preserve the exact selectable lines where the two layers overlap.
   const compact=(s:string)=>s.toLowerCase().replace(/\s/g,'');
   const lines=text.split('\n'),extra:string[]=[];
   for(const line of fallback.split('\n')){
    if(!line.trim())continue;
    const index=lines.findIndex(s=>compact(s)===compact(line));
    if(index>=0)lines[index]=line;
    else if(!compact(text).includes(compact(line)))extra.push(line)
   }
   if(extra.length)warnings.add('Свери съчетаните разчетени и текстови редове с оригинала.');
   if(!text)meta.error='Празен резултат от OCR. Свери оригинала.';
   return [...lines,...extra].join('\n').trim();
  }catch(e:any){
   meta.error='Проблем при разчитане';check(signal);disabled=!engine||++failures>=2;
   engine?.close();engine=undefined;
   warnings.add(/^[А-Я]/.test(e.message)?e.message:noOCR);
   return fallback;
  }
 }
 async function scanImage(blob:Blob){
   const src=await w.TedFiles.image(blob);
   try{
    check(signal);
    const {c,ctx}=canvas(src.width,src.height,2);
    try{ctx.drawImage(src,0,0,c.width,c.height);return await scan(c,'снимката')}
    finally{c.width=c.height=1}
   }finally{src.close?.()}
 }
 try{
  if(ext==='docx'){
   try{const result=await fromWord(file,scanImage,signal);check(signal);pagesLimit(result.pages.length,remaining);return result}
   catch(e:any){check(signal);if(/^[А-Я]/.test(e.message))throw e;fail('Неуспешен прочит на DOCX. Използвай PDF.')}
  }
  if(ext==='pdf'){
   progress('Отварям PDF…');
   const lib=await w.TedFiles.pdfLib();check(signal);
   const {task,job}=await openPDF(lib,file,signal);
   try{
    const doc=await job.wait(task.promise);pagesLimit(doc.numPages,remaining);
    for(const i of only||Array.from({length:doc.numPages},(_,k)=>k+1)){
     meta={};if(i%8===0)await new Promise(r=>setTimeout(r,0));
     check(signal);
     const label='страница '+i+' от '+doc.numPages;progress('Проверявам '+label+'…');
     let pg:any;try{pg=await job.wait(doc.getPage(i))}catch{check(signal);add('',i,doc.numPages);continue}
     let text='';
     try{
      const data=await job.wait(pg.getTextContent().catch(()=>null));
      for(const token of data?.items||[]){
       if(typeof token.str!=='string')continue;
       text+=token.str+(token.hasEOL?'\n':'');
      }
      if(forceOCR||!text.trim())text='';
      let needsOCR=text.replace(/[^\p{L}\d]/gu,'').length<8||text.includes('\uFFFD');
      if(!needsOCR){
       const ops=await job.wait(pg.getOperatorList().catch(()=>null));
       let glyphs=0;
       needsOCR=!!ops?.fnArray.some((op:number,j:number)=>{
        const args=ops.argsArray[j];
        if(op===lib.OPS.paintImageXObject)return args[1]*args[2]>=250000;
        if(op===lib.OPS.paintInlineImageXObject)return args[0]?.width*args[0]?.height>=250000;
        return op===lib.OPS.constructPath&&args[0]===lib.OPS.fill&&++glyphs>=80&&text.length<650;
       });
      }
      if(needsOCR){
       check(signal);
       const unit=pg.getViewport({scale:1}),{c,ctx,scale}=canvas(unit.width,unit.height,3.3);
       try{
        await job.wait(pg.render({canvasContext:ctx,viewport:pg.getViewport({scale})}).promise);
        text=await scan(c,label,text);
       }catch{check(signal);meta.error='Страницата не се разчете изцяло.';warnings.add(meta.error)}
       finally{c.width=c.height=1}
      }
      try{
       const revised=await job.wait(recoverCurrency(pg,lib,text,data?.items||[],meta));
       if(revised!==text){meta.vector=revised.includes('€')&&revised.split('€').length!==text.split('€').length;text=revised}
      }catch{check(signal);meta.error='Свери валутата с оригинала.'}
      add(text,i,doc.numPages);
     }finally{pg.cleanup()}
    }
   }catch(e:any){
    check(signal);
    if(e.name==='PasswordException')fail('Избери PDF без парола.');
    if(/^[А-Я]/.test(e.message))throw e;
    fail('PDF файлът не се прочете. Провери дали е валиден.');
   }finally{await job.close()}
  }else{
   const magic=new Uint8Array(await file.slice(0,12).arrayBuffer());
   if(!(magic[0]===255&&magic[1]===216&&magic[2]===255||magic[0]===137&&magic[1]===80&&magic[2]===78&&magic[3]===71||String.fromCharCode(...magic.slice(8,12))==='WEBP'))fail('Избери валидна снимка в JPG, PNG или WebP.');
   add(await scanImage(file));
  }
  check(signal);
  const blank=pages.flatMap((v,i)=>v?[]:[i+1]);
  if(blank.length)warnings.add('Без четим текст на стр. '+blank.slice(0,8).join(', ')+(blank.length>8?'…':'.')+' Провери оригинала.');
  return {pages,info,estimated:false,warning:[...warnings].join(' ')};
 }finally{engine?.close();dual?.close()}
}
w.NDIntake=Object.freeze({read,renderPage});
})(window);
