// Shared Supabase connection values for serverless handlers.
// The site bundle (mobile/crm/crm-data.js) and its API share one auth project.
// Opt in only on the CRM deployment. A separate Supabase integration can inject
// its own URL and keys for the worker. Never mix those with the site's key pair.
// SUPABASE_SERVICE_ROLE_KEY is never returned to the browser.
"use strict";

const FALLBACK_URL = "https://bxtxygakafwusstpptkg.supabase.co";
const FALLBACK_ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJ4dHh5Z2FrYWZ3dXNzdHBwdGtnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk2NzM3MDYsImV4cCI6MjA5NTI0OTcwNn0.bf6lLdApnbICmMEyOvTOy7KEsBBeT5hCsjM_M6aElXg";

function useSiteConfig() {
  return process.env.ND_CRM_USE_SITE_CONFIG === "1";
}
function url() {
  if (useSiteConfig()) return FALLBACK_URL;
  return String(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.ND_SUPABASE_URL || FALLBACK_URL).replace(/\/$/, "");
}
function anon() {
  if (useSiteConfig()) return FALLBACK_ANON;
  return String(process.env.SUPABASE_ANON_KEY || process.env.ND_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || FALLBACK_ANON);
}
function serviceRole() {
  return String(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "");
}
function host() {
  try { return new URL(url()).hostname; } catch (e) { return "bxtxygakafwusstpptkg.supabase.co"; }
}
function publicConfig() {
  return { url: url(), anonKey: anon() };
}

module.exports = { url, anon, serviceRole, host, publicConfig, FALLBACK_URL, FALLBACK_ANON };
