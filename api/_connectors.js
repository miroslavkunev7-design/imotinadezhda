const SBENV = require("./_supabase-env.js");
// Конектори на Тед (/api/voice?fn=connectors – лимитът на Hobby плана е 12 функции, затова не е отделна функция).
// Истински връзки на служителя с външни услуги – всяка се свързва веднъж и после се ползва от страницата „Плъгини“ и от Тед:
//  - Meta: Facebook страница (+ свързан Instagram Business) с ключ за достъп (Page/User access token) от Meta Business Suite /
//    Graph API Explorer – без собствено Meta приложение. Ако във Vercel има FB_APP_ID + FB_APP_SECRET, потребителският ключ се
//    заменя с дълготраен (тогава и ключовете на страниците не изтичат).
//  - n8n / Автоматизации: именувани webhook адреси (само https, без вътрешни мрежи, без пренасочвания), „Тест“ и „Пусни“.
//  - Telegram бот: ключ от @BotFather → getMe; „Намери чата“ (getUpdates) само при натискане; изпращане. Опционален webhook с опашка през _billing-http.js.
//  - MCP по линк: минимален клиент за MCP Streamable HTTP (JSON-RPC 2.0: initialize → notifications/initialized → tools/list / tools/call;
//    отговор като application/json или text/event-stream; Mcp-Session-Id се пази между заявките в рамките на едно извикване).
//  - Сайтове с вход: списък/забравяне на сайтовете в криптираната сесия на облачния браузър на Дот (api/_cloud-browser.js).
//  - Моята поща (Gmail, ABV…): само статус тук – свързването, проверката и изтриването са в /api/email (непроменен).
//  - OpenAI · ChatGPT Pro кредити: API ключ на проект от platform.openai.com → проверка с GET /v1/models + заявка от 16 токена
//    (има ли кредити). Ключът се чете от /api/assistant (моделите „Вашият ChatGPT Pro“) и от images.generate (api/_openai.js).
//  - Anthropic · Real Claude: API ключ от console.anthropic.com → проверка с GET /v1/models (живият списък с модели) +
//    заявка от 16 токена (има ли кредити). Ключът се чете от /api/assistant (моделите „Real Claude“, api/_anthropic.js).
// Само служители (Bearer токен от CRM + nd_is_staff). Всичко се пази в nd_secrets (service role), криптирано с AES-256-GCM
// с ключ, изведен като в _cloud-browser.js (sha256 от етикет + сървърен ключ + id на служителя). Ключове и пароли никога не се
// връщат на клиента и не се пишат в логовете – само маскирани данни.
"use strict";
const crypto = require("crypto"), zlib = require("zlib"), dns = require("dns").promises, net = require("net");
const OAI = require("./_openai.js");
const ANT = require("./_anthropic.js");

const SB_URL = SBENV.url();
const SB_KEY = SBENV.anon();
const G = "https://graph.facebook.com/v21.0";
const TG = "https://api.telegram.org";
const UA = "Ted-Imoti-Nadezhda/1.0 (+https://imotinadezhda.bg)";
const TIMEOUT_MS = 25000;
const MCP_PROTOCOL = "2025-06-18";
const MAX_HOOKS = 20, MAX_MCP = 10, MAX_TOOLS = 80;
const SR = () => process.env.SUPABASE_SERVICE_ROLE_KEY;

class CErr extends Error { constructor(m, status) { super(m); this.status = status || 200; } }
/* заменими при тестовете (без мрежа) */
const deps = { lookup: (host) => dns.lookup(host, { all: true }), fetch: (u, i) => globalThis.fetch(u, i) };
const fx = (u, i) => deps.fetch(u, i);

