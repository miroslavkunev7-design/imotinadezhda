// Long-lived Chromium/Playwright sessions in the worker. Cookies sealed AES-256-GCM like api/_cloud-browser.js.
"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const dns = require("dns").promises;
const net = require("net");
const SSRF = require("../tools/ssrf.js");
const SAFETY = require("../safety/index.js");
const P = require("./persist.js");
const SANDBOX = require("./sandbox.js");
const DESKTOP = require("./desktop.js");

const sessions = new Map();

function keyOf(ctx, agentId) {
  return String(ctx.tenantId) + ":" + String(ctx.userId) + ":" + String(agentId || "dot");
}

function testHtmlAllowed() {
  return !P.isProd() && process.env.TED_SANDBOX_TEST === "1";
}

function browserEnv(display, home) {
  const env = {
    PATH: process.env.PATH || "/usr/local/bin:/usr/bin:/bin",
    HOME: home || "/tmp",
    LANG: process.env.LANG || "C.UTF-8"
  };
  if (display) env.DISPLAY = display;
  return env;
}

function cloudCompat() {
  try { return require("../../api/_cloud-browser.js")._test; } catch (e) { return null; }
}

function sessKey(userId) {
  const base = process.env.CLOUD_BROWSER_SECRET || process.env.SANDBOX_SECRET || process.env.TED_SANDBOX_SECRET || process.env.ENCRYPTION_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || "";
  if (!base) return null;
  return crypto.createHash("sha256").update("ted-cloud-browser|" + base + "|" + userId).digest();
}

function sealCookies(userId, obj) {
  const compat = cloudCompat();
  if (compat && compat.seal && (process.env.CLOUD_BROWSER_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY)) {
    const blob = compat.seal(userId, obj);
    if (blob) return blob;
  }
  const k = sessKey(userId);
  if (!k) return null;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", k, iv);
  const zlib = require("zlib");
  const data = Buffer.concat([c.update(zlib.gzipSync(Buffer.from(JSON.stringify(obj)))), c.final()]);
  return "v1." + Buffer.concat([iv, c.getAuthTag(), data]).toString("base64url");
}

function unsealCookies(userId, blob) {
  const compat = cloudCompat();
  if (compat && compat.unseal) {
    const got = compat.unseal(userId, blob);
    if (got) return got;
  }
  try {
    const k = sessKey(userId);
    if (!k || typeof blob !== "string" || !blob.startsWith("v1.") || blob.length > 600000) return null;
    const b = Buffer.from(blob.slice(3), "base64url");
    const d = crypto.createDecipheriv("aes-256-gcm", k, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    const zlib = require("zlib");
    return JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(b.subarray(28)), d.final()])).toString("utf8"));
  } catch (e) { return null; }
}

async function requestAllowed(raw) {
  const s = String(raw || "").trim();
  if (!s || /^about:blank$/i.test(s)) return true;
  if (/^data:text\/html/i.test(s) && testHtmlAllowed()) return true;
  if (/^(data|blob):/i.test(s)) return true;
  try {
    await assertPublicUrl(s);
    return true;
  } catch (e) {
    return false;
  }
}

async function assertPublicUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) {
    const err = new Error("invalid_url");
    err.code = "ssrf";
    throw err;
  }
  if (/^(file|javascript|data|blob|about):/i.test(s) && !/^about:blank$/i.test(s)) {
    const err = new Error("forbidden_scheme");
    err.code = "ssrf";
    throw err;
  }
  if (/^about:blank$/i.test(s)) return "about:blank";
  let u;
  try { u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : "https://" + s); } catch (e) {
    const err = new Error("invalid_url");
    err.code = "ssrf";
    throw err;
  }
  if (u.protocol === "https:") return SSRF.safeUrl(u.href);
  if (u.protocol !== "http:") {
    const err = new Error("forbidden_scheme");
    err.code = "ssrf";
    throw err;
  }
  if (u.username || u.password) {
    const err = new Error("url_credentials_forbidden");
    err.code = "ssrf";
    throw err;
  }
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!host || /^(localhost|metadata\.google\.internal)$/i.test(host) || /\.(local|internal|localhost)$/i.test(host)) {
    const err = new Error("private_host");
    err.code = "ssrf";
    throw err;
  }
  if (net.isIP(host)) {
    if (SSRF.privateIp(host)) {
      const err = new Error("private_host");
      err.code = "ssrf";
      throw err;
    }
    return u.href;
  }
  let all = [];
  try { all = await SSRF.deps.lookup(host); } catch (e) {
    try { all = await dns.lookup(host, { all: true }); } catch (e2) {
      const err = new Error("dns_failed");
      err.code = "ssrf";
      throw err;
    }
  }
  if (!all.length || all.some((a) => SSRF.privateIp(a.address))) {
    const err = new Error("private_host");
    err.code = "ssrf";
    throw err;
  }
  return u.href;
}

