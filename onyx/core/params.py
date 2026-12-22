"""Numbers with their units from Bulgarian text, kept per conversation and changed only when the person changes them.

„А ако е 37 200?“ after a full question changes only the price: the origin, the term and the rest stay as they were,
and the import calculator runs again with the remembered values. Nothing here guesses: a number without a unit is
taken only as a price, and only when it is large enough to be one and nothing else can be meant. Silence beats a
false alarm: when a message allows two readings of a value, the value is left out and the model decides.
"""

from __future__ import annotations

import re
from datetime import date
from typing import Any

from core.domain.import_intent import (
    _FROM,
    _MONEY,
    _PLACES,
    _SCALE,
    _SIGNS,
    _VEHICLE,
    _WORDS,
    _amounts,
    _cost_name,
    _money as money_of,
    _number,
    _origin,
    bare_repair,
    buyer_facts,
    import_arguments,
)
from core.domain.listings import match_make

HISTORY_LIMIT = 40
MIN_BARE_PRICE = 200
# Параметрите се казват в първите редове; дълъг пастнат списък не се чете целият.
TEXT_LIMIT = 2000
# Повече числа от това е таблица или извлечение, а не параметри на разговора.
NUMBERS_LIMIT = 40
# Голо число с повече цифри е телефон, ЕГН или IBAN, не цена.
MAX_BARE_DIGITS = 7
FIRST_YEAR = 1990

