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
