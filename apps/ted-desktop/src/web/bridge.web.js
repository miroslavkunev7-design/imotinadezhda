// Уеб версия на Тед (imotinadezhda.bg/mobile/ted/) – същият интерфейс window.ted, но в браузъра.
// Отваря се от сайта („Пълна версия“) и се инсталира от Google Chrome като програма (Mac и Windows).
// Истински: вход (CRM), чат с Тед (/api/assistant), CRM, казуси, памет, имейл, глас, файлове, библиотека, проекти,
// планирани задачи (докато прозорецът е отворен). ChatGPT: отваря chatgpt.com в нов прозорец (вашия акаунт).
// Само в програмата за компютър: Real GPT агентът, видеото, браузърът на агента, балончето, обновяванията.
import { createHttp } from "../../electron/backend/http.js";
import { createSession } from "../../electron/backend/session.js";
import { createAssistant } from "../../electron/backend/assistant.js";
import { createTools } from "../../electron/backend/tools.js";
import { createVoice } from "../../electron/backend/voice.js";
import { createCloud } from "../../electron/backend/cloud.js";
import { createConnectors } from "../../electron/backend/connectors.js";
import { createEmail } from "../../electron/backend/email.js";

const VERSION = typeof __TED_VERSION__ !== "undefined" ? __TED_VERSION__ : "web";
const DESKTOP_ONLY = "Това е само в програмата „Тед“ за компютър.";
const MB = 1024 * 1024;

/* ---------- малко хранилище: localStorage за настройки и сесия, IndexedDB за чатове и файлове ---------- */
const LS = {
  get(k, d) { try { const v = localStorage.getItem("ted-web:" + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("ted-web:" + k, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem("ted-web:" + k); } catch { /* ignore */ } },
};
let dbp = null;
function db() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open("ted-web", 1);
    r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains("kv")) d.createObjectStore("kv"); if (!d.objectStoreNames.contains("files")) d.createObjectStore("files"); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function idb(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => { const tx = d.transaction(store, mode); const s = tx.objectStore(store); const q = fn(s); tx.oncomplete = () => res(q && "result" in q ? q.result : undefined); tx.onerror = () => rej(tx.error); });
}
const kvGet = (k) => idb("kv", "readonly", (s) => s.get(k));
const kvSet = (k, v) => idb("kv", "readwrite", (s) => s.put(v, k));
const storeError = () => ({ ok: false, error: "Браузърът не успя да отвори или запише локалните данни." });
const secureStore = {
  available: () => true, read: (k) => LS.get("secure:" + k, null),
  write(k, v) { if (!LS.set("secure:" + k, v)) throw new Error("Session storage is unavailable"); },
  remove: (k) => LS.del("secure:" + k),
};
const log = { info() {}, warn() {}, error() {} };

/* ---------- събития ---------- */
function hub() { const s = new Set(); return { on(cb) { if (typeof cb !== "function") return () => {}; s.add(cb); return () => s.delete(cb); }, emit(p) { s.forEach((cb) => { try { cb(p); } catch { /* ignore */ } }); } }; }
const authHub = hub(), libHub = hub(), dueHub = hub(), noop = () => () => {};

/* ---------- обновяване на уеб версията (0.1.13) ----------
   Сборката пише version.json (версия + файловете ѝ с размерите). „Обнови“ изтегля истински новите файлове
   (процентите са изтеглените байтове), после „Рестартирай“ презарежда страницата с новата версия.
   Проверка: 20 s след отваряне, на всеки 6 часа и при връщане към прозореца (най-много веднъж на 30 минути). */
