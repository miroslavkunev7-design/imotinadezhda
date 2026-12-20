// User Auto-Review rules loaded from public.auto_review_rules (tenant_id + user_id).
// DOT_LEAD 4-level kinds map onto allow / ask / block. REST fallback on Vercel.
"use strict";

const crypto = require("crypto");
const { spawnSync } = require("child_process");

const KIND_TO_DECISION = Object.freeze({
  auto: "allow",
  say: "ask",
  ask: "ask",
  you: "block",
  allow: "allow",
  block: "block"
});

const DECISION_TO_KIND = Object.freeze({
  allow: "auto",
  ask: "ask",
  block: "you"
});

const store = new Map();

function ctxKey(ctx) {
  return String((ctx && ctx.tenantId) || "") + ":" + String((ctx && ctx.userId) || "");
}

function isUuid(v) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ""));
}

function normalizeKind(kind, decision) {
  const k = String(kind || "").toLowerCase();
  if (KIND_TO_DECISION[k]) return k === "allow" ? "auto" : k === "block" && kind === "block" ? "you" : (k === "allow" || k === "ask" || k === "block" ? DECISION_TO_KIND[k] || k : k);
  const d = String(decision || "").toLowerCase();
  return DECISION_TO_KIND[d] || "ask";
}

function decisionOf(rule) {
  if (!rule) return null;
  const d = String(rule.decision || "").toLowerCase();
  if (d === "allow" || d === "ask" || d === "block") return d;
  return KIND_TO_DECISION[String(rule.kind || "").toLowerCase()] || "ask";
}

function tenantList(ctx) {
  const k = ctxKey(ctx);
  if (!store.has(k)) store.set(k, []);
  return store.get(k);
}

function resetRules() { store.clear(); }

