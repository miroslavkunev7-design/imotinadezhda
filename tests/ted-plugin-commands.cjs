'use strict';
const assert = require('node:assert/strict');
const {fenceResult} = require('../packages/safety/fence.js');

async function main() {
  const {matchesPlugin,runPlugin} = await import('../mobile/ted-plugin-commands.mjs');
  let owner=true, opened='', toast='', result={}, status=200;
  const calls=[];
  const ctx={isOwner:()=>owner,token:async()=>'session',open:p=>opened=p,toast:t=>toast=t};
  global.fetch=async (url,options)=>{
    assert.equal(url,'/api/tools?action=connector_exec');
    assert.equal(options.headers.Authorization,'Bearer session');
    assert.equal(options.method,'POST');
    assert.equal(options.redirect,'error');
    assert.equal(options.cache,'no-store');
    assert.equal(options.mode,'same-origin');
    calls.push(JSON.parse(options.body));
    return Response.json(result,{status});
  };
  const last=()=>calls.at(-1);
  const ask=async (q,data={})=>{
    result={ok:true,...data};
    assert(matchesPlugin(q),q);
    return (await runPlugin(q,ctx)).reply;
  };
  for (const q of ['Какво е Notion?', 'name@gmail.com', '/github','/приложения','@driveway','Преведи @Notion']) {
    assert(!matchesPlugin(q));
    assert.equal(await runPlugin(q,ctx),null);
  }
  assert.equal(await ask('/плъгини'),undefined);
  assert.equal(opened,'apps');
  assert.equal(await ask('@Notion ntn_1234567890'),undefined);
  assert.match(toast,/ключове/);
  assert.equal(await ask('@GitHub github_pat_1234567890'),undefined);
  assert.match(await ask('@Gmail изпрати на Мария'),/само за преглед/);
  assert.match(await ask('@GitHub issues ../api'),/Използвай/);
  assert.match(await ask('@Drive прочети ../private'),/идентификатора/);
  const ac=new AbortController(); ac.abort();
  assert.deepEqual(await runPlugin('@Drive',ctx,ac.signal),{});
  owner=false;
  assert.deepEqual(await runPlugin('@Notion',ctx),{});
  owner=true;
  assert.equal(calls.length,0);

  const reply=await ask("Намери в Google Drive O'Neal\\Doc",{files:[{id:'xyz',name:'Договор [x](https://bad.example)'}]});
  assert.deepEqual(last(),{provider:'drive',op:'search',args:{q:"trashed = false and name contains 'O\\'Neal\\\\Doc'"}});
  assert.match(reply,/Договор/);
  assert.match(reply,/drive\.google\.com/);
  assert.doesNotMatch(reply,/https:\/\/bad/);
  assert.match(await ask('@Drive прочети xyz',{file:fenceResult('drive:read',{content:'Тест'})}),/Тест$/);
  assert.deepEqual(last(),{provider:'drive',op:'read',args:{id:'xyz'}});
  assert.match(await ask('@Drive прочети xyz',{ok:false,error:'open_in_drive'}),/drive\.google/);
  assert.match(await ask('Потърси в Notion Тед',{results:[{id:'ab-cd',title:'Тед'}]}),/notion\.so\/abcd/);
  assert.deepEqual(last(),{provider:'notion',op:'search',args:{q:'Тед'}});
  assert.match(await ask('@Notion прочети ab-cd',{page:{},content:'Правила'}),/Правила/);
  assert.match(await ask('@Notion прочети ab-cd',{ok:false,error:'notion_content_unavailable'}),/не се зареди/);
  assert.match(await ask('@Gmail from:agency',{messages:[{id:'f00',subject:'Огледи'}]}),/Огледи/);
  assert.deepEqual(last(),{provider:'gmail',op:'search',args:{q:'from:agency'}});
  assert.match(await ask('@Gmail read f00',{message:fenceResult('gmail:read',{body:'Писмо'})}),/Писмо$/);

  const now=Date.now;
  Date.now=()=>Date.parse('2026-03-28T23:30:00Z');
  try {
    assert.match(await ask('@Calendar днес',{events:[{start:{dateTime:'2026-03-29T10:00:00Z'},summary:'Среща'}]}),/13:00.*Среща/);
    assert.deepEqual(last(),{provider:'calendar',op:'list',args:{timeMin:'2026-03-28T22:00:00.000Z',timeMax:'2026-03-29T21:00:00.000Z'}});
  } finally {Date.now=now;}
  assert.match(await ask('@GitHub',{repos:[{full_name:'one/two'}]}),/github\.com\/one\/two/);
  assert.match(await ask('@GitHub pulls one/two',{pulls:[{number:42,title:'Ново'}]}),/one\/two\/pull\/42/);
  assert.deepEqual(last(),{provider:'github',op:'pulls',args:{repo:'one/two'}});
  assert.match(await ask('@Drive',{ok:false,error:'not_connected'}),/плъгини/);
  assert.doesNotMatch(await ask('@Notion',{ok:false,error:'SECRET-SERVER'}),/SECRET/);
  status=401;
  assert.match(await ask('@Drive'),/CRM/);
  status=200;
  global.fetch=async()=>{owner=false;return Response.json({ok:true,files:[{name:'Private'}]})};
  assert.deepEqual(await runPlugin('@Drive',ctx),{});
  assert(calls.every(({op})=>['read','search','list','repos','pulls'].includes(op)));
  console.log('OK: five Dot connectors, read-only routing, Sofia time, permissions, isolation and errors.');
}

const savedFetch=global.fetch;
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{global.fetch=savedFetch;});
