// Stage 14 personalized onboarding saved to multi-tenant cloud profile and memory.
"use strict";

const MEM = require("../memory/index.js");
const P = require("../runtime/persist.js");
const STORE = require("./store.js");

function ctxOk(ctx) { return P.ctxOk(ctx); }

function asList(v) {
  if (Array.isArray(v)) return v.map((x) => String(x).slice(0, 200)).filter(Boolean).slice(0, 20);
  if (typeof v === "string" && v.trim()) return v.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean).slice(0, 20);
  return [];
}

function publicProfile(row) {
  if (!row) return null;
  return {
    name: row.name || "Дот",
    timezone: row.timezone || "Europe/Sofia",
    goals: STORE.parseJson(row.goals, row.goals || []),
    connectors: STORE.parseJson(row.connectors, row.connectors || []),
    boundaries: STORE.parseJson(row.boundaries, row.boundaries || []),
    completed: !!row.completed
  };
}

async function saveOnboarding(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const src = input && typeof input === "object" ? input : {};
  const row = {
    id: (STORE.getOnboarding(ctx) && STORE.getOnboarding(ctx).id) || STORE.rid(),
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    name: String(src.name || src.dot_name || "Дот").slice(0, 40),
    timezone: String(src.timezone || "Europe/Sofia").slice(0, 64),
    goals: asList(src.goals),
    connectors: asList(src.connectors),
    boundaries: asList(src.boundaries || src.rules),
    completed: src.completed !== false,
    updated_at: new Date().toISOString()
  };
  STORE.saveOnboarding(ctx, row);
  await STORE.persistOnboarding(row);
  const memCtx = Object.assign({ forceLocalEmbed: true, store: process.env.TED_MEMORY_STORE || "memory" }, ctx);
  try {
    await MEM.persistMemory(memCtx, {
      kind: "profile",
      content: "Име: " + row.name + "; часова зона: " + row.timezone,
      mem_key: "onboarding_identity",
      source: "onboarding",
      importance: 0.9,
      pinned: true
    });
    if (row.goals.length) {
      await MEM.persistMemory(memCtx, {
        kind: "preference",
        content: "Цели: " + row.goals.join(", "),
        mem_key: "onboarding_goals",
        source: "onboarding",
        importance: 0.8
      });
    }
    if (row.boundaries.length) {
      await MEM.persistMemory(memCtx, {
        kind: "preference",
        content: "Граници: " + row.boundaries.join(", "),
        mem_key: "onboarding_boundaries",
        source: "onboarding",
        importance: 0.85
      });
    }
  } catch (e) { /* memory is additive; profile row remains source of truth */ }
  return { ok: true, profile: publicProfile(row) };
}

async function restoreOnboarding(ctx) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  let row = STORE.getOnboarding(ctx);
  if (!row) row = await STORE.hydrateOnboarding(ctx);
  if (!row) return { ok: true, profile: null, restored: false };
  const memCtx = Object.assign({ forceLocalEmbed: true, store: process.env.TED_MEMORY_STORE || "memory" }, ctx);
  let memories = [];
  try { memories = await MEM.listMemories(memCtx, { limit: 40 }); } catch (e) { memories = []; }
  const mine = (memories || []).filter((m) => !m.user_id || String(m.user_id) === String(ctx.userId));
  return { ok: true, profile: publicProfile(row), restored: true, memories: mine.map((m) => ({ kind: m.kind, content: m.content, mem_key: m.mem_key })) };
}

module.exports = {
  saveOnboarding,
  restoreOnboarding,
  publicProfile
};
