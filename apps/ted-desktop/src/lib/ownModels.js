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

// „Real Claude“: моделите от ключа на служителя от console.anthropic.com (api/_anthropic.js), и „Тед (n8n)“ – агентът
// на Тед в n8n (сървърът го вика вместо програмата, api/_n8n-agent.js).
export const ANT_PROVIDER = "anthropic_key";
export const isAnt = (m) => !!m && (m.provider === ANT_PROVIDER || /^ant:/.test(m.id || ""));
export const isN8n = (m) => !!m && (m.provider === "n8n" || /^n8n:/.test(m.id || ""));

// Групите в менюто с модели: всички модели на Ollama („лама“ 🦙) са в едно падащо меню, също OpenRouter; другите са по
// семейство (Gemini, ChatGPT, Claude…) – по името/id, после по доставчика. Ред: както идват от сървъра.
const HOSTS = { ollama: ["ollama", "🦙", "Ollama (Лама)"], openrouter: ["openrouter", "🛰️", "OpenRouter"] };
const FAMS = [
  ["llama", "🦙", "Llama", /llama/i],
  ["qwen", "🐉", "Qwen", /qwen/i],
  ["deepseek", "🐋", "DeepSeek", /deepseek/i],
  ["mistral", "🌬️", "Mistral", /mistral|mixtral|codestral/i],
  ["grok", "⚡", "Grok", /\bgrok/i],
  ["gemini", "🔷", "Gemini", /gemini|gemma/i],
  ["claude", "🟠", "Claude", /claude/i],
  ["gpt", "⚪", "ChatGPT", /\bgpt|chatgpt|\bo[1-9]\b/i],
];
const BY_PROV = { gemini: "gemini", google: "gemini", openai: "gpt", anthropic: "claude", claude: "claude" };
export function familyOf(m) {
  const h = HOSTS[String((m && m.provider) || "").toLowerCase()];
  if (h) return { id: h[0], em: h[1], name: h[2] };
  const s = ((m && m.id) || "") + " " + ((m && m.name) || "");
  const f = FAMS.find((x) => x[3].test(s)) || FAMS.find((x) => x[0] === BY_PROV[m && m.provider]);
  return f ? { id: f[0], em: f[1], name: f[2] } : { id: "p:" + ((m && m.provider) || "other"), em: "", name: (m && m.provider) || "Други" };
}
export function families(list) {
  const out = [], at = {};
  for (const m of list) { const f = familyOf(m); if (!at[f.id]) { at[f.id] = { ...f, models: [] }; out.push(at[f.id]); } at[f.id].models.push(m); }
  return out;
}
