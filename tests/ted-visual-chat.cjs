/* NODE_PATH=/path/to/node_modules CHROMIUM_PATH=/usr/bin/chromium node tests/ted-visual-chat.cjs */
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'), path=require('node:path');
const root=path.resolve(__dirname,'..'), url='http://ted-local.test';
const plan={v:1,title:'Оглед в Шумен',theme:'gold',sections:[{type:'plan',title:'Подготовка',items:[{label:'Преди огледа',children:[{label:'Потвърди часа'},{label:'Подготви документите'}]}]},{type:'timeline',items:[{label:'Оглед',date:'23.12, 14:00'}]}]};
const chart={v:1,title:'Бюджет',theme:'ocean',accent:'#46caff',orientation:'horizontal',sections:[{type:'donut',items:[{label:'Снимки',value:60},{label:'Видео',value:40}]},{type:'bar',items:[{label:'Снимки',value:60},{label:'Видео',value:40}]},{type:'line',items:[{label:'А',value:4},{label:'Б',value:2}]},{type:'table',columns:['Разход','Лева'],rows:[['Снимки',60],['Видео',40]]},{type:'flow',items:[{label:'Подготовка'},{label:'Снимане'}]},{type:'metrics',items:[{label:'Общо',value:100}]}]};
const card=(x)=>'```ted-card\n'+JSON.stringify(x)+'\n```';
async function run(browser,width,n8n){
 const context=await browser.newContext({viewport:{width,height:900},isMobile:width<600,hasTouch:width<600});
 const questions=[],errors=[];
 await context.addInitScript(({n8n})=>{
   // Real Ted composer and rendering, with synthetic auth/provider and no remote side effects.
   window.ND={user:{id:'qa-only'},token:async()=> 'synthetic-only'};
   localStorage.setItem('nd-crm-auth',JSON.stringify({access_token:'synthetic-only'}));
   if(n8n) for(const k of ['nd-ash-prefs','nd-ted-prefs'])localStorage.setItem(k,JSON.stringify({crmEngine:'n8n'}));
 },{n8n});
 await context.route('**/*',async r=>{
  const u=new URL(r.request().url());if(u.origin!==url)return r.abort();
  if(u.pathname==='/api/assistant'){
   const b=r.request().postDataJSON()||{};
   if(b.action==='public_config')return r.fulfill({json:{runtime:{available:false},supabaseUrl:url,supabaseAnonKey:'synthetic'}});
   const q=b.message??b.messages?.at(-1)?.text;
   if(!q||b.action==='runtime_start')return r.fulfill({json:{ok:true,messages:[],fallback:true}});
   questions.push({q,action:b.action});
   let out=q.startsWith('Направи ми интерактивна графична карта')?card(chart):q.startsWith('Направи ми план карта')?card(plan):
      q.startsWith('Невалиден')?'```ted-card\n{bad}\n```':'Обикновен отговор.';
   return r.fulfill({json:{ok:true,text:out}});
  }
  if(u.pathname==='/mobile/crm/ted-visual-qa.html')return r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script src="/mobile/ash.js"></script>'});
  if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:true}});
  const file=path.resolve(root,'.'+u.pathname);if(!file.startsWith(root+path.sep))return r.abort();
  try{await fs.access(file);return r.fulfill({path:file});}catch{return r.abort();}
 });
 const p=await context.newPage();p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(7500);
 const start=async()=>{
   await p.goto(url+'/mobile/crm/ted-visual-qa.html');
   await p.locator('.nda-fab').click();
 };
 const send=async q=>{
   await p.locator('.nda-foot textarea').first().fill(q);
   await p.locator('.nda-foot .snd').click();
 };
 const qaPlan='Направи ми план карта за оглед в Шумен, златиста и с отметки.';
 await start();
 await send(qaPlan);
 const c=p.locator('.ted-visual-card').first();
 await c.getByRole('heading',{name:plan.title}).waitFor();
 assert.equal(questions[0].action,n8n?'n8n_chat':undefined);
 assert.ok(questions[0].q.startsWith(qaPlan));
 assert.ok(questions[0].q.includes('Формат за визуализация'));
 const box=c.getByRole('checkbox',{name:'Потвърди часа'});
 const section=c.getByRole('button',{name:/Преди огледа/});
 await p.locator('.nda-foot textarea').first().blur(); await p.waitForTimeout(500);
 await (width<600?section.tap():section.click()); assert.equal(await section.getAttribute('aria-expanded'),'false');
 await (width<600?section.tap():section.click()); await box.check();
 assert.equal(await c.locator('progress').getAttribute('value'),'50');
 assert.equal(await c.locator('.tv-percent').innerText(),'50%');
 await c.getByRole('checkbox',{name:'Подготви документите'}).check();
 assert.equal(await c.locator('progress').getAttribute('value'),'100');
 assert.match(await section.locator('..').getAttribute('class'),/tv-done/);
 if(process.env.TED_SHOT && width<600) await p.screenshot({path:process.env.TED_SHOT});
 await start(); await c.waitFor();
 assert.equal(await box.isChecked(),true);
 await box.uncheck(); assert.equal(await c.locator('progress').getAttribute('value'),'50');
 await send('Направи ми интерактивна графична карта: бюджет, кръгова диаграма, процес и таблица.');
 const g=p.locator('.ted-visual-card').last();
 await g.getByRole('heading',{name:'Бюджет'}).waitFor();
 assert.equal(await g.locator('svg').count(),2);
 assert.equal(await g.locator('table tbody tr').count(),2);
 assert.equal(await g.locator('.tv-bar').count(),2);
 assert.equal(await g.locator('.tv-flow article').count(),2);
 assert.equal(await g.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
 await send('Здравей');
 await p.getByText('Обикновен отговор.',{exact:false}).last().waitFor();
 assert.equal(questions.at(-1).q,'Здравей');
 await send('Невалиден');
 await p.getByText('Тед не върна валидна графична карта.',{exact:false}).waitFor();
 assert.deepEqual(errors,[]);
 await context.close();
 console.log(width+'px: '+(n8n?'n8n':'основен')+' · composer, план, графики, прогрес, възстановяване, грешка, обикновен чат — PASS');
}
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 try{await run(b,390,false);await run(b,1240,true);}finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
