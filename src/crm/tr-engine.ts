/* Adapted from https://github.com/midudev/runonweb.ai/tree/main/packages/runonweb/src/translate
MIT License

Copyright (c) 2026 Miguel Ángel Durán

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

Bergamot worker adapted under MPL-2.0 https://mozilla.org/MPL/2.0/ . Source available at /mobile/crm/tr-worker.js. */
;(function(w:any){
const pairs:Record<string,any>={
  'bg-en': { from: 'bg', to: 'en', architecture: 'base-memory', revision: 'retrain_hr_WvwHu4k6TgmJ2YTvL4Mu2g', bytes: 31561787, params: 31248966, comet: 0.8719, files: { model: 'model.bgen.intgemm.alphas.bin', lex: 'lex.50.50.bgen.s2t.bin', vocab: 'vocab.bgen.spm' } },
  'de-en': { from: 'de', to: 'en', architecture: 'base-memory', revision: 'retrain_hr2_WZOW24i4QJmIib61LeHfwg', bytes: 31561787, params: 31248966, comet: 0.8813, files: { model: 'model.deen.intgemm.alphas.bin', lex: 'lex.50.50.deen.s2t.bin', vocab: 'vocab.deen.spm' } },
  'el-en': { from: 'el', to: 'en', architecture: 'tiny', revision: 'spring-2024_RJucgx7LRMKB9E4oSSzdtA', bytes: 17141051, params: 16907062, comet: 0.8550, files: { model: 'model.elen.intgemm.alphas.bin', lex: 'lex.50.50.elen.s2t.bin', vocab: 'vocab.elen.spm' } },
  'en-bg': { from: 'en', to: 'bg', architecture: 'base-memory', revision: 'retrain_hr_eAF9fkYRScmBmvvfdT4XWw', bytes: 31561787, params: 31248966, comet: 0.8985, files: { model: 'model.enbg.intgemm.alphas.bin', lex: 'lex.50.50.enbg.s2t.bin', vocab: 'vocab.enbg.spm' } },
  'en-de': { from: 'en', to: 'de', architecture: 'base-memory', revision: 'retrain_hr_fix_names_SCgGhxUPQ2WAECHLRtzrMg', bytes: 31561787, params: 31248966, comet: 0.8670, files: { model: 'model.ende.intgemm.alphas.bin', lex: 'lex.50.50.ende.s2t.bin', vocab: 'vocab.ende.spm' } },
  'en-el': { from: 'en', to: 'el', architecture: 'tiny', revision: 'spring-2024_Y3ThG3XkTxG4ROUQK2LpVg', bytes: 17141051, params: 16907062, comet: 0.8721, files: { model: 'model.enel.intgemm.alphas.bin', lex: 'lex.50.50.enel.s2t.bin', vocab: 'vocab.enel.spm' } },
  'en-es': { from: 'en', to: 'es', architecture: 'base-memory', revision: 'retrain_hr_fix_names_CUAEXUHoQum_cFqh-ZAryw', bytes: 31561787, params: 31248966, comet: 0.8540, files: { model: 'model.enes.intgemm.alphas.bin', lex: 'lex.50.50.enes.s2t.bin', vocab: 'vocab.enes.spm' } },
  'en-fr': { from: 'en', to: 'fr', architecture: 'base-memory', revision: 'retrain_hr_NLIxDbE1TBGyOTI-zwZagw', bytes: 31561787, params: 31248966, comet: 0.8653, files: { model: 'model.enfr.intgemm.alphas.bin', lex: 'lex.50.50.enfr.s2t.bin', vocab: 'vocab.enfr.spm' } },
  'en-it': { from: 'en', to: 'it', architecture: 'base-memory', revision: 'retrain_hr_fix_names_GPSr_u8PSmC9fOx1ZDCHoA', bytes: 31561787, params: 31248966, comet: 0.8655, files: { model: 'model.enit.intgemm.alphas.bin', lex: 'lex.50.50.enit.s2t.bin', vocab: 'vocab.enit.spm' } },
  'en-nl': { from: 'en', to: 'nl', architecture: 'base-memory', revision: 'retrain_hr_fix_names_fR8XhBiBQniIbi4I_ebJ2Q', bytes: 31561787, params: 31248966, comet: 0.8650, files: { model: 'model.ennl.intgemm.alphas.bin', lex: 'lex.50.50.ennl.s2t.bin', vocab: 'vocab.ennl.spm' } },
  'en-pl': { from: 'en', to: 'pl', architecture: 'base-memory', revision: 'retrain_hr_fix_names_YmTlfuUsSKCbUp75UXaUuw', bytes: 31561787, params: 31248966, comet: 0.8683, files: { model: 'model.enpl.intgemm.alphas.bin', lex: 'lex.50.50.enpl.s2t.bin', vocab: 'vocab.enpl.spm' } },
  'en-ro': { from: 'en', to: 'ro', architecture: 'tiny', revision: 'spring-2024_Ov3G4D_DRJa-4qTlILkPhg', bytes: 17141051, params: 16907062, comet: 0.8846, files: { model: 'model.enro.intgemm.alphas.bin', lex: 'lex.50.50.enro.s2t.bin', vocab: 'vocab.enro.spm' } },
  'en-ru': { from: 'en', to: 'ru', architecture: 'base-memory', revision: 'retrain_base-memory_KJ23-iDVTcymG1ZldWY17w', bytes: 31561787, params: 31248966, comet: 0.8745, files: { model: 'model.enru.intgemm.alphas.bin', lex: 'lex.50.50.enru.s2t.bin', vocab: 'vocab.enru.spm' } },
  'en-tr': { from: 'en', to: 'tr', architecture: 'tiny', revision: 'spring-2024_LiFGeNrEQpKdNlziG2qP_A', bytes: 17141051, params: 16907062, comet: 0.8750, files: { model: 'model.entr.intgemm.alphas.bin', lex: 'lex.50.50.entr.s2t.bin', vocab: 'vocab.entr.spm' } },
  'en-uk': { from: 'en', to: 'uk', architecture: 'base-memory', revision: 'docmt-vocab_a2OVwdI-Sg-SBZ_0Joqb0w', bytes: 31561787, params: 31248966, comet: 0.8785, files: { model: 'model.enuk.intgemm.alphas.bin', lex: 'lex.50.50.enuk.s2t.bin', vocab: 'vocab.enuk.spm' } },
  'es-en': { from: 'es', to: 'en', architecture: 'base-memory', revision: 'retrain_hr_HbNjJ60BTwmVTbhfFxuduA', bytes: 31561787, params: 31248966, comet: 0.8572, files: { model: 'model.esen.intgemm.alphas.bin', lex: 'lex.50.50.esen.s2t.bin', vocab: 'vocab.esen.spm' } },
  'fr-en': { from: 'fr', to: 'en', architecture: 'base-memory', revision: 'retrain_hr_EFgIftH_RrCyzl5gjemVNg', bytes: 31561787, params: 31248966, comet: 0.8860, files: { model: 'model.fren.intgemm.alphas.bin', lex: 'lex.50.50.fren.s2t.bin', vocab: 'vocab.fren.spm' } },
  'it-en': { from: 'it', to: 'en', architecture: 'base-memory', revision: 'retrain_hr_d1nPDwVeSD6t-HdtWA4xNg', bytes: 31561787, params: 31248966, comet: 0.8691, files: { model: 'model.iten.intgemm.alphas.bin', lex: 'lex.50.50.iten.s2t.bin', vocab: 'vocab.iten.spm' } },
  'nl-en': { from: 'nl', to: 'en', architecture: 'base-memory', revision: 'retrain_hr_JbTCb42HREGvK8d6aOCjFQ', bytes: 31561787, params: 31248966, comet: 0.8655, files: { model: 'model.nlen.intgemm.alphas.bin', lex: 'lex.50.50.nlen.s2t.bin', vocab: 'vocab.nlen.spm' } },
  'pl-en': { from: 'pl', to: 'en', architecture: 'base-memory', revision: 'retrain_hr_HLLa6ZwsSomB0kyBr7Iz6w', bytes: 31561787, params: 31248966, comet: 0.8469, files: { model: 'model.plen.intgemm.alphas.bin', lex: 'lex.50.50.plen.s2t.bin', vocab: 'vocab.plen.spm' } },
  'ro-en': { from: 'ro', to: 'en', architecture: 'tiny', revision: 'spring-2024_RwH0W_MDRK2BmZA6VzAmBg', bytes: 17141051, params: 16907062, comet: 0.8773, files: { model: 'model.roen.intgemm.alphas.bin', lex: 'lex.50.50.roen.s2t.bin', vocab: 'vocab.roen.spm' } },
  'ru-en': { from: 'ru', to: 'en', architecture: 'base-memory', revision: 'next26_RSpwfHrcSUC_rKTnhOEXzw', bytes: 31561787, params: 31248966, comet: 0.8497, files: { model: 'model.ruen.intgemm.alphas.bin', lex: 'lex.50.50.ruen.s2t.bin', vocab: 'vocab.ruen.spm' } },
  'tr-en': { from: 'tr', to: 'en', architecture: 'tiny', revision: 'statmt_xxxxxxxxRxSxxxxxxxxxxA', bytes: 17140836, params: 16907062, comet: 0.8656, files: { model: 'model.tren.intgemm.alphas.bin', lex: 'lex.50.50.tren.s2t.bin', vocab: 'vocab.tren.spm' } },
  'uk-en': { from: 'uk', to: 'en', architecture: 'tiny', revision: 'spring-2024_WEPBsc-zQWSDn34b5KFscw', bytes: 17141051, params: 16907062, comet: 0.8463, files: { model: 'model.uken.intgemm.alphas.bin', lex: 'lex.50.50.uken.s2t.bin', vocab: 'vocab.uken.spm' } },
};
// Keep literal fields out of both translation backends, including mixed
// text/amount lines. Do not rely on a model copying placeholders verbatim.
const literal=/(https?:\/\/\S+|\S+@\S+|\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]){10,30}\b|\b[A-Z]{2}[\d.]{6,}[A-Z]\d{2}\b|\b(?=[\p{L}\d./_-]*\d)[\p{L}\d]+(?:[./_-][\p{L}\d]+)+\b|\b[A-Z]{2,}\d+[A-Z\d]*\b|\b(?:EUR|USD|GBP|BGN|CHF|RON|TRY|RUB|PLN)\b|[€$£¥₽₺%]|[+−-]?\d+(?:[.,:/\u00a0 -]\d+)*)/gu;
function parts(text:string,keepBulgarian=false){
 const result:{value:string,literal:boolean}[]=[];
 const keep=(value:string)=>result.push({value,literal:true});
 const segment=(value:string)=>{
  // Do not feed translated headings back to an English or Dutch model.
  if(keepBulgarian&&/\p{Script=Cyrillic}/u.test(value)){
   value.split(/(\p{Script=Cyrillic}+(?:[ \t]+\p{Script=Cyrillic}+)*)/u).forEach((part,i)=>{
    if(part)result.push({value:part,literal:i%2===1});
   });
  }else result.push({value,literal:false});
 };
 for(const line of text.split(/(\r?\n+)/)){
  if(!line.trim()){keep(line);continue}
  const named=line.match(/^(\s*(?:contactpersoon|naam|name|address|adres|anschrift|име|адрес|titular|nom|client|beneficiary|iban|bic|swift)\s*:\s*)(.+)$/iu);
  if(named){
   if(/^\s*(iban|bic|swift)\s*:/i.test(line))keep(line);
   else{segment(named[1]);keep(named[2])}
   continue;
  }
  // Short quantities need sentence context. Verify the digits after inference.
  if(line.length<380&&/\p{L}{3}/u.test(line)&&/^([\p{L} ,.'’-]+\s+\d{1,4}\s+[\p{L} ,.'’!?-]+)$/u.test(line)){
   segment(line);continue;
  }
  if(/^\s*(?:.*\b(?:B\.V\.|GmbH|Ltd\.?|LLC|ООД|ЕООД)|[\p{L} .'-]+(?:straat|laan|weg|straße|strasse|street|road)\s+\d+[\w-]*|\d{4}\s+[A-Z]{2}\s+[\p{L} -]+)\s*$/iu.test(line)){keep(line);continue}
  line.split(literal).forEach((raw,i)=>{
   if(i%2){keep(raw);return}
   while(raw.length>450){
    let end=raw.slice(0,450).lastIndexOf(' ');
    if(end<100)end=/[\uD800-\uDBFF]/.test(raw[449])?449:450;
    segment(raw.slice(0,end));raw=raw.slice(end);
   }
   if(raw)segment(raw);
  });
 }
 return result;
}
async function firefox(from:string,to:string,progress:any,signal:AbortSignal){
 const route=[from==='en'?'':from+'-en',to==='en'?'':'en-'+to].filter(Boolean);
 if(!route.every(k=>pairs[k]))throw Error('Няма локален пакет за тези езици.');
 const worker=new Worker('tr-worker.js?v=tr1');
 let id=0, stop:any;
 function call(name:string,args:any,transfer:any[]=[]){
  signal.throwIfAborted();
  return new Promise<any>((resolve,reject)=>{
   const task=++id;
   const timer=setTimeout(()=>stop(),60000);
   stop=()=>{clearTimeout(timer);reject(Error('Пакетът за превод не се зареди.'))};
   worker.onerror=stop;
   worker.onmessage=({data})=>{
    if(data.id!==task)return;
    clearTimeout(timer);
    if(data.error)stop();else resolve(data.result)
   };
   worker.postMessage({id:task,name,args},transfer)
  })
 }
 const destroy=()=>{stop?.();worker.terminate()};
 signal.addEventListener('abort',destroy,{once:true});
 try{
  progress('Подготовка на локалния преводач…');
  await call('init',{});
  const cache=await w.caches?.open('nd-lang-1').catch(()=>null);
  for(const key of route){
   const {files,revision}=pairs[key];
   async function fetchPart(file:string){
    const addr='https://huggingface.co/midudev/firefox-translations/resolve/main/'+key+'/'+file+'?rev='+encodeURIComponent(revision);
    const cached=await cache?.match(addr).catch(()=>null);
    if(cached)return cached.arrayBuffer();
    const res=await fetch(addr,{signal:AbortSignal.any([signal,AbortSignal.timeout(120000)]),referrerPolicy:'no-referrer',credentials:'omit'});
    if(!res.ok)throw Error('Няма достъп до езиковия пакет.');
    const buf=await res.arrayBuffer();
    if(buf.byteLength<10000||buf.byteLength>70000000)throw Error('Невалиден езиков пакет.');
    if(cache)await cache.put(addr,new Response(buf)).catch(()=>{});
    return buf
   }
   progress('Езиков пакет '+key.toUpperCase()+' · '+Math.ceil(pairs[key].bytes/1000000+5)+' MB');
   const [model,lex,...vocabs]=await Promise.all([files.model,files.lex,...(files.vocab?[files.vocab]:[files.srcvocab,files.trgvocab])].map(fetchPart));
   await call('loadModel',{key,modelName:files.model,model,lex,vocabs},[model,lex,...vocabs]);
  }
  return {destroy,batch:(texts:string[])=>call('translate',{texts,route,html:false})}
 }catch(e){destroy();throw e}
}
async function create(from:string,to:string,progress:any,signal:AbortSignal){
 if(from===to)throw Error('Избери два различни езика.');
 let engine:any;
 if(w.Translator){
  try{
   progress('Подготовка на браузърния преводач…');
   const t=await w.Translator.create({sourceLanguage:from,targetLanguage:to,signal,monitor:(m:any)=>m.addEventListener('downloadprogress',(e:any)=>progress('Изтегляне на езиков пакет · '+Math.round(e.loaded*100)+'%'))});
   engine={destroy:()=>t.destroy(),batch:async(lines:string[])=>{const out=[];for(const line of lines)out.push(await t.translate(line,{signal}));return out}}
  }catch(e){signal.throwIfAborted()}
 }
 if(!engine)engine=await firefox(from,to,progress,signal);
 return {destroy:engine.destroy,async page(text:string){
  const blocks=parts(text,to==='bg'&&from!=='ru'&&from!=='uk');
  const items=blocks.map((raw,i)=>({i,val:raw.literal?'':raw.value.trim()})).filter(({val})=>/\p{L}{2}/u.test(val)&&!/^(\S+@\S+|https?:\/\/\S+|[A-Z]{2}\d{2}[\dA-Z ]+)$/u.test(val));
  for(let i=0;i<items.length;i+=8){
   signal.throwIfAborted();
   const batch=items.slice(i,i+8),values=await engine.batch(batch.map(b=>b.val));
   batch.forEach((b,j)=>{
    if(!values[j]?.trim())throw Error('Непълен превод.');
    if(String(b.val.match(/\d+/g))!==String(values[j].match(/\d+/g)))throw Error('Променени числа в превода.');
    blocks[b.i].value=blocks[b.i].value.replace(b.val,()=>values[j].trim())
   });
  }
  return blocks.map(part=>part.value).join('')
 }}
}
// Server translation into Bulgarian: one request per page, or per chunk when
// a page exceeds the request limit. Line structure is kept one to one.
const SERVER_CHARS=12000,SERVER_LINES=400;
const serverLangs=['en','nl','de','tr','fr','ru','uk','el','it','ro','es','pl'];
// The same \d+ groups must be present on each line; word order may differ.
const digits=(s:string)=>(s.match(/\d+/g)||[]).sort().join(',');
type Route={server?:boolean,local?:number};
async function serverRequest(from:string,text:string,kind:string,signal:AbortSignal){
 const down=(message:string,off:boolean)=>Object.assign(Error(message),{down:off});
 const token=await Promise.resolve(w.ND?.token?.()).catch(()=>null);
 signal.throwIfAborted();
 if(!token)throw down('Няма вход в CRM.',true);
 let res:any;
 try{
  // The platform ends the server call after two minutes; no client timer.
  res=await w.fetch('/api/assistant',{method:'POST',signal,headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
   body:JSON.stringify({action:'translate_text',from,to:'bg',text,...(kind?{kind}:{})})});
 }catch(e){signal.throwIfAborted();throw down('Няма връзка със сървъра.',true)}
 const data=await res.json().catch(()=>null);
 signal.throwIfAborted();
 if(!res.ok||!data?.ok||!Array.isArray(data.lines))throw down(data?.error||'Сървърът не отговори.',res.status>=500&&res.status!==502||[401,403,429].includes(res.status));
 return data.lines as string[];
}
async function serverPage(source:string,from:string,signal:AbortSignal,progress:(s:string)=>void){
 const lines=source.split('\n');
 // A single line longer than the limit is split at spaces and joined again.
 const units:{line:number,text:string}[]=[];
 lines.forEach((text,line)=>{
  while(text.length>SERVER_CHARS-200){
   let end=text.lastIndexOf(' ',SERVER_CHARS-200);
   if(end<SERVER_CHARS/2)end=SERVER_CHARS-200;
   units.push({line,text:text.slice(0,end)});text=text.slice(end);
  }
  units.push({line,text});
 });
 const chunks:typeof units[]=[];
 let size=0;
 for(const u of units){
  const last=chunks.at(-1);
  if(last&&size+u.text.length+1<=SERVER_CHARS&&last.length<SERVER_LINES){last.push(u);size+=u.text.length+1}
  else{chunks.push([u]);size=u.text.length}
 }
 const kind=w.NDTrStats?.kind?.(source);
 const out=lines.map(()=>[] as string[]);
 for(let c=0;c<chunks.length;c++){
  const chunk=chunks[c];
  progress(chunks.length>1?'Превод с ИИ на сървъра · част '+(c+1)+' от '+chunks.length+'…':'Превод с ИИ на сървъра…');
  const values=await serverRequest(from,chunk.map(u=>u.text).join('\n'),kind&&kind!=='Неопределен вид'?kind:'',signal);
  if(values.length!==chunk.length)throw Error('Непълен превод.');
  chunk.forEach((u,j)=>{
   const value=typeof values[j]==='string'?values[j].replace(/\r?\n/g,' '):'';
   if(/\p{L}/u.test(u.text)&&!value.trim())throw Error('Непълен превод.');
   if(digits(u.text)!==digits(value))throw Error('Променени числа в превода.');
   if(u.text.trim()||value.trim())out[u.line].push(value);
  });
 }
 return out.map((parts,i)=>lines[i].trim()?lines[i].match(/^\s*/)![0]+parts.map(s=>s.trim()).filter(Boolean).join(' '):'').join('\n');
}
// Route free text by its own language, regardless of cover captions in a
// previously saved translation. Preserve the ordinal of every non-empty row.
// With opts.route, prose into Bulgarian goes to the server first and falls back
// to the local engine; route.server=false then skips the server for the batch.
async function content(source:string,from:string,to:string,translate:(s:string,lang:string)=>Promise<string>,opts:{progress?:(s:string)=>void,signal?:AbortSignal,route?:Route}={}){
 const S=w.NDTrStats;
 const terms=from==='nl'&&to==='bg'?S.structured(source):null;
 if(terms&&!S.remaining(source,terms,to).length)return {text:terms,via:'Терминологичен речник'};
 if(from===to)throw Error('same');
 if(to!=='bg')return {text:await translate(source,from),via:'Машинен превод с ИИ'};
 // A known heading can otherwise mask a sentence in another language.
 // Only load the additional language data for ambiguous prose, never for
 // an already recognised structured invoice or a list of name fields.
 const prose=source.split('\n').filter(line=>!line.includes(':')&&/\p{Ll}{2,}\s+\p{Ll}+\s+\p{Ll}{2,}/u.test(line));
 if(prose.length)await S.prepareLanguage(prose);
 const rows=S.fieldPlan(source,from);
 const groups=new Map<string,any[]>();
 for(const row of rows){
  if(row.lang){
   const parts=groups.get(row.lang)||[];
   parts.push(row);groups.set(row.lang,parts);
  }
 }
 let fallback=false;
 const route=opts.route||{};
 if(groups.size&&serverLangs.includes(from)&&w.ND?.token){
  const progress=opts.progress||(()=>{}),signal=opts.signal||new AbortController().signal;
  if(route.server!==false&&w.navigator?.onLine!==false){
   try{return {text:await serverPage(source,from,signal,progress),via:'Превод с ИИ (сървър)'}}
   catch(e:any){
    signal.throwIfAborted();
    if(e.down)route.server=false;
    progress('Сървърът не завърши превода ('+(e.message||'грешка')+'). Превеждам на устройството…');
   }
  }else progress('Няма връзка със сървъра. Превеждам на устройството…');
  route.local=(route.local||0)+1;fallback=true;
 }
 for(const [lang,parts] of groups){
  // One batch per language and page. Fail closed if a model swallows a line.
  const result=await translate(parts.map(p=>p.raw).join('\n'),lang);
  const lines=result.split('\n');
  if(lines.length!==parts.length||lines.some(s=>!s.trim()))throw Error('Непълен превод.');
  parts.forEach((p,i)=>{p.text=(p.prefix||'')+lines[i]});
 }
 const text=rows.map((r:any)=>r.text).join('\n');
 if(rows.some((r:any)=>r.raw.trim()&&!r.text.trim()))throw Error('Непълен превод.');
 return {text,via:groups.size?(fallback?'Машинен превод с ИИ на устройството · резервен':'Машинен превод с ИИ'):'Локален речник за полета'};
}
w.NDLocalTranslate={create,content}
})(window);
