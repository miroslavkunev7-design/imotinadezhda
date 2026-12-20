// Notion: search, read pages/databases. Create/update require Stage 06 approval.
"use strict";

const RT = require("./runtime.js");

const NOTION_VERSION = "2022-06-28";

async function notion(ctx, path, init) {
  return RT.authed(ctx, "notion", "https://api.notion.com/v1" + path, Object.assign({}, init || {}, {
    headers: Object.assign({
      "Notion-Version": NOTION_VERSION,
      "Content-Type": "application/json"
    }, (init && init.headers) || {})
  }));
}

async function search(ctx, args) {
  const got = await notion(ctx, "/search", {
    method: "POST",
    body: JSON.stringify({ query: String((args && (args.q || args.query)) || ""), page_size: 20 })
  });
  if (!got.ok) return got;
  const results = ((got.json && got.json.results) || []).map((r) => ({
    id: r.id,
    object: r.object,
    title: titleOf(r)
  }));
  return { ok: true, results, fenced: RT.SAFETY.fence("notion:search", JSON.stringify(results)) };
}

function titleOf(row) {
  if (!row) return "";
  const props = row.properties || {};
  const keys = Object.keys(props);
  for (const k of keys) {
    const p = props[k];
    if (p && p.type === "title" && Array.isArray(p.title)) return p.title.map((t) => t.plain_text || "").join("");
  }
  if (row.title && Array.isArray(row.title)) return row.title.map((t) => t.plain_text || "").join("");
  return row.id || "";
}

async function read(ctx, args) {
  const id = String((args && (args.id || args.page_id || args.database_id)) || "");
  if (!id) return { ok: false, error: "id_required" };
  if (args.database || args.database_id) {
    const q = await notion(ctx, "/databases/" + encodeURIComponent(id) + "/query", { method: "POST", body: JSON.stringify({ page_size: 20 }) });
    if (!q.ok) return q;
    return { ok: true, database: q.json, fenced: RT.SAFETY.fence("notion:database", JSON.stringify(q.json || {})) };
  }
  const page = await notion(ctx, "/pages/" + encodeURIComponent(id));
  if (!page.ok) {
    const db = await notion(ctx, "/databases/" + encodeURIComponent(id));
    if (!db.ok) return page;
    return { ok: true, database: db.json, fenced: RT.SAFETY.fence("notion:database", JSON.stringify(db.json || {})) };
  }
  if (args.content === true) {
    const blocks=await notion(ctx,"/blocks/"+encodeURIComponent(id)+"/children?page_size=100");
    if(!blocks.ok || !Array.isArray(blocks.json?.results))return {ok:false,error:"notion_content_unavailable"};
    const parts=blocks.json.results.map(b=>{
      const v=b[b.type]||{};
      const text=(v.rich_text||[]).map(t=>t.plain_text||"").join("") || v.title || "";
      return (b.type==="to_do" ? (v.checked?"✓ ":"□ ") : "") + text;
    });
    if(blocks.json.has_more || blocks.json.results.some(b=>b.has_children))parts.push("За още съдържание отвори страницата в Notion.");
    const content=parts.filter(Boolean).join("\n");
    return {ok:true,page:{id},title:titleOf(page.json),content:RT.SAFETY.fence("notion:page",content.slice(0,20000)+(content.length>20000?"…":""))};
  }
  return { ok: true, page: page.json, fenced: RT.SAFETY.fence("notion:page", JSON.stringify(page.json || {})) };
}

async function create(ctx, args) {
  const payload = {
    parent: args.parent || (args.database_id ? { database_id: args.database_id } : { page_id: args.page_id }),
    properties: args.properties || { title: { title: [{ text: { content: args.title || "Untitled" } }] } },
    children: args.children
  };
  const gate = await RT.requireWrite(ctx, "notion", "create", { parent: payload.parent, title: args.title || "", properties: payload.properties, children: payload.children || null }, args.approvalId || args.approval_id);
  if (!gate.ok) {
    gate.card = RT.draftCard("notion", gate.approval || {}, { title: args.title || "", parent: payload.parent, children: payload.children || null });
    return gate;
  }
  const got = await notion(ctx, "/pages", { method: "POST", body: JSON.stringify(payload) });
  if (!got.ok) return got;
  return { ok: true, page: { id: got.json && got.json.id } };
}

async function update(ctx, args) {
  const id = String(args.id || args.page_id || "");
  if (!id) return { ok: false, error: "id_required" };
  const payload = { id, properties: args.properties || {} };
  const gate = await RT.requireWrite(ctx, "notion", "update", payload, args.approvalId || args.approval_id);
  if (!gate.ok) {
    gate.card = RT.draftCard("notion", gate.approval || {}, payload);
    return gate;
  }
  const got = await notion(ctx, "/pages/" + encodeURIComponent(id), {
    method: "PATCH",
    body: JSON.stringify({ properties: payload.properties })
  });
  if (!got.ok) return got;
  return { ok: true, page: { id } };
}

async function exec(ctx, op, args) {
  if (op === "search") return search(ctx, args || {});
  if (op === "read" || op === "page" || op === "database") return read(ctx, args || {});
  if (op === "create") return create(ctx, args || {});
  if (op === "update") return update(ctx, args || {});
  return { ok: false, error: "unknown_op" };
}

module.exports = { NOTION_VERSION, exec, search, read, create, update };
