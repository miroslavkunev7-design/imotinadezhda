"use strict";
const {test,before} = require("node:test");
const assert = require("node:assert/strict");
const {createHash} = require("node:crypto");
const sharp = require("sharp");
const SB = require("../api/_supabase-env.js");
const drive = require("../api/_olx-drive.js");
const drafts = require("../api/_olx-drafts.js");
const redaction = require("../api/_property-redact.js");
const {persist} = require("../api/_property-import.js");

const hash = b => createHash("sha256").update(b).digest("hex");
const jpeg = bytes => ({bytes,hash:hash(bytes),mime:"image/jpeg",ext:"jpg"});
let original,clean;
before(async()=>{
  const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="920" height="580">'+
    '<rect width="100%" height="100%" fill="#986e52"/>'+
    '<text x="60" y="215" font-family="DejaVu Sans" font-size="54" fill="white">+359 891 23 45 67</text></svg>');
  original=jpeg(await sharp(svg).jpeg().toBuffer());
  clean=jpeg(await sharp({create:{width:920,height:580,channels:3,background:"#986e52"}}).jpeg().toBuffer());
});

function setup(t,opts={}) {
  const privacy=require("../api/_photo-privacy.js");
  t.mock.method(privacy,"contacts",async()=>new Set());
  t.mock.method(privacy,"detectMany",async batch=>batch.map(()=>opts.plan===null ? null : opts.plan || ({phones:[],views:[],panorama:false})));
  const ad={site:"www.olx.bg",phone:"0891234567",photos:["a","a","b"].map(name=>"https://img.olx.bg/images/"+name+".jpg")};
  const calls=[],writes=[],lookups=[],ctx={tenantId:"test-agency"},access={};
  let checks=0;
  t.mock.method(SB,"url",()=>"https://crm.invalid");
  t.mock.method(SB,"serviceRole",()=>"mock-lease");
  t.mock.method(globalThis,"fetch",async(raw,init)=>{
    const url=new URL(raw);
    if(url.origin==="https://img.olx.bg") {
      assert.equal(init.redirect,"error");
      assert.equal(init.credentials,"omit");
      calls.push("download");
      return new Response(original.bytes,{headers:{"Content-Type":"image/jpeg"}});
    }
    assert.equal(url.origin,"https://crm.invalid");
    assert.equal(url.pathname,"/rest/v1/nd_secrets");
    calls.push(init.method==="POST"?"lease":url.searchParams.has("updated_at")?"expiry":"release");
    return new Response(null,{status:204});
  });
  t.mock.method(drafts,"lookup",async(_,listing)=>{
    calls.push("lookup");
    lookups.push(listing.photoHashes.slice());
    return opts.matches?.[lookups.length-1]||null;
  });
  t.mock.method(drafts,"repair",async()=>{
    calls.push("repair");
    return opts.repaired || null;
  });
  if(!opts.real) t.mock.method(redaction,"scrub",async(images,number,checkpoint)=>{
    calls.push("ocr");
    assert.equal(images.length,1);
    assert.equal(number,ad.phone);
    await checkpoint();
    if(opts.failure)throw Error(opts.failure);
    return {images:[clean],redacted:1,matched:1,...opts.output};
  });
  t.mock.method(drive,"save",async(_,listing,images)=>{
    writes.push({store:"drive",images,hashes:listing.photoHashes.slice()});
    if(opts.driveError)throw Error("drive_unconfirmed");
    return {folderId:"folder"};
  });
  t.mock.method(drafts,"save",async(_,listing,images,folderId,flags)=>{
    writes.push({store:"crm",images,hashes:listing.photoHashes.slice(),folderId,flags});
    return {duplicate:false};
  });
  const screen={
    event(phase){calls.push(phase);if(opts.disconnected&&phase==="draft")throw Error("taken");},
    async checkpoint(){calls.push("check");if(++checks===opts.stop)throw Error("taken");},
    async commit(){calls.push("commit");if(opts.stop==="commit")throw Error("taken");}
  };
  return {calls,writes,lookups,ad,run:()=>persist(ctx,ad,()=>true,access,screen)};
}

