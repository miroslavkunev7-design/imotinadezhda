"""Parameters of a conversation: the local model reads one message into a small JSON, the code checks and decides.

A cheap gate (a digit next to a unit word, or a short follow-up question in a conversation with a computed import)
says whether the model is asked at all; when it stays shut, nothing here runs and the chat is as it was. The model's
answer is believed only where the code can check it: every number must stand in the message next to the word that
gives it its meaning, every text must be quoted from it, every label shown later comes from the code's own lists,
and the comparisons and the computation are done here, never by the model. Missing, broken or empty JSON changes
nothing, and nothing the model returns can raise.
"""

from __future__ import annotations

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
    _money as money_of,
    _number,
    buyer_facts,
    import_arguments,
)
from core.llm import MATERIAL, ask_json

log = logging.getLogger("onyx.params")

HISTORY_LIMIT = 40
# Моделът чете само началото: параметрите се казват в първите редове, а дълъг пастнат текст е материал.
MATERIAL_LIMIT = 1500
NUM_PREDICT = 250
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
въпрос за смятане или валутен курс. Такива числа изброй с по една дума в "not_a_parameter", най-много 5 думи."""

ABOUT = ("car", "property", "loan", "other")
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
_UNIT = re.compile(
    r"евро|€|\bлв\b|\bлв\.|\bлева?\b|долар|\$|\busd\b|\beur\b|\bbgn\b|паунд|франк|йен|%|процент|кв\.?\s?м|м2|м²|квадрат"
    r"|месец|мес\.|годин|\bг\.|стаи|стая|стаен|етаж|\bкм\b|километ|куб|к\.\s?с\.|\bкс\b|\bkw\b|квт|вноск|лихв",
    re.IGNORECASE,
)
# Кратък доуточняващ въпрос: „а ако е 37 200?“, „а от Германия?“, „ако я купя на фирма?“. Изречение без въпрос
# („Европа е голяма“, „Имам фирма за ремонти“) не е промяна по колата.
_FOLLOW_UP = re.compile(r"^\s*(?:а|ами|ако|и|или|пък)(?!\w)|\?", re.IGNORECASE)
# При вече сметнат внос: думи за държава, валута или купувач във въпроса също са промяна по колата.
_CAR_CHANGE = re.compile(
    rf"(?<!\w)(?:{'|'.join(pattern for _, pattern in _PLACES)}|{'|'.join(pattern for _, pattern in _ADJECTIVES)}"
    r"|долар\w*|евро|лева?|лв|паунд\w*|франк\w*|йен\w*|фирма\w*|частно\s+лице|физическо\s+лице)(?!\w)",
    re.IGNORECASE,
)
_URL = re.compile(r"https?://\S+")
# Число без водеща нула: „0888“ е телефон, не осемстотин осемдесет и осем.
_NUMBER_FORMS = re.compile(rf"(?!0\d)(?P<n>{_AMOUNT})\s*(?P<k>{_SCALE})?", re.IGNORECASE)
# Телефон: започва с 0 или с код на държава и е няколко групи цифри. Нито една от тях не е число за параметър.
_PHONE = re.compile(r"(?<![\d.,])(?:\+\d{1,3}[ -]?\d{1,3}|0\d{1,3})(?:[ -]?\d{2,4}){2,4}(?!\d)")
_PLAIN_NUMBER = re.compile(r"\d[\d .,'\u00a0]*")
# „а в долари?“: валута без сума до нея. „на Евро 5“ е екологична категория.
_ONLY_CURRENCY = re.compile(
    r"\b(?:в|във|на|към)\s+(?P<word>долар(?:а|и|ите)?|евро|лева?|лв\.?|паунд(?:а|и|ите)?|франк(?:а|ове|овете)?|йен(?:а|и|ите)?)(?!\w)(?!\s*\d)",
    re.IGNORECASE,
)
# Купувач частно лице, казано изрично: връща купувача от фирма обратно.
_PRIVATE = re.compile(r"\bчастно\s+лице\b|\bфизическо\s+лице\b|\b(?:не|без)\s+(?:е\s+|съм\s+|сме\s+)?(?:на|през|като|за)?\s*фирма\w*", re.IGNORECASE)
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
PARAMS_PREFIX = "Параметри от разговора:"

# Параметрите на колата, с които калкулаторът смята наново.
IMPORT_TRIGGERS = frozenset({"price", "currency", "origin", "mileage_km", "year", "age_years", "repair", "shipping", "insurance", "parts", "auction_fee", "power_kw"})
# Фактите за купувача и документите от думите на човека (детерминиран код): числата идват само от прочетения JSON.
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
_MONEY_KEYS = frozenset({"price", *_COSTS})


# ------------------------------------------------------------------ where a number stands and what it means


class _Meaning(NamedTuple):
    """What must stand next to a number for it to be this parameter: a unit right after it, the parameter's own
    word within a few words before it, or a lead word („е“, „за“) right before it when nothing else claims it.
    A `paired` unit („години“ is a term and an age alike) counts only together with a word before."""

    after: str | None = None
    before: str | None = None
    lead: str | None = None
    gap: int = 3
    paired: str | None = None


_CURRENCY_AFTER = rf"{_SIGNS}|{_WORDS}"
_CURRENCY_BEFORE = r"[$€£¥₩]|us\$|usd|eur|chf|bgn|gbp|лв\.?"
# След валутата: цена на квадрат или на месец и наем не са цената на вещта.
_NOT_A_PRICE = re.compile(r"\s*(?:/|на)\s*(?:кв|м2|м²|месец|мес\b|ден|час|годин|год)|\s*наем", re.IGNORECASE)
_COST_LABELS = {
    "repair": r"ремонт\w*|поправк\w*", "shipping": r"транспорт\w*|кораб\w*|превоз\w*|доставк\w*|навло\w*",
    "insurance": r"застраховк\w*", "parts": r"части(?:те)?|резервни", "auction_fee": r"такс\w*|аукцион\w*|търг\w*",
}
_MEANING: dict[str, _Meaning] = {
    "price": _Meaning(
        after=_CURRENCY_AFTER,
        before=r"цен\w*|струва\w*|струват|бюджет\w*|купя|купим|взема|вземем|платя|платим|дам|дадем",
        lead=rf"е|са|за|към|около|до|по|от|{_CURRENCY_BEFORE}",
    ),
    "months": _Meaning(after=r"месец\w*|мес\.?(?!\w)|вноск\w*", before=r"срок\w*|период\w*|кредит\w*|лизинг\w*|разсрочк\w*", lead=r"за|на|от|до", gap=2),
    "years": _Meaning(paired=r"годин\w*|г\.(?!\w)|г(?!\w)", before=r"срок\w*|период\w*|кредит\w*|ипотек\w*|изплащан\w*|лизинг\w*", lead=r"за|от|до", gap=2),
    "age_years": _Meaning(after=r"-?\s*годишн\w*", paired=r"годин\w*", before=r"възраст\w*|стар\w*|кола\w*|автомобил\w*", lead=r"на", gap=2),
    "interest_rate": _Meaning(after=r"%|процент\w*|на\s+сто|пункт\w*", before=r"лихв\w*", gap=2),
    "percent": _Meaning(after=r"%|процент\w*|на\s+сто"),
    "area_sqm": _Meaning(after=r"кв\.?\s?м\w*|м2|м²|квадрат\w*", before=r"площ\w*|квадратур\w*|рзп", gap=2),
    "rooms": _Meaning(after=r"ста[яи]|-?\s*стаен\w*"),
    "floor": _Meaning(after=r"(?:-?\s*(?:ти|ви|ри|ми|и))?\s*етаж\w*", lead=r"етаж\w*|ет\.?"),
    "year": _Meaning(after=r"г\.?(?!\w)|год\w*|-?\s*(?:та|ма)(?!\w)", before=r"произв\w*|модел\w*|година\w*|випуск\w*|регистр\w*", lead=r"от|е|са|до|след|преди", gap=2),
    "mileage_km": _Meaning(after=r"км(?!\w)|километ\w*", before=r"пробег\w*|изминал\w*|навърт\w*"),
    "engine_cc": _Meaning(after=r"куб\w*|cc(?!\w)|ccm|см3|см³|кубик\w*", before=r"двигател\w*|обем\w*|кубатур\w*", gap=2),
    "power_kw": _Meaning(after=r"kw(?!\w)|квт|киловат\w*"),
    "power_hp": _Meaning(after=r"к\.?\s?с\.?(?!\w)|кс(?!\w)|hp(?!\w)|конски\w*"),
    **{
        name: _Meaning(after=rf"(?:(?:{_CURRENCY_AFTER})\s*)?(?:за\s+)?(?:{label})", before=label)
        for name, label in _COST_LABELS.items()
    },
}
# Единица, която значи друго: число пред нея не е цена, срок или пробег, каквото и да казва моделът. Редно
# числително („3-ти“) също: то е етаж или година, не площ.
_OTHER_UNIT = re.compile(
    r"\s*(?:-\s*(?:ти|ви|ри|ми|та|то|ия|ият)(?!\w)|%|процент\w*|на\s+сто|кв\.?\s?м|м2|м²|квадрат\w*|км(?!\w)|километ\w*|куб\w*|kw(?!\w)|квт|к\.?\s?с\.(?!\w)|кс(?!\w)|hp(?!\w)"
    r"|месец\w*|мес\.(?!\w)|вноск\w*|годин\w*|годишн\w*|г\.(?!\w)|г(?!\w)|ста[яи](?!\w)|стаен\w*|етаж\w*|ч\.(?!\w)|ч(?!\w)|час\w*|мин\.?(?!\w)|минут\w*"
    r"|дни(?!\w)|ден(?!\w)|седмиц\w*)",
    re.IGNORECASE,
)
_CURRENCY_NEXT = re.compile(rf"\s*(?:{_CURRENCY_AFTER})", re.IGNORECASE)
_BEFORE_WINDOW = 40
_AFTER_WINDOW = 30


class Place(NamedTuple):
    """A number as it stands in the text: its value, its span and, for a word like „двустаен“, the meaning it carries."""

    value: float
    start: int
    end: int
    meaning: str | None


# ------------------------------------------------------------------ the gate


def gate(message: str, state: dict[str, Any] | None) -> bool:
    """Whether the model is asked about this message at all. Linear in the length of the message.

    A digit next to a unit or currency word opens it. With a computed import in the conversation a short follow-up
    question („а ако е 37 200?“, „а от Германия?“, „ако я купя на фирма?“) opens it as well, when it holds a digit or
    a country, currency or buyer word. A bare digit in a statement, a verb like „струва“ alone or a country in a
    sentence without a question does not. Everything else is ordinary talk and leaves the chat exactly as it was.

    Cost: on the battery of 56 ordinary agency sentences in the tests the gate opens 30 times without a computed
    import (a digit with a unit word) and 32 times with one, each a model call of about 500 tokens that ends in
    „nothing“; the follow-up rule adds only the two questions with a time and a date in them.
    """
    text = _URL.sub(" ", message or "")
    if _DIGIT.search(text) and _UNIT.search(text):
        return True
    if not (state or {}).get("import"):
        return False
    short = text.strip()
    if len(short) > FOLLOW_UP_LIMIT or not _FOLLOW_UP.search(short):
        return False
    return bool(_DIGIT.search(short) or _CAR_CHANGE.search(short))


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
    current = _parts(dict((state or {}).get("values") or {}))
    messages = [
        {"role": "system", "content": PARAMS_PROMPT},
        {
            "role": "user",
            "content": f"Днес е {today.isoformat()}. Текущи параметри: {', '.join(current) if current else 'няма'}.\n{MATERIAL} Съобщение:\n{text}",
        },
    ]
    try:
        data = await ask_json(llm, messages, model, num_predict=NUM_PREDICT)
        return validate(data, text, today)
    except Exception:  # noqa: BLE001 - четенето на параметри не бива да спре отговора
        log.exception("параметрите не се прочетоха")
        return None


def validate(data: Any, text: str, today: date | None = None) -> dict[str, Any] | None:
    """The model's JSON, kept only where the code can check it against the text it was given.

    Unknown keys, wrong types, numbers that stand nowhere in the text or not next to their meaning, and texts that
    are not quoted from it are dropped. None when the whole answer is unusable.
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
    # Цена и валута са една стойност: отпадне ли едната, отпада и другата, иначе старата валута се лепи за новата цена.
    if {"price", "currency"} <= {key for key, value in data["changed"].items() if value is not None} and not {"price", "currency"} <= set(changed):
        changed.pop("price", None)
        changed.pop("currency", None)
    # Валутата на разхода важи за разходите от същото съобщение; без казана валута разходът е в евро, както го смята
    # и калкулаторът, за да не остане старото „лева“ по новото число.
    code = changed.pop("cost_currency", None) or "EUR"
    for name in _COSTS:
        if name in changed:
            changed[f"{name}_currency"] = code
    noise = data.get("not_a_parameter")
    listed = [item for item in noise if isinstance(item, str) and len(item) <= 40][:_LIST_LIMIT] if isinstance(noise, list) else []
    return {"about": about, "changed": changed, "not_a_parameter": listed}


