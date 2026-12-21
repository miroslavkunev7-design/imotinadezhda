// Formal Approval State Machine for Ted Dot Stage 02.
// States: pending → approved | rejected | expired → resumed | aborted
// Default timeout is 20 minutes. Transitions are strict and idempotent.
"use strict";

const STATES = Object.freeze(["pending", "approved", "rejected", "expired", "resumed", "aborted"]);
const TERMINAL = Object.freeze(["resumed", "aborted"]);
const DEFAULT_TIMEOUT_MS = 20 * 60 * 1000;

const TRANSITIONS = Object.freeze({
  pending: Object.freeze(["approved", "rejected", "expired"]),
  approved: Object.freeze(["resumed"]),
  rejected: Object.freeze(["aborted"]),
  expired: Object.freeze(["resumed", "aborted"]),
  resumed: Object.freeze([]),
  aborted: Object.freeze([])
});

function isState(value) {
  return STATES.indexOf(value) !== -1;
}

function timeoutMs(value) {
  const n = Number(value);
  if (Number.isFinite(n) && n > 0) return Math.floor(n);
  return DEFAULT_TIMEOUT_MS;
}

function expiresAt(fromMs, ms) {
  const start = Number.isFinite(fromMs) ? fromMs : Date.now();
  return new Date(start + timeoutMs(ms)).toISOString();
}

function canTransition(from, to) {
  if (!isState(from) || !isState(to)) return false;
  return TRANSITIONS[from].indexOf(to) !== -1;
}

function transition(current, next, opts) {
  const state = current && typeof current === "object" ? current.state : current;
  const options = opts && typeof opts === "object" ? opts : {};
  if (!isState(state)) {
    return { ok: false, error: "invalid_state", state: state || null };
  }
  if (!isState(next)) {
    return { ok: false, error: "invalid_target", state };
  }
  if (state === next) {
    return { ok: true, state, idempotent: true, from: state, to: next };
  }
  if (TERMINAL.indexOf(state) !== -1) {
    return { ok: false, error: "terminal_state", state, from: state, to: next };
  }
  if (!canTransition(state, next)) {
    return { ok: false, error: "invalid_transition", state, from: state, to: next };
  }
  const now = options.now != null ? Number(options.now) : Date.now();
  const record = current && typeof current === "object" ? current : { state };
  if (next === "expired") {
    const exp = record.expires_at || record.expiresAt;
    if (exp && Date.parse(exp) > now && !options.force) {
      return { ok: false, error: "not_expired", state, expires_at: exp };
    }
  }
  return {
    ok: true,
    state: next,
    idempotent: false,
    from: state,
    to: next,
    decided_by: options.decidedBy || record.decided_by || null,
    at: new Date(now).toISOString()
  };
}

function shouldExpire(record, now) {
  if (!record || record.state !== "pending") return false;
  const exp = record.expires_at || record.expiresAt;
  if (!exp) return false;
  const t = now != null ? Number(now) : Date.now();
  return Date.parse(exp) <= t;
}

function expireIfNeeded(record, now) {
  if (!shouldExpire(record, now)) {
    return { ok: true, changed: false, state: record && record.state, record };
  }
  const moved = transition(record, "expired", { now, force: true });
  if (!moved.ok) return moved;
  return { ok: true, changed: true, state: "expired", record: Object.assign({}, record, { state: "expired" }) };
}

function decide(record, decision, opts) {
  const options = opts && typeof opts === "object" ? opts : {};
  const expired = expireIfNeeded(record, options.now);
  if (!expired.ok) return expired;
  const current = expired.record || record;
  if (current.state === "resumed" && (decision === "allow" || decision === "approve" || decision === "approved" || decision === "resume")) {
    return { ok: true, state: "resumed", idempotent: true };
  }
  if (current.state === "aborted" && (decision === "deny" || decision === "reject" || decision === "rejected")) {
    return { ok: true, state: "aborted", idempotent: true };
  }
  if (current.state === "expired") {
    if (decision === "resume" || decision === "allow" || decision === "approved") {
      return transition(current, "resumed", options);
    }
    return transition(current, "aborted", options);
  }
  if (decision === "allow" || decision === "approve" || decision === "approved" || decision === "allow_all" || decision === "allow_host") {
    const approved = transition(current, "approved", options);
    if (!approved.ok) return approved;
    if (options.resume === false) return approved;
    return transition({ state: "approved" }, "resumed", options);
  }
  if (decision === "deny" || decision === "reject" || decision === "rejected") {
    const rejected = transition(current, "rejected", options);
    if (!rejected.ok) return rejected;
    if (options.abort === false) return rejected;
    return transition({ state: "rejected" }, "aborted", options);
  }
  return { ok: false, error: "invalid_decision", state: current.state };
}

function createPending(input) {
  const src = input && typeof input === "object" ? input : {};
  const now = src.now != null ? Number(src.now) : Date.now();
  const ms = timeoutMs(src.timeoutMs);
  return {
    id: src.id || null,
    tenant_id: src.tenantId || src.tenant_id || null,
    task_id: src.taskId || src.task_id || null,
    action: src.action || {},
    state: "pending",
    expires_at: src.expires_at || expiresAt(now, ms),
    decided_by: null,
    idempotency_key: src.idempotencyKey || src.idempotency_key || null,
    timeoutMs: ms
  };
}

module.exports = {
  STATES,
  TERMINAL,
  TRANSITIONS,
  DEFAULT_TIMEOUT_MS,
  isState,
  timeoutMs,
  expiresAt,
  canTransition,
  transition,
  shouldExpire,
  expireIfNeeded,
  decide,
  createPending
};
