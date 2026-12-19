// Stage 13 page persistence: memory cache + Postgres/Supabase REST. Tenant scoped.
"use strict";

const crypto = require("crypto");
const P = require("../runtime/persist.js");

const pages = new Map();
const canvases = new Map();
const comments = new Map();
const shares = new Map();
const versions = new Map();
const updates = new Map();
const slots = new Map();

function rid() {
  return crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString("hex");
}

function keyOf(ctx, id) {
  return String(ctx.tenantId) + ":" + String(id);
}

function resetStore() {
  pages.clear();
  canvases.clear();
  comments.clear();
  shares.clear();
  versions.clear();
  updates.clear();
  slots.clear();
}

function listTenant(map, ctx) {
  return [...map.values()].filter((row) => row && row.tenant_id === ctx.tenantId);
}

function dbReady() {
  return P.restReady() || !!(process.env.DATABASE_URL || P.dbName());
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

function publicPage(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    user_id: row.user_id || row.owner_id || null,
    owner_id: row.owner_id || row.user_id || null,
    title: row.title || "",
    kind: row.kind || "doc",
    markdown: row.markdown || "",
    blocks: parseJson(row.blocks, []),
    version: Number(row.version || 1),
    share: parseJson(row.share, {}),
    created_at: row.created_at,
    updated_at: row.updated_at || row.created_at
  };
}

function publicCanvas(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    user_id: row.user_id || null,
    page_id: row.page_id || null,
    title: row.title || "",
    html: row.html || "",
    data_slots: parseJson(row.data_slots, {}),
    routine_id: row.routine_id || null,
    sandbox: row.sandbox !== false,
    created_at: row.created_at,
    updated_at: row.updated_at || row.created_at
  };
}

async function persistPage(row) {
  if (!row || !P.isUuid(row.id) || !P.isUuid(row.tenant_id)) return row;
  const sql = "insert into public.pages (id, tenant_id, user_id, owner_id, title, kind, markdown, blocks, yjs_state, version, share, created_at, updated_at) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlUuid(row.user_id) + "," + P.sqlUuid(row.owner_id || row.user_id) + "," +
    P.sqlText(row.title) + "," + P.sqlText(row.kind || "doc") + "," + P.sqlText(row.markdown) + "," + P.sqlJson(row.blocks || []) + "," +
    (row.yjs_b64 ? "decode(" + P.sqlText(row.yjs_b64) + ",'base64')" : "null") + "," +
    String(Number(row.version || 1)) + "," + P.sqlJson(row.share || {}) + "," +
    P.sqlText(row.created_at) + "::timestamptz," + P.sqlText(row.updated_at || row.created_at) + "::timestamptz) " +
    "on conflict (id) do update set title = excluded.title, kind = excluded.kind, markdown = excluded.markdown, blocks = excluded.blocks, " +
    "yjs_state = coalesce(excluded.yjs_state, public.pages.yjs_state), version = excluded.version, share = excluded.share, updated_at = excluded.updated_at " +
    "where public.pages.tenant_id = excluded.tenant_id";
  P.psql(sql);
  await P.sbRest("pages?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      id: row.id, tenant_id: row.tenant_id, user_id: row.user_id, owner_id: row.owner_id || row.user_id,
      title: row.title, kind: row.kind || "doc", markdown: row.markdown, blocks: row.blocks || [],
      version: row.version || 1, share: row.share || {}
    })
  }).catch(() => null);
  return row;
}

async function persistCanvas(row) {
  if (!row || !P.isUuid(row.id) || !P.isUuid(row.tenant_id)) return row;
  const sql = "insert into public.canvas_pages (id, tenant_id, user_id, page_id, title, html, data_slots, routine_id, sandbox, created_at, updated_at) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlUuid(row.user_id) + "," + P.sqlUuid(row.page_id) + "," +
    P.sqlText(row.title) + "," + P.sqlText(row.html) + "," + P.sqlJson(row.data_slots || {}) + "," + P.sqlUuid(row.routine_id) + "," +
    (row.sandbox === false ? "false" : "true") + "," +
    P.sqlText(row.created_at) + "::timestamptz," + P.sqlText(row.updated_at || row.created_at) + "::timestamptz) " +
    "on conflict (id) do update set title = excluded.title, html = excluded.html, data_slots = excluded.data_slots, " +
    "routine_id = excluded.routine_id, sandbox = excluded.sandbox, updated_at = excluded.updated_at " +
    "where public.canvas_pages.tenant_id = excluded.tenant_id";
  P.psql(sql);
  await P.sbRest("canvas_pages?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      id: row.id, tenant_id: row.tenant_id, user_id: row.user_id, page_id: row.page_id, title: row.title,
      html: row.html, data_slots: row.data_slots || {}, routine_id: row.routine_id, sandbox: row.sandbox !== false
    })
  }).catch(() => null);
  return row;
}

