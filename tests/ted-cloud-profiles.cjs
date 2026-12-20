"use strict";
/* Offline tests. Set CHROMIUM_PATH for a real CDP round trip with every
 * request fulfilled from an in-memory synthetic site. No external accounts. */
const assert=require("node:assert/strict");
const test=require("node:test");
const dns=require("node:dns").promises;
Object.assign(process.env,{
  ND_CRM_USE_SITE_CONFIG:"0",SUPABASE_URL:"https://database.test",
  SUPABASE_SERVICE_ROLE_KEY:"test-only-service-key",CLOUD_BROWSER_SECRET:"test-only-key"
});
if(process.env.CHROMIUM_PATH)process.env.CLOUD_BROWSER_EXEC=process.env.CHROMIUM_PATH;
const P=require("../api/_browser-profiles.js");
const cloud=require("../api/_cloud-browser.js"), T=cloud._test;
const owner={tenantId:"workspace",userId:"me"},origin="https://login.example.test",s=P.scope(owner,origin);
const cookie={domain:".example.test",name:"sid",value:"private-session-cookie",httpOnly:true,secure:true};
function database(t){
  const rows=new Map();
  t.mock.method(globalThis,"fetch",async(raw,options)=>{
    const u=new URL(raw);
    assert.equal(u.origin,"https://database.test");
    assert.equal(u.pathname,"/rest/v1/nd_secrets");
    assert.equal(options.headers.Authorization,"Bearer test-only-service-key");
    const q=u.searchParams.get("key");
    if(options.method==="POST"){
      const row=JSON.parse(options.body);rows.set(row.key,row);
    }else if(options.method==="DELETE"){
      assert.ok(q.startsWith("eq.")); rows.delete(q.slice(3));
    }else{
      const data=[...rows.values()].filter(r=>q.startsWith("like.")?r.key.startsWith(q.slice(5,-1)):r.key===q.slice(3));
      return Response.json(data);
    }
    return new Response(null,{status:204});
  });
  return rows;
}
test("Origin, redirect, method, DNS and state-changing URL gates",async t=>{
  for(const raw of ["http://site.test","https://127.1","https://[::1]","https://app.local",
    "https://local","https://site.test:8443","https://user:pass@site.test",
    "https://site.test/?access_token=secret","https://site.test/#code=secret"])
    assert.throws(()=>P.target(raw));
  assert.equal(P.target(origin+"/page?pg=2").origin,origin);
  const p={readOnly:true,origin,allowedHosts:new Set(["login.example.test"])};
  const ev=(url,method="GET",resourceType="Document")=>({request:{url,method},resourceType});
  assert.equal(await T.allowedRequest(p,ev(origin+"/read")),true);
  assert.equal(await T.allowedRequest(p,ev("https://other.example.test")),false);
  assert.equal(await T.allowedRequest(p,ev("https://other.example.test","GET","Script")),false);
  assert.equal(await T.allowedRequest(p,ev(origin+"/","POST")),false);
  await assert.rejects(T.allowedRequest(p,ev(origin+"/action?do=delete")));
  await assert.rejects(T.allowedRequest(p,ev(origin+"/%6cogout")));
  t.mock.method(dns,"lookup",async()=>[{address:"8.8.8.8"},{address:"10.5.0.4"}]);
  assert.equal(await T.publicUrl(origin),null);
  assert.equal((await cloud.checkSite({...owner,url:origin})).status,"unavailable");
});
test("Cookie narrowing, isolation, expiry, encryption and explicit consent",async t=>{
  const rows=database(t);
  const items=P.cookies(origin,[cookie,{...cookie,domain:"another.test",name:"other"},
    {...cookie,name:"password"},{...cookie,name:"otp"},{...cookie,name:"_ga"},
    {...cookie,name:"expired",expires:1},{...cookie,name:"partition",partitionKey:{}},
    {...cookie,name:"plain",httpOnly:false,secure:false}]);
  assert.equal(items.length,1);assert.equal(items[0].domain,"login.example.test");
  const state={...P.create(s),cookies:items};
  await assert.rejects(P.save(s,state,true));
  state.consentPending=true;state.submitted=true;
  await assert.rejects(P.save(s,state,false));
  await assert.rejects(P.save(s,{...state,declined:true},true));
  await assert.rejects(P.save(s,{...state,login:{}},true));
  assert.equal(rows.size,0);
  const ticket=P.ticket(s,state);
  assert.ok(!ticket.includes(cookie.value));
  assert.throws(()=>P.open(s,ticket.slice(0,20)+"?"+ticket.slice(21)));
  const call=(action,session)=>T.handleProfile(owner,{action,origin,session,confirmed:true});
  const skipped=await call("profile_skip",ticket);
  assert.equal(skipped.saved,false);
  await assert.rejects(call("profile_save",skipped.session));
  assert.equal(rows.size,0);
  const saved=await call("profile_save",ticket);
  assert.equal(saved.saved,true);
  assert.equal(rows.size,1);
  assert.ok(!JSON.stringify([...rows.values()]).includes(cookie.value));
  assert.throws(()=>P.open(s,rows.get(s.key).value.encrypted));
  assert.equal((await P.restore(s)).cookies[0].value,cookie.value);
  for(const other of [P.scope({...owner,tenantId:"other"},origin),P.scope({...owner,userId:"other"},origin),P.scope(owner,"https://example.test")]){
    assert.throws(()=>P.open(other,ticket));
    assert.equal(await P.restore(other),null);
  }
  assert.equal((await P.list(owner))[0].origin,origin);
  assert.deepEqual(await P.list({...owner,userId:"other"}),[]);
  const now=Date.now();
  t.mock.method(Date,"now",()=>now+31*86400000);
  assert.throws(()=>P.open(s,ticket));
  assert.equal(await P.restore(s),null);
  await P.forget(s);assert.equal(rows.size,0);
});
test("Only a live form challenge accepts its own fields",()=>{
  const info={signature:"specific form",fields:[{i:1,secret:true}],submit:2};
  const ui=T.loginChallenge(info,origin);
  const state={origin,login:{fingerprint:P.hash(info.signature),challenge:ui.challenge}};
  const payload={challenge:ui.challenge,fields:[{i:1,value:"synthetic"}],submit:2};
  assert.deepEqual(T.submissionFor(s,state,info,payload).values,["synthetic"]);
  for(const change of [{challenge:"stale"},{fields:[{i:9,value:"x"}]},{submit:3},{fields:[]}]){
    assert.throws(()=>T.submissionFor(s,state,info,{...payload,...change}));
  }
  assert.throws(()=>T.submissionFor(s,state,{...info,signature:"other form"},payload));
});
test("Dot is a distinct browser per staff member, tenant and login. Logout revokes tickets without removing Ted",async t=>{
  const rows=database(t),auth=require("../api/_tenant-auth.js");
  let actor=owner,identity="original",staff=true;
  t.mock.method(auth,"resolve",async()=>({staff,tenantId:actor.tenantId,user:{id:actor.userId}}));
  t.mock.method(auth,"decodeJwt",()=>({session_id:identity}));
  const dot={...owner,dot:true,loginId:"session:original"},ds=P.scope(dot,origin);
  const turn=async(operation,extra={},status=200)=>{
    const body={action:"dot_browser",operation,origin,profile:true,dot:true,ownerId:owner.userId,...extra};
    let response;
    await cloud({method:"POST",headers:{authorization:"Bearer test-only"},body},{
      setHeader(){},end(text){assert.equal(this.statusCode,status,text);response=JSON.parse(text);}
    });
    if(status===200){assert.equal(response.dot,true);assert.equal(response.ownerId,actor.userId);}
    return response;
  };
  const state=sc=>({...P.create(sc),cookies:[cookie],submitted:true,consentPending:true});
  await P.save(s,state(s),true);
  const ticket=P.ticket(ds,state(ds));
  assert.throws(()=>P.open(s,ticket));
  assert.deepEqual((await turn("profile_list")).profiles,[]);
  await turn("profile_list",{ownerId:"other"},403);
  await turn("profile_list",{profile:false},400);
  await turn("profile_list",{action:"profile_list"},400);
  staff=false;await turn("profile_list",{},401);staff=true;
  const save={session:ticket,confirmed:true};
  await turn("profile_save",{...save,session:P.ticket(s,state(s))},409);
  actor={...owner,userId:"colleague"};await turn("profile_save",{...save,ownerId:actor.userId},409);
  actor={...owner,tenantId:"other"};await turn("profile_save",save,409);
  actor=owner;identity="another";await turn("profile_save",save,409);
  identity="original";
  const {session}=await turn("profile_save",save);
  assert.equal((await turn("profile_list")).profiles[0].origin,origin);
  assert.equal((await P.list(owner)).length,1);
  identity="another";
  assert.equal((await turn("profile_list")).profiles.length,1);
  await turn("profile_logout",{session},409);
  identity="original";
  await turn("profile_logout",{session});
  await turn("profile_save",save,409);
  await turn("look",{session},409);
  assert.equal((await turn("profile_list")).profiles.length,0);
  assert.equal((await P.list(owner)).length,1);
  assert.deepEqual(Object.keys(rows.get(ds.key).value),["revokedAt"]);
});
test("Real isolated Chromium, synthetic login + OTP, consent, restore, daily read and deletion",
 {skip:!process.env.CHROMIUM_PATH,timeout:45000}, async t=>{
  const rows=database(t);
  t.mock.method(dns,"lookup",async host=>{assert.equal(host,"login.example.test");return [{address:"8.8.8.8"}];});
  const b=await T.getBrowser();
  t.after(()=>{b.cdp.ws.close();b.proc.kill();});
  const raw=b.cdp.call.bind(b.cdp);
  const fixture='<meta charset=utf-8><title>Login</title><form method="post"><input autocomplete="username" type="email"><input type=password><button>Вход</button></form>'+
    '<script>document.querySelector("form").onsubmit=function(e){e.preventDefault();this.innerHTML="<input autocomplete=one-time-code><button>Потвърди</button>";'+
    'this.onsubmit=function(e){e.preventDefault();document.cookie="sid=synthetic-cookie;Path=/;Secure;SameSite=Strict";document.title="Account";document.body.textContent="Account page"}};</script>';
  let html=fixture;
  // Replace all network continuations with local fixture responses.
  t.mock.method(b.cdp,"call",(method,params,sid,ms)=>{
    if(method==="Fetch.continueRequest")return raw("Fetch.fulfillRequest",{requestId:params.requestId,responseCode:200,
      responseHeaders:[{name:"Content-Type",value:"text/html; charset=utf-8"}],body:Buffer.from(html).toString("base64")},sid);
    return raw(method,params,sid,ms);
  });
  const call=(action,session,extra={})=>T.handleProfile(owner,{action,session,origin,...extra},"desktop",Date.now());
  const open=()=>call("goto",null,{url:origin+"/login",restore:true});
  const submit=(r,values)=>call("signin",r.session,{challenge:r.login.challenge,submit:r.login.submit,
    fields:r.login.fields.map((f,i)=>({i:f.i,value:values[i]}))});
  const r1=await open();
  assert.equal(r1.login.fields.length,2);
  assert.equal(r1.restored,false);
  const r2=await submit(r1,["private@example.test","test-password"]);
  assert.equal(r2.login.fields.length,1);
  assert.equal(r2.shot,"");
  assert.ok(!JSON.stringify(r2).includes("test-password"));
  assert.equal(rows.size,0);
  const r3=await submit(r2,["000007"]);
  assert.equal(r3.title,"Account");
  assert.equal(r3.canSave,true);
  assert.ok(!JSON.stringify(r3).includes("synthetic-cookie"));
  assert.equal(rows.size,0);
  const saved=await call("profile_save",r3.session,{confirmed:true});
  assert.equal(rows.size,1);
  await call("reset",saved.session);
  html='<script>if(document.cookie.includes("sid=synthetic-cookie"))document.title="Restored";</script><body>Dashboard</body>';
  const again=await open();
  assert.equal(again.restored,true);
  assert.equal(again.title,"Restored");
  const personal={...owner,dot:true,loginId:"session:live"};
  const dot=(action,session,extra={})=>T.handleProfile(personal,{action,origin,session,...extra},"desktop",Date.now());
  const fresh=await dot("goto",null,{url:origin,restore:true});
  assert.equal(fresh.restored,false);
  assert.notEqual(fresh.title,"Restored");
  assert.ok(fresh.shot.startsWith("data:image/jpeg;base64,"));
  const ds=P.scope(personal,origin);
  await P.save(ds,{...P.create(ds),submitted:true,consentPending:true,cookies:[{...cookie,httpOnly:false,value:"synthetic-cookie"}]},true);
  const resumed=await dot("goto",null,{url:origin,restore:true});
  assert.equal(resumed.restored,true);assert.equal(resumed.title,"Restored");
  await dot("profile_logout",resumed.session);
  await assert.rejects(dot("look",resumed.session));
  await assert.rejects(dot("look",fresh.session));
  assert.equal((await call("look",again.session)).title,"Restored");
  const daily=await cloud.checkSite({...owner,url:origin+"/dashboard"});
  assert.equal(daily.status,"ok");
  assert.equal(daily.text,"Dashboard");
  assert.equal(daily.restored,true);
  assert.equal((await call("look",again.session)).title,"Restored");
  await call("profile_forget");
  assert.equal(rows.has(s.key),false);
  await assert.rejects(call("look",again.session));
  const after=await open();
  assert.equal(after.restored,false);
  assert.notEqual(after.title,"Restored");
  await call("reset",after.session);
  html=fixture;
  const needsLogin=await cloud.checkSite({...owner,url:origin+"/dashboard"});
  assert.equal(needsLogin.status,"login");
  assert.equal(needsLogin.text,"");
  html='<body>'+"x".repeat(100050)+"</body>";
  const long=await cloud.checkSite({...owner,url:origin+"/dashboard"});
  assert.equal(long.truncated,true);
  assert.equal(long.text.length,100000);
  html=fixture.replace('method="post"','action="https://different.test" method="post"');
  const redirect=await open();
  assert.equal(redirect.status,"ask");assert.equal(redirect.login,undefined);
  await call("reset",redirect.session);
  html=fixture.replace('method="post"','');
  const plain=await open();
  assert.equal(plain.status,"ask");assert.equal(plain.login,undefined);
  await call("reset",plain.session);
 });
