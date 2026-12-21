// CHROMIUM_PATH=/path/to/chrome node tests/ted-queue-ui.cjs
// Local controls and Supabase double only. No user session, credentials or server.
'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');

function fixture() {
  const state=window.queueState={
    rows:[],queries:[],toasts:[],timers:new Map(),saved:[],drafts:[],copies:[],
    unauthorized:false,confirm:false,owner:true,offline:false
  };
  Date.now=()=>Date.parse('2026-12-20T08:30:15Z');
  const nativeSet=window.setTimeout.bind(window);
  const nativeClear=window.clearTimeout.bind(window);
  let timer=0;
  window.setTimeout=(fn,ms,...args)=>{
    if(ms!==8000) return nativeSet(fn,ms,...args);
    state.timers.set(--timer,fn);
    return timer;
  };
  window.clearTimeout=id=>state.timers.delete(id)||nativeClear(id);
  window.poll=()=>{
    if(state.timers.size!==1) throw Error('Expected exactly one refresh timer');
    const [key,fn]=state.timers.entries().next().value;
    state.timers.delete(key);
    fn();
  };
  window.confirm=message=>{state.question=message;return state.confirm;};
  window.exportFile=(text,name)=>state.saved.push({text,name});
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>state.copies.push(text)}});
  let id=0;
  const db={from(table) {
    const query={table,action:'select',filters:{}};
    const run=()=>{
      state.queries.push(query);
      if(state.offline) return {error:{code:'PGRST205'},data:null};
      if(state.unauthorized) return {data:[{id:'secret',owner_id:'b',title:'private-B'}]};
      let rows=state.rows.filter(row=>Object.entries(query.filters).every(([k,v])=>row[k]===v));
      switch(query.action) {
        case 'insert': {
          const at=new Date(Date.now()).toISOString();
          const item={id:String(++id),include_tasks:false,enabled:true,status:'queued',
            result:null,last_error:null,updated_at:at,created_at:at,...query.value};
          state.rows.unshift(item);
          rows=[item];
          break;
        }
        case 'update':
          rows.forEach(row=>Object.assign(row,{...query.value,status:query.value.enabled?'queued':'paused'}));
          break;
        case 'delete':
          state.rows=state.rows.filter(row=>!rows.includes(row));
          break;
      }
      return {data:structuredClone(rows),error:null};
    };
    return {
      insert(value){query.action='insert';query.value=value;return this;},
      update(value){query.action='update';query.value=value;return this;},
      delete(){query.action='delete';return this;},
      select(fields){query.fields=fields;return this;},
      eq(k,v){query.filters[k]=v;return this;},
      order(k){query.sort=k;return this;},
      then(done){done(run());}
    };
  }};
  window.ctx={
    db,userKey:'a',isOwner:()=>state.owner,
    toast:m=>state.toasts.push(m),chat:text=>state.drafts.push(text),
    projects:()=>[{id:'p1',title:'София'}]
  };
  window.openQueue=(text='')=>{
    const host=document.getElementById('host');
    host.replaceChildren();
    dotQueue(host,ctx,text);
  };
  openQueue();
}
async function loadPanel(){
  const read=(folder,name)=>fs.readFile(path.join(__dirname,'..',folder,name),'utf8');
  if(!process.env.TED_QUEUE_BUILD){
    try {
      return await Promise.all(['dot.js','queue.js','dot.css','queue.css'].map(name=>read('ted-work',name)));
    } catch(e) {if(e.code!=='ENOENT')throw e;}
  }
  // Release packages contain only the combined module and stylesheet. Inject just
  // its declarations here, never the CRM bootstrap or the remote imports.
  const [js,css]=await Promise.all(['ted-desk.mjs','ted-desk.css'].map(name=>read('mobile',name)));
  const start=js.indexOf('function tdaNode(');
  const end=js.indexOf('function tgLibrary(',start);
  assert.ok(start>=0 && end>start && js.slice(start,end).includes('function dotQueue('),'Missing private queue');
  return [js.slice(start,end),'',css];
}
async function run(){
  const files=await loadPanel();
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
  const errors=[];
  try {
    const page=await browser.newPage({viewport:{width:320,height:760},timezoneId:'America/Los_Angeles'});
    page.setDefaultTimeout(2800);
    page.on('pageerror',err=>errors.push(err.message));
    await page.route('**/*',r=>{errors.push('Unexpected request');return r.abort();});
    await page.setContent('<style>body{margin:0;background:#101b30}</style><div id="host"></div>');
    await page.addStyleTag({content:files.slice(2).join('\n')});
    await page.addScriptTag({content:files.slice(0,2).join('\n')});
    await page.evaluate(fixture);
    const field=name=>page.locator('[name="'+name+'"]');
    const button=name=>page.getByRole('button',{name,exact:true}).first();
    const click=name=>button(name).click();
    const fits=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'narrow panel overflow');
    const snapshot=()=>page.evaluate(()=>queueState.queries);
    const poll=()=>page.evaluate(()=>window.poll());
    assert.equal((await snapshot()).length,1);
    await click('Нова задача');
    await fits();
    await field('title').fill('Личен обзор');
    await field('prompt').fill('Кратка чернова');
    assert.equal(await field('include_tasks').isChecked(),false);
    await click('Стартирай');
    await page.locator('[data-state=queued]').waitFor();
    assert.deepEqual((await snapshot()).at(-1).value,{owner_id:'a',title:'Личен обзор',prompt:'Кратка чернова',
      cadence:'once',project_id:null,next_at:'2026-12-20T08:30:15.000Z'});
    await page.evaluate(()=>{queueState.rows[0].status='running';});
    await poll();
    await page.locator('[data-state=running]').waitFor();
    await click('Пауза');
    await page.locator('[data-state=paused]').waitFor();
    assert.deepEqual((await snapshot()).at(-1).value,{enabled:false});
    assert.equal(await page.evaluate(()=>queueState.timers.size),0);
    await click('Възобнови');
    assert.deepEqual((await snapshot()).at(-1).value,{enabled:true});
    const result='<img src=x onerror=alert()>\n'+'резултат '.repeat(70);
    await page.evaluate(text=>{Object.assign(queueState.rows[0],{status:'done',enabled:false,result:text});},result);
    await poll();
    await page.locator('[data-state=done]').waitFor();
    await click('Покажи цялата чернова');
    await fits();
    assert.equal(await page.locator('img').count(),0);
    await click('Копирай');await click('Изтегли');await click('Отвори в чата');
    assert.deepEqual(await page.evaluate(()=>[queueState.saved[0].text,queueState.copies[0],queueState.drafts[0]]),
      [result,result,result]);
    const before=(await snapshot()).length;
    await click('Изтрий');
    assert.equal((await snapshot()).length,before);
    await page.evaluate(()=>{queueState.confirm=true;});
    await click('Изтрий');
    assert.equal((await snapshot()).at(-1).action,'delete');
    assert.equal(await page.locator('.tdq-job').count(),0);
    await page.evaluate(()=>openQueue('Материали за оферта'));
    await field('title').waitFor();
    assert.equal(await field('prompt').inputValue(),'Материали за оферта');
    assert.equal((await snapshot()).at(-1).action,'select');
    await field('include_tasks').check();
    await field('project_id').selectOption('p1');
    assert.equal(await field('include_tasks').isChecked(),false,'project changed, consent must be renewed');
    await field('include_tasks').check();
    await field('cadence').selectOption('weekly');
    await field('start').selectOption('later');
    await field('date').fill('2027-03-28');
    await field('time').fill('03:30');
    await fits();
    assert.equal(await field('time').evaluate(el=>el.validity.valid),false,'nonexistent spring local time');
    await field('date').fill('2027-10-31');
    await click('Планирай');
    const created=(await snapshot()).at(-1).value;
    assert.equal(created.next_at,'2027-10-31T01:30:00.000Z','second occurrence of autumn time');
    assert.equal(created.cadence,'weekly');
    assert.equal(created.include_tasks,true);
    assert.equal(created.project_id,'p1');
    const after=(await snapshot()).length;
    await page.evaluate(()=>{document.getElementById('host').hidden=true;});
    await poll();
    assert.equal((await snapshot()).length,after);
    await page.evaluate(()=>{
      document.getElementById('host').hidden=false;
    });
    await poll();
    assert.equal((await snapshot()).length,after+1);
    assert.ok(!(await snapshot()).at(-1).fields.includes('result'));
    await page.evaluate(()=>{
      queueState.rows[0].updated_at='2027-10-31T01:32:00Z';
      queueState.rows[0].result='Чернова от предната седмица';
    });
    await poll();
    await page.getByText('Последна готова чернова').waitFor();
    await page.evaluate(()=>{queueState.owner=false;});
    await poll();
    assert.equal(await page.locator('.tdq-panel').count(),0);
    await page.evaluate(()=>{queueState.owner=true;queueState.unauthorized=true;openQueue();});
    assert.equal(await page.getByText('private-B').count(),0);
    assert.equal(await button('Нова задача').isDisabled(),true);
    await page.evaluate(()=>{queueState.unauthorized=false;queueState.offline=true;openQueue();});
    await page.getByText(/временно не е достъпна/).waitFor();
    for(const query of await snapshot()){
      assert.equal(query.table,'nd_dot_work');
      if(query.action!=='insert') assert.equal(query.filters.owner_id,'a');
      if(['update','delete'].includes(query.action)) assert.equal(query.filters.id,'1');
    }
    assert.deepEqual(errors,[]);
    console.log('PASS · лични фонови задачи, права, пауза, резултати и смяна на часа в София');
  } finally {await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
