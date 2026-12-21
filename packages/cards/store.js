// Stage 13 card + order persistence. Tenant+user scoped. No in-memory-only prod source of truth.
"use strict";

const crypto = require("crypto");
const P = require("../runtime/persist.js");

const cards = new Map();
const orders = new Map();

function rid() {
  return crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString("hex");
}

function keyOf(ctx, id) {
  return String(ctx.tenantId) + ":" + String(ctx.userId) + ":" + String(id);
}

function owns(ctx, row) {
  return !!(row && row.tenant_id === ctx.tenantId && row.user_id === ctx.userId);
}

function resetStore() {
  cards.clear();
  orders.clear();
}

function listMap(map, ctx) {
  return [...map.values()].filter((row) => owns(ctx, row));
}

function cache(map, ctx, row) {
  if (!row || !ctx) return row;
  map.set(keyOf(ctx, row.id), row);
  return row;
}

function parseJson(v, fallback) {
  if (v == null || v === "") return fallback;
  if (typeof v === "object") return v;
  try { return JSON.parse(v); } catch (e) { return fallback; }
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

function publicCard(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    user_id: row.user_id,
    kind: row.kind,
    payload: parseJson(row.payload, {}),
    selected_id: row.selected_id || null,
    created_at: row.created_at,
    updated_at: row.updated_at || row.created_at
  };
}

function publicOrder(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    user_id: row.user_id,
    card_id: row.card_id || null,
    kind: row.kind || null,
    offer_id: row.offer_id || null,
    amount: row.amount == null ? null : Number(row.amount),
    currency: row.currency || null,
    status: row.status || null,
    approval_id: row.approval_id || null,
    created_at: row.created_at,
    updated_at: row.updated_at || row.created_at
  };
}

async function persistCard(row) {
  if (!row || !P.isUuid(row.id) || !P.isUuid(row.tenant_id) || !P.isUuid(row.user_id)) return row;
  P.psql("insert into public.chat_cards (id, tenant_id, user_id, kind, payload, fenced, selected_id, created_at, updated_at) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlUuid(row.user_id) + "," + P.sqlText(row.kind) + "," +
    P.sqlJson(row.payload || {}) + "," + P.sqlText(row.fenced) + "," + P.sqlText(row.selected_id) + "," +
    P.sqlText(row.created_at) + "::timestamptz," + P.sqlText(row.updated_at || row.created_at) + "::timestamptz) " +
    "on conflict (id) do update set payload = excluded.payload, fenced = excluded.fenced, selected_id = excluded.selected_id, updated_at = excluded.updated_at " +
    "where public.chat_cards.tenant_id = excluded.tenant_id and public.chat_cards.user_id = excluded.user_id");
  await P.sbRest("chat_cards?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      id: row.id, tenant_id: row.tenant_id, user_id: row.user_id, kind: row.kind,
      payload: row.payload || {}, fenced: row.fenced || null, selected_id: row.selected_id
    })
  }).catch(() => null);
  return row;
}

async function persistOrder(row) {
  if (!row || !P.isUuid(row.id) || !P.isUuid(row.tenant_id) || !P.isUuid(row.user_id)) return row;
  P.psql("insert into public.card_orders (id, tenant_id, user_id, card_id, kind, offer_id, amount, currency, status, approval_id, args_hash, created_at, updated_at) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlUuid(row.user_id) + "," + P.sqlUuid(row.card_id) + "," +
    P.sqlText(row.kind) + "," + P.sqlText(row.offer_id) + "," +
    (row.amount == null || !Number.isFinite(Number(row.amount)) ? "null" : String(Number(row.amount))) + "," + P.sqlText(row.currency) + "," +
    P.sqlText(row.status) + "," + P.sqlUuid(row.approval_id) + "," + P.sqlText(row.args_hash) + "," +
    P.sqlText(row.created_at) + "::timestamptz," + P.sqlText(row.updated_at || row.created_at) + "::timestamptz) " +
    "on conflict (id) do update set status = excluded.status, approval_id = excluded.approval_id, updated_at = excluded.updated_at " +
    "where public.card_orders.tenant_id = excluded.tenant_id and public.card_orders.user_id = excluded.user_id");
  await P.sbRest("card_orders?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      id: row.id, tenant_id: row.tenant_id, user_id: row.user_id, card_id: row.card_id,
      kind: row.kind, offer_id: row.offer_id, amount: row.amount == null || !Number.isFinite(Number(row.amount)) ? null : Number(row.amount), currency: row.currency,
      status: row.status, approval_id: row.approval_id, args_hash: row.args_hash || null
    })
  }).catch(() => null);
  return row;
}

async function loadCards(ctx) {
  if (!ctx || !P.isUuid(ctx.tenantId) || !P.isUuid(ctx.userId)) return listMap(cards, ctx);
  const remote = await restList("chat_cards?tenant_id=eq." + encodeURIComponent(ctx.tenantId) +
    "&user_id=eq." + encodeURIComponent(ctx.userId) +
    "&select=id,tenant_id,user_id,kind,payload,selected_id,created_at,updated_at");
  remote.forEach((row) => cache(cards, ctx, Object.assign({}, row, { payload: parseJson(row.payload, {}) })));
  if (!remote.length) {
    const pg = P.psql("select id, tenant_id, user_id, kind, payload::text, selected_id, created_at, updated_at from public.chat_cards where tenant_id = " +
      P.sqlUuid(ctx.tenantId) + " and user_id = " + P.sqlUuid(ctx.userId));
    if (pg.ok) parsePgRows(pg.stdout, ["id", "tenant_id", "user_id", "kind", "payload", "selected_id", "created_at", "updated_at"])
      .forEach((row) => cache(cards, ctx, Object.assign({}, row, { payload: parseJson(row.payload, {}) })));
  }
  return listMap(cards, ctx);
}

async function loadOrders(ctx) {
  if (!ctx || !P.isUuid(ctx.tenantId) || !P.isUuid(ctx.userId)) return listMap(orders, ctx);
  const remote = await restList("card_orders?tenant_id=eq." + encodeURIComponent(ctx.tenantId) +
    "&user_id=eq." + encodeURIComponent(ctx.userId) +
    "&select=id,tenant_id,user_id,card_id,kind,offer_id,amount,currency,status,approval_id,created_at,updated_at");
  remote.forEach((row) => cache(orders, ctx, row));
  if (!remote.length) {
    const pg = P.psql("select id, tenant_id, user_id, card_id, kind, offer_id, amount, currency, status, approval_id, created_at, updated_at from public.card_orders where tenant_id = " +
      P.sqlUuid(ctx.tenantId) + " and user_id = " + P.sqlUuid(ctx.userId));
    if (pg.ok) parsePgRows(pg.stdout, ["id", "tenant_id", "user_id", "card_id", "kind", "offer_id", "amount", "currency", "status", "approval_id", "created_at", "updated_at"])
      .forEach((row) => cache(orders, ctx, row));
  }
  return listMap(orders, ctx);
}

module.exports = {
  cards, orders, rid, keyOf, owns, resetStore, listMap, cache,
  publicCard, publicOrder, persistCard, persistOrder, loadCards, loadOrders, parseJson
};
