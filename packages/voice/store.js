// Stage 12 voice persistence: memory cache + Postgres/Supabase REST. Tenant+user scoped.
"use strict";

const crypto = require("crypto");
const P = require("../runtime/persist.js");

const calls = new Map();
const meetings = new Map();
const memos = new Map();
const sessions = new Map();
const dedup = new Map();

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
  calls.clear();
  meetings.clear();
  memos.clear();
  sessions.clear();
  dedup.clear();
}

function listMap(map, ctx) {
  return [...map.values()].filter((row) => owns(ctx, row));
}

function dbReady() {
  return P.restReady() || !!(process.env.DATABASE_URL || P.dbName());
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

function publicCall(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    user_id: row.user_id,
    to_number: row.to_number || null,
    purpose: row.purpose || null,
    status: row.status || null,
    duration_s: row.duration_s == null ? null : Number(row.duration_s),
    approval_id: row.approval_id || null,
    created_at: row.created_at,
    updated_at: row.updated_at || row.created_at
  };
}

function publicMeeting(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    user_id: row.user_id,
    platform: row.platform || null,
    status: row.status || null,
    bot_id: row.bot_id || null,
    created_at: row.created_at,
    updated_at: row.updated_at || row.created_at
  };
}

function publicMemo(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    user_id: row.user_id,
    status: row.status || null,
    created_at: row.created_at,
    updated_at: row.updated_at || row.created_at
  };
}

async function loadCalls(ctx) {
  if (!ctx || !P.isUuid(ctx.tenantId) || !P.isUuid(ctx.userId)) return listMap(calls, ctx);
  const rel = "phone_calls?tenant_id=eq." + encodeURIComponent(ctx.tenantId) +
    "&user_id=eq." + encodeURIComponent(ctx.userId) +
    "&select=id,tenant_id,user_id,to_number,purpose,status,duration_s,approval_id,twilio_sid,created_at,updated_at";
  const remote = await restList(rel);
  remote.forEach((row) => cacheRow(calls, ctx, row));
  if (!remote.length) {
    const sql = "select id, tenant_id, user_id, to_number, purpose, status, duration_s, approval_id, twilio_sid, created_at, updated_at from public.phone_calls where tenant_id = " +
      P.sqlUuid(ctx.tenantId) + " and user_id = " + P.sqlUuid(ctx.userId);
    const pg = P.psql(sql);
    if (pg.ok) parsePgRows(pg.stdout, ["id", "tenant_id", "user_id", "to_number", "purpose", "status", "duration_s", "approval_id", "twilio_sid", "created_at", "updated_at"])
      .forEach((row) => cacheRow(calls, ctx, row));
  }
  return listMap(calls, ctx);
}

async function loadMeetings(ctx) {
  if (!ctx || !P.isUuid(ctx.tenantId) || !P.isUuid(ctx.userId)) return listMap(meetings, ctx);
  const rel = "meetings?tenant_id=eq." + encodeURIComponent(ctx.tenantId) +
    "&user_id=eq." + encodeURIComponent(ctx.userId) +
    "&select=id,tenant_id,user_id,platform,status,bot_id,created_at,updated_at";
  const remote = await restList(rel);
  remote.forEach((row) => cacheRow(meetings, ctx, row));
  if (!remote.length) {
    const sql = "select id, tenant_id, user_id, platform, status, bot_id, created_at, updated_at from public.meetings where tenant_id = " +
      P.sqlUuid(ctx.tenantId) + " and user_id = " + P.sqlUuid(ctx.userId);
    const pg = P.psql(sql);
    if (pg.ok) parsePgRows(pg.stdout, ["id", "tenant_id", "user_id", "platform", "status", "bot_id", "created_at", "updated_at"])
      .forEach((row) => cacheRow(meetings, ctx, row));
  }
  return listMap(meetings, ctx);
}

async function loadMemos(ctx) {
  if (!ctx || !P.isUuid(ctx.tenantId) || !P.isUuid(ctx.userId)) return listMap(memos, ctx);
  const rel = "voice_memos?tenant_id=eq." + encodeURIComponent(ctx.tenantId) +
    "&user_id=eq." + encodeURIComponent(ctx.userId) +
    "&select=id,tenant_id,user_id,status,created_at,updated_at";
  const remote = await restList(rel);
  remote.forEach((row) => cacheRow(memos, ctx, row));
  if (!remote.length) {
    const sql = "select id, tenant_id, user_id, status, created_at, updated_at from public.voice_memos where tenant_id = " +
      P.sqlUuid(ctx.tenantId) + " and user_id = " + P.sqlUuid(ctx.userId);
    const pg = P.psql(sql);
    if (pg.ok) parsePgRows(pg.stdout, ["id", "tenant_id", "user_id", "status", "created_at", "updated_at"])
      .forEach((row) => cacheRow(memos, ctx, row));
  }
  return listMap(memos, ctx);
}