# Групите хиляди са най-много три и притежателни ({1,3}+): от всяко място се четат най-много 15 знака напред,
# затова дълъг ред числа се чете за линейно време.
_AMOUNT = r"(?<![\d.,])(?:\d{1,3}(?:[ .,'\u00a0]\d{3}){1,3}+|\d{1,9})(?:[.,]\d{1,2})?(?!\d)"
_AMOUNT_RE = re.compile(_AMOUNT)
_NUM = rf"(?P<n>{_AMOUNT})\s*(?P<k>{_SCALE})?"
_SMALL = r"(?P<n>(?<![\d.,])\d{1,3}(?:[.,]\d{1,2})?(?![\d]))"
_MONTHS = re.compile(rf"{_SMALL}\s*(?:месец\w*|мес\.)|(?P<v>(?<![\d.,])\d{{1,3}})\s*(?:месечни\s+)?вноск\w*", re.IGNORECASE)
_YEARS_TERM = re.compile(
    rf"(?:за|срок(?:\s+от)?|период(?:\s+от)?|на)\s+{_SMALL}\s*(?:години|год\.?|г\.)(?!\s*(?:е|са)\b)", re.IGNORECASE
)
_TERM_WORDS = re.compile(r"кредит|лизинг|ипотек|срок|изплащ|разсроч|вноск|заем", re.IGNORECASE)
# „жена ми е на 35 години“ не е възраст на колата.
_PERSON = re.compile(r"\bсъм\b|\bжена|\bмъж\w*|\bсин(?:ът|а|ове|овете)?\b|\bдъщер|\bдете|\bдеца|\bбаща|\bмайка|\bбаба|\bдядо|\bтой\b|\bтя\b|\bбрат|\bсестра|\bклиент", re.IGNORECASE)
_PERCENT = re.compile(rf"{_SMALL}\s*(?:%|процент\w*|на сто)", re.IGNORECASE)
_INTEREST = re.compile(r"лихв\w*|гпр|годишн\w*", re.IGNORECASE)
_AREA = re.compile(rf"{_NUM}\s*(?:кв\.?\s?м\.?|квадрат\w*|m2|м2|м²)(?!\w)", re.IGNORECASE)
_ROOMS = re.compile(r"(?P<n>(?<![\d.,])\d{1,2})\s*-?\s*(?:стаен|стайн\w*|стаи|стая)\b", re.IGNORECASE)
_ROOM_WORDS = (("едностаен", 1), ("гарсониера", 1), ("двустаен", 2), ("тристаен", 3), ("четиристаен", 4), ("петстаен", 5))
# „на 2 етажа“ и „2-етажна къща“ са етажи на сградата, не етажът на жилището.
_FLOOR = re.compile(r"(?P<n>(?<![\d.,])\d{1,2})\s*-?\s*(?:ти|ви|ри|ми|и)?\s*етаж(?!а\b|н)|етаж\s*(?P<v>(?<![\d.,])\d{1,2})(?!\d)", re.IGNORECASE)
_FLOOR_WORDS = (("партер", 0), ("първи етаж", 1), ("втори етаж", 2), ("трети етаж", 3), ("четвърти етаж", 4), ("пети етаж", 5), ("шести етаж", 6))
# „от 2000 евро“ и „2000 хил.“ са пари, не година на производство.
_NOT_MONEY_AFTER = rf"(?!\s*(?:{_SIGNS}|{_WORDS}|{_SCALE}))"
_YEAR = re.compile(
    rf"(?<![\d.,])(?P<n>19[89]\d|20[0-3]\d)(?![\d.,]*\d){_NOT_MONEY_AFTER}\s*(?:г\.|г\b|год\w*)"
    rf"|(?:от|модел|производство|произведен\w*)\s+(?P<v>19[89]\d|20[0-3]\d)(?![\d.,]){_NOT_MONEY_AFTER}",
    re.IGNORECASE,
)
_MILEAGE = re.compile(rf"{_NUM}\s*(?:км\b|километра)(?!\s*(?:от|до|път)\b)", re.IGNORECASE)
_ENGINE = re.compile(rf"{_NUM}\s*(?:куб\.?\s?см\.?|см3|см³|cc\b|кубика)", re.IGNORECASE)
_KW = re.compile(rf"{_NUM}\s*(?:kw\b|квт\.?|киловат\w*)", re.IGNORECASE)
_HP = re.compile(rf"{_NUM}\s*(?:к\.\s?с\.|кс\b|hp\b|конски\s+сили)", re.IGNORECASE)
_NUMERIC_DATE = re.compile(r"(?<!\d)(?P<d>\d{1,2})[./](?P<m>\d{1,2})[./](?P<y>\d{4})(?!\d)")
_MONTH_NAMES = ("януари", "февруари", "март", "април", "май", "юни", "юли", "август", "септември", "октомври", "ноември", "декември")
_TEXT_DATE = re.compile(
    rf"(?<!\d)(?P<d>\d{{1,2}})(?:-?(?:ти|ви|ри|ми))?\s+(?P<mon>{'|'.join(_MONTH_NAMES)})(?:\s+(?P<y>\d{{4}}))?", re.IGNORECASE
)
_DEADLINE = re.compile(r"\b(?:до|срок|краен\w*|най-късно|преди|падеж\w*)\b", re.IGNORECASE)
# Друга валута без число: „а в долари?“ сменя само валутата. „на Евро 5“ е екологична категория, „във Франкфурт“ е град.
_ONLY_CURRENCY = re.compile(
    r"\b(?:в|във|на)\s+(?P<word>долар(?:а|и|ите)?|евро|лева?|лв\.?|паунд(?:а|и|ите)?|франк(?:а|ове|овете)?|йен(?:а|и|ите)?)(?!\w)(?!\s*\d(?!\d|\s?\d{3}))",
    re.IGNORECASE,
)
_CURRENCY_WORDS = (("USD", r"долар"), ("EUR", r"евро"), ("BGN", r"лев|лв"), ("GBP", r"паунд"), ("CHF", r"франк"), ("JPY", r"йен"))
_ANY_CURRENCY = re.compile(r"долар|евро|\bлева?\b|\bлв\b|паунд|франк|йен|[$€£¥]|\b(?:usd|eur|bgn|gbp|chf|jpy)\b", re.IGNORECASE)
_CLAUSE_END = re.compile(r"[,;:.!?]")
_CITIES = (
    "София", "Пловдив", "Варна", "Бургас", "Русе", "Стара Загора", "Плевен", "Габрово", "Велико Търново", "Севлиево", "Трявна",
    "Дряново", "Шумен", "Сливен", "Добрич", "Хасково", "Пазарджик", "Благоевград", "Враца", "Видин", "Монтана", "Ловеч",
    "Търговище", "Разград", "Силистра", "Кюстендил", "Перник", "Ямбол", "Кърджали", "Смолян", "Троян", "Казанлък", "Асеновград",
    "Димитровград", "Горна Оряховица", "Несебър", "Созопол", "Банско", "Сандански", "Карлово", "Свищов", "Ботевград", "Самоков",
)
_CITY = re.compile(rf"(?<!\w)(?P<city>{'|'.join(sorted(_CITIES, key=len, reverse=True))})(?!\w)", re.IGNORECASE)
# Числа с тези единици не са цена; „350 000 души“ не се чете и като 350.
_UNITS = r"км|километра|месец|мес\.|години|год|г\.|%|процент|на сто|кв|квадрат|m2|м2|м²|стаи|стая|стаен|етаж|куб|см3|см³|cc|кубика|kw|квт|к\.\s?с|кс\b|hp|конски|вноск|бр\.|броя|души|човека|дни|ден|часа|часове|минути|литра|л\b|тона|кг|пъти|благодар\w*"
_BARE = re.compile(rf"{_NUM}(?!\s*(?:{_UNITS}))(?![\d.,/:])(?!\s\d{{3}}(?!\d))", re.IGNORECASE)
_NOT_PRICE_BEFORE = re.compile(
    r"(?:\bпреди|\bслед|\bетаж|\bгодина|\bмодел|\bтелефон\w*|\bтел\.?|\bегн|\bкод\w*|\biban|\bсметка|\bномер|№|\bстр\.?|\bчл\.?"
    r"|\bобяв\w*|\bоферт\w*|\bап\.?|\bпарол\w*|\bid|\bзала|\bстая|\bул\.?|\bбул\.?|\bбл\.?|\bвх\.?|\bкв\.?)\s*:?\s*$"
    r"|\+\s*$",
    re.IGNORECASE,
)
# Голо число, след което идва дума, брои нещо („350 клиенти“, „2500 апартамента“); цена е само числото, след което
# изречението свършва или продължава със служебна дума: „а ако е 37 200?“, „при 25 000 от Германия“.
_FUNCTION_WORDS = frozenset(
    "и или а но от за с със в във на при до ако ли е са ще да го я ги му ѝ й ме ни ви се си не пък обаче тогава та че"
    " като когато който която което които колко къде как защо дали значи то това тези онзи онази онова".split()
)
_NEXT_WORD = re.compile(r"\s*([^\W\d_]+)")
# Минала сделка: „купихме я за 8 500 евро от Италия“ не казва нито цена, нито държава за сега.
_PAST = r"прода(?:де|дох|дохме|доха|л|ла|ли)\b|подписа\w*|плати(?:х|хме|ха)\b|купи(?:х|хме|ха)\b|взе(?:х|хме|ха)\b|видях\w*|бяха|беше|минал\w*|вчера|лани"
_PAST_RE = re.compile(_PAST, re.IGNORECASE)
# Сума след тези думи е доход, сметка, вноска или минала сделка, не цена, за която се пита сега.
_NOT_A_PRICE = re.compile(
    r"доход\w*|заплат\w*|сметката?\s+(?:е|беше|ще|излезе|излиза|стана|дойде|възлиза)|банк\w*|такс\w*|данъ[кц]\w*|лихв\w*|вноск\w*"
    r"|комисион\w*|осигуровк\w*|глоб\w*|наем\w*|депозит\w*|капаро\w*|самоучасти\w*|бюджет\w*|спестяван\w*|заем\w*|кредит\w*|ипотек\w*"
    rf"|{_PAST}",
    re.IGNORECASE,
)
# Година на производство има само кола: „Фирмата е от 2015 г.“ не е година на нищо тук.
_PRODUCTION = re.compile(r"модел|производств\w*|произведен\w*", re.IGNORECASE)
# Казан ли е нечий доход, никоя сума в съобщението не е цена: „доходът ми е 3 500 лв., жена ми взима 2 800 лв.“
_INCOME = re.compile(r"доход\w*|заплат\w*|печел\w*|взима\w*|получава\w*|изкарва\w*", re.IGNORECASE)
# „1 800 евро на кв.м“, „650 евро на месец“: цена на единица или за период, не цена на вещта. „30 000 евро за 36
# месеца“ остава цена: така се казва и колата на изплащане.
_RATE_AFTER = re.compile(
    r"\s*(?:на|/)\s*(?:месец|мес\.|годин|год\b|ден\b|дни|час|седмиц|кв\.?\s?м|м2|м²|квадрат|човек|бр\.|брой|нощ)"
    r"|\s*за\s*(?:кв\.?\s?м|м2|м²|квадрат|човек|нощ|ден\b|час)",
    re.IGNORECASE,
)
# „120-150 кв.м“, „24 или 36 месеца“, „до 15 март или до края на април“: избор или диапазон, не стойност.
_CHOICE_BEFORE = re.compile(r"\d\s*(?:или|и|до|-|–|/)\s*$", re.IGNORECASE)
_CHOICE_AFTER = re.compile(r"\s*(?:или|-|–|/)\s", re.IGNORECASE)
# Гола година („а ако е 2018?“) е година на производство само след такава дума; „в 2025 - 55“ не е нищо.
_YEAR_CUE = re.compile(r"\b(?:ако|при|от|модел|година|годината|производств\w*|произведен\w*)\b", re.IGNORECASE)
# „през 2025 г.“ е събитие, не година на производство.
_EVENT_BEFORE = re.compile(r"\b(?:през|в|във|до|след|преди|края на|началото на)\s*$", re.IGNORECASE)
_CONDITIONAL = re.compile(r"\bако\b|\bпри\b", re.IGNORECASE)
# Последващ въпрос по същата кола: „а …“, „ами …“, „ако …“, „при …“ или въпрос; изявление за друго не преизчислява.
_FOLLOW_UP = re.compile(r"^\s*(?:а|ами|или|и)\b|\bако\b|\bпри\b|\bвместо\b|(?<!нали)(?<!нали )\?\s*$", re.IGNORECASE)
# Въпрос за друго, а не за същата кола: по него калкулаторът не се пуска отново.
_ELSEWHERE = re.compile(
    r"апартамент\w*|имот\w*|къща\w*|жилищ\w*|кредит\w*|ипотек\w*|лизинг\w*|заплат\w*|наем\w*|офис\w*|парцел\w*|терен\w*"
    r"|прода\w*|https?://|доход\w*|банк\w*|самоучасти\w*|сметката?\s+(?:е|беше|ще|излезе|излиза|стана|дойде|възлиза)"
    r"|клиент\w*|купувач\w*|продавач\w*|оглед\w*|нотариус\w*|брокер\w*|агенци\w*|обяв\w*|оферт\w*|паркомяст\w*|мазе\w*|гараж\w*"
    r"|стаен\b|стайн\w*|гарсониер\w*|партер\w*|етаж\w*|кв\.?\s?м\b|квадрат\w*",
    re.IGNORECASE,
)
# Фактите от думите на човека, които сами по себе си не променят сметката: горивото не влиза в нея.
_SILENT_FACTS = frozenset({"fuel"})
PARAMS_PREFIX = "Параметри от разговора:"

