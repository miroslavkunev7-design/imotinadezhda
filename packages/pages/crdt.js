// Yjs-style CRDT for collaborative pages. Block-level LWW plus character RGA inside a block.
"use strict";

const crypto = require("crypto");

function rid() {
  return crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString("hex");
}

function cmpId(a, b) {
  const ac = Number(a.clock || 0);
  const bc = Number(b.clock || 0);
  if (ac !== bc) return ac - bc;
  return String(a.clientId || "").localeCompare(String(b.clientId || ""));
}

function wins(next, prev) {
  if (!prev) return true;
  return cmpId(next, prev) >= 0;
}

class Doc {
  constructor(opts) {
    const o = opts || {};
    this.pageId = o.pageId || rid();
    this.clientId = o.clientId || rid();
    this.clock = Number(o.clock || 0);
    this.blocks = o.blocks && typeof o.blocks === "object" ? JSON.parse(JSON.stringify(o.blocks)) : {};
    this.order = Array.isArray(o.order) ? o.order.slice() : [];
  }

  tick() {
    this.clock += 1;
    return this.clock;
  }

  ensureBlock(id, text) {
    const blockId = String(id || rid());
    if (!this.blocks[blockId]) {
      this.blocks[blockId] = {
        id: blockId,
        text: String(text || ""),
        clock: this.clock,
        clientId: this.clientId,
        deleted: false,
        chars: charsFromText(String(text || ""), this.clientId, this.clock)
      };
      if (!this.order.includes(blockId)) this.order.push(blockId);
    }
    return this.blocks[blockId];
  }

  setBlock(id, text, meta) {
    const blockId = String(id || rid());
    const clock = meta && meta.clock != null ? Number(meta.clock) : this.tick();
    const clientId = (meta && meta.clientId) || this.clientId;
    const next = {
      id: blockId,
      text: String(text == null ? "" : text),
      clock,
      clientId,
      deleted: false,
      chars: charsFromText(String(text == null ? "" : text), clientId, clock)
    };
    const prev = this.blocks[blockId];
    if (wins(next, prev)) this.blocks[blockId] = next;
    if (!this.order.includes(blockId)) this.order.push(blockId);
    return { type: "set_block", blockId, text: next.text, clock, clientId };
  }

  insertBlock(id, text, afterId) {
    const op = this.setBlock(id, text);
    if (afterId && this.order.includes(afterId)) {
      this.order = this.order.filter((x) => x !== op.blockId);
      const i = this.order.indexOf(afterId);
      this.order.splice(i + 1, 0, op.blockId);
    }
    return Object.assign({ type: "insert_block", afterId: afterId || null }, op);
  }

  deleteBlock(id, meta) {
    const blockId = String(id || "");
    const clock = meta && meta.clock != null ? Number(meta.clock) : this.tick();
    const clientId = (meta && meta.clientId) || this.clientId;
    const prev = this.blocks[blockId] || { id: blockId, text: "", clock: 0, clientId: "" };
    const next = Object.assign({}, prev, { deleted: true, clock, clientId });
    if (wins(next, prev)) this.blocks[blockId] = next;
    return { type: "delete_block", blockId, clock, clientId };
  }

  applyOp(op) {
    if (!op || typeof op !== "object") return this;
    if (op.clock != null && Number(op.clock) > this.clock) this.clock = Number(op.clock);
    if (op.type === "set_block" || op.type === "insert_block") {
      this.setBlock(op.blockId, op.text, { clock: op.clock, clientId: op.clientId });
      if (op.type === "insert_block" && op.afterId && this.order.includes(op.afterId) && this.order.includes(op.blockId)) {
        this.order = this.order.filter((x) => x !== op.blockId);
        const i = this.order.indexOf(op.afterId);
        this.order.splice(i + 1, 0, op.blockId);
      }
    } else if (op.type === "delete_block") {
      this.deleteBlock(op.blockId, { clock: op.clock, clientId: op.clientId });
    } else if (op.type === "insert_char" || op.type === "delete_char") {
      applyChar(this, op);
    }
    return this;
  }

