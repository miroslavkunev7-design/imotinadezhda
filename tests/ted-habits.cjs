// CHROMIUM_PATH=/path/to/chrome node tests/ted-habits.cjs
// Actual CRM widget + both imported dialogs. All requests are intercepted locally.
'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require('playwright');

async function check(browser,width){
  const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'});
  const p=await ctx.newPage(), origin='https://crm.test', site='https://listings.test/new';
  p.setDefaultTimeout(4500);
  const errors=[],calls=[],learned=[];
  const skill='При превод на фактури пази колоните.',rule='Винаги първо давай чернова.';
  let daily=[],confirm=true;
  p.on('pageerror',e=>errors.push(e.message));
  p.on('dialog',d=>{
    if(d.type()!=='confirm')errors.push(d.message());
    return confirm?d.accept():d.dismiss();
  });
  function reply({action,message,url,goal,id}){
    calls.push(action);
    switch(action){
      case 'public_config':case 'models':case 'approvals_list':case 'n8n_inbox':case 'chat_history':
        return {ok:true,models:[],items:[],messages:[],approvals:[]};
      case 'learn_list': return {ok:true,items:learned};
      case 'learn_manage': {
        for(const [kind,text,noun,verb] of [['skill',skill,'умение','умението'],['rule',rule,'постоянно правило','правилото']]){
          if(message==='Запази като '+noun+' '+text){
            learned.push({kind,text,title:text,id:kind});
            return {ok:true,learning:'save',text:'Записано.'};
          }
          if(message==='Забрави '+verb+' #'+kind){
            const index=learned.findIndex(x=>x.kind===kind);assert.notEqual(index,-1);
            learned.splice(index,1);
            return {ok:true,learning:'forget',text:'Премахнато.'};
          }
        }
        throw Error('Wrong instruction format');
      }
      case 'learn_match':assert.equal(message,'Преведи тези фактури');return {ok:true,matched:learned};
      case 'daily_list':break;
      case 'daily_create':
        assert.equal(url,site);assert.equal(goal,'свободен');
        daily=[{id:'one',url,goal,active:true,summary:'Чака проверка.'}];break;
      case 'daily_run':case 'daily_pause':case 'daily_resume':case 'daily_delete':
        assert.equal(id,'one');
        if(action==='daily_delete')daily=[];
        else if(action==='daily_run')Object.assign(daily[0],{summary:'Намерена фраза.',lastAt:'2026-01-01T05:30:00Z',restored:true});
        else daily[0].active=action==='daily_resume';
        break;
      case 'profile_list':return {available:true,profiles:[]};
      default:throw Error('Unexpected assistant action '+action);
    }
    return {ok:true,items:daily};
  }
  await ctx.route('**/*',async r=>{
    try{
      const req=r.request(),u=new URL(req.url());
      assert.equal(u.origin,origin);
      if(u.pathname==='/mobile/crm/crm-nachalo.html')return r.fulfill({contentType:'text/html',body:
        '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
        '<script>window.ND={user:{id:"test"},token:async()=>"test-token"}</script><script src="/mobile/ash.js"></script><body></body>'});
      if(['/mobile/ted-desk.mjs','/mobile/ted-skills.mjs','/mobile/ash.js','/mobile/ted-habits.js','/mobile/ted-computer.js'].includes(u.pathname))
        return r.fulfill({contentType:'text/javascript',path:path.resolve(__dirname,'..','.'+u.pathname)});
      if(u.pathname==='/mobile/ted-desk.css')return r.fulfill({contentType:'text/css',path:path.resolve(__dirname,'../mobile/ted-desk.css')});
      if(u.pathname==='/mobile/crm/ted-lux.css')return r.fulfill({contentType:'text/css',path:path.resolve(__dirname,'../mobile/crm/ted-lux.css')});
      if(['image','font'].includes(req.resourceType()))return r.fulfill({status:204});
      assert.equal(req.method(),'POST',u.href);
      const body=req.postDataJSON();
      if(body.action!=='public_config')assert.equal(req.headers().authorization,'Bearer test-token');
      assert.equal(u.pathname+u.search,body.action==='profile_list'?'/api/voice?fn=browser':'/api/assistant');
      return r.fulfill({json:reply(body)});
    }catch(e){errors.push(e.message);return r.abort();}
  });
  const modal=p.locator('dialog[open]');
  const button=(name,root=modal)=>root.getByRole('button',{name,exact:true});
  async function fits(){
    const b=await modal.boundingBox();
    assert.ok(b&&b.x>=0&&b.x+b.width<=width+1&&b.y>=0&&b.y+b.height<=845,'bounds at '+width);
    assert.ok(await modal.evaluate(d=>d.scrollWidth<=d.clientWidth+1),'overflow at '+width);
    const colors=await modal.evaluate(d=>[
      getComputedStyle(d).backgroundColor,getComputedStyle(d.querySelector('header')).backgroundImage,
      getComputedStyle(d.querySelector('header button')).color,getComputedStyle(d.querySelector('.primary')).color
    ]);
    assert.equal(colors[0],'rgb(255, 255, 255)');
    assert.match(colors[1],/rgb\(116, 14, 45\).*rgb\(82, 9, 30\)/);
    assert.deepEqual(colors.slice(2),['rgb(255, 255, 255)','rgb(255, 255, 255)']);
  }
  async function escape(chat){
    await p.keyboard.press('Escape');
    await p.locator('dialog').waitFor({state:'detached'});
    assert.equal(await p.locator('.nda-win').isVisible(),chat);
  }
  try{
    await p.goto(origin+'/mobile/crm/crm-nachalo.html#ted-learn');
    await modal.getByText(/Няма запазени правила или умения|Още няма добавени лични правила/).waitFor();await fits();
    for(const [kind,text] of [['skill',skill],['rule',rule]]){
      await modal.locator('select').selectOption(kind);
      await modal.locator('textarea').fill(text);
      await button('Запази').click();
      await modal.locator('article').getByText(text,{exact:true}).waitFor();
      assert.equal(await modal.locator('textarea').inputValue(),'');
    }
    await modal.getByLabel('Кои инструкции ще избере Тед?').fill('Преведи тези фактури');
    await button('Провери избора').click();
    const result=modal.locator('form output');
    await result.waitFor();
    assert.equal(await result.textContent(),'Умение · '+skill+'\nПравило · '+rule);
    await fits();
    confirm=false;await button('Забрави').first().click();assert.equal(learned.length,2);confirm=true;
    for(const text of [skill,rule]){
      const row=modal.locator('article').filter({hasText:text});
      await button('Забрави',row).click();await row.waitFor({state:'detached'});
    }
    await modal.getByText(/Няма запазени правила или умения|Още няма добавени лични правила/).waitFor();
    await escape(false);
    await p.locator('.nda-fab').click();
    const chat=p.locator('.nda-win');
    await chat.locator('.nda-c .att').click();
    await chat.getByRole('button',{name:'Умения и роли',exact:true}).click();
    await chat.locator('[data-emb="ted-learn"]').click();
    await button('Всекидневни проверки').click();
    await modal.getByText('Още няма включени проверки.').waitFor();await fits();
    await escape(true);
    await chat.locator('textarea').fill('Проверявай всеки ден '+site+' за „свободен“');
    await chat.locator('.snd').click();
    await modal.getByText('Още няма включени проверки.').waitFor();
    assert.equal(await modal.getByLabel('Адрес на страницата').inputValue(),site);
    assert.equal(await modal.getByLabel('Търсена фраза').inputValue(),'свободен');
    assert.equal(daily.length,0);
    await button('Включи проверката').click();
    await button('Провери сега').click();
    await modal.locator('article').getByText('Намерена фраза.').waitFor();
    await modal.getByText(/Използвана запазена сесия/).waitFor();await fits();
    await button('Пауза').click();await modal.getByText('На пауза').waitFor();
    assert.equal(await button('Провери сега').count(),0);
    await button('Възобнови').click();await modal.getByText('Активна').waitFor();
    await button('Изтрий').click();await modal.getByText('Още няма включени проверки.').waitFor();
    await button('Вход в сайт').click();
    await modal.getByText('Запазени входове',{exact:true}).waitFor();
    await modal.locator('#site:enabled').waitFor();await fits();await escape(true);
    assert.equal(learned.length+daily.length,0);assert.ok(calls.includes('profile_list'));
    assert.deepEqual(errors,[]);
  }catch(e){console.error({width,errors,calls});throw e;}
  finally{await ctx.close();}
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  try{await Promise.all([390,1366].map(w=>check(browser,w)));console.log('Ted CRM habits offline 390px / 1366px OK');}
  finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
