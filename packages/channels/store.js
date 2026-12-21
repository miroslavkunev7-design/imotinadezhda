// Stage 11 persistence: memory cache + Postgres/Supabase REST. Tenant+user scoped.
"use strict";

const crypto = require("crypto");
const P = require("../runtime/persist.js");

const channels = new Map();
const threads = new Map();
const messages = new Map();
const dedup = new Map();
const tasks = new Map();
const leads = new Map();
const deferred = new Map();

const MAX_LEADS = 200;
const MAX_DEFERRED = 200;

function rid() {
  return crypto.randomUUID ? crypto.randomUUID() : [
    crypto.randomBytes(4).toString("hex"),
    crypto.randomBytes(2).toString("hex"),
    "4" + crypto.randomBytes(2).toString("hex").slice(1),
    ((8 + (crypto.randomBytes(1)[0] % 4)).toString(16) + crypto.randomBytes(2).toString("hex").slice(1)),
    crypto.randomBytes(6).toString("hex")
  ].join("-");
}

function keyOf(ctx, id) {
  return String(ctx.tenantId) + ":" + String(ctx.userId) + ":" + String(id);
}

function owns(ctx, row) {
  return !!(row && row.tenant_id === ctx.tenantId && row.user_id === ctx.userId);
}

function resetStore() {
  channels.clear();
  threads.clear();
  messages.clear();
  dedup.clear();
  tasks.clear();
  leads.clear();
  deferred.clear();
}

function listMap(map, ctx) {
  return [...map.values()].filter((row) => owns(ctx, row));
}

function dbReady() {
  return P.restReady() || !!(process.env.DATABASE_URL || P.dbName());
}

function capMap(map, max) {
  while (map.size > max) {
    const first = map.keys().next().value;
    if (first == null) break;
    map.delete(first);
  }
}

function rememberLead(row) {
  if (!row || !row.id) return;
  leads.set(row.id, row);
  capMap(leads, MAX_LEADS);
}

function rememberDeferred(ctx, row) {
  if (!row || !row.id) return;
  deferred.set(keyOf(ctx, row.id), row);
  capMap(deferred, MAX_DEFERRED);
}

