"""The parameters of a message read by code alone: no model call, silence where the message is not clear.

A number counts only next to the word that gives it its meaning (core/params holds those rules) and only when it can
be one thing; the topic is the nearest named object before it, or the one the conversation is on. Several offers, a
choice with „или“, a past deal and somebody else's flat change nothing. The model is worth asking in one case only:
a computed import, a short follow-up about it, and a number the words do not settle.
"""

from __future__ import annotations

import re
from datetime import date
from typing import Any

from core.domain.calc_intent import CalcRequest, _asked_operations
from core.domain.import_intent import _ADJECTIVES, _ANY_PLACE, _CAR, _VEHICLE
from core.domain.listings import match_make
from core.params import (
    _CAR_ONLY,
    _CITIES,
    _COSTS,
    _FOLLOW_UP,
    _MONTH_NAMES,
    _PROPERTY_ONLY,
    FOLLOW_UP_LIMIT,
    Place,
    _check,
    _city,
    _places,
    by_topic,
    gate,
    material,
    number_places,
    validate,
)

_ROOMS = r"(?:едно|дву|три|четири|пет)ста(?:ен|йн)"
_OBJECTS = {
    "property": rf"апартамент\w*|жилищ\w*|имот\w*|къщ\w*|вил(?:а|ата|и|ите)|{_ROOMS}\w*|гарсониер\w*|мезонет\w*|парцел\w*|магазин\w*|офис\w*|гараж\w*|паркомяст\w*",
    "loan": r"кредит\w*|ипотек\w*|заем\w*|лизинг\w*",
    "car": rf"{_CAR}",
}
_OBJECT = re.compile(rf"(?<!\w)(?:{'|'.join(f'(?P<{topic}>{words})' for topic, words in _OBJECTS.items())})(?!\w)", re.IGNORECASE)
# Нечленувано име („къща“, „тристаен“) въвежда друг имот; „апартаментът“ и „този апартамент“ са същият.
_ANOTHER = re.compile(
    rf"(?<!този )(?<!тази )(?<!това )(?<!същия )(?<!същата )(?<!\w)(?:апартамент|жилище|имот|къща|вила|гарсониера|мезонет|парцел|магазин|офис|гараж|паркомясто|{_ROOMS})(?!\w)",
    re.IGNORECASE,
)
# Човекът пита, търси или променя. Разказ без въпрос се чете само като описание („Къща в Бояна, 200 кв.м“) или когато
# разговорът вече има стойности за същото нещо („Цената вече е 115 000“).
_WANTS = re.compile(
    r"\?|(?<!\w)(?:търс(?:я|им|ят|и)|иска[мш]\w*|бюджет\w*|намери\w*|дай|покажи\w*|сметни\w*|изчисли\w*|ако|нека|промен\w+|вместо|всъщност|по-добре|по-скоро)(?!\w)"
    r"|^\s*(?:а|ами|и|пък)\s|^\s*(?:до|под|над|поне|максимум|минимум|макс\.?|мин\.?)\s+\d",
    re.IGNORECASE,
)
_VERB = re.compile(r"(?<!\w)(?:е|са|беше|бяха|има|имаме|имам|взима|дава|струва|продава\w*|купува\w*|взех\w*|купих\w*|продадох\w*)(?!\w)", re.IGNORECASE)
# Минала сделка или чужд имот: числата в същата част на изречението не са от сегашната работа.
_NOT_OURS = re.compile(
    r"(?<!\w)(?:платих\w*|платил\w*|купих\w*|купил\w*|продад\w+|подписах\w*|взех\w*|беше|бяха|бил[аои]?|(?<!ще )(?<!ще ми )(?<!ще ни )излезе|минал(?:а|ата|ия|ият|ото|ите)|преди"
    r"|съсед\w*|колег\w*|приятел\w*|братовчед\w*)(?!\w)",
    re.IGNORECASE,
)
_CHOICE_BEFORE = re.compile(r"\d[^\d\n]{0,14}(?:или|[-–])\s*$|(?<!\w)между\s[^\n]{0,24}\sи\s*$", re.IGNORECASE)
_CHOICE_AFTER = re.compile(r"[^\d\n]{0,14}(?:(?<!\w)или|[-–])\s*\d", re.IGNORECASE)
_AT_MOST = re.compile(r"(?<!\w)(?:до|под|максимум|макс\.?|не\s+повече\s+от|бюджет\w*(?:\s+(?:ми|ни|е|до|от|за|около)){0,3})[^\w\n.;!?]*$", re.IGNORECASE)
_AT_LEAST = re.compile(r"(?<!\w)(?:над|поне|минимум|мин\.?|не\s+по-?малко\s+от)[^\w\n.;!?]*$", re.IGNORECASE)
_BOUNDED = frozenset({"price", "area_sqm", "rooms", "floor", "mileage_km"})
# Думите, с които кратък въпрос пита само за друга сума по същото нещо. Друго съществително („А рекламата за 500
# евро?“) вече може да е за друго и не се решава от кода.
_PLAIN_WORDS = re.compile(
    r"(?<!\w)(?:а|ами|и|или|пък|ако|е|са|ще|да|за|от|в|на|с|със|до|под|над|поне|минимум|при|около|към|бъде|струва\w*|излиза|излезе|стане|става|вземем|вземе|взема|купя|купим|купят|платя|платим|дам|дадем"
    r"|го|я|ги|ми|ни|си|ли|се|колко|какво|каква|как|цена\w*|сума\w*|същата|същото|тази|този|това|сега|вече|всъщност|остава\w*|остане|общо|капаро\w*|вместо|не|няма|само|примерно|обаче|тогава|пак|още|нека"
    r"|свал\w*|вдигн\w*|намал\w*|падн\w*|кач\w*|добре|хил\w*|хиляди|млн|милион\w*|к|k|евро|лева?|лв|долар\w*|паунд\w*|франк\w*|йен\w*|usd|eur|bgn|chf|gbp|jpy|кола\w*|бюджет\w*|максимум|срок\w*|преди|беше)(?!\w)",
    re.IGNORECASE,
)
_SOMEONE = re.compile(r"(?<!\w)(?:клиент\w*|купувач\w*|продавач\w*|собствен\w*|наемател\w*|живе\w+|работ\w+|той|тя|те|брат\w*|сестра\w*|човек\w*)(?!\w)", re.IGNORECASE)
_FROM_PLACE = re.compile(
    rf"(?<!\w)от\s+(?P<name>{_ANY_PLACE})(?!\w)|(?<!\w)(?P<kind>{'|'.join(words for _, words in _ADJECTIVES)})\s+(?:{_CAR})(?!\w)|^\s*(?:а|ами|и)\s+(?P<bare>{_ANY_PLACE})\s*\?",
    re.IGNORECASE,
)
_OR = re.compile(r"(?<!\w)или(?!\w)", re.IGNORECASE)
_IF = re.compile(r"(?<!\w)ако(?!\w)", re.IGNORECASE)
_INSTEAD = re.compile(r"(?<!\w)(?:вместо|а\s+не|не)\s*$", re.IGNORECASE)
_IN_PLACE = re.compile(r"(?<!\w)(?:в|във|край|квартал|кв\.|град|гр\.|с\.|село)\s*(?P<name>[А-Я][а-я]+(?:[ -][А-Я][а-я]+)?)")
_DAY = re.compile(rf"(?<![\d.,/])(?P<d>\d{{1,2}})(?:[./](?P<m>\d{{1,2}})(?:[./](?P<y>\d{{4}}|\d{{2}}))?|(?:-?(?:ви|ри|ти|ми))?\s+(?P<name>{'|'.join(_MONTH_NAMES)})(?:\s+(?P<y2>\d{{4}}))?)(?!\d)", re.IGNORECASE)
_NUMBER_KEYS = (
    "price", "months", "years", "age_years", "interest_rate", "area_sqm", "rooms", "floor", "year", "mileage_km", "engine_cc", "power_kw", "power_hp", *_COSTS,
)
_CAR_BY_ITSELF = frozenset({"mileage_km", "engine_cc", "power_kw", "power_hp", "shipping", "auction_fee"})


