// /sm/<име>.<вид> (rewrite → /api/tools?srvfile=…, без нова функция) – готов файл от нашия сървър (Onyx site-media) през адреса на сайта,
// за да се отваря, сваля и показва направо в чата. Имената са дълги и случайни; друг адрес не може да се поиска.
"use strict";
const ONYX = require("./_onyx.js"), STORE = require("./_storage-access.js");
module.exports = async (req, res) => {
  const u = new URL(req.url, "https://imotinadezhda.bg"), name = String(u.searchParams.get("srvfile") || "");
  const fail = (s, t) => { res.statusCode = s; res.setHeader("Content-Type", "text/plain; charset=utf-8"); res.setHeader("Cache-Control", "no-store"); res.end(t); };
  const r = await ONYX.media(name).catch(() => null);
  if (!r || !r.ok) return fail(r && r.status === 404 ? 404 : 502, "Файлът вече не е на сървъра. Поискайте го отново в чата.");
  const buf = Buffer.from(await r.arrayBuffer());
  if (!buf.length || buf.length > 40 * 1048576) return fail(404, "Файлът не е достъпен.");
  const mime = STORE.mimeFromName(name);
  res.statusCode = 200;
  res.setHeader("Content-Type", mime && !/html|svg|xml$/i.test(mime) ? mime : "application/octet-stream");
  res.setHeader("Content-Length", String(buf.length));
  res.setHeader("Content-Disposition", STORE.contentDisposition(String(u.searchParams.get("name") || name).slice(0, 120), u.searchParams.get("dl") === "1"));
  res.setHeader("Cache-Control", "private, max-age=3600");
  res.setHeader("X-Content-Type-Options", "nosniff"); res.setHeader("X-Robots-Tag", "noindex");
  res.end(buf);
};
