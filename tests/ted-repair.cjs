"use strict";
// In-memory Supabase and Drive. The fixtures are synthetic and never leave the process.
const {test,beforeEach,afterEach}=require("node:test");
const assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const sharp=require("sharp");
const SB=require("../api/_supabase-env.js");
const RT=require("../packages/connectors/runtime.js");
const redaction=require("../api/_property-redact.js");
const drafts=require("../api/_olx-drafts.js");
const drive=require("../api/_olx-drive.js");
const sha=b=>createHash("sha256").update(b).digest("hex");
const ctx={tenantId:"agency",userId:"broker",token:"user-session"};
const ad={site:"www.olx.bg",id:"aBc123",url:"https://www.olx.bg/d/ad/test-IDaBc123.html",
  title:"Апартамент",city:"Бургас",hood:"Център",price:95000,area:65,deal:"sale",
  description:"От собственик, апартамент с гараж до парка.",ownerEvidence:"От собственик",
  phone:"0880000011",photos:["first","second"]};
const privateMeta={ownedByMe:true,trashed:false,shared:false};
const stamp=i=>"2026-12-20T09:00:0"+i+".000001+00:00";
const originalFetch=global.fetch;
let row,storage,files,access,originals,replacement,observed,mode,errors;
const screen={
  checkpoint:async()=>{},
  event:()=>{},
  commit:async()=>{if(mode==="cancel")throw Error("taken");observed.push("commit");}
};
const repair=()=>drafts.repair(ctx,ad,access,screen);
async function image(color) {
  const bytes=await sharp({create:{width:128,height:128,channels:3,background:color}}).png().toBuffer();
  return {bytes,mime:"image/png",ext:"png",hash:sha(bytes)};
}
function guarded(fn) {
  return async (url,init)=>{
    try {
      assert.equal(init.redirect,"error");
      assert.ok(!url.includes(ad.phone));
      return await fn(new URL(url),init);
    } catch (e) {
      if(e.message!=="lost")errors.push(e.message);
      throw e;
    }
  };
}
async function crm(url,init) {
  const q=url.searchParams;
  assert.equal(url.origin,"https://crm.invalid");
  assert.equal(init.headers.Authorization,"Bearer "+ctx.token);
  if(url.pathname==="/rest/v1/rpc/nd_is_staff")return Response.json(mode!=="blocked");
  if(url.pathname==="/rest/v1/nd_properties") {
    if(init.method==="POST") {
      const body=JSON.parse(init.body);
      row={...body,updated_at:stamp(1),data:{...body.data,num:173,extra:{manual:true}}};
      return new Response(null,{status:201});
    }
    if(q.has("data->pics")) {
      assert.equal(q.get("select"),"id");
      return Response.json(mode==="sharedPath"?[{id:"also-used"}]:[]);
    }
    if(!q.has("id"))return Response.json([]);
    assert.equal(q.get("id"),"eq.olx-aBc123");
    if(init.method==="PATCH") {
      observed.push("crm");
      assert.equal(q.get("updated_at"),"eq."+stamp(1));
      assert.equal(q.get("data->>status"),"eq.Чернова");
      assert.equal(q.get("data->>driveFolderId"),"eq."+row.data.driveFolderId);
      assert.equal(q.get("data->>sourceId"),"eq."+ad.id);
      if(mode==="race"){row.updated_at=stamp(2);row.data.status="Активен";return Response.json([]);}
      row.data=JSON.parse(init.body).data;
      assert.ok(row.data.pics.every(p=>storage.has(p)));
      row.updated_at=stamp(3);
      if(mode==="lostCRM")throw Error("lost");
    }
    return Response.json([row]);
  }
  const base="/storage/v1/object/";
  if(init.method==="POST") {
    assert.equal(init.headers["x-upsert"],"false");
    assert.ok(url.pathname.startsWith(base+"nd-files/properties/OLX-aBc123/photos/"));
    const p=url.pathname.slice((base+"nd-files/").length);
    if(storage.has(p))return new Response(null,{status:409});
    storage.set(p,init.body);
    observed.push("stage");
    return Response.json({Key:p});
  }
  if(init.method==="DELETE") {
    for(const path of JSON.parse(init.body).prefixes) {
      assert.ok(!row.data.pics.includes(path));
      storage.delete(path);
    }
    observed.push("cleanup");
    return Response.json([]);
  }
  const path=base+"authenticated/nd-files/";
  assert.ok(url.pathname.startsWith(path));
  const p=url.pathname.slice(path.length);
  if(mode==="stagingFailed"&&p.includes("-scrub-"))return new Response("wrong");
  return new Response(storage.get(p));
}
async function google(url,init) {
  const q=url.searchParams,id=url.pathname.split("/").at(-1);
  assert.equal(url.origin,"https://www.googleapis.com");
  assert.equal(init.headers.Authorization,"Bearer drive-session");
  if(q.has("q")) {
    const query=q.get("q"),tag=query.match(/value='([^']+)'/)?.[1],parent=query.match(/^'([^']+)' in parents/)?.[1];
    return Response.json({files:files.filter(f=>tag?f.appProperties?.ndTed===tag:f.parents?.[0]===parent)});
  }
  if(init.method==="GET")return Response.json(files.find(f=>f.id===id),{headers:{etag:'"v1"'}});
  if(init.method==="PATCH") {
    const file=files.find(f=>f.id===id);
    assert.equal(file.appProperties.ndTed,"photo01");
    assert.equal(q.get("uploadType"),"media");
    assert.equal(init.headers["If-Match"],'"v1"');
    assert.equal(init.headers["Content-Type"],"image/png");
    assert.deepEqual(init.body,replacement.bytes);
    observed.push("drive");
    file.size=String(init.body.length);
    file.sha256Checksum=sha(init.body);
    if(mode==="lostDrive")throw Error("lost");
    return Response.json(file);
  }
  assert.equal(init.method,"POST");
  observed.push("create");
  const file={id:"f"+files.length,...privateMeta};
  if(q.get("uploadType")==="multipart") {
    const boundary=init.headers["Content-Type"].split("boundary=")[1];
    const parts=init.body.toString("latin1").split("--"+boundary);
    Object.assign(file,JSON.parse(Buffer.from(parts[1].split("\r\n\r\n")[1],"latin1").toString()));
    const bytes=Buffer.from(parts[2].slice(parts[2].indexOf("\r\n\r\n")+4,-2),"latin1");
    file.sha256Checksum=sha(bytes);file.size=String(bytes.length);
  } else Object.assign(file,JSON.parse(init.body));
  files.push(file);
  return Response.json(file);
}
beforeEach(async t=>{
  const privacy=require("../api/_photo-privacy.js");
  t.mock.method(privacy,"contacts",async()=>new Set());
  t.mock.method(privacy,"detectMany",async batch=>batch.map(()=>({phones:[],views:[],panorama:false})));
  mode="";observed=[];errors=[];storage=new Map();row=null;
  files=[{id:"root",mimeType:"application/vnd.google-apps.folder",...privateMeta}];
  originals=await Promise.all([image("#fafafa"),image("#839fbb")]);
  replacement=await image("#242424");
  t.mock.method(SB,"url",()=>"https://crm.invalid");
  t.mock.method(SB,"anon",()=>"test-anon");
  t.mock.method(RT.TOKENS,"ensureAccess",async()=>({ok:true,access_token:"drive-session",
    read_only:false,connector_id:"connector",scopes:["https://www.googleapis.com/auth/drive"]}));
  t.mock.method(RT.deps,"fetch",guarded(google));
  t.mock.method(redaction,"scrub",async (images,number,checkpoint)=>{
    assert.deepEqual(images,originals);
    assert.equal(number,ad.phone);
    assert.equal(checkpoint,screen.checkpoint);
    if(mode==="clean")return {images,redacted:0,matched:0};
    if(mode==="edited")row.data.extra.manual="edited";
    return {images:[replacement,images[1]],redacted:1,matched:1};
  });
  global.fetch=guarded(crm);
  access=await drive.preflight(ctx);
  const {folderId}=await drive.save(ctx,ad,originals,access);
  await drafts.save(ctx,ad,originals,folderId);
  observed=[];
});
afterEach(()=>{global.fetch=originalFetch;assert.deepEqual(errors,[]);});
test("repair commits once, updates only changed photos in the same folder and preserves manual fields",async()=>{
  const prior=structuredClone(row),folderId=row.data.driveFolderId;
  assert.deepEqual(await repair(),{duplicate:true,folderId,redacted:1});
  assert.deepEqual(observed,["commit","stage","drive","crm","cleanup"]);
  assert.equal(files.length,7);
  assert.equal(files[4].sha256Checksum,replacement.hash);
  assert.equal(files[5].sha256Checksum,originals[1].hash);
  assert.deepEqual(row.data,{...prior.data,phoneScrubbed:true,pics:[row.data.pics[0],prior.data.pics[1]],
    photoHashes:[replacement.hash,originals[1].hash]});
  assert.deepEqual(storage.get(row.data.pics[0]),replacement.bytes);
  assert.equal(storage.has(prior.data.pics[0]),false);
  assert.equal(await repair(),null);
  assert.equal(redaction.scrub.mock.callCount(),1);
});
test("new imports marked as reviewed never repeat OCR",async()=>{
  await drafts.save(ctx,ad,originals,row.data.driveFolderId,{phoneScrubbed:true});
  assert.equal(row.data.phoneScrubbed,true);
  assert.equal(await repair(),null);
  assert.equal(redaction.scrub.mock.callCount(),0);
});
test("stale or different identities, foreign albums and tampered photos stay untouched",async()=>{
  const saved=structuredClone(row);
  for(const field of ["sourceId","code","source","sourceLink","city","ownerPhone","driveFolderId","status"]) {
    row=structuredClone(saved);row.data[field]="other";
    assert.equal(await repair(),null);
  }
  row=structuredClone(saved);row.data.pics[0]=row.data.pics[1];
  assert.equal(await repair(),null);
  row=structuredClone(saved);row.data.photoHashes[1]="0".repeat(64);
  assert.equal(await repair(),null);
  row=structuredClone(saved);row.id="legacy";
  assert.equal(await repair(),null);
  assert.deepEqual(observed,[]);
});
test("shared, moved, renamed, duplicate and modified archives fail before commit",async()=>{
  const prior=structuredClone(files);
  for(const [i,patch] of [[1,{ownedByMe:false}],[2,{shared:true}],[3,{appProperties:{ndTed:"other"}}],
    [3,{parents:["other"]}],[4,{sha256Checksum:"x"}],[4,{name:"other"}],[5,{shared:true}],
    [6,{sha256Checksum:"modified"}]]) {
    files=structuredClone(prior);Object.assign(files[i],patch);
    assert.equal(await repair(),null);
  }
  files=structuredClone(prior);files.push({...files[4],id:"copy"});
  assert.equal(await repair(),null);
  assert.deepEqual(observed,[]);
});
test("blocked staff, zero detections, manual changes or a handoff do not write",async()=>{
  mode="blocked";await assert.rejects(repair(),/crm_staff_required/);
  mode="clean";assert.equal(await repair(),null);assert.equal(row.data.phoneScrubbed,undefined);
  mode="cancel";await assert.rejects(repair(),/taken/);
  mode="edited";assert.equal(await repair(),null);
  assert.deepEqual(observed,[]);
});
test("verified staging is mandatory and a dropped Drive response can resume without new files",async()=>{
  mode="stagingFailed";await assert.rejects(repair(),/draft_failed/);
  assert.deepEqual(observed,["commit","stage"]);
  mode="lostDrive";await assert.rejects(repair(),/drive_unconfirmed/);
  assert.equal(row.data.phoneScrubbed,undefined);
  mode="";assert.equal((await repair()).redacted,1);
  assert.deepEqual(observed,["commit","stage","commit","drive","commit","crm","cleanup"]);
  assert.equal(storage.size,2);
});
test("a concurrent edit wins the CAS and prevents any deletion",async()=>{
  mode="race";assert.equal(await repair(),null);
  assert.equal(row.data.status,"Активен");
  assert.ok(row.data.pics.every(path=>storage.has(path)));
  assert.deepEqual(observed,["commit","stage","drive","crm"]);
});
for(const cause of ["sharedPath","lostCRM"])test(cause+" preserves uncertain old objects",async()=>{
  mode=cause;
  assert.equal((await repair()).redacted,1);
  assert.equal(storage.size,3);
  assert.ok(!observed.includes("cleanup"));
});
test("an original Ted archive without unit suffixes permits photo repair only",async()=>{
  const text=Buffer.from([ad.title,ad.city+", "+ad.hood,"Продажба","Източник – "+ad.site+" · "+ad.id,ad.url,
    "Цена – "+ad.price,"Площ – "+ad.area,"Телефон – "+ad.phone,ad.ownerEvidence,"",ad.description,""].join("\n"));
  const doc=files.find(f=>f.name==="Обява.txt");
  doc.size=String(text.length);doc.sha256Checksum=sha(text);
  const previous=structuredClone(doc);
  assert.equal((await repair()).redacted,1);
  assert.deepEqual(doc,previous);
  assert.deepEqual(observed,["commit","stage","drive","crm","cleanup"]);
});
test("an updated web description must not invalidate or replace the original private snapshot",async()=>{
  const delta={...ad,price:99998,description:"Нова цена от собственик."};
  const snapshot=row.data.privDesc;
  assert.equal((await drafts.repair(ctx,delta,access,screen)).redacted,1);
  assert.equal(snapshot,row.data.privDesc);
  assert.equal(row.data.price,ad.price);
});
test("an edited archive shows a specific warning in a live window",async()=>{
  files[6].sha256Checksum="edited";
  await assert.rejects(drafts.repair(ctx,ad,access,{...screen,closed:()=>false}),/archive_text/);
  assert.deepEqual(observed,[]);
});
