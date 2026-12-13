const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { webcrypto } = require("node:crypto");

const pdf = { name: "Оферта.pdf", mime: "application/pdf", data: Buffer.from("%PDF-1.4 fixture").toString("base64") };
const askApi = require("./assistant.js");

test("n8n receives the original filename and exact bytes from the staff assistant API", async (t) => {
  const agentUrl = "https://workflow.example.test/receive";
  const config = { GEMINI_API_KEY: "test-key", N8N_AGENT_URL: agentUrl };
  for (const [k,v] of Object.entries(config)) {
    const original = process.env[k];
    process.env[k] = v;
    t.after(() => { if (original === undefined) delete process.env[k]; else process.env[k] = original; });
  }
  let uploaded, body, webhookCalls = 0;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const u = new URL(url);
    if (url === agentUrl) {
      body = JSON.parse(init.body);
      webhookCalls++;
      return Response.json({output:"Виждам офертата."});
    }
    if (u.pathname === "/auth/v1/user") return Response.json({id:"staff-test"});
    if (u.pathname === "/rest/v1/rpc/nd_is_staff") return Response.json(true);
    if (u.pathname === "/rest/v1/rpc/nd_agent_use") return Response.json(1);
    if (u.pathname.startsWith("/storage/v1/object/nd-files/ted-chat/")) {
      assert.equal(init.headers.Authorization, "Bearer fixture");
      uploaded = { bytes: Buffer.from(init.body), path: u.pathname };
      return Response.json({});
    }
    throw new Error("Unexpected request");
  });
  async function send(files) {
    let result;
    const res = { setHeader() {}, end(text) { result = JSON.parse(text); } };
    await askApi({ method:"POST", headers:{host:"agency.example.test",authorization:"Bearer fixture"}, body:{model:"n8n:gemini",messages:[{role:"user",text:"Прочети файла.",files}]} }, res);
    return { status:res.statusCode, result };
  }
  assert.equal((await send([pdf])).status, 200);
  assert.deepEqual(uploaded.bytes, Buffer.from(pdf.data, "base64"));
  assert.equal(body.attachments[0].name, pdf.name);
  assert.ok(uploaded.path.endsWith("/" + body.attachments[0].path));
  for (const files of [[pdf,pdf,pdf,pdf], [pdf,{mime:"application/zip",data:"YQ=="}], [{...pdf,data:"bad bytes"}]]) {
    assert.equal((await send(files)).status,400);
  }
  assert.equal(webhookCalls,1);
});

const script = fs.readFileSync(path.join(__dirname, "../mobile/ash.js"), "utf8");
function mobile(fetch, signedIn) {
  const values = new Map([["nd-ted-prefs",JSON.stringify({model:"n8n",free1:true})]]);
  const storage = { getItem:k=>values.get(k) || null, setItem:(k,v)=>values.set(k,v), removeItem:k=>values.delete(k) };
  const window = { NDAshNoWidget:true, ND: signedIn ? {user:{id:"fixture"},token:async()=>"fixture"} : null };
  vm.runInNewContext(script, {window, document:{title:"Тед"}, location:{pathname:"/ted",origin:"https://agency.example.test"}, localStorage:storage,sessionStorage:storage, fetch, Blob, Uint8Array, crypto:webcrypto, atob, URL, setTimeout, clearTimeout, AbortController});
  return window.NDAsh;
}

test("CRM reports missing attachment access without forwarding filenames as file contents", async () => {
  let count = 0;
  const client = mobile(async () => { count++; throw new Error("Unexpected request"); }, false);
  const r = await client.ask([{role:"user",text:"Прочети приложения документ",files:[pdf]}],{});
  assert.equal(r.ok,false);
  assert.match(r.error,/Влезте.*CRM/);
  assert.equal(count,0);
});

test("CRM does not replay a file write through the agent after an ambiguous response", async () => {
  let writes = 0, webhooks = 0;
  const client = mobile(async (url, init) => {
    if (String(url).includes("/storage/v1/object/")) return Response.json({});
    if (url === "/api/tools") {
      assert.equal(JSON.parse(init.body).tool, "files.attach");
      writes++;
      return new Response("bad gateway",{status:502});
    }
    webhooks++;
    throw new Error("Duplicate dispatch");
  }, true);
  const r = await client.ask([{role:"user",text:"Добави ги към клиент Петър",files:[pdf,pdf]}],{});
  assert.match(r.text,/не е потвърдено/i);
  assert.match(r.text,/Без опит/);
  assert.deepEqual(Array.from(r.actions),["files.attach ✗"]);
  assert.equal(writes,1);
  assert.equal(webhooks,0);
});

test("mixed CRM attachments stay together", () => {
  const client = mobile(async () => { throw new Error("Unexpected request"); }, true);
  const items = [{kind:"pdf",path:"a.pdf"},{kind:"file",path:"b.docx"}];
  assert.equal(client._fileCommand("Направи един PDF",items),null);
  const cmd = client._fileCommand("Добави ги към клиент Петър",items);
  assert.deepEqual(Array.from(cmd.files,f=>f.path),["a.pdf","b.docx"]);
});
