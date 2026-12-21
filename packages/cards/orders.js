// Purchases, bookings, and payments require a DB-backed, argument-bound, single-use approval.
"use strict";

const crypto = require("crypto");
const SAFETY = require("../safety/index.js");
const STORE = require("./store.js");

function finiteAmount(value) {
  if (value == null || value === "") return { ok: true, amount: null };
  const n = Number(value);
  if (!Number.isFinite(n)) return { ok: false, error: "invalid_amount", status: 400 };
  return { ok: true, amount: n };
}

function argsOf(input) {
  const src = input && typeof input === "object" ? input : {};
  const amount = finiteAmount(src.amount);
  return {
    card_id: src.card_id || src.cardId || src.id || "",
    offer_id: src.offer_id || src.offerId || src.selected_id || "",
    amount: amount.ok ? amount.amount : null,
    currency: src.currency || "EUR",
    kind: src.kind || src.type || "order",
    _amount: amount
  };
}

function hashArgs(args) {
  return crypto.createHash("sha256").update(JSON.stringify(args)).digest("hex");
}

async function purchase(ctx, input) {
  const src = input && typeof input === "object" ? input : {};
  if (src.approved === true && !src.approvalId && !src.approval_id) {
    await SAFETY.audit(ctx, { action: "card_purchase", decision: "block", payload: { spoof: true } });
    return { ok: false, error: "approval_required", spoof_rejected: true };
  }
  const parsed = argsOf(src);
  if (!parsed._amount.ok) {
    return { ok: false, error: "invalid_amount", status: 400 };
  }
  const args = {
    card_id: parsed.card_id,
    offer_id: parsed.offer_id,
    amount: parsed.amount,
    currency: parsed.currency,
    kind: parsed.kind
  };
  const tool = /book/i.test(String(args.kind || "")) ? "card.book" : "card.purchase";
  const gate = await SAFETY.guard(ctx, {
    tool,
    args,
    approvalId: src.approvalId || src.approval_id,
    approved: src.approved
  });
  if (!gate.ok || !gate.approval || !gate.approval.id) {
    return {
      ok: false,
      error: (gate && gate.error) || "approval_required",
      needs_approval: true,
      approval: (gate && gate.approval) || null,
      card: (gate && gate.card) || { type: "approval", approvalId: gate && gate.approval && gate.approval.id, tool, args }
    };
  }
  const now = new Date().toISOString();
  const row = {
    id: STORE.rid(),
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    card_id: args.card_id || null,
    kind: args.kind,
    offer_id: args.offer_id,
    amount: args.amount,
    currency: args.currency,
    status: "approved",
    approval_id: gate.approval.id,
    args_hash: hashArgs(args),
    created_at: now,
    updated_at: now
  };
  STORE.cache(STORE.orders, ctx, row);
  await STORE.persistOrder(row);
  return { ok: true, order: STORE.publicOrder(row), approval: gate.approval };
}

module.exports = { purchase, argsOf, hashArgs, finiteAmount };
