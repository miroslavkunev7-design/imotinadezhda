// 1Password Service Account adapter. Never writes secret values to logs or chat.
"use strict";

const REDACT = require("../safety/redact.js");

function token() {
  return process.env.OP_SERVICE_ACCOUNT_TOKEN || "";
}

function configured() {
  return !!token();
}

function connectHost() {
  const raw = process.env.OP_CONNECT_HOST || "https://api.1password.com";
  let u;
  try { u = new URL(raw); } catch (e) { return null; }
  if (u.protocol === "https:") return u.origin;
  if (u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost")) return u.origin;
  return null;
}

async function opFetch(path, init) {
  const t = token();
  if (!t) return { ok: false, error: "op_not_configured" };
  const fetchFn = (init && init.fetch) || globalThis.fetch;
  const base = connectHost();
  if (!base) return { ok: false, error: "op_host_invalid" };
  const r = await fetchFn(String(base).replace(/\/$/, "") + path, Object.assign({
    method: "GET",
    headers: { Authorization: "Bearer " + t, Accept: "application/json" },
    signal: AbortSignal.timeout(8000)
  }, init || {}));
  const json = await r.json().catch(() => null);
  return { ok: r.ok, status: r.status, json };
}

async function listVaults(opts) {
  if (!configured()) return { ok: false, error: "op_not_configured", vaults: [] };
  const r = await opFetch("/v1/vaults", opts);
  const vaults = Array.isArray(r.json) ? r.json.map((v) => ({ id: v.id, name: v.name })) : [];
  return { ok: r.ok, vaults };
}

async function readItem(ref, opts) {
  if (!configured()) return { ok: false, error: "op_not_configured" };
  const src = String(ref || "");
  const m = src.match(/^op:\/\/([^/]+)\/([^/]+)(?:\/(.+))?$/);
  const vault = (opts && opts.vault) || (m && m[1]);
  const item = (opts && opts.item) || (m && m[2]) || src;
  if (!vault || !item) return { ok: false, error: "op_ref_invalid" };
  const r = await opFetch("/v1/vaults/" + encodeURIComponent(vault) + "/items/" + encodeURIComponent(item), opts);
  if (!r.ok) return { ok: false, error: "op_read_failed" };
  const fields = (r.json && r.json.fields) || [];
  const username = (fields.find((f) => f.purpose === "USERNAME" || f.id === "username") || {}).value || "";
  const password = (fields.find((f) => f.purpose === "PASSWORD" || f.id === "password") || {}).value || "";
  if (password) REDACT.rememberSecret(password);
  return {
    ok: true,
    label: (r.json && r.json.title) || item,
    username,
    secret: password,
    public: { label: (r.json && r.json.title) || item, username, has_secret: !!password }
  };
}

module.exports = { configured, listVaults, readItem, connectHost };