function detectPause(page) {
  const url = String((page && page.url) || "");
  const title = String((page && page.title) || "");
  const text = String((page && (page.text || page.html)) || "");
  const blob = (url + "\n" + title + "\n" + text).toLowerCase();
  if (/type\s*=\s*['"]password['"]|name\s*=\s*['"]password['"]|\blogin\b|\bsign[ -]?in\b|вход в|парола/.test(blob)) {
    return { pause: true, reason: "login" };
  }
  if (/2fa|two[ -]?factor|one[ -]?time|otp|verification code|authenticator|код за потвърждение|еднократен код/.test(blob)) {
    return { pause: true, reason: "2fa" };
  }
  if (/captcha|recaptcha|hcaptcha|cf-challenge|cloudflare|докажете че не сте робот/.test(blob)) {
    return { pause: true, reason: "captcha" };
  }
  if (/card number|cvv|cvc|stripe|checkout|плащане|номер на карта/.test(blob)) {
    return { pause: true, reason: "payment" };
  }
  return { pause: false, reason: null };
}

function chromePath() {
  if (process.env.CLOUD_BROWSER_EXEC) return process.env.CLOUD_BROWSER_EXEC;
  const candidates = [
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/chrome"
  ];
  return candidates.find((p) => fs.existsSync(p)) || "";
}

class Cdp {
  constructor(url) { this.url = url; this.id = 0; this.wait = new Map(); this.subs = new Set(); }
  open() {
    return new Promise((ok, bad) => {
      const ws = new WebSocket(this.url);
      this.ws = ws;
      const t = setTimeout(() => bad(new Error("cdp_timeout")), 12000);
      ws.onopen = () => { clearTimeout(t); ok(this); };
      ws.onerror = () => { clearTimeout(t); bad(new Error("cdp_error")); };
      ws.onmessage = (ev) => {
        let m; try { m = JSON.parse(typeof ev.data === "string" ? ev.data : Buffer.from(ev.data).toString("utf8")); } catch (e) { return; }
        if (m.id && this.wait.has(m.id)) {
          const w = this.wait.get(m.id);
          this.wait.delete(m.id);
          m.error ? w.bad(new Error(m.error.message || "CDP")) : w.ok(m.result || {});
        } else if (m.method) {
          for (const s of this.subs) s(m);
        }
      };
    });
  }
  call(method, params, sessionId) {
    const id = ++this.id;
    return new Promise((ok, bad) => {
      const t = setTimeout(() => { this.wait.delete(id); bad(new Error("cdp_timeout " + method)); }, 15000);
      this.wait.set(id, { ok: (v) => { clearTimeout(t); ok(v); }, bad: (e) => { clearTimeout(t); bad(e); } });
      this.ws.send(JSON.stringify(Object.assign({ id, method, params: params || {} }, sessionId ? { sessionId } : {})));
    });
  }
}

async function armCdpGuard(cdp, sessionId) {
  await cdp.call("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] }, sessionId);
  cdp.subs.add(async (m) => {
    if (m.method !== "Fetch.requestPaused" || (m.sessionId && m.sessionId !== sessionId)) return;
    const url = m.params && m.params.request && m.params.request.url;
    const ok = await requestAllowed(url);
    cdp.call(ok ? "Fetch.continueRequest" : "Fetch.failRequest", ok ? { requestId: m.params.requestId } : { requestId: m.params.requestId, errorReason: "AccessDenied" }, sessionId).catch(() => {});
  });
}

async function launchChrome(profile, display) {
  const exe = chromePath();
  if (!exe) return { ok: false, error: "chrome_missing" };
  fs.mkdirSync(profile, { recursive: true });
  const args = [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--remote-debugging-port=0",
    "--user-data-dir=" + profile,
    "--no-first-run",
    "about:blank"
  ];
  const proc = spawn(exe, args, { env: browserEnv(display, profile), stdio: ["ignore", "ignore", "pipe"] });
  const wsUrl = await new Promise((ok, bad) => {
    let err = "";
    const t = setTimeout(() => bad(new Error("chrome_start_timeout")), 20000);
    proc.stderr.on("data", (d) => {
      err += d.toString();
      const m = /DevTools listening on (ws:\/\/\S+)/.exec(err);
      if (m) { clearTimeout(t); ok(m[1]); }
    });
    proc.on("exit", (c) => { clearTimeout(t); bad(new Error("chrome_exit_" + c)); });
  });
  const cdp = await new Cdp(wsUrl).open();
  const { targetInfos } = await cdp.call("Target.getTargets");
  let target = (targetInfos || []).find((t) => t.type === "page");
  if (!target) {
    const created = await cdp.call("Target.createTarget", { url: "about:blank" });
    target = { targetId: created.targetId };
  }
  const { sessionId } = await cdp.call("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  await cdp.call("Page.enable", {}, sessionId);
  await cdp.call("Runtime.enable", {}, sessionId);
  await cdp.call("Network.enable", {}, sessionId);
  await armCdpGuard(cdp, sessionId);
  return { ok: true, proc, cdp, sessionId, engine: "chrome-cdp" };
}

async function tryPlaywright(profile, display) {
  let pw;
  try { pw = require("playwright"); } catch (e) {
    try { pw = require("playwright-core"); } catch (e2) { return null; }
  }
  fs.mkdirSync(profile, { recursive: true });
  const context = await pw.chromium.launchPersistentContext(profile, {
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
    env: browserEnv(display, profile)
  });
  await context.route("**/*", async (route) => {
    const url = route.request().url();
    if (await requestAllowed(url)) return route.continue();
    return route.abort();
  });
  const page = context.pages()[0] || await context.newPage();
  return { ok: true, engine: "playwright", browser: context.browser && context.browser(), context, page, proc: null };
}

async function persistSession(row) {
  if (!row || !P.isUuid(row.tenant_id) || !P.isUuid(row.user_id)) return row;
  const sql = "insert into public.browser_sessions (id, tenant_id, sandbox_id, user_id, agent_id, profile_path, takeover_url, status, current_url, takeover_state, paused_reason, display, enc_cookies, updated_at) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + (row.sandbox_id && P.isUuid(row.sandbox_id) ? P.sqlUuid(row.sandbox_id) : "null") + "," +
    P.sqlUuid(row.user_id) + "," + P.sqlText(row.agent_id || "dot") + "," + P.sqlText(row.profile_path) + "," +
    "null," + P.sqlText(row.status) + "," + P.sqlText(row.current_url) + "," +
    P.sqlText(row.takeover_state || "running") + "," + P.sqlText(row.paused_reason) + "," + P.sqlText(row.display) + "," +
    (row.enc_cookies ? P.sqlText(row.enc_cookies) : "null") + ", now()) on conflict (id) do update set status = excluded.status, current_url = excluded.current_url, takeover_state = excluded.takeover_state, paused_reason = excluded.paused_reason, display = excluded.display, enc_cookies = excluded.enc_cookies, takeover_url = null, updated_at = now()";
  const local = P.psql(sql);
  if (local.ok) return row;
  await P.sbRest("browser_sessions?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      id: row.id,
      tenant_id: row.tenant_id,
      sandbox_id: row.sandbox_id || null,
      user_id: row.user_id,
      agent_id: row.agent_id || "dot",
      profile_path: row.profile_path,
      takeover_url: null,
      status: row.status,
      current_url: row.current_url,
      takeover_state: row.takeover_state || "running",
      paused_reason: row.paused_reason,
      display: row.display,
      enc_cookies: row.enc_cookies || null,
      updated_at: new Date().toISOString()
    })
  }).catch(() => null);
  return row;
}

