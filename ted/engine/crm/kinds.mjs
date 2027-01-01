// Какво има в CRM на „Имоти Надежда“: видовете записи, полетата им и кое не се пипа. Същите имена и стойности, с които пишат страниците на CRM.

const TYPES = 'Апартамент|Мезонет|Ателие / Таван|Къща|Етаж от къща|Вила|Парцел|Земеделска земя|Офис|Магазин|Заведение|Склад|Гараж|Паркомясто|Хотел|Промишлен имот';
export const DEAL_STAGES = ['Нова', 'Оглед', 'Оферта', 'Предварителен договор', 'Нотариус', 'Приключена', 'Отказана'];
export const PROPERTY_STATUS = ['Чернова', 'Активен', 'Публикуван', 'Резервиран', 'Продаден', 'Архивиран'];
export const PROPERTY_STAGE = ['Депозиран', 'Капариран', 'Продаден'];
/** Видовете ангажименти в календара: id → име. */
export const EVENT_TYPES = Object.freeze({
  viewing: 'Оглед с купувач', viewing_rent: 'Оглед с наемател', seller_visit: 'Оглед за продавач', meeting: 'Първа среща с клиент', consult_buy: 'Консултация за покупка', consult_sell: 'Консултация за продажба', consult_rent: 'Консултация за наем',
  deal: 'Подписване на договор', prelim: 'Предварителен договор', notary: 'Нотариално изповядване', keys: 'Предаване на ключове', deposit: 'Приемане на капаро', payment: 'Плащане / комисиона', negotiation: 'Преговори по оферта', counter: 'Контраоферта',
  valuation: 'Оценка на имот', photo: 'Заснемане на имот', vtour: 'Видео / виртуален тур', listing_draft: 'Изготвяне на обява', listing_pub: 'Публикуване на обява', listing_upd: 'Обновяване на обява', marketing: 'Маркетингова кампания', social: 'Социални мрежи',
  inquiries: 'Отговор на запитвания', call: 'Телефонен разговор', video: 'Видео разговор', followup: 'Проследяване на клиент', search: 'Търсене на имот', offers: 'Подбор на оферти', documents: 'Събиране на документи', doc_check: 'Проверка на документи',
  registry: 'Имотен регистър', cadastre: 'Кадастър / скица', bank: 'Банка / кредит', credit_consult: 'Кредитен консултант', insurance: 'Застраховка', repair: 'Ремонт / майстор', cleaning: 'Почистване / подготовка', interior: 'Интериорен консултант',
  tech_check: 'Технически оглед', incoming: 'Входящ оглед', investor: 'Оглед с инвеститор', nc_view: 'Оглед на ново строителство', builder: 'Среща със строител', notary_meet: 'Среща с нотариус', lawyer: 'Среща с адвокат', manager: 'Среща с домоуправител',
  open_day: 'Отворен ден', rent_pay: 'Наемно плащане', inventory: 'Инвентарен протокол', complaint: 'Проблем / рекламация', task: 'Административна задача', team: 'Обучение / екипна среща', personal: 'Почивка / лично време', other: 'Друго',
});

/** Първата графа на всеки вид ангажимент: календарът и известията я показват и като extra. */
export const EVENT_FIRST = Object.freeze({ viewing: 'client_phone', viewing_rent: 'client_phone', seller_visit: 'owner_name', meeting: 'client_phone', consult_buy: 'client_phone', consult_sell: 'owner_name', consult_rent: 'client_phone', deal: 'buyer', prelim: 'buyer', notary: 'notary', keys: 'client_phone', deposit: 'buyer', payment: 'amount', negotiation: 'client_phone', counter: 'counter_price', valuation: 'owner_name', photo: 'address', vtour: 'address', listing_draft: 'listing_code', listing_pub: 'listing_code', listing_upd: 'listing_code', marketing: 'channels', social: 'channels', inquiries: 'inquiries_n', call: 'phone', video: 'platform', followup: 'client_phone', search: 'criteria', offers: 'criteria', documents: 'doc_list', doc_check: 'doc_type', registry: 'registry_no', cadastre: 'cad_id', bank: 'bank', credit_consult: 'bank_contact', insurance: 'insurer', repair: 'master', cleaning: 'master', interior: 'designer', tech_check: 'inspector', incoming: 'tenant', investor: 'investor', nc_view: 'builder', builder: 'builder', notary_meet: 'notary', lawyer: 'lawyer', manager: 'manager_name', open_day: 'address', rent_pay: 'tenant', inventory: 'tenant', complaint: 'complaint', task: 'priority', team: 'participants', personal: 'note_place', other: 'note_place' });
/** Полето с името до полето с номера на свързания запис. */
export const nameFieldOf = (kind, key) => ({ client_id: 'client', prop_id: kind === 'deal' ? 'property' : 'prop', broker_id: 'broker', company_id: 'company_name', brokerId: 'brokerName', propertyId: 'propertyCode', owner_id: 'client' }[key] ?? null);

