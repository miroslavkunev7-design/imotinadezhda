"""Numbers with their units from Bulgarian text, kept per conversation and changed only when the person changes them.

„А ако е 37 200?“ after a full question changes only the price: the origin, the term and the rest stay as they were,
and the import calculator runs again with the remembered values. Nothing here guesses: a number without a unit is
taken only as a price, and only when it is large enough to be one.
"""

from __future__ import annotations

import re
from datetime import date
from typing import Any

from core.domain.import_intent import _AMOUNT, _SCALE, _VEHICLE, _amounts, _number, _origin, buyer_facts, import_arguments
from core.domain.listings import match_make

HISTORY_LIMIT = 40
MIN_BARE_PRICE = 200

_NUM = rf"(?P<n>{_AMOUNT})\s*(?P<k>{_SCALE})?"
_SMALL = r"(?P<n>(?<![\d.,])\d{1,3}(?:[.,]\d{1,2})?(?![\d]))"
_MONTHS = re.compile(rf"{_SMALL}\s*(?:месец\w*|мес\.)|(?P<v>(?<![\d.,])\d{{1,3}})\s*(?:месечни\s+)?вноск\w*", re.IGNORECASE)
_YEARS_TERM = re.compile(
    rf"(?:за|срок(?:\s+от)?|период(?:\s+от)?|на)\s+{_SMALL}\s*(?:години|год\.?|г\.)(?!\s*(?:е|са)\b)", re.IGNORECASE
)
_AGE = re.compile(rf"\bна\s+{_SMALL}\s*(?:години|год\.?|г\.)", re.IGNORECASE)
_TERM_WORDS = re.compile(r"кредит|лизинг|ипотек|срок|изплащ|разсроч|вноск|заем", re.IGNORECASE)
# „жена ми е на 35 години“ не е възраст на колата.
_PERSON = re.compile(r"\bсъм\b|\bжена|\bмъж\w*|\bсин(?:ът|а|ове|овете)?\b|\bдъщер|\bдете|\bдеца|\bбаща|\bмайка|\bбаба|\bдядо|\bтой\b|\bтя\b|\bбрат|\bсестра|\bклиент", re.IGNORECASE)
_PERCENT = re.compile(rf"{_SMALL}\s*(?:%|процент\w*|на сто)", re.IGNORECASE)
_INTEREST = re.compile(r"лихв\w*|гпр|годишн\w*", re.IGNORECASE)
_AREA = re.compile(rf"{_NUM}\s*(?:кв\.?\s?м\.?|квадрат\w*|m2|м2|м²)(?!\w)", re.IGNORECASE)
_ROOMS = re.compile(r"(?P<n>(?<![\d.,])\d{1,2})\s*-?\s*(?:стаен|стайн\w*|стаи|стая)\b", re.IGNORECASE)
_ROOM_WORDS = (("едностаен", 1), ("гарсониера", 1), ("двустаен", 2), ("тристаен", 3), ("четиристаен", 4), ("петстаен", 5))
_FLOOR = re.compile(r"(?P<n>(?<![\d.,])\d{1,2})\s*-?\s*(?:ти|ви|ри|ми|и)?\s*етаж|етаж\s*(?P<v>(?<![\d.,])\d{1,2})(?!\d)", re.IGNORECASE)
_FLOOR_WORDS = (("партер", 0), ("първи етаж", 1), ("втори етаж", 2), ("трети етаж", 3), ("четвърти етаж", 4), ("пети етаж", 5), ("шести етаж", 6))
_YEAR = re.compile(r"(?<![\d.,])(?P<n>19[89]\d|20[0-3]\d)(?![\d.,]*\d)\s*(?:г\.|г\b|год\w*)|(?:от|модел|производство|произведен\w*)\s+(?P<v>19[89]\d|20[0-3]\d)(?![\d.,])", re.IGNORECASE)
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
# Друга валута без число: „а в долари?“ сменя само валутата.
_ONLY_CURRENCY = re.compile(r"\b(?:в|във|на)\s+(?P<word>долар\w*|евро|лев\w*|лв\.?|паунд\w*|франк\w*|йен\w*)", re.IGNORECASE)
_CURRENCY_WORDS = (("USD", r"долар"), ("EUR", r"евро"), ("BGN", r"лев|лв"), ("GBP", r"паунд"), ("CHF", r"франк"), ("JPY", r"йен"))
_CITIES = (
    "София", "Пловдив", "Варна", "Бургас", "Русе", "Стара Загора", "Плевен", "Габрово", "Велико Търново", "Севлиево", "Трявна",
    "Дряново", "Шумен", "Сливен", "Добрич", "Хасково", "Пазарджик", "Благоевград", "Враца", "Видин", "Монтана", "Ловеч",
    "Търговище", "Разград", "Силистра", "Кюстендил", "Перник", "Ямбол", "Кърджали", "Смолян", "Троян", "Казанлък", "Асеновград",
    "Димитровград", "Горна Оряховица", "Несебър", "Созопол", "Банско", "Сандански", "Карлово", "Свищов", "Ботевград", "Самоков",
)
_CITY = re.compile(rf"(?<!\w)(?P<city>{'|'.join(sorted(_CITIES, key=len, reverse=True))})(?!\w)", re.IGNORECASE)
# Числа с тези единици не са цена; другите голи числа са.
_UNITS = r"км|километра|месец|мес\.|години|год|г\.|%|процент|на сто|кв|квадрат|m2|м2|м²|стаи|стая|стаен|етаж|куб|см3|см³|cc|кубика|kw|квт|к\.\s?с|кс\b|hp|конски|вноск|бр\.|броя|души|човека|дни|ден|часа|часове|минути|литра|л\b|тона|кг"
_BARE = re.compile(rf"{_NUM}(?!\s*(?:{_UNITS}))(?![\d.,/:])", re.IGNORECASE)
_NOT_PRICE_BEFORE = re.compile(r"(?:\bпреди|\bслед|\bетаж|\bгодина|\bмодел|\bтел\.?|\bномер|№|\bстр\.?|\bчл\.?)\s*$", re.IGNORECASE)
# Въпрос за друго, а не за същата кола: по него калкулаторът не се пуска отново.
_ELSEWHERE = re.compile(
    r"апартамент\w*|имот\w*|къща\w*|жилищ\w*|кредит\w*|ипотек\w*|лизинг\w*|заплат\w*|наем\w*|офис\w*|парцел\w*|терен\w*"
    r"|прода(?:вам|м|жба)\w*|https?://",
    re.IGNORECASE,
)