async function persistComment(row) {
  if (!row || !P.isUuid(row.id) || !P.isUuid(row.tenant_id)) return row;
  P.psql("insert into public.page_comments (id, tenant_id, user_id, page_id, block_id, body, mentions, created_at) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlUuid(row.user_id) + "," + P.sqlUuid(row.page_id) + "," +
    P.sqlText(row.block_id) + "," + P.sqlText(row.body) + "," + P.sqlJson(row.mentions || []) + "," +
    P.sqlText(row.created_at) + "::timestamptz) on conflict (id) do nothing");
  await P.sbRest("page_comments", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify(row)
  }).catch(() => null);
  return row;
}

async function persistShare(row) {
  if (!row || !P.isUuid(row.id) || !P.isUuid(row.tenant_id)) return row;
  P.psql("insert into public.page_shares (id, tenant_id, user_id, page_id, grantee_user_id, role, created_at) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlUuid(row.user_id) + "," + P.sqlUuid(row.page_id) + "," +
    P.sqlUuid(row.grantee_user_id) + "," + P.sqlText(row.role) + "," + P.sqlText(row.created_at) + "::timestamptz) " +
    "on conflict (tenant_id, page_id, grantee_user_id) do update set role = excluded.role");
  await P.sbRest("page_shares?on_conflict=tenant_id,page_id,grantee_user_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(row)
  }).catch(() => null);
  return row;
}

async function persistVersion(row) {
  if (!row || !P.isUuid(row.id) || !P.isUuid(row.tenant_id)) return row;
  P.psql("insert into public.page_versions (id, tenant_id, user_id, page_id, version, markdown, blocks, label, created_at) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlUuid(row.user_id) + "," + P.sqlUuid(row.page_id) + "," +
    String(Number(row.version || 1)) + "," + P.sqlText(row.markdown) + "," + P.sqlJson(row.blocks || []) + "," +
    P.sqlText(row.label) + "," + P.sqlText(row.created_at) + "::timestamptz) on conflict (id) do nothing");
  await P.sbRest("page_versions", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      id: row.id, tenant_id: row.tenant_id, user_id: row.user_id, page_id: row.page_id,
      version: row.version, markdown: row.markdown, blocks: row.blocks, label: row.label
    })
  }).catch(() => null);
  return row;
}

async function persistUpdate(row) {
  if (!row || !P.isUuid(row.id) || !P.isUuid(row.tenant_id)) return row;
  P.psql("insert into public.page_updates (id, tenant_id, user_id, page_id, clock, payload, created_at) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlUuid(row.user_id) + "," + P.sqlUuid(row.page_id) + "," +
    String(Number(row.clock || 0)) + "," + P.sqlJson(row.payload || {}) + "," + P.sqlText(row.created_at) + "::timestamptz) on conflict (id) do nothing");
  await P.sbRest("page_updates", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      id: row.id, tenant_id: row.tenant_id, user_id: row.user_id, page_id: row.page_id,
      clock: row.clock, payload: row.payload
    })
  }).catch(() => null);
  return row;
}

