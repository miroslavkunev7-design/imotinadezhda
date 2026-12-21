// Skill Package loader: catalog is name+description only; body+helpers load when relevant.
"use strict";

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { fenceUntrusted } = require("../ai/systemPrompt.js");

const PACKAGES_DIR = path.join(__dirname, "packages");
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_RUNS = 400;
const runs = [];
const installed = new Map();

function isUuid(v) { return UUID_RE.test(String(v || "")); }
function ctxOk(ctx) { return !!(ctx && ctx.tenantId && ctx.userId); }
function tenantKey(ctx) { return String((ctx && ctx.tenantId) || "") + ":" + String((ctx && ctx.userId) || ""); }

function parseSkillMd(text, fallbackName) {
  const raw = String(text || "");
  let meta = { name: fallbackName || "", description: "", triggers: [], tags: [] };
  let body = raw;
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (m) {
    body = m[2];
    m[1].split(/\r?\n/).forEach((line) => {
      const kv = line.match(/^([A-Za-z0-9_]+)\s*:\s*(.*)$/);
      if (!kv) return;
      const key = kv[1].toLowerCase();
      const val = kv[2].trim();
      if (key === "name") meta.name = val;
      else if (key === "description") meta.description = val;
      else if (key === "triggers" || key === "tags") meta[key] = val.split(/[, ]+/).map((s) => s.trim()).filter(Boolean);
    });
  }
  return { name: meta.name || fallbackName || "skill", description: meta.description || "", triggers: meta.triggers, tags: meta.tags, body: body.trim() };
}

function readHelpers(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f !== "SKILL.md" && !f.startsWith(".")).map((f) => {
    const p = path.join(dir, f);
    const st = fs.statSync(p);
    if (!st.isFile() || st.size > 200000) return null;
    return { name: f, body: fs.readFileSync(p, "utf8") };
  }).filter(Boolean);
}

function diskPackages() {
  if (!fs.existsSync(PACKAGES_DIR)) return [];
  return fs.readdirSync(PACKAGES_DIR).map((id) => {
    const dir = path.join(PACKAGES_DIR, id);
    const skillPath = path.join(dir, "SKILL.md");
    if (!fs.existsSync(skillPath)) return null;
    const parsed = parseSkillMd(fs.readFileSync(skillPath, "utf8"), id);
    return Object.assign({ id, dir, source: "package" }, parsed);
  }).filter(Boolean);
}

function crmCatalog() {
  try {
    const TED = require("../../api/_ted-skills.js");
    return (TED.names || []).map((name) => ({
      id: "crm:" + name,
      name,
      description: String((TED.tools[name] && TED.tools[name].description) || "").slice(0, 240),
      triggers: name.split(/[._]/),
      tags: ["crm"],
      source: "crm"
    }));
  } catch (e) { return []; }
}

function catalog(ctx) {
  const extra = installed.get(tenantKey(ctx)) || [];
  const rows = diskPackages().concat(crmCatalog()).concat(extra);
  return rows.map((s) => ({ id: s.id, name: s.name, description: s.description, tags: s.tags || [], source: s.source || "package" }));
}

function haystack(skill) {
  return [skill.id, skill.name, skill.description].concat(skill.triggers || [], skill.tags || []).join(" ").toLowerCase();
}

function isRelevant(skill, request) {
  const q = String(request || "").trim().toLowerCase();
  if (!q) return false;
  const hay = haystack(skill);
  if (hay.indexOf(q) !== -1) return true;
  return q.split(/[^a-zA-Zа-яА-Я0-9]+/).filter((w) => w.length >= 3).some((w) => hay.indexOf(w) !== -1);
}

function findSkill(ctx, id) {
  const key = String(id || "");
  const extra = installed.get(tenantKey(ctx)) || [];
  return diskPackages().concat(crmCatalog()).concat(extra).find((s) => s.id === key || s.name === key) || null;
}

async function logRun(ctx, skill, status, extra) {
  const row = {
    tenant_id: ctx && ctx.tenantId,
    user_id: ctx && ctx.userId,
    skill_id: skill && skill.id,
    status: status || "ok",
    result: extra || {},
    created_at: new Date().toISOString()
  };
  runs.push(row);
  if (runs.length > MAX_RUNS) runs.splice(0, runs.length - MAX_RUNS);
  await persistRun(row);
  return row;
}

