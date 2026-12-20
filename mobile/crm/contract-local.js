/* Optional device-side OCR. Only same-origin code and Bulgarian language
   weights are fetched. Do not retain the images or recognized text. */
const root=new URL('../vendor/ocr-0.11.0/',import.meta.url);
async function weights(signal){
  const res=await fetch(new URL('bul.traineddata.gz',root),{signal,credentials:'omit'});
  if(!res.ok)throw Error('Липсва речникът за разчитане.');
  const bytes=new Uint8Array(await res.arrayBuffer());
  if(bytes[0]!==31||bytes[1]!==139)return bytes;
  const raw=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(raw).arrayBuffer());
}

export async function readLines(pictures,signal){
  const {OCRClient}=await import('../vendor/ocr-0.11.0/lib.js');
  const ocr=new OCRClient(), rows=[];
  const terminate=()=>ocr.destroy();
  signal?.addEventListener('abort',terminate,{once:true});
  try {
    await ocr.loadModel(await weights(signal));
    for(const {data,side} of pictures){
      if(signal?.aborted)throw Error('Спиране на разчитането.');
      const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
      const image=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}));
      try {
        await ocr.loadImage(image);
        const lines=await ocr.getTextBoxes('line');
        rows.push({side,lines});
      }finally{image.close();}
    }
    return rows;
  }finally{signal?.removeEventListener('abort',terminate);await ocr.destroy();}
}