async function persistSlot(row) {
  if (!row || !P.isUuid(row.id) || !P.isUuid(row.tenant_id)) return row;
  const lookup = P.psql(
    "select id from public.page_slots where tenant_id = " + P.sqlUuid(row.tenant_id) +
    " and slot_key = " + P.sqlText(row.slot_key) +
    " and coalesce(canvas_id, page_id) is not distinct from coalesce(" + P.sqlUuid(row.canvas_id) + ", " + P.sqlUuid(row.page_id) + ") limit 1"
  );
  if (lookup.ok && String(lookup.stdout || "").trim() && P.isUuid(String(lookup.stdout).trim())) {
    row.id = String(lookup.stdout).trim();
  }
  P.psql("insert into public.page_slots (id, tenant_id, user_id, page_id, canvas_id, slot_key, slot_value, routine_id, updated_at) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlUuid(row.user_id) + "," + P.sqlUuid(row.page_id) + "," +
    P.sqlUuid(row.canvas_id) + "," + P.sqlText(row.slot_key) + "," + P.sqlJson(row.slot_value) + "," + P.sqlUuid(row.routine_id) + "," +
    P.sqlText(row.updated_at) + "::timestamptz) on conflict (id) do update set slot_value = excluded.slot_value, routine_id = excluded.routine_id, updated_at = excluded.updated_at");
  P.psql("update public.page_slots set slot_value = " + P.sqlJson(row.slot_value) +
    ", routine_id = " + P.sqlUuid(row.routine_id) +
    ", updated_at = " + P.sqlText(row.updated_at) + "::timestamptz" +
    " where tenant_id = " + P.sqlUuid(row.tenant_id) +
    " and slot_key = " + P.sqlText(row.slot_key) +
    " and coalesce(canvas_id, page_id) is not distinct from coalesce(" + P.sqlUuid(row.canvas_id) + ", " + P.sqlUuid(row.page_id) + ")");
  await P.sbRest("page_slots?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(row)
  }).catch(() => null);
  return row;
}

async function loadPages(ctx) {
  if (!ctx || !P.isUuid(ctx.tenantId)) return listTenant(pages, ctx);
  const remote = await restList("pages?tenant_id=eq." + encodeURIComponent(ctx.tenantId) +
    "&select=id,tenant_id,user_id,owner_id,title,kind,markdown,blocks,version,share,created_at,updated_at");
  remote.forEach((row) => cache(pages, ctx, Object.assign({}, row, { blocks: parseJson(row.blocks, []), share: parseJson(row.share, {}) })));
  if (!remote.length) {
    const pg = P.psql("select id, tenant_id, user_id, owner_id, title, kind, markdown, blocks::text, version, share::text, created_at, updated_at from public.pages where tenant_id = " + P.sqlUuid(ctx.tenantId));
    if (pg.ok) parsePgRows(pg.stdout, ["id", "tenant_id", "user_id", "owner_id", "title", "kind", "markdown", "blocks", "version", "share", "created_at", "updated_at"])
      .forEach((row) => cache(pages, ctx, Object.assign({}, row, { blocks: parseJson(row.blocks, []), share: parseJson(row.share, {}) })));
  }
  return listTenant(pages, ctx);
}

async function loadCanvases(ctx) {
  if (!ctx || !P.isUuid(ctx.tenantId)) return listTenant(canvases, ctx);
  const remote = await restList("canvas_pages?tenant_id=eq." + encodeURIComponent(ctx.tenantId) +
    "&select=id,tenant_id,user_id,page_id,title,html,data_slots,routine_id,sandbox,created_at,updated_at");
  remote.forEach((row) => cache(canvases, ctx, Object.assign({}, row, { data_slots: parseJson(row.data_slots, {}) })));
  if (!remote.length) {
    const pg = P.psql("select id, tenant_id, user_id, page_id, title, html, data_slots::text, routine_id, sandbox, created_at, updated_at from public.canvas_pages where tenant_id = " + P.sqlUuid(ctx.tenantId));
    if (pg.ok) parsePgRows(pg.stdout, ["id", "tenant_id", "user_id", "page_id", "title", "html", "data_slots", "routine_id", "sandbox", "created_at", "updated_at"])
      .forEach((row) => cache(canvases, ctx, Object.assign({}, row, { data_slots: parseJson(row.data_slots, {}), sandbox: row.sandbox !== "f" && row.sandbox !== false })));
  }
  return listTenant(canvases, ctx);
}

