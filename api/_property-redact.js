"use strict";
// No network OCR, temporary images, contact logs or text output. One local worker per gallery.
const {createHash} = require("node:crypto");
const {dirname} = require("node:path");
const {phone} = require("./_property-sources.js");
const hash = b => createHash("sha256").update(b).digest("hex");
const formats = new Map([["jpg","jpeg"],["png","png"],["webp","webp"]]);
const options = {limitInputPixels:24000000,failOn:"warning"};
const fail = code => { throw Error(code); };
const invalid = () => fail("photo_error");
const uncertain = () => fail("photo_ocr_uncertain");

async function validate(sharp,image) {
  const format = formats.get(image?.ext);
  if (!format || image.mime !== "image/" + format || !Buffer.isBuffer(image.bytes) ||
      !image.bytes.length || image.bytes.length > 5000000 || hash(image.bytes) !== image.hash) invalid();
  const m = await sharp(image.bytes,options).metadata().catch(invalid);
  if (m.format !== format || (m.pages || 1) !== 1 || Math.min(m.width,m.height) < 96 ||
      Math.max(m.width,m.height) > 10000) invalid();
  const rotated = m.orientation >= 5 && m.orientation <= 8;
  return {format,width:rotated ? m.height : m.width,height:rotated ? m.width : m.height};
}

// Isolate high-contrast type on cluttered photographs. A red overlay often vanishes
// entirely when it and the room behind it have similar luminance.
function* planes(data) {
  const masks = [
    (r,g,b) => r - Math.max(g,b) > 54,
    (r,g,b) => Math.max(g,b) - r > 55,
    (r,g,b) => Math.max(r,g,b) - Math.min(r,g,b) > 86,
    (r,g,b) => Math.min(r,g,b) > 233,
    (r,g,b) => Math.max(r,g,b) < 32
  ];
  for (const mask of masks) {
    let ink = 0;
    const pixels = Buffer.alloc(data.length / 3,255);
    for (let i=0, j=0; i<data.length; i+=3,j++) {
      if (mask(data[i],data[i+1],data[i+2])) { pixels[j]=0; ink++; }
    }
    if (ink >= 70 && ink < pixels.length * .92) yield [pixels,mask===masks[3]];
  }
}

// Bright windows and signs can merge with a white overlay in the normal
// threshold pass. Keep rows of similarly sized connected glyphs for a second
// read. Components alone never trigger a redaction, OCR must find a phone.
function glyphs(data,width,height,white) {
  const mask=Buffer.alloc(width*height,255);
  for(let n=0,j=0;n<mask.length;n++,j+=3) {
    const r=data[j],g=data[j+1],b=data[j+2];
    if(white ? Math.min(r,g,b)>245 : r-Math.max(g,b)>54) mask[n]=0;
  }
  const stack=new Int32Array(mask.length), boxes=[];
  function visit(index){
    if(mask[index]!==0)return;
    mask[index]=1;
    stack[length++]=index;
  }
  let length=0;
  for(let n=0;n<mask.length;n++){
    if(mask[n])continue;
    let left=width,right=0,top=height,bottom=0,count=0;
    visit(n);
    while(length){
      const id=stack[--length],x=id%width,y=(id/width)|0;
      count++;
      left=Math.min(left,x);right=Math.max(right,x);
      top=Math.min(top,y);bottom=Math.max(bottom,y);
      if(x)visit(id-1);
      if(x+1<width)visit(id+1);
      if(y)visit(id-width);
      if(y+1<height)visit(id+width);
    }
    const w=right-left+1,h=bottom-top+1,density=count/(w*h);
    if(h>=12 && w/h>.15 && w/h<1.6 && density>.1 && density<.9)
      boxes.push({left,right,top,bottom,h,center:(top+bottom)/2});
  }
  if(boxes.length<6)return null;
  const output=Buffer.alloc(mask.length,255);
  let kept=0;
  for(const a of boxes){
    let aligned=0;
    for(const b of boxes){
      if(Math.abs(b.center-a.center)<a.h*.18 && b.h>=.60*a.h && b.h<1.6*a.h && ++aligned>=6)break;
    }
    if(aligned<6)continue;
    kept++;
    for(let y=a.top;y<=a.bottom;y++)mask.copy(output,y*width+a.left,y*width+a.left,y*width+a.right+1);
  }
  return kept>=6 ? output : null;
}

