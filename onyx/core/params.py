"""Parameters of a conversation: one message is read into a small JSON, the code checks and decides.

A cheap gate (a digit next to a unit word, or a short follow-up question in a conversation with a computed import)
says whether the message is read at all; when it stays shut, nothing here runs and the chat is as it was. The code reads
first and alone (core/plain_params); the local model is asked only for what the code cannot tell apart. The model's
answer is believed only where the code can check it: every number must stand in the message next to the word that
gives it its meaning, every text must be quoted from it, every label shown later comes from the code's own lists,
and the comparisons and the computation are done here, never by the model. Missing, broken or empty JSON changes
nothing, and nothing the model returns can raise.

The values are kept per topic (the car, the property, the loan), so that the flat's area never stands next to the
car's price.
"""

from __future__ import annotations

import asyncio
import logging
import math
import re
from datetime import date
from typing import Any, NamedTuple

from core.domain.import_intent import (
    _ADJECTIVES,
    _AMOUNT,
    _CODES,
    _MONEY,
    _PLACES,
    _SCALE,
    _SIGNS,
    _SITES,
    _WORDS,
    _cost_name,
    _money as money_of,
    _number,
    _stated,
    buyer_facts,
    import_arguments,
)
from core.domain.listings import match_make
from core.llm import MATERIAL, ask_json

log = logging.getLogger("onyx.params")

HISTORY_LIMIT = 40
# Моделът чете само началото: параметрите се казват в първите редове, а дълъг пастнат текст е материал.
MATERIAL_LIMIT = 1500
NUM_PREDICT = 250
# Толкова чака четенето; бавен модел не бива да задържа отговора заради параметрите.
READ_SECONDS = 40.0
FIRST_YEAR = 1950
# Доуточняващ въпрос при сметнат внос е кратък; по-дълго съобщение без мерна единица не се чете.
FOLLOW_UP_LIMIT = 120

# Първият ред е отличителен: тестовете познават подсказката по него.
PARAMS_PROMPT = """Ти четеш параметри от едно съобщение в разговор за имоти, коли и кредити.
Върни САМО един JSON обект, без markdown и без обяснения:
{"about": "car|property|loan|other", "changed": {...}, "not_a_parameter": ["..."]}
"about" е за какво е съобщението: car (колата от разговора), property (имот), loan (кредит) или other.
В "changed" влизат само стойности, които ТОВА съобщение казва като текущи параметри на това, за което се говори. Ключове:
price (цена на вещта), currency (EUR|USD|BGN|GBP|CHF|JPY), origin (държавата на колата, както е написана), months или
years (срок), interest_rate, percent, area_sqm, rooms, floor, city, year (година на производство), age_years, mileage_km
(пробег), engine_cc, power_kw, power_hp, repair, shipping, insurance, parts (разходи по вноса), cost_currency (валутата
на разхода, ако не е евро), deadline (ГГГГ-ММ-ДД).
Числата пиши като числа, точно както са в текста (80 000 евро -> 80000). Ключ без казана стойност изпусни или дай null.
Не отгатвай, не смятай и не превръщай валути. Не са параметри: минали разходи и сделки (платих, купихме, миналата
година), телефони, ЕГН, номера на обяви, модели (320d), екологичен клас Евро 5, разстояния, доходи, такси, данъци,
мита, вноски, наем, цени на квадрат или на месец, часове и дати на срещи, няколко оферти наведнъж, избор с „или“,
въпрос за смятане, валутен курс или друга валута („а в лева?“). Такива числа изброй с по една дума в "not_a_parameter", най-много 5 думи."""

ABOUT = ("car", "property", "loan", "other")
# Ключове, които са само на едно нещо, за каквото и да е прочетено съобщението.
_PROPERTY_ONLY = frozenset({"area_sqm", "rooms", "floor"})
_LOAN_ONLY = frozenset({"interest_rate"})
# Едно и също нещо, казано в друга мярка: новото измества старото, за да не си противоречат.
_SAME_THING = {"year": "age_years", "age_years": "year", "months": "years", "years": "months", "power_kw": "power_hp", "power_hp": "power_kw"}
KW_PER_HP = 0.7355
# Числови параметри и разумните им граници; извън тях стойността е сгрешено четене. Цена под 200 не е цена на кола,
# имот или кредит: това са номера, етажи и телефонни парчета.
_NUMBERS: dict[str, tuple[float, float]] = {
    "price": (200, 1e9), "interest_rate": (0, 100), "percent": (0, 100), "area_sqm": (1, 1e6), "mileage_km": (0, 3e6),
    "engine_cc": (50, 50000), "power_kw": (1, 5000), "power_hp": (1, 5000), "repair": (1, 1e8), "shipping": (1, 1e8),
    "insurance": (1, 1e8), "parts": (1, 1e8), "auction_fee": (1, 1e8),
}
_INTEGERS: dict[str, tuple[int, int]] = {"months": (1, 600), "years": (1, 60), "age_years": (1, 80), "rooms": (1, 50), "floor": (0, 150)}
_TEXTS = ("currency", "cost_currency", "origin", "city", "deadline", "date", "year")
_TEXT_LIMIT = 60
_NUMBER_TEXT_LIMIT = 24
_LIST_LIMIT = 5

