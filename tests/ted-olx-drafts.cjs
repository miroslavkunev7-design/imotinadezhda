"use strict";
const {test,beforeEach,afterEach} = require("node:test");
const assert = require("node:assert/strict");
const {createHash} = require("node:crypto");
const SB = require("../api/_supabase-env.js");
const {lookup,save} = require("../api/_olx-drafts.js");

const ctx = {tenantId:"agency",userId:"broker",token:"test-user-token"};
const ad = {site:"www.olx.bg",id:"aBc123",url:"https://www.olx.bg/d/ad/test-IDaBc123.html",
  title:"Апартамент",city:"Бургас",hood:"Център",price:95000,area:65,
  description:"Продавам апартамента си с гараж до парка.",ownerEvidence:"От собственик",
  phone:"+359880000011",photos:["first","second"]};
const images = ["jpg","webp"].map((ext,i) => {
  const bytes = Buffer.from("test photo " + i);
  return {bytes,mime:i ? "image/webp" : "image/jpeg",ext,hash:createHash("sha256").update(bytes).digest("hex")};
});
const db = new Map(), storage = new Map(), errors = [];
let mode, writes, reads;
const original = {fetch:global.fetch,url:SB.url,anon:SB.anon};
beforeEach(() => {
  db.clear(); storage.clear(); errors.length = 0;
  mode = ""; writes = reads = 0;
  SB.url = () => "https://crm.invalid";
  SB.anon = () => "test-anon";
  global.fetch = async (...args) => {
    try { return await respond(...args); } catch (e) {
      if (e.message !== "lost response") errors.push(e.message);
      throw e;
    }
  };
});
afterEach(() => {
  global.fetch = original.fetch; SB.url = original.url; SB.anon = original.anon;
  assert.deepEqual(errors,[]);
});
async function respond(target,init) {
  const url = new URL(target), path = url.pathname, q = url.searchParams, headers = new Headers(init.headers);
  assert.equal(url.origin,"https://crm.invalid");
  assert.equal(headers.get("authorization"),"Bearer " + ctx.token);
  assert.equal(headers.get("apikey"),"test-anon");
  assert.equal(init.redirect,"error");
  assert.ok(!target.includes(ad.phone.slice(4)));
  if (path === "/rest/v1/rpc/nd_is_staff") return Response.json(mode !== "no staff");
  if (path === "/rest/v1/nd_properties") {
    if (init.method === "POST") {
      writes++;
      assert.equal(headers.get("prefer"),"return=minimal");
      const {id,data} = JSON.parse(init.body);
      assert.ok(data.pics.every(p => storage.has(p)));
      assert.equal(data.num,undefined);
      if (mode === "denied") return new Response(null,{status:403});
      if (db.has(id)) return Response.json({code:"23505"},{status:409});
      db.set(id,{...data,num:1});
      if (mode === "lost") throw Error("lost response");
      return new Response(null,{status:201});
    }
    if (q.has("id")) {
      reads++;
      const id = q.get("id").slice(3);
      const data = db.get(id);
      return Response.json(data ? [{id,data:mode === "bad read" ? {...data,ownerPhone:null} : data}] : []);
    }
    assert.match(q.get("select"),/sourceLink:data->>sourceLink/);
    if (mode === "lookup unavailable") return new Response(null,{status:503});
    const start = Number(q.get("offset"));
    return Response.json([...db].slice(start,start + Number(q.get("limit"))).map(([id,data])=>({id,...data})));
  }
  const base = "/storage/v1/object/";
  if (init.method === "DELETE") {
    assert.equal(path,base + "nd-files");
    for (const p of JSON.parse(init.body).prefixes) storage.delete(p);
    return Response.json([]);
  }
  if (init.method === "POST") {
    assert.equal(headers.get("x-upsert"),"false");
    assert.ok(path.startsWith(base + "nd-files/properties/"));
    if (mode === "second failed" && path.endsWith("webp")) return new Response(null,{status:400});
    storage.set(path.slice((base+"nd-files/").length),init.body);
    return Response.json({Key:path});
  }
  assert.ok(path.startsWith(base + "authenticated/nd-files/properties/"));
  const buf = storage.get(path.slice((base+"authenticated/nd-files/").length));
  assert.ok(buf);
  return new Response(mode === "corrupt" ? "wrong photo" : buf);
}