function send(res, status, body) { res.statusCode = status; res.setHeader("Content-Type", "application/json; charset=utf-8"); res.setHeader("Cache-Control", "no-store"); res.end(JSON.stringify(body)); }
async function readBody(req) {
  if (req.body !== undefined) return typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > 800000) throw new Error("Заявката е твърде голяма"); chunks.push(c); }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
}
async function staffOf(token) {
  if (!token) return null;
  const u = await fx(SB_URL + "/auth/v1/user", { headers: { apikey: SB_KEY, Authorization: "Bearer " + token } });
  if (!u.ok) return null;
  const user = await u.json();
  const r = await fx(SB_URL + "/rest/v1/rpc/nd_is_staff", { method: "POST", headers: { apikey: SB_KEY, Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: "{}" });
  return r.ok && (await r.json()) === true ? user : null;
}

/* ---------------- nd_secrets (service role) ---------------- */
const srH = () => ({ apikey: SR(), Authorization: "Bearer " + SR() });
async function secretGet(k) {
  const r = await fx(SB_URL + "/rest/v1/nd_secrets?key=eq." + encodeURIComponent(k) + "&select=value", { headers: srH() });
  if (!r.ok) throw new CErr("Настройките не се прочетоха (" + r.status + ")", 502);
  const j = await r.json().catch(() => []); return Array.isArray(j) && j[0] ? j[0].value : null;
}
async function secretSet(k, v) {
  const r = await fx(SB_URL + "/rest/v1/nd_secrets", { method: "POST", headers: Object.assign(srH(), { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates" }), body: JSON.stringify({ key: k, value: v, updated_at: new Date().toISOString() }) });
  if (!r.ok) throw new CErr("Настройките не се записаха (" + r.status + ")", 502);
}
async function secretDel(k) { await fx(SB_URL + "/rest/v1/nd_secrets?key=eq." + encodeURIComponent(k), { method: "DELETE", headers: srH() }); }

/* ---------------- криптиране (AES-256-GCM, ключът се извежда като в _cloud-browser.js) ---------------- */
function deriveKey(label, base, userId) { return base ? crypto.createHash("sha256").update(label + "|" + base + "|" + userId).digest() : null; }
const connKey = (userId) => deriveKey("ted-connectors", process.env.CONNECTORS_SECRET || process.env.CLOUD_BROWSER_SECRET || SR() || "", userId);
/* същият ключ като на облачния браузър – за да се чете/обновява неговата сесия (бисквитките на сайтовете) */
const cloudKey = (userId) => deriveKey("ted-cloud-browser", process.env.CLOUD_BROWSER_SECRET || SR() || process.env.SUPABASE_SERVICE_KEY || "", userId);
function sealWith(k, obj) {
  if (!k) return null;
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", k, iv);
  const data = Buffer.concat([c.update(zlib.gzipSync(Buffer.from(JSON.stringify(obj)))), c.final()]);
  return "v1." + Buffer.concat([iv, c.getAuthTag(), data]).toString("base64url");
}
function unsealWith(k, blob) {
  try {
    if (!k || typeof blob !== "string" || !blob.startsWith("v1.") || blob.length > 600000) return null;
    const b = Buffer.from(blob.slice(3), "base64url"), d = crypto.createDecipheriv("aes-256-gcm", k, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(b.subarray(28)), d.final()])).toString("utf8"));
  } catch (e) { return null; }
}
const KINDS = ["meta", "tg", "hooks", "mcp", "draft", "oai", "ant"];
const skey = (uid, kind) => "conn:" + kind + ":" + uid;
/* null = не е свързан; {broken:true} = има запис, но не се разчита (сменен сървърен ключ) */
async function load(uid, kind) {
  const v = await secretGet(skey(uid, kind));
  if (!v) return null;
  const o = unsealWith(connKey(uid), v.enc);
  return o || { broken: true };
}
async function save(uid, kind, obj) {
  const enc = sealWith(connKey(uid), obj);
  if (!enc) throw new CErr("Липсва сървърен ключ за криптиране (SUPABASE_SERVICE_ROLE_KEY).", 500);
  await secretSet(skey(uid, kind), { v: 1, enc, at: new Date().toISOString() });
}
const drop = (uid, kind) => secretDel(skey(uid, kind));
const ok = (o) => !!o && !o.broken;

/* ---------------- безопасни адреси (същите правила като в _cloud-browser.js, но само https) ---------------- */
function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const p = ip.split(".").map(Number);
    return p[0] === 10 || p[0] === 127 || p[0] === 0 || (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127) || p[0] >= 224;
  }
  const s = String(ip).toLowerCase();
  if (s.startsWith("::ffff:")) return privateIp(s.slice(7));
  return s === "::1" || s === "::" || /^f[cd]/.test(s) || /^fe[89ab]/.test(s);
}
async function safeUrl(raw) {
  let u;
  try { u = new URL(String(raw || "").trim()); } catch (e) { throw new CErr("Невалиден адрес.", 400); }
  if (u.protocol !== "https:") throw new CErr("Адресът трябва да започва с https://", 400);
  if (u.username || u.password) throw new CErr("Адресът не може да съдържа потребител и парола.", 400);
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!host || /^(localhost|metadata\.google\.internal)$/i.test(host) || /\.(local|internal|localhost)$/i.test(host)) throw new CErr("Вътрешни адреси не са разрешени.", 400);
  if (net.isIP(host)) { if (privateIp(host)) throw new CErr("Вътрешни адреси не са разрешени.", 400); return u.href; }
  let all = [];
  try { all = await deps.lookup(host); } catch (e) { throw new CErr("Адресът " + host + " не съществува (DNS).", 400); }
  if (!all.length || all.some((a) => privateIp(a.address))) throw new CErr("Вътрешни адреси не са разрешени.", 400);
  return u.href;
}
/* fetch към адрес на служителя: проверка преди всяка заявка, без пренасочвания (3xx се показва, не се следва), 25 s */
async function safeFetch(raw, init) {
  const url = await safeUrl(raw);
  let r;
  try { r = await fx(url, Object.assign({ redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) }, init || {})); }
  catch (e) { throw new CErr(/abort|timeout/i.test(String(e && (e.name + " " + e.message))) ? "Няма отговор до 25 секунди." : "Няма връзка с " + new URL(url).hostname + ".", 200); }
  if (r.status >= 300 && r.status < 400 || r.type === "opaqueredirect") {
    let to = ""; try { to = new URL(r.headers.get("location") || "", url).hostname; } catch (e) {}
    throw new CErr("Адресът пренасочва" + (to ? " към " + to : "") + " – въведете крайния адрес (пренасочванията не се следват).", 200);
  }
  return r;
}
async function readText(r, max) {
  if (!r.body || !r.body.getReader) { const t = await r.text(); return t.slice(0, max); }
  const rd = r.body.getReader(), dec = new TextDecoder(); let out = "", n = 0;
  for (;;) {
    const { done, value } = await rd.read(); if (done) break;
    n += value.byteLength; out += dec.decode(value, { stream: true });
    if (n >= max) { try { await rd.cancel(); } catch (e) {} break; }
  }
  return out.slice(0, max);
}

/* ---------------- маскиране ---------------- */
function maskEmail(e) { const m = /^([^@]*)@(.+)$/.exec(String(e || "")); if (!m) return ""; return m[1].slice(0, 2) + "•••@" + m[2]; }
function maskUrl(raw) {
  try { const u = new URL(raw); const p = u.pathname.length > 18 ? u.pathname.slice(0, 9) + "…" + u.pathname.slice(-4) : u.pathname; return u.hostname + (p === "/" ? "" : p); } catch (e) { return ""; }
}
const tail = (s) => "••••" + String(s || "").slice(-4);
const clip = (s, n) => String(s == null ? "" : s).slice(0, n);
const rid = () => crypto.randomBytes(5).toString("hex");

