// Chat with Ted through the production endpoint POST /api/assistant (non-streaming, up to ~290 s).
// Requests are validated before anything leaves the machine and are NEVER retried automatically:
// a retry could repeat a CRM write. The only exception (one 401 refresh + retry) lives in session.authed.
import { SITE, PAGE } from "./config.js";
import { KNOWN_TOOLS, toolLabel } from "./labels.js";
import { isMutating } from "./tools.js";

export const LIMITS = { messages: 16, textChars: 8000, files: 3, base64Chars: Math.floor(3.8 * 1024 * 1024) };
export const FILES_ONLY_TEXT = "Анализирай прикачените файлове."; // what the website sends for a files-only message
export const VOICE_ONLY_TEXT = "(гласово съобщение)"; // what the website sends with a voice note
const CHAT_TIMEOUT_MS = 295000; // the server works up to ~290 s (function limit 300 s): Onyx and the n8n agents may think longer than 2 min
const DOC_MIME = /^(image\/(jpeg|png|webp)|application\/pdf)$/;
// Voice-note types the server transcribes; anything else it would silently drop.
const AUDIO_MIME = /^audio\/(webm|ogg|mp4|mpeg|mp3|wav|x-wav|aac|m4a|x-m4a|3gpp|flac)$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const ONYX_CODES = new Set(["onyx_offline", "onyx_busy", "onyx_timeout", "onyx_too_long", "onyx_not_configured", "onyx_auth"]);
const PANELS = ["upload", "collect", "mail", "video"];
// Server steps that are not CRM tools but still save data (found listings go into "Събрани").
const INFO_WRITES = /^(събиране|обяви от собственици)/;

function invalid(message) {
  const e = new Error(message);
  e.code = "invalid";
  return e;
}

const optionalId = (value, max, what) => {
  if (value == null || value === "") return undefined;
  if (typeof value !== "string" || value.length > max) throw invalid(`Невалидна стойност за ${what}.`);
  return value;
};

function cleanFiles(files) {
  if (!Array.isArray(files)) throw invalid("Невалиден списък с файлове.");
  const out = [];
  let docs = 0;
  let audio = 0;
  for (const f of files) {
    if (!f || typeof f !== "object") throw invalid("Невалиден файл.");
    const mime = String(f.mime || "").split(";")[0].trim().toLowerCase(); // "audio/webm;codecs=opus" -> "audio/webm"
    const name = typeof f.name === "string" ? f.name.slice(0, 200) : "";
    if (DOC_MIME.test(mime)) docs++;
    else if (AUDIO_MIME.test(mime)) audio++;
    else throw invalid(`Файлът „${name || mime || "без име"}“ не се поддържа. Приемат се JPEG, PNG, WebP и PDF.`);
    if (typeof f.data !== "string" || !f.data || !BASE64.test(f.data)) throw invalid(`Файлът „${name || mime}“ е празен или повреден.`);
    out.push({ name, mime, data: f.data });
  }
  if (docs > LIMITS.files) throw invalid(`Най-много ${LIMITS.files} файла на съобщение.`);
  if (audio > 1) throw invalid("Само едно гласово съобщение наведнъж.");
  if (out.reduce((n, f) => n + f.data.length, 0) > LIMITS.base64Chars) throw invalid("Файловете са твърде големи (общо над 3,8 MB).");
  return out;
}

// Силата на Onyx 7.3. Всичко извън четирите стойности е „pro“ – същото правило като на сървъра (api/_onyx.js).
const EFFORTS = ["basic", "pro", "ultra", "ultracode"];
export const effortOf = (v) => (EFFORTS.includes(v) ? v : "pro");