async function findByExternal(kind, externalId) {
  if (!externalId) return null;
  const map = kind === "meeting" ? meetings : kind === "memo" ? memos : calls;
  const mem = [...map.values()].find((row) => {
    if (kind === "meeting") return row.bot_id === externalId || row.external_id === externalId;
    if (kind === "memo") return row.external_id === externalId;
    return row.twilio_sid === externalId;
  });
  if (mem) return mem;
  if (kind === "call") {
    const sql = "select id, tenant_id, user_id, to_number, purpose, status, duration_s, approval_id, twilio_sid, created_at, updated_at from public.phone_calls where twilio_sid = " +
      P.sqlText(externalId) + " limit 1";
    const pg = P.psql(sql);
    if (pg.ok && String(pg.stdout || "").trim()) {
      const row = parsePgRows(pg.stdout, ["id", "tenant_id", "user_id", "to_number", "purpose", "status", "duration_s", "approval_id", "twilio_sid", "created_at", "updated_at"])[0];
      if (row && P.isUuid(row.tenant_id) && P.isUuid(row.user_id)) {
        return cacheRow(calls, { tenantId: row.tenant_id, userId: row.user_id }, row);
      }
    }
    const rest = await restList("phone_calls?twilio_sid=eq." + encodeURIComponent(externalId) +
      "&select=id,tenant_id,user_id,to_number,purpose,status,duration_s,approval_id,twilio_sid,created_at,updated_at&limit=1");
    if (rest[0]) return cacheRow(calls, { tenantId: rest[0].tenant_id, userId: rest[0].user_id }, rest[0]);
  }
  if (kind === "meeting") {
    const sql = "select id, tenant_id, user_id, platform, status, bot_id, join_url, created_at, updated_at from public.meetings where bot_id = " +
      P.sqlText(externalId) + " limit 1";
    const pg = P.psql(sql);
    if (pg.ok && String(pg.stdout || "").trim()) {
      const row = parsePgRows(pg.stdout, ["id", "tenant_id", "user_id", "platform", "status", "bot_id", "join_url", "created_at", "updated_at"])[0];
      if (row && P.isUuid(row.tenant_id) && P.isUuid(row.user_id)) {
        return cacheRow(meetings, { tenantId: row.tenant_id, userId: row.user_id }, row);
      }
    }
    const rest = await restList("meetings?bot_id=eq." + encodeURIComponent(externalId) +
      "&select=id,tenant_id,user_id,platform,status,bot_id,join_url,created_at,updated_at&limit=1");
    if (rest[0] && P.isUuid(rest[0].tenant_id) && P.isUuid(rest[0].user_id)) {
      return cacheRow(meetings, { tenantId: rest[0].tenant_id, userId: rest[0].user_id }, rest[0]);
    }
  }
  return null;
}

async function seenEvent(ctx, eventId) {
  if (!eventId) return false;
  const k = (ctx ? keyOf(ctx, eventId) : String(eventId));
  if (dedup.has(k)) return true;
  if (!ctx || !P.isUuid(ctx.tenantId)) return false;
  const sql = "select id from public.voice_events where tenant_id = " + P.sqlUuid(ctx.tenantId) +
    " and user_id = " + P.sqlUuid(ctx.userId) + " and event_id = " + P.sqlText(eventId) + " limit 1";
  const pg = P.psql(sql);
  if (pg.ok && String(pg.stdout || "").trim()) {
    dedup.set(k, true);
    return true;
  }
  const rest = await restList("voice_events?tenant_id=eq." + encodeURIComponent(ctx.tenantId) +
    "&user_id=eq." + encodeURIComponent(ctx.userId) +
    "&event_id=eq." + encodeURIComponent(eventId) + "&select=id&limit=1");
  if (rest[0]) {
    dedup.set(k, true);
    return true;
  }
  return false;
}

