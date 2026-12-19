// Tenant/user isolated vault over vault_items. List never returns raw secrets.
"use strict";

const crypto = require("crypto");
const KMS = require("./kms.js");
const OP = require("./onepassword.js");
const REDACT = require("../safety/redact.js");

const store = new Map();

function rid() { return crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString("hex"); }
function ctxOk(ctx) { return ctx && ctx.tenantId && ctx.userId; }
function keyOf(ctx) { return ctx.tenantId + ":" + ctx.userId; }

function tenantList(ctx) {
  const k = keyOf(ctx);
  if (!store.has(k)) store.set(k, []);
  return store.get(k);
}

function resetVault() { store.clear(); }

function publicItem(row) {
  return {
    id: row.id,
    tenant_id: row.tenantId,
    user_id: row.userId,
    kind: row.kind,
    label: row.label,
    op_ref: row.op_ref || null,
    kms_key_id: row.kms_key_id || null,
    last_used_at: row.last_used_at || null,
    created_at: row.created_at
  };
}

function putItem(ctx, input) {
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
  persist(ctx, rec).catch(() => null);
  return { ok: true, item: publicItem(rec) };
}

async function persist(ctx, rec) {
  const sbUrl = process.env.SUPABASE_URL || process.env.ND_SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!sbUrl || !key || typeof fetch !== "function") return;
  await fetch(String(sbUrl).replace(/\/$/, "") + "/rest/v1/vault_items", {
    method: "POST",
    headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json", Prefer: "return=minimal" },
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
    }),
    signal: AbortSignal.timeout(5000)
  }).catch(() => null);
}

function listItems(ctx) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required", items: [] };
  return { ok: true, items: tenantList(ctx).filter((r) => r.tenantId === ctx.tenantId && r.userId === ctx.userId).map(publicItem) };
}

function getItem(ctx, id, opts) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const row = [...store.values()].flat().find((r) => r.id === id);
  if (!row) return { ok: false, error: "not_found" };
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

async function useLogin(ctx, id, opts) {
  const listed = getItem(ctx, id, { reveal: false });
  if (!listed.ok) return listed;
  const row = tenantList(ctx).find((r) => r.id === id);
  if (row && row.op_ref) {
    const op = await OP.readItem(row.op_ref, opts);
    if (!op.ok) return op;
    return { ok: true, item: publicItem(row), username: op.username, filled: true };
  }
  const revealed = getItem(ctx, id, { reveal: true });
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
  useLogin,
  resetVault,
  publicItem,
  encryptForTest,
  decryptForTest,
  kms: KMS,
  onepassword: OP
};
