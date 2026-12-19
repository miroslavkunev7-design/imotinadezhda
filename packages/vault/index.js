// Tenant/user isolated vault over vault_items. List never returns raw secrets.
"use strict";

const crypto = require("crypto");
const { spawnSync } = require("child_process");
const KMS = require("./kms.js");
const OP = require("./onepassword.js");
const REDACT = require("../safety/redact.js");

const store = new Map();

function rid() { return crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString("hex"); }
function ctxOk(ctx) { return ctx && ctx.tenantId && ctx.userId; }
function keyOf(ctx) { return ctx.tenantId + ":" + ctx.userId; }
function isUuid(v) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || "")); }

function tenantList(ctx) {
  const k = keyOf(ctx);
  if (!store.has(k)) store.set(k, []);
  return store.get(k);
}

function resetVault() { store.clear(); }

function publicItem(row) {
  return {
    id: row.id,
    tenant_id: row.tenantId || row.tenant_id,
    user_id: row.userId || row.user_id,
    kind: row.kind,
    label: row.label,
    op_ref: row.op_ref || null,
    kms_key_id: row.kms_key_id || null,
    last_used_at: row.last_used_at || null,
    created_at: row.created_at
  };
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
  const r = await fetch(url + "/rest/v1/" + rel, Object.assign({ signal: AbortSignal.timeout(5000) }, init || {}, { headers }));
  if (r.status === 204) return { ok: true, json: null };
  const json = await r.json().catch(() => null);
  return { ok: r.ok, status: r.status, json };
}

function psql(sql) {
  const db = process.env.TED_SAFETY_PG_DB || process.env.TED_VAULT_PG_DB || "";
  const url = process.env.DATABASE_URL || "";
  if (!url && !db) return { ok: false, missing: true };
  const args = url
    ? ["psql", url, "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", sql]
    : ["sudo", "-u", "postgres", "psql", "-d", db, "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", sql];
  const r = spawnSync(args[0], args.slice(1), { encoding: "utf8" });
  if (r.error || r.status !== 0) return { ok: false };
  return { ok: true, stdout: String(r.stdout || "") };
}

async function persist(ctx, rec) {
  if (isUuid(rec.id) && isUuid(ctx.tenantId) && isUuid(ctx.userId)) {
    const hex = rec.kms_ciphertext ? Buffer.from(rec.kms_ciphertext).toString("hex") : "";
    const dek = rec.enc_dek ? Buffer.from(rec.enc_dek).toString("hex") : "";
    psql(
      "insert into public.vault_items (id, tenant_id, user_id, kind, label, op_ref, kms_key_id, kms_ciphertext, enc_dek) values (" +
      "'" + rec.id + "'::uuid,'" + ctx.tenantId + "'::uuid,'" + ctx.userId + "'::uuid,'" +
      String(rec.kind).replace(/'/g, "''") + "','" + String(rec.label).replace(/'/g, "''") + "'," +
      (rec.op_ref ? "'" + String(rec.op_ref).replace(/'/g, "''") + "'" : "null") + "," +
      (rec.kms_key_id ? "'" + String(rec.kms_key_id).replace(/'/g, "''") + "'" : "null") + "," +
      (hex ? "decode('" + hex + "','hex')" : "null") + "," +
      (dek ? "decode('" + dek + "','hex')" : "null") + ")"
    );
  }
  await sbRest("vault_items", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      id: rec.id,
      tenant_id: ctx.tenantId,
      user_id: ctx.userId,
      kind: rec.kind,
      label: rec.label,
      op_ref: rec.op_ref,
      kms_key_id: rec.kms_key_id,
      kms_ciphertext: rec.kms_ciphertext ? KMS.toBytea(rec.kms_ciphertext) : null,
      enc_dek: rec.enc_dek ? KMS.toBytea(rec.enc_dek) : null
    })
  }).catch(() => null);
}

async function remoteList(ctx) {
  const rest = await sbRest(
    "vault_items?tenant_id=eq." + encodeURIComponent(ctx.tenantId) +
    "&user_id=eq." + encodeURIComponent(ctx.userId) +
    "&select=id,tenant_id,user_id,kind,label,op_ref,kms_key_id,last_used_at,created_at"
  );
  if (rest.ok && Array.isArray(rest.json)) return rest.json;
  return [];
}

async function remoteGet(ctx, id) {
  const rest = await sbRest(
    "vault_items?id=eq." + encodeURIComponent(id) +
    "&tenant_id=eq." + encodeURIComponent(ctx.tenantId) +
    "&user_id=eq." + encodeURIComponent(ctx.userId) +
    "&select=id,tenant_id,user_id,kind,label,op_ref,kms_key_id,last_used_at,created_at,kms_ciphertext,enc_dek"
  );
  if (rest.ok && Array.isArray(rest.json) && rest.json[0]) return rest.json[0];
  return null;
}

async function putItem(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const src = input && typeof input === "object" ? input : {};
  const kind = ["login", "card", "secret", "env"].indexOf(src.kind) !== -1 ? src.kind : "secret";
  const value = src.value != null ? String(src.value) : (src.secret != null ? String(src.secret) : "");
  if (!value && !src.op_ref) return { ok: false, error: "value_required" };
  let sealed;
  try {
    sealed = value ? KMS.encryptSecret(value) : { kms_ciphertext: null, enc_dek: null, kms_key_id: process.env.KMS_KEY_ID || null };
  } catch (e) {
    return { ok: false, error: e.code || "vault_key_missing", fail_closed: true };
  }
  if (value) REDACT.rememberSecret(value);
  const rec = {
    id: src.id || rid(),
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    kind,
    label: String(src.label || kind).slice(0, 80),
    op_ref: src.op_ref || null,
    kms_ciphertext: sealed.kms_ciphertext,
    enc_dek: sealed.enc_dek,
    kms_key_id: sealed.kms_key_id,
    created_at: new Date().toISOString(),
    last_used_at: null
  };
  tenantList(ctx).push(rec);
  await persist(ctx, rec);
  return { ok: true, item: publicItem(rec) };
}

async function listItems(ctx) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required", items: [] };
  const local = tenantList(ctx).filter((r) => r.tenantId === ctx.tenantId && r.userId === ctx.userId).map(publicItem);
  const remote = await remoteList(ctx);
  const seen = new Set(local.map((r) => r.id));
  remote.forEach((row) => {
    if (row && row.tenant_id === ctx.tenantId && row.user_id === ctx.userId && !seen.has(row.id)) {
      local.push(publicItem(row));
    }
  });
  return { ok: true, items: local };
}

