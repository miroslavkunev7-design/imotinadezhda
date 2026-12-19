// Newer fact/preference on the same topic key wins; the old row is superseded.
"use strict";

const CONFLICT_KINDS = new Set(["fact", "preference", "profile"]);

function topicKey(row) {
  return String((row && (row.mem_key || row.key)) || "").trim().toLowerCase();
}

function sameTopic(a, b) {
  if (!a || !b) return false;
  if (String(a.tenant_id || "") !== String(b.tenant_id || "")) return false;
  if (a.user_id && b.user_id && String(a.user_id) !== String(b.user_id)) return false;
  if (!CONFLICT_KINDS.has(a.kind) || a.kind !== b.kind) return false;
  const ka = topicKey(a);
  const kb = topicKey(b);
  return !!ka && ka === kb;
}

function findConflicts(existing, incoming) {
  return (existing || []).filter((row) => !row.superseded_by && sameTopic(row, incoming) && String(row.content || "") !== String(incoming.content || ""));
}

function resolveConflicts(existing, incoming) {
  const conflicts = findConflicts(existing, incoming);
  const winner = incoming;
  const superseded = conflicts.map((old) => ({
    old,
    winner,
    link: {
      tenant_id: incoming.tenant_id,
      from_id: incoming.id,
      to_id: old.id,
      relation: "supersedes"
    }
  }));
  return { winner, superseded, conflicts };
}

module.exports = { CONFLICT_KINDS, topicKey, sameTopic, findConflicts, resolveConflicts };