/* ============================================================ Meta (Facebook страница + Instagram) */
const fbApp = () => !!(process.env.FB_APP_ID && process.env.FB_APP_SECRET);
async function graph(method, path, params) {
  let r;
  try {
    if (method === "GET") { const u = new URL(G + path); Object.entries(params || {}).forEach(([k, v]) => u.searchParams.set(k, v)); r = await fx(u.href, { signal: AbortSignal.timeout(TIMEOUT_MS) }); }
    else r = await fx(G + path, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(params), signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) { throw new CErr("Няма връзка с Facebook.", 200); }
  const j = await r.json().catch(() => ({}));
  if (j && j.error) {
    const m = String(j.error.message || "грешка").slice(0, 240);
    if (j.error.code === 190) throw new CErr("Ключът за Facebook е невалиден или изтекъл – създайте нов и свържете отново. (" + m + ")", 200);
    if (j.error.code === 10 || j.error.code === 200 || /permission/i.test(m)) throw new CErr("Ключът няма нужното разрешение: " + m, 200);
    throw new CErr("Facebook: " + m, 200);
  }
  if (!r.ok) throw new CErr("Facebook върна HTTP " + r.status, 200);
  return j;
}
const pageLink = (id) => "https://www.facebook.com/" + id;
const igOf = (x) => (x && x.instagram_business_account && x.instagram_business_account.id ? { id: String(x.instagram_business_account.id), username: clip(x.instagram_business_account.username, 80) } : null);
async function metaConnect(uid, token) {
  token = String(token || "").trim();
  if (token.length < 20 || token.length > 1200 || /\s/.test(token)) throw new CErr("Поставете ключа за достъп (access token) от Meta – дълъг низ без интервали.", 400);
  const me = await graph("GET", "/me", { fields: "id,name", metadata: "1", access_token: token });
  const type = me.metadata && me.metadata.type;
  if (type === "page") {
    const pg = await graph("GET", "/" + me.id, { fields: "id,name,instagram_business_account{id,username}", access_token: token }).catch(() => me);
    const page = { id: String(me.id), name: clip(me.name, 120), token, ig: igOf(pg) };
    await save(uid, "meta", { page, kind: "page", at: Date.now() });
    return { connected: true, page: pubPage(page) };
  }
  let userToken = token, longLived = false;
  if (fbApp()) {
    try { const ll = await graph("GET", "/oauth/access_token", { grant_type: "fb_exchange_token", client_id: process.env.FB_APP_ID, client_secret: process.env.FB_APP_SECRET, fb_exchange_token: token }); if (ll.access_token) { userToken = ll.access_token; longLived = true; } } catch (e) { /* ключът от друго приложение – ползва се както е */ }
  }
  const acc = await graph("GET", "/me/accounts", { fields: "id,name,access_token,tasks,instagram_business_account{id,username}", limit: "50", access_token: userToken });
  const pages = (acc.data || []).filter((p) => p && p.id && p.access_token).map((p) => ({ id: String(p.id), name: clip(p.name, 120), token: p.access_token, ig: igOf(p), canPost: !Array.isArray(p.tasks) || p.tasks.some((t) => t === "CREATE_CONTENT" || t === "MANAGE") }));
  if (!pages.length) throw new CErr("С този ключ не се вижда нито една Facebook страница. Нужни са разрешения pages_show_list, pages_read_engagement и pages_manage_posts (и instagram_content_publish за Instagram).", 200);
  if (pages.length === 1) {
    await save(uid, "meta", { page: pages[0], kind: "user", user: clip(me.name, 120), longLived, at: Date.now() });
    return { connected: true, page: pubPage(pages[0]) };
  }
  await save(uid, "meta", { pending: pages, kind: "user", user: clip(me.name, 120), longLived, at: Date.now() });
  return { connected: false, choose: pages.map((p) => ({ id: p.id, name: p.name, instagram: p.ig ? p.ig.username : null, canPost: p.canPost })) };
}
const pubPage = (p) => (p ? { id: p.id, name: p.name, link: pageLink(p.id), instagram: p.ig ? { username: p.ig.username } : null } : null);
async function metaSelect(uid, pageId) {
  const o = await load(uid, "meta");
  const p = ok(o) && Array.isArray(o.pending) ? o.pending.find((x) => x.id === String(pageId || "")) : null;
  if (!p) throw new CErr("Страницата не е намерена – свържете отново.", 200);
  await save(uid, "meta", { page: p, kind: o.kind, user: o.user, longLived: o.longLived, at: Date.now() });
  return { connected: true, page: pubPage(p) };
}
async function metaPage(uid) {
  const o = await load(uid, "meta");
  if (!ok(o) || !o.page) throw new CErr(o && o.broken ? "Връзката с Meta не се разчита – свържете отново." : "Няма свързана Facebook страница (Плъгини → Meta → Свържи).", 200);
  return o.page;
}
async function metaCheck(uid) {
  const p = await metaPage(uid);
  const j = await graph("GET", "/" + p.id, { fields: "id,name,fan_count,followers_count,instagram_business_account{id,username}", access_token: p.token });
  return { page: Object.assign(pubPage(Object.assign({}, p, { name: clip(j.name || p.name, 120), ig: igOf(j) || p.ig })), { fans: j.fan_count != null ? j.fan_count : null, followers: j.followers_count != null ? j.followers_count : null }) };
}
async function metaPosts(uid, limit) {
  const p = await metaPage(uid);
  const n = Math.max(1, Math.min(10, Number(limit) || 5));
  const j = await graph("GET", "/" + p.id + "/posts", { fields: "id,message,created_time,permalink_url,full_picture,comments.limit(5).summary(true){from,message,created_time}", limit: String(n), access_token: p.token });
  return { page: pubPage(p), posts: (j.data || []).map((x) => ({ id: x.id, text: clip(x.message, 600), at: x.created_time, link: x.permalink_url || pageLink(x.id), picture: x.full_picture || null,
    comments_total: x.comments && x.comments.summary ? x.comments.summary.total_count : 0,
    comments: ((x.comments && x.comments.data) || []).map((c) => ({ from: c.from ? clip(c.from.name, 80) : "", text: clip(c.message, 400), at: c.created_time })) })) };
}
function httpsPhoto(u) {
  if (!u) return "";
  let x; try { x = new URL(String(u).trim()); } catch (e) { throw new CErr("Невалиден линк към снимката.", 400); }
  if (x.protocol !== "https:") throw new CErr("Линкът към снимката трябва да е https://", 400);
  return x.href;
}
async function metaPublish(uid, b) {
  const p = await metaPage(uid);
  const message = clip(b.message, 5000).trim(), photo = httpsPhoto(b.photo_url);
  const target = ["facebook", "instagram", "both"].includes(b.target) ? b.target : "facebook";
  if (!message && !photo) throw new CErr("Напишете текст или дайте линк към снимка.", 400);
  const out = { page: pubPage(p) };
  if (target !== "instagram") {
    if (photo) { const j = await graph("POST", "/" + p.id + "/photos", { url: photo, caption: message, access_token: p.token }); out.facebook = { id: j.post_id || j.id, link: pageLink(j.post_id || j.id) }; }
    else { const j = await graph("POST", "/" + p.id + "/feed", { message, access_token: p.token }); out.facebook = { id: j.id, link: pageLink(j.id) }; }
  }
  if (target !== "facebook") {
    if (!p.ig) throw new CErr("Към страницата няма свързан Instagram Business профил.", 200);
    if (!photo) throw new CErr("Instagram изисква снимка – дайте https линк към снимка.", 400);
    const c = await graph("POST", "/" + p.ig.id + "/media", { image_url: photo, caption: message, access_token: p.token });
    const pub = await graph("POST", "/" + p.ig.id + "/media_publish", { creation_id: c.id, access_token: p.token });
    let link = null; try { link = (await graph("GET", "/" + pub.id, { fields: "permalink", access_token: p.token })).permalink || null; } catch (e) {}
    out.instagram = { id: pub.id, link };
  }
  return out;
}

/* ============================================================ Telegram бот */
const TG_TOKEN = /^\d{5,15}:[A-Za-z0-9_-]{30,64}$/;
async function tgApi(token, method, body) {
  let r;
  try { r = await fx(TG + "/bot" + token + "/" + method, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) } : { signal: AbortSignal.timeout(TIMEOUT_MS) }); }
  catch (e) { throw new CErr("Няма връзка с Telegram.", 200); }
  const j = await r.json().catch(() => ({}));
  if (!j.ok) {
    if (r.status === 401 || j.error_code === 401) throw new CErr("Telegram отказа ключа на бота – проверете го в @BotFather.", 200);
    if (j.error_code === 409) throw new CErr("Ботът има настроен webhook (друга услуга го ползва) – „Намери чата“ не работи, докато webhook-ът е активен. Изпращането работи, ако въведете чата ръчно.", 200);
    throw new CErr("Telegram: " + clip(j.description || "грешка " + r.status, 200), 200);
  }
  return j.result;
}
async function tgConnect(uid, token) {
  token = String(token || "").trim();
  if (!TG_TOKEN.test(token)) throw new CErr("Ключът на бота изглежда като 123456789:AA… – копирайте го от @BotFather.", 400);
  const me = await tgApi(token, "getMe");
  const old = await load(uid, "tg").catch(() => null);
  const keepChat = ok(old) && old.bot && old.bot.id === me.id ? old.chat : null;
  const bot = { id: me.id, username: clip(me.username, 64), name: clip(me.first_name, 80) };
  await save(uid, "tg", { token, bot, chat: keepChat || null, at: Date.now() });
  return { connected: true, bot, chat: keepChat ? pubChat(keepChat) : null };
}
async function tgOf(uid) {
  const o = await load(uid, "tg");
  if (!ok(o)) throw new CErr(o && o.broken ? "Връзката с Telegram не се разчита – свържете отново." : "Няма свързан Telegram бот (Плъгини → Telegram → Свържи).", 200);
  return o;
}
const pubChat = (c) => (c ? { title: c.title, type: c.type } : null);
const chatTitle = (c) => clip(c.title || [c.first_name, c.last_name].filter(Boolean).join(" ") || (c.username ? "@" + c.username : "") || "чат " + c.id, 100);
async function tgFindChat(uid) {
  const o = await tgOf(uid);
  const ups = await tgApi(o.token, "getUpdates", { limit: 50, timeout: 0, allowed_updates: ["message", "channel_post"] });
  const msgs = (ups || []).map((u) => u.message || u.channel_post).filter((m) => m && m.chat);
  if (!msgs.length) throw new CErr("Още няма съобщение до бота. Отворете t.me/" + o.bot.username + " в Telegram, натиснете „Start“ (или пишете /start) и пак натиснете „Намери чата“.", 200);
  const start = msgs.filter((m) => /^\/start\b/.test(String(m.text || ""))).pop();
  const m = start || msgs[msgs.length - 1];
  const chat = { id: m.chat.id, type: m.chat.type, title: chatTitle(m.chat) };
  await save(uid, "tg", Object.assign({}, o, { chat, at: Date.now() }));
  return { chat: pubChat(chat), bot: o.bot };
}
async function tgSend(uid, text, expected) {
  const o = await tgOf(uid);
  if (expected && (String(o.bot?.id) !== expected.bot || String(o.chat?.id) !== expected.chat))
    throw new CErr("Връзката с чата е променена.",409);
  const t = clip(text, 4096).trim();
  if (!t) throw new CErr("Напишете текст на съобщението.", 400);
  if (!o.chat) throw new CErr("Ботът още не знае до кой чат да праща – пишете /start на бота и натиснете „Намери чата“.", 200);
  const r = await tgApi(o.token, "sendMessage", { chat_id: o.chat.id, text: t });
  return { sent: true, message_id: r && r.message_id, chat: pubChat(o.chat), bot: o.bot };
}