# Цифра и дума за мерна единица или валута: само тогава моделът се пита. „Евро 5“ също минава през портата: моделът
# казва, че не е валута, а кодът не приема валута без сума до нея.
_DIGIT = re.compile(r"\d")
_UNIT_WORDS = (
    r"евро|€|\bлв\b|\bлв\.|\bлева?\b|долар|\$|\busd\b|\beur\b|\bbgn\b|паунд|франк|йен|%|процент|кв\.?\s?м|м2|м²|квадрат"
    r"|месец|мес\.|годин|\bг\.|стаи|стая|стаен|етаж|\bкм\b|километ|куб|к\.\s?с\.|\bкс\b|\bkw\b|квт|вноск|лихв"
)
# Единицата стои до цифрата (най-много дума-две между тях), а не някъде в същото съобщение.
_UNIT = re.compile(rf"\d[^\n,;!?]{{0,12}}?(?:{_UNIT_WORDS})|(?:{_UNIT_WORDS})[^\n\d,;!?]{{0,12}}\d", re.IGNORECASE)
# Кратък доуточняващ въпрос: „а ако е 37 200?“, „а от Германия?“, „ако я купя на фирма?“, „колко от Япония?“.
# Изречение без въпрос („Европа е голяма“, „Имам фирма за ремонти“) не е промяна по колата.
_FOLLOW_UP = re.compile(
    r"^\s*(?:(?:а|ами|и|или|пък)\s+)?ако(?!\w)|^\s*(?:а|ами|и|или|пък)\s+(?:за|от|в|във|с|със|на|при|до|без|като)(?!\w)"
    r"|^\s*(?:а|ами|и|или|пък|колко|какво)(?!\w)[^\n]*\?",
    re.IGNORECASE,
)
# „Нека е в Севлиево“, „Всъщност тристаен“: промяна, казана без въпрос.
_LET_IT_BE = re.compile(r"^\s*(?:нека\s+(?:да\s+)?(?:(?:е|бъде)\s+)?|(?:всъщност|по-добре|по-скоро)\s+(?:да\s+(?:е|бъде)\s+)?)(?:в(?:ъв)?|край|квартал|\w+ста(?:ен|йн)\w*)(?!\w)", re.IGNORECASE)
# „До 60 хиляди“, „Нека е под 80 000“ след търсене на имот: нова граница за цената и без дума „евро“.
_NEW_LIMIT = re.compile(r"^\s*(?:(?:а|ами|или|всъщност|нека)\s+(?:да\s+)?(?:е|бъде)?\s*)?(?:до|под|над|поне|максимум|макс\.?)\s+(?:\d{2,3}[ .]?\d{3}|\d+\s*(?:хил|к(?!\w)|k(?!\w)))", re.IGNORECASE)
# Въпрос без такова начало („Струва ли си 9 000?“) се чете само с число като цена, не с „10:30“ или „2 огледа“.
_BIG_NUMBER = re.compile(r"\d{3}|\d\s*(?:хил|к(?!\w)|k(?!\w))", re.IGNORECASE)
_CLOCK = re.compile(r"(?<!\d)\d{1,2}:\d{2}(?!\d)")
# „А в 10 ч. става ли?“, „А за 3 дни?“, „И за 2 коли?“: час, дни и бройка, не нова стойност.
_SMALL_COUNT = re.compile(
    r"(?<![\d.,])\d{1,2}\s*(?:ч\.?|час\w*|мин\w*|дни|дена|ден|седмици?|коли|имота|апартамента|оферти|огледа|клиенти?|човека|души|пъти|неща|въпроса)(?!\w)",
    re.IGNORECASE,
)
# „Транспортът няма да е 1500, а 2200 евро“: новата сума носи етикета на старата, старата вече не важи.
_CORRECTED = re.compile(r"(?P<said>[^.,;!?\n]*?)(?<!\w)(?:няма\s+да|не)\s+(?:[^\W\d]+\s+){0,3}[^\w\n.,;!?]*\d[^,;!?\n]*,\s*(?:а|ами|но)\s+(?:(?:е|са|около|само)\s+)?$", re.IGNORECASE)
_DENIED = re.compile(r"(?<!\w)(?:не|няма\s+да)\s+(?:(?:е|са|бъде|струва|иска|искат|около)\s+){0,2}[^\w\n.;!?]*$", re.IGNORECASE)
# „За 2 години и 6 месеца“, „5 години и половина“ са един срок.
_LONG_TERM = re.compile(r"(?<![\d.,])(?P<years>\d{1,2})\s*(?:год\w*|г\.)\s*(?:и\s+)?(?:(?P<months>\d{1,2})\s*мес\w*|(?P<half>половина)(?!\w))", re.IGNORECASE)
# „ремонт 3000“, „цена 9 000“: името на параметъра до числото е промяна и без въпрос.
_NAMED_NUMBER = re.compile(
    r"(?<!\w)(?:цен|ремонт|поправк|транспорт|превоз|доставк|навло|застраховк|части|пробег)\w*(?:[^\w\n.;!?]+\w+){0,2}[^\w\n.;!?]+\d", re.IGNORECASE
)
# При вече сметнат внос: думи за държава или купувач във въпроса също са промяна по колата. Валутата не е: „а в лева?“
# пита за същата сума в друга валута, а таблицата на калкулатора вече я има.
_CAR_CHANGE = re.compile(
    rf"(?<!\w)(?:{'|'.join(pattern for _, pattern in _PLACES)}|{'|'.join(pattern for _, pattern in _ADJECTIVES)}"
    r"|фирма\w*|частно\s+лице|физическо\s+лице)(?!\w)",
    re.IGNORECASE,
)
# При запомнен имот: „А в Младост?“ и „А тристаен?“ сменят квартала и стаите без нито една цифра.
_PROPERTY_CHANGE = re.compile(r"(?<!\w)(?:в|във|край|квартал|кв\.)\s+[А-Я][а-я]+|(?<!\w)(?i:(?:едно|дву|три|четири|пет)ста(?:ен|йн))\w*")
_URL = re.compile(r"https?://\S+")
# Число без водеща нула: „0888“ е телефон, не осемстотин осемдесет и осем.
# Нито „№2345678“, „E220“ и „320d“, нито „150 к“ от „150 к.с.“.
_NUMBER_FORMS = re.compile(
    rf"(?<![^\W\d_])(?<!№)(?<!№\s)(?<!#)(?!0\d)(?P<n>{_AMOUNT})(?!(?:[a-ce-jl-z]|d|tdi|tsi|cdi|hdi|dci)(?!\w))\s*(?P<k>{_SCALE}(?!\s*\.?\s*с(?!\w)))?",
    re.IGNORECASE,
)
# Телефон: започва с 0 или с код на държава и е няколко групи цифри. Нито една от тях не е число за параметър.
_PHONE = re.compile(r"(?<![\d.,])(?:\+\d{1,3}[ -]?\d{1,3}|0\d{1,3})(?:[ -]?\d{2,4}){2,4}(?!\d)")
_PLAIN_NUMBER = re.compile(r"\d[\d .,'\u00a0]*")
# „а в долари?“: валута без сума до нея. „на Евро 5“ е екологична категория.
_ONLY_CURRENCY = re.compile(
    r"\b(?:в|във|на|към)\s+(?P<word>долар(?:а|и|ите)?|евро|лева?|лв\.?|паунд(?:а|и|ите)?|франк(?:а|ове|овете)?|йен(?:а|и|ите)?)(?!\w)(?!\s*\d)",
    re.IGNORECASE,
)
# Купувач частно лице, казано изрично: връща купувача от фирма обратно. „От частно лице“ е продавачът.
_PRIVATE = re.compile(r"(?<!от )\b(?:частно|физическо)\s+лице\b", re.IGNORECASE)
_NO_COMPANY = re.compile(r"\b(?:не|без)\s+(?:е\s+|съм\s+|сме\s+)?(?:на|през|като|за)?\s*фирма\w*", re.IGNORECASE)
# Числа с думи: „тристаен“ е 3 стаи, „партер“ е етаж 0, „на две години“ е 2. Цели думи, за да не е „петък“ пет.
# Третият член е значението, когато думата го носи сама („двустаен“ са стаи), иначе None и съседите решават.
_WORD_NUMBERS: tuple[tuple[str, int, str | None], ...] = (
    (r"едностаен|едностайн\w*|гарсониер\w*", 1, "rooms"), (r"двустаен|двустайн\w*", 2, "rooms"), (r"тристаен|тристайн\w*", 3, "rooms"),
    (r"четиристаен|четиристайн\w*", 4, "rooms"), (r"петстаен|петстайн\w*", 5, "rooms"), (r"партер\w*", 0, "floor"),
    (r"първи|един|една|едно", 1, None), (r"втори|две|два", 2, None), (r"трети|три", 3, None), (r"четвърти|четири", 4, None),
    (r"пети|пет", 5, None), (r"шести|шест", 6, None), (r"седми|седем", 7, None), (r"осми|осем", 8, None), (r"девети|девет", 9, None),
    (r"десети|десет", 10, None), (r"дванадесет|дванайсет", 12, None),
)
_MONTH_NAMES = ("януари", "февруари", "март", "април", "май", "юни", "юли", "август", "септември", "октомври", "ноември", "декември")
_CITIES = (
    "София", "Пловдив", "Варна", "Бургас", "Русе", "Стара Загора", "Плевен", "Габрово", "Велико Търново", "Севлиево", "Трявна",
    "Дряново", "Шумен", "Сливен", "Добрич", "Хасково", "Пазарджик", "Благоевград", "Враца", "Видин", "Монтана", "Ловеч",
    "Търговище", "Разград", "Силистра", "Кюстендил", "Перник", "Ямбол", "Кърджали", "Смолян", "Троян", "Казанлък", "Асеновград",
    "Димитровград", "Горна Оряховица", "Несебър", "Созопол", "Банско", "Сандански", "Карлово", "Свищов", "Ботевград", "Самоков",
)
# Име на град: само букви, интервал и тире, от 3 до 40 знака, на един ред.
_CITY_SHAPE = re.compile(r"[^\W\d_]+(?:[ -][^\W\d_]+)*")
_DEADLINE = re.compile(r"(?<!\w)(?:срок\w*|до|най-?късно|преди|крайн\w+)(?!\w)(?:[^\w\n.;!?]+\w+){0,3}[^\w\n;!?]*$", re.IGNORECASE)
_NOT_A_DAY = re.compile(r"\s*(?:%|хил|км(?!\w)|кв|м2|м²|л(?!\w)|лит|куб)", re.IGNORECASE)
PARAMS_PREFIX = "Параметри от разговора:"

# Параметрите на колата, с които калкулаторът смята наново.
IMPORT_TRIGGERS = frozenset(
    {"price", "currency", "origin", "mileage_km", "year", "age_years", "repair", "shipping", "insurance", "parts", "auction_fee", "power_kw", "power_hp"}
)
# Каквото има само кола: при друга тема такъв ключ е сгрешено четене.
_CAR_ONLY = IMPORT_TRIGGERS - {"price", "currency", "year"} | {"engine_cc"}
# Фактите за купувача и документите от думите на човека (детерминиран код): числата идват само от прочетения JSON.
_ONE_CAR = frozenset({"mileage_km", "vehicle_age_years", "power_kw", "fuel", "new_vehicle", "repair", "parts", "cost_currencies"})
_BUYER_FACTS = frozenset({"buyer", "new_vehicle", "eur1", "fta", "margin_scheme"})

