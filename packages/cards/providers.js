// External card providers. Keys come from env only. Missing keys return 501, never fake production rows.
"use strict";

const P = require("../runtime/persist.js");

let fetchImpl = typeof fetch === "function" ? fetch : null;

function setFetch(fn) {
  fetchImpl = typeof fn === "function" ? fn : fetchImpl;
}

function keyOf(name) {
  return String(process.env[name] || "").trim();
}

function missing(provider) {
  return { ok: false, status: 501, error: "not_implemented", provider, reason: "missing_key" };
}

async function getJson(url, init) {
  if (!fetchImpl) return { ok: false, status: 501, error: "not_implemented", reason: "no_fetch" };
  try {
    const res = await fetchImpl(url, Object.assign({ signal: AbortSignal.timeout(8000) }, init || {}));
    const json = await res.json().catch(() => null);
    return { ok: !!(res && res.ok), status: res && res.status, json };
  } catch (e) {
    return { ok: false, status: 502, error: "provider_error", detail: String(e && e.message || e).slice(0, 200) };
  }
}

function testFixturesAllowed() {
  return !P.isProd() && process.env.TED_CARDS_TEST === "1";
}

async function shopping(query) {
  const key = keyOf("SERPAPI_KEY");
  if (!key) return missing("serpapi");
  const q = typeof query === "string" ? query : (query && (query.q || query.query || query.text)) || "";
  const url = "https://serpapi.com/search.json?engine=google_shopping&q=" + encodeURIComponent(q) + "&api_key=" + encodeURIComponent(key);
  const out = await getJson(url);
  if (!out.ok) return { ok: false, status: out.status || 502, error: out.error || "provider_error", provider: "serpapi" };
  const rows = (out.json && (out.json.shopping_results || out.json.organic_results)) || [];
  return {
    ok: true,
    provider: "serpapi",
    items: rows.map((r, i) => ({
      id: String(r.product_id || r.position || i),
      title: r.title || r.name || "",
      price: parsePrice(r.extracted_price != null ? r.extracted_price : r.price),
      currency: r.currency || "EUR",
      merchant: r.source || r.merchant || r.seller || "",
      url: r.link || r.product_link || ""
    }))
  };
}

async function flights(query) {
  const duffel = keyOf("DUFFEL_API_KEY");
  const serp = keyOf("SERPAPI_KEY");
  if (!duffel && !serp) return missing("duffel");
  const origin = String(query.origin || query.from || "SOF").toUpperCase();
  const dest = String(query.destination || query.to || "LON").toUpperCase();
  if (duffel) {
    const out = await getJson("https://api.duffel.com/air/offer_requests", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + duffel,
        "Duffel-Version": "v2",
        "Content-Type": "application/json",
        Accept: "application/json"
      },
      body: JSON.stringify({
        data: {
          slices: [{ origin, destination: dest, departure_date: query.date || query.departure_date || nextDate() }],
          passengers: [{ type: "adult" }],
          cabin_class: query.cabin || "economy"
        }
      })
    });
    if (out.ok) {
      const offers = (((out.json || {}).data || {}).offers) || (out.json && out.json.offers) || [];
      return {
        ok: true,
        provider: "duffel",
        items: offers.map((o, i) => ({
          id: String(o.id || i),
          title: origin + " → " + dest,
          price: parsePrice(o.total_amount || o.price),
          currency: o.total_currency || o.currency || "EUR",
          merchant: (o.owner && o.owner.name) || "Duffel",
          url: "",
          meta: { origin, destination: dest }
        }))
      };
    }
  }
  if (!serp) return { ok: false, status: 502, error: "provider_error", provider: "duffel" };
  const url = "https://serpapi.com/search.json?engine=google_flights&departure_id=" + encodeURIComponent(origin) +
    "&arrival_id=" + encodeURIComponent(dest) + "&api_key=" + encodeURIComponent(serp);
  const out = await getJson(url);
  if (!out.ok) return { ok: false, status: out.status || 502, error: "provider_error", provider: "serpapi" };
  const rows = (out.json && (out.json.best_flights || out.json.other_flights || out.json.flights)) || [];
  return {
    ok: true,
    provider: "serpapi",
    items: rows.map((r, i) => ({
      id: String(r.id || i),
      title: origin + " → " + dest,
      price: parsePrice(r.price),
      currency: "EUR",
      merchant: (r.airline || (r.flights && r.flights[0] && r.flights[0].airline) || ""),
      url: r.booking_token ? "" : (r.link || ""),
      meta: { origin, destination: dest }
    }))
  };
}

