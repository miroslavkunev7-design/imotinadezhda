// Onyx 7.3: моделът на агенцията на наш собствен сървър. Само той и агентите в n8n се избират в чата.
// Onyx казва какво да се отговори или кой инструмент да се ползва. Инструментите, правата на служителя,
// потвържденията, паметта и файловете остават тук, на сървъра на сайта (api/assistant.js, api/tools.js).
//   POST {ONYX_API_URL}/api/v1/chat/completions  – един отговор или избор на инструмент, без поточно предаване
//   POST {ONYX_API_URL}/api/v1/chat/jobs         – същата заявка, връща веднага {id}; GET/DELETE /chat/jobs/{id}
//   POST {ONYX_API_URL}/api/v1/files/text        – текстът от снимка или PDF, прочетен на нашия сървър
// Силата на отговора („effort“ / „level“) е Light, Medium, High, Extra High, Max или Ultra – избира я човекът в чата, а LEVELS казва колко се чака. Старите basic/pro/ultracode/obsidian остават псевдоними.
// Ключът ONYX_API_TOKEN стои само във Vercel. Не влиза в отговори, грешки и логове.
// Един опит: при отказ никога не се преминава мълчаливо към друг модел и нищо не се повтаря.
"use strict";
const FENCE = require("../packages/safety/fence.js");

const ID = "onyx-7.3", NAME = "Onyx 7.3", PROVIDER = "onyx";
const NOTE = "нашият модел на наш сървър · работи с CRM, чете текст от снимки и PDF";
/* прозорецът на модела е за въпроса и отговора заедно; Onyx смята 2.6 знака за токен (мерено за български) */
const CONTEXT = 16384, ANSWER = 1200, CHARS_PER_TOKEN = 2.6, SPARE = 300; /* SPARE: в сметката на Onyx JSON е с интервали */
const MAX_FILE = 12000000;
const RESULT = 6000;

/* Нивата. По-силното ниво чете и пише по-бавно, затова чака повече:
   totalMs – целият ход; stepMs – една стъпка на модела; answerMs – времето, пазено за последния отговор след инструментите.
   Най-много 270 s: функцията се спира на 300 s (vercel.json), а сайтът трябва да успее да каже какво е станало.
   Всички нива чакат до този таван: на процесор първото четене на правилата и инструментите (около 3 700 токена)
   отнема минути и при по-къс срок никога не завършва, затова и не остава готово за следващия въпрос. */
const LEVELS = {
  light: { totalMs: 270000, stepMs: 268000, answerMs: 60000 },
  medium: { totalMs: 270000, stepMs: 268000, answerMs: 90000 },
  high: { totalMs: 270000, stepMs: 268000, answerMs: 140000 },
  xhigh: { totalMs: 270000, stepMs: 268000, answerMs: 140000 },
  max: { totalMs: 270000, stepMs: 268000, answerMs: 140000 },
  ultra: { totalMs: 270000, stepMs: 268000, answerMs: 140000 }
};
const EFFORT = "medium";
const EFFORT_ALIAS = { light: "light", basic: "light", medium: "medium", pro: "medium", high: "high", xhigh: "xhigh", ultracode: "xhigh", max: "max", ultra: "ultra", obsidian: "ultra" };
/* шест Codex нива; старите имена се нормализират, всичко друго е „medium“ */
const effortOf = (v) => typeof v === "string" && Object.hasOwn(EFFORT_ALIAS, v) ? EFFORT_ALIAS[v] : EFFORT;
const limits = (v) => LEVELS[effortOf(v)];
const effortSlow = (v) => /^(high|xhigh|max|ultra)$/.test(effortOf(v));
/* записан избор на Onyx: по код или по име, и с пояснение в скоби, каквото името имаше преди */
const same = (id) => /^onyx[ -]7\.3(\s*\([^)]*\))?$/i.test(String(id || "").trim());

/* заменимо при тестовете (без мрежа) */
const deps = { fetch: (u, i) => globalThis.fetch(u, i) };

/* адресът може да е със или без /api накрая; само https (http единствено към същата машина, за проби) */
function base() {
  let u; try { u = new URL(String(process.env.ONYX_API_URL || "").trim()); } catch (e) { return ""; }
  if (u.username || u.password) return "";
  if (u.protocol !== "https:" && !(u.protocol === "http:" && /^(localhost|127\.0\.0\.1)$/.test(u.hostname))) return "";
  return u.origin + u.pathname.replace(/\/+$/, "").replace(/\/api(\/v1)?$/, "");
}
const key = () => { const k = String(process.env.ONYX_API_TOKEN || "").trim(); return /^[\x21-\x7e]+$/.test(k) && k !== "CHANGE_ME" ? k : ""; };
/* файл, който сървърът е направил (site-media): само от нашия Onyx и само по точно име */
const media = (name) => /^[\w-]{16,80}\.(pdf|docx?|xlsx?|pptx?|csv|txt|md|png|jpe?g|webp|gif|mp4|webm|mov|wav|mp3|ogg|m4a)$/i.test(String(name || "")) && base() ? deps.fetch(base() + "/api/v1/site-media/" + name, { redirect: "error", signal: AbortSignal.timeout(50000) }) : Promise.resolve(null);
const ready = () => !!(base() && key());
const isConfigured = ready;
const list = () => ready() ? [{ id: ID, name: NAME, note: NOTE, provider: PROVIDER, vision: true, pdf: true }] : [];