// Builds the request body or throws {code:"invalid", message}. Pure: no network, no state.
export function buildBody({ messages, model, effort, mode, caseId, session } = {}) {
  if (!Array.isArray(messages) || !messages.length) throw invalid("Празно съобщение.");
  const case_id = optionalId(caseId, 64, "казус");
  // Inside a case the server rebuilds the history itself: only the current message is sent.
  const list = case_id ? messages.slice(-1) : messages;
  if (list.length > LIMITS.messages) throw invalid(`Най-много ${LIMITS.messages} съобщения в една заявка.`);

  const out = list.map((m, i) => {
    const last = i === list.length - 1;
    if (!m || typeof m !== "object" || (m.role !== "user" && m.role !== "assistant")) throw invalid("Невалидно съобщение.");
    if (typeof m.text !== "string") throw invalid("Невалиден текст на съобщение.");
    if (m.text.length > LIMITS.textChars) throw invalid(`Съобщението е твърде дълго (над ${LIMITS.textChars} знака).`);
    const hasFiles = m.files != null && !(Array.isArray(m.files) && !m.files.length);
    if (hasFiles && !last) throw invalid("Файлове се прикачват само към последното съобщение.");
    const files = hasFiles ? cleanFiles(m.files) : [];
    return files.length ? { role: m.role, text: m.text, files } : { role: m.role, text: m.text };
  });

  if (out[0].role !== "user") throw invalid("Разговорът трябва да започва със съобщение от служителя.");
  const current = out[out.length - 1];
  if (current.role !== "user") throw invalid("Последното съобщение трябва да е от служителя.");
  if (!current.text.trim() && !current.files) throw invalid("Празно съобщение.");
  // Files without text: the same default as the website (mobile/ash.js), otherwise the server shows the model
  // "(без текст)" and stores an empty question in Ted's memory.
  // A voice note gets the website's other literal: api/assistant.js replaces exactly it with the transcript.
  if (!current.text.trim()) current.text = current.files.some((f) => AUDIO_MIME.test(f.mime)) ? VOICE_ONLY_TEXT : FILES_ONLY_TEXT;

  const body = { messages: out, page: PAGE };
  const m1 = optionalId(model, 80, "модел");
  const m2 = optionalId(mode, 32, "роля");
  if (m1) body.model = m1;
  if (effort != null && !/^n8n:/.test(m1 || "")) body.effort = effortOf(effort); // агентите от n8n нямат нива
  if (m2) body.mode = m2;
  if (case_id) body.case_id = case_id;
  // „Тед (n8n)“ помни разговора по чата: само идентификаторът на чата в програмата (сървърът го хешира).
  const sid = optionalId(session, 100, "чат");
  if (sid) body.session = sid;
  return body;
}

// 0.1.7 „ChatGPT панел“: the picture prompt of an image tool, when the server sends the action as an object with its
// input ({tool, ok, input:{prompt}}); today's server sends strings only, then the renderer takes the employee's message.
const IMAGE_TOOL = /^images?\.(generate|edit|create)$/;
function promptOf(raw, tool) {
  const p = raw && typeof raw === "object" && raw.input && typeof raw.input === "object" ? raw.input.prompt : null;
  return IMAGE_TOOL.test(tool) && typeof p === "string" && p.trim() ? p.trim().slice(0, 4000) : null;
}

// One server action string -> Action. A trailing " ✗" marks a failed step.
function parseAction(raw, names) {
  if (raw && typeof raw === "object" && typeof raw.tool === "string") {
    const a = parseAction(raw.tool.slice(0, 200) + (raw.ok === false ? " ✗" : ""), names);
    const prompt = a.kind === "tool" ? promptOf(raw, a.tool) : null;
    return prompt ? { ...a, prompt } : a;
  }
  const s = String(raw);
  const failed = /\s✗$/.test(s);
  const name = failed ? s.replace(/\s✗$/, "") : s;
  if (name.includes(".") && names.has(name)) {
    return { raw: s, kind: "tool", tool: name, label: toolLabel(name), ok: !failed, mutating: isMutating(name) };
  }
  // Info steps arrive in Bulgarian already ("интернет: …", "страница: …", "отворено: …") and are shown as they are.
  return { raw: s, kind: "info", label: toolLabel(name), ok: !failed, mutating: INFO_WRITES.test(name) };
}

const text = (v) => (typeof v === "string" && v ? v : null);

