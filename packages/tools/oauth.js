// OAuth 2.1 with PKCE (S256), HMAC-signed state and nonce. Tokens never leave this module unencrypted.
"use strict";

const crypto = require("crypto");
const zlib = require("zlib");

const pending = new Map();
const handoff = new Map();
const consumed = new Set();
const PENDING_TTL_MS = 10 * 60 * 1000;
const { spawnSync } = require("child_process");

const PROVIDERS = {
  notion: {
    id: "notion",
    name: "Notion",
    authorizeUrl: "https://api.notion.com/v1/oauth/authorize",
    tokenUrl: "https://api.notion.com/v1/oauth/token",
    revokeUrl: "",
    scopes: [],
    clientIdEnv: "NOTION_CLIENT_ID",
    clientSecretEnv: "NOTION_CLIENT_SECRET",
    extraAuth: { owner: "user" }
  },
  google: {
    id: "google",
    name: "Google",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    revokeUrl: "https://oauth2.googleapis.com/revoke",
    scopes: [
      "https://www.googleapis.com/auth/gmail.modify",
      "https://www.googleapis.com/auth/calendar",
      "https://www.googleapis.com/auth/drive"
    ],
    clientIdEnv: "GOOGLE_CLIENT_ID",
    clientSecretEnv: "GOOGLE_CLIENT_SECRET",
    extraAuth: { access_type: "offline", prompt: "consent", include_granted_scopes: "true" }
  },
  gmail: {
    id: "gmail",
    name: "Gmail",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    revokeUrl: "https://oauth2.googleapis.com/revoke",
    scopes: ["https://www.googleapis.com/auth/gmail.modify"],
    clientIdEnv: "GOOGLE_CLIENT_ID",
    clientSecretEnv: "GOOGLE_CLIENT_SECRET",
    extraAuth: { access_type: "offline", prompt: "consent" }
  },
  calendar: {
    id: "calendar",
    name: "Google Calendar",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    revokeUrl: "https://oauth2.googleapis.com/revoke",
    scopes: ["https://www.googleapis.com/auth/calendar"],
    clientIdEnv: "GOOGLE_CLIENT_ID",
    clientSecretEnv: "GOOGLE_CLIENT_SECRET",
    extraAuth: { access_type: "offline", prompt: "consent" }
  },
  drive: {
    id: "drive",
    name: "Google Drive",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    revokeUrl: "https://oauth2.googleapis.com/revoke",
    scopes: ["https://www.googleapis.com/auth/drive"],
    clientIdEnv: "GOOGLE_CLIENT_ID",
    clientSecretEnv: "GOOGLE_CLIENT_SECRET",
    extraAuth: { access_type: "offline", prompt: "consent" }
  },
  github: {
    id: "github",
    name: "GitHub",
    authorizeUrl: "https://github.com/login/oauth/authorize",
    tokenUrl: "https://github.com/login/oauth/access_token",
    revokeUrl: "https://api.github.com/applications",
    scopes: ["repo", "read:org"],
    clientIdEnv: "GITHUB_CLIENT_ID",
    clientSecretEnv: "GITHUB_CLIENT_SECRET",
    extraAuth: {}
  }
};

PROVIDERS.contacts = {...PROVIDERS.drive, id:"contacts",name:"Google Contacts",scopes:["https://www.googleapis.com/auth/contacts.readonly"]};

function isProd() {
  return !!(process.env.VERCEL || process.env.NODE_ENV === "production");
}

function oauthSecret() {
  const s = process.env.CONNECTORS_SECRET || process.env.TED_OAUTH_SECRET || "";
  if (s) return s;
  if (isProd()) return "";
  return process.env.SUPABASE_SERVICE_ROLE_KEY || "ted-dot-dev-oauth";
}