IMPORT_TRIGGERS = frozenset({"price", "currency", "origin", "mileage_km", "year", "repair", "shipping", "insurance", "parts", "auction_fee", "power_kw"})
# Казано в съобщението, което също влиза в сметката, без само по себе си да я пуска отново.
_SAID_FIELDS = frozenset({"age_years", "repair_currency", "shipping_currency", "insurance_currency", "parts_currency", "auction_fee_currency"})
# Възраст и пробег от думите на човека важат за колата само когато той говори за нея.
_CAR_FACTS = frozenset({"vehicle_age_years", "mileage_km"})

LABELS = {
    "price": "цена", "currency": "валута", "months": "срок", "years": "срок", "interest_rate": "лихва", "percent": "процент",
    "area_sqm": "площ", "rooms": "стаи", "floor": "етаж", "year": "година на производство", "age_years": "възраст",
    "mileage_km": "пробег", "engine_cc": "двигател", "power_kw": "мощност", "power_hp": "мощност", "origin": "държава",
    "city": "град", "deadline": "срок до", "date": "дата", "repair": "ремонт", "shipping": "транспорт", "insurance": "застраховка",
    "parts": "части", "auction_fee": "такса на търга",
}
_CURRENCY_NAMES = {
    "EUR": "евро", "BGN": "лв.", "USD": "долара", "GBP": "паунда", "CHF": "франка", "JPY": "йени", "CAD": "канадски долара",
    "AED": "дирхама", "KRW": "вона", "만원": "만원",
}
_COUNTRIES = {
    "usa": "САЩ", "korea": "Корея", "ch": "Швейцария", "canada": "Канада", "uae": "ОАЕ", "japan": "Япония", "uk": "Великобритания",
    "germany": "Германия", "eu": "ЕС", "bg": "България",
}
_COSTS = ("repair", "parts", "auction_fee", "insurance", "shipping")