# Всяка дума, която човекът вижда в подсказката, е от тези списъци; свободен текст на модела не стига дотам.
LABELS = {
    "price": "цена", "currency": "валута", "months": "срок", "years": "срок", "interest_rate": "лихва", "percent": "процент",
    "area_sqm": "площ", "rooms": "стаи", "floor": "етаж", "year": "година на производство", "age_years": "възраст",
    "mileage_km": "пробег", "engine_cc": "двигател", "power_kw": "мощност", "power_hp": "мощност", "origin": "държава",
    "city": "град", "deadline": "срок до", "date": "дата", "repair": "ремонт", "shipping": "транспорт", "insurance": "застраховка",
    "parts": "части", "auction_fee": "такса на търга",
}
_CURRENCY_NAMES = {
    "EUR": "евро", "BGN": "лв.", "USD": "долара", "GBP": "паунда", "CHF": "франка", "JPY": "йени", "CAD": "канадски долара",
    "AED": "дирхама", "KRW": "вона", "만원": "по 10 хил. вона",
}
_COUNTRIES = {
    "usa": "САЩ", "korea": "Корея", "ch": "Швейцария", "canada": "Канада", "uae": "ОАЕ", "japan": "Япония", "uk": "Великобритания",
    "germany": "Германия", "eu": "ЕС", "bg": "България",
}
_COSTS = ("repair", "parts", "auction_fee", "insurance", "shipping")


# ------------------------------------------------------------------ where a number stands and what it means


class _Meaning(NamedTuple):
    """What must stand next to a number for it to be this parameter: a unit right after it, the parameter's own
    word within `gap` words before it, or a lead word („от“, „за“) right before it when nothing else claims it.
    A `paired` unit („години“ is a term and an age alike) counts only together with a word before. `not_after` and
    `not_before` are the words that make the same number something else („6 месеца гаранция“, „на 20 км от София“);
    `alien` words anywhere in the clause before it do the same („сградата е от 1998 г.“)."""

    after: str | None = None
    before: str | None = None
    lead: str | None = None
    gap: int = 3
    paired: str | None = None
    not_after: str | None = None
    not_before: str | None = None
    alien: str | None = None


# „1600 Евро 5“: след числото стои екологична категория, не валута.
_CURRENCY_AFTER = rf"(?!евро\s*[1-7](?!\w))(?:{_SIGNS}|{_WORDS})"
_CURRENCY_BEFORE = r"[$€£¥₩]|us\$|usd|eur|chf|bgn|gbp|лв\.?"
_COST_WORDS = {
    "repair": r"ремонт\w*|поправк\w*", "shipping": r"транспорт\w*|кораб\w*|превоз\w*|доставк\w*|навло\w*",
    "insurance": r"застраховк\w*", "parts": r"части(?:те)?", "auction_fee": r"такс\w*\s+(?:на|за)\s+търга",
}
_COST_LABELS = "|".join(_COST_WORDS.values())
_DUTIES = r"мито\w*|ддс|данъ\w*|такс(?:а|и|ата|ите)"
# Пари, които не са цената на вещта, колкото и ясно да стоят до сумата.
_OTHER_MONEY = (
    r"наем(?:а|ът|и|ите)?|заплат\w*|доход\w*|вноск\w*|депозит\w*|капаро\w*|комисион\w*|хонорар\w*|глоб\w*|самоучасти\w*|отстъпк\w*"
    r"|нотариус\w*|оценка\w*|регистраци\w*|взима\w*|имам(?:е)?|разполагам\w*|спест\w*"
)
_PRICE_WORD = r"цен\w*|струва\w*|бюджет\w*"
_ORDINAL = r"(?:-?\s*(?:ви|ри|ти|ми|и)(?!\w))"
_BUILDING = r"сград\w*|постро\w*|строител\w*|блок\w*|къщ\w*|апартамент\w*|имот\w*|жилищ\w*|саниран\w*|роден\w*|фирмата|завърш\w*"
_PERSON = r"жена|жената|мъж|мъжът|син|синът|дъщеря|дъщерята|дете|детето|баща|майка|клиент\w*|човек\w*"
_NOT_A_TERM = r"\s*(?:гаранци\w*|наем\w*|по-?късно|преди)"
_SINCE = r"(?:след|преди|последн\w*|всеки|на\s+всеки|гаранци\w*(?:\s+(?:от|за))?)\s*$"
_MEANING: dict[str, _Meaning] = {
    "months": _Meaning(
        after=r"месец\w*|мес\.?(?!\w)|вноск\w*", before=r"срок\w*|период\w*|кредит\w*|лизинг\w*|разсрочк\w*", lead=r"за|на", gap=2,
        not_after=_NOT_A_TERM, not_before=_SINCE,
    ),
    "years": _Meaning(
        paired=r"годин\w*|г\.(?!\w)|г(?!\w)", before=r"срок\w*|период\w*|кредит\w*|ипотек\w*|изплащан\w*|лизинг\w*", lead=r"за|от|до", gap=2,
        not_after=_NOT_A_TERM, not_before=_SINCE,
    ),
    "age_years": _Meaning(
        after=r"-?\s*годишн\w*", paired=r"годин\w*", before=r"възраст\w*|стар\w*", lead=r"на", gap=2,
        not_before=r"за\s*$", alien=rf"{_BUILDING}|{_PERSON}",
    ),
    "area_sqm": _Meaning(after=r"кв\.?\s?м\w*|м2|м²|квадрат\w*", before=r"площ\w*|квадратур\w*|рзп", gap=2),
    "rooms": _Meaning(after=r"ста[яи](?!\w)|-?\s*стаен\w*"),
    # „на 6 етажа“ и „6-етажна“ са височината на сградата.
    "floor": _Meaning(after=rf"{_ORDINAL}?\s*етаж(?!\w)", lead=r"етаж(?:а|ът)?|ет\.?"),
    "year": _Meaning(
        after=r"г\.?(?!\w)|год\w*|-?\s*(?:та|ма)(?!\w)", before=r"произв\w*|модел\w*|година\w*|випуск\w*|регистр\w*", lead=r"от|е|са|до|след|преди", gap=2,
        not_before=rf"(?:{'|'.join(_MONTH_NAMES)})\s*$", alien=_BUILDING,
    ),
    "mileage_km": _Meaning(
        after=r"км(?!\w)|километ\w*", before=r"пробег\w*|изминал\w*|навърт\w*",
        not_after=r"\s*(?:/|(?:от|до|път|разстояни\w*|в\s+час|на\s+час)(?!\w))", not_before=r"(?:л|литра)\s*(?:/|на)\s*$",
    ),
    "engine_cc": _Meaning(after=r"куб\w*|cc(?!\w)|ccm|см3|см³|кубик\w*", before=r"двигател\w*|обем\w*|кубатур\w*", gap=2),
    "power_kw": _Meaning(after=r"kw(?!\w)|квт|киловат\w*"),
    "power_hp": _Meaning(after=r"к\.?\s?с\.?(?!\w)|кс(?!\w)|hp(?!\w)|конски\w*"),
}
# Думи на друг параметър между етикета и числото: „ремонт и цена 12000“ е цена, не ремонт.
_ANY_LABEL = re.compile(
    rf"(?<!\w)(?:{_PRICE_WORD}|{_COST_LABELS}|{_DUTIES}|{_OTHER_MONEY}|пробег\w*|срок\w*|лихв\w*|площ\w*|етаж\w*|двигател\w*|кредит\w*|обяв\w*|оферт\w*|номер\w*)(?!\w)"
    r"|\d",
    re.IGNORECASE,
)
# След голо число (без единица) идва край, знак или служебна дума; „за 1200 клиенти“ и „за 2 коли“ броят нещо друго.
_FOLLOWER = re.compile(
    r"\s*(?:$|[\n,.;!?)–-]|(?:и|а|или|за|с|със|от|до|ли|на|при|вместо|общо|най|колко|как|какво|ще|не|ми|плюс|без|цена|в|във|е|са|излиза|става"
    r"|струва|сега|вече|нали|примерно|около|горе|някъде|максимум|после|ако)(?!\w))",
    re.IGNORECASE,
)
_PERCENT_AFTER = r"\s*(?:%|процент\w*|на\s+сто|пункт\w*)"
_INTEREST_AFTER = re.compile(rf"{_PERCENT_AFTER}\s*(?:(?:годишн\w*|фиксиран\w*|променлив\w*|плаващ\w*)\s+)?лихв", re.IGNORECASE)
_INTEREST_BEFORE = re.compile(r"(?<!\w)лихв\w*(?:[^\w\n.;!?]+[^\W\d]+){0,2}[^\w\n.;!?]*$", re.IGNORECASE)
# Процент без дума „лихва“ в съобщението („а при 4,5%?“) е лихва само след „при“, „на“ или „е“ и без друго име след него.
_BARE_INTEREST = re.compile(r"(?<!\w)(?:при|на|е)\s*$", re.IGNORECASE)
_BARE_PERCENT = re.compile(rf"{_PERCENT_AFTER}\s*(?:$|[\n,.;!?)]|(?:за|и|вместо|колко|как|каква|какво|ще|годишно)(?!\w))", re.IGNORECASE)
_PERCENT_OWNER = re.compile(r"(?<!\w)(?:ддс|доходност\w*|комисион\w*|такс\w*|отстъпк\w*|самоучасти\w*|финансиран\w*|буфер\w*)(?!\w)", re.IGNORECASE)

