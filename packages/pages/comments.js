// Inline comments and @ted mentions. Mentions edit only the selected block.
"use strict";

const FENCE = require("../safety/fence.js");
const STORE = require("./store.js");

function mentionList(body) {
  const text = String(body || "");
  const hits = [];
  const re = /@([a-zA-Z0-9_.-]+)/g;
  let m;
  while ((m = re.exec(text))) hits.push(m[1].toLowerCase());
  return hits;
}

function hasTed(body) {
  return mentionList(body).includes("ted");
}

async function addComment(ctx, page, input) {
  const src = input && typeof input === "object" ? input : {};
  const body = String(src.body || src.text || "").slice(0, 4000);
  if (!body.trim()) return { ok: false, error: "empty_comment" };
  const row = {
    id: STORE.rid(),
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    page_id: page.id,
    block_id: src.block_id || src.blockId || null,
    body,
    mentions: mentionList(body),
    created_at: new Date().toISOString()
  };
  STORE.cache(STORE.comments, ctx, row);
  await STORE.persistComment(row);
  return {
    ok: true,
    comment: row,
    ted: hasTed(body),
    fenced: FENCE.fence("page_comment", body)
  };
}

function listComments(ctx, pageId) {
  return STORE.listTenant(STORE.comments, ctx)
    .filter((row) => row.page_id === pageId)
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
}

module.exports = { mentionList, hasTed, addComment, listComments };
