// Local regression tests. No real user, Google account, database or credentials.
"use strict";
const {test,beforeEach,afterEach} = require("node:test");
const assert = require("node:assert/strict");
process.env.ND_CRM_USE_SITE_CONFIG = "1";
process.env.CONNECTORS_SECRET = "test-only-signing-secret";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only-service-role";
const SB = require("../api/_supabase-env.js");
SB.url = () => "https://db.invalid";
const RT = require("../packages/connectors/runtime.js");
const {exec} = require("../packages/connectors/google-actions.js");
const ctx = {tenantId:"agency-A",userId:"broker-A"};
const mail = {to:"client@example.invalid",subject:"Уточнение за оглед",body:"Здравейте, потвърждавам огледа."};
const file = {id:"file_01",name:"Описание.txt"};
const event = {summary:"Оглед",start:{dateTime:"2027-01-02T09:00:00Z"},end:{dateTime:"2027-01-02T10:00:00Z"},location:"Шумен"};
const rows = new Map(), writes = [], errors = [];
let auth, googleResult;
const realNow = Date.now;
beforeEach(()=>{
  rows.clear(); writes.length=errors.length=0;
  RT.SAFETY.resetSafety();
  auth = {ok:true, connector_id:"connection-A", access_token:"fake-google-token", read_only:false,
    scopes:["drive","gmail.compose","gmail.readonly","calendar.events","calendar.freebusy"].map(s=>"https://www.googleapis.com/auth/"+s)};
  googleResult = () => Response.json({id:"result01",name:file.name,summary:event.summary});
});
afterEach(()=>{
  Date.now=realNow;
  assert.deepEqual(errors,[]);
});
const ensureAccess = RT.TOKENS.ensureAccess;
RT.TOKENS.ensureAccess = async () => ({...auth});
globalThis.fetch = async () => {errors.push("Unmocked network request"); throw Error("offline")};
RT.deps.fetch = async (target,init) => {
  try {
    const url=new URL(target), q=url.searchParams, headers=new Headers(init.headers);
    if(url.origin==="https://db.invalid"){
      assert.equal(url.pathname,"/rest/v1/nd_secrets");
      assert.equal(headers.get("authorization"),"Bearer test-only-service-role");
      assert.match(headers.get("prefer"),/return=representation/);
      if(init.method==="GET"){
        const keys=q.get("key").slice(4,-1).split(",");
        return Response.json(keys.map(k=>rows.get(k)).filter(Boolean));
      }
      if(init.method==="POST"){
        assert.equal(q.get("on_conflict"),"key");
        assert.match(headers.get("prefer"),/resolution=merge-duplicates/);
        const row=JSON.parse(init.body);
        assert.ok(row.key && row.value.id && row.value.exp);
        assert.ok(row.key.endsWith(":pending") ? row.value.digest : row.value.enc);
        assert.ok(!init.body.includes(mail.to) && !init.body.includes(mail.body) && !init.body.includes(auth.access_token));
        rows.set(row.key,row);
        return Response.json([row]);
      }
      assert.equal(init.method,"DELETE");
      const key=q.get("key").slice(3);
      assert.equal(q.get("key"),"eq."+key);
      const row=rows.get(key);
      // Emulate atomic PostgREST conditional DELETE, including concurrent callers.
      if(!row || q.get("value->>id")!=="eq."+row.value.id || q.get("value->>digest")!=="eq."+row.value.digest)
        return Response.json([]);
      rows.delete(key);
      return Response.json([row]);
    }
    assert.ok(["https://www.googleapis.com","https://gmail.googleapis.com"].includes(url.origin));
    assert.equal(headers.get("authorization"),"Bearer fake-google-token");
    assert.ok(["POST","PATCH"].includes(init.method));
    writes.push({url,headers,method:init.method,body:init.body});
  } catch(e) {errors.push(e.message); throw e}
  return googleResult();
};
async function preview(provider,op,args){
  const n=writes.length;
  const r=await exec(ctx,provider,op,{...args});
  assert.equal(r.ok,false);
  assert.equal(r.error,"approval_required");
  assert.equal(r.needs_approval,true);
  assert.ok(r.approval.id);
  assert.equal(writes.length,n);
  return (changes={},who=ctx)=>exec(who,provider,op,{...args,approvalId:r.approval.id,decision:"approve",...changes});
}

