export function toDate(value: unknown): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const date =
    typeof value === "number" ? new Date(value < 1e12 ? value * 1000 : value) : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(value: unknown): string {
  const date = toDate(value);
  return date ? date.toLocaleDateString("bg-BG", { day: "numeric", month: "long", year: "numeric" }) : "";
}

export function formatTime(value: unknown): string {
  const date = toDate(value);
  return date ? date.toLocaleTimeString("bg-BG", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) : "";
}

export function formatDateTime(value: unknown): string {
  const date = toDate(value);
  if (!date) return "";
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return `днес, ${formatTime(date)} ч.`;
  if (date.toDateString() === yesterday.toDateString()) return `вчера, ${formatTime(date)} ч.`;
  return `${formatDate(date)}, ${formatTime(date)} ч.`;
}

export function count(amount: number, one: string, many: string): string {
  return `${amount.toLocaleString("bg-BG")} ${amount === 1 ? one : many}`;
}

export function formatBytes(value: unknown): string {
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  const gigabytes = bytes / 1024 ** 3;
  if (gigabytes >= 1) return `${gigabytes.toLocaleString("bg-BG", { maximumFractionDigits: 1 })} GB`;
  return `${Math.round(bytes / 1024 ** 2).toLocaleString("bg-BG")} MB`;
}

/** Only plain web addresses may become links; everything else (javascript:, data:, user:pass@) is dropped. */
export function safeUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function domainOf(value: unknown): string {
  const href = safeUrl(value);
  return href ? new URL(href).hostname.replace(/^www\./, "") : "";
}

export type Tone = "good" | "warn" | "bad" | "calm";

export function confidence(value: unknown): { word: string; percent: number; tone: Tone } {
  const number = Number(value);
  const share = Number.isFinite(number) ? Math.min(1, Math.max(0, number)) : 0;
  const percent = Math.round(share * 100);
  if (share >= 0.75) return { word: "потвърдено", percent, tone: "good" };
  if (share >= 0.5) return { word: "вероятно", percent, tone: "calm" };
  return { word: "за проверка", percent, tone: "warn" };
}

const TOOLS: Record<string, [label: string, hint: string]> = {
  web_search: ["Търсене в интернет", "Търси през собствената търсачка на сървъра."],
  web_browse: ["Четене на уеб страница", "Отваря публична страница и чете текста и таблиците ѝ."],
  code_sandbox: ["Пускане на код в изолация", "Изпълнява кратък код без достъп до мрежата и до твоите файлове."],
  documents: ["Четене на документи и отчети", "Чете PDF, Word и Excel и прави отчети."],
  edit_document: ["Редакция на документ", "Променя текст в качен документ."],
  translate_text: ["Превод на текст", "Превежда между български и други езици."],
  edit_text: ["Редакция на текст", "Поправя, скъсява или пренаписва текст."],
  edit_image: ["Обработка на снимка", "Изрязва, оразмерява и поправя снимки."],
  generate_image: ["Създаване на картинка", "Прави нова картинка по описание."],
  create_automation: ["Създаване на автоматизация", "Записва задача, която се изпълнява сама."],
  manage_automation: ["Управление на автоматизации", "Спира, пуска и променя записаните задачи."],
  translate_document_pdf: ["Превод на документ в PDF", "Превежда цял документ и го подрежда като PDF."],
  apply_letterhead_pdf: ["Шапка върху PDF", "Слага или маха фирмената шапка от готов превод."],
  propose_skill_or_tool: ["Предложение за ново умение", "Предлага какво да се добави. Инсталира се само с твое съгласие."],
  render_visual_card: ["Визуална карта", "Прави план с отмятане, показатели и диаграми."],
  computer_navigate: ["Отваряне на сайт в браузъра", "Управлява собствения си браузър в екрана „Компютър“."],
  calculate_car_import: ["Сметка за внос на кола", "Събира цената, транспорта, данъците и таксите до България."],
  browse_platform: ["Разглеждане на сайт с обяви", "Преглежда обяви и вади цена, данни и снимки."],
};

export function toolLabel(name: string): string {
  return TOOLS[name]?.[0] || name.replace(/_/g, " ");
}

export function toolHint(name: string): string {
  return TOOLS[name]?.[1] || "";
}

const CATEGORIES: Record<string, string> = {
  web: "Интернет",
  code: "Код",
  files: "Файлове",
  text: "Текст",
  media: "Снимки",
  automation: "Автоматизации",
  skills: "Умения",
  studio: "Карти",
  computer: "Компютър",
  learning: "Учене",
  auto: "Коли",
  domain: "Коли и имоти",
  other: "Други",
};

const SKILLS: Record<string, string> = {
  "code-architect": "Архитект на код",
  "creative-ideation": "Творчески идеи",
  "executive-brief": "Кратък доклад за ръководител",
  "real-estate-strategist": "Стратег за имоти",
};

export function skillLabel(skill: { slug: string; title?: string }): string {
  return SKILLS[skill.slug] || skill.title || skill.slug;
}

/** "default" is the marker of the seeded main agent (its copies keep it), not something a person wrote. */
export function roleText(role?: string | null): string {
  return role === "default" ? "" : (role || "").trim();
}

export function categoryLabel(name: string): string {
  return CATEGORIES[name] || name;
}

export const RISKS: Record<string, string> = { low: "нисък риск", medium: "среден риск", high: "висок риск" };

const MEMORY_KINDS: Record<string, string> = {
  fact: "Факт",
  preference: "Предпочитание",
  decision: "Решение",
  project: "Проект",
  task: "Задача",
  person: "Човек",
  domain_expert: "Експертно знание",
  insight: "Извод",
  summary: "Обобщение",
};

export function memoryKind(name: unknown): string {
  const key = String(name || "");
  return MEMORY_KINDS[key] || key.replace(/_/g, " ");
}

export const MODES = [
  { id: "ops", label: "Оперативен", hint: "Кратко и по същество, със следваща стъпка." },
  { id: "strategist", label: "Стратег", hint: "Варианти, рискове и препоръка." },
  { id: "builder", label: "Строител", hint: "План за изпълнение и проверки." },
];

export const DEPTHS = [
  { id: "auto", label: "Автоматично", hint: "Агентът сам решава колко да мисли." },
  { id: "fast", label: "Бързо", hint: "Отговаря веднага." },
  { id: "deep", label: "Задълбочено", hint: "По-бавно, но с план и самопроверка." },
];
