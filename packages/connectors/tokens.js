// Token lifecycle for Stage 07 core connectors. AES-256-GCM via Stage 05 OAuth.seal.
// Never returns plaintext tokens to callers outside this module.
"use strict";

const crypto = require("crypto");
const { spawnSync } = require("child_process");
const OAUTH = require("../tools/oauth.js");

const CRM = require("./crm-store.js");
const SUITE = require("./google-suite.js");
const creds = new Map();
const locks = new Map();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SKEW_MS = 60 * 1000;
const GOOGLE_FAMILY = ["google", "gmail", "calendar", "drive", "contacts"];
const LOCK_MS = 15 * 1000;

const deps = {
  fetch: (u, i) => globalThis.fetch(u, i)
};

function isUuid(v) { return UUID_RE.test(String(v || "")); }
function keyOf(ctx, provider) {
  return String(ctx.tenantId) + ":" + String(ctx.userId) + ":" + String(provider);
}
function googleFamily(provider) {
  return GOOGLE_FAMILY.indexOf(provider) !== -1;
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
    ? ["psql", url, "-v", "ON_ERROR_STOP=1", "-t", "-A", "-F", "\t", "-c", sql]
    : ["sudo", "-u", "postgres", "psql", "-d", db, "-v", "ON_ERROR_STOP=1", "-t", "-A", "-F", "\t", "-c", sql];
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

function decodeBytea(v) {
  if (!v) return null;
  if (Buffer.isBuffer(v)) return v;
  const s = String(v);
  if (s.indexOf("\\x") === 0) return Buffer.from(s.slice(2), "hex");
  if (/^[0-9a-f]+$/i.test(s) && s.length % 2 === 0) return Buffer.from(s, "hex");
  try { return Buffer.from(s, "base64"); } catch (e) { return null; }
}

function cacheRow(row) {
  if (!row) return;
  creds.set(keyOf({ tenantId: row.tenantId, userId: row.userId }, row.provider), row);
}

function rowFromDb(rec) {
  if (!rec) return null;
  const enc = decodeBytea(rec.enc_access_token || rec.enc);
  if (!enc) return null;
  return {
    tenantId: rec.tenant_id || rec.tenantId,
    userId: rec.user_id || rec.userId,
    provider: rec.provider,
    connectorId: rec.connector_id || rec.connectorId,
    enc,
    expires_at: rec.expires_at,
    scopes: rec.scopes ? String(rec.scopes).split(" ").filter(Boolean) : [],
    refresh_lock_until: rec.refresh_lock_until || null
  };
}

// A shared Google grant is stored once. An individual re-login can narrow
// access for one service without copying the suite's refresh token.
// Token rotation preserves connected_at, so it cannot change the active account.
function selectCredential(ctx, rows, provider) {
  const personal = rows.find(r=>r.provider===provider);
  if (!SUITE.services.includes(provider)) return personal || null;
  const shared = rows.find(r=>r.provider==="google");
  if (!shared) return personal || null;
  const group = unsealRow(ctx,shared);
  const single = personal && unsealRow(ctx,personal);
  const time = t=>Number(t?.connected_at || t?.obtained_at || 0);
  if (single && time(single)>time(group)) return personal;
  // Never silently fall back to another account after partial consent.
  if (!group || !SUITE.capabilities(group.scopes || [],provider,group.read_only).length) return null;
  return shared;
}

function crmPublicRows(ctx,rows) {
  const items=rows.filter(r=>!googleFamily(r.provider)).map(publicRow);
  for (const service of SUITE.services) {
    const row=selectCredential(ctx,rows,service);
    if (!row) continue;
    const tokens=unsealRow(ctx,row);
    const scopes=SUITE.serviceScopes(tokens.scopes || [],service);
    const actions=SUITE.capabilities(scopes,service,tokens.read_only);
    if (!actions.length) continue;
    items.push({...publicRow(row),provider:service,scopes,actions,suite:!!tokens.suite});
  }
  return items;
}

async function loadFromDb(ctx, provider) {
  if (CRM.enabled()) {
    const names = googleFamily(provider) && provider !== "google" ? [provider, "google"] : [provider];
    const rows = await CRM.list(deps.fetch,ctx,names);
    return selectCredential(ctx,rows,provider);
  }
  if (!ctx || !isUuid(ctx.tenantId) || !isUuid(ctx.userId)) return null;
  const p = canonicalProvider(provider);
  const providers = googleFamily(p) ? GOOGLE_FAMILY : [p];
  const inList = providers.map(sqlText).join(",");
  const local = psql(
    "select tenant_id, user_id, connector_id, provider, encode(enc_access_token,'hex'), expires_at, coalesce(scopes,''), refresh_lock_until from public.oauth_credentials where tenant_id = " +
    sqlUuid(ctx.tenantId) + " and user_id = " + sqlUuid(ctx.userId) + " and provider in (" + inList + ") order by updated_at desc nulls last, created_at desc"
  );
  if (local.ok && String(local.stdout || "").trim()) {
    const lines = String(local.stdout).trim().split("\n");
    for (const line of lines) {
      const c = line.split("\t");
      const row = rowFromDb({
        tenant_id: c[0], user_id: c[1], connector_id: c[2], provider: c[3],
        enc_access_token: c[4], expires_at: c[5], scopes: c[6], refresh_lock_until: c[7] || null
      });
      if (row && row.tenantId === ctx.tenantId && row.userId === ctx.userId) cacheRow(row);
    }
    return lookupMem(ctx, p);
  }
  const rest = await sbRest(
    "oauth_credentials?tenant_id=eq." + encodeURIComponent(ctx.tenantId) +
    "&user_id=eq." + encodeURIComponent(ctx.userId) +
    "&provider=in.(" + providers.join(",") + ")" +
    "&select=tenant_id,user_id,connector_id,provider,enc_access_token,expires_at,scopes,refresh_lock_until"
  );
  if (rest.ok && Array.isArray(rest.json)) {
    rest.json.forEach((rec) => {
      const row = rowFromDb(rec);
      if (row && row.tenantId === ctx.tenantId && row.userId === ctx.userId) cacheRow(row);
    });
  }
  return lookupMem(ctx, p);
}

async function listFromDb(ctx) {
  if (CRM.enabled()) return crmPublicRows(ctx,await CRM.list(deps.fetch,ctx));
  if (!ctx || !ctx.tenantId || !ctx.userId) return [];
  if (isUuid(ctx.tenantId) && isUuid(ctx.userId)) {
    const local = psql(
      "select tenant_id, user_id, connector_id, provider, encode(enc_access_token,'hex'), expires_at, coalesce(scopes,'') from public.oauth_credentials where tenant_id = " +
      sqlUuid(ctx.tenantId) + " and user_id = " + sqlUuid(ctx.userId)
    );
    if (local.ok && String(local.stdout || "").trim()) {
      String(local.stdout).trim().split("\n").forEach((line) => {
        const c = line.split("\t");
        const row = rowFromDb({
          tenant_id: c[0], user_id: c[1], connector_id: c[2], provider: c[3],
          enc_access_token: c[4], expires_at: c[5], scopes: c[6]
        });
        if (row) cacheRow(row);
      });
    } else {
      const rest = await sbRest(
        "oauth_credentials?tenant_id=eq." + encodeURIComponent(ctx.tenantId) +
        "&user_id=eq." + encodeURIComponent(ctx.userId) +
        "&select=tenant_id,user_id,connector_id,provider,enc_access_token,expires_at,scopes"
      );
      if (rest.ok && Array.isArray(rest.json)) rest.json.forEach((rec) => { const row = rowFromDb(rec); if (row) cacheRow(row); });
    }
  }
  return listPublicMem(ctx);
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
    "insert into public.oauth_credentials (tenant_id, connector_id, user_id, enc_access_token, enc_refresh_token, kms_key_id, expires_at, provider, refresh_lock_until, updated_at) values (" +
    sqlUuid(row.tenantId) + "," + sqlUuid(connectorId) + "," + sqlUuid(row.userId) +
    ", decode('" + hex + "','hex'), decode('" + hex + "','hex'), 'ted-oauth', " + sqlText(row.expires_at) + "::timestamptz, " +
    sqlText(row.provider) + ", " + (row.refresh_lock_until ? sqlText(row.refresh_lock_until) + "::timestamptz" : "null") + ", now())" +
    " on conflict (tenant_id, user_id, provider) do update set connector_id = excluded.connector_id, enc_access_token = excluded.enc_access_token, enc_refresh_token = excluded.enc_refresh_token, expires_at = excluded.expires_at, refresh_lock_until = excluded.refresh_lock_until, updated_at = now()"
  );
  if (local && local.ok) return;
  if (local && !local.missing && local.error) throw new Error("oauth_persist_failed:" + local.error);
  const found = await sbRest(
    "oauth_credentials?tenant_id=eq." + encodeURIComponent(row.tenantId) +
    "&user_id=eq." + encodeURIComponent(row.userId) +
    "&provider=eq." + encodeURIComponent(row.provider) +
    "&select=id"
  );
  const body = {
    tenant_id: row.tenantId,
    connector_id: connectorId,
    user_id: row.userId,
    kms_key_id: "ted-oauth",
    expires_at: row.expires_at,
    provider: row.provider,
    enc_access_token: "\\x" + hex,
    enc_refresh_token: "\\x" + hex,
    refresh_lock_until: row.refresh_lock_until || null
  };
  if (found.ok && Array.isArray(found.json) && found.json[0]) {
    const patched = await sbRest(
      "oauth_credentials?id=eq." + encodeURIComponent(found.json[0].id) +
      "&tenant_id=eq." + encodeURIComponent(row.tenantId) +
      "&user_id=eq." + encodeURIComponent(row.userId) +
      "&provider=eq." + encodeURIComponent(row.provider),
      { method: "PATCH", body: JSON.stringify(body) }
    );
    if (!patched.ok && !patched.missing) throw new Error("oauth_persist_failed");
    return;
  }
  await sbRest("connectors?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=representation" },
    body: JSON.stringify({
      id: connectorId,
      tenant_id: row.tenantId,
      user_id: row.userId,
      provider: row.provider,
      name: row.provider,
      status: "connected",
      is_core: true
    })
  });
  const upserted = await sbRest("oauth_credentials?on_conflict=tenant_id,user_id,provider", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=representation" },
    body: JSON.stringify(body)
  });
  if (!upserted.ok && !upserted.missing) {
    const retry = await sbRest("oauth_credentials", { method: "POST", body: JSON.stringify(body) });
    if (!retry.ok && !retry.missing) throw new Error("oauth_persist_failed");
  }
}