async function rememberEvent(ctx, eventId, kind) {
  if (!eventId) return;
  const k = ctx ? keyOf(ctx, eventId) : String(eventId);
  dedup.set(k, true);
  if (!ctx || !P.isUuid(ctx.tenantId) || !P.isUuid(ctx.userId)) return;
  const id = rid();
  P.psql("insert into public.voice_events (id, tenant_id, user_id, event_id, kind) values (" +
    P.sqlUuid(id) + "," + P.sqlUuid(ctx.tenantId) + "," + P.sqlUuid(ctx.userId) + "," +
    P.sqlText(eventId) + "," + P.sqlText(kind || "voice") + ") on conflict (tenant_id, user_id, event_id) do nothing");
  await P.sbRest("voice_events?on_conflict=tenant_id,user_id,event_id", {
    method: "POST",
    headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
    body: JSON.stringify({ id, tenant_id: ctx.tenantId, user_id: ctx.userId, event_id: eventId, kind: kind || "voice" })
  }).catch(() => null);
}

async function persistCall(row) {
  if (!row) return row;
  if (P.isUuid(row.id) && P.isUuid(row.tenant_id) && P.isUuid(row.user_id)) {
    const sql = "insert into public.phone_calls (id, tenant_id, user_id, to_number, purpose, status, twilio_sid, transcript, summary, duration_s, approval_id, fenced, created_at, updated_at) values (" +
      P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlUuid(row.user_id) + "," +
      P.sqlText(row.to_number) + "," + P.sqlText(row.purpose) + "," + P.sqlText(row.status) + "," +
      P.sqlText(row.twilio_sid) + "," + P.sqlJson(row.transcript) + "," + P.sqlText(row.summary) + "," +
      (row.duration_s == null ? "null" : String(Number(row.duration_s) || 0)) + "," +
      P.sqlUuid(row.approval_id) + "," + P.sqlText(row.fenced) + "," + P.sqlText(row.created_at) + "::timestamptz," +
      P.sqlText(row.updated_at || row.created_at) + "::timestamptz) " +
      "on conflict (id) do update set status = excluded.status, twilio_sid = coalesce(excluded.twilio_sid, public.phone_calls.twilio_sid), " +
      "transcript = coalesce(excluded.transcript, public.phone_calls.transcript), summary = coalesce(excluded.summary, public.phone_calls.summary), " +
      "fenced = coalesce(excluded.fenced, public.phone_calls.fenced), " +
      "duration_s = coalesce(excluded.duration_s, public.phone_calls.duration_s), updated_at = excluded.updated_at " +
      "where public.phone_calls.tenant_id = excluded.tenant_id and public.phone_calls.user_id = excluded.user_id";
    P.psql(sql);
    await P.sbRest("phone_calls?on_conflict=id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({
        id: row.id, tenant_id: row.tenant_id, user_id: row.user_id, to_number: row.to_number,
        purpose: row.purpose, status: row.status, twilio_sid: row.twilio_sid, transcript: row.transcript,
        summary: row.summary, duration_s: row.duration_s, approval_id: row.approval_id, fenced: row.fenced
      })
    }).catch(() => null);
  }
  return row;
}

async function persistMeeting(row) {
  if (!row) return row;
  if (P.isUuid(row.id) && P.isUuid(row.tenant_id) && P.isUuid(row.user_id)) {
    const sql = "insert into public.meetings (id, tenant_id, user_id, platform, join_url, bot_id, status, transcript, summary, action_items, fenced, created_at, updated_at) values (" +
      P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlUuid(row.user_id) + "," +
      P.sqlText(row.platform) + "," + P.sqlText(row.join_url) + "," + P.sqlText(row.bot_id) + "," +
      P.sqlText(row.status) + "," + P.sqlJson(row.transcript) + "," + P.sqlText(row.summary) + "," +
      P.sqlJson(row.action_items) + "," + P.sqlText(row.fenced) + "," +
      P.sqlText(row.created_at) + "::timestamptz," + P.sqlText(row.updated_at || row.created_at) + "::timestamptz) " +
      "on conflict (id) do update set status = excluded.status, bot_id = coalesce(excluded.bot_id, public.meetings.bot_id), " +
      "transcript = coalesce(excluded.transcript, public.meetings.transcript), summary = coalesce(excluded.summary, public.meetings.summary), " +
      "action_items = coalesce(excluded.action_items, public.meetings.action_items), fenced = coalesce(excluded.fenced, public.meetings.fenced), " +
      "updated_at = excluded.updated_at where public.meetings.tenant_id = excluded.tenant_id and public.meetings.user_id = excluded.user_id";
    P.psql(sql);
    await P.sbRest("meetings?on_conflict=id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({
        id: row.id, tenant_id: row.tenant_id, user_id: row.user_id, platform: row.platform,
        join_url: row.join_url, bot_id: row.bot_id, status: row.status, transcript: row.transcript,
        summary: row.summary, action_items: row.action_items, fenced: row.fenced
      })
    }).catch(() => null);
  }
  return row;
}

