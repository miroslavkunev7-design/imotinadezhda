// „Вашият ChatGPT Pro (API)“: моделите, които сървърът връща само за служител със свързан OpenAI ключ
// (Плъгини → Конектори → OpenAI · ChatGPT Pro кредити; api/_openai.js). Менюто с модели ги показва като отделна група.
export const OWN_PROVIDER = "openai_key";
export const OWN_GROUP = "Вашият ChatGPT Pro (API)";
export const OWN_NOTE = "Отговаря с вашия OpenAI ключ от месечните API кредити на ChatGPT Pro – тук в чата, без пренасочване. Не вижда историята и паметта от chatgpt.com.";
export const isOwn = (m) => !!m && m.provider === OWN_PROVIDER;

// Свързан/прекъснат ключ сменя списъка с модели на сървъра. MAIN пази списъка 10 минути, затова менюто иска нов
// списък ({fresh:true} – същото като „Проверка на връзката“) веднъж, при първото отваряне след промяната. Без таймери.
let stale = false;
export function markModelsStale() { stale = true; }
export function takeModelsStale() { const s = stale; stale = false; return s; }
