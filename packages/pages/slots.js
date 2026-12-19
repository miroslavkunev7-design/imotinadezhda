// SetPageData-style slot updates. Routines refresh a live Canvas slot without rewriting page HTML/markdown.
"use strict";

const STORE = require("./store.js");

function slotMap(canvas) {
  const cur = canvas && canvas.data_slots;
  if (cur && typeof cur === "object" && !Array.isArray(cur)) return Object.assign({}, cur);
  return STORE.parseJson(cur, {});
}

async function setPageData(ctx, canvas, input) {
  const src = input && typeof input === "object" ? input : {};
  const key = String(src.slot || src.slot_key || src.key || "").trim();
  if (!key) return { ok: false, error: "slot_required" };
  const htmlBefore = canvas.html;
  const next = slotMap(canvas);
  next[key] = src.value !== undefined ? src.value : (src.slot_value !== undefined ? src.slot_value : src.data);
  canvas.data_slots = next;
  canvas.updated_at = new Date().toISOString();
  if (canvas.html !== htmlBefore) canvas.html = htmlBefore;
  STORE.cache(STORE.canvases, ctx, canvas);
  await STORE.persistCanvas(canvas);
  const existing = [...STORE.slots.values()].find((s) =>
    s && s.tenant_id === ctx.tenantId && s.slot_key === key &&
    ((canvas.id && s.canvas_id === canvas.id) || (!canvas.id && s.page_id === (canvas.page_id || src.page_id)))
  );
  const row = {
    id: (existing && existing.id) || STORE.rid(),
    tenant_id: ctx.tenantId,
    user_id: canvas.user_id || ctx.userId,
    page_id: canvas.page_id || src.page_id || null,
    canvas_id: canvas.id,
    slot_key: key,
    slot_value: next[key],
    routine_id: src.routine_id || canvas.routine_id || null,
    updated_at: canvas.updated_at
  };
  STORE.cache(STORE.slots, ctx, row);
  await STORE.persistSlot(row);
  return {
    ok: true,
    canvas: STORE.publicCanvas(canvas),
    slot: { key, value: next[key] },
    html_unchanged: canvas.html === htmlBefore
  };
}

async function applyRoutineSlot(ctx, routine, output) {
  if (!ctx || !routine) return { ok: false, error: "missing" };
  await STORE.loadCanvases(ctx);
  const canvasId = routine.canvas_id || routine.canvasId;
  const pageId = routine.page_id || routine.pageId;
  const slotKey = routine.data_slot || routine.slot || "routine";
  let canvas = null;
  if (canvasId) canvas = STORE.canvases.get(STORE.keyOf(ctx, canvasId));
  if (!canvas && routine.id) {
    canvas = STORE.listTenant(STORE.canvases, ctx).find((row) => row.routine_id === routine.id) || null;
  }
  if (!canvas && pageId) {
    canvas = STORE.listTenant(STORE.canvases, ctx).find((row) => row.page_id === pageId) || null;
  }
  if (!canvas) return { ok: false, error: "canvas_not_found" };
  if (canvas.tenant_id !== ctx.tenantId) return { ok: false, error: "forbidden" };
  if (canvas.user_id && canvas.user_id !== ctx.userId) return { ok: false, error: "forbidden" };
  const value = output && (output.slot_value != null ? output.slot_value : (output.text != null ? output.text : output));
  return setPageData(ctx, canvas, {
    slot: slotKey,
    value,
    routine_id: routine.id,
    page_id: canvas.page_id
  });
}

module.exports = { setPageData, applyRoutineSlot, slotMap };
