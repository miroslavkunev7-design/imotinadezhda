// Offline integration of both CRM HTTP handlers, Google OAuth and encrypted storage.
// Run with node --test tests/ted-google-suite.cjs. No user credentials or network.
"use strict";
const { test, beforeEach, afterEach, after } = require("node:test");
const assert = require("node:assert/strict");
const {createHash} = require("node:crypto");
const realFetch=global.fetch, realNow=Date.now;
for (const key of ["SUPABASE_URL","ND_SUPABASE_URL","DATABASE_URL","TED_CONNECTORS_PG_DB",
  "TED_RUNTIME_PG_DB","TED_GATEWAY_PG_DB","TED_SAFETY_PG_DB","TED_OAUTH_REDIRECT","TED_CONNECTORS_REDIRECT",
  "TED_CONNECTORS_REDIRECT_BASE","TED_OAUTH_CLIENT_SECRET"]) delete process.env[key];
Object.assign(process.env, {
  ND_CRM_USE_SITE_CONFIG:"1", VERCEL_ENV:"production", GOOGLE_CLIENT_ID:"fixture.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET:"secret-fixture-client", CONNECTORS_SECRET:"secret-fixture-key",
  SUPABASE_SERVICE_ROLE_KEY:"secret-fixture-role", TED_RATE_TOOLS:"120"
});
const SB=require("../api/_supabase-env.js");
SB.url=()=>"https://crm.invalid";
SB.anon=()=>"fixture-anon";
const gateway=require("../api/_gateway-http.js");
const connectors=require("../api/_connectors-http.js");
const core=require("../packages/connectors/index.js");
const oauth=require("../packages/tools/oauth.js");
const prefix="https://www.googleapis.com/auth/";
const allScopes=["drive","gmail.readonly","gmail.compose","calendar.events","calendar.freebusy","contacts.readonly"];
const ops={drive:["search","read","upload","rename"], gmail:["search","read","create_draft","send"],
  calendar:["list","freebusy","create","update"], contacts:["list"]};
