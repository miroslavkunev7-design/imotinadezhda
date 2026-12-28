"use strict";
// Staff proxy for Onyx 7.3 Dot Stages 2–4. Paths stay on /api/assistant so Vercel keeps ≤12 functions.
const TENANT = require("./_tenant-auth.js");
const ONYX = require("./_onyx.js");

const ID = "[A-Za-z0-9._-]{1,80}";
const UUID = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
const DOT = "(?:" + UUID + "|" + ID + ")";
const ALLOWED = [
  { method: "GET", re: /^\/api\/dot\/activity\/all$/ },
  { method: "GET", re: new RegExp("^/api/dot/" + DOT + "/history$") },
  { method: "GET", re: new RegExp("^/api/dot/" + DOT + "/memory$") },
  { method: "POST", re: new RegExp("^/api/dot/" + DOT + "/memory$") },
  { method: "POST", re: new RegExp("^/api/dot/" + DOT + "/memory/search$") },
  { method: "PATCH", re: new RegExp("^/api/dot/" + DOT + "/memory/" + ID + "$") },
  { method: "DELETE", re: new RegExp("^/api/dot/" + DOT + "/memory/" + ID + "$") },
  { method: "GET", re: new RegExp("^/api/dot/" + DOT + "/tasks$") },
  { method: "POST", re: new RegExp("^/api/dot/" + DOT + "/tasks$") },
  { method: "PATCH", re: new RegExp("^/api/dot/" + DOT + "/tasks/" + ID + "$") },
  { method: "DELETE", re: new RegExp("^/api/dot/" + DOT + "/tasks/" + ID + "$") },
  { method: "POST", re: new RegExp("^/api/dot/" + DOT + "/tasks/" + ID + "/run$") },
  { method: "GET", re: new RegExp("^/api/dot/" + DOT + "/tasks/" + ID + "/runs$") },
  { method: "GET", re: new RegExp("^/api/dot/" + DOT + "/lists$") },
  { method: "POST", re: new RegExp("^/api/dot/" + DOT + "/lists$") },
  { method: "PATCH", re: new RegExp("^/api/dot/" + DOT + "/lists/" + ID + "$") },
  { method: "DELETE", re: new RegExp("^/api/dot/" + DOT + "/lists/" + ID + "$") },
  { method: "GET", re: new RegExp("^/api/dot/" + DOT + "/lists/" + ID + "/items$") },
  { method: "POST", re: new RegExp("^/api/dot/" + DOT + "/lists/" + ID + "/items$") },
  { method: "PATCH", re: new RegExp("^/api/dot/" + DOT + "/lists/" + ID + "/items/" + ID + "$") },
  { method: "DELETE", re: new RegExp("^/api/dot/" + DOT + "/lists/" + ID + "/items/" + ID + "$") },
  { method: "GET", re: new RegExp("^/api/dot/" + DOT + "/instructions$") },
  { method: "PUT", re: new RegExp("^/api/dot/" + DOT + "/instructions$") },
  { method: "GET", re: new RegExp("^/api/dot/" + DOT + "/rules$") },
  { method: "POST", re: new RegExp("^/api/dot/" + DOT + "/rules$") },
  { method: "PATCH", re: new RegExp("^/api/dot/" + DOT + "/rules/" + ID + "$") },
  { method: "DELETE", re: new RegExp("^/api/dot/" + DOT + "/rules/" + ID + "$") },
  { method: "GET", re: new RegExp("^/api/dot/" + DOT + "/activity$") },
  { method: "POST", re: new RegExp("^/api/dot/" + DOT + "/activity/mark-read$") },
  { method: "GET", re: new RegExp("^/api/dot/" + DOT + "/proactivity$") },
  { method: "PUT", re: new RegExp("^/api/dot/" + DOT + "/proactivity$") },
  { method: "POST", re: new RegExp("^/api/dot/" + DOT + "/proactivity/check$") }
];

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}
function clipText(v, n) { return String(v == null ? "" : v).replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, n); }
function requestUrl(req) {
  try { return new URL(req.url || "/", "http://localhost"); } catch (e) { return new URL("http://localhost/"); }
}
function allowed(method, path) {
  const m = String(method || "GET").toUpperCase();
  return ALLOWED.some((row) => row.method === m && row.re.test(path));
}
function queryOf(raw) {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const out = new URLSearchParams();
  Object.keys(src).slice(0, 12).forEach((k) => {
    const key = clipText(k, 40).replace(/[^a-zA-Z0-9_]/g, "");
    if (!key) return;
    const val = src[k];
    if (val == null || val === "") return;
    out.set(key, clipText(val, 120));
  });
  return out.toString();
}
function payloadOf(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return {};
  const out = {};
  Object.keys(body).slice(0, 40).forEach((k) => {
    if (k === "action" || k === "method" || k === "path" || k === "query" || k === "payload") return;
    out[k] = body[k];
  });
  return out;
}