def accepted_changes(reading: dict[str, Any] | None, state: dict[str, Any] | None) -> dict[str, Any]:
    """The reading's changes that enter the conversation's values.

    With a computed import the car's parameters (price, currency, country, mileage, costs …) are taken only from a
    message the model read as being about the car: what the prompt block shows as the car's is then always what the
    calculator used. A message about a flat or a loan still changes its own values (city, term, rate).
    """
    changed = dict((reading or {}).get("changed") or {})
    if (state or {}).get("import") and (reading or {}).get("about") != "car":
        changed = {key: value for key, value in changed.items() if key not in IMPORT_TRIGGERS and not key.endswith("_currency")}
    return changed


def number_places(text: str) -> list[Place]:
    """Every number the text holds, where it stands and in every form it can be read: „80 000“, „80000“, „80.000“
    and „80 хил.“ are 80000. Phone numbers and numbers with a leading zero are left out."""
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
    rule = _MEANING.get(key)
    for place in places:
        if abs(place.value - value) > 1e-6 * max(1.0, abs(place.value)):
            continue
        if place.meaning is not None:
            if place.meaning == key:
                return True
            continue
        if rule is None:
            return True
        before = text[max(0, place.start - _BEFORE_WINDOW) : place.start]
        after = text[place.end : place.end + _AFTER_WINDOW]
        own = re.match(rf"\s*(?:{rule.after})", after, re.IGNORECASE) if rule.after else None
        if own:
            if key == "price" and _NOT_A_PRICE.match(after, own.end()):
                continue
            return True
        paired = re.match(rf"\s*(?:{rule.paired})", after, re.IGNORECASE) if rule.paired else None
        if not paired and (_OTHER_UNIT.match(after) or (key not in _MONEY_KEYS and _CURRENCY_NEXT.match(after))):
            continue
        if rule.before and re.search(rf"(?<!\w)(?:{rule.before})(?!\w)(?:[^\w\n]+\w+){{0,{rule.gap}}}[^\w\n]*$", before, re.IGNORECASE):
            return True
        if rule.lead and re.search(rf"(?<![\w$€£¥₩])(?:{rule.lead})[^\w\n]*$", before, re.IGNORECASE):
            return True
    return False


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
    return value if _date_grounded(value, text, today) else None