const users={
  owner:["broker1","agency1","owner"], peer:["broker2","agency1","member"],
  remote:["broker1","agency2","member"], staff:["staff1"], outsider:["guest1"]
};
const responses={
  "https://www.googleapis.com/drive/v3/files":{files:[{id:"private-fixture"}]},
  "https://www.googleapis.com/calendar/v3/calendars/primary/events":{items:[{id:"private-fixture"}]},
  "https://gmail.googleapis.com/gmail/v1/users/me/messages":{resultSizeEstimate:0},
  "https://people.googleapis.com/v1/people/me/connections":{totalPeople:0}
};
const secrets=/secret-fixture|private-fixture|code_verifier|access_token|refresh_token|client_secret/;
const db=new Map(), codes=new Map(), failures=[], revoked=[], reads=[];
const tables=[], driveQueries=[];
let now, refreshes, exchanges, failure, storageError, refreshedScope, failedDriveType;
beforeEach(()=>{
  now=realNow();
  Date.now=()=>now;
  db.clear(); codes.clear();
  failures.length=revoked.length=reads.length=refreshes=exchanges=0;
  failure=null; storageError=false; refreshedScope=undefined; tables.length=0;
  driveQueries.length=0; failedDriveType=null;
  core.resetConnectors();
  oauth.resetOAuth();
});
afterEach(()=>{ Date.now=realNow; delete process.env.SUPABASE_URL; assert.deepEqual(failures,[]); });
after(()=>{ global.fetch=realFetch; });
function crmRequest(url, method, headers, body) {
  const q=url.searchParams;
  const session=headers.get("authorization")?.slice(7);
  const [id,tenant,role]=users[session]||[];
  if (url.pathname==="/auth/v1/user") return id?Response.json({id}):Response.json({},{status:401});
  if (url.pathname==="/rest/v1/tenant_members") {
    assert.equal(q.get("user_id"),"eq."+id);
    return Response.json(role?[{tenant_id:tenant,role}]:[]);
  }
  if (url.pathname==="/rest/v1/rpc/nd_is_staff") return Response.json(session==="staff");
  assert.equal(session,process.env.SUPABASE_SERVICE_ROLE_KEY);
  assert.equal(headers.get("apikey"),process.env.SUPABASE_SERVICE_ROLE_KEY);
  tables.push(method+" "+url.pathname);
  if (["/rest/v1/oauth_consumed_nonces","/rest/v1/auto_review_rules","/rest/v1/audit_logs"].includes(url.pathname)) {
    if (method==="POST") assert.match(headers.get("content-type"),/application\/json/);
    return Response.json([]);
  }
  assert.equal(url.pathname,"/rest/v1/nd_secrets");
  assert.doesNotMatch(body||"",secrets);
  if (method==="POST") {
    if (storageError) return Response.json([],{status:503});
    const row=JSON.parse(body);
    assert.equal(q.get("on_conflict"),"key");
    db.set(row.key,row);
    return Response.json([row]);
  }
  if (method==="PATCH") {
    const row=db.get(q.get("key").slice(3));
    if (!row || q.get("value->>id")!=="eq."+row.value.id || q.get("value->>exp")!=="eq."+row.value.exp)
      return Response.json([]);
    row.value=JSON.parse(body).value;
    return Response.json([row]);
  }
  assert.ok(method==="GET" || method==="DELETE");
  const names=q.get("key").slice(4,-1).split(",");
  const rows=names.map(n=>db.get(n)).filter(Boolean);
  if (method==="DELETE") for (const row of rows) db.delete(row.key);
  return Response.json(rows);
}
global.fetch=async (target,init={})=>{
  try {
    const url=new URL(target), headers=new Headers(init.headers), method=init.method||"GET";
    if (url.origin===SB.url()) return crmRequest(url,method,headers,init.body);
    const form=new URLSearchParams(init.body);
    if (url.href==="https://oauth2.googleapis.com/token") {
      assert.equal(method,"POST");
      assert.equal(form.get("client_id"),process.env.GOOGLE_CLIENT_ID);
      assert.equal(form.get("client_secret"),process.env.GOOGLE_CLIENT_SECRET);
      if (form.get("grant_type")==="refresh_token") {
        assert.match(form.get("refresh_token"),/^secret-fixture-refresh/);
        refreshes++;
        return Response.json({access_token:"secret-fixture-rotated",expires_in:3600,scope:refreshedScope});
      }
      assert.equal(form.get("grant_type"),"authorization_code");
      const item=codes.get(form.get("code"));
      assert.ok(item);
      assert.equal(form.get("redirect_uri"),item.redirect_uri);
      assert.equal(createHash("sha256").update(form.get("code_verifier")).digest("base64url"),item.code_challenge);
      exchanges++;
      return Response.json({access_token:"secret-fixture-access-"+exchanges,
        refresh_token:item.offline?"secret-fixture-refresh-"+exchanges:undefined,
        scope:item.grant.map(s=>prefix+s).join(" "), expires_in:3600});
    }
    if (url.href==="https://oauth2.googleapis.com/revoke") {
      assert.equal(method,"POST");
      revoked.push(form.get("token"));
      return Response.json({});
    }
    const result=responses[url.origin+url.pathname];
    assert.ok(result,"Unexpected outbound request");
    assert.equal(method,"GET");
    assert.equal(init.redirect,"error");
    assert.equal(init.cache,"no-store");
    assert.match(headers.get("authorization"),/^Bearer secret-fixture-(access|rotated)/);
    reads.push(headers.get("authorization"));
    if(url.pathname==="/drive/v3/files" && url.searchParams.has("q")) {
      const params=url.searchParams;
      assert.equal(params.get("pageSize"),"1");
      assert.equal(params.get("fields"),"files(mimeType)");
      const mime=params.get("q").match(/\bmimeType\s*=\s*'application\/vnd\.google-apps\.(document|spreadsheet|presentation)'/);
      assert.ok(mime);
      driveQueries.push(mime[1]);
      if(mime[1]===failedDriveType) return Response.json({error:{message:"private-fixture"}},{status:403});
      return Response.json({files:[]});
    }
    return failure?Response.json({error:failure},{status:403}):Response.json(result);
  } catch(e) {failures.push(e.message); throw e;}
};
async function request(action,body={},session="owner",cookie="",method="POST",params={}) {
  const url="/api/tools?"+new URLSearchParams({action,...params});
  const req={method,url,body,readable:false,headers:{cookie}};
  if (session) req.headers.authorization="Bearer "+session;
  const res={headers:{},setHeader(k,v){this.headers[k]=v},end(raw){this.body=raw?JSON.parse(raw):null}};
  await (gateway.matchesToolsAction(req)?gateway:connectors).handle(req,res);
  assert.equal(res.headers["Cache-Control"],"no-store");
  assert.doesNotMatch(JSON.stringify(res),secrets);
  return res;
}
async function start(provider="google",session="owner") {
  const {body}=await request("oauth_start",{provider,mode:"dot",redirect_uri:"https://other.invalid/",userId:"forged"},session);
  assert.equal(body.ok,true);
  const url=new URL(body.authorizeUrl), q=url.searchParams;
  assert.equal(url.origin+url.pathname,"https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(q.get("state"),body.state);
  assert.equal(q.get("code_challenge_method"),"S256");
  assert.equal(q.get("code_challenge"),body.code_challenge);
  assert.equal(q.get("redirect_uri"),"https://imotinadezhda.bg/api/tools?action=oauth_callback");
  assert.equal(q.get("access_type"),"offline");
  if (provider==="google") {
    assert.deepEqual(q.get("scope").split(" ").sort(),allScopes.map(s=>prefix+s).sort());
    assert.match(q.get("prompt"),/consent/);
    assert.notEqual(q.get("include_granted_scopes"),"true");
  } else assert.equal(q.get("scope"),prefix+(provider==="calendar"?"calendar.events":provider)+".readonly");
  return body;
}
async function returned(auth,grant=allScopes,offline=true) {
  const code="secret-fixture-code-"+codes.size;
  codes.set(code,{...auth,grant,offline});
  const res=await request("oauth_callback",{},null,"","GET",{state:auth.state,code});
  assert.equal(res.statusCode,303);
  assert.equal(res.headers.Location,"/mobile/crm/crm-nachalo.html#ted-plugins-return");
  assert.equal(res.headers["Referrer-Policy"],"no-referrer");
  const cookie=res.headers["Set-Cookie"];
  assert.match(cookie,/^__Host-ted-oauth=.+; Max-Age=180; Path=\/; Secure; HttpOnly; SameSite=Lax/);
  return cookie.split(";")[0];
}
async function complete(auth,cookie,session="owner") {
  const res=await request("oauth_callback",{state:auth.state,code:"ignore-user-code"},session,cookie);
  assert.match(res.headers["Set-Cookie"],/Max-Age=0/);
  return res.body;
}
async function connect(provider="google",grant=allScopes,offline=true,session="owner") {
  const auth=await start(provider,session);
  const cookie=await returned(auth,grant,offline);
  oauth.resetOAuth(); // simulate a different warm serverless instance
  return complete(auth,cookie,session);
}
async function list(session="owner") {
  const {body}=await request("core_connectors",{tenantId:"agency1",userId:"broker1"},session);
  assert.equal(body.ok,true);
  assert.equal(body.env.google_suite,true);
  return Object.fromEntries(body.connected.map(v=>[v.provider,v]));
}
const probe=async (provider,session="owner")=>(await request("connector_probe",{provider},session)).body;
test("Authentication and staff or tenant membership are required",async()=>{
  for (const session of [null,"expired","outsider"]) {
    assert.equal((await request("oauth_start",{provider:"google",mode:"dot"},session)).statusCode,401);
    assert.equal((await request("core_connectors",{},session)).statusCode,401);
  }
  assert.equal((await connect("google",allScopes,true,"staff")).ok,true);
  assert.deepEqual(await list(),{});
  assert.ok((await list("staff")).drive);
  assert.equal((await request("connector_exec",{},"owner","","GET")).statusCode,405);
});
test("Cookie and state are single-use, bound to user, tenant and login",async()=>{
  const auth=await start(), cookie=await returned(auth);
  for (const session of ["peer","remote"])
    assert.equal((await complete(auth,cookie,session)).error,"invalid_return");
  assert.equal((await complete(auth,"")).error,"invalid_return");
  assert.equal((await complete(await start(),cookie)).error,"invalid_return");
  assert.equal(exchanges,0);
  assert.equal((await complete(auth,cookie)).ok,true);
  assert.equal((await complete(auth,cookie)).ok,false);
  assert.equal(exchanges,1);
  assert.deepEqual(await list("peer"),{});
  assert.deepEqual(await list("remote"),{});
  assert.equal((await probe("drive","peer")).error,"not_connected");
  assert.equal(reads.length,0);
});
test("Declined, invalid, expired or unusable consent never creates a connection",async()=>{
  const auth=await start();
  const cancel=await request("oauth_callback",{},null,"","GET",{state:auth.state,error:"access_denied"});
  assert.match(cancel.headers.Location,/#ted-plugins-cancel$/);
  assert.match(cancel.headers["Set-Cookie"],/Max-Age=0/);
  assert.equal((await request("oauth_callback",{},null,"","GET",{state:"invalid"})).statusCode,400);
  const cookie=await returned(auth);
  now+=181000;
  assert.equal((await complete(auth,cookie)).error,"invalid_return");
  assert.equal(exchanges,0);
  assert.equal((await connect("google",[])).error,"google_permissions_missing");
  storageError=true;
  assert.equal((await connect()).error,"storage_failed");
  assert.equal(db.size,0);
  assert.deepEqual(await list(),{});
});
test("One encrypted grant, correct service capabilities, independent probes and API errors",async()=>{
  const result=await connect();
  assert.equal(result.ok,true);
  assert.equal(result.offline,true);
  assert.deepEqual(result.granted,Object.keys(ops));
  assert.equal(db.size,1);
  const linked=await list();
  for (const [service,actions] of Object.entries(ops)) {
    const row=linked[service];
    assert.equal(row.connector_id,result.connector_id);
    assert.equal(row.suite,true);
    assert.deepEqual(row.actions,actions);
    assert.deepEqual(row.scopes,allScopes.filter(s=>s.split(".")[0]===service).map(s=>prefix+s));
    assert.deepEqual(await probe(service),{ok:true,provider:service,verified:true});
  }
  assert.equal(reads.length,4);
  failure={details:[{reason:"SERVICE_DISABLED"}],message:"private-fixture"};
  assert.equal((await probe("contacts")).error,"api_disabled");
  failure={errors:[{reason:"accessNotConfigured"}]};
  assert.equal((await probe("drive")).error,"api_disabled");
  failure={message:"private-fixture"};
  assert.equal((await probe("calendar")).error,"permission_denied");
});
test("Drive checks each editor only when requested, accepting empty lists and isolating failures",async()=>{
  assert.equal((await connect()).ok,true);
  const basic={ok:true,provider:"drive",verified:true};
  assert.deepEqual(await probe("drive"),basic);
  assert.equal(reads.length,1);
  assert.deepEqual(driveQueries,[]);
  for (const fail of [null,"spreadsheet"]) {
    failedDriveType=fail;
    driveQueries.length=0;
    const before=reads.length;
    const {body}=await request("connector_probe",{provider:"drive",includeDriveTypes:true});
    assert.deepEqual(body,{...basic,driveTypes:{docs:true,sheets:!fail,slides:true}});
    assert.deepEqual(driveQueries.sort(),["document","presentation","spreadsheet"]);
    assert.equal(reads.length-before,4);
  }
});
test("Disabled People API exposes only a validated project number for the matching service",async()=>{
  assert.equal((await connect()).ok,true);
  const disabled={ok:false,error:"api_disabled"};
  const metadata={service:"people.googleapis.com",consumer:"projects/123456789012",
    activationUrl:"https://example.invalid/private-fixture",serviceTitle:"private-fixture"};
  const detail={reason:"SERVICE_DISABLED",domain:"googleapis.com",metadata};
  failure={message:"private-fixture",details:[{reason:"OTHER"},detail]};
  assert.deepEqual(await probe("contacts"),{...disabled,projectNumber:"123456789012"});
  for (const invalid of [
    {service:"gmail.googleapis.com"},
    {consumer:"projects/123456789012&extra=1"},
    {consumer:"projects/not-a-number"},
    {consumer:"123456789012"},
    {consumer:null}
  ]) {
    failure={details:[{...detail,metadata:{...metadata,...invalid}}]};
    assert.deepEqual(await probe("contacts"),disabled);
  }
  failure={errors:[{reason:"accessNotConfigured"}],message:"private-fixture"};
  assert.deepEqual(await probe("contacts"),disabled);
});
test("Disabled API links and web client fallback are service-specific, unambiguous and safe over HTTP",async t=>{
  const previous=process.env.GOOGLE_CLIENT_ID;
  t.after(()=>{process.env.GOOGLE_CLIENT_ID=previous});
  assert.equal((await connect()).ok,true);
  const disabled={ok:false,error:"api_disabled"};
  const service="people.googleapis.com", project="1234567890";
  const expected={...disabled,projectNumber:Number(project)};
  const activationUrl="https://console.developers.google.com/apis/api/"+service+"/overview?project="+project;
  const library="https://console.cloud.google.com/apis/library/"+service+"?project="+project;
  const details=metadata=>[{reason:"SERVICE_DISABLED",domain:"googleapis.com",metadata}];
  const legacy=message=>({errors:[{reason:"accessNotConfigured"}],message});
  for(const payload of [
    {details:details({service,consumer:"projects/"+project})},
    {details:details({service,activationUrl})},
    {details:details({activationUrl:library})},
    legacy("private-fixture Enable it by visiting "+activationUrl+" then retry."),
    legacy("Enable the API ("+library+").")
  ]){
    failure=payload;
    assert.deepEqual(await probe("contacts"),expected);
  }
  for(const link of [
    activationUrl.replace("https:","http:"),library.replace(".com/",".com.example.invalid/"),
    library.replace(service,"gmail.googleapis.com"),library+"&project=9876543210",
    library+"#private-fixture",library.replace(project,"0"+project),
    "https://example.invalid/?url="+library
  ]){
    failure=legacy("Enable "+link);
    assert.deepEqual(await probe("contacts"),disabled);
  }
  const client=project+"-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com";
  failure=legacy("private-fixture project 9876543210");
  assert.deepEqual(await probe("contacts"),disabled);
  process.env.GOOGLE_CLIENT_ID=client+".example.invalid";
  assert.deepEqual(await probe("contacts"),disabled);
  process.env.GOOGLE_CLIENT_ID=client;
  failure=legacy("private-fixture");
  assert.deepEqual(await probe("contacts"),expected);
  failure={details:details({service})};
  assert.deepEqual(await probe("contacts"),expected);
  for(const payload of [
    {details:details({service,consumer:"projects/9876543210",activationUrl})},
    {details:details({service:"gmail.googleapis.com"})},
    {details:details({service,activationUrl}),message:library.replace(project,"9876543210")},
    legacy("API has not been used in project 9876543210"),
    legacy(library.replace(project,"9876543210"))
  ]){
    failure=payload;
    assert.deepEqual(await probe("contacts"),disabled);
  }
  failure={message:library};
  assert.deepEqual(await probe("contacts"),{ok:false,error:"permission_denied"});
});
test("Partial consent grants only available actions, revoking one Google service revokes this user's bundle",async()=>{
  const result=await connect("google",["gmail.readonly","calendar.events"],false);
  assert.equal(result.offline,false);
  assert.deepEqual(result.granted,["gmail","calendar"]);
  const linked=await list();
  assert.deepEqual(Object.keys(linked),["gmail","calendar"]);
  assert.deepEqual(linked.gmail.actions,["search","read"]);
  assert.deepEqual(linked.calendar.actions,["list","create","update"]);
  assert.equal((await probe("drive")).error,"not_connected");
  assert.equal(reads.length,0);
  assert.equal((await connect("google",allScopes,true,"peer")).ok,true);
  assert.equal((await request("oauth_revoke",{provider:"gmail"})).body.ok,true);
  assert.deepEqual(await list(),{});
  assert.equal(revoked.length,1);
  assert.match(revoked[0],/^secret-fixture-access/);
  assert.ok((await list("peer")).gmail);
});
test("Separate read-only login survives suite refresh and changes no other service",async()=>{
  const suite=await connect();
  now+=120000;
  const personal=await connect("drive",["drive.readonly"]);
  assert.equal(personal.ok,true);
  assert.equal(db.size,2);
  now+=3481000;
  const results=await Promise.all(["calendar","contacts","gmail"].map(p=>probe(p)));
  assert.ok(results.every(v=>v.verified));
  assert.equal(refreshes,1);
  assert.ok(reads.every(v=>v==="Bearer secret-fixture-rotated"));
  const linked=await list();
  assert.equal(linked.drive.suite,false);
  assert.equal(linked.drive.connector_id,personal.connector_id);
  assert.deepEqual(linked.drive.actions,["search","read"]);
  assert.equal(linked.gmail.connector_id,suite.connector_id);
  assert.deepEqual(linked.gmail.actions,ops.gmail);
  assert.ok((await probe("drive")).verified);
  assert.equal(reads.at(-1),"Bearer secret-fixture-access-2");
  assert.equal((await request("oauth_revoke",{provider:"drive"})).body.ok,true);
  assert.equal(revoked.length,2);
  assert.equal(db.size,0);
  assert.deepEqual(await list(),{});
});
test("Refresh honors narrowed grants and drops stale write access",async()=>{
  const suite=await connect();
  now+=3601000;
  refreshedScope=prefix+"gmail.readonly";
  const updated=await core.tokens.ensureAccess({userId:"broker1",tenantId:"agency1"},"gmail");
  assert.equal(updated.ok,true);
  assert.deepEqual(updated.scopes,[refreshedScope]);
  const linked=await list();
  assert.deepEqual(Object.keys(linked),["gmail"]);
  assert.deepEqual(linked.gmail.actions,["search","read"]);
  assert.equal(linked.gmail.connector_id,suite.connector_id);
  assert.equal((await probe("calendar")).error,"not_connected");
  assert.equal(reads.length,0);
});
test("CRM storage, OAuth nonces, rules and audit use the site host even with a separate worker URL",async()=>{
  process.env.SUPABASE_URL="https://worker.invalid";
  const safety=require("../packages/safety/index.js");
  const ctx={tenantId:"00000000-0000-4000-8000-000000000001",userId:"00000000-0000-4000-8000-000000000002"};
  const result=await connect();
  assert.equal(result.ok,true);
  await safety.classify({ctx,tool:"gmail.send",args:{}});
  await safety.audit(ctx,{action:"google_action",target:"gmail.send",decision:"ask"});
  for(const entry of ["GET /rest/v1/oauth_consumed_nonces","POST /rest/v1/oauth_consumed_nonces",
      "POST /rest/v1/nd_secrets","GET /rest/v1/auto_review_rules","POST /rest/v1/audit_logs"]) {
    assert.ok(tables.includes(entry),entry);
  }
});

test("Partial group consent cannot silently fall back to an older individual login",async()=>{
  await connect("drive",["drive.readonly"]);
  now+=20000;
  await connect("google",["gmail.readonly"]);
  assert.deepEqual(Object.keys(await list()),["gmail"]);
  assert.equal((await probe("drive")).error,"not_connected");
  assert.equal(reads.length,0);
});
