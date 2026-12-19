// Shared HTTP helper for LLM providers. Timeouts, 429/5xx, and network errors are retryable.
"use strict";

function env(name) {
  return String(process.env[name] || "");
}

function makeError(message, extra) {
  const e = new Error(message);
  Object.assign(e, extra || {});
  e.retryable = !!(e.retryable || e.timeout || e.network || e.status === 429 || (e.status >= 500 && e.status <= 599));
  return e;
}

async function request(url, init, opts) {
  const o = opts || {};
  const timeoutMs = Math.max(20, Number(o.timeoutMs) || 20000);
  const fetchFn = o.fetch || globalThis.fetch;
  const ctrl = typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : null;
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(makeError("timeout", { timeout: true, status: 0 })), timeoutMs);
  });
  try {
    const res = await Promise.race([
      fetchFn(url, Object.assign({}, init || {}, ctrl ? { signal: ctrl } : {})),
      timeout
    ]);
    clearTimeout(timer);
    const text = await res.text();
    let json = {};
    try { json = text ? JSON.parse(text) : {}; } catch (e) { json = { raw: text }; }
    if (!res.ok) {
      const msg = (json.error && (json.error.message || json.error)) || ("HTTP " + res.status);
      throw makeError(String(msg), { status: res.status, quota: res.status === 429, body: json });
    }
    return { res, json, text };
  } catch (e) {
    clearTimeout(timer);
    if (e && (e.retryable || e.status)) throw e;
    const msg = String(e && e.message || e);
    const timeoutHit = /timeout|aborted|AbortError/i.test(msg) || (e && e.name === "AbortError");
    throw makeError(msg, { timeout: timeoutHit, network: !timeoutHit, status: 0 });
  }
}

async function* iterateSse(text) {
  const chunks = String(text || "").split(/\n/);
  for (const line of chunks) {
    const s = line.replace(/^data:\s*/, "").trim();
    if (!s || s === "[DONE]") continue;
    try { yield JSON.parse(s); } catch (e) { /* skip malformed sse line */ }
  }
}

module.exports = { env, makeError, request, iterateSse };
