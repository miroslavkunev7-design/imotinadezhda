"""Recognise „колко ще ми излезе кола от САЩ за 12 000 $“, so the calculator answers instead of a guess.

A wrong reading would come out as an exact bill, so anything that is not clearly a question about the cost of bringing a
car to Bulgaria is left to the normal answer.
"""

from __future__ import annotations

import re
from datetime import date
from typing import Any

from core.domain.listings import match_make

_PLACES: tuple[tuple[str, str], ...] = (
    ("usa", r"сащ|щатите|америка|usa"),
    ("korea", r"(?:южна\s+)?корея"),
    ("ch", r"швейцария"),
    ("canada", r"канада"),
    ("uae", r"дубай|оае|емиратите|емирства(?:та)?"),
    ("japan", r"япония"),
    ("uk", r"англия|великобритания|обединеното кралство"),
    ("germany", r"германия"),
    ("eu", r"белгия|холандия|нидерландия|италия|франция|австрия|испания|полша|чехия|швеция|дания|румъния|унгария|словакия|литва|европа"),
)
_ANY_PLACE = "|".join(pattern for _, pattern in _PLACES)
_FROM = re.compile(rf"\bот\s+(?:търг\w*\s+в\s+|дилър\w*\s+в\s+|автокъща\s+в\s+)?(?P<place>{_ANY_PLACE})\b", re.IGNORECASE)
_SITES = (("copart", "usa"), ("iaai", "usa"), ("manheim", "usa"), ("encar", "korea"), ("mobile.de", "germany"), ("autoscout", "germany"))
_PLATFORMS = {"copart", "iaai", "manheim", "encar"}
_ADJECTIVES = (
    ("usa", r"американск\w+"), ("korea", r"корейск\w+"), ("ch", r"швейцарск\w+(?!\s+франк)"), ("canada", r"канадск\w+(?!\s+долар)"),
    ("japan", r"японск\w+(?!\s+йен)"), ("uk", r"английск\w+"), ("germany", r"немск\w+"),
)

_CAR = r"кол[аи]\w*|автомобил\w*|джип\w*|бус\w*|микробус\w*|пикап\w*|електромобил\w*|голф"
_VEHICLE = re.compile(rf"(?<!\w)(?:{_CAR})(?!\w)|copart|iaai|encar|mobile\.de", re.IGNORECASE)
_MOVE = re.compile(r"\bвнос(?:а|ът)?\b|\bвнес(?:а|ем|ете|ат|е)\b|\bвнас\w*|\bдокара(?:м|ме|те|т|ш)?\b|\bдокарван\w*|\bдо българия\b", re.IGNORECASE)
_ASK = re.compile(
    r"\bколко\b|\bсметн\w+|\bсметк\w+|\bизчисл\w+|\bкалкул\w+|\bдо ключ\b|\bкрайна\w* цена\b|\bкаква (?:е|ще е|ще бъде) (?:крайната )?цена"
    r"|\bще (?:ми |ни |ме |го )?(?:струва|излезе)\b|\bмито\w*\b|\bддс\b|\bвсички разходи\b",
    re.IGNORECASE,
)
_PLAN = re.compile(
    r"\b(?:искам|искаме|мисля|мислим|планирам|смятам|обмислям|ще)\s+(?:да\s+)?(?:си\s+)?(?:внес(?:а|ем)|внасям(?:е)?|докарам(?:е)?)\b", re.IGNORECASE
)
_STARTS_WITH_IMPORT = re.compile(r"^\s*(?:моля\s*,?\s*)?внос\b", re.IGNORECASE)
# Продажба, готов текст, минал внос, път, наем и ремонт на своята кола не са въпрос за цена на внос.
_OTHER_TOPIC = re.compile(
    r"\bпродавам\b|\bпродам\b|\bнапиши\b|\bсъстави\b|\bпреведи\b|\bвнесох(?:ме)?\b|\bдокарах(?:ме)?\b|\bвнесен\w*\b|\bпод наем\b|\bнаем\w*\b"
    r"|\bзаплата\b|\bбилет\w*\b|\bколко (?:гориво|бензин|дизел|километра|часа|време|литра)\b|\bза (?:гориво|бензин|нафта|път)\b|\bсмяна\w* на\b"
    r"|\bпечел\w+\b|\bшофьор\w*\b",
    re.IGNORECASE,
)
# Разказ в минало време или за чужда кола („платих“, „беше“, „на колегата“) не е въпрос, освен ако в същото
# съобщение не се пита за предстоящ внос: „за транспорт платих 1 500 $, колко ще излезе?“ се смята както винаги.
_PAST = re.compile(r"\b(?:платих(?:ме)?|платил\w*|плати|платиха|беше|бяха|дадох(?:ме)?|даде|дадоха|излязоха|колегата|колежката)\b", re.IGNORECASE)
_AHEAD = re.compile(
    r"\bколко\b(?!\s+(?:\w+\s+)?(?:платих(?:ме)?|платил\w*|плати|платиха|беше|бяха|дадох(?:ме)?|даде|дадоха)\b)|\bсметн\w+|\bизчисл\w+|\bкалкул\w+"
    r"|\bкаква (?:е|ще е|ще бъде) (?:крайната )?цена|\bще (?:ми |ни |ме |го )?(?:струва|излезе)\b"
    r"|\bсметк\w+|\bкрайна\w* цена\b(?!\s+(?:беше|излезе))|\bвсички разходи\b|\bкакв\w+\s+(?:мито|ддс)\b|\b(?:мито|ддс)\s*\?"
    r"|^\s*(?:моля\s*,?\s*)?внос\b",
    re.IGNORECASE,
)
# Сума, до която стои мито, ДДС, такса или данък („2 000 евро мито“, „митото е 2 000 евро“), е този налог, не цената.
_DUTY = r"(?:мито\w*|ддс|такс(?:а|и|ата|ите)|данъ\w*)(?!\w)"
_DUTY_AFTER = re.compile(rf"\s*(?:за\s+)?{_DUTY}(?!\s*(?:вкл|включ))", re.IGNORECASE)
_DUTY_BEFORE = re.compile(rf"(?<!\w)(?<!с )(?<!със )(?<!без )(?<!вкл\. ){_DUTY}\s*(?:(?:ще\s+)?(?:е|са|беше|бяха|бъде|излезе|около)\s+){{0,2}}[:=]?\s*$", re.IGNORECASE)

