// Teammates (0001 `teammates`) and Group Rooms with priority vs non-priority waking.
// Membership lives in group_rooms.members. All rows scoped by tenant_id + owner user.
"use strict";

const crypto = require("crypto");
const SAFETY = require("../safety/index.js");
const P = require("../runtime/persist.js");
const V = require("../subagents/validate.js");
const R = require("../subagents/rows.js");

const bots = new Map();
const rooms = new Map();
const messages = new Map();

function uuid() {
  return crypto.randomUUID ? crypto.randomUUID() : ("m" + Date.now().toString(16));
}

function botKey(ctx, id) { return ctx.tenantId + ":" + ctx.userId + ":" + id; }

function publicBot(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    bot_name: row.bot_name,
    role: row.role,
    persona: row.persona || (row.config && row.config.persona) || "",
    owner_user_id: row.owner_user_id,
    wake_policy: row.wake_policy,
    status: row.status || "idle",
    last_wake_at: row.last_wake_at || null,
    wake_count: Number((row.config && row.config.wake_count) || row.wake_count || 0)
  };
}

function publicRoom(row) {
  if (!row) return null;
  let members = row.members;
  if (typeof members === "string") members = R.parseJson(members, []);
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    name: row.name,
    members: Array.isArray(members) ? members.slice() : [],
    owner_user_id: row.owner_user_id
  };
}

function publicMessage(row) {
  if (!row) return null;
  let body = row.body;
  if (typeof body === "string") body = R.parseJson(body, {});
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    room_id: row.room_id,
    from_teammate: row.from_teammate,
    to_teammate: row.to_teammate,
    priority: !!row.priority,
    queued: !!row.queued,
    status: row.status,
    body: body,
    woken_at: row.woken_at || null,
    created_at: row.created_at
  };
}

function ownsBot(ctx, row) {
  return !!(row && row.tenant_id === ctx.tenantId && row.owner_user_id === ctx.userId);
}

function ownsRoom(ctx, row) {
  return !!(row && row.tenant_id === ctx.tenantId && row.owner_user_id === ctx.userId);
}

function ownsMessage(ctx, row) {
  return !!(row && row.tenant_id === ctx.tenantId && row.user_id === ctx.userId);
}

async function persistBot(row) {
  const config = Object.assign({}, row.config || {}, { wake_count: Number(row.wake_count || (row.config && row.config.wake_count) || 0), persona: row.persona || "" });
  row.config = config;
  const sql = "insert into public.teammates (id, tenant_id, bot_name, role, owner_user_id, wake_policy, persona, status, last_wake_at, config, created_at, updated_at) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlText(row.bot_name) + "," + P.sqlText(row.role) + "," + P.sqlUuid(row.owner_user_id) + "," +
    P.sqlText(row.wake_policy) + "," + P.sqlText(row.persona) + "," + P.sqlText(row.status) + "," +
    (row.last_wake_at ? P.sqlText(row.last_wake_at) + "::timestamptz" : "null") + "," +
    P.sqlJson(config) + ", now(), now()) " +
    "on conflict (id) do update set bot_name = excluded.bot_name, role = excluded.role, wake_policy = excluded.wake_policy, persona = excluded.persona, status = excluded.status, last_wake_at = excluded.last_wake_at, config = excluded.config, updated_at = now() where public.teammates.tenant_id = excluded.tenant_id and public.teammates.owner_user_id = excluded.owner_user_id";
  if (P.psql(sql).ok) return row;
  const patchRel = "teammates?id=eq." + encodeURIComponent(row.id) + "&tenant_id=eq." + encodeURIComponent(row.tenant_id) + "&owner_user_id=eq." + encodeURIComponent(row.owner_user_id);
  const patched = await P.sbRest(patchRel, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({
      bot_name: row.bot_name, role: row.role, wake_policy: row.wake_policy, persona: row.persona,
      status: row.status, last_wake_at: row.last_wake_at, config: config
    })
  }).catch(() => ({ ok: false }));
  if (patched && patched.ok && Array.isArray(patched.json) && patched.json.length) return row;
  await P.sbRest("teammates", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      id: row.id, tenant_id: row.tenant_id, bot_name: row.bot_name, role: row.role,
      owner_user_id: row.owner_user_id, wake_policy: row.wake_policy, persona: row.persona,
      status: row.status, last_wake_at: row.last_wake_at, config: config
    })
  }).catch(() => null);
  return row;
}

