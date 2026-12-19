// Shared Supabase connection values for serverless handlers.
// Prefer Vercel env; fall back to the current public CRM project so live CRM
// keeps working until SUPABASE_URL / SUPABASE_ANON_KEY are set.
// SUPABASE_SERVICE_ROLE_KEY is never returned to the browser.
"use strict";

const FALLBACK_URL = "https://hyvwfsmjbaynozceookv.supabase.co";
const FALLBACK_ANON = "sb_publishable_wtwa6JU-FNbbRINe4A1lTA_DYQvINni";

function url() {
  return String(process.env.SUPABASE_URL || process.env.ND_SUPABASE_URL || FALLBACK_URL).replace(/\/$/, "");
}
function anon() {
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