/* ============================================================ n8n / Автоматизации (webhooks) */
const pubHook = (h) => ({ id: h.id, name: h.name, target: maskUrl(h.url), at: h.at, last: h.last || null });
async function hooksOf(uid) { const o = await load(uid, "hooks"); if (o && o.broken) throw new CErr("Автоматизациите не се разчитат – добавете ги отново.", 200); return (o && Array.isArray(o.items)) ? o : { items: [] }; }
async function hooksAdd(uid, b) {
  const name = clip(b.name, 60).trim(); if (!name) throw new CErr("Дайте име на автоматизацията.", 400);
  const url = await safeUrl(b.url);
  const o = await hooksOf(uid);
  if (o.items.length >= MAX_HOOKS) throw new CErr("Най-много " + MAX_HOOKS + " автоматизации.", 400);
  const h = { id: rid(), name, url, at: Date.now(), last: null };
  o.items.push(h); await save(uid, "hooks", o);
  return { hook: pubHook(h), items: o.items.map(pubHook) };
}
async function hooksRemove(uid, id) {
  const o = await hooksOf(uid); o.items = o.items.filter((h) => h.id !== id);
  if (o.items.length) await save(uid, "hooks", o); else await drop(uid, "hooks");
  return { items: o.items.map(pubHook) };
}
function findHook(o, key) {
  const k = String(key || "").trim().toLocaleLowerCase("bg");
  return o.items.find((h) => h.id === key) || o.items.find((h) => h.name.toLocaleLowerCase("bg") === k) || null;
}
async function hooksCall(uid, key, payload, test) {
  const o = await hooksOf(uid), h = findHook(o, key);
  if (!h) throw new CErr("Няма такава автоматизация.", 200);
  let body;
  if (test) body = { test: true, source: "Тед · Имоти Надежда", at: new Date().toISOString() };
  else {
    body = payload == null || payload === "" ? {} : payload;
    if (typeof body === "string") { try { body = JSON.parse(body); } catch (e) { throw new CErr("Данните не са валиден JSON.", 400); } }
    if (typeof body !== "object") throw new CErr("Данните трябва да са JSON обект.", 400);
  }
  const raw = JSON.stringify(body); if (raw.length > 50000) throw new CErr("Данните са над 50 KB.", 400);
  const t0 = Date.now();
  const r = await safeFetch(h.url, { method: "POST", headers: { "Content-Type": "application/json", "User-Agent": UA }, body: raw });
  const text = await readText(r, 4000).catch(() => "");
  const out = { name: h.name, status: r.status, success: r.ok, ms: Date.now() - t0, content_type: clip(r.headers.get("content-type"), 80), response: text.slice(0, 2000), truncated: text.length > 2000 };
  h.last = { status: r.status, success: r.ok, at: Date.now(), test: !!test };
  await save(uid, "hooks", o).catch(() => null);
  return out;
}

