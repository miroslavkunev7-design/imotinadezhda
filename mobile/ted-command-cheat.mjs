const groups = [
  [
    "obiavi",
    "Обяви",
    "▤",
    [
      [
        "/Listing",
        "Пише ново заглавие, описание и характеристики по потвърдени данни, без текст и телефон на собственик."
      ],
      [
        "/Headline",
        "Дава десет заглавия до 60 знака."
      ],
      [
        "/Translate",
        "Превежда обявата естествено на поисканите езици, без да променя факти."
      ],
      [
        "/RentAd",
        "Пише обява за наем с депозит, срок и условия за домашни любимци."
      ],
      [
        "/property-review",
        "Проверява потвърдените данни, цената, медията и актуалния статус. Връща списък с липси, без да качва нищо."
      ]
    ]
  ],
  [
    "video",
    "Видеа",
    "▷",
    [
      [
        "/property-video",
        "Подготвя сценарий и ред на кадрите за имотно видео 9:16. Без изрязване или зум; посочва липсващите кадри."
      ],
      [
        "/montira-video-edit",
        "Подготвя инструкции на български за монтаж по зададен текст: кадри, надписи, преходи и финал. Не монтира и не публикува автоматично."
      ],
      [
        "/Social",
        "Пише чернова за Instagram и сценарий за 20-секундно видео."
      ],
      [
        "/property-tiktok",
        "Подготвя TikTok чернова с подходящи хаштагове и предложения за разрешена за търговска употреба музика. Непотвърдените данни се отбелязват."
      ]
    ]
  ],
  [
    "snimki",
    "Снимки",
    "▧",
    [
      [
        "/PhotoOrder",
        "Избира корица, ред и надписи; пропуска кадри, които разкриват адрес или лични данни."
      ],
      [
        "/property-photo-check",
        "Преглежда кадрите за дубликати, фасади, разпознаваеми гледки през прозорец, точен адрес и документи. Не променя оригиналите."
      ]
    ]
  ],
  [
    "tarsene",
    "Търсене и сравнение",
    "⌕",
    [
      [
        "/property-search",
        "Подбира оферти по тип, район и бюджет; за външни оферти от собственик иска потвърден телефон и подходяща оригинална снимка."
      ],
      [
        "/Compare",
        "Сравнява два имота по плюсове, минуси и критерии на клиента."
      ],
      [
        "/Yield",
        "Смята брутна и нетна доходност, посочва разходи и граници на сметката."
      ]
    ]
  ],
  [
    "ogledi",
    "Клиенти и огледи",
    "◇",
    [
      [
        "/BuyerFAQ",
        "Подготвя 15 въпроса на купувача с отговори или отбелязани неизвестни."
      ],
      [
        "/Objections",
        "Подготвя отговори на осем типични възражения при сделка."
      ],
      [
        "/Viewing",
        "Прави маршрут за оглед и подсказки за разговор в помещенията."
      ],
      [
        "/FollowUp",
        "Пише имотни чернови след оглед: ден 0, 3 и 7. Не изпраща."
      ],
      [
        "/Pitch",
        "Пише кратка чернова за представяне на услугата към собственик. Не изпраща."
      ]
    ]
  ],
  [
    "dokumenti",
    "Документи",
    "▱",
    [
      [
        "/Checklist",
        "Подготвя приемо-предавателен списък за ключове, уреди и състояние."
      ]
    ]
  ],
  [
    "vizualizatsii",
    "Визуални концепции",
    "◈",
    [
      [
        "/RoomRedesign",
        "Виртуална концепция за обзавеждане със запазени стени, отвори и под."
      ],
      [
        "/NightShot",
        "Показва концептуално същата стая вечер с топло осветление."
      ],
      [
        "/ListingPhoto",
        "Подготвя светла и изправена концептуална снимка; не променя истински кадър за обява."
      ],
      [
        "/FloorPlan3D",
        "Прави обзаведена визуализация отгоре по 2D план, не технически чертеж."
      ],
      [
        "/Declutter",
        "Премахва визуалния безпорядък в концептуално копие, като запазва мебелите."
      ],
      [
        "/EmptyRoom",
        "Показва как би изглеждала стаята без мебели."
      ],
      [
        "/StyleSwap",
        "Предлага три концепции: скандинавска, модерна и класическа."
      ],
      [
        "/Daylight",
        "Симулира естествена дневна светлина без смяна на основните цветове."
      ],
      [
        "/Reuse",
        "Показва как помещението би изглеждало с друго предназначение."
      ],
      [
        "/arqtech-visualization",
        "Подготвя поредица от промптове за архитектурна концепция: скица, обем, рендер, материали, светлина и детайли. Не замества технически проект."
      ],
      [
        "/Renovate",
        "Създава визуализация след ремонт, обозначена като концепция."
      ]
    ]
  ]
];
const stylesheet = new URL('./ted-command-cheat.css', import.meta.url).href;
let styleReady;

function loadStyle() {
  if (!styleReady) styleReady = new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = stylesheet;
    link.onload = resolve;
    link.onerror = () => { link.remove(); styleReady = null; reject(new Error('Catalog styles unavailable')); };
    document.head.append(link);
  });
  return styleReady;
}

