// Stage 11 HMAC / JWT helpers. timingSafeEqual; fail closed.
"use strict";

const crypto = require("crypto");
const P = require("../runtime/persist.js");

function header(headers, name) {
  if (!headers) return "";
  const want = String(name).toLowerCase();
  const keys = Object.keys(headers);
  for (const k of keys) if (k.toLowerCase() === want) return String(headers[k] || "");
  return "";
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a || ""), "utf8");
  const right = Buffer.from(String(b || ""), "utf8");
  if (left.length !== right.length) {
    const dummy = Buffer.alloc(left.length || 1);
    crypto.timingSafeEqual(dummy, dummy);
    return false;
  }
  return crypto.timingSafeEqual(left, right);
}

function hmacHex(secret, payload, algo) {
  return crypto.createHmac(algo || "sha256", secret).update(payload).digest("hex");
}

function hmacB64(secret, payload, algo) {
  return crypto.createHmac(algo || "sha256", secret).update(payload).digest("base64");
}

function parseTs(raw) {
  if (raw == null || raw === "") return null;
  if (typeof raw === "boolean") return null;
  const n = Number(raw);
  if (Number.isFinite(n) && String(raw).trim() !== "") return n < 1e12 ? n * 1000 : n;
  const d = Date.parse(String(raw));
  return Number.isFinite(d) ? d : null;
}

function replayOk(ts, now, windowMs) {
  if (ts == null) return false;
  const window = windowMs || 5 * 60 * 1000;
  return Math.abs((now || Date.now()) - ts) <= window;
}

function secretOf(envName) {
  const v = envName ? process.env[envName] : "";
  return v ? String(v) : "";
}

function requireSecret(envName, opts) {
  const secret = secretOf(envName);
  if (!secret) {
    if (P.isProd() || (opts && opts.requireSecret)) return { ok: false, status: 503, error: "secret_unconfigured" };
    return { ok: false, status: 401, error: "secret_unconfigured" };
  }
  return { ok: true, secret };
}

function b64urlJson(part) {
  try {
    const json = Buffer.from(String(part || "").replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
    return JSON.parse(json);
  } catch (e) {
    return null;
  }
}

function b64url(buf) {
  return Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function signHs256(secret, headerObj, payloadObj) {
  const h = b64url(JSON.stringify(headerObj || { alg: "HS256", typ: "JWT" }));
  const p = b64url(JSON.stringify(payloadObj || {}));
  const sig = crypto.createHmac("sha256", secret).update(h + "." + p).digest();
  return h + "." + p + "." + b64url(sig);
}

function verifyHs256(token, secret) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return { ok: false, error: "invalid_jwt" };
  const expected = crypto.createHmac("sha256", secret).update(parts[0] + "." + parts[1]).digest();
  let given;
  try { given = Buffer.from(parts[2].replace(/-/g, "+").replace(/_/g, "/"), "base64"); }
  catch (e) { return { ok: false, error: "invalid_jwt" }; }
  if (given.length !== expected.length) {
    crypto.timingSafeEqual(expected, expected);
    return { ok: false, error: "invalid_signature" };
  }
  if (!crypto.timingSafeEqual(given, expected)) return { ok: false, error: "invalid_signature" };
  const headerObj = b64urlJson(parts[0]);
  const payload = b64urlJson(parts[1]);
  if (!headerObj || !payload) return { ok: false, error: "invalid_jwt" };
  return { ok: true, header: headerObj, payload };
}

const jwksCache = { keys: new Map(), fetchedAt: 0, jwksUri: "" };
const JWKS_TTL_MS = 60 * 60 * 1000;
const OPENID = "https://login.botframework.com/v1/.well-known/openidconfiguration";

function jwkToPem(jwk) {
  const key = crypto.createPublicKey({ key: jwk, format: "jwk" });
  return key.export({ type: "spki", format: "pem" });
}

async function fetchJson(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error("jwks_http_" + r.status);
  return r.json();
}

async function lookupJwksKey(kid) {
  const now = Date.now();
  if (kid && jwksCache.keys.has(kid) && now - jwksCache.fetchedAt < JWKS_TTL_MS) {
    return jwksCache.keys.get(kid);
  }
  const meta = await fetchJson(OPENID);
  const jwksUri = meta && meta.jwks_uri;
  if (!jwksUri) return null;
  const jwks = await fetchJson(jwksUri);
  jwksCache.keys.clear();
  (jwks.keys || []).forEach((k) => {
    if (k && k.kid) jwksCache.keys.set(k.kid, k);
  });
  jwksCache.fetchedAt = now;
  jwksCache.jwksUri = jwksUri;
  if (kid && jwksCache.keys.has(kid)) return jwksCache.keys.get(kid);
  return null;
}

async function pemForJwt(token) {
  const override = process.env.TEAMS_JWT_PUBLIC_KEY || "";
  if (override) return override;
  const parts = String(token || "").split(".");
  const head = b64urlJson(parts[0] || "");
  const kid = head && head.kid;
  if (!kid) return null;
  const jwk = await lookupJwksKey(kid);
  if (!jwk) return null;
  return jwkToPem(jwk);
}

function verifyRs256(token, pem) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3 || !pem) return { ok: false, error: "invalid_jwt" };
  try {
    const ok = crypto.verify(
      "RSA-SHA256",
      Buffer.from(parts[0] + "." + parts[1]),
      pem,
      Buffer.from(parts[2].replace(/-/g, "+").replace(/_/g, "/"), "base64")
    );
    if (!ok) return { ok: false, error: "invalid_signature" };
  } catch (e) {
    return { ok: false, error: "invalid_signature" };
  }
  const headerObj = b64urlJson(parts[0]);
  const payload = b64urlJson(parts[1]);
  if (!headerObj || !payload) return { ok: false, error: "invalid_jwt" };
  return { ok: true, header: headerObj, payload };
}

module.exports = {
  header, safeEqual, hmacHex, hmacB64, parseTs, replayOk, secretOf, requireSecret,
  b64urlJson, signHs256, verifyHs256, verifyRs256, pemForJwt, lookupJwksKey, jwkToPem
};
