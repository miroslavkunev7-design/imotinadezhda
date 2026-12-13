"use strict";

const { createHash } = require("node:crypto");
const SB_URL = process.env.ND_SUPABASE_URL || "https://hyvwfsmjbaynozceookv.supabase.co";
const SB_KEY = process.env.ND_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_wtwa6JU-FNbbRINe4A1lTA_DYQvINni";

const endpoint = SB_URL + "/rest/v1/nd_collected";

function listingKey(item) {
  // Share an identity only for an individual ad, never for a search page or group thread.
  let url;
  try { url = new URL(item.link); } catch { /* Pasted posts may have no URL. */ }
  if (url && ["https:", "http:"].includes(url.protocol)) {
    const host = url.hostname.replace(/^(www|m)\./, "");
    const path = url.pathname;
    const patterns = {
      "imot.bg": /^\/obiava-([a-z0-9]+)(?:[-/]|$)/i,
      "olx.bg": /^\/d\/ad\/[^/]+-ID([a-z0-9]+)(?:\.html)?\/?$/i,
      "bazar.bg": /^\/obiava-(\d+)(?:[-/]|$)/i,
      "facebook.com": /^\/marketplace\/item\/(\d+)(?:\/|$)/i
    };
    const match = Object.hasOwn(patterns, host) && patterns[host].exec(path);
    if (match) return host + ":" + match[1];
  }
  const normalized = value => String(value || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return JSON.stringify([item.phone && String(item.phone).split(",")[0], item.text || item.title, item.title, item.city, item.hood, item.kind, item.price].map(normalized));
}

function recordId(key) {
  // Stable UUIDv8: concurrent inserts for the same listing meet at the primary key.
  const hash = createHash("sha256").update("nd_collected/v1:" + key).digest();
  hash[6] = (hash[6] & 15) | 128;
  hash[8] = (hash[8] & 63) | 128;
  const h = hash.toString("hex");
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20, 32)].join("-");
}

async function saveCollected(token, items) {
  const pending = new Map();
  for (const item of items) {
    const key = listingKey(item);
    if (!pending.has(key)) pending.set(key, item);
  }
  const headers = { apikey: SB_KEY, Authorization: "Bearer " + token };
  const pageSize = 250;
  let after = "";
  // Older CRM entries have independently generated ids. Check those before inserting.
  while (pending.size) {
    const url = new URL(endpoint);
    url.searchParams.set("select", "id,link:data->>link,phone:data->>phone,text:data->>text,title:data->>title,city:data->>city,hood:data->>hood,kind:data->>kind,price:data->>price");
    url.searchParams.set("order", "id.asc");
    url.searchParams.set("limit", String(pageSize));
    if (after) url.searchParams.set("id", "gt." + after);
    const res = await fetch(url, { headers });
    if (!res.ok) throw new Error("Проверката за дубликати в „Събрани“ не успя (HTTP " + res.status + ").");
    const rows = await res.json();
    if (!Array.isArray(rows)) throw new Error("CRM върна невалиден списък от „Събрани“.");
    if (!rows.length) break;
    for (const row of rows) pending.delete(listingKey(row));
    const lastId = rows[rows.length - 1].id;
    if (!lastId || lastId === after) throw new Error("CRM не потвърди пълната проверка за дубликати.");
    after = lastId;
  }
  let saved = 0;
  if (pending.size) {
    const rows = Array.from(pending, ([key, item]) => ({
      id: recordId(key), name: item.title || item.name || "Обява", data: item
    }));
    let ids;
    try {
      const res = await fetch(endpoint + "?on_conflict=id&select=id", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json", Prefer: "resolution=ignore-duplicates,return=representation" },
        body: JSON.stringify(rows)
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      ids = await res.json();
    } catch (error) {
      throw new Error("CRM не потвърди записа в „Събрани“: " + error.message);
    }
    const requestedIds = new Set(rows.map(row => row.id));
    if (!Array.isArray(ids) || !ids.every(row => row && requestedIds.has(row.id)) ||
        new Set(ids.map(row => row.id)).size !== ids.length) {
      throw new Error("CRM не потвърди кои обяви са записани в „Събрани“.");
    }
    saved = ids.length;
  }
  const duplicates = items.length - saved;
  return { saved_to_collected: saved, duplicates,
    note: "Намерени: " + items.length + ". Нови записи в „Събрани“: " + saved + ". Дубликати: " + duplicates + "." };
}

module.exports = { saveCollected };
