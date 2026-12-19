// In-process fanout plus persisted CRDT updates. Cold start reloads from Postgres/REST.
"use strict";

const rooms = new Map();

function roomOf(pageId) {
  const id = String(pageId || "");
  if (!rooms.has(id)) rooms.set(id, new Set());
  return rooms.get(id);
}

function subscribe(pageId, fn) {
  if (typeof fn !== "function") return function () {};
  const room = roomOf(pageId);
  room.add(fn);
  return function () { room.delete(fn); };
}

function publish(pageId, update) {
  const room = rooms.get(String(pageId || ""));
  if (!room) return 0;
  let n = 0;
  room.forEach((fn) => {
    try { fn(update); n += 1; } catch (e) { /* listener errors stay local */ }
  });
  return n;
}

function resetRealtime() {
  rooms.clear();
}

module.exports = { subscribe, publish, resetRealtime };
