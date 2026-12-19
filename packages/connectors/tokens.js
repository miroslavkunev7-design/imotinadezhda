// Token lifecycle for Stage 07 core connectors. AES-256-GCM via Stage 05 OAuth.seal.
// Never returns plaintext tokens to callers outside this module.
"use strict";

const crypto = require("crypto");
const { spawnSync } = require("child_process");
const OAUTH = require("../tools/oauth.js");

const creds = new Map();
const locks = new Map();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SKEW_MS = 60 * 1000;

const deps = {
  fetch: (u, i) => globalThis.fetch(u, i)
};

function isUuid(v) { return UUID_RE.test(String(v || "")); }
function keyOf(ctx, provider) {
  return String(ctx.tenantId) + ":" + String(ctx.userId) + ":" + String(provider);
}
function googleFamily(provider) {
  return provider === "google" || provider === "gmail" || provider === "calendar" || provider === "drive";
}
function canonicalProvider(provider) {
  const p = String(provider || "").toLowerCase();
  if (googleFamily(p)) return p === "google" ? "google" : p;
  if (p === "github" || p === "notion") return p;
  return p;
}

function resetTokens() {
  creds.clear();
  locks.clear();
}

function publicRow(row) {
  if (!row) return null;
  return {
    connected: true,
    provider: row.provider,
    connector_id: row.connectorId,
    expires_at: row.expires_at,
    scopes: row.scopes || []
  };
}

