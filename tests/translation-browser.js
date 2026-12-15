/*
 * Optional local browser check. Install Playwright and its Chromium or set
 * CHROMIUM_PATH. Run with node tests/translation-browser.js.
 * Synthetic documents only. No live accounts. Offline by default.
 * Use BROWSER=webkit for WebKit and TRANSLATION_OCR=1 to also check OCR
 * with the same static libraries and language packs as the application.
 */
const {chromium,webkit} = require('playwright');
const ocr = process.env.TRANSLATION_OCR==='1';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const base = 'http://localhost:3729';
const url = base+'/mobile/crm/crm-dogovori.html?translations';
const stub = '<script>window.NDUI={};window.ND={ready:async()=>{},load:async()=>[],token:async()=>\'test-token\',sb:()=>({from:()=>({select(){return this},order(){return this},range:async()=>({data:[]})})})}</script>';
// Fake server translation for /api/assistant action translate_text. No live service.
const serverText = {
  'Rental agreement':'Договор за наем',
  'The tenant keeps the apartment clean and pays 500 EUR per month.':'Наемателят поддържа апартамента чист и плаща 500 EUR на месец.',
  'The landlord repairs the roof and the heating.':'Наемодателят ремонтира покрива и отоплението.'
};
// Decode the text of a generated PDF through its ToUnicode maps.
function pdfText(bytes) {
  const raw = bytes.toString('latin1'), maps = {};
  for (const m of raw.matchAll(/\/CMapName \/ND(\d+) def[\s\S]*?endcmap/g)) {
    const map = maps[m[1]] = {};
    for (const [, code, uni] of m[0].matchAll(/<([0-9a-f]{2})> <((?:[0-9a-f]{4})+)>/g))
      map[code] = uni.match(/.{4}/g).map(h=>String.fromCharCode(parseInt(h,16))).join('');
  }
  let font = '0', out = '';
  for (const m of raw.matchAll(/\/F(\d+) [\d.]+ Tf |<([0-9a-f]*)> Tj|ET\n/g)) {
    if (m[1] !== undefined) font = m[1];
    else if (m[2] !== undefined) out += m[2].match(/.{2}/g)?.map(c=>maps[font]?.[c]||'').join('') || '';
    else out += '\n';
  }
  return out;
}
const sample = i => 'Factuur\nFactuurnummer: 2030-'+String(i).padStart(4,'0')+'\nDatum: 04-03-2030\nTotaal incl. btw '+i+',00';
const file = (name, body) => ({name:name+'.txt', mimeType:'text/plain', buffer:Buffer.from(body)});
async function check(browser) {
  const page = await browser.newPage({viewport:{width:1440,height:960}});
  const failures = [], api = [];
  let apiDown = false;
  page.on('pageerror',err=>failures.push(err.message));
  page.on('dialog',dialog=>dialog.accept());
  await page.route('**/*',async route=>{
    const req = route.request(), address = new URL(req.url());
    if(address.protocol==='blob:')return route.continue();
    if(req.method()==='POST'&&address.origin===base&&address.pathname==='/api/assistant') {
      const body=JSON.parse(req.postData()||'{}');
      if(body.action!=='translate_text'||req.headers().authorization!=='Bearer test-token') {
        failures.push('Unexpected API request');return route.abort();
      }
      api.push(body);
      if(apiDown)return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({ok:false,error:'Преводът през сървъра временно е недостъпен.'})});
      return route.fulfill({status:200,contentType:'application/json',
        body:JSON.stringify({ok:true,lines:body.text.split('\n').map(l=>l.trim()?serverText[l.trim()]||'Неочакван ред':'')})});
    }
    if(ocr&&req.method()==='GET'&&!address.search&&!req.postData()&&address.protocol==='https:'
       &&['cdn.jsdelivr.net','cdnjs.cloudflare.com','unpkg.com'].includes(address.hostname)
       &&/(?:worker\.min\.js|tesseract-core-(?:simd-)?lstm\.wasm\.js|(?:bul|eng|nld|fra|rus|ukr|ell|deu|spa|ita|tur|pol|ron)\.traineddata\.gz)$/.test(address.pathname))return route.continue();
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
    await page.waitForFunction(()=>!document.querySelector('.tr-status'),null,{timeout:ocr?120000:30000});
  };
  const get = async (label,magic)=>{
    const [download]=await Promise.all([page.waitForEvent('download'),click(label)]);
    const bytes=await fs.readFile(await download.path());
    assert.equal(bytes.subarray(0,magic.length).toString(),magic);
    await download.delete();
    return bytes;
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
  // Prose goes to the server in one request per page; Word and PDF carry its text.
  const prose=Object.keys(serverText).join('\n'),expected=Object.values(serverText).join('\n');
  await load(file('prose',prose));
  assert.equal(api.length,1);
  assert.deepEqual({...api[0],kind:undefined},{action:'translate_text',from:'en',to:'bg',text:prose,kind:undefined});
  assert.equal(await result.inputValue(),expected);
  assert.match(await page.locator('.tr-app').innerText(),/Превод с ИИ \(сървър\)/);
  const word=(await get('Изтегли готовия Word','PK')).toString('utf8');
  for(const line of Object.values(serverText))assert.ok(word.includes(line),line);
  await click('Подреди по дата и върни PDF');
  const squash=s=>s.replace(/\s+/g,'');
  const pdf=squash(pdfText(await get('Изтегли готовия PDF','%PDF')));
  for(const line of Object.values(serverText))assert.ok(pdf.includes(squash(line)),line);
  assert.equal(api.length,1);
  await click('Нова партида');
  // A server outage falls back to the local engine and says so.
  apiDown=true;
  await page.evaluate(()=>{window.Translator={create:async()=>({destroy(){},translate:async t=>({
    'The tenant keeps the apartment clean and pays 500 EUR per month.':'Наемателят поддържа апартамента чист и плаща 500 EUR на месец.','The landlord repairs the roof and the heating.':'Наемодателят ремонтира покрива и отоплението.'
  })[t.trim()]||'Локален превод'})}});
  await load(file('outage',prose));
  assert.equal(api.length,2);
  assert.match(await page.locator('.tr-app [role=status]').first().innerText(),/1 стр\. са преведени на устройството, защото сървърът не завърши превода/);
  assert.match(await page.locator('.tr-app').innerText(),/на устройството · резервен/);
  const local=await result.inputValue();
  assert.match(local,/Наемодателят ремонтира покрива и отоплението\./);
  assert.ok((await get('Изтегли готовия Word','PK')).toString('utf8').includes('Наемодателят ремонтира покрива'));
  await page.evaluate(()=>{delete window.Translator});
  apiDown=false;
  await click('Нова партида');
  if(ocr) {
    // A rendered fixture catches premature revocation of a worker URL in WebKit.
    const picture=await page.evaluate(()=>{
      const canvas=document.createElement('canvas');
      canvas.width=1300;canvas.height=748;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#fff';ctx.fillRect(0,0,1300,748);
      ctx.fillStyle='#000';ctx.font='36px "DejaVu Sans"';
      ['РЕПУБЛИКА БЪЛГАРИЯ / REPUBLIC OF BULGARIA','ЛИЧНА КАРТА / IDENTITY CARD',
       'Фамилия / Surname: EXAMPLE','Име / Name: TEST','Дата на раждане / Date of birth: 01.01.1900',
       'Пол / Sex: M/M','Подпис на притежателя / Signature of holder'].forEach((v,i)=>ctx.fillText(v,70,95+i*94));
      return canvas.toDataURL('image/png').split(',')[1];
    });
    await load({name:'fields.png',mimeType:'image/png',buffer:Buffer.from(picture,'base64')});
    const text=await result.inputValue();
    for(const word of ['Република България','Лична карта','Фамилия: EXAMPLE','Име: TEST','Дата на раждане: 01.01.1900','Пол: M/M','Подпис на притежателя'])assert.ok(text.includes(word),text);
    await get('Изтегли готовия Word','PK');
    await click('Нова партида');
    // Cyrillic rendered as a bitmap, with no text layer or language hint.
    const extra=await page.evaluate(async()=>{
      const rows=['Подтверждение','Решение принято в соответствии с законом.',
        'Проверьте правильность указанных сведений.','Дата 12.02.2030'];
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
      canvas.width=1520;canvas.height=570;
      ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.font='36px "DejaVu Sans"';ctx.fillStyle='black';
      rows.forEach((v,i)=>ctx.fillText(v,70,95+i*94));
      const blob=await new Promise(resolve=>canvas.toBlob(resolve));
      const read=await NDIntake.read(new File([blob],'scan.png',{type:'image/png'}),{lang:'auto'});
      return [NDTrStats.analyze(read.pages[0]).lang,read.pages[0].replace(/\s+/g,' ')===rows.join(' '),!!read.info[0].error];
    });
    assert.deepEqual(extra,['ru',true,false]);
  }
  await load(file('many',Array.from({length:400},(_,i)=>sample(i+1)).join('\f')));
  assert.equal(await sel.locator('option').count(),400);
  assert.equal(await page.locator('.tr-stat strong').nth(2).innerText(),'400 / 400');
  await get('Изтегли готовия Word','PK');
  await click('Нова партида');
  await load(file('too-many',Array.from({length:401},(_,i)=>sample(i+1)).join('\f')));
  assert.match(await page.locator('.tr-app [role=alert]').first().innerText(),/400/);
  // Real local detector (including its packaged data), no network API.
  const detected=await page.evaluate(async()=>{
    const phrases=[
      'Keep this letter in a safe place.','Bewaar deze brief zorgvuldig.',
      'Bitte unterschreiben Sie auf der letzten Seite.','Merci de votre attention.',
      'Bu belge elektronik olarak düzenlenmiştir ve imza gerektirmez.',
      'Il presente documento è stato rilasciato su richiesta.','La solicitud ha sido aceptada.',
      'Vă mulțumim pentru colaborare.','Dziękujemy za współpracę.',
      'Решение принято в соответствии с законом.','Прохання зберегти цей лист.',
      'Η αίτησή σας εγκρίθηκε.','Настоящият документ важи за срок от шест месеца.'
    ];
    await NDTrStats.prepareLanguage(phrases);
    const mixed=NDTrStats.fieldPlan(phrases.slice(0,4).join('\n'),'en');
    return [phrases.map(text=>NDTrStats.analyze(text).lang),mixed.map(row=>row.lang),
      NDTrStats.analyze('2026 / 01 / 01').lang,NDTrStats.analyze('これは翻訳のテストです。').lang];
  });
  assert.deepEqual(detected,[['en','nl','de','fr','tr','it','es','ro','pl','ru','uk','el','bg'],['en','nl','de','fr'],'','']);
  assert.deepEqual(failures,[]);
}
(async()=>{
  const engine=process.env.BROWSER==='webkit'?webkit:chromium;
  const executablePath=engine===webkit?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH;
  const browser=await engine.launch({executablePath});
  try {await check(browser);console.log('Проверките на превода преминаха успешно в '+engine.name()+'.')}
  finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
