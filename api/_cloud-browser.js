const SBENV = require("./_supabase-env.js");
// Облачният браузър на Дот („Компютърът на Дот“) – истински Chromium в облака на сайта, без външни услуги и без npm пакети.
// Работи в /api/voice?fn=browser (лимитът на Hobby плана е 12 функции – затова не е отделна функция).
//  - Chromium за сървъри (MIT, github.com/Sparticuz/chromium) се сваля веднъж в /tmp на топлия сървър (~66 MB, под секунда).
//  - Управлява се по Chrome DevTools Protocol през вградения WebSocket на Node – клик, писане, клавиши, превъртане, снимка на екрана.
//  - Агент: модел гледа снимката и списъка с бутони/полета и избира следващата стъпка. Всяко изпращане, плащане, публикуване,
//    изтриване или вход спира с „confirm“/„login“ – служителят решава (карта за одобрение / частна форма за вход).
//  - Сесиите на сайтовете (бисквитки + адрес) се връщат на клиента само криптирани (AES-256-GCM, ключ от сървъра, вързан за служителя).
// Само служители (Bearer токен от CRM + nd_is_staff). Само публични http(s) адреси – вътрешни мрежи и localhost са забранени.
"use strict";
const fs = require("fs"), path = require("path"), zlib = require("zlib"), cp = require("child_process"), crypto = require("crypto"), dns = require("dns").promises, net = require("net");

const SB_URL = SBENV.url();
const SB_KEY = SBENV.anon();
const VER = /^\d+\.\d+\.\d+$/.test(process.env.CLOUD_BROWSER_CHROMIUM || "") ? process.env.CLOUD_BROWSER_CHROMIUM : "143.0.0";
const PACK = "https://github.com/Sparticuz/chromium/releases/download/v" + VER + "/chromium-v" + VER + "-pack.x64.tar";
const DIR = process.env.CLOUD_BROWSER_DIR || "/tmp/ted-chromium";
const BUDGET_MS = 42000, MAX_STEPS = 8, IDLE_MS = 10 * 60000;
const UA_DESK = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const UA_PHONE = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";
const VIEW = { phone: { width: 412, height: 800, mobile: true, ua: UA_PHONE }, desktop: { width: 1280, height: 800, mobile: false, ua: UA_DESK } };

/* ---------------- помощни ---------------- */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function send(res, status, body) { res.statusCode = status; res.setHeader("Content-Type", "application/json; charset=utf-8"); res.setHeader("Cache-Control", "no-store"); res.end(JSON.stringify(body)); }
async function readBody(req) {
  if (req.body !== undefined) return typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > 200000) throw new Error("Заявката е твърде голяма"); chunks.push(c); }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
}
async function staffOf(token) {
  if (!token) return null;
  const u = await fetch(SB_URL + "/auth/v1/user", { headers: { apikey: SB_KEY, Authorization: "Bearer " + token } });
  if (!u.ok) return null;
  const user = await u.json();
  const r = await fetch(SB_URL + "/rest/v1/rpc/nd_is_staff", { method: "POST", headers: { apikey: SB_KEY, Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: "{}" });
  return r.ok && (await r.json()) === true ? user : null;
}

/* ---------------- безопасни адреси (без вътрешни мрежи) ---------------- */
function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const p = ip.split(".").map(Number);
    return p[0] === 10 || p[0] === 127 || p[0] === 0 || (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127) || p[0] >= 224;
  }
  const s = ip.toLowerCase();
  if (s.startsWith("::ffff:")) return privateIp(s.slice(7));
  return s === "::1" || s === "::" || /^f[cd]/.test(s) || /^fe[89ab]/.test(s);
}
async function publicUrl(raw) {
  let u;
  try { u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(String(raw || "").trim()) ? String(raw).trim() : "https://" + String(raw || "").trim()); } catch (e) { return null; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null;
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!host || /^(localhost|metadata\.google\.internal)$/i.test(host) || /\.(local|internal|localhost)$/i.test(host)) return null;
  if (net.isIP(host)) return privateIp(host) ? null : u.href;
  try { const all = await dns.lookup(host, { all: true }); if (!all.length || all.some((a) => privateIp(a.address))) return null; } catch (e) { return null; }
  return u.href;
}

