"use strict";
// Only the read-only, narrow lookup is accepted as typed text. Never execute arbitrary tool names.
const field=/^(client_id|client_name|query|folder|limit)$/;
const shortId=/^[\w-]{1,80}$/;
const failed="Нямам потвърден резултат от документите в CRM. Проверете връзката и служебния си достъп.";
function parse(text) {
  const cmd=String(text||"").trim().match(/^documents\.(find|list)\s*(.*)$/is);
  if(cmd) {
    try {
      const o=JSON.parse(cmd[2].replace(/([{,]\s*)(client_id|client_name|folder|query|limit)\s*:/g,'$1"$2":'));
      if(!o||Array.isArray(o)||typeof o!=="object"||!Object.keys(o).length)return false;
      for(const [k,v] of Object.entries(o)){
        if(!field.test(k))return false;
        if(k==="limit"){if(!Number.isInteger(v)||v<1||v>200)return false;}
        else if(typeof v!=="string"||!v.trim()||v.length>120||k==="client_id"&&!shortId.test(v))return false;
      }
      return o;
    } catch {return false;}
  }
  const m=String(text||"").trim().match(/^(?:(?:покажи|изброй|намери|потърси)(?:\s+ми)?\s+|какви\s+)(?:документи(?:те)?|файлове(?:те)?)\s+(?:на|за|има)\s+(?:клиент(?:а|ът)?\s+)?([\p{L}-]+(?:\s+[\p{L}-]+){0,3})[?.!]*$/iu);
  if(!m||/\sи\s|^(?:банка|имот|продажба|покупка|кредит)/i.test(m[1]))return null;
  return {client_name:m[1]};
}
const safe=x=>String(x||"").replace(/[\x00-\x1f<>*\[\]`]/g," ").slice(0,128);
async function lookup(text,run){
  const input=parse(text);
  if(input===null)return null;
  if(!input)return "Посочете име на клиент или валиден идентификатор за търсене на документи.";
  const r=await run({name:"crm",args:{tool:"documents.find",input_json:JSON.stringify(input)}}).catch(()=>null);
  if(!r?.ok||!Array.isArray(r.result?.documents)){
    if(/Няколко клиенти|Уточнете кой/i.test(r?.error))return "Има няколко клиенти с това име. Напишете трите имена.";
    if(/Няма клиент с име/i.test(r?.error))return "Не намерих клиент с това име в CRM.";
    return failed;
  }
  const docs=r.result.documents.filter(d=>d&&(!input.client_id||!d.client_id||String(d.client_id)===input.client_id));
  if(!docs.length)return "Няма намерени документи в CRM по тези критерии.";
  const name=safe(r.result.client?.name);
  return "Намерени документи в CRM"+(name?" за "+name:"")+" ("+docs.length+")\n\n"+
    docs.slice(0,30).map((d,i)=>(i+1)+". "+(safe(d.name)||"Документ")+(d.folder?" · "+safe(d.folder):"")).join("\n")+
    (docs.length>30?"\n\nПоказвам първите 30. Уточнете име или папка.":"");
}
module.exports={parse,lookup,failed};