async function loadComments(ctx, pageId) {
  if (!ctx || !P.isUuid(ctx.tenantId)) return listTenant(comments, ctx).filter((row) => !pageId || row.page_id === pageId);
  const remote = await restList("page_comments?tenant_id=eq." + encodeURIComponent(ctx.tenantId) +
    (pageId && P.isUuid(pageId) ? "&page_id=eq." + encodeURIComponent(pageId) : "") +
    "&select=id,tenant_id,user_id,page_id,block_id,body,mentions,created_at");
  remote.forEach((row) => cache(comments, ctx, Object.assign({}, row, { mentions: parseJson(row.mentions, []) })));
  if (!remote.length) {
    const sql = "select id, tenant_id, user_id, page_id, block_id, body, mentions::text, created_at from public.page_comments where tenant_id = " +
      P.sqlUuid(ctx.tenantId) + (pageId && P.isUuid(pageId) ? " and page_id = " + P.sqlUuid(pageId) : "");
    const pg = P.psql(sql);
    if (pg.ok) parsePgRows(pg.stdout, ["id", "tenant_id", "user_id", "page_id", "block_id", "body", "mentions", "created_at"])
      .forEach((row) => cache(comments, ctx, Object.assign({}, row, { mentions: parseJson(row.mentions, []) })));
  }
  return listTenant(comments, ctx).filter((row) => !pageId || row.page_id === pageId);
}

async function loadVersions(ctx, pageId) {
  if (!ctx || !P.isUuid(ctx.tenantId)) return listTenant(versions, ctx).filter((row) => !pageId || row.page_id === pageId);
  const remote = await restList("page_versions?tenant_id=eq." + encodeURIComponent(ctx.tenantId) +
    (pageId && P.isUuid(pageId) ? "&page_id=eq." + encodeURIComponent(pageId) : "") +
    "&select=id,tenant_id,user_id,page_id,version,markdown,blocks,label,created_at");
  remote.forEach((row) => cache(versions, ctx, Object.assign({}, row, { blocks: parseJson(row.blocks, []) })));
  if (!remote.length) {
    const sql = "select id, tenant_id, user_id, page_id, version, markdown, blocks::text, label, created_at from public.page_versions where tenant_id = " +
      P.sqlUuid(ctx.tenantId) + (pageId && P.isUuid(pageId) ? " and page_id = " + P.sqlUuid(pageId) : "");
    const pg = P.psql(sql);
    if (pg.ok) parsePgRows(pg.stdout, ["id", "tenant_id", "user_id", "page_id", "version", "markdown", "blocks", "label", "created_at"])
      .forEach((row) => cache(versions, ctx, Object.assign({}, row, { blocks: parseJson(row.blocks, []) })));
  }
  return listTenant(versions, ctx).filter((row) => !pageId || row.page_id === pageId);
}

async function loadShares(ctx, pageId) {
  const remote = await restList("page_shares?tenant_id=eq." + encodeURIComponent(ctx.tenantId) +
    (pageId ? "&page_id=eq." + encodeURIComponent(pageId) : "") +
    "&select=id,tenant_id,user_id,page_id,grantee_user_id,role,created_at");
  remote.forEach((row) => cache(shares, ctx, row));
  if (!remote.length && P.isUuid(ctx.tenantId)) {
    const sql = "select id, tenant_id, user_id, page_id, grantee_user_id, role, created_at from public.page_shares where tenant_id = " +
      P.sqlUuid(ctx.tenantId) + (pageId && P.isUuid(pageId) ? " and page_id = " + P.sqlUuid(pageId) : "");
    const pg = P.psql(sql);
    if (pg.ok) parsePgRows(pg.stdout, ["id", "tenant_id", "user_id", "page_id", "grantee_user_id", "role", "created_at"])
      .forEach((row) => cache(shares, ctx, row));
  }
  return listTenant(shares, ctx).filter((row) => !pageId || row.page_id === pageId);
}

module.exports = {
  pages, canvases, comments, shares, versions, updates, slots,
  rid, keyOf, resetStore, listTenant, dbReady, cache, publicPage, publicCanvas,
  persistPage, persistCanvas, persistComment, persistShare, persistVersion, persistUpdate, persistSlot,
  loadPages, loadCanvases, loadShares, loadComments, loadVersions, parseJson
};
