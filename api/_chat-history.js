// Shared Ted chat history in conversations/messages. Missing tables (migration not applied yet)
// are treated as unavailable so live CRM keeps using the browser cache.
"use strict";

const SB = require("./_supabase-env.js");

const missing = (status, body) => status === 404 || status === 406 || /does not exist|Could not find the table|schema cache/i.test(JSON.stringify(body || {}));

async function q(token, path, init) {
  const headers = Object.assign({
    apikey: SB.anon(),
    Authorization: "Bearer " + token,
    "Content-Type": "application/json"
  }, (init && init.headers) || {});
  const r = await fetch(SB.url() + "/rest/v1/" + path, Object.assign({}, init || {}, { headers }));
  if (r.status === 204) return { ok: true, json: null, status: 204 };
  const json = await r.json().catch(() => null);
  return { ok: r.ok, json, status: r.status };
}

function textOf(content) {
  if (content == null) return "";
  if (typeof content === "string") return content;
  if (typeof content === "object") return String(content.text || content.content || "");
  return String(content);
}

function chrono(msgs) {
  return (Array.isArray(msgs) ? msgs : []).map((m, i) => ({ m, i })).sort((a, b) => {
    const ta = Date.parse(a.m && (a.m.created_at || a.m.at) || "") || 0;
    const tb = Date.parse(b.m && (b.m.created_at || b.m.at) || "") || 0;
    if (ta && tb && ta !== tb) return ta - tb;
    const ia = a.m && a.m.id, ib = b.m && b.m.id;
    if (ta && tb && ta === tb && ia != null && ib != null && String(ia) !== String(ib)) {
      const na = Number(ia), nb = Number(ib);
      if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
      return String(ia).localeCompare(String(ib));
    }
    return a.i - b.i;
  }).map((x) => x.m);
}

async function findConversation(token, tenantId, userId) {
  const r = await q(token, "conversations?select=id,title,channel,created_at&tenant_id=eq." + encodeURIComponent(tenantId) + "&user_id=eq." + encodeURIComponent(userId) + "&order=created_at.desc&limit=1");
  if (!r.ok) return { unavailable: missing(r.status, r.json), id: null };
  return { unavailable: false, id: r.json && r.json[0] ? r.json[0].id : null };
}

async function ensureConversation(token, tenantId, userId, channel) {
  const found = await findConversation(token, tenantId, userId);
  if (found.unavailable) return found;
  if (found.id) return found;
  const ins = await q(token, "conversations", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ tenant_id: tenantId, user_id: userId, title: "Тед", channel: channel || "ted" })
  });
  if (!ins.ok) return { unavailable: missing(ins.status, ins.json), id: null };
  const row = Array.isArray(ins.json) ? ins.json[0] : ins.json;
  return { unavailable: false, id: row && row.id ? row.id : null };
}

async function load(token, tenantId, userId) {
  try {
    const conv = await findConversation(token, tenantId, userId);
    if (conv.unavailable) return { ok: true, unavailable: true, messages: [] };
    if (!conv.id) return { ok: true, unavailable: false, conversationId: null, messages: [] };
    const r = await q(token, "messages?select=id,role,content,created_at&conversation_id=eq." + encodeURIComponent(conv.id) + "&order=created_at.desc,id.desc&limit=60");
    if (!r.ok) return { ok: true, unavailable: missing(r.status, r.json), messages: [] };
    const messages = chrono((Array.isArray(r.json) ? r.json : []).map((m) => ({
      id: m.id,
      role: m.role === "assistant" ? "assistant" : "user",
      text: textOf(m.content),
      ui_blocks: m.content && typeof m.content === "object" && Array.isArray(m.content.ui_blocks) ? m.content.ui_blocks : undefined,
      created_at: m.created_at
    })).filter((m) => m.text || (m.ui_blocks && m.ui_blocks.length)));
    return { ok: true, unavailable: false, conversationId: conv.id, messages };
  } catch (e) {
    return { ok: true, unavailable: true, messages: [] };
  }
}

async function append(token, tenantId, userId, turns, channel) {
  try {
    const conv = await ensureConversation(token, tenantId, userId, channel);
    if (conv.unavailable || !conv.id) return { ok: true, unavailable: true };
    const rows = (turns || []).filter((t) => t && (t.text || (t.ui_blocks && t.ui_blocks.length))).map((t) => ({
      tenant_id: tenantId,
      conversation_id: conv.id,
      role: t.role === "assistant" ? "assistant" : "user",
      content: Object.assign({ text: String(t.text || "").slice(0, 12000) }, t.ui_blocks && t.ui_blocks.length ? { ui_blocks: t.ui_blocks } : {})
    }));
    if (!rows.length) return { ok: true, conversationId: conv.id };
    const r = await q(token, "messages", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(rows) });
    if (!r.ok) return { ok: true, unavailable: missing(r.status, r.json) };
    return { ok: true, conversationId: conv.id };
  } catch (e) {
    return { ok: true, unavailable: true };
  }
}

module.exports = { load, append, textOf, chrono };