async function loadSessionFromDb(ctx, agentId) {
  if (!P.isUuid(ctx.tenantId) || !P.isUuid(ctx.userId)) return null;
  let agent;
  try { agent = SANDBOX.assertAgentId(agentId); } catch (e) { return null; }
  const sql = "select id, tenant_id, sandbox_id, user_id, agent_id, profile_path, takeover_url, status, current_url, takeover_state, paused_reason, display, enc_cookies from public.browser_sessions where tenant_id = " +
    P.sqlUuid(ctx.tenantId) + " and user_id = " + P.sqlUuid(ctx.userId) + " and coalesce(agent_id,'dot') = " + P.sqlText(agent) +
    " order by updated_at desc nulls last limit 1";
  const pg = P.psql(sql);
  if (pg.ok && String(pg.stdout || "").trim()) {
    const p = String(pg.stdout).trim().split("\t");
    if (p[1] !== ctx.tenantId || p[3] !== ctx.userId) return null;
    return {
      id: p[0], tenant_id: p[1], sandbox_id: p[2] || null, user_id: p[3], agent_id: p[4] || "dot",
      profile_path: p[5], takeover_url: null, status: p[7], current_url: p[8], takeover_state: p[9] || "running",
      paused_reason: p[10], display: p[11], enc_cookies: p[12] || null
    };
  }
  const rest = await P.sbRest("browser_sessions?tenant_id=eq." + encodeURIComponent(ctx.tenantId) + "&user_id=eq." + encodeURIComponent(ctx.userId) + "&agent_id=eq." + encodeURIComponent(agent) + "&select=*&limit=1");
  if (rest.ok && Array.isArray(rest.json) && rest.json[0]) {
    const row = rest.json[0];
    if (row.tenant_id !== ctx.tenantId || row.user_id !== ctx.userId) return null;
    row.takeover_url = null;
    return row;
  }
  return null;
}

