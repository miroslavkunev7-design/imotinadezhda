// Stage 07 core connectors: Gmail, Calendar, Drive, GitHub, Notion.
"use strict";

const OAUTH = require("../tools/oauth.js");
const GW = require("../tools/gateway.js");
const TOKENS = require("./tokens.js");
const EXTRA = require("./extra.js");
const RT = require("./runtime.js");
const GMAIL = require("./gmail.js");
const CALENDAR = require("./calendar.js");
const DRIVE = require("./drive.js");
const GITHUB = require("./github.js");
const NOTION = require("./notion.js");

const PROVIDERS = {
  gmail: GMAIL,
  calendar: CALENDAR,
  drive: DRIVE,
  github: GITHUB,
  notion: NOTION,
  google: GMAIL
};

const TOOLS = [
  { provider: "gmail", name: "gmail.search", op: "search", readOnly: true },
  { provider: "gmail", name: "gmail.read", op: "read", readOnly: true },
  { provider: "gmail", name: "gmail.create_draft", op: "create_draft", readOnly: false },
  { provider: "gmail", name: "gmail.send", op: "send", readOnly: false },
  { provider: "calendar", name: "calendar.list", op: "list", readOnly: true },
  { provider: "calendar", name: "calendar.freebusy", op: "freebusy", readOnly: true },
  { provider: "calendar", name: "calendar.create", op: "create", readOnly: false },
  { provider: "calendar", name: "calendar.update", op: "update", readOnly: false },
  { provider: "drive", name: "drive.search", op: "search", readOnly: true },
  { provider: "drive", name: "drive.read", op: "read", readOnly: true },
  { provider: "drive", name: "drive.upload", op: "upload", readOnly: false },
  { provider: "drive", name: "drive.rename", op: "rename", readOnly: false },
  { provider: "github", name: "github.repos", op: "repos", readOnly: true },
  { provider: "github", name: "github.issues", op: "issues", readOnly: true },
  { provider: "github", name: "github.pulls", op: "pulls", readOnly: true },
  { provider: "github", name: "github.pr_comment", op: "pr_comment", readOnly: false },
  { provider: "github", name: "github.issue_write", op: "issue_write", readOnly: false },
  { provider: "notion", name: "notion.search", op: "search", readOnly: true },
  { provider: "notion", name: "notion.read", op: "read", readOnly: true },
  { provider: "notion", name: "notion.create", op: "create", readOnly: false },
  { provider: "notion", name: "notion.update", op: "update", readOnly: false }
];

const deps = {
  fetch: (u, i) => globalThis.fetch(u, i)
};

function syncDeps() {
  TOKENS.deps.fetch = deps.fetch;
  RT.deps.fetch = deps.fetch;
}

function resetConnectors() {
  TOKENS.resetTokens();
  RT.SAFETY.resetSafety();
}

async function rememberGatewayTokens(ctx, provider, tokens) {
  const p = String(provider || "");
  if (p === "google" && tokens.suite) {
    if (!require("./crm-store.js").enabled()) return {ok:false,error:"storage_unavailable"};
    syncDeps();
    return TOKENS.putTokens(ctx,p,tokens);
  }
  if (p !== "google" && (tokens.read_only || require("./crm-store.js").enabled())) {
    return TOKENS.putTokens(ctx,p,tokens);
  }
  if (p === "google" || p === "gmail" || p === "calendar" || p === "drive") {
    await TOKENS.putTokens(ctx, "google", tokens);
    await TOKENS.putTokens(ctx, p === "google" ? "gmail" : p, tokens);
    if (p === "google") {
      await TOKENS.putTokens(ctx, "calendar", tokens);
      await TOKENS.putTokens(ctx, "drive", tokens);
    }
    return;
  }
  await TOKENS.putTokens(ctx, p, tokens);
}