_NOT = re.compile(r"\b(?:без|няма\w*|не|липсва\w*)\b[^,.;!?]{0,24}$", re.IGNORECASE)
_COMPANY = re.compile(
    r"\bна\s+(?:моята\s+|нашата\s+)?фирма(?:та)?\b|\bза\s+(?:моята\s+|нашата\s+)?фирма(?:та)?\b|\bкато\s+фирма\b|\bпрез\s+фирма(?:та)?\b"
    r"|\bфирмата\s+(?:ми|ни)\b|\bимам(?:е)?\s+фирма\b|\b(?:на|за|през)\s+(?:е?оод|ет)\b|\b(?:е?оод)\s*-?(?:то|а)\s+(?:ми|ни)\b"
    r"|(?<!от )\bюридическо лице\b|\bрегистриран\w*\s+(?:съм\s+|сме\s+)?по\s+ддс\b|\bфирма\s+съм\b|\bние\s+сме\s+фирма\b",
    re.IGNORECASE,
)
_NEW = re.compile(rf"(?<!\w)(?:чисто\s+|фабрично\s+)?нов(?:а|о|ата|ия|ият)?\s+(?P<what>(?:{_CAR})(?!\w)|\w+)|(?<![\d.,])0\s?км\b", re.IGNORECASE)
_EUR1 = re.compile(r"\beur\.?\s?1\b|\bеур\.?\s?1\b", re.IGNORECASE)
_ORIGIN_PROOF = re.compile(r"\bfta\b|\bдекларация\w* за произход|\bдоказан\w* произход|\bсертификат\w* за произход", re.IGNORECASE)
_MARGIN = re.compile(r"\bрежим\w*\s+(?:на|за)\s+марж\w*|\bна\s+марж\b|\bмаржов\w*|\bdifferenzbesteuer\w*|§\s?25\s?a", re.IGNORECASE)
_FUEL = (("electric", r"\bелектр\w+|\belectric\b"), ("hybrid", r"\bхибрид\w*|\bhybrid\b"), ("diesel", r"\bдизел\w*|\bdiesel\b"), ("petrol", r"\bбензин\w*|\bpetrol\b"))
_YEAR = re.compile(r"(?<![\d.,])(20[0-3]\d|19[89]\d)(?=\s*(?:г\b|год|[,.;!?)]|$)|\s+(?:за|от|с|на|дизел|бензин)\b)", re.IGNORECASE)
_AGE = re.compile(r"\bна\s+(\d{1,2})\s+годин", re.IGNORECASE)

