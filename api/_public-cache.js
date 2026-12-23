// Кеш между посетителите и Supabase: всяка снимка и списъкът с обяви се теглят от базата веднъж, после се дават от Vercel.
//   GET  /img/<път>?w=800            публична снимка (правата решава RLS с публичния ключ) → webp, CDN + браузър
//   GET  /img/<път>?w=800&k=<подпис>  снимка само за екипа → същото, но само в браузъра на брокера (private)
//   POST /api/tools?img=sign          {paths:[…]} + ключ на служител → адреси с подпис
//   GET  /data/listings.json          публикуваните обяви (nd_public_listings2)
// Адресите /img и /data са rewrite към /api/tools – нова функция няма (лимитът на Hobby е 12).
// Документи, договори и лични файлове НЕ минават оттук: приемат се само снимки на имоти, брокери и публичните файлове на проектите.
"use strict";
const crypto = require("crypto");
const SBENV = require("./_supabase-env.js");

const BUCKET = "nd-files";
const DAY = 86400;
const WIDTHS = [400, 800, 1600];
const BASE_W = 1600;
const MAX_SRC = 30 * 1048576;
const MAX_OUT = 4 * 1048576;          // отговор на функция във Vercel е до 4.5 MB
const MAX_STORE = 1400 * 1024;        // запис в Runtime Cache е до 2 MB, а base64 добавя една трета
const PHOTO = /^(?:properties\/[^/]+\/photos\/|brokers\/[^/]+\/|brokers\/[^/]+$|projects\/[^/]+\/public\/).*\.(?:jpe?g|png|webp|avif|gif)$|^brokers\/[^/]+\.(?:jpe?g|png|webp|avif|gif)$/i;
const STAFF_PHOTO = /^(?:properties\/[^/]+\/photos\/|brokers\/)/i;