# Сума, след която стои квадрат, месец, наем, налог или друга валута („20 000 евро в лева“), не е цената на вещта.
_NOT_A_PRICE = re.compile(
    rf"\s*(?:/|на)\s*(?:кв|м2|м²|месец|мес\b|ден|час|годин|год)|\s*(?:за\s+)?(?:{_OTHER_MONEY}|{_DUTIES})(?!\w)"
    r"|\s*(?:в|във|към)\s+(?:долар|евро|лев|паунд|франк|йен)|\s*(?:или|[-–])\s*\d|\s*(?:по-|отгоре|надолу|нагоре)",
    re.IGNORECASE,
)
# „15% от 12 000“, „цената с 5 000 надолу“, „80 000 или 100 000“: част, разлика или избор, не цена.
_NOT_PRICE_BEFORE = re.compile(r"(?:%|процента|на\s+сто)\s*от\s*$|(?<!\w)с(?:ъс)?\s*$|\d[^\d\n]{0,12}(?:или|[-–])\s*$", re.IGNORECASE)
_PRICE_NAMED = re.compile(rf"(?<!\w)(?:{_PRICE_WORD})(?!\w)\W*(?:(?:ще\s+)?(?:е|бъде|около|към)\W*){{0,2}}$", re.IGNORECASE)
_PRICE_BEFORE = re.compile(r"(?<!\w)(?:купя|купим|взема|вземем|платя|платим|дам|дадем)(?:[^\w\n.;!?]+[^\W\d]+){0,2}[^\w\n.;!?]*$", re.IGNORECASE)
_PRICE_LEAD = re.compile(r"(?<!\w)(?:е|са|за|към|около|до|под|по|от)[^\w\n.;!?]*$", re.IGNORECASE)
_MONEY_LABEL = re.compile(rf"(?<!\w)(?:(?P<price>{_PRICE_WORD})|(?P<duty>{_DUTIES})|(?P<other>{_OTHER_MONEY}))(?!\w)", re.IGNORECASE)
_NOT_MONEY = re.compile(r"(?<!\w)(?:пробег|срок|лихв|площ|етаж|двигател|мощност|годин|обяв|оферт|номер|курс)\w*[^\d]*$", re.IGNORECASE)
_DUTY_BASE = re.compile(r"(?<!\w)(?:за|при|на|от|ако)[^\w\n]*$", re.IGNORECASE)
_WITH_OR_WITHOUT = re.compile(r"(?<!\w)(?:без|с|със|вкл\.?|включително)\s*$", re.IGNORECASE)
_DISTANCE = re.compile(
    r"(?<!\w)(?i:разстояни\w*|колко\s+километ\w*|пътува\w*)(?!\w)|(?<!\w)от\s+[А-Я]\w+\s+до\s+[А-Я]\w+"
)
# Единица, която значи друго: число пред нея не е цена, срок или пробег, каквото и да казва моделът. Редно
# числително („3-ти“) също: то е етаж или година, не площ.
_OTHER_UNIT = re.compile(
    r"\s*(?:-\s*(?:ти|ви|ри|ми|та|то|ия|ият)(?!\w)|%|процент\w*|на\s+сто|кв\.?\s?м|м2|м²|квадрат\w*|км(?!\w)|километ\w*|куб\w*|kw(?!\w)|квт|к\.?\s?с\.(?!\w)|кс(?!\w)|hp(?!\w)"
    r"|месец\w*|мес\.(?!\w)|вноск\w*|годин\w*|годишн\w*|г\.(?!\w)|г(?!\w)|ста[яи](?!\w)|стаен\w*|етаж\w*|ч\.(?!\w)|ч(?!\w)|час\w*|мин\.?(?!\w)|минут\w*"
    r"|дни(?!\w)|ден(?!\w)|седмиц\w*)",
    re.IGNORECASE,
)
_CURRENCY_NEXT = re.compile(rf"\s*(?:{_CURRENCY_AFTER})", re.IGNORECASE)
_CURRENCY_LAST = re.compile(rf"(?:{_CURRENCY_BEFORE})\s*$", re.IGNORECASE)
_NEXT_COST = re.compile(rf"\s*(?:за\s+)?(?:{_COST_LABELS})\s*(?:е|ще\s+е|около|от|за|към)?\s*[:=]?\s*\d", re.IGNORECASE)
_BEFORE_WINDOW = 60
_AFTER_WINDOW = 30


class Place(NamedTuple):
    """A number as it stands in the text: its value, its span and, for a word like „двустаен“, the meaning it carries."""

    value: float
    start: int
    end: int
    meaning: str | None


# ------------------------------------------------------------------ the gate


def gate(message: str, state: dict[str, Any] | None) -> bool:
    """Whether this message is read for parameters at all. Looks only at the part the model would be given.

    A digit next to a unit or currency word opens it. With a computed import in the conversation it is opened as well
    by a cost or price named next to a number („ремонт 3000“) and by a short follow-up question („а ако е 37 200?“,
    „а от Германия?“, „ако я купя на фирма?“) with a number or a country or buyer word. A bare digit in a statement, a
    clock time or a small count, a verb like „струва“ alone, another currency („а в лева?“) or a country in a sentence
    without a question does not.

    An open gate costs nothing by itself: the code reads first (core/plain_params), and on the battery of ordinary
    agency sentences in the tests it never needs the model.
    """
    text = material(message)
    if _UNIT.search(text):
        return True
    if by_topic(state).get("property") and len(text) <= FOLLOW_UP_LIMIT and (_FOLLOW_UP.search(text) or _LET_IT_BE.match(text)) and _PROPERTY_CHANGE.search(text):
        return True
    if by_topic(state).get("property") and len(text) <= FOLLOW_UP_LIMIT and _NEW_LIMIT.match(text):
        return True
    if not (state or {}).get("import"):
        return False
    if len(text) > FOLLOW_UP_LIMIT:
        return False
    short = _PHONE.sub(" ", _SMALL_COUNT.sub(" ", _CLOCK.sub(" ", text)))
    if _NAMED_NUMBER.search(short):
        return True
    if _FOLLOW_UP.search(short):
        return bool(_DIGIT.search(short) or _CAR_CHANGE.search(short))
    return "?" in short and bool(_BIG_NUMBER.search(short))


def direct_import(message: str) -> dict[str, Any] | None:
    """A full import question answered by code alone: the calculator's arguments, with no model reading needed."""
    text = message or ""
    return None if _URL.search(text) else import_arguments(text)


# ------------------------------------------------------------------ the model reads


def material(message: str) -> str:
    """What the model is given: the message without links, cut to its first lines."""
    return re.sub(r" {2,}", " ", _URL.sub(" ", message or "")).strip()[:MATERIAL_LIMIT]