# Групите хиляди са най-много три и притежателни ({1,3}+): от всяко място се четат най-много 15 знака напред,
# затова дълъг ред числа се чете за линейно време, а не наново до края от всяко число.
_AMOUNT = r"(?<![\d.,])(?:\d{1,3}(?:[ .,'\u00a0]\d{3}){1,3}+|\d{1,9})(?:[.,]\d{1,2})?(?!\d)"
_SCALE = r"(?:хил\w*\.?|k\b|к\b|милион\w*|млн\.?)"
_SIGNS = r"us\$|c\$|\$|€|£|¥|₩|usd|eur|chf|cad|aed|jpy|gbp|krw|bgn"
_WORDS = (
    r"(?:щатски\s+|американски\s+|канадски\s+)?долар\w*|евро|(?:швейцарски\s+)?франк\w*|дирхам\w*|(?:японски\s+)?йен\w*"
    r"|(?:британски\s+|английски\s+)?(?:паунд\w*|лир\w*)|(?:корейски\s+|южнокорейски\s+)?вон(?:а|и)?\b|만원|лв\.?|лева"
)
# „евро 6“ е екологична категория, затова думите за валута важат само след числото.
_MONEY = re.compile(
    rf"(?P<sign>{_SIGNS})\s*(?P<a>{_AMOUNT})\s*(?P<ka>{_SCALE})?|(?P<b>{_AMOUNT})\s*(?P<kb>{_SCALE})?\s*(?P<word>{_SIGNS}|{_WORDS})",
    re.IGNORECASE,
)
_BARE_COST = re.compile(rf"(?P<b>{_AMOUNT})\s*(?P<kb>{_SCALE})?(?!\s*(?:км|г\b|год|мес|дни|ден|%|процент|на сто))", re.IGNORECASE)
_SAID_REPAIR = re.compile(r"(?:ремонт\w*|поправк\w*)(?!\s+за\b)\D{0,20}", re.IGNORECASE)
_CODES = (
    ("CAD", r"cad|c\$|канадски"), ("USD", r"us\$|\$|usd|долар"), ("CHF", r"chf|франк"), ("AED", r"aed|дирхам"),
    ("JPY", r"jpy|¥|йен"), ("GBP", r"gbp|£|паунд|лир"), ("만원", r"만원"), ("KRW", r"krw|₩|вон"), ("BGN", r"лв|лева|bgn"), ("EUR", r"€|eur|евро"),
)
_COSTS = (
    ("repair", r"(?<!за )(?:ремонт\w*|поправк\w*)|за\s+(?:ремонт\w*|поправк\w*)(?!\s+за\b)"),
    ("parts", r"\bчасти(?:те)?\b"),
    ("auction_fee", r"\b(?:търгова\w*|аукционна\w*)\s+такса\w*|\bтакса\w*\s+(?:на|за)\s+търга"),
    ("insurance", r"\bзастраховк\w*"),
    ("shipping", r"(?<!с )\b(?:кораб\w*|транспорт\w*|превоз\w*|доставк\w*|навло\w*)"),
)
# „корабът ще е около 1500“ е цена на кораба, а „с кораб от Корея за 15 000“ е цена на колата.
_FILLER = re.compile(
    r"(?:\s*(?:ще|е|са|бъде|струва|излезе|излиза|около|към|за|от|до|ми|приблизително|искат|платих|дадоха|още|общо|до\s+\w+|на\s+\w+|за\s+българия)(?!\w))*\s*[:=–-]?\s*",
    re.IGNORECASE,
)
_BUDGET = re.compile(r"\b(?:имам(?:е)?|бюджет\w*|разполагам\w*|спестих\w*|спестени|мога да дам)\b[^.!?;]{0,30}$", re.IGNORECASE)
# „кредит 100 000 евро“, „3% комисиона от 85 000 евро“, „апартаментът ми струва 90 000 евро“: сумата е на друго, не на колата в съседното изречение.
_ANOTHER_THING = re.compile(
    r"(?:%|процента?|на\s+сто|(?<!\w)ддс(?:-?то)?)\s+(?:[а-я]+\s+)?(?:от|върху)\s*$"
    r"|(?<!\w)(?:кредит|заем|ипотек|вноск|депозит|заплат|комисион|наем|хонорар|фактур|апартамент|жилищ|имот|къщ|парцел|гарсониер|двустай|двустаен|тристай|тристаен)\w*"
    r"(?:\s+(?:ми|ни|е|са|от|за|до|на|в|размер|струва|около|общо))*\s*$",
    re.IGNORECASE,
)
_AFTER = re.compile(r"^\s*(?:за\s+)?(?P<word>ремонт|поправк|части|транспорт|превоз|кораб|доставка|застраховка)", re.IGNORECASE)


