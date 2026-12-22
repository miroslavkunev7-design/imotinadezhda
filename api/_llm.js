// Доставчици на модели за Тед. Един и същ цикъл „модел → инструменти → резултат → отговор“ за:
//  - Gemini (GEMINI_API_KEY)                 - OpenAI / ChatGPT (OPENAI_API_KEY)
//  - xAI / Grok (XAI_API_KEY)                - Anthropic / Claude (ANTHROPIC_API_KEY)
//  - Ollama (OLLAMA_URL [+OLLAMA_KEY], OpenAI-съвместим /v1)
//  - OpenRouter (OPENROUTER_API_KEY – има и безплатни модели „:free“)
//  - Vercel AI Gateway (AI_GATEWAY_KEY / VERCEL_AI_GATEWAY_KEY – Claude, ChatGPT и др. с кредитите във Vercel)
// Stage 03: същият Model Router като apps/worker/ (packages/ai) — routing, fallback, usage_events.
// Чатът с Тед не избира от тях: там са само агентите в n8n и Onyx 7.3 (лично наш) – chatCatalog/chatPick, api/_onyx.js.
// Ключовете са само във Vercel. Списъкът с модели може да се настрои с *_MODELS (запетая: id|Име|описание).
// Отделно: „Вашият ChatGPT Pro (API)“ – OpenAI с ключа на самия служител (Плъгини → Конектори), само за него и само по
// негов избор: userModels(uid) чете криптирания ключ при всяка заявка; отговорите са през Responses API (api/_openai.js).
// Отделно: „Real Claude“ – Claude с API ключа на самия служител (Плъгини → Конектори → Anthropic), моделите са живият
// списък на неговия ключ (api/_anthropic.js); цикълът е същият като за ANTHROPIC_API_KEY, но без temperature (новите
// модели не я приемат) и с резервен модел при отказ по съдържание, където Anthropic го поддържа.
"use strict";
const E = (k) => process.env[k] || "";
const GEM = require("./_gem.js");
const OAI = require("./_openai.js");
const ANT = require("./_anthropic.js");
const AI = require("../packages/ai/index.js");
const ONYX = require("./_onyx.js");
/* Vercel AI Gateway (кредити във Vercel): OpenAI-съвместим адрес, модели "anthropic/…", "openai/…" */
/* официалното име е AI_GATEWAY_API_KEY; AI_GATEWAY_KEY/AI_GATEWAY_URL може да са останали от старата Lovable връзка – ползват се последни и само към vercel.sh */
/* във Vercel функциите ключ не е нужен: AI Gateway приема OIDC токена на проекта (x-vercel-oidc-token / VERCEL_OIDC_TOKEN) */
const GW_KEY = () => E("AI_GATEWAY_API_KEY") || E("VERCEL_AI_GATEWAY_KEY") || E("AI_GATEWAY_KEY") || E("VERCEL_OIDC_TOKEN");
const GW_URL = () => { const u = E("AI_GATEWAY_URL"); const b = /^https:\/\/[^/]*vercel\.sh/.test(u) ? u.replace(/\/+$/, "") : "https://ai-gateway.vercel.sh/v1"; return /\/v1$/.test(b) ? b : b + "/v1"; };
function parseList(s, def) {
  const src = String(s || "").trim();
  const items = (src ? src.split(",") : def).map((x) => String(x).trim()).filter(Boolean).map((x) => { const p = x.split("|"); return { id: p[0].trim(), name: (p[1] || p[0]).trim(), note: (p[2] || "").trim() }; });
  return items;
}
/* Каталог: само доставчиците, за които има ключ */
function catalog() {
  const out = [];
  /* Gemini: псевдонимите „-latest“ сочат винаги най-новия модел; реалният модел се избира автоматично от _gem.js (ListModels) */
  if (E("GEMINI_API_KEY") || E("GOOGLE_GENERATIVE_AI_API_KEY")) parseList(E("GEMINI_MODELS"), ["gemini-flash-lite-latest|Тед – личен безплатен агент (Gemini Flash)|по подразбиране: клиенти, имоти, календар, качване; свърши ли лимитът – сам минава на безплатния Gemini Flash", "gemini-flash-latest|Gemini Flash (безплатен) – по-силен|за по-тежки задачи; свърши ли лимитът – сам минава на Flash Lite"]).forEach((m) => out.push(Object.assign({ provider: "gemini", vision: true, pdf: true }, m)));
  if (E("OPENAI_API_KEY")) parseList(E("OPENAI_MODELS"), ["gpt-4.1-mini|ChatGPT 4.1 mini|бърз и евтин", "gpt-4.1|ChatGPT 4.1|по-силен"]).forEach((m) => out.push(Object.assign({ provider: "openai", vision: true, pdf: false }, m)));
  if (E("XAI_API_KEY")) parseList(E("XAI_MODELS"), ["grok-3-mini|Grok 3 mini|бърз и евтин", "grok-4|Grok 4|по-силен"]).forEach((m) => out.push(Object.assign({ provider: "xai", vision: true, pdf: false }, m)));
  if (E("ANTHROPIC_API_KEY")) parseList(E("ANTHROPIC_MODELS"), ["claude-sonnet-4-5|Claude Sonnet 4.5|много добър за текст и документи", "claude-haiku-4-5|Claude Haiku 4.5|бърз"]).forEach((m) => out.push(Object.assign({ provider: "anthropic", vision: true, pdf: true }, m)));
  if (E("OPENROUTER_API_KEY")) parseList(E("OPENROUTER_MODELS"), ["meta-llama/llama-3.3-70b-instruct:free|Llama 3.3 70B (OpenRouter)|безплатен, без снимки"]).forEach((m) => out.push(Object.assign({ provider: "openrouter", vision: false, pdf: false }, m)));
  if (GW_KEY()) parseList(E("AI_GATEWAY_MODELS"), ["anthropic/claude-sonnet-4.5|Claude Sonnet 4.5|през Vercel AI Gateway", "openai/gpt-4.1-mini|ChatGPT 4.1 mini|през Vercel AI Gateway", "openai/gpt-4.1|ChatGPT 4.1|през Vercel AI Gateway", "anthropic/claude-haiku-4.5|Claude Haiku 4.5|бърз, през Gateway"]).forEach((m) => out.push(Object.assign({ provider: "gateway", vision: true, pdf: false }, m)));
  if (E("OLLAMA_URL")) parseList(E("OLLAMA_MODELS"), ["llama3.1:8b|Ollama Llama 3.1|локален, безплатен"]).forEach((m) => out.push(Object.assign({ provider: "ollama", vision: false, pdf: false }, m)));
  return out;
}
function pick(id) { const c = catalog(); return c.find((m) => m.id === id) || c[0] || null; }
/* Чатът (общ, временен и Dot): само Onyx 7.3 и агентите в n8n. catalog/pick по-горе остават за „Сделка“, резюмета, видео,
   преводи и всичко друго извън чата. Старите запазени избори (gemini-…, oai:…, ant:…) се поемат от Onyx: replaced = кажи го с бележка. */
