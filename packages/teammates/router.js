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
    wake_count: row.wake_count || 0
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
  const sql = "insert into public.teammates (id, tenant_id, bot_name, role, owner_user_id, wake_policy, persona, status, last_wake_at, wake_count, config, created_at, updated_at) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlText(row.bot_name) + "," + P.sqlText(row.role) + "," + P.sqlUuid(row.owner_user_id) + "," +
    P.sqlText(row.wake_policy) + "," + P.sqlText(row.persona) + "," + P.sqlText(row.status) + "," +
    (row.last_wake_at ? P.sqlText(row.last_wake_at) + "::timestamptz" : "null") + "," + Number(row.wake_count || 0) + "," +
    P.sqlJson(row.config || {}) + ", now(), now()) " +
    "on conflict (id) do update set bot_name = excluded.bot_name, role = excluded.role, wake_policy = excluded.wake_policy, persona = excluded.persona, status = excluded.status, last_wake_at = excluded.last_wake_at, wake_count = excluded.wake_count, updated_at = now()";
  if (P.psql(sql).ok) return row;
  await P.sbRest("teammates?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      id: row.id, tenant_id: row.tenant_id, bot_name: row.bot_name, role: row.role,
      owner_user_id: row.owner_user_id, wake_policy: row.wake_policy, persona: row.persona,
      status: row.status, last_wake_at: row.last_wake_at, wake_count: row.wake_count || 0,
      config: row.config || {}
    })
  }).catch(() => null);
  return row;
}

async function persistRoom(row) {
  const sql = "insert into public.group_rooms (id, tenant_id, name, members, owner_user_id, created_at, updated_at) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlText(row.name) + "," + P.sqlJson(row.members || []) + "," + P.sqlUuid(row.owner_user_id) + ", now(), now()) " +
    "on conflict (id) do update set name = excluded.name, members = excluded.members, updated_at = now()";
  if (P.psql(sql).ok) return row;
  await P.sbRest("group_rooms?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(row)
  }).catch(() => null);
  return row;
}

async function persistMessage(row) {
  const sql = "insert into public.agent_messages (id, tenant_id, user_id, room_id, from_teammate, to_teammate, priority, body, queued, status, woken_at, created_at) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlUuid(row.user_id) + "," + P.sqlUuid(row.room_id) + "," +
    P.sqlUuid(row.from_teammate) + "," + P.sqlUuid(row.to_teammate) + "," + (row.priority ? "true" : "false") + "," + P.sqlJson(row.body || {}) + "," +
    (row.queued ? "true" : "false") + "," + P.sqlText(row.status) + "," + (row.woken_at ? P.sqlText(row.woken_at) + "::timestamptz" : "null") + ", now()) " +
    "on conflict (id) do update set queued = excluded.queued, status = excluded.status, woken_at = excluded.woken_at, read_at = excluded.read_at";
  if (P.psql(sql).ok) return row;
  await P.sbRest("agent_messages?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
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
  const botSql = "select id, tenant_id, bot_name, role, owner_user_id, wake_policy, persona, status, last_wake_at, wake_count, config from public.teammates where tenant_id = " +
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
    const rest = await P.sbRest("teammates?tenant_id=eq." + encodeURIComponent(ctx.tenantId) + "&owner_user_id=eq." + encodeURIComponent(ctx.userId) + "&select=id,tenant_id,bot_name,role,owner_user_id,wake_policy,persona,status,last_wake_at,wake_count,config");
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

function ownedBot(ctx, id) {
  const row = bots.get(botKey(ctx, id));
  if (!ownsBot(ctx, row)) return null;
  return row;
}

function ownedRoom(ctx, id) {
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
  const existing = input && input.id ? ownedBot(ctx, id) : null;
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
  for (let i = 0; i < raw.length; i++) {
    const id = V.parseUuid(raw[i]);
    if (!id || !ownedBot(ctx, id)) return { ok: false, error: "invalid_member" };
    if (members.indexOf(id) === -1) members.push(id);
  }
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

function shouldWake(bot, priority) {
  if (!bot) return false;
  if (bot.wake_policy === "manual") return false;
  if (priority) return true;
  if (bot.wake_policy === "non_priority") return true;
  return false;
}

async function wakeBot(bot, message) {
  bot.status = "awake";
  bot.last_wake_at = new Date().toISOString();
  bot.wake_count = Number(bot.wake_count || 0) + 1;
  message.queued = false;
  message.status = "delivered";
  message.woken_at = bot.last_wake_at;
}

async function postMessage(ctx, input) {
  if (!V.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  await hydrate(ctx);
  const roomId = V.parseUuid(input && (input.roomId || input.room_id));
  const room = roomId && ownedRoom(ctx, roomId);
  if (!room) return { ok: false, error: "not_found" };
  const text = SAFETY.fence("teammate:message", String((input && (input.body || input.text || input.message)) || "").slice(0, 4000));
  const priority = input && (input.priority === true || input.priority === "true" || input.priority === 1);
  const fromId = input && (input.from || input.from_teammate) ? V.parseUuid(input.from || input.from_teammate) : null;
  if (fromId && !ownedBot(ctx, fromId)) return { ok: false, error: "invalid_sender" };
  const targets = [];
  if (input && (input.to || input.to_teammate)) {
    const to = V.parseUuid(input.to || input.to_teammate);
    if (!to || room.members.indexOf(to) === -1 || !ownedBot(ctx, to)) return { ok: false, error: "invalid_recipient" };
    targets.push(to);
  } else {
    room.members.forEach((id) => { if (id !== fromId) targets.push(id); });
  }
  const delivered = [];
  for (let i = 0; i < targets.length; i++) {
    const bot = ownedBot(ctx, targets[i]);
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
      body: { text, untrusted: true },
      created_at: new Date().toISOString()
    };
    if (shouldWake(bot, !!priority)) await wakeBot(bot, row);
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
  const out = [];
  messages.forEach((row) => {
    if (!ownsMessage(ctx, row)) return;
    if (roomId && row.room_id !== roomId) return;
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
  const bot = botId && ownedBot(ctx, botId);
  if (!bot) return { ok: false, error: "not_found" };
  const drained = [];
  const pending = [];
  messages.forEach((row) => {
    if (ownsMessage(ctx, row) && row.to_teammate === bot.id && row.queued) pending.push(row);
  });
  for (let i = 0; i < pending.length; i++) {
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