def plain_reading(message: str, state: dict[str, Any] | None, today: date | None = None) -> dict[str, Any] | None:
    """What this message says about the car, the property or the loan: {"about", "changed", "topics", "fresh", "make"}.

    None when only the model can tell: a number in a short follow-up to a computed import that has two readings.
    """
    today = today or date.today()
    text = material(message)
    make = match_make(text)
    objects = [(match.start(), str(match.lastgroup)) for match in _OBJECT.finditer(text) if not re.search(r"\d\s*$", text[: match.start()])]
    if start := make or (_VEHICLE.search(text) if not objects else None):
        objects = sorted([*objects, (make[1] if make else start.start(), "car")])
    named = [topic for _, topic in objects]
    reading: dict[str, Any] = {"about": named[0] if named else "other", "changed": {}, "topics": {}, "fresh": "", "make": make[0] if make else ""}
    if not gate(message, state):
        return reading
    stored, now = by_topic(state), str((state or {}).get("about") or "")
    follows = len(text) <= FOLLOW_UP_LIMIT and bool(_FOLLOW_UP.search(text) or "?" in text)
    wants = bool(_WANTS.search(text) or objects and not text[: objects[0][0]].strip(" -•*") and not _VERB.search(text))
    if not named and now and (follows or wants):
        reading["about"] = now
    found, unsure = _numbers(text, objects, now, bool((state or {}).get("import")), today)
    for topic, values in found.items():
        ours = wants or topic in stored and not _SOMEONE.search(text) and not (topic == "car" and _another_make(reading, state))
        reading["topics"][topic] = {key: next(iter(options)) for key, options in values.items() if len(options) == 1 and ours}
        unsure |= topic == "car" and any(len(options) > 1 for options in values.values())
    if unsure and (state or {}).get("import") and follows and reading["about"] == "car" and not _OR.search(text):
        return None
    _origin(text, reading, state, wants or "car" in stored)
    _property_place(text, reading, stored, wants)
    _deadline(text, reading, wants, today)
    several = any(len(options) > 1 for options in (found.get("property") or {}).values())
    for topic, values in list(reading["topics"].items()):
        checked = validate({"about": topic, "changed": values}, text, today, (stored.get(topic) or {}).get("currency"))
        kept = (checked or {}).get("changed") or {}
        kept.update({f"{key}_bound": bound for key in _BOUNDED & kept.keys() if (bound := _bound(key, kept[key], text))})
        reading["topics"][topic] = kept
    if _another_make(reading, state) and "price" not in (reading["topics"].get("car") or {}):
        # „А Audi от 2018 г.?“ след сметка за BMW: без нейната цена няма какво да се смята, а числата не са на BMW-то.
        reading["topics"].pop("car", None)
    reading["topics"] = {topic: values for topic, values in reading["topics"].items() if values}
    if not named and reading["topics"]:
        reading["about"] = next(iter(reading["topics"]))
    reading["fresh"] = _fresh(text, reading, stored, state, several)
    reading["changed"] = reading["topics"].get(reading["about"]) or {}
    return reading


