// Stage 13 rich in-chat cards: search, compare, chart, forms, approval-gated orders.
"use strict";

const P = require("../runtime/persist.js");
const FENCE = require("../safety/fence.js");
const SCHEMA = require("./schema.js");
const PROVIDERS = require("./providers.js");
const STORE = require("./store.js");
const ORDERS = require("./orders.js");

function ctxOk(ctx) { return P.ctxOk(ctx); }

function resetCards() {
  STORE.resetStore();
}

function setFetch(fn) {
  PROVIDERS.setFetch(fn);
}

function fenceCard(card) {
  const fenced = FENCE.fence("card_provider", JSON.stringify({
    title: card && card.title,
    options: card && card.options,
    rows: card && card.rows
  }).slice(0, 8000));
  return Object.assign({}, card, { _fenced: true, fenced });
}

async function saveCard(ctx, built, fenced) {
  const now = new Date().toISOString();
  const row = {
    id: STORE.rid(),
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    kind: built.kind,
    payload: built,
    fenced,
    selected_id: built.selected_id || null,
    created_at: now,
    updated_at: now
  };
  STORE.cache(STORE.cards, ctx, row);
  await STORE.persistCard(row);
  return row;
}

async function search(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const src = input && typeof input === "object" ? input : {};
  const kind = SCHEMA.normalizeKind(src.kind || src.type || "shopping");
  if (!SCHEMA.isKind(kind) || ["cart", "order", "question", "form", "compare", "chart", "approval"].includes(kind)) {
    return { ok: false, error: "unknown_kind" };
  }
  const query = {
    q: src.q || src.query || src.text || "",
    query: src.query || src.q || "",
    origin: src.origin || src.from || "SOF",
    destination: src.destination || src.to || "LON",
    from: src.from,
    to: src.to,
    date: src.date,
    city: src.city,
    checkin: src.checkin,
    checkout: src.checkout
  };
  const found = await PROVIDERS.search(kind, query);
  if (!found.ok) {
    return {
      ok: false,
      status: found.status || 501,
      error: found.error || "not_implemented",
      provider: found.provider || null
    };
  }
  const items = Array.isArray(found.items) ? found.items : [];
  const built = SCHEMA.card(kind, {
    title: src.title || kind,
    query: query.q || (query.origin + "→" + query.destination),
    options: items,
    source: found.provider,
    empty: items.length === 0
  });
  const fenced = FENCE.fence("card_provider", JSON.stringify(items).slice(0, 8000));
  const row = await saveCard(ctx, built, fenced);
  return {
    ok: true,
    card: Object.assign(STORE.publicCard(row), { view: fenceCard(built) }),
    fenced,
    provider: found.provider
  };
}

async function selectOffer(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const src = input && typeof input === "object" ? input : {};
  await STORE.loadCards(ctx);
  const row = STORE.cards.get(STORE.keyOf(ctx, src.card_id || src.cardId || src.id));
  if (!row || !STORE.owns(ctx, row)) return { ok: false, error: "not_found" };
  const offerId = String(src.offer_id || src.offerId || src.selected_id || "");
  const options = (row.payload && row.payload.options) || [];
  if (offerId && !options.some((o) => String(o.id) === offerId)) return { ok: false, error: "offer_not_found" };
  row.selected_id = offerId;
  row.payload = Object.assign({}, row.payload, { selected_id: offerId });
  row.updated_at = new Date().toISOString();
  STORE.cache(STORE.cards, ctx, row);
  await STORE.persistCard(row);
  return { ok: true, card: STORE.publicCard(row), purchased: false };
}

async function compare(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const src = input && typeof input === "object" ? input : {};
  const rows = Array.isArray(src.rows) ? src.rows : [];
  const built = SCHEMA.card("compare", {
    title: src.title || "Сравнение",
    columns: src.columns || ["name", "price"],
    rows
  });
  const fenced = FENCE.fence("card_provider", JSON.stringify(rows).slice(0, 8000));
  const row = await saveCard(ctx, built, fenced);
  return { ok: true, card: STORE.publicCard(row), fenced };
}

async function chart(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const src = input && typeof input === "object" ? input : {};
  const built = SCHEMA.card("chart", {
    title: src.title || "Графика",
    series: Array.isArray(src.series) ? src.series : []
  });
  const row = await saveCard(ctx, built, FENCE.fence("card_chart", JSON.stringify(built.series).slice(0, 4000)));
  return { ok: true, card: STORE.publicCard(row) };
}

async function formCard(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const src = input && typeof input === "object" ? input : {};
  const kind = SCHEMA.normalizeKind(src.kind || "form") === "question" ? "question" : "form";
  const built = SCHEMA.card(kind, {
    title: src.title || src.question || "Въпрос",
    fields: Array.isArray(src.fields) ? src.fields : [{ name: "answer", label: src.question || "Отговор" }]
  });
  const row = await saveCard(ctx, built, "");
  return { ok: true, card: STORE.publicCard(row) };
}

async function submitForm(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const src = input && typeof input === "object" ? input : {};
  await STORE.loadCards(ctx);
  const row = STORE.cards.get(STORE.keyOf(ctx, src.card_id || src.id));
  if (!row || !STORE.owns(ctx, row)) return { ok: false, error: "not_found" };
  row.payload = Object.assign({}, row.payload, { answers: src.answers || src.values || {} });
  row.updated_at = new Date().toISOString();
  await STORE.persistCard(row);
  return { ok: true, card: STORE.publicCard(row) };
}

async function cartAdd(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const src = input && typeof input === "object" ? input : {};
  const built = SCHEMA.card("cart", {
    title: "Количка",
    options: Array.isArray(src.items) ? src.items : [src.item || src]
  });
  const row = await saveCard(ctx, built, FENCE.fence("card_cart", JSON.stringify(built.options).slice(0, 4000)));
  return { ok: true, card: STORE.publicCard(row) };
}

async function listCards(ctx) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  await STORE.loadCards(ctx);
  return { ok: true, cards: STORE.listMap(STORE.cards, ctx).map(STORE.publicCard) };
}

async function listOrders(ctx) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  await STORE.loadOrders(ctx);
  return { ok: true, orders: STORE.listMap(STORE.orders, ctx).map(STORE.publicOrder) };
}

async function purchase(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  return ORDERS.purchase(ctx, input);
}

async function getCard(ctx, id) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  await STORE.loadCards(ctx);
  const row = STORE.cards.get(STORE.keyOf(ctx, id));
  if (!row || !STORE.owns(ctx, row)) return { ok: false, error: "not_found" };
  return { ok: true, card: STORE.publicCard(row), fenced: row.fenced || FENCE.fence("card_provider", JSON.stringify(row.payload || {})) };
}

function promptSafe(cardRow) {
  const fenced = (cardRow && cardRow.fenced) || FENCE.fence("card_provider", JSON.stringify((cardRow && cardRow.payload) || {}));
  return { fenced, untrusted: true };
}

module.exports = {
  SCHEMA, PROVIDERS, STORE, ORDERS,
  resetCards, setFetch, search, selectOffer, compare, chart, formCard, submitForm,
  cartAdd, listCards, listOrders, purchase, getCard, fenceCard, promptSafe
};