async function persistRoom(row) {
  const sql = "insert into public.group_rooms (id, tenant_id, name, members, owner_user_id, created_at, updated_at) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlText(row.name) + "," + P.sqlJson(row.members || []) + "," + P.sqlUuid(row.owner_user_id) + ", now(), now()) " +
    "on conflict (id) do update set name = excluded.name, members = excluded.members, updated_at = now() where public.group_rooms.tenant_id = excluded.tenant_id and public.group_rooms.owner_user_id = excluded.owner_user_id";
  if (P.psql(sql).ok) return row;
  const patchRel = "group_rooms?id=eq." + encodeURIComponent(row.id) + "&tenant_id=eq." + encodeURIComponent(row.tenant_id) + "&owner_user_id=eq." + encodeURIComponent(row.owner_user_id);
  const patched = await P.sbRest(patchRel, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ name: row.name, members: row.members || [] })
  }).catch(() => ({ ok: false }));
  if (patched && patched.ok && Array.isArray(patched.json) && patched.json.length) return row;
  await P.sbRest("group_rooms", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify(row)
  }).catch(() => null);
  return row;
}

async function persistMessage(row) {
  const sql = "insert into public.agent_messages (id, tenant_id, user_id, room_id, from_teammate, to_teammate, priority, body, queued, status, woken_at, created_at) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlUuid(row.user_id) + "," + P.sqlUuid(row.room_id) + "," +
    P.sqlUuid(row.from_teammate) + "," + P.sqlUuid(row.to_teammate) + "," + (row.priority ? "true" : "false") + "," + P.sqlJson(row.body || {}) + "," +
    (row.queued ? "true" : "false") + "," + P.sqlText(row.status) + "," + (row.woken_at ? P.sqlText(row.woken_at) + "::timestamptz" : "null") + ", now()) " +
    "on conflict (id) do update set queued = excluded.queued, status = excluded.status, woken_at = excluded.woken_at, read_at = coalesce(public.agent_messages.read_at, excluded.read_at) where public.agent_messages.tenant_id = excluded.tenant_id and public.agent_messages.user_id = excluded.user_id";
  if (P.psql(sql).ok) return row;
  const patchRel = "agent_messages?id=eq." + encodeURIComponent(row.id) + "&tenant_id=eq." + encodeURIComponent(row.tenant_id) + "&user_id=eq." + encodeURIComponent(row.user_id);
  const patchBody = { queued: !!row.queued, status: row.status, woken_at: row.woken_at };
  if (row.read_at) patchBody.read_at = row.read_at;
  const patched = await P.sbRest(patchRel, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(patchBody)
  }).catch(() => ({ ok: false }));
  if (patched && patched.ok && Array.isArray(patched.json) && patched.json.length) return row;
  await P.sbRest("agent_messages", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      id: row.id, tenant_id: row.tenant_id, user_id: row.user_id, room_id: row.room_id,
      from_teammate: row.from_teammate, to_teammate: row.to_teammate, priority: !!row.priority,
      body: row.body || {}, queued: !!row.queued, status: row.status, woken_at: row.woken_at
    })
  }).catch(() => null);
  return row;
}

