// /api/onyx-media?u=<адрес> – снимки, звук и файлове, направени от Onyx 7.3 на нашия сървър, през адреса на сайта.
// Браузърът не отваря https://169.58.15.6/… (IP адрес, собствен сертификат), затова сайтът ги взема от сървъра и ги подава
// като свои. Само адреси от сървъра на Onyx (ONYX_API_URL) и само от /api/v1/site-media/ или /api/v1/files/.
"use strict";
const ONYX = require("./_onyx.js");

const MAX_BYTES = 25 * 1048576;
const PATH_OK = /^\/api\/v1\/(site-media|files|media)\/[\w.\-\/]+$/;
const TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", mp4: "video/mp4", webm: "video/webm", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", pdf: "application/pdf" };

function deny(res, status, text) {
  res.statusCode = status;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(text || "");
}
function onyxHost() {
  try { return new URL(String(process.env.ONYX_API_URL || "").trim()).host; } catch (e) { return ""; }
}
function targetOf(req) {
  let u;
  try { u = new URL(new URL(req.url, "https://imotinadezhda.bg").searchParams.get("u") || ""); } catch (e) { return null; }
  const host = onyxHost();
  if (!host || u.host !== host || u.username || u.password || !/^https?:$/.test(u.protocol)) return null;
  if (!PATH_OK.test(u.pathname) || /\.\./.test(u.pathname)) return null;
  u.search = ""; u.hash = "";
  return u;
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") return deny(res, 405, "GET only");
  const target = targetOf(req);
  if (!target) return deny(res, 404, "Not found");
  let r;
  try {
    r = await fetch(target.href, { headers: { Authorization: "Bearer " + String(process.env.ONYX_API_TOKEN || "") }, redirect: "error", signal: AbortSignal.timeout(25000) });
  } catch (e) { return deny(res, 502, "Unavailable"); }
  if (!r.ok) return deny(res, r.status === 404 ? 404 : 502, "Not found");
  const buf = Buffer.from(await r.arrayBuffer());
  if (!buf.length || buf.length > MAX_BYTES) return deny(res, 404, "Not found");
  const ext = (target.pathname.split(".").pop() || "").toLowerCase();
  const mime = TYPES[ext] || String(r.headers.get("content-type") || "application/octet-stream").split(";")[0];
  res.statusCode = 200;
  res.setHeader("Content-Type", mime);
  res.setHeader("Content-Length", String(buf.length));
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method === "HEAD") return res.end();
  res.end(buf);
};
module.exports.targetOf = targetOf;
