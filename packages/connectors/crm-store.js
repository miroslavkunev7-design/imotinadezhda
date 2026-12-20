// The CRM has nd_secrets (service role only) rather than the worker's oauth_credentials.
"use strict";
const SB = require("../../api/_supabase-env.js");
const OAUTH = require("../tools/oauth.js");
const crypto = require("node:crypto");
const providers = ["drive", "notion", "gmail", "calendar", "github", "google", "contacts", ...require("./extra.js").ids];

function enabled() {
  return process.env.ND_CRM_USE_SITE_CONFIG === "1" || (process.env.VERCEL_ENV === "production" &&
    !process.env.SUPABASE_URL && !process.env.ND_SUPABASE_URL && !process.env.DATABASE_URL);
}
function key(ctx, provider) {
  if (!providers.includes(provider) || !ctx.tenantId || !ctx.userId) throw Error("invalid_connection");
  return "ted:core:" + crypto.createHash("sha256").update(JSON.stringify([ctx.tenantId,ctx.userId])).digest("hex") + ":" + provider;
}
async function request(fetcher, query, method = "GET", data, prefer = "return=representation") {
  const role = SB.serviceRole();
  if (!role || !OAUTH.oauthSecret()) throw Error("storage_unavailable");
  const response = await fetcher(SB.url() + "/rest/v1/nd_secrets" + query, {
    method, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(6000),
    headers: {apikey: role, Authorization: "Bearer " + role, "Content-Type": "application/json", Prefer: prefer},
    body: data ? JSON.stringify(data) : undefined
  });
  if (!response.ok) throw Error("storage_unavailable");
  const rows = await response.json();
  if (!Array.isArray(rows)) throw Error("storage_unavailable");
  return rows;
}
function queryFor(ctx, names) {
  return "?key=in.(" + names.map(p=>encodeURIComponent(key(ctx,p))).join(",") + ")&select=key,value";
}
async function list(fetcher, ctx, names = providers) {
  const rows = await request(fetcher, queryFor(ctx,names));
  return rows.map(({key:id,value}) => {
    const provider = names.find(p=>key(ctx,p)===id);
    if (!provider || !value || value.v !== 1 || typeof value.enc !== "string") throw Error("storage_invalid");
    const enc = Buffer.from(value.enc,"base64");
    const payload = OAUTH.unseal(ctx.tenantId,ctx.userId,enc);
    if (payload?.provider !== provider || !payload.access_token) throw Error("storage_invalid");
    return {tenantId:ctx.tenantId,userId:ctx.userId,provider,enc,connectorId:value.id,
      expires_at:value.exp,scopes:payload.scopes || []};
  });
}
async function save(fetcher, row, previous) {
  const id = key(row,row.provider);
  const value = {v:1, enc:row.enc.toString("base64"), id:row.connectorId, exp:row.expires_at};
  // A refresh may not recreate a removed connection or replace a newer login.
  let rows;
  if (previous) {
    rows = await request(fetcher, "?key=eq." + encodeURIComponent(id) +
      "&value->>id=eq." + encodeURIComponent(previous.connectorId) +
      "&value->>exp=eq." + encodeURIComponent(previous.expires_at), "PATCH", {value});
  } else {
    rows = await request(fetcher, "?on_conflict=key", "POST", {key:id,value},
      "resolution=merge-duplicates,return=representation");
  }
  if (rows.length!==1 || rows[0].key!==id || rows[0].value?.enc!==value.enc) throw Error("storage_not_confirmed");
}
async function remove(fetcher, ctx, names) {
  await request(fetcher,queryFor(ctx,names),"DELETE");
  if ((await list(fetcher,ctx,names)).length) throw Error("remove_not_confirmed");
}

// Only the latest Google preview remains eligible. No message/file contents or
// credentials are stored in the pending slot. Its key is outside list().
async function saveGoogleApproval(fetcher, ctx, value) {
  const slot = key(ctx,"google") + ":pending";
  const rows = await request(fetcher,"?on_conflict=key","POST",{key:slot, value},
    "resolution=merge-duplicates,return=representation");
  if (rows.length!==1 || rows[0].key!==slot || rows[0].value?.id!==value.id ||
      rows[0].value?.digest!==value.digest || rows[0].value?.exp!==value.exp)
    throw Error("approval_not_saved");
}

// DELETE ... RETURNING is the one-time claim, even on different instances.
async function claimGoogleApproval(fetcher, ctx, id, digest) {
  const slot = key(ctx,"google") + ":pending";
  const rows = await request(fetcher,"?key=eq." + encodeURIComponent(slot) +
    "&value->>id=eq." + encodeURIComponent(id) +
    "&value->>digest=eq." + encodeURIComponent(digest),"DELETE");
  const value = rows[0]?.value;
  return rows.length===1 && rows[0].key===slot && value?.id===id &&
    value.digest===digest && Number.isSafeInteger(value.exp) && value.exp>Date.now();
}
module.exports = {enabled, list, save, remove, saveGoogleApproval, claimGoogleApproval};
