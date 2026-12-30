"use strict";
// Browser integration with synthetic pixels and a deterministic scanner response.
// Uses real NDScan and the same pixel renderer as /api/scan. No token or network.
const assert=require("node:assert/strict");
const path=require("node:path");
const sharp=require("sharp");
const privacy=require("../api/_photo-privacy");
const {chromium}=require("playwright");
const root=path.join(__dirname,"../mobile/crm");
(async()=>{
  const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
  try {
    const page=await browser.newPage({viewport:{width:390,height:720}});
    const policies=[];
    let fail=false;
    await page.route("**/*",async route=>{
      const req=route.request(),u=new URL(req.url());
      if(u.origin!=="https://crm.test")return route.abort();
      if(u.pathname==="/")return route.fulfill({contentType:"text/html",body:"<html><body></body></html>"});
      if(u.pathname==="/mobile/crm/assets/logo-v2.png")return route.fulfill({path:path.join(root,"assets/logo-v2.png")});
      if(u.pathname!=="/api/scan")return route.abort();
      const b=req.postDataJSON();
      assert.notEqual(b.kind,"logos","an agency number must never reach automatic logo removal");
      assert.equal(b.kind,"photo_privacy");
      policies.push(b.exclusive);
      if(fail)return route.fulfill({status:503,json:{ok:false,checked:false}});
      const input=Buffer.from(b.data,"base64"),own=privacy.officeNumbers([]);
      const plan=privacy.validate({views:[{box_2d:[300,300,700,700]}],panorama:false,
        phones:[{text:"0891000001",box:[50,400,130,600]},{text:"0898977370",box:[850,500,920,750]}]},b.exclusive);
      const result=await privacy.applyPlan(input,b.exclusive,own,plan);
      return route.fulfill({json:{ok:true,checked:true,changed:result.changed,views:result.views,phones:result.phones,hasOfficeNumber:result.hasOfficeNumber,data:result.bytes.toString("base64")}});
    });
    await page.goto("https://crm.test");
    await page.evaluate(()=>{
      window.ND={token:async()=>"test-only"};
      window.NDUI={};
      const canvas=document.createElement("canvas"),g=canvas.getContext("2d");
      canvas.width=800; canvas.height=600;
      for(let x=0;x<800;x+=4){g.fillStyle=x%8?"white":"black";g.fillRect(x,0,4,600);}
      window.photoTest=async exclusive=>{
        const file=new File([await new Promise(r=>canvas.toBlob(r))],"test.png",{type:"image/png"});
        const result=await window.NDScan.watermark(file,{windows:!exclusive});
        return {review:result.ndWindows,src:await new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result);f.readAsDataURL(result)})};
      };
    });
    for(const file of ["nd-photo-mark.js","crm-scan.js"])await page.addScriptTag({path:path.join(root,file)});
    for(const exclusive of [false,true]){
      const {review,src}=await page.evaluate(x=>window.photoTest(x),exclusive);
      assert.equal(review.n,exclusive?0:1);
      assert.equal(review.phones,1);
      const px=await sharp(Buffer.from(src.split(",")[1],"base64")).greyscale().raw().toBuffer();
      const mid=px[300*800+401];
      assert(exclusive?mid<30:Math.abs(mid-128)<25);
    }
    fail=true;
    await assert.rejects(page.evaluate(()=>window.photoTest(false)),/проверк|проверена/);
    assert.deepEqual(policies,[false,true,false]);
    console.log("PASS manual upload: windows, exclusive, foreign and agency numbers, scanner failure");
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1;});