async function persistMemo(row) {
  if (!row) return row;
  if (P.isUuid(row.id) && P.isUuid(row.tenant_id) && P.isUuid(row.user_id)) {
    const sql = "insert into public.voice_memos (id, tenant_id, user_id, storage_path, transcript, actions, status, fenced, created_at, updated_at) values (" +
      P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlUuid(row.user_id) + "," +
      P.sqlText(row.storage_path) + "," + P.sqlText(row.transcript) + "," + P.sqlJson(row.actions) + "," +
      P.sqlText(row.status) + "," + P.sqlText(row.fenced) + "," + P.sqlText(row.created_at) + "::timestamptz," +
      P.sqlText(row.updated_at || row.created_at) + "::timestamptz) " +
      "on conflict (id) do update set transcript = coalesce(excluded.transcript, public.voice_memos.transcript), " +
      "actions = coalesce(excluded.actions, public.voice_memos.actions), fenced = coalesce(excluded.fenced, public.voice_memos.fenced), " +
      "status = excluded.status, updated_at = excluded.updated_at " +
      "where public.voice_memos.tenant_id = excluded.tenant_id and public.voice_memos.user_id = excluded.user_id";
    P.psql(sql);
    await P.sbRest("voice_memos?on_conflict=id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({
        id: row.id, tenant_id: row.tenant_id, user_id: row.user_id, storage_path: row.storage_path,
        transcript: row.transcript, actions: row.actions, status: row.status, fenced: row.fenced
      })
    }).catch(() => null);
  }
  return row;
}

module.exports = {
  calls, meetings, memos, sessions, dedup,
  rid, keyOf, owns, resetStore, listMap, dbReady,
  publicCall, publicMeeting, publicMemo,
  cacheRow, loadCalls, loadMeetings, loadMemos,
  findByExternal, seenEvent, rememberEvent,
  persistCall, persistMeeting, persistMemo,
  persistSession, loadSessionMeta
};

async function persistSession(row) {
  if (!row || !P.isUuid(row.id) || !P.isUuid(row.tenant_id) || !P.isUuid(row.user_id)) return row;
  P.psql("insert into public.voice_sessions (id, tenant_id, user_id, provider, model, expires_at, interrupted, created_at) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlUuid(row.user_id) + "," +
    P.sqlText(row.provider) + "," + P.sqlText(row.model) + "," + P.sqlText(row.expires_at) + "::timestamptz," +
    (row.interrupted ? "true" : "false") + "," + P.sqlText(row.created_at) + "::timestamptz) " +
    "on conflict (id) do update set interrupted = excluded.interrupted, expires_at = excluded.expires_at " +
    "where public.voice_sessions.tenant_id = excluded.tenant_id and public.voice_sessions.user_id = excluded.user_id");
  await P.sbRest("voice_sessions?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      id: row.id, tenant_id: row.tenant_id, user_id: row.user_id, provider: row.provider,
      model: row.model, expires_at: row.expires_at, interrupted: !!row.interrupted
    })
  }).catch(() => null);
  return row;
}

async function loadSessionMeta(ctx, sessionId) {
  if (!ctx || !sessionId) return null;
  const mem = sessions.get(keyOf(ctx, sessionId));
  if (mem && owns(ctx, mem)) return mem;
  if (!P.isUuid(ctx.tenantId) || !P.isUuid(ctx.userId) || !P.isUuid(sessionId)) return null;
  const sql = "select id, tenant_id, user_id, provider, model, expires_at, interrupted, created_at from public.voice_sessions where id = " +
    P.sqlUuid(sessionId) + " and tenant_id = " + P.sqlUuid(ctx.tenantId) + " and user_id = " + P.sqlUuid(ctx.userId) + " limit 1";
  const pg = P.psql(sql);
  if (pg.ok && String(pg.stdout || "").trim()) {
    const row = parsePgRows(pg.stdout, ["id", "tenant_id", "user_id", "provider", "model", "expires_at", "interrupted", "created_at"])[0];
    if (row) return cacheRow(sessions, ctx, row);
  }
  const rest = await restList("voice_sessions?id=eq." + encodeURIComponent(sessionId) +
    "&tenant_id=eq." + encodeURIComponent(ctx.tenantId) +
    "&user_id=eq." + encodeURIComponent(ctx.userId) +
    "&select=id,tenant_id,user_id,provider,model,expires_at,interrupted,created_at&limit=1");
  if (rest[0]) return cacheRow(sessions, ctx, rest[0]);
  return null;
}