# ------------------------------------------------------------------ extraction


def extract(message: str, today: date | None = None) -> dict[str, Any]:
    """Named parameters the message really states: {"price": 37200.0, "currency": "EUR", "months": 36, …}.

    A value named twice with different numbers („80 кв.м и 150 кв.м“, „24 или 36 месеца“) is left out: the message
    allows two readings and the model is better placed to choose.
    """
    today = today or date.today()
    text = re.sub(r"https?://\S+", " ", (message or "")[:TEXT_LIMIT])
    candidates: dict[str, list[Any]] = {}
    unclear: set[str] = set()
    taken: list[tuple[int, int]] = []
    if len(_AMOUNT_RE.findall(text)) > NUMBERS_LIMIT:
        return {}

    def claim(match: re.Match[str]) -> None:
        taken.append(match.span())

    def put(key: str, value: Any, match: re.Match[str] | None = None) -> None:
        if match is not None:
            claim(match)
            if _CHOICE_BEFORE.search(text[max(0, match.start() - 12) : match.start()]) or _CHOICE_AFTER.match(text, match.end()):
                unclear.add(key)
                return
        candidates.setdefault(key, []).append(value)

    for pattern, key in ((_MILEAGE, "mileage_km"), (_AREA, "area_sqm"), (_ENGINE, "engine_cc"), (_KW, "power_kw"), (_HP, "power_hp")):
        for match in pattern.finditer(text):
            put(key, _number(match["n"], match["k"]), match)
    for match in _PERCENT.finditer(text):
        around = text[max(0, match.start() - 30) : match.end() + 30]
        put("interest_rate" if _INTEREST.search(around) else "percent", _number(match["n"], None), match)
    for match in _MONTHS.finditer(text):
        put("months", int(float(_number(match["n"] or match["v"], None))), match)
    _term_or_age(text, put)
    for match in _ROOMS.finditer(text):
        put("rooms", int(match["n"]), match)
    for word, count in _ROOM_WORDS:
        if re.search(rf"(?<!\w){word}", text, re.IGNORECASE):
            put("rooms", count)
    for match in _FLOOR.finditer(text):
        put("floor", int(match["n"] or match["v"]), match)
    for word, level in _FLOOR_WORDS:
        if re.search(rf"(?<!\w){word}", text, re.IGNORECASE):
            put("floor", level)
    _dates(text, put, today)
    # „а ако е от 2015 г.?“ е за колата от разговора и без дума за кола.
    car = bool(_VEHICLE.search(text) or match_make(text) or _PRODUCTION.search(text) or _CONDITIONAL.search(text))
    for match in _YEAR.finditer(text) if car else ():
        # „до 15 март 2027 г.“ е дата, не година на производство; бъдеща година също не е.
        year = int(match["n"] or match["v"])
        if year > today.year or any(start <= match.start("n" if match["n"] else "v") < end for start, end in taken):
            continue
        if match["n"] and _EVENT_BEFORE.search(text[max(0, match.start() - 16) : match.start()]):
            continue
        put("year", year, match)
    found = {key: values[0] for key, values in candidates.items() if key not in unclear and len(set(values)) == 1}
    _money(text, found, taken, today)
    origin = _stated_origin(text)
    if origin and not _PAST_RE.search(text):
        found["origin"] = origin
    cities = {city["city"].lower() for city in _CITY.finditer(text)}
    if len(cities) == 1:
        found["city"] = next(name for name in _CITIES if name.lower() in cities)
    return found


