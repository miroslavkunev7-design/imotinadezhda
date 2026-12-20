// Fixed read operations for personal integrations. API credentials are only
// passed to the provider that issued them. No remote URLs or GraphQL from chat.
"use strict";
// Only accept compact access tokens. Microsoft Graph checks actual validity
// and permissions on its own /me endpoints. Never use client-side JWT claims.
const graph = /^eyJ[A-Za-z0-9_-]+\.(?:[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.)?[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const keys = {
  slack: /^xoxb-[A-Za-z0-9-]{15,}$/,
  linear: /^lin_api_[A-Za-z0-9_-]{16,}$/,
  vercel: /^vcp_[A-Za-z0-9_-]{16,}$/,
  supabase: /^sbp_fc[A-Za-z0-9_-]{16,}$/,
  stripe: /^rk_(test|live)_[A-Za-z0-9]{16,}$/,
  sentry: /^sntryu_[A-Za-z0-9_-]{16,}$/,
  pagerduty: /^(?!(?:xox[bpa]-|lin_api_|vcp_|sbp_|sntryu_|figd_|[rs]k_|github_pat_|ghp_|ntn_|secret_|eyJ))[A-Za-z0-9+~_.=-]{20}$/,
  figma: /^figd_[A-Za-z0-9_-]{16,}$/,
  teams: graph,
  outlook: graph
};
const ids = Object.freeze(Object.keys(keys));

function valid(provider, token) {
  return typeof provider === "string" && ids.includes(provider) &&
    typeof token === "string" && token.length <= 8192 && !/\s/.test(token) &&
    keys[provider].test(token);
}

function request(provider, token, query, probe) {
  const count = probe ? 1 : 20;
  const headers = {Accept:"application/json", Authorization:"Bearer " + token};
  const init = {method:"GET", headers, redirect:"error", cache:"no-store", signal:AbortSignal.timeout(10000)};
  const action = (url, rows, label) => ({url,init,rows,label});
  const name = row=>row.name;
  switch (provider) {
    case "slack":
      return action("https://slack.com/api/conversations.list?types=public_channel&exclude_archived=true&limit="+count,
        j=>j.ok===true && j.channels, name);
    case "linear":
      headers.Authorization=token;
      headers["Content-Type"]="application/json";
      init.method="POST";
      init.body=JSON.stringify({query:"query TedList { issues(first: "+count+") { nodes { identifier title } } }"});
      return action("https://api.linear.app/graphql", j=>!j.errors?.length && j.data?.issues?.nodes,
        row=>row.identifier && row.title && [row.identifier,row.title].join(" · "));
    case "vercel":
      return action("https://api.vercel.com/v10/projects?limit="+count, j=>j.projects, name);
    case "supabase":
      return action("https://api.supabase.com/v1/projects", j=>j, name);
    case "stripe":
      return action("https://api.stripe.com/v1/account", j=>j.object==="account" && /^acct_[A-Za-z0-9]+$/.test(j.id) && [j],
        row=>"Stripe · "+row.id);
    case "sentry":
      return action("https://sentry.io/api/0/organizations/", j=>j, name);
    case "pagerduty":
      headers.Authorization="Token token="+token;
      headers.Accept="application/vnd.pagerduty+json;version=2";
      return action("https://api.pagerduty.com/services?limit="+count, j=>j.services, name);
    case "figma":
      delete headers.Authorization;
      headers["X-Figma-Token"]=token;
      if (query) {
        if (!/^[a-zA-Z0-9_-]{5,128}$/.test(query)) return null;
        return action("https://api.figma.com/v1/files/"+query+"/meta", j=>j.file && [j.file], name);
      }
      return action("https://api.figma.com/v1/me", j=>j.id && [j], row=>row.handle);
    case "teams":
      return action("https://graph.microsoft.com/v1.0/me/joinedTeams", j=>j.value, row=>row.displayName);
    case "outlook":
      return action("https://graph.microsoft.com/v1.0/me/messages?$select=subject&$top="+count,
        j=>j.value, row=>row.subject==="" || row.subject===null ? "(Без тема)" : row.subject);
  }
}

function plain(text, token) {
  if (typeof text!=="string") return "";
  return text.split(token).join("[скрито]").replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/\b(?:xoxb-|lin_api_|vcp_|sbp_|[rs]k_(?:test|live)_|sntryu_|figd_|eyJ|ntn_|github_pat_|ghp_)[\w.-]{5,}/gi,"[скрито]")
    .replace(/https?:\/\/\S+/gi,"[адрес]").replace(/[<>*\[\]`]/g,"").trim().slice(0,160);
}

async function read(provider, token, query, fetcher, probe=false) {
  if (!valid(provider, token)) return {ok:false,error:"invalid_key"};
  if (query!=null && (typeof query!=="string" || query.length>512)) return {ok:false,error:"invalid_query"};
  const q = probe ? "" : (query||"").trim();
  try {
    const req=request(provider,token,q,probe);
    if (!req) return {ok:false,error:"invalid_query"};
    const r=await fetcher(req.url,req.init);
    if (!r.ok || r.redirected) return {ok:false,error:r.status===401 || r.status===403 ? "access_denied" : "provider_failed"};
    const rows=req.rows(await r.json());
    if (!Array.isArray(rows)) return {ok:false,error:"invalid_result"};
    const values=rows.slice(0,100).map(row=>plain(req.label(row),token));
    if (values.some(v=>!v)) return {ok:false,error:"invalid_result"};
    const filtered=provider==="figma"||!q ? values : values.filter(v=>v.toLowerCase().includes(q.toLowerCase()));
    return {ok:true,items:probe ? [] : filtered.slice(0,20)};
  } catch {
    return {ok:false,error:"provider_failed"};
  }
}
module.exports={ids,valid,read};
