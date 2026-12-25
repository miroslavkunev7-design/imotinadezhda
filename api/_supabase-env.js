// Shared Supabase connection values for serverless handlers.
// The site bundle (mobile/crm/crm-data.js) and its API share one auth project.
// Opt in only on the CRM deployment. A separate Supabase integration can inject
// its own URL and keys for the worker. Never mix those with the site's key pair.
// SUPABASE_SERVICE_ROLE_KEY is never returned to the browser.
"use strict";

const FALLBACK_URL = "https://hyvwfsmjbaynozceookv.supabase.co";
const FALLBACK_ANON = "sb_publishable_wtwa6JU-FNbbRINe4A1lTA_DYQvINni";

// The service key must belong to the same project as FALLBACK_URL. If the main one is for another database, a
// saved backup is used, but only when the key itself names this project. No key value is logged or returned.
function keyRef(key) {
  try { return JSON.parse(Buffer.from(String(key).trim().split(".")[1], "base64url").toString("utf8")).ref || ""; } catch (e) { return ""; }
}
const PROJECT_REF = new URL(FALLBACK_URL).hostname.split(".")[0];
if (process.env.ND_CRM_USE_SITE_CONFIG === "1" && /^eyJ/.test(String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim()) &&
  keyRef(process.env.SUPABASE_SERVICE_ROLE_KEY) !== PROJECT_REF && keyRef(process.env.IMNAD_LEGACY_SUPABASE_SERVICE_ROLE_KEY) === PROJECT_REF) {
  process.env.SUPABASE_SERVICE_ROLE_KEY = String(process.env.IMNAD_LEGACY_SUPABASE_SERVICE_ROLE_KEY).trim();
}

function useSiteConfig() {
  return process.env.ND_CRM_USE_SITE_CONFIG === "1";
}
function url() {
  if (useSiteConfig()) return FALLBACK_URL;
  return String(process.env.SUPABASE_URL || process.env.ND_SUPABASE_URL || FALLBACK_URL).replace(/\/$/, "");
}
function anon() {
  if (useSiteConfig()) return FALLBACK_ANON;
  return String(process.env.SUPABASE_ANON_KEY || process.env.ND_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || FALLBACK_ANON);
}
function serviceRole() {
  return String(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "");
}
function host() {
  try { return new URL(url()).hostname; } catch (e) { return "hyvwfsmjbaynozceookv.supabase.co"; }
}
function publicConfig() {
  return { url: url(), anonKey: anon() };
}

module.exports = { url, anon, serviceRole, host, publicConfig, FALLBACK_URL, FALLBACK_ANON };