/* ---------------- криптирана сесия (бисквитки + адрес) ---------------- */
function sessKey(userId) {
  const base = process.env.CLOUD_BROWSER_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || "";
  if (!base) return null;
  return crypto.createHash("sha256").update("ted-cloud-browser|" + base + "|" + userId).digest();
}
function seal(userId, obj) {
  const k = sessKey(userId); if (!k) return null;
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", k, iv);
  const data = Buffer.concat([c.update(zlib.gzipSync(Buffer.from(JSON.stringify(obj)))), c.final()]);
  return "v1." + Buffer.concat([iv, c.getAuthTag(), data]).toString("base64url");
}
function unseal(userId, blob) {
  try {
    const k = sessKey(userId); if (!k || typeof blob !== "string" || !blob.startsWith("v1.") || blob.length > 600000) return null;
    const b = Buffer.from(blob.slice(3), "base64url"), d = crypto.createDecipheriv("aes-256-gcm", k, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(b.subarray(28)), d.final()])).toString("utf8"));
  } catch (e) { return null; }
}

/* ---------------- Chromium: сваляне и разархивиране без пакети ---------------- */
function untar(buf, onFile) {
  let off = 0, longName = null;
  while (off + 512 <= buf.length) {
    const h = buf.subarray(off, off + 512);
    if (h.every((x) => x === 0)) break;
    const str = (a, b) => h.subarray(a, b).toString("utf8").replace(/\0.*$/s, "");
    let name = str(0, 100); const prefix = str(345, 500);
    if (prefix && h.subarray(257, 262).toString() === "ustar") name = prefix + "/" + name;
    const size = parseInt(str(124, 136).trim() || "0", 8) || 0, type = String.fromCharCode(h[156] || 48), link = str(157, 257);
    const mode = parseInt(str(100, 108).trim() || "644", 8);
    const data = buf.subarray(off + 512, off + 512 + size);
    if (type === "L") longName = data.toString("utf8").replace(/\0.*$/s, "");
    else if (type !== "x" && type !== "g") { onFile({ name: longName || name, type, data, link, mode }); longName = null; }
    off += 512 + Math.ceil(size / 512) * 512;
  }
}
function safeJoin(root, name) {
  const p = path.resolve(root, name.replace(/^\/+/, ""));
  if (p !== root && !p.startsWith(root + path.sep)) throw new Error("Невалиден път в архива");
  return p;
}
function extractTo(root, tarBuf) {
  untar(tarBuf, (f) => {
    const p = safeJoin(root, f.name);
    if (f.type === "5") fs.mkdirSync(p, { recursive: true });
    else if (f.type === "2") { fs.mkdirSync(path.dirname(p), { recursive: true }); try { fs.unlinkSync(p); } catch (e) {} if (!path.isAbsolute(f.link)) fs.symlinkSync(f.link, p); }
    else if (f.type === "0" || f.type === "\0" || f.type === "7") { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, f.data, { mode: f.mode & 0o777 || 0o644 }); }
  });
}
let installing = null;
async function ensureChromium() {
  if (process.env.CLOUD_BROWSER_EXEC) return process.env.CLOUD_BROWSER_EXEC;
  const exe = path.join(DIR, "chromium");
  if (fs.existsSync(exe) && fs.existsSync(path.join(DIR, ".ok"))) return exe;
  if (!installing) installing = (async () => {
    fs.mkdirSync(DIR, { recursive: true });
    const r = await fetch(PACK, { redirect: "follow", signal: AbortSignal.timeout(25000) });
    if (!r.ok) throw new Error("Облачният браузър не можа да се изтегли (" + r.status + ")");
    const pack = Buffer.from(await r.arrayBuffer());
    untar(pack, (f) => {
      if (f.type !== "0" && f.type !== "\0") return;
      const base = path.basename(f.name);
      const raw = zlib.brotliDecompressSync(f.data);
      if (base === "chromium.br") fs.writeFileSync(exe, raw, { mode: 0o755 });
      else if (/\.tar\.br$/.test(base)) extractTo(DIR, raw);
    });
    /* шрифтовете от пакета (Open Sans – и кирилица) в нашата папка */
    fs.writeFileSync(path.join(DIR, "fonts.conf"), '<?xml version="1.0"?>\n<!DOCTYPE fontconfig SYSTEM "fonts.dtd">\n<fontconfig><dir>' + path.join(DIR, "fonts") + '</dir><dir>/tmp/fonts</dir><cachedir>/tmp/fonts-cache/</cachedir><config></config></fontconfig>\n');
    fs.writeFileSync(path.join(DIR, ".ok"), VER);
    return exe;
  })().finally(() => { installing = null; });
  return installing;
}
const ARGS = ["--allow-pre-commit-input", "--disable-background-networking", "--disable-background-timer-throttling", "--disable-backgrounding-occluded-windows", "--disable-breakpad",
  "--disable-client-side-phishing-detection", "--disable-component-extensions-with-background-pages", "--disable-component-update", "--disable-default-apps", "--disable-dev-shm-usage",
  "--disable-extensions", "--disable-hang-monitor", "--disable-ipc-flooding-protection", "--disable-popup-blocking", "--disable-prompt-on-repost", "--disable-renderer-backgrounding",
  "--disable-sync", "--force-color-profile=srgb", "--metrics-recording-only", "--no-first-run", "--password-store=basic", "--use-mock-keychain", "--disable-domain-reliability",
  "--disable-print-preview", "--disable-speech-api", "--disk-cache-size=33554432", "--mute-audio", "--no-default-browser-check", "--no-pings", "--font-render-hinting=none",
  "--disable-features=Translate,BackForwardCache,AcceptCHFrame,MediaRouter,OptimizationHints,AudioServiceOutOfProcess", "--hide-scrollbars", "--ignore-gpu-blocklist",
  "--in-process-gpu", "--use-gl=angle", "--use-angle=swiftshader", "--disable-setuid-sandbox", "--no-sandbox", "--no-zygote", "--lang=bg-BG"];