def _currency(value: str) -> str | None:
    if value.upper() in _CURRENCY_NAMES:
        return value.upper()
    return next((code for code, pattern in _CODES if re.search(pattern, value, re.IGNORECASE)), None)


def _currency_grounded(code: str, text: str) -> bool:
    """The currency stands next to an amount („15 000 евро“) or alone as a change („а в долари?“)."""
    if any(money_of(match)[1] == code for match in _MONEY.finditer(text)):
        return True
    return any(_currency(only["word"]) == code for only in _ONLY_CURRENCY.finditer(text))


def _country(value: str) -> str | None:
    lowered = value.lower()
    if lowered in _COUNTRIES:
        return lowered
    return next((code for code in _COUNTRIES if _COUNTRIES[code].lower() == lowered), None) or next(iter(_places(value)), None)


def _places(text: str) -> set[str]:
    """The countries the text names, as the calculator codes them."""
    lowered = text.lower()
    codes = {code for code, pattern in (*_PLACES, *_ADJECTIVES) if re.search(rf"(?<!\w)(?:{pattern})", lowered)}
    codes |= {home for name, home in _SITES if name in lowered}
    return codes


def _city(value: str, text: str) -> str | None:
    """A city is kept only when it is a whole word of the message: a known one under its usual name, any other only
    as the message writes it, with a capital letter. „в“ and „евро“ are not cities."""
    if not 3 <= len(value) <= 40 or not _CITY_SHAPE.fullmatch(value):
        return None
    found = re.search(rf"(?<!\w){re.escape(value)}(?!\w)", text, re.IGNORECASE)
    if not found:
        return None
    known = next((name for name in _CITIES if name.lower() == value.lower()), None)
    if known:
        return known
    return found[0] if found[0][0].isupper() else None


