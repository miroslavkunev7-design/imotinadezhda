// Fake Google account and in-memory Drive. No network or CRM records.
"use strict";
const {test,beforeEach}=require("node:test");
const assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const RT=require("../packages/connectors/runtime.js");
const {preflight,save}=require("../api/_olx-drive.js");
const ctx={tenantId:"test",userId:"user",token:"test-jwt"};
const ad={id:"abcA1",city:"Бургас",title:"Апартамент",site:"www.olx.bg",
  url:"https://www.olx.bg/d/ad/test-IDabcA1.html",phone:"+359000000000",
  price:"100 000 €",description:"Тестова обява",ownerEvidence:"Собственик"};
const sha=b=>createHash("sha256").update(b).digest("hex");
const images=[0,1].map(i=>{
  const bytes=Buffer.from([255,216,255,0,9,13,10,i,255,217]);
  return {bytes,mime:"image/jpeg",ext:"jpg",hash:sha(bytes)};
});
const folder="application/vnd.google-apps.folder";
const defaults={trashed:false,shared:false,ownedByMe:true};
let auth,files,contents,timeoutKey,breakListing;
beforeEach(()=>{
  files=[{id:"my-drive",mimeType:folder,...defaults}];
  contents=new Map();
  timeoutKey=breakListing=null;
  auth={ok:true,access_token:"test-access",connector_id:"connector",read_only:false,
    scopes:["https://www.googleapis.com/auth/drive"]};
});
RT.TOKENS.ensureAccess=async (who,provider)=>{
  assert.deepEqual(who,ctx);assert.equal(provider,"drive");return auth;
};
globalThis.fetch=async()=>{throw Error("Offline test");};
RT.deps.fetch=async (target,init)=>{
  const url=new URL(target),q=url.searchParams;
  assert.equal(url.origin,"https://www.googleapis.com");
  assert.equal(init.redirect,"error");
  assert.equal(init.headers.Authorization,"Bearer test-access");
  assert.ok(!target.includes(ad.phone));
  assert.ok(q.get("fields").includes("ownedByMe"));
  if(init.method==="GET"&&q.has("q")){
    if(breakListing)return Response.json({files:[],...breakListing});
    const query=q.get("q");
    const key=query.match(/value='([^']+)'/)?.[1];
    const parent=query.match(/^'([^']+)' in parents/)?.[1];
    assert.ok(key||parent);
    return Response.json({files:files.filter(f=>key?f.appProperties?.ndTed===key:f.parents?.[0]===parent)});
  }
  if(init.method==="GET"){
    const id=url.pathname.split("/").pop();
    return Response.json(id==="root"?files[0]:files.find(f=>f.id===id));
  }
  assert.equal(init.method,"POST");
  const file={id:"item-"+files.length,...defaults};
  if(q.get("uploadType")==="multipart"){
    assert.equal(url.pathname,"/upload/drive/v3/files");
    const delimiter=init.headers["Content-Type"].split("boundary=")[1];
    const body=init.body.toString("latin1");
    const parts=body.split("--"+delimiter);
    assert.equal(parts.length,4);
    Object.assign(file,JSON.parse(Buffer.from(parts[1].split("\r\n\r\n")[1],"latin1").toString()));
    const bytes=Buffer.from(parts[2].slice(parts[2].indexOf("\r\n\r\n")+4,-2),"latin1");
    contents.set(file.id,bytes);
    file.sha256Checksum=sha(bytes);file.size=String(bytes.length);
  } else {
    assert.equal(url.pathname,"/drive/v3/files");
    Object.assign(file,JSON.parse(init.body));
    assert.equal(file.mimeType,folder);
  }
  assert.equal(file.parents.length,1);
  files.push(file);
  if(timeoutKey===file.appProperties.ndTed)throw Error("timeout after write");
  return Response.json(file);
};

test("private per-city archive preserves original bytes and text, same ad retries reuse it",async()=>{
  const access=await preflight(ctx);
  assert.equal(JSON.stringify(access),"{}");
  const result=await save(ctx,ad,images,access);
  assert.deepEqual(result,{folderId:files[3].id});
  assert.equal(files[1].name,"ИМОТИ · Тед");
  assert.equal(files[2].name,ad.city);
  for(const field of ["site","id","title"])assert.ok(files[3].name.includes(ad[field]));
  assert.deepEqual(contents.get(files[4].id),images[0].bytes);
  assert.deepEqual(contents.get(files[5].id),images[1].bytes);
  for(const k of ["description","phone","price","url"])assert.ok(contents.get(files[6].id).toString().includes(ad[k]));
  assert.deepEqual(await save(ctx,ad,images,await preflight(ctx)),result);
  assert.equal(files.length,7);
  await save(ctx,{...ad,id:"imot555",site:"www.imot.bg",url:"https://www.imot.bg/obiava-555",city:"Шумен"},images,access);
  assert.equal(files.length,12);
  assert.equal(files[7].name,"Шумен");
  assert.equal(files[7].parents[0],files[1].id);
});
test("no write with an unconnected, read-only or mismatched account",async()=>{
  const access=await preflight(ctx);
  for(const field of ["userId","tenantId","token"])
    await assert.rejects(save({...ctx,[field]:"different"},ad,images,access),/drive_required/);
  await assert.rejects(save(ctx,ad,images,{}),/drive_required/);
  for(const change of [{ok:false},{read_only:true},{scopes:["https://www.googleapis.com/auth/drive.readonly"]}]){
    auth={...auth,ok:true,read_only:false,...change};
    await assert.rejects(preflight(ctx),/drive_required/);
  }
  assert.equal(files.length,1);
});
test("recovery after uncertain write only adds missing files",async()=>{
  const access=await preflight(ctx);
  timeoutKey="photo01";
  await assert.rejects(save(ctx,ad,images,access),/drive_unconfirmed/);
  assert.equal(files.length,6);
  assert.ok(!files.some(f=>f.name==="Обява.txt"));
  await save(ctx,ad,images,access);
  assert.equal(files.length,7);
});
test("unsafe storage, wrong parent, duplicate folders and altered files all fail closed",async()=>{
  const access=await preflight(ctx);
  await save(ctx,ad,images,access);
  for(const [index,patch] of [[1,{shared:true}],[2,{trashed:true}],[3,{ownedByMe:false}],
      [3,{parents:["other"]}],[4,{sha256Checksum:"mismatch"}],[6,{shared:undefined}]]){
    const original=files[index];
    files[index]={...original,...patch};
    await assert.rejects(save(ctx,ad,images,access),/drive_private|drive_unconfirmed/);
    files[index]=original;
  }
  files.push({...files[3],id:"copy"});
  await assert.rejects(save(ctx,ad,images,access),/drive_private/);
  assert.equal(files.length,8);
});
test("no writes on incomplete search, missing phone, missing images or corrupt input",async()=>{
  const access=await preflight(ctx);
  await assert.rejects(save(ctx,{...ad,phone:""},images,access),/drive_incomplete/);
  await assert.rejects(save(ctx,ad,[],access),/drive_incomplete/);
  await assert.rejects(save(ctx,ad,[{...images[0],hash:"bad"}],access),/drive_incomplete/);
  for(breakListing of [{nextPageToken:"more"},{incompleteSearch:true}])
    await assert.rejects(save(ctx,ad,images,access),/drive_unconfirmed/);
  assert.equal(files.length,1);
});