async function persistRun(row) {
  if (!isUuid(row.tenant_id)) return;
  const db = process.env.TED_GATEWAY_PG_DB || process.env.TED_RUNTIME_PG_DB || "";
  const sqlText = (v) => v == null ? "null" : "'" + String(v).replace(/'/g, "''") + "'";
  const sqlUuid = (v) => isUuid(v) ? sqlText(String(v).toLowerCase()) + "::uuid" : "null";
  const sql = "insert into public.skill_runs (tenant_id, user_id, status, result) values (" +
    sqlUuid(row.tenant_id) + "," + sqlUuid(row.user_id) + "," + sqlText(row.status) + "," +
    sqlText(JSON.stringify({ skill_id: row.skill_id, result: row.result })) + "::jsonb)";
  if (db || process.env.DATABASE_URL) {
    const args = process.env.DATABASE_URL
      ? ["psql", process.env.DATABASE_URL, "-v", "ON_ERROR_STOP=1", "-c", sql]
      : ["sudo", "-u", "postgres", "psql", "-d", db, "-v", "ON_ERROR_STOP=1", "-c", sql];
    const r = spawnSync(args[0], args.slice(1), { encoding: "utf8" });
    if (r.status === 0) return;
  }
  const url = process.env.SUPABASE_URL || process.env.ND_SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!url || !key) return;
  await fetch(String(url).replace(/\/$/, "") + "/rest/v1/skill_runs", {
    method: "POST",
    headers: {
      apikey: key,
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
      Prefer: "return=minimal"
    },
    body: JSON.stringify({
      tenant_id: row.tenant_id,
      user_id: isUuid(row.user_id) ? row.user_id : null,
      status: row.status,
      result: { skill_id: row.skill_id, result: row.result }
    }),
    signal: AbortSignal.timeout(5000)
  }).catch(() => null);
}

async function loadSkill(ctx, id, request) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required", loaded: false };
  const skill = findSkill(ctx, id);
  if (!skill) {
    await logRun(ctx, { id }, "missing", { error: "not_found" });
    return { ok: false, error: "not_found", loaded: false };
  }
  const relevant = isRelevant(skill, request);
  if (!relevant) {
    await logRun(ctx, skill, "skipped", { reason: "not_relevant" });
    return { ok: true, loaded: false, id: skill.id, name: skill.name, description: skill.description };
  }
  let body = skill.body || "";
  let helpers = [];
  if (skill.dir) {
    const parsed = parseSkillMd(fs.readFileSync(path.join(skill.dir, "SKILL.md"), "utf8"), skill.id);
    body = parsed.body;
    helpers = readHelpers(skill.dir);
  } else if (skill.source === "crm") {
    try {
      const TED = require("../../api/_ted-skills.js");
      const t = TED.tools[skill.name];
      body = t ? String(t.description || "") : skill.description;
    } catch (e) { body = skill.description; }
  }
  if (skill.source === "tenant") {
    body = fenceUntrusted("skill:" + skill.id, body);
    helpers = (helpers || []).map((h) => ({ name: h.name, body: fenceUntrusted("skill:" + skill.id, h.body || "") }));
  }
  await logRun(ctx, skill, "loaded", { relevant: true });
  return { ok: true, loaded: true, id: skill.id, name: skill.name, description: skill.description, body, helpers };
}

function relevantSkills(ctx, request) {
  return catalog(ctx).filter((s) => isRelevant(findSkill(ctx, s.id) || s, request));
}

function installSkill(ctx, spec) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const src = spec && typeof spec === "object" ? spec : {};
  const parsed = src.skillMd ? parseSkillMd(src.skillMd, src.id || src.name) : src;
  const rec = {
    id: src.id || parsed.name,
    name: parsed.name || src.name,
    description: parsed.description || src.description || "",
    triggers: parsed.triggers || src.triggers || [],
    tags: parsed.tags || src.tags || [],
    body: parsed.body || src.body || "",
    helpers: Array.isArray(src.helpers) ? src.helpers : [],
    source: "tenant",
    userId: ctx.userId
  };
  const list = installed.get(tenantKey(ctx)) || [];
  const next = list.filter((s) => s.id !== rec.id).concat([rec]);
  installed.set(tenantKey(ctx), next);
  return { ok: true, skill: { id: rec.id, name: rec.name, description: rec.description } };
}

function uninstallSkill(ctx, id) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const list = installed.get(tenantKey(ctx)) || [];
  installed.set(tenantKey(ctx), list.filter((s) => s.id !== id && s.name !== id));
  return { ok: true, id };
}

function listRuns(ctx) {
  return runs.filter((r) => !ctx || !ctx.tenantId || r.tenant_id === ctx.tenantId);
}

function resetSkills() {
  runs.length = 0;
  installed.clear();
}

module.exports = {
  parseSkillMd,
  catalog,
  loadSkill,
  relevantSkills,
  isRelevant,
  installSkill,
  uninstallSkill,
  listRuns,
  resetSkills,
  diskPackages
};
