// „Твоят ChatGPT Pro в Тед“: OpenAI с ключа на самия служител. Месечните API кредити на ChatGPT Pro ($100 при Pro 100)
// се ползват направо в чата на Тед – без пренасочване към chatgpt.com. Ключът (ключ на проект от platform.openai.com)
// се въвежда само в Плъгини → Конектори, пази се криптиран в nd_secrets (api/_connectors.js) и се чете при всяка заявка.
// Тук няма общ ключ от Vercel (OPENAI_API_KEY не се ползва). Модели и параметри по проучването от 2026-12-08
// (developers.openai.com): текст през Responses API (_llm.js), снимки през Images API (тук), проверка на ключа с
// GET /v1/models + една заявка от 16 токена към най-евтиния модел (показва дали има кредити).
// Ключът никога не се връща, не се логва и не влиза в текстовете на грешките.
"use strict";
const crypto = require("crypto");

const BASE = "https://api.openai.com/v1";
const PROVIDER = "openai_key", PREFIX = "oai:";
const GROUP = "Вашият ChatGPT Pro (API)";
/* текстови модели (флагманското семейство, цени Standard за 1M токена вход/изход) – по реда в менюто */
const TEXT = [
  { id: "gpt-6.2-sol", name: "GPT-6.2 Sol", note: "като „Latest“ в ChatGPT – силен и икономичен ($2/$10 за 1M)" },
  { id: "gpt-6.2-astra", name: "GPT-6.2 Astra", note: "най-силният – харчи кредитите 4× по-бързо от Sol ($8/$40)" },
  { id: "gpt-6.1-terra", name: "GPT-6.1 Terra", note: "бърз и евтин ($1/$5)" },
  { id: "gpt-6-luna", name: "GPT-6 Luna", note: "най-бърз и най-евтин ($0.10/$0.50)" },
];
/* снимки: първо бързите Flare (функцията на Vercel има 120 s), gpt-image-2 – последна резерва (спира 2027-02-10) */
const IMAGE = ["gpt-image-2.6-flare", "gpt-image-2.5-flare", "gpt-image-2"];
/* проверката на кредитите: най-евтиният наличен модел */
const PROBE = ["gpt-6-luna", "gpt-6.1-terra", "gpt-6.2-sol", "gpt-6.2-astra"];
const SIZE = { "1:1": "1024x1024", "4:3": "1536x1024", "16:9": "1536x1024", "3:4": "1024x1536", "9:16": "1024x1536" };
const HOWTO = "ChatGPT → Settings → Billing → „API credits“ (същият имейл, абонаментът да е платен поне 7 дни) и изберете API организацията на ключа";

/* заменимо при тестовете (без мрежа) */
const deps = { fetch: (u, i) => globalThis.fetch(u, i) };

class OaiError extends Error { constructor(info, status) { super(info.text); this.code = info.code; this.quota = !!info.quota; this.status = status || 0; } }
/* текст от OpenAI, без ключове (в 401 OpenAI показва част от ключа) */
const clip = (s) => String(s || "").replace(/sk-[\w\-*•.]{2,}/g, "sk-…").replace(/\s+/g, " ").trim().slice(0, 200);
/* сигурен идентификатор на служителя за OpenAI (safety_identifier): хеш, не id */
const safetyId = (uid) => (uid ? crypto.createHash("sha256").update("ted-oai|" + uid).digest("hex").slice(0, 40) : "");

