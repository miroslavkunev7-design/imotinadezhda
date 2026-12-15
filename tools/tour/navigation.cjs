// Compile the existing 5 cm collision grid once. This keeps the clearance
// transform and component search off the first frame at a new landing.
// Camera coordinates, paths and animation are still evaluated in real time.
'use strict';
const {buildSync}=require('esbuild');
const {runInThisContext}=require('node:vm');
const path=require('node:path');

function paths(root,packed){
  const built=buildSync({
    entryPoints:[path.join(root,'paths.js')],bundle:true,write:false,
    target:'es2020',platform:'node',format:'cjs',
    define:packed?{WALK_FIELDS:JSON.stringify(packed)}:{}
  });
  const m={exports:{}};
  runInThisContext('(function(module,exports){'+built.outputFiles[0].text+'\n})')(m,m.exports);
  return m.exports;
}

// Store the XOR between successive rows as (run length, value) pairs.
// Identical floors and repeated door configurations share their masks.
function encode(bytes,width){
  const delta=bytes.slice();
  for(let i=width;i<delta.length;i++)delta[i]^=bytes[i-width];
  const out=[];
  for(let i=0;i<delta.length;){
    let next=i+1;
    while(next<delta.length&&delta[next]===delta[i])next++;
    let count=next-i;
    while(count>=128){out.push((count&127)|128);count>>>=7}
    out.push(count,delta[i]);i=next;
  }
  return Buffer.from(out).toString('base64');
}

module.exports=function navigation(root){
  const {grid}=paths(root);
  const fields=[],masks=[];
  for(let level=0;level<=3;level++)for(let state=0;state<(level?4:1);state++){
    const field=grid(level,!!(state&2),!!(state&1));
    const bytes=field.ok.map((flag,i)=>flag?(field.clearance[i]|(flag===2?128:0)):0);
    const base=!level||level===1&&state===0?-1:level>1?state+1:state===3?3:1;
    const delta=bytes.slice();
    if(base>=0)for(let i=0;i<delta.length;i++)delta[i]^=masks[base][i];
    fields.push([base,encode(delta,field.stride)]);
    masks.push(bytes);
  }
  // Verify the real browser decoder on every navigable cell, including
  // the shaft, both states of door A and all four stair landings.
  const viewer=paths(root,fields);
  for(let n=0;n<fields.length;n++){
    const actual=viewer.grid(Math.ceil(n/4),n>0&&!!((n-1)&2),n>0&&!!((n-1)&1));
    const expected=masks[n];
    for(let i=0;i<expected.length;i++){
      const x=expected[i];
      if(actual.ok[i]!==(!x?0:x>=128?2:1)||actual.clearance[i]!== (x&127))
        throw Error('Navigation mask '+n+', cell '+i);
    }
  }
  return fields;
};
