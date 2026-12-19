// Strict validators for Stage 09 ids, repo slugs, branches, and workspace paths.
"use strict";

const P = require("../runtime/persist.js");

const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const BRANCH_RE = /^(?!-)(?!.*\.\.)(?!.*\/\/)[A-Za-z0-9._\/-]{1,80}$/;
const NAME_RE = /^[\p{L}\p{N}._ -]{1,80}$/u;
const KINDS = ["executor", "computerUse", "knowledgeWork", "watchVideo", "videoReview", "coding"];
const STATUSES = ["queued", "running", "completed", "failed", "canceled"];
const WAKE = ["priority", "non_priority", "manual"];

function parseRepo(repo) {
  const s = String(repo || "");
  if (!REPO_RE.test(s)) return "";
  const parts = s.split("/");
  if (parts[0] === "." || parts[0] === ".." || parts[1] === "." || parts[1] === "..") return "";
  if (s.indexOf("--") !== -1) return "";
  return s;
}

function parseBranch(branch) {
  const s = String(branch || "");
  if (!BRANCH_RE.test(s) || s.indexOf("--") !== -1 || s.startsWith("/") || s.endsWith("/") || s.endsWith(".lock")) return "";
  return s;
}

function parsePath(rel) {
  const raw = String(rel == null ? "" : rel).replace(/\\/g, "/");
  if (!raw || raw.indexOf("\0") !== -1 || raw.startsWith("/") || raw.split("/").some((p) => p === ".." || p === ".")) return "";
  if (raw.indexOf("--") !== -1) return "";
  return raw;
}

function parseKind(kind) {
  const k = String(kind || "");
  return KINDS.indexOf(k) !== -1 ? k : "";
}

function parseStatus(status) {
  const s = String(status || "");
  return STATUSES.indexOf(s) !== -1 ? s : "";
}

function parseWake(policy) {
  const p = String(policy || "priority");
  return WAKE.indexOf(p) !== -1 ? p : "";
}

function parseName(name) {
  const s = String(name || "").trim();
  return NAME_RE.test(s) ? s : "";
}

function parseUuid(id) {
  return P.isUuid(id) ? String(id).toLowerCase() : "";
}

function ctxOk(ctx) {
  return !!(ctx && P.isUuid(ctx.tenantId) && P.isUuid(ctx.userId));
}

module.exports = {
  REPO_RE,
  BRANCH_RE,
  KINDS,
  STATUSES,
  WAKE,
  parseRepo,
  parseBranch,
  parsePath,
  parseKind,
  parseStatus,
  parseWake,
  parseName,
  parseUuid,
  ctxOk
};
