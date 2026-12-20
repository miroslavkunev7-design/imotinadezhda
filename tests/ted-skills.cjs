// node tests/ted-skills.cjs — изолирани примери, без CRM връзка.
'use strict';
const assert = require('node:assert/strict');

async function main() {
  const {dotSkills, runDotSkill:run} = await import('../mobile/ted-skills.mjs');
  const views = {
    '/работи':'queue','/компютър':'computer','/github':'repository','/приложения':'apps',
    '/задачи':'activity', '/проекти':'projects', '/файлове':'library',
    '/график':'routines', '/търси':'search', '/умения':'skills', '/памет':'notes'
  };
  const expected = [...Object.keys(views), '/задача','/напомни','/проект','/отчет','/експорт'];
  assert.deepEqual(dotSkills.map(s=>s.command).sort(), expected.sort());
  for (const entry of dotSkills) {
    assert.deepEqual(Object.keys(entry).sort(), ['command','hint','title']);
    assert.ok(entry.hint && entry.title);
  }
  function fixture() {
    const calls = [];
    const tasks = [];
    const projects = [];
    const ctx = {
      isOwner:()=>true,
      tasks:()=>tasks,
      projects:()=>projects,
      open:name=>{calls.push(['open',name]);},
      newProject:name=>{calls.push(['project',name]);},
      remind:text=>{calls.push(['remind',text]);},
      exportTasks:()=>{calls.push(['export']);},
      addTask:async task=>{
        calls.push(['add',task]);
        tasks.push({...task,state:'pending'});
        return true;
      }
    };
    return {calls,ctx,tasks,projects};
  }
  const {calls,ctx,tasks,projects} = fixture();
  for (const text of [null, 3, '', '/', 'напиши /задача', '/задачата', '//експорт', '/задача-нова', '/памет?']) {
    assert.equal(await run(text,ctx), null);
  }
  assert.deepEqual(calls, []);
  for (const [command,view] of Object.entries(views)) {
    assert.deepEqual(await run(command,ctx), {});
    assert.deepEqual(calls.pop(), ['open',view]);
  }
  assert.match((await run('/отчет',ctx)).reply,/Общо задачи · 0/);
  assert.match((await run('/задача',ctx)).reply,/заглавие/);
  for (const [command,size] of [['/задача',120],['/проект',80],['/напомни',120]]) {
    assert.match((await run(command+' '+'я'.repeat(size+1),ctx)).reply, new RegExp(String(size)));
  }
  assert.match((await run('/експорт /задача',ctx)).reply,/само/);
  assert.deepEqual(calls, []);
  const saved = await run(' \t/ЗАДАЧА  Провери  \n договора \t ',ctx);
  assert.match(saved.reply,/Добавих/);
  assert.deepEqual(calls.pop(), ['add',{title:'Провери договора'}]);
  for (const [command,expectedCall] of [
    ['/проект Север · 27', ['project','Север · 27']],
    ['/проект',['project','']],
    ['/напомни Оглед в 15:00',['remind','Оглед в 15:00']],
    ['/напомни',['remind','']],
    ['/експорт',['export']]
  ]) {
    assert.deepEqual(await run(command,ctx), {});
    assert.deepEqual(calls.pop(), expectedCall);
  }
  assert.deepEqual(calls, []);
  const today = new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Sofia'});
  tasks.push({state:'running',due:today}, {state:'done',due:'2019-01-01'}, {state:'error',due:'2019-01-01'}, {state:'stopped'});
  projects.push({title:'Частен адрес'});
  const copy = JSON.stringify(tasks);
  const {reply} = await run('/отчет',ctx);
  for (const label of ['Проекти','Готови','Чакащи','В ход','Спрени','С грешка','Просрочени','Със срок днес']) {
    assert.ok(reply.includes(label+' · 1'),reply);
  }
  assert.match(reply,/Общо задачи · 5/);
  assert.doesNotMatch(reply,/Частен адрес|Провери договора/);
  assert.equal(JSON.stringify(tasks),copy);
  const another = fixture();
  assert.match((await run('/отчет',another.ctx)).reply,/Общо задачи · 0/);
  for (const handler of [async()=>false,async()=>{throw Error('скрито');}]) {
    const res = await run('/задача Оглед',{...ctx,addTask:handler});
    assert.match(res.reply,/потвърждение/);
    assert.doesNotMatch(res.reply,/Добавих|скрито/);
  }
  for (const command of expected) {
    const blocked = {...ctx,isOwner:()=>false, tasks:()=>{calls.push('read');}};
    assert.deepEqual(await run(command==='/задача'?command+' запис':command,blocked),{});
  }
  let sameAccount = true;
  assert.deepEqual(await run('/задача Оглед',{
    ...ctx,isOwner:()=>sameAccount,addTask:async()=>{sameAccount=false;return true;}
  }),{});
  assert.deepEqual(calls,[]);
  console.log('PASS · 16 Dot команди, лични профили, преглед на график и обработка на грешки');
}

const originalFetch = global.fetch;
let attempted = false;
global.fetch = () => {attempted=true;throw Error('Unexpected request');};
main().then(()=>assert.equal(attempted,false))
  .catch(err=>{console.error(err);process.exitCode=1;})
  .finally(()=>{global.fetch=originalFetch;});