export function catalogRoute(section = '') {
  if (!section) return { overview: true };
  if (section === 'imoti') return { overview: false };
  const id = section.startsWith('imoti-') ? section.slice(6) : section;
  const aliases = new Map([['videa', 'video'], ['videos', 'video'], ['photos', 'snimki'], ['obqvi', 'obiavi']]);
  const normalized = aliases.get(id) || id;
  return groups.some(([key]) => key === normalized) ? { group: normalized } : { missing: true };
}

export async function openCatalog(section, { onDraft, focusTarget, isCurrent }) {
  await loadStyle();
  if (!isCurrent() || document.querySelector('.ted-cheat[open]')) return false;
  const state = catalogRoute(section);
  const dialog = document.createElement('dialog');
  dialog.className = 'ted-cheat';
  dialog.setAttribute('aria-labelledby', 'ted-cheat-title');
  function add(parent, tag, cls, value) {
    const element = document.createElement(tag);
    if (cls) element.className = cls;
    if (value) element.textContent = value;
    parent.append(element);
    return element;
  }
  function button(parent, cls, value, click) {
    const element = add(parent, 'button', cls, value);
    element.type = 'button';
    element.addEventListener('click', click);
    return element;
  }
  const cover = add(dialog, 'header', 'ted-cheat-cover');
  const close = button(cover, 'ted-cheat-close', '×', () => dialog.close());
  close.setAttribute('aria-label', 'Затвори картата');
  close.autofocus = true;
  add(cover, 'p', 'ted-cheat-brand', 'ТЕД CRM · ИМОТИ НАДЕЖДА');
  const title = add(cover, 'h2', '', 'Команди на Тед');
  title.id = 'ted-cheat-title';
  const subtitle = add(cover, 'p', 'ted-cheat-subtitle');
  const body = add(dialog, 'div', 'ted-cheat-body');
  function view(route) {
    body.replaceChildren();
    dialog.scrollTop = 0;
    subtitle.textContent = route.overview ? 'Библиотека с работни заявки' : 'Имоти' +
      (route.group ? ' / ' + groups.find(([id]) => id === route.group)[1] : '');
    if (route.overview || route.missing) {
      if (route.missing) add(body, 'p', 'ted-cheat-empty', 'Този раздел още не е наличен. Засега е включен само „Имоти“.');
      button(body, 'ted-cheat-category', '⌂  Имоти  ›', () => navigate({}));
      add(body, 'p', 'ted-cheat-note', 'За директен достъп: command-cheat-imoti');
      return;
    }
    const nav = add(body, 'nav', 'ted-cheat-nav');
    nav.setAttribute('aria-label', 'Раздели на картата');
    button(nav, '', 'Всички раздели', () => navigate({ overview: true }));
    if (route.group) button(nav, '', '← Имоти', () => navigate({}));
    if (!route.group) {
      const tiles = add(body, 'div', 'ted-cheat-tiles');
      for (const [id, label, icon, entries] of groups) {
        const tile = button(tiles, '', '', () => navigate({ group: id }));
        const symbol = add(tile, 'span', 'ted-cheat-symbol', icon);
        symbol.setAttribute('aria-hidden', 'true');
        add(tile, 'strong', '', label);
        add(tile, 'small', '', entries.length + (entries.length === 1 ? ' заявка' : ' заявки'));
      }
      add(body, 'p', 'ted-cheat-note', 'Отвори подраздел, за да видиш какво прави всяка заявка.');
    }
    add(body, 'p', 'ted-cheat-note', '„Подготви в чата“ попълва текста. Не го изпраща и не изпълнява действия.');
    for (const [id, label, icon, entries] of groups) {
      if (route.group && id !== route.group) continue;
      const group = add(body, 'details', 'ted-cheat-group');
      group.open = !!route.group;
      add(group, 'summary', '', icon + '  ' + label + ' (' + entries.length + ')');
      for (const [command, description] of entries) {
        const card = add(group, 'article', 'ted-cheat-entry');
        add(card, 'code', '', command);
        add(card, 'p', '', description);
        button(card, 'ted-cheat-draft', 'Подготви в чата', () => {
          if (!isCurrent()) return dialog.close();
          const concept = id === 'vizualizatsii' ? ' Обозначи резултата като концепция, не като снимка за обява.' : '';
          const prompt = 'Имоти Надежда • ' + label + ' • ' + command + '\n' +
            'Подготви следното: ' + description +
            concept + ' Работи само с потвърдени данни. Ако ти липсва имот, материал или критерий, попитай. ' +
            'Не публикувай, не качвай и не изпращай нищо.';
          dialog.close();
          onDraft(prompt);
        });
      }
    }
  }
  function navigate(route) {
    view(route);
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
  }
  let downOnBackdrop = false;
  dialog.addEventListener('pointerdown', e => { downOnBackdrop = e.target === dialog; });
  dialog.addEventListener('click', e => {
    if (downOnBackdrop && e.target === dialog) dialog.close();
    downOnBackdrop = false;
  });
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (isCurrent()) focusTarget.focus({ preventScroll: true });
  }, { once: true });
  view(state);
  document.body.append(dialog);
  try { dialog.showModal(); }
  catch (error) { dialog.remove(); throw error; }
  return true;
}