const updHub = hub();
const verNum = (v) => String(v || "").replace(/-web$/, "").split(".").map((x) => parseInt(x, 10) || 0);
const newer = (a, b) => { const x = verNum(a), y = verNum(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
let upd = { supported: true, status: "idle", auto: false, version: VERSION, web: true };
let updFiles = [];
let updChecking = null;
const updSet = (patch) => { upd = { ...upd, ...patch }; Object.keys(upd).forEach((k) => upd[k] === undefined && delete upd[k]); updHub.emit({ ...upd }); return { ...upd }; };
async function updCheck() {
  if (upd.status === "downloading" || upd.status === "ready") return { ...upd };
  if (!updChecking) updChecking = (async () => {
    updSet({ status: "checking", error: undefined });
    try {
      const r = await fetch("version.json?t=" + Date.now(), { cache: "no-store", credentials: "omit" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const j = await r.json();
      const files = Array.isArray(j && j.files) ? j.files.filter((f) => f && typeof f.path === "string" && /^[\w./-]+$/.test(f.path) && !f.path.includes("..")) : [];
      if (j && j.version && newer(j.version, VERSION)) { updFiles = files; updSet({ status: "available", available: { version: String(j.version).replace(/-web$/, "") }, lastCheck: new Date().toISOString() }); }
      else updSet({ status: "none", available: undefined, lastCheck: new Date().toISOString() });
    } catch { updSet({ status: "error", error: "Няма връзка със сайта – проверката ще се повтори по-късно.", lastCheck: new Date().toISOString() }); }
    finally { updChecking = null; }
  })();
  await updChecking;
  return { ...upd };
}
async function updDownload() {
  if (upd.status === "downloading" || upd.status === "ready") return { ok: true };
  if (upd.status !== "available") return { ok: false, error: "Няма налично обновление за изтегляне." };
  const total = updFiles.reduce((a, f) => a + (Number(f.size) || 0), 0) || 1;
  let done = 0;
  updSet({ status: "downloading", progress: { percent: 0, transferred: 0, total } });
  (async () => {
    try {
      for (const f of updFiles) {
        const r = await fetch(f.path, { cache: "reload", credentials: "omit" });
        if (!r.ok) throw new Error("HTTP " + r.status);
        if (r.body && r.body.getReader) { const rd = r.body.getReader(); for (;;) { const { done: end, value } = await rd.read(); if (end) break; done += value.byteLength; updSet({ progress: { percent: Math.min(99, Math.round((done / total) * 100)), transferred: done, total } }); } }
        else { const b = await r.arrayBuffer(); done += b.byteLength; updSet({ progress: { percent: Math.min(99, Math.round((done / total) * 100)), transferred: done, total } }); }
      }
      updSet({ status: "ready", progress: { percent: 100, transferred: Math.max(done, total), total } });
    } catch { updSet({ status: "error", error: "Изтеглянето прекъсна – натиснете „Опитай пак“.", progress: undefined }); upd.status = "error"; }
  })();
  return { ok: true };
}
const webUpdates = {
  state: async () => ({ ...upd }),
  check: async () => { if (upd.status === "error") upd.status = "idle"; return updCheck(); },
  setAuto: async () => ({ ...upd }),
  download: async () => { if (upd.status === "error" && updFiles.length) upd.status = "available"; return updDownload(); },
  install: async () => { if (upd.status !== "ready") return { ok: false, error: "Новата версия още не е изтеглена." }; setTimeout(() => location.reload(), 150); return { ok: true }; },
  onChange: (cb) => updHub.on(cb),
};
if (typeof window !== "undefined" && typeof document !== "undefined") {
  setTimeout(() => { updCheck(); }, 20000);
  setInterval(() => { updCheck(); }, 6 * 3600 * 1000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && (!upd.lastCheck || Date.now() - Date.parse(upd.lastCheck) > 30 * 60 * 1000)) updCheck(); });
}

/* ---------- помощни ---------- */
const b64ToBytes = (b64) => { const s = atob(String(b64 || "")); const a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; };
const bytesToB64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const rid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
function kindOf(name, mime) {
  const n = String(name || "").toLowerCase(), m = String(mime || "");
  if (/^image\//.test(m)) return "image"; if (/^video\//.test(m)) return "video";
  if (m === "application/pdf" || n.endsWith(".pdf")) return "pdf";
  if (n.endsWith(".docx")) return "docx"; if (n.endsWith(".xlsx")) return "xlsx"; if (n.endsWith(".csv")) return "csv";
  if (/^text\//.test(m) || /\.(txt|md|json|html?)$/.test(n)) return "text";
  return "other";
}
function download(name, blob) {
  const u = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = u; a.download = name || "file"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000);
}
const ask = (message, detail, opts = {}) => Promise.resolve(window.confirm(String(message) + (detail ? "\n\n" + detail : "") + (opts.okLabel ? "\n\n(OK = " + opts.okLabel + ")" : "")));
async function makeThumb(blob) {
  try {
    const bmp = await createImageBitmap(blob); const k = Math.min(1, 240 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height); const url = c.toDataURL("image/jpeg", 0.72); return url.length < 24 * 1024 * 1.4 ? url : undefined;
  } catch { return undefined; }
}

export function createWebBridge() {
  const http = createHttp({ fetchImpl: (u, i) => fetch(u, i), log });
  const session = createSession({ http, secureStore, log, onChange: (st) => authHub.emit(st) });
  session.init();
  const assistant = createAssistant({ session, log });
  const tools = createTools({ session, log, http });
  const voice = createVoice({ session });
  /* облачният браузър: криптираната сесия (бисквитките на сайтовете) се пази в този браузър, за влезлия служител */
  const cloud = createCloud({ session, store: { get: (u) => LS.get("cloud:" + u, null), set: (u, v) => (v ? LS.set("cloud:" + u, v) : LS.del("cloud:" + u)) } });
  /* конекторите (§24.2): Моята поща, Meta, n8n, Telegram, MCP, сайтове с вход – истински заявки към сайта */
  const connectors = createConnectors({ session, cloud });
  const email = createEmail({ tools, confirm: ask });
  const written = (r) => (r.ok ? { ok: true, result: r.result } : { ok: false, error: r.error, ...(r.maybeExecuted ? { maybeExecuted: true } : {}) });
  const uid = () => { const s = session.state(); return s.status === "signedIn" ? s.user.id : "anon"; };

  /* ---- файлове и библиотека (IndexedDB, за влезлия служител) ---- */
  const libKey = () => "lib:" + uid();
  async function libRefs() { return (await kvGet(libKey())) || []; }
  const tempFiles = new Map();
  async function changeLibrary(change, key = libKey()) {
    try {
      const database = await db();
      const items = await new Promise((resolve, reject) => {
        const tx = database.transaction(["kv", "files"], "readwrite");
        const refs = tx.objectStore("kv");
        const request = refs.get(key);
        let result;
        request.onsuccess = () => {
          result = change(request.result || [], tx.objectStore("files"));
          refs.put(result, key);
        };
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => reject(tx.error);
      });
      libHub.emit();
      return { ok: true, items };
    } catch { return storeError(); }
  }
  async function addFile({ name, mime, data, chatId, temporary, caseId, caseTitle, origin = "user" }) {
    const bytes = data instanceof Uint8Array ? data : b64ToBytes(data);
    if (!bytes.length || bytes.length > 20 * MB) return { ok: false, error: "Файлът е празен, повреден или по-голям от 20 MB.", code: "invalid" };
    const owner = uid();
    const id = rid("f_"), blob = new Blob([bytes], { type: mime || "application/octet-stream" }), kind = kindOf(name, mime);
    const ref = { id, name: String(name).slice(0, 180), mime: mime || "application/octet-stream", size: bytes.length, kind, origin, createdAt: Date.now(),
      ...(chatId ? { chatId } : {}), ...(caseId && !temporary ? { caseId, caseTitle } : {}) };
    if (kind === "image") { const t = await makeThumb(blob); if (t) ref.thumb = t; }
    if (temporary) tempFiles.set(id, { ref, blob, owner });
    else {
      const result = await changeLibrary((refs, files) => {
        files.put(blob, id);
        for (const old of refs.slice(1999)) files.delete(old.id);
        return [ref, ...refs.slice(0, 1999)];
      }, "lib:" + owner);
      if (!result.ok) return result;
    }
    return { ok: true, file: ref };
  }
  const tempFileOf = (id) => {
    const entry = tempFiles.get(id);
    return entry?.owner === uid() ? entry : null;
  };
  async function refOf(id) { return tempFileOf(id)?.ref || (await libRefs()).find((r) => r.id === id) || null; }
  async function blobOf(id) { return tempFileOf(id)?.blob || idb("files", "readonly", (s) => s.get(id)).catch(() => null); }

  /* ---- планирани задачи: проверка всяка минута, докато прозорецът е отворен ---- */
  const schedKey = () => "sched:" + uid();
  const schedList = () => LS.get(schedKey(), []);
  // 0.1.13.4: „at“ is an ISO string (Number() of it was NaN – nothing ever fired); a repeating task moves on to its next
  // run (Всеки ден / В делнични дни / Всяка седмица / Всеки месец) instead of firing once.
  const whenOf = (t) => { const v = t.nextAt || t.at; const n = typeof v === "number" ? v : Date.parse(v || ""); return Number.isFinite(n) ? n : 0; };
  const nextAfter = (from, repeat, now) => {
    const d = new Date(from);
    const step = () => {
      if (repeat === "daily") d.setDate(d.getDate() + 1);
      else if (repeat === "weekdays") { do d.setDate(d.getDate() + 1); while (d.getDay() === 0 || d.getDay() === 6); }
      else if (repeat === "weekly") d.setDate(d.getDate() + 7);
      else if (repeat === "monthly") d.setMonth(d.getMonth() + 1);
      else return false;
      return true;
    };
    for (let i = 0; i < 4000; i++) { if (!step()) return 0; if (d.getTime() > now) return d.getTime(); }
    return 0;
  };
  const schedTick = () => {
    const now = Date.now(); const items = schedList(); let changed = false;
    items.forEach((t) => {
      const due = whenOf(t);
      if (t.enabled === false || !due || due > now || t.firedAt) return;
      changed = true;
      dueHub.emit({ task: { ...t }, missed: now - due > 5 * 60000 });
      const nx = t.repeat && t.repeat !== "none" ? nextAfter(due, t.repeat, now) : 0;
      if (nx) { t.nextAt = nx; t.nextRun = new Date(nx).toISOString(); delete t.firedAt; } else t.firedAt = now;
    });
    if (changed) LS.set(schedKey(), items);
  };
  setInterval(schedTick, 60000);
  setTimeout(schedTick, 4000);

  function openWin(url) {
    if (url.startsWith("mailto:")) {
      window.location.assign(url);
      return { ok: true };
    }
    const w = window.open("about:blank", "_blank");
    if (!w) return { ok: false, error: "Браузърът спря новия прозорец – разрешете изскачащите прозорци." };
    w.opener = null;
    w.location.replace(url);
    return { ok: true };
  }
  const chatgptUrl = (prompt) => { const q = String(prompt || "").trim(); return q && q.length < 7000 ? "https://chatgpt.com/?q=" + encodeURIComponent(q) : "https://chatgpt.com/"; };

  return {
    web: true,
    app: {
      info: async () => ({ version: VERSION, platform: /Mac/i.test(navigator.platform || "") ? "darwin" : /Win/i.test(navigator.platform || "") ? "win32" : "web", packaged: true, web: true }),
      setCompact: async () => ({ ok: true }),
      getLaunchAtLogin: async () => ({ enabled: false }),
      setLaunchAtLogin: async () => ({ ok: false, enabled: false, error: DESKTOP_ONLY }),
      openLogs: async () => ({ ok: false, error: DESKTOP_ONLY }),
      openExternal: async (url) => (/^(https:|mailto:)/i.test(String(url)) ? openWin(String(url)) : { ok: false, error: "Невалиден адрес." }),
      copy: async (text) => { try { await navigator.clipboard.writeText(String(text)); return { ok: true }; } catch { return { ok: false }; } },
      saveFile: async ({ suggestedName, text, base64 } = {}) => {
        const blob = base64 != null ? new Blob([b64ToBytes(base64)]) : new Blob([String(text || "")], { type: "text/plain;charset=utf-8" });
        download(suggestedName || "Тед.txt", blob); return { ok: true, path: "Изтегляния/" + (suggestedName || "Тед.txt") };
      },
      storage: async () => {
        const owner = uid();
        try {
          const [chats, refs] = await Promise.all([kvGet("chats:" + owner), libRefs()]);
          return {
            ok: true, chatsBytes: chats?.length ? new Blob([JSON.stringify(chats)]).size : 0,
            libraryBytes: refs.reduce((sum, ref) => sum + ref.size, 0), libraryCount: refs.length,
            tempBytes: [...tempFiles.values()].reduce((sum, file) => sum + (file.owner === owner ? file.blob.size : 0), 0),
          };
        } catch { return storeError(); }
      },
      clearTemp: async () => { tempFiles.clear(); return { ok: true }; },
      reportProblem: async () => openWin("mailto:kuneto77@abv.bg?subject=" + encodeURIComponent("Тед (уеб) – проблем")),
    },
    auth: {
      state: async () => session.state(),
      login: (args) => session.login(args),
      logout: () => { tempFiles.clear(); return session.logout(); },
      onChange: (cb) => authHub.on(cb),
    },
    api: {
      models: (opts) => {
        if (opts && opts.approvals === "list" && assistant.listApprovals) return assistant.listApprovals();
        if (opts && opts.decide && assistant.decideApproval) return assistant.decideApproval(opts.decide);
        if (opts && opts.steer && assistant.steer) return assistant.steer(opts.requestId, opts.instruction);
        return assistant.models({ fresh: !!(opts && opts.fresh) });
      },
      chat: (args) => assistant.chat(args),
      cancel: (id) => assistant.cancel(id),
    },
    crm: { read: (tool, input) => tools.read(tool, input || {}) },
    cases: {
      create: async (args = {}) => {
        const title = String(args.title || "").trim(); if (!title || title.length > 160) return { ok: false, error: "Въведете заглавие на казуса (до 160 знака)." };
        const input = { title }; if (args.clientName && String(args.clientName).trim()) input.client_name = String(args.clientName).trim();
        const r = await tools.call("cases.create", input); if (!r.ok) return written(r);
        const res = r.result && typeof r.result === "object" ? r.result : {}; return { ok: true, result: { id: res.id, title: res.title } };
      },
    },
    memory: {
      remember: async (args = {}) => { const text = String(args.text || "").trim(); if (!text) return { ok: false, error: "Въведете текст за запомняне (до 1500 знака)." }; const input = { text: text.slice(0, 1500) }; if (args.caseId) input.case_id = args.caseId; return written(await tools.call("memory.remember", input)); },
      forget: async (args = {}) => {
        const preview = String(args.preview || "").replace(/\s+/g, " ").trim().slice(0, 300);
        if (!(await ask("Да забрави ли Тед това?", (preview ? "„" + preview + "“\n\n" : "") + "Фактът ще бъде изтрит от паметта на Тед на сървъра."))) return { ok: false, canceled: true };
        const r = await tools.call("memory.forget", { id: args.id }); return r.ok ? { ok: true } : written(r);
      },
    },
    email: { confirmSend: (args) => email.confirmSend(args || {}) },
    voice: { tts: (args) => voice.tts(args || {}), transcribe: (args) => voice.transcribe(args || {}) },
    cloud: { call: (args) => cloud.call(args || {}) },
    connectors: { call: (args) => connectors.call(args || {}) },
    store: {
      getSettings: async () => LS.get("settings", {}),
      setSettings: async (patch) => {
        const s = { ...LS.get("settings", {}), ...patch };
        return LS.set("settings", s) ? s : storeError();
      },
      loadChats: async () => {
        try { return { chats: (await kvGet("chats:" + uid())) || [] }; }
        catch { return storeError(); }
      },
      saveChats: async (list) => {
        try { await kvSet("chats:" + uid(), Array.isArray(list) ? list : []); return { ok: true }; }
        catch { return storeError(); }
      },
      clearLocal: async () => {
        if (!(await ask("Да изтрия ли чатовете в този браузър?", "Изтриват се локално запазените чатове."))) return { ok: false, canceled: true };
        try { await kvSet("chats:" + uid(), []); return { ok: true }; }
        catch { return storeError(); }
      },
    },
    realgpt: {
      status: async () => ({ connected: false }),
      signIn: async () => ({ ok: false, error: "В уеб версията ChatGPT се отваря в нов прозорец с вашия акаунт (бутон „Отвори в ChatGPT“). Връзката Real GPT вътре в Тед е в програмата за компютър.", code: "unsupported" }),
      cancelSignIn: async () => ({ ok: true }),
      signOut: async () => ({ ok: true, revoked: true }),
      models: async () => ({ ok: false, error: DESKTOP_ONLY, code: "unsupported" }),
      send: async () => ({ ok: false, error: DESKTOP_ONLY, code: "unsupported" }),
      cancel: async () => ({ ok: true }),
      onDelta: noop,
      consent: async () => ({ ok: true, consent: null }),
      setConsent: async (c) => ({ ok: true, consent: c }),
      approve: async () => ({ ok: false, error: DESKTOP_ONLY }),
      onEvent: noop,
      openInChatGpt: async (args = {}) => { if (args.prompt) { try { await navigator.clipboard.writeText(String(args.prompt)); } catch { /* ignore */ } } return openWin(args.bare ? "https://chatgpt.com/" : chatgptUrl(args.prompt)); },
    },
    files: {
      add: (args = {}) => addFile(args),
      read: async ({ id, max } = {}) => {
        const ref = await refOf(id), blob = await blobOf(id); if (!ref || !blob) return { ok: false, error: "Файлът не е намерен.", code: "missing" };
        if (max && blob.size > max) return { ok: false, error: "Файлът е твърде голям за преглед.", code: "too_big" };
        return { ok: true, name: ref.name, mime: ref.mime, size: blob.size, data: await blob.arrayBuffer() };
      },
      extract: async ({ id } = {}) => {
        const ref = await refOf(id), blob = await blobOf(id); if (!ref || !blob) return { ok: false, error: "Файлът не е намерен.", code: "missing" };
        if (ref.kind !== "text" && ref.kind !== "csv") return { ok: false, error: "В уеб версията се четат само текстови файлове – другите отиват към Тед като файлове.", code: "unsupported" };
        const text = await blob.text(); return { ok: true, doc: { name: ref.name, kind: ref.kind, text: text.slice(0, 60000), truncated: text.length > 60000 } };
      },
      open: async (id) => {
        const ref = await refOf(id), b = ref && await blobOf(id);
        if (!b) return { ok: false, error: "Файлът не е намерен." };
        const plain = ["text", "csv"].includes(ref.kind);
        if (!plain && !/^(application\/pdf|image\/(jpeg|png|webp|gif)|video\/mp4|audio\/mpeg)$/i.test(b.type)) {
          download(ref.name, b);
          return { ok: true };
        }
        const u = URL.createObjectURL(plain ? b.slice(0, b.size, "text/plain;charset=utf-8") : b);
        const result = openWin(u);
        setTimeout(() => URL.revokeObjectURL(u), 60000);
        return result;
      },
      save: async (id) => { const ref = await refOf(id), b = await blobOf(id); if (!ref || !b) return { ok: false, error: "Файлът не е намерен." }; download(ref.name, b); return { ok: true, path: "Изтегляния/" + ref.name }; },
      forget: async (id) => { if (tempFileOf(id)) tempFiles.delete(id); return { ok: true }; },
    },
    browse: {
      test: async () => ({ ok: false, error: DESKTOP_ONLY, code: "off" }),
      image: async ({ url } = {}) => {
        try { const r = await fetch(String(url), { referrerPolicy: "no-referrer" }); if (!r.ok) return { ok: false, error: "Снимката не се зареди.", code: "http" }; const b = await r.blob(); return { ok: true, mime: b.type, size: b.size, data: await b.arrayBuffer() }; }
        catch { return { ok: false, error: "Снимката не се зареди.", code: "network" }; }
      },
    },
    video: {
      prepare: async () => ({ ok: false, error: DESKTOP_ONLY, code: "unsupported" }),
      start: async () => ({ ok: false, error: DESKTOP_ONLY, code: "unsupported" }),
      cancel: async () => ({ ok: true }),
      finish: async () => ({ ok: false, error: DESKTOP_ONLY }),
      onEvent: noop,
    },
    library: {
      list: async ({ kind, q, limit, caseId } = {}) => {
        let items;
        try { items = await libRefs(); } catch { return storeError(); }
        if (kind) items = items.filter((r) => r.kind === kind);
        if (caseId) items = items.filter((r) => r.caseId === caseId);
        if (q) { const k = String(q).toLowerCase(); items = items.filter((r) => r.name.toLowerCase().includes(k)); }
        const totalBytes = items.reduce((a, r) => a + (r.size || 0), 0);
        return { ok: true, items: items.slice(0, Math.min(500, limit || 500)), totalBytes, count: items.length };
      },
      remove: async (id) => {
        if (!(await ask("Да изтрия ли файла от библиотеката?"))) return { ok: false, canceled: true };
        return changeLibrary((refs, files) => {
          if (refs.some((ref) => ref.id === id)) files.delete(id);
          return refs.filter((ref) => ref.id !== id);
        });
      },
      clear: async () => {
        if (!(await ask("Да изтрия ли всички файлове от библиотеката в този браузър?"))) return { ok: false, canceled: true };
        return changeLibrary((refs, files) => { refs.forEach((ref) => files.delete(ref.id)); return []; });
      },
      onChange: (cb) => libHub.on(cb),
    },
    projects: {
      assign: async ({ caseId, caseTitle, fileIds } = {}) => {
        const ids = new Set(fileIds || []);
        const r = await changeLibrary((refs) => refs.map((ref) => {
          if (!ids.has(ref.id)) return ref;
          if (caseId) return { ...ref, caseId, caseTitle };
          const { caseId: _id, caseTitle: _title, ...unassigned } = ref;
          return unassigned;
        }));
        return r.ok ? { ok: true, files: r.items.filter((ref) => ids.has(ref.id)) } : r;
      },
      saveAnswer: async ({ caseId, caseTitle, chatId, title, text } = {}) => { const bytes = new TextEncoder().encode(String(text || "")); return addFile({ name: (String(title || "Отговор").slice(0, 120)) + ".md", mime: "text/markdown", data: bytes, chatId, caseId, caseTitle, origin: "ted" }); },
      exportZip: async () => ({ ok: false, error: "ZIP на папката е в програмата за компютър. Тук изтеглете файловете един по един.", code: "unsupported" }),
      saveToCrm: async () => ({ ok: false, error: "Записът на папката в CRM е в програмата за компютър.", code: "unsupported" }),
    },
    scheduled: {
      list: async () => ({ ok: true, items: schedList() }),
      save: async (task) => { if (!task || typeof task !== "object") return { ok: false, error: "Невалидна задача.", code: "invalid" }; const items = schedList(); const item = { ...task, id: task.id || rid("t_") }; delete item.firedAt; delete item.nextAt; delete item.nextRun; { const at = Date.parse(item.at || ""); const nowT = Date.now(); if (Number.isFinite(at) && at <= nowT && item.repeat && item.repeat !== "none") { const nx = nextAfter(at, item.repeat, nowT); if (nx) { item.nextAt = nx; item.nextRun = new Date(nx).toISOString(); } } } const i = items.findIndex((x) => x.id === item.id); if (i >= 0) items[i] = item; else items.push(item); LS.set(schedKey(), items); return { ok: true, item }; },
      remove: async (id) => { LS.set(schedKey(), schedList().filter((x) => x.id !== id)); return { ok: true }; },
      onDue: (cb) => dueHub.on(cb),
    },
    updates: webUpdates,
    window: {
      bubble: async () => ({ ok: false, error: DESKTOP_ONLY }),
      miniChat: async () => ({ ok: false, error: DESKTOP_ONLY }),
      restore: async () => ({ ok: true, mode: "normal" }),
      state: async () => ({ mode: "normal" }),
      onMode: noop,
    },
    chatgpt: {
      open: async (args = {}) => openWin(chatgptUrl(args.prompt || "")),
      setBounds: async () => ({ ok: true }),
      reload: async () => ({ ok: true }),
      openInBrowser: async (args = {}) => openWin(chatgptUrl(args.prompt || "")),
      close: async () => ({ ok: true }),
      clipboardImage: async () => ({ ok: false, error: DESKTOP_ONLY }),
      onState: noop,
    },
    /* „Чатове“: в браузъра Messenger / Instagram / WhatsApp не могат да се покажат вътре – отварят се в малък прозорец до Тед */
    social: {
      open: async (args = {}) => {
        const u = { messenger: "https://business.facebook.com/latest/inbox/all/", instagram: "https://www.instagram.com/direct/inbox/", whatsapp: "https://web.whatsapp.com/" }[args.site];
        if (!u) return { ok: false, error: "Непознат чат." };
        let w = null;
        try { const sw = screen.availWidth || innerWidth, sh = screen.availHeight || innerHeight, W = Math.min(460, sw - 40), H = Math.min(820, sh - 60);
          w = window.open(u, "nd-soc-" + args.site, "popup=yes,width=" + W + ",height=" + H + ",left=" + ((screen.availLeft || 0) + sw - W - 96) + ",top=" + ((screen.availTop || 0) + Math.max(10, Math.round((sh - H) / 2)))); } catch { w = null; }
        return { ok: false, code: "external", opened: !!w, error: w ? "" : "Разрешете изскачащите прозорци за този сайт." };
      },
      setBounds: async () => ({ ok: true }),
      reload: async () => ({ ok: true }),
      openInBrowser: async () => ({ ok: true }),
      close: async () => ({ ok: true }),
      onState: noop,
    },
  };
}