async function persistDelete(ctx, provider) {
  if (!isUuid(ctx.tenantId) || !isUuid(ctx.userId)) return;
  const providers = googleFamily(provider) ? GOOGLE_FAMILY : [canonicalProvider(provider)];
  const inList = providers.map(sqlText).join(",");
  psql(
    "delete from public.oauth_credentials where tenant_id = " + sqlUuid(ctx.tenantId) +
    " and user_id = " + sqlUuid(ctx.userId) + " and provider in (" + inList + ")"
  );
  await sbRest(
    "oauth_credentials?tenant_id=eq." + encodeURIComponent(ctx.tenantId) +
    "&user_id=eq." + encodeURIComponent(ctx.userId) +
    "&provider=in.(" + providers.join(",") + ")",
    { method: "DELETE" }
  ).catch(() => null);
}

async function setRefreshLock(ctx, provider, untilIso) {
  if (CRM.enabled()) return;
  if (!isUuid(ctx.tenantId) || !isUuid(ctx.userId)) return;
  psql(
    "update public.oauth_credentials set refresh_lock_until = " + (untilIso ? sqlText(untilIso) + "::timestamptz" : "null") +
    " where tenant_id = " + sqlUuid(ctx.tenantId) + " and user_id = " + sqlUuid(ctx.userId) +
    " and provider = " + sqlText(canonicalProvider(provider))
  );
  await sbRest(
    "oauth_credentials?tenant_id=eq." + encodeURIComponent(ctx.tenantId) +
    "&user_id=eq." + encodeURIComponent(ctx.userId) +
    "&provider=eq." + encodeURIComponent(canonicalProvider(provider)),
    { method: "PATCH", body: JSON.stringify({ refresh_lock_until: untilIso || null }) }
  ).catch(() => null);
}

