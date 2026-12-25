"use strict";
// Offline: only the current card changes photos; each change is one smooth fade that never dips.
const fs=require("fs"),path=require("path"),assert=require("node:assert/strict"),{chromium}=require("playwright");
const root=path.resolve(__dirname,".."),host="https://imotinadezhda.bg",dir="/mobile/crm/";
const pics=["br-dsk","br-ubb","br-fibank"].map(x=>dir+"bank-assets/"+x+".webp");
const page0=`<!doctype html><html lang="bg"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="${dir}nd-listing-card.css"><style>body{margin:0}#g{display:grid;gap:14px;padding:10px;grid-template-columns:repeat(auto-fill,minmax(330px,1fr))}</style><div id="g"></div><script src="${dir}nd-listing-card.js"></script><script>
const R=[...Array(8)].map((_,i)=>({id:"p"+i,title:"Имот "+i,location:"Шумен",label:"Тухла",price:"€ 100 000",num:"#"+i,facts:[],variant:"shumen",photos:${JSON.stringify(pics)}.map((u,j)=>({id:"p"+i+"-"+j,url:u,title:"x"}))}));
g.innerHTML=R.map(r=>NDListingCard.wrap(r)).join("");NDListingCard.mount(g,R,{});
window.log={};window.dip=0;const seen={};(function f(){document.querySelectorAll(".ndp-card").forEach(c=>{const fr=c.querySelector(".is-front"),k=fr.dataset.photo;if(seen[c.dataset.id]&&seen[c.dataset.id]!==k)log[c.dataset.id]=(log[c.dataset.id]||0)+1;seen[c.dataset.id]=k;if(!c.querySelector(".is-back")&&+getComputedStyle(fr).opacity<.98)dip++});requestAnimationFrame(f)})();
</script></html>`;
(async()=>{const b=await chromium.launch();
for(const [n,w,h] of [["tel",390,844],["desk",1366,800]]){
  const c=await b.newContext({viewport:{width:w,height:h},hasTouch:n==="tel",isMobile:n==="tel"}),p=await c.newPage(),errs=[];p.on("pageerror",e=>errs.push(e.message));
  await c.route("**/*",r=>{const u=new URL(r.request().url());if(u.pathname==="/t")return r.fulfill({contentType:"text/html",body:page0});const f=path.join(root,u.pathname);return u.origin===host&&fs.existsSync(f)?r.fulfill({path:f}):r.fulfill({status:404})});
  await p.goto(host+"/t");await p.waitForTimeout(13500);
  const act=()=>p.$$eval(".ndp-active",x=>x.map(e=>e.dataset.id));
  const a=await act(),log=await p.evaluate(()=>log);
  assert.equal(a.length,1);assert.deepEqual(Object.keys(log),a);assert.ok(log[a[0]]>=1&&log[a[0]]<=3,JSON.stringify(log));
  assert.equal(await p.evaluate(()=>dip),0,"photo blinked");
  assert.equal(await p.$$eval(".ndp-card-price",x=>x.filter(e=>getComputedStyle(e).animationName!=="none").length),1);
  if(n==="tel"){await p.evaluate(()=>scrollTo(0,document.body.scrollHeight));await p.waitForTimeout(600);const z=await act();assert.equal(z.length,1);assert.notEqual(z[0],a[0])}
  else{const last=(await p.$$(".ndp-card"))[2];await last.hover();await p.waitForTimeout(300);assert.deepEqual(await act(),["p2"])}
  assert.deepEqual(errs,[]);console.log(n,"OK",JSON.stringify(log));await c.close()}
await b.close()})().catch(e=>{console.error(e);process.exit(1)});
