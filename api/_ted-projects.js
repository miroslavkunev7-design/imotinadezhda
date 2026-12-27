// User projects for DeepShark: isolated per authenticated staff user.
// Stored in nd_secrets like personal learning, so self-hosted Supabase needs no new table.
"use strict";
const { createHash, randomBytes } = require("node:crypto");
const SB = require("./_supabase-env.js");

const MAX_PROJECTS = 40, MAX_TITLE = 78;
const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const safeId = id => typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
const norm = value => String(value || "").normalize("NFKC").replace(/\s+/gu, " ").trim();

function prefix(ctx) {
  if (!safeId(ctx?.userId) || !safeId(ctx?.tenantId)) throw Error("scope");
  return "tedproj:v1:" + digest([ctx.tenantId, ctx.userId]) + ":";
}

async function request(path, method = "GET", data) {
  const role = SB.serviceRole();
  if (!role) throw Error("storage");
  const headers = { apikey: role, Authorization: "Bearer " + role, "Content-Type": "application/json" };
  if (method !== "GET") headers.Prefer = (method === "POST" ? "resolution=merge-duplicates," : "") + "return=representation";
  const res = await fetch(SB.url() + "/rest/v1/" + path, {
    method, headers, body: data ? JSON.stringify(data) : undefined, cache: "no-store",
    redirect: "error", signal: AbortSignal.timeout(4500)
  });
  if (!res.ok) throw Error("storage");
  const rows = await res.json();
  if (!Array.isArray(rows)) throw Error("storage");
  return rows;
}

function itemFor(id, title, createdAt) {
  const name = norm(title);
  if (!safeId(id) || !name || name.length > MAX_TITLE) throw Error("item");
  return { id, title: name, created_at: createdAt || new Date().toISOString() };
}

async function list(ctx) {
  const scope = prefix(ctx);
  const rows = await request("nd_secrets?select=key,value,updated_at&key=like." + encodeURIComponent(scope) +
    "*&order=updated_at.desc&limit=" + (MAX_PROJECTS + 1));
  return rows.map(({ key, value }) => {
    const item = itemFor(value?.id, value?.title, value?.created_at);
    if (key !== scope + item.id) throw Error("scope");
    return item;
  });
}

async function get(ctx, id) {
  if (!safeId(id)) return null;
  const scope = prefix(ctx);
  const rows = await request("nd_secrets?select=key,value&key=eq." + encodeURIComponent(scope + id) + "&limit=1");
  if (!rows[0]) return null;
  const item = itemFor(rows[0].value?.id, rows[0].value?.title, rows[0].value?.created_at);
  if (rows[0].key !== scope + item.id || item.id !== id) throw Error("scope");
  return item;
}

async function create(ctx, title) {
  const items = await list(ctx);
  if (items.length >= MAX_PROJECTS) throw Error("limit");
  const item = itemFor("p" + randomBytes(8).toString("hex"), title);
  const key = prefix(ctx) + item.id;
  const rows = await request("nd_secrets", "POST", {
    key, value: { id: item.id, title: item.title, created_at: item.created_at }, updated_at: item.created_at
  });
  if (rows.length !== 1 || rows[0].key !== key || rows[0].value?.id !== item.id) throw Error("write");
  return item;
}

async function remove(ctx, id) {
  const item = await get(ctx, id);
  if (!item) return null;
  const key = prefix(ctx) + item.id;
  const rows = await request("nd_secrets?key=eq." + encodeURIComponent(key), "DELETE");
  if (rows.length !== 1 || rows[0].key !== key) throw Error("write");
  return item;
}

module.exports = { list, get, create, remove, prefix, safeId };
