/*
 * Optional local browser check. Install Playwright and its Chromium or set
 * CHROMIUM_PATH. Run with node tests/translation-browser.js.
 * Uses synthetic documents only. No access to live accounts or network.
 */
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const base = 'http://localhost:3729';
const url = base+'/mobile/crm/crm-dogovori.html?translations';
const stub = '<script>window.NDUI={};window.ND={ready:async()=>{},load:async()=>[],sb:()=>({from:()=>({select(){return this},order(){return this},range:async()=>({data:[]})})})}</script>';
const sample = i => 'Factuur\nFactuurnummer: 2030-'+String(i).padStart(4,'0')+'\nDatum: 04-03-2030\nTotaal incl. btw '+i+',00';
const file = (name, body) => ({name:name+'.txt', mimeType:'text/plain', buffer:Buffer.from(body)});
async function check(browser) {
  const page = await browser.newPage({viewport:{width:1440,height:960}});
  const failures = [];
  page.on('pageerror',err=>failures.push(err.message));
  page.on('dialog',dialog=>dialog.accept());
  await page.route('**/*',async route=>{
    const req = route.request(), address = new URL(req.url());
    if(address.protocol==='blob:')return route.continue();
    if(req.method()!=='GET'||address.origin!==base) {
      failures.push('Unexpected request to '+address.origin);
      return route.abort();
    }
    const filename=path.resolve(root,'.'+address.pathname);
    if(!filename.startsWith(root+path.sep))return route.abort();
    if(address.pathname.endsWith('.html')) {
    if(address.pathname!=='/mobile/crm/crm-dogovori.html')return route.abort();
      const source=await fs.readFile(filename,'utf8');
      const body=source.replace(/<script src="crm-data.js"><\/script>[\s\S]*?(?=<script src="ted-react)/,stub);
      assert.ok(body.includes(stub));
      return route.fulfill({contentType:'text/html',body});
    }
    return route.fulfill({path:filename});
  });
  const button = name=>page.getByRole('button',{name,exact:true}).first();
  const click = name=>button(name).click();
  const load = async files=>{
    await page.locator('.tr-drop input').setInputFiles(files);
    await page.waitForFunction(()=>!document.querySelector('.tr-status'));
  };
  const get = async (label,magic)=>{
    const [download]=await Promise.all([page.waitForEvent('download'),click(label)]);
    const bytes=await fs.readFile(await download.path());
    assert.equal(bytes.subarray(0,magic.length).toString(),magic);
    await download.delete();
  };
  await page.goto(url);
  await page.locator('.tr-app').waitFor();
  await load([3,1,2,2].map(n=>file('test'+n,sample(n))));
  const sel=page.locator('select[aria-label=Страница]');
  assert.equal(await sel.locator('option').count(),3);
  assert.match(await sel.locator('option').first().innerText(),/test1/);
  await get('Изтегли готовия Word','PK');
  await click('Виж файла');
  const headings=page.frameLocator('.tr-preview').locator('.sheet h1');
  await headings.first().waitFor();
  assert.equal(await headings.count(),3);
  assert.ok((await headings.allInnerTexts()).every(s=>s==='Превод от Нидерландски език'));
  await page.keyboard.press('Escape');
  await page.locator('#tr-request').fill('Страници 1 и 3 в PDF');
  await click('Изпълни');
  await get('Изтегли готовия PDF','%PDF');
  assert.match(await page.locator('.tr-result').innerText(),/2 от 3/);
  await click('Раздели по фактури');
  await get('Изтегли ZIP','PK');
  await click('Един Word файл');
  for(const width of [1440,768,390,320]) {
    await page.setViewportSize({width,height:844});
    const box = await button('Изтегли готовия Word').boundingBox();
    assert.ok(box.width>140&&box.height<80&&box.x>=0&&box.x+box.width<=width);
    await click('Нанеси на фактурата');
    assert.ok(await page.locator('dialog[open]').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await click('Затвори');
  }
  await click('Нова партида');
  await load(file('fields','REPUBLIC OF BULGARIA\nIDENTITY CARD\nSurname: EXAMPLE  Name: SAMPLE\nSignature of holder:'));
  await get('Изтегли готовия Word','PK');
  const result=page.locator('.tr-texts textarea').last();
  const translated=await result.inputValue();
  assert.match(translated,/^Република България\nЛична карта\nФамилия: EXAMPLE\nИме: SAMPLE\nПодпис на притежателя$/);
  await result.fill(translated+'\nFooter');
  assert.equal(await page.locator('.tr-result').count(),0);
  await click('Покажи ред 6');
  assert.equal(await result.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'Footer');
  await click('Отмени');
  await get('Изтегли готовия Word','PK');
  await click('Нова партида');
  await load(file('same','Република България\nЛична карта\nФамилия: ПРИМЕР'));
  assert.equal(await page.locator('.tr-result').count(),0);
  assert.equal(await page.locator('.tr-stat strong').nth(2).innerText(),'0 / 1');
  await click('Нова партида');
  await load(file('many',Array.from({length:400},(_,i)=>sample(i+1)).join('\f')));
  assert.equal(await sel.locator('option').count(),400);
  assert.equal(await page.locator('.tr-stat strong').nth(2).innerText(),'400 / 400');
  await get('Изтегли готовия Word','PK');
  await click('Нова партида');
  await load(file('too-many',Array.from({length:401},(_,i)=>sample(i+1)).join('\f')));
  assert.match(await page.locator('.tr-app [role=alert]').first().innerText(),/400/);
  assert.deepEqual(failures,[]);
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  try {await check(browser);console.log('Проверките на превода в Chromium преминаха успешно.')}
  finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