def _number(raw: str, scale: str | None) -> float:
    compact = re.sub(r"[ '\u00a0]", "", raw)
    grouped = re.fullmatch(r"(\d{1,3}(?:[.,]\d{3})+)(?:[.,](\d{1,2}))?", compact)
    if grouped:
        amount = float(re.sub(r"[.,]", "", grouped[1]) + "." + (grouped[2] or "0"))
    else:
        amount = float(compact.replace(",", "."))
    if scale:
        amount *= 1_000_000 if scale.lower().startswith(("мил", "млн")) else 1000
    return amount


def _money(match: re.Match[str]) -> tuple[float, str]:
    mark = (match["sign"] or match["word"]).lower()
    code = next(name for name, pattern in _CODES if re.search(pattern, mark))
    return _number(match["a"] or match["b"], match["ka"] or match["kb"]), code


def _cost_name(before: str, after: str) -> str | None:
    """repair, shipping … when the amount is one of these costs, None when it is the price of the car."""
    clause = re.split(r"[,;:!?]|\.\s", before)[-1][-48:]
    found = [(match.end(), name) for name, pattern in _COSTS for match in re.finditer(pattern, clause, re.IGNORECASE)]
    if found:
        end, name = max(found)
        if _FILLER.fullmatch(clause, end):
            return name
    tail = _AFTER.match(after)
    return next((name for name, pattern in _COSTS if tail and re.match(pattern, tail["word"], re.IGNORECASE)), None)


def _stated(match: re.Match[str], text: str) -> bool:
    return not _NOT.search(text[max(0, match.start() - 40) : match.start()])


def _names_car(match: re.Match[str]) -> bool:
    """„нова BMW“ and „нов джип“, but not „нова година“."""
    what = match["what"]
    if not what or re.fullmatch(_CAR, what, re.IGNORECASE):
        return True
    make = match_make(match.string[match.start("what") : match.start("what") + 40])
    return bool(make and make[1] == 0)


def _says(pattern: re.Pattern[str], text: str) -> bool:
    """The text states it, and not that it is missing."""
    return any(_stated(match, text) for match in pattern.finditer(text))


def _origin(text: str) -> str | None:
    """Where the car stands: „от Германия“ beats „американска кола“ and the home of the site."""
    direct = _FROM.search(text)
    if direct:
        return next(code for code, pattern in _PLACES if re.fullmatch(pattern, direct["place"], re.IGNORECASE))
    for code, pattern in _PLACES:
        if re.search(rf"(?<!\w)(?:{pattern})(?!\w)", text, re.IGNORECASE):
            return code
    site = next((home for name, home in _SITES if name in text.lower()), None)
    return site or next((code for code, pattern in _ADJECTIVES if re.search(rf"(?<!\w)(?:{pattern})", text, re.IGNORECASE)), None)


def buyer_facts(message: str, today: date | None = None) -> dict[str, Any]:
    """What the person said about the buyer, the car and the papers. Only what is really stated."""
    text = message or ""
    facts: dict[str, Any] = {}
    if _says(_COMPANY, text):
        facts["buyer"] = "company"
    if any(_stated(match, text) and _names_car(match) for match in _NEW.finditer(text)):
        facts["new_vehicle"] = True
    if _says(_EUR1, text):
        facts["eur1"] = True
    if _says(_ORIGIN_PROOF, text):
        facts["fta"] = True
    if _says(_MARGIN, text):
        facts["margin_scheme"] = True
    fuel = next((name for name, pattern in _FUEL if re.search(pattern, text, re.IGNORECASE)), None)
    if fuel:
        facts["fuel"] = fuel
    age, year = _AGE.search(text), _YEAR.search(text)
    if age and int(age[1]) >= 1:
        facts["vehicle_age_years"] = int(age[1])
    elif year and (today or date.today()).year - int(year[1]) >= 1:
        facts["vehicle_age_years"] = (today or date.today()).year - int(year[1])
    distance = re.search(rf"({_AMOUNT})\s*(хил\w*\.?)?\s*(?:км\b|километра)(?!\s*(?:от|до|път)\b)", text, re.IGNORECASE)
    if distance:
        facts["mileage_km"] = _number(distance[1], distance[2])
    return facts