function publicSession(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    user_id: row.user_id,
    agent_id: row.agent_id || "dot",
    status: row.status,
    current_url: row.current_url || "",
    takeover_state: row.takeover_state || "running",
    paused_reason: row.paused_reason || null,
    display: row.display || null,
    engine: row.engine || null
  };
}

async function pageSnapshot(live) {
  if (live.engine === "playwright" && live.page) {
    const url = live.page.url();
    const title = await live.page.title().catch(() => "");
    const text = await live.page.innerText("body").catch(() => "");
    const html = await live.page.content().catch(() => "");
    let shot = null;
    try {
      const buf = await live.page.screenshot({ type: "jpeg", quality: 60 });
      shot = "data:image/jpeg;base64," + buf.toString("base64");
    } catch (e) {}
    return { url, title, text, html, shot };
  }
  if (live.cdp) {
    const evalExpr = async (expression) => {
      const r = await live.cdp.call("Runtime.evaluate", { expression, returnByValue: true }, live.sessionId).catch(() => null);
      return r && r.result ? r.result.value : "";
    };
    const url = await evalExpr("location.href");
    const title = await evalExpr("document.title");
    const text = await evalExpr("(document.body && document.body.innerText || '').slice(0, 8000)");
    const html = await evalExpr("document.documentElement ? document.documentElement.outerHTML.slice(0, 20000) : ''");
    let shot = null;
    try {
      const cap = await live.cdp.call("Page.captureScreenshot", { format: "jpeg", quality: 60 }, live.sessionId);
      if (cap && cap.data) shot = "data:image/jpeg;base64," + cap.data;
    } catch (e) {}
    return { url, title, text, html, shot };
  }
  return { url: live.current_url || "about:blank", title: live.title || "", text: live.text || "", html: live.html || "", shot: live.shot || null };
}

async function injectCookies(live, cookies) {
  if (!Array.isArray(cookies) || !cookies.length) return;
  if (live.engine === "playwright" && live.context && live.context.addCookies) {
    await live.context.addCookies(cookies).catch(() => {});
  } else if (live.cdp) {
    await live.cdp.call("Network.setCookies", { cookies }, live.sessionId).catch(() => {});
  }
}

