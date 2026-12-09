// „Real Claude“: Claude с API ключа на самия служител (console.anthropic.com → API keys). Ключът се въвежда само в
// Плъгини → Конектори (или „Свържи“ в менюто с модели), пази се криптиран в nd_secrets (api/_connectors.js, вид "ant")
// и се чете при всяка заявка. Няма общ ключ от Vercel. Списъкът с модели е ЖИВ: GET /v1/models с ключа на служителя
// показва точно моделите, до които има достъп неговата организация в Anthropic. Проверка на кредитите: една заявка от
// 16 токена към най-евтиния наличен модел (показва дали в организацията има кредити).
// Абонаментите Claude Pro/Max (claude.ai) не могат да се свържат с външни програми – Anthropic не позволява вход с тях
// извън своите приложения, затова токените от абонамент (sk-ant-oat…) се отказват с ясно обяснение.
// Ключът никога не се връща, не се логва и не влиза в текстовете на грешките.
"use strict";

const BASE = "https://api.anthropic.com/v1";
const VERSION = "2023-06-01";
const PROVIDER = "anthropic_key", PREFIX = "ant:";
const GROUP = "Real Claude";
/* проверката на кредитите: най-евтиният наличен модел от живия списък на ключа (Anthropic го дава от най-новия) –
   първо семейството Haiku, после Sonnet; без записани имена на модели */
const PROBE = [/haiku/i, /sonnet/i];
const pickProbe = (ids) => { for (const re of PROBE) { const m = ids.find((x) => re.test(x)); if (m) return m; } return ids[ids.length - 1]; };
/* резервен модел при отказ по съдържание (server-side fallback, beta): семействата Opus, Sonnet и Fable от поколение 5
   нагоре; ако моделът или организацията не го приемат (400 за fallbacks), заявката се праща веднъж без него */
const FB_FAMILY = /^claude-(opus|sonnet|fable)-(\d+)/;
const FALLBACK = { test: (id) => { const m = FB_FAMILY.exec(String(id || "")); return !!m && Number(m[2]) >= 5; } };
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

/* заменимо при тестовете (без мрежа) */
const deps = { fetch: (u, i) => globalThis.fetch(u, i) };

class AntError extends Error { constructor(info, status) { super(info.text); this.code = info.code; this.quota = !!info.quota; this.status = status || 0; } }
/* текст от Anthropic, без ключове */
const clip = (s) => String(s || "").replace(/sk-ant-[\w\-*•.]{2,}/g, "sk-ant-…").replace(/\s+/g, " ").trim().slice(0, 200);

/* HTTP грешка → честен текст на български */
function errorInfo(status, j, what) {
  const e = (j && typeof j === "object" && j.error && typeof j.error === "object") ? j.error : {};
  const type = String(e.type || ""), msg = String(e.message || "");
  if (/credit balance|billing|purchase credits/i.test(msg)) return { code: "credits", quota: true, text: "В организацията на ключа няма кредити (Anthropic: „credit balance is too low“). Добавете кредити в console.anthropic.com → Billing. Абонаментът Claude Max/Pro не дава кредити за API – те се плащат отделно." };
  if (status === 401 || type === "authentication_error") return { code: "invalid_api_key", text: "Anthropic отказа ключа – невалиден, изтрит или изтекъл. Създайте нов ключ в console.anthropic.com → API keys и го поставете отново." };
  if (status === 403 || type === "permission_error") return { code: "permissions", text: "Ключът няма права за това" + (what ? " (" + what + ")" : "") + (msg ? ": " + clip(msg) : "") + "." };
  if (status === 404 || type === "not_found_error") return { code: "model_not_found", text: (what ? "Моделът " + what : "Моделът") + " не е достъпен с този ключ." };
  if (status === 413 || type === "request_too_large") return { code: "too_large", text: "Заявката е твърде голяма за Claude (файловете или историята) – съкратете я." };
  if (status === 429 || type === "rate_limit_error") return { code: "rate_limit", quota: true, text: "Anthropic ограничи броя заявки (rate limit) – опитайте след малко. Новите организации са на най-ниското ниво с по-малки лимити." };
  if (status === 529 || type === "overloaded_error") return { code: "overloaded", text: "Claude е претоварен в момента (HTTP 529) – опитайте пак след малко." };
  if (status === 400) return { code: "bad_request", text: "Anthropic отказа заявката" + (msg ? ": " + clip(msg) : "") + "." };
  if (status >= 500) return { code: "server", text: "Anthropic не отговаря в момента (HTTP " + status + ") – опитайте пак след малко." };
  return { code: type || "http", text: "Anthropic върна грешка (HTTP " + status + ")" + (msg ? ": " + clip(msg) : "") + "." };
}

