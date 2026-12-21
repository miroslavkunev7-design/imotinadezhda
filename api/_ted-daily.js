"use strict";

// api/assistant.js calls dispatch (verified CRM staff), api/voice.js calls tick (verified cron).
// Each tenant/user gets five unique DB slots, so concurrent inserts can't exceed
// the limit. Each generation of a slot has its own public task id and CAS version.
const crypto = require("node:crypto");
const { target: browserTarget } = require("./_browser-profiles.js");
const SB = require("./_supabase-env.js");
const { DEFAULT_TENANT_ID } = require("./_tenant-auth.js");
const PREFIX = "ted-daily:v1:";
const LIMIT = 5, LEASE = 120000;
const uuid = v => typeof v === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(v);
const scope = ({tenantId, userId}) => PREFIX + tenantId + ":" + userId + ":";
const iso = ms => new Date(ms).toISOString();
const day = ms => iso(ms).slice(0, 10);
const normalize = s => s.normalize("NFC").toLocaleLowerCase("bg").replace(/\s+/gu, " ").trim();
const summaries = {
  pending: "Предстои първа проверка.",
  running: "Проверката е в ход.",
  login: "Сайтът изисква вход. Влезте през браузъра на Тед и запазете сесията.",
  unavailable: "Страницата не можа да бъде проверена.",
  baseline: "Записана е първата проверка за сравнение.",
  unchanged: "Няма промяна в проверения текст.",
  changed: "Провереният текст се е променил.",
  match: "Фразата е намерена на страницата.",
  missing: "Фразата не е открита в проверения текст."
};
function containsSecret(text) {
  return /(?:bearer\s+|(?:password|passwd|парола|token|secret|api[-_ ]?key|cookie|authorization|otp)\s*[:=]|eyJ[\w-]{8,}\.[\w-]+\.|\b(?:sk|ghp|github_pat)[_-][\w-]{16,})/i.test(text);
}
// Validate before persistence AND at use. checkSite additionally resolves DNS,
// enforces network restrictions on navigation and blocks non-read requests.
function target(raw) {
  if (typeof raw !== "string" || raw.length > 1500 || !/^https:\/\//i.test(raw) || /[\s\\#]/.test(raw)) return null;
  try {
    const url = browserTarget(raw);
    const authority = raw.split("/")[2];
    if (!authority || authority.includes("@") || url.href.length > 1500 || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(url.hostname)) return null;
    const decoded = decodeURIComponent(url.pathname + url.search);
    if (containsSecret(decoded) || /%[0-9a-f]{2}|[\u0000-\u001f\\@]|https?:\/\//i.test(decoded)) return null;
    if (/(?:^|[\/&?=;._-])(?:log[-_]?out|log[-_]?off|sign[-_]?out|delete|remove|destroy|revoke|unsubscribe|confirm|accept|publish|send|activate|verify|pay|buy|order-now|purchase|checkout|cancel|approve|reject|reset|submit|password|token|session|magic[-_]?link)(?:$|[\/&?=;._-])/i.test(decoded)) return null;
    for (const [k, v] of url.searchParams) {
      if (/token|secret|pass|pwd|sid$|session|signature|^sig$|auth|code$|key$|cookie|credential|^otp$|^action$|^redirect|^returnurl|^url$/i.test(k) || containsSecret(v)) return null;
    }
    return url.href;
  } catch { return null; }
}

function createDaily(options = {}) {
  const now = options.now || Date.now;
  const request = options.fetch || ((...args) => fetch(...args));
  const checkSite = options.checkSite || (input => require("./_cloud-browser.js").checkSite(input));
  const serviceKey = () => options.serviceKey || SB.serviceRole();
  const keyFor = key => crypto.createHmac("sha256", options.secret || process.env.CLOUD_BROWSER_SECRET || serviceKey()).update(key).digest();

  // Protect search terms and URLs, even in a backup of nd_secrets. Page text,
  // cookies, screen captures and CRM tokens never form part of a task record.
  function seal(key, input) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", keyFor(key), iv);
    const data = Buffer.concat([cipher.update(JSON.stringify(input)), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url");
  }
  function open({key, value}) {
    const data = Buffer.from(value.config, "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", keyFor(key), data.subarray(0, 12));
    decipher.setAuthTag(data.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString());
  }

  async function db(table, params, method = "GET", data) {
    const key = serviceKey();
    if (!key) throw Error("not configured");
    const headers = { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json", Prefer: "return=representation" };
    const r = await request(SB.url() + "/rest/v1/" + table + "?" + new URLSearchParams(params), {
      method, headers, body: data && JSON.stringify(data), signal: AbortSignal.timeout(6000), redirect: "error", cache: "no-store"
    });
    if (method === "POST" && r.status === 409) return [];
    if (!r.ok) throw Error("storage unavailable");
    const result = await r.json();
    if (!Array.isArray(result)) throw Error("bad response");
    return result;
  }
  async function staff({tenantId, userId}) {
    const q = {user_id: "eq." + userId, select: "user_id", limit: 1};
    const [row] = await db("nd_staff", q);
    if (row?.user_id !== userId) return false;
    // Legacy CRM staff may have no tenant_members row in the default agency.
    if (tenantId === DEFAULT_TENANT_ID) return true;
    const [member] = await db("tenant_members", {...q, tenant_id: "eq." + tenantId, select: "tenant_id,user_id"});
    return member?.tenant_id === tenantId && member.user_id === userId;
  }
  async function list(ctx) {
    const prefix = ctx ? scope(ctx) : PREFIX;
    const query = ctx ? {limit: LIMIT, order: "key.asc"} : {
      "value->>active": "eq.true", "value->>due": "lte." + day(now()),
      order: "value->>due.asc,updated_at.asc,key.asc", limit: 100
    };
    const rows = await db("nd_secrets", {key: "like." + prefix + "*", select: "key,value", ...query});
    return rows.filter(({key, value}) => {
      if (!key?.startsWith(prefix) || !uuid(value?.id) || !uuid(value.version)) return false;
      const [tenantId, userId, slot, ...extra] = key.slice(PREFIX.length).split(":");
      return uuid(tenantId) && uuid(userId) && /^[1-5]$/.test(slot) && !extra.length;
    });
  }
  async function change(row, patch) {
    const params = {key: "eq." + row.key, "value->>version": "eq." + row.value.version, select: "key,value"};
    if (!patch) return (await db("nd_secrets", params, "DELETE"))[0];
    const value = {...row.value, ...patch, version: crypto.randomUUID()};
    return (await db("nd_secrets", params, "PATCH", {value, updated_at: iso(now())}))[0];
  }
  function item(row) {
    const {id, active, lastAt, restored, lease, status, truncated} = row.value;
    let lastStatus = lease > now() ? "running" : status;
    let input;
    try { input = open(row); }
    catch { input = {url: "", goal: ""}; lastStatus = "unavailable"; }
    const summary = summaries[lastStatus] + (truncated ? " Проверени са първите 100 000 знака." : "");
    return {id, url: input.url, goal: input.goal, active, lastAt, lastStatus, restored, summary};
  }
  async function check(row) {
    const {url, goal} = open(row);
    if (target(url) !== url) return {status: "unavailable", restored: false};
    const [tenantId, userId] = row.key.slice(PREFIX.length).split(":");
    const result = await checkSite({tenantId, userId, url});
    const failed = {status: "unavailable", restored: false};
    if (!result || !["ok", "login"].includes(result.status)) return failed;
    const finalUrl = target(result.url);
    if (!finalUrl || new URL(finalUrl).origin !== new URL(url).origin) return failed;
    if (result.status === "login") return {status: "login", restored: false};
    const text = typeof result.text === "string" ? normalize(result.text) : "";
    if (!text) return failed;
    const meta = {restored: result.restored === true, truncated: result.truncated === true};
    if (goal) return {status: text.includes(normalize(goal)) ? "match" : "missing", ...meta};
    const digest = crypto.createHmac("sha256", keyFor("text:" + row.key)).update(text).digest("hex");
    const prior = row.value.digest;
    return {status: !prior ? "baseline" : digest === prior ? "unchanged" : "changed", digest, ...meta};
  }
  async function run(row, scheduled) {
    const start = now();
    if (!row.value.active || row.value.lease > start || (scheduled && row.value.due > day(start))) return false;
    if (scheduled) {
      const [tenantId, userId] = row.key.slice(PREFIX.length).split(":");
      if (!await staff({tenantId, userId})) {
        await change(row, {active: false, lease: 0, status: "unavailable", restored: false, truncated: false});
        return false;
      }
    }
    // Reserve today's scheduled run atomically before opening the browser.
    // A concurrent pause, deletion or replacement invalidates the final write.
    const claimed = await change(row, {
      lease: start + LEASE, status: "unavailable", lastAt: iso(start), restored: false, truncated: false,
      ...(scheduled ? {due: day(start + 86400000)} : {})
    });
    if (!claimed) return false;
    const result = await check(claimed).catch(() => ({status: "unavailable", restored: false}));
    return !!await change(claimed, {...result, lastAt: iso(now()), lease: 0});
  }

  async function dispatch(ctx, body) {
    const fail = (error, items = []) => ({ok: false, error, items});
    const denied = "Влезте отново с активен служебен профил.";
    if (!ctx?.token || !uuid(ctx.userId) || !uuid(ctx.tenantId)) return fail(denied);
    try {
      if (!await staff(ctx)) return fail(denied);
      const rows = await list(ctx);
      const current = rows.map(item);
      const error = msg => fail(msg, current);
      const conflict = "Задачата е променена или се изпълнява. Обновете списъка.";
      const action = body?.action;
      if (action === "daily_list") return {ok: true, items: current};
      if (action === "daily_create") {
        const url = target(typeof body.url === "string" ? body.url.trim() : null);
        const goal = typeof body.goal === "string" ? body.goal.trim() : "";
        if (!url) return error("Посочете публична HTTPS страница за четене без кодове и данни за вход.");
        if ((body.goal != null && typeof body.goal !== "string") || goal.length > 140 || containsSecret(goal))
          return error("Въведете фраза до 140 знака без пароли и кодове за достъп.");
        if (current.some(t => t.url === url && normalize(t.goal) === normalize(goal))) return error("Тази проверка вече съществува.");
        let slot = 1;
        while (slot <= LIMIT && rows.some(r => r.key === scope(ctx) + slot)) slot++;
        if (slot > LIMIT) return error("Може да имате до 5 задачи. Изтрийте една, за да добавите нова.");
        const key = scope(ctx) + slot;
        const value = {id: crypto.randomUUID(), version: crypto.randomUUID(), config: seal(key, {url, goal}),
          active: true, due: day(now()), status: "pending", restored: false, lastAt: null, lease: 0};
        const [added] = await db("nd_secrets", {select: "key,value"}, "POST", {key, value, updated_at: iso(now())});
        if (!added) return error(conflict);
      } else {
        const row = rows.find(r => r.value.id === body?.id);
        if (!row) return error("Задачата не е намерена.");
        if (action === "daily_run") {
          if (!row.value.active) return error("Първо възобновете задачата.");
          if (!await run(row, false)) return error(conflict);
        } else if (action === "daily_pause" || action === "daily_resume") {
          const active = action === "daily_resume";
          if (row.value.active !== active && !await change(row, {active, lease: 0})) return error(conflict);
        } else if (action === "daily_delete") {
          if (!await change(row, null)) return error(conflict);
        } else return error("Непозната команда.");
      }
      return {ok: true, items: (await list(ctx)).map(item)};
    } catch { return fail("Няма връзка с хранилището за задачи. Опитайте отново."); }
  }

  async function tick() {
    const deadline = now() + 220000;
    const totals = {ok: true, checked: 0, skipped: 0, errors: 0, deferred: 0};
    try {
      const rows = await list();
      async function worker() {
        while (rows.length && now() < deadline) {
          const row = rows.shift();
          try { if (await run(row, true)) totals.checked++; else totals.skipped++; }
          catch { totals.errors++; totals.ok = false; }
        }
      }
      await Promise.all([worker(), worker()]);
      totals.deferred = rows.length;
    } catch { totals.ok = false; totals.errors++; }
    return totals;
  }
  return {dispatch, tick};
}
module.exports = {...createDaily(), createDaily};
