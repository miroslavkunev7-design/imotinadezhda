"""Parameters of a conversation: the local model reads one message into a small JSON, the code checks and decides.

A cheap gate (a digit next to a unit word, or an import already computed in this conversation) says whether the
model is asked at all; when it stays shut, nothing here runs and the chat is as it was. The model's answer is believed
only where the code can check it: every number must stand in the message, every text must be quoted from it, and the
comparisons and the computation are done here, never by the model. Missing, broken or empty JSON changes nothing.
"""

from __future__ import annotations

import logging
import re
from datetime import date
from typing import Any

from core.domain.import_intent import (
    _ADJECTIVES,
    _AMOUNT,
    _CODES,
    _MONEY,
    _PLACES,
    _SCALE,
    _SITES,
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

# Първият ред е отличителен: тестовете познават подсказката по него.
PARAMS_PROMPT = """Ти четеш параметри от едно съобщение в разговор за имоти, коли и кредити.
Върни САМО един JSON обект, без markdown и без обяснения:
{"about": "car|property|loan|other", "changed": {...}, "not_a_parameter": ["..."]}
В "changed" влизат само стойности, които ТОВА съобщение казва като текущи параметри на това, за което се говори. Ключове:
price (цена на вещта), currency (EUR|USD|BGN|GBP|CHF|JPY), origin (държавата на колата, както е написана), months или
years (срок), interest_rate, percent, area_sqm, rooms, floor, city, year (година на производство), age_years, mileage_km
(пробег), engine_cc, power_kw, power_hp, repair, shipping, insurance, parts (разходи по вноса), cost_currency (валутата
на разхода, ако не е евро), deadline (ГГГГ-ММ-ДД).
Правила: числата пиши като числа, точно както са в текста (80 000 евро -> 80000). Ключ без казана стойност изпусни или
дай null. Не отгатвай, не смятай и не превръщай валути. Не са параметри: минали разходи и сделки (платих, купихме,
миналата година), телефони, ЕГН, номера на обяви, модели (320d), екологичен клас Евро 5, разстояния, доходи, такси,
данъци, мита, вноски, наем, цени на квадрат или на месец, часове и дати на срещи, няколко оферти наведнъж, избор с
„или“, въпрос за смятане или валутен курс. Такива числа изброй с по една дума в "not_a_parameter".
"about" е за какво е съобщението: car (колата от разговора), property (имот), loan (кредит) или other."""

ABOUT = ("car", "property", "loan", "other")
# Числови параметри и разумните им граници; извън тях стойността е сгрешено четене.
_NUMBERS: dict[str, tuple[float, float]] = {
    "price": (1, 1e9), "interest_rate": (0, 100), "percent": (0, 100), "area_sqm": (1, 1e6), "mileage_km": (0, 3e6),
    "engine_cc": (50, 50000), "power_kw": (1, 5000), "power_hp": (1, 5000), "repair": (1, 1e8), "shipping": (1, 1e8),
    "insurance": (1, 1e8), "parts": (1, 1e8), "auction_fee": (1, 1e8),
}
_INTEGERS: dict[str, tuple[int, int]] = {"months": (1, 600), "years": (1, 60), "age_years": (1, 80), "rooms": (1, 50), "floor": (0, 150)}
_TEXTS = ("currency", "cost_currency", "origin", "city", "deadline", "date", "year")
_LIST_LIMIT = 12

# Цифра и дума за мерна единица или валута: само тогава моделът се пита. „Евро 5“ също минава през портата: моделът
# казва, че не е валута, а кодът не приема валута без сума до нея.
_DIGIT = re.compile(r"\d")
_UNIT = re.compile(
    r"евро|€|\bлв\b|\bлв\.|\bлева?\b|долар|\$|\busd\b|\beur\b|\bbgn\b|паунд|франк|йен|%|процент|кв\.?\s?м|м2|м²|квадрат"
    r"|месец|мес\.|годин|\bг\.|стаи|стая|стаен|етаж|\bкм\b|километ|куб|к\.\s?с\.|\bкс\b|\bkw\b|квт|вноск|лихв",
    re.IGNORECASE,
)
# Без цифра, при вече сметнат внос: „а от Германия?“, „а в долари?“, „ако я купя на фирма?“ също са промяна по колата.
_CAR_CHANGE = re.compile(
    rf"(?<!\w)(?:{'|'.join(pattern for _, pattern in _PLACES)}|{'|'.join(pattern for _, pattern in _ADJECTIVES)}"
    r"|долар\w*|евро|лева?|лв|паунд\w*|франк\w*|йен\w*|фирма\w*|частно\s+лице)(?!\w)",
    re.IGNORECASE,
)
_URL = re.compile(r"https?://\S+")
_NUMBER_FORMS = re.compile(rf"(?P<n>{_AMOUNT})\s*(?P<k>{_SCALE})?", re.IGNORECASE)
_PLAIN_NUMBER = re.compile(r"\d[\d .,'\u00a0]*")
# „а в долари?“: валута без сума до нея. „на Евро 5“ е екологична категория.
_ONLY_CURRENCY = re.compile(
    r"\b(?:в|във|на|към)\s+(?P<word>долар(?:а|и|ите)?|евро|лева?|лв\.?|паунд(?:а|и|ите)?|франк(?:а|ове|овете)?|йен(?:а|и|ите)?)(?!\w)(?!\s*\d)",
    re.IGNORECASE,
)
# Числа с думи: „тристаен“ е 3 стаи, „партер“ е етаж 0, „на две години“ е 2. Цели думи, за да не е „петък“ пет.
_WORD_NUMBERS = (
    (r"едностаен|едностайн\w*|гарсониер\w*|първи|един|една|едно", 1), (r"двустаен|двустайн\w*|втори|две|два", 2),
    (r"тристаен|тристайн\w*|трети|три", 3), (r"четиристаен|четиристайн\w*|четвърти|четири", 4), (r"петстаен|петстайн\w*|пети|пет", 5),
    (r"шести|шест", 6), (r"седми|седем", 7), (r"осми|осем", 8), (r"девети|девет", 9), (r"десети|десет", 10), (r"дванадесет|дванайсет", 12),
    (r"партер\w*", 0),
)
_MONTH_NAMES = ("януари", "февруари", "март", "април", "май", "юни", "юли", "август", "септември", "октомври", "ноември", "декември")
_CITIES = (
    "София", "Пловдив", "Варна", "Бургас", "Русе", "Стара Загора", "Плевен", "Габрово", "Велико Търново", "Севлиево", "Трявна",
    "Дряново", "Шумен", "Сливен", "Добрич", "Хасково", "Пазарджик", "Благоевград", "Враца", "Видин", "Монтана", "Ловеч",
    "Търговище", "Разград", "Силистра", "Кюстендил", "Перник", "Ямбол", "Кърджали", "Смолян", "Троян", "Казанлък", "Асеновград",
    "Димитровград", "Горна Оряховица", "Несебър", "Созопол", "Банско", "Сандански", "Карлово", "Свищов", "Ботевград", "Самоков",
)
PARAMS_PREFIX = "Параметри от разговора:"

# Параметрите на колата, с които калкулаторът смята наново.
IMPORT_TRIGGERS = frozenset({"price", "currency", "origin", "mileage_km", "year", "age_years", "repair", "shipping", "insurance", "parts", "auction_fee", "power_kw"})
# Фактите за купувача и документите от думите на човека (детерминиран код): числата идват само от прочетения JSON.
_BUYER_FACTS = frozenset({"buyer", "new_vehicle", "eur1", "fta", "margin_scheme"})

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


# ------------------------------------------------------------------ the gate


def gate(message: str, state: dict[str, Any] | None) -> bool:
    """Whether the model is asked about this message at all. Linear in the length of the message.

    A digit next to a unit or currency word, or a digit in a conversation with a computed import, opens the gate.
    With a computed import a country, currency or buyer word opens it as well („а от Германия?“). Everything else
    is ordinary talk and leaves the chat exactly as it was.
    """
    text = _URL.sub(" ", message or "")
    remembered = bool((state or {}).get("import"))
    if _DIGIT.search(text):
        return remembered or bool(_UNIT.search(text))
    return remembered and bool(_CAR_CHANGE.search(text[:MATERIAL_LIMIT]))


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
    """One model call: the message and the current parameters in, a checked {"about", "changed"} out.

    None when the model fails, answers no JSON or JSON of the wrong shape. A failure here never reaches the person.
    """
    text = material(message)
    current = _parts(dict((state or {}).get("values") or {}))
    messages = [
        {"role": "system", "content": PARAMS_PROMPT},
        {"role": "user", "content": f"Текущи параметри: {', '.join(current) if current else 'няма'}.\n{MATERIAL} Съобщение:\n{text}"},
    ]
    try:
        data = await ask_json(llm, messages, model, num_predict=NUM_PREDICT)
    except Exception:  # noqa: BLE001 - четенето на параметри не бива да спре отговора
        log.exception("параметрите не се прочетоха")
        return None
    return validate(data, text, today)


def validate(data: Any, text: str, today: date | None = None) -> dict[str, Any] | None:
    """The model's JSON, kept only where the code can check it against the text it was given.

    Unknown keys, wrong types, numbers that stand nowhere in the text and texts that are not quoted from it are
    dropped. None when the whole answer is unusable.
    """
    if not isinstance(data, dict) or not isinstance(data.get("changed"), dict):
        return None
    about = data.get("about")
    if about not in ABOUT:
        return None
    today = today or date.today()
    numbers = grounded_numbers(text)
    changed: dict[str, Any] = {}
    for key, value in data["changed"].items():
        if value is None or not isinstance(key, str):
            continue
        checked = _check(key, value, text, numbers, today)
        if checked is not None:
            changed[key] = checked
    # Цена и валута са една стойност: отпадне ли едната, отпада и другата, иначе старата валута се лепи за новата цена.
    if {"price", "currency"} <= {key for key, value in data["changed"].items() if value is not None} and not {"price", "currency"} <= set(changed):
        changed.pop("price", None)
        changed.pop("currency", None)
    # Валутата на разхода важи за разходите от същото съобщение: „ремонт 2 000 лева“ не прави по-късния транспорт в левове.
    code = changed.pop("cost_currency", None)
    for name in _COSTS if code else ():
        if name in changed:
            changed[f"{name}_currency"] = code
    noise = data.get("not_a_parameter")
    listed = [item for item in noise if isinstance(item, str) and len(item) <= 40][:_LIST_LIMIT] if isinstance(noise, list) else []
    return {"about": about, "changed": changed, "not_a_parameter": listed}


def grounded_numbers(text: str) -> set[float]:
    """Every number the text holds, in every form it can be read: „80 000“, „80000“, „80.000“ and „80 хил.“ are 80000."""
    found: set[float] = set()
    for match in _NUMBER_FORMS.finditer(text):
        try:
            found.add(_number(match["n"], None))
            if match["k"]:
                found.add(_number(match["n"], match["k"]))
        except ValueError:
            continue
    lowered = text.lower()
    found.update(float(value) for pattern, value in _WORD_NUMBERS if re.search(rf"(?<!\w)(?:{pattern})(?!\w)", lowered))
    return found


def _as_number(value: Any) -> float | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str) and _PLAIN_NUMBER.fullmatch(value.strip()):
        try:
            return _number(value.strip(), None)
        except ValueError:
            return None
    return None