/**
 * Едно поле: ключ:вид:име[=стойност|стойност]. Видове: s текст, t дълъг текст, n число, d дата, h час, b да/не, m момент, e само от изброените, o изброени или друго, l списък от текстове, j структура, r номер на запис от друг вид.
 */
const fieldsOf = (lines) => Object.freeze(Object.fromEntries(lines.trim().split('\n').map((line) => {
  const [head, ...rest] = line.trim().split('=');
  const [key, type, label] = head.split(':');
  const options = rest.join('=');
  return [key, Object.freeze({ key, type, label, ...(options && { options: options.split('|') }) })];
})));

const OWNER = `
ownerPrice:n:Цена за собственика
ownerPaid:n:Платено на собственика
ownerComm:s:Комисионна от собственика
ownerIban:s:IBAN на собственика
ownerShare:s:Дял
ownerAddr:s:Адрес на собственика
ownerNotes:t:Бележки за собственика
contractDate:d:Договор от
contractUntil:d:Договор до
exclusive:b:Ексклузивен`;

/** locked: не се пише изобщо (с причината). asks: смяната им иска одобрение. */
export const KINDS = Object.freeze({
  client: {
    table: 'nd_clients', bg: 'клиент', many: 'клиенти', needs: ['name'], title: 'name', short: ['phone', 'cat', 'type', 'city', 'hood', 'budget', 'status'], text: ['name', 'phone', 'email', 'city', 'hood', 'notes', 'must', 'type', 'source'],
    start: { cat: 'sales', status: 'Активен' },
    fields: fieldsOf(`
name:s:Име
phone:s:Телефон
email:s:Имейл
cat:e:Търси=sales|rent
type:o:Вид имот=${TYPES}
city:s:Град
hood:s:Квартал
budget:n:Бюджет
rooms:n:Стаи
areaMin:n:Площ от
floorPref:o:Етаж=Без значение|Не първи|Не последен|Не първи и не последен|Само първи / партер|Висок етаж
payment:o:Плащане=Кеш|Банков кредит|Кеш + кредит
timeframe:s:Срок за покупка
priority:s:Приоритет
contactPref:s:Как да се свържем
nextContact:d:Следващ контакт
must:t:Задължително да има
status:e:Статус=Активен|Потенциален|В процес|Неактивен
leadType:s:Вид запитване
leadSource:s:Откъде е запитването
leadLink:s:Връзка към запитването
source:s:Източник
notes:t:Бележки
contact_at:m:Последен контакт
prop:s:Имот, който го интересува
interests:j:Интереси
egn:s:ЕГН
idNo:s:Лична карта №
idDate:d:Издадена на
idIssuer:s:Издадена от
address:s:Адрес
isOwner:b:Собственик
ownerProps:l:Негови имоти (кодове)
credit:e:Вид кредит=mortgage|consumer|refi
creditIncome:e:Доходи=bg|abroad|firm_bg|firm_abroad|free|pension
docRows:j:Нужни документи
guarantors:j:Поръчители
offers:j:Банкови оферти${OWNER}`),
    locked: { num: 'Номерът се дава от CRM.' },
  },
  property: {
    table: 'nd_properties', bg: 'имот', many: 'имоти', needs: ['title', 'price', 'city'], title: 'title', short: ['code', 'deal', 'type', 'city', 'hood', 'price', 'area', 'rooms', 'floor', 'status', 'stage', 'archived'], text: ['code', 'title', 'city', 'hood', 'address', 'type', 'client', 'desc', 'features', 'region'],
    start: { deal: 'sale', type: 'Апартамент', status: 'Чернова' },
    fields: fieldsOf(`
title:s:Заглавие
deal:e:Сделка=sale|rent
type:o:Вид=${TYPES}
price:n:Цена
area:n:Площ
rooms:n:Стаи
beds:n:Спални
baths:n:Бани
floor:s:Етаж
build:o:Строителство=Тухла|Панел|ЕПК|Монолит|Гредоред|Сглобяема|Друго
year:n:Година
cond:o:Състояние=Ново строителство|Обзаведен|Необзаведен|За ремонт|Без строеж
status:e:Статус=${PROPERTY_STATUS.join('|')}
stage:e:Етап на продажбата=${PROPERTY_STAGE.join('|')}
archived:b:В архива
region:s:Област
city:s:Град
place:s:Населено място
hood:s:Квартал
address:s:Адрес
expo:o:Изложение=Юг|Изток|Запад|Север|Юг-Изток|Юг-Запад|Изток-Запад|Север-Юг|Север-Изток|Север-Запад
heat:o:Отопление=ТЕЦ|Газ|Ток / климатици|Термопомпа|Камина / печка|Локално парно|Без отопление
parking:o:Паркиране=Няма|Паркомясто|Гараж|Подземен паркинг|В двора
elevator:b:Асансьор
terraces:n:Тераси
act:o:Акт=Акт 16|Акт 15|Акт 14|В строеж|Без акт
keys:b:Ключове при нас
commission:n:Комисионна %
freeFrom:d:Свободен от
tour:s:Виртуална разходка
features:s:Предимства
desc:t:Описание (публично)
privDesc:t:Лично описание (не се публикува)
broker:r:Брокер=broker
client:s:Собственик (име)
owner_id:r:Собственик (клиент)=client
ownerPhone:s:Телефон на собственика
ownerEmail:s:Имейл на собственика
ownerEgn:s:ЕГН на собственика
ownerIdNo:s:Лична карта на собственика
ownerIdDate:d:Издадена на
ownerIdIssuer:s:Издадена от
ownerContact:s:Връзка със собственика
coOwners:s:Съсобственици
source:s:Източник
sourceLink:s:Връзка към източника
docSituation:e:Особеност на собствеността=heirs|coown|mortgaged|seized|divorce|abroad|widow|building|agri|minor|company
docRows:j:Нужни документи
pics:l:Снимки (ред; първата е корица)
portals:j:Публикуван в портали${OWNER}`),
    locked: {
      code: 'Кодът се дава от CRM.', num: 'Номерът се дава от CRM.', fb: 'Публикацията във Facebook се управлява с crm_do facebook.post.', log: 'Историята се пише сама.', docs: 'Документ се добавя с crm_file_put.', videos: 'Видео се добавя от страницата на имота.',
      cover: 'Корица е първата снимка в pics.', photoHashes: 'Служебно поле.',
    },
  },
  deal: {
    table: 'nd_deals', bg: 'сделка', many: 'сделки', needs: ['title'], title: 'title', short: ['stage', 'kind', 'client', 'property', 'amount', 'deadline', 'comm_total', 'paid'], text: ['title', 'client', 'property', 'seller', 'broker', 'note', 'bank', 'notary'],
    start: { stage: 'Нова' },
    fields: fieldsOf(`
title:s:Заглавие
client_id:r:Клиент=client
client:s:Клиент (име)
prop_id:r:Имот=property
property:s:Имот (име)
stage:e:Етап=${DEAL_STAGES.join('|')}
kind:e:Вид=Продажба|Покупка|Наем|Отдаване под наем|Замяна|Лизинг
amount:n:Сума
deadline:d:Краен срок
note:t:Бележка
seller:s:Продавач
broker:s:Брокер
deposit:n:Депозит / капаро
payment:e:Плащане=Кеш|Банков кредит|Кеш + кредит|Лизинг|Замяна
bank:s:Банка
loan:n:Кредит
d_view:d:Дата на оглед
d_pre:d:Дата на предварителния договор
d_notary:d:Дата при нотариус
d_deal:d:Дата на сделката
notary:s:Нотариус
keys:b:Ключовете са предадени
risk:o:Риск=Няма|Наследство|Съсобственост|Ипотека за заличаване|Възбрана|Пълномощник|Купувач чужденец|Продавач фирма|Имот в строеж|Отказ – задържано капаро|Отказ – върнато капаро|Съдебен спор|Друго
lost_reason:s:Защо е отказана
comm_buyer_pct:n:Комисионна от купувача %
comm_seller_mode:e:Комисионна от продавача се смята по=pct|sqm|eur
comm_seller_val:n:Комисионна от продавача (стойност)
area:n:Площ за горница
vat:n:ДДС %
paid_buyer:n:Платено от купувача
paid_seller:n:Платено от продавача
net_profit:n:Чиста печалба`),
    locked: { comm_total: 'Смята се само.', comm_gross: 'Смята се само.', paid: 'Смята се от paid_buyer и paid_seller.', commission_pct: 'Смята се само. Пиши comm_buyer_pct и comm_seller_val.', comm_from: 'Смята се само.', dyn: 'Картата на сделката се пише от страницата на сделките.' },
  },
  event: {
    table: 'nd_events', bg: 'ангажимент', many: 'ангажименти', needs: ['title', 'date'], title: 'title', short: ['date', 'from', 'to', 'type', 'client', 'prop', 'broker', 'done'], text: ['title', 'desc', 'client', 'prop', 'broker', 'company_name', 'extra'], sort: ['date', 'from'],
    start: { type: 'meeting' },
    fields: fieldsOf(`
title:s:Заглавие
type:e:Вид=${Object.keys(EVENT_TYPES).join('|')}
date:d:Дата
from:h:От
to:h:До
client_id:r:Клиент=client
client:s:Клиент (име)
prop_id:r:Имот=property
prop:s:Имот (име)
broker_id:r:Брокер=broker
broker:s:Брокер (име)
company_id:r:Компания=company
company_name:s:Компания (име)
desc:t:Описание
fields:j:Подробности според вида
done:b:Изпълнен
doneAt:m:Изпълнен на`),
    locked: { assignee: 'Възлагането следва брокера: пиши broker_id.', assignee_name: 'Възлагането следва брокера: пиши broker_id.', extra: 'Пише се от fields.' },
  },
  rental: {
    table: 'nd_rentals', bg: 'наем', many: 'наеми', needs: ['title', 'city', 'rent'], title: 'title', short: ['city', 'hood', 'rent', 'tenant', 'tenantPhone', 'owner', 'payDay', 'end', 'listed'], text: ['title', 'city', 'hood', 'address', 'tenant', 'owner', 'tenantPhone', 'ownerPhone', 'notes'],
    start: { type: 'Апартамент', payDay: 5, files: [], payments: [], receipts: [] },
    fields: fieldsOf(`
title:s:Заглавие
prop:r:Имот=property
type:o:Вид=Апартамент|Студио|Къща|Етаж от къща|Офис|Магазин|Гараж|Друго
city:s:Град
hood:s:Квартал
address:s:Адрес
rooms:n:Стаи
area:n:Площ
rent:n:Месечен наем
deposit:n:Депозит
payDay:n:Падеж (ден)
start:d:Начало
end:d:Край
owner:s:Наемодател
ownerPhone:s:Телефон на наемодателя
ownerIban:s:IBAN на наемодателя
tenant:s:Наемател
tenantPhone:s:Телефон на наемателя
tenantMail:s:Имейл на наемателя
tenantId:s:ЕГН на наемателя
notes:t:Бележки
listed:e:Обявен като=free|rented
maint:n:Поддръжка
calc:j:Как се дели наемът
payments:j:Плащания`),
    locked: { files: 'Файл се добавя с crm_file_put.', receipts: 'Разписките се правят от страницата на наемите.' },
  },
  inquiry: {
    table: 'nd_inquiries', bg: 'запитване', many: 'запитвания', needs: ['name'], title: 'name', short: ['phone', 'email', 'kind', 'propertyCode', 'status', 'source', 'at'], text: ['name', 'phone', 'email', 'notes', 'message', 'propertyCode', 'source'], outside: true, sort: ['-at'],
    start: { kind: 'manual', status: 'Ново' },
    fields: fieldsOf(`
name:s:Име
phone:s:Телефон
email:s:Имейл
source:o:Откъде=Телефон|Имейл|Офис|Facebook|Портал|Препоръка|Друго
propertyCode:s:Код на имота
propertyId:r:Имот=property
status:o:Статус=Ново|В процес|Приключено|Записан
notes:t:Бележки
brokerName:s:Брокер
brokerId:r:Брокер=broker
client_id:r:Клиент=client
at:m:Получено`),
    locked: { kind: 'Видът на запитването не се сменя.', docs: 'Документите идват от сайта.' },
  },
  listing: {
    table: 'nd_collected', bg: 'събрана обява', many: 'събрани обяви', needs: ['title'], title: 'title', short: ['kind', 'deal', 'type', 'city', 'hood', 'price', 'area', 'phone', 'saved'], text: ['title', 'text', 'name', 'phone', 'city', 'hood', 'wants'], outside: true, hide: (row) => row.id === 'settings',
    start: { kind: 'property' },
    fields: fieldsOf(`
title:s:Заглавие
kind:e:Вид=property|wanted|seller
deal:e:Сделка=sale|rent
type:s:Вид имот
city:s:Град
hood:s:Квартал
area:n:Площ
floor:s:Етаж
price:n:Цена
phone:s:Телефон
name:s:Име
wants:s:Какво търси
text:t:Текст
link:s:Връзка
saved:b:Записана в CRM
saved_as:e:Записана като=property|client`),
    locked: {},
  },
  broker: {
    table: 'nd_brokers', bg: 'брокер', many: 'брокери', needs: ['name'], title: 'name', short: ['title', 'role', 'phone', 'email', 'office', 'active'], text: ['name', 'title', 'role', 'pos', 'phone', 'email', 'office'],
    start: { photo: 'avatar-blank.svg', thumb: 'avatar-blank.svg', rating: 5, reviews: 0, active: true, sales: true, rent: true, perms: [], restr: [], clients: [], deals: 0, listings: 0 },
    asks: ['phone', 'email', 'role', 'active', 'perms', 'restr', 'seeAllEvents'],
    fields: fieldsOf(`
name:s:Име
title:s:Длъжност
role:s:Роля
pos:s:Позиция
phone:s:Телефон
email:s:Имейл
office:s:Офис
sales:b:Продажби
rent:b:Наеми
active:b:Активен
perms:l:Права
restr:l:Ограничения
seeAllEvents:b:Вижда всички ангажименти
clientRefs:j:Негови клиенти`),
    locked: { user_id: 'Връзката с входа на колегата се прави само от администратор в CRM.', photo: 'Снимката се сменя от страницата на брокерите.', thumb: 'Снимката се сменя от страницата на брокерите.', clients: 'Пиши clientRefs: [{id, name}].' },
  },
  company: {
    table: 'nd_companies', bg: 'компания', many: 'компании', needs: ['name'], title: 'name', short: ['cat', 'phone', 'email', 'city', 'address'], text: ['name', 'phone', 'email', 'address', 'desc', 'web', 'city'],
    start: { cat: 'service', emps: [] },
    fields: fieldsOf(`
name:s:Име
cat:e:Вид=bank|build|interior|invest|service
phone:s:Телефон
email:s:Имейл
city:s:Град
address:s:Адрес
web:s:Сайт
desc:t:Описание
emps:j:Служители`),
    locked: {},
  },
  document: {
    table: 'nd_documents', bg: 'документ', many: 'документи', needs: ['name'], title: 'name', short: ['client', 'property_code', 'folder', 'mime', 'size', 'at'], text: ['name', 'client', 'folder', 'folderTitle', 'property', 'property_code'], sort: ['-at'],
    start: {}, noCreate: 'Нов документ се качва с crm_file_put.',
    fields: fieldsOf(`
name:s:Име
folder:s:Папка
folderTitle:s:Име на папката
slot:s:Място в списъка
client_id:r:Клиент=client
client:s:Клиент (име)
property_code:s:Код на имота
property:s:Имот (име)
deal_id:r:Сделка=deal
period:s:Период
order:n:Ред`),
    locked: { path: 'Файлът не се подменя: качи нов.', mime: 'Идва от файла.', size: 'Идва от файла.', at: 'Идва от файла.', sha256: 'Идва от файла.', translation_version: 'Пише го преводачът.', translation_group: 'Пише го преводачът.', parentId: 'Пише го преводачът.' },
  },
  contract: {
    table: 'nd_contracts', bg: 'договор', many: 'договори', needs: ['title'], title: 'title', short: ['kind', 'client', 'seller', 'prop_code', 'date', 'at'], text: ['title', 'client', 'seller', 'prop', 'prop_code', 'kind'], sort: ['-at'],
    start: {}, readOnly: 'Договорът е заключен документ. Нов се прави с crm_do contracts.generate.', canDelete: true, fields: fieldsOf('title:s:Заглавие\nkind:s:Вид\nclient_id:r:Клиент=client\nclient:s:Клиент\nseller:s:Продавач\nprop_id:r:Имот=property\nprop_code:s:Код на имота\ndate:d:Дата\nat:m:Създаден'), locked: {},
  },
  mail: {
    table: 'nd_mail', bg: 'писмо', many: 'писма', needs: ['subject'], title: 'subject', short: ['folder', 'from_name', 'from', 'to', 'at', 'read', 'answered', 'attachments'], text: ['subject', 'from', 'from_name', 'to', 'text'], outside: true, sort: ['-at'],
    start: {}, noCreate: 'Писмо се праща с crm_send.',
    fields: fieldsOf('folder:e:Папка=in|sent|trash\nread:b:Прочетено\nanswered:b:Отговорено\nclient_id:r:Клиент=client\nprop_id:r:Имот=property\ndeal_id:r:Сделка=deal\nevent_id:r:Ангажимент=event\nsubject:s:Тема\nfrom:s:От\nfrom_name:s:От (име)\nat:m:Получено'),
    locked: { subject: 'Писмото не се променя.', from: 'Писмото не се променя.', from_name: 'Писмото не се променя.', text: 'Писмото не се променя.', html: 'Писмото не се променя.', to: 'Писмото не се променя.', at: 'Писмото не се променя.' },
  },
  chat: {
    table: 'nd_chats', bg: 'чат', many: 'чатове', needs: ['name'], title: 'name', short: ['platform', 'phone', 'last_text', 'last_dir', 'last_at', 'unread', 'client_id'], text: ['name', 'phone', 'last_text', 'platform'], outside: true, sort: ['-last_at'],
    start: {}, noCreate: 'Чат започва клиентът. Отговаря се с crm_send.', columns: ['platform', 'ext_id', 'last_at'], noDelete: 'Чат не се трие.',
    fields: fieldsOf('client_id:r:Клиент=client\nname:s:Име\nphone:s:Телефон\nplatform:s:Канал\nlast_at:m:Последно'),
    locked: { platform: 'Идва от канала.', last_at: 'Идва от канала.', last_text: 'Идва от канала.', ext_id: 'Идва от канала.' },
  },
  activity: {
    table: 'nd_activities', bg: 'запис в историята', many: 'записи в историята', outside: true, needs: ['text', 'client_id'], title: 'text', short: ['client', 'at', 'icon'], text: ['text', 'client'], sort: ['-at'],
    start: { icon: 'pencil' }, appendOnly: 'Историята само се допълва.', noDelete: 'Историята не се трие.',
    fields: fieldsOf('text:t:Текст\nclient_id:r:Клиент=client\nclient:s:Клиент (име)\nicon:e:Знак=phone|mail|users|file-text|pencil|handshake|landmark|calculator|user-round|calendar-check\nat:m:Кога'), locked: {},
  },
});
export const KIND_NAMES = Object.freeze(Object.keys(KINDS));

