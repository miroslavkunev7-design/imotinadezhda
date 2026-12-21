// GET/DELETE memories for /api/assistant?action=memories and worker /api/memories.
"use strict";

const TENANT = require("./_tenant-auth.js");
const MEMENG = require("../packages/memory/index.js");

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

function queryOf(req) {
  try { return new URL(req.url, "https://imotinadezhda.bg").searchParams; }
  catch (e) { return new URLSearchParams(); }
}

async function handle(req, res, tenantHint) {
  const token = TENANT.bearer(req);
  const tenant = tenantHint || await TENANT.resolve(token).catch(() => null);
  if (!tenant || !tenant.user) return send(res, 401, { ok: false, error: "Няма достъп." });
  const q = queryOf(req);
  const ctx = {
    token,
    tenantId: tenant.tenantId,
    userId: tenant.user.id,
    forceLocalEmbed: !process.env.OPENAI_API_KEY
  };
  if (req.method === "GET") {
    const query = String(q.get("q") || q.get("query") || "").slice(0, 200);
    const limit = Math.max(1, Math.min(80, Number(q.get("limit") || 40) || 40));
    const rows = query
      ? await MEMENG.searchMemories(ctx, query, { limit })
      : await MEMENG.listMemories(ctx, { limit });
    return send(res, 200, {
      ok: true,
      tenantId: tenant.tenantId,
      memories: rows.map(MEMENG.publicRow)
    });
  }
  if (req.method === "DELETE") {
    const id = String(q.get("id") || "").trim();
    const out = await MEMENG.deleteMemory(ctx, id);
    return send(res, out.ok ? 200 : 404, Object.assign({ ok: !!out.ok }, out));
  }
  return send(res, 405, { ok: false, error: "GET or DELETE only" });
}

module.exports = { handle, send };