for(const op of ["create_draft","send"]){
  test("Gmail "+op+" uses the approved Bulgarian text and correct endpoint",async()=>{
    const approve=await preview("gmail",op,mail);
    const out=await approve();
    assert.equal(out.ok,true);
    const draft=op==="create_draft";
    if(draft)assert.ok(out.draft_id);
    else assert.ok(out.sent && out.id);
    assert.equal(writes.length,1);
    const req=writes[0];
    assert.equal(req.method,"POST");
    assert.equal(req.url.pathname,"/gmail/v1/users/me/"+(draft?"drafts":"messages/send"));
    const data=JSON.parse(req.body);
    const raw=Buffer.from((draft?data.message:data).raw,"base64url").toString("utf8");
    const [headers,body]=raw.split("\r\n\r\n");
    assert.ok(headers.includes("To: "+mail.to));
    assert.match(headers,/Content-Transfer-Encoding: base64/i);
    const words=[...headers.matchAll(/=\?utf-8\?b\?([^?]+)\?=/gi)];
    assert.equal(words.map(m=>Buffer.from(m[1],"base64").toString()).join(""),mail.subject);
    assert.equal(Buffer.from(body,"base64").toString(),mail.body);
  });
}
test("Calendar create and partial update preserve omitted fields",async()=>{
  const create=await preview("calendar","create",event);
  assert.ok((await create()).event.id);
  assert.equal(writes[0].method,"POST");
  assert.equal(writes[0].url.pathname,"/calendar/v3/calendars/primary/events");
  assert.deepEqual(JSON.parse(writes[0].body),event);
  const update=await preview("calendar","update",{id:"event01",summary:"Променен час"});
  assert.ok((await update()).event.id);
  assert.equal(writes[1].method,"PATCH");
  assert.equal(writes[1].url.pathname,"/calendar/v3/calendars/primary/events/event01");
  assert.deepEqual(JSON.parse(writes[1].body),{summary:"Променен час"});
});
test("Drive upload retains binary bytes, parent and name",async()=>{
  const bytes=Buffer.from([0,13,10,128,255,1,2,3]);
  const approve=await preview("drive","upload",{name:"Архив.bin",parents:["folder_1"],contentBase64:bytes.toString("base64"),mimeType:"application/octet-stream"});
  assert.ok((await approve()).file.id);
  const req=writes[0];
  assert.equal(req.url.pathname,"/upload/drive/v3/files");
  assert.equal(req.url.searchParams.get("uploadType"),"multipart");
  assert.match(req.headers.get("content-type"),/^multipart\/related;\s*boundary=/);
  const body=Buffer.from(req.body);
  assert.ok(body.includes("Архив.bin") && body.includes("folder_1"));
  assert.ok(body.includes(Buffer.concat([Buffer.from("\r\n\r\n"),bytes,Buffer.from("\r\n--")])));
});
test("Drive text upload and rename",async()=>{
  const upload=await preview("drive","upload",{name:file.name,content:"Бележка",mimeType:"text/plain"});
  assert.ok((await upload()).file.id);
  assert.ok(Buffer.from(writes[0].body).includes("Бележка"));
  const rename=await preview("drive","rename",file);
  assert.ok((await rename()).file.id);
  assert.equal(writes[1].method,"PATCH");
  assert.equal(writes[1].url.pathname,"/drive/v3/files/"+file.id);
  assert.deepEqual(JSON.parse(writes[1].body),{name:file.name});
});
test("Denial consumes approval and never sends",async()=>{
  const decide=await preview("gmail","send",mail);
  assert.ok((await decide({decision:"reject"})).rejected);
  assert.equal((await decide()).ok,false);
  assert.equal(writes.length,0);
});
test("Each approval is bound to the exact action, payload, tenant, broker and connector",async()=>{
  const confirm=await preview("gmail","send",mail);
  const {id:approvalId}=rows.values().next().value.value;
  assert.equal((await exec(ctx,"gmail","create_draft",{...mail,approvalId,decision:"approve"})).ok,false);
  for(const arg of [{to:"other@example.invalid"},{body:"changed"},{subject:"Различно"},{decision:"yes"},{decision:undefined}]){
    assert.equal((await confirm(arg)).ok,false);
  }
  assert.equal((await confirm({},{...ctx,tenantId:"agency-B"})).ok,false);
  assert.equal((await confirm({},{...ctx,userId:"broker-B"})).ok,false);
  auth.connector_id="connection-B";
  assert.equal((await confirm()).ok,false);
  assert.equal(writes.length,0);
});
test("Only the latest unexpired approval is usable",async()=>{
  const first=await preview("drive","rename",file);
  const second=await preview("drive","rename",file);
  assert.equal(rows.size,1);
  assert.equal((await first()).ok,false);
  Date.now=()=>realNow()+11*60*1000;
  assert.equal((await second()).ok,false);
  assert.equal(writes.length,0);
});
test("Concurrent approvals and replay can issue at most one write",async()=>{
  const approve=await preview("gmail","send",mail);
  const results=await Promise.all([approve(),approve()]);
  assert.equal(results.filter(r=>r.ok).length,1);
  assert.equal((await approve()).ok,false);
  assert.equal(writes.length,1);
});
test("A missing Google response or ID never triggers an automatic retry",async()=>{
  const first=await preview("gmail","send",mail);
  googleResult=()=>Response.json({});
  assert.equal((await first()).ok,false);
  assert.equal((await first()).ok,false);
  const approve=await preview("gmail","send",mail);
  googleResult=()=>{throw Error("timeout")};
  assert.equal((await approve()).ok,false);
  assert.equal((await approve()).ok,false);
  assert.equal(writes.length,2);
});
test("An approval for one file cannot upload different bytes or change directories",async()=>{
  const payload={name:"Document.bin",contentBase64:"AQI=",parents:["folder_1"]};
  const confirm=await preview("drive","upload",payload);
  assert.equal((await confirm({contentBase64:"AwQ="})).ok,false);
  assert.equal((await confirm({parents:["folder_2"]})).ok,false);
  assert.equal(writes.length,0);
});
test("Read-only tokens, missing grants and newly blocked actions fail closed",async()=>{
  auth.read_only=true;
  assert.equal((await exec(ctx,"drive","rename",file)).ok,false);
  auth.read_only=false;
  auth.scopes=auth.scopes.filter(s=>!s.endsWith("gmail.compose"));
  assert.equal((await exec(ctx,"gmail","send",mail)).ok,false);
  const confirm=await preview("drive","rename",file);
  RT.SAFETY.rules.upsertLocal(ctx,{pattern:"drive.rename",kind:"block"});
  assert.equal((await confirm()).error,"blocked");
  assert.equal((await exec(ctx,"drive","rename",file)).error,"blocked");
  assert.equal(writes.length,0);
});
test("Invalid inputs cannot even request an approval",async()=>{
  for(const [provider,op,args] of [
    ["gmail","send",{...mail,to:mail.to+"\r\nBcc: other@example.invalid"}],
    ["gmail","send",{...mail,subject:"Subject\r\nBcc: other@example.invalid"}],
    ["drive","upload",{name:"large.bin",contentBase64:Buffer.alloc(2*1024*1024+1).toString("base64")}],
    ["calendar","create",{...event,start:event.end,end:event.start}],
    ["calendar","create",{...event,start:"2026-02-31T12:00:00Z"}]
  ]){
    const out=await exec(ctx,provider,op,args);
    assert.equal(out.ok,false);
    assert.ok(!out.needs_approval);
  }
  assert.equal(rows.size,0);
  assert.equal(writes.length,0);
});