function lookupMem(ctx, provider) {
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

async function lookup(ctx, provider) {
  if (CRM.enabled()) return loadFromDb(ctx,provider);
  const hit = lookupMem(ctx, provider);
  if (hit) return hit;
  return loadFromDb(ctx, provider);
}

async function putTokens(ctx, provider, tokens, previous) {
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
    provider: p,
    scopes: Array.isArray(tokens.scopes) ? tokens.scopes : [],
    read_only: tokens.read_only === true,
    personal: tokens.personal === true,
    suite: tokens.suite === true,
    connected_at: tokens.connected_at || Date.now(),
    obtained_at: Date.now()
  };
  if (!payload.access_token) return { ok: false, error: "token_missing" };
  const row = {
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    provider: p,
    connectorId: tokens.connector_id || crypto.randomUUID(),
    enc: OAUTH.seal(ctx.tenantId, ctx.userId, payload),
    expires_at: tokens.non_expiring ? null : new Date(Date.now() + expiresIn * 1000).toISOString(),
    scopes: tokens.scopes || [],
    refresh_lock_until: null
  };
  if (CRM.enabled()) {
    await CRM.save(deps.fetch,row,previous);
    return { ok:true, credential:publicRow(row) };
  }
  creds.set(keyOf(ctx, p), row);
  if (googleFamily(p) && p !== "google") creds.set(keyOf(ctx, "google"), Object.assign({}, row, { provider: "google" }));
  await persist(row);
  if (googleFamily(p) && p !== "google") await persist(Object.assign({}, row, { provider: "google" }));
  return { ok: true, credential: publicRow(row) };
}

