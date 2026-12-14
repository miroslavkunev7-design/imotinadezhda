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

// The English half of a Bulgarian label is often misread. Score an explicit
// identifier using the value and the Bulgarian label, not their translation.
function asLines(words,flags){
  const rows=[];
  let line=[];
  for(const word of words){
    if(word.flags&flags.StartOfLine)line=[];
    line.push(word);
    if(!(word.flags&flags.EndOfLine))continue;
    const text=line.map(w=>w.text).join(' ');
    const label=line.find(w=>/^(?:егн|документа|документ)[:.]?$/iu.test(w.text));
    const number=label&&/^[A-ZА-Я]{0,3}\d{6,10}$/iu.test(word.text);
    const confidence=number?Math.min(label.confidence,word.confidence):
      line.reduce((sum,w)=>sum+w.confidence,0)/line.length;
    rows.push({text,confidence});
    line=[];
  }
  return rows;
}

export async function readLines(pictures,signal){
  const {OCRClient,layoutFlags}=await import('../vendor/ocr-0.11.0/lib.js');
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
        const lines=asLines(await ocr.getTextBoxes('word'),layoutFlags);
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
    return r.confidence>=.55?s.match(/^(постоянен адрес|фамилия|име|презиме|бащино име|имена|ЕГН)(?=\s*\/)/iu)?.[0]||'':'';
  });
  const data={};
  let reference='',addressOpen=false;
  const address=[];
  function rememberReference(number){
    const ref=number.toUpperCase();
    if(reference&&reference!==ref)throw Error('Разчетени са различни номера на документа. Провери снимките.');
    reference=ref;
  }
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
    // A bilingual label can itself contain an OCR digit (e.g. "Рег5опа!").
    // Only read a whole, checksum-valid value, never repair individual digits.
    const egn=/^ЕГН(?:\s*\/\s*.{1,35}?\s+|[ .:]+)(\d{10})$/iu.exec(s);
    if(egn||/^ЕГН(?:\s*\/.{1,35})?[:. ]*$/iu.test(s)){
      const x=egn?egn[1]:!/\d{3}/.test(s)&&rows[i+1];
      if(validNumber(x))put('egn',x);
      continue;
    }
    // Use the check digit on the machine-readable line for pairing only.
    const mrz=/^I[D<]BGR([A-Z0-9]{9})(\d)[A-Z0-9<]*$/.exec(s.replace(/\s/g,''));
    if(mrz&&[...mrz[1]].reduce((n,c,j)=>n+parseInt(c,36)*[7,3,1][j%3],0)%10===Number(mrz[2])){
      rememberReference(mrz[1]);continue;
    }
    const labelNo=/^(?:(?:№|N[eоo]|М[ое]|номер)\s*(?:на|ha)\s+документа|документ(?:а)?|лична карта|document (?:no|number))(?=[ .:/№]|$)/iu.exec(s);
    if(labelNo){
      const rest=s.slice(labelNo[0].length).trim();
      const same=/^(?:\/.{1,42}?\s+|(?:№|N[eоo]|М[ое]|Но|номер|:)?[.: ]*)([а-яА-Яa-zA-Z0-9]{8,10})$/iu.exec(rest);
      const id=same?.[1]||(!rest||/^\/[^\d]{1,42}$/.test(rest)?rows[i+1]:'');
      if(!id||!/^[а-яА-Яa-zA-Z0-9]{8,10}$/u.test(id)||!/\d{4,}/.test(id))continue;
      rememberReference(id);
      if(lines[same?i:i+1].confidence>=.87&&/^(?:[A-Z]{2}\d{7}|\d{9})$/.test(reference))put('idNo',reference);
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
    const tokens=line.replace(/(^|,\s*)[оo]6л\./giu,'$1обл.').replace(/\s+(?:Ме|Ne)\s*(?=\d)/giu,' № ')
      .split(/(?:,\s*|\s+)(?=(?:общ|гр|с\.|ул|бул|ж\.?\s*к|кв|бл)[.\s])/iu);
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
  else if(given&&!surname&&!middle&&given.split(' ').length===3&&rows.some(s=>/^(?:трите )?имена[ .:/]/iu.test(s)))fields.name=given;
  if(data.town&&data.street&&address.length)fields.address=address.join(', ');
  return {fields,reference};
}
export function pick(input,confirmPair){
  if(!Array.isArray(input)||input.length<1||input.length>2)throw Error('Избери снимка на картата.');
  const sides=input.map(readSide);
  if(sides.length===2){
    const [a,b]=sides;
    const common=[[a.reference,b.reference],...[ 'egn','name','idNo' ].map(k=>[a.fields[k],b.fields[k]])].filter(pair=>pair.every(Boolean));
    if(common.some(([x,y])=>normalized(x)!==normalized(y)))
      throw Error('Двете страни не съвпадат. Провери дали снимките са на една и съща карта.');
    if((a.fields.name&&b.fields.name)||(a.fields.address&&b.fields.address))throw Error('Провери дали са снимани различните страни на картата.');
    if(!common.length){
      // Only a complementary pair with a checked EGN and a complete address
      // can be reviewed. Never let a user override conflicting identifiers.
      const complementary=sides.some(({fields:f},i)=>f.name&&f.egn&&!f.address&&
        sides[1-i].fields.address&&!sides[1-i].fields.name&&!sides[1-i].fields.egn);
      if(!complementary||!confirmPair?.())throw Error('Не се потвърди, че снимките са от една карта. Избери по-ясни снимки или допиши полетата на листа.');
    }
  }
  const merged={};
  for(const {fields} of sides)for(const [k,v] of Object.entries(fields)){
    if(merged[k]&&normalized(merged[k])!==normalized(v))throw Error('Различни данни в снимките. Провери и опитай отново.');
    merged[k]=v;
  }
  if(!merged.name&&!merged.address&&!merged.egn)throw Error('Не се разчетоха достатъчно данни. Прикачи по-ясна снимка или допиши полетата ръчно.');
  return merged;
}