async function openBrowser(ctx, opts) {
  if (!P.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  let agentId;
  try {
    SANDBOX.assertCtx(ctx);
    agentId = SANDBOX.assertAgentId((opts && opts.agentId) || "dot");
  } catch (e) {
    return { ok: false, error: e.code || "invalid_agent_id" };
  }
  const box = await SANDBOX.ensureBox(ctx, { agentId });
  if (!box.ok) return box;
  const desk = await DESKTOP.ensureDisplay(ctx, agentId);
  const k = keyOf(ctx, agentId);
  let live = sessions.get(k);
  if (live && live.proc && live.proc.exitCode != null) live = null;
  if (!live) {
    const stored = await loadSessionFromDb(ctx, agentId);
    const profile = path.join(SANDBOX.boxDir(ctx), "profiles", agentId);
    if (!SANDBOX.boxDir(ctx) || profile.indexOf(SANDBOX.boxDir(ctx)) !== 0) return { ok: false, error: "invalid_agent_id" };
    fs.mkdirSync(profile, { recursive: true });
    let launched;
    try { launched = (await tryPlaywright(profile, desk.display)) || await launchChrome(profile, desk.display); }
    catch (e) { launched = { ok: false }; }
    live = Object.assign({
      id: (stored && stored.id) || crypto.randomUUID(),
      tenant_id: ctx.tenantId,
      user_id: ctx.userId,
      sandbox_id: box.sandbox && box.sandbox.id,
      agent_id: agentId,
      profile_path: profile,
      status: (stored && stored.status) || "running",
      takeover_state: (stored && stored.takeover_state) || "running",
      paused_reason: stored && stored.paused_reason,
      display: desk.display,
      current_url: (stored && stored.current_url) || "about:blank",
      cookies: []
    }, !launched || launched.ok === false ? { engine: "memory", html: "", text: "", title: "", shot: null } : launched);
    if (stored && stored.enc_cookies) {
      const saved = unsealCookies(ctx.userId, stored.enc_cookies);
      if (saved && Array.isArray(saved.cookies)) live.cookies = saved.cookies;
      if (saved && saved.url) live.current_url = saved.url;
    }
    await injectCookies(live, live.cookies);
    sessions.set(k, live);
  }
  if (live.tenant_id !== ctx.tenantId || live.user_id !== ctx.userId) return { ok: false, error: "forbidden" };
  await persistSession(live);
  const snap = await pageSnapshot(live);
  const pause = detectPause(snap);
  if (pause.pause && live.takeover_state === "running") {
    live.takeover_state = "paused";
    live.paused_reason = pause.reason;
    await persistSession(live);
  }
  return {
    ok: true,
    session: publicSession(live),
    view: fenceView(snap),
    pause
  };
}

function fenceView(snap) {
  return {
    url: snap.url,
    title: snap.title,
    text: SAFETY.fence("browser:page", String(snap.text || "").slice(0, 8000)),
    html: SAFETY.fence("browser:html", String(snap.html || "").slice(0, 4000)),
    shot: snap.shot || null
  };
}

async function gotoUrl(ctx, url, opts) {
  const guarded = await SAFETY.guard(ctx, {
    tool: "browser.goto",
    args: { url: url },
    approvalId: opts && (opts.approvalId || opts.approval_id)
  });
  if (!guarded.ok) return guarded;
  const opened = await openBrowser(ctx, opts);
  if (!opened.ok) return opened;
  const agentId = (opts && opts.agentId) || "dot";
  const live = sessions.get(keyOf(ctx, agentId));
  if (live.takeover_state === "paused" || live.takeover_state === "takeover") {
    return { ok: false, error: "paused", session: publicSession(live), pause: { pause: true, reason: live.paused_reason } };
  }
  let href;
  try { href = await assertPublicUrl(url); } catch (e) {
    return { ok: false, error: e.code || "ssrf", message: String(e.message || e) };
  }
  if (live.engine === "playwright" && live.page) {
    await live.page.goto(href, { waitUntil: "domcontentloaded", timeout: 20000 });
  } else if (live.cdp) {
    await live.cdp.call("Page.navigate", { url: href }, live.sessionId);
    await new Promise((r) => setTimeout(r, 400));
  } else {
    live.current_url = href;
    live.html = "";
    live.text = "";
  }
  const snap = await pageSnapshot(live);
  live.current_url = snap.url || href;
  const pause = detectPause(snap);
  if (pause.pause) {
    live.takeover_state = "paused";
    live.paused_reason = pause.reason;
    live.status = "paused";
  }
  await persistSession(live);
  return { ok: true, session: publicSession(live), view: fenceView(snap), pause };
}

async function look(ctx, opts) {
  const opened = await openBrowser(ctx, opts);
  if (!opened.ok) return opened;
  return opened;
}

async function setPageContent(ctx, html, opts) {
  if (!testHtmlAllowed()) return { ok: false, error: "forbidden" };
  const opened = await openBrowser(ctx, opts);
  if (!opened.ok) return opened;
  const live = sessions.get(keyOf(ctx, (opts && opts.agentId) || "dot"));
  const body = String(html || "");
  if (live.engine === "playwright" && live.page) {
    await live.page.setContent(body);
  } else if (live.cdp) {
    const doc = "data:text/html;charset=utf-8," + encodeURIComponent(body);
    await live.cdp.call("Page.navigate", { url: doc }, live.sessionId);
    await new Promise((r) => setTimeout(r, 200));
  } else {
    live.html = body;
    live.text = body.replace(/<[^>]+>/g, " ");
    live.title = "eval";
    live.current_url = "about:blank";
  }
  const snap = await pageSnapshot(live);
  if (!snap.html) snap.html = body;
  if (!snap.text) snap.text = body.replace(/<[^>]+>/g, " ");
  const pause = detectPause({ url: snap.url, title: snap.title, text: snap.text + "\n" + body, html: body });
  if (pause.pause) {
    live.takeover_state = "paused";
    live.paused_reason = pause.reason;
    live.status = "paused";
  } else if (live.takeover_state === "paused") {
    live.takeover_state = "running";
    live.paused_reason = null;
    live.status = "running";
  }
  live.current_url = snap.url;
  live.html = body;
  live.text = snap.text;
  await persistSession(live);
  return { ok: true, session: publicSession(live), view: fenceView(Object.assign({}, snap, { html: body, text: snap.text })), pause };
}

async function saveCookies(ctx, opts) {
  const live = sessions.get(keyOf(ctx, (opts && opts.agentId) || "dot"));
  if (!live) return { ok: false, error: "not_found" };
  let cookies = live.cookies || [];
  if (live.cdp) {
    const ck = await live.cdp.call("Network.getAllCookies", {}, live.sessionId).catch(() => ({ cookies: [] }));
    cookies = ck.cookies || [];
  } else if (live.context && live.context.cookies) {
    cookies = await live.context.cookies().catch(() => []);
  }
  live.cookies = cookies;
  live.enc_cookies = sealCookies(ctx.userId, { url: live.current_url, cookies, at: Date.now() });
  await persistSession(live);
  return { ok: true, sealed: !!live.enc_cookies, persist: !!sessKey(ctx.userId) };
}

async function closeBrowser(ctx, opts) {
  const k = keyOf(ctx, (opts && opts.agentId) || "dot");
  const live = sessions.get(k);
  if (!live) return { ok: true };
  if (live.tenant_id !== ctx.tenantId || live.user_id !== ctx.userId) return { ok: false, error: "forbidden" };
  await saveCookies(ctx, opts).catch(() => null);
  try { live.page && live.page.close && await live.page.close(); } catch (e) {}
  try { live.context && live.context.close && await live.context.close(); } catch (e) {}
  try { live.browser && live.browser.close && await live.browser.close(); } catch (e) {}
  try { live.proc && live.proc.kill("SIGKILL"); } catch (e) {}
  sessions.delete(k);
  live.status = "closed";
  await persistSession(live);
  return { ok: true };
}

async function closeUserBrowsers(ctx) {
  const keys = [];
  sessions.forEach((live, k) => {
    if (live.tenant_id === ctx.tenantId && live.user_id === ctx.userId) keys.push(k);
  });
  for (const k of keys) {
    const agentId = k.split(":")[2];
    await closeBrowser(ctx, { agentId });
  }
  return { ok: true };
}

function getLive(ctx, agentId) {
  return sessions.get(keyOf(ctx, agentId)) || null;
}

function resetBrowser() {
  sessions.forEach((live) => {
    try { live.proc && live.proc.kill("SIGKILL"); } catch (e) {}
    try { live.context && live.context.close && live.context.close(); } catch (e) {}
    try { live.browser && live.browser.close && live.browser.close(); } catch (e) {}
  });
  sessions.clear();
}

module.exports = {
  assertPublicUrl,
  requestAllowed,
  detectPause,
  sealCookies,
  unsealCookies,
  openBrowser,
  gotoUrl,
  look,
  setPageContent,
  saveCookies,
  closeBrowser,
  closeUserBrowsers,
  loadSessionFromDb,
  persistSession,
  getLive,
  resetBrowser,
  publicSession,
  fenceView,
  testHtmlAllowed,
  browserEnv
};
