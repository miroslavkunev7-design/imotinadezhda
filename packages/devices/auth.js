// Device pairing, HMAC, optional mTLS. Secrets come from env only.
"use strict";

const crypto = require("crypto");
const STORE = require("./store.js");

const MAX_SKEW_MS = 5 * 60 * 1000;
const PAIR_TTL_MS = 10 * 60 * 1000;

function runtimeSecret() {
  return process.env.TED_RUNTIME_SECRET ||
    (process.env.TED_DEVICES_TEST === "1" || process.env.TED_SAFETY_TEST === "1" ? "ted-devices-test-secret" : "");
}

function mtlsCa() {
  return process.env.DESKTOP_MTLS_CA || "";
}

function hashSecret(value) {
  return crypto.createHash("sha256").update(String(value || "")).digest("hex");
}

function hmacHex(secret, payload) {
  return crypto.createHmac("sha256", String(secret || "")).update(String(payload || "")).digest("hex");
}

function timingSafeEqual(a, b) {
  const left = Buffer.from(String(a || ""), "utf8");
  const right = Buffer.from(String(b || ""), "utf8");
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function pairingCode() {
  return crypto.randomBytes(16).toString("hex");
}

function deviceSecret() {
  return crypto.randomBytes(24).toString("hex");
}

function signPayload(deviceId, ts, body) {
  return String(deviceId || "") + ":" + String(ts || "") + ":" + String(body || "");
}

function issueCredentials(deviceId, extra) {
  const secret = deviceSecret();
  const code = pairingCode();
  const expires = new Date(Date.now() + PAIR_TTL_MS).toISOString();
  const src = extra || {};
  STORE.saveCred(deviceId, {
    id: STORE.rid(),
    tenant_id: src.tenant_id,
    user_id: src.user_id,
    device_id: deviceId,
    hmac_secret: secret,
    hmac_secret_hash: hashSecret(secret),
    pairing_code: code,
    pairing_code_hash: hashSecret(code),
    paired: false,
    mtls_fp: src.mtls_fp || src.cert_fp || null,
    expires_at: expires
  });
  return { secret, pairing_code: code, expires_at: expires };
}

function trustedMtlsProxy(headers) {
  const h = headers || {};
  if (h["x-ssl-client-verify"] === "SUCCESS") return true;
  if (h["x-forwarded-client-cert"]) return true;
  if (process.env.TED_DEVICES_TEST === "1" && h["x-ted-mtls-trusted"] === "1") return true;
  return false;
}

function presentedFingerprint(headers) {
  const h = headers || {};
  const forwarded = String(h["x-forwarded-client-cert"] || "");
  const hashMatch = forwarded.match(/(?:^|;|\s)Hash=([A-Fa-f0-9:]+)/);
  if (hashMatch) return hashMatch[1].replace(/:/g, "").toLowerCase();
  if (process.env.TED_DEVICES_TEST === "1") {
    return String(h["x-ted-client-cert-fp"] || h["x-client-cert-fp"] || "").toLowerCase();
  }
  return "";
}

function verifyMtls(headers, device, cred) {
  const ca = mtlsCa();
  if (!ca) return { ok: true, skipped: true };
  if (!trustedMtlsProxy(headers)) return { ok: false, error: "mtls_untrusted_proxy" };
  const fp = presentedFingerprint(headers);
  if (!fp) return { ok: false, error: "mtls_required" };
  const expected = String((device && device.cert_fp) || (cred && cred.mtls_fp) || "").toLowerCase();
  if (!expected) return { ok: false, error: "mtls_unbound" };
  if (!timingSafeEqual(fp, expected)) return { ok: false, error: "mtls_mismatch" };
  return { ok: true };
}

async function verifyDeviceRequest(reqLike, bodyText) {
  const headers = (reqLike && reqLike.headers) || {};
  const deviceId = String(headers["x-ted-device-id"] || (reqLike && reqLike.device_id) || "");
  const ts = String(headers["x-ted-device-ts"] || (reqLike && reqLike.ts) || "");
  const sig = String(headers["x-ted-device-sig"] || (reqLike && reqLike.sig) || "");
  if (!deviceId || !ts || !sig) return { ok: false, error: "device_auth_required" };
  const skew = Math.abs(Date.now() - Number(ts));
  if (!Number.isFinite(Number(ts)) || skew > MAX_SKEW_MS) return { ok: false, error: "device_ts_invalid" };
  await STORE.hydrateDeviceById(deviceId);
  await STORE.hydrateCred(deviceId);
  const cred = STORE.getCred(deviceId);
  const device = STORE.getDeviceAnyUser(deviceId);
  if (!cred || !device) return { ok: false, error: "unknown_device" };
  if (device.status === "revoked") return { ok: false, error: "device_revoked" };
  if (cred.paired !== true) return { ok: false, error: "device_unpaired" };
  const mtls = verifyMtls(headers, device, cred);
  if (!mtls.ok) return mtls;
  const secret = cred.hmac_secret;
  if (!secret) return { ok: false, error: "device_secret_missing" };
  const expected = hmacHex(secret, signPayload(deviceId, ts, bodyText || ""));
  if (!timingSafeEqual(sig, expected)) return { ok: false, error: "bad_device_sig" };
  return { ok: true, device, cred, ctx: { tenantId: device.tenant_id, userId: device.user_id } };
}

async function verifyDeviceFrame(body, rawText) {
  const src = body && typeof body === "object" ? body : {};
  return verifyDeviceRequest({
    headers: {
      "x-ted-device-id": src.device_id || src.deviceId,
      "x-ted-device-ts": src.ts,
      "x-ted-device-sig": src.sig
    }
  }, rawText || "");
}

async function pairDevice(ctx, deviceId, code, presentedSecret) {
  await STORE.hydrateDeviceById(deviceId);
  await STORE.hydrateCred(deviceId);
  const cred = STORE.getCred(deviceId);
  const device = STORE.getDeviceAnyUser(deviceId);
  if (!cred || !device) return { ok: false, error: "unknown_device" };
  if (ctx && ctx.tenantId && ctx.userId && ctx.tenantId !== "device") {
    if (String(device.tenant_id) !== String(ctx.tenantId) || String(device.user_id) !== String(ctx.userId)) {
      return { ok: false, error: "forbidden", status: 403 };
    }
  }
  if (cred.paired === true || device.status === "paired" || device.status === "online") {
    return { ok: false, error: "already_paired" };
  }
  if (device.status === "revoked") return { ok: false, error: "device_revoked" };
  if (!presentedSecret) return { ok: false, error: "device_secret_required" };
  if (cred.expires_at && Date.parse(cred.expires_at) < Date.now()) return { ok: false, error: "pairing_expired" };
  if (!cred.pairing_code_hash || !timingSafeEqual(hashSecret(code), cred.pairing_code_hash)) {
    return { ok: false, error: "bad_pairing_code" };
  }
  if (!timingSafeEqual(hashSecret(presentedSecret), cred.hmac_secret_hash)) {
    return { ok: false, error: "bad_device_secret" };
  }
  cred.paired = true;
  cred.pairing_code = null;
  cred.pairing_code_hash = null;
  cred.expires_at = null;
  STORE.saveCred(deviceId, cred);
  device.status = "paired";
  device.updated_at = new Date().toISOString();
  STORE.saveDevice({ tenantId: device.tenant_id, userId: device.user_id }, device);
  await STORE.persistCred(Object.assign({}, cred, { tenant_id: device.tenant_id, user_id: device.user_id, device_id: device.id }));
  await STORE.persistDevice(device);
  return { ok: true, device: STORE.publicDevice(device) };
}

module.exports = {
  runtimeSecret,
  mtlsCa,
  hashSecret,
  hmacHex,
  signPayload,
  issueCredentials,
  verifyMtls,
  verifyDeviceRequest,
  verifyDeviceFrame,
  pairDevice,
  trustedMtlsProxy,
  MAX_SKEW_MS,
  PAIR_TTL_MS
};
