// Marketplace, connectors, OAuth and skills on existing Hobby functions.
// Vercel: /api/tools?action=marketplace|connector_connect|connector_health|skills|...
// Worker: GET /api/marketplace, POST /api/connectors/:id/connect
"use strict";

const TENANT = require("./_tenant-auth.js");
const GW = require("../packages/tools/gateway.js");
const SKILLS = require("../packages/skills/loader.js");
const OAUTH = require("../packages/tools/oauth.js");

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(stripSecrets(body)));
}

function sendHtml(res, status, html) {
  res.statusCode = status;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(html);
}

function stripSecrets(value) {
  if (Array.isArray(value)) return value.map(stripSecrets);
  if (!value || typeof value !== "object") return value;
  const out = {};
  Object.keys(value).forEach((k) => {
    if (/^(access_token|refresh_token|code_verifier|enc_access_token|enc_refresh_token|client_secret)$/i.test(k)) return;
    out[k] = stripSecrets(value[k]);
  });
  return out;
}

function queryOf(req) {
  try { return new URL(req.url, "https://imotinadezhda.bg").searchParams; }
  catch (e) { return new URLSearchParams(); }
}

async function readBody(req) {
  if (req.body !== undefined) return typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const chunks = [];
  for await (const c of req) chunks.push(c);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function actionOf(req, body) {
  const q = queryOf(req);
  return String((body && (body.action || body.op)) || q.get("action") || "").trim();
}

async function authCtx(req) {
  const token = TENANT.bearer(req);
  const tenant = await TENANT.resolve(token).catch(() => null);
  if (!tenant || !tenant.user) return null;
  return { token, tenantId: tenant.tenantId, userId: tenant.user.id, allowStdio: false };
}

async function dispatch(ctx, action, body, query) {
  const b = body || {};
  const q = query || new URLSearchParams();
  if (action === "marketplace") return GW.marketplace(ctx);
  if (action === "skills") {
    const id = b.id || q.get("id");
    const request = b.q || b.request || q.get("q") || q.get("request") || "";
    if (id) return SKILLS.loadSkill(ctx, id, request);
    return { ok: true, skills: SKILLS.catalog(ctx) };
  }
  if (action === "skills_load") return SKILLS.loadSkill(ctx, b.id || q.get("id"), b.q || b.request || q.get("q") || "");
  if (action === "skill_install") return SKILLS.installSkill(ctx, b);
  if (action === "skill_uninstall") return SKILLS.uninstallSkill(ctx, b.id);
  if (action === "connector_health") return GW.healthCheck(ctx, b.id || q.get("id"));
  if (action === "connector_connect" || action === "oauth_start") {
    return GW.startConnectorOAuth(ctx, {
      provider: b.provider || q.get("provider") || "notion",
      mode: b.mode,
      connectorId: b.id || b.connector_id || q.get("id"),
      redirectUri: b.redirect_uri || q.get("redirect_uri")
    });
  }
  if (action === "oauth_callback") {
    return GW.finishOAuth(ctx, {
      code: b.code || q.get("code"),
      state: b.state || q.get("state"),
      installation_id: b.installation_id || q.get("installation_id")
    });
  }
  if (action === "mcp_register" || action === "connector_install") {
    return GW.registerMcpServer(ctx, b);
  }
  if (action === "connector_uninstall") return GW.uninstall(ctx, b.id || q.get("id"));
  if (action === "tools_discover") return { ok: true, tools: GW.discoverTools(ctx, b.q || q.get("q") || "", b.limit) };
  if (action === "tools_call") return GW.callTool(ctx, b);
  if (action === "approval_decide") return GW.decideApproval(ctx, b.approvalId || b.id, b.decision || b.op);
  if (action === "connectors_list") return { ok: true, connectors: GW.listServers(ctx) };
  return { ok: false, error: "unknown_action" };
}

// Single-tab return from a provider. The short-lived sealed code can cross Vercel
// instances. Final exchange also requires the initiating browser state and user.
const COOKIE = "__Host-ted-oauth";
function handoffCookie(res,value) {
  res.setHeader("Set-Cookie", COOKIE+"="+value+"; Max-Age="+(value?180:0)+"; Path=/; Secure; HttpOnly; SameSite=Lax");
}
function oauthHandoff(req, res) {
  const q = queryOf(req);
  const state = String(q.get("state") || "");
  const code = String(q.get("code") || "");
  const verified = OAUTH.verifyState(state);
  if (!verified.ok) return send(res, 400, { ok: false, error: verified.error || "invalid_state" });
  const p = verified.payload;
  if (p.mode === "dot") {
    const ok = !!code && !q.get("error") && code.length<2048;
    const value=ok ? OAUTH.seal(p.tenantId,p.userId,{nonce:p.nonce,code,until:Date.now()+180000}).toString("base64url") : "";
    handoffCookie(res,value);
    res.statusCode=303;
    res.setHeader("Cache-Control","no-store");
    res.setHeader("Referrer-Policy","no-referrer");
    res.setHeader("Location","/mobile/crm/crm-nachalo.html#ted-plugins-"+(ok?"return":"cancel"));
    return res.end();
  }
  const stashed = OAUTH.stashHandoff(state, code);
  if (!stashed.ok) return send(res, 400, { ok: false, error: stashed.error || "invalid_state" });
  const accept = String((req.headers && req.headers.accept) || "");
  if (/text\/html/i.test(accept)) {
    return sendHtml(res, 200, "<!doctype html><meta charset=\"utf-8\"><title>Ted Dot</title><p>Notion върна към Тед. Затворете този прозорец и се върнете в чата, за да завършите връзката.</p>");
  }
  return send(res, 200, { ok: true, handoff: true, pending: true, provider: verified.payload.provider });
}

async function handle(req, res, opts) {
  const options = opts || {};
  let body = {};
  if (req.method === "POST" || req.method === "PUT" || req.method === "PATCH") {
    try { body = await readBody(req); } catch (e) { return send(res, 400, { ok: false, error: "invalid_json" }); }
  }
  const q = queryOf(req);
  const action = options.action || actionOf(req, body);
  if (action === "oauth_callback" && req.method === "GET" && !TENANT.bearer(req)) {
    return oauthHandoff(req, res);
  }
  const ctx = options.ctx || await authCtx(req);
  if (!ctx) return send(res, 401, { ok: false, error: "Няма достъп." });
  if (options.allowStdio) ctx.allowStdio = true;
  try {
    if (action==="oauth_callback") {
      const p=OAUTH.verifyState(body.state || q.get("state")).payload;
      if(p?.mode==="dot") {
        const part=String(req.headers?.cookie || "").split(/;\s*/).find(x=>x.startsWith(COOKIE+"="));
        handoffCookie(res,"");
        const held=part && OAUTH.unseal(ctx.tenantId,ctx.userId,Buffer.from(part.slice(COOKIE.length+1),"base64url"));
        if (req.method!=="POST" || !held?.code || held.until<Date.now() || held.nonce!==p.nonce ||
            p.userId!==ctx.userId || p.tenantId!==ctx.tenantId) return send(res,400,{ok:false,error:"invalid_return"});
        body={state:body.state,code:held.code};
      }
    }
    const out = await dispatch(ctx, action, body, q);
    const status = out && out.ok === false && (out.error === "unknown_action" || out.error === "not_found") ? (out.error === "not_found" ? 404 : 400) : 200;
    return send(res, status, Object.assign({ ok: out && out.ok !== false }, out));
  } catch (e) {
    return send(res, 500, { ok: false, error: "gateway_error" });
  }
}

function matchesToolsAction(req) {
  try {
    const u = new URL(req.url, "https://imotinadezhda.bg");
    const a = u.searchParams.get("action") || "";
    return /^(marketplace|connector_connect|connector_health|connector_install|connector_uninstall|connectors_list|skills|skills_load|skill_install|skill_uninstall|oauth_start|oauth_callback|mcp_register|tools_discover|tools_call|approval_decide)$/.test(a);
  } catch (e) { return false; }
}

module.exports = { handle, matchesToolsAction, dispatch, send, stripSecrets };