function b64url(buf) {
  return Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function randomUrl(bytes) {
  return b64url(crypto.randomBytes(bytes || 32));
}

function pkcePair() {
  const verifier = randomUrl(32);
  const challenge = b64url(crypto.createHash("sha256").update(verifier).digest());
  return { verifier, challenge, method: "S256" };
}

function providerOf(id) {
  return PROVIDERS[String(id || "").toLowerCase()] || null;
}

function clientId(provider) {
  const p = providerOf(provider);
  if (!p) return "";
  if (p.id === "github") {
    return String(process.env.GITHUB_CLIENT_ID || process.env.GITHUB_APP_ID || process.env.TED_OAUTH_CLIENT_ID || (isProd() ? "" : "ted-dot-dev"));
  }
  return String(process.env[p.clientIdEnv] || process.env.TED_OAUTH_CLIENT_ID || (isProd() ? "" : "ted-dot-dev"));
}

function clientSecret(provider) {
  const p = providerOf(provider);
  if (!p) return "";
  if (p.id === "github") {
    return String(process.env.GITHUB_CLIENT_SECRET || process.env.TED_OAUTH_CLIENT_SECRET || "");
  }
  return String(process.env[p.clientSecretEnv] || process.env.TED_OAUTH_CLIENT_SECRET || "");
}

function defaultRedirect() {
  if (process.env.TED_OAUTH_REDIRECT) return String(process.env.TED_OAUTH_REDIRECT);
  if (process.env.TED_CONNECTORS_REDIRECT) return String(process.env.TED_CONNECTORS_REDIRECT);
  const base = String(process.env.TED_CONNECTORS_REDIRECT_BASE || "").replace(/\/$/, "");
  if (base) return base + "/api/tools?action=oauth_callback";
  return "https://imotinadezhda.bg/api/tools?action=oauth_callback";
}

function allowedPath(pathname) {
  const p = String(pathname || "");
  if (p === "/api/tools" || p === "/api/tools/") return true;
  const extras = [process.env.TED_OAUTH_REDIRECT, process.env.TED_CONNECTORS_REDIRECT];
  if (process.env.TED_CONNECTORS_REDIRECT_BASE) {
    extras.push(String(process.env.TED_CONNECTORS_REDIRECT_BASE).replace(/\/$/, "") + "/api/tools");
  }
  for (const raw of extras) {
    if (!raw) continue;
    try { if (new URL(raw).pathname === p) return true; } catch (e) {}
  }
  return false;
}

function allowedRedirect(raw) {
  let u;
  try { u = new URL(String(raw || defaultRedirect())); } catch (e) { return null; }
  const allowed = [
    "https://imotinadezhda.bg",
    "https://www.imotinadezhda.bg"
  ];
  if (process.env.TED_OAUTH_REDIRECT) {
    try { allowed.push(new URL(process.env.TED_OAUTH_REDIRECT).origin); } catch (e) {}
  }
  if (process.env.TED_CONNECTORS_REDIRECT) {
    try { allowed.push(new URL(process.env.TED_CONNECTORS_REDIRECT).origin); } catch (e) {}
  }
  if (process.env.TED_CONNECTORS_REDIRECT_BASE) {
    try { allowed.push(new URL(process.env.TED_CONNECTORS_REDIRECT_BASE).origin); } catch (e) {}
  }
  const local = !isProd() && u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1");
  if (!local && allowed.indexOf(u.origin) === -1) return null;
  if (u.protocol !== "https:" && isProd()) return null;
  if (!allowedPath(u.pathname)) return null;
  return u.toString();
}

function prune() {
  const now = Date.now();
  for (const [k, v] of pending) if (!v || v.expires < now) pending.delete(k);
  for (const [k, v] of handoff) if (!v || v.expires < now) handoff.delete(k);
}

function stateKey() {
  const secret = oauthSecret();
  if (!secret) return null;
  return crypto.createHash("sha256").update("ted-oauth-state|" + secret).digest();
}

function sealState(payload) {
  const key = stateKey();
  if (!key) return null;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([c.update(Buffer.from(JSON.stringify(payload))), c.final()]);
  return b64url(Buffer.concat([iv, c.getAuthTag(), data]));
}

function unsealState(state) {
  const key = stateKey();
  if (!key) return null;
  try {
    const raw = String(state || "").replace(/-/g, "+").replace(/_/g, "/");
    const b = Buffer.from(raw, "base64");
    if (b.length < 29) return null;
    const d = crypto.createDecipheriv("aes-256-gcm", key, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8"));
  } catch (e) { return null; }
}

function signState(payload) {
  return sealState(payload);
}

function verifyState(state) {
  if (!oauthSecret()) return { ok: false, error: "oauth_secret_missing" };
  const payload = unsealState(state);
  if (!payload || !payload.tenantId || !payload.userId || !payload.provider || !payload.exp || !payload.nonce) {
    return { ok: false, error: "invalid_state" };
  }
  if (Number(payload.exp) < Date.now()) return { ok: false, error: "expired_state" };
  return { ok: true, payload };
}

function sqlText(v) { return "'" + String(v).replace(/'/g, "''") + "'"; }

function nonceDb() {
  const db = process.env.TED_CONNECTORS_PG_DB || process.env.TED_GATEWAY_PG_DB || process.env.TED_RUNTIME_PG_DB || "";
  const url = process.env.DATABASE_URL || "";
  if (!url && !db) return { ok: false, missing: true };
  return { ok: true, db, url };
}

function psqlNonce(sql) {
  const cfg = nonceDb();
  if (!cfg.ok) return cfg;
  const args = cfg.url
    ? ["psql", cfg.url, "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", sql]
    : ["sudo", "-u", "postgres", "psql", "-d", cfg.db, "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", sql];
  const r = spawnSync(args[0], args.slice(1), { encoding: "utf8" });
  if (r.error || r.status !== 0) return { ok: false, error: String(r.stderr || r.error || "").slice(0, 200) };
  return { ok: true, stdout: String(r.stdout || "") };
}

function restReady() {
  return !!(process.env.SUPABASE_URL || process.env.ND_SUPABASE_URL) && !!process.env.SUPABASE_SERVICE_ROLE_KEY && typeof fetch === "function";
}

async function restNonce(rel, init) {
  if (!restReady()) return { ok: false, missing: true };
  const url = process.env.ND_CRM_USE_SITE_CONFIG === "1" ? require("../../api/_supabase-env.js").url()
    : String(process.env.SUPABASE_URL || process.env.ND_SUPABASE_URL).replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const r = await fetch(url + "/rest/v1/" + rel, {
    signal: AbortSignal.timeout(4000), redirect: "error", ...init,
    headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json",
      Prefer: "return=representation", ...init?.headers }
  });
  const json = await r.json().catch(() => null);
  return { ok: r.ok, json };
}

function nonceConsumed(nonce) {
  if (consumed.has(nonce)) return true;
  const got = psqlNonce("select nonce from public.oauth_consumed_nonces where nonce = " + sqlText(nonce) + " and exp > now() limit 1");
  if (got.ok && String(got.stdout || "").trim()) {
    consumed.add(nonce);
    return true;
  }
  return false;
}

async function nonceConsumedAsync(nonce) {
  if (nonceConsumed(nonce)) return true;
  const rest = await restNonce("oauth_consumed_nonces?nonce=eq." + encodeURIComponent(nonce) + "&exp=gt." + encodeURIComponent(new Date().toISOString()) + "&select=nonce&limit=1");
  if (rest.ok && Array.isArray(rest.json) && rest.json.length) {
    consumed.add(nonce);
    return true;
  }
  return false;
}

function consumeNonce(nonce, exp) {
  consumed.add(nonce);
  const until = new Date(Number(exp) || Date.now() + PENDING_TTL_MS).toISOString();
  psqlNonce(
    "insert into public.oauth_consumed_nonces (nonce, exp) values (" + sqlText(nonce) + "," + sqlText(until) + "::timestamptz) on conflict (nonce) do nothing"
  );
}

async function consumeNonceAsync(nonce, exp) {
  consumeNonce(nonce, exp);
  const until = new Date(Number(exp) || Date.now() + PENDING_TTL_MS).toISOString();
  await restNonce("oauth_consumed_nonces", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ nonce, exp: until })
  }).catch(() => null);
}

