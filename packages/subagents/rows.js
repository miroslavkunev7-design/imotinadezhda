// JSON-row persistence helpers. Never parse psql tuples on a guessed separator.
"use strict";

const P = require("../runtime/persist.js");

function parseJson(text, fallback) {
  try { return JSON.parse(String(text || "")); }
  catch (e) { return fallback; }
}

function psqlJson(sql) {
  const wrapped = "select coalesce(json_agg(row_to_json(q)), '[]'::json) from (" + sql + ") q";
  const pg = P.psql(wrapped);
  if (!pg.ok) return { ok: false, missing: pg.missing, error: pg.error, rows: [] };
  const rows = parseJson(String(pg.stdout || "").trim() || "[]", []);
  return { ok: true, rows: Array.isArray(rows) ? rows : [] };
}

module.exports = { parseJson, psqlJson };
