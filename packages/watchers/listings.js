// Stage 10 watcher: new matching listings with dedup.
"use strict";

const crypto = require("crypto");

function listingKey(item) {
  const id = item && (item.id || item.code || item.url || item.title);
  return crypto.createHash("sha256").update(String(id || JSON.stringify(item || {}))).digest("hex");
}

function matches(item, criteria) {
  const c = criteria || {};
  if (c.city && String(item.city || "").toLowerCase() !== String(c.city).toLowerCase()) return false;
  if (c.deal && String(item.deal || item.type || "") !== String(c.deal)) return false;
  const price = Number(item.price);
  if (c.maxPrice != null && Number.isFinite(Number(c.maxPrice))) {
    if (!Number.isFinite(price) || item.price == null || item.price === "") return false;
    if (price > Number(c.maxPrice)) return false;
  }
  if (c.minRooms != null && Number.isFinite(Number(c.minRooms))) {
    if (!Number.isFinite(Number(item.rooms)) || item.rooms == null || item.rooms === "") return false;
    if (Number(item.rooms) < Number(c.minRooms)) return false;
  }
  if (c.keyword && !String(item.title || item.text || "").toLowerCase().includes(String(c.keyword).toLowerCase())) return false;
  return true;
}

function evaluate(input) {
  const listings = Array.isArray(input && input.listings) ? input.listings : [];
  const seen = new Set(Array.isArray(input && input.seen) ? input.seen : []);
  const fresh = [];
  for (const item of listings) {
    if (!item || !matches(item, input && input.criteria)) continue;
    const key = listingKey(item);
    if (seen.has(key) || (item.id && seen.has(item.id))) continue;
    seen.add(key);
    if (item.id) seen.add(item.id);
    fresh.push(Object.assign({}, item, { dedup: key }));
  }
  return {
    hit: fresh.length > 0,
    kind: "listings",
    count: fresh.length,
    items: fresh,
    score: fresh.length ? 65 : 5,
    title: fresh.length ? "Нови обяви" : "Няма нови обяви",
    summary: fresh.length ? "Намерени " + fresh.length + " нови съвпадащи обяви." : "Няма нови обяви."
  };
}

module.exports = { evaluate, listingKey, matches };