function unsealRow(ctx, row) {
  if (!row) return null;
  if (row.tenantId !== ctx.tenantId || row.userId !== ctx.userId) return null;
  return OAUTH.unseal(ctx.tenantId, ctx.userId, row.enc);
}

async function peekPublic(ctx, provider) {
  const row = await lookup(ctx, provider);
  if (!row) return null;
  if (row.tenantId !== ctx.tenantId || row.userId !== ctx.userId) return null;
  return publicRow(row);
}

function listPublicMem(ctx) {
  const out = [];
  for (const row of creds.values()) {
    if (row.tenantId === ctx.tenantId && row.userId === ctx.userId) out.push(publicRow(row));
  }
  return out;
}

async function listPublic(ctx) {
  return listFromDb(ctx);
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
      scopes: typeof j.scope==="string" ? j.scope.split(/[ ,]+/).filter(Boolean) : tokens.scopes,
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
  const installationId = String((tokens && tokens.installation_id) || "");
  if (!installationId) return { ok: false, error: "not_connected" };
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

function access(row,tokens,accessToken=tokens.access_token) {
  return {ok:true,access_token:accessToken,provider:row.provider,read_only:tokens.read_only,
    connector_id:row.connectorId,scopes:tokens.scopes || []};
}

async function ensureAccess(ctx, provider) {
  if (!ctx || !ctx.tenantId || !ctx.userId) return { ok: false, error: "tenant_user_required" };
  const p = canonicalProvider(provider);
  let row = await lookup(ctx, p);
  if (!row) return { ok: false, error: "not_connected" };
  if (row.tenantId !== ctx.tenantId || row.userId !== ctx.userId) return { ok: false, error: "forbidden" };
  const exp = Date.parse(row.expires_at || 0);
  if (row.expires_at === null || (exp && exp - Date.now() > SKEW_MS)) {
    const tokens = unsealRow(ctx, row);
    if (!tokens || !tokens.access_token) return { ok: false, error: "token_unseal_failed" };
    return access(row,tokens);
  }
  const lockKey = keyOf(ctx, row.provider);
  if (locks.has(lockKey)) return locks.get(lockKey);
  const dbLock = row.refresh_lock_until && Date.parse(row.refresh_lock_until) > Date.now();
  if (dbLock) {
    await new Promise((r) => setTimeout(r, 50));
    const again = await loadFromDb(ctx, p);
    if (again && Date.parse(again.expires_at || 0) - Date.now() > SKEW_MS) {
      const tokens = unsealRow(ctx, again);
      if (tokens && tokens.access_token) return access(again,tokens);
    }
  }
  const job = (async () => {
    const current = await lookup(ctx, p);
    if (!current) return { ok:false, error:"not_connected" };
    if (current.connectorId !== row.connectorId || current.provider !== row.provider) return {ok:false,error:"connection_changed"};
    const still = current && Date.parse(current.expires_at || 0) - Date.now() > SKEW_MS;
    if (still) {
      const tokens = unsealRow(ctx, current);
      return tokens && tokens.access_token
        ? access(current,tokens)
        : { ok: false, error: "token_unseal_failed" };
    }
    const tokens = unsealRow(ctx, current || row);
    if (!tokens) return { ok: false, error: "token_unseal_failed" };
    const until = new Date(Date.now() + LOCK_MS).toISOString();
    await setRefreshLock(ctx, row.provider, until);
    const refreshed = await refreshProvider(current.provider, tokens);
    if (!refreshed.ok) {
      await setRefreshLock(ctx, row.provider, null);
      if (tokens.access_token && Date.parse(row.expires_at || 0) > Date.now()) {
        return access(row,tokens);
      }
      return refreshed;
    }
    await putTokens(ctx, row.provider, Object.assign({}, refreshed.tokens, {
      connector_id: current.connectorId,
      connected_at: tokens.connected_at || tokens.obtained_at,
      suite: tokens.suite,
      scopes: refreshed.tokens.scopes || tokens.scopes,
      read_only: tokens.read_only,
      installation_id: refreshed.tokens.installation_id || tokens.installation_id
    }), current);
    await setRefreshLock(ctx, row.provider, null);
    return access(current,{...tokens,scopes:refreshed.tokens.scopes || tokens.scopes},refreshed.tokens.access_token);
  })().finally(() => locks.delete(lockKey));
  locks.set(lockKey, job);
  return job;
}

async function revokeUpstream(provider, tokens) {
  if (!tokens) return;
  try {
    if (googleFamily(provider)) {
      const token = tokens.refresh_token || tokens.access_token;
      if (!token) return;
      await deps.fetch("https://oauth2.googleapis.com/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "token=" + encodeURIComponent(token),
        signal: AbortSignal.timeout(5000)
      });
    } else if (provider === "github") {
      const id = OAUTH.clientId("github");
      const secret = OAUTH.clientSecret("github");
      if (id && secret && tokens.access_token) {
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
  const row = await lookup(ctx, p);
  if (!row) return { ok: false, error: "not_found" };
  if (row.tenantId !== ctx.tenantId || row.userId !== ctx.userId) return { ok: false, error: "forbidden" };
  const tokens = unsealRow(ctx, row);
  if (CRM.enabled()) {
    const names = googleFamily(p) ? GOOGLE_FAMILY : [p];
    const rows = await CRM.list(deps.fetch,ctx,names);
    await CRM.remove(deps.fetch,ctx,names);
    await Promise.all(rows.map(r=>{
      const t=unsealRow(ctx,r);
      return t && !t.personal ? revokeUpstream(r.provider,t) : null;
    }));
    return {ok:true,revoked:true,provider:p};
  }
  await revokeUpstream(row.provider, tokens);
  creds.delete(keyOf(ctx, row.provider));
  if (googleFamily(row.provider) || googleFamily(p)) {
    GOOGLE_FAMILY.forEach((g) => {
      const other = creds.get(keyOf(ctx, g));
      if (other && other.userId === ctx.userId && other.tenantId === ctx.tenantId) creds.delete(keyOf(ctx, g));
    });
  }
  await persistDelete(ctx, googleFamily(p) ? "google" : row.provider);
  return { ok: true, revoked: true, provider: row.provider };
}

async function stealAttempt(ctx, provider, other) {
  const row = await lookup(other, provider);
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
  listFromDb,
  loadFromDb,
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