function candidates(blocks,found,pending,own) {
  if (!Array.isArray(blocks)) uncertain();
  for (const block of blocks) for (const para of block.paragraphs) for (const line of para.lines) {
    let words = [];
    function finish() {
      if (!words.length) return;
      const group = words;
      words = [];
      const raw = group.map(w=>w.text).join(" ").trim();
      const digits = raw.replace(/\D/g,"");
      if (digits.length < 6 || /^\d{1,4}[./-]\d{1,2}[./-]\d{2,4}$/.test(raw)) return;
      const compact = raw.replace(/[\s()/.\-]/g,"");
      const bg = phone(compact);
      if(own?.has(require("./_photo-privacy.js").canonical(compact)))return;
      const foreign = /^(?:\+|00)(?!359)[1-9]\d{7,14}$/.test(compact);
      const probable = digits.length >= 9 || /^(?:\+|00|0[2-9]|359)/.test(compact);
      if (!probable) return;
      const boxes = group.map(w => w.bbox);
      const box = {x0:Math.min(...boxes.map(b=>b.x0)),y0:Math.min(...boxes.map(b=>b.y0)),
        x1:Math.max(...boxes.map(b=>b.x1)),y1:Math.max(...boxes.map(b=>b.y1))};
      const height = box.y1 - box.y0, width = box.x1 - box.x0;
      const confidence = group.reduce((a,w)=>a+w.confidence,0) / group.length;
      if (!Number.isFinite(width+height+confidence) || height <= 0 || width <= 0) uncertain();
      if ((bg || foreign) && width >= 2.5 * height && confidence >= 48) {
        found.push({...box,verified:confidence >= 82 ? bg : ""});
      } else pending.push(box);
    }
    for (const word of line.words) {
      if (!/[+\d]/.test(word.text)) continue;
      const prev = words.at(-1)?.bbox;
      if (prev && (word.text.startsWith("+") || word.bbox.x0-prev.x1 > 1.15*(prev.y1-prev.y0))) finish();
      words.push(word);
    }
    finish();
  }
}

