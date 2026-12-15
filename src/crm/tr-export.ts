/* Browser-local exports for Documents > Translation. No remote scripts, fonts or data transfers. */
;(function(w:any){
'use strict';
type Input={documents?:number,pages:{name:string,page:number,text:string,period?:string,from?:string,title?:string}[],from:string,to:string,rate:number,count?:number,total?:number,
 client?:string,issueDate?:string,number?:string,provider?:string,details?:string};
const xml=(value:any)=>String(value??'').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
const clean=(value:any)=>String(value??'').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g,'').replace(/\r\n?/g,'\n');
const lang=(s:string)=>clean(s).trim().toLocaleLowerCase('bg-BG');
const title=(d:Input)=>'Превод от '+lang(d.from)+' на '+lang(d.to)+' език';
const mark='Неофициален превод за преглед';
const seg=typeof Intl.Segmenter==='function'?new Intl.Segmenter('bg',{granularity:'grapheme'}):null;
const split=(s:string)=>seg&&/[\p{M}\u200D\uD800-\uDBFF]/u.test(s)?Array.from(seg.segment(s),x=>x.segment):Array.from(s);
const fontFace=(bold:boolean)=>(bold?'bold ':'')+'120px Arial,sans-serif';
type Row={text:string,bold:boolean,h:number,amount?:string,size:number};
type Sheet={head:string[],period:string,caption:string,rows:Row[]};
function sheets(d:Input){
 const ctx=typeof document==='undefined'?null:document.createElement('canvas').getContext('2d');
 const widths=new Map<string,number>(),out:Sheet[]=[];
 function wrap(s:string,size:number,bold=false,room=488){
  if(ctx)ctx.font=fontFace(bold);
  const a:string[]=[],limit=room*120/size;
  function width(g:string){
   const key=(bold?'b':'n')+g;
   if(!widths.has(key))widths.set(key,ctx?.measureText(g).width??72);
   return widths.get(key)!;
  }
  let line='',n=0;
  function next(){a.push(line);n=0;line=''}
  for(const word of s.replace(/\t/g,'    ').match(/[€$£] +[\d.,]+|\S+|\s+/gu)||[]){
   const parts=split(word);
   if(n&&word.trim()&&n+parts.reduce((sum,g)=>sum+width(g),0)>limit)next();
   for(const g of parts){const size=width(g);if(n&&n+size>limit)next();n+=size;line+=g}
  }
  next();return a;
 }
 for(const p of pages(d)){
  const period=clean(p.period).trim();
  const language=clean(p.from||d.from).trim();
  if(!language)throw Error('Посочи изходен език за всяка страница.');
  const head=wrap('Превод от '+language[0].toLocaleUpperCase('bg-BG')+language.slice(1)+' език',16,true);
  const room=690-head.length*20;
  let rows:Row[]=[],remain=room,continued=false;
  function push(){
   out.push({head,period,caption:'Стр. '+p.page+(continued?' · Продължение':''),rows});
   rows=[];remain=room;continued=true;
  }
  // The same wrapping drives all four views. Keep totals in a right-aligned
  // column and fit the largest legible invoice size on the original sheet.
  const source=clean(p.text).split('\n');
  const layout=(size:number)=>source.map(raw=>{
   const bold=/^\s*(Операция|Салдо|Общо с ДДС|Номер на фактура|Описание|Седмица)(?!\p{L})/iu.test(raw);
   const item=raw.match(/^(.+\S)[ \t]+((?:[€$£]|EUR|BGN|USD|GBP)\s*(?:[-−]?\s*[\d.,]+|[-−])|[-−]?[\d.,]+\s*(?:[€$£]|EUR|BGN|USD|GBP))\s*$/u)
    ||raw.match(/^(Описание\s+•)\s+(Общо)$/u);
   const cell=item&&wrap(item[2],size,bold,90).length===1?item:null;
   const lines=cell?wrap(cell[1],size,bold,402):wrap(raw,size,bold);
   return lines.map((text,i)=>({text,bold,size,h:text.trim()?(size===9.5?12:14):7,
    amount:cell&&i===lines.length-1?cell[2]:undefined}));
  });
  let lines=layout(source.length<=52?10.5:9.5);
  if(source.length<=52&&lines.flat().reduce((sum,r)=>sum+r.h,0)>room)lines=layout(9.5);
  for(const group of lines){
   const needed=group.reduce((sum,r)=>sum+r.h,0);
   if(rows.length&&(group[0].bold&&remain<2*group[0].h||needed>remain&&needed<=room))push();
   for(const row of group){
    if(remain<row.h&&rows.length)push();
    rows.push(row);remain-=row.h;
   }
  }
  if(rows.length)push();
 }
 return out;
}
function sheetHTML(p:Sheet,i:number){
 return '<article class="sheet"><h1>'+p.head.map(xml).join('<br>')+'</h1><div class="body">'+
  p.rows.map(r=>'<div class="'+(r.bold?'key':r.h===7?'gap':'')+(r.amount?' line-total':'')+(r.size>10?' roomy':'')+'">'+
   (r.amount?'<span>'+xml(r.text)+'</span><span>'+xml(r.amount)+'</span>':xml(r.text))+'</div>').join('')+
  '</div><footer><span>'+xml([p.caption,p.period].filter(Boolean).join(' · '))+'</span><span>'+mark+'</span><span>Страница '+(i+1)+'</span></footer></article>';
}
function pages(d:Input){
 if(!d.pages?.length||d.pages.some(p=>!clean(p.text).trim()))throw Error('Попълни превода на всяка страница преди изтегляне.');
 return d.pages;
}
const money=(cents:number)=>(cents/100).toLocaleString('bg-BG',{minimumFractionDigits:2,maximumFractionDigits:2})+' €';
function invoiceHTML(d:Input){
 const n=d.count??d.pages.length,price=Math.round((Number(d.rate)+Number.EPSILON)*100);
 if(!Number.isSafeInteger(n)||n<1||!Number.isSafeInteger(price*n)||price<0)throw Error('Провери броя страници и цената.');
 const total=d.total==null?price*n:Math.round((Number(d.total)+Number.EPSILON)*100);
 if(!Number.isSafeInteger(total)||total<0)throw Error('Провери общата сума.');
 const adjustment=total-price*n;
 const m=(d.issueDate||'').match(/^(\d{4})-(\d\d)-(\d\d)$/);
 const date=m?m[3]+'.'+m[2]+'.'+m[1]:d.issueDate;
 const field=(s:string,v?:string)=>'<div><small>'+s+'</small><p>'+xml(v||'—')+'</p></div>';
 return '<article><small>Проект за проверка</small><h1>Фактура № '+xml(d.number||'—')+'</h1><p>'+xml(date)+'</p>'+
  '<section>'+field('Доставчик',d.provider)+field('Получател',d.client)+'</section>'+
  '<table><thead><tr><th>Услуга</th><th>Страници</th><th>За страница</th><th>Сума</th></tr></thead>'+
  '<tbody><tr><td>'+xml(title(d))+(d.documents?' · '+xml(d.documents)+' док.':'')+'</td><td>'+n+'</td><td>'+money(price)+'</td><td>'+money(price*n)+'</td></tr>'+
  (adjustment?'<tr><td colspan="3">Корекция на сумата</td><td>'+money(adjustment)+'</td></tr>':'')+'</tbody></table>'+
  '<h2>Общо '+money(total)+'</h2>'+(d.details?field('Допълнителни данни',d.details):'')+
  '<footer>Проект за проверка. Фактурата не е издадена.</footer></article>';
}
function preview(d:Input,invoice=false){
 const contents=invoice?invoiceHTML(d):sheets(d).map(sheetHTML).join('');
 return '<!DOCTYPE html><html lang="bg"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">'+
  '<title>'+xml(invoice?'Фактура за преглед':title(d))+'</title><style>'+
  '@page{size:A4;margin:13mm}*{box-sizing:border-box}body{margin:0;background:#f3efeb;color:#211c1d;font:11pt/1.45 Arial,sans-serif;overflow-wrap:anywhere}'+
  'article{background:white;margin:10px auto;max-width:210mm;padding:13mm;box-shadow:0 2px 6px #37262118}article+article{page-break-before:always;break-before:page}'+
  'small{font-size:9pt;font-weight:bold;color:#7a092a}h1{font-size:16pt;margin:5px 0;color:#690924}header{font-size:10pt;border-bottom:1px solid #bc984d;padding-bottom:10px;margin-bottom:16px;color:#625455}'+
  '.body,p{white-space:pre-wrap;tab-size:4}.body{orphans:2;widows:2}section{display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:20px 0;border-top:1px solid #bc984d}p{margin:3px 0 16px}'+
  'table{width:100%;border-collapse:collapse;font-size:10.5pt}th,td{text-align:right;border-bottom:1px solid #d5c6b8;padding:8px}th{color:#690924}th:first-child,td:first-child{text-align:left}h2{text-align:right;color:#690924;font-size:15pt}footer{margin-top:42px;border-top:1px solid #bc984d;padding-top:10px;color:#625455;font-size:10pt}'+
  '.sheet{display:flex;flex-direction:column;min-height:297mm;color:#222b34;font:9.5pt/12pt Arial,sans-serif}.sheet h1{font-size:16pt;line-height:20pt;color:#153a60;margin:0 0 10pt;border-bottom:1px solid #bac4ce}.sheet header{color:#24384e;border-color:#bac4ce;font-size:10.5pt;line-height:14pt;padding:2pt 0 7pt;margin:0 0 5pt}.meta{font-size:8.5pt;color:#657383;margin-bottom:8pt}'+
  '.sheet .body{flex:1;white-space:pre-wrap;orphans:1;widows:1}.sheet .body>div{min-height:12pt}.sheet .body>.gap{min-height:7pt;line-height:7pt}.key{font-weight:bold;color:#153a60}.sheet footer{display:flex;justify-content:space-between;align-items:end;gap:6pt;color:#687584;border:0;border-bottom:1px solid #bac4ce;padding:8pt 0 4pt;margin:0;font:8pt/10pt Arial,sans-serif}'+
  '.sheet .roomy:not(.gap){font-size:10.5pt;line-height:14pt}.line-total{display:flex;justify-content:space-between;align-items:baseline;gap:8pt;flex-wrap:wrap}.line-total span:last-child{margin-left:auto;font-variant-numeric:tabular-nums}'+
  '@media screen and (max-width:760px){.sheet{min-height:0}.sheet footer{flex-wrap:wrap}}'+
  '@media screen and (max-width:760px){article{padding:18px 14px;margin:0 auto 10px}h1{font-size:14pt}th,td{font-size:9pt;padding:5px 2px}section{grid-template-columns:1fr}}'+
  '@media screen{body{padding:10px;background:linear-gradient(130deg,#e1c4c9,#fffcf8 48%,#e0c49d);min-height:100vh}article{border:1px solid #c8ae83;border-radius:6px;box-shadow:0 6px 24px #4e32272b}.sheet h1,.key{color:#6b001e}}'+
  '@media print{.sheet{min-height:269mm}body{background:white}article{padding:0;box-shadow:none;margin:0;max-width:none}}</style></head><body>'+contents+'</body></html>';
}
function print(d:Input,invoice=false){
 const html=preview(d,invoice),tab=w.open('','_blank');
 if(!tab)throw Error('Разреши изскачащите прозорци за печат.');
 tab.opener=null;tab.document.open();tab.document.write(html);tab.document.close();
 const ribbon=tab.document.createElement('div');
 ribbon.textContent=invoice?'Имоти Надежда · Проект на фактура':'Имоти Надежда · Легализиран превод';
 const theme=tab.document.createElement('style');
 theme.textContent='@media print{#tr-print{display:none}}#tr-print{max-width:210mm;margin:auto;border-radius:8px;padding:22px;box-sizing:border-box;font:bold 20px Arial;color:#fff4db;border-bottom:3px solid #d5b67c;background:linear-gradient(105deg,#430014,#7a0120 61%,#500014)}';
 ribbon.id='tr-print';tab.document.head.append(theme);tab.document.body.prepend(ribbon);
 tab.focus();tab.print();
}
function download(blob:Blob,name:string){
 const a=document.createElement('a'),url=URL.createObjectURL(blob);
 try{a.download=name.replace(/[\\/:*?"<>|\x00-\x1f]/g,'-');a.href=url;document.body.appendChild(a);a.click()}
 finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
}
// Store Open Packaging Convention parts without a remote ZIP dependency.
function zip(entries:Record<string,string|Uint8Array>,type='application/vnd.openxmlformats-officedocument.wordprocessingml.document'){
 const utf8=new TextEncoder(),blocks:BlobPart[]=[],dir:BlobPart[]=[];
 const table=Uint32Array.from({length:256},(_,c)=>{for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0);return c});
 const u16=(...ns:number[])=>new Uint8Array(ns.flatMap(n=>[n,n>>>8]));
 const u32=(...ns:number[])=>new Uint8Array(ns.flatMap(n=>[n,n>>>8,n>>>16,n>>>24]));
 let pos=0,bytes=0;
 for(const [name,s] of Object.entries(entries)){
  const file=utf8.encode(name),data=typeof s==='string'?utf8.encode(s):s;let crc=-1;
  for(const x of data)crc=(crc>>>8)^table[(crc^x)&255];
  const base=[u16(20,0x800,0,0,33),u32(~crc,data.length,data.length),u16(file.length,0)];
  blocks.push(u32(0x04034b50),...base,file,data.buffer as ArrayBuffer);
  dir.push(u32(0x02014b50),u16(20),...base,u16(0,0,0),u32(0,pos),file);
  pos+=30+file.length+data.length;bytes+=46+file.length;
 }
 const n=Object.keys(entries).length;
 return new Blob([...blocks,...dir,u32(0x06054b50),u16(0,0,n,n),u32(bytes,pos),u16(0)],{type});
}
function docxBlob(d:Input){
 const prolog='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',ns='http://schemas.openxmlformats.org/';
 const word=ns+'wordprocessingml/2006/main',rels=ns+'officeDocument/2006/relationships';
 const rule='<w:pBdr><w:bottom w:val="single" w:sz="4" w:space="4" w:color="BAC4CE"/></w:pBdr>';
 const run=(text:string,size:number,color:string,bold=false)=>'<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>'+(bold?'<w:b/>':'')+
  '<w:color w:val="'+color+'"/><w:sz w:val="'+size+'"/></w:rPr><w:t xml:space="preserve">'+xml(text)+'</w:t></w:r>';
 function para(text:string,size:number,color:string,h:number,bold=false,under=false,after=0,section='',amount?:string){
  return '<w:p><w:pPr><w:widowControl w:val="0"/>'+(under?rule:'')+
   (amount?'<w:tabs><w:tab w:val="right" w:pos="10400"/></w:tabs>':'')+'<w:wordWrap w:val="1"/><w:spacing w:before="0" w:after="'+after+'" w:line="'+(h*20)+'" w:lineRule="exact"/>'+section+'</w:pPr>'+run(text,size,color,bold)+(amount?'<w:r><w:tab/></w:r>'+run(amount,size,color,bold):'')+'</w:p>';
 }
 const files:Record<string,string>={},periods=new Map<string,number>();
 let types='',links='';
 function footer(period:string){
  const found=periods.get(period);if(found)return found;
  const n=periods.size+1;periods.set(period,n);
  types+='<Override PartName="/word/footer'+n+'.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>';
  links+='<Relationship Id="rId'+n+'" Type="'+rels+'/footer" Target="footer'+n+'.xml"/>';
  const small=(t:string)=>run(t,16,'687584'),tab='<w:r><w:tab/></w:r>';
  files['word/footer'+n+'.xml']=prolog+'<w:ftr xmlns:w="'+word+'"><w:p><w:pPr>'+rule+
   '<w:tabs><w:tab w:val="center" w:pos="5215"/><w:tab w:val="right" w:pos="10430"/></w:tabs><w:spacing w:after="0" w:before="0"/></w:pPr>'+
   small(period)+tab+small(mark)+tab+small('Страница ')+'<w:fldSimple w:instr="PAGE">'+small('1')+'</w:fldSimple></w:p></w:ftr>';
  return n;
 }
 const list=sheets(d);
 const body=list.map((s,i)=>{
  const sect='<w:sectPr><w:footerReference w:type="default" r:id="rId'+footer([s.caption,s.period].filter(Boolean).join(' · '))+'"/><w:type w:val="nextPage"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="737" w:right="737" w:bottom="1120" w:left="737" w:header="450" w:footer="737" w:gutter="0"/></w:sectPr>';
  const last=i===list.length-1;
  return s.head.map(t=>para(t,32,'153A60',22,true,true,180)).join('')+
   s.rows.map((r,j)=>para(r.text,2*r.size,r.bold?'153A60':'222B34',r.h,r.bold,false,0,!last&&j===s.rows.length-1?sect:'',r.amount)).join('')+(last?sect:'');
 }).join('');
 const relationships=prolog+'<Relationships xmlns="'+ns+'package/2006/relationships">';
 return zip({
  '[Content_Types].xml':prolog+'<Types xmlns="'+ns+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'+types+'</Types>',
  '_rels/.rels':relationships+'<Relationship Id="rId1" Type="'+rels+'/officeDocument" Target="word/document.xml"/></Relationships>',
  'word/_rels/document.xml.rels':relationships+links+'</Relationships>',
  'word/document.xml':prolog+'<w:document xmlns:w="'+word+'" xmlns:r="'+rels+'"><w:body>'+body+'</w:body></w:document>',...files
 });
}
// A tiny Type 3 font per 220 distinct graphemes. Only the glyphs in this document
// are rasterized (~780 dpi at 11 pt). ToUnicode keeps Cyrillic searchable/copyable.
// PDF streams and xref offsets are ASCII; source strings are never PDF commands.
async function pdfBlob(d:Input){
 const src=sheets(d),canvas=document.createElement('canvas');
 canvas.width=320;canvas.height=220;
 const ctx=canvas.getContext('2d',{willReadFrequently:true});
 if(!ctx)throw Error('Използвай „Печат“ и избери „Запазване като PDF“.');
 ctx.font='120px Arial,sans-serif';ctx.textBaseline='alphabetic';
 const objects=['','',''],put=(s:string)=>objects.push(s)-1;
 const stream=(s:string)=>'<< /Length '+s.length+' >>\nstream\n'+s+'\nendstream';
 const hex=(n:number)=>n.toString(16).padStart(2,'0');
 const unicode=(s:string)=>s.split('').map(c=>c.charCodeAt(0).toString(16).padStart(4,'0')).join('');
 type Glyph={text:string,width:number,font:number,code:string,ref:number};
 const chars=new Map<string,Glyph>(),fonts:Glyph[][]=[];
 function glyph(text:string,bold:boolean):Glyph{
  const key=(bold?'b':'n')+text;
  const found=chars.get(key);if(found)return found;
  if(chars.size>=4096)throw Error('Твърде много различни знаци. Избери „Запазване като PDF“ от „Печат“.');
  const c=ctx!;c.font=fontFace(bold);
  const metrics=c.measureText(text),width=+metrics.width.toFixed(3);
  const left=Math.max(0,Math.ceil(metrics.actualBoundingBoxLeft||0))+3;
  const right=Math.ceil(Math.max(width,metrics.actualBoundingBoxRight||0))+3;
  const up=Math.ceil(Math.max(0,metrics.actualBoundingBoxAscent||0))+3;
  const down=Math.ceil(Math.max(0,metrics.actualBoundingBoxDescent||0))+3;
  const gw=left+right,gh=up+down;
  if(gw>canvas.width||gh>canvas.height)throw Error('Сложен символ. Избери „Запазване като PDF“ от „Печат“.');
  let proc=width+' 0 '+(-left)+' '+(-down)+' '+right+' '+up+' d1\n';
  if(text.trim()){
   c.clearRect(0,0,gw,gh);c.fillText(text,left,up);
   const rgba=c.getImageData(0,0,gw,gh).data;
   let pixels='';
   for(let y=0;y<gh;y++){
    for(let i=0;i<gw;i+=8){
     let byte=0;
     for(let j=0;j<8;j++)if(i+j>=gw||rgba[(y*gw+i+j)*4+3]<112)byte|=128>>>j;
     pixels+=hex(byte);
    }
    pixels+='\n';
   }
   proc+='q '+gw+' 0 0 '+gh+' '+(-left)+' '+(-down)+' cm\nBI /W '+gw+' /H '+gh+' /IM true /BPC 1 /F /AHx ID\n'+pixels+'>\nEI\nQ';
  }
  const font=Math.floor(chars.size/220),group=fonts[font]||(fonts[font]=[]);
  const g={text,width,font,code:hex(group.length+1),ref:put(stream(proc))};
  chars.set(key,g);group.push(g);return g;
 }
 const tokenize=(s:string,bold=false)=>split(s).map(g=>glyph(g,bold));
 const streams:string[]=[];
 let cmd='',y=0;
 function draw(arr:Glyph[],x:number,base:number,size:number,color:string){
  if(!arr.length)return;
  let current=-1,run='';
  cmd+=color+' rg BT '+x+' '+base+' Td ';
  for(const g of arr){
   if(current!==g.font){
    if(run)cmd+='<'+run+'> Tj ';
    current=g.font;run='';cmd+='/F'+current+' '+size+' Tf ';
   }
   run+=g.code;
  }
  cmd+='<'+run+'> Tj ET\n';
 }
 const pause=()=>new Promise<void>(resolve=>setTimeout(resolve,0));
 let lastYield=Date.now();
 for(const p of src){
  const blue='.082 .227 .376',grey='.40 .45 .51';
  const rule=(base:number)=>{cmd+='.73 .77 .81 RG .55 w 37 '+base+' m 558 '+base+' l S\n'};
  y=791;
  for(const t of p.head){draw(tokenize(t,true),37,y,16,blue);y-=20}
  rule(y+4);y-=12;
  for(const row of p.rows){
   const ink=row.bold?blue:'.13 .17 .20';
   draw(tokenize(row.text,row.bold),37,y,row.size,ink);
   if(row.amount){
    const money=tokenize(row.amount,row.bold);
    const width=money.reduce((sum,g)=>sum+g.width*row.size/120,0);
    draw(money,558-width,y,row.size,ink);
   }
   y-=row.h;
  }
  const note=tokenize(mark),number=tokenize('Страница '+(streams.length+1));
  const size=(arr:Glyph[])=>arr.reduce((a,g)=>a+g.width*8/120,0);
  draw(tokenize([p.caption,p.period].filter(Boolean).join(' · ')),37,43,8,grey);draw(note,297.5-size(note)/2,43,8,grey);draw(number,558-size(number),43,8,grey);
  rule(37);streams.push(cmd);cmd='';
  if(Date.now()-lastYield>45){await pause();lastYield=Date.now()}
 }
 const resources=fonts.map((group,i)=>{
  let cmap='/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /ND'+i+' def\n/CMapType 2 def\n1 begincodespacerange\n<00> <ff>\nendcodespacerange\n';
  for(let k=0;k<group.length;k+=96){
   const part=group.slice(k,k+96);
   cmap+=part.length+' beginbfchar\n'+part.map(g=>'<'+g.code+'> <'+unicode(g.text)+'>').join('\n')+'\nendbfchar\n';
  }
  const mapping=put(stream(cmap+'endcmap\nCMapName currentdict /CMap defineresource pop\nend end'));
  const obj=put('<< /Type /Font /Subtype /Type3 /Name /F'+i+' /FontBBox [-320 -220 320 220] /FontMatrix [.0083333333 0 0 .0083333333 0 0] /Resources << >> '+
   '/CharProcs << '+group.map(g=>'/g'+g.code+' '+g.ref+' 0 R').join(' ')+' >> '+
   '/Encoding << /Type /Encoding /Differences [1 '+group.map(g=>'/g'+g.code).join(' ')+'] >> '+
   '/FirstChar 1 /LastChar '+group.length+' /Widths ['+group.map(g=>g.width).join(' ')+'] /ToUnicode '+mapping+' 0 R >>');
  return '/F'+i+' '+obj+' 0 R';
 }).join(' ');
 const kids=streams.map(s=>put('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << '+resources+' >> >> /Contents '+put(stream(s))+' 0 R >>')+' 0 R');
 objects[1]='<< /Type /Catalog /Pages 2 0 R >>';objects[2]='<< /Type /Pages /Count '+kids.length+' /Kids ['+kids.join(' ')+'] >>';
 const chunks=['%PDF-1.4\n'];let pos=chunks[0].length,xref='xref\n0 '+objects.length+'\n0000000000 65535 f \n';
 for(let i=1;i<objects.length;i++){
  const s=i+' 0 obj\n'+objects[i]+'\nendobj\n';xref+=String(pos).padStart(10,'0')+' 00000 n \n';chunks.push(s);pos+=s.length;
 }
 chunks.push(xref+'trailer\n<< /Size '+objects.length+' /Root 1 0 R >>\nstartxref\n'+pos+'\n%%EOF\n');
 return new Blob(chunks,{type:'application/pdf'});
}
async function packageFiles(data:Input,groups:Input['pages'][],format:string,split:boolean,signal:AbortSignal){
 const entries:Record<string,Uint8Array>={};
 const extension=format==='pdf'?'pdf':'docx';
 let size=0;
 for(const [i,pages] of groups.entries()){
  signal.throwIfAborted();
  const part={...data,pages};
  const blob=extension==='pdf'?await pdfBlob(part):docxBlob(part);
  if(!split)return {blob,name:'Превод за преглед.'+extension};
  size+=blob.size;
  if(size>160*1024*1024)throw Error('Раздели износа на по-малки групи.');
  entries['Превод '+String(i+1).padStart(3,'0')+'.'+extension]=new Uint8Array(await blob.arrayBuffer());
  if(i%4===0)await new Promise(r=>setTimeout(r,0));
 }
 signal.throwIfAborted();
 return {blob:zip(entries,'application/zip'),name:'Преводи за преглед.zip'};
}
w.NDExport=Object.freeze({packageFiles,download,preview,print,docxBlob,pdfBlob,
 docx:(d:Input)=>download(docxBlob(d),title(d)+'.docx'),
 pdf:async(d:Input)=>download(await pdfBlob(d),title(d)+'.pdf')});
})(window);