def _another_make(reading: dict[str, Any], state: dict[str, Any] | None) -> bool:
    known = (state or {}).get("make")
    return bool(known and reading["make"] and reading["make"] != known)


def _numbers(text: str, objects: list[tuple[int, str]], now: str, imported: bool, today: date) -> tuple[dict[str, dict[str, set]], bool]:
    """Every number that can be exactly one parameter, by topic; and whether a number was left that words do not settle."""
    found: dict[str, dict[str, set]] = {}
    unsure = False
    widest: dict[int, Place] = {}
    for place in number_places(text):
        if place.start not in widest or place.end > widest[place.start].end:
            widest[place.start] = place
    loan = bool(re.search(r"(?<!\w)лихв", text, re.IGNORECASE)) or "loan" in {topic for _, topic in objects}
    for place in widest.values():
        clause = _clause(place, text)
        if _NOT_OURS.search(clause) or _CHOICE_BEFORE.search(text[: place.start]) or _CHOICE_AFTER.match(text, place.end):
            continue
        fits = [(key, value) for key in _NUMBER_KEYS if (value := _check(key, place.value, text, [place], today)) is not None]
        if len(fits) != 1:
            continue
        key, value = fits[0]
        topic = _topic(key, _owner(place, objects), now, imported, loan)
        if key == "price" and not topic:
            if _PLAIN_WORDS.sub("", re.sub(r"[\d\W_]+", " ", _clause(place, text, r"[;!?\n]|\.(?=\s)"))).strip():
                # „А ако търговецът склони на 9 000 долара?“ пита за колата с думи, които кодът не познава.
                unsure |= bool(_IF.search(text))
                continue
            topic = now or ("car" if imported else "")
        if topic:
            found.setdefault(topic, {}).setdefault(key, set()).add(value)
    return found, unsure