test("real OCR processes unique images before the lease; both stores get only the same verified bytes",async t=>{
  const m=setup(t,{real:true,disconnected:true});
  assert.deepEqual(await m.run(),{duplicate:false,redacted:1,folderId:"folder"});
  assert.deepEqual(m.calls,["photos","download","download","lookup","check","clean","check","check",
    "expiry","lease","lookup","commit","drive","draft","release"]);
  assert.equal(m.ad.photos.length,1);
  assert.deepEqual(m.writes.map(w=>w.store),["drive","crm"]);
  const [a,b]=m.writes;
  assert.deepEqual(a.images,b.images);
  const digest=hash(a.images[0].bytes);
  assert.notEqual(digest,original.hash);
  assert.deepEqual(m.lookups,[[original.hash],[digest]]);
  assert.deepEqual(a.hashes,[digest]);
  assert.deepEqual(b.hashes,[digest]);
  assert.equal(b.folderId,"folder");
  assert.deepEqual(b.flags,{phoneScrubbed:true});
});
test("the first duplicate skips OCR, lease and both writes",async t=>{
  const m=setup(t,{matches:[{duplicate:true}]});
  assert.deepEqual(await m.run(),{duplicate:true});
  assert.deepEqual(m.calls,["photos","download","download","lookup"]);
  assert.equal(m.writes.length,0);
});
test("existing archived media can only be repaired under the lease",async t=>{
  const repaired={duplicate:true,folderId:"existing",redacted:2};
  const m=setup(t,{matches:[{duplicate:true,driveFolderId:"existing"}],repaired});
  assert.deepEqual(await m.run(),repaired);
  assert.deepEqual(m.calls.slice(-3),["lease","repair","release"]);
  assert.equal(m.writes.length,0);
});
test("a concurrent duplicate suppresses commit and both writes",async t=>{
  const m=setup(t,{matches:[null,{duplicate:true}]});
  assert.deepEqual(await m.run(),{duplicate:true});
  assert.deepEqual(m.calls.slice(-3),["lease","lookup","release"]);
  assert.equal(m.writes.length,0);
});
for(const stop of [1,2,3,"commit"]) test("takeover stops import at checkpoint "+stop,async t=>{
  const m=setup(t,{stop});
  await assert.rejects(m.run(),{message:"taken"});
  assert.equal(m.writes.length,0);
  assert.equal(m.calls.includes("release"),stop==="commit");
});
test("ambiguous OCR results never enter the lease",async t=>{
  const m=setup(t,{failure:"photo_ocr_uncertain"});
  await assert.rejects(m.run(),{message:"photo_ocr_uncertain"});
  assert.equal(m.calls.includes("lease"),false);
  assert.equal(m.writes.length,0);
});
for(const [reason,output] of Object.entries({
  partial:()=>({images:[]}),
  digest:()=>({images:[{...clean,hash:original.hash}]}),
  truncated:()=>({images:[jpeg(clean.bytes.subarray(0,200))]}),
  oversized:()=>({images:[jpeg(Buffer.alloc(5000001))]}),
  count:()=>({redacted:0}),
  dimensions:async()=>({images:[jpeg(await sharp(clean.bytes).resize(300).jpeg().toBuffer())]})
}))test("reject "+reason+" before any write",async t=>{
  const m=setup(t,{output:await output()});
  await assert.rejects(m.run(),{message:"photo_error"});
  assert.equal(m.calls.includes("lease"),false);
  assert.equal(m.writes.length,0);
});
test("Drive failure leaves no unbacked draft and releases the lease",async t=>{
  const m=setup(t,{driveError:true});
  await assert.rejects(m.run(),{message:"drive_unconfirmed"});
  assert.deepEqual(m.writes.map(w=>w.store),["drive"]);
  assert.equal(m.calls.at(-1),"release");
});
test("an unverified outdoor view prevents both Drive and CRM writes",async t=>{
  const m=setup(t,{plan:null});
  await assert.rejects(m.run(),{message:"photo_ocr_uncertain"});
  assert.equal(m.writes.length,0);
});
test("the imported draft and Drive receive the same protected view",async t=>{
  const m=setup(t,{plan:{phones:[],views:[[[100,100],[100,600],[600,600],[600,100]]],panorama:false}});
  await m.run();
  const [a,b]=m.writes;
  assert.notEqual(a.images[0].hash,clean.hash);
  assert.deepEqual(a.images,b.images);
  assert.deepEqual(b.hashes,[hash(b.images[0].bytes)]);
});