async function hydrate(ctx) {
  if (!V.ctxOk(ctx)) return;
  const botSql = "select id, tenant_id, bot_name, role, owner_user_id, wake_policy, persona, status, last_wake_at, config from public.teammates where tenant_id = " +
    P.sqlUuid(ctx.tenantId) + " and owner_user_id = " + P.sqlUuid(ctx.userId);
  const roomSql = "select id, tenant_id, name, members, owner_user_id from public.group_rooms where tenant_id = " +
    P.sqlUuid(ctx.tenantId) + " and owner_user_id = " + P.sqlUuid(ctx.userId);
  const msgSql = "select id, tenant_id, user_id, room_id, from_teammate, to_teammate, priority, body, queued, status, woken_at, created_at from public.agent_messages where tenant_id = " +
    P.sqlUuid(ctx.tenantId) + " and user_id = " + P.sqlUuid(ctx.userId);
  const botsPg = R.psqlJson(botSql);
  const roomsPg = R.psqlJson(roomSql);
  const msgsPg = R.psqlJson(msgSql);
  if (botsPg.ok) botsPg.rows.forEach((row) => { if (ownsBot(ctx, row)) bots.set(botKey(ctx, row.id), row); });
  else {
    const rest = await P.sbRest("teammates?tenant_id=eq." + encodeURIComponent(ctx.tenantId) + "&owner_user_id=eq." + encodeURIComponent(ctx.userId) + "&select=id,tenant_id,bot_name,role,owner_user_id,wake_policy,persona,status,last_wake_at,config");
    if (rest.ok && Array.isArray(rest.json)) rest.json.forEach((row) => { if (ownsBot(ctx, row)) bots.set(botKey(ctx, row.id), row); });
  }
  if (roomsPg.ok) roomsPg.rows.forEach((row) => { if (ownsRoom(ctx, row)) rooms.set(botKey(ctx, row.id), publicRoom(row)); });
  else {
    const rest = await P.sbRest("group_rooms?tenant_id=eq." + encodeURIComponent(ctx.tenantId) + "&owner_user_id=eq." + encodeURIComponent(ctx.userId) + "&select=id,tenant_id,name,members,owner_user_id");
    if (rest.ok && Array.isArray(rest.json)) rest.json.forEach((row) => { if (ownsRoom(ctx, row)) rooms.set(botKey(ctx, row.id), publicRoom(row)); });
  }
  if (msgsPg.ok) msgsPg.rows.forEach((row) => { if (ownsMessage(ctx, row)) messages.set(botKey(ctx, row.id), row); });
  else {
    const rest = await P.sbRest("agent_messages?tenant_id=eq." + encodeURIComponent(ctx.tenantId) + "&user_id=eq." + encodeURIComponent(ctx.userId) + "&select=id,tenant_id,user_id,room_id,from_teammate,to_teammate,priority,body,queued,status,woken_at,created_at");
    if (rest.ok && Array.isArray(rest.json)) rest.json.forEach((row) => { if (ownsMessage(ctx, row)) messages.set(botKey(ctx, row.id), row); });
  }
}

async function ownedBot(ctx, id) {
  await hydrate(ctx);
  const row = bots.get(botKey(ctx, id));
  if (!ownsBot(ctx, row)) return null;
  row.wake_count = Number((row.config && row.config.wake_count) || row.wake_count || 0);
  return row;
}

async function ownedRoom(ctx, id) {
  await hydrate(ctx);
  const row = rooms.get(botKey(ctx, id));
  if (!ownsRoom(ctx, row)) return null;
  return row;
}

