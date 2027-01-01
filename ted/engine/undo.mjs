// What the owner can still do about an action that should not have happened. Plain steps with a place to go to; nothing is undone behind the owner's back.

const step = (text, panel, id) => ({ text, ...(panel && { link: { panel, ...(id && { id }) } }) });
const VIA = { web: 'от приложението', system: 'от автоматичната проверка', email: 'по имейл', telegram: 'от Telegram', viber: 'от Viber', sms: 'с SMS', slack: 'от Slack', teams: 'от Teams', push: 'от известието' };

/** Tool name → what is left to do. */
const BY_TOOL = [
  [/^(?:email_send|email_reply|mail_send|channel_send|crm_send)$/, (e) => [step(`Изпратеното не може да се върне. Пиши веднага на ${e.targets?.length ? e.targets.join(', ') : 'получателя'}, че съобщението е по грешка и да не се вярва на него.`), step('Имаше ли пароли, номера или лични данни, смени ги.')]],
  [/^page_share$/, () => [step('Махни връзката от страницата: след това никой не може да я отвори с нея.', 'pages')]],
  [/^page_/, () => [step('Отвори страницата, „Версии“, и върни предишната.', 'pages')]],
  [/^crm_/, () => [step('Отвори CRM и виж записа. Изтрито от Тед се връща, като му кажеш „върни изтритото“ в същия браузър.')]],
  [/^(?:schedule_|followup_)/, () => [step('Спри или изтрий графика.', 'schedule')]],
  [/^task_/, () => [step('Спри или изтрий задачата.', 'tasks')]],
  [/^memory_/, () => [step('Изтрий или поправи бележката.', 'memory')]],
  [/^instructions_update$/, () => [step('В „Правила“ натисни „Върни предишните“ указания.', 'rules')]],
  [/^(?:calendar_|drive_|mail_|contact_|home_|app_call)/, () => [step('Отвори самото приложение и върни промяната там: Тед не я връща сам.'), step('Ако няма да го ползваш повече, премахни връзката.', 'apps')]],
  [/^(?:browser_|site_)/, (e) => [step(`Влез сам в ${e.targets?.[0] ?? 'сайта'} и провери какво е станало. Ако е поръчка или плащане, откажи го веднага и се обади на банката си.`), step('Забрани сайта, ако Тед няма работа там.', 'apps')]],
  [/^(?:cloud|local)_|^file_/, () => [step('Провери файловете и програмите на компютъра. Ако се съмняваш, отнеми му достъпа, докато го прегледаш.', 'computer')]],
];

/** @param {import('./types.mjs').ActivityEntry} entry @param {{approval?:object|null, rule?:object|null}} [why] what let it through @returns {Array<{text:string, link?:{panel:string, id?:string}}>} */
export function undoSteps(entry, { approval = null, rule = null } = {}) {
  const steps = [];
  if (entry.action_class === 'spend') steps.push(step('Обади се на банката или на търговеца и поискай плащането да бъде спряно.'));
  if (entry.action_class === 'delete') steps.push(step('Виж в кошчето на приложението или на компютъра: често изтритото стои там известно време.'));
  if (entry.ok === false) steps.push(step('По записа действието не е станало. Провери все пак на място.'));
  const tool = String(entry.tool ?? '');
  steps.push(...(BY_TOOL.find(([re]) => re.test(tool))?.[1](entry) ?? []));
  if (rule) steps.push(step(`Разреши го твое правило: „${rule.title}“. Изключи го или го направи по-тясно.`, 'rules'));
  if (approval?.status === 'approved') steps.push(step(`Одобрено е ${VIA[approval.decided_via] ?? 'от теб'}. Ако не си бил ти, излез от всички устройства и смени достъпа до този канал.`, 'settings'));
  if (entry.actor === 'owner' || entry.type === 'signin') steps.push(step('Записано е като направено от теб. Ако не си бил ти, излез от всички устройства.', 'settings'));
  steps.push(step('Когато си готов, натисни „Продължи“ горе. Дотогава Тед не прави нищо навън.'));
  return steps;
}