def _stated_origin(text: str) -> str | None:
    """„от Германия“, „американска кола“ or a site: the country the car comes from.

    „продавачът живее в Германия“ names a country without saying the car stands there, and „от Германия или от
    Швейцария“ names two: both are left to the model.
    """
    places = {code for code, pattern in _PLACES if re.search(rf"(?<!\w)(?:{pattern})(?!\w)", text, re.IGNORECASE)}
    if len(places) > 1 or not (_FROM.search(text) or len(places) == 0):
        return None
    return _origin(text)


def _term_or_age(text: str, put: Any) -> None:
    """„кредит за 5 години“ is a term, „кола на 3 години“ is an age.

    „на N години“ is a term only with a loan word shortly before it in the same clause: „ипотека на 20 години“.
    „Колата е на 3 години, кредит за 5 години“ keeps both the age and the term.
    """
    for match in _YEARS_TERM.finditer(text):
        if match[0].split()[0].lower() == "на" and not _TERM_WORDS.search(_clause_before(text, match.start())[-25:]):
            if not _PERSON.search(_clause(text, match)):
                put("age_years", int(float(_number(match["n"], None))), match)
            continue
        put("years", int(float(_number(match["n"], None))), match)


def _clause_before(text: str, position: int) -> str:
    """The text from the last comma, semicolon or full stop up to `position`."""
    parts = _CLAUSE_END.split(text[:position])
    return parts[-1]