async function upsertBot(ctx, input) {
  if (!V.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  await hydrate(ctx);
  const name = V.parseName(input && (input.bot_name || input.name));
  if (!name) return { ok: false, error: "invalid_name" };
  const wake = V.parseWake(input && (input.wake_policy || input.wakePolicy) || "priority");
  if (!wake) return { ok: false, error: "invalid_wake_policy" };
  const id = V.parseUuid(input && input.id) || uuid();
  const existing = input && input.id ? await ownedBot(ctx, id) : null;
  if (input && input.id && !existing) return { ok: false, error: "not_found" };
  const row = Object.assign(existing || {
    id,
    tenant_id: ctx.tenantId,
    owner_user_id: ctx.userId,
    status: "idle",
    wake_count: 0,
    created_at: new Date().toISOString()
  }, {
    bot_name: name,
    role: String((input && input.role) || "teammate").slice(0, 80),
    persona: String((input && input.persona) || "").slice(0, 400),
    wake_policy: wake,
    config: { persona: String((input && input.persona) || "").slice(0, 400) },
    updated_at: new Date().toISOString()
  });
  bots.set(botKey(ctx, row.id), row);
  await persistBot(row);
  return { ok: true, teammate: publicBot(row) };
}

async function listBots(ctx) {
  if (!V.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  await hydrate(ctx);
  const out = [];
  bots.forEach((row) => {
    if (ownsBot(ctx, row)) out.push(publicBot(row));
  });
  return { ok: true, teammates: out };
}

async function createRoom(ctx, input) {
  if (!V.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  await hydrate(ctx);
  const name = V.parseName(input && input.name);
  if (!name) return { ok: false, error: "invalid_name" };
  const members = [];
  const raw = Array.isArray(input && input.members) ? input.members : [];
  if (raw.length > 20) return { ok: false, error: "too_many_members" };
  for (let i = 0; i < raw.length; i++) {
    const id = V.parseUuid(raw[i]);
    if (!id || !(await ownedBot(ctx, id))) return { ok: false, error: "invalid_member" };
    if (members.indexOf(id) === -1) members.push(id);
  }
  if (members.length > 20) return { ok: false, error: "too_many_members" };
  const row = {
    id: uuid(),
    tenant_id: ctx.tenantId,
    owner_user_id: ctx.userId,
    name,
    members,
    created_at: new Date().toISOString()
  };
  rooms.set(botKey(ctx, row.id), row);
  await persistRoom(row);
  return { ok: true, room: publicRoom(row) };
}

async function listRooms(ctx) {
  if (!V.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  await hydrate(ctx);
  const out = [];
  rooms.forEach((row) => {
    if (ownsRoom(ctx, row)) out.push(publicRoom(row));
  });
  return { ok: true, rooms: out };
}

const WAKE_COOLDOWN_MS = 2000;
const WAKE_MAX_PER_MIN = 8;
const MAX_HOPS = 3;
const wakeLog = new Map();

function shouldWake(bot, priority) {
  if (!bot) return false;
  if (!priority) return false;
  if (bot.wake_policy === "manual") return false;
  return true;
}

function wakeAllowed(bot) {
  const now = Date.now();
  const key = String(bot.tenant_id) + ":" + String(bot.id);
  const stamps = (wakeLog.get(key) || []).filter((t) => now - t < 60000);
  if (bot.last_wake_at && now - Date.parse(bot.last_wake_at) < WAKE_COOLDOWN_MS) return false;
  if (stamps.length >= WAKE_MAX_PER_MIN) return false;
  stamps.push(now);
  wakeLog.set(key, stamps);
  return true;
}

async function wakeBot(bot, message) {
  bot.status = "awake";
  bot.last_wake_at = new Date().toISOString();
  bot.wake_count = Number(bot.wake_count || 0) + 1;
  bot.config = Object.assign({}, bot.config || {}, { wake_count: bot.wake_count });
  message.queued = false;
  message.status = "delivered";
  message.woken_at = bot.last_wake_at;
}

async function postMessage(ctx, input) {
  if (!V.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  await hydrate(ctx);
  const roomId = V.parseUuid(input && (input.roomId || input.room_id));
  const room = roomId && await ownedRoom(ctx, roomId);
  if (!room) return { ok: false, error: "not_found" };
  const text = SAFETY.fence("teammate:message", String((input && (input.body || input.text || input.message)) || "").slice(0, 4000));
  const priority = input && (input.priority === true || input.priority === "true" || input.priority === 1);
  const hop = Math.max(0, Number(input && input.hop || 0) || 0);
  if (hop > MAX_HOPS) return { ok: false, error: "max_hops" };
  const rawFrom = input && (input.from || input.from_teammate);
  let fromId = null;
  if (rawFrom != null && String(rawFrom) !== "") {
    fromId = V.parseUuid(rawFrom);
    if (!fromId || !(await ownedBot(ctx, fromId))) return { ok: false, error: "invalid_sender" };
  }
  const targets = [];
  if (input && (input.to || input.to_teammate)) {
    const to = V.parseUuid(input.to || input.to_teammate);
    if (!to || room.members.indexOf(to) === -1 || !(await ownedBot(ctx, to))) return { ok: false, error: "invalid_recipient" };
    targets.push(to);
  } else {
    room.members.forEach((id) => { if (id !== fromId) targets.push(id); });
  }
  const delivered = [];
  for (let i = 0; i < targets.length; i++) {
    const bot = await ownedBot(ctx, targets[i]);
    if (!bot) return { ok: false, error: "invalid_recipient" };
    const row = {
      id: uuid(),
      tenant_id: ctx.tenantId,
      user_id: ctx.userId,
      room_id: room.id,
      from_teammate: fromId,
      to_teammate: bot.id,
      priority: !!priority,
      queued: false,
      status: "persisted",
      body: { text, untrusted: true, hop: hop },
      created_at: new Date().toISOString()
    };
    if (shouldWake(bot, !!priority) && wakeAllowed(bot) && hop < MAX_HOPS) await wakeBot(bot, row);
    else {
      row.queued = true;
      row.status = "queued";
    }
    messages.set(botKey(ctx, row.id), row);
    await persistBot(bot);
    await persistMessage(row);
    delivered.push(publicMessage(row));
  }
  await SAFETY.audit(ctx, { action: "room_message", target: room.id, decision: priority ? "wake" : "queue", payload: { priority: !!priority, count: delivered.length } });
  return { ok: true, messages: delivered, woken: delivered.filter((m) => !m.queued).length, queued: delivered.filter((m) => m.queued).length };
}

async function listMessages(ctx, input) {
  if (!V.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  await hydrate(ctx);
  const roomId = input && V.parseUuid(input.roomId || input.room_id);
  const toId = input && V.parseUuid(input.to_teammate || input.to || input.teammateId);
  const queuedOnly = input && (input.queued === true || input.queued === "true" || input.queued === 1 || input.queued === "1");
  const out = [];
  messages.forEach((row) => {
    if (!ownsMessage(ctx, row)) return;
    if (roomId && row.room_id !== roomId) return;
    if (toId && row.to_teammate !== toId) return;
    if (queuedOnly && !row.queued) return;
    out.push(publicMessage(row));
  });
  out.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const queued = out.filter((m) => m.queued).length;
  return { ok: true, messages: out, queued };
}

async function drain(ctx, input) {
  if (!V.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  await hydrate(ctx);
  const botId = V.parseUuid(input && (input.teammateId || input.to_teammate || input.id));
  const bot = botId && await ownedBot(ctx, botId);
  if (!bot) return { ok: false, error: "not_found" };
  const drained = [];
  const pending = [];
  messages.forEach((row) => {
    if (ownsMessage(ctx, row) && row.to_teammate === bot.id && row.queued) pending.push(row);
  });
  for (let i = 0; i < pending.length; i++) {
    if (!wakeAllowed(bot) && i > 0) break;
    await wakeBot(bot, pending[i]);
    await persistMessage(pending[i]);
    drained.push(publicMessage(pending[i]));
  }
  if (drained.length) await persistBot(bot);
  return { ok: true, teammate: publicBot(bot), drained };
}

async function inbox(ctx, input) {
  return listMessages(ctx, input);
}

function resetRouter() {
  bots.clear();
  rooms.clear();
  messages.clear();
  wakeLog.clear();
}

module.exports = {
  upsertBot,
  listBots,
  createRoom,
  listRooms,
  postMessage,
  listMessages,
  drain,
  inbox,
  resetRouter,
  publicBot,
  publicRoom,
  publicMessage
};