function publicChannel(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    user_id: row.user_id,
    kind: row.kind,
    external_id: row.external_id || null,
    status: row.status || "active",
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function publicThread(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    user_id: row.user_id,
    channel_id: row.channel_id,
    kind: row.kind,
    thread_key: row.thread_key,
    title: row.title || null,
    status: row.status || "open",
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function publicMessage(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    user_id: row.user_id,
    channel_id: row.channel_id,
    thread_id: row.thread_id,
    direction: row.direction,
    external_id: row.external_id || null,
    status: row.status,
    created_at: row.created_at
  };
}

function cacheRow(map, ctx, row) {
  if (!row || !ctx) return row;
  map.set(keyOf(ctx, row.id), row);
  return row;
}

function parsePgRows(stdout, cols) {
  return String(stdout || "").split("\n").map((line) => line.trim()).filter(Boolean).map((line) => {
    const parts = line.split("\t");
    const row = {};
    cols.forEach((c, i) => { row[c] = parts[i] === "" || parts[i] === undefined ? null : parts[i]; });
    return row;
  });
}

async function restList(rel) {
  const rest = await P.sbRest(rel);
  if (rest.ok && Array.isArray(rest.json)) return rest.json;
  return [];
}

async function loadChannels(ctx) {
  if (!ctx || !P.isUuid(ctx.tenantId) || !P.isUuid(ctx.userId)) return listMap(channels, ctx);
  const rel = "channels?tenant_id=eq." + encodeURIComponent(ctx.tenantId) +
    "&user_id=eq." + encodeURIComponent(ctx.userId) +
    "&select=id,tenant_id,user_id,kind,external_id,status,created_at,updated_at";
  const remote = await restList(rel);
  remote.forEach((row) => cacheRow(channels, ctx, row));
  if (!remote.length) {
    const sql = "select id, tenant_id, user_id, kind, external_id, status, created_at, updated_at from public.channels where tenant_id = " +
      P.sqlUuid(ctx.tenantId) + " and user_id = " + P.sqlUuid(ctx.userId);
    const pg = P.psql(sql);
    if (pg.ok) parsePgRows(pg.stdout, ["id", "tenant_id", "user_id", "kind", "external_id", "status", "created_at", "updated_at"])
      .forEach((row) => cacheRow(channels, ctx, row));
  }
  return listMap(channels, ctx);
}

async function loadThreads(ctx) {
  if (!ctx || !P.isUuid(ctx.tenantId) || !P.isUuid(ctx.userId)) return listMap(threads, ctx);
  const rel = "channel_threads?tenant_id=eq." + encodeURIComponent(ctx.tenantId) +
    "&user_id=eq." + encodeURIComponent(ctx.userId) +
    "&select=id,tenant_id,user_id,channel_id,kind,thread_key,title,status,created_at,updated_at";
  const remote = await restList(rel);
  remote.forEach((row) => cacheRow(threads, ctx, row));
  if (!remote.length) {
    const sql = "select id, tenant_id, user_id, channel_id, kind, thread_key, title, status, created_at, updated_at from public.channel_threads where tenant_id = " +
      P.sqlUuid(ctx.tenantId) + " and user_id = " + P.sqlUuid(ctx.userId);
    const pg = P.psql(sql);
    if (pg.ok) parsePgRows(pg.stdout, ["id", "tenant_id", "user_id", "channel_id", "kind", "thread_key", "title", "status", "created_at", "updated_at"])
      .forEach((row) => cacheRow(threads, ctx, row));
  }
  return listMap(threads, ctx);
}

async function loadMessages(ctx) {
  if (!ctx || !P.isUuid(ctx.tenantId) || !P.isUuid(ctx.userId)) return listMap(messages, ctx);
  const rel = "channel_messages?tenant_id=eq." + encodeURIComponent(ctx.tenantId) +
    "&user_id=eq." + encodeURIComponent(ctx.userId) +
    "&select=id,tenant_id,user_id,channel_id,thread_id,direction,external_id,status,created_at";
  const remote = await restList(rel);
  remote.forEach((row) => cacheRow(messages, ctx, row));
  if (!remote.length) {
    const sql = "select id, tenant_id, user_id, channel_id, thread_id, direction, external_id, status, created_at from public.channel_messages where tenant_id = " +
      P.sqlUuid(ctx.tenantId) + " and user_id = " + P.sqlUuid(ctx.userId);
    const pg = P.psql(sql);
    if (pg.ok) parsePgRows(pg.stdout, ["id", "tenant_id", "user_id", "channel_id", "thread_id", "direction", "external_id", "status", "created_at"])
      .forEach((row) => cacheRow(messages, ctx, row));
  }
  return listMap(messages, ctx);
}

async function findExternal(ctx, channelId, externalId) {
  if (!externalId) return null;
  await loadMessages(ctx);
  const mem = listMap(messages, ctx).find((m) => m.external_id === externalId && (!channelId || m.channel_id === channelId));
  if (mem) return mem;
  if (!P.isUuid(ctx.tenantId) || !P.isUuid(ctx.userId)) return null;
  let rel = "channel_messages?tenant_id=eq." + encodeURIComponent(ctx.tenantId) +
    "&user_id=eq." + encodeURIComponent(ctx.userId) +
    "&external_id=eq." + encodeURIComponent(externalId) +
    "&select=id,tenant_id,user_id,channel_id,thread_id,direction,external_id,status,created_at&limit=1";
  if (channelId && P.isUuid(channelId)) rel += "&channel_id=eq." + encodeURIComponent(channelId);
  const remote = await restList(rel);
  if (remote[0]) return cacheRow(messages, ctx, remote[0]);
  const sql = "select id, tenant_id, user_id, channel_id, thread_id, direction, external_id, status, created_at from public.channel_messages where tenant_id = " +
    P.sqlUuid(ctx.tenantId) + " and user_id = " + P.sqlUuid(ctx.userId) +
    " and external_id = " + P.sqlText(externalId) +
    (channelId && P.isUuid(channelId) ? " and channel_id = " + P.sqlUuid(channelId) : "") +
    " limit 1";
  const pg = P.psql(sql);
  if (pg.ok && String(pg.stdout || "").trim()) {
    const row = parsePgRows(pg.stdout, ["id", "tenant_id", "user_id", "channel_id", "thread_id", "direction", "external_id", "status", "created_at"])[0];
    return cacheRow(messages, ctx, row);
  }
  return null;
}

async function persistChannel(row) {
  if (!row || !P.isUuid(row.id) || !P.isUuid(row.tenant_id)) return row;
  const sql = "insert into public.channels (id, tenant_id, user_id, kind, external_id, status, created_at, updated_at) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlUuid(row.user_id) + "," +
    P.sqlText(row.kind) + "," + P.sqlText(row.external_id) + "," + P.sqlText(row.status || "active") + "," +
    P.sqlText(row.created_at) + "::timestamptz," + P.sqlText(row.updated_at) + "::timestamptz) " +
    "on conflict (id) do update set status = excluded.status, updated_at = excluded.updated_at " +
    "where public.channels.tenant_id = excluded.tenant_id and public.channels.user_id = excluded.user_id";
  P.psql(sql);
  await P.sbRest("channels?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      id: row.id, tenant_id: row.tenant_id, user_id: row.user_id, kind: row.kind,
      external_id: row.external_id, status: row.status || "active"
    })
  }).catch(() => null);
  return row;
}

