// Stage 13 collaborative pages + live canvases.
"use strict";

const P = require("../runtime/persist.js");
const FENCE = require("../safety/fence.js");
const CRDT = require("./crdt.js");
const STORE = require("./store.js");
const COMMENTS = require("./comments.js");
const SLOTS = require("./slots.js");
const SANDBOX = require("./sandbox.js");
const REALTIME = require("./realtime.js");

function ctxOk(ctx) { return P.ctxOk(ctx); }

function resetPages() {
  STORE.resetStore();
  REALTIME.resetRealtime();
}

function shareRows(ctx, pageId) {
  return STORE.listTenant(STORE.shares, ctx).filter((row) => row.page_id === pageId);
}

function roleOf(ctx, page) {
  if (!page || page.tenant_id !== ctx.tenantId) return null;
  if (page.user_id === ctx.userId || page.owner_id === ctx.userId) return "owner";
  const hit = shareRows(ctx, page.id).find((row) => row.grantee_user_id === ctx.userId);
  return hit ? hit.role : null;
}

function canRead(ctx, page) {
  return !!roleOf(ctx, page);
}

function canEdit(ctx, page) {
  const role = roleOf(ctx, page);
  return role === "owner" || role === "edit";
}

function canComment(ctx, page) {
  const role = roleOf(ctx, page);
  return role === "owner" || role === "edit" || role === "comment";
}

async function hydrate(ctx) {
  await STORE.loadPages(ctx);
  await STORE.loadCanvases(ctx);
  await STORE.loadShares(ctx);
}

function docOf(page, clientId) {
  if (page._doc instanceof CRDT.Doc) return page._doc;
  const state = page.crdt || (page.blocks && page.blocks.blocks ? page.blocks : null);
  const doc = state ? CRDT.fromState(state, clientId) : new CRDT.Doc({ pageId: page.id, clientId });
  if ((!state || !state.blocks) && Array.isArray(page.blocks) && page.blocks.length) {
    page.blocks.forEach((b, i) => {
      const id = (b && b.id) || ("b" + (i + 1));
      const text = (b && (b.text || b.markdown)) || "";
      doc.setBlock(id, text, {
        clock: b && b.clock != null ? Number(b.clock) : undefined,
        clientId: (b && b.clientId) || clientId
      });
    });
  } else if ((!state || !state.blocks) && page.markdown) {
    String(page.markdown).split(/\n{2,}/).forEach((para, i) => {
      doc.setBlock("b" + (i + 1), para);
    });
  }
  page._doc = doc;
  return doc;
}

function syncPageFromDoc(page) {
  const doc = page._doc;
  if (!doc) return page;
  const blocks = doc.listBlocks();
  page.blocks = blocks;
  page.markdown = doc.markdown();
  page.crdt = doc.encodeState();
  page.yjs_b64 = CRDT.encodeStateAsUpdate(doc);
  return page;
}

async function snapshot(ctx, page, label) {
  const row = {
    id: STORE.rid(),
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    page_id: page.id,
    version: Number(page.version || 1),
    markdown: page.markdown,
    blocks: page.blocks,
    label: label || "snapshot",
    created_at: new Date().toISOString()
  };
  STORE.cache(STORE.versions, ctx, row);
  await STORE.persistVersion(row);
  return row;
}