def _clause(place: Place, text: str, ends: str = r"[;!?\n]|[,.](?=\s)") -> str:
    start = max((match.end() for match in re.finditer(ends, text[: place.start])), default=0)
    after = re.search(ends, text[place.end :])
    return text[start : place.end + (after.start() if after else len(text))]


def _owner(place: Place, objects: list[tuple[int, str]]) -> str:
    """The nearest named object before the number, or the first one after it („12 000 $ за кола“)."""
    before = [topic for start, topic in objects if start <= place.start]
    return before[-1] if before else objects[0][1] if objects else ""


def _topic(key: str, owner: str, now: str, imported: bool, loan: bool) -> str:
    loan = loan or owner == "loan" or now == "loan"
    if key == "interest_rate":
        # „А при 2%?“ след комисиона не е лихва: без дума за кредит процентът остава на сметката.
        return "loan" if loan else ""
    if key in _PROPERTY_ONLY:
        return "property"
    if key in {"months", "years"}:
        # „А ако го притежавам от 2 години?“ не е срок на кредит.
        return "loan" if loan else owner
    if key in _CAR_ONLY or key == "year":
        if owner in {"car", ""} and (owner or key in _CAR_BY_ITSELF or now == "car" or imported and not now):
            return "car"
        return ""
    return owner


def _origin(text: str, reading: dict[str, Any], state: dict[str, Any] | None, allowed: bool) -> None:
    if reading["about"] != "car" or not allowed or _SOMEONE.search(text) or _NOT_OURS.search(text) or _OR.search(text) or _another_make(reading, state):
        return
    codes: set[str] = set()
    for match in _FROM_PLACE.finditer(text):
        if not _INSTEAD.search(text[: match.start()]):
            codes |= _places(match[0])
    if len(codes) == 1:
        reading["topics"].setdefault("car", {})["origin"] = codes.pop()


def _property_place(text: str, reading: dict[str, Any], stored: dict[str, Any], wants: bool) -> None:
    if reading["about"] != "property" or not (wants or "property" in stored):
        return
    names = [match["name"] for match in _IN_PLACE.finditer(text)] or [name for name in _CITIES if re.search(rf"(?<!\w){name}(?!\w)", text)]
    # „в Люлин, София“ е едно място: първото име е по-точното. Две различни „в …“ са две оферти.
    cities = {city for name in names if not _INSTEAD.search(text[: text.find(name)]) and (city := _city(name, text))}
    if len(cities) == 1:
        reading["topics"].setdefault("property", {})["city"] = cities.pop()


