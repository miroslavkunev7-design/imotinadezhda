// Envelope encryption AES-256-GCM. ENCRYPTION_KEY and optional KMS_KEY_ID. Fail-closed in production.
"use strict";

const crypto = require("crypto");

function isProd() {
  return process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production" || process.env.VERCEL === "1" || process.env.TED_FORCE_PROD === "1";
}

function masterKey() {
  const raw = process.env.ENCRYPTION_KEY || "";
  if (raw) {
    if (/^[0-9a-f]{64}$/i.test(raw)) return Buffer.from(raw, "hex");
    return crypto.createHash("sha256").update(String(raw)).digest();
  }
  if (process.env.KMS_KEY_ID && process.env.ENCRYPTION_KEY) {
    return crypto.createHash("sha256").update(String(process.env.ENCRYPTION_KEY)).digest();
  }
  if (isProd()) return null;
  if (process.env.TED_VAULT_DEV === "1") return crypto.createHash("sha256").update("ted-vault-dev").digest();
  return null;
}

function requireKey() {
  const key = masterKey();
  if (!key) {
    const err = new Error("vault_key_missing");
    err.code = "vault_key_missing";
    throw err;
  }
  return key;
}

function aesGcmEncrypt(key, plaintext) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(Buffer.from(plaintext)), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, data]);
}

function aesGcmDecrypt(key, blob) {
  const buf = Buffer.isBuffer(blob) ? blob : Buffer.from(String(blob).replace(/^\\x/, ""), "hex");
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const data = buf.subarray(28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]);
}

function wrapDek(dek) {
  const mk = requireKey();
  return aesGcmEncrypt(mk, dek);
}

function unwrapDek(wrapped) {
  const mk = requireKey();
  return aesGcmDecrypt(mk, wrapped);
}

function encryptSecret(plaintext) {
  const dek = crypto.randomBytes(32);
  const ciphertext = aesGcmEncrypt(dek, Buffer.from(String(plaintext), "utf8"));
  const encDek = wrapDek(dek);
  return {
    kms_ciphertext: ciphertext,
    enc_dek: encDek,
    kms_key_id: process.env.KMS_KEY_ID || "local-aes-256-gcm",
    alg: "AES-256-GCM"
  };
}

function decryptSecret(record) {
  if (!record) throw new Error("missing_record");
  const dek = unwrapDek(record.enc_dek);
  return aesGcmDecrypt(dek, record.kms_ciphertext).toString("utf8");
}

function toBytea(buf) {
  return "\\x" + Buffer.from(buf).toString("hex");
}

function fromBytea(v) {
  if (!v) return null;
  if (Buffer.isBuffer(v)) return v;
  const s = String(v);
  if (s.startsWith("\\x")) return Buffer.from(s.slice(2), "hex");
  return Buffer.from(s, "base64");
}

module.exports = {
  isProd,
  masterKey,
  requireKey,
  encryptSecret,
  decryptSecret,
  toBytea,
  fromBytea,
  aesGcmEncrypt,
  aesGcmDecrypt
};
