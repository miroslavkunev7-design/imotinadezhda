"use strict";
const assert=require("node:assert/strict");
const {ids,valid,read}=require("../packages/connectors/extra.js");
const sample="x".repeat(22), graph="eyJ"+sample+"."+sample+"."+sample;
const cases={
  slack:["xoxb-"+sample,"slack.com",{ok:true,channels:[{name:"Team"}]}],
  linear:["lin_api_"+sample,"api.linear.app",{data:{issues:{nodes:[{identifier:"BG-10",title:"Team"}]}}}],
  vercel:["vcp_"+sample,"api.vercel.com",{projects:[{name:"Team"}]}],
  supabase:["sbp_fc"+sample,"api.supabase.com",[{name:"Team",database:{password:"internal"}}]],
  stripe:["rk_test_"+sample,"api.stripe.com",{object:"account",id:"acct_Team",email:"internal"}],
  sentry:["sntryu_"+sample,"sentry.io",[{name:"Team"}]],
  pagerduty:["P".repeat(20),"api.pagerduty.com",{services:[{name:"Team"}]}],
  figma:["figd_"+sample,"api.figma.com",{id:"1",handle:"Team"}],
  teams:[graph,"graph.microsoft.com",{value:[{displayName:"Team"}]}],
  outlook:[graph,"graph.microsoft.com",{value:[{subject:"Team",body:"internal"}]}]
};
(async()=>{
  assert.deepEqual(ids,Object.keys(cases));
  for (const [provider,[token,host,data]] of Object.entries(cases)) {
    assert(valid(provider,token));
    assert(!valid(provider,token+"\r\nInjected: 1"));
    const mock=async(url,init)=>{
      assert.equal(new URL(url).hostname,host);
      assert.equal(new URL(url).protocol,"https:");
      assert(!url.includes(token));
      assert.equal(init.redirect,"error");
      assert.equal(init.cache,"no-store");
      assert.equal(init.method,provider==="linear"?"POST":"GET");
      if (provider==="linear") assert(!init.body.includes("mutation"));
      if (provider==="figma") assert.equal(init.headers["X-Figma-Token"],token);
      else assert(init.headers.Authorization.endsWith(token));
      return {ok:true,json:async()=>data};
    };
    const got=await read(provider,token,"",mock);
    assert(got.ok,provider);
    assert(got.items[0].includes("Team"));
    assert(!JSON.stringify(got).includes("internal"));
    assert(!JSON.stringify(got).includes(token));
    assert.deepEqual(await read(provider,token,"",mock,true),{ok:true,items:[]});
    if (provider!=="figma") assert.deepEqual((await read(provider,token,"zzzz",mock)).items,[]);
    const denied=await read(provider,token,"",async()=>({ok:false,status:403,json:async()=>({token})}));
    assert.deepEqual(denied,{ok:false,error:"access_denied"});
    const bad=await read(provider,token,"",async()=>({ok:true,json:async()=>({error:token})}));
    assert(!bad.ok && !JSON.stringify(bad).includes(token));
    const failed=await read(provider,token,"",async()=>{throw Error(token)});
    assert(!failed.ok && !JSON.stringify(failed).includes(token));
  }
  let calls=0;
  const count=async()=>{calls++};
  for (const [id,key] of [["stripe","sk_live_"+sample],["supabase","sbp_"+sample],["__proto__",graph],["linear",graph],["teams","Bearer "+graph]]) {
    assert(!(await read(id,key,"",count)).ok);
  }
  assert(!(await read("figma",cases.figma[0],"../../secret",count)).ok);
  assert.equal(calls,0);
  assert.deepEqual(await read("figma",cases.figma[0],"fileKey01",async url=>{
    assert.equal(url,"https://api.figma.com/v1/files/fileKey01/meta");
    return {ok:true,json:async()=>({file:{name:"Design"}})};
  }),{ok:true,items:["Design"]});
  assert(!(await read("slack",cases.slack[0],"",async()=>({ok:true,json:async()=>({ok:false,channels:[]})}))).ok);
  console.log("OK: 10 provider adapters, probes, fixed origins, minimal output, invalid tokens and response errors.");
})().catch(err=>{console.error(err);process.exitCode=1;});