/* ============================================================ MCP по линк (Streamable HTTP клиент) */
const BAD_HEADERS = /^(host|content-length|content-type|accept|connection|cookie|transfer-encoding|mcp-session-id|mcp-protocol-version|user-agent|te|upgrade|proxy-.*)$/i;
function mcpAuth(b) {
  const token = String(b.token || "").trim(), hn = String(b.header_name || "").trim(), hv = String(b.header_value || "").trim();
  if (hn || hv) {
    if (!/^[A-Za-z0-9-]{1,40}$/.test(hn) || BAD_HEADERS.test(hn)) throw new CErr("Невалидно име на заглавка (напр. X-API-Key).", 400);
    if (!hv || hv.length > 2000 || /[\r\n]/.test(hv)) throw new CErr("Въведете стойност на заглавката.", 400);
    return { type: "header", name: hn, value: hv };
  }
  if (token) { if (token.length > 4000 || /[\s]/.test(token)) throw new CErr("Невалиден ключ (без интервали).", 400); return { type: "bearer", token: token.replace(/^Bearer\s+/i, "") }; }
  return { type: "none" };
}
function authHeaders(a) { return a && a.type === "bearer" ? { Authorization: "Bearer " + a.token } : a && a.type === "header" ? { [a.name]: a.value } : {}; }
/* SSE: събития, разделени с празен ред; „data:“ редовете на едно събитие се слепват с \n. Спира при отговора с нужния id. */
async function readSse(r, id, max) {
  const rd = r.body.getReader(), dec = new TextDecoder(); let buf = "", n = 0;
  const take = (block) => {
    const data = block.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).replace(/^ /, "")).join("\n");
    if (!data) return null;
    let m; try { m = JSON.parse(data); } catch (e) { return null; }
    const arr = Array.isArray(m) ? m : [m];
    return arr.find((x) => x && x.id === id && (x.result !== undefined || x.error !== undefined)) || null;
  };
  try {
    for (;;) {
      const { done, value } = await rd.read();
      if (value) { n += value.byteLength; buf += dec.decode(value, { stream: true }); }
      let i;
      while ((i = buf.search(/\r?\n\r?\n/)) >= 0) { const block = buf.slice(0, i); buf = buf.slice(buf.slice(i).match(/^\r?\n\r?\n/)[0].length + i); const hit = take(block); if (hit) return hit; }
      if (done) return take(buf);
      if (n > max) throw new CErr("Отговорът на MCP сървъра е твърде голям.", 200);
    }
  } finally { try { await rd.cancel(); } catch (e) {} }
}
async function mcpRpc(st, method, params, notify) {
  const body = { jsonrpc: "2.0", method }; if (params !== undefined) body.params = params; if (!notify) body.id = ++st.id;
  const headers = Object.assign({ "Content-Type": "application/json", Accept: "application/json, text/event-stream", "User-Agent": UA }, authHeaders(st.auth));
  if (st.sid) headers["Mcp-Session-Id"] = st.sid;
  if (st.proto) headers["MCP-Protocol-Version"] = st.proto;
  const r = await safeFetch(st.url, { method: "POST", headers, body: JSON.stringify(body), signal: st.signal });
  const sid = r.headers.get("mcp-session-id"); if (sid && /^[\x21-\x7e]{1,200}$/.test(sid)) st.sid = sid;
  if (notify) { try { await r.body?.cancel?.(); } catch (e) {} if (!r.ok && r.status !== 202) throw new CErr("MCP сървърът не прие известието (HTTP " + r.status + ").", 200); return null; }
  if (r.status === 401 || r.status === 403) throw new CErr("MCP сървърът отказа достъпа (HTTP " + r.status + ") – проверете ключа/заглавката.", 200);
  if (r.status === 404 && st.sid) throw new CErr("MCP сесията е изтекла (HTTP 404) – опитайте пак.", 200);
  if (!r.ok) { const t = await readText(r, 400).catch(() => ""); throw new CErr("MCP сървърът върна HTTP " + r.status + (t ? ": " + t.replace(/\s+/g, " ").slice(0, 200) : ""), 200); }
  const ct = String(r.headers.get("content-type") || "");
  let msg = null;
  if (/text\/event-stream/i.test(ct)) msg = await readSse(r, body.id, 4 * 1048576);
  else {
    const t = await readText(r, 4 * 1048576);
    let j; try { j = JSON.parse(t); } catch (e) { throw new CErr("MCP сървърът не върна JSON (това MCP адрес ли е?).", 200); }
    msg = Array.isArray(j) ? j.find((x) => x && x.id === body.id) : j;
  }
  if (!msg) throw new CErr("MCP сървърът не върна отговор на " + method + ".", 200);
  if (msg.error) throw new CErr("MCP грешка" + (msg.error.code != null ? " " + msg.error.code : "") + ": " + clip(msg.error.message || "без описание", 300), 200);
  return msg.result || {};
}
async function mcpSession(url, auth, fn) {
  const st = { url, auth, id: 0, sid: null, proto: null, signal: AbortSignal.timeout(TIMEOUT_MS) };
  const init = await mcpRpc(st, "initialize", { protocolVersion: MCP_PROTOCOL, capabilities: {}, clientInfo: { name: "ted-imoti-nadezhda", title: "Тед – Имоти Надежда", version: "1.0.0" } });
  st.proto = typeof init.protocolVersion === "string" && init.protocolVersion.length < 20 ? init.protocolVersion : MCP_PROTOCOL;
  await mcpRpc(st, "notifications/initialized", undefined, true);
  try { return await fn(st, init); }
  finally {
    /* учтиво затваряне на сесията (ако сървърът я поддържа) */
    if (st.sid) { try { const r = await fx(url, { method: "DELETE", redirect: "manual", headers: Object.assign({ "Mcp-Session-Id": st.sid, "MCP-Protocol-Version": st.proto, "User-Agent": UA }, authHeaders(auth)), signal: AbortSignal.timeout(3000) }); try { await r.body?.cancel?.(); } catch (e) {} } catch (e) {} }
  }
}
function slimTool(t) {
  let schema = t.inputSchema && typeof t.inputSchema === "object" ? t.inputSchema : { type: "object" };
  if (JSON.stringify(schema).length > 3000) schema = { type: "object", note: "схемата е съкратена" };
  const a = t.annotations || {};
  return { name: clip(t.name, 120), title: clip(t.title || a.title || "", 120), description: clip(t.description, 400), schema, readOnly: a.readOnlyHint === true, destructive: a.destructiveHint === true };
}
async function mcpList(st) {
  const tools = []; let cursor;
  for (let i = 0; i < 5; i++) {
    const r = await mcpRpc(st, "tools/list", cursor ? { cursor } : {});
    (r.tools || []).forEach((t) => { if (t && t.name && tools.length < MAX_TOOLS) tools.push(slimTool(t)); });
    cursor = r.nextCursor; if (!cursor || tools.length >= MAX_TOOLS) break;
  }
  return tools;
}
const pubMcp = (m) => ({ id: m.id, name: m.name, target: maskUrl(m.url), auth: m.auth.type === "bearer" ? "Bearer " + tail(m.auth.token) : m.auth.type === "header" ? m.auth.name + ": " + tail(m.auth.value) : "без ключ", server: m.server, tools: m.tools, at: m.at, checked: m.checked || m.at });
async function mcpOf(uid) { const o = await load(uid, "mcp"); if (o && o.broken) throw new CErr("MCP връзките не се разчитат – добавете ги отново.", 200); return (o && Array.isArray(o.items)) ? o : { items: [] }; }
function findMcp(o, key) { const k = String(key || "").trim().toLocaleLowerCase("bg"); return o.items.find((m) => m.id === key) || o.items.find((m) => m.name.toLocaleLowerCase("bg") === k) || (o.items.length === 1 && !k ? o.items[0] : null); }
async function mcpAdd(uid, b) {
  const url = await safeUrl(b.url), auth = mcpAuth(b);
  const o = await mcpOf(uid);
  if (o.items.length >= MAX_MCP) throw new CErr("Най-много " + MAX_MCP + " MCP сървъра.", 400);
  const got = await mcpSession(url, auth, async (st, init) => ({ init, tools: await mcpList(st) }));
  const si = got.init.serverInfo || {};
  const m = { id: rid(), name: clip(b.name, 60).trim() || clip(si.title || si.name || new URL(url).hostname, 60), url, auth, server: { name: clip(si.title || si.name || "", 80), version: clip(si.version || "", 30), protocol: clip(got.init.protocolVersion, 20) }, tools: got.tools, at: Date.now(), checked: Date.now() };
  o.items.push(m); await save(uid, "mcp", o);
  return { server: pubMcp(m), items: o.items.map(pubMcp) };
}
async function mcpRemove(uid, id) {
  const o = await mcpOf(uid); o.items = o.items.filter((m) => m.id !== id);
  if (o.items.length) await save(uid, "mcp", o); else await drop(uid, "mcp");
  return { items: o.items.map(pubMcp) };
}
async function mcpRefresh(uid, key) {
  const o = await mcpOf(uid), m = findMcp(o, key); if (!m) throw new CErr("Няма такъв MCP сървър.", 200);
  const got = await mcpSession(m.url, m.auth, async (st, init) => ({ init, tools: await mcpList(st) }));
  const si = got.init.serverInfo || {};
  m.server = { name: clip(si.title || si.name || "", 80), version: clip(si.version || "", 30), protocol: clip(got.init.protocolVersion, 20) };
  m.tools = got.tools; m.checked = Date.now();
  await save(uid, "mcp", o);
  return { server: pubMcp(m) };
}
function mcpText(r) {
  const parts = (Array.isArray(r.content) ? r.content : []).map((c) => c && c.type === "text" ? String(c.text || "") : c && c.type === "image" ? "[снимка " + (c.mimeType || "") + "]" : c && c.type === "resource" ? "[ресурс " + clip(c.resource && c.resource.uri, 200) + "]" + (c.resource && c.resource.text ? "\n" + c.resource.text : "") : c && c.type === "resource_link" ? "[линк " + clip(c.uri, 200) + "]" : c ? "[" + c.type + "]" : "");
  let text = parts.join("\n").trim();
  if (!text && r.structuredContent) text = JSON.stringify(r.structuredContent, null, 1);
  return text;
}
async function mcpCall(uid, key, tool, args) {
  const o = await mcpOf(uid), m = findMcp(o, key); if (!m) throw new CErr("Няма такъв MCP сървър.", 200);
  const name = String(tool || "").trim(); if (!name) throw new CErr("Изберете инструмент.", 400);
  let a = args == null || args === "" ? {} : args;
  if (typeof a === "string") { try { a = JSON.parse(a); } catch (e) { throw new CErr("Аргументите не са валиден JSON.", 400); } }
  if (!a || typeof a !== "object" || Array.isArray(a)) throw new CErr("Аргументите трябва да са JSON обект.", 400);
  if (JSON.stringify(a).length > 50000) throw new CErr("Аргументите са над 50 KB.", 400);
  const info = (m.tools || []).find((t) => t.name === name);
  if (info && info.schema) {
    try {
      const parsed = require("../packages/tools/schema.js").validateArgs(info.schema, a);
      if (!parsed.ok) throw new CErr("Аргументите не отговарят на схемата на инструмента.", 400);
    } catch (e) { if (e instanceof CErr) throw e; }
  }
  const r = await mcpSession(m.url, m.auth, (st) => mcpRpc(st, "tools/call", { name, arguments: a }));
  const text = mcpText(r);
  return { server: m.name, tool: name, is_error: r.isError === true, text: text.slice(0, 8000), truncated: text.length > 8000 };
}
function mcpToolInfo(o, key, tool) { const m = findMcp(o, key); return m ? (m.tools || []).find((t) => t.name === tool) || null : null; }