const headers = (key, extra) => Object.assign({ "x-api-key": key, "anthropic-version": VERSION }, extra || {});
/* една заявка към Anthropic с ключа на служителя; грешка → AntError с честен текст */
async function call(key, path, init, opts) {
  const o = opts || {}, f = o.fetch || deps.fetch;
  let r;
  try {
    r = await f(BASE + path, Object.assign({}, init, { headers: headers(key, init && init.headers), signal: AbortSignal.timeout(Math.max(3000, o.timeoutMs || 25000)) }));
  } catch (e) {
    const t = /abort|timeout/i.test(String(e && (e.name + " " + e.message)));
    throw new AntError({ code: t ? "timeout" : "network", text: t ? "Claude не отговори навреме" + (o.what ? " (" + o.what + ")" : "") + "." : "Няма връзка с Anthropic." });
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new AntError(errorInfo(r.status, j, o.what), r.status);
  return j;
}

/* GET /v1/models – истинска проверка на ключа и живият списък с модели (най-новите първи), без разход на кредити */
async function listModels(key, opts) {
  const out = [];
  let after = "";
  for (let page = 0; page < 5; page++) {
    const j = await call(key, "/models?limit=1000" + (after ? "&after_id=" + encodeURIComponent(after) : ""), { method: "GET" }, Object.assign({ timeoutMs: 15000 }, opts));
    (Array.isArray(j.data) ? j.data : []).forEach((m) => { if (m && m.id && !out.some((x) => x.id === m.id)) out.push({ id: String(m.id).slice(0, 80), name: String(m.display_name || m.id).slice(0, 80) }); });
    if (!j.has_more || !j.last_id) break;
    after = String(j.last_id);
  }
  return out;
}
/* една заявка от 16 токена към най-евтиния наличен модел: показва дали организацията има кредити (GET /models не показва) */
async function probe(key, models, opts) {
  const ids = models.map((m) => m.id);
  const model = pickProbe(ids);
  if (!model) return { credits: "unknown", text: "Ключът не вижда нито един модел." };
  try {
    await call(key, "/messages", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model, max_tokens: 16, messages: [{ role: "user", content: "ping" }] }) }, Object.assign({ timeoutMs: 20000, what: model }, opts));
    return { credits: "ok", text: "" };
  } catch (e) {
    if (!(e instanceof AntError)) throw e;
    if (e.code === "credits") return { credits: "none", text: e.message };
    if (e.code === "invalid_api_key") throw e;
    return { credits: "unknown", text: "Кредитите не можаха да се проверят: " + e.message };
  }
}
/* проверка при свързване и при „Провери“: живият списък с модели + има ли кредити */
async function inspect(key, opts) {
  const models = await listModels(key, opts);
  const pr = await probe(key, models, opts);
  return { models, credits: pr.credits, note: pr.text, total: models.length };
}

/* кратка бележка по семейството (без измислени числа – цените са в console.anthropic.com) */
function noteOf(id) {
  if (/fable|mythos/.test(id)) return "най-способният – и най-скъпият";
  if (/opus/.test(id)) return "най-силният за сложни задачи";
  if (/sonnet/.test(id)) return "бърз и силен – за всеки ден";
  if (/haiku/.test(id)) return "най-бърз и най-евтин";
  return "";
}
/* моделите за менюто (само за служител със свързан ключ): точно живият списък от /v1/models */
function catalogFor(rec) {
  const list = rec && Array.isArray(rec.models) ? rec.models : [];
  return list.filter((m) => m && m.id).map((m) => ({ id: PREFIX + m.id, api: m.id, name: m.name || m.id, note: [noteOf(m.id), "от вашия Anthropic ключ"].filter(Boolean).join(" · ") }));
}

/* ---- един ход на разговора (Messages API) с ключа на служителя ----
   body: готовото тяло без model; връща JSON отговора. Резервният модел при отказ по съдържание се включва само за
   моделите от FALLBACK; ако организацията не го приема (400 за fallbacks), заявката се праща веднъж без него. */
async function message(key, model, body, opts) {
  const o = opts || {};
  const useFb = FALLBACK.test(model) && !o.noFallback;
  const send = (fb) => call(key, "/messages", { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, fb ? { "anthropic-beta": FALLBACK_BETA } : {}), body: JSON.stringify(Object.assign({ model }, body, fb ? { fallbacks: "default" } : {})) }, { fetch: o.fetch, timeoutMs: o.timeoutMs, what: o.what || model });
  if (!useFb) return send(false);
  try { return await send(true); }
  catch (e) { if (e instanceof AntError && e.status === 400 && /fallback/i.test(e.message)) { if (o.onNoFallback) o.onNoFallback(); return send(false); } throw e; }
}
/* отказ по съдържание (stop_reason "refusal") → честен текст */
function refusalText(j) {
  const d = j && j.stop_details && typeof j.stop_details === "object" ? j.stop_details : {};
  return "Claude отказа да изпълни тази заявка" + (d.category ? " (категория: " + String(d.category).slice(0, 40) + ")" : "") + ". Преформулирайте я или изберете друг модел.";
}

module.exports = { BASE, VERSION, PROVIDER, PREFIX, GROUP, AntError, errorInfo, call, listModels, probe, inspect, catalogFor, message, refusalText, clip, noteOf };
module.exports._test = { deps, PROBE, FALLBACK, FALLBACK_BETA };