function pendingFromPayload(payload, state) {
  return {
    state,
    mode: payload.mode,
    nonce: payload.nonce,
    verifier: payload.verifier,
    challenge: payload.challenge || "",
    provider: payload.provider,
    tenantId: payload.tenantId,
    userId: payload.userId,
    connectorId: payload.connectorId || null,
    redirectUri: payload.redirectUri,
    expires: payload.exp
  };
}

function startConnect(input) {
  const src = input && typeof input === "object" ? input : {};
  const provider = providerOf(src.provider || "notion");
  if (!provider) return { ok: false, error: "unknown_provider" };
  if (!src.tenantId || !src.userId) return { ok: false, error: "tenant_user_required" };
  if (!oauthSecret()) return { ok: false, error: "oauth_secret_missing" };
  prune();
  const pkce = pkcePair();
  const nonce = randomUrl(16);
  const mode = src.mode === "dot" ? "dot" : undefined;
  const readScopes = {drive:"drive.readonly", gmail:"gmail.readonly", calendar:"calendar.events.readonly", contacts:"contacts.readonly"};
  if (mode && (!Object.hasOwn(PROVIDERS,provider.id) ||
      (provider.id==="google" && !require("../connectors/crm-store.js").enabled()) ||
      !clientId(provider.id) || !clientSecret(provider.id))) return {ok:false,error:"not_configured"};
  const redirectUri = allowedRedirect(mode ? defaultRedirect() : src.redirectUri || defaultRedirect());
  if (!redirectUri) return { ok: false, error: "redirect_not_allowed" };
  const exp = Date.now() + PENDING_TTL_MS;
  const state = signState({
    mode,
    tenantId: src.tenantId,
    userId: src.userId,
    connectorId: src.connectorId || null,
    provider: provider.id,
    nonce,
    exp,
    verifier: pkce.verifier,
    challenge: pkce.challenge,
    redirectUri
  });
  if (!state) return { ok: false, error: "oauth_secret_missing" };
  pending.set(nonce, {
    mode,
    state,
    nonce,
    verifier: pkce.verifier,
    challenge: pkce.challenge,
    provider: provider.id,
    tenantId: src.tenantId,
    userId: src.userId,
    connectorId: src.connectorId || null,
    redirectUri,
    expires: exp
  });
  const u = new URL(provider.authorizeUrl);
  u.searchParams.set("client_id", clientId(provider.id) || "missing");
  u.searchParams.set("response_type", "code");
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("state", state);
  u.searchParams.set("code_challenge", pkce.challenge);
  u.searchParams.set("code_challenge_method", "S256");
  u.searchParams.set("nonce", nonce);
  const scopes = mode && provider.id==="google" ? require("../connectors/google-suite.js").requested
    : mode && readScopes[provider.id] ? ["https://www.googleapis.com/auth/"+readScopes[provider.id]]
    : mode && provider.id==="github" ? ["read:user"] : provider.scopes;
  if (scopes?.length) u.searchParams.set("scope", scopes.join(" "));
  Object.keys(provider.extraAuth || {}).forEach((k) => u.searchParams.set(k, provider.extraAuth[k]));
  if (mode && provider.id==="google") {
    u.searchParams.delete("include_granted_scopes");
    u.searchParams.set("prompt", "select_account consent");
  }
  return {
    ok: true,
    provider: provider.id,
    name: provider.name,
    authorizeUrl: u.toString(),
    state,
    nonce,
    code_challenge: pkce.challenge,
    code_challenge_method: "S256",
    redirect_uri: redirectUri
  };
}