const chatCatalog = () => ONYX.list();
function chatPick(id) { const m = ONYX.list()[0]; return m ? Object.assign({}, m, id && id !== m.id ? { replaced: true } : {}) : null; }
/* моделите „Вашият ChatGPT Pro (API)“ на служителя: само ако е свързал свой OpenAI ключ. Ключът е неизброимо поле –
   JSON.stringify / Object.assign никога не го пренасят (не стига до клиента, паметта или логовете). */
/* + „Real Claude“ (ключ от console.anthropic.com). live:true (само менюто с модели) → живият списък се опреснява,
   ако е по-стар от 12 часа (GET /v1/models, без заявка към модел). keys: състоянието на двата ключа за зелената точка. */
async function userModels(uid, opts) {
  if (!uid) return [];
  const o = opts || {};
  let C = null;
  try { C = require("./_connectors.js").core; } catch (e) { return []; }
  let [oai, ant] = await Promise.all([C.oaiOf(uid).catch(() => null), C.antOf(uid).catch(() => null)]);
  if (o.live) [oai, ant] = await Promise.all([oai ? C.oaiLive(uid, oai).catch(() => oai) : null, ant ? C.antLive(uid, ant).catch(() => ant) : null]);
  if (o.keys) { o.keys.openai = oai ? (oai.error ? "error" : "connected") : "off"; o.keys.anthropic = ant ? (ant.error ? "error" : "connected") : "off"; }
  const withKey = (x, key) => { Object.defineProperty(x, "key", { value: key, enumerable: false }); return x; };
  const out = [];
  if (oai && oai.key) OAI.catalogFor(oai).forEach((m) => out.push(withKey(Object.assign({ provider: OAI.PROVIDER, vision: true, pdf: false, group: OAI.GROUP }, m), oai.key)));
  if (ant && ant.key) ANT.catalogFor(ant).forEach((m) => out.push(withKey(Object.assign({ provider: ANT.PROVIDER, vision: true, pdf: true, group: ANT.GROUP }, m), ant.key)));
  return out;
}