/* ============================================================ OpenAI · ChatGPT Pro кредити (ключ на проект) */
const OAI_KEY = /^sk-[A-Za-z0-9_-]{20,300}$/;
const maskKey = (k) => { const m = /^sk-(proj|svcacct)-/.exec(String(k || "")); return (m ? m[0] : "sk-") + "••••" + String(k || "").slice(-4); };
const oaiName = (id) => { const t = OAI.TEXT.find((m) => m.id === id); return t ? t.name : id; };
const pubOai = (o) => ({ key: maskKey(o.key), models: (o.models && o.models.text || []).map(oaiName), image: (o.models && o.models.image) || [], credits: o.credits || "unknown", note: o.note || "", at: o.at, checked: o.checked || o.at });
async function oaiInspect(key) {
  try { return await OAI.inspect(key, { fetch: fx }); }
  catch (e) { if (e instanceof OAI.OaiError) throw Object.assign(new CErr(e.message, 200), { oai: e.code }); throw e; }
}
async function oaiConnect(uid, raw) {
  const key = String(raw || "").trim().replace(/^Bearer\s+/i, "");
  if (/^sk-admin-/.test(key)) throw new CErr("Това е административен ключ (sk-admin-…) – той не работи за модели. Създайте ключ на проект: platform.openai.com → API keys → „Create new secret key“.", 400);
  if (!OAI_KEY.test(key)) throw new CErr("Поставете API ключа от platform.openai.com → API keys – започва със sk-proj- (или sk-) и е без интервали.", 400);
  const info = await oaiInspect(key);
  const o = { key, models: { text: info.text, all: info.all, image: info.image }, credits: info.credits, note: info.note, at: Date.now(), checked: Date.now() };
  await save(uid, "oai", o);
  return { connected: true, openai: pubOai(o) };
}
async function oaiRec(uid) {
  const o = await load(uid, "oai");
  if (!ok(o) || !o.key) throw new CErr(o && o.broken ? "Връзката с OpenAI не се разчита – свържете отново." : "Няма свързан OpenAI ключ (Плъгини → Конектори → OpenAI · ChatGPT Pro кредити).", 200);
  return o;
}
async function oaiCheck(uid) {
  const o = await oaiRec(uid);
  try {
    const info = await oaiInspect(o.key);
    Object.assign(o, { models: { text: info.text, all: info.all, image: info.image }, credits: info.credits, note: info.note, checked: Date.now() }); delete o.error;
    await save(uid, "oai", o);
    return { openai: pubOai(o) };
  } catch (e) {
    /* ключът вече не става (изтрит/изтекъл/друга държава) – записът остава, но картата показва грешката */
    if (e instanceof CErr && (e.oai === "invalid_api_key" || e.oai === "unsupported_country")) { o.error = e.message; o.checked = Date.now(); await save(uid, "oai", o).catch(() => null); }
    throw e;
  }
}
/* за /api/assistant и images.generate: разчетеният запис или null (без грешка) */
async function oaiOf(uid) { if (!uid) return null; const o = await load(uid, "oai"); return ok(o) && o.key ? o : null; }

/* живият списък с модели се опреснява сам най-много веднъж на 12 часа, когато служителят отвори менюто с модели:
   само GET /v1/models (безплатно, без заявка към модел); при грешка остава старият списък. */