def _date_grounded(iso: str, text: str, today: date) -> bool:
    """„2027-03-15“ is kept only when the text says 15.03.2027, 15 март 2027, or 15.03 / 15 март with the year that
    is this one or the next: a year the text names must match, a year the model guessed must be a near one."""
    try:
        when = date.fromisoformat(iso)
    except ValueError:
        return False
    numeric = rf"(?<!\d)0?{when.day}[./]0?{when.month}(?:[./](?P<year>\d{{4}}|\d{{2}}))?(?!\d)"
    named = rf"(?<!\d)0?{when.day}(?:-?(?:ти|ви|ри|ми))?\s+{_MONTH_NAMES[when.month - 1]}(?:\s+(?P<year>\d{{4}}))?(?!\d)"
    for match in (*re.finditer(numeric, text), *re.finditer(named, text, re.IGNORECASE)):
        said = match["year"]
        if said:
            year = int(said) if len(said) == 4 else 2000 + int(said)
            if year == when.year:
                return True
        elif when.year in {today.year, today.year + 1}:
            return True
    return False


# ------------------------------------------------------------------ state


def merge(previous: dict[str, Any] | None, new: dict[str, Any]) -> dict[str, Any]:
    """Earlier values stay; only what the new message states is overwritten. `changed` names this turn's changes."""
    state: dict[str, Any] = {
        "values": dict((previous or {}).get("values") or {}),
        "changed": [],
        "history": list((previous or {}).get("history") or []),
    }
    if (previous or {}).get("import"):
        state["import"] = dict(previous["import"])
    for key, value in new.items():
        old = state["values"].get(key)
        if old == value:
            continue
        state["values"][key] = value
        state["changed"].append(key)
        state["history"].append({"key": key, "from": old, "to": value})
    state["history"] = state["history"][-HISTORY_LIMIT:]
    return state