def _grounded(value: float, numbers: set[float]) -> bool:
    return any(abs(value - known) <= 1e-6 * max(1.0, abs(known)) for known in numbers)


def _check(key: str, value: Any, text: str, numbers: set[float], today: date) -> Any:
    """One field of the model's answer: the right type, within bounds and found in the text, else None."""
    if key in _NUMBERS:
        number = _as_number(value)
        low, high = _NUMBERS[key]
        return number if number is not None and low <= number <= high and _grounded(number, numbers) else None
    if key in _INTEGERS:
        number = _as_number(value)
        low, high = _INTEGERS[key]
        if number is None or not number.is_integer() or not low <= number <= high or not _grounded(number, numbers):
            return None
        return int(number)
    if key == "year":
        number = _as_number(value)
        if number is None or not number.is_integer() or not FIRST_YEAR <= number <= today.year or not _grounded(number, numbers):
            return None
        return int(number)
    if key not in _TEXTS or not isinstance(value, str) or not value.strip():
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
    return value if _date_grounded(value, text) else None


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
    """A city is kept only when it is written in the message, and under its usual name when it is a known one."""
    if len(value) > 40 or value.lower() not in text.lower():
        return None
    return next((name for name in _CITIES if name.lower() == value.lower()), value)


def _date_grounded(iso: str, text: str) -> bool:
    """„2027-03-15“ is kept only when the text says 15.03.2027, 15 март or 15-ти март."""
    try:
        when = date.fromisoformat(iso)
    except ValueError:
        return False
    numeric = rf"(?<!\d)0?{when.day}[./]0?{when.month}(?:[./]{when.year})?(?!\d)"
    named = rf"(?<!\d)0?{when.day}(?:-?(?:ти|ви|ри|ми))?\s+{_MONTH_NAMES[when.month - 1]}"
    return bool(re.search(numeric, text) or re.search(named, text, re.IGNORECASE))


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
    facts = {key: value for key, value in buyer_facts(material(message), today).items() if key in _BUYER_FACTS}
    changed = {key for key, value in {**fields, **facts}.items() if remembered.get(key) != value}
    if not changed:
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
