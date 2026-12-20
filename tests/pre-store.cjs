// node --test tests/pre-store.cjs. Synthetic bytes, isolated CRM, no network.
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const script=require('node:fs').readFileSync(require.resolve('../mobile/crm/ted-store.js'),'utf8');
const draft={title:'Проба',text:'Тестово съдържание',meta:{kind:'pre',client_id:'demo'}};
const deed=new File(['%PDF-1.6\nTEST-ONLY\n%%EOF'],'ПРИМЕР.pdf',{type:'application/pdf'});
function setup(){
  const files=new Map(),rows=[],signed=[],crm='https://crm.invalid/';
  let serial=0;
  const ND={
    ready:async()=>{},newId:()=>'sample-'+(++serial),
    upload:async(path,file)=>files.set(path,file),
    removeFile:async path=>files.delete(path),
    put:async(k,row)=>{rows.push([k,structuredClone(row)]);return {...row,id:row.id||'doc'}},
    fileUrl:async path=>{signed.push(path);return crm+path}
  };
  const window={ND};
  vm.runInNewContext(script,{File,window,fetch:async(url,options)=>{
    assert.ok(url.startsWith(crm));assert.equal(options.cache,'no-store');
    assert.equal(options.credentials,'omit');assert.equal(options.referrerPolicy,'no-referrer');
    const file=files.get(url.slice(crm.length));
    return file?new Response(file):new Response(null,{status:404});
  }});
  return {store:window.TedStore,files,rows,signed,ND};
}
test('Актът се пази отделно само при запис, зарежда се при поискване и не влиза в печата',async()=>{
  const {store,files,rows,signed}=setup();
  const prepared=await store.validateDeed(deed);
  assert.equal(prepared.type,'application/pdf');assert.equal(files.size,0);
  const row=await store.save({...draft,deed:prepared});
  assert.equal(files.size,2);
  const ref=row.fields.deed;
  assert.equal(ref.path,row.path.replace(/\.html$/,'-deed.pdf'));
  assert.ok(ref.path.startsWith('clients/demo/contracts/'));
  assert.equal(rows.filter(([kind])=>kind==='documents').length,1);
  assert.equal(rows.find(([kind])=>kind==='documents')[1].path,row.path);
  assert.doesNotMatch(JSON.stringify(rows),/crm\.invalid|TEST-ONLY/);
  const saved=await store.load(structuredClone(row));
  assert.equal(saved.deed.path,ref.path);
  assert.deepEqual(signed,[row.path]);
  assert.doesNotMatch(await files.get(row.path).text(),/deed|TEST-ONLY|ПРИМЕР/);
  assert.doesNotMatch(store.html(saved),/deed|TEST-ONLY|ПРИМЕР/);
  assert.equal(await (await store.original(saved.deed)).text(),await deed.text());
  assert.deepEqual(signed,[row.path,ref.path]);
  const next=await store.save({...saved,text:'Втора версия'});
  assert.equal(next.fields.deed.path,ref.path);
  assert.equal(files.size,3);
  const noDeed=await store.save({...saved,deed:null});
  assert.equal((await store.load(noDeed)).deed,null);
  assert.ok(files.has(ref.path));
  assert.equal((await store.load({...row,fields:undefined})).deed,null);
});
test('Проверяват се форматът, размерът, видът договор и папката на клиента',async()=>{
  const {store,files}=setup();
  for(const file of [new File(['<html>'],'a.pdf'),new File([deed],'a.html'),new File([],'a.pdf'),
    new File([deed],'a.pdf',{type:'text/html'}),new File([new Uint8Array(25*1024*1024+1)],'a.jpg')]){
    await assert.rejects(store.save({...draft,deed:file}));
  }
  await assert.rejects(store.save({...draft,deed,meta:{kind:'rent'}}));
  await assert.rejects(store.save({...draft,deed,sheet:{kind:'deposit'}}));
  assert.equal(files.size,0);
  const jpg=new File([Uint8Array.of(255,216,255,1)],'пример.JPEG');
  const row=await store.save({...draft,meta:{kind:'pre'},deed:jpg});
  assert.equal(row.fields.deed.mime,'image/jpeg');
  assert.match(row.fields.deed.path,/^contracts\/.*-deed\.jpg$/);
  await assert.rejects(store.save({...draft,deed:row.fields.deed}));
  for(const path of ['../test.pdf',row.path,'https://cdn.invalid/file.pdf','clients/other/'+row.fields.deed.path]){
    await assert.rejects(store.load({...row,fields:{deed:{...row.fields.deed,path}}}));
  }
  const ref=row.fields.deed;
  files.set(ref.path,new Blob(['text']));
  await assert.rejects(store.original(ref));
  assert.equal(files.size,2);
});
test('При неуспешно качване няма запис, а при неизвестен резултат от регистъра файловете остават',async()=>{
  const {store,files,ND,rows}=setup();
  const initial=await store.save({...draft,deed});
  const upload=ND.upload;
  ND.upload=async (path,file)=>{await upload(path,file);if(path.endsWith('.pdf'))throw Error('offline')};
  const count=rows.length;
  await assert.rejects(store.save({...draft,deed,parentId:initial.id}),/не се качи/);
  assert.equal(rows.length,count);assert.equal(files.size,2);
  assert.ok(files.has(initial.path)&&files.has(initial.fields.deed.path));
  ND.upload=upload;
  ND.put=async()=>{throw Error('offline')};
  await assert.rejects(store.save({...draft,deed}),/няма потвърждение/);
  assert.equal(files.size,4);
});
