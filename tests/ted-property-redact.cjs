"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
// Synthetic contact overlays on a generated room. No live photos or outside OCR.
const sharp=require("sharp"),{scrub}=require("../api/_property-redact"),hash=b=>require("crypto").createHash("sha256").update(b).digest("hex");
const target='+359 89'+'1 23 45 67';
const local='088'+'8 76 54 32';
async function room(first=target,second="",color="#f02323",ext='png',secondColor=color){
const svg=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="650">
<defs><linearGradient id="wall"><stop stop-color="#61605a"/><stop offset="1" stop-color="#cecec6"/></linearGradient></defs>
<path fill="url(#wall)" d="M0 0h1000v650H0z"/>
<path fill="#9b7662" d="M0 518h1000v132H0z"/>
<path fill="#aaadb8" d="M0 0h1000L810 80H120z"/>
<rect fill="#94ceeb" x="595" y="130" width="200" height="280" stroke="#fdfcf8" stroke-width="14"/>
<path stroke="#fdfcf8" stroke-width="10" d="M695 130v280M595 250h200"/>
<rect fill="#795441" x="110" y="384" width="420" height="160" rx="38"/>
<rect fill="#a38269" x="105" y="453" width="430" height="59" rx="24"/>
<g font-family="DejaVu Sans" font-weight="bold" font-size="46" fill="${color}">
<text x="60" y="218">${first}</text><text x="60" y="355" fill="${secondColor}">${second}</text></g>
<text fill="#f3f2f1" font-family="DejaVu Sans" x="660" y="595" font-size="35">HOMES 2026</text>
</svg>`);
const fmt=ext==='jpg'?'jpeg':ext;
const bytes=await sharp(svg).toFormat(fmt).toBuffer();
return {bytes,hash:hash(bytes),ext,mime:"image/"+fmt};
}

async function crop(image,top,left,width,height) {
  return sharp(image.bytes).extract({top,left,width,height}).removeAlpha().raw().toBuffer();
}
test("a red international and a local number are both obscured while a separate watermark is unchanged", async () => {
  const before = await room(target,local);
  const out = await scrub([before],target.replace("+359 ","0").replace(/ /g,""));
  assert.equal(out.redacted,1);
  assert.equal(out.matched,1);
  assert.deepEqual(Object.keys(out).sort(),["images","matched","redacted"]);
  const after = out.images[0];
  assert.deepEqual(Object.keys(after).sort(),["bytes","ext","hash","mime"]);
  assert.notEqual(after.hash,before.hash);
  assert.equal(after.hash,hash(after.bytes));
  assert.deepEqual(await crop(after,553,650,350,55),await crop(before,553,650,350,55));
  for (const y of [170,307]) {
    const patch = await crop(after,y,50,550,60);
    let red = 0;
    for (let i=0;i<patch.length;i+=3) if(patch[i]-Math.max(patch[i+1],patch[i+2])>54) red++;
    assert.equal(red,0);
  }
});
test("JPEG, WebP and PNG overlays are all obscured even if a different contact was verified",async () => {
  const files = await Promise.all([room(target,"","#ffffff","jpg"),room(target,"","#070707","webp"),room(target,"","#1f31d6")]);
  const out = await scrub(files,local);
  assert.equal(out.redacted,3);
  assert.equal(out.matched,0);
  for (const [i,image] of out.images.entries()) {
    assert.equal(image.ext,files[i].ext);
    assert.equal(image.mime,files[i].mime);
    assert.equal(image.hash,hash(image.bytes));
    assert.notEqual(image.hash,files[i].hash);
  }
});
test("no contact text leaves original bytes and unrelated year untouched",async () => {
  const image = await room("");
  const r = await scrub([image]);
  assert.equal(r.redacted,0);
  assert.equal(r.images[0].bytes,image.bytes);
  assert.equal("matched" in r,false);
});
test("a white phone on the wall and a separate red phone are both removed",async () => {
  const image = await room(target,local,"#ffffff","png","#f02323");
  const {images,redacted} = await scrub([image]);
  assert.equal(redacted,1);
  const white = await crop(images[0],170,50,510,60);
  const red = await crop(images[0],307,50,510,60);
  let visible=0;
  for(let i=0;i<white.length;i+=3) {
    if(Math.min(white[i],white[i+1],white[i+2])>243)visible++;
    if(red[i]-Math.max(red[i+1],red[i+2])>54)visible++;
  }
  assert.equal(visible,0);
  assert.deepEqual(await crop(images[0],553,650,350,55),await crop(image,553,650,350,55));
});
test("manual takeover between photos aborts the entire gallery",async () => {
  const image=await room("");
  let attempts=0;
  await assert.rejects(scrub([image,image],undefined,async()=>{
    if(++attempts===2)throw Error("taken");
  }),{message:"taken"});
  assert.equal(attempts,2);
});
test("incomplete telephone fragments hold the entire gallery for review",async () => {
  await assert.rejects(scrub([await room("089 123 45")]),{message:"photo_ocr_uncertain"});
});
test("invalid inputs and worker failure never return unreviewed content or raw OCR errors",async t => {
  const image = await room();
  const bytes = Buffer.from("corrupt");
  for (const invalid of [[],[{...image,bytes,hash:hash(bytes)}],[{...image,hash:"forged"}],[{...image,ext:"jpg"}]]) {
    await assert.rejects(scrub(invalid),{message:"photo_error"});
  }
  t.mock.method(require("tesseract.js"),"createWorker",async () => { throw Error("sensitive worker error"); });
  await assert.rejects(scrub([image]),{message:"photo_ocr_unavailable"});
});
test("gallery detection needs two matching reads and matching strokes on each individual photo",async()=>{
  const {find}=require("../api/_property-imot-overlay.js");
  const width=1600,height=900;
  const samples=await Promise.all([true,true,true,false].map(async(overlay,n)=>{
    const svg=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900">
      <rect width="1600" height="900" fill="rgb(${110+n*8},${115+n*7},${110+n*6})"/>
      ${overlay?'<text x="54" y="445" style="fill:#d42121;font-family:DejaVu Sans;font-size:42px;font-weight:bold;">0888881212</text>':''}</svg>`);
    return {bytes:await sharp(svg).jpeg().toBuffer()};
  }));
  function worker(disagree){
    let idx=0;
    return {recognize:async()=>({data:{blocks:[{paragraphs:[{lines:[{
      confidence:96,text:disagree?"088102125"+(idx++):"0888881212",bbox:{x0:27,y0:14,x1:467,y1:69}
    }]}]}]}})};
  }
  const meta=samples.map(()=>({width,height}));
  const boxes=await find(sharp,worker(false),samples,meta,"0888881212");
  assert.deepEqual(boxes.map(b=>b?.matched||false),[true,true,true,false]);
  assert.ok(!JSON.stringify(boxes).includes("0888881212"));
  assert.deepEqual(await find(sharp,worker(true),samples,meta,""),[]);
});
test("a smaller gallery is verified at the same confidence and only in the matched area",async()=>{
  const {find}=require("../api/_property-imot-overlay.js");
  const width=800,height=450;
  const samples=await Promise.all([0,1,2].map(async n=>{
    const svg=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450"><rect width="800" height="450" fill="#bcbcbc"/>
    <text x="27" y="222" style="fill:#d7b1b1;font-family:DejaVu Sans;font-size:21px;font-weight:bold;">0888881212</text></svg>`);
    return {bytes:await sharp(svg).png().toBuffer()};
  }));
  function worker(confidence){
    return {recognize:async png=>({data:{blocks:(await sharp(png).metadata()).width!==408?[]:[{paragraphs:[{lines:[{
      confidence,text:"0888881212",bbox:{x0:21,y0:14,x1:374,y1:69}
    }]}]}]}})};
  }
  const meta=samples.map(()=>({width,height}));
  const boxes=await find(sharp,worker(93),samples,meta,"0888881212");
  assert.equal(boxes.length,3);
  assert.ok(boxes.every(b=>b&&b.matched&&b.left>0&&b.left<30&&b.width<180&&b.top>195&&b.top<214));
  assert.deepEqual(await find(sharp,worker(65),samples,meta,""),[]);
});