for (const [site,id,url] of [
  [ad.site,ad.id,ad.url],
  ["www.imot.bg","imot1a12345678","https://www.imot.bg/obiava-1a12345678-test"],
  ["imoti.info","info123456","https://imoti.info/obiava/123456-test"],
  ["bazar.bg","bazar123456","https://bazar.bg/obiava-123456/test"],
  ["www.alo.bg","alo123456","https://www.alo.bg/test-123456"]
]) {
  test(site + " stores original photos, Drive reference and contact in one private draft",async () => {
    const listing = {...ad,site,id,url,title:"Звънете " + ad.phone,hood:"088 000 00 11"};
    assert.deepEqual(await save(ctx,listing,images,"folder-1"),{duplicate:false});
    assert.equal(reads,1);
    const data = [...db.values()][0];
    assert.equal(data.status,"Чернова");
    assert.equal(data.type,"Апартамент");
    assert.equal(data.ownerPhone,ad.phone);
    assert.equal(data.sourceLink,listing.url);
    assert.equal(data.privDesc,ad.description+"\nИзточник: "+listing.url);
    assert.equal(data.desc,"");
    assert.equal(data.title,"Апартамент в Бургас");
    assert.equal(data.hood,"");
    assert.equal(data.driveFolderId,"folder-1");
    assert.deepEqual(data.pics.map(p=>storage.get(p)),images.map(i=>i.bytes));
    assert.deepEqual(await save(ctx,listing,images,"folder-2"),{duplicate:true,driveFolderId:"folder-1"});
    db.clear();
    db.set("legacy",{privDesc:"Източник: " + url.replace("test","old") + "?utm_source=test"});
    assert.deepEqual(await lookup(ctx,listing),{duplicate:true});
    assert.equal(writes,1);
    assert.equal(storage.size,2);
  });
}
test("legacy URLs and case-sensitive IDs survive a changed slug and pagination",async () => {
  for(let n=0;n<250;n++) db.set("empty"+n,{});
  db.set("legacy",{privDesc:"Източник: https://olx.bg/d/ad/old-IDaBc123.html?utm_source=x"});
  assert.deepEqual(await lookup(ctx,ad),{duplicate:true});
  assert.equal(await lookup(ctx,{...ad,id:"abc123",url:ad.url.toLowerCase().replace("-id","-ID")}),null);
});
test("same phone needs independent evidence to match across sites",async () => {
  const old = {ownerPhone:"088 000 00 11",sourceLink:"https://bazar.bg/obiava-123456/test",city:"Бургас"};
  db.set("old",old);
  assert.equal(await lookup(ctx,ad),null);
  old.privDesc = ad.description + "\nИзточник: " + old.sourceLink;
  assert.deepEqual(await lookup(ctx,ad),{duplicate:true});
  old.privDesc = "Съвсем друго описание";
  old.photoHashes = [images[1].hash];
  assert.deepEqual(await lookup(ctx,{...ad,photoHashes:images.map(i=>i.hash)}),{duplicate:true});
  assert.equal(await lookup(ctx,{...ad,city:"Шумен",photoHashes:old.photoHashes}),null);
});
test("simultaneous imports leave only the winning row and its own photos",async () => {
  const saved = await Promise.all(["a","b"].map(folder=>save(ctx,ad,images,folder)));
  assert.equal(saved.filter(s=>s.duplicate).length,1);
  assert.equal(db.size,1);
  const data = [...db.values()][0];
  assert.equal(saved.find(s=>s.duplicate).driveFolderId,data.driveFolderId);
  assert.deepEqual([...storage.keys()].sort(),data.pics.slice().sort());
});
test("missing session, untrusted source and incomplete records cannot write",async () => {
  await assert.rejects(lookup({...ctx,token:""},ad),/crm_session_required/);
  await assert.rejects(lookup(ctx,{...ad,url:"https://phishing.invalid/example"}),/invalid_listing_source/);
  for (const patch of [{city:"София"},{phone:""},{phone:"088***0000"},{ownerEvidence:""},{description:""}]) {
    await assert.rejects(save(ctx,{...ad,...patch},images,"f"),/incomplete_private_listing/);
  }
  await assert.rejects(save(ctx,ad,images,""),/incomplete_private_listing/);
  await assert.rejects(save(ctx,ad,images.slice(0,1),"f"),/incomplete_private_listing/);
  assert.equal(writes + storage.size,0);
});
test("staff check, lookup, storage and RLS failures leave no draft or partial photo set",async () => {
  for (mode of ["no staff","lookup unavailable","second failed","corrupt","denied"]) {
    await assert.rejects(save(ctx,ad,images,"f"),/crm_/);
    assert.equal(db.size + storage.size,0);
  }
});
test("lost insert response recovered by readback; mismatched data never reports success",async () => {
  mode = "lost";
  assert.deepEqual(await save(ctx,ad,images,"f"),{duplicate:false});
  db.clear(); storage.clear();
  mode = "bad read";
  await assert.rejects(save(ctx,ad,images,"f"),/crm_draft_unverified/);
  assert.equal(storage.size,2);
});
