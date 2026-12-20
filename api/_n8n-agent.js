const SBENV = require("./_supabase-env.js");
// „Тед (n8n)“ – агентът на Тед в n8n (същият като в чата на CRM, mobile/ash.js) за програмата Тед (Windows, Mac,
// iPhone/сайта). Програмата избира модел „n8n:<модел>“ и праща чата към /api/assistant както винаги; тук сървърът
// го препраща към отделния N8N_GPT_WORKFLOW_URL. Токенът на служителя остава в CRM.
// Посочванията на инструменти от модела не са права за изпълнение.
// Прикачените файлове се качват в nd-files/ted-chat/<гггг-мм>/ с токена на служителя (както в чата на CRM).
// Грешка се връща на клиента, без повторение с друг модел.
"use strict";
const crypto = require("crypto");

const SB_URL = SBENV.url();
const SB_KEY = SBENV.anon();
/* Only GPT is supported on this agent route. Direct providers are independent. */
const MODELS = [{ sub: "gpt", name: "ChatGPT", note: "платен · кредитите в n8n" }];
const PREFIX = "n8n:", PROVIDER = "n8n", GROUP = "Тед (n8n)";
const ATT_RE = /\n*\[ATTACHMENTS\][\s\S]*?\[\/ATTACHMENTS\]\n*/g;
const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };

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
function list() { return enabled() ? MODELS.map((m) => ({ id: PREFIX + m.sub, name: m.name, note: m.note + " · агентът на Тед в n8n", provider: PROVIDER, vision: true, pdf: true, group: GROUP })) : []; }
const isN8n = (id) => /^n8n(:|$)/.test(String(id || ""));
const subOf = (id) => ["gpt", "n8n:gpt", "n8n"].includes(String(id || "")) ? "gpt" : null;
const invalidModel = () => ({ ok: false, status: 400, error: "За n8n изберете ChatGPT от менюто." });
const nameOf = (id) => (MODELS.find((m) => m.sub === subOf(id)) || MODELS[0]).name;
/* разговорът в n8n помни историята по sessionId: един за всеки чат в програмата (хеш, без лични данни) */
const sessionOf = (uid, session) => "ted-app-" + crypto.createHash("sha256").update(String(uid) + "|" + String(session || "default")).digest("hex").slice(0, 32);

const ROUTE_POLICY = Object.freeze({
  version: "ted-gpt-preview-v1",
  rules: [
    "Ти си Тед в CRM „Имоти Надежда“. Отговаряй на български и не измисляй факти.",
    "В този поток подготвяш текст и чернови. Нямаш разрешение да изпращаш, публикуваш, насрочваш или записваш. Не потвърждавай действие, което CRM не е потвърдил.",
    "Имейл: точни получатели и копия, тема, текст и приложения за преглед. Обява: точен публичен опис, ред на снимките, видео и дестинации за преглед.",
    "Не използвай документи за собственост или лични документи в обява. За неексклузивни имоти не използвай външни кадри; не показвай кадри, които издават точната локация."
  ].join("\n")
});
/* подсказката за агента – същата като в чата на CRM (mobile/ash.js attHint) */
function attHint(att) {
  const k = {}; att.forEach((a) => { k[a.kind] = 1; });
  const h = [];
  if (k.image) h.push("всяка снимка → analyze_image с нейния path (поотделно; един отказ не спира другите)");
  if (k.pdf) h.push("PDF → analyze_document с path");
  h.push("запис при клиент/имот → files.attach {path, name, mime, client_id или client_name, property_id или property_code}");
  h.push("„направи ги на PDF / на един файл / събери / групирай“ → files.to_pdf {files:[{path,name,mime}…] в реда им, title, client_name или property_code; group_by_type:true = отделен PDF за всеки вид документ}");
  h.push("превод на файл (и „/translate-for-bank“) → documents.translate {path, name, mime, client_name}; при status=in_progress → пак documents.translate {job_id} до status=done");
  h.push("„/analyze-company-finances“ → finance.analyze {files:[{path,name,mime}…]} – покажи всяко изображение като ![име](download_url)");
  return "(Прикачени файлове – в ATTACHMENTS са bucket и path, не временен линк. Инструментите са еднакви за всеки избран модел през /api/tools: " + h.join("; ") + ".)";
}
/* качване в nd-files/ted-chat/<гггг-мм>/ с токена на служителя (същият път и права като чата в CRM) */
async function upload(token, f) {
  const mime = String(f.mime || ""), ext = EXT[mime] || "bin", d = new Date();
  const kind = /^image\//.test(mime) ? "image" : mime === "application/pdf" ? "pdf" : "file";
  const path = "ted-chat/" + d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "/" + crypto.randomUUID() + "." + ext;
  const name = String(f.name || "").slice(0, 120) || (kind === "pdf" ? "документ.pdf" : "снимка." + ext);
  const r = await deps.fetch(SB_URL + "/storage/v1/object/nd-files/" + path, { method: "POST", headers: { apikey: SB_KEY, Authorization: "Bearer " + token, "Content-Type": mime, "x-upsert": "true" }, body: Buffer.from(String(f.data || ""), "base64"), signal: AbortSignal.timeout(30000) });
  if (!r.ok) { const e = new Error("Файлът „" + name + "“ не се качи (HTTP " + r.status + ")."); e.user = true; throw e; }
  return { kind, name, mime, bucket: "nd-files", path };
}