async function exec(ctx, input) {
  if (!RT.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  syncDeps();
  const src = input && typeof input === "object" ? input : {};
  const provider = String(src.provider || src.connector || "").toLowerCase();
  const op = String(src.op || src.operation || src.tool || "").replace(/^[a-z]+\./, "");
  const rawArgs = src.args || src.arguments || {};
  const args = {...rawArgs};
  const approvalId = src.approvalId || src.approval_id || rawArgs.approvalId || rawArgs.approval_id;
  ["action", "provider", "connector", "op", "operation", "tool", "approvalId", "approval_id", "tenantId", "userId"].forEach((k) => { delete args[k]; });
  if (approvalId) args.approvalId = approvalId;
  if (TOKENS.googleFamily(provider) && require("./crm-store.js").enabled()) {
    // All write routes, including aliases, must pass the same single-use gate.
    if (provider==="google") return {ok:false,error:"choose_google_service"};
    const readOps = {
      gmail:["read","search"], drive:["read","search","export"],
      calendar:["list","events","freebusy","free_busy"], contacts:["list"]
    };
    if (!readOps[provider].includes(op)) {
      return require("./google-actions.js").exec(ctx,provider,op,args);
    }
  }
  if (EXTRA.ids.includes(provider)) {
    if (op!=="list") return {ok:false,error:"unknown_op"};
    const auth=await TOKENS.ensureAccess(ctx,provider);
    if(!auth.ok)return {ok:false,error:auth.error};
    return EXTRA.read(provider,auth.access_token,args.q,deps.fetch);
  }
  if(provider==="contacts"){
    if (op!=="list") return {ok:false,error:"unknown_op"};
    const query=String(args.q||"").trim().slice(0,200);
    const base="https://people.googleapis.com/v1/people";
    const path=query ? ":searchContacts?readMask=names,emailAddresses,phoneNumbers&pageSize=20&query="+encodeURIComponent(query)
      : "/me/connections?personFields=names,emailAddresses,phoneNumbers&pageSize=20";
    if(query)await RT.authed(ctx,provider,base+":searchContacts?readMask=names&query=");
    const got=await RT.authed(ctx,provider,base+path);
    if(!got.ok)return got;
    const rows=query ? (got.json?.results||[]).map(r=>r.person) : (got.json?.connections||[]);
    return {ok:true,items:rows.map(r=>[r.names?.[0]?.displayName,r.phoneNumbers?.[0]?.value,r.emailAddresses?.[0]?.value].filter(Boolean).join(" · ")).filter(Boolean)};
  }
  const mod = PROVIDERS[provider];
  if (!Object.hasOwn(PROVIDERS,provider) || !mod) return { ok: false, error: "unknown_provider" };
  return mod.exec(ctx, op, args);
}

function envStatus() {
  return {
    google_suite: require("./crm-store.js").enabled(),
    google: !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    github_app: !!(process.env.GITHUB_APP_ID && process.env.GITHUB_PRIVATE_KEY),
    github_oauth: !!(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET),
    github_webhook: !!process.env.GITHUB_WEBHOOK_SECRET,
    notion: !!(process.env.NOTION_CLIENT_ID && process.env.NOTION_CLIENT_SECRET),
    oauth_secret: !!OAUTH.oauthSecret()
  };
}

// A successful empty result still confirms that this file search works.
// Never request names, document IDs or content for these tests.
async function checkDriveTypes(opts) {
  const types = {docs:"document",sheets:"spreadsheet",slides:"presentation"};
  const checks=await Promise.all(Object.entries(types).map(async ([app,type])=>{
    const mime="application/vnd.google-apps."+type;
    const q=new URLSearchParams({pageSize:"1",fields:"files(mimeType)",supportsAllDrives:"true",
      includeItemsFromAllDrives:"true",q:"trashed = false and mimeType = '"+mime+"'"});
    try {
      const response=await deps.fetch("https://www.googleapis.com/drive/v3/files?"+q,opts);
      const files=response.ok && (await response.json())?.files;
      return [app,Array.isArray(files) && files.every(file=>file?.mimeType===mime)];
    } catch {return [app,false]}
  }));
  return Object.fromEntries(checks);
}

// Extract only a public Google project number. Never follow or expose an
// upstream link, message, arbitrary number from prose, or OAuth client ID.
function disabledProject(provider, details, message) {
  const service={contacts:"people",gmail:"gmail",calendar:"calendar",drive:"drive"}[provider]+".googleapis.com";
  const numbers=new Set(), links=[];
  for(const detail of details){
    const meta=detail.metadata;
    if(detail.domain && detail.domain!=="googleapis.com")return;
    if(!meta)continue;
    if(meta.service!==undefined && meta.service!==service)return;
    if(meta.consumer!==undefined){
      const m=typeof meta.consumer==="string" && /^projects\/([1-9]\d{5,11})$/.exec(meta.consumer);
      if(!m || meta.service!==service)return;
      numbers.add(m[1]);
    }
    if(typeof meta.activationUrl==="string")links.push(meta.activationUrl);
  }
  if(typeof message==="string"){
    for(const m of message.matchAll(/(?:^|[\s("'])(https?:\/\/[^\s"'<>]+)/g)){
      links.push(m[1].replace(/[.,;:)]{1,2}$/,""));
    }
  }
  for(const link of links){
    const m=/^https:\/\/console\.(?:cloud|developers)\.google\.com\/apis\/(?:api\/([a-z0-9.-]+)\/overview|library\/([a-z0-9.-]+))\?project=([1-9]\d{5,11})$/.exec(link);
    if(!m)continue;
    if((m[1]||m[2])!==service)return;
    numbers.add(m[3]);
  }
  // Only the canonical web client format has a trusted numeric prefix.
  const client=/^([1-9]\d{5,11})-[a-z0-9]{32}\.apps\.googleusercontent\.com$/.exec(process.env.GOOGLE_CLIENT_ID||"");
  if(client && (numbers.size || !links.length))numbers.add(client[1]);
  if(numbers.size!==1)return;
  const [project]=numbers;
  // A number in free text may contradict the hint but can never supply it.
  if(typeof message==="string"){
    for(const m of message.matchAll(/\bproject(?: number)?\s+(\d+)\b/gi)){
      if(m[1]!==project)return;
    }
  }
  // A ten-digit string would be masked as a personal ID by the HTTP redactor.
  return project.length===10 ? Number(project) : project;
}

function googleProbeFailure(provider, status, error) {
  const disabled=Array.isArray(error?.details) ? error.details.filter(v=>v?.reason==="SERVICE_DISABLED") : [];
  if(disabled.length || (Array.isArray(error?.errors) && error.errors.some(v=>v?.reason==="accessNotConfigured"))){
    const result={ok:false,error:"api_disabled"};
    const project=disabledProject(provider,disabled,error.message);
    if(project)result.projectNumber=project;
    return result;
  }
  return {ok:false,error:status===403?"permission_denied":status===401?"refresh_failed":"probe_failed"};
}

// Bounded read-only checks share one deadline. No credentials or file data in replies.
async function probe(ctx, provider, supplied, options={}) {
  if (!RT.ctxOk(ctx)) return {ok:false,error:"tenant_user_required"};
  const checks = {
    contacts: ["https://people.googleapis.com/v1/people/me/connections?personFields=names&pageSize=1", "connections"],
    drive: ["https://www.googleapis.com/drive/v3/files?pageSize=1&fields=files(id)", "files"],
    calendar: ["https://www.googleapis.com/calendar/v3/calendars/primary/events?maxResults=1&fields=items(id)", "items"],
    gmail: ["https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=1&fields=resultSizeEstimate", "resultSizeEstimate"],
    github: ["https://api.github.com/user/repos?per_page=1", null],
    notion: ["https://api.notion.com/v1/search", "results"]
  };
  if (!Object.hasOwn(checks,provider) && !EXTRA.ids.includes(provider)) return {ok:false,error:"unknown_provider"};
  syncDeps();
  const auth = supplied ? {ok:true,access_token:supplied} : await TOKENS.ensureAccess(ctx,provider);
  if (!auth.ok) return {ok:false,error:auth.error};
  if (EXTRA.ids.includes(provider)) {
    const result=await EXTRA.read(provider,auth.access_token,"",deps.fetch,true);
    return result.ok?{ok:true,provider,verified:true}:result;
  }
  const [url,field]=checks[provider];
  const headers = {Authorization:"Bearer "+auth.access_token,Accept:"application/json","User-Agent":"Ted-Dot"};
  const opts={headers,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(9000)};
  if (provider==="notion") {
    headers["Notion-Version"]=NOTION.NOTION_VERSION;
    headers["Content-Type"]="application/json";
    opts.method="POST";
    opts.body=JSON.stringify({page_size:1});
  }
  const r=await deps.fetch(url,opts);
  const j=await r.json().catch(()=>null);
  if (!r.ok && TOKENS.googleFamily(provider)) {
    return googleProbeFailure(provider,r.status,j?.error);
  }
  if (!r.ok) return {ok:false,error:"probe_failed"};
  const valid = provider==="contacts" ? !!j && (Array.isArray(j.connections) || j.totalPeople===0 || j.totalItems===0) : provider==="gmail" ? Number.isFinite(j?.[field]) : Array.isArray(field ? j?.[field] : j);
  if(!valid)return {ok:false,error:"probe_failed"};
  const result={ok:true,provider,verified:true};
  if(provider==="drive" && options.includeDriveTypes===true)result.driveTypes=await checkDriveTypes(opts);
  return result;
}

async function connectToken(ctx,provider,token) {
  if (!EXTRA.valid(provider,token) && (typeof token!=="string" || !["github","notion"].includes(provider) ||
      !/^[a-zA-Z0-9._-]{20,1024}$/.test(token) ||
      !(provider==="github" ? /^github_pat_/.test(token) : /^(ntn_|secret_)/.test(token)))) {
    return {ok:false,error:"invalid_key"};
  }
  if (!require("./crm-store.js").enabled())return {ok:false,error:"storage_unavailable"};
  const checked=await probe(ctx,provider,token);
  if(!checked.ok)return checked;
  const saved=await TOKENS.putTokens(ctx,provider,{
    access_token:token, personal:true, non_expiring:true,read_only:true
  });
  return saved.ok ? checked : {ok:false,error:"storage_failed"};
}

async function listConnectors(ctx) {
  return {
    ok: true,
    env: envStatus(),
    connected: await TOKENS.listPublic(ctx),
    tools: TOOLS.concat([...EXTRA.ids,"contacts"].map(provider=>({provider,op:"list",readOnly:true,name:provider+".list"}))).map((t) => ({ name: t.name, provider: t.provider, op: t.op, readOnly: t.readOnly }))
  };
}

async function registerGateway(ctx) {
  if (!RT.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const installed = [];
  const groups = {};
  TOOLS.forEach((t) => {
    if (!groups[t.provider]) groups[t.provider] = [];
    groups[t.provider].push({
      name: t.name,
      description: t.provider + " " + t.op,
      readOnly: t.readOnly,
      scope: t.readOnly ? "read" : "write",
      inputSchema: { type: "object" },
      annotations: { readOnlyHint: t.readOnly }
    });
  });
  for (const provider of Object.keys(groups)) {
    const rec = await GW.registerMcpServer(ctx, {
      id: undefined,
      name: "core-" + provider,
      provider,
      transport: "memory",
      tools: groups[provider],
      memoryCall: async (params) => {
        const name = params && params.name;
        const tool = TOOLS.find((t) => t.name === name);
        if (!tool) return { content: [{ type: "text", text: "unknown_tool" }], isError: true };
        const out = await exec(ctx, { provider: tool.provider, op: tool.op, args: (params && params.arguments) || {}, approvalId: params && params.arguments && params.arguments.approvalId });
        return { content: [{ type: "text", text: JSON.stringify(RT.SAFETY.redact(out)) }], isError: !out.ok };
      }
    });
    installed.push(rec.server || rec);
  }
  return { ok: true, installed };
}

async function startOAuth(ctx, input) {
  return GW.startConnectorOAuth(ctx, input);
}

async function finishOAuth(ctx, input) {
  const done = await GW.finishOAuth(ctx, input);
  return done;
}

async function revoke(ctx, provider) {
  return TOKENS.revoke(ctx, provider);
}

module.exports = {
  deps,
  PROVIDERS,
  TOOLS,
  resetConnectors,
  rememberGatewayTokens,
  exec,
  listConnectors,
  probe, connectToken,
  registerGateway,
  startOAuth,
  finishOAuth,
  revoke,
  envStatus,
  verifyWebhook: GITHUB.verifyWebhook,
  tokens: TOKENS,
  gmail: GMAIL,
  calendar: CALENDAR,
  drive: DRIVE,
  github: GITHUB,
  notion: NOTION
};