const LIVE_MS = 12 * 3600000;
const stale = (o) => !o.checked || Date.now() - o.checked > LIVE_MS;
async function oaiLive(uid, o) {
  if (!o || !stale(o)) return o;
  try { const ids = await OAI.listModels(o.key, { fetch: fx }); o.models = Object.assign({}, o.models, { text: OAI.TEXT.filter((m) => ids.includes(m.id)).map((m) => m.id), all: OAI.liveText(ids), image: OAI.IMAGE.filter((m) => ids.includes(m)) }); o.checked = Date.now(); delete o.error; await save(uid, "oai", o); }
  catch (e) { if (e instanceof OAI.OaiError && e.code === "invalid_api_key") { o.error = e.message; o.checked = Date.now(); await save(uid, "oai", o).catch(() => null); } }
  return o;
}

/* ============================================================ Anthropic · Real Claude (API ключ от console.anthropic.com) */
const ANT_KEY = /^sk-ant-[A-Za-z0-9_-]{20,300}$/;
const maskAnt = (k) => { const m = /^sk-ant-[a-z]+\d*-/.exec(String(k || "")); return (m ? m[0] : "sk-ant-") + "••••" + String(k || "").slice(-4); };
const pubAnt = (o) => ({ key: maskAnt(o.key), models: (o.models || []).map((m) => m.name || m.id), credits: o.credits || "unknown", note: o.note || "", at: o.at, checked: o.checked || o.at });
async function antInspect(key) {
  try { return await ANT.inspect(key, { fetch: fx }); }
  catch (e) { if (e instanceof ANT.AntError) throw Object.assign(new CErr(e.message, 200), { ant: e.code }); throw e; }
}
async function antConnect(uid, raw) {
  const key = String(raw || "").trim().replace(/^Bearer\s+/i, "");
  if (/^sk-ant-(oat|ort)\d*-/.test(key)) throw new CErr("Това е токен от абонамент Claude Pro/Max (sk-ant-oat…). Anthropic не позволява абонаментът да се ползва от външни програми – нужен е API ключ от console.anthropic.com → API keys (sk-ant-api…), с кредити, които се плащат отделно от абонамента.", 400);
  if (/^sk-ant-admin/.test(key)) throw new CErr("Това е административен ключ (sk-ant-admin…) – той не работи за модели. Създайте обикновен ключ: console.anthropic.com → API keys → „Create Key“.", 400);
  if (!ANT_KEY.test(key)) throw new CErr("Поставете API ключа от console.anthropic.com → API keys – започва със sk-ant-api и е без интервали.", 400);
  const info = await antInspect(key);
  const o = { key, models: info.models, credits: info.credits, note: info.note, at: Date.now(), checked: Date.now() };
  await save(uid, "ant", o);
  return { connected: true, anthropic: pubAnt(o) };
}
async function antCheck(uid) {
  const o = await load(uid, "ant");
  if (!ok(o) || !o.key) throw new CErr(o && o.broken ? "Връзката с Anthropic не се разчита – свържете отново." : "Няма свързан Anthropic ключ (Плъгини → Конектори → Real Claude).", 200);
  try {
    const info = await antInspect(o.key);
    Object.assign(o, { models: info.models, credits: info.credits, note: info.note, checked: Date.now() }); delete o.error;
    await save(uid, "ant", o);
    return { anthropic: pubAnt(o) };
  } catch (e) {
    if (e instanceof CErr && e.ant === "invalid_api_key") { o.error = e.message; o.checked = Date.now(); await save(uid, "ant", o).catch(() => null); }
    throw e;
  }
}
async function antOf(uid) { if (!uid) return null; const o = await load(uid, "ant"); return ok(o) && o.key ? o : null; }
async function antLive(uid, o) {
  if (!o || !stale(o)) return o;
  try { o.models = await ANT.listModels(o.key, { fetch: fx }); o.checked = Date.now(); delete o.error; await save(uid, "ant", o); }
  catch (e) { if (e instanceof ANT.AntError && e.code === "invalid_api_key") { o.error = e.message; o.checked = Date.now(); await save(uid, "ant", o).catch(() => null); } }
  return o;
}

/* ============================================================ Сайтове с вход (сесията на облачния браузър на Дот) */
const MULTI = /^(co|com|org|net|gov|ac|edu)$/;
function siteOf(domain) {
  const d = String(domain || "").toLowerCase().replace(/^\.+/, "").replace(/^www\./, "");
  if (!d || net.isIP(d)) return d;
  const p = d.split(".");
  if (p.length > 2 && MULTI.test(p[p.length - 2]) && p[p.length - 1].length === 2) return p.slice(-3).join(".");
  return p.slice(-2).join(".");
}
function sitesList(uid, blob) {
  const s = unsealWith(cloudKey(uid), blob);
  if (!s) return { sites: [], url: "" };
  const cur = (() => { try { return siteOf(new URL(s.url).hostname); } catch (e) { return ""; } })();
  const map = new Map();
  for (const c of Array.isArray(s.cookies) ? s.cookies : []) { const k = siteOf(c && c.domain); if (!k) continue; map.set(k, (map.get(k) || 0) + 1); }
  const sites = [...map.entries()].map(([domain, cookies]) => ({ domain, cookies, current: domain === cur })).sort((a, b) => (b.current - a.current) || (b.cookies - a.cookies) || a.domain.localeCompare(b.domain));
  return { sites, url: cur, at: s.at || null };
}
function sitesForget(uid, blob, domain) {
  const s = unsealWith(cloudKey(uid), blob);
  if (!s) throw new CErr("Сесията на облачния браузър не се разчита.", 200);
  const target = siteOf(domain); if (!target) throw new CErr("Изберете сайт.", 400);
  const cookies = (Array.isArray(s.cookies) ? s.cookies : []).filter((c) => siteOf(c && c.domain) !== target);
  let url = s.url; try { if (siteOf(new URL(s.url).hostname) === target) url = ""; } catch (e) { url = ""; }
  const next = { url, cookies, at: Date.now() };
  return { session: sealWith(cloudKey(uid), next), sites: sitesList(uid, sealWith(cloudKey(uid), next)).sites, forgot: target };
}