async def read_parameters(
    llm: Any, message: str, state: dict[str, Any] | None, model: str | None = None, today: date | None = None
) -> dict[str, Any] | None:
    """One model call: the message, today's date and the current parameters in, a checked {"about", "changed"} out.

    None when the model fails, answers no JSON or JSON of the wrong shape. The checking runs inside the same guard
    as the call: a failure here never reaches the person.
    """
    today = today or date.today()
    text = material(message)
    groups = by_topic(state)
    values = groups.get("car") or {}
    try:
        current = [f"{topic_name(topic, state)}: {', '.join(parts)}" for topic in ABOUT if (parts := _parts(groups.get(topic) or {}, topic))]
        messages = [
            {"role": "system", "content": PARAMS_PROMPT},
            {
                "role": "user",
                "content": f"Днес е {today.isoformat()}. Текущи параметри: {'; '.join(current) if current else 'няма'}.\n{MATERIAL} Съобщение:\n{text}",
            },
        ]
        data = await asyncio.wait_for(ask_json(llm, messages, model, num_predict=NUM_PREDICT), READ_SECONDS)
        return validate(data, text, today, values.get("currency"))
    except Exception:  # noqa: BLE001 - четенето на параметри не бива да спре отговора
        log.exception("параметрите не се прочетоха")
        return None


def validate(data: Any, text: str, today: date | None = None, known_currency: str | None = None) -> dict[str, Any] | None:
    """The model's JSON, kept only where the code can check it against the text it was given.

    Unknown keys, wrong types, numbers that stand nowhere in the text or not next to their meaning, and texts that
    are not quoted from it are dropped. The currency is the one written at the number itself. `known_currency` is
    the conversation's: a model that repeats it by a bare number has said nothing new. None when the whole answer
    is unusable.
    """
    if not isinstance(data, dict) or not isinstance(data.get("changed"), dict):
        return None
    about = data.get("about")
    if about not in ABOUT:
        return None
    today = today or date.today()
    places = number_places(text)
    changed: dict[str, Any] = {}
    for key, value in data["changed"].items():
        if value is None or not isinstance(key, str):
            continue
        checked = _check(key, value, text, places, today)
        if checked is not None:
            changed[key] = checked
    _settle_currency(data["changed"], changed, text, places, known_currency)
    _settle_term(changed, text)
    noise = data.get("not_a_parameter")
    listed = [item for item in noise if isinstance(item, str) and len(item) <= 40][:_LIST_LIMIT] if isinstance(noise, list) else []
    return {"about": about, "changed": changed, "not_a_parameter": listed}


def accepted_changes(reading: dict[str, Any] | None, state: dict[str, Any] | None) -> dict[str, dict[str, Any]]:
    """The reading's changes per topic, as they enter the conversation's values.

    A parameter only a car has (country, mileage, costs …) is taken only from a message about the car: what the prompt
    shows as the car's is then always what the calculator used. The area and the rooms are the property's and the rate
    is the loan's, whatever the message was mainly about. A reading by the code names the topics itself.
    """
    if (reading or {}).get("topics") is not None:
        return {topic: dict(values) for topic, values in reading["topics"].items() if values}
    about = (reading or {}).get("about") or "other"
    changed = dict((reading or {}).get("changed") or {})
    topics: dict[str, dict[str, Any]] = {}
    for key, value in changed.items():
        if key in _CAR_ONLY or key.endswith("_currency"):
            topic = "car" if about == "car" else ""
        elif key in _PROPERTY_ONLY:
            topic = "property"
        elif key in _LOAN_ONLY or key in {"months", "years"} and "interest_rate" in changed:
            topic = "loan"
        else:
            topic = about
        if topic:
            topics.setdefault(topic, {})[key] = value
    return topics


def _settle_term(changed: dict[str, Any], text: str) -> None:
    """„За 2 години и 6 месеца“ is one term of 30 months, whichever of the two numbers was read."""
    term = _LONG_TERM.search(text) if {"months", "years"} & changed.keys() else None
    if term:
        changed.pop("years", None)
        changed["months"] = int(term["years"]) * 12 + (int(term["months"]) if term["months"] else 6)


def _settle_currency(said: dict[str, Any], changed: dict[str, Any], text: str, places: list[Place], known: str | None) -> None:
    """Every amount gets the currency written at it in the text, whatever slot the model used for it.

    A price whose stated currency the text contradicts is dropped whole. A currency with no amount changes nothing:
    „а в лева?“ asks for the same sum in another currency.
    """
    codes = _currency_codes(text)
    currency = changed.pop("currency", None)
    claimed = said.get("currency") is not None
    if "price" in changed:
        written = {codes.get(place.start) for place in places if place.value == changed["price"] and _is_price(place, text)}
        if written == {None}:
            # Голо число: важи валутата, която моделът е прочел другаде в текста, или досегашната.
            if currency:
                changed["currency"] = currency
            elif claimed and (known is None or _currency(str(said["currency"])[:_TEXT_LIMIT]) != known):
                changed.pop("price")
        else:
            written.discard(None)
            if currency in written:
                changed["currency"] = currency
            elif len(written) == 1 and not claimed:
                changed["currency"] = written.pop()
            else:
                changed.pop("price")
    # Без казана валута разходът е в евро, както го смята и калкулаторът, за да не остане старото „лева“ по новото число.
    spoken = changed.pop("cost_currency", None) if not codes else None
    changed.pop("cost_currency", None)
    for name in _COSTS:
        if name in changed:
            written = {codes.get(place.start) for place in places if place.value == changed[name] and _is_cost(name, place, text)} - {None}
            changed[f"{name}_currency"] = min(written) if written else spoken or "EUR"


def _currency_codes(text: str) -> dict[int, str]:
    """Where each amount with a currency starts, and the currency. „1600 Евро 5“ is an emission class."""
    codes: dict[int, str] = {}
    for match in _MONEY.finditer(text):
        start = match.start("a") if match["a"] else match.start("b")
        if match["word"] and not _CURRENCY_NEXT.match(text, match.start("word")):
            continue
        codes[start] = money_of(match)[1]
    return codes


def number_places(text: str) -> list[Place]:
    """Every number the text holds, where it stands and in every form it can be read: „80 000“, „80000“, „80.000“
    and „80 хил.“ are 80000. Phone numbers, numbers with a leading zero, models and advert numbers are left out."""
    places: list[Place] = []
    phones = [match.span() for match in _PHONE.finditer(text)]
    for match in _NUMBER_FORMS.finditer(text):
        if any(start <= match.start() < end for start, end in phones):
            continue
        try:
            plain = _number(match["n"], None)
            scaled = _number(match["n"], match["k"]) if match["k"] else None
        except (ValueError, OverflowError):
            continue
        places.append(Place(plain, match.start(), match.end("n"), None))
        if scaled is not None:
            places.append(Place(scaled, match.start(), match.end(), None))
    for pattern, value, meaning in _WORD_NUMBERS:
        for match in re.finditer(rf"(?<!\w)(?:{pattern})(?!\w)", text, re.IGNORECASE):
            places.append(Place(float(value), match.start(), match.end(), meaning))
    return places


def grounded_numbers(text: str) -> set[float]:
    """The values of number_places, for a quick „does this number stand in the text at all“."""
    return {place.value for place in number_places(text)}


def _as_number(value: Any) -> float | None:
    """A finite float from the model's number or numeric text; None for anything else, never an exception."""
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        try:
            number = float(value)
        except (OverflowError, ValueError):
            return None
    elif isinstance(value, str) and len(value) <= _NUMBER_TEXT_LIMIT and _PLAIN_NUMBER.fullmatch(value.strip()):
        try:
            number = _number(value.strip(), None)
        except (ValueError, OverflowError):
            return None
    else:
        return None
    return number if math.isfinite(number) else None


def _grounded(key: str, value: float, text: str, places: list[Place]) -> bool:
    """The number stands in the text next to the word that gives it this meaning.

    „150 000 км“ is a mileage and not a price, „на 3 години“ is an age and not a term, „0888 123 456“ is nobody's
    price: a number the model put in the wrong slot does not pass.
    """
    for place in places:
        if abs(place.value - value) > 1e-6 * max(1.0, abs(place.value)) or _denied(place, text):
            continue
        if place.meaning is not None:
            if place.meaning == key:
                return True
        elif key == "price":
            if _is_price(place, text):
                return True
        elif key in _COSTS:
            if _is_cost(key, place, text):
                return True
        elif key in {"interest_rate", "percent"}:
            if _is_percent(key, place, text):
                return True
        elif key in _MEANING and _means(key, _MEANING[key], place, text):
            return True
    return False