/* един ход към агента в n8n.
   → {ok:true, body} (отговорът във вида на /api/assistant) | {ok:false, down:true, error} (n8n върна грешка) | {ok:false, error, status} (честна грешка; може вече да е изпълнил стъпка – без повторение) */
async function ask(o) {
  const model = subOf(o.model);
  if (!model) return invalidModel();
  if (!enabled()) return { ok: false, status: 503, error: "Агентът в n8n е изключен." };
  const last = o.msgs[o.msgs.length - 1] || {};
  let text = String(last.text || "").trim();
  const files = (last.files || []).filter((f) => f && f.data && EXT[f.mime]);
  let att = [];
  try { att = await Promise.all(files.map((f) => upload(o.token, f))); }
  catch (e) { return { ok: false, status: 502, error: e.user ? e.message : "Файловете не се качиха за агента в n8n." }; }
  if (!text) text = "Анализирай прикачените файлове.";
  if (att.length) text += "\n\n" + attHint(att) + "\n[ATTACHMENTS]\n" + JSON.stringify(att) + "\n[/ATTACHMENTS]";
  const body = { message: text, sessionId: sessionOf(o.uid, o.session), model, policy: ROUTE_POLICY, mode: o.mode || undefined, case_id: o.caseId || undefined, page: o.page || "Тед", attachments: att.length ? att : undefined };
  let r;
  try { r = await deps.fetch(url(), { method: "POST", headers: hookHeaders(), redirect: "error", body: JSON.stringify(body), signal: AbortSignal.timeout(Math.max(5000, o.timeoutMs || 80000)) }); }
  catch (e) {
    if (/abort|timeout/i.test(String(e && (e.name + " " + e.message)))) return { ok: false, status: 504, error: "Агентът в n8n не отговори навреме. Ако вече е започнал действие, то може да е изпълнено – проверете в CRM." };
    return { ok: false, down: true, error: "няма връзка с n8n" };
  }
  /* A failure response is not proof that no tool has executed. */
  if (r.status >= 500 || r.status === 404) return { ok: false, down: true, error: r.status === 404 ? "потокът в n8n е спрян (HTTP 404)" : "n8n върна HTTP " + r.status };
  if (!r.ok) return { ok: false, status: 502, error: "Агентът в n8n върна HTTP " + r.status + "." };
  let d = await r.json().catch(() => null);
  if (Array.isArray(d)) d = d[0];
  let out = d && (d.output || d.text || d.answer);
  if (typeof out === "string") out = out.replace(ATT_RE, "\n").trim();
  if (typeof out !== "string" || !out) return { ok: false, status: 502, error: "Агентът в n8n върна празен или невалиден отговор." };
  return { ok: true, body: { ok: true, text: out, actions: [], staff: true, model: PREFIX + model, model_name: "Тед (n8n) · " + (typeof d.model_name === "string" && d.model_name && !/^n8n agent$/i.test(d.model_name) ? d.model_name : nameOf(o.model)), mode: typeof d.mode === "string" ? d.mode : null, email: d.email && typeof d.email === "object" ? d.email : null, ui: d.ui && typeof d.ui === "object" ? d.ui : null, video: d.video && typeof d.video === "object" ? d.video : null } };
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
  const body = {
    message: String(o.message || ""),
    sessionId: String(o.sessionId || ""),
    model,
    policy: ROUTE_POLICY,
    mode: o.mode || undefined,
    case_id: o.caseId || undefined,
    page: o.page || undefined,
    attachments: o.attachments
  };
  let r;
  try {
    r = await deps.fetch(target, { method: "POST", headers: hookHeaders(), redirect: "error", body: JSON.stringify(body), signal: AbortSignal.timeout(Math.max(5000, o.timeoutMs || 80000)) });
  } catch (e) {
    if (/abort|timeout/i.test(String(e && (e.name + " " + e.message)))) return { ok: false, status: 504, error: "Агентът в n8n не отговори навреме." };
    return { ok: false, down: true, error: "няма връзка с n8n" };
  }
  if (r.status >= 500 || r.status === 404) return { ok: false, down: true, status: r.status, error: "n8n върна HTTP " + r.status };
  if (!r.ok) return { ok: false, status: 502, error: "Агентът в n8n върна HTTP " + r.status + "." };
  const d = await r.json().catch(() => null);
  return { ok: true, raw: d };
}

async function inbox(token) {
  const target = inboxUrl();
  if (!target) return { ok: false, status: 404, error: "inbox off" };
  const r = await deps.fetch(target, { method: "GET", headers: { Authorization: "Bearer " + token }, signal: AbortSignal.timeout(15000) });
  const j = await r.json().catch(() => null);
  return { ok: r.ok, status: r.status, json: j };
}

module.exports = { MODELS, PREFIX, PROVIDER, GROUP, enabled, list, isN8n, subOf, nameOf, sessionOf, ask, count, attHint, proxy, inbox, inboxUrl };
module.exports._test = { deps, url, inboxUrl };