/* ---- схема на инструментите: от Gemini-формата (OBJECT/STRING) към JSON Schema ---- */
function toSchema(p) {
  if (!p || typeof p !== "object") return p;
  const o = {}; Object.keys(p).forEach((k) => { o[k] = p[k]; });
  if (typeof o.type === "string") o.type = o.type.toLowerCase();
  if (o.properties) { const pr = {}; Object.keys(o.properties).forEach((k) => { pr[k] = toSchema(o.properties[k]); }); o.properties = pr; }
  if (o.items) o.items = toSchema(o.items);
  return o;
}
const dataUrl = (f) => "data:" + f.mime + ";base64," + f.data;
/* съобщенията във формата на Anthropic (снимки и PDF като блокове) */
const antConv = (msgs) => msgs.map((m) => { const c = []; (m.files || []).forEach((f) => { if (/^image\/(jpeg|png|webp|gif)$/.test(f.mime)) c.push({ type: "image", source: { type: "base64", media_type: f.mime, data: f.data } }); else if (f.mime === "application/pdf") c.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: f.data } }); }); c.push({ type: "text", text: m.text || "(без текст)" }); return { role: m.role === "assistant" ? "assistant" : "user", content: c }; });

/* ---- общ цикъл. msgs: [{role:'user'|'assistant', text, files:[{mime,data}]}], tools: Gemini declarations, run(call{name,args}) → резултат ---- */
async function chat(model, opts) {
  const started = Date.now();
  try {
    const text = await chatCore(model, opts);
    await logChatUsage(model, opts, started, text, null);
    return text;
  } catch (e) {
    await logChatUsage(model, opts, started, null, e);
    throw e;
  }
}
// Use the normal model loop and accounting. Never log the exception message
// for these turns, as a provider can quote part of the submitted prompt.
function chatPrivate(model, opts) {
  return chat(model, { ...opts, privateTurn: true, taskClass: "chat" });
}
async function logChatUsage(model, opts, started, text, err) {
  const o = opts || {};
  const prompt = AI.estimateChatTokens(o.system, o.msgs);
  const completion = AI.estimateTokens(text || "");
  const write = AI.recordUsage({
    tenant_id: o.tenantId || o.tenant_id || null,
    user_id: o.uid || o.userId || null,
    kind: "llm",
    model: model && model.id,
    provider: model && model.provider,
    task_class: o.taskClass || o.task_class || null,
    prompt_tokens: prompt,
    completion_tokens: completion,
    latency_ms: Date.now() - started,
    cost_usd: AI.costUsd(model && model.id, prompt, completion),
    failover_reason: !err ? null : o.privateTurn ? "provider_error" : String(err.message || err).slice(0, 120)
  }).catch(() => null);
  const timeoutMs = Math.max(50, Number(process.env.TED_USAGE_LOG_TIMEOUT_MS) || 800);
  try {
    await Promise.race([
      write,
      new Promise((resolve) => setTimeout(resolve, timeoutMs))
    ]);
  } catch (e) { /* usage logging must never break the chat response */ }
}
async function chatCore(model, opts) {
  if (model.provider === ONYX.PROVIDER) return ONYX.chat(opts);
  const { system, msgs, tools, run, maxSteps = 10, budgetMs = 38000, temperature = 0.3 } = opts;
  const t0 = Date.now();
  const stop = (step) => step === maxSteps - 1 || Date.now() - t0 > budgetMs;
  const STOP = "Спри с инструментите и дай окончателния отговор с това, което вече намери (с точки и източници).";
  if (model.provider === "gemini") {
    /* избраният модел + всички живи Gemini модели (най-новите първо); при 404/лимит/претоварване стъпката минава на следващия, без да започва отначало */
    /* личният безплатен агент (Flash Lite) → първо всички Lite модели, после Flash; избран по-силен модел → първо той, после резервите */
    /* личният агент по подразбиране (gemini-flash-lite-latest) вече тръгва от Flash (по-точен с инструментите и CRM), а Lite остава резерва при изчерпан лимит;
       изрично избран конкретен Lite модел остава Lite */
    const auto = model.id === "gemini-flash-lite-latest", lite = /lite/.test(model.id) && !auto, live = await GEM.models(lite ? "fast" : "chat");
    const ids = [];
    const want = auto ? live.concat([model.id]) : /-latest$/.test(model.id) ? (lite ? [model.id].concat(live) : live) : [model.id].concat(live);
    want.concat(lite ? [] : GEM.FALLBACK.chat).forEach((i) => { if (!ids.includes(i)) ids.push(i); });
    const deadline = t0 + budgetMs + 15000;
    const conv = msgs.map((m) => { const parts = [{ text: m.text || "(без текст)" }]; (m.files || []).forEach((f) => { if (/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(f.mime)) parts.push({ inline_data: { mime_type: f.mime, data: f.data } }); }); return { role: m.role === "assistant" ? "model" : "user", parts }; });
    let idx = 0, usedModel = null;
    for (let step = 0; step < maxSteps; step++) {
      const last = stop(step) && step > 0; if (last) conv[conv.length - 1].parts.push({ text: STOP });
      const body = Object.assign({ system_instruction: { parts: [{ text: system }] }, contents: conv, generationConfig: { temperature } }, last || !tools.length ? {} : { tools: [{ function_declarations: tools }] });
      const res = await GEM.request(body, { models: ids, start: idx, deadline, thinking: "low", anyError: true, prev: usedModel });
      if (usedModel && res.model !== usedModel) GEM.resign(conv);
      idx = res.index; usedModel = res.model; opts.onModel && opts.onModel(res.model);
      const cand = (res.json.candidates || [])[0] || {};
      const parts = (cand.content || {}).parts || [];
      const calls = parts.filter((p) => p.functionCall).map((p) => p.functionCall);
      if (!calls.length) {
        const text = parts.filter((p) => !p.thought).map((p) => p.text || "").join("").trim();
        /* празен/повреден отговор (MALFORMED_FUNCTION_CALL и др.) → още един опит със следващия модел */
        if (!text && idx + 1 < ids.length && step < maxSteps - 1) { idx++; continue; }
        return text;
      }
      conv.push({ role: "model", parts });
      const results = await Promise.all(calls.map(async (c) => ({ functionResponse: Object.assign(c.id ? { id: c.id } : {}, { name: c.name, response: { result: await run({ name: c.name, args: c.args || {} }) } }) })));
      conv.push({ role: "user", parts: results });
    }
    return null;
  }
  if (model.provider === OAI.PROVIDER) {
    /* Responses API с ключа на служителя (store:false – нищо не остава при OpenAI 30 дни; разсъжденията се връщат
       криптирани и се подават обратно в следващата стъпка). Същите инструменти на Тед като function tools (strict:false,
       защото схемите им имат незадължителни полета). Без temperature: моделите с разсъждения не я приемат. */
    if (!model.key) throw new Error("Няма свързан OpenAI ключ.");
    const deadline = t0 + budgetMs + 15000;
    const input = msgs.map((m) => {
      if (m.role === "assistant") return { role: "assistant", content: m.text || "(без текст)" };
      const imgs = (m.files || []).filter((f) => /^image\/(jpeg|png|webp|gif)$/.test(f.mime)), pdfs = (m.files || []).filter((f) => f.mime === "application/pdf");
      let text = m.text || "(без текст)"; if (pdfs.length) text += "\n(прикачен PDF – този модел не го чете тук; за PDF ползвайте analyze_image или Gemini)";
      return { role: "user", content: [{ type: "input_text", text }].concat(imgs.map((f) => ({ type: "input_image", image_url: dataUrl(f) }))) };
    });
    const otools = tools.map((t) => ({ type: "function", name: t.name, description: t.description, parameters: toSchema(t.parameters) || { type: "object", properties: {} }, strict: false }));
    const sid = opts.uid ? OAI.safetyId(opts.uid) : "";
    for (let step = 0; step < maxSteps; step++) {
      const last = stop(step) && step > 0; if (last) input.push({ role: "user", content: STOP });
      const body = Object.assign({ model: model.api || model.id, instructions: system, input, store: false, include: ["reasoning.encrypted_content"], reasoning: { effort: model.effort || "low" }, max_output_tokens: 8000 }, last || !otools.length ? {} : { tools: otools, tool_choice: "auto" }, sid ? { safety_identifier: sid } : {});
      let j;
      try { j = await OAI.call(model.key, "/responses", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, { timeoutMs: Math.max(5000, deadline - Date.now()), what: model.name, fetch: opts.fetch }); }
      catch (e) { const er = new Error(e.message); er.quota = !!e.quota; er.oai = e.code || "error"; throw er; }
      opts.onModel && opts.onModel(model.id);
      const out = Array.isArray(j.output) ? j.output : [];
      const calls = out.filter((o) => o && o.type === "function_call");
      if (!calls.length) {
        const text = typeof j.output_text === "string" && j.output_text ? j.output_text : out.filter((o) => o && o.type === "message").map((o) => (o.content || []).map((c) => (c.type === "output_text" ? c.text || "" : c.type === "refusal" ? c.refusal || "" : "")).join("")).join("");
        return String(text || "").trim();
      }
      out.forEach((o) => input.push(o));
      for (const c of calls) { let args = {}; try { args = JSON.parse(c.arguments || "{}"); } catch (e) {} const res = await run({ name: c.name, args }); input.push({ type: "function_call_output", call_id: c.call_id, output: JSON.stringify(res).slice(0, 60000) }); }
    }
    return null;
  }
  if (model.provider === ANT.PROVIDER) {
    /* Real Claude: Messages API с ключа на служителя. Без temperature (новите модели връщат 400 за нея); блоковете с
       размисъл и резервния модел се връщат обратно непроменени (така ги изисква Anthropic). */
    if (!model.key) throw new Error("Няма свързан Anthropic ключ.");
    const deadline = t0 + budgetMs + 15000;
    const conv = antConv(msgs);
    const atools = tools.map((t) => ({ name: t.name, description: t.description, input_schema: toSchema(t.parameters) || { type: "object", properties: {} } }));
    let noFb = false;
    for (let step = 0; step < maxSteps; step++) {
      const last = stop(step) && step > 0; if (last) conv[conv.length - 1].content.push({ type: "text", text: STOP });
      let j;
      try { j = await ANT.message(model.key, model.api || model.id, Object.assign({ max_tokens: 16000, system, messages: conv }, last || !atools.length ? {} : { tools: atools }), { fetch: opts.fetch, timeoutMs: Math.max(5000, deadline - Date.now()), what: model.name, noFallback: noFb, onNoFallback: () => { noFb = true; } }); }
      catch (e) { const er = new Error(e.message); er.quota = !!e.quota; er.oai = e.code || "error"; throw er; }
      opts.onModel && opts.onModel(model.id);
      if (j.stop_reason === "refusal") return ANT.refusalText(j);
      const content = Array.isArray(j.content) ? j.content : [], uses = content.filter((c) => c.type === "tool_use");
      if (!uses.length || j.stop_reason !== "tool_use") return content.filter((c) => c.type === "text").map((c) => c.text).join("").trim();
      conv.push({ role: "assistant", content });
      const results = await Promise.all(uses.map(async (u) => ({ type: "tool_result", tool_use_id: u.id, content: JSON.stringify(await run({ name: u.name, args: u.input || {} })).slice(0, 60000) })));
      conv.push({ role: "user", content: results });
    }
    return null;
  }
  if (model.provider === "anthropic") {
    const key = E("ANTHROPIC_API_KEY");
    const conv = antConv(msgs);
    const atools = tools.map((t) => ({ name: t.name, description: t.description, input_schema: toSchema(t.parameters) || { type: "object", properties: {} } }));
    for (let step = 0; step < maxSteps; step++) {
      const last = stop(step) && step > 0; if (last) conv[conv.length - 1].content.push({ type: "text", text: STOP });
      const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "Content-Type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" }, body: JSON.stringify(Object.assign({ model: model.id, max_tokens: 4096, system, messages: conv, temperature }, last || !atools.length ? {} : { tools: atools })) });
      const j = await r.json(); if (!r.ok) throw new Error((j.error && j.error.message) || "HTTP " + r.status);
      const content = j.content || [], uses = content.filter((c) => c.type === "tool_use");
      if (!uses.length) return content.filter((c) => c.type === "text").map((c) => c.text).join("").trim();
      conv.push({ role: "assistant", content });
      const results = await Promise.all(uses.map(async (u) => ({ type: "tool_result", tool_use_id: u.id, content: JSON.stringify(await run({ name: u.name, args: u.input || {} })).slice(0, 60000) })));
      conv.push({ role: "user", content: results });
    }
    return null;
  }
  /* OpenAI-съвместими: OpenAI, xAI, OpenRouter, Ollama, Gateway */
  const base = model.provider === "openai" ? "https://api.openai.com/v1" : model.provider === "xai" ? (E("XAI_BASE_URL") || "https://api.x.ai/v1") : model.provider === "openrouter" ? "https://openrouter.ai/api/v1" : model.provider === "gateway" ? GW_URL() : E("OLLAMA_URL").replace(/\/+$/, "") + (/\/v1$/.test(E("OLLAMA_URL")) ? "" : "/v1");
  const key = model.provider === "openai" ? E("OPENAI_API_KEY") : model.provider === "xai" ? E("XAI_API_KEY") : model.provider === "openrouter" ? E("OPENROUTER_API_KEY") : model.provider === "gateway" ? GW_KEY() : (E("OLLAMA_KEY") || "ollama");
  const headers = { "Content-Type": "application/json", Authorization: "Bearer " + key }; if (model.provider === "openrouter") { headers["HTTP-Referer"] = "https://imotinadezhda.bg"; headers["X-Title"] = "Имоти Надежда – Тед"; }
  const conv = [{ role: "system", content: system }].concat(msgs.map((m) => {
    const imgs = (m.files || []).filter((f) => /^image\/(jpeg|png|webp|gif)$/.test(f.mime)), pdfs = (m.files || []).filter((f) => f.mime === "application/pdf");
    if (opts.privateTurn && model.provider === "openai" && model.vision && pdfs.length && m.role === "user") {
      return { role:"user", content:[
        {type:"text",text:m.text || "Прегледай приложения PDF."},
        ...imgs.map(f=>({type:"image_url",image_url:{url:dataUrl(f)}})),
        ...pdfs.map((f,i)=>({type:"file",file:{filename:"document-"+(i+1)+".pdf",file_data:dataUrl(f)}}))
      ] };
    }
    let text = m.text || "(без текст)"; if (pdfs.length) text += "\n(прикачен PDF – този модел не чете PDF; за документи ползвайте Gemini или Claude)";
    if (model.vision && imgs.length && m.role !== "assistant") return { role: "user", content: [{ type: "text", text }].concat(imgs.map((f) => ({ type: "image_url", image_url: { url: dataUrl(f) } }))) };
    return { role: m.role === "assistant" ? "assistant" : "user", content: text };
  }));
  const otools = tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: toSchema(t.parameters) || { type: "object", properties: {} } } }));
  for (let step = 0; step < maxSteps; step++) {
    const last = stop(step) && step > 0; if (last) conv.push({ role: "user", content: STOP });
    const payload = JSON.stringify(Object.assign({ model: model.id, messages: conv, temperature }, last || !otools.length ? {} : { tools: otools, tool_choice: "auto" }));
    let r = await fetch(base + "/chat/completions", { method: "POST", headers, body: payload });
    /* AI Gateway: ако старият ключ е невалиден, опитваме с OIDC токена на проекта */
    if (model.provider === "gateway" && (r.status === 401 || r.status === 403) && E("VERCEL_OIDC_TOKEN") && headers.Authorization !== "Bearer " + E("VERCEL_OIDC_TOKEN")) { headers.Authorization = "Bearer " + E("VERCEL_OIDC_TOKEN"); r = await fetch(base + "/chat/completions", { method: "POST", headers, body: payload }); }
    const j = await r.json().catch(() => ({})); if (!r.ok) { const er = new Error(String((j.error && (j.error.message || j.error)) || "HTTP " + r.status)); er.quota = r.status === 429 || r.status === 402; throw er; }
    const msg = ((j.choices || [])[0] || {}).message || {}; const calls = msg.tool_calls || [];
    if (!calls.length) return String(msg.content || "").trim();
    conv.push({ role: "assistant", content: msg.content || null, tool_calls: calls });
    for (const c of calls) { let args = {}; try { args = JSON.parse(c.function.arguments || "{}"); } catch (e) {} const res = await run({ name: c.function.name, args }); conv.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify(res).slice(0, 60000) }); }
  }
  return null;
}
module.exports = {
  catalog, pick, chatCatalog, chatPick, chat, chatPrivate, toSchema, userModels,
  complete: AI.complete,
  classifyTask: AI.classifyTask,
  selectRoute: AI.selectRoute,
  compact: AI.compact,
  loadSystemPrompt: AI.loadSystemPrompt,
  route: AI.complete
};
