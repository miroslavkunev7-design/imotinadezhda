// Offline Chromium smoke tests. Every URL, including the browser API, is mocked.
const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require('playwright');

async function run(browser,width,save,dot=false){
  const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'});
  const pg=await ctx.newPage(), requests=[], errors=[];
  const base='https://crm.test', origin='https://example.test';
  const email='person@example.test', password='TEST-ONLY-123', otp='000070';
  let saved=false, session='mock-private-session', attempt=0,viaTask=false;
  const shot='data:image/jpeg;base64,'+(await pg.screenshot({type:'jpeg'})).toString('base64');
  const view={url:origin+'/',w:width<700?412:1280,h:800,shot,session,persist:true};
  const form={origin,domain:'example.test',submit:3,challenge:'challenge-1',fields:[
    {i:1,label:'Имейл',secret:false},{i:2,label:'Парола',secret:true}
  ]};
  const code={...form,submit:5,challenge:'challenge-2',fields:[{i:4,label:'Код',secret:true}]};
  pg.setDefaultTimeout(4500);
  pg.on('pageerror',err=>errors.push(err.message));
  pg.on('dialog',d=>d.accept());
  function api(req){
    const body=req.postDataJSON();
    if(dot){
      if(body.action!=="dot_browser"||body.dot!==true||body.ownerId!=="me"||body.profile!==true)errors.push("Invalid private operation");
      body.action=body.operation;
    }else if(body.dot||body.ownerId)errors.push("Mixed browser profiles");
    requests.push(body);
    if(req.method()!=='POST'||req.headers().authorization!=='Bearer crm-test')errors.push('Missing authenticated POST');
    if(body.action!=='signin'&&[email,password,otp].some(v=>JSON.stringify(body).includes(v)))errors.push('Unexpected input in '+body.action);
    if(!['profile_list','profile_forget'].includes(body.action)){
      if(!body.profile||body.origin!==origin||body.device!==(width<700?'phone':'desktop'))errors.push('Incorrect scope');
      if(body.action!=='goto'&&body.session!==session)errors.push('Missing session');
    }
    switch(body.action){
      case 'profile_list':return {available:true,profiles:saved?[{origin,updatedAt:Date.now()}]:[]};
      case 'goto':
        if(body.restore!==true||body.session)errors.push('Unexpected initial state');
        if(body.url.endsWith('/manual'))return {...view,agentAvailable:false};
        if(body.url.endsWith('/temporary'))return {...view,persist:false,canSave:true};
        if(body.url.endsWith('/redirect'))return {...view,url:'https://other.test/',login:form};
        if(body.url.endsWith('/changed'))return {...view,login:{...form,origin:'https://other.test'}};
        if(saved)return {...view,restored:true};
        return {...view,login:form};
      case 'signin':
        if(attempt++===0)return {...view,shot:'',login:code,status:'login'};
        return {...view,canSave:true};
      case 'profile_save': saved=true; return {ok:true,session,persist:true,saved:true,canSave:false};
      case 'profile_skip':return {ok:true,session,persist:true,saved:false,canSave:false};
      case 'profile_forget':saved=false;return {ok:true};
      case 'profile_logout':saved=false;return {ok:true,session:null};
      case 'agent':
        if(body.approved)errors.push('Unexpected approval');
        if(!viaTask){viaTask=true;return {...view,answer:'Избери на екрана.',status:'confirm',steps:[{action:'confirm',say:'Изчаквам потвърждение'}]};}
        if(body.history.length!==1)errors.push('Missing prior step');
        return {...view,answer:'Готово',status:'done',steps:[{action:'done',say:'Готово'}]};
      case 'reset':return {ok:true};
      case 'click':if(!viaTask||body.x<0||body.y<0||body.x>=view.w||body.y>=view.h)errors.push('Invalid click');return view;
      default:errors.push('Unexpected action '+body.action);return {error:'Unexpected action'};
    }
  }
  await ctx.route('**/*',route=>{
    const req=route.request(),u=req.url();
    if(u===base+'/')return route.fulfill({contentType:'text/html',body:
      '<!doctype html><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
      '<meta http-equiv="Content-Security-Policy" content="style-src \'self\'">'+
      '<script type="module">import {openComputer} from "/mobile/ted-computer.js";'+
      'window.ND={user:{id:"me"},sb:()=>({auth:{onAuthStateChange:fn=>{window.authChanged=fn;}}})};'+
      'window.launch=(url)=>{openComputer({token:async()=>"crm-test",dot:'+dot+',url,task:"Покажи обявите"})};'+
      'window.pressed=[];document.addEventListener("keydown",ev=>pressed.push(ev.key));launch()</script>'});
    if(u===base+'/mobile/ted-computer.js')return route.fulfill({contentType:'text/javascript',path:path.resolve(__dirname,'../mobile/ted-computer.js')});
    if(dot&&u===base+'/mobile/crm/assets/ted-house-v1.webp')return route.fulfill({contentType:'image/webp',path:path.resolve(__dirname,'../mobile/crm/assets/ted-house-v1.webp')});
    if(u===base+'/mobile/crm/assets/agreements/translation-1.webp')return route.fulfill({contentType:'image/webp',path:path.resolve(__dirname,'../mobile/crm/assets/agreements/translation-1.webp')});
    if(u===base+'/api/voice?fn=browser')return route.fulfill({json:{...api(req),...(dot?{dot:true,ownerId:"me"}:{})}});
    errors.push('Unexpected URL');return route.abort();
  });
  const el=sel=>pg.locator(sel), ready=()=>el('main[aria-busy=false]').waitFor();
  const fits=async()=>{
    assert.ok(await el('main').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'horizontal overflow at '+width);
    const box=await el('dialog').boundingBox();
    assert.ok(box.width<width&&box.x>=0&&box.y>=0&&box.y+box.height<=844);
  };
  await pg.goto(base+'/');
  await el('#profiles small').waitFor();
  assert.equal((await el('#heading').innerText()).includes("Dot"),dot);
  const colors=await el('dialog').evaluate(d=>{
    const style=selector=>getComputedStyle(d.querySelector(selector));
    return [getComputedStyle(d).backgroundColor,style('header').backgroundImage,style('header svg').color,
      style('#close').color,style('#address .primary').backgroundColor,style('#skip').backgroundColor];
  });
  assert.equal(colors[0],"rgb(255, 255, 255)");
  assert.match(colors[1],/rgb\(116, 14, 45\).*rgb\(82, 9, 30\)/);
  assert.deepEqual(colors.slice(2),["rgb(255, 255, 255)","rgb(255, 255, 255)","rgb(116, 14, 45)","rgb(255, 243, 246)"]);
  if(dot){
    await el('#expand').click();
    assert.deepEqual(await el('dialog').boundingBox(),{x:0,y:0,width,height:844});
    assert.equal(await el('#expand').getAttribute('aria-pressed'),'true');
    await el('#expand').click();
  }
  await fits();
  for(const bad of ['http://example.test','https://person@example.test','https://example.test/?code=demo']){
    await el('#site').fill(bad);await el('#site').press('Enter');
    await el('output.bad').waitFor();
    assert.deepEqual(requests.map(r=>r.action),['profile_list']);
  }
  if(dot){
    await el('#site').fill(origin+'/manual');await el('#site').press('Enter');
    await el('#screen').waitFor();
    assert.equal(await el('#tasks').isVisible(),false);
    assert.match(await el('output').innerText(),/Ръчно управление/);
    await el('#change').click();await ready();
  }
  await el('#site').fill('https://example.test/login');
  await el('#site').press('Enter');
  await el('#login').waitFor();
  assert.equal(await el('#origin span').innerText(),origin);
  await fits();
  assert.equal(await el('#choice').isVisible(),false);
  assert.equal(await el('#tasks').isVisible(),false);
  await pg.getByLabel('Имейл').fill(email);
  await pg.getByLabel('Парола').fill(password);
  await pg.getByLabel('Парола').press('Enter');
  await pg.getByLabel('Код').waitFor();
  assert.equal(await el('#choice').isVisible(),false);
  assert.equal(await el('img').isVisible(),false);
  assert.equal(await el('#fields input').getAttribute('type'),'password');
  await pg.getByLabel('Код').fill(otp);
  await pg.getByLabel('Код').press('Enter');
  await el('#choice').waitFor();
  await fits();
  const logins=requests.filter(r=>r.action==='signin');
  assert.deepEqual(logins.map(r=>[r.challenge,r.submit,r.fields]),[
    ['challenge-1',3,[{i:1,value:email},{i:2,value:password}]],
    ['challenge-2',5,[{i:4,value:otp}]]
  ]);
  assert.equal(await el('#fields input').count(),0);
  assert.equal(await el('#save').innerText(),'Запази');
  assert.equal(await el('#skip').innerText(),'Не сега');
  await el(save?'#save':'#skip').click();
  if(dot){
    await el('#tasks summary').click();
    await el('#goal').fill('Покажи обявите');
  }
  await el('#agent').waitFor();
  assert.equal(requests.at(-1).action,save?'profile_save':'profile_skip');
  assert.equal(requests.at(-1).confirmed,save?true:undefined);
  await fits();
  await el('#agent button').click();
  await el('#result').waitFor();
  assert.match(await el('#result').innerText(),/Избери на екрана/);
  assert.equal(await el('#agent button').innerText(),'Продължи задачата');
  assert.equal(requests.filter(r=>r.action==='click').length,0);
  await el('#capture img').click({position:{x:60,y:40}});
  await ready();
  assert.equal(requests.at(-1).action,'click');
  await el('#agent button').click();
  await ready();
  assert.equal(await el('#steps li').count(),2);
  assert.equal(await el('#result').innerText(),'Готово');
  assert.equal(requests.at(-1).goal,'Покажи обявите');
  assert.equal(await pg.evaluate(()=>localStorage.length+sessionStorage.length),0);
  assert.deepEqual(await pg.evaluate(()=>pressed),[]);
  await el('#change').click();
  await ready();
  if(save){
    await el('.saved button').first().click();
    await el('#origin').waitFor();
    assert.match(await el('output').innerText(),/запазената сесия/);
    if(dot)await el('#logout').click();
    else {
      await el('#change').click();
      await el('.saved button').last().click();
    }
    await el('#profiles small').waitFor();
    assert.equal(requests.find(r=>r.action===(dot?'profile_logout':'profile_forget')).origin,origin);
  }
  await el('#site').fill(origin+'/temporary');await el('#site').press('Enter');
  await el('#choice').waitFor();
  assert.ok(await el('#save').isDisabled());
  assert.match(await el('output').innerText(),/не е достъпно/);
  await el('#change').click();
  await ready();
  await el('#site').fill(origin+'/redirect');await el('#site').press('Enter');
  await el('output.bad').waitFor();
  assert.equal(await el('#login').isVisible(),false);
  await el('#site').fill(origin+'/changed');await el('#site').press('Enter');
  await el('output.bad').waitFor();
  assert.equal(await el('#login').isVisible(),false);
  await pg.keyboard.press('Escape');
  await el('dialog').waitFor({state:'detached'});
  await pg.evaluate(u=>window.launch(u),origin+'/login');
  await el('#login').waitFor();
  await pg.getByLabel('Парола').fill(password);
  const closed=pg.waitForRequest(r=>r.method()==='POST'&&r.postDataJSON()[dot?'operation':'action']==='reset');
  await pg.keyboard.press('Escape');
  await closed;
  await el('dialog').waitFor({state:'detached'});
  assert.equal(requests.filter(r=>r.action==='signin').length,2);
  if(dot){
    await pg.evaluate(u=>window.launch(u),origin+'/login');
    await el('#login').waitFor();
    const count=requests.length;
    await pg.evaluate(()=>window.authChanged('SIGNED_OUT',null));
    await el('dialog').waitFor({state:'detached'});
    assert.equal(requests.length,count);
  }
  assert.deepEqual(await pg.evaluate(()=>pressed),[]);
  assert.deepEqual(errors,[]);
  await ctx.close();
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  try{await Promise.all([run(browser,390,false),run(browser,1366,true),run(browser,390,true,true),run(browser,1366,true,true)]);console.log('Ted and Dot computer offline 390px / 1366px OK');}
  finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

