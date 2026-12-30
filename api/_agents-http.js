"use strict";
// Staff proxy for Onyx 7.3 site-chat agents: GET/POST /api/agents and POST /api/agents/:id/message.
const TENANT = require("./_tenant-auth.js");
const ONYX = require("./_onyx.js");

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}
function clipText(v, n) { return String(v == null ? "" : v).replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, n); }
async function readBody(req) {
  if (req.rawBody != null) {
    const raw = Buffer.isBuffer(req.rawBody) ? req.rawBody.toString("utf8") : String(req.rawBody);
    if (req.body !== undefined && typeof req.body !== "string") return req.body;
    return raw ? JSON.parse(raw) : {};
  }
  if (req.body !== undefined) {
    if (typeof req.body === "string") return req.body ? JSON.parse(req.body) : {};
    return req.body;
  }
  const chunks = []; for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}
function requestUrl(req) {
  try { return new URL(req.url || "/", "http://localhost"); } catch (e) { return new URL("http://localhost/"); }
}
function pathAgentId(req) {
  const q = req.query || {};
  if (q.id) return clipText(q.id, 80);
  const path = requestUrl(req).pathname;
  const m = /\/api\/agents\/([^/]+)\/message\/?$/.exec(path);
  return m ? clipText(decodeURIComponent(m[1]), 80) : "";
}

async function staffSession(req, res) {
  const token = TENANT.bearer(req);
  const tenant = await TENANT.resolve(token).catch(() => null);
  if (!tenant || !tenant.user) {
    send(res, 401, { ok: false, error: "Тед Асистент работи само в CRM – влезте в профила си." });
    return null;
  }
  if (!tenant.staff) {
    send(res, 403, { ok: false, error: "Агентите са само за служители." });
    return null;
  }
  return { token, tenant };
}

async function proxy(res, op, payload) {
  try {
    const got = await ONYX.siteChat(op, payload);
    return send(res, 200, Object.assign({ ok: true }, got && typeof got === "object" ? got : { data: got }));
  } catch (e) {
    const failed = ONYX.failure(e, { n8n: false });
    const missing = e && (e.agents === "missing" || e.plugins === "missing");
    return send(res, missing ? 200 : failed.status, {
      ok: false,
      fallback: missing,
      code: missing ? "agents_missing" : failed.body.code,
      error: missing ? "Агентите още не са на сървъра." : failed.body.error
    });
  }
}

function createPayload(b) {
  return {
    id: clipText(b.id || b.agent_id, 80) || undefined,
    name: clipText(b.name, 80) || undefined,
    description: clipText(b.description, 400) || undefined,
    system_prompt: clipText(b.system_prompt || b.prompt, 4000) || undefined,
    avatar_color: clipText(b.avatar_color || b.color, 24) || undefined,
    avatar_shape: clipText(b.avatar_shape || b.shape, 24) || undefined,
    avatar_icon: clipText(b.avatar_icon || b.avatar, 80) || undefined,
    avatar: clipText(b.avatar || b.avatar_icon, 80) || undefined,
    avatar_url: clipText(b.avatar_url, 200) || undefined,
    notifications: typeof b.notifications === "boolean" ? b.notifications : undefined,
    hidden: typeof b.hidden === "boolean" ? b.hidden : undefined,
    linked_ids: Array.isArray(b.linked_ids) ? b.linked_ids.map((x) => clipText(x, 80)).filter(Boolean).slice(0, 40) : Array.isArray(b.teammate_ids) ? b.teammate_ids.map((x) => clipText(x, 80)).filter(Boolean).slice(0, 40) : undefined,
    teammate_ids: Array.isArray(b.teammate_ids) ? b.teammate_ids.map((x) => clipText(x, 80)).filter(Boolean).slice(0, 40) : Array.isArray(b.linked_ids) ? b.linked_ids.map((x) => clipText(x, 80)).filter(Boolean).slice(0, 40) : undefined,
    link_all: typeof b.link_all === "boolean" ? b.link_all : undefined,
    section: clipText(b.section, 80) || undefined
  };
}

function messagePayload(b, targetId) {
  const from = clipText(b.from_id || b.from_agent_id || b.from_dot || b.from, 80);
  const to = clipText(targetId || b.to_id || b.to_agent_id || b.to || b.agent_id, 80);
  const text = clipText(b.text || b.message, 4000);
  return {
    from_id: from,
    to_id: to,
    text,
    from_agent_id: from,
    to_agent_id: to,
    message: text,
    from_dot: clipText(b.from_dot || b.from_name || from, 80) || undefined,
    thread_id: clipText(b.thread_id, 80) || undefined
  };
}

async function handleAgents(req, res) {
  const session = await staffSession(req, res);
  if (!session) return;
  const url = requestUrl(req);
  const op = String((req.query && req.query.op) || url.searchParams.get("op") || "");
  const id = pathAgentId(req);

  if (req.method === "GET" && !id && op !== "message") {
    return proxy(res, "agents_list", null);
  }

  if (req.method !== "POST") return send(res, 405, { ok: false, error: "GET or POST only" });
  let b;
  try { b = await readBody(req); } catch (e) { return send(res, 400, { ok: false, error: "Невалидни данни" }); }
  if (!b || typeof b !== "object" || Array.isArray(b)) return send(res, 400, { ok: false, error: "Невалидни данни" });

  if (id || op === "message" || b.action === "message") {
    const payload = messagePayload(b, id);
    if (!payload.to_id || !payload.text) return send(res, 400, { ok: false, error: "Липсва целеви DOT или текст." });
    return proxy(res, "agents_message", payload);
  }
  if (b.action === "delete" || b.action === "agents_delete") {
    const idDel = clipText(b.id || b.agent_id, 80);
    if (!idDel) return send(res, 400, { ok: false, error: "Липсва DOT." });
    return proxy(res, "agents_delete", { id: idDel });
  }
  if (b.action === "update" || b.id && (typeof b.hidden === "boolean" || b.name || Array.isArray(b.linked_ids) || Array.isArray(b.teammate_ids) || typeof b.link_all === "boolean" || b.section)) {
    const payload = createPayload(b);
    if (!payload.id) return send(res, 400, { ok: false, error: "Липсва DOT." });
    return proxy(res, "agents_update", payload);
  }
  const payload = createPayload(b);
  if (!payload.name) return send(res, 400, { ok: false, error: "Въведете име на DOT." });
  if (payload.link_all !== true) { payload.link_all = false; payload.linked_ids = payload.linked_ids || []; payload.teammate_ids = payload.teammate_ids || []; }
  return proxy(res, "agents_create", payload);
}

module.exports = { handleAgents, send };
