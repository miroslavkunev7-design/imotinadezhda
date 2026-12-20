const SBENV = require("./_supabase-env.js");
// „Тед (n8n)“ – агентът на Тед в n8n (същият като в чата на CRM, mobile/ash.js) за програмата Тед (Windows, Mac,
// iPhone/сайта). Програмата избира модел „n8n:<модел>“ и праща чата към /api/assistant както винаги; тук сървърът
// го препраща към отделния N8N_GPT_WORKFLOW_URL. Токенът на служителя остава в CRM.
// Посочванията на инструменти от модела не са права за изпълнение.
// Файлове не напускат CRM през този поток, докато няма одобрен файлов модул.
// Грешка се връща на клиента, без повторение с друг модел.
"use strict";
const crypto = require("crypto");
const INTENTS = require("./_ted-n8n-tools.js");

const SB_URL = SBENV.url();
const SB_KEY = SBENV.anon();
/* Only GPT is supported on this agent route. Direct providers are independent. */
const MODELS = [{ sub: "gpt", name: "ChatGPT", note: "платен · кредитите в n8n" }];
const PREFIX = "n8n:", PROVIDER = "n8n", GROUP = "Тед (n8n)";
/* заменимо при тестовете (без мрежа) */
const deps = { fetch: (u, i) => globalThis.fetch(u, i) };

/* A new GPT flow is opt-in. The old multi-channel flow is not a valid fallback. */
const url = () => {
  const value = String(process.env.N8N_GPT_WORKFLOW_URL || "").trim();
  if (!value || !String(process.env.N8N_GPT_WEBHOOK_SECRET || "").trim()) return "";
  try {
    const target = new URL(value);
    return target.protocol === "https:" && !target.username && !target.password && !target.search && !target.hash && target.pathname !== "/" ? target.href : "";
  } catch { return ""; }
};
const enabled = () => !!url();
const hookHeaders = () => ({ "Content-Type": "application/json", "X-Ted-Webhook-Secret": String(process.env.N8N_GPT_WEBHOOK_SECRET || "").trim() });
/* за менюто с модели (само при настроен нов GPT поток) */
function list() { return enabled() ? MODELS.map((m) => ({ id: PREFIX + m.sub, name: m.name, note: m.note + " · агентът на Тед в n8n", provider: PROVIDER, vision: false, pdf: false, group: GROUP })) : []; }
const isN8n = (id) => /^n8n(:|$)/.test(String(id || ""));
const subOf = (id) => ["gpt", "n8n:gpt", "n8n"].includes(String(id || "")) ? "gpt" : null;
const invalidModel = () => ({ ok: false, status: 400, error: "За n8n изберете ChatGPT от менюто." });
const nameOf = (id) => (MODELS.find((m) => m.sub === subOf(id)) || MODELS[0]).name;
/* разговорът в n8n помни историята по sessionId: един за всеки чат в програмата (хеш, без лични данни) */
const sessionOf = (uid, session) => "ted-app-" + crypto.createHash("sha256").update(String(uid) + "|" + String(session || "default")).digest("hex").slice(0, 32);

const ROUTE_POLICY = Object.freeze({
  version: "ted-gpt-preview-v2",
  rules: [
    "Ти си Тед в CRM „Имоти Надежда“. Отговаряй на български и не измисляй факти.",
    "В този поток подготвяш текст и чернови. Нямаш разрешение да изпращаш, публикуваш, насрочваш или записваш. Не потвърждавай действие, което CRM не е потвърдил.",
    'Ако потребителят пита за публикуван имот и даде един точен код P-…, върни само JSON: {"version":"ted-tool-v1","tool":"properties.public_lookup","input":{"code":"P-1001"}} с неговия код. Сървърът проверява статуса сам. Иначе върни само текст.',
    "Имейл: точни получатели и копия, тема, текст и приложения за преглед. Обява: точен публичен опис, ред на снимките, видео и дестинации за преглед.",
    "Не използвай документи за собственост или лични документи в обява. За неексклузивни имоти не използвай външни кадри; не показвай кадри, които издават точната локация."
  ].join("\n")
});
/* един ход към агента в n8n.
   → {ok:true, body} (отговорът във вида на /api/assistant) | {ok:false, down:true, error} (n8n върна грешка) | {ok:false, error, status} (честна грешка; може вече да е изпълнил стъпка – без повторение) */
