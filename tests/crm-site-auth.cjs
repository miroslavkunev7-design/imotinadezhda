"use strict";
// Run with node tests/crm-site-auth.cjs. The test only uses in-memory responses.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const site = fs.readFileSync(path.resolve(__dirname, "../mobile/crm/crm-data.js"), "utf8");
const env = require("../api/_supabase-env.js");
const other = "https://other.invalid";
process.env.SUPABASE_URL = other;
process.env.SUPABASE_ANON_KEY = "other-project-anon";
process.env.SUPABASE_SERVICE_ROLE_KEY = "local-test-value";
delete process.env.ND_CRM_USE_SITE_CONFIG;
assert.equal(env.url(), other);
assert.equal(env.anon(), "other-project-anon");
process.env.ND_CRM_USE_SITE_CONFIG = "1";
const { url, anonKey } = env.publicConfig();
assert.equal(url, site.match(/var URL = "([^"]+)"/)[1]);
assert.equal(anonKey, site.match(/var KEY = "([^"]+)"/)[1]);
assert.equal(env.host(), new URL(url).hostname);
assert.ok(!JSON.stringify(env.publicConfig()).includes("local-test-value"));

const register = require("../api/register.js");
const files = require("../api/_filelink.js");
let authStatus = 200, docsStatus = 200, empty = false;
let lookups = 0, grants = 0, requests = 0;
const json = (data, status=200) => ({ ok: status===200, status, json: async()=>data });
const email = "staff@example.invalid";
global.fetch = async (target, options) => {
  requests++;
  const uri = new URL(target);
  assert.equal(uri.origin, url);
  const apiKey = options.headers.apikey;
  if (uri.pathname === "/auth/v1/token") {
    grants++;
    assert.equal(apiKey, anonKey);
    assert.equal(uri.searchParams.get("grant_type"), "password");
    assert.equal(JSON.parse(options.body).email, email);
    return authStatus === 200 ? json({access_token:"test-access",refresh_token:"test-refresh"}) : json({},authStatus);
  }
  assert.equal(apiKey, "local-test-value");
  if (uri.pathname === "/rest/v1/nd_brokers") {
    lookups++;
    return json([{data:{phone:"0888 123 456",user_id:"fake-id"}}]);
  }
  if (uri.pathname === "/auth/v1/admin/users/fake-id") return json({email});
  if (uri.pathname === "/rest/v1/nd_documents") return json(empty?[]:[{data:{path:"clients/example/ted/sample.pdf",name:"sample.pdf",mime:"application/pdf"}}],docsStatus);
  if (uri.pathname === "/storage/v1/object/nd-files/clients/example/ted/sample.pdf")
    return {ok:true, arrayBuffer: async()=>Buffer.from("%PDF-1.7 mock")};
  throw new Error("Unplanned call to " + uri.pathname);
};
async function call(handler, request) {
  const res = {headers:{},setHeader(k,v){this.headers[k]=v},end(value){this.value=value}};
  await handler(request, res);
  return res;
}
const login = identifier => call(register,{method:"POST",body:{action:"auth-login",identifier,password:"test-only"}, headers:{host:"imotinadezhda.bg",origin:"https://imotinadezhda.bg"}});
(async()=>{
  for (const id of [email.toUpperCase(),"0888 123 456","+359888123456","00359888123456"]) {
    const result = await login(id);
    assert.equal(result.statusCode, 200);
    assert.equal(JSON.parse(result.value).access_token, "test-access");
  }
  assert.equal(lookups,3);
  assert.equal(grants,4);
  for(const [upstream, expected] of [[400,401],[429,429],[503,502],[401,502]]){
    authStatus = upstream;
    const r = await login(email);
    assert.equal(r.statusCode, expected);
    assert.ok(!r.value.includes("test-only") && !r.value.includes("access_token"));
  }
  const id="abcd1234", expiry=(Math.floor(Date.now()/1000)+60).toString(36);
  const link="/api/tools?file="+id+".pdf&k="+expiry+"."+files.sig(id,expiry);
  const get=target=>call(files,{method:"GET",url:target,headers:{}});
  const before = requests;
  assert.equal((await get(link+"0")).statusCode,404);
  assert.equal(requests,before);
  const file=await get(link);
  assert.equal(file.statusCode,200);
  assert.equal(file.headers["Content-Type"],"application/pdf");
  assert.ok(file.value.toString().startsWith("%PDF-"));
  empty=true;
  assert.equal((await get(link)).statusCode,404);
  docsStatus=401;
  assert.equal((await get(link)).statusCode,502);
  console.log("CRM routing, phone/email login, error handling and signed PDF delivery passed");
})().catch(err=>{console.error(err);process.exitCode=1});