/* HTTP грешка → честен текст на български */
function errorInfo(status, j, what) {
  const e = (j && typeof j === "object" && j.error && typeof j.error === "object") ? j.error : {};
  const code = String(e.code || ""), type = String(e.type || ""), msg = String(e.message || "");
  if (code === "credit_balance_exhausted" || /credit_balance_exhausted/.test(msg)) return { code: "credit_balance_exhausted", quota: true, text: "Кредитите за месеца свършиха (OpenAI: credit_balance_exhausted). Новите идват сами с подновяването на ChatGPT Pro; дотогава може да купите кредити или да включите Auto Recharge в platform.openai.com → Billing." };
  if (code === "insufficient_quota" || type === "insufficient_quota" || (status === 429 && /quota|billing|credit|balance/i.test(msg))) return { code: "insufficient_quota", quota: true, text: "В организацията на ключа няма кредити (OpenAI: insufficient_quota). Заявете API кредитите от ChatGPT Pro: " + HOWTO + "." };
  if (status === 401 || code === "invalid_api_key") return { code: "invalid_api_key", text: "OpenAI отказа ключа – невалиден, изтрит или изтекъл. Създайте нов ключ на проект в platform.openai.com → API keys и го поставете отново." };
  if (code === "unsupported_country_region_territory" || (status === 403 && /country|region|territory/i.test(msg))) return { code: "unsupported_country", text: "OpenAI не приема заявки от тази държава/регион (unsupported_country_region_territory). Заявките тръгват от сървъра на Тед (Vercel); България е в списъка на поддържаните държави – ако грешката остане, проверете организацията и проекта в platform.openai.com." };
  if (status === 429) return { code: "rate_limit", quota: true, text: "OpenAI ограничи броя заявки за минута (rate limit) – опитайте след малко. Нова организация само с кредитите от ChatGPT е на най-ниското ниво с по-малки лимити." };
  if (status === 403 && /verif/i.test(msg)) return { code: "verification", text: "За " + (what || "този модел") + " OpenAI иска потвърждение на организацията (Organization Verification) – направете го в platform.openai.com → Settings → Organization." };
  if (status === 403 && /scope|permission/i.test(msg)) return { code: "permissions", text: "Ключът е ограничен и няма нужните права (" + clip(msg) + "). Създайте ключ с права „All“ (или поне Models: Read, Responses и Images: Write)." };
  if (status === 404 || code === "model_not_found") return { code: "model_not_found", text: (what ? "Моделът " + what : "Моделът") + " не е достъпен с този ключ." };
  if (status === 403) return { code: "forbidden", text: "OpenAI отказа достъпа (HTTP 403)" + (msg ? ": " + clip(msg) : "") + "." };
  if (status === 400) return { code: "bad_request", text: "OpenAI отказа заявката" + (msg ? ": " + clip(msg) : "") + "." };
  if (status >= 500) return { code: "server", text: "OpenAI не отговаря в момента (HTTP " + status + ") – опитайте пак след малко." };
  return { code: code || "http", text: "OpenAI върна грешка (HTTP " + status + ")" + (msg ? ": " + clip(msg) : "") + "." };
}

/* една заявка към OpenAI с ключа на служителя; грешка → OaiError с честен текст */
async function call(key, path, init, opts) {
  const o = opts || {}, f = o.fetch || deps.fetch;
  let r;
  try {
    r = await f(BASE + path, Object.assign({}, init, { headers: Object.assign({ Authorization: "Bearer " + key }, (init && init.headers) || {}), signal: AbortSignal.timeout(Math.max(3000, o.timeoutMs || 25000)) }));
  } catch (e) {
    const t = /abort|timeout/i.test(String(e && (e.name + " " + e.message)));
    throw new OaiError({ code: t ? "timeout" : "network", text: t ? "OpenAI не отговори навреме" + (o.what ? " (" + o.what + ")" : "") + "." : "Няма връзка с OpenAI." });
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new OaiError(errorInfo(r.status, j, o.what), r.status);
  return j;
}

/* GET /v1/models – истинска проверка на ключа, без разход на кредити */
async function listModels(key, opts) {
  const j = await call(key, "/models", { method: "GET" }, Object.assign({ timeoutMs: 15000 }, opts));
  return (Array.isArray(j.data) ? j.data : []).map((m) => m && String(m.id || "")).filter(Boolean);
}
/* една заявка от 16 токена към най-евтиния модел: показва дали организацията има кредити (GET /models не показва) */
async function probe(key, ids, opts) {
  const model = PROBE.find((m) => ids.includes(m)) || PROBE[0];
  try {
    await call(key, "/responses", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model, input: "ping", max_output_tokens: 16, store: false, reasoning: { effort: "low" } }) }, Object.assign({ timeoutMs: 20000, what: model }, opts));
    return { credits: "ok", text: "" };
  } catch (e) {
    if (!(e instanceof OaiError)) throw e;
    if (e.code === "credit_balance_exhausted") return { credits: "empty", text: e.message };
    if (e.code === "insufficient_quota") return { credits: "none", text: e.message };
    if (e.code === "invalid_api_key" || e.code === "unsupported_country") throw e;
    return { credits: "unknown", text: "Кредитите не можаха да се проверят: " + e.message };
  }
}
/* живият списък: всички текстови чат модели, които ключът вижда в GET /v1/models (без снимки, глас, вграждания,
   модерация и датирани копия „-2025-08-07“) – за „Real GPT ›“ в менюто */
const NOT_TEXT = /(audio|realtime|tts|transcribe|whisper|embedding|image|dall-e|moderation|search|instruct|computer-use|babbage|davinci|sora)/;
function liveText(ids) {
  return (ids || []).filter((id) => /^(gpt-|o\d|chatgpt-)/.test(id) && !NOT_TEXT.test(id) && !/-\d{4}-\d{2}-\d{2}$|-\d{4}$/.test(id)).slice(0, 80);
}
/* GPT-4.1-mini → „GPT-4.1 mini“, o4-mini → „o4 mini“ */
function prettyName(id) {
  const t = TEXT.find((m) => m.id === id);
  if (t) return t.name;
  return String(id).replace(/^gpt-/, "GPT-").replace(/^chatgpt-/, "ChatGPT-").replace(/-(mini|nano|pro|latest|codex|chat)/g, " $1").replace(/-([a-z]+)$/, (x, w) => " " + w.charAt(0).toUpperCase() + w.slice(1));
}
/* проверка при свързване и при „Провери“: кои от моделите на Тед вижда ключът (+ целият жив списък) + има ли кредити */
async function inspect(key, opts) {
  const ids = await listModels(key, opts);
  const pr = await probe(key, ids, opts);
  return { text: TEXT.filter((m) => ids.includes(m.id)).map((m) => m.id), all: liveText(ids), image: IMAGE.filter((m) => ids.includes(m)), credits: pr.credits, note: pr.text, total: ids.length };
}