async function createPage(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const src = input && typeof input === "object" ? input : {};
  const now = new Date().toISOString();
  const id = STORE.rid();
  const markdown = String(src.markdown || src.text || src.body || "");
  const doc = new CRDT.Doc({ pageId: id, clientId: ctx.userId });
  const incoming = Array.isArray(src.blocks) ? src.blocks : null;
  if (incoming && incoming.length) {
    incoming.forEach((b, i) => doc.setBlock((b && b.id) || ("b" + (i + 1)), (b && (b.text || b.markdown)) || ""));
  } else if (markdown) {
    markdown.split(/\n{2,}/).forEach((para, i) => doc.setBlock("b" + (i + 1), para));
  } else {
    doc.setBlock("b1", "");
  }
  const row = {
    id,
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    owner_id: ctx.userId,
    title: String(src.title || "Страница").slice(0, 160),
    kind: String(src.kind || "doc"),
    markdown: doc.markdown(),
    blocks: doc.listBlocks(),
    crdt: doc.encodeState(),
    yjs_b64: CRDT.encodeStateAsUpdate(doc),
    version: 1,
    share: {},
    created_at: now,
    updated_at: now,
    _doc: doc
  };
  STORE.cache(STORE.pages, ctx, row);
  await STORE.persistPage(row);
  await snapshot(ctx, row, "създадена");
  return { ok: true, page: STORE.publicPage(row) };
}

async function getPage(ctx, id) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  await hydrate(ctx);
  const page = STORE.pages.get(STORE.keyOf(ctx, id));
  if (!page || page.tenant_id !== ctx.tenantId) return { ok: false, error: "not_found" };
  if (!canRead(ctx, page)) return { ok: false, error: "forbidden" };
  await STORE.loadComments(ctx, page.id);
  await STORE.loadVersions(ctx, page.id);
  return {
    ok: true,
    page: STORE.publicPage(page),
    comments: COMMENTS.listComments(ctx, page.id),
    versions: listVersionsSync(ctx, page.id),
    shares: shareRows(ctx, page.id),
    fenced: FENCE.fence("page", page.markdown || "")
  };
}

async function listPages(ctx) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  await hydrate(ctx);
  const rows = STORE.listTenant(STORE.pages, ctx).filter((page) => canRead(ctx, page)).map(STORE.publicPage);
  return { ok: true, pages: rows };
}

function listVersionsSync(ctx, pageId) {
  return STORE.listTenant(STORE.versions, ctx)
    .filter((row) => row.page_id === pageId)
    .sort((a, b) => Number(a.version) - Number(b.version))
    .map((row) => ({
      id: row.id, page_id: row.page_id, version: row.version, markdown: row.markdown,
      blocks: row.blocks, label: row.label, created_at: row.created_at
    }));
}

async function listVersions(ctx, pageId) {
  const got = await getPage(ctx, pageId);
  if (!got.ok) return got;
  await STORE.loadVersions(ctx, pageId);
  return { ok: true, versions: listVersionsSync(ctx, pageId) };
}

async function applyUpdate(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const src = input && typeof input === "object" ? input : {};
  await hydrate(ctx);
  const page = STORE.pages.get(STORE.keyOf(ctx, src.page_id || src.pageId || src.id));
  if (!page || page.tenant_id !== ctx.tenantId) return { ok: false, error: "not_found" };
  if (!canEdit(ctx, page)) return { ok: false, error: "forbidden" };
  const doc = docOf(page, ctx.userId);
  const update = src.update || src.ops || src;
  if (src.block_id || src.blockId) {
    doc.setBlock(src.block_id || src.blockId, src.text != null ? src.text : src.markdown, { clientId: ctx.userId });
  } else {
    doc.applyUpdate(update);
  }
  syncPageFromDoc(page);
  page.version = Number(page.version || 1) + 1;
  page.updated_at = new Date().toISOString();
  STORE.cache(STORE.pages, ctx, page);
  await STORE.persistPage(page);
  const upd = {
    id: STORE.rid(),
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    page_id: page.id,
    clock: doc.clock,
    payload: { update, block_id: src.block_id || src.blockId || null, text: src.text },
    created_at: page.updated_at
  };
  STORE.cache(STORE.updates, ctx, upd);
  await STORE.persistUpdate(upd);
  REALTIME.publish(page.id, { page: STORE.publicPage(page), update: upd.payload });
  await snapshot(ctx, page, src.label || "редакция");
  return { ok: true, page: STORE.publicPage(page), crdt: page.crdt };
}

