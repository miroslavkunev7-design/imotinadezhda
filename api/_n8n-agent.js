// „Тед (n8n)“ – агентът на Тед в n8n (същият като в чата на CRM, mobile/ash.js) за програмата Тед (Windows, Mac,
// iPhone/сайта). Програмата избира модел „n8n:<модел>“ и праща чата към /api/assistant както винаги; тук сървърът
// го препраща към N8N_AGENT_URL със същото тяло като чата в CRM (message, sessionId, accessToken, toolsUrl, model,
// mode, case_id, page, attachments). n8n ползва /api/tools с токена на служителя – същите права и инструменти.
// Прикачените файлове се качват в nd-files/ted-chat/<гггг-мм>/ с токена на служителя (както в чата на CRM).
// Само доказан отказ преди стартиране на webhook-а позволява изпълнение чрез вградения Тед.
"use strict";
const crypto = require("crypto");

const SB_URL = "https://hyvwfsmjbaynozceookv.supabase.co";
const SB_KEY = "sb_publishable_wtwa6JU-FNbbRINe4A1lTA_DYQvINni";
/* моделите на агента в n8n – същите като в чата на CRM (mobile/ash.js N8N_MODELS), всички с едни и същи инструменти */
const MODELS = [
  { sub: "groq-llama", name: "Groq Qwen 3.8", note: "безплатен · по подразбиране" },
  { sub: "groq", name: "Groq GPT-OSS 120B", note: "безплатен" },
  { sub: "gemini", name: "Gemini", note: "безплатен" },
  { sub: "gpt", name: "ChatGPT", note: "платен · кредитите в n8n" },
  { sub: "claude", name: "Claude", note: "платен · кредитите в n8n" },
];
const PREFIX = "n8n:", PROVIDER = "n8n", GROUP = "Тед (n8n)";
const ATT_RE = /\n*\[ATTACHMENTS\][\s\S]*?\[\/ATTACHMENTS\]\n*/g;
const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };

/* заменимо при тестовете (без мрежа) */
const deps = { fetch: (u, i) => globalThis.fetch(u, i) };

/* същият webhook като в чата на CRM (mobile/ash.js N8N_DEFAULT, вече публичен в сайта); N8N_AGENT_URL във Vercel го
   сменя, а N8N_AGENT_URL=off изключва „Тед (n8n)“ в програмата */
