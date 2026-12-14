/* Local hints only. No CRM data or text leaves this module. */
;(function(w    ) {
'use strict';
const clean = (s       ) => String(s || '').normalize('NFKC').toLowerCase().replace(/[‐‑‒–—−]/g,'-');
const countries                       = {
  'Нидерландия':'nederland|the netherlands|netherlands|нидерландия|холандия|niederlande|pays-bas',
  'Белгия':'belgië|belgie|belgium|belgique|belgien|белгия',
  'България':'българия|bulgaria|bulgarije|bulgarien|bulgarie',
  'Германия':'deutschland|germany|duitsland|allemagne|германия',
  'Франция':'frankrijk|france|frankreich|франция',
  'Австрия':'österreich|austria|oostenrijk|австрия',
  'Швейцария':'schweiz|switzerland|zwitserland|suisse|швейцария',
  'Испания':'spanje|españa|spain|испания',
  'Италия':'italië|italia|italy|италия',
  'Турция':'türkiye|turkey|turkije|турция',
  'Гърция':'griekenland|greece|ελλάδα|гърция',
  'Полша':'polska|poland|polen|полша',
  'Румъния':'românia|romania|roemenië|румъния',
  'Украйна':'україна|ukraine|oekraïne|украйна',
  'Русия':'российская федерация|россия|russia|русия',
  'Обединено кралство':'united kingdom|verenigd koninkrijk|great britain|обединено кралство|великобритания',
  'САЩ':'united states(?: of america)?|verenigde staten|usa|сащ'
};
const countryRx = Object.entries(countries).map(([name,re])=>({name,re:new RegExp('(?:^|[^\\p{L}\\p{N}./@-])(?:'+re+')(?![\\p{L}\\p{N}/@-]|\\.\\p{L})','u')}));
const languages                       = {
 nl:'factuur facturen factuurdatum factuurnummer factuurnr vervaldatum betaaltermijn betaling rekeningnummer omschrijving afschrift bedrag bedragen totaal btw kvk prijs aantal periode leverdatum gegevens loonstrook bankafschrift hierbij overeenkomst kamer koophandel nederland jaaroverzicht klanten klantnummer werkzaamheden verkoop eenheid waarde belastingdienst januari februari maart mei juni juli oktober december voor het van deze een uit belgië belgie verrichting verrichtingen valutadatum boekingsdatum overschrijving rekeninguittreksel uittreksel rekening zichtrekening bankrekening saldo tegoed doorlopende mededeling kaartbetaling bladzijde pagina vorig nieuw',
 bg:'фактура фактури номер дата период артикул количество цена сума общо данък години документ документите договор превод изплатени работа банково извлечение месец ддс сметка плащане стойност клиент данни българия във към този това за на от',
 en:'invoice invoices statement account total amount subtotal payment bank customer date description due quantity price tax receipt year certificate issued registration services agreement netherlands the from this for and your of',
 de:'rechnung rechnungsdatum rechnungsnummer rechnungsbetrag betrag gesamt preis zahlung konto kontoauszug fällig menge steuer mwst kundennummer leistung für und der die das von',
 fr:'facture montant relevé compte date paiement échéance prix quantité total client tva désignation contrat pour les des et une du extrait extraits belgique solde précédent nouveau opération opérations valeur débit crédit virement communication domiciliation bancaire carte compte titulaire bénéficiaire référence période clôture mouvement mouvements banque disponible au libellé versement prélevé retrait',
 es:'factura número fecha importe pago cuenta precio total cliente cantidad descripción de la una para el los',
 it:'fattura numero data conto prezzo totale importo pagamento cliente quantità descrizione della del per gli il una',
 tr:'fatura tarih tarihi numarası hesap tutar ödeme toplam birim fiyat müşteri için bir ve',
 pl:'faktura numer data kwota zapłaty rachunek cena ilość razem termin klient wartość dla oraz',
 ro:'factură facturii data suma plată preț cantitate valoare client număr pentru și din',
 el:'τιμολόγιο ποσό ημερομηνία πληρωμή αξία τιμή σύνολο ποσότητα και από του για',
 uk:'рахунок номер дата ціна оплата кількість сума всього вартість договір виписка від для та за',
 ru:'счёт счет номер дата цена оплата количество сумма всего стоимость договор выписка для от по на'
};
const vocabulary = new Map                 ();
for (const [lang, words] of Object.entries(languages)) for (const word of new Set(words.split(' '))) {
 const ids=vocabulary.get(word)||[]; ids.push(lang); vocabulary.set(word,ids);
}
function language(s       ) {
 const fr=/\b(?:ing\s+belgique|extrait\s+de\s+compte|op[ée]ration\s+(?:n[°o]\s*)?\d+\s+du|date\s+de\s+valeur|solde\s+(?:au|pr[ée]c[ée]dent))\b/u.test(s);
 const nl=/\b(?:ing\s+belgi[eë](?!\p{L})|rekeninguittreksel|verrichting\s+(?:nr\.?\s*)?\d+\s+van|vorig\s+saldo|nieuw\s+saldo)/u.test(s);
 if(fr!==nl)return fr?'fr':'nl';
 const points                      ={};
 for (const word of new Set(s.match(/\p{L}+/gu)||[])) {
  const langs=vocabulary.get(word);
  if(langs) for (const lang of langs) points[lang]=(points[lang]||0)+(word.length>3?2:1)/langs.length;
 }
 const [a,b]=Object.entries(points).sort((a,b)=>b[1]-a[1]);
 return a && a[1]>=3 && (!b||a[1]-b[1]>=1.5) ? a[0] : '';
}
const months = [
 'januari jan january януари ян яну january januar janvier',
 'februari feb february февруари фев februar février',
 'maart mrt mar march март мар märz mars',
 'april apr април апр avril',
 'mei may май mai',
 'juni june jun юни juin',
 'juli july jul юли juillet',
 'augustus aug august август авг août',
 'september sep sept септември сеп септ septembre',
 'oktober okt october oct октомври окт octobre',
 'november nov ноември ное ноем novembre',
 'december dec декември дек dezember dez décembre'
];
const month=new Map               ();
months.forEach((v,i)=>v.split(' ').forEach(s=>month.set(s,i+1)));
const named='(?:'+[...month.keys()].sort((a,b)=>b.length-a.length).join('|')+')\\.?';
const year='(?:19|20)\\d{2}', short='\\d{1,2}', sep='[./-]';
// Match the longest shape first so an invalid day cannot leave a valid-looking month suffix.
const dates=new RegExp('(?<![\\p{L}\\d])(?:'+[
  '('+short+')'+sep+'('+short+')'+sep+'('+year+')',
  '('+year+')'+sep+'('+short+')(?:'+sep+'('+short+')(?!\\d))?',
  '('+short+')'+sep+'('+year+')',
  '(?:('+named+')[ \\t]*(?:-|tot(?: en met)?|t/m|to|до)[ \\t]*)?('+named+')[ \\t-]+('+year+')',
  '('+year+')'
].join('|')+')(?![\\p{L}\\d])','gu');
const periodLabel=/(?:periode|period|tijdvak|отчетен период|период|maand|boekjaar|jaaroverzicht|jaar|година|year|monat|zeitraum|von|от)\s*[:.-]?\s*$/u;
const notDate=/(?:factuurnummer|factuur[ -]?nr|rekeningnummer|klantnummer|order[ -]?nr|referentie|invoice no|invoice number|document no|documentnummer|номер|№|no|nr|#)\s*[.#:-]*\s*$/u;
const due=/(?:vervaldatum|vervalt op|uiterlijk|betalen voor|due date|due|падеж|срок за плащане|geboortedatum|роден на|родена на|date of birth|geburtsdatum)\s*[:.-]?\s*$/u;
const invoiceDate=/(?:factuur[ -]?datum|invoice date|datum factuur|afschriftdatum|rechnungsdatum|дата на издаване)\s*[:.-]?\s*$/u;
const monthNumber=(v       )=>month.get(v.replace(/\.$/,''))||0;
const pad=(n       )=>String(n).padStart(2,'0');
function inferPeriod(s       ,file=false) {
 let min=Infinity, max=-1, rank=0, carryEnd=-1;
 function keep(y       ,m       ,r       ) {
  if (r<rank || m<0 || m>12) return;
  const t=y*13+m;
  if (r>rank) {rank=r; min=max=t}
  else {min=Math.min(min,t);max=Math.max(max,t)}
 }
 for(const a of s.matchAll(dates)) {
  const p=a.index , raw=s.slice(Math.max(0,p-60),p), after=s.slice(p+a[0].length,p+a[0].length+20);
  const before=a[10]?raw.replace(/(?:^|(?<=\s|:))\d{1,2}[ \t.-]+$/,''):raw;
  if(notDate.test(before)||due.test(before)||/\d[./-]$/.test(before)&&!a[1]&&!a[6]&&carryEnd!==p)continue;
  if(!a[1]&&!a[6]&&/^[./-]\d/.test(after)&&!/^-(?:\d{1,2}[./-](?:19|20)\d\d|(?:19|20)\d\d[./-]\d{1,2})(?!\d)/.test(after))continue;
  const hasLabel=periodLabel.test(before)||carryEnd===p-(raw.length-before.length);
  if(a[12]) {
   if(hasLabel||file&&/^\s*$/.test(before)&&/^\s*$/.test(after))keep(+a[12],0,1);
   continue;
  }
  const y=+(a[3]||a[4]||a[8]||a[11]),m=a[10]?monthNumber(a[10]):+(a[2]||a[5]||a[7]),d=+(a[1]||a[6]||1);
  if(!m||m>12||!d||d>new Date(Date.UTC(y,m,0)).getUTCDate())continue;
  const r=hasLabel?4:invoiceDate.test(before)?3:2;
  if(a[9])keep(y,monthNumber(a[9]),r);
  keep(y,m,r);
  // Carry the period label over a second date in a range.
  const sep=hasLabel && after.match(/^\s*(?:-|tot(?: en met)?|t\/m|to|до|through)\s*/);
  if(sep)carryEnd=p+a[0].length+sep[0].length;
 }
 const format=(n       )=>(n%13?pad(n%13)+'.':'')+Math.floor(n/13);
 return rank?format(min)+(min===max?'':' – '+format(max)):'';
}
function analyze(text       ,filename='') {
 const s=clean(text), names=countryRx.filter(c=>c.re.test(s));
 return {country:belgianING(s)?'Белгия':names.length===1?names[0].name:/\bnl\d{2}\s?[a-z]{4}\s?\d{6}/i.test(s)&&/\bkvk\b/i.test(s)?'Нидерландия':'',lang:language(s),period:inferPeriod(s)||inferPeriod(clean(filename).replace(/\.[a-z]{2,5}$/,'').replace(/_/g,' '),true)};
}
// Compare the numeric multiset, retaining repeated values and minus signs.
function values(text       ) {
 const s=clean(text)
 .replace(/\b(\d{1,2})[./-](\d{1,2})[./-]((?:19|20)\d\d)\b/g,(_,d,m,y)=>' '+y+pad(+m)+pad(+d)+' ')
 .replace(/\b((?:19|20)\d\d)[./-](\d{1,2})[./-](\d{1,2})\b/g,(_,y,m,d)=>' '+y+pad(+m)+pad(+d)+' ');
 const numbers=s.match(/-?(?:\d{1,3}(?:[., '’]\d{3}(?!\d))+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)/g)||[];
 return numbers.map(v=>v.replace(/[., '’](?=\d{3}(?!\d))/g,'').replace(',','.').replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'')).sort().join('|');
}
function check(source       ,output       ) {
 return values(source)===values(output)?'':'Има разлика в числата. Свери сумите, датите и номерата с оригинала.';
}
// Longest literal match. Preserve unrecognised text for manual review.
const dictionary = new Map               ();
for(const row of `factuur=Фактура
facturen=Фактури
btw-factuur=Фактура по ДДС
creditfactuur|creditnota=Кредитно известие
proforma factuur|proformafactuur=Проформа фактура
offerte=Оферта
factuurnummer|factuur nummer|factuurnr.|factuurnr|factuur nr.|factuur nr|factuur-nr.=Номер на фактура
factuurdatum|factuur datum|datum factuur=Дата на фактурата
factuurperiode|facturatieperiode=Период на фактуриране
factuuradres=Адрес за фактуриране
factuurbedrag=Сума по фактурата
factuurgegevens=Данни за фактурата
factuurregels=Позиции във фактурата
datum=Дата
vervaldatum|vervalt op=Падеж
leverdatum|datum levering|leveringsdatum=Дата на доставка
leveringsadres|afleveradres|bezorgadres=Адрес за доставка
orderdatum=Дата на поръчката
ordernummer|ordernr.|bestelnummer|inkoopordernummer=Номер на поръчката
offertenummer=Номер на офертата
klantnummer|klantnr.|klant nr.|debiteurnummer|debiteurnr.=Клиентски номер
klantgegevens=Данни за клиента
klant|debiteur=Клиент
opdrachtgever=Възложител
opdrachtnemer=Изпълнител
leverancier=Доставчик
afnemer=Получател
bedrijfsgegevens=Данни за дружеството
bedrijfsnaam=Наименование на дружеството
naam=Име
adres=Адрес
straat=Улица
huisnummer=Номер
postcode=Пощенски код
plaats|woonplaats=Населено място
land=Държава
nederland=Нидерландия
belgië=Белгия
bulgarije=България
telefoonnummer|telefoon=Телефон
e-mailadres|e-mail=Електронна поща
contactpersoon=Лице за контакт
ter attentie van|t.a.v.=На вниманието на
kvk-nummer|kvk nummer|kvk-nr.|kvk nr.|kvk-nr|kvk nr=Регистрационен номер в Търговската камара (KVK)
kamer van koophandel=Търговска камара
btw-identificatienummer|btw-nummer|btw nummer|btw-nr.|btw nr.|btw nr|btw-id|btw nummer eu=Идентификационен номер по ДДС
omschrijving|beschrijving=Описание
artikelnummer|artikel nr.|artikelcode=Артикулен номер
artikel=Артикул
product=Продукт
dienst=Услуга
diensten=Услуги
werkzaamheden=Извършена работа
projectnummer=Номер на проекта
project=Проект
kenmerk|referentie=Референция
uw referentie|uw kenmerk=Ваша референция
onze referentie|ons kenmerk=Наша референция
periode=Период
weeknummer=Номер на седмица
werkweek=Работна седмица
week=Седмица
maand=Месец
jaar=Година
aantal uren=Брой часове
gewerkte uren|uren gewerkt=Отработени часове
uren=Часове
uur=Час
uurtarief|tarief per uur=Почасова ставка
overuren=Извънредни часове
reiskostenvergoeding=Възстановяване на пътни разходи
reiskosten=Пътни разходи
kilometervergoeding=Възнаграждение за километър
aantal|hoeveelheid=Количество
eenheid=Единица
stuks=Бройки
stuk=Брой
prijs per stuk|prijs per eenheid|eenheidsprijs|stukprijs=Единична цена
prijs excl. btw|prijs exclusief btw=Цена без ДДС
prijs incl. btw|prijs inclusief btw=Цена с ДДС
prijs=Цена
korting=Отстъпка
tarief=Тарифа
bedrag excl. btw|bedrag exclusief btw=Сума без ДДС
bedrag incl. btw|bedrag inclusief btw=Сума с ДДС
bedrag=Сума
subtotaal|sub totaal=Междинна сума
btw verlegd|btw is verlegd=Обратно начисляване на ДДС
vrijgesteld van btw|btw vrijgesteld=Освободено от ДДС
btw-tarief|btw tarief=Ставка на ДДС
btw-bedrag|btw bedrag|totaal btw=Сума на ДДС
btw=ДДС
totaalbedrag|totaal bedrag|eindtotaal=Обща сума
totaal excl. btw|totaal exclusief btw|totaal excl btw=Общо без ДДС
totaal incl. btw|totaal inclusief btw|totaal incl btw=Общо с ДДС
exclusief btw|excl. btw|excl btw=Без ДДС
inclusief btw|incl. btw|incl btw=С ДДС
totaal te betalen|te betalen bedrag=Общо за плащане
totaal=Общо
te betalen=За плащане
reeds betaald=Вече платено
betaald=Платено
openstaand bedrag|nog te betalen=Оставаща сума за плащане
voorschot=Аванс
betaalwijze|betalingswijze|betaalmethode=Начин на плащане
betalingstermijn|betaaltermijn=Срок за плащане
betalingsvoorwaarden=Условия за плащане
betaalgegevens|betalingsgegevens=Данни за плащане
betalingskenmerk=Основание за плащане
betaaldatum=Дата на плащане
betaling=Плащане
overschrijving|bankoverschrijving=Банков превод
contant=В брой
bankrekeningnummer|rekeningnummer|bankrekening=Номер на банкова сметка
rekeninghouder=Титуляр на сметката
ten name van|t.n.v.=На името на
onder vermelding van|o.v.v.=С посочване на
binnen=В рамките на
dagen=Дни
valuta=Валута
opmerkingen=Забележки
handtekening=Подпис
met vriendelijke groet=С уважение
pagina=Страница`.split('\n')){
 const [keys,bg]=row.split('=');
 for(const key of keys.split('|'))dictionary.set(key,bg);
}
months.forEach((line,i)=>dictionary.set(line.split(' ')[0],['януари','февруари','март','април','май','юни','юли','август','септември','октомври','ноември','декември'][i]));
const labels=[...dictionary.keys()].sort((a,b)=>b.length-a.length).map(s=>s.replace(/\./g,'\\.').replace(/ /g,'[ \\t\\u00a0]+')).join('|');
const fieldRx=new RegExp('(?:https?://|www\\.)\\S+|(?<!\\S)[^\\s@]+@[^\\s@]+|(?<![\\p{L}\\p{N}@/_.])(?:'+labels+')(?![\\p{L}\\p{N}@/_]|\\.\\p{L})','giu');
function glossary(text       ) {
 let hits=0;
 const result=text.replace(fieldRx,(found)=>{
  const translated=dictionary.get(found.toLowerCase().replace(/[ \t\u00a0]+/g,' '));
  if(!translated)return found;
  hits++;return translated;
 });
 return {text:result,hits};
}
// Read printed labels separately from the immutable, physical page indexes.
                                                            
                                             
const emptyStamp=()      =>({lo:0,hi:0,rank:0});
function belgianING(s       ){
 return /\bing\s+(?:belgique|belgi[eë]|belgium|белгия)(?!\p{L})|\bbbrubebb(?:xxx)?\b/u.test(s)||
  (/\bing\b/u.test(s)&&/\bbe\s?\d{2}(?:\s?\d{4}){3}\b/u.test(s));
}
function combineStamps(times        ){
 let result=emptyStamp();
 for(const t of times) {
  if(t.rank>result.rank)result={...t};
  else if(t.rank===result.rank&&t.lo) {result.lo=Math.min(result.lo,t.lo);result.hi=Math.max(result.hi,t.hi)}
 }
 return result;
}
const dayRx=new RegExp('(?<![\\p{L}\\d])(?:(\\d{1,2})[./-](\\d{1,2})[./-]('+year+')|('+year+')[./-](\\d{1,2})[./-](\\d{1,2})|(\\d{1,2})(?:er)?\\s+('+named+')\\s+('+year+'))(?![\\p{L}\\d])','gu');
function dated(s       ) {
 const times        =[];
 let last=0,end=-1;
 for(const a of s.matchAll(dayRx)){
  const pos=a.index ,before=s.slice(Math.max(0,pos-80),pos);
  const day=+(a[1]||a[6]||a[7]),mon=a[8]?monthNumber(a[8]):+(a[2]||a[5]),y=+(a[3]||a[4]||a[9]);
  if(!day||!mon||mon>12||day>new Date(Date.UTC(y,mon,0)).getUTCDate()) continue;
  if(notDate.test(before)||due.test(before)||/(?:valeur(?:\s+au)?|valuta(?:datum)?|value date|вальор|échéance|date de naissance|geboren op|дата на раждане)\s*[:.-]?\s*$/u.test(before))continue;
  const n=y*10000+mon*100+day;
  const gap=last&&pos-end<30?s.slice(end,pos).trim():'';
  if(last&&/^(?:г\.?\s*)?(?:-|au|à|jusqu'au|tot(?: en met)?|t\/m|through|to|до)$/u.test(gap)&&last<=n) {
   times.push({lo:last,hi:n,rank:5});
  } else {
   const main=invoiceDate.test(before)||/(?:date (?:de |de la )?facture|op[ée]ration|verrichting|операция|transaction|extrait|uittreksel|извлечение)[^\n]{0,32}$/u.test(before);
   times.push({lo:n,hi:n,rank:main?4:3});
  }
  last=n;end=pos+a[0].length;
 }
 return combineStamps(times);
}
function when(s       ,name       )      {
 const t=dated(s);
 if(t.lo)return t;
 const m=inferPeriod(s).match(/^(\d\d)\.(\d{4})(?: – (\d\d)\.(\d{4}))?/);
 if(m)return {lo:+m[2]*10000+ +m[1]*100,hi:+(m[4]||m[2])*10000+ +(m[3]||m[1])*100,rank:2};
 if(name){const f=when(name,'');return f.lo?{...f,rank:1}:f}
 return emptyStamp();
}
const dateLabel=(n       )=>(n%100?pad(n%100)+'.':'')+pad(Math.floor(n/100)%100)+'.'+Math.floor(n/10000)+' г.';
const describe=(t      )=>t.lo?dateLabel(t.lo)+(t.hi>t.lo?' – '+dateLabel(t.hi):''):'';
function pageLabels(p     ){
 const s=clean(p.source),name=clean(p.name).replace(/_/g,' ');
 const header=s.slice(0,2000)+'\n'+s.slice(-600);
 const number=header.match(/(?<!\p{L})(?:page|p[.]|pagina|bladz(?:ijde)?[.]?|blad|seite|страница|стр[.]?)\s*(?:n[°o]|№)?\s*[:#-]?\s*(\d{1,5})(?!\d)/u)||
  header.match(/(?:^|\n)[ \t]*(\d{1,4})[ \t]*(?:\/|sur|van|of|от)[ \t]*\d{1,4}[ \t]*(?=\n|$)/u);
 const statement=s.match(/(?<!\p{L})(?:extrait(?: de compte)?|relevé(?: de compte)?|(?:rekening)?uittreksel|afschrift|statement|извлечение)\s*(?:n[°o]|nr[.]?|numéro|номер|№)?\s*[:.#-]?\s*(\d{1,8})(?![\d./-])/u)?.[1]||'';
 const op=s.match(/(?<!\p{L})(?:op[ée]ration|verrichting|transaction|операция)\s*(?:n[°o]|nr[.]?|numéro|номер|№)?\s*[:.#-]?\s*(\d{1,10})(?![\d./-])/u)?.[1]||'';
 const inv=s.match(/(?<!\p{L})(?:facture|factuur|invoice|rechnung|фактура)\s*(?:nummer|number|n[°o]|nr[.]?|numéro|номер|№)?\s*[:.#-]?\s*([a-z]{0,6}[-/]?\d[\da-z/-]{0,35})(?![\p{L}\d.])/u)?.[1]||'';
 const invoice=/^(?:\d{4}-\d\d-\d\d|\d\d-\d\d-\d{4})$/.test(inv)?'':inv;
 const continuation=/(?:\bsuite\b|continuation|vervolg|продължение)/u.test(header);
 const stamp=when(s,name);
 return {p,number:Number(number?.[1])||0,statement,op,invoice,stamp,lang:language(s),continuation};
}
const natural=new Intl.Collator('bg',{numeric:true,sensitivity:'base'});
                                         
function metrics(batch        ) {
 const printed=batch.find(a=>a.number)?.number||0;
 return {
  stamp:combineStamps(batch.map(a=>a.stamp)),
  statement:batch.find(a=>a.statement)?.statement||'',op:batch.find(a=>a.op)?.op||'',
  invoice:batch.find(a=>a.invoice)?.invoice||'',number:printed,
  name:batch[0].p.name,first:batch[0].p.page
 };
}
                                    
function compare(a    ,b    ){
 const by=(x       ,y       )=>x&&y?natural.compare(x,y):0;
 const num=(x       ,y       )=>x&&y?x-y:0;
 const same=a.name===b.name, stem=(s       )=>clean(s).replace(/\d+/g,'#');
 return num(a.stamp.lo,b.stamp.lo)||by(a.invoice,b.invoice)||by(a.statement,b.statement)||
  num(a.number,b.number)||by(a.op,b.op)||
  (same?a.first-b.first:stem(a.name)===stem(b.name)?by(a.name,b.name):0);
}
function sequence(batch        ) {
 const labels=batch.filter(a=>a.number);
 const groups          =[];
 // A page whose header is missing stays with the preceding printed sheet.
 // A complete set of printed labels overrides transaction dates, which can run backwards.
 const unique=labels.length>=2&&new Set(labels.map(a=>a.number)).size===labels.length;
 for(const a of batch) {
  const part=groups.at(-1),first=part?.[0];
  const independent=!labels.length&&!a.continuation&&
   (a.invoice||a.stamp.rank===5||a.statement&&a.op&&a.stamp.rank>=4);
  if(!first||a.number||independent)groups.push([a]);
  else part .push(a);
 }
 const blocks=groups.map(group=>({group,k:metrics(group)}));
 if(unique)blocks.sort((a,b)=>a.k.number-b.k.number);
 else if(!labels.length||blocks.every(b=>b.k.stamp.rank>=4))blocks.sort((a,b)=>compare(a.k,b.k));
 return blocks.flatMap(b=>b.group);
}
function order                (pages    ) {
 const files=new Map               ();
 for(const p of pages){
  const items=files.get(p.id)||[];
  items.push(p);files.set(p.id,items);
 }
 const batches=[...files.values()].map(items=>{
  const rows=sequence(items.sort((a,b)=>a.page-b.page).map(pageLabels));
  const s=clean(items.map(p=>p.source).join('\n'));
  const bank=belgianING(s)&&/(?:extrait|relevé|compte|op[ée]ration|verrichting|saldo|rekening|uittreksel|statement|извлечение|операция)/u.test(s);
  return {rows,k:metrics(rows),lang:language(s),bank};
 });
 batches.sort((a,b)=>compare(a.k,b.k));
 return batches.flatMap(({rows,k,lang,bank})=>rows.map(a=>{
  const t=a.stamp.rank===5||a.invoice&&a.stamp.lo?a.stamp:k.stamp;
  const original=a.number||a.p.page;
  const hint=[t.rank===5?'Период':t.rank===1?'Дата от името':t.rank?'Дата':'',
   a.invoice&&'Фактура № '+a.invoice,a.statement&&'Извлечение № '+a.statement,
   a.op&&'Операция № '+a.op].filter(Boolean);
  if(!hint.length&&!a.number)hint.push('Име на файла');
  hint.push((a.number?'Оригинал, стр. ':'Стр. ')+original);
  return {...a.p     ,period:describe(t),original,title:a.invoice?'Фактура № '+a.invoice.toUpperCase():bank?'Банково извлечение ING Белгия':a.p.name,
   lang:a.lang||lang,orderHint:hint.join(' · ')};
 }));
}
// Translate structured Dutch line items without paraphrasing names or identifiers.
const tradeTerms                      ={
 'klussenbedrijf':'Фирма за ремонтни услуги','vastgoed onderhoud':'Поддръжка на недвижими имоти','onderhoud':'Поддръжка','vastgoed':'Недвижими имоти','b.v.':'дружество с ограничена отговорност (B.V.)',
 'aanneemsom schilderwerk':'Договорена сума за бояджийски работи','aanneemsom schilderswerk':'Договорена сума за бояджийски работи',
 'aanneemsom stucwerk':'Договорена сума за мазилки и шпакловки','aanneemsom kluswerk':'Договорена сума за ремонтни дейности',
 'aanneemsom':'Договорена сума','schilderwerk':'Бояджийски работи','schilderswerk':'Бояджийски работи','kluswerk':'Ремонтни дейности','stucwerk':'Мазилки и шпакловки',
 'binnen pasta':'вътрешно, с шпакловъчна паста','buiten daklijst':'външен покривен корниз','kaal maken':'премахване на старото покритие','meerwerk':'допълнителни работи',
 'extra werk':'допълнителна работа','xtr':'допълнително (XTR)','reparaties':'ремонти','project':'Обект','locatie':'Местоположение','werkzaamheden':'Дейности','verrichte werkzaamheden':'Извършени дейности',
 'kosten materialen':'Разходи за материали','materialen':'Материали','doorbelaste parkeerkosten':'Префактурирани разходи за паркиране','toeslagenaffaire':'скандалът с детските надбавки',
 'etage':'етаж','buiten':'отвън','km':'км','bg':'партер','kvk':'Търговска камара (KvK) №','bank':'Банка','silikon':'силикон','factuur nummer':'Номер на фактура',
 'week':'Седмица','nummer':'Номер','datum':'Дата','nederland':'Нидерландия','belgië':'Белгия','prijs per stuk':'Единична цена'
};
const termExp=new RegExp('(?<![\\p{L}@.])(?:'+Object.keys(tradeTerms).sort((a,b)=>b.length-a.length).map(x=>x.replace(/\./g,'\\.')).join('|')+')(?![\\p{L}@])','gui');
function structured(source       ){
 if(!/\b(?:factuurnummer|factuurdatum|factuur|btw)\b/i.test(source))return null;
 const special=/\b(?:aanneemsom|klussenbedrijf|verrichte werkzaamheden|doorbelaste parkeerkosten)\b/i.test(source);
 const protectedTokens         =[];
 let text=source.replace(/\S+@\S+|https?:\/\/\S+|\bNL[\dA-Z.]+(?:\s[A-Z]{4}\s\d+)?/g,m=>{protectedTokens.push(m);return String.fromCharCode(0xe000+protectedTokens.length-1)});
 if(special)text=text.replace(/\bbinnen\b(?! pasta|\s+\d+\s+dagen)/gi,'отвътре')
   .replace(/\b(?:Locatie:?\s+Werkzaamheden:?)/gi,'Местоположение    •    Дейности')
   .replace(/\bBeschrijving\s+Totaal\b/gi,'Описание    •    Общо')
   .replace(/\b(BTW[ -]nummer|BTW verlegd|Totaal (?:excl|incl)\.? btw)\b/gi,m=>glossary(m).text)
   .replace(/\s+(?=Aanneemsom|Doorbelaste parkeerkosten|Verrichte werkzaamheden|Kosten materialen)/gi,' — ');
 text=glossary(text.replace(termExp,m=>tradeTerms[m.toLowerCase()])).text;
 if(!special&&/\p{Script=Latin}{2}/u.test(text))return null;
 // Only literal invoice fields, names and locations pass the fast path.
 if(special){
  const valid=text.split('\n').every(l=>!/[a-z]{2}/i.test(l)||/Дата|Номер на фактура|номер по ДДС|Лице за контакт|Договорена сума|Търговска камара|Банка|Поддръжка|Префактурирани|Аванс|Извършени дейности|Разходи за материали|Фирма за ремонтни услуги/.test(l)||/^[A-Z][\p{L}'-]{1,28}$/u.test(l.trim()));
  if(!valid)return null;
 }
 return text.replace(/[\ue000-\uf8ff]/g,t=>protectedTokens[t.charCodeAt(0)-0xe000]||t)
  .replace(/[ \t]+(Дата|Номер на фактура|Идентификационен номер по ДДС)(?=[:\s]|$)/gm,'\n$1')
  .replace(/^(Описание |Общо без ДДС|Местоположение|Лице за контакт)/gm,'\n$1')
  .replace(/^(.+)(?= — Договорена сума)/gm,'\n$1')
  .replace(/^(Дата|Общо без ДДС|Общо с ДДС|Обратно начисляване на ДДС) +(?=[\d€-])/gm,'$1: ')
  .replace(/(\d,\d\d)€/g,'$1 €').replace(/\n{3,}/g,'\n\n').trim()
}

w.NDTrStats=Object.freeze({analyze,check,glossary,order,structured});
})(window);