IMPORT_TRIGGERS = frozenset({"price", "currency", "origin", "mileage_km", "year", "repair", "shipping", "insurance", "parts", "auction_fee", "power_kw"})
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
    """Named parameters the message really states: {"price": 37200.0, "currency": "EUR", "months": 36, …}."""
    text = re.sub(r"https?://\S+", " ", message or "")
    found: dict[str, Any] = {}
    taken: list[tuple[int, int]] = []

    def claim(match: re.Match[str]) -> None:
        taken.append(match.span())

    for match in _MILEAGE.finditer(text):
        found.setdefault("mileage_km", _number(match["n"], match["k"]))
        claim(match)
    for match in _AREA.finditer(text):
        found.setdefault("area_sqm", _number(match["n"], match["k"]))
        claim(match)
    for match in _ENGINE.finditer(text):
        found.setdefault("engine_cc", _number(match["n"], match["k"]))
        claim(match)
    for match in _KW.finditer(text):
        found.setdefault("power_kw", _number(match["n"], match["k"]))
        claim(match)
    for match in _HP.finditer(text):
        found.setdefault("power_hp", _number(match["n"], match["k"]))
        claim(match)
    for match in _PERCENT.finditer(text):
        around = text[max(0, match.start() - 30) : match.end() + 30]
        found.setdefault("interest_rate" if _INTEREST.search(around) else "percent", _number(match["n"], None))
        claim(match)
    for match in _MONTHS.finditer(text):
        found.setdefault("months", int(float(_number(match["n"] or match["v"], None))))
        claim(match)
    _term_or_age(text, found, claim)
    for match in _ROOMS.finditer(text):
        found.setdefault("rooms", int(match["n"]))
        claim(match)
    for word, count in _ROOM_WORDS:
        if "rooms" not in found and re.search(rf"(?<!\w){word}", text, re.IGNORECASE):
            found["rooms"] = count
    for match in _FLOOR.finditer(text):
        found.setdefault("floor", int(match["n"] or match["v"]))
        claim(match)
    for word, level in _FLOOR_WORDS:
        if "floor" not in found and re.search(rf"(?<!\w){word}", text, re.IGNORECASE):
            found["floor"] = level
    for match in _YEAR.finditer(text):
        found.setdefault("year", int(match["n"] or match["v"]))
        claim(match)
    _dates(text, found, claim, today or date.today())
    _money(text, found, taken)
    origin = _origin(text)
    if origin:
        found["origin"] = origin
    city = _CITY.search(text)
    if city:
        found["city"] = next(name for name in _CITIES if name.lower() == city["city"].lower())
    return found