// Server reply -> ChatResult (success shape). The renderer never sees raw HTTP.
export function normalize(json, durationMs, manifestNames) {
  const j = json && typeof json === "object" ? json : {};
  const names = manifestNames instanceof Set ? manifestNames : new Set(manifestNames || KNOWN_TOOLS);
  const panel = j.ui && typeof j.ui === "object" ? j.ui.panel : null;
  // The server answers an email.send without a configured mailbox with {sent:false, need_setup:true} as a success and
  // opens the mail panel (ui.panel "mail"): the step did not send anything, so it is ✗. The server also sets that panel
  // for open_panel {panel:"mail"} („отворено: Моята поща“) and for a draft that cannot be sent (email.preview with
  // can_send:false) – 0.1.12: a draft of this reply that CAN be sent proves a mailbox, so the send stays ✓; with the
  // panel opened by open_panel and no such proof the reply cannot tell, and the step stays ✗ (the server's draft is
  // marked sent after a real send, so „Да, изпрати“ cannot send it a second time).
  const rawActs = Array.isArray(j.actions) ? j.actions : [];
  const draftCanSend = !!(j.email && typeof j.email === "object" && j.email.can_send === true);
  const noMailbox = panel === "mail" && !draftCanSend;
  return {
    ok: true,
    text: typeof j.text === "string" ? j.text : "",
    transcript: typeof j.transcript === "string" ? j.transcript : null, // string only for voice messages
    actions: rawActs.map((a) => parseAction(a, names))
      .map((a) => (noMailbox && a.kind === "tool" && a.tool === "email.send" && a.ok ? { ...a, raw: `${a.raw} ✗`, ok: false } : a)),
    mode: text(j.mode),
    model: text(j.model),
    modelName: text(j.model_name),
    fallback: text(j.fallback),
    email: j.email && typeof j.email === "object" && !Array.isArray(j.email) ? j.email : null,
    listings: Array.isArray(j.listings) ? j.listings : null,
    video: j.video && typeof j.video === "object" ? j.video : null,
    uiPanel: PANELS.includes(panel) ? panel : null,
    durationMs: Number(durationMs) || 0,
  };
}

const serverText = (json) => (json && typeof json.error === "string" && json.error.trim() ? json.error.trim().slice(0, 600) : "");

const THROWN = {
  timeout: "Тед не отговори навреме. Ако вече е започнал действие на сървъра, то може да е изпълнено – проверете в CRM.",
  aborted: "Изчакването е спряно. Ако Тед вече е започнал действие на сървъра, то може да бъде довършено – проверете в CRM.",
  network: "Няма връзка със сървъра.",
  auth: "Сесията е изтекла – влезте отново.",
};

function thrownResult(e) {
  const code = Object.hasOwn(THROWN, e.code) ? e.code : "network";
  // sent === false: the request never left this computer, so nothing can have run on the server.
  return { ok: false, error: THROWN[code], code, maybeExecuted: code !== "auth" && e.sent !== false };
}

// The model list of the server changes rarely: one request per 10 minutes and CRM user is enough (0.1.5, „no load on the
// site“); the connection check passes {fresh:true}. A failed manifest is not asked again for 5 minutes.
export const MODELS_TTL_MS = 10 * 60_000;
export const RETRY_AFTER_MS = 5 * 60_000;