  applyUpdate(update) {
    const ops = Array.isArray(update) ? update : (update && update.ops) || (update && update.type ? [update] : []);
    ops.forEach((op) => this.applyOp(op));
    if (update && update.blocks) mergeBlocks(this, update);
    return this;
  }

  listBlocks() {
    return this.order
      .map((id) => this.blocks[id])
      .filter((b) => b && !b.deleted)
      .map((b) => ({ id: b.id, text: blockText(b), clock: b.clock, clientId: b.clientId }));
  }

  markdown() {
    return this.listBlocks().map((b) => b.text).join("\n\n");
  }

  encodeState() {
    return {
      pageId: this.pageId,
      clock: this.clock,
      clientId: this.clientId,
      blocks: this.blocks,
      order: this.order
    };
  }
}

function charsFromText(text, clientId, clock) {
  return String(text || "").split("").map((ch, i) => ({
    id: clientId + ":" + clock + ":" + i,
    ch,
    clientId,
    clock,
    deleted: false
  }));
}

function blockText(block) {
  if (block && Array.isArray(block.chars) && block.chars.length) {
    return block.chars.filter((c) => !c.deleted).map((c) => c.ch).join("");
  }
  return String((block && block.text) || "");
}

function applyChar(doc, op) {
  const block = doc.ensureBlock(op.blockId, "");
  if (!Array.isArray(block.chars)) block.chars = charsFromText(block.text, block.clientId, block.clock);
  if (op.type === "insert_char") {
    const item = {
      id: op.id || (op.clientId + ":" + op.clock),
      ch: String(op.ch || "").slice(0, 1),
      clientId: op.clientId,
      clock: op.clock,
      deleted: false,
      after: op.after || null
    };
    if (!block.chars.some((c) => c.id === item.id)) {
      let idx = 0;
      if (item.after) {
        const at = block.chars.findIndex((c) => c.id === item.after);
        idx = at >= 0 ? at + 1 : block.chars.length;
      }
      block.chars.splice(idx, 0, item);
    }
  } else if (op.type === "delete_char") {
    const hit = block.chars.find((c) => c.id === op.id);
    if (hit) hit.deleted = true;
  }
  block.text = blockText(block);
  if (op.clock != null && wins(op, block)) {
    block.clock = op.clock;
    block.clientId = op.clientId;
  }
}

function mergeBlocks(target, remote) {
  const other = remote.blocks || {};
  Object.keys(other).forEach((id) => {
    const incoming = other[id];
    const prev = target.blocks[id];
    if (wins(incoming, prev)) target.blocks[id] = JSON.parse(JSON.stringify(incoming));
  });
  (remote.order || []).forEach((id) => {
    if (!target.order.includes(id)) target.order.push(id);
  });
  if (remote.clock != null && Number(remote.clock) > target.clock) target.clock = Number(remote.clock);
}

function fromState(state, clientId) {
  const s = state && typeof state === "object" ? state : {};
  return new Doc({
    pageId: s.pageId,
    clientId: clientId || s.clientId,
    clock: s.clock,
    blocks: s.blocks,
    order: s.order
  });
}

function encodeStateAsUpdate(doc) {
  const state = doc && typeof doc.encodeState === "function" ? doc.encodeState() : doc;
  return Buffer.from(JSON.stringify(state || {}), "utf8").toString("base64");
}

function decodeState(encoded) {
  if (!encoded) return fromState({});
  if (typeof encoded === "object") return fromState(encoded);
  const raw = String(encoded);
  try {
    const json = raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
    return fromState(JSON.parse(json));
  } catch (e) {
    return fromState({});
  }
}

function mergeDocs(a, b) {
  const left = a instanceof Doc ? a : fromState(a);
  const right = b instanceof Doc ? b.encodeState() : (b && b.blocks ? b : decodeState(b).encodeState());
  left.applyUpdate(right);
  return left;
}

module.exports = {
  Doc,
  YDoc: Doc,
  fromState,
  encodeStateAsUpdate,
  decodeState,
  mergeDocs,
  wins
};
