// Notion: search, read pages/databases. Create/update require Stage 06 approval.
"use strict";

const RT = require("./runtime.js");

const NOTION_VERSION = "2022-06-28"; // Legacy write payloads and connection probe.
const READ_VERSION = "2025-09-03"; // Databases and data sources are distinct.
const validId = id => typeof id === "string" && /^[a-z0-9_-]{1,128}$/i.test(id);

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
    method: "POST", redirect: "error", headers: { "Notion-Version": READ_VERSION },
    body: JSON.stringify({ query: String((args && (args.q || args.query)) || ""), page_size: 20 })
  });
  if (!got.ok) return got;
  const results = ((got.json && got.json.results) || []).map((r) => ({
    id: r.id,
    object: r.object,
    ...(r.object === "data_source" && validId(r.parent?.database_id) ? { database_id: r.parent.database_id } : {}),
    title: titleOf(r)
  }));
  return { ok: true, results, fenced: RT.SAFETY.fence("notion:search", JSON.stringify(results)) };
}

function titleOf(row) {
  const prop = Object.values(row?.properties || {}).find(p => p?.type === "title" && Array.isArray(p.title));
  const title = rich(prop?.title) || rich(row?.title) || row?.id || "";
  return plainText(title).replace(/\s+/g," ").trim().slice(0,240);
}