/* ---------------- CDP клиент върху вградения WebSocket ---------------- */
class Cdp {
  constructor(url) { this.url = url; this.id = 0; this.wait = new Map(); this.subs = new Set(); }
  open() {
    return new Promise((ok, bad) => {
      const ws = new WebSocket(this.url); this.ws = ws;
      const t = setTimeout(() => bad(new Error("Браузърът не отговори")), 10000);
      ws.onopen = () => { clearTimeout(t); ok(this); };
      ws.onerror = () => { clearTimeout(t); bad(new Error("Връзката с браузъра прекъсна")); };
      ws.onclose = () => { this.closed = true; for (const w of this.wait.values()) w.bad(new Error("Браузърът се затвори")); this.wait.clear(); };
      ws.onmessage = (ev) => {
        let m; try { m = JSON.parse(typeof ev.data === "string" ? ev.data : Buffer.from(ev.data).toString("utf8")); } catch (e) { return; }
        if (m.id && this.wait.has(m.id)) { const w = this.wait.get(m.id); this.wait.delete(m.id); m.error ? w.bad(new Error(m.error.message || "CDP")) : w.ok(m.result || {}); }
        else if (m.method) for (const s of this.subs) s(m);
      };
    });
  }
  call(method, params, sessionId, ms) {
    if (this.closed) return Promise.reject(new Error("Браузърът е затворен"));
    const id = ++this.id;
    return new Promise((ok, bad) => {
      const t = setTimeout(() => { this.wait.delete(id); bad(new Error("Браузърът не отговори навреме (" + method + ")")); }, ms || 15000);
      this.wait.set(id, { ok: (v) => { clearTimeout(t); ok(v); }, bad: (e) => { clearTimeout(t); bad(e); } });
      this.ws.send(JSON.stringify(Object.assign({ id, method, params: params || {} }, sessionId ? { sessionId } : {})));
    });
  }
  once(pred, ms) {
    return new Promise((ok) => { const f = (m) => { if (pred(m)) { this.subs.delete(f); clearTimeout(t); ok(m); } }; const t = setTimeout(() => { this.subs.delete(f); ok(null); }, ms); this.subs.add(f); });
  }
}