def params_prompt(state: dict[str, Any]) -> str:
    """„Параметри от разговора: цена 37 200 евро, срок 36 месеца (променено сега: цена)“ for the model."""
    parts = _parts(dict(state.get("values") or {}))
    if not parts:
        return ""
    changed = [LABELS[key] for key in state.get("changed") or [] if key in LABELS and key != "currency"]
    if "currency" in (state.get("changed") or []) and "цена" not in changed:
        changed.append("валута")
    note = f" (променено сега: {', '.join(dict.fromkeys(changed))})" if changed else ""
    return (
        f"Параметри от разговора: {', '.join(parts)}{note}.\n"
        "Отговаряй с тези текущи стойности. Когато човекът смени само една от тях, преизчисли с нея, а останалите запази."
    )


def _parts(values: dict[str, Any]) -> list[str]:
    return [text for key in LABELS if key in values and (text := _describe(key, values))]


def _describe(key: str, values: dict[str, Any]) -> str:
    """One value in words; the words are the code's own, a currency or country code the code does not know is left out."""
    value = values[key]
    label = LABELS[key]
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
        return f"{value} {'стая' if value == 1 else 'стаи'}"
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
    stated = {key: value for key, value in (reading.get("changed") or {}).items() if key in IMPORT_TRIGGERS or key.endswith("_currency")}
    fields = import_fields(stated, today)
    facts = _facts(material(message), today)
    changed = {key for key, value in {**fields, **facts}.items() if remembered.get(key) != value}
    if not changed:
        return None
    arguments = {**remembered, **fields, **facts}
    # Валутата на разход, казан наново, е тази от сега: „ремонт 3000“ след „ремонт 2 000 лева“ е в евро.
    currencies = {name: code for name, code in (remembered.get("cost_currencies") or {}).items() if name not in fields}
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
    if "buyer" not in facts and _PRIVATE.search(text):
        facts["buyer"] = "private"
    return facts


def import_fields(values: dict[str, Any], today: date | None = None) -> dict[str, Any]:
    """The conversation's parameters in the words of the calculator."""
    fields: dict[str, Any] = {}
    for key in ("price", "currency", "origin", "mileage_km", "power_kw"):
        if key in values:
            fields[key] = values[key]
    if "age_years" in values:
        fields["vehicle_age_years"] = values["age_years"]
    elif "year" in values and (today or date.today()).year - int(values["year"]) >= 1:
        fields["vehicle_age_years"] = (today or date.today()).year - int(values["year"])
    for name in _COSTS:
        if name in values:
            fields[name] = values[name]
            code = values.get(f"{name}_currency")
            if code and code != "EUR":
                fields.setdefault("cost_currencies", {})[name] = code
    return fields


def remember_import(state: dict[str, Any], arguments: dict[str, Any]) -> None:
    """Keep the arguments of the last calculation, so that the next change recomputes from them.

    The values the calculator used become the conversation's values: after „а апартамент за 90 000 евро?“ and
    „а колата от Германия?“ the prompt names the car's 12 000 долара, the same number as the calculator's table.
    """
    state["import"] = {key: value for key, value in arguments.items() if isinstance(value, (str, int, float, bool, dict, list))}
    values = state.setdefault("values", {})
    history = list(state.get("history") or [])
    for key in ("price", "currency", "origin", "mileage_km"):
        if key in arguments and values.get(key) != arguments[key]:
            history.append({"key": key, "from": values.get(key), "to": arguments[key]})
            values[key] = arguments[key]
    state["history"] = history[-HISTORY_LIMIT:]
