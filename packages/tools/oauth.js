// OAuth 2.1 with PKCE (S256), state and nonce. Tokens never leave this module unencrypted.
"use strict";

const crypto = require("crypto");
const zlib = require("zlib");

const pending = new Map();
const PENDING_TTL_MS = 10 * 60 * 1000;

const PROVIDERS = {
  notion: {
    id: "notion",
    name: "Notion",
    authorizeUrl: "https://api.notion.com/v1/oauth/authorize",
    tokenUrl: "https://api.notion.com/v1/oauth/token",
    scopes: [],
    clientIdEnv: "NOTION_CLIENT_ID",
    clientSecretEnv: "NOTION_CLIENT_SECRET",
    extraAuth: { owner: "user" }
  }
};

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
  return String(process.env[p.clientIdEnv] || process.env.TED_OAUTH_CLIENT_ID || "ted-dot-dev");
}

function clientSecret(provider) {
  const p = providerOf(provider);
  if (!p) return "";
  return String(process.env[p.clientSecretEnv] || process.env.TED_OAUTH_CLIENT_SECRET || "");
}

function defaultRedirect() {
  return String(process.env.TED_OAUTH_REDIRECT || "https://imotinadezhda.bg/api/tools?action=oauth_callback");
}

function prune() {
  const now = Date.now();
  for (const [k, v] of pending) if (!v || v.expires < now) pending.delete(k);
}

function startConnect(input) {
  const src = input && typeof input === "object" ? input : {};
  const provider = providerOf(src.provider || "notion");
  if (!provider) return { ok: false, error: "unknown_provider" };
  if (!src.tenantId || !src.userId) return { ok: false, error: "tenant_user_required" };
  prune();
  const pkce = pkcePair();
  const state = randomUrl(24);
  const nonce = randomUrl(16);
  const redirectUri = String(src.redirectUri || defaultRedirect());
  pending.set(state, {
    state,
    nonce,
    verifier: pkce.verifier,
    challenge: pkce.challenge,
    provider: provider.id,
    tenantId: src.tenantId,
    userId: src.userId,
    connectorId: src.connectorId || null,
    redirectUri,
    expires: Date.now() + PENDING_TTL_MS
  });
  const u = new URL(provider.authorizeUrl);
  u.searchParams.set("client_id", clientId(provider.id));
  u.searchParams.set("response_type", "code");
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("state", state);
  u.searchParams.set("code_challenge", pkce.challenge);
  u.searchParams.set("code_challenge_method", "S256");
  u.searchParams.set("nonce", nonce);
  Object.keys(provider.extraAuth || {}).forEach((k) => u.searchParams.set(k, provider.extraAuth[k]));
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

function takePending(state, tenantId, userId) {
  prune();
  const rec = pending.get(String(state || ""));
  if (!rec) return { ok: false, error: "invalid_state" };
  if (rec.expires < Date.now()) {
    pending.delete(rec.state);
    return { ok: false, error: "expired_state" };
  }
  if (tenantId && rec.tenantId !== tenantId) return { ok: false, error: "tenant_mismatch" };
  if (userId && rec.userId !== userId) return { ok: false, error: "user_mismatch" };
  pending.delete(rec.state);
  return { ok: true, pending: rec };
}

function peekPending(state) {
  prune();
  return pending.get(String(state || "")) || null;
}

function deriveKey(tenantId, userId) {
  const base = process.env.CONNECTORS_SECRET || process.env.TED_OAUTH_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "ted-dot-dev-oauth";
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

function resetOAuth() { pending.clear(); }

module.exports = {
  PROVIDERS,
  pkcePair,
  startConnect,
  takePending,
  peekPending,
  seal,
  unseal,
  publicConnect,
  resetOAuth,
  defaultRedirect,
  clientId,
  clientSecret
};