let browser = null; // { proc, cdp }
async function getBrowser() {
  if (browser && !browser.cdp.closed && browser.proc.exitCode === null) return browser;
  const exe = await ensureChromium();
  const env = Object.assign({}, process.env);
  if (!process.env.CLOUD_BROWSER_EXEC) { env.LD_LIBRARY_PATH = [path.join(DIR, "lib"), path.join(DIR, "al2023", "lib"), DIR, env.LD_LIBRARY_PATH || ""].filter(Boolean).join(":"); env.FONTCONFIG_PATH = DIR; }
  /* нов профил при всяко стартиране (след срив старият остава заключен); предишните се трият */
  for (const d of fs.readdirSync("/tmp")) if (/^ted-chrome-/.test(d)) try { fs.rmSync(path.join("/tmp", d), { recursive: true, force: true }); } catch (e) {}
  const prof = fs.mkdtempSync(path.join("/tmp", "ted-chrome-"));
  /* --in-process-gpu е за сървърния Chromium (--single-process); обикновеният Chrome пада с него */
  const args = ARGS.filter((a) => !(process.env.CLOUD_BROWSER_EXEC && a === "--in-process-gpu")).concat(["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + prof, "--window-size=1280,800", "about:blank"]);
  if (!process.env.CLOUD_BROWSER_EXEC) args.splice(args.indexOf("--headless=new"), 1, "--headless=shell", "--single-process");
  const proc = cp.spawn(exe, args, { env, stdio: ["ignore", "ignore", "pipe"] });
  const wsUrl = await new Promise((ok, bad) => {
    let err = ""; const t = setTimeout(() => bad(new Error("Облачният браузър не стартира навреме")), 20000);
    proc.stderr.on("data", (d) => { err += d.toString(); const m = /DevTools listening on (ws:\/\/\S+)/.exec(err); if (m) { clearTimeout(t); ok(m[1]); } if (err.length > 20000) err = err.slice(-5000); });
    proc.on("exit", (c) => { clearTimeout(t); bad(new Error("Облачният браузър спря (" + c + "): " + err.replace(/\s+/g, " ").slice(-300))); });
  });
  const cdp = await new Cdp(wsUrl).open();
  browser = { proc, cdp };
  proc.on("exit", () => { if (browser && browser.proc === proc) browser = null; });
  return browser;
}

/* ---------------- страница на служителя (запазва се, докато сървърът е топъл) ---------------- */
const pages = new Map(); // userId → { ctx, target, sid, device, last }
setInterval(() => { const now = Date.now(); for (const [k, p] of pages) if (now - p.last > IDLE_MS) closePage(k).catch(() => {}); }, 60000).unref();
async function closePage(userId) {
  const p = pages.get(userId); pages.delete(userId);
  if (p && browser) await browser.cdp.call("Target.disposeBrowserContext", { browserContextId: p.ctx }).catch(() => {});
}
async function openPage(userId, device, saved) {
  const b = await getBrowser();
  let p = pages.get(userId);
  if (p && p.device !== device) { await closePage(userId); p = null; }
  if (p) {
    const alive = await b.cdp.call("Runtime.evaluate", { expression: "1", returnByValue: true }, p.sid, 4000).then(() => true).catch(() => false);
    if (!alive) { await closePage(userId); p = null; }
  }
  if (!p) {
    const { browserContextId: ctx } = await b.cdp.call("Target.createBrowserContext", { disposeOnDetach: false });
    const { targetId: target } = await b.cdp.call("Target.createTarget", { url: "about:blank", browserContextId: ctx });
    const { sessionId: sid } = await b.cdp.call("Target.attachToTarget", { targetId: target, flatten: true });
    p = { ctx, target, sid, device, last: Date.now(), fresh: true };
    pages.set(userId, p);
    const v = VIEW[device] || VIEW.phone;
    await Promise.all([
      b.cdp.call("Page.enable", {}, sid), b.cdp.call("Network.enable", {}, sid), b.cdp.call("Runtime.enable", {}, sid),
      b.cdp.call("Emulation.setDeviceMetricsOverride", { width: v.width, height: v.height, deviceScaleFactor: 1, mobile: v.mobile }, sid),
      b.cdp.call("Emulation.setTouchEmulationEnabled", { enabled: v.mobile }, sid),
      b.cdp.call("Network.setUserAgentOverride", { userAgent: v.ua, acceptLanguage: "bg-BG,bg;q=0.9,en;q=0.8" }, sid),
      b.cdp.call("Emulation.setTimezoneOverride", { timezoneId: "Europe/Sofia" }, sid).catch(() => {}),
      b.cdp.call("Page.setDownloadBehavior", { behavior: "deny" }, sid).catch(() => {}),
    ]);
    /* всяка навигация на цялата страница минава през проверката за вътрешни адреси */
    await b.cdp.call("Fetch.enable", { patterns: [{ resourceType: "Document", requestStage: "Request" }] }, sid);
    b.cdp.subs.add(async (m) => {
      if (m.method !== "Fetch.requestPaused" || m.sessionId !== sid) return;
      const ok = /^(data|about|blob):/i.test(m.params.request.url) || (await publicUrl(m.params.request.url));
      b.cdp.call(ok ? "Fetch.continueRequest" : "Fetch.failRequest", ok ? { requestId: m.params.requestId } : { requestId: m.params.requestId, errorReason: "AccessDenied" }, sid).catch(() => {});
    });
    if (saved && Array.isArray(saved.cookies) && saved.cookies.length) await b.cdp.call("Storage.setCookies", { cookies: saved.cookies.slice(0, 800), browserContextId: ctx }).catch(() => {});
    if (saved && saved.url) { const u = await publicUrl(saved.url); if (u) await navigate(p, u); }
  }
  p.last = Date.now();
  return p;
}
async function navigate(p, url) {
  const c = browser.cdp;
  const loaded = c.once((m) => m.sessionId === p.sid && m.method === "Page.loadEventFired", 15000);
  const r = await c.call("Page.navigate", { url }, p.sid, 20000);
  if (r.errorText) throw new Error(r.errorText === "net::ERR_ACCESS_DENIED" ? "Този адрес е забранен (вътрешна мрежа)" : "Страницата не се отвори: " + r.errorText);
  await loaded; await sleep(400);
}
async function settle(p, ms) {
  const c = browser.cdp;
  const nav = await c.once((m) => m.sessionId === p.sid && (m.method === "Page.frameStartedLoading" || m.method === "Page.frameRequestedNavigation"), ms || 700);
  if (nav) await c.once((m) => m.sessionId === p.sid && m.method === "Page.loadEventFired", 12000);
  await sleep(250);
}

/* ---------------- снимка, елементи, текст ---------------- */
const MAP_JS = `(() => {
  const out = []; let i = 0; const W = innerWidth, H = innerHeight;
  document.querySelectorAll('[data-ted-i]').forEach((e) => e.removeAttribute('data-ted-i'));
  const sel = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=checkbox],[role=tab],[role=menuitem],[role=option],[contenteditable=""],[contenteditable=true],[onclick],label[for]';
  for (const e of document.querySelectorAll(sel)) {
    const r = e.getBoundingClientRect(); if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.right < 0 || r.top > H || r.left > W) continue;
    const st = getComputedStyle(e); if (st.visibility === 'hidden' || st.display === 'none' || +st.opacity === 0) continue;
    const t = (e.getAttribute('aria-label') || e.innerText || e.value || e.getAttribute('placeholder') || e.getAttribute('title') || e.getAttribute('alt') || e.getAttribute('name') || '').replace(/\\s+/g, ' ').trim().slice(0, 80);
    e.setAttribute('data-ted-i', i);
    out.push({ i, tag: e.tagName.toLowerCase(), type: (e.getAttribute('type') || '').toLowerCase(), text: t, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), w: Math.round(r.width), h: Math.round(r.height) });
    if (++i >= 120) break;
  }
  return { title: document.title, url: location.href, els: out, text: (document.body ? document.body.innerText : '').replace(/[ \\t]+/g, ' ').replace(/\\n\\s*\\n+/g, '\\n').slice(0, 5000), sy: Math.round(scrollY), sh: Math.round(document.documentElement.scrollHeight) };
})()`;
async function look(p, withMap) {
  const c = browser.cdp;
  const shot = await c.call("Page.captureScreenshot", { format: "jpeg", quality: 62, captureBeyondViewport: false }, p.sid, 15000);
  let map = null;
  if (withMap !== false) { const r = await c.call("Runtime.evaluate", { expression: MAP_JS, returnByValue: true }, p.sid, 8000).catch(() => null); map = r && r.result ? r.result.value : null; }
  if (!map) { const r = await c.call("Runtime.evaluate", { expression: "({title:document.title,url:location.href})", returnByValue: true }, p.sid, 4000).catch(() => null); map = (r && r.result && r.result.value) || { title: "", url: "" }; }
  const v = VIEW[p.device] || VIEW.phone;
  return { shot: "data:image/jpeg;base64," + shot.data, w: v.width, h: v.height, url: map.url, title: map.title, els: map.els || [], text: map.text || "", sy: map.sy || 0, sh: map.sh || 0 };
}
async function saveState(userId, p) {
  const c = browser.cdp;
  const ck = await c.call("Storage.getCookies", { browserContextId: p.ctx }).catch(() => ({ cookies: [] }));
  const u = await c.call("Runtime.evaluate", { expression: "location.href", returnByValue: true }, p.sid, 4000).catch(() => null);
  const url = u && u.result ? u.result.value : "";
  const cookies = (ck.cookies || []).slice(0, 800).map((k) => { const o = { name: k.name, value: k.value, domain: k.domain, path: k.path, secure: k.secure, httpOnly: k.httpOnly }; if (k.sameSite) o.sameSite = k.sameSite; if (k.expires > 0) o.expires = k.expires; return o; });
  return seal(userId, { url: /^https?:/.test(url) ? url : "", cookies, at: Date.now() });
}

/* ---------------- действия ---------------- */
const KEYS = { Enter: [13, "Enter", "\r"], Tab: [9, "Tab", ""], Backspace: [8, "Backspace", ""], Escape: [27, "Escape", ""], ArrowDown: [40, "ArrowDown", ""], ArrowUp: [38, "ArrowUp", ""], PageDown: [34, "PageDown", ""], PageUp: [33, "PageUp", ""] };
async function click(p, x, y) {
  const c = browser.cdp, s = p.sid;
  x = Math.max(0, Math.round(Number(x) || 0)); y = Math.max(0, Math.round(Number(y) || 0));
  await c.call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }, s);
  await c.call("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 }, s);
  await c.call("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 }, s);
  await settle(p);
}
async function focusEl(p, i) {
  const r = await browser.cdp.call("Runtime.evaluate", { expression: `(() => { const e = document.querySelector('[data-ted-i="${Number(i) | 0}"]'); if (!e) return null; e.scrollIntoView({block:'center'}); const r = e.getBoundingClientRect(); return { x: Math.round(r.left + r.width/2), y: Math.round(r.top + r.height/2) }; })()`, returnByValue: true }, p.sid);
  return r && r.result ? r.result.value : null;
}
async function typeText(p, text) { await browser.cdp.call("Input.insertText", { text: String(text || "").slice(0, 4000) }, p.sid); await sleep(150); }
async function clearField(p) {
  await browser.cdp.call("Runtime.evaluate", { expression: "(() => { const e = document.activeElement; if (e && 'value' in e) { e.select && e.select(); } else document.execCommand('selectAll'); })()" }, p.sid).catch(() => {});
}
async function key(p, k) {
  const d = KEYS[k] || KEYS.Enter, c = browser.cdp;
  await c.call("Input.dispatchKeyEvent", { type: "keyDown", key: d[1], code: d[1], windowsVirtualKeyCode: d[0], text: d[2] || undefined }, p.sid);
  await c.call("Input.dispatchKeyEvent", { type: "keyUp", key: d[1], code: d[1], windowsVirtualKeyCode: d[0] }, p.sid);
  await settle(p);
}
async function scroll(p, dy) {
  const v = VIEW[p.device] || VIEW.phone;
  await browser.cdp.call("Input.dispatchMouseEvent", { type: "mouseWheel", x: Math.round(v.width / 2), y: Math.round(v.height / 2), deltaX: 0, deltaY: Math.max(-4000, Math.min(4000, Number(dy) || 600)) }, p.sid);
  await sleep(350);
}
async function back(p) { await browser.cdp.call("Runtime.evaluate", { expression: "history.back()" }, p.sid).catch(() => {}); await settle(p, 1200); }

async function doAction(p, a) {
  const kind = a.action;
  if (kind === "goto") { const u = await publicUrl(a.url); if (!u) throw new Error("Невалиден или забранен адрес"); await navigate(p, u); return; }
  if (kind === "click") { if (a.i != null && a.x == null) { const pt = await focusEl(p, a.i); if (!pt) throw new Error("Елементът вече не е на екрана"); await click(p, pt.x, pt.y); } else await click(p, a.x, a.y); return; }
  if (kind === "type") { if (a.i != null) { const pt = await focusEl(p, a.i); if (pt) await click(p, pt.x, pt.y); if (a.clear !== false) await clearField(p); } await typeText(p, a.text); if (a.enter) await key(p, "Enter"); return; }
  if (kind === "key") return key(p, a.key);
  if (kind === "scroll") return scroll(p, a.dy);
  if (kind === "back") return back(p);
  if (kind === "wait") return sleep(Math.min(5000, Number(a.ms) || 1500));
  throw new Error("Непознато действие");
}

/* ---------------- агентът (модел избира следващата стъпка) ---------------- */
const AGENT_SYS = "Ти управляваш облачния браузър на „Дот“ – агента на Тед („Имоти Надежда“). Получаваш задача, снимка на екрана и номериран списък с бутони/полета/линкове. " +
  "Върни САМО JSON: {\"say\":\"едно кратко изречение на български какво правиш\",\"action\":\"goto|click|type|key|scroll|back|wait|done|confirm|login|ask\",\"i\":номер,\"url\":\"…\",\"text\":\"…\",\"enter\":true|false,\"key\":\"Enter|Tab|Escape|PageDown\",\"dy\":700,\"answer\":\"…\",\"fields\":[{\"i\":номер,\"label\":\"Имейл|Парола|Код\",\"secret\":true}],\"submit\":номер}. " +
  "Правила: 1) Една стъпка наведнъж. За търсене предпочитай директен адрес (goto), напр. https://www.google.com/search?q=… или сайта на обявата. 2) Когато задачата е изпълнена или имаш отговора – action=\"done\" и пълен отговор в answer (на български, с конкретни данни и адреса на източника). " +
  "3) ПРЕДИ всяко изпращане на формуляр/съобщение/имейл, покупка, плащане, резервация, публикуване, изтриване, абонамент или регистрация – action=\"confirm\", в answer опиши точно какво ще се случи, а в i – бутона, който ще натиснеш. Не натискай такъв бутон без одобрение. " +
  "4) Ако страницата иска вход (имейл/парола/код) – action=\"login\" с fields (номерата на полетата) и submit (бутона за вход). НИКОГА не пиши пароли сам и не ги измисляй. 5) Ако нещо не е ясно или трябва решение на човека – action=\"ask\" с въпроса в answer. " +
  "6) Не заобикаляй CAPTCHA, пейуол или защити – тогава action=\"ask\" и кажи, че служителят може да поеме управлението. 7) Бисквитки/банери – затвори ги с „Приемам/Отказ“ само ако пречат. 8) Не измисляй данни – само каквото виждаш на страницата.";
function stepLine(s) { return "- " + s.action + (s.i != null ? " #" + s.i : "") + (s.url ? " " + s.url : "") + (s.text && s.action === "type" ? " „" + String(s.text).slice(0, 60) + "“" : "") + (s.say ? " (" + s.say + ")" : ""); }
async function decide(goal, history, view, behavior) {
  const GEM = require("./_gem.js");
  const els = view.els.map((e) => "#" + e.i + " " + e.tag + (e.type ? "[" + e.type + "]" : "") + " „" + e.text + "“").join("\n");
  const prompt = "ЗАДАЧА: " + goal + (behavior ? "\nПОВЕДЕНИЕ, ЗАДАДЕНО ОТ СЛУЖИТЕЛЯ: " + String(behavior).slice(0, 800) : "") +
    "\n\nДОСЕГА:\n" + (history.length ? history.slice(-14).map(stepLine).join("\n") : "(начало)") +
    "\n\nСТРАНИЦА: " + (view.url || "about:blank") + " · „" + (view.title || "") + "“ · превъртяно " + view.sy + "/" + view.sh + " px" +
    "\n\nЕЛЕМЕНТИ НА ЕКРАНА:\n" + (els || "(няма)") + "\n\nТЕКСТ (откъс):\n" + view.text.slice(0, 3500);
  const r = await GEM.generate({ system: AGENT_SYS, parts: [{ text: prompt }, { inline_data: { mime_type: "image/jpeg", data: view.shot.split(",")[1] } }], json: true, temperature: 0.2, kind: "chat", budgetMs: 22000 });
  const d = r.data || {};
  return { say: String(d.say || "").slice(0, 200), action: String(d.action || "ask"), i: d.i != null && d.i !== "" ? Number(d.i) : null, url: d.url ? String(d.url) : "", text: d.text != null ? String(d.text) : "", enter: !!d.enter, key: d.key ? String(d.key) : "", dy: Number(d.dy) || 700, answer: String(d.answer || "").slice(0, 6000), fields: Array.isArray(d.fields) ? d.fields.slice(0, 6) : [], submit: d.submit != null ? Number(d.submit) : null, model: r.model };
}

function pub(view) { return { shot: view.shot, w: view.w, h: view.h, url: view.url, title: view.title }; }
async function runAgent(userId, p, b, t0) {
  const goal = String(b.goal || "").slice(0, 2000);
  if (!goal) throw new Error("Няма задача");
  const history = Array.isArray(b.history) ? b.history.slice(-30).map((s) => ({ action: String(s.action || ""), i: s.i, url: s.url, text: s.action === "type" ? s.text : "", say: s.say })) : [];
  const steps = [];
  /* одобрено действие от картата (confirm) – изпълнява се точно то, без нов избор */
  if (b.approved && b.approved.action) {
    const a = { action: "click", i: b.approved.i != null ? Number(b.approved.i) : null, x: b.approved.x, y: b.approved.y, say: "Одобрено: " + String(b.approved.say || "натискам").slice(0, 160) };
    await look(p); await doAction(p, a); steps.push(a); history.push(a);
  }
  let view = await look(p), status = "running", answer = "", extra = {};
  if (!view.url || view.url === "about:blank") {
    /* начало: търсене през Тед (Google чрез Gemini) – търсачките често спират облачните браузъри с CAPTCHA */
    let start = "", found = null;
    if (b.url) start = (await publicUrl(b.url)) || "";
    if (!start) { try { found = await require("./_web.js").webSearch(goal.slice(0, 400)); } catch (e) { found = null; } }
    if (!start && found && found.sources && found.sources[0]) start = found.sources[0].url;
    if (found) history.push({ action: "search", say: "Търсене: " + String(found.answer || "").replace(/\s+/g, " ").slice(0, 600) + " | източници: " + (found.sources || []).slice(0, 6).map((x) => x.url).join(" ") });
    const a = { action: "goto", url: start || "https://www.bing.com/search?setlang=bg&q=" + encodeURIComponent(goal.slice(0, 200)), say: start ? "Отварям " + (() => { try { return new URL(start).hostname; } catch (e) { return start; } })() : "Търся в Bing" };
    try { await doAction(p, a); } catch (e) { a.error = String(e.message || e).slice(0, 200); }
    steps.push(a); history.push(a); view = await look(p);
  }
  for (let n = 0; n < MAX_STEPS; n++) {
    if (Date.now() - t0 > BUDGET_MS - 12000) break;
    const d = await decide(goal, history, view, b.behavior);
    if (d.action === "done" || d.action === "ask") { status = d.action; answer = d.answer || d.say; steps.push(d); break; }
    if (d.action === "confirm") { const el = view.els.find((e) => e.i === d.i); status = "confirm"; answer = d.answer || d.say; extra = { pending: { action: "click", i: d.i, x: el ? el.x : null, y: el ? el.y : null, say: d.say, label: el ? el.text : "" } }; steps.push(d); break; }
    if (d.action === "login") { status = "login"; answer = d.answer || d.say || "Сайтът иска вход."; extra = { login: { domain: (() => { try { return new URL(view.url).hostname; } catch (e) { return ""; } })(), fields: d.fields.map((f) => { const el = view.els.find((e) => e.i === Number(f.i)); return { i: Number(f.i), label: String(f.label || (el && el.text) || "Поле").slice(0, 40), secret: !!f.secret || (el && el.type === "password") }; }).filter((f) => view.els.some((e) => e.i === f.i)), submit: d.submit } }; steps.push(d); break; }
    try { await doAction(p, d); } catch (e) { d.error = String(e.message || e).slice(0, 200); }
    steps.push(d); history.push(d);
    view = await look(p);
  }
  return Object.assign({ status, answer, steps: steps.map((s) => ({ action: s.action, i: s.i, url: s.url, text: s.action === "type" ? String(s.text || "").slice(0, 120) : "", say: s.say, error: s.error })) }, extra, pub(view));
}

/* ---------------- вход /api/voice?fn=browser ---------------- */
module.exports = async (req, res) => {
  const t0 = Date.now();
  if (req.method !== "POST") return send(res, 405, { error: "Само POST" });
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  let user;
  try { user = await staffOf(token); } catch (e) { user = null; }
  if (!user) return send(res, 401, { error: "Облачният браузър е само за служители – влезте отново." });
  let b;
  try { b = await readBody(req); } catch (e) { return send(res, 400, { error: "Невалидна заявка" }); }
  const action = String(b.action || "");
  const billing = require("../packages/billing");
  const ctx = action === "reset" ? null : await billing.before(req,res,"cloud");
  if (ctx === false) return;
  return billing.scoped(ctx, async () => {
  const device = b.device === "desktop" ? "desktop" : "phone";
  try {
    if (action === "reset") { await closePage(user.id).catch(() => {}); return send(res, 200, { ok: true, session: null }); }
    if (!sessKey(user.id) && action !== "status") { /* без сървърен ключ сесиите не се пазят между стартирания – браузърът пак работи */ }
    const saved = unseal(user.id, b.session);
    const p = await openPage(user.id, device, saved);
    let out;
    if (action === "status" || action === "look") out = pub(await look(p, false));
    else if (action === "agent") out = await runAgent(user.id, p, b, t0);
    else if (action === "signin") {
      /* частна форма за вход: стойностите отиват направо в полетата и не се записват и не се връщат */
      await look(p);
      for (const f of (Array.isArray(b.fields) ? b.fields : []).slice(0, 6)) { const pt = await focusEl(p, f.i); if (!pt) continue; await click(p, pt.x, pt.y); await clearField(p); await typeText(p, String(f.value || "")); }
      if (b.submit != null) { const pt = await focusEl(p, b.submit); if (pt) await click(p, pt.x, pt.y); else await key(p, "Enter"); } else await key(p, "Enter");
      await sleep(800);
      out = pub(await look(p, false));
    } else if (["goto", "click", "type", "key", "scroll", "back", "wait"].includes(action)) {
      if (action === "click" && b.i == null) {
        /* ръчно управление: координатите са в пикселите на снимката */
        const v = VIEW[device]; if (!(b.x >= 0 && b.x <= v.width && b.y >= 0 && b.y <= v.height)) throw new Error("Извън екрана");
      }
      await doAction(p, { action, url: b.url, i: b.i, x: b.x, y: b.y, text: b.text, enter: !!b.enter, key: b.key, dy: b.dy, ms: b.ms, clear: b.clear });
      out = pub(await look(p, false));
    } else return send(res, 400, { error: "Непознато действие" });
    out.session = await saveState(user.id, p).catch(() => null);
    out.persist = !!sessKey(user.id);
    out.ms = Date.now() - t0;
    return send(res, 200, out);
  } catch (e) {
    if (e.billing) return send(res,e.status,billing.errorBody(e));
    const msg = String((e && e.message) || e).slice(0, 400);
    if (/затвори|спря|прекъсна|не отговори навреме \(Target/.test(msg)) { try { browser && browser.proc.kill("SIGKILL"); } catch (x) {} browser = null; pages.clear(); }
    return send(res, 500, { error: msg });
  }
  });
};
module.exports._test = { publicUrl, privateIp, seal, unseal, untar, ensureChromium, getBrowser, openPage, look, doAction, closePage };