async function persistThread(row) {
  if (!row || !P.isUuid(row.tenant_id) || !P.isUuid(row.user_id)) return row;
  const sql = "insert into public.channel_threads (id, tenant_id, user_id, channel_id, kind, thread_key, title, status, created_at, updated_at) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlUuid(row.user_id) + "," +
    P.sqlUuid(row.channel_id) + "," + P.sqlText(row.kind) + "," + P.sqlText(row.thread_key) + "," +
    P.sqlText(row.title) + "," + P.sqlText(row.status || "open") + "," +
    P.sqlText(row.created_at) + "::timestamptz," + P.sqlText(row.updated_at) + "::timestamptz) " +
    "on conflict (tenant_id, user_id, kind, thread_key) do update set title = excluded.title, status = excluded.status, updated_at = excluded.updated_at, channel_id = coalesce(excluded.channel_id, public.channel_threads.channel_id) " +
    "where public.channel_threads.tenant_id = excluded.tenant_id and public.channel_threads.user_id = excluded.user_id " +
    "returning id";
  const pg = P.psql(sql);
  if (pg.ok && String(pg.stdout || "").trim()) row.id = String(pg.stdout).trim().split(/\s+/)[0] || row.id;
  const rest = await P.sbRest("channel_threads?on_conflict=tenant_id,user_id,kind,thread_key", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=representation" },
    body: JSON.stringify({
      id: row.id, tenant_id: row.tenant_id, user_id: row.user_id, channel_id: row.channel_id,
      kind: row.kind, thread_key: row.thread_key, title: row.title, status: row.status || "open"
    })
  }).catch(() => null);
  if (rest && rest.ok && Array.isArray(rest.json) && rest.json[0] && rest.json[0].id) {
    Object.assign(row, rest.json[0]);
  }
  return row;
}

async function persistMessage(row) {
  if (!row || !P.isUuid(row.id) || !P.isUuid(row.tenant_id)) return { created: true, row };
  const payload = {
    id: row.id, tenant_id: row.tenant_id, user_id: row.user_id, channel_id: row.channel_id,
    thread_id: row.thread_id, direction: row.direction, external_id: row.external_id,
    body: row.body, fenced: row.fenced, status: row.status
  };
  if (row.external_id && P.isUuid(row.channel_id)) {
    const sql = "insert into public.channel_messages (id, tenant_id, user_id, channel_id, thread_id, direction, external_id, body, fenced, status) values (" +
      P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlUuid(row.user_id) + "," +
      P.sqlUuid(row.channel_id) + "," + P.sqlUuid(row.thread_id) + "," + P.sqlText(row.direction) + "," +
      P.sqlText(row.external_id) + "," + P.sqlText(row.body) + "," + P.sqlText(row.fenced) + "," + P.sqlText(row.status) +
      ") on conflict (tenant_id, user_id, channel_id, external_id) where external_id is not null do nothing returning id";
    const pg = P.psql(sql);
    if (pg.ok && !String(pg.stdout || "").trim() && dbReady() && (process.env.DATABASE_URL || P.dbName())) {
      return { created: false, row };
    }
    const rest = await P.sbRest("channel_messages?on_conflict=tenant_id,user_id,channel_id,external_id", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
      body: JSON.stringify(payload)
    }).catch(() => null);
    if (rest && rest.ok && Array.isArray(rest.json) && rest.json.length === 0) return { created: false, row };
    if (rest && rest.ok && Array.isArray(rest.json) && rest.json[0]) return { created: true, row: Object.assign(row, rest.json[0]) };
    return { created: true, row };
  }
  P.psql("insert into public.channel_messages (id, tenant_id, user_id, channel_id, thread_id, direction, external_id, body, fenced, status) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlUuid(row.user_id) + "," +
    P.sqlUuid(row.channel_id) + "," + P.sqlUuid(row.thread_id) + "," + P.sqlText(row.direction) + "," +
    P.sqlText(row.external_id) + "," + P.sqlText(row.body) + "," + P.sqlText(row.fenced) + "," + P.sqlText(row.status) +
    ") on conflict (id) do nothing");
  await P.sbRest("channel_messages?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
    body: JSON.stringify(payload)
  }).catch(() => null);
  return { created: true, row };
}

module.exports = {
  channels, threads, messages, dedup, tasks, leads, deferred,
  rid, keyOf, owns, resetStore, listMap, dbReady,
  publicChannel, publicThread, publicMessage,
  persistChannel, persistThread, persistMessage,
  loadChannels, loadThreads, loadMessages, findExternal,
  rememberLead, rememberDeferred, MAX_LEADS, MAX_DEFERRED
};