test("HTTP routes use actual encrypted Google credentials across independent invocations",async(t)=>{
  const CORE=require("../packages/connectors/index.js");
  const HTTP=require("../api/_connectors-http.js");
  const SUITE=require("../packages/connectors/google-suite.js");
  const old=RT.TOKENS.ensureAccess, fetcher=CORE.deps.fetch;
  t.after(()=>{RT.TOKENS.ensureAccess=old;CORE.deps.fetch=fetcher});
  RT.TOKENS.ensureAccess=ensureAccess;
  CORE.deps.fetch=RT.deps.fetch;
  async function call(body,method="POST"){
    const req={method,url:"/api/tools?action=connector_exec",headers:{},rawBody:JSON.stringify(body)};
    const res={setHeader(){},end(s){this.payload=JSON.parse(s)}};
    await HTTP.handle(req,res,{ctx});
    assert.ok(!JSON.stringify(res.payload).includes(auth.access_token));
    return res;
  }
  const connect=()=>CORE.rememberGatewayTokens(ctx,"google",{
    suite:true, access_token:auth.access_token, scopes:SUITE.requested, expires_in:3600
  });
  assert.ok((await connect()).ok);
  const request={provider:"gmail",op:"create_draft",args:{...mail,decision:"preview"}};
  assert.equal((await call(request,"GET")).statusCode,405);
  for(const other of [{provider:"google"},{op:"draft"},{op:"prepare_reply"},{op:"reply"}]){
    assert.equal((await call({...request,...other})).payload.ok,false);
  }
  const first=await call(request);
  assert.equal(first.statusCode,409);
  assert.equal(first.payload.error,"approval_required");
  const confirm={...request,args:{...mail,decision:"approve"},approvalId:first.payload.approval.id};
  assert.ok((await connect()).ok);
  assert.equal((await call(confirm)).payload.error,"approval_invalid");
  confirm.approvalId=(await call(request)).payload.approval.id;
  assert.equal(writes.length,0);
  CORE.resetConnectors();
  assert.equal((await call(confirm)).payload.draft_id,"result01");
  assert.equal((await call(confirm)).payload.error,"approval_invalid");
  assert.equal(writes.length,1);
});