def _denied(place: Place, text: str) -> bool:
    """„Не е 12 000, а 11 500“: the first number is the one that no longer holds."""
    return bool(_DENIED.search(text[max(0, place.start - 40) : place.start]))


def _around(place: Place, text: str) -> tuple[str, str]:
    """The words of the same clause before the number, and the text after it."""
    before = text[max(0, place.start - _BEFORE_WINDOW) : place.start]
    after = text[place.end : place.end + _AFTER_WINDOW]
    if corrected := _CORRECTED.search(before):
        return corrected["said"], after
    # Точката в „ет. 3“ и „лв. 500“ е съкращение, не край на изречение.
    if not re.search(r"(?<!\w)(?:лв|ет|ок)\.\s*$", before, re.IGNORECASE):
        before = re.split(r"[;!?\n]|[,.](?=\s)", before)[-1]
    return before, after


def _means(key: str, rule: _Meaning, place: Place, text: str) -> bool:
    before, after = _around(place, text)
    if rule.not_before and re.search(rf"(?<!\w)(?:{rule.not_before})", before, re.IGNORECASE):
        return False
    if rule.alien and re.search(rf"(?<!\w)(?:{rule.alien})(?!\w)", before, re.IGNORECASE):
        return False
    own = re.match(rf"\s*(?:{rule.after})", after, re.IGNORECASE) if rule.after else None
    paired = re.match(rf"\s*(?:{rule.paired})", after, re.IGNORECASE) if rule.paired else None
    unit = own or paired
    if unit and rule.not_after and re.match(rule.not_after, after[unit.end() :], re.IGNORECASE):
        return False
    # „колата е 5 години“ е възраст, но „колата е Euro 5“ не е: там трябва и единицата.
    named = _named(rf"{rule.before}|кола\w*|автомобил\w*" if key == "age_years" and paired else rule.before, before, rule.gap)
    if key == "mileage_km" and not named and (_DISTANCE.search(text) or place.value < 5000 and re.search(r"(?<!\w)на\s*$", before, re.IGNORECASE)):
        # „Мюнхен е на 1 200 км“ е разстояние; „кола на 150 000 км“ е пробег.
        return False
    if own:
        return True
    if not paired and (_OTHER_UNIT.match(after) or _CURRENCY_NEXT.match(after)):
        return False
    if named:
        return True
    lead = rule.lead and re.search(rf"(?<!\w)(?:{rule.lead})[^\w\n.;!?]*$", before, re.IGNORECASE)
    # „за 5“ без единица може да са и месеци, и години, и коли: година и възраст искат думата си.
    return bool(lead and (paired or not rule.paired and _FOLLOWER.match(after)))


def _named(label: str | None, before: str, gap: int) -> bool:
    """The parameter's own word within a few words before the number, with no other parameter's word or number between."""
    if not label:
        return False
    found = re.search(rf"(?<!\w)(?:{label})(?!\w)(?P<between>(?:[^\w\n.;!?]+\w+){{0,{gap}}}[^\w\n.;!?]*)$", before, re.IGNORECASE)
    return bool(found and not _ANY_LABEL.search(found["between"]))


def _is_percent(key: str, place: Place, text: str) -> bool:
    """„2,9% лихва“ is the rate and „80% финансиране“ is not; without the word a rate must be asked as „а при 4,5%?“."""
    before, after = _around(place, text)
    sign = re.match(_PERCENT_AFTER, after, re.IGNORECASE)
    interest = bool(_INTEREST_AFTER.match(after) or _INTEREST_BEFORE.search(before) and not _PERCENT_OWNER.search(before))
    if key == "percent":
        return bool(sign) and not interest
    if interest:
        return bool(sign) or not (_OTHER_UNIT.match(after) or _CURRENCY_NEXT.match(after))
    if re.search(r"лихв", text, re.IGNORECASE) or _PERCENT_OWNER.search(before):
        return False
    return bool(_BARE_INTEREST.search(before) and _BARE_PERCENT.match(after))


def _is_cost(name: str, place: Place, text: str) -> bool:
    """The amount is this cost of the import, by the same reading of the words as the import question's."""
    before, after = _around(place, text)
    currency = _CURRENCY_NEXT.match(after)
    if not currency and (_OTHER_UNIT.match(after) or _yearlike(place, text)):
        return False
    rest = after[currency.end() :] if currency else after
    if not currency and not _CURRENCY_LAST.search(before) and not (_FOLLOWER.match(after) or re.match(rf"\s*(?:{_COST_LABELS})(?!\w)", after, re.IGNORECASE)):
        return False
    # „12 000 евро ремонт 3000“: думата след сумата е на следващото число.
    rest = "" if _NEXT_COST.match(rest) else rest
    words = re.sub(r"(?<!\w)да(?!\w)|:", " ", _CURRENCY_LAST.sub("", before))
    # „с транспорт 1 500 $“ го назовава до самата сума; „с кораб от Корея за 15 000 $“ е цена на колата.
    said = next((cost for cost, label in _COST_WORDS.items() if re.search(rf"(?<!\w)(?:{label})\s*$", words, re.IGNORECASE)), None)
    return (said or _cost_name(words, rest)) == name


def _yearlike(place: Place, text: str) -> bool:
    """„2018“ written as a year is one, not an amount, unless a currency or the price's own name stands at it."""
    return bool(FIRST_YEAR <= place.value <= 2100 and re.fullmatch(r"\d{4}", text[place.start : place.end]))


def _is_price(place: Place, text: str) -> bool:
    """The amount is what the thing costs: a currency or a price word at it, and no other owner.

    „транспорт 1500 евро“, „мито 2 000 евро“, „вноска 565 евро“ and „1 800 евро на кв.м“ carry a currency too, but
    none of them is the price of the car or the flat.
    """
    before, after = _around(place, text)
    currency = _CURRENCY_NEXT.match(after)
    if not currency and _OTHER_UNIT.match(after):
        return False
    rest = after[currency.end() :] if currency else after
    if _NOT_A_PRICE.match(rest) or _NOT_PRICE_BEFORE.search(before):
        return False
    if any(_is_cost(name, place, text) for name in _COSTS):
        return False
    labels = list(_MONEY_LABEL.finditer(before))
    owner = labels[-1] if labels else None
    if owner and not owner["price"] and not re.search(r"\d", before[owner.end() :]) and not _WITH_OR_WITHOUT.search(before[: owner.start()]):
        if owner["other"] or not _DUTY_BASE.search(before):
            return False
    if currency or _CURRENCY_LAST.search(before):
        return True
    if _PRICE_NAMED.search(before):
        return True
    if _yearlike(place, text) or not _FOLLOWER.match(after) or _NOT_MONEY.search(before):
        return False
    return bool(_named(_PRICE_WORD, before, 3) or _PRICE_BEFORE.search(before) or _PRICE_LEAD.search(before))


def _check(key: str, value: Any, text: str, places: list[Place], today: date) -> Any:
    """One field of the model's answer: the right type, within bounds and found next to its meaning in the text, else None."""
    if key in _NUMBERS or key in _INTEGERS or key == "year":
        number = _as_number(value)
        if number is None:
            return None
        if key in _NUMBERS:
            low, high = _NUMBERS[key]
        elif key in _INTEGERS:
            low, high = _INTEGERS[key]
        else:
            low, high = FIRST_YEAR, today.year
        if not low <= number <= high or not _grounded(key, number, text, places):
            return None
        if key in _NUMBERS:
            return number
        return int(number) if number.is_integer() else None
    if key not in _TEXTS or not isinstance(value, str) or not value.strip() or len(value) > _TEXT_LIMIT:
        return None
    value = value.strip()
    if key in {"currency", "cost_currency"}:
        code = _currency(value)
        return code if code and _currency_grounded(code, text) else None
    if key == "origin":
        code = _country(value)
        return code if code and code in _places(text) else None
    if key == "city":
        return _city(value, text)
    return _date(key, value, text, today)


def _currency(value: str) -> str | None:
    if value.upper() in _CURRENCY_NAMES:
        return value.upper()
    return next((code for code, pattern in _CODES if re.search(pattern, value, re.IGNORECASE)), None)