async function ask(o) {
  const model = subOf(o.model);
  if (!model) return invalidModel();
  const last = o.msgs[o.msgs.length - 1] || {};
  const r = await proxy({ message: last.text, intentText: o.intentText ?? last.text, model: o.model,
    sessionId: sessionOf(o.uid, o.session), mode: o.mode, page: o.page, attachments: last.files, token: o.token, timeoutMs: o.timeoutMs });
  if (!r.ok) return r;
  return { ok: true, body: { ok: true, ...r.result, staff: true, model: PREFIX + model, model_name: "Тед (n8n) · " + nameOf(o.model) } };
}
/* брояча „Агенти n8n“ (лимит / изразходвани) – както чатът в CRM (nd_agent_use), с токена на служителя */
async function count(token) {
  await deps.fetch(SB_URL + "/rest/v1/rpc/nd_agent_use", { method: "POST", headers: { apikey: SB_KEY, Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify({ p_agent: "n8n" }), signal: AbortSignal.timeout(8000) }).catch(() => null);
}

const INBOX_DEFAULT = "https://imotinadezhda.app.n8n.cloud/webhook/ted-inbox";
function inboxUrl() {
  const e = String(process.env.N8N_INBOX_URL || "").trim();
  if (/^off$/i.test(e)) return "";
  const u = e || INBOX_DEFAULT;
  return /^https:\/\/[^\s/]+\//i.test(u) ? u : "";
}

/* CRM chat posts the prepared text and metadata; no staff credentials go to the workflow. */
async function proxy(o) {
  const model = subOf(o.model);
  if (!model) return invalidModel();
  const target = url();
  if (!target) return { ok: false, status: 503, error: "Агентът в n8n е изключен." };
  if ((Array.isArray(o.attachments) && o.attachments.length) || /\[ATTACHMENTS\]/i.test(String(o.message || ""))) {
    return { ok: false, status: 422, error: "GPT през n8n още не обработва прикачени файлове. Файловете не са изпратени към n8n." };
  }
  const body = {
    message: String(o.message || "").slice(0, 16000),
    sessionId: String(o.sessionId || ""),
    model,
    policy: ROUTE_POLICY,
    mode: o.mode || undefined,
    page: o.page || undefined
  };
  let r;
  try {
    r = await deps.fetch(target, { method: "POST", headers: hookHeaders(), redirect: "error", body: JSON.stringify(body), signal: AbortSignal.timeout(Math.max(5000, o.timeoutMs || 80000)) });
  } catch (e) {
    if (/abort|timeout/i.test(String(e && (e.name + " " + e.message)))) return { ok: false, status: 504, error: "Агентът в n8n не отговори навреме." };
    return { ok: false, down: true, error: "няма връзка с n8n" };
  }
  if (r.status >= 500 || r.status === 404) return { ok: false, down: true, status: r.status, error: r.status === 404 ? "потокът в n8n е спрян (HTTP 404)" : "n8n върна HTTP " + r.status };
  if (!r.ok) return { ok: false, status: 502, error: "Агентът в n8n върна HTTP " + r.status + "." };
  const d = await r.json().catch(() => null);
  const result = await INTENTS.resolve(d, { message: o.intentText ?? o.message, token: o.token });
  return result ? { ok: true, result } : { ok: false, status: 502, error: "Агентът в n8n върна празен или невалиден отговор." };
}

async function inbox(token) {
  const target = inboxUrl();
  if (!target) return { ok: false, status: 404, error: "inbox off" };
  const r = await deps.fetch(target, { method: "GET", headers: { Authorization: "Bearer " + token }, signal: AbortSignal.timeout(15000) });
  const j = await r.json().catch(() => null);
  return { ok: r.ok, status: r.status, json: j };
}

module.exports = { MODELS, PREFIX, PROVIDER, GROUP, enabled, list, isN8n, subOf, nameOf, sessionOf, ask, count, proxy, inbox, inboxUrl };
module.exports._test = { deps, url, inboxUrl };
