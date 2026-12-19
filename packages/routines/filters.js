// Stage 10: deterministic pre-LLM event filters. Noise never wakes the model.
"use strict";

function asList(v) {
  if (v == null || v === "") return [];
  return Array.isArray(v) ? v.map(String) : [String(v)];
}

function fieldOf(event, path) {
  const parts = String(path || "").split(".").filter(Boolean);
  let cur = event;
  for (const p of parts) {
    if (cur == null || typeof cur !== "object") return undefined;
    cur = cur[p];
  }
  return cur;
}

function textOf(event) {
  if (event == null) return "";
  if (typeof event === "string") return event;
  try { return JSON.stringify(event); } catch (e) { return String(event); }
}

function matchKeyword(hay, keys) {
  if (!keys.length) return true;
  const t = String(hay || "").toLowerCase();
  return keys.some((k) => t.includes(String(k).toLowerCase()));
}

function matchRegex(hay, pattern) {
  if (!pattern) return true;
  try {
    return new RegExp(String(pattern), "i").test(String(hay || ""));
  } catch (e) {
    return false;
  }
}

function applyFilter(filter, event) {
  const f = filter && typeof filter === "object" ? filter : {};
  const ev = event && typeof event === "object" ? event : { text: event };
  const source = String(ev.source || ev.provider || "");
  const type = String(ev.type || ev.event_type || ev.kind || "");
  const hay = [ev.title, ev.text, ev.body, ev.subject, textOf(ev.payload || ev)].filter(Boolean).join(" ");

  if (asList(f.sources || f.source).length && !asList(f.sources || f.source).includes(source)) {
    return { decision: "drop", reason: "source" };
  }
  if (asList(f.types || f.event_types || f.type).length && !asList(f.types || f.event_types || f.type).includes(type)) {
    return { decision: "drop", reason: "event_type" };
  }
  if (f.keyword || f.keywords) {
    if (!matchKeyword(hay, asList(f.keywords || f.keyword))) return { decision: "drop", reason: "keyword" };
  }
  if (f.regex || f.pattern) {
    if (!matchRegex(hay, f.regex || f.pattern)) return { decision: "drop", reason: "regex" };
  }
  if (f.field && typeof f.field === "object") {
    const name = f.field.name || f.field.path;
    const want = f.field.equals != null ? f.field.equals : f.field.value;
    const got = fieldOf(ev, name);
    if (want != null && String(got) !== String(want)) return { decision: "drop", reason: "field" };
    if (f.field.regex && !matchRegex(got, f.field.regex)) return { decision: "drop", reason: "field" };
  }
  if (Array.isArray(f.fields)) {
    for (const rule of f.fields) {
      const got = fieldOf(ev, rule && (rule.name || rule.path));
      if (rule && rule.equals != null && String(got) !== String(rule.equals)) {
        return { decision: "drop", reason: "field" };
      }
    }
  }
  if (f.drop === true) return { decision: "drop", reason: "explicit" };
  return { decision: "allow", reason: "matched" };
}

module.exports = { applyFilter, fieldOf, matchKeyword, matchRegex };