def _deadline(text: str, reading: dict[str, Any], wants: bool, today: date) -> None:
    if not wants or reading["about"] == "other" or _OR.search(text):
        return
    days = set()
    for match in _DAY.finditer(text):
        month = int(match["m"]) if match["m"] else _MONTH_NAMES.index(match["name"].lower()) + 1
        year = match["y"] or match["y2"] or str(today.year)
        iso = f"{int(year) if len(year) == 4 else 2000 + int(year):04d}-{month:02d}-{int(match['d']):02d}"
        days.add(_check("deadline", iso, text, [], today))
    days.discard(None)
    if len(days) == 1:
        reading["topics"].setdefault(reading["about"], {})["deadline"] = days.pop()


def _bound(key: str, value: Any, text: str) -> str:
    """„до 90 000 евро“ and „поне 60 кв.м“ are limits, not the price and the area themselves."""
    for place in number_places(text):
        if place.value == value:
            before = text[max(0, place.start - 40) : place.start]
            if _AT_MOST.search(before):
                return "до"
            if _AT_LEAST.search(before):
                return "над"
    return ""


def _fresh(text: str, reading: dict[str, Any], stored: dict[str, Any], state: dict[str, Any] | None, several: bool) -> str:
    """The topic for which this message starts another thing: its old values must not be read as the new one's."""
    own, old = reading["topics"].get("property") or {}, stored.get("property") or {}
    if old and _ANOTHER.search(text) and (several or {"price", "area_sqm"} & own.keys()):
        return "property"
    if old and {"price", "area_sqm"} & own.keys() and own.get("city", old.get("city")) != old.get("city"):
        return "property"
    return "car" if stored.get("car") and _another_make(reading, state) and "price" in (reading["topics"].get("car") or {}) else ""


# ------------------------------------------------------------------ the loan of the conversation

_LOAN_SUMS = ("loan_payment", "total_interest")
_ALL_INTEREST = re.compile(r"(?<!\w)(?:общ\w+\s+лихв|(?:общо\s+)?лихв\w*\s+общо|надплат|оскъпяв)", re.IGNORECASE)
_UNITS = {"EUR": "€", "BGN": "лв.", "USD": "$"}


def loan_request(state: dict[str, Any] | None, reading: dict[str, Any] | None, text: str) -> CalcRequest | None:
    """„А на 180 месеца?“ after a computed payment: the same loan with only what this message changes in it."""
    last = (state or {}).get("loan")
    said = ((reading or {}).get("topics") or {}).get("loan") or {}
    asked = _asked_operations(text) or ["total_interest"] * bool(_ALL_INTEREST.search(text))
    if not last or not said or not (_FOLLOW_UP.search(text) or "?" in text) or any(name not in _LOAN_SUMS for name in asked):
        return None
    changed: dict[str, Any] = {name: said[key] for key, name in (("price", "principal"), ("interest_rate", "annual_rate"), ("months", "months")) if key in said}
    if "years" in said:
        changed["months"] = said["years"] * 12
    if unit := _UNITS.get(str(said.get("currency"))):
        changed["unit"] = unit
    return CalcRequest(asked[0] if asked else last["operation"], {**last["arguments"], **{key: format(value, "g") if isinstance(value, float) and value < 1000 else value for key, value in changed.items()}})


def remember_loan(state: dict[str, Any], operation: str, arguments: dict[str, Any]) -> bool:
    """Keep the loan the calculator used, so that the next change recomputes it and the prompt names the same numbers."""
    if operation not in _LOAN_SUMS:
        return False
    state["loan"] = {"operation": operation, "arguments": {key: value if isinstance(value, (int, float, str)) else str(value) for key, value in arguments.items()}}
    groups = by_topic(state)
    values = groups.setdefault("loan", {})
    values.update({"price": float(arguments["principal"]), "interest_rate": float(arguments["annual_rate"]), "months": int(float(arguments["months"]))})
    values.pop("years", None)
    values.pop("currency", None)
    if code := next((code for code, unit in _UNITS.items() if unit == arguments.get("unit")), ""):
        values["currency"] = code
    state["values"], state["about"] = groups, "loan"
    return True
