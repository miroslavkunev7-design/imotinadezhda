'use strict';
// Campaign only. No private sources, redirects, file cache or image derivatives.
const SB=require('./_supabase-env.js');
const LIMIT=32768, MAX=80;
const SIGN='/object/sign/nd-files';
const photoPath=p=>typeof p==='string' && !p.includes('..') &&
  /^properties\/[A-Za-z0-9_-]{1,96}\/photos\/[A-Za-z0-9_.-]{1,180}\.[jJ][pP][eE]?[gG]$/.test(p);

// Parse the primary TIFF directory only. Corrupt EXIF is not a confirmed orientation.
function orientation(tiff) {
  const order=tiff.toString('ascii',0,2);
  if(order!=='II' && order!=='MM') return null;
  const u16=i=>order==='II'?tiff.readUInt16LE(i):tiff.readUInt16BE(i);
  const u32=i=>order==='II'?tiff.readUInt32LE(i):tiff.readUInt32BE(i);
  if(tiff.length<8 || u16(2)!==42) return null;
  const dir=u32(4);
  if(dir<8 || dir+2>tiff.length) return null;
  const end=dir+2+12*u16(dir);
  if(end>tiff.length) return null;
  let value=0;
  for(let offset=dir+2;offset<end;offset+=12) {
    if(u16(offset)!==0x112) continue;
    if(value || u16(offset+2)!==3 || u32(offset+4)!==1) return null;
    value=u16(offset+8);
    if(value<1 || value>8) return null;
  }
  return value||1;
}

// null means unchecked, false means checked but not 9:16.
function inspect(buf) {
  if(buf.length<4 || buf.readUInt16BE(0)!==0xffd8) return null;
  let at=2,rotate=0,width=0,height=0;
  while(at<buf.length) {
    if(buf[at++]!==0xff) return null;
    while(buf[at]===0xff) at++;
    const marker=buf[at++];
    if(marker===0xda || marker===0xd9) break;
    if(!marker || at+2>buf.length) return null;
    const size=buf.readUInt16BE(at),end=at+size;
    if(size<2 || end>buf.length) return null;
    if(marker===0xe1 && buf.toString('latin1',at+2,Math.min(end,at+8))==='Exif\0\0') {
      const o=orientation(buf.subarray(at+8,end));
      if(!o || (rotate && rotate!==o)) return null;
      rotate=o;
    }
    if(marker>=0xc0 && marker<=0xcf && ![0xc4,0xc8,0xcc].includes(marker)) {
      if(width || size<11 || size!==8+3*buf[at+7] || !buf[at+2]) return null;
      height=buf.readUInt16BE(at+3);
      width=buf.readUInt16BE(at+5);
      if(!height || !width) return null;
    }
    at=end;
  }
  if(!width) return null;
  if(rotate>=5) [width,height]=[height,width];
  return width*16===height*9;
}
async function bounded(response,limit) {
  const reader=response.body.getReader();
  const data=Buffer.alloc(limit);
  let length=0;
  try {
    while(length<limit) {
      const chunk=await reader.read();
      if(chunk.done) break;
      const bytes=chunk.value.subarray(0,limit-length);
      data.set(bytes,length);
      length+=bytes.length;
    }
    return data.subarray(0,length);
  } finally {reader.cancel().catch(()=>{})}
}
async function header(url,signal) {
  const response=await fetch(url,{headers:{Range:'bytes=0-'+(LIMIT-1),Accept:'image/jpeg'},
    method:'GET',cache:'no-store',redirect:'error',signal});
  const range=response.headers.get('content-range');
  const size=Number(response.headers.get('content-length'));
  if(response.redirected || (response.url && response.url!==url) ||
    !/^image\/jpeg(?:;|$)/i.test(response.headers.get('content-type')||'') ||
    !(response.status===206 || (response.status===200 && size>0 && size<=LIMIT)) ||
    (range && !/^bytes 0-\d+\/(?:\d+|\*)$/i.test(range)) || size>LIMIT) {
    response.body?.cancel().catch(()=>{});
    return null;
  }
  return inspect(await bounded(response,LIMIT));
}
module.exports=async function dimensions({feed,refs}={}) {
  if(!Array.isArray(feed) || !Array.isArray(refs) || refs.length>2 ||
    !refs.every(n=>Number.isSafeInteger(n) && n>0)) return [];
  const output=[],groups=[];
  for(const num of new Set(refs)) {
    const rows=feed.filter(r=>r && (r.num===num || r.num===String(num)));
    if(rows.length!==1 || !Array.isArray(rows[0].pics)) continue;
    const pics=[...new Set(rows[0].pics.filter(p=>typeof p==='string' && p.length))];
    const counts={num,total:pics.length,checked:0,vertical:0};
    output.push(counts);
    groups.push({counts,photos:pics.filter(photoPath)});
  }
  // Alternate listings so one large gallery cannot prevent checking the other.
  const selected=new Map();
  for(let i=0;selected.size<MAX && groups.some(g=>i<g.photos.length);i++) {
    for(const g of groups) {
      const p=g.photos[i];
      if(p && selected.size<MAX) selected.set(p,null);
    }
  }
  if(!selected.size) return output;
  const signal=AbortSignal.timeout(25000);
  try {
    const base=new URL(SB.url()),anon=SB.anon();
    if(base.protocol!=='https:' || base.href!==base.origin+'/' || !anon) return output;
    const root=base.origin+'/storage/v1';
    const response=await fetch(root+SIGN,{method:'POST',redirect:'error',cache:'no-store',signal,
      headers:{'Content-Type':'application/json',apikey:anon,Authorization:'Bearer '+anon},
      body:JSON.stringify({expiresIn:120,paths:[...selected.keys()]})});
    if(!response.ok || response.redirected || (response.url && response.url!==root+SIGN)) {
      response.body?.cancel().catch(()=>{});
      return output;
    }
    const signed=JSON.parse((await bounded(response,256*1024)).toString('utf8'));
    if(!Array.isArray(signed)) return output;
    const jobs=new Map();
    for(const row of signed) {
      const path=row?.path,s=row?.signedURL;
      if(!selected.has(path) || row.error || typeof s!=='string') continue;
      const prefix=SIGN+'/'+path+'?token=';
      if(!s.startsWith(prefix) || !/^[a-zA-Z0-9_.-]{1,4096}$/.test(s.slice(prefix.length))) continue;
      jobs.set(path,root+s);
    }
    const queue=[...jobs];
    async function worker() {
      while(queue.length && !signal.aborted) {
        const [path,url]=queue.shift();
        try {selected.set(path,await header(url,signal))} catch { /* leave unchecked */ }
      }
    }
    await Promise.all(Array.from({length:Math.min(queue.length,4)},worker));
    for(const {counts,photos} of groups) for(const path of photos) {
      const value=selected.get(path);
      if(typeof value==='boolean') counts.checked++;
      if(value===true) counts.vertical++;
    }
  } catch { /* Signing or inspection unavailable. No unverified ratios are inferred. */ }
  return output;
};