function photoPath(input) {
  const p = String(input || "").replace(/^\/+/, "");
  if (!p || p.length > 400 || p.includes("..") || p.includes("//") || /[\u0000-\u001f\\?#]/.test(p)) return null;
  return PHOTO.test(p) ? p : null;
}
const encPath = (p) => p.split("/").map(encodeURIComponent).join("/");

/* ---------- Runtime Cache на Vercel: остава и след ново качване на сайта (CDN кешът се изпразва) ---------- */
let store;
function cache() {
  if (store === undefined) { try { store = require("@vercel/functions").getCache({ namespace: "nd-public" }); } catch (e) { store = null; } }
  return store;
}
async function recall(key) { try { const c = cache(); return (c && (await c.get(key))) || null; } catch (e) { return null; } }
async function remember(key, value, ttl) { try { const c = cache(); if (c) await c.set(key, value, { ttl }); } catch (e) { /* кешът е ускорение, не условие */ } }

/* ---------- подпис за снимките на екипа: еднакъв за седмицата, за да ги пази браузърът ---------- */
const WEEK = 7 * DAY;
function mac(path, exp, secret) { return crypto.createHmac("sha256", "nd-img:" + secret).update(path + "\n" + exp).digest("hex").slice(0, 32); }
function signPhoto(path, secret, now) {
  const exp = ((Math.floor((now || Date.now()) / 1000 / WEEK) + 2) * WEEK).toString(36);
  return exp + "." + mac(path, exp, secret);
}
function validPhoto(path, k, secret, now) {
  const m = /^([a-z0-9]{4,10})\.([a-f0-9]{32})$/.exec(String(k || ""));
  if (!m || !secret || parseInt(m[1], 36) * 1000 < (now || Date.now())) return false;
  return crypto.timingSafeEqual(Buffer.from(mac(path, m[1], secret)), Buffer.from(m[2]));
}

/* ---------- снимка ---------- */
function fail(res, status) { res.statusCode = status; res.setHeader("Cache-Control", "no-store"); res.setHeader("Content-Type", "text/plain; charset=utf-8"); res.end(""); }
const denied = (s) => s === 400 || s === 401 || s === 403 || s === 404;
const upstream = (path, headers, method) => fetch(SBENV.url() + "/storage/v1/object/" + BUCKET + "/" + encPath(path), { method: method || "GET", headers, signal: AbortSignal.timeout(20000) }).catch(() => null);

async function toWebp(buf, width) {
  const sharp = require("sharp");
  return sharp(buf, { failOn: "none", limitInputPixels: 100e6 }).rotate().resize({ width, height: width, fit: "inside", withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
}

async function image(req, res) {
  const u = new URL(req.url, "https://imotinadezhda.bg");
  const path = photoPath(u.searchParams.get("img"));
  if (!path) return fail(res, 404);
  const width = WIDTHS.includes(+u.searchParams.get("w")) ? +u.searchParams.get("w") : BASE_W;
  const k = u.searchParams.get("k"), sr = SBENV.serviceRole();
  const isStaff = k != null;
  if (isStaff && !(STAFF_PHOTO.test(path) && validPhoto(path, k, sr))) return fail(res, 403);
  const key = isStaff ? sr : SBENV.anon(), H = { apikey: key, Authorization: "Bearer " + key };

  const id = "img1:" + crypto.createHash("sha256").update(path).digest("hex").slice(0, 40);
  let base = null, type = "image/webp", from = "supabase", outage = false;
  const kept = await recall(id);
  if (kept && kept.b) {
    /* байтовете вече са тук; питаме базата само дали снимката още е разрешена (HEAD не тегли файла) */
    const ok = await upstream(path, H, "HEAD");
    if (ok && denied(ok.status)) return fail(res, 404);
    outage = !(ok && ok.ok);
    base = Buffer.from(kept.b, "base64"); from = "cache";
  } else {
    const r = await upstream(path, H);
    if (!r || !r.ok) return fail(res, r && denied(r.status) ? 404 : 503);
    const declared = +r.headers.get("content-length") || 0;
    if (declared > MAX_SRC) return fail(res, 413);
    const src = Buffer.from(await r.arrayBuffer());
    if (!src.length || src.length > MAX_SRC) return fail(res, src.length ? 413 : 404);
    try { base = await toWebp(src, BASE_W); if (base.length <= MAX_STORE) await remember(id, { b: base.toString("base64") }, 30 * DAY); }
    catch (e) {
      const t = String(r.headers.get("content-type") || "");
      if (!/^image\/(jpeg|png|webp|avif|gif)\b/.test(t) || src.length > MAX_OUT) return fail(res, 415);
      base = src; type = t;
    }
  }
  let out = base;
  if (width < BASE_W && type === "image/webp") { try { out = await toWebp(base, width); } catch (e) { out = base; } }

  res.statusCode = 200;
  res.setHeader("Content-Type", type);
  res.setHeader("Content-Length", String(out.length));
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Nd-Source", from);
  if (isStaff) res.setHeader("Cache-Control", "private, max-age=" + WEEK + ", immutable");
  else {
    /* едно денонощие – колкото важеше и досегашният подписан адрес; свалена обява спира да дава снимки до ден */
    res.setHeader("Cache-Control", "public, max-age=" + (outage ? 3600 : DAY));
    res.setHeader("Vercel-CDN-Cache-Control", "max-age=" + (outage ? 3600 : DAY));
  }
  res.end(out);
}

/* ---------- адреси за екипа ---------- */
async function readJson(req) {
  if (req.body !== undefined) return typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
  const ch = []; for await (const c of req) ch.push(c);
  return ch.length ? JSON.parse(Buffer.concat(ch).toString("utf8")) : {};
}
const staffSeen = new Map();
async function isStaffToken(token) {
  if (!token) return false;
  const h = crypto.createHash("sha256").update(token).digest("hex"), now = Date.now();
  if (staffSeen.get(h) > now) return true;
  const r = await fetch(SBENV.url() + "/rest/v1/rpc/nd_is_staff", { method: "POST", headers: { apikey: SBENV.anon(), Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: "{}" }).catch(() => null);
  if (!r || !r.ok || (await r.json().catch(() => null)) !== true) return false;
  if (staffSeen.size > 500) staffSeen.clear();
  staffSeen.set(h, now + 5 * 60000);
  return true;
}
async function sign(req, res) {
  const send = (s, b) => { res.statusCode = s; res.setHeader("Content-Type", "application/json; charset=utf-8"); res.setHeader("Cache-Control", "no-store"); res.end(JSON.stringify(b)); };
  const secret = SBENV.serviceRole();
  if (!secret) return send(503, { ok: false, error: "Снимките временно не са достъпни." });
  const auth = String(req.headers.authorization || "");
  if (!(await isStaffToken(auth.startsWith("Bearer ") ? auth.slice(7) : ""))) return send(401, { ok: false, error: "Влезте в CRM." });
  let b; try { b = await readJson(req); } catch (e) { return send(400, { ok: false, error: "Невалидни данни" }); }
  const urls = {};
  for (const raw of (Array.isArray(b.paths) ? b.paths : []).slice(0, 1000)) {
    const p = photoPath(raw);
    if (p && p === raw && STAFF_PHOTO.test(p)) urls[p] = "/img/" + encPath(p) + "?w=" + BASE_W + "&k=" + signPhoto(p, secret);
  }
  return send(200, { ok: true, urls });
}

/* ---------- публикуваните обяви ---------- */
async function listings(req, res) {
  const H = { apikey: SBENV.anon(), Authorization: "Bearer " + SBENV.anon(), "Content-Type": "application/json" };
  const r = await fetch(SBENV.url() + "/rest/v1/rpc/nd_public_listings2", { method: "POST", headers: H, body: "{}", signal: AbortSignal.timeout(20000) }).catch(() => null);
  let rows = r && r.ok ? await r.json().catch(() => null) : null, old = false;
  if (Array.isArray(rows)) {
    const text = JSON.stringify(rows);
    if (rows.length && Buffer.byteLength(text) < 1800 * 1024 && Date.now() - listings.savedAt > 10 * 60000) { listings.savedAt = Date.now(); await remember("listings1", { rows }, 7 * DAY); }
  } else {
    /* базата не отговаря (или квотата е изчерпана): последният добър списък е по-полезен от празна страница */
    const last = await recall("listings1");
    if (last && Array.isArray(last.rows)) { rows = last.rows; old = true; }
  }
  if (!Array.isArray(rows)) return fail(res, 503);
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
  res.setHeader("Vercel-CDN-Cache-Control", old ? "max-age=60" : "max-age=60, stale-while-revalidate=600");
  if (old) res.setHeader("X-Nd-Source", "last-good");
  res.end(JSON.stringify(rows));
}
listings.savedAt = 0;

module.exports = async function handle(req, res) {
  const q = new URL(req.url, "https://imotinadezhda.bg").searchParams;
  if (req.method === "POST" && q.get("img") === "sign") return sign(req, res);
  if (req.method !== "GET" && req.method !== "HEAD") return fail(res, 405);
  if (q.get("pub") === "listings") return listings(req, res);
  if (q.has("img")) return image(req, res);
  return fail(res, 404);
};
Object.assign(module.exports, { photoPath, signPhoto, validPhoto, WIDTHS, _setCache: (c) => { store = c; listings.savedAt = 0; } });
