// Offline fixture tests. No CRM account, Google data or network requests.
'use strict';
const assert=require('node:assert/strict');
const original={fetch:global.fetch,document:global.document,now:Date.now};
let modal;
class Element{
  constructor(tag){
    this.tag=tag;this.children=[];this.style={};this.textContent='';
  }
  setAttribute(){}
  append(child){this.children.push(child)}
  focus(){}
  showModal(){this.open=true;modal=this}
  close(){this.open=false}
  remove(){if(modal===this)modal=null}
  get list(){return [this,...this.children.flatMap(c=>c.list)]}
  get text(){return this.list.map(n=>n.textContent).join('')}
  button(label){return this.list.find(el=>el.tag==='button'&&el.textContent===label)}
}
const writes={gmail:['create_draft','send'],drive:['upload','rename'],calendar:['create','update']};
const example='833da1cd-28ce-4107-8fa4-ed898a870dc9';
async function main(){
  const {runPlugin,confirmGoogleAction}=await import('../mobile/ted-plugin-commands.mjs');
  const calls=[],failures=[];
  let enabled=true,unknown=false,owner=true,pending,controller;
  try{
    global.document={createElement:tag=>new Element(tag),body:new Element('body')};
    Date.now=()=>Date.parse('2026-03-28T23:30:00Z');
    global.fetch=async (url,options)=>{
      const action=url.split('?action=')[1];
      if(!['connector_exec','core_connectors'].includes(action)||options.method!=='POST'||
         options.headers.Authorization!=='Bearer fixture'||options.redirect!=='error'||
         options.mode!=='same-origin'||options.cache!=='no-store')failures.push(url);
      const {provider,op,args,approvalId}=JSON.parse(options.body);
      const ok=data=>Response.json({ok:true,...data});
      if(action==='core_connectors')return ok({env:{google_suite:enabled},connected:Object.entries(writes).map(([provider,actions])=>({provider,actions,connected:true}))});
      calls.push({provider,op,args,approvalId});
      if(writes[provider]?.includes(op)){
        if(args.decision==='preview'){
          assert(!approvalId);
          return Response.json({ok:false,error:'approval_required',needs_approval:true,approval:{id:example}},{status:409});
        }
        assert.equal(approvalId,example);
        const prior=calls.at(-2);
        assert.equal(provider,prior.provider);
        assert.equal(op,prior.op);
        assert.deepEqual({...args,decision:'preview'},prior.args);
        if(args.decision==='reject')return ok({rejected:true});
        assert.equal(args.decision,'approve');
        if(unknown)throw Error('Network interrupted');
        if(provider==='gmail')return ok(op==='send'?{sent:true,id:'abc'}:{draft_id:'draft-id'});
        return ok({[provider==='drive'?'file':'event']:{id:'xyz'}});
      }
      if(op==='freebusy')return ok({calendars:{primary:{busy:[
        {start:'2026-03-29T11:00:00Z',end:'2026-03-29T12:15:00Z'},
        {start:'2026-03-29T10:00:00Z',end:'2026-03-29T11:15:00Z'}
      ]}}});
      if(provider==='calendar')return ok({events:[{summary:'Оглед',id:'event_id'}]});
      if(provider==='contacts')return ok({items:['Иван']});
      return ok({files:[]});
    };
    const ctx={isOwner:()=>owner,token:async()=>'fixture'};
    const ask=q=>runPlugin(q,ctx);
    for(const name of ['Drive','Gmail','Calendar','Contacts','Docs','Sheets','Slides']){
      assert.match((await ask('@'+name+' помощ')).reply,/Примери/);
    }
    for(const q of ['@Calendar създай днес 03:15-04:15 | Няма такъв час',
      '@Calendar създай 25.10.2026 03:30-05:30 | Повтарящ се час',
      '@Calendar създай 31.02.2027 10:00-11:00 | Невалидна дата',
      '@Calendar промени event_id | утре 13:15-12:15',
      '@Gmail изпрати name@example.com | тема\nBcc: other@example.com | текст',
      '@Gmail изпрати име | тема | текст','@Drive преименувай ../xyz | Ново',
      'Покажи в Google Drive качи a | b','@Docs качи книга.txt | текст'])assert((await ask(q)).reply,q);
    assert.deepEqual(calls,[]);
    enabled=false;
    assert.match((await ask('@Gmail чернова name@example.com | Заглавие | Тест')).reply,/плъгини/);
    assert.deepEqual(calls,[]);
    enabled=true;
    const free=await ask('@Calendar свободно днес 09:00-18:00');
    assert.match(free.reply,/09:00–13:00\n15:15–18:00/);
    assert.deepEqual(calls.at(-1).args,{timeMin:'2026-03-29T06:00:00.000Z',timeMax:'2026-03-29T15:00:00.000Z'});
    assert.match((await ask('@Calendar днес')).reply,/ID event_id/);
    assert.match((await ask('@Google Contacts Иван')).reply,/Иван/);
    for(const [command,type] of Object.entries({Docs:'document',Sheets:'spreadsheet',Slides:'presentation'})){
      await ask('@'+command+' търси договор');
      assert(calls.at(-1).args.q.endsWith("mimeType = 'application/vnd.google-apps."+type+"'"));
    }
    const start=async q=>{
      const before=calls.length;
      controller=new AbortController();
      pending=q?runPlugin(q,ctx,controller.signal):confirmGoogleAction('drive','upload',
        {name:'договор.pdf',mimeType:'application/pdf',contentBase64:'YWJjZA==',parents:['f123']},ctx,controller.signal);
      await new Promise(resolve=>setImmediate(resolve));
      assert.equal(calls.length,before+1);
      assert.equal(calls.at(-1).args.decision,'preview');
      assert(modal?.open,q);
      assert(modal.button('Отказ').autofocus);
      return modal.text;
    };
    const finish=async name=>{
      if(name==='Escape')modal.oncancel({preventDefault(){}});
      else modal.button(name).onclick({isTrusted:true});
      const out=await pending;
      assert(!modal);
      return out;
    };
    const body='<img src=x onerror=alert()>\n'+('пример'.repeat(220))+' | край';
    const send='@Gmail изпрати name@example.com | Оглед | '+body;
    const draft=await start(send);
    assert(draft.includes(body)&&draft.includes('name@example.com'));
    assert(!modal.list.some(el=>el.tag==='img'));
    modal.button('Изпрати писмото').onclick({isTrusted:false});
    assert.equal(calls.at(-1).args.decision,'preview');
    assert.match((await finish('Escape')).reply,/отменено/);
    assert.equal(calls.at(-1).args.decision,'reject');
    await start(send);
    const sent=await finish('Изпрати писмото');
    assert.match(sent.reply,/изпратено/);
    assert(!JSON.stringify(sent).includes('name@example.com'));
    await start('@Gmail чернова name@example.com | Среща | Потвърди');
    assert.match((await finish('Запази чернова')).reply,/Черновата е запазена/);
    await start('@Drive преименувай https://drive.google.com/file/d/abc/view?key=private | Ново име.pdf');
    assert.equal(calls.at(-1).args.id,'abc');
    assert.match((await finish('Преименувай файла')).reply,/преименуван/);
    await start('@Drive качи в f123 | бележки.txt | Първи ред\nВтори ред');
    assert.deepEqual(calls.at(-1).args.parents,['f123']);
    assert.match((await finish('Качи файла')).reply,/качен/);
    const file=await start('');
    assert(file.includes('договор.pdf')&&file.includes('4 байта')&&file.includes('f123')&&!file.includes('YWJjZA=='));
    await finish('Отказ');
    const event=await start('@Calendar създай утре 12:00-13:00 | Оглед | Шумен');
    assert(event.includes('2026-03-30 12:00')&&event.includes('Шумен'));
    assert.equal(calls.at(-1).args.start.dateTime,'2026-03-30T09:00:00.000Z');
    assert.match((await finish('Създай събитието')).reply,/създадено/);
    await start('@Calendar промени event_id | утре 17:15-18:00');
    assert(!('summary' in calls.at(-1).args));
    assert.match((await finish('Промени събитието')).reply,/променено/);
    unknown=true;
    await start(send);
    const count=calls.length;
    assert.match((await finish('Изпрати писмото')).reply,/Няма потвърден/);
    assert.equal(calls.length,count+1);
    await start(send);
    controller.abort();
    assert.deepEqual(await pending,{});
    assert(!modal);
    assert.equal(calls.at(-1).args.decision,'preview');
    await start(send);
    owner=false;
    assert.deepEqual(await finish('Изпрати писмото'),{});
    assert.equal(calls.at(-1).args.decision,'preview');
    assert.deepEqual(failures,[]);
    console.log('OK: Google commands, 6 gated writes, review dialog fixture, file metadata, private content, cancellation, stale owner, Sofia DST, overlapping availability and unknown outcomes.');
   }finally{
    controller?.abort();
    global.fetch=original.fetch;
    Date.now=original.now;
    if(original.document===undefined)delete global.document;
    else global.document=original.document;
  }
}
// Optional browser smoke test for native dialogs, trusted clicks and Escape
// over an already open CRM modal. All routes are local fixtures.
async function nestedReview(){
  if(!process.env.CHROMIUM_PATH)return;
  const {chromium}=require('playwright');
  const source=require('fs').readFileSync(require.resolve('../mobile/ted-plugin-commands.mjs'),'utf8');
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  try{
    const page=await browser.newPage({viewport:{width:320,height:590},timezoneId:'America/New_York'});
    page.setDefaultTimeout(4000);
    const calls=[],errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>{
      const req=route.request(),u=new URL(req.url());
      if(u.host!=='ted.test')return route.abort();
      if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><dialog id="crm"><button>CRM</button></dialog>'});
      if(u.pathname==='/commands.mjs')return route.fulfill({contentType:'text/javascript',body:source});
      if(u.searchParams.get('action')==='core_connectors')return route.fulfill({json:{ok:true,
        env:{google_suite:true},connected:Object.entries(writes).map(([provider,actions])=>({provider,actions,connected:true}))}});
      if(u.searchParams.get('action')!=='connector_exec')return route.abort();
      const {args}=req.postDataJSON();
      calls.push(args.decision);
      if(args.decision==='preview')return route.fulfill({status:409,json:{ok:false,error:'approval_required',needs_approval:true,approval:{id:example}}});
      return route.fulfill({json:{ok:true,sent:true,id:'abc',file:{id:'xyz'}}});
    });
    await page.goto('https://ted.test/');
    await page.evaluate(async()=>{
      const {runPlugin,confirmGoogleAction}=await import('/commands.mjs');
      document.getElementById('crm').showModal();
      const ctx={isOwner:()=>true,token:async()=>'fixture'};
      window.start=text=>{
        window.pending=text?runPlugin(text,ctx):confirmGoogleAction('drive','upload',
          {name:'договор.pdf',mimeType:'application/pdf',contentBase64:'YWJjZA==',parents:['f123']},ctx);
      };
    });
    const check=page.locator('dialog[open]:not(#crm)');
    const begin=async text=>{
      await page.evaluate(t=>window.start(t),text);
      await check.waitFor();
      assert(await check.evaluate(d=>d.matches(':modal')&&d.scrollWidth<=d.clientWidth+1&&
        d.contains(document.activeElement)&&document.activeElement.textContent==='Отказ'));
      return check.textContent();
    };
    const mail='@Gmail изпрати name@example.com | Оглед | <img src=x>'+('текст'.repeat(260))+' край';
    assert((await begin(mail)).endsWith('крайОтказИзпрати писмото'));
    assert.equal(await check.locator('img').count(),0);
    const send=check.getByRole('button',{name:'Изпрати писмото'});
    await send.evaluate(b=>b.click());
    assert.deepEqual(calls,['preview']);
    await page.keyboard.press('Escape');
    assert.match((await page.evaluate(()=>window.pending)).reply,/отменено/);
    await begin(mail);
    await send.click();
    assert.match((await page.evaluate(()=>window.pending)).reply,/изпратено/);
    const file=await begin('');
    assert(file.includes('договор.pdf')&&file.includes('4 байта')&&file.includes('f123')&&!file.includes('YWJjZA=='));
    await check.getByRole('button',{name:'Качи файла'}).click();
    assert.match((await page.evaluate(()=>window.pending)).reply,/качен/);
    assert.deepEqual(calls,['preview','reject','preview','approve','preview','approve']);
    assert(await page.locator('#crm').evaluate(d=>d.open&&d.matches(':modal')));
    assert.deepEqual(errors,[]);
    console.log('OK: 320px native nested Google review, trusted click, Escape and file details.');
  }finally{await browser.close()}
}
main().then(nestedReview).catch(e=>{console.error(e);process.exitCode=1});
