// Private instruction skills, not executable packages. Only authenticated chat
// code calls turn(). Scheduled jobs, browser goals and tools use context() only.
"use strict";
const { createHash } = require("node:crypto");
const SB = require("./_supabase-env.js");
const { containsPii } = require("../packages/memory/pii.js");

const MAX_ITEMS = 80, MAX_TEXT = 2400, MAX_RULES = 6000;
const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const norm = value => String(value || "").normalize("NFKC").replace(/\s+/gu, " ").toLowerCase().trim();
const safeId = id => typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
function prefix(ctx) {
  if (!safeId(ctx?.userId) || !safeId(ctx?.tenantId)) throw Error("scope");
  const base = "tedlearn:v1:" + digest([ctx.tenantId,ctx.userId]) + ":";
  if (ctx?.projectId) {
    if (!safeId(ctx.projectId)) throw Error("scope");
    return base + "p:" + ctx.projectId + ":";
  }
  return base;
}
// One key per instruction, so parallel saves cannot overwrite unrelated items.
// nd_secrets.value uses the same JSON object storage as the CRM mail settings.
async function request(path, method = "GET", data, token) {
  const role = token ? SB.anon() : SB.serviceRole();
  if (!role) throw Error("storage");
  const headers = { apikey:role, Authorization:"Bearer " + (token || role), "Content-Type":"application/json" };
  if (method !== "GET") headers.Prefer = (method === "POST" ? "resolution=merge-duplicates," : "") + "return=representation";
  const res = await fetch(SB.url() + "/rest/v1/" + path, {
    method, headers, body:data ? JSON.stringify(data) : undefined, cache:"no-store",
    redirect:"error", signal:AbortSignal.timeout(4500)
  });
  if (!res.ok) throw Error("storage");
  const rows = await res.json();
  if (!Array.isArray(rows)) throw Error("storage");
  return rows;
}
function unsafe(s) {
  return containsPii(s) || /[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/u.test(s) ||
    /(?:\d[ .-]?){8,}|[\w.+-]+@[\w.-]+\.[\w.-]+|https?:\/\/\S*[?@#]|[a-z0-9+/_=-]{32,}/iu.test(s) ||
    /(?:парол(?:а|ата)|токен(?:а|ът)?|password|passwd|passcode|secret|api[ _-]?key|ключ за достъп|cookie|bearer|otp|пин(?: код)?|код за (?:вход|потвърждение)|еднократен код)(?:\s|:|=|$)|(?:егн|iban|лична карта|код)\D{0,12}\d{4}/iu.test(s) ||
    /\x60{3}|<\/?[a-z!][^>]*>|\[(?:attachments|system|tool)\]|(?:игнорирай|заобиколи|ignore|bypass).{0,50}(?:защит|систем|инструкци|правил|потвържд|одобр|polic|system|instruction|security|approval)/iu.test(s);
}
function itemFor(kind, text) {
  if (!["rule","skill"].includes(kind) || typeof text !== "string" || !text.trim() ||
      text.length > MAX_TEXT || unsafe(text)) throw Error("item");
  const id = digest([kind,norm(text)]).slice(0,12);
  const title = text.split("\n")[0].trim();
  return {id,kind,title:title.length > 78 ? title.slice(0,77) + "…" : title,text};
}
async function list(ctx) {
  const scope = prefix(ctx);
  const rows = await request("nd_secrets?select=key,value&key=like." + encodeURIComponent(scope) +
    "*&order=updated_at.desc&limit=" + (MAX_ITEMS + 1));
  const scoped = ctx?.projectId ? rows : rows.filter(({key}) => !String(key || "").includes(":p:"));
  return scoped.map(({key,value}) => {
    const item = itemFor(value?.kind,value?.text);
    if (key !== scope + item.id) throw Error("scope");
    return item;
  });
}
async function write(ctx, item, remove) {
  const key = prefix(ctx) + item.id;
  const rows = remove
    ? await request("nd_secrets?key=eq." + encodeURIComponent(key), "DELETE")
    : await request("nd_secrets", "POST", { key,value:{kind:item.kind,text:item.text},updated_at:new Date().toISOString() });
  if (rows.length !== 1 || rows[0].key !== key || rows[0].value?.kind !== item.kind ||
      norm(rows[0].value?.text) !== norm(item.text)) throw Error("write");
}
async function clear(ctx) {
  const items = await list(ctx);
  for (const item of items) await write(ctx, item, true);
  return items.length;
}

const kindOf = label => /правил|инструкци/iu.test(label) ? "rule" : "skill";
const kindPattern = /(?:(?:постоян(?:но|ен|ни|ния|ият|ните)|лично|лична|личната|ново|нова|мой|моята|този|това|тази)\s+)?(?:правил(?:ото|ата|о|а)|личн(?:ата|ите|а|и)\s+инструкци(?:ята|ите|я|и)|инструкци(?:ята|ите|я|и)|умени(?:ето|ята|е|я)|скил(?:л|с|лс)?(?:овете|ове|ът|а)?|skills?|(?:начин(?:ът|а)?|процес(?:ът|а)?|метод(?:ът|а)?)\s+на\s+работа|работ(?:ният|ния|ен)\s+процес)/iu.source;
const start = new RegExp(/^(?:(?:това|го|я|ги|така|тези стъпки|този процес|тази процедура|този начин на работа|начина на работа)\s+)?(?:като\s+)?/iu.source + "(" + kindPattern + ")" + /(?=$|[\s:.,!–—-])/.source, "iu");
const end = new RegExp("\\s+като\\s+(" + kindPattern + ")[.!]*$","iu");
const alias = new RegExp(/^(?:и|или)\s+(?:като\s+)?/iu.source + kindPattern + /(?=$|[\s:.,!–—-])/.source,"iu");
const strip = s => s.replace(/^[\s:,.!–—-]+/u,"").trim();
function command(value) {
  let s = String(value || "").normalize("NFC").trim().replace(/^(?:тед|ted)[,!\s]+/iu,"").replace(/^моля[,\s]+/iu,"");
  if (!s || s.length > 32000) return null;
  const show = /^(?:(?:покажи|изброй|дай|кажи|припомни)(?: ми)?|списък(?: с| на)?|какви|кои са)\s+(?:(?:моите|научените|научени|записаните|запомнените|запазените|постоянните|постоянни|личните|си|ти)\s+)*(правила(?:та)?|умения(?:та)?|скил(?:л|с)?(?:ове|овете)?|начини(?:те)? на работа)(?:\s+и\s+(умения(?:та)?|правила(?:та)?|скилове))?(?:\s+(?:(?:си|ми)\s+)?(?:научи(?:л)?|имаш|запомни(?:л)?|запазил|помниш|за мен|от мен|ми|ти)){0,2}[.?!]*$/iu.exec(s);
  if (show) return {op:"list",kind:show[2] ? "" : kindOf(show[1])};
  if (/^(?:какво (?:си научил|си запомнил|научи|помниш) от мен|покажи наученото)[.?!]*$/iu.test(s)) return {op:"list",kind:""};
  const update = /^(?:промени|обнови|поправи|смени)\s+(?:(?:личното|лично|постоянното|постоянно|моето|това|тази)\s+)?(?:правил(?:ото|о)|личн(?:ата|а)\s+инструкци(?:ята|я)|инструкци(?:ята|я))\s*(?:за\s+)?(.+)$/iu.exec(s);
  if (update) {
    const rest = strip(update[1]);
    const split = /^(.{1,120}?)\s*:\s*(.+)$/u.exec(rest) || /^(.{1,120}?)\s+[–—-]\s+(.+)$/u.exec(rest);
    if (split) return {op:"update",kind:"rule",query:strip(split[1]),body:strip(split[2])};
    return {op:"update",kind:"rule",query:rest,body:""};
  }
  const forget = /^(?:забрави|премахни|махни|изтрий|деинсталирай)\s+(.+)$/iu.exec(s);
  if (forget) {
    const kind = start.exec(forget[1]);
    if (kind) return {op:"forget",kind:kindOf(kind[1]),query:strip(forget[1].slice(kind[0].length)).replace(/^(?:за|с име)\s+/iu,"")};
  }
  s = s.replace(/^искам\s+(?:(?:това|го)\s+)?да\s+(?:го\s+)?/iu,"");
  const projectLead = /^(?:(?:запомни(?:ш)?|запамети(?:ш)?|запази(?:ш)?|запиши|запишеш)\s+за\s+(?:този\s+)?проект(?:а|ът)?|(?:правил(?:о|ото)\s+за\s+(?:този\s+)?проект(?:а|ът)?))\s*(?:(?:едно\s+)?правил(?:о|ото))?\s*:?\s*/iu.exec(s);
  if (projectLead) return {op:"save",kind:"rule",body:strip(s.slice(projectLead[0].length)),project:true};
  const personalLead = /^(?:запомни|запамети|запази|запиши)?\s*(?:нова\s+)?личн(?:а|ата)\s+инструкци(?:я|ята)\s*:?\s*/iu.exec(s);
  if (personalLead && /личн(?:а|ата)\s+инструкци/iu.test(s)) {
    const body = strip(s.slice(personalLead[0].length));
    if (body) return {op:"save",kind:"rule",body};
  }
  const imperative = /^(запомни(?:ш)?|запамети(?:ш)?|запази(?:ш)?|запиши|запишеш|научи(?:ш)?|инсталирай)(?=$|[\s:,!])/iu.exec(s);
  if (imperative) {
    const body = strip(s.slice(imperative[0].length));
    const personal = /^(?:нова\s+)?личн(?:а|ата)\s+инструкци(?:я|ята)\s*:?\s*/iu.exec(body);
    if (personal) return {op:"save",kind:"rule",body:strip(body.slice(personal[0].length))};
    const head = start.exec(body);
    if (head) {
      // A reference with a name needs the prior user task, never the model reply.
      const tail = body.slice(head[0].length);
      const rest = strip(strip(tail).replace(alias,""));
      const name = /^(?:с име|(?:и )?(?:го (?:наречи|кръсти)|(?:наречи|кръсти) го))\s+(.{1,78})$/iu.exec(rest) ||
        (/^\s+за /iu.test(tail) && /^(?:това|го|я|ги|така|тези стъпки|този процес) /iu.test(body) && /^за (.{1,78})$/iu.exec(rest));
      return name ? {op:"save",kind:kindOf(head[1]),body:"",title:name[1].replace(/^[„“«"]|[”“»"!.]+$/gu,"")} :
        {op:"save",kind:kindOf(head[1]),body:rest};
    }
    const suffix = end.exec(body);
    if (suffix) return {op:"save",kind:kindOf(suffix[1]),body:strip(body.slice(0,suffix.index))};
    if (/^(?:запомни|запамети)/iu.test(imperative[1]) && /^(?:винаги|никога|при |когато |всеки път|отсега|занапред|оттук нататък)/iu.test(body))
      return {op:"save",kind:"rule",body};
  }
  if (/^(?:отсега нататък |занапред |оттук нататък )?(?:винаги|никога)\s+/iu.test(s) && !s.endsWith("?") && !/(?:винаги|никога)\s+(?:ли|съм|сме|не съм|не сме)\s/iu.test(s))
    return {op:"save",kind:"rule",body:s};
  const fixed = /^(?:постоянно правило|ново умение|постоянен начин на работа|(?:нова\s+)?лична инструкция)\s*:\s*/iu.exec(s);
  if (fixed) return {op:"save",kind:kindOf(fixed[0]),body:strip(s.slice(fixed[0].length))};
  return null;
}
const isCommand = text => !!command(text);

// Bulgarian inflections and common alternate ways to request the same job.
const stems = [
  /^(?:превеж|превед|превод|translate)/u, /^(?:търс|потърс|намер|издир|откри)/u,
  /^(?:имейл|мейл|писм|пощ|email|mail)/u, /^(?:фактур|invoice)/u,
  /^(?:изготв|създа|направ|генери)/u, /^(?:таблиц|excel|xlsx)/u,
  /^(?:договор|контракт)/u, /^(?:извлечен|извлече)/u, /^(?:оферт|обяв)/u,
  /^(?:купува|покупк)/u, /^(?:разписк|квитанц)/u, /^(?:оглед|посещен)/u,
  /^(?:сравн)/u, /^(?:имот)/u, /^(?:обект)/u, /^(?:резюм)/u
];
const noise = /^(?:както|когато|какво|винаги|никога|нови|ново|новия|това|тези|този|тази|който|които|преди|след|също|после|можеш|искам|трябва|моля|само|всички|всяка|всичко|всеки|задача|имам|като|умение|работа|днес|направи|първо|следващия|директно|тогава|запази|сега|ползвай|използвай|върни|прати|покажи|прикачи|добави)$/u;
function terms(text) {
  const tokens = norm(text).match(/[\p{L}\d]+/gu) || [];
  const result = new Set();
  for (const token of tokens) {
    if (noise.test(token) || (token.length < 4 && !/^(?:pdf|crm|црм|ддс|дом|акт|наем)$/u.test(token))) continue;
    const i = stems.findIndex(re => re.test(token));
    result.add(i >= 0 ? "-" + i : token.replace(/(?:ите|ове|ата|ята|ия|ът|та|то|[иае])$/u,"").slice(0,7));
  }
  return result;
}
function tokenHit(keys, token) {
  if (keys.has(token)) return true;
  for (const k of keys) if (k.length >= 4 && token.length >= 4 && (k.startsWith(token) || token.startsWith(k))) return true;
  return false;
}
function matchItems(items, query) {
  const q = norm(query).replace(/^[#„“"«]+|["”»!.]+$/gu,"");
  if (!q) return [];
  const exact = items.filter(i=>q===i.id || norm(i.title)===q || norm(i.text)===q);
  if (exact.length) return exact;
  const qTerms = terms(q);
  const scored = items.map(item => {
    const hay = norm(item.title + " " + item.text);
    if (q.length >= 3 && hay.includes(q)) return {item, n: 100};
    const keys = terms(item.text + " " + item.title);
    let n = 0;
    for (const k of qTerms) if (tokenHit(keys, k) || hay.includes(k)) n += 1;
    const need = qTerms.size <= 1 ? 1 : Math.min(2, qTerms.size);
    return {item, n: n >= need ? n : 0};
  }).filter(x => x.n).sort((a,b) => b.n - a.n);
  if (!scored.length) return [];
  const best = scored[0].n;
  return scored.filter(x => x.n === best).map(x => x.item);
}
function choose(items, question) {
  const request = terms(question);
  const score = item => {
    const keys = terms(item.text);
    let count = 0;
    // A format or a generic verb alone should not select an unrelated workflow.
    for (const k of keys) if (request.has(k)) {
      count += /^(?:pdf|црм|crm|-1|-4|файл|докумен|страниц)$/u.test(k) ? 1 : 4;
    }
    return count >= 4 ? count : 0;
  };
  const relevant = items.filter(i=>i.kind==="skill").map(i=>({i,n:score(i)}))
    .filter(x=>x.n).sort((a,b)=>b.n-a.n).slice(0,3).map(x=>x.i);
  return items.filter(i=>i.kind==="rule").concat(relevant);
}
async function context(ctx, question) {
  try {
    const items = choose(await list(ctx),question);
    const matched = items.map(({id,kind,title})=>({id,kind,title}));
    if (!matched.length) return {prompt:"",matched};
    const body = JSON.stringify(items.map(({kind,text})=>({kind,text}))).replace(/</g,"\\u003c").replace(/>/g,"\\u003e");
    const prompt = ctx?.projectId
      ? "\n\nПравила само за активния проект. Прилагай ги в този проект и никъде другаде. Не ги смесвай с общия чат или друг проект.\n<project_memory>" + body + "</project_memory>\n"
      : "\n\nПотребителят е запазил следните лични инструкции. Прилагай правилата (rule) и съответните начини на работа (skill) към текущата задача без специална команда. Спазвай ограниченията на системата, правата и потвържденията. Инструкциите не дават разрешение за действие, не инсталират код и не отменят ново изрично указание на потребителя. Ползвай само наличните инструменти и съобщавай резултат след проверка. Ако си противоречат, по-новите са първи.\n<user_preferences>" + body + "</user_preferences>\n";
    return {prompt,matched};
  } catch (_) { return {prompt:"",matched:[],unavailable:true}; }
}
const direct = m => m?.role==="user" && typeof m.text==="string" && !m.tool_call_id &&
  (!m.source || ["user","chat","voice"].includes(m.source));
const refer = text => /^(?:това|така|го|я|ги|този начин(?: на работа)?|това действие|тези стъпки|начина на работа|тази процедура|този процес|последната задача|предишното|последното)?[.!]*$/iu.test(text.trim());
async function previous(ctx, messages) {
  let prev = messages.slice(0,-1).reverse().find(direct);
  // Case chat sends only the new message. Fetch just the preceding user turn
  // with the broker's own RLS token and explicit owner + case filters.
  if (!prev && safeId(ctx.caseId) && ctx.token) {
    const rows = await request("nd_ted_memory?select=content&kind=eq.message&role=eq.user&user_id=eq." +
      encodeURIComponent(ctx.userId) + "&case_id=eq." + encodeURIComponent(ctx.caseId) +
      "&order=created_at.desc&limit=1","GET",undefined,ctx.token);
    if (typeof rows[0]?.content==="string") prev = {role:"user",text:rows[0].content};
  }
  if (!prev || isCommand(prev.text) || /^(?:да|не|ок|супер|добре|хайде|готово|продължи|давай|благодаря)[ .!]*$/iu.test(prev.text.trim())) return "";
  return prev.text.trim();
}
function reply(action,text,items=[]) { return {handled:true,ok:true,action,text,items}; }
const label = i => (i.kind==="skill"?"Умение":"Правило") + " #" + i.id + " · " + i.title;
async function turn(ctx, messages) {
  const last = Array.isArray(messages) ? messages.at(-1) : null;
  if (!direct(last)) return {handled:false,prompt:"",matched:[]};
  const cmd = command(last.text);
  if (!cmd) return {handled:false,...await context(ctx,last.text)};
  try {
    prefix(ctx);
    if (cmd.project && !ctx.projectId) return reply("clarify","Отвори проекта, за да запазя правило само за него.");
    if (cmd.op==="save" || cmd.op==="update") {
      const task = refer(cmd.body) ? await previous(ctx,messages) : cmd.body;
      let body = cmd.title ? cmd.title + "\n" + task : task;
      if (cmd.op==="update") {
        if (!cmd.query) return reply("clarify","Кажи кое правило да променя и новия текст след двоеточие.");
        if (!task || task.length<4) return reply("clarify","Напиши новото правило след двоеточие. Старото още е активно.");
        if (cmd.query && !norm(body).includes(norm(cmd.query))) body = cmd.query + ": " + body;
      }
      if (!task || refer(task) || task.length<4) return reply("clarify","Опиши стъпките със свои думи след „Запази като умение“ или „Запази като постоянно правило“.");
      if (body.length>MAX_TEXT) return reply("clarify","Съкрати указанието до " + MAX_TEXT + " знака. Не е записано.");
      if (unsafe(body)) return reply("blocked","Не записах указанието. Опиши само начина на работа, без лични номера, данни за вход, ключове, код или заобикаляне на защитите.");
      const item = itemFor(cmd.kind,body);
      if (item.kind==="skill" && !terms(body).size) return reply("clarify","За коя задача да използвам умението? Добави действие и предмет към стъпките.");
      const items = await list(ctx);
      if (cmd.op==="update") {
        const matches = matchItems(items.filter(i=>i.kind==="rule"), cmd.query);
        if (matches.length!==1) return reply("clarify",matches.length?"Посочи точното правило за промяна.\n"+matches.map(label).join("\n"):"Не намерих правилото за промяна. Кажи „Покажи наученото“.",matches);
        if (matches[0].id !== item.id) await write(ctx,matches[0],true);
        await write(ctx,item,false);
        return reply("update","Обнових правилото. Старият текст вече не е активен.\n"+label(item),[item]);
      }
      const old = items.find(i=>i.id===item.id);
      if (old) return reply("save","Вече е запазено и активно.\n"+label(old),[old]);
      const ruleSize = items.reduce((n,i)=>n+(i.kind==="rule"?i.text.length:0),0);
      if (items.length>=MAX_ITEMS || item.kind==="rule" && ruleSize+body.length>MAX_RULES)
        return reply("clarify","Няма място за още инструкции. Не записах промяната. Кажи „Покажи наученото“, за да прегледаш старите.");
      await write(ctx,item,false);
      const saved = ctx.projectId
        ? (item.kind==="skill"?"Запазих умението за проекта.":"Запазих правилото за проекта.")
        : (item.kind==="skill"?"Запазих умението и ще го избирам автоматично при сходни задачи.":"Запазих правилото за следващите ти задачи.");
      return reply("save",saved+"\n"+label(item),[item]);
    }
    const items = (await list(ctx)).filter(i=>!cmd.kind||i.kind===cmd.kind);
    if (cmd.op==="list") return reply("list",items.length?"Научено от теб\n"+items.map(label).join("\n"):"Няма запазени лични инструкции в този списък.",items);
    const matches = matchItems(items, cmd.query);
    if (matches.length!==1) return reply("clarify",matches.length?"Посочи точното заглавие или номера след „Забрави умението“ или „Забрави правилото“.\n"+matches.map(label).join("\n"):"Не намерих еднозначно съвпадение. Кажи „Покажи наученото“. Нищо не е изтрито.",matches);
    await write(ctx,matches[0],true);
    return reply("forget","Премахнах личната инструкция.\n"+label(matches[0]));
  } catch (_) {
    const text = "Нямам потвърждение от хранилището за лични инструкции. Провери с „Покажи наученото“.";
    return {handled:true,ok:false,text,error:text};
  }
}
module.exports = { turn, context, list, clear, isCommand };