/** Думите, с които хората питат → id на поле: и самият ключ, и името на български. */
export function fieldOf(kind, name) {
  const spec = KINDS[kind];
  const asked = String(name ?? '').trim();
  if (Object.hasOwn(spec.fields, asked)) return asked;
  const low = asked.toLocaleLowerCase('bg');
  const hit = Object.values(spec.fields).find((f) => f.label.toLocaleLowerCase('bg') === low || f.key.toLowerCase() === low);
  return hit?.key ?? null;
}

const TYPE_BG = { s: 'текст', t: 'дълъг текст', n: 'число', d: 'дата ГГГГ-ММ-ДД', h: 'час ЧЧ:ММ', b: 'true/false', m: 'дата и час', l: 'списък', j: 'структура' };
/** Полетата на един вид, за модела. */
export function describeKind(kind) {
  const spec = KINDS[kind];
  const rows = Object.values(spec.fields).filter((f) => !Object.hasOwn(spec.locked, f.key)).map((f) => {
    const what = f.type === 'r' ? `id на ${KINDS[f.options[0]].bg}` : f.options ? (kind === 'event' && f.key === 'type' ? f.options.map((o) => `${o} (${EVENT_TYPES[o]})`).join(', ') : f.options.join('|')) : TYPE_BG[f.type];
    return `${f.key}: ${f.label}, ${what}`;
  });
  const no = spec.readOnly ?? spec.appendOnly ?? spec.noCreate;
  if (Object.values(spec.fields).some((f) => f.type === 't')) rows.push('Към дълъг текст или списък се допълва с _add, например notes_add: „новият ред“. Така старото остава.');
  if (kind === 'property') rows.push('pics_cover: път на снимката за корица. pics_remove: [пътища] маха снимки от имота.');
  return `${spec.bg} (${kind}). Задължителни при нов: ${spec.needs.join(', ')}.${no ? ` ${no}` : ''}\n${rows.join('\n')}`;
}
