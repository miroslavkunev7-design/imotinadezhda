"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const sharp=require("sharp");
const P=require("./_photo-privacy");
const own=P.officeNumbers([{phone:"0888 123 456"}]);
const plan={phones:[{text:"+359 888 123 456",box:[100,100,200,600]}],views:[{box_2d:[400,400,700,700]}],panorama:false};
test("Normalize only complete numbers and require a complete scan",()=>{
  assert(own.has(P.canonical("00359 888-123-456")));
  assert(!own.has(P.canonical("00359 888-123-457")));
  assert(own.has(P.canonical("+359898977370")));
  for(const bad of [{},{...plan,phones:[{text:"123",box:[1,2,3,4]}]},{...plan,views:[{box:[0,0,500,1300]}]},{...plan,views:[{poly:[[1,2],[1,2],[1,2]]}]}])assert.throws(()=>P.validate(bad,false));
});
test("Pixels in the view are obscured, outside stays sharp; exclusive still removes other numbers",async()=>{
  const width=400,height=300,raw={width,height,channels:3};
  const data=Buffer.alloc(width*height*3);
  for(let i=0;i<width*height;i++)data.fill(i%8<4?255:0,i*3,i*3+3);
  const bytes=await sharp(data,{raw}).png().toBuffer();
  const original=await P.render(bytes,P.validate(plan,true),own);
  assert.equal(bytes,original);
  const pixel=async (buf,x,y)=>(await sharp(buf).raw().toBuffer())[(y*width+x)*3];
  const result=await P.render(bytes,P.validate(plan,false),own);
  assert(await pixel(result,16,15)>240);
  assert(Math.abs(await pixel(result,200,150)-128)<20);
  const foreign=await P.render(bytes,P.validate({...plan,phones:[{text:"0891000001",box:[100,100,200,600]}]},true),own);
  assert.notDeepEqual(hash(foreign),hash(bytes));
  assert(await pixel(foreign,200,150)>240);
  function hash(x){return P.hash(x)}
});
test("phone detection also accepts the documented box_2d convention with the same bounds",()=>{
  const base={panorama:false,views:[]};
  const item={text:"0891000001",box_2d:[100,100,210,630]};
  assert.deepEqual(P.validate({...base,phones:[item]},true).phones[0].box,item.box_2d);
  assert.throws(()=>P.validate({...base,phones:[{...item,box_2d:[100,100,210,1030]}]},false));
});