/* ---- грешки ---- */
const HEAD = {
  offline: "Onyx 7.3 в момента не е достъпен.",
  busy: "Onyx 7.3 обработва други задачи.",
  timeout: "Onyx 7.3 не отговори навреме.",
  too_long: "Съобщението е твърде дълго за Onyx 7.3.",
  auth: "Onyx 7.3 не прие ключа на сайта. Кажете на администратора.",
  not_configured: "Onyx 7.3 още не е настроен на сървъра.",
  empty: "Onyx 7.3 върна празен отговор.",
  bad_request: "Onyx 7.3 не разбра заявката.",
  unreadable: "Форматът не се разпознава."
};
const TRY = { offline: "Опитайте след малко", busy: "Опитайте след минута", timeout: "Опитайте с по-кратка задача", too_long: "Разделете го на части", empty: "Попитайте с други думи", bad_request: "Попитайте с други думи" };
/* при тези двама човекът чете едно изречение: какво става и какво може да направи */
const ONE = /^(offline|not_configured)$/;
/* кодовете, които клиентите познават; останалите се показват като „не е достъпен“, но с точния си текст */
const PUBLIC = { offline: 503, busy: 503, timeout: 504, too_long: 503, auth: 503, not_configured: 503 };
class OnyxError extends Error {
  constructor(code, detail) { super(detail || HEAD[code] || HEAD.offline); this.onyx = HEAD[code] ? code : "offline"; }
}
/* отговорът към клиента. o.n8n: може ли да се предложи агент от n8n; o.before: какво вече не е станало (напр. n8n не отговори);
   o.done: действия, които вече са променили данни; o.unsure: действия без ясен край; o.effort: избраното ниво */
function failure(e, o) {
  const x = o || {}, code = e && e.onyx || "offline", done = x.done || [], unsure = x.unsure || [];
  let text = (x.before ? x.before + ". " : "") + (HEAD[code] || HEAD.offline);
  if (done.length || unsure.length) {
    text += (done.length ? " Преди това вече е изпълнено: " + done.join(", ") + "." : "") + (unsure.length ? " Не е ясно дали е изпълнено: " + unsure.join(", ") + "." : "") + " Проверете в CRM, преди да опитате отново.";
  } else {
    const slow = code === "timeout" && effortSlow(x.effort);
    const n8n = x.n8n ? "изберете " + (x.before ? "друг " : "") + "агент от групата „Агенти n8n“" : "";
    const next = [slow ? "Опитайте на ниво Medium" : TRY[code], n8n].filter(Boolean).join(" или ");
    if (next) text = ONE.test(code) ? text.replace(/\.$/, " – ") + next[0].toLowerCase() + next.slice(1) + "." : text + " " + next[0].toUpperCase() + next.slice(1) + ".";
  }
  return { status: PUBLIC[code] || 503, body: { ok: false, code: "onyx_" + (PUBLIC[code] ? code : "offline"), error: text, actions: x.actions || [] } };
}