async function takePending(state, tenantId, userId) {
  prune();
  if (!tenantId || !userId) return { ok: false, error: "tenant_user_required" };
  const verified = verifyState(state);
  if (!verified.ok) return verified;
  const p = verified.payload;
  if (p.tenantId !== tenantId) return { ok: false, error: "tenant_mismatch" };
  if (p.userId !== userId) return { ok: false, error: "user_mismatch" };
  if (await nonceConsumedAsync(p.nonce)) return { ok: false, error: "invalid_state" };
  const rec = pending.get(p.nonce) || pendingFromPayload(p, state);
  if (!rec || !rec.verifier) return { ok: false, error: "invalid_state" };
  if (rec.expires < Date.now()) {
    pending.delete(p.nonce);
    return { ok: false, error: "expired_state" };
  }
  pending.delete(p.nonce);
  await consumeNonceAsync(p.nonce, p.exp);
  return { ok: true, pending: rec };
}

function peekPending(state) {
  prune();
  const verified = verifyState(state);
  if (!verified.ok) return null;
  if (nonceConsumed(verified.payload.nonce)) return null;
  return pending.get(verified.payload.nonce) || pendingFromPayload(verified.payload, state);
}

function stashHandoff(state, code) {
  const verified = verifyState(state);
  if (!verified.ok) return verified;
  handoff.set(verified.payload.nonce, { state, code: String(code || ""), expires: verified.payload.exp, payload: verified.payload });
  return { ok: true, payload: verified.payload };
}

function takeHandoff(state) {
  prune();
  const verified = verifyState(state);
  if (!verified.ok) return verified;
  const row = handoff.get(verified.payload.nonce);
  if (!row) return { ok: false, error: "invalid_state" };
  handoff.delete(verified.payload.nonce);
  return { ok: true, code: row.code, payload: verified.payload };
}

function deriveKey(tenantId, userId) {
  const base = oauthSecret();
  if (!base) throw new Error("oauth_secret_missing");
  return crypto.createHash("sha256").update("ted-oauth|" + base + "|" + tenantId + "|" + userId).digest();
}

function seal(tenantId, userId, obj) {
  const k = deriveKey(tenantId, userId);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", k, iv);
  const data = Buffer.concat([c.update(zlib.gzipSync(Buffer.from(JSON.stringify(obj)))), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), data]);
}

function unseal(tenantId, userId, blob) {
  try {
    const b = Buffer.isBuffer(blob) ? blob : Buffer.from(String(blob || ""), "base64");
    const d = crypto.createDecipheriv("aes-256-gcm", deriveKey(tenantId, userId), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(b.subarray(28)), d.final()])).toString("utf8"));
  } catch (e) { return null; }
}

function publicConnect(started) {
  if (!started || !started.ok) return started;
  return {
    ok: true,
    provider: started.provider,
    name: started.name,
    authorizeUrl: started.authorizeUrl,
    state: started.state,
    nonce: started.nonce,
    code_challenge: started.code_challenge,
    code_challenge_method: started.code_challenge_method,
    redirect_uri: started.redirect_uri
  };
}

function resetOAuth() { pending.clear(); handoff.clear(); }

module.exports = {
  PROVIDERS,
  pkcePair,
  startConnect,
  takePending,
  peekPending,
  verifyState,
  stashHandoff,
  takeHandoff,
  seal,
  unseal,
  publicConnect,
  resetOAuth,
  defaultRedirect,
  allowedRedirect,
  clientId,
  clientSecret,
  oauthSecret,
  isProd
};