const DEFAULT_URL = "https://imotinadezhda.app.n8n.cloud/webhook/488c6f8e-791b-4f42-8869-3e12c62ccca5";
const url = () => { const e = String(process.env.N8N_AGENT_URL || "").trim(); if (/^off$/i.test(e)) return ""; const u = e || DEFAULT_URL; return /^https:\/\/[^\s/]+\//i.test(u) ? u : ""; };
const enabled = () => !!url();
/* за менюто с модели (освен ако е изключен с N8N_AGENT_URL=off) */
function list() { return enabled() ? MODELS.map((m) => ({ id: PREFIX + m.sub, name: m.name, note: m.note + " · агентът на Тед в n8n", provider: PROVIDER, vision: true, pdf: true, group: GROUP })) : []; }
const isN8n = (id) => /^n8n(:|$)/.test(String(id || ""));
const subOf = (id) => { const s = String(id || "").slice(PREFIX.length); return MODELS.some((m) => m.sub === s) ? s : MODELS[0].sub; };
const nameOf = (id) => (MODELS.find((m) => m.sub === subOf(id)) || MODELS[0]).name;
/* разговорът в n8n помни историята по sessionId: един за всеки чат в програмата (хеш, без лични данни) */
const sessionOf = (uid, session) => "ted-app-" + crypto.createHash("sha256").update(String(uid) + "|" + String(session || "default")).digest("hex").slice(0, 32);

/* подсказката за агента – същата като в чата на CRM (mobile/ash.js attHint) */
function attHint(att) {
  const k = {}; att.forEach((a) => { k[a.kind] = 1; });
  const h = [];
  if (k.image) h.push("всяка снимка → analyze_image с нейния path (поотделно; един отказ не спира другите)");
  if (k.pdf) h.push("PDF → analyze_document с path");
  h.push("запис при клиент/имот → files.attach {path, name, mime, client_id или client_name, property_id или property_code}");
  h.push("„направи ги на PDF / на един файл / събери / групирай“ → files.to_pdf {files:[{path,name,mime}…] в реда им, title, client_name или property_code; group_by_type:true = отделен PDF за всеки вид документ}");
  h.push("превод на файл → documents.translate {path, name, mime, target:\"bg\", client_name}");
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
   → {ok:true, body} (отговорът във вида на /api/assistant) | {ok:false, down:true, error} (n8n не прие – да отговори
   вграденият Тед) | {ok:false, error, status} (честна грешка; може вече да е изпълнил стъпка – без повторение) */
async function ask(o) {
  const deadline = Date.now() + (Number.isFinite(o.timeoutMs) ? o.timeoutMs : 80000);
  const last = o.msgs[o.msgs.length - 1] || {};
  let text = String(last.text || "").trim();
  const files = (last.files || []).filter((f) => f && f.data && EXT[f.mime]);
  let att = [];
  try { att = await Promise.all(files.map((f) => upload(o.token, f))); }
  catch (e) { return { ok: false, status: 502, error: e.user ? e.message : "Файловете не се качиха за агента в n8n." }; }
  if (!text) text = "Анализирай прикачените файлове.";
  if (att.length) text += "\n\n" + attHint(att) + "\n[ATTACHMENTS]\n" + JSON.stringify(att) + "\n[/ATTACHMENTS]";
  const body = { message: text, sessionId: sessionOf(o.uid, o.session), accessToken: o.token, toolsUrl: o.origin + "/api/tools", model: subOf(o.model), mode: o.mode || undefined, case_id: o.caseId || undefined, page: o.page || "Тед", attachments: att.length ? att : undefined };
  const remainingMs = deadline - Date.now();
  if (remainingMs <= 0) return { ok: false, status: 504, error: "Времето за подготовка изтече преди заявката да бъде изпратена към n8n." };
  let r, d;
  try {
    r = await deps.fetch(url(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(remainingMs),
    });
    try {
      d = await r.json();
    } catch (e) {
      if (!(e instanceof SyntaxError)) throw e;
      d = null;
    }
  } catch (e) {
    if (!r && /^(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|UND_ERR_CONNECT_TIMEOUT)$/.test(e?.cause?.code || e?.code || "")) {
      return { ok: false, down: true, error: "не е установена връзка с n8n" };
    }
    const timeout = /abort|timeout/i.test(String(e && (e.name + " " + e.message)));
    const why = timeout ? "Агентът в n8n не отговори навреме." : "Връзката с n8n прекъсна.";
    return { ok: false, status: timeout ? 504 : 502, error: why + " Част от задачата може вече да е изпълнена. Проверете в CRM преди нов опит." };
  }
  if (Array.isArray(d)) d = d[0];
  if (r.status === 404 && d?.code === 404 && /^The requested webhook(?: "[^"]*")? is not registered\.?$/i.test(d.message || "")) {
    return { ok: false, down: true, error: "потокът в n8n е спрян (HTTP 404)" };
  }
  if (!r.ok) return { ok: false, status: r.status === 504 ? 504 : 502, error: "Агентът в n8n върна HTTP " + r.status + ". Проверете изпълнението в n8n и резултата в CRM преди нов опит." };

  const status = String(d?.status || d?.state || d?.executionStatus || d?.execution_status || "").toLowerCase();
  if (d?.ok === false || d?.success === false || d?.error || /^(error|failed|failure|crashed|canceled|cancelled|timedout|timed_out)$/.test(status)) {
    return { ok: false, status: 502, error: "Агентът в n8n съобщи грешка. Проверете последното изпълнение в n8n и резултата в CRM преди нов опит." };
  }
  if (r.status === 202 || /^(new|accepted|queued|pending|running|waiting|started|waiting_for_input|waiting_for_dependency)$/.test(status) || [d?.message, d?.output, d?.text, d?.answer].some(v => typeof v === "string" && /^workflow (?:was |got )?started[.!]?$/i.test(v.trim()))) {
    return { ok: true, status: 202, body: { ok: true, execution_status: "pending", text: "n8n прие задачата. Изпълнението още не е потвърдено. Проверете резултата преди нов опит.", actions: [], staff: true, model: PREFIX + subOf(o.model), model_name: "Тед (n8n) · " + nameOf(o.model) } };
  }
  let out = d && (d.output || d.text || d.answer);
  if (typeof out === "string") out = out.replace(ATT_RE, "\n").trim();
  if (typeof out !== "string" || !out) return { ok: false, status: 502, error: "Агентът в n8n върна празен или невалиден отговор. Проверете резултата в CRM преди нов опит." };
  const actions = Array.isArray(d.actions) ? d.actions : [];
  const failed = actions.filter((action) => typeof action === "string" && / ✗$/.test(action));
  if (failed.length) out = "n8n отчете неуспешни действия: " + failed.join(", ") + ".\n\n" + out;
  return { ok: true, body: { ok: true, text: out, actions, staff: true, model: PREFIX + subOf(o.model), model_name: "Тед (n8n) · " + (typeof d.model_name === "string" && d.model_name && !/^n8n agent$/i.test(d.model_name) ? d.model_name : nameOf(o.model)), mode: typeof d.mode === "string" ? d.mode : null, email: d.email && typeof d.email === "object" ? d.email : null, ui: d.ui && typeof d.ui === "object" ? d.ui : null, video: d.video && typeof d.video === "object" ? d.video : null } };
}
/* брояча „Агенти n8n“ (лимит / изразходвани) – както чатът в CRM (nd_agent_use), с токена на служителя */
async function count(token) {
  await deps.fetch(SB_URL + "/rest/v1/rpc/nd_agent_use", { method: "POST", headers: { apikey: SB_KEY, Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify({ p_agent: "n8n" }), signal: AbortSignal.timeout(8000) }).catch(() => null);
}

module.exports = { MODELS, PREFIX, PROVIDER, GROUP, enabled, list, isN8n, subOf, nameOf, sessionOf, ask, count, attHint };
module.exports._test = { deps, url };
