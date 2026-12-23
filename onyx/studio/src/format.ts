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

/** What to know about a source before it is trusted: the date the page gives, and that only an excerpt was read. */
export function sourceNote(source: { published?: string; excerpt?: boolean }): string {
  return [source.published ? formatDate(source.published) : "", source.excerpt ? "само откъс" : ""].filter(Boolean).join(" · ");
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

const WEEKDAYS = ["в неделя", "в понеделник", "във вторник", "в сряда", "в четвъртък", "в петък", "в събота"];

const DAY = new Intl.DateTimeFormat("bg-BG", { day: "numeric", month: "long" });
const DAY_OF_YEAR = new Intl.DateTimeFormat("bg-BG", { day: "numeric", month: "long", year: "numeric" });

const daysBefore = (date: Date, today: Date) =>
  Math.round(
    (new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() -
      new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()) /
      864e5,
  );

/** „днес“, „вчера“, „във вторник“, „3 декември“: the day the way a person would say it. */
export function dayWords(value: unknown): string {
  const date = toDate(value);
  if (!date) return "";
  const today = new Date();
  const days = daysBefore(date, today);
  if (days <= 0) return "днес";
  if (days === 1) return "вчера";
  if (days < 7) return WEEKDAYS[date.getDay()];
  return (date.getFullYear() === today.getFullYear() ? DAY : DAY_OF_YEAR).format(date);
}

export function agoWords(value: unknown): string {
  const date = toDate(value);
  if (!date) return "";
  const minutes = Math.floor((Date.now() - date.getTime()) / 60_000);
  if (minutes < 1) return "току-що";
  if (minutes < 60) return `преди ${count(minutes, "минута", "минути")}`;
  const day = dayWords(date);
  return day === "днес" || day === "вчера" ? `${day} в ${formatTime(date)} ч.` : day;
}

export function count(amount: number, one: string, many: string): string {
  return `${amount.toLocaleString("bg-BG")} ${amount === 1 ? one : many}`;
}

export function formatBytes(value: unknown): string {
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  const gigabytes = bytes / 1024 ** 3;
  if (gigabytes >= 1) return `${gigabytes.toLocaleString("bg-BG", { maximumFractionDigits: 1 })} GB`;
  const megabytes = bytes / 1024 ** 2;
  if (megabytes < 1) return `${Math.max(bytes ? 1 : 0, Math.round(bytes / 1024))} KB`;
  return `${megabytes.toLocaleString("bg-BG", { maximumFractionDigits: megabytes < 10 ? 1 : 0 })} MB`;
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
  code_sandbox: ["Пускане на код в изолация", "Пуска кратък код в затворена среда без интернет. Вижда само файловете, които си му дал."],
  documents: ["Документи и отчети", "Чете PDF, Word, Excel и сканирани листове, прави нови документи и попълва шаблони."],
  edit_document: ["Редакция на документ", "Променя Word, Excel, PDF и PowerPoint. Предишният вид се пази."],
  find_files: ["Търсене във файловете", "Намира файл по име и по това, което пише в него."],
  translate_text: ["Превод на текст", "Превежда между български и други езици."],
  transcribe_audio: ["Препис на запис", "Превръща говора от аудио или видео в текст с часове."],
  edit_text: ["Редакция на текст", "Поправя, скъсява или пренаписва текст."],
  edit_image: ["Обработка на снимка", "Изрязва, завърта, слага текст, маха фона и поправя снимки."],
  generate_image: ["Създаване на картинка", "Рисува нова картинка по описание с думи."],
  extract_ocr: ["Четене на текст от снимка", "Вади текста от снимка или сканиран документ."],
  analyze_image: ["Анализ на снимка", "Описва снимката, обектите, имот или щети по кола."],
  analyze_video: ["Анализ на видео", "Гледа кадри от видео и прави обобщение по време."],
  understand_screen: ["Разбиране на екрана", "Намира бутони, форми, грешки и цени на екрана."],
  create_automation: ["Създаване на автоматизация", "Записва задача, която се изпълнява сама."],
  manage_automation: ["Управление на автоматизации", "Спира, пуска и променя записаните задачи."],
  manage_tasks: ["Дълги задачи", "Продължава работа на стъпки и след разговора. Вижда се в „Задачи“."],
  translate_document_pdf: ["Превод на документ в PDF", "Превежда цял документ и го подрежда като PDF."],
  apply_letterhead_pdf: ["Шапка върху PDF", "Слага или маха фирмената шапка от готов превод."],
  propose_skill_or_tool: ["Предложение за ново умение", "Предлага какво да се добави. Инсталира се само с твое съгласие."],
  render_visual_card: ["Визуална карта", "Прави план с отмятане, показатели и диаграми."],
  render_dynamic_ui: ["Преглед", "Подрежда факти, показатели, раздели и списъци."],
  render_interactive_card: ["Карта с факти", "Показва обява или обобщение с бутони."],
  render_chart: ["Графика", "Рисува линия, стълбове, кръг или точки от твоите числа."],
  render_calculator: ["Калкулатор", "Сметка, която се преизчислява, щом смениш число."],
  render_form: ["Форма", "Прави форма, пази попълненото и го показва под нея."],
  render_table: ["Таблица", "Показва таблица с търсене, подреждане и CSV."],
  render_map: ["Карта", "Слага места и линии върху собствена карта на България."],
  generate_web_app: ["Уеб приложение", "Пише малко приложение и го пуска отделно, без интернет."],
  manage_canvas: ["Чернови", "Пише и пази текстове до чата, с предишните им версии."],
  computer_navigate: ["Отваряне на сайт в браузъра", "Управлява собствения си браузър в екрана „Компютър“."],
  computer_action: ["Работа в сайт", "Натиска, пише и търси в сайта, който си посочил. Пита преди изпращане и не пише пароли."],
  calculate_car_import: ["Сметка за внос на кола", "Събира цената, транспорта, данъците и таксите до България."],
  calculate: ["Точна сметка", "Проценти, комисиона, разходи при покупка, вноска по кредит, ДДС, цена на кв.м и доходност."],
  browse_platform: ["Разглеждане на сайт с обяви", "Преглежда обяви и вади цена, данни и снимки."],
  browser_task: ["Работа в сайт", "Търси, избира и чете в сайт стъпка по стъпка. Преди да изпрати нещо, пита."],
  generate_presentation: ["Презентация PowerPoint", "Прави локален .pptx файл с кирилица, бележки и избрана тема."],
  convert_file: ["Конверсия на файл", "Преобразува документ, таблица или снимка в друг локален формат."],
  generate_code: ["Писане на код", "Пише код по описание, проверява го и го пуска, ако го поискаш."],
  explain_code: ["Обяснение на код", "Обяснява какво прави подаденият код."],
  debug_code: ["Поправка на код", "Пуска кода, намира грешката и проверява поправката с ново пускане."],
  execute_code: ["Изпълнение на код", "Пуска Python или Bash в затворена среда без интернет и показва истинския резултат."],
  analyze_data: ["Анализ на таблица", "Смята средни, сборове, групи и тенденции от Excel, CSV или JSON."],
  analyze_statistics: ["Статистическа проверка", "Избира метод според данните и казва дали връзката или разликата е значима."],
  compute_math: ["Математика", "Смята точно формули, проценти и средни стойности."],
  codex: ["Codex: работа по проект", "Отваря проект с код, търси, променя файлове, пуска тестове и записва промените."],
  manage_plugins: ["Разширения", "Добавя, маха и пуска малките програми от „Интеграции“."],
  connector_action: ["Свързани приложения", "Чете и пише в пощата, календара и другите приложения, които си свързал."],
  sync_data: ["Синхронизация", "Сверява бележките и срещите със свързаните приложения."],
};

export function toolLabel(name: string): string {
  return TOOLS[name]?.[0] || name.replace(/_/g, " ");
}

export function toolHint(name: string): string {
  return TOOLS[name]?.[1] || "";
}

/** The server names its tools inside some messages; a person reads their Bulgarian names. */
export function withToolLabels(text: string): string {
  return text.replace(/\b[a-z]+(?:_[a-z]+)*\b/g, (word) => (TOOLS[word] ? `„${TOOLS[word][0]}“` : word));
}

const PARAMS: Record<string, string> = {
  action: "Действие",
  agg: "Какво се смята",
  amount: "Сума",
  angle: "Завъртане в градуси",
  artifact_stem: "Документ",
  aspect: "Съотношение",
  auction_fee: "Такса на търга",
  body: "Съдържание",
  box: "Изрязване",
  branch: "Клон",
  brightness: "Яркост",
  buyer: "Купувач",
  card_type: "Вид карта",
  cell: "Клетка",
  code: "Код",
  content: "Съдържание",
  color: "Цвят",
  context: "За какво се отнася",
  contrast: "Контраст",
  create: "Нов клон",
  currency: "Валута",
  date_by: "Колона с дата",
  description: "Описание",
  document_path: "Документ",
  error: "Грешка",
  expression: "Формула",
  enter: "Натиска Enter след писането",
  every_minutes: "Минути между стъпките",
  filename: "Име на файла",
  files: "Файлове",
  fill: "Попълнено във формата",
  filter: "Условие",
  find: "Търси",
  fmt: "Формат",
  fuel: "Гориво",
  glossary: "Думи и преводи",
  glob: "Само файлове",
  goal: "Задача",
  group: "Групи",
  group_by: "По групи",
  height: "Височина",
  id: "Номер",
  image_filter: "Филтър",
  instruction: "Указание",
  insurance: "Застраховка",
  kind: "Вид",
  language: "Език",
  limit: "Брой редове",
  level: "Ниво",
  merge_path: "Добави от файл",
  message: "Описание на промяната",
  method: "Метод",
  mileage_km: "Пробег в км",
  model: "Езиков модел",
  name: "Име",
  new: "Нов текст",
  new_vehicle: "Нов автомобил",
  old: "Стар текст",
  opacity: "Плътност",
  origin: "Държава",
  output_name: "Име на готовия файл",
  paragraph: "Абзац",
  paragraphs: "Абзаци",
  parts: "Части",
  path: "Файл",
  paths: "Файлове",
  payload: "Съдържание",
  platform: "Сайт",
  position: "Място",
  power_kw: "Мощност в kW",
  press: "Бутон за натискане",
  price: "Цена",
  prompt: "Описание",
  query: "Търсене",
  question: "Въпрос",
  repair: "Ремонт",
  replace: "Замени с",
  repo: "Проект",
  routine: "Автоматизация",
  row: "Ред",
  rows: "Редове",
  run: "Да се пусне",
  sheet: "Лист",
  seed: "Номер на варианта",
  shipping: "Транспорт",
  size: "Размер",
  slug: "Кратко име",
  sort: "Подредба",
  source: "Адрес на проекта",
  source_lang: "От език",
  steps: "Стъпки",
  suite: "Проверка",
  target: "Къде",
  target_lang: "На език",
  target_language: "На език",
  text: "Текст",
  title: "Заглавие",
  to: "Ново име",
  topic: "Тема",
  url: "Адрес",
  value: "Стойност",
  variables: "Стойности",
  vehicle_age_years: "Възраст в години",
  width: "Ширина",
  with_letterhead: "Фирмена шапка",
};

/** Marks for the program itself: which open page waits. The words about it stand above them. */
export const HIDDEN_PARAMS = new Set(["asked", "held"]);

/** Fields with a fixed set of values. Free text is shown exactly as it is. */
const FIXED = new Set(["action", "buyer", "fuel", "kind"]);

const WORDS: Record<string, string> = {
  read: "четене",
  add_page: "нова страница",
  add_paragraph: "нов абзац",
  add_row: "нов ред",
  merge: "сливане с друг файл",
  replace: "замяна на текст",
  update_cell: "промяна на клетка",
  convert: "друг формат",
  crop: "изрязване",
  filter: "филтър",
  text: "надпис",
  watermark: "воден знак",
  brightness: "яркост",
  contrast: "контраст",
  resize: "нов размер",
  rotate: "завъртане",
  remove_background: "махане на фона",
  write: "запис на нов файл",
  run: "изпълнение",
  pause: "пауза",
  resume: "пускане",
  delete: "изтриване",
  list: "списък",
  create: "нова",
  update: "промяна",
  click: "натискане",
  type: "писане в поле",
  key: "клавиш",
  scroll: "превъртане",
  private: "частно лице",
  company: "фирма",
  petrol: "бензин",
  diesel: "дизел",
  hybrid: "хибрид",
  electric: "електрически",
  skill: "умение",
  tool: "инструмент",
  open: "отваряне",
  clone: "изтегляне на проект",
  edit: "промяна във файл",
  rename: "ново име на файл",
  branch: "смяна на клон",
  commit: "записване на промените",
  tests: "пускане на тестовете",
  reset: "отказ от незаписаните промени",
};

/** One argument of an action that waits for a permission: what it is and what it will be. */
export function describeParam(name: string, value: unknown): { label: string; text: string } {
  const label = PARAMS[name] || name.replace(/_/g, " ");
  if (name === "fill" && value && typeof value === "object") {
    // Every value of the form is shown whole: this is what the person approves.
    const rows = Object.entries(value).map(([field, text]) => `${field}: ${text}`);
    return { label, text: rows.join("\n") || "нищо" };
  }
  if (typeof value === "boolean") return { label, text: value ? "да" : "не" };
  const text = typeof value === "string" ? (FIXED.has(name) && WORDS[value]) || value : (JSON.stringify(value) ?? "");
  return { label, text: text.length > 400 ? `${text.slice(0, 400)}…` : text };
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
  integrations: "Връзки",
  math: "Сметки",
  learning: "Учене",
  auto: "Коли",
  domain: "Коли и имоти",
  custom: "Други",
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

/** "default" marks the seeded main agent (its copies keep it) and "custom" one without a role. A person wrote neither. */
export function roleText(role?: string | null): string {
  return role === "default" || role === "custom" ? "" : (role || "").trim();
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