def _clause(text: str, match: re.Match[str]) -> str:
    """The clause the match stands in."""
    after = _CLAUSE_END.split(text[match.end() :], maxsplit=1)[0]
    return _clause_before(text, match.start()) + match[0] + after


def _dates(text: str, put: Any, today: date) -> None:
    for match in _NUMERIC_DATE.finditer(text):
        try:
            when = date(int(match["y"]), int(match["m"]), int(match["d"]))
        except ValueError:
            continue
        _place_date(text, match, when, put)
    for match in _TEXT_DATE.finditer(text):
        month = _MONTH_NAMES.index(match["mon"].lower()) + 1
        year = int(match["y"]) if match["y"] else today.year
        try:
            when = date(year, month, int(match["d"]))
        except ValueError:
            continue
        if not match["y"] and when < today:
            when = when.replace(year=year + 1)
        _place_date(text, match, when, put)


def _place_date(text: str, match: re.Match[str], when: date, put: Any) -> None:
    before = text[max(0, match.start() - 24) : match.start()]
    put("deadline" if _DEADLINE.search(before) else "date", when.isoformat(), match)


def _money(text: str, found: dict[str, Any], taken: list[tuple[int, int]], today: date) -> None:
    """The price and the known costs. Every amount with a currency is claimed, so no bare number reads it again."""
    prices, costs = _amounts(text)
    for name, (value, code) in costs.items():
        found[name] = value
        if code != "EUR":
            found[f"{name}_currency"] = code
    for match in _MONEY.finditer(text):
        taken.append(match.span())
    repair = bare_repair(text)
    if repair:
        taken.append(repair.span())
    prices = [] if _INCOME.search(text) else [item for item in prices if not _about_other_money(text, item)]
    if prices:
        # Две различни цени („10 000 долара, тоест 9 000 евро“) са две четения: нито една не се записва.
        if len(set(prices)) == 1:
            found["price"], found["currency"] = prices[0]
        return
    bare = _bare_price(text, taken, today)
    if bare is not None:
        found.setdefault(*bare)
    # „а в долари 20 000?“: голата цена и казаната валута се записват заедно. „в долари или в евро?“ не казва нищо.
    codes = {_currency_code(only["word"]) for only in _ONLY_CURRENCY.finditer(text)}
    if len(codes) == 1:
        found["currency"] = codes.pop()


def _currency_code(word: str) -> str:
    return next(code for code, pattern in _CURRENCY_WORDS if re.match(pattern, word, re.IGNORECASE))


def _about_other_money(text: str, item: tuple[float, str]) -> bool:
    """„доход над 2500 лв.“, „сметката е 450 лева“: money that is no price of the thing talked about."""
    return any(
        money_of(match) == item
        and (_NOT_A_PRICE.search(_clause_before(text, match.start())[-40:]) or _RATE_AFTER.match(text, match.end()))
        for match in _MONEY.finditer(text)
    )


def _bare_price(text: str, taken: list[tuple[int, int]], today: date) -> tuple[str, Any] | None:
    """„а ако е 37 200?“: a number large enough to be a price, with no unit and not already read as something else.

    „а ако е 2018?“ with no currency word anywhere is a year of production, not a price. „транспорт 1500“ is the cost
    it names. A number glued to a letter („320d“, „Е220“) or followed by a noun („350 клиенти“) is neither.
    """
    for match in _BARE.finditer(text):
        if any(start <= match.start() < end for start, end in taken):
            continue
        if (match.start() and text[match.start() - 1].isalpha()) or (match.end() < len(text) and text[match.end()].isalpha()):
            continue
        before = text[max(0, match.start() - 16) : match.start()]
        # Част от телефон, ЕГН, код или друг дълъг номер не е цена.
        if match["n"].startswith("0") or re.search(r"\d\s*$", before) or _NOT_PRICE_BEFORE.search(before):
            continue
        following = _NEXT_WORD.match(text, match.end())
        if following and following[1].lower() not in _FUNCTION_WORDS:
            continue
        value = _number(match["n"], match["k"])
        if not match["k"] and value >= 10**MAX_BARE_DIGITS:
            continue
        clause = _clause_before(text, match.start())[-40:]
        if not match["k"] and match["n"].isdigit() and FIRST_YEAR <= value <= today.year + 1 and not _ANY_CURRENCY.search(text):
            if _YEAR_CUE.search(clause):
                return "year", int(value)
            continue
        if value < MIN_BARE_PRICE:
            continue
        if _NOT_A_PRICE.search(clause) or _INCOME.search(text) or _RATE_AFTER.match(text, match.end()):
            return None
        cost = _cost_name(text[: match.start()], text[match.end() : match.end() + 24])
        return (cost or "price", value)
    return None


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


