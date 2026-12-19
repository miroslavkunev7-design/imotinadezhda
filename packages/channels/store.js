// Stage 11 in-process + optional Postgres/REST persistence. Tenant+user scoped.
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

function persistSql(sql) {
  const r = P.psql(sql);
  return r;
}

async function persistChannel(row) {
  if (!row || !P.isUuid(row.id) || !P.isUuid(row.tenant_id)) return;
  const sql = "insert into public.channels (id, tenant_id, user_id, kind, external_id, status, created_at, updated_at) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlUuid(row.user_id) + "," +
    P.sqlText(row.kind) + "," + P.sqlText(row.external_id) + "," + P.sqlText(row.status || "active") + "," +
    P.sqlText(row.created_at) + "::timestamptz," + P.sqlText(row.updated_at) + "::timestamptz) " +
    "on conflict (id) do update set status = excluded.status, updated_at = excluded.updated_at " +
    "where public.channels.tenant_id = excluded.tenant_id and public.channels.user_id = excluded.user_id";
  persistSql(sql);
  await P.sbRest("channels?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      id: row.id, tenant_id: row.tenant_id, user_id: row.user_id, kind: row.kind,
      external_id: row.external_id, status: row.status || "active"
    })
  }).catch(() => null);
}

async function persistThread(row) {
  if (!row || !P.isUuid(row.id) || !P.isUuid(row.tenant_id)) return;
  const sql = "insert into public.channel_threads (id, tenant_id, user_id, channel_id, kind, thread_key, title, status, created_at, updated_at) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlUuid(row.user_id) + "," +
    P.sqlUuid(row.channel_id) + "," + P.sqlText(row.kind) + "," + P.sqlText(row.thread_key) + "," +
    P.sqlText(row.title) + "," + P.sqlText(row.status || "open") + "," +
    P.sqlText(row.created_at) + "::timestamptz," + P.sqlText(row.updated_at) + "::timestamptz) " +
    "on conflict (id) do update set title = excluded.title, status = excluded.status, updated_at = excluded.updated_at " +
    "where public.channel_threads.tenant_id = excluded.tenant_id and public.channel_threads.user_id = excluded.user_id";
  persistSql(sql);
  await P.sbRest("channel_threads?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      id: row.id, tenant_id: row.tenant_id, user_id: row.user_id, channel_id: row.channel_id,
      kind: row.kind, thread_key: row.thread_key, title: row.title, status: row.status || "open"
    })
  }).catch(() => null);
}

async function persistMessage(row) {
  if (!row || !P.isUuid(row.id) || !P.isUuid(row.tenant_id)) return;
  await P.sbRest("channel_messages?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      id: row.id, tenant_id: row.tenant_id, user_id: row.user_id, channel_id: row.channel_id,
      thread_id: row.thread_id, direction: row.direction, external_id: row.external_id,
      body: row.body, fenced: row.fenced, status: row.status
    })
  }).catch(() => null);
}

module.exports = {
  channels, threads, messages, dedup, tasks, leads, deferred,
  rid, keyOf, owns, resetStore, listMap,
  publicChannel, publicThread, publicMessage,
  persistChannel, persistThread, persistMessage
};
