"use strict";
// Offline CRM-specific tests. No network, accounts or credentials required.
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const {Readable}=require("node:stream");
Object.assign(process.env,{ND_CRM_USE_SITE_CONFIG:"1",CONNECTORS_SECRET:crypto.randomUUID(),
  SUPABASE_SERVICE_ROLE_KEY:"test-only",GOOGLE_CLIENT_ID:"fixture",GOOGLE_CLIENT_SECRET:"fixture"});
const CORE=require("../packages/connectors/index.js");
const HTTP=require("../api/_connectors-http.js");
const GW=require("../api/_gateway-http.js");
const OAUTH=require("../packages/tools/oauth.js");
const ctx={tenantId:crypto.randomUUID(),userId:crypto.randomUUID()};
const rows=new Map();
let denied=false,failSave=false,googleCalls=0;
const json=(obj,status=200)=>Response.json(obj,{status});
const fake=async(url,init={})=>{
  const u=new URL(url),p=u.pathname;
  if(p==="/rest/v1/nd_secrets"){
    assert.equal(init.headers.apikey,"test-only");
    const keys=(u.searchParams.get("key")||"").replace(/^in\.\(|\)$/g,"").split(",");
    if(init.method==="POST"){
      if(failSave)return json({},503);
      const entry=JSON.parse(init.body);
      rows.set(entry.key,entry);
      return json([entry]);
    }
    const found=keys.map(k=>rows.get(k)).filter(Boolean);
    if(init.method==="DELETE")keys.forEach(k=>rows.delete(k));
    return json(found);
  }
  if(u.host==="oauth2.googleapis.com" && p==="/token"){
    assert.equal(new URLSearchParams(init.body).get("code"),"test-code");
    googleCalls++;
    return json({access_token:"fixture-google-access",refresh_token:"fixture-google-refresh",expires_in:3600,scope:"https://www.googleapis.com/auth/drive.readonly"});
  }
  if(u.host==="oauth2.googleapis.com" && p==="/revoke")return json({});
  if(denied)return json({},403);
  if(p==="/drive/v3/files")return json({files:[{id:"f",name:"Тест"}]});
  if(p==="/drive/v3/files/f")return json({id:"f",name:"Тест",mimeType:"application/pdf"});
  if(p==="/v1/search")return json({results:[{id:"p",title:[{plain_text:"План"}]}]});
  if(p==="/v1/pages/p")return json({id:"p",title:[{plain_text:"План"}]});
  if(p==="/v1/blocks/p/children")return json({results:[{type:"paragraph",paragraph:{rich_text:[{plain_text:"Тестов текст"}]}}]});
  if(p==="/api/conversations.list")return json({ok:true,channels:[{name:"общ"}]});
  throw Error("unmocked request: "+p);
};
global.fetch=fake;
async function request(action,body={},opts={}){
  const method=opts.method||"POST";
  const req=Readable.from(method==="POST"?[Buffer.from(JSON.stringify(body))]:[]);
  Object.assign(req,{method,url:"/api/tools?action="+action+(opts.query||""),headers:{cookie:opts.cookie||""}});
  const res={headers:{},setHeader(k,v){this.headers[k]=v},end(b){this.result=b?JSON.parse(b):null}};
  await (GW.matchesToolsAction(req)?GW:HTTP).handle(req,res,{ctx:opts.anon?undefined:opts.as||ctx});
  return res;
}
(async()=>{
  for (const action of ["connector_token","connector_probe","core_connectors","connector_exec","oauth_start","oauth_revoke"]) {
    assert.equal((await request(action,{},{anon:true})).statusCode,401);
  }
  const login=(await request("oauth_start",{mode:"dot",provider:"drive"})).result;
  const target=new URL(login.authorizeUrl);
  assert.equal(target.searchParams.get("scope"),"https://www.googleapis.com/auth/drive.readonly");
  assert.equal(target.searchParams.get("redirect_uri"),"https://imotinadezhda.bg/api/tools?action=oauth_callback");
  assert.equal(target.searchParams.get("state"),login.state);
  OAUTH.resetOAuth();
  const back=await request("oauth_callback",{},{method:"GET",query:"&code=test-code&state="+login.state,anon:true});
  assert.equal(back.statusCode,303);
  assert.match(back.headers.Location,/#ted-plugins-return$/);
  const cookie=back.headers["Set-Cookie"];
  assert.match(cookie,/Secure; HttpOnly/);
  assert.doesNotMatch(cookie,/test-code/);
  const cb={state:login.state};
  assert.equal((await request("oauth_callback",cb,{as:{...ctx,userId:crypto.randomUUID()},cookie})).statusCode,400);
  assert.equal((await request("oauth_callback",cb)).statusCode,400);
  const success=await request("oauth_callback",cb,{cookie});
  assert.equal(success.result?.ok,true,JSON.stringify(success.result));
  assert.equal((await request("oauth_callback",cb,{cookie})).result.ok,false);
  assert.equal(googleCalls,1);
  CORE.resetConnectors();
  assert.equal((await request("connector_probe",{provider:"drive"})).result.verified,true);
  const fresh=(await request("core_connectors")).result;
  assert.deepEqual(fresh.connected.map(v=>v.provider),["drive"]);
  assert.doesNotMatch(JSON.stringify(fresh),/fixture-google|test-only/);
  assert.equal((await request("connector_exec",{provider:"gmail",op:"search"})).result.error,"not_connected");
  assert.equal((await request("connector_exec",{provider:"drive",op:"read",args:{id:"f"}})).result.error,"open_in_drive");
  assert.equal((await request("connector_exec",{provider:"drive",op:"search"})).result.files[0].name,"Тест");
  const input={provider:"notion",token:"ntn_"+crypto.randomUUID().replaceAll("-","")};
  denied=true;
  assert.equal((await request("connector_token",input)).result.ok,false);
  assert.equal(rows.size,1);
  denied=false;failSave=true;
  assert.equal((await request("connector_token",input)).result.ok,false);
  failSave=false;
  assert.equal((await request("connector_token",input)).result.ok,true);
  assert.equal((await request("connector_token",input)).result.ok,true);
  assert.equal(rows.size,2);
  assert.doesNotMatch(JSON.stringify([...rows.values()]),/ntn_|fixture-google/);
  const other={...ctx,userId:crypto.randomUUID()};
  assert.deepEqual((await request("core_connectors",{userId:ctx.userId},{as:other})).result.connected,[]);
  assert.equal((await request("connector_probe",{provider:"notion"},{as:other})).result.ok,false);
  assert.equal((await request("connector_token",{provider:"github",token:input.token})).result.ok,false);
  assert.equal((await request("connector_exec",{provider:"notion",op:"search"})).result.results[0].title,"План");
  assert.match((await request("connector_exec",{provider:"notion",op:"read",args:{id:"p",content:true}})).result.content,/Тестов текст/);
  assert.equal((await request("connector_token",{provider:"slack",token:"xoxb-"+crypto.randomUUID()})).result.ok,true);
  assert.deepEqual((await request("connector_exec",{provider:"slack",op:"list"})).result.items,["общ"]);
  assert.equal((await request("oauth_revoke",{provider:"drive"})).result.ok,true);
  assert.equal((await request("connector_probe",{provider:"drive"})).result.ok,false);
  assert.equal(rows.size,2);
  console.log("OK · CRM OAuth, session binding, cold start, failure handling, encrypted storage, tenant isolation, duplicate login, read and disconnect");
})().catch(e=>{console.error(e);process.exitCode=1});
