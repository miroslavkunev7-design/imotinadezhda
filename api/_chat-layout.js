"use strict";
// Keep structured listing data authoritative. When a broker supplies a delimited
// record and an exact layout, never let a language model invent or round a field.
const fields=["имот","номер","адрес","тип","град","район","квартал","село","община","площ","етаж","стаи","цена","наем","депозит","вноска","отстъпка","дата","оглед","срок","валута","статус","описание","комисиона","клиент","брокер","артикул","количество","стойност","продукт","сума"];
function key(label){
  const name=label.trim().toLowerCase().split("(")[0].trim();
  return fields.find(k=>[k,k+"а",k+"та",k+"ът",k+"то",k+"те"].includes(name))||name;
}
const cap=s=>s[0].toUpperCase()+s.slice(1);
function record(text){
  const sentences=text.split(/(?:\.\s+|\n+|[!?]\s*)/);
  const records=[];
  for(const sentence of sentences){
    const row=new Map();
    const parts=sentence.trim().replace(/\.$/,"").split(/[,;]\s+(?!\d)/);
    if(parts.length<3)continue;
    for(const part of parts){
      const m=/^([\p{L}]+)\s*(?:[:=]\s*|\s+)(.{1,120})$/u.exec(part.trim());
      if(!m||!fields.includes(key(m[1]))||row.has(key(m[1])))return null;
      row.set(key(m[1]),m[2].trim());
    }
    records.push(row);
  }
  return records.length?records:null;
}
function numberOrText(value){
  const match=/^(\d+(?:[ \u00a0]\d{3})*(?:[.,]\d+)?)\s*(?:евро|eur|€|лв\.?|м²|кв\.?\s*м\.?|бр\.?)?$/iu.exec(value);
  return match&&!/^0\d/.test(match[1])?Number(match[1].replace(/\s/g,"").replace(",",".")):value;
}
function specifiedTable(text){
  const asked=/колони\s*:?\s*([^.\n;]+(?:,[^.\n;]+)+)/iu.exec(text);
  if(!asked)return null;
  const headers=asked[1].split(",").map(s=>s.trim());
  const keys=headers.map(key);
  // Exclude the layout instructions themselves when parsing data rows.
  const data=record(text.slice(asked.index+asked[0].length));
  if(!data||keys.some(k=>!fields.includes(k))||new Set(keys).size!==keys.length)return null;
  const rows=[headers];
  for(const row of data){
    if([...row.keys()].some(k=>!keys.includes(k)))return null;
    const values=keys.map(k=>row.has(k)?numberOrText(row.get(k)):"");
    if(values.filter(v=>v==="").length>1)return null;
    rows.push(values);
  }
  return {title:headers.join(" · ").slice(0,100),rows};
}
function specifiedSlides(text){
  const headings=Array.from(text.matchAll(/слайд\s+(\d+)\s+(?:за\s+)?([^.,;\n]+)/giu));
  if(!headings.length||headings.some((m,i)=>Number(m[1])!==i+1))return null;
  const data=record(text.slice(headings.at(-1).index+headings.at(-1)[0].length));
  if(!data||data.length!==1)return null;
  const row=data[0],assigned=new Set(),sections=[];
  for(const m of headings){
    const keys=m[2].split(/\s+и\s+/u).map(key);
    if(!keys.every(k=>row.has(k)))return null;
    for(const k of keys)assigned.add(k);
    sections.push({title:cap(keys.join(" и ")),keys});
  }
  const lines=keys=>keys.map(k=>cap(k)+" · "+row.get(k));
  sections[0].keys.push(...[...row.keys()].filter(k=>!assigned.has(k)));
  const title=row.has("имот")?"Имот "+row.get("имот"):"Преглед";
  return {title,sections:sections.map(s=>({title:s.title,lines:lines(s.keys)}))};
}
// Exact labelled value changes preserve every other cell and line, including formulas.
// Defer free-form edits, ambiguous occurrences and multiple records to the model.
function revise(text,source){
  const first=text.replace(/^(?:коригирай|редактирай|поправи)\s+предишния файл[.!]\s*/iu,"");
  const change=/^(?:смени|замени|промени|актуализирай)\s+(.+?)(?:\.\s+|[.!]?$)/iu.exec(first);
  if(!change)return null;
  const rest=first.slice(change[0].length).trim();
  // Further sentences may request preservation, recalculation or the same format.
  // Leave any additional editing commands to the full composer.
  if(rest&&rest.split(/\.\s+/).some(s=>! /^(?:(?:запази|съхрани)\s+[^.!?]+|преизчисли\s+[\p{L} ]+|върни\s+(?:нов\s+)?файл(?:а)?(?:\s+в\s+същия\s+формат)?(?:\s+\.[a-z]+)?)[.!]?$/iu.test(s)||/\s(?:смени|замени|промени|добави|премахни|махни|редактирай|направи|изтрий)\s/iu.test(s)))return null;
  const out=structuredClone(source);
  for(const part of change[1].split(/\s+и\s+|,\s+/iu)){
    const m=/^(\p{L}+)\s+(?:на|с)\s+(\d[\d. ,]*)(?:\s*(евро|лв\.?|€|м²|EUR))?$/iu.exec(part.trim());
    if(!m||!fields.includes(key(m[1])))return null;
    const k=key(m[1]),value=m[2].trim();
    if(out.rows){
      if(out.rows.length!==2)return null;
      const col=out.rows[0].findIndex(h=>key(String(h))===k);
      if(col<0||String(out.rows[1][col]).startsWith("="))return null;
      const old=out.rows[1][col];
      if(typeof old==="number"&&typeof numberOrText(value)!=="number")return null;
      if(typeof old==="string"&&!/^\d{1,4}[./-]\d{1,2}[./-]\d{1,4}$/.test(old))return null;
      out.rows[1][col]=numberOrText(value);
    }else{
      let found=0;
      for(const s of out.sections)s.lines=s.lines.map(line=>line.replace(/^(\p{L}+)([\s:·–-]+)(\d[\d., ]*?)(\s*(?:евро|лв\.?|€|м²|EUR)?)$/iu,(full,label,sep,old,unit)=>{
        if(key(label)!==k)return full;
        if(m[3]&&unit.trim()&&m[3].toLowerCase()!==unit.trim().toLowerCase())return full;
        found++;
        return label+sep+value+unit;
      }));
      if(found!==1)return null;
    }
  }
  return out;
}
module.exports={specifiedTable,specifiedSlides,revise};