async function staffSession(req, res) {
  const token = TENANT.bearer(req);
  const tenant = await TENANT.resolve(token).catch(() => null);
  if (!tenant || !tenant.user) {
    send(res, 401, { ok: false, error: "Тед Асистент работи само в CRM – влезте в профила си." });
    return null;
  }
  if (!tenant.staff) {
    send(res, 403, { ok: false, error: "DOT пространството е само за служители." });
    return null;
  }
  return { token, tenant };
}

async function handle(req, res, spec) {
  const session = await staffSession(req, res);
  if (!session) return;
  const method = String((spec && spec.method) || "GET").toUpperCase();
  let path = clipText(spec && spec.path, 240);
  if (path && path.charAt(0) !== "/") path = "/" + path;
  const q = queryOf(spec && spec.query);
  if (!allowed(method, path)) return send(res, 400, { ok: false, error: "Невалиден DOT адрес." });
  const timeout = /\/tasks\/[^/]+\/run$/.test(path) || /\/proactivity\/check$/.test(path) ? 90000 : 20000;
  try {
    const body = method === "GET" || method === "DELETE" ? null : (spec && spec.payload && typeof spec.payload === "object" ? spec.payload : {});
    const got = await ONYX.dotRequest(method, path + (q ? "?" + q : ""), body, timeout);
    const payload = got && got.json && typeof got.json === "object" ? got.json : {};
    if (got && (got.status === 400 || got.status === 404 || got.status === 409 || got.status === 422)) {
      const detail = typeof payload.detail === "string" ? payload.detail : (typeof payload.error === "string" ? payload.error : "Проверете въведените данни.");
      return send(res, got.status, Object.assign({ ok: false, error: detail, detail }, payload));
    }
    if (!got || (!got.ok && got.status !== 201 && got.status !== 204)) {
      const failed = ONYX.failure(new ONYX.OnyxError("offline"), { n8n: false });
      return send(res, failed.status, failed.body);
    }
    return send(res, got.status === 201 ? 201 : 200, Object.assign({ ok: true }, payload));
  } catch (e) {
    const failed = ONYX.failure(e, { n8n: false });
    return send(res, failed.status, failed.body);
  }
}

function specFromBody(b) {
  const payload = b && b.payload && typeof b.payload === "object" && !Array.isArray(b.payload) ? b.payload : payloadOf(b);
  return {
    method: clipText(b && b.method, 12) || "GET",
    path: clipText(b && (b.path || b.dot_path), 240),
    query: b && b.query && typeof b.query === "object" ? b.query : {},
    payload
  };
}

function specFromUrl(req) {
  const url = requestUrl(req);
  const query = {};
  url.searchParams.forEach((v, k) => { if (k !== "action" && k !== "method" && k !== "path") query[k] = v; });
  return {
    method: clipText(url.searchParams.get("method") || req.method || "GET", 12),
    path: clipText(url.searchParams.get("path") || "", 240),
    query,
    payload: {}
  };
}

function isAction(action) { return action === "dot_api"; }

module.exports = { handle, specFromBody, specFromUrl, isAction, allowed };