async function mergeRemote(ctx, pageId, remoteState) {
  await hydrate(ctx);
  const page = STORE.pages.get(STORE.keyOf(ctx, pageId));
  if (!page || page.tenant_id !== ctx.tenantId) return { ok: false, error: "not_found" };
  if (!canEdit(ctx, page)) return { ok: false, error: "forbidden" };
  const doc = docOf(page, ctx.userId);
  CRDT.mergeDocs(doc, remoteState);
  syncPageFromDoc(page);
  STORE.cache(STORE.pages, ctx, page);
  await STORE.persistPage(page);
  return { ok: true, page: STORE.publicPage(page) };
}

async function addComment(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const src = input && typeof input === "object" ? input : {};
  await hydrate(ctx);
  const page = STORE.pages.get(STORE.keyOf(ctx, src.page_id || src.pageId || src.id));
  if (!page || page.tenant_id !== ctx.tenantId) return { ok: false, error: "not_found" };
  if (!canComment(ctx, page) && !canRead(ctx, page)) return { ok: false, error: "forbidden" };
  if (!canComment(ctx, page) && roleOf(ctx, page) === "view") return { ok: false, error: "forbidden" };
  if (!canComment(ctx, page)) return { ok: false, error: "forbidden" };
  const added = await COMMENTS.addComment(ctx, page, src);
  if (!added.ok) return added;
  let ted = null;
  if (added.ted && canEdit(ctx, page)) {
    ted = await mentionTed(ctx, { page_id: page.id, block_id: added.comment.block_id, instruction: added.comment.body, comment_id: added.comment.id });
  }
  return Object.assign(added, { ted });
}

async function mentionTed(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const src = input && typeof input === "object" ? input : {};
  await hydrate(ctx);
  const page = STORE.pages.get(STORE.keyOf(ctx, src.page_id || src.pageId || src.id));
  if (!page || page.tenant_id !== ctx.tenantId) return { ok: false, error: "not_found" };
  if (!canEdit(ctx, page)) return { ok: false, error: "forbidden" };
  const blockId = String(src.block_id || src.blockId || "");
  if (!blockId) return { ok: false, error: "block_required" };
  const doc = docOf(page, ctx.userId);
  const before = doc.listBlocks();
  const current = before.find((b) => b.id === blockId);
  if (!current) return { ok: false, error: "block_not_found" };
  const instruction = String(src.instruction || src.body || src.text || "");
  const nextText = src.replacement != null
    ? String(src.replacement)
    : (current.text + (instruction.replace(/@ted\b/ig, "").trim() ? "\n" + instruction.replace(/@ted\b/ig, "").trim() : ""));
  const untouched = before.filter((b) => b.id !== blockId).map((b) => ({ id: b.id, text: b.text }));
  doc.setBlock(blockId, nextText, { clientId: "ted" });
  syncPageFromDoc(page);
  const after = doc.listBlocks();
  const othersSame = untouched.every((b) => {
    const now = after.find((x) => x.id === b.id);
    return now && now.text === b.text;
  });
  page.version = Number(page.version || 1) + 1;
  page.updated_at = new Date().toISOString();
  STORE.cache(STORE.pages, ctx, page);
  await STORE.persistPage(page);
  await snapshot(ctx, page, "Тед: " + blockId);
  REALTIME.publish(page.id, { page: STORE.publicPage(page), ted: blockId });
  return {
    ok: true,
    page: STORE.publicPage(page),
    edited_block: blockId,
    others_unchanged: othersSame,
    fenced_instruction: FENCE.fence("page_mention", instruction)
  };
}