function sqlText(v) { return v == null ? "null" : "'" + String(v).replace(/'/g, "''") + "'"; }
function sqlUuid(v) { return isUuid(v) ? sqlText(String(v).toLowerCase()) + "::uuid" : "null"; }

function psql(sql) {
  const db = process.env.TED_CONNECTORS_PG_DB || process.env.TED_GATEWAY_PG_DB || process.env.TED_RUNTIME_PG_DB || "";
  const url = process.env.DATABASE_URL || "";
  if (!url && !db) return { ok: false, missing: true };
  const args = url
    ? ["psql", url, "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", sql]
    : ["sudo", "-u", "postgres", "psql", "-d", db, "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", sql];
  const r = spawnSync(args[0], args.slice(1), { encoding: "utf8" });
  if (r.error || r.status !== 0) return { ok: false, error: String(r.stderr || r.error || "").slice(0, 300) };
  return { ok: true, stdout: String(r.stdout || "") };
}

function restReady() {
  const url = process.env.SUPABASE_URL || process.env.ND_SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  return !!(url && key && typeof fetch === "function");
}

async function sbRest(rel, init) {
  if (!restReady()) return { ok: false, missing: true };
  const url = String(process.env.SUPABASE_URL || process.env.ND_SUPABASE_URL).replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const headers = Object.assign({
    apikey: key,
    Authorization: "Bearer " + key,
    "Content-Type": "application/json",
    Prefer: "return=representation"
  }, (init && init.headers) || {});
  const r = await deps.fetch(url + "/rest/v1/" + rel, Object.assign({ signal: AbortSignal.timeout(5000) }, init || {}, { headers }));
  const json = await r.json().catch(() => null);
  return { ok: r.ok, status: r.status, json };
}

async function persist(row) {
  if (!row || !isUuid(row.tenantId) || !isUuid(row.userId)) return;
  const connectorId = isUuid(row.connectorId) ? row.connectorId : crypto.randomUUID();
  row.connectorId = connectorId;
  const hex = Buffer.from(row.enc).toString("hex");
  psql(
    "insert into public.connectors (id, tenant_id, user_id, provider, name, status, is_core) values (" +
    sqlUuid(connectorId) + "," + sqlUuid(row.tenantId) + "," + sqlUuid(row.userId) + "," +
    sqlText(row.provider) + "," + sqlText(row.provider) + ", 'connected', true) on conflict (id) do update set status = 'connected'" +
    " where public.connectors.tenant_id = " + sqlUuid(row.tenantId) + " and public.connectors.user_id = " + sqlUuid(row.userId)
  );
  const local = psql(
    "insert into public.oauth_credentials (tenant_id, connector_id, user_id, enc_access_token, enc_refresh_token, kms_key_id, expires_at, provider) values (" +
    sqlUuid(row.tenantId) + "," + sqlUuid(connectorId) + "," + sqlUuid(row.userId) +
    ", decode('" + hex + "','hex'), decode('" + hex + "','hex'), 'ted-oauth', " + sqlText(row.expires_at) + "::timestamptz, " + sqlText(row.provider) + ")"
  );
  if (local && local.ok) return;
  await sbRest("connectors", {
    method: "POST",
    body: JSON.stringify({
      id: connectorId,
      tenant_id: row.tenantId,
      user_id: row.userId,
      provider: row.provider,
      name: row.provider,
      status: "connected",
      is_core: true
    })
  }).catch(() => null);
  await sbRest("oauth_credentials", {
    method: "POST",
    body: JSON.stringify({
      tenant_id: row.tenantId,
      connector_id: connectorId,
      user_id: row.userId,
      kms_key_id: "ted-oauth",
      expires_at: row.expires_at,
      provider: row.provider,
      enc_access_token: "\\x" + hex,
      enc_refresh_token: "\\x" + hex
    })
  }).catch(() => null);
}

async function persistDelete(ctx, provider) {
  if (!isUuid(ctx.tenantId) || !isUuid(ctx.userId)) return;
  psql(
    "delete from public.oauth_credentials where tenant_id = " + sqlUuid(ctx.tenantId) +
    " and user_id = " + sqlUuid(ctx.userId) + " and provider = " + sqlText(provider)
  );
  await sbRest(
    "oauth_credentials?tenant_id=eq." + encodeURIComponent(ctx.tenantId) +
    "&user_id=eq." + encodeURIComponent(ctx.userId) +
    "&provider=eq." + encodeURIComponent(provider),
    { method: "DELETE" }
  ).catch(() => null);
}

function lookup(ctx, provider) {
  const p = canonicalProvider(provider);
  const direct = creds.get(keyOf(ctx, p));
  if (direct) return direct;
  if (googleFamily(p)) {
    return creds.get(keyOf(ctx, "google"))
      || creds.get(keyOf(ctx, "gmail"))
      || creds.get(keyOf(ctx, "calendar"))
      || creds.get(keyOf(ctx, "drive"))
      || null;
  }
  return null;
}

async function putTokens(ctx, provider, tokens) {
  if (!ctx || !ctx.tenantId || !ctx.userId) return { ok: false, error: "tenant_user_required" };
  if (!OAUTH.oauthSecret()) return { ok: false, error: "oauth_secret_missing" };
  const p = canonicalProvider(provider);
  const expiresIn = Number(tokens && tokens.expires_in) || 3600;
  const payload = {
    access_token: String(tokens.access_token || ""),
    refresh_token: String(tokens.refresh_token || ""),
    token_type: String(tokens.token_type || "bearer"),
    expires_in: expiresIn,
    installation_id: tokens.installation_id || "",
    obtained_at: Date.now()
  };
  if (!payload.access_token) return { ok: false, error: "token_missing" };
  const row = {
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    provider: p,
    connectorId: tokens.connector_id || crypto.randomUUID(),
    enc: OAUTH.seal(ctx.tenantId, ctx.userId, payload),
    expires_at: new Date(Date.now() + expiresIn * 1000).toISOString(),
    scopes: tokens.scopes || []
  };
  creds.set(keyOf(ctx, p), row);
  if (googleFamily(p) && p !== "google") creds.set(keyOf(ctx, "google"), Object.assign({}, row, { provider: "google" }));
  await persist(row);
  return { ok: true, credential: publicRow(row) };
}

function unsealRow(ctx, row) {
  if (!row) return null;
  if (row.tenantId !== ctx.tenantId || row.userId !== ctx.userId) return null;
  return OAUTH.unseal(ctx.tenantId, ctx.userId, row.enc);
}

function peekPublic(ctx, provider) {
  const row = lookup(ctx, provider);
  if (!row) return null;
  if (row.tenantId !== ctx.tenantId || row.userId !== ctx.userId) return null;
  return publicRow(row);
}

function listPublic(ctx) {
  const out = [];
  for (const row of creds.values()) {
    if (row.tenantId === ctx.tenantId && row.userId === ctx.userId) out.push(publicRow(row));
  }
  return out;
}

async function refreshGoogle(tokens) {
  const secret = OAUTH.clientSecret("google");
  const id = OAUTH.clientId("google");
  if (!secret || !tokens.refresh_token) return { ok: false, error: "refresh_unavailable" };
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: tokens.refresh_token,
    client_id: id,
    client_secret: secret
  });
  const r = await deps.fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: body.toString(),
    signal: AbortSignal.timeout(8000)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) return { ok: false, error: "refresh_failed" };
  return {
    ok: true,
    tokens: {
      access_token: j.access_token,
      refresh_token: j.refresh_token || tokens.refresh_token,
      token_type: j.token_type || "bearer",
      expires_in: j.expires_in || 3600
    }
  };
}

