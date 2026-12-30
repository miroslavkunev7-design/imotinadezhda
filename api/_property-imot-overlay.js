"use strict";
// Some Imot.bg galleries repeat translucent red digits in a narrow strip
// at mid-height. Use the gallery only to separate the text from the room.
// Validate the presence of the same strokes in each frame independently.
const {phone}=require("./_property-sources.js");
const W=340,H=64;
const raw={width:W,height:H,channels:1};

async function sample(sharp,image,meta,scale) {
  const crop={left:Math.round(36*scale),top:Math.floor(meta.height/2)-Math.round(48*scale),
    width:Math.round(W*scale),height:Math.round(H*scale)};
  if(crop.left+crop.width>meta.width||crop.top<0||crop.top+crop.height>meta.height)return null;
  const data=await sharp(image.bytes,{limitInputPixels:24000000,failOn:"warning"}).rotate().extract(crop)
    .resize(W,H,{fit:"fill"}).flatten({background:"white"}).toColourspace("srgb").removeAlpha().raw().toBuffer();
  const red=new Int16Array(W*H);
  for(let n=0;n<red.length;n++)red[n]=data[n*3]-data[n*3+1];
  return {crop,red};
}

function median(rows) {
  const values=new Int16Array(rows.length), out=new Int16Array(W*H);
  for(let i=0;i<out.length;i++){
    for(let n=0;n<rows.length;n++)values[n]=rows[n].red[i];
    out[i]=values.sort()[values.length>>1];
  }
  return out;
}

async function read(sharp,worker,red,verified,scale,own) {
  const votes=new Map();
  // JPEG downsampling weakens the translucent red ink. Restore the digit
  // aspect ratio on smaller copies without relaxing the OCR confidence test.
  const sx=scale<.9 ? 1.2 : 1.5;
  for(const threshold of scale<.9 ? [17,18,14,15,20,26] : [26,32,45,20]){
    const mask=Buffer.from(red.map(v=>v>threshold?0:255));
    const png=await sharp(mask,{raw}).resize(W*sx,H*1.5,{fit:"fill"}).png().toBuffer();
    const {data}=await worker.recognize(png,{tessedit_pageseg_mode:"7",tessedit_char_whitelist:"0123456789"},
      {blocks:true,text:false});
    const lines=data.blocks?.flatMap(b=>b.paragraphs.flatMap(p=>p.lines));
    if(lines?.length!==1)continue;
    const {text,confidence,bbox}=lines[0],value=phone(text);
    if(!value||confidence<82||!bbox||bbox.x1-bbox.x0<320||bbox.y1-bbox.y0<20||bbox.y1-bbox.y0>80)continue;
    const prev=votes.get(value);
    if(prev){
      if(own?.has(value))return null;
      return {x0:Math.min(prev.x0,bbox.x0)/sx,x1:Math.max(prev.x1,bbox.x1)/sx,
        y0:Math.min(prev.y0,bbox.y0)/1.5,y1:Math.max(prev.y1,bbox.y1)/1.5,matched:value===verified};
    }
    votes.set(value,bbox);
  }
  return null;
}

// Remove the local red cast of walls, furniture and sunlight, then compare
// signed edge contrast. A single red object must not count as a phone line.
async function edges(sharp,red) {
  const shifted=Buffer.from(red.map(v=>128+Math.max(-127,Math.min(127,v))));
  const smooth=await sharp(shifted,{raw}).blur(6).greyscale().raw().toBuffer();
  return red.map((_,n)=>Math.max(-24,Math.min(24,shifted[n]-smooth[n])));
}

function compare(template,frame,box) {
  let minimum=1,score=0;
  for(let part=0;part<4;part++){
    let a=0,b=0,dot=0;
    const x0=Math.floor(box.x0+part*(box.x1-box.x0)/4),x1=Math.floor(box.x0+(part+1)*(box.x1-box.x0)/4);
    for(let y=Math.floor(box.y0);y<box.y1;y++)for(let x=x0;x<x1;x++){
      const n=y*W+x,p=template[n],q=frame[n];
      a+=p*p;b+=q*q;dot+=p*q;
    }
    const v=a&&b?dot/Math.sqrt(a*b):0;
    minimum=Math.min(v,minimum);score+=v;
  }
  return minimum>.50&&score/4>.67;
}

async function find(sharp,worker,images,meta,verified,checkpoint,own) {
  if(images.length<2)return [];
  const factors=new Set([1,Math.max(...meta.map(m=>m.width))/1600]);
  for(const scale of factors) {
    if(scale<.3||scale>3)continue;
    const rows=[];
    for(let i=0;i<images.length;i++) {
      if(i%4===0)await checkpoint?.();
      rows.push(await sample(sharp,images[i],meta[i],scale));
    }
    const usable=rows.filter(Boolean);
    if(usable.length<2)continue;
    const red=median(usable);
    const box=await read(sharp,worker,red,verified,scale,own);
    if(!box)continue;
    const template=await edges(sharp,red);
    const result=[];
    for(const row of rows){
      if(!row||!compare(template,await edges(sharp,row.red),box)){
        result.push(null);
        continue;
      }
      const {crop}=row, sx=crop.width/W,sy=crop.height/H;
      const left=Math.max(0,crop.left+Math.floor((box.x0-5)*sx));
      const top=Math.max(0,crop.top+Math.floor((box.y0-5)*sy));
      const right=crop.left+Math.ceil(Math.min(W,box.x1+5)*sx);
      const bottom=crop.top+Math.ceil(Math.min(H,box.y1+5)*sy);
      result.push({left,top,width:right-left,height:bottom-top,matched:box.matched});
    }
    if(result.filter(Boolean).length>=2)return result;
  }
  return [];
}
module.exports={find};