def _currency_grounded(code: str, text: str) -> bool:
    """The currency stands next to an amount („15 000 евро“) or alone as a change („а в долари?“)."""
    if code in _currency_codes(text).values():
        return True
    return any(_currency(only["word"]) == code for only in _ONLY_CURRENCY.finditer(text))


def _country(value: str) -> str | None:
    lowered = value.lower()
    if lowered in _COUNTRIES:
        return lowered
    named = _places(value)
    return next((code for code in _COUNTRIES if _COUNTRIES[code].lower() == lowered), None) or (named.pop() if len(named) == 1 else None)


def _places(text: str) -> set[str]:
    """The countries the text names, as the calculator codes them. „Американски долара“ is money, not a country."""
    lowered = re.sub(rf"(?<!\w)(?:{_WORDS})", " ", text.lower())
    codes = {code for code, pattern in (*_PLACES, *_ADJECTIVES) if re.search(rf"(?<!\w)(?:{pattern})", lowered)}
    codes |= {home for name, home in _SITES if name in lowered}
    return codes


def _city(value: str, text: str) -> str | None:
    """A city is kept only when it is a whole word of the message: a known one under its usual name, any other only
    after „в“, „град“ or „квартал“ and with a capital letter. „в“, „евро“, „Иван“ and „Германия“ are not cities."""
    if not 3 <= len(value) <= 40 or not _CITY_SHAPE.fullmatch(value):
        return None
    found = re.search(rf"(?<!\w){re.escape(value)}(?!\w)", text, re.IGNORECASE)
    if not found:
        return None
    known = next((name for name in _CITIES if name.lower() == value.lower()), None)
    if known:
        return known
    if _places(value) or re.search(_WORDS, value, re.IGNORECASE):
        return None
    places = re.finditer(rf"(?<!\w)(?:в|във|край|близо\s+до|град|гр\.|с\.|село|квартал|кв\.)\s*(?P<name>{re.escape(value)})(?!\w)", text, re.IGNORECASE)
    return next((place["name"] for place in places if place["name"][0].isupper()), None)


def _date(key: str, iso: str, text: str, today: date) -> str | None:
    """The date as the text says it, with the year decided here.

    A year the text names must match. „до 15.03“ and „до 15 март“ name none: the model may only have taken this year
    or the next, and the code sets the nearest one still ahead. A deadline also needs its own word („срок“, „до“),
    so the day of a viewing is not one.
    """
    try:
        when = date.fromisoformat(iso)
    except ValueError:
        return None
    numeric = rf"(?<![\d.,/])0?{when.day}[./]0?{when.month}(?:[./](?P<year>\d{{4}}|\d{{2}}))?(?!\d)"
    named = rf"(?<![\d.,/])0?{when.day}(?:-?(?:ви|ри|ти|ми))?\s+{_MONTH_NAMES[when.month - 1]}(?!\w)(?:\s+(?P<year>\d{{4}}))?(?!\d)"
    for match in (*re.finditer(numeric, text), *re.finditer(named, text, re.IGNORECASE)):
        before, after = _around(Place(0.0, match.start(), match.end(), None), text)
        if key == "deadline" and not _DEADLINE.search(before):
            continue
        if not match["year"] and (_CURRENCY_NEXT.match(after) or _NOT_A_DAY.match(after)):
            continue
        said = match["year"]
        if said:
            if when.year == (int(said) if len(said) == 4 else 2000 + int(said)):
                return when.isoformat()
        elif when.year in {today.year, today.year + 1}:
            return _next_day(when, today)
    return None


def _next_day(when: date, today: date) -> str:
    """The nearest such day that has not passed: „до 15.03“ said in December is next March."""
    for year in (today.year, today.year + 1):
        try:
            day = when.replace(year=year)
        except ValueError:  # 29 февруари
            continue
        if day >= today:
            return day.isoformat()
    return when.isoformat()


# ------------------------------------------------------------------ state


def by_topic(state: dict[str, Any] | None) -> dict[str, dict[str, Any]]:
    """The conversation's values per topic. A row from before the topics is one flat dictionary: with a computed import
    its car values are the car's, the rest is told apart by what only a property or a loan has."""
    values = (state or {}).get("values") or {}
    if all(topic in ABOUT and isinstance(group, dict) for topic, group in values.items()):
        return {topic: dict(group) for topic, group in values.items()}
    car = bool((state or {}).get("import"))
    groups: dict[str, dict[str, Any]] = {}
    for key, value in values.items():
        if key in _CAR_ONLY or key.endswith("_currency") or car and key in IMPORT_TRIGGERS:
            topic = "car"
        elif key in _PROPERTY_ONLY or key == "city":
            topic = "property"
        else:
            topic = "loan" if key in _LOAN_ONLY or key in {"months", "years"} else "other"
        groups.setdefault(topic, {})[key] = value
    return groups


def merge(previous: dict[str, Any] | None, new: dict[str, dict[str, Any]], *, fresh: str = "", about: str = "", make: str = "") -> dict[str, Any]:
    """Earlier values stay; only what the new message states is overwritten, each in its own topic.

    `fresh` is the topic for which the message starts another thing („А къща в Бояна за 300 000 евро?“): its old
    values go, so the flat's area is not taken for the house's. `about` is the topic the talk is on now and `make`
    the car it names. `changed` names this turn's changes as „topic.key“.
    """
    state: dict[str, Any] = {"values": by_topic(previous), "changed": [], "history": list((previous or {}).get("history") or [])}
    for last in ("import", "loan", "sum"):
        if (previous or {}).get(last):
            state[last] = dict(previous[last])
    topic_now = about if about in ABOUT and about != "other" else next((topic for topic in new if topic != "other"), "") or (previous or {}).get("about")
    if topic_now:
        state["about"] = topic_now
    if make or (previous or {}).get("make"):
        state["make"] = make or previous["make"]
    if fresh and state["values"].get(fresh):
        state["history"].append({"topic": fresh, "key": "*", "from": state["values"].pop(fresh), "to": None})
    for topic, values in new.items():
        group = state["values"].setdefault(topic, {})
        had_rooms = "rooms" in group
        for key, value in values.items():
            old = group.get(key)
            if old == value:
                continue
            group[key] = value
            state["changed"].append(f"{topic}.{key}")
            state["history"].append({"topic": topic, "key": key, "from": old, "to": value})
            other = _SAME_THING.get(key)
            if other and other not in values:
                group.pop(other, None)
        for key in values:
            # „До 90 000“ беше граница; „110 000“ след нея вече е самата цена.
            if f"{key}_bound" in group and f"{key}_bound" not in values:
                group.pop(f"{key}_bound")
        if had_rooms and f"{topic}.rooms" in state["changed"] and "area_sqm" not in values:
            # Друг брой стаи е друго жилище: площта и етажът на предишното не важат за него.
            group.pop("area_sqm", None)
            group.pop("floor", None)
    state["values"] = {topic: group for topic, group in state["values"].items() if group}
    state["history"] = state["history"][-HISTORY_LIMIT:]
    return state


def topic_name(topic: str, state: dict[str, Any] | None) -> str:
    if topic == "car":
        return "Кола за внос" if (state or {}).get("import") else "Кола"
    return {"property": "Имот", "loan": "Кредит"}.get(topic, "Други")


def params_prompt(state: dict[str, Any]) -> str:
    """The values per topic for the model: „- Кола за внос: цена 37 200 евро, от САЩ (променено сега: цена).“"""
    groups = by_topic(state)
    lines = []
    for topic in ABOUT:
        parts = _parts(groups.get(topic) or {}, topic)
        if not parts:
            continue
        keys = [key.removesuffix("_bound") for name, _, key in (str(item).partition(".") for item in state.get("changed") or []) if name == topic]
        changed = [_label(key, topic) for key in keys if key in LABELS and key in groups[topic] and key != "currency"]
        if "currency" in keys and _label("price", topic) not in changed:
            changed.append("валута")
        lines.append(f"- {topic_name(topic, state)}: {', '.join(parts)}{f' (променено сега: {", ".join(dict.fromkeys(changed))})' if changed else ''}.")
    if not lines:
        return ""
    return "\n".join(
        [
            PARAMS_PREFIX,
            *lines,
            "Отговаряй с текущите стойности на това, за което е въпросът. Когато човекът смени само една от тях, преизчисли с нея, "
            "а останалите запази. Ако въпросът е за друга вещ, не ползвай тези стойности.",
        ]
    )