def _term_or_age(text: str, found: dict[str, Any], claim: Any) -> None:
    """„кредит за 5 години“ is a term, „кола на 3 години“ is an age."""
    term_talk = bool(_TERM_WORDS.search(text))
    for match in _YEARS_TERM.finditer(text):
        if match[0].split()[0].lower() == "на" and not term_talk:
            continue
        found.setdefault("years", int(float(_number(match["n"], None))))
        claim(match)
    if term_talk or _PERSON.search(text):
        return
    for match in _AGE.finditer(text):
        found.setdefault("age_years", int(float(_number(match["n"], None))))
        claim(match)


def _dates(text: str, found: dict[str, Any], claim: Any, today: date) -> None:
    for match in _NUMERIC_DATE.finditer(text):
        try:
            when = date(int(match["y"]), int(match["m"]), int(match["d"]))
        except ValueError:
            continue
        _place_date(text, match, when, found)
        claim(match)
    for match in _TEXT_DATE.finditer(text):
        month = _MONTH_NAMES.index(match["mon"].lower()) + 1
        year = int(match["y"]) if match["y"] else today.year
        try:
            when = date(year, month, int(match["d"]))
        except ValueError:
            continue
        if not match["y"] and when < today:
            when = when.replace(year=year + 1)
        _place_date(text, match, when, found)
        claim(match)


def _place_date(text: str, match: re.Match[str], when: date, found: dict[str, Any]) -> None:
    before = text[max(0, match.start() - 24) : match.start()]
    found.setdefault("deadline" if _DEADLINE.search(before) else "date", when.isoformat())


def _money(text: str, found: dict[str, Any], taken: list[tuple[int, int]]) -> None:
    prices, costs = _amounts(text)
    for name, (value, code) in costs.items():
        found[name] = value
        if code != "EUR":
            found[f"{name}_currency"] = code
    if prices:
        found["price"], found["currency"] = prices[0]
        return
    bare = _bare_price(text, taken)
    if bare is not None:
        found["price"] = bare
    only = _ONLY_CURRENCY.search(text)
    if only and not re.search(r"\d", text):
        found["currency"] = next(code for code, pattern in _CURRENCY_WORDS if re.match(pattern, only["word"], re.IGNORECASE))


def _bare_price(text: str, taken: list[tuple[int, int]]) -> float | None:
    """„а ако е 37 200?“: a number large enough to be a price, with no unit and not already read as something else."""
    for match in _BARE.finditer(text):
        if any(start <= match.start() < end for start, end in taken):
            continue
        before = text[max(0, match.start() - 12) : match.start()]
        # Част от телефон или друг дълъг номер не е цена.
        if match["n"].startswith("0") or re.search(r"\d\s*$", before) or _NOT_PRICE_BEFORE.search(before):
            continue
        value = _number(match["n"], match["k"])
        if value >= MIN_BARE_PRICE:
            return value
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
    """37200.0 → „37 200“, 4.5 → „4,5“."""
    number = float(value)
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
    reuses the last calculation with the change applied.
    """
    direct = import_arguments(message)
    if direct:
        return direct
    state = state or {}
    remembered = state.get("import")
    if not remembered or _ELSEWHERE.search(message or ""):
        return None
    changed = set(state.get("changed") or [])
    about_car = bool(_VEHICLE.search(message) or match_make(message))
    facts = {key: value for key, value in buyer_facts(message, today).items() if about_car or key not in _CAR_FACTS}
    if not (changed & IMPORT_TRIGGERS or facts or (about_car and "age_years" in changed)):
        return None
    arguments = {**remembered, **import_fields(state.get("values") or {}, today), **facts}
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
    """Keep the arguments of the last calculation, so that the next change recomputes from them."""
    state["import"] = {key: value for key, value in arguments.items() if isinstance(value, (str, int, float, bool, dict, list))}
    values = state.setdefault("values", {})
    for key in ("price", "currency", "origin", "mileage_km"):
        if key in arguments and key not in values:
            values[key] = arguments[key]