// Accept only explicit, readable labels. Never correct a digit or try to
// complete a name. The editor has a separate guard against changing a party.
function validNumber(x){
  if(!/^\d{10}$/.test(x))return false;
  const sum=[2,4,8,5,10,9,7,3,6].reduce((n,k,i)=>n+k*Number(x[i]),0);
  const a=Number(x.slice(2,4)), m=a%20, d=Number(x.slice(4,6));
  if(sum%11%10!==Number(x[9])||a>52||m<1||m>12||!d)return false;
  const year=Number(x.slice(0,2))+(a>40?2000:a>20?1800:1900);
  const day=new Date(Date.UTC(year,m-1,d));
  return day.getUTCDate()===d&&day.getUTCMonth()===m-1&&day<=new Date();
}
const normalized=s=>s.toUpperCase().replace(/[\s.,–-]/g,'');
const trim=s=>s.replace(/\s+/g,' ').replace(/^[.:,\s]+|[,\s]+$/g,'');
const person=/^[А-ЯЍа-яѝ]{2,}(?:[ ’'-][А-ЯЍа-яѝ]{2,}){0,2}$/u;
const localName=/^[А-Яа-яЍѝ][А-Яа-яЍѝ\- .'’]{1,61}$/u;
function readSide({lines}){
  const rows=lines.map(r=>{
    if(!Number.isFinite(r.confidence)||typeof r.text!=='string')return '';
    const s=trim(r.text);
    if(r.confidence>=.76)return s;
    // Bilingual headings often include inaccurate Latin OCR. Only keep a
    // literal Bulgarian heading. Never use a low-confidence value.
    return r.confidence>=.55?s.match(/^(постоянен адрес|фамилия|име|презиме|бащино име|имена)(?=\s*\/)/iu)?.[0]||'':'';
  });
  const data={};
  let reference='',addressOpen=false;
  const address=[];
  function put(k,v){
    if(!v||v.length>140||/[<>{}\[\]…?_=]|\.\./u.test(v))return;
    if(data[k]&&normalized(data[k])!==normalized(v))throw Error('Разчетени са различни данни за едно поле. Провери снимките.');
    data[k]=v;
  }
  for(const [i,s] of rows.entries()){
    if(!s)continue;
    const label=s.match(/^(фамилия|име|презиме|бащино име|имена)(?:$|[ .:/])/iu);
    if(label){
      const onLine=trim(s.slice(label[1].length));
      const val=person.test(onLine)?onLine:rows[i+1];
      if(!val||!person.test(val)||/^(?:фамилия|име|презиме|бащино име|имена|гражданство|пол|подпис|дата на)/iu.test(val))continue;
      const key={'фамилия':'surname','име':'given','имена':'given','презиме':'middle','бащино име':'middle'}[label[1].toLowerCase()];
      put(key,val);continue;
    }
    const egn=/^ЕГН(?:\s*\/\s*[^0-9]*)?[ .:]*(\d{10})?(?:$|\s)/iu.exec(s);
    if(egn){
      const x=egn[1]||(/^(?:ЕГН|ЕГН\s*\/[^\d]*)[ .:]*$/iu.test(s)?rows[i+1]:'');
      if(validNumber(x))put('egn',x);
      continue;
    }
    const doc=/^(?:Документ(?:а)?|Лична карта|Номер на документа)\s*(?:№|Nо|No|Мо|Но|номер|:)?[.: ]*([а-яА-Яa-zA-Z0-9]{8,10})$/iu.exec(s);
    if(doc&&/\d{4,}/.test(doc[1])){
      reference=doc[1].toUpperCase();
      if(lines[i].confidence>=.87&&/^(?:[A-Z]{2}\d{7}|\d{9})$/.test(reference))put('idNo',reference);
      continue;
    }
    const dt=/^дата на издаване[.: ]*(\d\d)[./-](\d\d)[./-](\d{4})$/iu.exec(s);
    if(dt){
      const iso=dt[3]+'-'+dt[2]+'-'+dt[1],day=new Date(iso+'T00:00:00Z');
      if(day<=new Date()&&Number(dt[3])>=1990&&day.toISOString().slice(0,10)===iso)put('idDate',dt.slice(1).join('.'));
      continue;
    }
    const issuer=/^издаден[ао]? от[.:\s]+(МВР[ -][А-Яа-я \-]{2,50})$/iu.exec(s);
    if(issuer){put('idIssuer',issuer[1]);continue}
    if(/^постоянен адрес(?:[.: /]|$)/iu.test(s))addressOpen=true;
    if(/^(?:място|месторождение|издаден|пол |ръст|дата|валидн|подпис|гражданство|документ)/iu.test(s))addressOpen=false;
    if(!addressOpen)continue;
    const line=trim(s.replace(/^постоянен адрес/iu,''));
    if(!/^(?:[оo][б6]л(?:аст)?|общ(?:ина)?|гр(?:ад)?|с(?:ело)?|ул(?:ица)?|бул|ж\.?\s*к|кв|бл)[.:\s]/iu.test(line))continue;
    const tokens=line.replace(/(^|,\s*)[оo]6л\./giu,'$1обл.').split(/,\s*(?=(?:общ|гр|с\.|ул|бул|ж\.?\s*к|кв|бл)[.\s])/iu);
    for(const t of tokens){
      const place=/^(обл(?:аст)?|общ(?:ина)?|гр(?:ад)?|с(?:ело)?)[.:\s]+(.+)$/iu.exec(t);
      if(place&&localName.test(place[2])){
        put(/^обл/iu.test(place[1])?'region':/^общ/iu.test(place[1])?'municipality':'town',place[2]);
        address.push(t);continue;
      }
      const street=/^(ул(?:ица)?|бул|ж\.?\s*к|кв)[.:\s]+(.+?)(?:\s+(?:№|Nо|No|Мо|Но)\s*(\d{1,4}[а-яА-Я]?))?$/iu.exec(t);
      if(street&&localName.test(street[2].replace(/[„“"«»]/g,''))){
        const bare=/^ул/iu.test(street[1])?street[2]:street[1]+'. '+street[2];
        put('street',bare);put('number',street[3]);address.push(t.replace(/\s+(Nо|No|Мо|Но)\s*(?=\d)/iu,' № '));
      }
    }
  }
  const {surname,given,middle,...fields}=data;
  if(given&&surname&&(middle||given.includes(' ')))fields.name=[given,middle,surname].filter(Boolean).join(' ');
  if(data.town&&data.street&&address.length)fields.address=address.join(', ');
  return {fields,reference};
}
export function pick(input){
  if(!Array.isArray(input)||input.length<1||input.length>2)throw Error('Избери снимка на картата.');
  const sides=input.map(readSide);
  if(sides.length===2){
    const [a,b]=sides;
    const common=[[a.reference,b.reference],...[ 'egn','name','idNo' ].map(k=>[a.fields[k],b.fields[k]])].filter(pair=>pair.every(Boolean));
    if(common.some(([x,y])=>normalized(x)!==normalized(y)))
      throw Error('Двете страни не съвпадат. Провери дали снимките са на една и съща карта.');
    if(!common.length)throw Error('Не се потвърди, че снимките са от една карта. Избери по-ясни снимки или допиши полетата на листа.');
    if((a.fields.name&&b.fields.name)||(a.fields.address&&b.fields.address))throw Error('Провери дали са снимани различните страни на картата.');
  }
  const merged={};
  for(const {fields} of sides)for(const [k,v] of Object.entries(fields)){
    if(merged[k]&&normalized(merged[k])!==normalized(v))throw Error('Различни данни в снимките. Провери и опитай отново.');
    merged[k]=v;
  }
  if(!merged.name&&!merged.address&&!merged.egn)throw Error('Не се разчетоха достатъчно данни. Прикачи по-ясна снимка или допиши полетата ръчно.');
  return merged;
}

// Receipts use the local reader directly. All joins require a matching document
// reference or a checksum-valid EGN. Never place a document number on a receipt.
function receiptSide({lines}) {
  const values={}, refs=new Set(), egndigits=new Set();
  const fail=()=>{throw Error('Противоречиви данни на личната карта. Провери снимките или допиши полетата ръчно.')};
  function put(key,x){
    if(!x||x.length>120||/[<>{}\[\]…?_=]|\.\./u.test(x))return;
    if(values[key]&&normalized(values[key])!==normalized(x))fail();
    values[key]=x;
  }
  const docChars={'А':'A','В':'B','Е':'E','К':'K','М':'M','Н':'H','О':'O','Р':'P','С':'C','Т':'T','Х':'X','І':'I'};
  const docNo=s=>s.toUpperCase().replace(/[А-ЯІ]/gu,x=>docChars[x]||x);
  const rows=lines.map(r=>{
    if(!Number.isFinite(r?.confidence)||typeof r.text!=='string')return '';
    const s=trim(r.text.normalize('NFC'));
    if(r.confidence>=.76)return s
      .replace(/^(Фамилия|Име|Имена|Бащино име|Презиме|Постоянен адрес)\s*\/[^:]{1,36}:\s*/iu,'$1: ')
      .replace(/(^| )(?:(?:[МНЛMN][оеoe])|N[°º])\s*(?=\d)/giu,'$1№ ');
    // A weak bilingual caption is useful only as the label for a separate line.
    return r.confidence>=.55?s.match(/^(постоянен адрес|фамилия|име|презиме|бащино име|имена|ЕГН)(?=\s*\/)/iu)?.[0]||'':'';
  });
  // Reuse the contract parser for labelled name fields only.
  const forNames=rows.map((s,i)=>{
    const label=/^(?:фамилия|име|презиме|бащино име|имена)(?:$|[ .:/])/iu;
    const value=label.test(rows[i-1]||'')&&person.test(s);
    return {confidence:1,text:label.test(s)||value?s:''};
  });
  const parsed=readSide({lines:forNames}).fields;
  if(parsed.name)put('name',parsed.name);
  let address=false;
  const parts=[];
  for(const [i,s] of rows.entries()){
    if(!s)continue;
    const next=rows[i+1]||'';
    const name=s.match(/^(?:три(?:те)? имена|имена)[.: ]+(.+)$/iu);
    if(name&&person.test(name[1])&&name[1].split(' ').length===3&&!/^(?:фамилия|име|бащино|дата|презиме|постоянен)/iu.test(name[1]))put('name',name[1]);
    const egn=s.match(/^ЕГН(?=$|[.: /])(?:\s*\/[^\d]*)?[.: ]*([\d ]*)$/iu);
    if(egn){
      const x=(egn[1]||next).replace(/ /g,'');
      if(/^\d{10}$/.test(x))egndigits.add(x);
      if(validNumber(x))put('egn',x);
      continue;
    }
    const label=s.match(/^(?:Документ(?:а)?|Лична карта|Номер на документа|№ на документа|номер на личната карта)(?=$|[\s.№:/])\s*(?:№|номер)?(?:\s*\/[^\d:]{1,28}?)?[.: ]*((?:[A-ZА-Я]{2})?[\d ]{7,14})?$/iu);
    if(label){
      const ref=docNo(label[1]||next).replace(/ /g,'');
      if(/^(?:[A-Z]{2}\d{7}|\d{9})$/.test(ref))refs.add(ref);
      address=false;continue;
    }
    // A TD1 row on the reverse can corroborate an explicitly printed number.
    // Accept only its nine document characters after verifying the check digit.
    const mrz=docNo(s).replace(/ /g,'').match(/^I[D<]BGR(\d{9}|[A-Z]{2}\d{7})(\d)[A-Z0-9<]{0,15}$/);
    if(mrz){
      const sum=[...mrz[1]].reduce((n,c,j)=>n+parseInt(c,36)*[7,3,1][j%3],0);
      if(sum%10!==Number(mrz[2]))fail();
      refs.add(mrz[1]);address=false;continue;
    }
    if(/^постоянен адрес(?:[.: /]|$)/iu.test(s))address=true;
    if(/^(?:място|месторождение|издаден|пол |ръст|дата|валидн|подпис|гражданство|документ|настоящ адрес|служебен адрес)/iu.test(s))address=false;
    if(!address)continue;
    const row=trim(s.replace(/^постоянен адрес/iu,'')).replace(/(^|[ ,])[оo]6л\./giu,'$1обл.');
    if(/^(?:обл(?:аст)?|общ(?:ина)?|гр(?:ад)?|ул(?:ица)?|кв|ж\.?\s*к|бул|бл|вх|ет|ап)[.:\s]|^№/iu.test(row))parts.push(row);
  }
  if(refs.size>1||egndigits.size>1)fail();
  const tokens=parts.join(', ').split(/[,; ]+\s*(?=(?:обл(?:аст)?|общ(?:ина)?|гр(?:ад)?|ул(?:ица)?|кв|ж\.?\s*к|бул|бл|вх|ет|ап)[.:\s]|№)/iu);
  for(const t of tokens){
    const place=t.match(/^(обл(?:аст)?|общ(?:ина)?|гр(?:ад)?)[.:\s]+(.+)$/iu);
    if(place&&localName.test(place[2]))put(/^обл/iu.test(t)?'region':/^общ/iu.test(t)?'municipality':'town',place[2]);
    const street=t.match(/^(ул(?:ица)?|бул|ж\.?\s*к|кв)[.:\s]+(.{2,86})$/iu);
    if(street&&/^[А-Яа-яЍѝ0-9„“"«» .’'-]+$/u.test(street[2])&&/[А-Яа-я]{2}/u.test(street[2])){
      const bare=street[2].match(/^(.+[а-яА-Я"»“])\s+(\d{1,4}[а-яА-Я]?)$/u);
      const value=bare?bare[1]:street[2];
      put('street',/^ул/iu.test(street[1])?value:street[1]+'. '+value);
      if(bare)put('number',bare[2]);
    }
    const number=t.match(/^№\s*(\d{1,4}[А-Яа-я]?)$/u);
    if(number)put('number',number[1]);
  }
  // A separately read number without the street is ambiguous.
  if(!values.street)delete values.number;
  const extra=tokens.filter(t=>/^(?:бл|вх|ет|ап)[.:\s]+-?(?:\d{1,4}[А-Яа-я]?|[А-Яа-я])$/iu.test(t));
  if(extra.length&&values.street)values.number=[values.number,...extra].filter(Boolean).join(', ');
  return {values,reference:[...refs][0],egn:[...egndigits][0],rows};
}
function pairedCard(input){
  if(!Array.isArray(input)||input.length!==2||!['front','back'].every(side=>input.some(x=>x?.side===side&&Array.isArray(x.lines))))
    throw Error('Прикачи лице и гръб на една и съща лична карта.');
  const [a,b]=input.map(receiptSide);
  if(['egn','reference'].some(k=>a[k]&&b[k]&&a[k]!==b[k]))
    throw Error('Двете страни не съвпадат. Провери дали снимките са на една и съща карта.');
  if(!(a.reference&&b.reference||a.values.egn&&b.values.egn))
    throw Error('Няма общ номер за сверяване. Снимай ясно и двете страни с целия долен ред или допиши полетата ръчно.');
  if((a.values.name&&b.values.name)||((a.values.street||a.values.town)&&(b.values.street||b.values.town)))
    throw Error('Провери дали са снимани различните страни на картата.');
  for(const [key,value] of Object.entries(a.values))if(b.values[key]&&normalized(value)!==normalized(b.values[key]))
    throw Error('Различни данни в снимките. Провери и опитай отново.');
  const fields={...a.values,...b.values};
  if(!fields.name&&!fields.egn&&!fields.town&&!fields.street)throw Error('Не се разчетоха достатъчно данни. Прикачи по-ясни снимки.');
  return {fields,a,b};
}
export function receiptFields(input){
  return pairedCard(input).fields;
}
async function readBoth(files,signal){
  if(!Array.isArray(files)||files.length!==2||!['front','back'].every(side=>files.some(f=>f?.side===side&&typeof f.data==='string'&&f.data.length))||files[0].data===files[1].data)
    throw Error('Прикачи две различни снимки на лицето и гърба.');
  if(signal?.aborted)throw Error('Разчитането е спряно.');
  const rows=await readLines(files,signal);
  if(signal?.aborted)throw Error('Разчитането е спряно.');
  return rows;
}
export async function readReceipt(files,signal){
  return receiptFields(await readBoth(files,signal));
}

// Preliminary contracts have a single address line. Preserve the printed
// locality and street type, including villages, districts and block numbers.
function permanentAddress(rows){
  const block=[];
  let active=false;
  for(const s of rows){
    const header=/^постоянен адрес(?:[.: /]|$)/iu.test(s);
    if(header){
      if(active)return '';
      active=true;
    }
    if(!active)continue;
    if(/^(?:място|месторождение|издаден|пол |ръст|дата|валидн|подпис|гражданство|документ|настоящ адрес|служебен адрес|орган|мвр|I[D<]BGR)/iu.test(s))break;
    const line=trim(header?s.replace(/^постоянен адрес/iu,''):s).replace(/(^|[ ,])[оo]6л\./giu,'$1обл.');
    if(header&&(!line||line.startsWith('/')))continue;
    if(!/^(?:обл(?:аст)?|общ(?:ина)?|гр(?:ад)?|с(?:ело)?|ул(?:ица)?|кв|ж\.?\s*к|бул(?:евард)?|бл(?:ок)?|вх(?:од)?|ет(?:аж)?|ап(?:артамент)?|район)[.:\s]|^№/iu.test(line))break;
    if(!/^[А-Яа-яЍѝ0-9„“”"«» №,.’'/-]+$/u.test(line)||line.includes('..'))return '';
    block.push(line);
  }
  const value=block.join(', ');
  if(value.length>240||!/(?:^|[ ,])(?:гр(?:ад)?|с(?:ело)?)[.:\s]+[А-Яа-яЍѝ]{2}/iu.test(value))return '';
  return /(?:^|[ ,])(?:(?:ул(?:ица)?|кв|ж\.?\s*к|бул(?:евард)?|бл(?:ок)?)[.:\s]+\S|№\s*\d)/iu.test(value)?value:'';
}

export function partyFields(input){
  const {fields,a,b}=pairedCard(input);
  const result={};
  if(fields.name)result.name=fields.name;
  if(fields.egn)result.egn=fields.egn;
  // Do not infer the document number from a single reading or the EGN.
  if(a.reference&&b.reference)result.idNo=a.reference;
  if(!result.name&&!result.egn)throw Error('Не се разчетоха имена или ЕГН. Снимай отново лицето на картата или допиши данните ръчно.');
  const issue=[];
  for(const {rows} of [a,b]){
    const address=permanentAddress(rows);
    if(address){
      if(result.address)throw Error('И двете снимки съдържат адрес. Провери лицето и гърба на картата.');
      result.address=address;
    }
    for(const [i,s] of rows.entries()){
      const date=s.match(/^дата на издаване(?:\s*\/[^\d:]{1,36})?[.:\s]*(\d\d[./-]\d\d[./-]\d{4})?(?:\s*г\.?)?$/iu);
      const issuer=s.match(/^(?:издаден[ао]? от|издаващ орган|орган на издаване)(?:\s*\/[A-Za-z .'-]{1,36})?[.:\s]*(МВР[ –-][А-Яа-я \-–]{2,50})?$/iu);
      if(!date&&!issuer)continue;
      const val=(date||issuer)[1]||rows[i+1]||'';
      // Feed only labelled values to the existing strict calendar and issuer checks.
      issue.push({confidence:1,text:date?'Дата на издаване '+val:'Издадена от '+val.replace(/–/g,'-')});
    }
  }
  const {idDate,idIssuer}=readSide({lines:issue}).fields;
  if(idDate)result.idDate=idDate;
  if(idIssuer)result.idIssuer=idIssuer;
  return result;
}
export async function readParty(files,signal){
  return partyFields(await readBoth(files,signal));
}
