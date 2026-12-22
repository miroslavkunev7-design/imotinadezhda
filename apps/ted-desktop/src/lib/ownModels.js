import { ONYX_ID, REAL_GPT } from "./consts.js";

// Моделите от собствен ключ (OpenAI, Anthropic) вече не се избират в чата – само в тестовата версия с REAL_GPT.
export const OWN_PROVIDER = "openai_key";
export const OWN_NOTE = "Отговаря с вашия OpenAI ключ от месечните API кредити на ChatGPT Pro – тук в чата, без пренасочване. Не вижда историята и паметта от chatgpt.com.";
export const isOwn = (m) => !!m && m.provider === OWN_PROVIDER;

// Свързан/прекъснат ключ сменя списъка с модели на сървъра. MAIN пази списъка 10 минути, затова менюто иска нов
// списък ({fresh:true} – същото като „Проверка на връзката“) веднъж, при първото отваряне след промяната. Без таймери.
let stale = false;
export function markModelsStale() { stale = true; }
export function takeModelsStale() { const s = stale; stale = false; return s; }

// „Real Claude“ (само с REAL_GPT) и „Агенти n8n“ – агентът на Тед в n8n (сървърът го вика вместо програмата, api/_n8n-agent.js).
export const ANT_PROVIDER = "anthropic_key";
export const isAnt = (m) => !!m && (m.provider === ANT_PROVIDER || /^ant:/.test(m.id || ""));
export const isN8n = (m) => !!m && (m.provider === "n8n" || /^n8n:/.test(m.id || ""));
export const isOnyx = (m) => !!m && m.id === ONYX_ID;
// Записан избор на Onyx: празно, по код или по име – и с пояснение в скоби, каквото името имаше преди.
export const isOnyxChoice = (id) => !id || id === ONYX_ID || /^onyx[ -]7\.3(\s*\([^)]*\))?$/i.test(String(id).trim());
// Какво се избира в чата: нашият Onyx и агентите от n8n. Друг модел в отговора на сървъра не се показва.
export const chatModels = (list) => (Array.isArray(list) ? list : []).filter((m) => isOnyx(m) || isN8n(m) || (REAL_GPT && (isOwn(m) || isAnt(m))));