/* моделите за менюто (само за служител със свързан ключ): първо флагманите с бележки, после останалите живи модели от
   акаунта; при празен списък от /models – флагманите (OpenAI ще каже честно) */
function catalogFor(rec) {
  const have = rec && rec.models && Array.isArray(rec.models.text) && rec.models.text.length ? rec.models.text : TEXT.map((m) => m.id);
  const main = TEXT.filter((m) => have.includes(m.id)).map((m) => ({ id: PREFIX + m.id, api: m.id, name: m.name, note: m.note + " · от кредитите на вашия ChatGPT Pro" }));
  const more = (rec && rec.models && Array.isArray(rec.models.all) ? rec.models.all : []).filter((id) => !TEXT.some((m) => m.id === id))
    .map((id) => ({ id: PREFIX + id, api: id, name: prettyName(id), note: "от вашия OpenAI акаунт" }));
  return main.concat(more);
}

const sniff = (b) => (b[0] === 0x89 && b[1] === 0x50 ? "image/png" : b[0] === 0xff && b[1] === 0xd8 ? "image/jpeg" : b.slice(0, 4).toString("latin1") === "RIFF" ? "image/webp" : "image/jpeg");
/* снимка с Images API: ново изображение (generations) или редакция на снимка (edits). Пробва следващия модел само ако
   този не е достъпен за ключа (404/потвърждение/права) – при изчерпани кредити, лимит или изтекло време спира веднага. */
async function image(key, o) {
  const allowed = Array.isArray(o.models) && o.models.length ? IMAGE.filter((m) => o.models.includes(m)) : [];
  const order = allowed.length ? allowed.concat(IMAGE.filter((m) => !allowed.includes(m))) : IMAGE.slice();
  const t0 = Date.now(), budget = Math.max(5000, o.timeoutMs || 90000), sid = safetyId(o.uid);
  let last = null;
  for (const m of order) {
    const left = budget - (Date.now() - t0);
    if (left < 12000) break;
    try {
      let j;
      if (o.src) {
        const fd = new FormData();
        fd.append("model", m); fd.append("prompt", o.prompt); fd.append("n", "1");
        fd.append("image", new Blob([o.src.buf], { type: o.src.mime || "image/jpeg" }), "photo." + (/png/.test(o.src.mime) ? "png" : /webp/.test(o.src.mime) ? "webp" : "jpg"));
        fd.append("size", SIZE[o.aspect] || "auto"); fd.append("quality", "medium"); fd.append("output_format", "jpeg");
        if (m !== "gpt-image-2") fd.append("input_fidelity", "high");
        j = await call(key, "/images/edits", { method: "POST", body: fd }, { fetch: o.fetch, timeoutMs: left, what: m });
      } else {
        const body = { model: m, prompt: o.prompt, n: 1, size: SIZE[o.aspect] || "1536x1024", quality: "medium", output_format: "jpeg" };
        if (sid) body.safety_identifier = sid;
        j = await call(key, "/images/generations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, { fetch: o.fetch, timeoutMs: left, what: m });
      }
      const d = (Array.isArray(j.data) ? j.data : [])[0] || {};
      if (!d.b64_json) { last = new OaiError({ code: "empty", text: "OpenAI не върна снимка (" + m + ")." }); continue; }
      const buf = Buffer.from(d.b64_json, "base64");
      if (!buf.length) { last = new OaiError({ code: "empty", text: "OpenAI върна празна снимка (" + m + ")." }); continue; }
      return { buf, mime: sniff(buf), model: m };
    } catch (e) {
      last = e;
      if (!(e instanceof OaiError) || !["model_not_found", "verification", "permissions", "forbidden"].includes(e.code)) break;
    }
  }
  throw last || new OaiError({ code: "timeout", text: "Няма достатъчно време за снимка с OpenAI." });
}

module.exports = { BASE, PROVIDER, PREFIX, GROUP, TEXT, IMAGE, OaiError, errorInfo, call, listModels, probe, inspect, catalogFor, image, safetyId, clip, liveText, prettyName };
module.exports._test = { deps, sniff, SIZE, PROBE };
