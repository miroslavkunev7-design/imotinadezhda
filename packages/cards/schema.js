// Structured schemas for rich in-chat cards.
"use strict";

const KINDS = [
  "shopping", "flights", "hotels", "cars", "restaurants", "places",
  "events", "tickets", "cart", "order", "question", "form",
  "compare", "chart", "approval"
];

const ALIAS = {
  "car-rentals": "cars",
  car_rentals: "cars",
  rental: "cars",
  restaurant: "restaurants",
  place: "places",
  event: "events",
  ticket: "tickets",
  orders: "order",
  flight: "flights",
  hotel: "hotels",
  shop: "shopping"
};

function normalizeKind(kind) {
  const raw = String(kind || "").toLowerCase().trim();
  return ALIAS[raw] || raw;
}

function isKind(kind) {
  return KINDS.includes(normalizeKind(kind));
}

function safeUrl(value) {
  const raw = String(value || "").trim();
  return /^https?:\/\//i.test(raw) ? raw : "";
}

function offer(partial) {
  const p = partial && typeof partial === "object" ? partial : {};
  return {
    id: String(p.id || p.offer_id || ""),
    title: String(p.title || p.name || ""),
    subtitle: p.subtitle || p.description || "",
    price: p.price == null ? null : Number(p.price),
    currency: p.currency || "EUR",
    merchant: p.merchant || p.shop || p.provider || "",
    url: safeUrl(p.url || p.link || ""),
    meta: p.meta && typeof p.meta === "object" ? p.meta : {}
  };
}

function card(kind, fields) {
  const k = normalizeKind(kind);
  const f = fields && typeof fields === "object" ? fields : {};
  return {
    type: k,
    kind: k,
    title: f.title || k,
    query: f.query || "",
    options: Array.isArray(f.options) ? f.options.map(offer) : [],
    columns: Array.isArray(f.columns) ? f.columns : [],
    rows: Array.isArray(f.rows) ? f.rows : [],
    series: Array.isArray(f.series) ? f.series : [],
    fields: Array.isArray(f.fields) ? f.fields : [],
    selected_id: f.selected_id || null,
    approval: f.approval || null,
    source: f.source || null,
    empty: !!f.empty
  };
}

function validate(payload) {
  if (!payload || typeof payload !== "object") return { ok: false, error: "invalid_card" };
  const kind = normalizeKind(payload.kind || payload.type);
  if (!isKind(kind)) return { ok: false, error: "unknown_kind" };
  return { ok: true, kind, card: card(kind, payload) };
}

module.exports = { KINDS, normalizeKind, isKind, offer, card, validate };