def _is_duty(match: re.Match[str], text: str) -> bool:
    return bool(_DUTY_AFTER.match(text, match.end()) or _DUTY_BEFORE.search(text[max(0, match.start() - 40) : match.start()]))


def _amounts(text: str) -> tuple[list[tuple[float, str]], dict[str, tuple[float, str]]]:
    """Possible car prices, and the costs the person already knows with their currency."""
    prices: list[tuple[float, str]] = []
    costs: dict[str, tuple[float, str]] = {}
    end = 0
    for match in _MONEY.finditer(text):
        name = _cost_name(text[end : match.start()], text[match.end() : match.end() + 24])
        amount = _money(match)
        if name:
            costs.setdefault(name, amount)
        elif not (_BUDGET.search(before := text[max(end, match.start() - 40) : match.start()]) or _ANOTHER_THING.search(before) or _is_duty(match, text)):
            prices.append(amount)
        end = match.end()
    if "repair" not in costs:
        bare = bare_repair(text)
        if bare:
            costs["repair"] = (_number(bare["b"], bare["kb"]), "EUR")
    return [item for item in prices if item[0] >= 200], costs


def bare_repair(text: str) -> re.Match[str] | None:
    """„ремонт около 3000“ without a currency word: the match of the amount, taken as euro. None when there is none."""
    said = _SAID_REPAIR.search(text)
    bare = _BARE_COST.match(text, said.end()) if said else None
    if bare and not _MONEY.match(text, said.end()):
        return bare
    return None


def listing_facts(message: str) -> dict[str, Any]:
    """What the person wrote next to a link to an advert: who buys, which papers there are, which costs are known."""
    text = re.sub(r"https?://\S+", " ", message or "")
    said = buyer_facts(text)
    facts = {key: said[key] for key in ("buyer", "fta", "eur1", "margin_scheme") if key in said}
    costs = _amounts(text)[1]
    if costs:
        facts["costs"] = costs
    return facts


def names_a_car_and_a_number(message: str) -> bool:
    """The least any part of the message needs for the calculator. False: ``import_arguments`` finds nothing in any of it."""
    text = message or ""
    return bool(re.search(r"\d", text) and (_VEHICLE.search(text) or match_make(text)))


def import_arguments(message: str) -> dict[str, Any] | None:
    """Calculator arguments when the message really asks for the cost of importing a car with a stated price."""
    text = message or ""
    if re.search(r"https?://", text) or _OTHER_TOPIC.search(text) or not (_VEHICLE.search(text) or match_make(text)):
        return None
    asked = _PLAN.search(text) or _ASK.search(text) and (_MOVE.search(text) or _FROM.search(text) or any(name in text.lower() for name, _ in _SITES))
    if not asked and not _STARTS_WITH_IMPORT.search(text):
        return None
    if _PAST.search(text) and not (_AHEAD.search(text) or _PLAN.search(text)):
        return None
    origin = _origin(text)
    prices, costs = _amounts(text)
    if origin is None or not prices:
        return None
    amount, currency = prices[0]
    arguments: dict[str, Any] = {
        "origin": origin,
        "price": amount,
        "currency": currency,
        "buyer": "private",
        "new_vehicle": False,
        **buyer_facts(text),
    }
    for name, (value, code) in costs.items():
        arguments[name] = value
        if code != "EUR":
            arguments.setdefault("cost_currencies", {})[name] = code
    # Сайтът носи таксите на своята държава, затова отпада, когато колата е другаде.
    platform = next((name for name, home in _SITES if name in _PLATFORMS and name in text.lower() and home == origin), None)
    if platform:
        arguments["platform"] = platform
    return arguments
