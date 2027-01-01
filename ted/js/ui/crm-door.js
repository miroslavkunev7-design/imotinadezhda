// Входът към CRM: паролата се пише само в самия CRM, в нов раздел. Щом собственикът влезе там, Тед го вижда сам.
import { CRM_PAGE, checkCrm } from '../crm.js';
import { button, h } from './components.js';

export const CRM_WORDS = Object.freeze({
  unknown: ['plain', 'проверява се', 'Гледам дали си влязъл в CRM.'],
  ready: ['done', 'свързан', 'Тед вижда и променя всичко, до което имаш достъп ти: клиенти, имоти, сделки, календар, наеми, документи, поща и чатове. Преди триене, изпращане и публикуване пита.'],
  signin: ['need', 'иска вход', 'Не си влязъл в CRM в този браузър. Отвори го, влез с твоя имейл и парола и се върни тук. Тед ще се свърже сам.'],
  denied: ['err', 'без права', 'Този вход няма достъп до CRM. Влез с профила си на служител.'],
  lost: ['err', 'няма връзка', 'CRM не отговаря. Провери интернета и опитай пак.'],
});

/** Бутоните според състоянието. */
export function crmActions(state) {
  const open = button({ label: state === 'ready' ? 'Отвори CRM' : 'Влез в CRM', icon: 'out', kind: state === 'ready' ? undefined : 'primary', href: CRM_PAGE });
  open.setAttribute('target', '_blank');
  open.setAttribute('rel', 'noopener');
  return [open, ...(state === 'ready' ? [] : [button({ label: 'Провери пак', onClick: () => void checkCrm() })])];
}
export const crmNotice = (state) => h('div', { class: 'card', role: 'status' }, h('p', { class: 'txt' }, CRM_WORDS[state][2]), h('div', { class: 'btns' }, crmActions(state)));