def _label(key: str, topic: str) -> str:
    return "размер" if topic == "loan" and key == "price" else LABELS[key]


def _parts(values: dict[str, Any], topic: str = "") -> list[str]:
    return [text for key in LABELS if key in values and (text := _describe(key, values, _label(key, topic)))]


def _describe(key: str, values: dict[str, Any], label: str) -> str:
    """One value in words; the words are the code's own, a currency or country code the code does not know is left out."""
    value = values[key]
    label = f"{label} {bound}" if (bound := values.get(f"{key}_bound")) in {"до", "над"} else label
    if key == "price":
        name = _CURRENCY_NAMES.get(values.get("currency"))
        return f"{label} {format_number(value)}{' ' + name if name else ''}"
    if key == "currency":
        name = _CURRENCY_NAMES.get(value)
        return "" if "price" in values or not name else f"{label} {name}"
    if key in _COSTS:
        name = _CURRENCY_NAMES.get(values.get(f"{key}_currency") or "EUR") or _CURRENCY_NAMES["EUR"]
        return f"{label} {format_number(value)} {name}"
    if key == "months":
        return f"{label} {value} {'месец' if value == 1 else 'месеца'}"
    if key in {"years", "age_years"}:
        return f"{label} {value} {'година' if value == 1 else 'години'}"
    if key in {"interest_rate", "percent"}:
        return f"{label} {format_number(value)} %"
    if key == "area_sqm":
        return f"{label} {format_number(value)} кв.м"
    if key == "rooms":
        return f"{bound + ' ' if bound in {'до', 'над'} else ''}{value} {'стая' if value == 1 else 'стаи'}"
    if key == "floor":
        return "партер" if value == 0 else f"{label} {value}"
    if key == "mileage_km":
        return f"{label} {format_number(value)} км"
    if key == "engine_cc":
        return f"{label} {format_number(value)} куб.см"
    if key == "power_kw":
        return f"{label} {format_number(value)} kW"
    if key == "power_hp":
        return f"{label} {format_number(value)} к.с."
    if key == "origin":
        name = _COUNTRIES.get(value)
        return f"от {name}" if name else ""
    if key in {"deadline", "date"}:
        return f"{label} {bg_day(value)}"
    return f"{label} {value}"


def format_number(value: Any) -> str:
    """37200.0 → „37 200“, 4.5 → „4,5“; a value that is no number is shown as it is."""
    try:
        number = float(value)
    except (ValueError, TypeError, OverflowError):
        return str(value)
    if not math.isfinite(number):
        return str(value)
    if number.is_integer():
        return f"{int(number):,}".replace(",", " ")
    return f"{number:,.2f}".replace(",", " ").replace(".", ",").rstrip("0").rstrip(",")


def bg_day(iso: str) -> str:
    try:
        when = date.fromisoformat(str(iso))
    except ValueError:
        return str(iso)
    return f"{when.day:02d}.{when.month:02d}.{when.year} г."


# ------------------------------------------------------------------ the import calculator


def import_request(
    message: str, state: dict[str, Any] | None, reading: dict[str, Any] | None = None, today: date | None = None
) -> dict[str, Any] | None:
    """Calculator arguments for this message, with what the conversation already settled filled in.

    A full question is read by code as before. Otherwise the last calculation is run again only when the model read
    the message as being about the car and a car parameter of it differs from the remembered one; the numbers are
    the checked ones, the comparison is done here.
    """
    direct = direct_import(message)
    if direct:
        return direct
    remembered = (state or {}).get("import")
    if not remembered or not reading or reading.get("about") != "car":
        return None
    said = accepted_changes(reading, state).get("car") or {}
    stated = {key: value for key, value in said.items() if key in IMPORT_TRIGGERS or key.endswith("_currency")}
    fields = import_fields(stated, today)
    facts = _facts(material(message), today)
    changed = {key for key, value in {**fields, **facts}.items() if remembered.get(key) != value}
    if not changed:
        return None
    # Друга кола („А Audi за 9 000 евро?“): възрастта, пробегът и ремонтът на предишната не са нейни.
    kept = {key: value for key, value in remembered.items() if reading.get("fresh") != "car" or key not in _ONE_CAR}
    arguments = {**kept, **fields, **facts}
    # Валутата на разход, казан наново, е тази от сега: „ремонт 3000“ след „ремонт 2 000 лева“ е в евро.
    currencies = {name: code for name, code in (remembered.get("cost_currencies") or {}).items() if name in kept and name not in fields}
    currencies.update(fields.get("cost_currencies") or {})
    if currencies:
        arguments["cost_currencies"] = currencies
    else:
        arguments.pop("cost_currencies", None)
    if "origin" in changed:
        # Сайтът носи таксите на своята държава; при друга държава отпада.
        arguments.pop("platform", None)
    return arguments


def _facts(text: str, today: date | None) -> dict[str, Any]:
    """The buyer and the papers from the person's words (deterministic code), including „като частно лице“."""
    facts = {key: value for key, value in buyer_facts(text, today).items() if key in _BUYER_FACTS}
    if "buyer" not in facts and (_NO_COMPANY.search(text) or any(_stated(match, text) for match in _PRIVATE.finditer(text))):
        facts["buyer"] = "private"
    return facts


def import_fields(values: dict[str, Any], today: date | None = None) -> dict[str, Any]:
    """The conversation's parameters in the words of the calculator."""
    fields: dict[str, Any] = {}
    for key in ("price", "currency", "origin", "mileage_km", "power_kw"):
        if key in values:
            fields[key] = values[key]
    if "power_hp" in values and "power_kw" not in values:
        # Продуктовата такса се смята по киловати; „180 к.с.“ са 132,4 kW.
        fields["power_kw"] = round(float(values["power_hp"]) * KW_PER_HP, 1)
    if "age_years" in values:
        fields["vehicle_age_years"] = values["age_years"]
    elif "year" in values and (today or date.today()).year >= int(values["year"]):
        fields["vehicle_age_years"] = (today or date.today()).year - int(values["year"])
    for name in _COSTS:
        if name in values:
            fields[name] = values[name]
            code = values.get(f"{name}_currency")
            if code and code != "EUR":
                fields.setdefault("cost_currencies", {})[name] = code
    return fields


def remember_import(state: dict[str, Any], arguments: dict[str, Any], message: str = "") -> None:
    """Keep the arguments of the last calculation, so that the next change recomputes from them.

    The values the calculator used become the car's values: the prompt then names the same numbers as the calculator's
    table. The property and the loan of the conversation stay as they were. The make in the message is remembered,
    so that another make later is known to be another car.
    """
    if make := match_make(message):
        state["make"] = make[0]
    state["import"] = {key: value for key, value in arguments.items() if isinstance(value, (str, int, float, bool, dict, list))}
    groups = by_topic(state)
    values = groups.setdefault("car", {})
    state["values"], state["about"] = groups, "car"
    history = list(state.get("history") or [])
    used = {key: arguments[key] for key in ("price", "currency", "origin", "mileage_km", "power_kw", *_COSTS) if key in arguments}
    currencies = arguments.get("cost_currencies") or {}
    used.update({f"{name}_currency": currencies.get(name, "EUR") for name in _COSTS if name in arguments})
    age = arguments.get("vehicle_age_years")
    if age is not None and import_fields({key: values[key] for key in ("year",) if key in values}).get("vehicle_age_years") == age:
        used["year"] = values["year"]
    elif age is not None:
        used["age_years"] = age
    if "power_hp" in values and import_fields({"power_hp": values["power_hp"]})["power_kw"] == used.get("power_kw"):
        # Казано в конски сили, показва се в конски сили.
        used["power_hp"] = values["power_hp"]
        used.pop("power_kw")
    # Каквото калкулаторът не е ползвал (ремонтът на предишната кола), не стои повече като параметър на тази.
    for key in [key for key in values if (key in IMPORT_TRIGGERS or key.endswith("_currency")) and key not in used]:
        history.append({"topic": "car", "key": key, "from": values.pop(key), "to": None})
    for key, value in used.items():
        if values.get(key) != value:
            history.append({"topic": "car", "key": key, "from": values.get(key), "to": value})
            values[key] = value
    state["history"] = history[-HISTORY_LIMIT:]