async function getItem(ctx, id, opts) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  let row = tenantList(ctx).find((r) => r.id === id);
  if (!row) {
    const remote = await remoteGet(ctx, id);
    if (remote) {
      if (remote.tenant_id !== ctx.tenantId || remote.user_id !== ctx.userId) return { ok: false, error: "forbidden" };
      row = {
        id: remote.id,
        tenantId: remote.tenant_id,
        userId: remote.user_id,
        kind: remote.kind,
        label: remote.label,
        op_ref: remote.op_ref,
        kms_key_id: remote.kms_key_id,
        kms_ciphertext: remote.kms_ciphertext ? KMS.fromBytea(remote.kms_ciphertext) : null,
        enc_dek: remote.enc_dek ? KMS.fromBytea(remote.enc_dek) : null,
        last_used_at: remote.last_used_at,
        created_at: remote.created_at
      };
    }
  }
  if (!row) {
    const foreign = [...store.values()].flat().find((r) => r.id === id);
    if (foreign) return { ok: false, error: "forbidden" };
    return { ok: false, error: "not_found" };
  }
  if (row.tenantId !== ctx.tenantId || row.userId !== ctx.userId) return { ok: false, error: "forbidden" };
  if (!(opts && opts.reveal)) return { ok: true, item: publicItem(row) };
  try {
    const secret = row.kms_ciphertext ? KMS.decryptSecret(row) : null;
    if (secret) REDACT.rememberSecret(secret);
    row.last_used_at = new Date().toISOString();
    return { ok: true, item: publicItem(row), secret };
  } catch (e) {
    return { ok: false, error: e.code || "decrypt_failed", fail_closed: true };
  }
}

async function deleteItem(ctx, id) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const list = tenantList(ctx);
  const idx = list.findIndex((r) => r.id === id && r.tenantId === ctx.tenantId && r.userId === ctx.userId);
  if (idx >= 0) list.splice(idx, 1);
  if (isUuid(id)) {
    psql("delete from public.vault_items where id = '" + id + "'::uuid and tenant_id = '" + ctx.tenantId + "'::uuid and user_id = '" + ctx.userId + "'::uuid");
  }
  await sbRest(
    "vault_items?id=eq." + encodeURIComponent(id) +
    "&tenant_id=eq." + encodeURIComponent(ctx.tenantId) +
    "&user_id=eq." + encodeURIComponent(ctx.userId),
    { method: "DELETE" }
  ).catch(() => null);
  if (idx < 0 && !restReady()) return { ok: false, error: "not_found" };
  return { ok: true, id };
}

async function useLogin(ctx, id, opts) {
  const listed = await getItem(ctx, id, { reveal: false });
  if (!listed.ok) return listed;
  const row = tenantList(ctx).find((r) => r.id === id);
  if (row && row.op_ref) {
    const op = await OP.readItem(row.op_ref, opts);
    if (!op.ok) return op;
    return { ok: true, item: publicItem(row), username: op.username, filled: true };
  }
  const revealed = await getItem(ctx, id, { reveal: true });
  if (!revealed.ok) return revealed;
  return { ok: true, item: revealed.item, filled: true };
}

function encryptForTest(value) {
  return KMS.encryptSecret(value);
}

function decryptForTest(rec) {
  return KMS.decryptSecret(rec);
}

module.exports = {
  putItem,
  listItems,
  getItem,
  deleteItem,
  useLogin,
  resetVault,
  publicItem,
  encryptForTest,
  decryptForTest,
  kms: KMS,
  onepassword: OP
};