function plainText(value) {
  return String(value).replace(/[\u0000-\u0008\u000b-\u001f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/\]\s*\(/g, "］(");
}

function rich(items) {
  return Array.isArray(items) ? items.map(t => t?.plain_text || "").join("") : "";
}

function cell(p) {
  switch (p?.type) {
    case "title": case "rich_text": return rich(p[p.type]);
    case "number": case "checkbox": return scalar(p[p.type]);
    case "select": case "status": return p[p.type]?.name || "";
    case "multi_select": return (p.multi_select || []).map(x => x.name).join(", ");
    case "date": return [p.date?.start, p.date?.end].filter(Boolean).join(" – ");
    default: return null; // No file URLs, account metadata, relations or raw JSON.
  }
}

function scalar(value) {
  if (typeof value === "boolean") return value ? "Да" : "Не";
  return Number.isFinite(value) ? String(value) : "";
}

function table(rows, out) {
  if (!rows.length) return out.add("Няма редове за преглед.");
  const columns = new Map();
  for (const row of rows) {
    for (const [name, prop] of Object.entries(row.properties || {})) {
      if (cell(prop) === null) out.partial = true;
      else columns.set(name, prop.type);
    }
  }
  const names = [...columns.keys()].sort((a,b) => Number(columns.get(b)==="title") - Number(columns.get(a)==="title"));
  if (!names.length) return out.add("Няма текстови данни за преглед.");
  if (names.length > 8) out.partial = true;
  const keys = names.slice(0,8);
  function clean(value) {
    const text = String(value || "").replace(/\s+/g," ").replace(/\|/g,"¦").trim();
    if (text.length > 160) out.partial = true;
    return text.length > 160 ? text.slice(0,159) + "…" : text || "—";
  }
  out.add(keys.map(clean).join(" | "));
  for (const row of rows) {
    if (out.full) break;
    out.add(keys.map(name => clean(cell(row.properties?.[name]))).join(" | "));
  }
}

function preview(ctx) {
  const signal = AbortSignal.timeout(12000);
  let remaining = 14;
  return {
    text: "", full: false, partial: false,
    add(line) {
      if (!line || this.full) return;
      const text = (this.text ? "\n" : "") + plainText(line);
      if (this.text.length + text.length > 5400) this.partial = this.full = true;
      this.text += text.slice(0, 5400 - this.text.length);
    },
    async get(path, body, version = READ_VERSION) {
      if (remaining-- <= 0 || signal.aborted) return { ok:false, error:"notion_content_unavailable" };
      try {
        const result = await notion(ctx, path, {
          signal, redirect:"error", headers:{ "Notion-Version":version },
          ...(body ? { method:"POST", body:JSON.stringify(body) } : {})
        });
        if (result.status === 429 || result.status === 401) remaining = 0;
        return result;
      } catch {
        return { ok:false, error:"notion_content_unavailable" };
      }
    },
    result(kind, id, metadata) {
      const note = this.partial ? "Частичен преглед. Отвори оригинала в Notion за останалото.\n" : "";
      const parent = metadata?.parent?.database_id;
      return {
        ok:true, [kind]:{ id:validId(parent) && kind === "database" ? parent : id },
        title:titleOf(metadata), partial:this.partial,
        content:RT.SAFETY.fence("notion:" + kind, note + this.text)
      };
    }
  };
}

async function blocks(out, id, depth = 0, visited = new Set()) {
  if (!validId(id) || visited.has(id) || depth > 5) { out.partial = true; return false; }
  visited.add(id);
  const cursors = new Set();
  let cursor = "";
  do {
    const path = "/blocks/" + id + "/children?page_size=100" + (cursor ? "&start_cursor=" + encodeURIComponent(cursor) : "");
    const res = await out.get(path);
    if (!res.ok || !Array.isArray(res.json?.results)) {
      out.partial = true;
      return !!cursor;
    }
    for (const b of res.json.results) {
      const v = b[b.type] || {};
      const label = b.type === "to_do" ? (v.checked ? "✓ " : "□ ") : "";
      const value = b.type === "table_row" ? (v.cells || []).map(rich).join(" | ")
        : rich(v.rich_text) || v.title || rich(v.caption) || v.expression || "";
      if (value || label) out.add("  ".repeat(depth) + label + value);
      if (out.full) return true;
      // Linked pages and databases are separate resources, never follow them.
      if (["child_page","child_database","link_to_page","unsupported","file","image","pdf","video","audio","embed","bookmark"].includes(b.type)) {
        out.partial = true;
      } else if (b.has_children) {
        await blocks(out, b.id, depth + 1, visited);
        if (out.full) return true;
      }
    }
    if (!res.json.has_more) break;
    cursor = res.json.next_cursor;
    if (!cursor || typeof cursor !== "string" || cursors.has(cursor)) { out.partial = true; break; }
    cursors.add(cursor);
  } while (cursor);
  return true;
}

function mismatchedType(res) {
  return res.status === 404 || res.status === 400 || /^upstream_(400|404)$/.test(res.error);
}

async function readContent(ctx, id, database) {
  const out = preview(ctx);
  if (!database) {
    const page = await out.get("/pages/" + id);
    if (page.ok) {
      if (!await blocks(out, id)) return { ok:false, error:"notion_content_unavailable" };
      return out.result("page", id, page.json);
    }
    if (!mismatchedType(page)) return page;
  }
  let db = await out.get("/databases/" + id);
  const direct = !db.ok && mismatchedType(db);
  if (direct) db = await out.get("/data_sources/" + id);
  if (!db.ok) return db;
  const legacy = !direct && !Array.isArray(db.json?.data_sources);
  const sources = direct || legacy ? [{id}] : db.json.data_sources;
  if (sources.length > 3) out.partial = true;
  let loaded = 0;
  for (const source of sources.slice(0,3)) {
    if (!validId(source.id)) { out.partial = true; continue; }
    const query = await out.get((legacy ? "/databases/" : "/data_sources/") + source.id + "/query",
      {page_size:20}, legacy ? NOTION_VERSION : READ_VERSION);
    if (!query.ok || !Array.isArray(query.json?.results)) { out.partial = true; continue; }
    if (sources.length > 1) out.add(source.name || source.id);
    if (query.json.has_more || query.json.results.length > 20) out.partial = true;
    table(query.json.results.slice(0,20), out);
    loaded++;
    if (out.full) break;
  }
  if (!loaded) return { ok:false, error:"notion_content_unavailable" };
  return out.result("database", id, db.json);
}

async function read(ctx, args) {
  const id = String((args && (args.id || args.page_id || args.database_id)) || "");
  if (!id) return { ok: false, error: "id_required" };
  if (!validId(id)) return { ok:false, error:"invalid_id" };
  if (args.content === true) return readContent(ctx, id, args.database || args.database_id);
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
