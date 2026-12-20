/* Local hints only. No CRM data or text leaves this module. */
;(function(w:any) {
'use strict';
const clean = (s:string) => String(s || '').normalize('NFKC').toLowerCase().replace(/[‐‑‒–—−]/g,'-');
const countries:Record<string,string> = {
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
const languages:Record<string,string> = {
 nl:'naam geboortedatum adres geboorteland nederlandse paspoort binnen dagen moet ontvangen factuur facturen factuurdatum factuurnummer factuurnr vervaldatum betaaltermijn betaling rekeningnummer omschrijving afschrift bedrag bedragen totaal btw kvk prijs aantal periode leverdatum gegevens loonstrook bankafschrift hierbij overeenkomst kamer koophandel nederland jaaroverzicht klanten klantnummer werkzaamheden verkoop eenheid waarde belastingdienst januari februari maart mei juni juli oktober december voor het van deze een uit belgië belgie verrichting verrichtingen valutadatum boekingsdatum overschrijving rekeninguittreksel uittreksel rekening zichtrekening bankrekening saldo tegoed doorlopende mededeling kaartbetaling bladzijde pagina vorig nieuw',
 bg:'фактура фактури номер дата период артикул количество цена сума общо данък години документ документите договор превод изплатени работа банково извлечение месец ддс сметка плащане стойност клиент данни българия във към този това за на от',
 en:'footer header confidential sign signature valid note notice details final payment certificate conditions contract please surname passport identity nationality birth authority expiry first signature issue number personal name address conditions terms page contact valid until should must payment pay within information important days card only above below footer section please all invoices stated goods supplier service received instructions written signature document documents invoice statement account total amount subtotal payment bank customer date description due quantity price tax receipt year certificate issued registration services agreement netherlands the from this for and your of',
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
const vocabulary = new Map<string,string[]>();
for (const [lang, words] of Object.entries(languages)) for (const word of new Set(words.split(' '))) {
 const ids=vocabulary.get(word)||[]; ids.push(lang); vocabulary.set(word,ids);
}
// Fixed field captions are translatable even when all other text is a name,
// number or machine-readable code. Never use an old document title as language.
const identityHints:Record<string,RegExp>={
 en:/\b(?:identity card|national id card|republic of bulgaria|id card|passport|surname|given names?|father['’]s name|date of birth|birth date|place of birth|nationality|personal no|date of issue|date of expiry|issuing authority|valid until)\b/gi,
 nl:/\b(?:identiteitskaart|paspoort|achternaam|voornamen|geboortedatum|nationaliteit|geboorteplaats|geldig tot|documentnummer)\b/gi,
 de:/\b(?:personalausweis|reisepass|geburtsdatum|geburtsort|staatsangehörigkeit|familienname|ausweisnummer)\b/gi,
 fr:/\b(?:carte nationale d['’]identité|passeport|date de naissance|lieu de naissance|nationalité|prénoms?|date de délivrance)(?!\p{L})/giu,
 tr:/(?:kimlik kartı|pasaport|soyadı|doğum tarihi|doğum yeri|uyruğu|geçerlilik tarihi)/giu,
 bg:/(?:лична карта|паспорт|република българия|месторождение|фамилия|дата на раждане|гражданство|презиме|личен номер|издаден на)/giu
};
function identityLanguage(s:string){
 const count=(l:string)=>new Set(s.toLowerCase().match(identityHints[l])||[]).size;
 const scores=Object.keys(identityHints).map(lang=>({lang,n:count(lang)})).sort((a,b)=>b.n-a.n);
 const foreign=scores.find(k=>k.lang!=='bg'&&k.n>=2);
 return foreign?.lang||(scores[0].n>=2?scores[0].lang:'');
}
function cardKind(s:string){
 if(/(?:\b(?:passport|paspoort|reisepass|passeport|pasaport)\b|паспорт)/iu.test(s))return 'Паспорт';
 if(/(?:\b(?:identity card|id card|identiteitskaart|personalausweis)\b|carte (?:nationale )?d['’]identité|kimlik kartı|лична карта)/iu.test(s)||identityLanguage(s))return 'Лична карта';
 return '';
}
const captions:Record<string,string>={
 'republic of bulgaria':'Република България','identity card':'Лична карта','national identity card':'Национална лична карта','id card':'Лична карта','passport':'Паспорт','european union':'Европейски съюз',
 'surname':'Фамилия','last name':'Фамилия','family name':'Фамилия','name':'Име','first name':'Собствено име','given name':'Собствено име','given names':'Собствени имена',
 "father's name":'Бащино име','fathers name':'Бащино име','middle name':'Бащино име','patronymic':'Бащино име','full name':'Пълно име',
 'nationality':'Гражданство','citizenship':'Гражданство','date of birth':'Дата на раждане','birth date':'Дата на раждане','place of birth':'Място на раждане',
 'sex':'Пол','gender':'Пол','egn/personal no':'ЕГН / Личен номер','personal no':'Личен номер','personal number':'Личен номер','personal identification number':'Личен идентификационен номер',
 'document no':'Номер на документа','document number':'Номер на документа','identity card no':'Номер на личната карта','card no':'Номер на картата','passport no':'Номер на паспорта','id no':'Идентификационен номер',
 'date of issue':'Дата на издаване','issued on':'Издаден на','issued by':'Издаден от','valid from':'Валиден от','valid until':'Валиден до','date of expiry':'Дата на изтичане','valid through':'Валиден до','expiry date':'Дата на изтичане','expiration date':'Дата на изтичане',
 'authority':'Орган','issuing authority':'Издаващ орган','place of issue':'Място на издаване','address':'Адрес','permanent address':'Постоянен адрес','residence':'Местоживеене',
 'height':'Ръст','eyes':'Очи','colour of eyes':'Цвят на очите','eye color':'Цвят на очите','eye colour':'Цвят на очите','holder':'Притежател','signature':'Подпис','signature of holder':'Подпис на притежателя',"holder's signature":'Подпис на притежателя',
 'identity card number':'Номер на личната карта','validity':'Валидност','personal id number':'Личен идентификационен номер','permanent residence':'Постоянен адрес','id card no':'Номер на личната карта','personal identification no':'Личен идентификационен номер',
 'machine readable zone':'Зона за машинно четене','front side':'Лице','back side':'Гръб','front':'Лице','back':'Гръб','notes':'Бележки','note':'Бележка','remarks':'Забележки','page':'Страница','date':'Дата','country':'Държава','type':'Вид','code':'Код',
 'identiteitskaart':'Лична карта','paspoort':'Паспорт','achternaam':'Фамилия','naam':'Име','voornamen':'Собствени имена','geboortedatum':'Дата на раждане','nationaliteit':'Гражданство','geboorteplaats':'Място на раждане','geslacht':'Пол','geldig tot':'Валиден до','documentnummer':'Номер на документа','adres':'Адрес',
 'personalausweis':'Лична карта','reisepass':'Паспорт','familienname':'Фамилия','vorname':'Собствено име','geburtsdatum':'Дата на раждане','geburtsort':'Място на раждане','staatsangehörigkeit':'Гражданство','geschlecht':'Пол','gültig bis':'Валиден до','anschrift':'Адрес',
 "carte nationale d'identité":'Национална лична карта',"carte d'identité":'Лична карта','passeport':'Паспорт','nom':'Фамилия','prénom':'Собствено име','prénoms':'Собствени имена','date de naissance':'Дата на раждане','lieu de naissance':'Място на раждане','nationalité':'Гражданство','sexe':'Пол','adresse':'Адрес','date de délivrance':'Дата на издаване',
 'kimlik kartı':'Лична карта','soyadı':'Фамилия','adı':'Собствено име','doğum tarihi':'Дата на раждане','doğum yeri':'Място на раждане','uyruğu':'Гражданство','cinsiyeti':'Пол',
 'the holder must sign below':'Притежателят трябва да се подпише по-долу','please sign here':'Моля, подпишете се тук','please read all conditions':'Моля, прочетете всички условия','terms':'Условия','conditions':'Условия','additional information':'Допълнителна информация','final note':'Заключителна бележка','contact details':'Данни за контакт','place and date':'Място и дата','confidential information':'Поверителна информация',
 'tax invoice':'Данъчна фактура','invoice no':'Номер на фактура','invoice date':'Дата на фактурата','due date':'Падеж','invoice total':'Обща сума по фактурата',
 'vat number':'Идентификационен номер по ДДС','vat identification number':'Идентификационен номер по ДДС','vat no':'Идентификационен номер по ДДС','tax identification number':'Данъчен номер','tax id':'Данъчен номер',
 'item':'Позиция','item description':'Описание на позицията','quantity':'Количество','qty':'Количество','unit':'Мярка','unit price':'Единична цена','price':'Цена','total due':'Общо за плащане','amount due':'Дължима сума','balance due':'Остатък за плащане','discount':'Отстъпка','currency':'Валута',
 'account number':'Номер на сметка','account holder':'Титуляр на сметката','bank':'Банка','bank name':'Банка','bank address':'Адрес на банката','bank details':'Банкови данни',
 'customer':'Клиент','client':'Клиент','customer number':'Клиентски номер','supplier':'Доставчик','bill to':'Получател','billing address':'Адрес за фактуриране','delivery address':'Адрес за доставка','ship to':'Адрес за доставка','company name':'Наименование на дружеството',
 'beneficiary':'Бенефициер','contact person':'Лице за контакт','employer':'Работодател','employee':'Служител','full address':'Адрес','registered address':'Адрес на регистрация',
 'rental agreement':'Договор за наем','lease agreement':'Договор за наем','landlord':'Наемодател','lessor':'Наемодател','tenant':'Наемател','lessee':'Наемател','buyer':'Купувач','seller':'Продавач','property address':'Адрес на имота','owner':'Собственик','rent':'Наем','deposit':'Депозит',
 'verhuurder':'Наемодател','huurder':'Наемател','koper':'Купувач','verkoper':'Продавач','huurovereenkomst':'Договор за наем',
 'vermieter':'Наемодател','mieter':'Наемател','verkäufer':'Продавач','käufer':'Купувач','kunde':'Клиент','kontoinhaber':'Титуляр на сметката','mietvertrag':'Договор за наем',
 'locataire':'Наемател','bailleur':'Наемодател','acheteur':'Купувач','vendeur':'Продавач','titulaire du compte':'Титуляр на сметката',
 'all rights reserved':'Всички права запазени','kind regards':'С уважение','yours sincerely':'С уважение',
 'invoice':'Фактура','invoice number':'Номер на фактура','payment terms':'Условия за плащане','terms and conditions':'Общи условия','description':'Описание','amount':'Сума','total':'Общо','subtotal':'Междинна сума','vat':'ДДС','tax':'Данък','footer':'Долен колонтитул','header':'Горен колонтитул','confidential':'Поверително','important':'Важно','continued':'Продължение'
};
const valueWords:Record<string,string>={
 'republic of bulgaria':'Република България','bulgaria':'България','bulgarian':'българско','bulgarije':'България','bulgarien':'България','bulgarie':'България',
 'belgium':'Белгия','netherlands':'Нидерландия','belgian':'белгийско','dutch':'нидерландско','nederland':'Нидерландия','belgië':'Белгия',
 'male':'мъж','female':'жена','man':'мъж','vrouw':'жена','brown':'кафяви','blue':'сини','green':'зелени','hazel':'пъстри','grey':'сиви','gray':'сиви','black':'черни',
 'ministry of interior':'Министерство на вътрешните работи','ministry of the interior':'Министерство на вътрешните работи','ministry of internal affairs':'Министерство на вътрешните работи','police':'Полиция','cm':'см'
};
const keyOf=(s:string)=>clean(s).replace(/[’‘ʼ]/g,"'").replace(/\s*\/\s*/g,'/').replace(/\s+/g,' ').replace(/[.:]+$/,'').trim();
const literalField=/^(?:Фамилия|Име|Собствено име|Собствени имена|Бащино име|Пълно име|Притежател|Лице за контакт|Адрес|Постоянен адрес|Местоживеене|Място на раждане|Място на издаване|Банка|Адрес на банката|Подпис на притежателя|Титуляр на сметката|Клиент|Доставчик|Получател|Адрес за фактуриране|Адрес за доставка|Наименование на дружеството|Бенефициер|Работодател|Служител|Адрес на регистрация|Наемодател|Наемател|Купувач|Продавач|Адрес на имота|Собственик|Възложител|Изпълнител)$/iu;
// Foreign alphabets, plus Cyrillic letters absent from Bulgarian.
const foreignLetter=/[^\P{L}\p{Script=Cyrillic}]|[ыэёієїґ]/iu;
// Prefer distinctive vocabulary over a shared word such as „документ“.
// Keep these clues in the output check as well as in source detection.
const ukWords=/(?:^|[^\p{L}])(?:заяву|заявника|прийнято|розгляд|зазначених|протягом|витяг|послуги|вимогу|прохання|україна|рахунок|платежу|умови|підпис|сторінка)(?!\p{L})/iu;
const ruWords=/(?:^|[^\p{L}])(?:российская|россия|платежа|оплатить|оплаты|подпись|стоимость|клиентах|примечание|условиям|сроки|должен|должна|пожалуйста|страница\s+\d+\s+из|пожаловать|здравствуйте|уважением|настоящий|действителен|только|принято|соответствии|предоставить|просим\s+вас|справки|настоящим|заявитель|заявления|получатель|следует|необходимо\s+представить)(?!\p{L})/iu;
const foreignCyrillic=new RegExp(ukWords.source+'|'+ruWords.source,'iu');
// A signature/name caption on its own must not consume the next instruction.
// Leave ambiguous values for review instead of changing a real name.
const fieldProse=/(?:^|\s)(?:please|signature|footer|header|important|confidential|continued|terms and conditions|note|notice|signed by|must be|do not|volgende pagina|handtekening|ondertekenen|bitte|unterschrift|veuillez|remarque|lütfen|imza)(?!\p{L})/iu;
const codeField=/^(?:Номер на (?:фактура|документа|сметка|банкова сметка|поръчката|паспорта)|Клиентски номер|Идентификационен номер по ДДС|Данъчен номер|Артикулен номер|Код)$/iu;
const codeText=(label:string,s:string)=>codeField.test(label)&&s.length<72&&/[\d]/.test(s)&&/^[A-Z\d][A-Z\d./_-]*(?: [A-Z\d./_-]{1,6})*$/u.test(s);
function literalValue(label:string,raw:string,explicit:boolean){
 if(!literalField.test(label)||fieldProse.test(raw)||/[:：]/.test(raw)||
    /\b(?:this (?:card|document)|is (?:the|valid)|are (?:the|valid)|shall|should|must|has been|will be|may be|rights reserved)\b/i.test(raw))return false;
 // A caption on a line of its own only protects a name-like next line.
 // A following sentence must go through the translator and residual check.
 if(explicit&&label!=='Подпис на притежателя')return true;
 const words=raw.match(/\p{L}+/gu)||[];
 if(words.length>7||/[!?]|[\p{Ll}]{3,}\.$/u.test(raw))return false;
 return words.every(w=>/^\p{Lu}/u.test(w)||/^(?:de|den|der|van|von|du|la|le|del|al|da|di|d|ten|ter)$/i.test(w));
}
// OCR and text PDF readers sometimes collapse a table header into a single
// line. Only use this path when *every* column is recognised.
const columns=/\b(?:item description|unit price|description|qty|quantity|unit|price|amount|tax|vat|total|discount|currency|omschrijving|aantal|eenheid|prijs per stuk|prijs|bedrag|btw|totaal)\b/gi;
const captionKeys=Object.keys(captions).sort((a,b)=>b.length-a.length);
const flexible=(word:string)=>word.replace(/'/g,"['’]").replace(/\//g,'\\s*/\\s*').replace(/ /g,'\\s+');
const labelBoundary=new RegExp('(?:^|[ \\t]+)(?:'+captionKeys.map(flexible).join('|')+')\\.?\\s*[:：]','giu');
const cardLabels=new RegExp('^('+captionKeys.filter(k=>/^(?:Фамилия|Име|Собствен|Бащино|Пълно|Гражданство|Пол$|Ръст$|Цвят|Очи$|Място|Валид|Изда|Дата|Личен|Номер|Идентификационен|ЕГН|Адрес|Постоянен|Местоживеене|Притежател|Орган$|Държава|Код$)/u.test(captions[k])).map(flexible).join('|')+')\\.?[ \\t]+(?:[-–—=][ \\t]+)?(.+)$','iu');
const codedValue=(label:string,v:string)=>/^[A-Z]{3}$/.test(v)&&/^(?:Гражданство|Държава|Код|Вид)$/iu.test(label)||
 /^[MF]$/.test(v)&&label==='Пол'||/^(?:[A-Z]{1,4}[-0-9][A-Z0-9-]+)$/.test(v);

const protectedLine=(s:string)=>/^(?:(?=[A-Z0-9<]*[<\d])[A-Z0-9<]{12,}|[A-Z0-9._%+-]+@[^ ]+|https?:\/\/\S+|\S+\.(?:pdf|docx|png|jpe?g|txt)|(?:IBAN|BIC|SWIFT)\s*[:#]\s*[A-Z\d ]{8,42})$/i.test(s.trim());
function caption(s:string,from=''){
 const key=keyOf(s);
 if(Object.hasOwn(captions,key))return captions[key];
 if(from==='nl'&&dictionary.has(key))return dictionary.get(key)!;
 const parts=key.split('/');
 if(parts.length===2&&/[\u0400-\u04ff]/.test(parts[0])&&Object.hasOwn(captions,parts[1])){
  const bg=captions[parts[1]];
  if(parts[0]==='егн'&&bg==='Личен номер')return 'ЕГН / Личен номер';
  // A bilingual caption can have isolated OCR lookalikes on its Bulgarian
  // side. Fold only known equivalent headings. Keep other text for review.
  const left=parts[0].replace(/(?<!\p{L})ha(?!\p{L})/gu,'на').replace(/(?<!\p{L})nme(?!\p{L})/gu,'име');
  if(left===clean(bg)||left.replace(/^издадена /,'издаден ').replace(/^валидна /,'валиден ')===clean(bg))return bg;
  if(!foreignLetter.test(parts[0]))return s.split('/')[0].trim()+' / '+bg;
 }
 return '';
}
function fieldLine(line:string,card:boolean,following='',from=''){
 const text=line.trim();
 if(!text||protectedLine(text))return {text:line,field:''};
 const full=caption(text,from);
 if(full)return {text:full+(/[.!?]$/.test(text)?text.slice(-1):''),field:full};
 // Translate recognised table cells independently. Never drop short
 // columns to make an entire line read like a sentence.
 const labels=text.match(columns);
 if(labels&&labels.length>1&&!text.replace(columns,'').replace(/[\s|•.,:;/%-]/g,'')){
  const translated=labels.map(v=>caption(v,from));
  if(translated.every(Boolean))return {text:text.replace(columns,m=>caption(m,from)),field:''};
 }
 const cells=text.split(/([ \t]*\|[ \t]*|\t+| {2,})/);
 if(cells.length>1){
  const values=cells.map((c,i)=>{
   if(i%2||!foreignLetter.test(c.replace(/\b(?:EUR|USD|GBP|BGN|CHF|RON|TRY|RUB|PLN)\b/g,'')))return c;
   const key=keyOf(c);
   return caption(c,from)||(from==='nl'&&Object.hasOwn(tradeTerms,key)?tradeTerms[key]:'');
  });
  if(values.every((v,i)=>v||!cells[i]))return {text:values.join(''),field:''};
 }
 const page=text.match(/^(?:page|pagina|seite)\s+(\d+)\s+(?:of|van|von|sur|\/)\s*(\d+)$/i);
 if(page)return {text:'Страница '+page[1]+' от '+page[2],field:''};
 const pair=text.match(/^(.{1,80}?)\s*[:：]\s*(.*)$/u)||(card?text.match(cardLabels):null);
 const field=pair&&(caption(pair[1],from)||(!foreignLetter.test(pair[1])?pair[1]:''));
 const label=field||following,raw=pair&&field?pair[2]:text;
 const prefix=field?field+': ':'';
 if(label&&(codeText(label,raw)||literalField.test(label)&&(field&&label!=='Подпис на притежателя'||literalValue(label,raw,!!field))))return {text:prefix+raw,field:raw?'':label};
 if(from==='nl'&&!field){
  const translated=glossary(text);
  if(translated.hits&&!foreignLetter.test(translated.text))return {text:translated.text,field:''};
 }
 if(!foreignLetter.test(raw)&&!foreignCyrillic.test(raw)||protectedLine(raw))return {text:prefix+raw,field:raw?'':label};
 if(label&&caption(raw))return {text:prefix+caption(raw)+(/[.!?]$/.test(raw)?raw.slice(-1):''),field:''};
 if(card||label){
  const values=raw.split(/(\s*\/\s*|\s*[,;]\s*)/);
  const known=values.map(v=>Object.hasOwn(valueWords,keyOf(v))?valueWords[keyOf(v)]:v);
  if(values.every((v,i)=>!foreignLetter.test(v)||v!==known[i]||codedValue(label,v)))
   return {text:prefix+known.join(''),field:''};
  if(label==='Ръст'&&/^\d+\s*cm$/i.test(raw))return {text:prefix+raw.replace(/cm/i,'см'),field:''};
 }
 return null;
}
function fieldPlan(source:string,from:string){
 const card=!!cardKind(source);
 const archive=/^Превод от [^\n]+\n+Автоматичен превод с (?:AI|ИИ)/iu.test(source.trim());
 let following='';
 // A single text row in the PDF may contain several separate columns.
 const unpacked=source.split('\n').flatMap(line=>line.includes(':')||line.includes('：')?line.replace(labelBoundary,(m,i)=>i&&/[:：]/.test(line.slice(0,i))&&!/\/\s*$/.test(line.slice(0,i))?'\n'+m.trimStart():m).split('\n'):[line]);
 return unpacked.map((raw,i)=>{
  if(archive&&i===0)return {i,raw,text:'Заглавие на предходния файл — „'+raw.trim()+'“',lang:''};
  if(archive&&/^Автоматичен превод с (?:AI|ИИ)/iu.test(raw))return {i,raw,text:raw.replace('с AI','с ИИ'),lang:''};
  if(/^Превод от .+·.+·\s*стр\.\s*\d+\s*$/iu.test(raw))return {i,raw,text:'Колонтитул — '+raw,lang:''};
  const cyrillic=from==='ru'||from==='uk'||foreignCyrillic.test(raw)||/[ыэёієїґ]/iu.test(raw);
  const keep=cyrillic&&/[\u0400-\u04ff]/.test(raw)?null:fieldLine(raw,card,following,from);
  if(raw.trim())following=keep?.field||'';
  if(keep)return {i,raw,text:keep.text,lang:''};
  const pair=raw.trim().match(/^(.{1,56}?)\s*[:：]\s*(.+)$/u);
  const title=pair&&(caption(pair[1],from)||(!cyrillic&&!foreignLetter.test(pair[1])?pair[1]:''));
  const part=pair&&title?pair[2]:raw;
  // Single labels and names do not give enough context for switching
  // models. For sentences on a mixed page, inspect the row separately.
  const detected=language(clean(part),/\p{L}+[\s,]+\p{L}+[\s,]+\p{L}+/u.test(part));
  const lang=detected&&detected!=='bg'?detected:from;
  return {i,raw:part,prefix:title?title+': ':'',text:'',lang};
 });
}
function remaining(source:string,output:string,to:string){
 if(to!=='bg')return [];
 const card=!!cardKind(source);
 const invoice=kind(source)==='Фактура';
 const lines=output.split('\n'),issues:number[]=[];
 let captionBefore='';
 lines.forEach((value,i)=>{
  if(!value.trim())return;
  const previous=captionBefore;
  const pair=value.trim().match(/^([^:]{1,60}):\s*(.+)$/u);
  captionBefore=value.trim().replace(/:$/,'');
  if(!foreignLetter.test(value)&&!foreignCyrillic.test(value))return;
  if(protectedLine(value)&&source.includes(value.trim()))return;
  if(/^Автоматичен превод с ИИ .+Оригинал:/iu.test(value)||/^Колонтитул — Превод от .+·.+·/iu.test(value))return;
  // Retain a name/address only when it is also present in the input.
  if(pair&&source.includes(pair[2].trim())&&(literalValue(pair[1],pair[2],true)||codeText(pair[1],pair[2])))return;
  if(literalValue(previous,value.trim(),false)&&source.includes(value.trim()))return;
  let line=value.replace(/\S+@\S+|https?:\/\/\S+|\b(?:IBAN|SWIFT|BIC|KvK|EUR|USD|GBP|BGN|CHF|RON|TRY|RUB|PLN)\b|[\p{L}\d._-]+\.(?:pdf|docx|png|jpe?g|txt)\b/gu,'')
   .replace(/\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]){6,30}\b|\b[A-Z]{1,4}[\d.]+[A-Z]\d+\b|\bNL[\d.]+(?:\.?[A-Z]\d+)?\b/g,'');
  if(invoice){
   if(/^.+ \((?:дружество с ограничена отговорност|Поддръжка на недвижими имоти|Фирма за ремонтни услуги)\)$/i.test(line)&&source.includes(line.slice(0,line.lastIndexOf(' (')).trim()))return;
   if(/^\s*\d{4}\s+[A-Z]{2}\s+[\p{L} -]+$/u.test(line)||/\b\d{4}\s+[A-Z]{2}\b/.test(line))return;
   if(/^\s*[\p{Lu}][\p{L}' \-]+\s+\d+[-A-Za-z]*\s*$/u.test(line)&&source.includes(line.trim()))return;
   if(i===0&&/^\s*\p{Lu}[\p{L}'-]{1,32}\s*$/u.test(line)&&source.trimStart().startsWith(line.trim()+'\n')&&!caption(line)&&!fieldProse.test(line)&&/(?:klussenbedrijf|B\.V\.)/i.test(source))return;
   // The location column may contain a project, customer or street name.
   if(/ — (?:Договорена сума|Префактурирани|Извършени дейности|Разходи за материали)| Аванс,| — Аванс за материали/.test(line)){
    if(/^\p{Lu}[\p{L}'-]+ \d+(?: +[A-Z]{1,3},?)+ — /u.test(line)&&source.includes(line.split(' — ')[0]))line=line.split(' — ')[1];
    line=line.replace(/^(?:Обект )?(?:[A-Z][\p{L}'&-]*|van|der|den)(?:\s+(?:[A-Z][\p{L}'&-]*|van|der|den))*/u,'')
     .replace(/\((?:[A-Z][\p{L}'-]*|van|der|den)(?:\s+(?:[A-Z][\p{L}'-]*|van|der|den))*/gu,'(').replace(/\bXTR\b/g,'').replace(/^\s*\d+[A-Z]\s+(?=—)/,'');
   }
  }
  if(card)line=line.replace(/\b(?:[MF]|[A-Z]{3}|[A-Z]{1,4}\d+[A-Z0-9-]*)\b/g,v=>source.includes(v)&&codedValue(pair?.[1]||previous,v)?'':v);
  if(foreignLetter.test(line)||foreignCyrillic.test(line))issues.push(i+1);
 });
 return issues;
}

// The detector and its n-grams are one same-origin static module. The
// vocabulary above handles common forms without loading the extra asset.
type Detector={detect:(s:string)=>{language:string,isReliable:()=>boolean},enableTextCleanup:(on:boolean)=>void};
let detector:Detector|undefined;
let detectorLoad:Promise<{eld:Detector}>|undefined;
async function prepareLanguage(pages:string[],status?:(s:string)=>void){
 if(detector||pages.length&&!pages.some(s=>/\p{L}{2}/u.test(s)&&!language(clean(s),false)))return;
 status?.('Разпознавам езика на устройството…');
 try{
  const path='./vendor/eld-2.1.1-xs.js';
  detectorLoad ||= import(path);
  const local=(await detectorLoad).eld;
  local.enableTextCleanup(true);
  detector=local;
 }catch{
  // Offline without a cached detector, keep the manual language selector.
  detectorLoad=undefined;
 }
}
function language(s:string,extra=true):string {
 // Cover text and footers in Bulgarian must not hide a foreign section.
 if(/\p{Script=Cyrillic}/u.test(s)&&/[\p{Script=Latin}\p{Script=Greek}]/u.test(s)){
  const other=language((s.match(/[\p{Script=Latin}\p{Script=Greek}]+/gu)||[]).join(' '),extra&&!identityLanguage(s));
  if(other)return other;
 }
 const card=identityLanguage(s);
 if(card)return card;
 const heading=clean(s).trim();
 if(/^\p{Script=Greek}/u.test(heading)&&/\p{Script=Greek}{2}/u.test(heading))return 'el';
 if(/^(?:merhaba|günaydın|iyi günler|sayın)(?!\p{L})/u.test(heading))return 'tr';
 if(/^(?:bonjour|bonsoir|madame, monsieur)(?!\p{L})/u.test(heading))return 'fr';
 if(/^(?:hello|good morning|dear sir|dear madam)(?!\p{L})/u.test(heading))return 'en';
 if(/^(?:здравствуйте|с уважением|добрый день|пожалуйста)(?!\p{L})/u.test(heading))return 'ru';
 if(/^(?:доброго дня|будь ласка|добрий день)(?!\p{L})/u.test(heading))return 'uk';
 if(/^(?:здравейте|добър ден|уважаеми господине|уважаема госпожо)(?!\p{L})/u.test(heading))return 'bg';
 if(/^(?:header|footer|important|signature|confidential|continued|terms and conditions|payment terms|terms|invoice|note|notes|page|passport|name|valid until|conditions|please sign here)[.!:]?$/iu.test(heading))return 'en';
 if(/^(?:factuur|facturen|identiteitskaart|paspoort|geldig tot|betaling|geboortedatum|nationaliteit|achternaam|voornamen|totaal)[.!:]?$/iu.test(heading))return 'nl';
 if(/^(?:rechnung|personalausweis|reisepass|geburtsdatum|geburtsort)[.!:]?$/iu.test(heading))return 'de';
 if(/^(?:facture|passeport|nationalité|prénom|date de naissance)[.!:]?$/iu.test(heading))return 'fr';
 if(/^(?:kimlik kartı|pasaport|soyadı|doğum tarihi)[.!:]?$/iu.test(heading))return 'tr';
 if(/[ієїґ]/u.test(heading)||ukWords.test(heading))return 'uk';
 if(/[ыэё]/u.test(heading)||ruWords.test(heading))return 'ru';
 if(/^[а-яё ,.:;!?()-]+$/iu.test(heading)&&!/[ёыэієї]/u.test(heading)&&/(?:българ|лична карта|фамилия|изда[дв]|собствено име|документът|документите|гражданство|този|беше|заявлението|молбата|с уважение|настоящият|настоящото|съгласно|необходимо да)/u.test(heading))return 'bg';
 if(/^(?:republic of bulgaria|identity card|personal number|date of expiry|date of birth|issued by|signature of holder|nationality|surname)$/u.test(heading))return 'en';
 if(/^(?:лична карта|република българия|месторождение|фамилия)$/u.test(heading))return 'bg';
 const fr=/\b(?:ing\s+belgique|extrait\s+de\s+compte|op[ée]ration\s+(?:n[°o]\s*)?\d+\s+du|date\s+de\s+valeur|solde\s+(?:au|pr[ée]c[ée]dent))\b/u.test(s);
 const nl=/\b(?:ing\s+belgi[eë](?!\p{L})|rekeninguittreksel|verrichting\s+(?:nr\.?\s*)?\d+\s+van|vorig\s+saldo|nieuw\s+saldo)/u.test(s);
 if(fr!==nl)return fr?'fr':'nl';
 const points:Record<string,number>={};
 for (const word of new Set(s.match(/\p{L}+/gu)||[])) {
  const langs=vocabulary.get(word);
  if(langs) for (const lang of langs) points[lang]=(points[lang]||0)+(word.length>3?2:1)/langs.length;
 }
 const [a,b]=Object.entries(points).sort((a,b)=>b[1]-a[1]);
 if(a&&a[1]>=3&&(!b||a[1]-b[1]>=1.5))return a[0];
 if(extra&&detector&&/\p{L}{2}/u.test(s)){
  const result=detector.detect(s.slice(0,2000));
  if(Object.hasOwn(languages,result.language)&&result.isReliable())return result.language;
 }
 return '';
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
const month=new Map<string,number>();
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
const monthNumber=(v:string)=>month.get(v.replace(/\.$/,''))||0;
const pad=(n:number)=>String(n).padStart(2,'0');
function inferPeriod(s:string,file=false) {
 let min=Infinity, max=-1, rank=0, carryEnd=-1;
 function keep(y:number,m:number,r:number) {
  if (r<rank || m<0 || m>12) return;
  const t=y*13+m;
  if (r>rank) {rank=r; min=max=t}
  else {min=Math.min(min,t);max=Math.max(max,t)}
 }
 for(const a of s.matchAll(dates)) {
  const p=a.index!, raw=s.slice(Math.max(0,p-60),p), after=s.slice(p+a[0].length,p+a[0].length+20);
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
 const format=(n:number)=>(n%13?pad(n%13)+'.':'')+Math.floor(n/13);
 return rank?format(min)+(min===max?'':' – '+format(max)):'';
}
function analyze(text:string,filename='') {
 const s=clean(text), names=countryRx.filter(c=>c.re.test(s));
 return {country:belgianING(s)?'Белгия':names.length===1?names[0].name:/\bnl\d{2}\s?[a-z]{4}\s?\d{6}/i.test(s)&&/\bkvk\b/i.test(s)?'Нидерландия':'',lang:language(s),period:inferPeriod(s)||inferPeriod(clean(filename).replace(/\.[a-z]{2,5}$/,'').replace(/_/g,' '),true)};
}
// In one PDF a repeated bank line can exist as both selectable text and
// outlines. Resolve a vertical bar read in place of a letter only when
// the entire line (including the account) matches repeated direct evidence.
// Never borrow numbers or names from another file or a different account.
function reconcile(pages:{id:string,source:string,info:any}[]){
 // An extra OCR 'O' is not a digit. Use the complete VAT + registry
 // line as a key and require two separate text pages from this same PDF.
 const vatArtifact=/(\bBTW[- ]?nummer\s*:?\s*NL)O(?=\d{4}\.\d{2}\.\d{3}\.B\d{2}\b)/i;
 const registry=/\bKvK\s*:?\s*\d{8}\b/i;
 if(!pages.some(p=>p.info?.ocr&&(p.source.includes('|')||vatArtifact.test(p.source))))return pages;
 const compact=(s:string)=>s.replace(/[ \t]+/g,' ').trim();
 const account=(s:string)=>/\b[A-Z]{2}\d{2} *[A-Z]{4}(?: *\d){10,24}\b/.test(s);
 const sources=new Map<string,Set<number>>();
 pages.forEach(({id,source,info},i)=>{
  if(info?.ocr||info?.error)return;
  for(const row of source.split('\n')){
   if(row.includes('|')||(!account(row)&&!registry.test(row)))continue;
   const key=id+'\n'+compact(row);
   const seen=sources.get(key)||new Set<number>();seen.add(i);sources.set(key,seen);
  }
 });
 return pages.map(p=>{
  if(!p.info?.ocr||p.info.error)return p;
  let vatMatched=false,initialMatched=false;
  const source=p.source.split('\n').map(line=>{
   if(p.id && registry.test(line) && vatArtifact.test(line)){
    const candidate=line.replace(vatArtifact,'$1');
    const repeats=sources.get(p.id+'\n'+compact(candidate));
    if(repeats&&repeats.size>=2){vatMatched=true;return candidate}
   }
   if(!account(line)||!/\|(?=\.\p{Lu}\.)/u.test(line))return line;
   const other=line.replace(/\|(?=\.\p{Lu}\.)/gu,'I');
   const evidence=sources.get(p.id+'\n'+compact(other));
   if(evidence&&evidence.size>=2){initialMatched=true;return other}
   return line;
  }).join('\n');
  return source===p.source?p:{...p,source,info:{...p.info,repeated:initialMatched||p.info.repeated,vatMatched:vatMatched||p.info.vatMatched}};
 });
}
// Compare the numeric multiset, retaining repeated values and minus signs.
function values(text:string) {
 const s=clean(text)
 .replace(/\b(\d{1,2})[./-](\d{1,2})[./-]((?:19|20)\d\d)\b/g,(_,d,m,y)=>' '+y+pad(+m)+pad(+d)+' ')
 .replace(/\b((?:19|20)\d\d)[./-](\d{1,2})[./-](\d{1,2})\b/g,(_,y,m,d)=>' '+y+pad(+m)+pad(+d)+' ');
 const numbers=s.match(/-?(?:\d{1,3}(?:[., '’]\d{3}(?!\d))+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)/g)||[];
 return numbers.map(v=>v.replace(/[., '’](?=\d{3}(?!\d))/g,'').replace(',','.').replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'')).sort().join('|');
}
function check(source:string,output:string) {
 const issues:string[]=[];
 if(/\|(?=\.\p{Lu}\.)/u.test(output))issues.push('Неразпознат инициал. Провери оригинала.');
 if(values(source)!==values(output))issues.push('Има разлика в числата. Свери сумите, датите и номерата с оригинала.');
 const money=(s:string)=>(s.match(/[€$£¥₽₺%]|\b(?:EUR|USD|GBP|BGN|CHF|RON|TRY|RUB|PLN)\b/g)||[]).sort().join('|');
 if(money(source)!==money(output))issues.push('Провери валутите и процентите.');
 const codes=(s:string)=>(s.match(/\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]){6,30}\b|\S+@\S+|https?:\/\/\S+/g)||[]).sort().join('|');
 if(codes(source)!==codes(output))issues.push('Провери идентификаторите, сметките и връзките.');
 // A model or an edit may change a name without changing any digit.
 if(cardKind(source)||/[:：]/.test(source)&&/^(?:[^:：\n]{1,48})[:：]\s*\p{L}/mu.test(source)){
  const fields=fieldPlan(source,language(clean(source),false)||'en');
  for(const f of fields){
   const pair=f.text.match(/^([^:]{1,60}):\s*(.+)$/u);
   if(!pair)continue;
   const name=literalField.test(pair[1]);
   // A separate underline printed after a contact name is not part of it.
   const raw=name?pair[2].replace(/\s+_+$/,'').trim():pair[2];
   if(raw&&(name||codeText(pair[1],raw))&&source.includes(raw)&&!output.includes(raw)){
    issues.push(name?'Име или адрес се различава от оригинала. Свери преди износ.':'Идентификаторът се различава от оригинала. Свери преди износ.');break;
   }
  }
 }
 const lines=(s:string)=>s.split('\n').filter(l=>l.trim());
 const src=lines(source),out=lines(output);
 if(source.trim()&&(!output.trim()||output.length<source.length*.38||out.length<src.length))issues.push('Възможен пропуск в текста. Свери и броя на редовете.');
 else if(src.length===out.length){
  // Page-wide length and line counts can conceal a dropped sentence.
  // Compare only aligned rows, allowing contractions and bilingual labels.
  const short:number[]=[];
  for(let i=0;i<src.length;i++){
   const words=src[i].match(/\p{L}+/gu)||[];
   if(!words.length)continue;
   const result=out[i].match(/\p{L}+/gu)||[];
   if(!result.length||words.length>=6&&result.length*3<words.length&&
      result.join('').length<words.join('').length*.4&&!caption(src[i])&&!src[i].includes('/'))short.push(i+1);
  }
  if(short.length)issues.push('Провери възможен пропуск на редове '+short.slice(0,12).join(', ')+'.');
 }
 return issues.join(' ');
}
function kind(text:string){
 const s=clean(text);
 if(/factuurnummer|factuurdatum|\b(?:factuur|invoice|rechnung|facture|factura)\b|фактура/u.test(s))return 'Фактура';
 const card=cardKind(s);if(card)return card;
 if(/afschrift|uittreksel|relevé de compte|bank statement|банково извлечение|kontoauszug/u.test(s))return 'Банково извлечение';
 if(/overeenkomst|contract|договор|vertrag|contrat/u.test(s))return 'Договор';
 if(/receipt|разписка|quittance|kwitantie/u.test(s))return 'Разписка';
 if(/certificate|certificaat|удостоверение|сертификат|certificat/u.test(s))return 'Удостоверение';
 return 'Неопределен вид';
}
function review(source:string,translated:string,to:string,info:any={}){
 const notes=[check(source,translated)];
 const missing=remaining(source,translated,to);
 if(missing.length)notes.push('Възможен непреведен текст на редове '+missing.slice(0,12).join(', ')+'. Свери и редактирай преди износ.');
 if(info.ocr)notes.push('OCR'+(info.confidence?' · '+info.confidence+'%':'')+'. Свери имената и номерата с изображението.');
 if(info.repeated)notes.push('Разчетеният инициал е сверен с повтарящия се банков ред в същия файл. Провери изписването.');
 if(info.vatMatched)notes.push('Коригирана е излишна буква O в ДДС номера по еднакви редове с регистрационен номер в същия файл. Свери с оригинала.');
 if(/\bNLO\d{4}\.\d{2}\.\d{3}\.B\d{2}\b/i.test(source))notes.push('Съмнителен ДДС номер. Свери буквата O след NL с оригинала.');
 if(info.vat)notes.push('Свери ДДС номера. Разчетени са сходни символи по контурите.');
 if(info.vector)notes.push('Възстановени векторни знаци за евро. Свери сумите.');
 if(info.error)notes.push(info.error);
 if(/\bNL(?!\d{9}B\d{2}\b)[0-9O]{9}[B8]\d{2}\b/.test(source.replace(/_/g,'')))notes.push('Съмнителен нидерландски ДДС номер (O/0 или B/8).');
 if(source.trim()===translated.trim()&&/\p{L}/u.test(source))notes.push('Текстът съвпада с оригинала.');
 else if(to==='bg'&&!missing.length&&/[a-zÀ-ö]{3,}/i.test(translated.replace(/\S+@\S+|https?:\/\/\S+/g,'')))notes.push('Свери имената, адресите и останалия текст на латиница.');
 else if(to!=='bg'&&source.split('\n').some(l=>l.trim().length>16&&translated.includes(l)))notes.push('Провери непреведените редове.');
 return notes.filter(Boolean).join(' ');
}
function gaps(pages:Scan[]){
 const out:string[]=[];
 const groups=new Map<string,number[]>();
 function record(key:string,n:number){const a=groups.get(key)||[];a.push(n);groups.set(key,a)}
 for(const p of pages){
  const {invoice,number}=pageLabels(p);
  const a=invoice.match(/^(.*?)(\d+)$/);
  if(a&&a[2].length<=12)record('Фактури '+a[1],+a[2]);
  if(number)record('Страници '+p.name+' · ',number);
  const marker=p.source.match(/(?:страница|стр\.|page|pagina|seite)\s*(\d+)\s*(?:\/|от|of|van|sur)\s*(\d+)/iu);
  if(marker&&+marker[2]>pages.filter(q=>q.id===p.id).length)out.push(p.name+' · проверете общо '+marker[2]+' стр.');
 }
 for(const [k,nums] of groups){
  nums.sort((a,b)=>a-b);
  for(let i=1;i<nums.length;i++)if(nums[i]!==nums[i-1]+1)out.push(k+nums[i-1]+' → '+nums[i]);
 }
 return [...new Set(out)];
}
// Longest literal match. Preserve unrecognised text for manual review.
const dictionary = new Map<string,string>();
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
function glossary(text:string) {
 let hits=0;
 const result=text.replace(fieldRx,(found)=>{
  const translated=dictionary.get(found.toLowerCase().replace(/[ \t\u00a0]+/g,' '));
  if(!translated)return found;
  hits++;return translated;
 });
 return {text:result,hits};
}
// Read printed labels separately from the immutable, physical page indexes.
type Scan={id:string,name:string,page:number,source:string};
type Stamp={lo:number,hi:number,rank:number};
const emptyStamp=():Stamp=>({lo:0,hi:0,rank:0});
function belgianING(s:string){
 return /\bing\s+(?:belgique|belgi[eë]|belgium|белгия)(?!\p{L})|\bbbrubebb(?:xxx)?\b/u.test(s)||
  (/\bing\b/u.test(s)&&/\bbe\s?\d{2}(?:\s?\d{4}){3}\b/u.test(s));
}
function combineStamps(times:Stamp[]){
 let result=emptyStamp();
 for(const t of times) {
  if(t.rank>result.rank)result={...t};
  else if(t.rank===result.rank&&t.lo) {result.lo=Math.min(result.lo,t.lo);result.hi=Math.max(result.hi,t.hi)}
 }
 return result;
}
const dayRx=new RegExp('(?<![\\p{L}\\d])(?:(\\d{1,2})[./-](\\d{1,2})[./-]('+year+')|('+year+')[./-](\\d{1,2})[./-](\\d{1,2})|(\\d{1,2})(?:er)?\\s+('+named+')\\s+('+year+'))(?![\\p{L}\\d])','gu');
function dated(s:string) {
 const times:Stamp[]=[];
 let last=0,end=-1;
 for(const a of s.matchAll(dayRx)){
  const pos=a.index!,before=s.slice(Math.max(0,pos-80),pos);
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
function when(s:string,name:string):Stamp{
 const t=dated(s);
 if(t.lo)return t;
 const m=inferPeriod(s).match(/^(\d\d)\.(\d{4})(?: – (\d\d)\.(\d{4}))?/);
 if(m)return {lo:+m[2]*10000+ +m[1]*100,hi:+(m[4]||m[2])*10000+ +(m[3]||m[1])*100,rank:2};
 if(name){const f=when(name,'');return f.lo?{...f,rank:1}:f}
 return emptyStamp();
}
const dateLabel=(n:number)=>(n%100?pad(n%100)+'.':'')+pad(Math.floor(n/100)%100)+'.'+Math.floor(n/10000)+' г.';
const describe=(t:Stamp)=>t.lo?dateLabel(t.lo)+(t.hi>t.lo?' – '+dateLabel(t.hi):''):'';
function pageLabels(p:Scan){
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
type Label=ReturnType<typeof pageLabels>;
function metrics(batch:Label[]) {
 const printed=batch.find(a=>a.number)?.number||0;
 return {
  stamp:combineStamps(batch.map(a=>a.stamp)),
  statement:batch.find(a=>a.statement)?.statement||'',op:batch.find(a=>a.op)?.op||'',
  invoice:batch.find(a=>a.invoice)?.invoice||'',number:printed,
  name:batch[0].p.name,first:batch[0].p.page
 };
}
type Key=ReturnType<typeof metrics>;
function compare(a:Key,b:Key){
 const by=(x:string,y:string)=>x&&y?natural.compare(x,y):0;
 const num=(x:number,y:number)=>x&&y?x-y:0;
 const same=a.name===b.name, stem=(s:string)=>clean(s).replace(/\d+/g,'#');
 return num(a.stamp.lo,b.stamp.lo)||by(a.invoice,b.invoice)||by(a.statement,b.statement)||
  num(a.number,b.number)||by(a.op,b.op)||
  (same?a.first-b.first:stem(a.name)===stem(b.name)?by(a.name,b.name):0);
}
function sequence(batch:Label[]) {
 const labels=batch.filter(a=>a.number);
 const groups:Label[][]=[];
 // A page whose header is missing stays with the preceding printed sheet.
 // A complete set of printed labels overrides transaction dates, which can run backwards.
 const unique=labels.length>=2&&new Set(labels.map(a=>a.number)).size===labels.length;
 for(const a of batch) {
  const part=groups.at(-1),first=part?.[0];
  const independent=!labels.length&&!a.continuation&&
   (a.invoice||a.stamp.rank===5||a.statement&&a.op&&a.stamp.rank>=4);
  if(!first||a.number||independent)groups.push([a]);
  else part!.push(a);
 }
 const blocks=groups.map(group=>({group,k:metrics(group)}));
 if(unique)blocks.sort((a,b)=>a.k.number-b.k.number);
 else if(!labels.length||blocks.every(b=>b.k.stamp.rank>=4))blocks.sort((a,b)=>compare(a.k,b.k));
 return blocks.flatMap(b=>b.group);
}
function order<T extends Scan>(pages:T[]) {
 const files=new Map<string,Scan[]>();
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
  return {...a.p as T,period:describe(t),original,title:a.invoice?'Фактура № '+a.invoice.toUpperCase():bank?'Банково извлечение ING Белгия':a.p.name,
   lang:a.lang||lang,orderHint:hint.join(' · ')};
 }));
}
// Translate structured Dutch line items without paraphrasing names or identifiers.
const tradeTerms:Record<string,string>={
 'klussenbedrijf':'Фирма за ремонтни услуги','vastgoed onderhoud':'Поддръжка на недвижими имоти','onderhoud':'Поддръжка','vastgoed':'Недвижими имоти','b.v.':'дружество с ограничена отговорност',
 'aanneemsom schilderwerk':'Договорена сума за бояджийски работи','aanneemsom schilderswerk':'Договорена сума за бояджийски работи',
 'aanneemsom stucwerk':'Договорена сума за мазилки и шпакловки','aanneemsom kluswerk':'Договорена сума за ремонтни дейности',
 'aanneemsom':'Договорена сума','schilderwerk':'Бояджийски работи','schilderswerk':'Бояджийски работи','kluswerk':'Ремонтни дейности','stucwerk':'Мазилки и шпакловки',
 'binnen pasta':'вътрешни работи със шпакловъчна паста','buiten daklijst':'външен покривен корниз','kaal maken':'премахване на старото покритие','meerwerk':'допълнителни работи',
 'extra werk':'допълнителна работа','xtr':'допълнително (XTR)','reparaties':'ремонти','project':'Обект','locatie':'Местоположение','werkzaamheden':'Дейности','verrichte werkzaamheden':'Извършени дейности',
 'voorschot, materialen':'Аванс за материали','kosten materialen':'Разходи за материали','materialen':'Материали','doorbelaste parkeerkosten':'Префактурирани разходи за паркиране','toeslagenaffaire':'случаят с помощите за отглеждане на деца',
 'etage':'етаж','buiten':'отвън','km':'км','bg':'партер','kvk':'Търговска камара (KvK) №','bank':'Банка','silikon':'силикон','factuur nummer':'Номер на фактура',
 'week':'Седмица','nummer':'Номер','datum':'Дата','nederland':'Нидерландия','belgië':'Белгия','prijs per stuk':'Единична цена'
};
const termExp=new RegExp('(?<![\\p{L}@.])(?:'+Object.keys(tradeTerms).sort((a,b)=>b.length-a.length).map(x=>x.replace(/\./g,'\\.')).join('|')+')(?![\\p{L}@])','gui');
function structured(source:string){
 if(!/\b(?:factuurnummer|factuurdatum|factuur|btw)\b/i.test(source))return null;
 const special=/\b(?:aanneemsom|klussenbedrijf|verrichte werkzaamheden|doorbelaste parkeerkosten)\b/i.test(source);
 const protectedTokens:string[]=[];
 // Keep registered names verbatim. Translate descriptive suffixes separately.
 const keep=(s:string)=>{protectedTokens.push(s);return String.fromCharCode(0xe000+protectedTokens.length-1)};
 if(/[\ue000-\uf8ff]/.test(source))return null;
 source=source.replace(/\bTotaal\s*(excl|incl)\.?\s*btw\b/gi,'Totaal $1 btw')
   .replace(/\bWeek(?=\d)/gi,'Week ').replace(/(?:[~_]+\s*)(?=Aanneemsom|NL[A-Z0-9])/gi,'')
   .replace(/[ \t]+_+$/gm,'').replace(/^(.*?\b(?:B\.V\.|vastgoed onderhoud|Klussenbedrijf))(?=\s+Datum\b|\s*$)/gim,
    (_,name)=>keep(name)+' ('+name.match(/(?:B\.V\.|vastgoed onderhoud|Klussenbedrijf)$/i)[0].replace(termExp,(m:string)=>tradeTerms[m.toLowerCase()])+')');
 let text=source.replace(/\S+@\S+|https?:\/\/\S+|\bNL[\dA-Z.]+(?:\s[A-Z]{4}\s\d+)?/g,m=>{protectedTokens.push(m);return String.fromCharCode(0xe000+protectedTokens.length-1)});
 if(special)text=text.replace(/\bbinnen\b(?! pasta|\s+\d+\s+dagen)/gi,'отвътре')
   .replace(/\b(?:Locatie:?\s+Werkzaamheden:?)/gi,'Местоположение    •    Дейности')
   .replace(/\bBeschrijving\s+Totaal\b/gi,'Описание    •    Общо')
   .replace(/\b(BTW[ -]nummer|BTW verlegd|Totaal (?:excl|incl)\.? btw)\b/gi,m=>glossary(m).text)
   .replace(/[ \t]+(?=Aanneemsom|Doorbelaste parkeerkosten|Verrichte werkzaamheden|Kosten materialen|Voorschot, Materialen)/gi,' — ');
 text=glossary(text.replace(termExp,m=>tradeTerms[m.toLowerCase()])).text;
 if(!special&&/\p{Script=Latin}{2}/u.test(text))return null;
 // Only literal invoice fields, names and locations pass the fast path.
 if(special){
  const valid=text.split('\n').every(l=>!/[a-z]{2}/i.test(l)||/Дата|Номер на фактура|номер по ДДС|Лице за контакт|Договорена сума|Търговска камара|Банка|Поддръжка|Префактурирани|Аванс|Извършени дейности|Разходи за материали|Фирма за ремонтни услуги/.test(l)||/^[A-Z][\p{L}'-]{1,28}$/u.test(l.trim()));
  if(!valid&&(!/Договорена сума|Префактурирани|Извършени дейности|Аванс/.test(text)||text.split('\n').some(l=>/\p{Script=Latin}{2}/u.test(l)&&!/[а-яА-Я]/u.test(l)&&!/^\s*[A-Z][\p{L}'-]{1,28}\s*$/u.test(l))))return null;
 }
 return text.replace(/[\ue000-\uf8ff]/g,t=>protectedTokens[t.charCodeAt(0)-0xe000]||t)
  .replace(/(\d,\d\d)€|(-)€/g,'$1$2 €')
  .replace(/[ \t]+(Дата|Номер на фактура|Идентификационен номер по ДДС)(?=[:\s]|$)/gm,'\n$1')
  .replace(/^(Описание |Общо без ДДС|Местоположение|Лице за контакт)/gm,'\n$1')
  .replace(/^(.+)(?= — Договорена сума)/gm,'\n$1')
  .replace(/^(Дата|Общо без ДДС|Общо с ДДС|Обратно начисляване на ДДС) +(?=[\d€-])/gm,'$1: ')
  .replace(/(\d,\d\d)€/g,'$1 €').replace(/\n{3,}/g,'\n\n').trim()
}

// Local, read-only commands. Every selector works on included pages only.
// A file can contain many invoices. Keep numbered continuation sheets together.
function documentSets(pages:Scan[],labels:Map<Scan,Label>){
 const groups=new Map<string,Scan[]>(),last=new Map<string,string>();
 for(const p of pages){
  const l=labels.get(p)!;
  let key=p.id;
  if(l.invoice)key+=':invoice:'+l.invoice;
  else if(l.statement)key+=':statement:'+l.statement;
  else if(l.continuation||l.number>1)key=last.get(p.id)||key;
  else if(l.number===1)key+=':start:'+p.page;
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key)!.push(p);last.set(p.id,key);
 }
 return [...groups.values()];
}
function plan(instruction:string,pages:Scan[],fileIds?:string[]){
 const q=clean(instruction).replace(/\s+/g,' ').trim();
 const pdf=/pdf|пдф/.test(q),word=/word|docx|уърд|ворд/.test(q);
 if(pdf&&word)throw Error('Избери един формат за задачата — Word или PDF.');
 const format=pdf?'pdf':'docx';
 const split=/раздел|отделн|поотделно|split|zip/.test(q);
 const sort=/подред|сорти|sort|по дата|по номер|хронологи/.test(q);
 const catalog=/какви|покажи|кой документ|кои документ|какъв документ|списък|опиши|разпознай|опис на/.test(q);
 const byPage=/по страни|всяка страни|pages? separately/.test(q);
 const byFile=/по файл|всеки файл|всеки входен/.test(q);
 const byKind=/по вид|по тип/.test(q);
 const range=q.match(/(?:страници(?:те)?|страница(?:та)?|стр\.?|pages?)\s*(?:от\s*|no\s*)?(\d+(?:\s*(?:-|до|to|,|и)\s*\d+)*)/);
 const file=q.match(/(?:файл(?:а|ът)?|file)\s*(?:no|номер)?\s*(\d+)/);
 const doc=q.match(/документ(?:а|ът)?\s*(?:no|номер)?\s*(\d+)/);
 const invoice=q.match(/фактура(?:та)?\s*(?:no|номер)?\s*([a-z]*[-/]?\d[\da-z/-]*)/);
 const types:[RegExp,string][]=[[/фактур/,'Фактура'],[/договор/,'Договор'],[/извлечени/,'Банково извлечение'],[/разписк/,'Разписка'],[/удостоверени|сертификат/,'Удостоверение']];
 const filter=/само|избери|отдели |извади|извлечи/.test(q)?types.filter(([re])=>re.test(q)):[];
 const recognized=split||sort||catalog||range||file||doc||invoice||filter.length||pdf||word||/прев[ео]|превърни|обедини|събери|общ файл|един файл|върни|translate|merge/.test(q);
 const unsupported=q.replace(range?.[0]||'','').replace(file?.[0]||'','').replace(doc?.[0]||'','').replace(invoice?.[0]||'','');
 if(q&&(!recognized||/изтри|изпрати|кач[ив]|запиш|без |изключ|премах|не превеж|отзад|обратен|низход|последн|първ|нечетн|четни|[0-9]/.test(unsupported)||
     /само /.test(q)&&!(range||file||doc||invoice||filter.length)||filter.length>1||split&&/един (?:общ |word |pdf )?файл/.test(q)))
  throw Error('Уточни задачата по един от примерите. Не са променени документи.');
 const ids=fileIds||Array.from(new Set(pages.map(p=>p.id)));
 let selected=pages.slice(),description='Всички включени страници';
 // Avoid parsing each page again while the user is editing an ordinary single file.
 if(!split&&!sort&&!catalog&&!range&&!file&&!doc&&!invoice&&!filter.length){
  return {format,split,catalog,description,groups:[selected],selected,entries:[]};
 }
 const labels=new Map(pages.map(p=>[p,pageLabels(p)]));
 if(file){
  const id=ids[+file[1]-1];selected=selected.filter(p=>p.id===id);description='Файл '+file[1];
 }
 if(doc){
  const part=documentSets(pages,labels)[+doc[1]-1];
  selected=selected.filter(p=>part?.includes(p));description='Документ '+doc[1];
 }
 if(invoice||filter.length){
  const parts=documentSets(selected,labels);
  selected=parts.filter(rows=>invoice?labels.get(rows[0])!.invoice===invoice[1]:kind(rows[0].source)===filter[0][1]).flat();
  description=invoice?'Фактура '+invoice[1]:filter[0][1];
 }
 if(range){
  const spans=range[1].split(/\s*(?:,|и)\s*/);
  const items=new Set<Scan>();
  for(const span of spans){
   const [a,b=a]=span.split(/\s*(?:-|до|to)\s*/).map(Number);
   if(a<1||b<a||b>selected.length||span.split(/-|до|to/).length>2)throw Error('Диапазонът е извън включените страници.');
   for(const p of selected.slice(a-1,b))items.add(p);
  }
  selected=[...items];description=(file||doc||invoice||filter.length?description+' · ':'')+'Стр. '+range[1].replace(/-/g,'–');
 }
 if(!selected.length)throw Error('Не намерих търсения документ или номер.');
 let parts=documentSets(selected,labels);
 if(sort){
  const key=(group:Scan[])=>metrics(group.map(p=>labels.get(p)!));
  const keyed=parts.map(group=>({group,k:key(group)}));
  const numbers=/по номер/.test(q);
  keyed.sort((a,b)=>numbers?natural.compare(a.k.invoice||a.k.statement||a.k.name,b.k.invoice||b.k.statement||b.k.name):compare(a.k,b.k));
  parts=keyed.map(({group})=>group.slice().sort((a,b)=>{
   const x=labels.get(a)!.number,y=labels.get(b)!.number;
   return x&&y?x-y:a.page-b.page;
  }));
  selected=parts.flat();
  description+=numbers?' · по номер':' · по дата и номер';
 }
 const entries=catalog?parts.map((group,i)=>{
  const p=group[0],l=labels.get(p)!;
  return {p,label:'Документ '+(i+1)+' · '+kind(p.source)+(l.invoice?' № '+l.invoice:'')+' · Файл '+(ids.indexOf(p.id)+1)+' · '+p.name+' · стр. '+group.map(s=>s.page).join(', ')};
 }):[];
 let groups=[selected];
 if(split){
  if(byPage)groups=selected.map(p=>[p]);
  else if(byKind||byFile){
   const map=new Map<string,Scan[]>();
   for(const part of parts){
    const key=byFile?part[0].id:kind(part[0].source);
    if(!map.has(key))map.set(key,[]);
    map.get(key)!.push(...part)
   }
   groups=[...map.values()];
  }else groups=parts;
  if(groups.length===1&&selected.length>1&&!byFile&&!byKind)throw Error('Не намирам отделни документи. Опитай „Раздели по страници“.');
 }
 return {format,split,catalog,description,groups,selected,entries};
}
w.NDTrStats=Object.freeze({prepareLanguage,reconcile,fieldPlan,remaining,plan,analyze,check,glossary,order,structured,review,kind,gaps});
})(window);