async function hotels(query) {
  const key = keyOf("LITEAPI_KEY");
  if (!key) return missing("liteapi");
  const out = await getJson("https://api.liteapi.travel/v3.0/hotels/rates", {
    method: "POST",
    headers: { "X-API-Key": key, "Content-Type": "application/json" },
    body: JSON.stringify({
      cityName: query.city || query.q || query.query || "",
      checkin: query.checkin || nextDate(),
      checkout: query.checkout || nextDate(2),
      currency: "EUR",
      guestNationality: "BG",
      occupancies: [{ adults: 1 }]
    })
  });
  if (!out.ok) return { ok: false, status: out.status || 502, error: out.error || "provider_error", provider: "liteapi" };
  const rows = (out.json && (out.json.data || out.json.hotels)) || [];
  return {
    ok: true,
    provider: "liteapi",
    items: rows.map((r, i) => ({
      id: String(r.hotelId || r.id || i),
      title: r.name || r.hotelName || "",
      price: parsePrice(r.price || (r.rates && r.rates[0] && r.rates[0].retailRate && r.rates[0].retailRate.total && r.rates[0].retailRate.total[0] && r.rates[0].retailRate.total[0].amount)),
      currency: "EUR",
      merchant: "LiteAPI",
      url: ""
    }))
  };
}

async function places(query) {
  const google = keyOf("GOOGLE_PLACES_API_KEY");
  const serp = keyOf("SERPAPI_KEY");
  if (!google && !serp) return missing("google_places");
  if (google) {
    const url = "https://maps.googleapis.com/maps/api/place/textsearch/json?query=" + encodeURIComponent(query.q || query.query || query) +
      "&key=" + encodeURIComponent(google);
    const out = await getJson(url);
    if (out.ok) {
      const rows = (out.json && out.json.results) || [];
      return {
        ok: true,
        provider: "google_places",
        items: rows.map((r, i) => ({
          id: String(r.place_id || i),
          title: r.name || "",
          subtitle: r.formatted_address || r.vicinity || "",
          price: r.price_level == null ? null : Number(r.price_level),
          merchant: "Google Places",
          url: r.place_id ? "https://maps.google.com/?q=place_id:" + r.place_id : ""
        }))
      };
    }
  }
  if (!serp) return { ok: false, status: 502, error: "provider_error", provider: "google_places" };
  return serpLocal(query.q || query.query || query, "google_maps");
}

async function restaurants(query) {
  return places(Object.assign({}, query, { q: (query.q || query.query || "") + " restaurant" }));
}

async function cars(query) {
  const serp = keyOf("SERPAPI_KEY");
  if (!serp) return missing("serpapi");
  return serpLocal((query.q || query.query || query.city || "") + " car rental", "google");
}

async function events(query) {
  const key = keyOf("TICKETMASTER_KEY");
  if (!key) return missing("ticketmaster");
  const url = "https://app.ticketmaster.com/discovery/v2/events.json?keyword=" + encodeURIComponent(query.q || query.query || "") +
    "&apikey=" + encodeURIComponent(key);
  const out = await getJson(url);
  if (!out.ok) return { ok: false, status: out.status || 502, error: out.error || "provider_error", provider: "ticketmaster" };
  const rows = (((out.json || {})._embedded || {}).events) || [];
  return {
    ok: true,
    provider: "ticketmaster",
    items: rows.map((r, i) => ({
      id: String(r.id || i),
      title: r.name || "",
      subtitle: (r.dates && r.dates.start && r.dates.start.localDate) || "",
      price: parsePrice(r.priceRanges && r.priceRanges[0] && r.priceRanges[0].min),
      currency: (r.priceRanges && r.priceRanges[0] && r.priceRanges[0].currency) || "EUR",
      merchant: "Ticketmaster",
      url: r.url || ""
    }))
  };
}

async function tickets(query) {
  return events(query);
}

async function serpLocal(q, engine) {
  const key = keyOf("SERPAPI_KEY");
  if (!key) return missing("serpapi");
  const url = "https://serpapi.com/search.json?engine=" + encodeURIComponent(engine || "google") +
    "&q=" + encodeURIComponent(q) + "&api_key=" + encodeURIComponent(key);
  const out = await getJson(url);
  if (!out.ok) return { ok: false, status: out.status || 502, error: "provider_error", provider: "serpapi" };
  const rows = (out.json && (out.json.local_results || out.json.organic_results || out.json.shopping_results)) || [];
  return {
    ok: true,
    provider: "serpapi",
    items: rows.map((r, i) => ({
      id: String(r.place_id || r.position || i),
      title: r.title || r.name || "",
      subtitle: r.address || r.snippet || "",
      price: parsePrice(r.extracted_price != null ? r.extracted_price : r.price),
      merchant: r.source || "",
      url: r.link || r.website || ""
    }))
  };
}

function parsePrice(v) {
  if (v == null || v === "") return null;
  if (typeof v === "number" && Number.isFinite(v)) return v;
  const n = Number(String(v).replace(/[^0-9.,-]/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function nextDate(days) {
  const d = new Date(Date.now() + Number(days || 7) * 86400000);
  return d.toISOString().slice(0, 10);
}

const SEARCH = {
  shopping, flights, hotels, cars, restaurants, places, events, tickets
};

async function search(kind, query) {
  const fn = SEARCH[kind];
  if (!fn) return { ok: false, error: "unknown_kind" };
  return fn(query || {});
}

module.exports = {
  setFetch, search, shopping, flights, hotels, cars, restaurants, places, events, tickets,
  missing, testFixturesAllowed, keyOf
};