function sqlText(v) { return v == null ? "null" : "'" + String(v).replace(/'/g, "''") + "'"; }
function sqlUuid(v) { return isUuid(v) ? sqlText(String(v).toLowerCase()) + "::uuid" : "null"; }

function psql(sql) {
  const db = process.env.TED_SAFETY_PG_DB || process.env.TED_GATEWAY_PG_DB || process.env.TED_RUNTIME_PG_DB || "";
  const url = process.env.DATABASE_URL || "";
  if (!url && !db) return { ok: false, missing: true };
  const args = url
    ? ["psql", url, "-v", "ON_ERROR_STOP=1", "-t", "-A", "-F", "\t", "-c", sql]
    : ["sudo", "-u", "postgres", "psql", "-d", db, "-v", "ON_ERROR_STOP=1", "-t", "-A", "-F", "\t", "-c", sql];
  const r = spawnSync(args[0], args.slice(1), { encoding: "utf8" });
  if (r.error || r.status !== 0) return { ok: false, error: String(r.stderr || r.error || "").slice(0, 300) };
  return { ok: true, stdout: String(r.stdout || "") };
}

function restReady() {
  const url = process.env.SUPABASE_URL || process.env.ND_SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  return !!(url && key);
}

async function sbRest(rel, init) {
  if (!restReady()) return { ok: false, missing: true };
  const url = process.env.ND_CRM_USE_SITE_CONFIG === "1" ? require("../../api/_supabase-env.js").url()
    : String(process.env.SUPABASE_URL || process.env.ND_SUPABASE_URL).replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const headers = Object.assign({
    apikey: key,
    Authorization: "Bearer " + key,
    "Content-Type": "application/json",
    Prefer: "return=representation"
  }, (init && init.headers) || {});
  const fetchFn = (typeof globalThis.fetch === "function") ? globalThis.fetch : null;
  if (!fetchFn) return { ok: false, missing: true };
  const r = await fetchFn(url + "/rest/v1/" + rel, Object.assign({ signal: AbortSignal.timeout(5000) }, init || {}, { headers }));
  const json = await r.json().catch(() => null);
  return { ok: r.ok, status: r.status, json };
}

function publicRule(row) {
  return {
    id: row.id,
    tenant_id: row.tenant_id || row.tenantId,
    user_id: row.user_id || row.userId,
    scope: row.scope || "tool",
    pattern: row.pattern,
    decision: decisionOf(row),
    kind: normalizeKind(row.kind, row.decision),
    reason: row.reason || "",
    enabled: row.enabled !== false,
    text: row.pattern
  };
}

async function loadRules(ctx) {
  if (!ctx || !ctx.tenantId) return [];
  const local = tenantList(ctx).slice();
  if (isUuid(ctx.tenantId)) {
    const sql = "select id, tenant_id, user_id, scope, pattern, decision, reason, enabled, kind from public.auto_review_rules where tenant_id = " +
      sqlUuid(ctx.tenantId) + " and (user_id is null or user_id = " + sqlUuid(ctx.userId) + ") and enabled is true";
    const pg = psql(sql);
    if (pg.ok) {
      const rows = String(pg.stdout || "").split("\n").map((line) => line.trim()).filter(Boolean).map((line) => {
        const p = line.split("\t");
        return { id: p[0], tenant_id: p[1], user_id: p[2] === "" ? null : p[2], scope: p[3], pattern: p[4], decision: p[5], reason: p[6], enabled: p[7] !== "f", kind: p[8] };
      });
      rows.forEach((r) => upsertLocal(ctx, r));
      return tenantList(ctx).map(publicRule);
    }
    const rest = await sbRest("auto_review_rules?tenant_id=eq." + encodeURIComponent(ctx.tenantId) +
      "&or=(user_id.is.null,user_id.eq." + encodeURIComponent(ctx.userId || "") + ")&enabled=eq.true&select=id,tenant_id,user_id,scope,pattern,decision,reason,enabled,kind");
    if (rest.ok && Array.isArray(rest.json)) {
      rest.json.forEach((r) => upsertLocal(ctx, r));
    }
  }
  return tenantList(ctx).concat(local.filter((r) => !tenantList(ctx).some((x) => x.id === r.id))).map(publicRule);
}

function upsertLocal(ctx, row) {
  const list = tenantList(ctx);
  const rec = {
    id: row.id || (crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString("hex")),
    tenantId: ctx.tenantId,
    userId: row.user_id || row.userId || ctx.userId,
    scope: row.scope || "tool",
    pattern: String(row.pattern || row.text || "").slice(0, 160),
    decision: decisionOf(row),
    kind: normalizeKind(row.kind, row.decision),
    reason: row.reason || "",
    enabled: row.enabled !== false
  };
  const idx = list.findIndex((x) => x.id === rec.id || (x.pattern === rec.pattern && x.userId === rec.userId));
  if (idx >= 0) list[idx] = rec;
  else list.push(rec);
  return rec;
}

async function saveRule(ctx, input) {
  if (!ctx || !ctx.tenantId || !ctx.userId) return { ok: false, error: "tenant_user_required" };
  const src = input && typeof input === "object" ? input : {};
  const pattern = String(src.pattern || src.text || "").trim().slice(0, 160);
  if (!pattern) return { ok: false, error: "pattern_required" };
  const kind = normalizeKind(src.kind, src.decision);
  const rec = upsertLocal(ctx, {
    id: src.id || (crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString("hex")),
    pattern,
    kind,
    decision: KIND_TO_DECISION[kind] || "ask",
    reason: src.reason || "",
    scope: src.scope || "tool",
    enabled: src.enabled !== false
  });
  if (isUuid(ctx.tenantId) && isUuid(ctx.userId)) {
    const sql = "insert into public.auto_review_rules (id, tenant_id, user_id, scope, pattern, decision, reason, enabled, kind) values (" +
      sqlUuid(rec.id) + "," + sqlUuid(ctx.tenantId) + "," + sqlUuid(ctx.userId) + "," +
      sqlText(rec.scope) + "," + sqlText(rec.pattern) + "," + sqlText(rec.decision) + "," + sqlText(rec.reason) + ", true, " + sqlText(rec.kind) + ")";
    const pg = psql(sql);
    if (!pg.ok) {
      await sbRest("auto_review_rules", {
        method: "POST",
        body: JSON.stringify({
          id: rec.id,
          tenant_id: ctx.tenantId,
          user_id: ctx.userId,
          scope: rec.scope,
          pattern: rec.pattern,
          decision: rec.decision,
          reason: rec.reason,
          enabled: true,
          kind: rec.kind
        })
      });
    }
  }
  return { ok: true, rule: publicRule(rec) };
}

async function deleteRule(ctx, id) {
  if (!ctx || !ctx.tenantId || !ctx.userId) return { ok: false, error: "tenant_user_required" };
  const list = tenantList(ctx);
  const idx = list.findIndex((r) => r.id === id && r.userId === ctx.userId);
  if (idx >= 0) list.splice(idx, 1);
  if (isUuid(id) && isUuid(ctx.tenantId) && isUuid(ctx.userId)) {
    psql("delete from public.auto_review_rules where id = " + sqlUuid(id) + " and tenant_id = " + sqlUuid(ctx.tenantId) + " and user_id = " + sqlUuid(ctx.userId));
    await sbRest("auto_review_rules?id=eq." + encodeURIComponent(id) + "&tenant_id=eq." + encodeURIComponent(ctx.tenantId) + "&user_id=eq." + encodeURIComponent(ctx.userId), { method: "DELETE" });
    return { ok: true, id };
  }
  if (idx < 0) return { ok: false, error: "not_found" };
  return { ok: true, id };
}

function matchRule(rules, tool, args) {
  const name = String(tool || "").toLowerCase();
  const blob = (name + " " + JSON.stringify(args || {})).toLowerCase();
  const list = Array.isArray(rules) ? rules : [];
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    if (!r || r.enabled === false) continue;
    const pat = String(r.pattern || r.text || "").toLowerCase().trim();
    if (!pat) continue;
    if (name === pat || blob.indexOf(pat) !== -1 || matchGlob(name, pat)) return r;
  }
  return null;
}

function matchGlob(name, pat) {
  if (pat.indexOf("*") === -1) return false;
  const re = new RegExp("^" + pat.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$", "i");
  return re.test(name);
}

function seedFromDotRules(ctx, rules) {
  (Array.isArray(rules) ? rules : []).forEach((r) => {
    if (!r || !r.text) return;
    upsertLocal(ctx, { pattern: r.text, kind: r.kind || "ask", decision: KIND_TO_DECISION[r.kind] || "ask" });
  });
  return tenantList(ctx).map(publicRule);
}

module.exports = {
  KIND_TO_DECISION,
  DECISION_TO_KIND,
  loadRules,
  saveRule,
  deleteRule,
  matchRule,
  decisionOf,
  normalizeKind,
  publicRule,
  resetRules,
  seedFromDotRules,
  upsertLocal
};