export function createAssistant({ session, log, now = Date.now }) {
  const inflight = new Map(); // requestId -> AbortController
  let runtimeAvailable = false;
  let manifest = null;        // Set of live tool names, loaded lazily
  let manifestLoading = null;
  let manifestFailedAt = -Infinity;
  let modelsCache = null;     // {user, at, value}

  // Live tools manifest (public GET). Best effort: until it arrives the built-in names are used.
  function loadManifest() {
    if (manifest || manifestLoading || now() - manifestFailedAt < RETRY_AFTER_MS) return;
    manifestLoading = session.authed({ url: SITE + "/api/tools", timeoutMs: 10000 })
      .then((res) => {
        const tools = res.ok && res.json && Array.isArray(res.json.tools) ? res.json.tools : null;
        const names = tools ? tools.map((t) => t && t.name).filter((n) => typeof n === "string") : [];
        if (names.length) manifest = new Set(names); else manifestFailedAt = now();
      })
      .catch(() => { manifestFailedAt = now(); })
      .finally(() => { manifestLoading = null; });
  }

  async function chat(args) {
    const t0 = Date.now();
    const requestId = args && args.requestId;
    let body;
    try {
      if (typeof requestId !== "string" || !requestId || requestId.length > 100) throw invalid("Липсва идентификатор на заявката.");
      if (inflight.has(requestId)) throw invalid("Тази заявка вече се изпълнява.");
      body = buildBody(args);
    } catch (e) {
      return { ok: false, error: e.code === "invalid" ? e.message : "Невалидна заявка.", code: "invalid", maybeExecuted: false };
    }

    const ctrl = new AbortController();
    inflight.set(requestId, ctrl);
    loadManifest();
    let res;
    try {
      const streamed = await tryRuntimeChat(body, ctrl.signal);
      if (streamed) {
        inflight.delete(requestId);
        return streamed;
      }
      res = await session.authed({ url: SITE + "/api/assistant", method: "POST", json: body, timeoutMs: CHAT_TIMEOUT_MS, signal: ctrl.signal });
    } catch (e) {
      const out = thrownResult(e);
      if (log) log.warn("chat.failed", { requestId, code: out.code, ms: Date.now() - t0 });
      inflight.delete(requestId);
      return out;
    }
    inflight.delete(requestId);

    const ms = Date.now() - t0;
    const j = res.json;
    if (res.ok && j && j.ok === true) {
      const out = normalize(j, ms, manifest || undefined);
      if (log) log.info("chat.ok", { requestId, ms, actions: out.actions.length, model: out.model });
      return out;
    }
    if (log) log.warn("chat.error", { requestId, status: res.status, quota: !!(j && j.quota), ms });
    if (res.status === 401) return { ok: false, error: THROWN.auth, code: "auth", status: 401, maybeExecuted: false };
    // A quota reply can come after the server already ran a step, and failed replies carry no action
    // list - so only a 4xx (rejected before execution) is known to have done nothing.
    const maybeExecuted = !(res.status >= 400 && res.status < 500);
    // Onyx не отговори: сървърът казва защо, какво вече е изпълнил и за какво не е сигурен („Проверете в CRM…“), затова
    // „може да е изпълнено“ е само тогава. Не се опитва сам друг модел – служителят избира агент от n8n.
    const code = j && typeof j.code === "string" ? j.code : "";
    if (ONYX_CODES.has(code)) {
      const actions = (Array.isArray(j.actions) ? j.actions : []).map((a) => parseAction(a, manifest || new Set(KNOWN_TOOLS)));
      const wrote = (a) => a.ok && (a.mutating || (/^[a-z_]+\.[a-z0-9_]+$/.test(a.raw) && isMutating(a.raw)));
      return { ok: false, error: serverText(j) || "Onyx 7.3 в момента не е достъпен – опитайте след малко или изберете агент от групата „Агенти n8n“.", code, status: res.status, maybeExecuted: actions.some(wrote) || /Проверете в CRM/.test(serverText(j)), actions };
    }
    if (j && j.quota) {
      return { ok: false, error: serverText(j) || "Лимитът на AI модела е изчерпан за момента. Опитайте отново след минута.", code: "quota", status: res.status, maybeExecuted };
    }
    // HTTP 200 whose body is not Ted's answer (a corporate proxy or a Wi-Fi sign-in page in between).
    if (res.ok && !(j && typeof j === "object")) {
      return { ok: false, error: "Сървърът върна неочакван отговор (възможно е прокси или страница за вход в мрежата). Не е ясно дали действието е изпълнено – проверете в CRM.", code: "http", status: res.status, maybeExecuted };
    }
    return { ok: false, error: serverText(j) || `Сървърът върна грешка (HTTP ${res.status}).`, code: "http", status: res.status, maybeExecuted };
  }

  const runtimeTasks = new Map(); // requestId -> taskId
  async function tryRuntimeChat(body, signal) {
    if (!runtimeAvailable) return null;
    let start;
    try {
      start = await session.authed({ url: SITE + "/api/assistant", method: "POST", json: Object.assign({ action: "runtime_start" }, body), timeoutMs: 20000, signal });
    } catch { return null; }
    const started = start && start.json;
    if (!(start && start.ok && started && started.taskId && !started.fallback)) return null;
    runtimeTasks.set(body.requestId || started.taskId, started.taskId);
    let stream;
    try {
      stream = await session.authed({ url: SITE + "/api/assistant?action=stream&taskId=" + encodeURIComponent(started.taskId), method: "GET", timeoutMs: 300000, signal });
    } catch { return null; }
    const text = stream && stream.text ? String(stream.text) : "";
    const tokens = [];
    for (const block of text.split("\n\n")) {
      const data = block.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join("");
      if (!data) continue;
      try { const j = JSON.parse(data); if (j.text) tokens.push(j.text); if (j.type === "done" && j.text) return normalize({ ok: true, text: j.text, actions: [] }, 0); } catch { /* keep scanning */ }
    }
    const joined = tokens.join("").replace(/^…/, "").trim();
    return joined ? normalize({ ok: true, text: joined, actions: [] }, 0) : null;
  }

  function cancel(requestId) {
    const ctrl = inflight.get(requestId);
    if (ctrl) ctrl.abort();
    const taskId = runtimeTasks.get(requestId);
    if (taskId) {
      session.authed({ url: SITE + "/api/assistant", method: "POST", json: { action: "runtime_control", taskId, op: "stop" }, timeoutMs: 10000 }).catch(() => null);
      runtimeTasks.delete(requestId);
    }
    return { ok: true };
  }

  async function steer(requestId, instruction) {
    const taskId = runtimeTasks.get(requestId);
    if (!taskId) return { ok: false, error: "Няма активна задача." };
    try {
      const res = await session.authed({ url: SITE + "/api/assistant", method: "POST", json: { action: "runtime_control", taskId, op: "steer", instruction }, timeoutMs: 15000 });
      return res.json && typeof res.json === "object" ? res.json : { ok: !!res.ok };
    } catch (e) {
      return thrownResult(e);
    }
  }

  async function listApprovals() {
    try {
      const res = await session.authed({ url: SITE + "/api/assistant", method: "POST", json: { action: "approvals_list", state: "pending" }, timeoutMs: 15000 });
      const j = res.json;
      return { ok: true, approvals: (j && j.approvals) || [], timeoutMs: (j && j.timeoutMs) || 20 * 60 * 1000 };
    } catch (e) {
      return thrownResult(e);
    }
  }

  async function decideApproval(args) {
    try {
      const res = await session.authed({ url: SITE + "/api/assistant", method: "POST", json: { action: "approvals_decide", approvalId: args && args.approvalId, decision: args && args.decision }, timeoutMs: 15000 });
      return res.json && typeof res.json === "object" ? res.json : { ok: !!res.ok };
    } catch (e) {
      return thrownResult(e);
    }
  }

  const userOf = () => { try { const st = session.state(); return st && st.status === "signedIn" && st.user ? String(st.user.id) : null; } catch { return null; } };
  async function models({ fresh = false } = {}) {
    const user = userOf();
    if (!fresh && modelsCache && modelsCache.user === user && now() - modelsCache.at < MODELS_TTL_MS) return structuredClone(modelsCache.value);
    const out = await loadModels();
    if (out.ok) modelsCache = { user, at: now(), value: structuredClone(out) };
    return out;
  }

  async function loadModels() {
    let res;
    try {
      res = await session.authed({ url: SITE + "/api/assistant", method: "POST", json: { action: "models" }, timeoutMs: 20000 });
    } catch (e) {
      const out = thrownResult(e);
      return { ok: false, error: out.code === "timeout" ? "Сървърът не отговори навреме." : out.error, code: out.code };
    }
    const j = res.json;
    if (!(res.ok && j && j.ok === true && Array.isArray(j.models))) {
      if (res.status === 401) return { ok: false, error: THROWN.auth, code: "auth" };
      return { ok: false, error: serverText(j) || `Сървърът върна грешка (HTTP ${res.status}).`, code: "http" };
    }
    const str = (v) => (v == null ? "" : String(v));
    const one = (m) => ({ id: str(m.id), name: str(m.name), note: str(m.note), provider: str(m.provider), vision: !!m.vision, pdf: !!m.pdf, ...(m.group ? { group: str(m.group) } : {}) });
    // „Тед (n8n)“ (n8n_models) идва в отделно поле на сървъра; тук влиза в общия списък, за да се избира като всеки модел.
    const n8n = Array.isArray(j.n8n_models) ? j.n8n_models.filter((m) => m && m.id && /^n8n:/.test(String(m.id))) : [];
    const key = (v) => (v === "connected" || v === "error" ? v : "off");
    runtimeAvailable = !!(j.runtime && j.runtime.available);
    return {
      ok: true,
      models: j.models.filter((m) => m && m.id).map(one).concat(n8n.map(one)),
      // Onyx не е настроен на сървъра: менюто го казва под името му
      ...(j.onyx && j.onyx.configured === false ? { onyx: { configured: false, message: str(j.onyx.message).slice(0, 300) || "Onyx 7.3 още не е настроен на сървъра – изберете агент от групата „Агенти n8n“." } } : {}),
      modes: (Array.isArray(j.modes) ? j.modes : []).filter((m) => m && m.id).map((m) => ({ id: str(m.id), name: str(m.name) })),
      // зелената точка до „Real GPT“ / „Real Claude“: ключът е свързан и проверен на сървъра
      keys: { openai: key(j.keys && j.keys.openai), anthropic: key(j.keys && j.keys.anthropic) },
    };
  }

  return { models, chat, cancel, steer, listApprovals, decideApproval };
}