async function refreshNotion(tokens) {
  const secret = OAUTH.clientSecret("notion");
  const id = OAUTH.clientId("notion");
  if (!secret || !tokens.refresh_token) return { ok: false, error: "refresh_unavailable" };
  const basic = Buffer.from(id + ":" + secret).toString("base64");
  const r = await deps.fetch("https://api.notion.com/v1/oauth/token", {
    method: "POST",
    headers: {
      Authorization: "Basic " + basic,
      "Content-Type": "application/json",
      Accept: "application/json"
    },
    body: JSON.stringify({ grant_type: "refresh_token", refresh_token: tokens.refresh_token }),
    signal: AbortSignal.timeout(8000)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) return { ok: false, error: "refresh_failed" };
  return {
    ok: true,
    tokens: {
      access_token: j.access_token,
      refresh_token: j.refresh_token || tokens.refresh_token,
      token_type: j.token_type || "bearer",
      expires_in: j.expires_in || 3600
    }
  };
}

function githubPrivateKey() {
  return String(process.env.GITHUB_PRIVATE_KEY || "").replace(/\\n/g, "\n");
}

function githubAppJwt() {
  const appId = String(process.env.GITHUB_APP_ID || "");
  const pem = githubPrivateKey();
  if (!appId || !pem) return "";
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ iat: now - 30, exp: now + 540, iss: appId })).toString("base64url");
  const data = header + "." + payload;
  const sig = crypto.sign("RSA-SHA256", Buffer.from(data), pem).toString("base64url");
  return data + "." + sig;
}

async function mintGithubInstallation(tokens) {
  const jwt = githubAppJwt();
  if (!jwt) return { ok: false, error: "github_app_unconfigured" };
  let installationId = String((tokens && tokens.installation_id) || process.env.GITHUB_APP_INSTALLATION_ID || "");
  if (!installationId) {
    const listed = await deps.fetch("https://api.github.com/app/installations", {
      headers: { Authorization: "Bearer " + jwt, Accept: "application/vnd.github+json", "User-Agent": "Ted-Dot" },
      signal: AbortSignal.timeout(8000)
    });
    const rows = await listed.json().catch(() => []);
    installationId = Array.isArray(rows) && rows[0] ? String(rows[0].id) : "";
  }
  if (!installationId) return { ok: false, error: "github_installation_missing" };
  const r = await deps.fetch("https://api.github.com/app/installations/" + encodeURIComponent(installationId) + "/access_tokens", {
    method: "POST",
    headers: { Authorization: "Bearer " + jwt, Accept: "application/vnd.github+json", "User-Agent": "Ted-Dot" },
    signal: AbortSignal.timeout(8000)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.token) return { ok: false, error: "github_app_token_failed" };
  const exp = j.expires_at ? Math.max(60, Math.floor((Date.parse(j.expires_at) - Date.now()) / 1000)) : 3600;
  return {
    ok: true,
    tokens: {
      access_token: j.token,
      refresh_token: "",
      token_type: "bearer",
      expires_in: exp,
      installation_id: installationId
    }
  };
}

async function refreshGithub(tokens) {
  if (process.env.GITHUB_APP_ID && githubPrivateKey()) {
    return mintGithubInstallation(tokens);
  }
  const secret = OAUTH.clientSecret("github");
  const id = OAUTH.clientId("github");
  if (!secret || !tokens.refresh_token) return { ok: false, error: "refresh_unavailable" };
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: tokens.refresh_token,
    client_id: id,
    client_secret: secret
  });
  const r = await deps.fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: body.toString(),
    signal: AbortSignal.timeout(8000)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) return { ok: false, error: "refresh_failed" };
  return {
    ok: true,
    tokens: {
      access_token: j.access_token,
      refresh_token: j.refresh_token || tokens.refresh_token,
      token_type: j.token_type || "bearer",
      expires_in: j.expires_in || 3600
    }
  };
}

async function refreshProvider(provider, tokens) {
  if (googleFamily(provider)) return refreshGoogle(tokens);
  if (provider === "notion") return refreshNotion(tokens);
  if (provider === "github") return refreshGithub(tokens);
  return { ok: false, error: "unknown_provider" };
}