async function sharePage(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const src = input && typeof input === "object" ? input : {};
  await hydrate(ctx);
  const page = STORE.pages.get(STORE.keyOf(ctx, src.page_id || src.pageId || src.id));
  if (!page || page.tenant_id !== ctx.tenantId) return { ok: false, error: "not_found" };
  if (roleOf(ctx, page) !== "owner") return { ok: false, error: "forbidden" };
  const grantee = src.grantee_user_id || src.user_id || src.userId;
  if (!P.isUuid(grantee)) return { ok: false, error: "grantee_required" };
  const role = src.role === "edit" || src.role === "comment" ? src.role : "view";
  let prior = null;
  for (const [k, existing] of STORE.shares.entries()) {
    if (existing && existing.tenant_id === ctx.tenantId && existing.page_id === page.id && existing.grantee_user_id === grantee) {
      prior = existing;
      STORE.shares.delete(k);
    }
  }
  const row = {
    id: (prior && prior.id) || STORE.rid(),
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    page_id: page.id,
    grantee_user_id: grantee,
    role,
    created_at: (prior && prior.created_at) || new Date().toISOString()
  };
  STORE.cache(STORE.shares, ctx, row);
  page.share = Object.assign({}, page.share || {}, { [grantee]: role });
  await STORE.persistShare(row);
  await STORE.persistPage(page);
  return { ok: true, share: row };
}

async function createCanvas(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const src = input && typeof input === "object" ? input : {};
  const now = new Date().toISOString();
  const row = {
    id: STORE.rid(),
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    page_id: src.page_id || src.pageId || null,
    title: String(src.title || "Live Canvas").slice(0, 160),
    html: String(src.html || src.text || ""),
    data_slots: src.data_slots && typeof src.data_slots === "object" ? src.data_slots : {},
    routine_id: src.routine_id || src.routineId || null,
    sandbox: true,
    created_at: now,
    updated_at: now
  };
  STORE.cache(STORE.canvases, ctx, row);
  await STORE.persistCanvas(row);
  return {
    ok: true,
    canvas: STORE.publicCanvas(row),
    sandbox: SANDBOX.inspectHtml(row.html)
  };
}

async function getCanvas(ctx, id) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  await STORE.loadCanvases(ctx);
  const canvas = STORE.canvases.get(STORE.keyOf(ctx, id));
  if (!canvas || canvas.tenant_id !== ctx.tenantId) return { ok: false, error: "not_found" };
  if (canvas.user_id && canvas.user_id !== ctx.userId) return { ok: false, error: "forbidden" };
  return { ok: true, canvas: STORE.publicCanvas(canvas), sandbox: SANDBOX.inspectHtml(canvas.html) };
}

async function listCanvases(ctx) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  await STORE.loadCanvases(ctx);
  return {
    ok: true,
    canvases: STORE.listTenant(STORE.canvases, ctx)
      .filter((row) => !row.user_id || row.user_id === ctx.userId)
      .map(STORE.publicCanvas)
  };
}

async function setPageData(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const src = input && typeof input === "object" ? input : {};
  await STORE.loadCanvases(ctx);
  let canvas = STORE.canvases.get(STORE.keyOf(ctx, src.canvas_id || src.canvasId || src.id));
  if (!canvas && (src.page_id || src.pageId)) {
    canvas = STORE.listTenant(STORE.canvases, ctx).find((row) => row.page_id === (src.page_id || src.pageId));
  }
  if (!canvas || canvas.tenant_id !== ctx.tenantId) return { ok: false, error: "not_found" };
  if (canvas.user_id && canvas.user_id !== ctx.userId) return { ok: false, error: "forbidden" };
  return SLOTS.setPageData(ctx, canvas, src);
}

async function applyRoutineSlot(ctx, routine, output) {
  return SLOTS.applyRoutineSlot(ctx, routine, output);
}

function fencePage(text) {
  return FENCE.fence("page", text);
}

module.exports = {
  CRDT, STORE, COMMENTS, SLOTS, SANDBOX, REALTIME,
  resetPages, createPage, getPage, listPages, applyUpdate, mergeRemote,
  addComment, mentionTed, sharePage, listVersions,
  createCanvas, getCanvas, listCanvases, setPageData, applyRoutineSlot,
  fencePage, canRead, canEdit, iframeAttrs: SANDBOX.iframeAttrs
};
