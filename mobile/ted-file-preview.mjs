// Display the document content locally. Never send a signed document URL to an external viewer.
const limit=12*1024*1024, decode=new TextDecoder();
function check(ok){if(!ok)throw Error('preview');}
async function read(stream,max){
  const reader=stream.getReader(), chunks=[];
  let size=0;
  while(true){
    const {value,done}=await reader.read();
    if(done)break;
    size+=value.length;
    if(size>max){await reader.cancel();throw Error('size');}
    chunks.push(value);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}
function office(bytes){
  const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const u16=i=>d.getUint16(i,true),u32=i=>d.getUint32(i,true);
  let e=bytes.length-22;
  while(e>=0&&bytes.length-e<65560&&u32(e)!==0x06054b50)e--;
  check(e>=0&&u32(e)===0x06054b50&&u16(e+10)<4096&&u32(e+16)+u32(e+12)<=e);
  const paths=new Map();
  let left=limit;
  for(let n=0,p=u32(e+16);n<u16(e+10);n++){
    check(p<e&&u32(p)===0x02014b50);
    const name=decode.decode(bytes.subarray(p+46,p+46+u16(p+28)));
    check(!paths.has(name));paths.set(name,p);
    p+=46+u16(p+28)+u16(p+30)+u16(p+32);
  }
  async function xml(name){
    const p=paths.get(name);check(p!=null);
    const off=u32(p+42),method=u16(p+10),len=u32(p+20),size=u32(p+24);
    check(!(u16(p+8)&1)&&[0,8].includes(method)&&size<=left&&u32(off)===0x04034b50);
    left-=size;
    const start=off+30+u16(off+26)+u16(off+28);
    check(start+len<=e);
    const raw=bytes.subarray(start,start+len);
    const data=method===0?raw:await read(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')),size);
    check(data.length===size);
    const text=decode.decode(data);
    check(!/<!DOCTYPE|<!ENTITY/i.test(text));
    const doc=new DOMParser().parseFromString(text,'application/xml');
    check(!doc.querySelector('parsererror'));
    return doc;
  }
  return {paths,xml};
}
const tags=(root,name)=>Array.from(root.getElementsByTagNameNS('*',name));
const words=root=>tags(root,'t').map(t=>t.textContent).join('');
function add(root,tag,text){
  const el=document.createElement(tag);el.textContent=text;root.appendChild(el);return el;
}
function table(container,rows){
  const grid=add(container,'table','');
  for(const [i,row] of rows.entries()){
    const tr=add(grid,'tr','');
    for(const value of row)add(tr,i?'td':'th',value??'');
  }
}
function csv(text){
  const sep=(text.split(/\r?\n/,1)[0].match(/;/g)||[]).length>(text.split(/\r?\n/,1)[0].match(/,/g)||[]).length?';':',';
  const rows=[];let row=[],value='',quoted=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(c==='"'&&quoted&&text[i+1]==='"'){value+='"';i++;}
    else if(c==='"')quoted=!quoted;
    else if(!quoted&&(c===sep||c==='\n')){
      check(row.length<128&&rows.length<1000);
      row.push(value.replace(/\r$/,''));value='';
      if(c==='\n'){rows.push(row);row=[];}
    }else value+=c;
  }
  if(row.length||value)rows.push(row.concat(value));
  return rows;
}
async function viewOffice(root,bytes,ext){
  const {paths,xml}=office(bytes);
  const names=re=>Array.from(paths.keys()).filter(p=>re.test(p)).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}));
  if(ext==='docx'){
    const doc=await xml('word/document.xml');
    const parts=tags(doc,'p').map(words).filter(s=>s.trim());
    check(parts.length&&parts.length<5000);
    for(const line of parts)add(root,'p',line);
  }else if(ext==='pptx'){
    const slides=names(/^ppt\/slides\/slide\d+\.xml$/);
    check(slides.length&&slides.length<=120);
    const order=slides;
    if(paths.has('ppt/presentation.xml')&&paths.has('ppt/_rels/presentation.xml.rels')){
      const ids=tags(await xml('ppt/presentation.xml'),'sldId');
      const rels=new Map(tags(await xml('ppt/_rels/presentation.xml.rels'),'Relationship').map(r=>[r.getAttribute('Id'),r.getAttribute('Target')]));
      const mapped=ids.map(t=>String(rels.get(t.getAttribute('r:id'))||'').replace(/^\/?(?:ppt\/)?slides\//,'ppt/slides/'));
      if(mapped.length&&mapped.every(k=>slides.includes(k)))order.splice(0,order.length,...mapped);
    }
    for(const [i,k] of order.entries()){
      const list=tags(await xml(k),'p').map(words).filter(s=>s.trim());
      check(list.length<1500);
      add(root,'h3','Слайд '+(i+1));for(const line of list)add(root,'p',line);
      if(!list.length)add(root,'p','Няма текст за преглед.');
    }
  }else{
    const sheets=names(/^xl\/worksheets\/sheet\d+\.xml$/);
    const strings=paths.has('xl/sharedStrings.xml')?tags(await xml('xl/sharedStrings.xml'),'si').map(words):[];
    check(sheets.length&&sheets.length<=30);
    let count=0;
    for(const [i,k] of sheets.entries()){
      const rows=tags(await xml(k),'row');
      check(rows.length<=1000);
      add(root,'h3','Лист '+(i+1));
      table(root,rows.map(r=>{
        const row=[];
        for(const c of tags(r,'c')){
          const col=(c.getAttribute('r')||'').match(/^[A-Z]+/)?.[0];
          const index=col?[...col].reduce((n,a)=>n*26+a.charCodeAt(0)-64,0)-1:row.length;
          check(index<128&&++count<=15000);
          const val=tags(c,'v')[0]?.textContent||'',f=tags(c,'f')[0]?.textContent,type=c.getAttribute('t');
          row[index]=f?'='+f+(val?' → '+val:''):type==='s'?strings[Number(val)]:type==='inlineStr'?words(c):val;
        }
        return row;
      }));
    }
  }
}
export async function show(container,url,name){
  try{
    const u=new URL(url,location.href);
    const ext=(/\.(docx|xlsx|pptx|csv|txt|md)$/i.exec(u.pathname)||/\.(docx|xlsx|pptx|csv|txt|md)$/i.exec(name||''))?.[1].toLowerCase();
    check(ext&&u.origin===location.origin&&/^\/(?:sm|f)\/[\w.-]+$/.test(u.pathname));
    const r=await fetch(u,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000)});
    check(r.ok&&r.body&&Number(r.headers.get('Content-Length')||0)<=limit&&!/text\/html|application\/json/i.test(r.headers.get('Content-Type')||''));
    const bytes=await read(r.body,limit),body=document.createElement('section');
    check(bytes.length);
    if(ext==='csv')table(body,csv(decode.decode(bytes)));
    else if(ext==='txt'||ext==='md')add(body,'pre',decode.decode(bytes));
    else await viewOffice(body,bytes,ext);
    check(body.textContent.trim());
    const note=document.createElement('small');
    note.textContent='Преглед на съдържанието. За оригиналното оформление изтеглете файла.';
    container.replaceChildren(note,body);
  }catch{container.textContent='Неуспешен преглед. Проверете връзката или изтеглете файла за отваряне в неговото приложение.';}
}