async function ensureAccess(ctx, provider) {
  if (!ctx || !ctx.tenantId || !ctx.userId) return { ok: false, error: "tenant_user_required" };
  const p = canonicalProvider(provider);
  let row = lookup(ctx, p);
  if (!row && p === "github" && process.env.GITHUB_APP_ID && githubPrivateKey()) {
    const minted = await mintGithubInstallation({});
    if (!minted.ok) return minted;
    await putTokens(ctx, "github", minted.tokens);
    row = lookup(ctx, "github");
  }
  if (!row) return { ok: false, error: "not_connected" };
  if (row.tenantId !== ctx.tenantId || row.userId !== ctx.userId) return { ok: false, error: "forbidden" };
  const exp = Date.parse(row.expires_at || 0);
  if (exp && exp - Date.now() > SKEW_MS) {
    const tokens = unsealRow(ctx, row);
    if (!tokens || !tokens.access_token) return { ok: false, error: "token_unseal_failed" };
    return { ok: true, access_token: tokens.access_token, provider: row.provider };
  }
  const lockKey = keyOf(ctx, row.provider);
  if (locks.has(lockKey)) return locks.get(lockKey);
  const job = (async () => {
    const current = lookup(ctx, p);
    const still = current && Date.parse(current.expires_at || 0) - Date.now() > SKEW_MS;
    if (still) {
      const tokens = unsealRow(ctx, current);
      return tokens && tokens.access_token
        ? { ok: true, access_token: tokens.access_token, provider: current.provider }
        : { ok: false, error: "token_unseal_failed" };
    }
    const tokens = unsealRow(ctx, current || row);
    if (!tokens) return { ok: false, error: "token_unseal_failed" };
    const refreshed = await refreshProvider(row.provider, tokens);
    if (!refreshed.ok) {
      if (tokens.access_token && Date.parse(row.expires_at || 0) > Date.now()) {
        return { ok: true, access_token: tokens.access_token, provider: row.provider };
      }
      return refreshed;
    }
    await putTokens(ctx, row.provider, Object.assign({}, refreshed.tokens, { connector_id: row.connectorId }));
    return { ok: true, access_token: refreshed.tokens.access_token, provider: row.provider };
  })().finally(() => locks.delete(lockKey));
  locks.set(lockKey, job);
  return job;
}

async function revokeUpstream(provider, tokens) {
  if (!tokens || !tokens.access_token) return;
  try {
    if (googleFamily(provider)) {
      await deps.fetch("https://oauth2.googleapis.com/revoke?token=" + encodeURIComponent(tokens.access_token), {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        signal: AbortSignal.timeout(5000)
      });
    } else if (provider === "github") {
      const id = OAUTH.clientId("github");
      const secret = OAUTH.clientSecret("github");
      if (id && secret) {
        const basic = Buffer.from(id + ":" + secret).toString("base64");
        await deps.fetch("https://api.github.com/applications/" + encodeURIComponent(id) + "/token", {
          method: "DELETE",
          headers: {
            Authorization: "Basic " + basic,
            Accept: "application/vnd.github+json",
            "User-Agent": "Ted-Dot",
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ access_token: tokens.access_token }),
          signal: AbortSignal.timeout(5000)
        });
      }
    }
  } catch (e) { /* local revoke still proceeds */ }
}

async function revoke(ctx, provider) {
  if (!ctx || !ctx.tenantId || !ctx.userId) return { ok: false, error: "tenant_user_required" };
  const p = canonicalProvider(provider);
  const row = lookup(ctx, p);
  if (!row) return { ok: false, error: "not_found" };
  if (row.tenantId !== ctx.tenantId || row.userId !== ctx.userId) return { ok: false, error: "forbidden" };
  const tokens = unsealRow(ctx, row);
  await revokeUpstream(row.provider, tokens);
  creds.delete(keyOf(ctx, row.provider));
  if (googleFamily(row.provider)) {
    ["google", "gmail", "calendar", "drive"].forEach((g) => {
      const other = creds.get(keyOf(ctx, g));
      if (other && other.userId === ctx.userId && other.tenantId === ctx.tenantId) creds.delete(keyOf(ctx, g));
    });
  }
  await persistDelete(ctx, row.provider);
  return { ok: true, revoked: true, provider: row.provider };
}

function stealAttempt(ctx, provider, other) {
  const row = lookup(other, provider);
  if (!row) return { ok: false, error: "not_found" };
  if (row.tenantId !== ctx.tenantId || row.userId !== ctx.userId) return { ok: false, error: "forbidden" };
  return { ok: true };
}

module.exports = {
  deps,
  resetTokens,
  putTokens,
  peekPublic,
  listPublic,
  ensureAccess,
  revoke,
  lookup,
  unsealRow,
  stealAttempt,
  mintGithubInstallation,
  githubAppJwt,
  canonicalProvider,
  googleFamily
};
