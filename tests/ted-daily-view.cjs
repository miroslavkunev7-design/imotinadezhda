// CHROMIUM_PATH=/path/to/chrome node tests/ted-daily-view.cjs
// Test the shipped panel in isolation. No bootstrap, CRM session or service requests.
'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');

async function loadView() {
  const read=file=>fs.readFile(path.join(__dirname,'..',file),'utf8');
  let js,css;
  try {
    [js,css]=await Promise.all(['mobile/ted-desk.mjs','mobile/ted-desk.css'].map(read));
  } catch(e) {if(e.code!=='ENOENT')throw e;}
  if(!process.env.TED_DAILY_LOCAL && js?.includes('function dotDailyView(')) {
    const start=js.indexOf('function dotDailyView(');
    const end=js.indexOf('\n  }\n',start);
    const helpers=js.indexOf('function tdaNode(');
    const after=js.indexOf('function dotActivity(',helpers);
    assert.ok(helpers>=0 && after>helpers && end>start,'Missing personal daily view or its helpers');
    assert.match(css,/\.tdd-panel/,'Daily view styles are missing from the release');
    return {source:'mobile/ted-desk.mjs',code:js.slice(helpers,after)+'\n'+js.slice(start,end+4),css};
  }
  const [base,view,baseCss,viewCss]=await Promise.all([
    'ted-work/dot.js','ted-work/daily-view.js','ted-work/dot.css','ted-work/daily-view.css'
  ].map(read));
  return {source:'ted-work/daily-view.js',code:base+'\n'+view,css:baseCss+'\n'+viewCss};
}
function fixture() {
  // София вече е на следващия ден спрямо часовника на тестовия браузър.
  Date.now=()=>Date.parse('2026-12-19T22:30:00Z');
  const base={
    owner_id:'a',at_time:'07:15:00',title:'A1',id:'1',ends_on:'2026-12-20',starts_on:'2026-12-01',
    details:'<b>проверка</b>\nвтори ред',prompt:'<img src=x onerror=alert()> '+'a'.repeat(220),
    ready:true,enabled:true,latest_text:null,latest_at:null,latest_date:null
  };
  const state=window.state={
    actor:'a',queries:[],replies:[],errors:[],mode:'ok',rows:[
      {...base,id:'5',owner_id:'b',title:'B1'},
      {...base,id:'2',title:'A2',enabled:false,at_time:'08:20:00',ends_on:null},
      {...base,id:'3',title:'A3',ready:false,enabled:false,at_time:'09:45:00'},
      {...base,id:'4',title:'A4',ends_on:'2026-12-19',at_time:'12:00:00'},
      {...base,latest_at:'2026-12-19T05:16:00Z',latest_date:'2026-12-19',latest_text:'<script>no</script>'+('z'.repeat(490))}
    ]
  };
  const db={from(table){
    const query={table,action:'select',filters:{},actor:state.actor};
    const run=()=>{
      state.queries.push(query);
      if(state.mode==='offline') return {error:{code:'PGRST205'},data:null};
      if(state.mode==='foreign') return {data:[structuredClone(state.rows[0])]};
      if(state.mode==='empty') return {data:[]};
      const data=state.rows.filter(r=>Object.entries(query.filters).every(([k,v])=>r[k]===v));
      if(query.action==='update'){
        for(const row of data)Object.assign(row,query.changes);
      } else data.sort((a,b)=>a.at_time.localeCompare(b.at_time));
      return {data:structuredClone(data)};
    };
    return {
      select(columns){query.columns=columns;return this;},
      update(changes){query.changes=changes;query.action='update';return this;},
      eq(k,v){query.filters[k]=v;return this;},
      order(k,opts){query.order=[k,opts];return this;},
      then(done){
        const result=run();
        if(state.mode==='wait') state.deliver=()=>done(result);
        else done(result);
      }
    };
  }};
  state.rpcCalls=[];
  state.customerMode='ok';
  state.clients=[
    {id:'private-id-a',num:'К-3',rent:true,mode:'yes'},
    {id:'private-id-b',num:'10',rent:false,mode:'no'},
    {id:'private-id-c',num:null,rent:false,mode:'ask'},
    {id:'private-id-d',num:'К-2',rent:false,mode:'ask',name:'not-displayed'},
    {id:'private-id-e',num:null,rent:true,mode:'no'}
  ];
  db.rpc=async(name,args)=>{
    state.rpcCalls.push({name,args:args||null,actor:state.actor});
    if(name==='nd_agenda_clients'){
      if(state.customerMode==='offline') return {data:null,error:{message:'do-not-show'}};
      const response={data:structuredClone(state.clients),error:null};
      if(state.customerMode==='wait') return new Promise(resolve=>{state.finishClients=()=>resolve(response);});
      return response;
    }
    if(name!=='nd_agenda_client'){state.errors.push('Unexpected RPC');throw Error();}
    const item=state.clients.find(c=>c.id===args.p_id);
    if(state.customerMode==='error') throw Error('do-not-show');
    if(!item || item.mode!==args.p_expected) return {data:false,error:null};
    item.mode=args.p_mode;
    return {data:true,error:null};
  };
  window.openDaily=()=>{
    const root=document.getElementById('host');
    root.replaceChildren();
    const id=state.actor;
    // No Dot profile is present or needed to view the personal schedule.
    dotDailyView(root,{
      db,userKey:id,isOwner:()=>state.actor===id,
      dailyReply:item=>state.replies.push(structuredClone(item)),
      chat:()=>state.errors.push('Used the shared chat')
    });
  };
  openDaily();
}
async function run(){
  const view=await loadView();
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
  const errors=[];
  try {
    const page=await browser.newPage({viewport:{width:320,height:760},timezoneId:'America/Los_Angeles'});
    page.setDefaultTimeout(2500);
    page.on('pageerror',err=>errors.push(err.message));
    await page.route('**/*',route=>{errors.push('Network request');return route.abort();});
    await page.setContent('<style>body{margin:0}#host{padding:10px 12px}</style><main id="host"></main>');
    await page.addStyleTag({content:view.css});
    await page.addScriptTag({content:view.code});
    await page.evaluate(fixture);
    const cards=page.locator('article');
    const card=n=>cards.nth(n);
    const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
    const queries=()=>page.evaluate(()=>state.queries);
    const fits=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await card(3).waitFor();
    assert.deepEqual(await page.locator('article .tda-title').allTextContents(),['A1','A2','A3','A4']);
    assert.deepEqual(await page.locator('.tda-badge').allTextContents(),['Активна','На пауза','Нужна връзка','Приключила']);
    assert.match(await card(0).locator('time').innerText(),/07:15\s*София/);
    assert.ok((await card(0).innerText()).includes('<b>проверка</b>'));
    assert.equal(await cards.locator('img,b,script').count(),0);
    assert.equal(await card(2).locator('button').count(),0);
    assert.equal(await card(3).locator('button').count(),0);
    assert.equal((await queries()).length,1);
    await fits();
    await card(0).locator('summary').click();
    await button(card(0),'Покажи целия резултат').click();
    assert.match(await card(0).innerText(),/img src=x/);
    await fits();
    await button(card(0),'Пауза').click();
    await button(card(0),'Възобнови').waitFor();
    assert.ok(await card(0).locator('details').evaluate(d=>d.open));
    assert.deepEqual((await queries()).at(-1).changes,{enabled:false});
    await button(card(0),'Възобнови').click();
    await button(card(0),'Пауза').waitFor();
    assert.deepEqual((await queries()).at(-1).changes,{enabled:true});
    await button(card(0),'Продължи в личен разговор').click();
    assert.deepEqual(await page.evaluate(()=>state.replies),[await page.evaluate(()=>state.rows.find(r=>r.id==='1'))]);
    await page.evaluate(()=>{state.mode='empty';});
    await button(card(1),'Възобнови').click();
    await page.getByText(/не е потвърдена/).waitFor();
    assert.equal(await card(1).locator('.tda-badge').innerText(),'На пауза');
    const before=(await queries()).length;
    await page.evaluate(()=>{state.actor='b';});
    await button(card(0),'Пауза').click();
    assert.equal((await queries()).length,before);
    assert.equal(await cards.count(),0);
    await page.evaluate(()=>{state.mode='ok';openDaily();});
    await card(0).waitFor();
    assert.deepEqual(await cards.locator('.tda-title').allTextContents(),['B1']);
    await page.evaluate(()=>{state.mode='wait';});
    await button(page,'Обнови').click();
    await page.waitForFunction(()=>typeof state.deliver==='function');
    await page.evaluate(()=>{state.actor='a';state.deliver();});
    await page.locator('.tdd-panel').waitFor({state:'detached'});
    await page.evaluate(()=>{state.mode='foreign';openDaily();});
    await page.getByText(/Нямаш достъп/).waitFor();
    assert.equal(await cards.count(),0);
    await page.evaluate(()=>{state.mode='offline';openDaily();});
    await page.getByText(/Не успях да заредя/).waitFor();
    await page.evaluate(()=>{state.mode='empty';});
    await button(page,'Обнови').click();
    await page.getByText('Нямаш ежедневни задачи.').waitFor();
    // Legacy fixtures above deliberately omit the new fields. These seven records
    // also exercise the distinction between an active schedule and its last run.
    await page.evaluate(()=>{
      state.mode='ok';
      const seed=state.rows.find(item=>item.id==='1');
      const kinds=['messenger','owners','campaign','audit','matches','shops','evening'];
      const outcomes=['blocked','partial','running','failed','waiting',null,'done'];
      const others=state.rows.filter(item=>item.owner_id==='b');
      state.rows=others.concat(kinds.map((kind,index)=>({
        ...seed,id:String(index+1),kind,title:'T'+(index+1),ends_on:null,
        cadence:['hourly','twice'][index]||'daily',
        at_time:['00','10','10','10','11','13','23'][index]+':00:00',
        second_time:index===1?'19:00:00':null,
        prompt:'P'+index+'\n'+'z'.repeat(6500),
        rules:'<b>Общо правило</b>\n'+'x'.repeat(640),
        checked_at:outcomes[index]?'2026-12-19T20:01:00Z':null,
        last_status:outcomes[index],
        latest_text:index===1 || index===6?'L'+index:null,
        latest_at:index===6?'2026-12-19T20:01:00Z':seed.latest_at
      })));
      openDaily();
    });
    await card(6).waitFor();
    assert.equal(await cards.count(),7);
    assert.deepEqual(await cards.locator('.tda-daily-time').allTextContents(),[
      'Всеки час','10:00 и 19:00','Около 10:00','Около 10:00','Около 11:00','Около 13:00','23:00'
    ]);
    assert.deepEqual(await cards.locator('.tda-badge').allTextContents(),Array(7).fill('Активна'));
    assert.equal(await cards.locator('.tda-daily-check').count(),1);
    assert.equal(await card(6).locator('.tda-daily-check').textContent(),'✓');
    assert.equal(await card(6).locator('.tda-daily-check').evaluate(node=>getComputedStyle(node).color),'rgb(17, 99, 62)');
    assert.deepEqual(await cards.locator('.tda-daily-status').allTextContents(),[
      'Блокирано','Частично изпълнено','В ход','Неуспешно','Изчаква','Няма отчетен статус','Изпълнено'
    ]);
    assert.equal(await cards.locator('.tda-daily-outcome .tda-muted').count(),6);
    assert.match(await card(0).locator('.tda-daily-outcome').innerText(),/22:01/);
    const common=page.locator('.tda-daily-rules');
    assert.equal(await common.count(),1);
    await common.locator('summary').click();
    assert.equal(await common.locator('.tda-text').textContent(),'<b>Общо правило</b>\n'+'x'.repeat(640));
    assert.equal(await common.locator('b,input,textarea,[contenteditable=true]').count(),0);
    assert.equal(await cards.getByText(/Общо правило/).count(),0);
    await card(1).locator('summary').click();
    assert.equal(await card(1).locator('details .tda-text').textContent(),'P1\n'+'z'.repeat(6500));
    await fits();
    await button(card(0),'Пауза').click();
    await button(card(0),'Възобнови').waitFor();
    assert.equal(await card(0).locator('.tda-daily-status').textContent(),'Блокирано');
    assert.ok(await common.evaluate(el=>el.open));
    assert.ok(await card(1).locator('details').evaluate(el=>el.open));
    await button(card(1),'Продължи в личен разговор').click();
    assert.equal(await page.evaluate(()=>state.replies.at(-1).kind),'owners');
    const clientPanel=page.locator('.tda-daily-clients');
    const rpcCalls=()=>page.evaluate(()=>state.rpcCalls);
    const clientRows=clientPanel.locator('.tda-client-row');
    const selector=()=>clientRows.first().locator('select');
    const saveClient=()=>button(clientRows.first(),'Потвърди');
    assert.equal(await clientPanel.count(),1);
    assert.ok(await card(4).locator('.tda-daily-clients').count());
    assert.deepEqual(await rpcCalls(),[]);
    await clientPanel.locator('summary').click();
    await clientRows.nth(4).waitFor();
    assert.deepEqual(await rpcCalls(),[{name:'nd_agenda_clients',args:null,actor:'a'}]);
    assert.deepEqual(await clientPanel.locator('h5').allTextContents(),['Купувачи · 3','Наематели · 2']);
    assert.deepEqual(await clientPanel.locator('.tda-client-number').allTextContents(),
      ['К-2','К-10','без номер','К-3','без номер']);
    assert.doesNotMatch(await clientPanel.innerHTML(),/private-id|not-displayed/);
    assert.deepEqual(await selector().locator('option').allTextContents(),['За уточнение','Потвърден подбор','Изключен']);
    assert.ok(await saveClient().isDisabled());
    await fits();
    await selector().selectOption('yes');
    assert.equal((await rpcCalls()).length,1);
    await saveClient().click();
    await clientRows.first().getByText('Записано',{exact:true}).waitFor();
    assert.deepEqual((await rpcCalls()).at(-1),{name:'nd_agenda_client',actor:'a',
      args:{p_id:'private-id-d',p_mode:'yes',p_expected:'ask'}});
    assert.ok(await saveClient().isDisabled());
    await selector().selectOption('no');
    await saveClient().click();
    assert.deepEqual((await rpcCalls()).at(-1).args,{p_id:'private-id-d',p_mode:'no',p_expected:'yes'});
    // Another session changed the remote mode. Never assume a write succeeded.
    await page.evaluate(()=>{state.clients[3].mode='ask';});
    await selector().selectOption('yes');
    await saveClient().click();
    await clientPanel.getByText(/не е потвърдена/).waitFor();
    assert.equal((await rpcCalls()).at(-1).name,'nd_agenda_clients');
    assert.equal(await selector().inputValue(),'ask');
    await page.evaluate(()=>{state.customerMode='error';});
    await selector().selectOption('no');
    await saveClient().click();
    assert.equal((await rpcCalls()).at(-1).name,'nd_agenda_clients');
    assert.equal(await selector().inputValue(),'ask');
    assert.doesNotMatch(await clientPanel.innerText(),/do-not-show/);
    await clientPanel.locator('summary').click();
    await clientRows.first().waitFor({state:'detached'});
    await page.evaluate(()=>{state.customerMode='offline';});
    await clientPanel.locator('summary').click();
    await clientPanel.getByText(/Не успях да заредя клиентите/).waitFor();
    assert.equal(await clientRows.count(),0);
    await page.evaluate(()=>{state.customerMode='ok';});
    await button(clientPanel,'Зареди отново').click();
    await clientRows.first().waitFor();
    const beforeSwitch=(await rpcCalls()).length;
    await page.evaluate(()=>{state.actor='b';});
    await page.locator('.tdd-panel').waitFor({state:'detached'});
    assert.equal((await rpcCalls()).length,beforeSwitch);
    await page.evaluate(()=>{state.actor='a';state.customerMode='wait';openDaily();});
    await clientPanel.locator('summary').click();
    await page.waitForFunction(()=>typeof state.finishClients==='function');
    await page.evaluate(()=>{state.actor='b';state.finishClients();});
    await page.locator('.tdd-panel').waitFor({state:'detached'});
    assert.ok((await rpcCalls()).every(c=>c.actor==='a'));
    await page.evaluate(()=>{state.actor='a';state.customerMode='ok';openDaily();});
    await card(6).waitFor();
    await common.locator('summary').click();
    await page.evaluate(()=>{state.mode='foreign';});
    await button(page,'Обнови').click();
    await page.getByText(/Нямаш достъп/).waitFor();
    assert.equal(await cards.count(),0);
    assert.equal(await common.locator('.tda-text').textContent(),'');
    assert.equal(await common.isVisible(),false);
    for(const q of await queries()){
      assert.equal(q.table,'nd_dot_daily');
      assert.equal(q.columns,'id,owner_id,title,prompt,at_time,starts_on,ends_on,enabled,ready,details,latest_at,latest_text,latest_date,cadence,second_time,kind,last_status,checked_at,rules');
      assert.equal(q.filters.owner_id,q.actor);
      if(q.action==='select'){
        assert.deepEqual(q.order,['at_time',{ascending:true}]);
        assert.deepEqual(Object.keys(q.filters),['owner_id']);
      }else{
        assert.equal(q.action,'update');
        assert.ok(['1','2'].includes(q.filters.id));
        assert.deepEqual(Object.keys(q.changes),['enabled']);
        assert.equal(typeof q.changes.enabled,'boolean');
      }
    }
    assert.deepEqual(await page.evaluate(()=>state.errors),[]);
    assert.deepEqual(errors,[]);
    console.log('PASS · '+view.source+' · 7 schedules, private rules, client choices, conflicts, account isolation and 320 px layout');
  } finally {await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