/* ---- заявки ---- */
async function request(method, path, body, type, timeoutMs) {
  if (!ready()) throw new OnyxError("not_configured");
  let r, j;
  try {
    const headers = { Authorization: "Bearer " + key() };
    if (body != null) headers["Content-Type"] = type || "application/json";
    r = await deps.fetch(base() + path, { method, cache: "no-store", redirect: "error", headers, body: body == null ? undefined : body, signal: AbortSignal.timeout(Math.max(1000, Math.round(timeoutMs))) });
    j = await r.json().catch((e) => { if (r.ok || /abort|timeout/i.test(e.name + " " + e.message)) throw e; return null; });
  } catch (e) { throw new OnyxError(/abort|timeout/i.test(String(e && (e.name + " " + e.message))) ? "timeout" : "offline"); }
  return { ok: r.ok, status: r.status, json: j || {} };
}
async function call(path, body, type, timeoutMs) {
  const r = await request("POST", path, body, type, timeoutMs);
  if (r.ok) return r.json;
  const err = r.json && r.json.error || {}, byStatus = { 401: "auth", 403: "auth", 413: "too_long", 422: "bad_request", 429: "busy", 504: "timeout" };
  if (err.code === "unreadable") throw new OnyxError("unreadable", String(err.message || "").slice(0, 160));
  throw new OnyxError(HEAD[err.code] ? err.code : byStatus[r.status] || "offline");
}
function completionBody(o) {
  const effort = effortOf(o.effort), ms = Math.max(1000, Math.round(o.timeoutMs || limits(effort).stepMs)), agent = String(process.env.ONYX_DEFAULT_AGENT_ID || "").trim();
  const body = { model: ID, effort, level: effort, messages: o.messages, temperature: o.temperature, max_tokens: o.maxTokens || ANSWER, stream: false, deadline_ms: Math.max(1000, Math.round(ms - 2000)) };
  if (o.tools && o.tools.length) { body.tools = o.tools; body.tool_choice = "auto"; }
  if (agent) body.agent_id = agent;
  if (o.project_id) {
    body.project_id = String(o.project_id).slice(0, 128);
    body.project_name = String(o.project_name || "").slice(0, 78);
    body.project_rules = Array.isArray(o.project_rules) ? o.project_rules.map((r) => String(r || "").slice(0, 2400)).filter(Boolean).slice(0, 80) : [];
  }
  return body;
}
const UI_TYPES = new Set(["table", "mermaid", "chart", "card", "calc", "web_app", "canvas", "map", "graphic_card"]);
const UI_MAX_BLOCKS = 16, UI_MAX_JSON = 80000;
function clipUi(v, n) { return String(v == null ? "" : v).slice(0, n); }
function cleanUiValue(v, depth) {
  if (v == null || typeof v === "boolean") return v;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") return clipUi(v, 12000);
  if (depth > 8) return null;
  if (Array.isArray(v)) return v.slice(0, 80).map((x) => cleanUiValue(x, depth + 1));
  if (typeof v !== "object") return null;
  const o = {};
  Object.keys(v).slice(0, 40).forEach((k) => {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,40}$/.test(k) || /^(__proto__|prototype|constructor)$/.test(k)) return;
    o[k] = cleanUiValue(v[k], depth + 1);
  });
  return o;
}
function uiBlocksOf(j) {
  const choice = (Array.isArray(j && j.choices) ? j.choices : [])[0] || {}, m = choice.message || {};
  const raw = [j && j.ui_blocks, m.ui_blocks, choice.ui_blocks]
    .find((v) => v && (!Array.isArray(v) || v.length));
  if (!Array.isArray(raw) || !raw.length) return null;
  const out = [];
  for (const item of raw.slice(0, UI_MAX_BLOCKS)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const type = String(item.type || item.kind || "").trim().toLowerCase().replace(/-/g, "_");
    if (!UI_TYPES.has(type)) continue;
    const block = cleanUiValue(item, 0) || {};
    block.type = type;
    out.push(block);
  }
  if (!out.length) return null;
  try { if (JSON.stringify(out).length > UI_MAX_JSON) return out.slice(0, 8); } catch (e) { return null; }
  return out;
}
function mediaItems(list) {
  return (Array.isArray(list) ? list : []).slice(0, 8).map((x) => {
    if (!x || typeof x !== "object") return null;
    const mime = String(x.mime || x.type || x.mime_type || "").split(";")[0].trim().toLowerCase();
    const name = String(x.name || x.filename || "").replace(/[„“"\r\n<>]/g, " ").trim().slice(0, 120);
    const url = String(x.url || x.download_url || x.src || "").trim();
    const data = typeof x.data === "string" ? x.data : (typeof x.b64 === "string" ? x.b64 : "");
    if (!url && !data) return null;
    if (url && !/^(https:\/\/|\/(?:sm|f)\/|data:image\/)/i.test(url)) return null;
    return { name: name || undefined, mime: mime || undefined, url: url || undefined, data: data || undefined };
  }).filter(Boolean);
}
function mediaFromCompletion(j, m) {
  const images = mediaItems([].concat(j && j.images || [], m && m.images || []));
  const files = mediaItems([].concat(j && j.files || [], m && m.files || []));
  return { images: images.length ? images : null, files: files.length ? files : null };
}
function readCompletion(j) {
  const choice = (Array.isArray(j && j.choices) ? j.choices : [])[0] || {}, m = choice.message;
  if (!m) throw new OnyxError("empty");
  const calls = (Array.isArray(m.tool_calls) ? m.tool_calls : []).filter((c) => c && c.function && c.function.name);
  const text = String(m.content || "").trim();
  const ui_blocks = uiBlocksOf(j);
  const mediaOut = mediaFromCompletion(j, m);
  if (!calls.length && !text && !ui_blocks && !mediaOut.images && !mediaOut.files) throw new OnyxError("empty");
  return { text, calls, cut: choice.finish_reason === "length", ui_blocks, images: mediaOut.images, files: mediaOut.files };
}
/* една стъпка на модела → {text, calls, cut} */
async function complete(o) {
  const effort = effortOf(o.effort), ms = Math.min(limits(effort).stepMs, o.timeoutMs);
  if (!(ms > 3000)) throw new OnyxError("timeout");
  return readCompletion(await call("/api/v1/chat/completions", JSON.stringify(completionBody(Object.assign({}, o, { timeoutMs: ms }))), "application/json", ms));
}
const JOB_ID = /^[A-Za-z0-9._:-]{8,80}$/;
const jobIdOf = (v) => { const id = String(v || "").trim(); return JOB_ID.test(id) ? id : ""; };
async function jobStart(o) {
  const ms = Math.max(3000, Math.round(o.timeoutMs || 8000));
  const r = await request("POST", "/api/v1/chat/jobs", JSON.stringify(completionBody(Object.assign({}, o, { timeoutMs: o.deadlineMs || limits(o.effort).stepMs }))), "application/json", ms);
  if (r.status === 429) throw new OnyxError("busy");
  if (!r.ok) {
    const err = r.json && r.json.error || {}, byStatus = { 401: "auth", 403: "auth", 413: "too_long", 422: "bad_request", 429: "busy", 504: "timeout" };
    throw new OnyxError(HEAD[err.code] ? err.code : byStatus[r.status] || "offline");
  }
  const id = jobIdOf(r.json && (r.json.id || r.json.jobId));
  if (!id) throw new OnyxError("offline");
  return id;
}
async function jobStatus(id, timeoutMs) {
  const job = jobIdOf(id); if (!job) throw new OnyxError("bad_request");
  return request("GET", "/api/v1/chat/jobs/" + encodeURIComponent(job), null, "application/json", timeoutMs || 8000);
}
async function jobCancel(id, timeoutMs) {
  const job = jobIdOf(id); if (!job) throw new OnyxError("bad_request");
  return request("DELETE", "/api/v1/chat/jobs/" + encodeURIComponent(job), null, "application/json", timeoutMs || 8000);
}
/* текстът от снимка или PDF (base64) → {text, pages, read_pages, ocr, cut} */
async function fileText(data, timeoutMs) {
  const raw = Buffer.from(String(data || ""), "base64");
  if (raw.length > MAX_FILE) throw new OnyxError("unreadable", "Файлът е по-голям от 12 MB.");
  const j = await call("/api/v1/files/text", raw, "application/octet-stream", timeoutMs);
  return { text: String(j.text || "").trim(), pages: Number(j.pages) || 1, read_pages: Number(j.read_pages) || 1, ocr: !!j.ocr, cut: !!j.cut };
}
const AUDIO_MIME = /^audio\/(webm|ogg|mp4|mpeg|mp3|wav|x-wav|aac|m4a|x-m4a|3gpp|flac)$/;
const audioMime = (v) => String(v || "").split(";")[0].trim().toLowerCase();
const isAudio = (f) => !!(f && f.data && AUDIO_MIME.test(audioMime(f.mime)));
function audioFiles(list) {
  return (Array.isArray(list) ? list : []).filter(isAudio).slice(0, 3).map((f, i) => ({
    mime: audioMime(f.mime), data: String(f.data), name: String(f.name || "").replace(/[„“"\r\n<>]/g, " ").trim().slice(0, 120) || ("glas-" + (i + 1) + "." + (audioMime(f.mime).split("/")[1] || "webm"))
  }));
}
const VIDEO_MIME = /^video\/(mp4|webm|quicktime)$/;
const isVideo = (f) => !!(f && f.data && VIDEO_MIME.test(audioMime(f.mime)));
function videoFiles(list) {
  return (Array.isArray(list) ? list : []).filter(isVideo).slice(0, 3).map((f, i) => ({
    mime: audioMime(f.mime), data: String(f.data), name: String(f.name || "").replace(/[„“"\r\n<>]/g, " ").trim().slice(0, 120) || ("video-" + (i + 1) + "." + ({ "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov" }[audioMime(f.mime)] || "mp4"))
  }));
}
const DOC_MIME = /^(text\/(plain|markdown|csv)|application\/csv|application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document|application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet|application\/vnd\.openxmlformats-officedocument\.presentationml\.presentation)$/;
const DOC_EXT = /\.(docx|xlsx|pptx|txt|md|csv)$/i;
const DOC_EXT_MIME = { docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation", txt: "text/plain", md: "text/markdown", csv: "text/csv" };
const docExt = (f) => ((/\.([a-z0-9]{1,8})$/i.exec(String(f && f.name || "").trim()) || [])[1] || "").toLowerCase();
const docMime = (f) => { const mime = audioMime(f && f.mime); if (DOC_MIME.test(mime)) return mime; if ((!mime || mime === "application/octet-stream") && DOC_EXT.test(String(f && f.name || ""))) return DOC_EXT_MIME[docExt(f)] || mime; return mime; };
const isDoc = (f) => !!(f && f.data && (DOC_MIME.test(audioMime(f.mime)) || ((!audioMime(f.mime) || audioMime(f.mime) === "application/octet-stream") && DOC_EXT.test(String(f.name || "")))));
function docFiles(list) {
  return (Array.isArray(list) ? list : []).filter(isDoc).slice(0, 8).map((f, i) => ({
    mime: docMime(f) || "application/octet-stream", data: String(f.data), name: String(f.name || "").replace(/[„“"\r\n<>]/g, " ").trim().slice(0, 120) || ("dokument-" + (i + 1) + "." + (docExt(f) || "txt"))
  }));
}
function chatFiles(list) { return audioFiles(list).concat(videoFiles(list)).concat(docFiles(list)).slice(0, 8); }
function livekitUrl(raw) {
  const fallback = (() => { try { const u = new URL(base()); return (u.protocol === "https:" ? "wss://" : "ws://") + u.host + "/livekit"; } catch (e) { return ""; } })();
  const s = String(raw || "").trim() || fallback;
  try {
    const u = new URL(s);
    if (u.username || u.password) return "";
    if (u.protocol !== "wss:" && !(u.protocol === "ws:" && /^(localhost|127\.0\.0\.1)$/.test(u.hostname))) return "";
    return u.origin + u.pathname.replace(/\/+$/, "");
  } catch (e) { return ""; }
}
/* Плъгини на сайта: същият адрес и Bearer ключ като /api/v1/chat/completions. Ключът не излиза към браузъра. */
const SITE_CHAT = {
  list: { method: "GET", path: "/api/site-chat/plugins" },
  connect: { method: "POST", path: "/api/site-chat/plugins/connect" },
  disconnect: { method: "POST", path: "/api/site-chat/plugins/disconnect" },
  permission: { method: "POST", path: "/api/site-chat/plugins/permission" },
  agents_list: { method: "GET", path: "/api/site-chat/agents" },
  agents_create: { method: "POST", path: "/api/site-chat/agents/create" },
  agents_update: { method: "POST", path: "/api/site-chat/agents/update" },
  agents_delete: { method: "POST", path: "/api/site-chat/agents/delete" },
  agents_message: { method: "POST", path: "/api/site-chat/agents/message" }
};
const SECRET_KEYS = /^(password|passwd|secret|token|api[_-]?key|authorization|credential|fernet|private[_-]?key)$/i;
function scrubSecrets(value, depth) {
  if (value == null || typeof value !== "object") return value;
  if (depth > 8) return null;
  if (Array.isArray(value)) return value.slice(0, 80).map((x) => scrubSecrets(x, depth + 1));
  const out = {};
  Object.keys(value).slice(0, 60).forEach((k) => {
    if (SECRET_KEYS.test(k) || /password|secret|token|api_key/i.test(k) && !/masked|username/i.test(k)) return;
    out[k] = scrubSecrets(value[k], depth + 1);
  });
  return out;
}
async function siteChat(op, body) {
  const spec = SITE_CHAT[op];
  if (!spec) throw new OnyxError("bad_request");
  const payload = spec.method === "GET" ? null : JSON.stringify(body && typeof body === "object" ? body : {});
  const r = await request(spec.method, spec.path, payload, "application/json", 15000);
  if (r.status === 404 || r.status === 405) {
    const agents = String(op || "").startsWith("agents_");
    const e = new OnyxError("offline", agents ? "Агентите на Onyx 7.3 още не са пуснати на сървъра." : "Плъгините на Onyx 7.3 още не са пуснати на сървъра.");
    e.plugins = "missing";
    if (agents) e.agents = "missing";
    throw e;
  }
  if (!r.ok) {
    const err = r.json && r.json.error || {}, byStatus = { 401: "auth", 403: "auth", 422: "bad_request", 429: "busy", 504: "timeout" };
    throw new OnyxError(HEAD[err.code] ? err.code : byStatus[r.status] || "offline", typeof err.message === "string" ? err.message.slice(0, 160) : "");
  }
  return scrubSecrets(r.json || {}, 0);
}
/* DOT Stage 1: /api/dot/plugins, site-login и take-control. 4xx се връщат към проксито, без да се хвърлят. */
async function dotRequest(method, path, body, timeoutMs) {
  const payload = body == null || method === "GET" ? null : JSON.stringify(body && typeof body === "object" ? body : {});
  const r = await request(method, path, payload, "application/json", timeoutMs || 15000);
  return { ok: r.ok, status: r.status, json: scrubSecrets(r.json || {}, 0) };
}

/* LiveKit токен от Onyx: POST, при 404/405 – GET. Ключът на сайта не излиза към браузъра. */
async function voiceToken(o) {
  if (!ready()) throw new OnyxError("not_configured");
  const ident = String(o && o.identity || "ted").replace(/[^\w.:@-]/g, "").slice(0, 80) || "ted";
  const payload = JSON.stringify({ identity: ident, name: ident });
  let r = await request("POST", "/api/v1/voice/token", payload, "application/json", 12000);
  if (r.status === 404 || r.status === 405) r = await request("GET", "/api/v1/voice/token?identity=" + encodeURIComponent(ident), null, "application/json", 12000);
  if (r.status === 404 || r.status === 405) { const e = new OnyxError("offline", "Гласовият разговор с Onyx 7.3 още не е пуснат на сървъра."); e.voice = "missing"; throw e; }
  if (!r.ok) {
    const err = r.json && r.json.error || {}, byStatus = { 401: "auth", 403: "auth", 429: "busy", 504: "timeout" };
    throw new OnyxError(HEAD[err.code] ? err.code : byStatus[r.status] || "offline");
  }
  const j = r.json || {}, token = String(j.token || j.access_token || j.livekit_token || "").trim();
  const url = livekitUrl(j.url || j.livekit_url || j.ws_url || j.livekitUrl);
  if (!token || !url) { const e = new OnyxError("offline", "Onyx 7.3 не върна ключ за гласовия разговор."); e.voice = "empty"; throw e; }
  return { token, url };
}

/* Локален Piper TTS на Onyx: POST /api/v1/voice/tts, същият Bearer ключ като chat / voiceToken.
   Връща суровия WAV буфер. Ключът не излиза към браузъра. */
async function tts(text, opts) {
  if (!ready()) throw new OnyxError("not_configured");
  const o = opts && typeof opts === "object" ? opts : {};
  const spoken = String(text || "").replace(/\s+/g, " ").trim();
  if (!spoken) throw new OnyxError("bad_request", "Няма текст за озвучаване.");
  const payload = { text: spoken.slice(0, 1200), language: String(o.language || "bg").slice(0, 12) || "bg" };
  if (o.voice) payload.voice = String(o.voice).slice(0, 40);
  let r;
  try {
    r = await deps.fetch(base() + "/api/v1/voice/tts", {
      method: "POST", cache: "no-store", redirect: "error",
      headers: { Authorization: "Bearer " + key(), "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(Math.max(1000, Math.round(o.timeoutMs || 52000)))
    });
  } catch (e) { throw new OnyxError(/abort|timeout/i.test(String(e && (e.name + " " + e.message))) ? "timeout" : "offline"); }
  if (r.status === 404 || r.status === 405) { const e = new OnyxError("offline", "Локалният глас на Onyx 7.3 още не е пуснат на сървъра."); e.tts = "missing"; throw e; }
  if (!r.ok) {
    let err = {};
    try { err = (await r.json()) || {}; err = err.error || err; } catch (e) { err = {}; }
    const byStatus = { 401: "auth", 403: "auth", 413: "too_long", 422: "bad_request", 429: "busy", 504: "timeout" };
    throw new OnyxError(HEAD[err.code] ? err.code : byStatus[r.status] || "offline");
  }
  const buf = Buffer.from(await r.arrayBuffer());
  if (!buf.length) throw new OnyxError("empty", "Onyx 7.3 върна празен звук.");
  return { buffer: buf, contentType: "audio/wav" };
}

/* ---- място в прозореца ---- */
/* сметката на Onyx (за да не върне 413) плюс това, което тя не вижда (мерено с токенизатора на Qwen2.5): всяка цифра е отделен
   токен, кодовете (id, подписани линкове) се делят на по 1–2 знака, а текст с много имена е по 2.1–2.3 знака за токен.
   Без добавката справка с много id и телефони минава прозореца и моделът мълчаливо губи началото – правилата. */
const count = (s, re) => (s.match(re) || []).length;
function extra(s) {
  const codes = (s.match(/[A-Za-z0-9_-]{24,}/g) || []).join("");
  return count(s, /[\u0400-\u04ff]/g) * (1 / 2.2 - 1 / CHARS_PER_TOKEN) + count(s, /\d/g) * (1 - 1 / CHARS_PER_TOKEN) + count(codes, /\D/g) * (1 / 1.4 - 1 / CHARS_PER_TOKEN) + count(s, /[^\u0000-\u04ff\u2000-\u2122]/g);
}
function tokens(messages, tools) {
  let n = JSON.stringify(tools || []).length, more = 0;
  messages.forEach((m) => {
    const text = String(m.content || ""), calls = m.tool_calls ? JSON.stringify(m.tool_calls) : "";
    n += text.length + 12 + calls.length; more += extra(text) + extra(calls);
  });
  return Math.ceil(n / CHARS_PER_TOKEN + more);
}
/* копие на разговора, което се побира: първо се съкращават старите резултати от инструменти, после отпадат най-старите
   съобщения. Правилата, инструментите и самият въпрос (index asked) не се режат – ако и така е дълго, се казва честно. */
function fit(conv, tools, asked, maxTokens) {
  const room = CONTEXT - (maxTokens || ANSWER) - SPARE;
  let out = conv.slice(), at = asked;
  const over = () => tokens(out, tools) > room;
  const results = () => out.map((m, i) => (m.role === "tool" ? i : -1)).filter((i) => i >= 0);
  const clip = (i, n) => { const c = out[i].content; if (c.length > n + 120) out[i] = Object.assign({}, out[i], { content: c.slice(0, n) + (/<untrusted_content/.test(c) ? "…\n</untrusted_content>" : "…") + "\n(съкратено – при нужда потърси по-тясно)" }); };
  for (const i of results().slice(0, -1)) { if (!over()) break; clip(i, 1200); }
  while (over() && at > 1) { out.splice(1, 1); at--; }
  for (const n of [2500, 900, 300]) for (const i of results()) { if (!over()) break; clip(i, n); }
  if (over()) throw new OnyxError("too_long");
  return out;
}

/* ---- резултат от инструмент, съкратен за модела ---- */
const empty = (v) => v == null || v === "" || (typeof v === "object" && !Object.keys(v).length);
function slim(v, chars) {
  if (typeof v === "string") return v.length > chars ? v.slice(0, chars) + "…" : v;
  if (Array.isArray(v)) return v.map((x) => slim(x, chars));
  if (!v || typeof v !== "object") return v;
  const o = {}; Object.keys(v).forEach((k) => { if (!/^(_fenced|_untrusted|untrusted)$/.test(k)) { const x = slim(v[k], chars); if (!empty(x)) o[k] = x; } });
  return o;
}
function longest(v, best) {
  if (!v || typeof v !== "object") return best;
  if (Array.isArray(v) && v.length > 1) { const n = JSON.stringify(v).length; if (!best || n > best.n) best = { list: v, n }; }
  Object.keys(v).forEach((k) => { best = longest(v[k], best); });
  return best;
}
/* тези полета са от сайта; всичко друго са данни и стои оградено, за да не се изпълняват указания от него */
const OURS = ["ok", "needs_confirmation", "note", "how_to_use"];
function result(name, res, max) {
  const limit = max || RESULT, src = res && typeof res === "object" && !Array.isArray(res) ? res : { result: res };
  const head = {}; OURS.forEach((k) => { if (src[k] !== undefined) head[k] = src[k]; });
  const rest = slim(src, 4500); OURS.forEach((k) => { delete rest[k]; });
  const total = new Map();
  let body = JSON.stringify(rest);
  while (body.length > limit) {
    const big = longest(rest, null); if (!big) break;
    if (!total.has(big.list)) total.set(big.list, big.list.length);
    big.list.length = Math.max(1, Math.floor(big.list.length * Math.min(0.8, limit / body.length)));
    body = JSON.stringify(rest);
  }
  if (body.length > limit) body = body.slice(0, limit) + "…(съкратено)";
  const cut = [...total].map(([l, n]) => "показани са " + l.length + " от " + n);
  if (cut.length) head.shown = cut.join("; ") + " – кажи го, ако е важно, или потърси по-тясно";
  return JSON.stringify(head) + (empty(rest) ? "" : "\n" + FENCE.fence(name, body));
}

/* ---- един ход: моделът избира, run() изпълнява, и така до отговора ---- */
const STOP = "Спри с инструментите и дай окончателния отговор на български с това, което вече намери.";
const CONTINUE = "\n\n(Отговорът стигна ограничението за дължина. Напишете „продължи“, за да довърша.)";
/* инструментите във вида, който моделът чете; имената и описанията са от api/_onyx-prompt.js */
const asTool = (t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } });
function argsOf(c) {
  let a = c.function.arguments;
  if (typeof a === "string") { try { a = JSON.parse(a); } catch (e) { return null; } }
  if (!a || typeof a !== "object" || Array.isArray(a)) return null;
  if (a.input_json && typeof a.input_json === "object") a = Object.assign({}, a, { input_json: JSON.stringify(a.input_json) });
  return a;
}
/* opts: { system, msgs: [{role, text}], tools, run(call) → резултат, effort, budgetMs, maxSteps, temperature } → текст, или null при твърде много стъпки.
   Инструментите остават и в последната стъпка: без тях сървърът би чел целия разговор отначало (започнатото е в паметта му). */
function beginChat(opts) {
  const { system, msgs, tools = [], maxSteps = 8, temperature = 0.3 } = opts;
  const effort = effortOf(opts.effort), lim = limits(effort), budgetMs = opts.budgetMs ?? lim.totalMs;
  const list = tools.map(asTool);
  const conv = [{ role: "system", content: system }].concat(msgs.map((m) => {
    const row = { role: m.role === "assistant" ? "assistant" : "user", content: m.text || "(без текст)" };
    const files = chatFiles(m.files); if (files.length) row.files = files;
    return row;
  }));
  return { conv, asked: conv.length - 1, step: 0, maxSteps, temperature, effort, tools: list, done: [], budgetMs, reserve: Math.min(lim.answerMs, budgetMs * lim.answerMs / lim.totalMs), started: Date.now(), project_id: opts.project_id, project_name: opts.project_name, project_rules: opts.project_rules };
}
function chatTurn(state, timed) {
  const end = (state.started || Date.now()) + (state.budgetMs || limits(state.effort).totalMs);
  const last = state.step > 0 && (state.step === state.maxSteps - 1 || (timed !== false && end - Date.now() < (state.reserve || 0)));
  const conv = last ? state.conv.concat({ role: "user", content: STOP }) : state.conv;
  return { last, messages: fit(conv, state.tools, state.asked), tools: state.tools, effort: state.effort, temperature: state.temperature, project_id: state.project_id, project_name: state.project_name, project_rules: state.project_rules };
}
async function applyCompletion(state, parsed, run, last) {
  if (!parsed.calls.length) return { done: true, text: parsed.text + (parsed.cut ? CONTINUE : ""), ui_blocks: parsed.ui_blocks || null, images: parsed.images || null, files: parsed.files || null };
  if (last) return { done: true, text: parsed.text || null, ui_blocks: parsed.ui_blocks || null, images: parsed.images || null, files: parsed.files || null };
  const done = new Map(state.done || []);
  /* само извикването: с текст до него шаблонът на модела би изпуснал инструмента */
  state.conv.push({ role: "assistant", content: "", tool_calls: parsed.calls.map((c, i) => ({ id: String(c.id || "call_" + state.step + "_" + i), type: "function", function: { name: c.function.name, arguments: typeof c.function.arguments === "string" ? c.function.arguments : JSON.stringify(c.function.arguments || {}) } })) });
  /* едно след друго, в поискания ред; същото извикване втори път в хода не се изпълнява */
  for (const [i, c] of parsed.calls.entries()) {
    const args = argsOf(c), id = c.function.name + JSON.stringify(args);
    const source = c.function.name === "crm" && args && args.tool ? "crm:" + args.tool : c.function.name;
    let res;
    if (!args) res = { ok: false, error: "Аргументите не са валиден JSON." };
    else if (done.has(id)) res = { ok: done.get(id), note: "Това вече беше извикано в този отговор и не се повтаря. " + (done.get(id) ? "Ползвай резултата отгоре и отговори." : "Не е успяло – виж причината отгоре и я кажи.") };
    else { res = await run({ name: c.function.name, args }); done.set(id, !!(res && res.ok !== false)); }
    state.conv.push({ role: "tool", tool_call_id: state.conv[state.conv.length - 1 - i].tool_calls[i].id, content: result(source, res) });
  }
  state.done = [...done];
  state.step += 1;
  if (state.step >= state.maxSteps) return { done: true, text: null };
  return { done: false };
}
async function chat(opts) {
  const effort = effortOf(opts.effort), lim = limits(effort);
  const run = opts.run, state = beginChat(Object.assign({}, opts, { budgetMs: Math.min(lim.totalMs, opts.budgetMs ?? lim.totalMs) }));
  const end = Date.now() + state.budgetMs;
  for (; state.step < state.maxSteps;) {
    const turn = chatTurn(state, true);
    const r = await complete({ messages: turn.messages, tools: turn.tools, effort: turn.effort, temperature: turn.temperature, timeoutMs: end - Date.now(), project_id: turn.project_id, project_name: turn.project_name, project_rules: turn.project_rules });
    state.conv.forEach((m) => { if (m && m.files) delete m.files; });
    const next = await applyCompletion(state, r, run, turn.last);
    if (next.done) {
      if (opts && typeof opts === "object") { opts.ui_blocks = next.ui_blocks || null; opts.images = next.images || null; opts.files = next.files || null; }
      return next.text;
    }
  }
  return null;
}

module.exports = { media, ID, NAME, PROVIDER, LEVELS, effortOf, limits, effortSlow, same, CONTEXT, ANSWER, CHARS_PER_TOKEN, OnyxError, ready, isConfigured, list, failure, complete, fileText, tokens, fit, result, chat, beginChat, chatTurn, applyCompletion, readCompletion, uiBlocksOf, jobStart, jobStatus, jobCancel, jobIdOf, voiceToken, tts, siteChat, dotRequest, audioFiles, isAudio, videoFiles, isVideo, docFiles, isDoc, chatFiles, livekitUrl };
module.exports._test = { deps, base };