async function redact(sharp,worker,image,meta,verified,overlay,own) {
  const side = Math.min(1800,Math.max(1080,meta.width,meta.height));
  let pixels;
  let input=sharp(image.bytes,options).rotate().flatten({background:"white"});
  if(overlay){
    pixels=await input.toColourspace("srgb").removeAlpha().raw().toBuffer().catch(invalid);
    if(pixels.length!==meta.width*meta.height*3)invalid();
    require("./_property-fill.js").erase(pixels,meta.width,meta.height,[overlay]);
    input=sharp(pixels,{raw:{width:meta.width,height:meta.height,channels:3}});
  }
  // Always run the full-image checks, including on photos with a confirmed strip.
  const {data,info} = await input
    .resize(side,side,{fit:"inside"}).toColourspace("srgb").removeAlpha().raw()
    .toBuffer({resolveWithObject:true}).catch(invalid);
  const {width,height} = info;
  if (info.channels !== 3) invalid();
  const found = [], pending = [];
  async function scan(input,channels,white=false) {
    const png = await sharp(input,{raw:{width,height,channels}}).greyscale().png().toBuffer();
    const result = await worker.recognize(png,{}, {blocks:true,text:false});
    const prev=found.length;
    candidates(result.data.blocks,found,pending,own);
    if(white)for(let k=prev;k<found.length;k++)found[k].white=true;
  }
  await scan(data,3);
  for (const [plane,white] of planes(data)) await scan(plane,1,white);
  for (const white of [true,false]) {
    const typed = glyphs(data,width,height,white);
    if (!typed) continue;
    // Narrow wide display fonts to a normal digit aspect ratio for recognition.
    const scale = white ? 1 : .5;
    const w = Math.round(width*.65*scale), h = Math.round(height*scale);
    const png = await sharp(typed,{raw:{width,height,channels:1}}).resize(w,h,{fit:"fill"}).png().toBuffer();
    const result = await worker.recognize(png,{}, {blocks:true,text:false});
    const hits=[], incomplete=[];
    candidates(result.data.blocks,hits,incomplete,own);
    const original = b => ({...b,white,x0:b.x0*width/w,x1:b.x1*width/w,y0:b.y0*height/h,y1:b.y1*height/h});
    found.push(...hits.map(original));
    pending.push(...incomplete.map(original));
  }
  // An incomplete read is safe only when another pass covers the same area.
  for (const p of pending) {
    if (!found.some(b => {
      const margin = Math.max(3,Math.ceil((b.y1-b.y0)*.14));
      return p.x0>=b.x0-margin && p.x1<=b.x1+margin && p.y0<b.y1 && p.y1>b.y0;
    })) uncertain();
  }
  if (!found.length && !overlay) return {image,changed:false,matched:false};
  const overlays = found.map(b => {
    const pad = Math.max(3,Math.ceil((b.y1-b.y0)*.14));
    const left = Math.max(0,Math.floor((b.x0-pad)*meta.width/width));
    const top = Math.max(0,Math.floor((b.y0-pad)*meta.height/height));
    const w = Math.min(meta.width,Math.ceil((b.x1+pad)*meta.width/width)) - left;
    const h = Math.min(meta.height,Math.ceil((b.y1+pad)*meta.height/height)) - top;
    if (w*h > meta.width*meta.height*.20 || w <= 0 || h <= 0) uncertain();
    return {left,top,width:w,height:h,white:b.white};
  });
  pixels??=await sharp(image.bytes,options).rotate().flatten({background:"white"})
    .toColourspace("srgb").removeAlpha().raw().toBuffer().catch(invalid);
  if(pixels.length!==meta.width*meta.height*3)invalid();
  require("./_property-fill.js").erase(pixels,meta.width,meta.height,overlays);
  const bytes = await sharp(pixels,{raw:{width:meta.width,height:meta.height,channels:3}})
    .toFormat(meta.format,meta.format === "png" ? {} : {quality:93}).toBuffer().catch(invalid);
  if (!bytes.length || bytes.length > 5000000) invalid();
  const output = {bytes,hash:hash(bytes),mime:image.mime,ext:image.ext};
  return {image:output,changed:true,matched:!!verified && (overlay?.matched || found.some(b=>b.verified===verified))};
}

async function scrub(images,verifiedPhone,checkpoint,site,own) {
  if (!Array.isArray(images) || !images.length || images.length > 40) invalid();
  let timer, worker, expired = false;
  const verified = phone(verifiedPhone);
  const work = async () => {
    const sharp = require("sharp");
    const meta = [];
    for (const image of images) meta.push(await validate(sharp,image));
    const {createWorker,PSM} = require("tesseract.js");
    const langPath = dirname(require.resolve("@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz"));
    worker = await createWorker("eng",1,{
      workerPath:require.resolve("tesseract.js/src/worker-script/node/index.js"),
      langPath,gzip:true,cacheMethod:"none",logger:()=>{},errorHandler:()=>{}
    });
    if (expired) return worker.terminate();
    await worker.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT,tessedit_char_whitelist:"0123456789+./() -",user_defined_dpi:"150"});
    const strips=site==="www.imot.bg" ? await require("./_property-imot-overlay.js").find(
      sharp,worker,images,meta,verified,checkpoint,own) : [];
    const output = [];
    let redacted = 0, matched = 0;
    for (let i=0;i<images.length;i++) {
      await checkpoint?.();
      const r = await redact(sharp,worker,images[i],meta[i],verified,strips[i],own);
      output.push(r.image);
      if (r.changed) redacted++;
      if (r.matched) matched++;
    }
    return {images:output,redacted,...(verifiedPhone === undefined ? {} : {matched})};
  };
  try {
    return await Promise.race([work(),new Promise((_,reject)=>{
      timer=setTimeout(()=>{ expired=true; reject(Error("timeout")); },105000);
    })]);
  } catch (e) {
    if (e?.message === "taken" || e?.message === "photo_error" || e?.message === "photo_ocr_uncertain") throw e;
    fail("photo_ocr_unavailable");
  } finally {
    clearTimeout(timer);
    if (worker) await worker.terminate().catch(()=>{});
  }
}
module.exports = {scrub};
