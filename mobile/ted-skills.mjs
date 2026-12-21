// Команди за частния Dot. Достъпът до данните и изгледите е само през текущия профил.
const definitions = [
  ['/задача', 'Добави задача', 'Напиши заглавие след командата. Задачата ще чака изпълнение.'],
  ['/задачи', 'Моите задачи', 'Виж сроковете, статуса и хронологията.', 'activity'],
  ['/проект', 'Нов проект', 'Въведи име и потвърди във формата за проект.'],
  ['/проекти', 'Моите проекти', 'Отвори списъка с личните си проекти.', 'projects'],
  ['/файлове', 'Лични файлове', 'Отвори библиотеката на Dot.', 'library'],
  ['/отчет', 'Отчет за задачите', 'Виж броя на задачите по статус и просрочените срокове.'],
  ['/график', 'График', 'Прегледай напомнянията и планираните отчети.', 'routines'],
  ['/напомни', 'Ново напомняне', 'Въведи текст, после избери дата и час във формата.'],
  ['/търси', 'Търсене', 'Отвори търсенето в личния Dot.', 'search'],
  ['/умения', 'Умения на Dot', 'Виж всички команди и как се използват.', 'skills'],
  ['/памет', 'Лична памет', 'Прегледай личните си бележки.', 'notes'],
  ['/работи', 'Фонова работа', 'Опиши задачата и потвърди началния час и повторението.', 'queue'],
  ['/собственици', 'Апартаменти от собственик', 'Маршал проверява пет сайта за Шумен и Бургас. Преди запис в Чернови и Drive потвърди търсенето.', 'owners'],
  ['/olx', 'Обяви от OLX', 'Отвори задачата в личния браузър на Маршал. Можеш да добавиш пряка връзка към обява.', 'owners'],
  ['/компютър', 'Моят компютър', 'Отвори личния облачен браузър на Dot.', 'computer'],
  ['/github', 'Файлове от GitHub', 'Избери проект с връзка към публично хранилище.', 'repository'],
  ['/приложения', 'Моите приложения', 'Управлявай свързаните приложения и достъпа.', 'apps'],
  ['/експорт', 'Изтегли задачите', 'Запази копие на задачите си на това устройство.']
];

export const dotSkills = Object.freeze(definitions.map(([command, title, hint]) =>
  Object.freeze({command, title, hint})
));

function report(ctx) {
  const tasks = ctx.tasks();
  const projects = ctx.projects();
  const today = new Intl.DateTimeFormat('sv-SE', {
    year:'numeric', month:'2-digit', day:'2-digit', timeZone:'Europe/Sofia'
  }).format(new Date());
  const counts = {pending:0, running:0, done:0, stopped:0, error:0};
  let overdue = 0, dueToday = 0, other = 0;
  for (const task of tasks) {
    if (Object.hasOwn(counts, task.state)) counts[task.state]++;
    else other++;
    if (task.state === 'done' || !/^\d{4}-\d{2}-\d{2}$/.test(task.due)) continue;
    if (task.due < today) overdue++;
    if (task.due === today) dueToday++;
  }
  return [
    'Личен отчет · ' + today.split('-').reverse().join('.'),
    'Проекти · ' + projects.length,
    'Общо задачи · ' + tasks.length,
    'Чакащи · ' + counts.pending,
    'В ход · ' + counts.running,
    'Готови · ' + counts.done,
    'Спрени · ' + counts.stopped,
    'С грешка · ' + counts.error,
    other ? 'Друг статус · ' + other : '',
    'Със срок днес · ' + dueToday,
    'Просрочени · ' + overdue,
    tasks.length ? '' : 'Започни с „/задача Подготви оферта“.'
  ].filter(Boolean).join('\n');
}

// null оставя съобщението за обичайния чат. {} поглъща командата без запис в историята.
export function ownerCommand(text) {
  const t=String(text||'').trim();
  if(/^\/(?:olx|собственици)(?:\s|$)/i.test(t)){
    const [cmd,arg]=t.split(/\s+/,2);
    return /^https:\/\//i.test(arg||'')?arg:cmd.toLowerCase()==='/olx'?'olx':'all';
  }
  if(!/^(?:тед[,! ]+)?(?:потърси|търси|намери|провери|събери|търся)\s/i.test(t) ||
    !/(?:апартамент|обяви|имоти)/i.test(t)||!/(?:собственик|собственици|без посредник)/i.test(t))return '';
  return /(?:olx|олх)/i.test(t)&&!/(?:всички|други|alo|bazar|imot[.i])/i.test(t)?'olx':'all';
}
export async function runDotSkill(text, ctx) {
  if (typeof text !== 'string') return null;
  const input = text.trim();
  const selection=ownerCommand(input);
  if(selection){
    if(ctx?.isOwner?.()===true)await ctx.open('owners',selection);
    return {};
  }
  if (!input.startsWith('/')) return null;
  const head = input.split(/\s/, 1)[0];
  const entry = definitions.find(([name]) => name === head.toLowerCase());
  if (!entry) return null;
  const [command, , , view] = entry;
  const arg = input.slice(head.length).trim().replace(/\s+/g, ' ');
  const current = () => ctx?.isOwner?.() === true;
  try {
    if (!current()) return {};
    if (arg && !['/задача', '/проект', '/напомни', '/работи'].includes(command)) {
      return {reply:'Изпрати само „' + command + '“, без допълнителен текст.'};
    }
    if (view) {
      if(command==='/работи' && arg.length>6000)return {reply:'Съкрати инструкцията до 6000 знака.'};
      await ctx.open(view,arg);
      return {};
    }
    switch (command) {
      case '/задача': {
        if (!arg) return {reply:'Напиши заглавие след командата, например „/задача Подготви оферта за огледа“.'};
        if (arg.length > 120) return {reply:'Съкрати заглавието до 120 знака и изпрати командата отново.'};
        const saved = await ctx.addTask({title:arg});
        if (!current()) return {};
        return {reply:saved === true
          ? 'Добавих задачата. Отвори /задачи, когато искаш да я изпълниш.'
          : 'Не получих потвърждение за записа. Провери /задачи, преди да опиташ пак.'};
      }
      case '/отчет': {
        const reply = report(ctx);
        return current() ? {reply} : {};
      }
      case '/проект':
        if (arg.length > 80) return {reply:'Съкрати името на проекта до 80 знака.'};
        await ctx.newProject(arg);
        break;
      case '/напомни':
        if (arg.length > 120) return {reply:'Съкрати текста на напомнянето до 120 знака.'};
        await ctx.remind(arg);
        break;
      case '/експорт':
        if (await ctx.exportTasks() === false && current()) return {reply:'Няма изтеглен файл. Провери списъка в /задачи.'};
        break;
    }
    return {};
  } catch {
    // Не изпращаме към чата вътрешни съобщения от хранилището или данни от стара сесия.
    try {
      if (!current()) return {};
    } catch { return {}; }
    return {reply:command === '/задача'
      ? 'Не получих потвърждение за записа. Провери /задачи, преди да опиташ пак.'
      : 'Не успях да изпълня командата. Опитай отново след малко.'};
  }
}