/* ============================================================ Списък (само маскирани данни, без мрежа към външните услуги) */
async function emailStatus(uid) {
  const [own, ag] = await Promise.all([secretGet("smtp:" + uid).catch(() => null), secretGet("smtp:agency").catch(() => null)]);
  const agency = !!ag || !!process.env.RESEND_API_KEY;
  if (!own || !own.email) return { status: "off", agency };
  return { status: "connected", account: maskEmail(own.email), provider: own.provider || "custom", at: own.at || null, agency };
}
async function listFor(uid) {
  const [email, meta, tg, hooks, mcp, oai, ant] = await Promise.all([emailStatus(uid), load(uid, "meta"), load(uid, "tg"), load(uid, "hooks"), load(uid, "mcp"), load(uid, "oai"), load(uid, "ant")]);
  const broken = (o, what) => ({ status: "error", error: what + " не се разчита (сменен сървърен ключ) – свържете отново." });
  return {
    email,
    meta: meta && meta.broken ? Object.assign(broken(meta, "Връзката"), { fb_app: fbApp() }) : meta && meta.page ? { status: "connected", page: pubPage(meta.page), account: meta.page.name, kind: meta.kind, long_lived: !!meta.longLived, fb_app: fbApp() }
      : meta && meta.pending ? { status: "choose", choose: meta.pending.map((p) => ({ id: p.id, name: p.name, instagram: p.ig ? p.ig.username : null, canPost: p.canPost })), fb_app: fbApp() } : { status: "off", fb_app: fbApp() },
    telegram: tg && tg.broken ? broken(tg, "Връзката") : tg && tg.bot ? { status: "connected", bot: tg.bot, account: "@" + tg.bot.username, chat: pubChat(tg.chat) } : { status: "off" },
    hooks: hooks && hooks.broken ? broken(hooks, "Списъкът") : { status: hooks && hooks.items && hooks.items.length ? "connected" : "off", items: (hooks && hooks.items || []).map(pubHook) },
    mcp: mcp && mcp.broken ? broken(mcp, "Списъкът") : { status: mcp && mcp.items && mcp.items.length ? "connected" : "off", items: (mcp && mcp.items || []).map(pubMcp) },
    openai: oai && oai.broken ? broken(oai, "Връзката") : oai && oai.key ? Object.assign(pubOai(oai), oai.error ? { status: "error", error: oai.error } : { status: "connected" }, { account: maskKey(oai.key) }) : { status: "off" },
    anthropic: ant && ant.broken ? broken(ant, "Връзката") : ant && ant.key ? Object.assign(pubAnt(ant), ant.error ? { status: "error", error: ant.error } : { status: "connected" }, { account: maskAnt(ant.key) }) : { status: "off" },
  };
}

/* ============================================================ чернови за Тед (изпращане само след „да“ – като email.preview → email.send) */
const DRAFT_TTL = 3600000;
async function draftSave(uid, d) { await save(uid, "draft", Object.assign({}, d, { at: Date.now() })); }
async function draftTake(uid, tool) {
  const d = await load(uid, "draft");
  if (!ok(d) || d.tool !== tool) throw new CErr("Няма подготвено действие за потвърждение – първо го подготви (без confirm) и покажи прегледа.", 412);
  if (Date.now() - d.at > DRAFT_TTL) { await drop(uid, "draft").catch(() => null); throw new CErr("Подготвеното действие е по-старо от 1 час – подготви го отново.", 412); }
  await drop(uid, "draft");
  return d;
}

/* ============================================================ HTTP вход */
async function handle(uid, b) {
  const a = String(b.action || "");
  switch (a) {
    case "list": return listFor(uid);
    case "check": {
      if (b.id === "meta") return metaCheck(uid);
      if (b.id === "telegram") { const o = await tgOf(uid); const me = await tgApi(o.token, "getMe"); return { bot: { id: me.id, username: me.username, name: me.first_name }, chat: pubChat(o.chat) }; }
      if (b.id === "mcp") return mcpRefresh(uid, b.item);
      if (b.id === "openai") return oaiCheck(uid);
      if (b.id === "anthropic") return antCheck(uid);
      throw new CErr("Непознат конектор.", 400);
    }
    case "meta.connect": return metaConnect(uid, b.token);
    case "meta.select": return metaSelect(uid, b.page_id);
    case "meta.posts": return metaPosts(uid, b.limit);
    case "meta.publish": return metaPublish(uid, b);
    case "meta.disconnect": await drop(uid, "meta"); return { disconnected: true };
    case "tg.connect": return tgConnect(uid, b.token);
    case "tg.find_chat": return tgFindChat(uid);
    case "tg.send": return tgSend(uid, b.text);
    case "tg.disconnect": await drop(uid, "tg"); return { disconnected: true };
    case "hooks.add": return hooksAdd(uid, b);
    case "hooks.remove": return hooksRemove(uid, String(b.id || ""));
    case "hooks.test": return hooksCall(uid, String(b.id || ""), null, true);
    case "hooks.run": return hooksCall(uid, String(b.id || ""), b.payload, false);
    case "mcp.add": return mcpAdd(uid, b);
    case "mcp.remove": return mcpRemove(uid, String(b.id || ""));
    case "mcp.refresh": return mcpRefresh(uid, String(b.id || ""));
    case "mcp.call": return mcpCall(uid, String(b.id || ""), b.tool, b.args);
    case "oai.connect": return oaiConnect(uid, b.key);
    case "oai.disconnect": await drop(uid, "oai"); return { disconnected: true };
    case "ant.connect": return antConnect(uid, b.key);
    case "ant.disconnect": await drop(uid, "ant"); return { disconnected: true };
    case "sites.list": return sitesList(uid, b.session);
    case "sites.forget": return sitesForget(uid, b.session, b.domain);
    default: throw new CErr("Непознато действие.", 400);
  }
}
module.exports = async (req, res) => {
  if (req.method !== "POST") return send(res, 405, { ok: false, error: "Само POST" });
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  let user = null;
  try { user = await staffOf(token); } catch (e) { user = null; }
  if (!user) return send(res, 401, { ok: false, error: "Конекторите са само за служители – влезте отново." });
  let b;
  try { b = await readBody(req); } catch (e) { return send(res, 400, { ok: false, error: "Невалидна заявка" }); }
  if (!SR()) return send(res, 500, { ok: false, error: "Липсва сървърен ключ за настройките (SUPABASE_SERVICE_ROLE_KEY)." });
  try { return send(res, 200, Object.assign({ ok: true }, await handle(user.id, b || {}))); }
  catch (e) {
    if (e instanceof CErr) return send(res, e.status, { ok: false, error: e.message });
    console.error("[connectors]", String(b && b.action), String((e && e.message) || e).slice(0, 200)); /* без ключове и данни */
    return send(res, 500, { ok: false, error: "Вътрешна грешка на конекторите." });
  }
};
/* за Тед (api/_ted-skills.js) – същите функции, без HTTP */
module.exports.core = { listFor, hooksOf, findHook, hooksCall, tgOf, tgSend, metaPage, metaPosts, metaPublish, mcpOf, findMcp, mcpRefresh, mcpCall, mcpToolInfo, pubMcp, pubHook, draftSave, draftTake, oaiOf, oaiLive, antOf, antLive, CErr };
module.exports._test = { deps, privateIp, safeUrl, safeFetch, readSse, mcpRpc, mcpSession, sealWith, unsealWith, connKey, cloudKey, siteOf, sitesList, sitesForget, maskEmail, maskUrl, maskKey, maskAnt, handle, KINDS };
