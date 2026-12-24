// Public listing/project images through the site origin so Vercel can cache them.
// Browsers no longer download the same Supabase Storage object on every visit
// through a fresh signed URL. Optional later move: set ND_MEDIA_PUBLIC_BASE to
// an R2/custom CDN origin; this handler then stays unused for public pages.
"use strict";

const SBENV = require("./_supabase-env.js");

const WIDTHS = new Set([320, 480, 640, 960, 1280]);
const ALLOW_TTL_MS = 5 * 60 * 1000;
// A photo that was just uploaded is not in the remembered list yet. The list is then read again, at most this often.
const ALLOW_RECHECK_MS = 1000;
// While the database does not answer, the last good list is used, but not for longer than this.
const ALLOW_STALE_MS = 60 * 60 * 1000;
const RPC_TIMEOUT_MS = 8 * 1000;
const LISTING_PHOTO = /^properties\/[^/]+\/photos\/[^/]+$/;
const MAX_BYTES = 15 * 1048576;
const PUBLIC_PROJECT = /^projects\/[^/]+\/public\//;

let allowCache = { at: 0, tried: 0, set: null };
let allowLoading = null;
let sharpLib = undefined;

function env(name) {
  return String(process.env[name] || "").trim();
}
function publicBase() {
  return env("ND_MEDIA_PUBLIC_BASE").replace(/\/$/, "");
}
function originMode() {
  const v = env("ND_MEDIA_ORIGIN").toLowerCase();
  return v === "r2" || v === "cdn" ? v : "supabase";
}
function safePath(input) {
  let p = String(input || "").trim().replace(/^\/+/, "");
  if (/%[0-9a-fA-F]{2}/.test(p)) {
    try { p = decodeURIComponent(p); } catch (e) { return null; }
  }
  if (!p || p.length > 400 || p.split("/").some((part) => part === "." || part === "..") || /[\0\\?#]/.test(p)) return null;
  if (!/^[\w.\-\/]+$/.test(p)) return null;
  return p;
}
function parseWidth(v) {
  const n = Number(v);
  if (!n) return 0;
  return WIDTHS.has(n) ? n : 0;
}
function cacheHeaders(res, extra) {
  res.setHeader("Cache-Control", "public, max-age=604800, s-maxage=31536000, stale-while-revalidate=86400");
  res.setHeader("CDN-Cache-Control", "public, s-maxage=31536000, stale-while-revalidate=86400");
  res.setHeader("Vercel-CDN-Cache-Control", "public, s-maxage=31536000");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (extra) Object.keys(extra).forEach((k) => res.setHeader(k, extra[k]));
}
function deny(res, status, text, seconds) {
  res.statusCode = status;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", status === 404 ? "public, max-age=" + (seconds || 60) : "no-store");
  res.end(text || "");
}
function loadSharp() {
  if (sharpLib !== undefined) return sharpLib;
  try { sharpLib = require("sharp"); } catch (e) { sharpLib = null; }
  return sharpLib;
}
function collectPaths(rows, into) {
  (rows || []).forEach((row) => {
    const r = row && (row.nd_public_listings2 || row.nd_public_listings || row.nd_public_projects || row.nd_public_project || row);
    if (!r || typeof r !== "object") return;
    (r.pics || r.gallery || []).forEach((p) => { if (typeof p === "string") into.add(p); });
    if (typeof r.cover === "string") into.add(r.cover);
    const photo = r.agent && r.agent.photo;
    if (typeof photo === "string") into.add(photo);
  });
}
async function rpc(name, body) {
  const url = SBENV.url();
  const key = SBENV.anon();
  const r = await fetch(url + "/rest/v1/rpc/" + name, {
    method: "POST",
    headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify(body || {}),
    signal: AbortSignal.timeout(RPC_TIMEOUT_MS)
  });
  if (!r.ok) throw new Error(name + " answered " + r.status);
  const j = await r.json();
  return Array.isArray(j) ? j : (j ? [j] : []);
}
async function loadAllowed() {
  const set = new Set();
  const listings = await rpc("nd_public_listings2").catch(() => rpc("nd_public_listings")).catch(() => null);
  const now = Date.now();
  if (!listings) {
    // The database did not answer: keep the last good list for a while and ask again soon.
    if (!allowCache.set || now - allowCache.at > ALLOW_STALE_MS) throw new Error("public listings unavailable");
    allowCache = { at: allowCache.at, tried: now, set: allowCache.set };
    return allowCache.set;
  }
  collectPaths(listings, set);
  const projects = await rpc("nd_public_projects").catch(() => null);
  if (projects) collectPaths(projects, set);
  allowCache = { at: now, tried: Date.now(), set };
  return set;
}
async function isAllowed(path) {
  const now = Date.now();
  const fresh = allowCache.set && now - allowCache.at < ALLOW_TTL_MS;
  if (fresh && allowCache.set.has(path)) return true;
  const wait = allowCache.set ? allowCache.tried + ALLOW_RECHECK_MS - now : 0;
  if (wait > 0) {
    if (allowCache.set.has(path)) return true;
    // The list was read a moment ago. A new listing photo waits for the next read, or its "not found" would be remembered for a minute.
    if (!LISTING_PHOTO.test(path)) return false;
  }
  // Everyone who waits shares one read.
  if (!allowLoading) allowLoading = new Promise((done) => setTimeout(done, Math.max(0, wait))).then(loadAllowed).finally(() => { allowLoading = null; });
  return (await allowLoading).has(path);
}
async function downloadObject(path) {
  const url = SBENV.url();
  const enc = path.split("/").map(encodeURIComponent).join("/");
  const sr = SBENV.serviceRole();
  if (sr) {
    const r = await fetch(url + "/storage/v1/object/nd-files/" + enc, {
      headers: { apikey: sr, Authorization: "Bearer " + sr }
    }).catch(() => null);
    if (r && r.ok) return r;
  }
  const anon = SBENV.anon();
  const signed = await fetch(url + "/storage/v1/object/sign/nd-files/" + enc, {
    method: "POST",
    headers: { apikey: anon, Authorization: "Bearer " + anon, "Content-Type": "application/json" },
    body: JSON.stringify({ expiresIn: 60 })
  }).catch(() => null);
  const j = signed && signed.ok ? await signed.json().catch(() => ({})) : {};
  const su = j.signedURL || j.signedUrl;
  if (!su) return null;
  const abs = /^https?:/.test(su) ? su : url + "/storage/v1" + (su.startsWith("/") ? "" : "/") + su;
  return fetch(abs).catch(() => null);
}
function isImage(mime, path) {
  return /^image\/(jpeg|jpg|png|webp|gif)$/i.test(mime || "") || /\.(jpe?g|png|webp|gif)$/i.test(path);
}
async function transform(buf, mime, path, width) {
  if (!width || !isImage(mime, path)) return { buf, mime: mime || "application/octet-stream" };
  const sharp = loadSharp();
  if (!sharp) return { buf, mime: mime || "application/octet-stream" };
  try {
    const out = await sharp(buf, { failOn: "none" }).rotate().resize({ width, height: width, fit: "inside", withoutEnlargement: true }).webp({ quality: width <= 480 ? 72 : 78 }).toBuffer();
    return { buf: out, mime: "image/webp" };
  } catch (e) {
    return { buf, mime: mime || "application/octet-stream" };
  }
}
function requestPath(req) {
  const u = new URL(req.url, "https://imotinadezhda.bg");
  let p = u.searchParams.get("p") || "";
  let w = u.searchParams.get("w") || "";
  const m = u.pathname.match(/^\/(?:api\/)?media\/(\d{3,4})\/(.+)$/);
  if (m) { w = w || m[1]; p = p || m[2]; }
  return { path: safePath(p), width: parseWidth(w), raw: p };
}

async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") return deny(res, 405, "GET only");
  if (originMode() !== "supabase" && publicBase()) {
    const q = requestPath(req);
    if (!q.path) return deny(res, 404, "Not found");
    res.statusCode = 302;
    res.setHeader("Location", publicBase() + "/" + q.path.split("/").map(encodeURIComponent).join("/") + (q.width ? "?w=" + q.width : ""));
    cacheHeaders(res);
    return res.end();
  }
  const q = requestPath(req);
  if (!q.path) return deny(res, 404, "Not found");
  try {
    if (!PUBLIC_PROJECT.test(q.path) && !(await isAllowed(q.path))) return deny(res, 404, "Not found");
    const obj = await downloadObject(q.path);
    // A file the storage cannot give right now must appear soon after it is back, so this answer is remembered only briefly.
    if (!obj || !obj.ok) return deny(res, obj && obj.status === 402 ? 503 : 404, "Not found", 5);
    const buf = Buffer.from(await obj.arrayBuffer());
    if (!buf.length || buf.length > MAX_BYTES) return deny(res, 404, "Not found");
    const mime = String(obj.headers.get("content-type") || "").split(";")[0] || "application/octet-stream";
    const out = await transform(buf, mime, q.path, q.width);
    res.statusCode = 200;
    cacheHeaders(res, { "Content-Type": out.mime, "Content-Length": String(out.buf.length) });
    if (req.method === "HEAD") return res.end();
    res.end(out.buf);
  } catch (e) {
    deny(res, 502, "Unavailable");
  }
}

module.exports = handler;
module.exports.safePath = safePath;
module.exports.parseWidth = parseWidth;
module.exports.publicBase = publicBase;
module.exports.originMode = originMode;
module.exports._resetAllowCache = () => { allowCache = { at: 0, tried: 0, set: null }; allowLoading = null; };
