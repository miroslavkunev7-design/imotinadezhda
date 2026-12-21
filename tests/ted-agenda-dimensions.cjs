'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const SB=require('../api/_supabase-env.js');
const dimensions=require('../api/_agenda-dimensions.js');
const sign='/object/sign/nd-files';
const origin='https://mock.invalid/storage/v1';
const path=n=>'properties/P-10/photos/image-'+n+'.jpg';
const signed=path=>({path,signedURL:sign+'/'+path+'?token=a.b_c-d'});
function jpeg(width,height,orientation,little=true) {
  const parts=[Buffer.from([255,216])];
  if(orientation) {
    const exif=Buffer.alloc(36);
    exif.set([255,225,0,34]);exif.write('Exif\0\0',4,'latin1');
    exif.write(little?'II':'MM',10,'ascii');
    const short=(n,i)=>little?exif.writeUInt16LE(n,i):exif.writeUInt16BE(n,i);
    const long=(n,i)=>little?exif.writeUInt32LE(n,i):exif.writeUInt32BE(n,i);
    short(42,12);long(8,14);short(1,18);short(0x112,20);short(3,22);long(1,24);short(orientation,28);
    parts.push(exif);
  }
  const sof=Buffer.from([255,194,0,11,8,0,0,0,0,1,1,17,0,255,218]);
  sof.writeUInt16BE(height,5);sof.writeUInt16BE(width,7);
  return Buffer.concat([...parts,sof]);
}
const img=b=>new Response(b,{status:206,headers:{'content-type':'image/jpeg'}});
function fake(t,signer,reader) {
  t.mock.method(SB,'url',()=> 'https://mock.invalid');
  t.mock.method(SB,'anon',()=> 'public');
  t.mock.method(SB,'serviceRole',()=>{throw Error('forbidden')});
  const requests=[];
  t.mock.method(global,'fetch',async(url,opts)=>{
    requests.push({url,opts});
    if(opts.method==='POST') return Response.json(signer(JSON.parse(opts.body).paths));
    return reader(url);
  });
  return requests;
}
test('Measures only selected public properties, including both TIFF orders and rotated EXIF',async t=>{
  const data=[jpeg(900,1600),jpeg(1600,900,6),jpeg(1600,900,8,false),jpeg(900,1600,5),jpeg(899,1600),jpeg(1600,900,10),Buffer.from('bad')];
  const req=fake(t,paths=>paths.map(signed),url=>img(data[Number(url.match(/image-(\d+)/)[1])]));
  const feed=[{num:'10',pics:data.map((_,i)=>path(i))},{num:20,pics:[path(8)]}];
  const rows=await dimensions({feed,refs:[10]});
  assert.deepEqual(rows,[{num:10,total:7,checked:5,vertical:3}]);
  assert.equal(req.length,8);
  assert.equal(req[0].url,origin+sign);
  assert.deepEqual(JSON.parse(req[0].opts.body),{expiresIn:120,paths:feed[0].pics});
  assert.equal(req[0].opts.headers.apikey,'public');
  assert.equal(req[0].opts.headers.Authorization,'Bearer public');
  for(const {url,opts} of req.slice(1)) {
    assert.ok(url.startsWith(origin+sign+'/properties/P-10/photos/'));
    assert.equal(opts.headers.Range,'bytes=0-32767');
    assert.equal(opts.headers.Authorization,undefined);
    assert.equal(opts.redirect,'error');
    assert.equal(opts.signal,req[0].opts.signal);
  }
});
test('Rejects unknown paths, private files, traversal, redirects and switched signature targets',async t=>{
  const invalid=['properties/P-10/docs/a.jpg','https://foreign.invalid/a.jpg','properties/P-10/photos/../a.jpg',
    'properties/P-10/photos/a%2Fb.jpg','properties/P-10/photos/a.jpg#x','properties/P-10/photos/a.jpg?token=abc'];
  const req=fake(t,paths=>[
    signed(path(9)),{path:paths[0],signedURL:'https://foreign.invalid/x'},
    {path:paths[1],signedURL:signed(paths[0]).signedURL},
    {path:paths[2],signedURL:signed(paths[2]).signedURL+'&q=x'},
    signed(paths[3])
  ],()=>new Response(null,{status:302,headers:{Location:'https://foreign.invalid/'}}));
  const result=await dimensions({feed:[{num:10,pics:[...invalid,...[0,1,2,3].map(path)]}],refs:[10]});
  assert.deepEqual(result,[{num:10,total:10,checked:0,vertical:0}]);
  assert.deepEqual(JSON.parse(req[0].opts.body).paths,[0,1,2,3].map(path));
  assert.equal(req.length,2);
});
test('No requests for absent, duplicate or unselected feed records or invalid refs',async t=>{
  const req=fake(t,()=>[],()=>null);
  const a={num:3,pics:[path(3)]};
  for(const refs of [[],[1],[1,2,3],['3'],[3.2],[3]]) assert.deepEqual(await dimensions({feed:[a,a],refs}),[]);
  assert.equal(req.length,0);
});
test('Checks at most 80 paths, four at a time, fairly split across two galleries',async t=>{
  let active=0,peak=0;
  const req=fake(t,paths=>paths.map(signed),async()=>{
    peak=Math.max(peak,++active);
    await new Promise(resolve=>setTimeout(resolve,1));active--;
    return img(jpeg(9,16));
  });
  const feed=[1,2].map(num=>({num,pics:Array.from({length:60},(_,i)=>path(num*100+i))}));
  const result=await dimensions({feed,refs:[1,2]});
  assert.deepEqual(result,[1,2].map(num=>({num,total:60,checked:40,vertical:40})));
  assert.equal(peak,4);assert.equal(req.length,81);
});
test('Stops a long partial image stream at 32 KiB and never infers size from a truncated marker',async t=>{
  let cancelled=0;
  fake(t,paths=>paths.map(signed),()=>img(new ReadableStream({
    start(c){c.enqueue(Buffer.from([255,216,255,225,255,255]));c.enqueue(Buffer.alloc(32768))},
    cancel(){cancelled++}
  })));
  const result=await dimensions({feed:[{num:1,pics:[path(1)]}],refs:[1]});
  assert.deepEqual(result,[{num:1,total:1,checked:0,vertical:0}]);
  assert.equal(cancelled,1);
});