def track(previous: dict[str, Any] | None, message: str) -> dict[str, Any]:
    """The conversation's parameters after this message."""
    return merge(previous, extract(message))


def params_prompt(state: dict[str, Any]) -> str:
    """„Параметри от разговора: цена 37 200 евро, срок 36 месеца (променено сега: цена)“ for the model."""
    values = dict(state.get("values") or {})
    parts = [text for key in LABELS if key in values and (text := _describe(key, values))]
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


def _describe(key: str, values: dict[str, Any]) -> str:
    value = values[key]
    label = LABELS[key]
    if key == "price":
        code = values.get("currency")
        return f"{label} {format_number(value)}{' ' + _CURRENCY_NAMES.get(code, code) if code else ''}"
    if key == "currency":
        return "" if "price" in values else f"{label} {_CURRENCY_NAMES.get(value, value)}"
    if key in _COSTS:
        code = values.get(f"{key}_currency") or "EUR"
        return f"{label} {format_number(value)} {_CURRENCY_NAMES.get(code, code)}"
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
        return f"от {_COUNTRIES.get(value, value)}"
    if key in {"deadline", "date"}:
        return f"{label} {bg_day(value)}"
    return f"{label} {value}"


def format_number(value: Any) -> str:
    """37200.0 → „37 200“, 4.5 → „4,5“; a value that is no number is shown as it is."""
    try:
        number = float(value)
    except (ValueError, TypeError):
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


def import_request(message: str, state: dict[str, Any] | None, today: date | None = None) -> dict[str, Any] | None:
    """Calculator arguments for this message, with what the conversation already settled filled in.

    A full question is read as before. A follow-up that changes only the price, the origin or another import value
    reuses the last calculation with the change applied. Only the first lines are read: a pasted text is long, a
    parameter is short.
    """
    message = message or ""
    text = message[:TEXT_LIMIT]
    direct = None if re.search(r"https?://", message) else import_arguments(text)
    if direct:
        return direct
    state = state or {}
    remembered = state.get("import")
    if not remembered or _ELSEWHERE.search(text):
        return None
    about_car = bool(_VEHICLE.search(text) or match_make(text))
    facts = {key: value for key, value in buyer_facts(text, today).items() if about_car or key not in _CAR_FACTS}
    # Само казаното в това съобщение се слага върху последната сметка: цената на апартамента отпреди не е на колата.
    stated = extract(text, today)
    if not about_car:
        stated.pop("age_years", None)
        if not _FOLLOW_UP.search(text):
            stated.pop("year", None)
    fields = import_fields({key: value for key, value in stated.items() if key in IMPORT_TRIGGERS or key in _SAID_FIELDS}, today)
    changed = {key for key, value in fields.items() if remembered.get(key) != value}
    changed |= {key for key, value in facts.items() if key not in _SILENT_FACTS and remembered.get(key) != value}
    if not changed:
        return None
    # Изявление („Той кара Mercedes от 2012 г.“, „Купувачът е от Варна, продавачът живее в Германия“) не е промяна
    # по колата: преизчислява само въпрос или „а …“/„ако …“, или изрично казан разход по нея (ремонт, транспорт).
    if not (_FOLLOW_UP.search(text) or changed & set(_COSTS)):
        return None
    arguments = {**remembered, **fields, **facts}
    if "cost_currencies" in fields or "cost_currencies" in remembered:
        arguments["cost_currencies"] = {**(remembered.get("cost_currencies") or {}), **(fields.get("cost_currencies") or {})}
    if "origin" in changed:
        # Сайтът носи таксите на своята държава; при друга държава отпада.
        arguments.pop("platform", None)
    return arguments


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
