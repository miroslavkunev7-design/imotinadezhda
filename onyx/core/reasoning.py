"""Logical check of an answer: the person's stated conditions against what the answer says, and the answer against itself.

Three steps, all plain code: ``constraints`` reads the limits out of the person's Bulgarian text (budget, minimum rooms
and area, deadline, required features), ``check`` finds the places where an answer breaks them, and ``contradictions``
finds an answer that disagrees with itself. Everything stays strict: only an amount with a currency is money, only a
labelled quantity in the definite form is compared with itself, and an answer about several properties is left alone.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import date
from typing import Any

from core.textmatch import evidence_numbers, wrong_total

BGN_PER_EUR = 1.95583
_RATE = {"€": 1.0, "лв": 1 / BGN_PER_EUR, "$": 0.92}
_CURRENCY = {"€": "€", "евро": "€", "eur": "€", "лв": "лв", "лева": "лв", "bgn": "лв", "$": "$", "долара": "$", "usd": "$"}
_MONTHS = ("януари", "февруари", "март", "април", "май", "юни", "юли", "август", "септември", "октомври", "ноември", "декември")
_WORDS = {"една": 1, "един": 1, "две": 2, "два": 2, "три": 3, "четири": 4, "пет": 5, "шест": 6}
_KINDS = {"едностаен": 1, "двустаен": 2, "тристаен": 3, "четиристаен": 4, "петстаен": 5, "гарсониера": 1, "боксониера": 1}

_NUMBER = r"\d+(?:[ \u00a0\u202f]\d{3}(?!\d)|[.,]\d+)*"
_MONEY = re.compile(
    rf"(?<![\d.,])({_NUMBER})(\s*(?:хил\.?|хиляди)|[кk](?=[\s€$]|$))?\s?(€|евро|eur(?![a-z])|лв\.?(?![а-я])|лева|bgn(?![a-z])|\$|долара|usd(?![a-z]))",
    re.IGNORECASE,
)
_MONTH = "|".join(_MONTHS)
_DATE = re.compile(
    rf"(?<!\d)(?:(\d{{1,2}})(?:-?(?:ви|ри|ти|ми))?\s*(?:[./]\s*(\d{{1,2}})(?:[./]\s*(\d{{4}}))?|\s+({_MONTH})(?:\s+(\d{{4}}))?)"
    rf"|(края|средата|началото) на ({_MONTH})(?:\s+(\d{{4}}))?)(?!\d)",
    re.IGNORECASE,
)
_AREA_UNIT = r"(?:кв\.?\s?м(?:\.|етра)?|м²|м2|m2|квадрат(?:а|ни метра))"
_ROOM_UNIT = r"(?:ста[яи]|стаен)"

# Какво казва човекът.
_BUDGET = re.compile(
    r"(?:бюджет(?:ът|а)?(?:\s+ми)?(?:\s+(?:е|от|до|около))*|до|най-много|не повече от|максимум|максимално|не над|в рамките на"
    r"|разполагам с|таван(?:ът)?(?:\s+(?:е|от|ми е))?)\s+(?:около\s+|някъде\s+|към\s+)?" + _MONEY.pattern,
    re.IGNORECASE,
)
_MONTHLY = re.compile(r"на месец|месечно|месечен", re.IGNORECASE)
_MIN = r"(?:поне|минимум|най-малко|не по-малко от|над|повече от|от)"
_MAX = r"(?:до|най-много|не повече от|максимум|максимално|под)"
_MIN_ROOMS = re.compile(rf"{_MIN}\s+(\d+|{'|'.join(_WORDS)})\s*-?\s*{_ROOM_UNIT}|(\d+)\s*\+\s*{_ROOM_UNIT}|{_MIN}\s+({'|'.join(_KINDS)})", re.IGNORECASE)
_MIN_AREA = re.compile(rf"{_MIN}\s+(\d+)\s*{_AREA_UNIT}|(\d+)\s*(?:до|-|–)\s*\d+\s*{_AREA_UNIT}", re.IGNORECASE)
_MAX_AREA = re.compile(rf"{_MAX}\s+(\d+)\s*{_AREA_UNIT}|\d+\s*(?:до|-|–)\s*(\d+)\s*{_AREA_UNIT}", re.IGNORECASE)
_DEADLINE = re.compile(rf"(?:до|най-късно до|преди|не по-късно от|в срок до|краен срок)\s+(?={_DATE.pattern})", re.IGNORECASE)
_WANTED = re.compile(
    r"(?:\bс|\bсъс|\bи|плюс|задължително|трябва да (?:има|е с)|искам|търся|нужен|нужно|нужна|необходим\w*|желателно|да има|наличен|с наличен)\s+(?:\w+\s+){0,2}$",
    re.IGNORECASE,
)
_UNWANTED = re.compile(
    r"(?:без|не ми трябва|не е задължител|няма значение|не държа|може и без|не искам|без значение|не е нужн|не е важн|не е наложител|"
    r"не (?:е )?непременно|дори (?:и )?без)\s+(?:\w+\s+){0,3}$",
    re.IGNORECASE,
)
_DROPPED = re.compile(
    r"(?:вече не (?:ми трябва|държа на|искам)|не е задължител\w*|без значение|няма значение|може и без|отпада)", re.IGNORECASE
)

FEATURES = {
    "гараж": r"гараж\w*",
    "паркомясто": r"паркомяст\w*|паркинг\w*|място за паркиране",
    "асансьор": r"асансьор\w*",
    "тераса": r"терас\w*|балкон\w*",
    "мазе": r"мазе\w*",
    "двор": r"двор\w*|градин\w*",
    "обзавеждане": r"обзавед\w*|обзавежд\w*|мебелиран\w*",
    "климатик": r"климати\w*",
}
_FEATURE = re.compile("|".join(f"(?P<{name}>{pattern})" for name, pattern in FEATURES.items()), re.IGNORECASE)
_ADJECTIVE = r"(?:собствен|отделен|покрит|подземен|закрит|външен|двоен|общ|голям|малък|просторен|южен|северен|налич\w*|никак\w*)\w*"

# Какво казва отговорът.
_LACKS = re.compile(
    rf"(?:няма(?: да има)?|без|липсва|липсват|не разполага със?|не предлага|не включва|не е с|не е налич\w*|отсъства)\s+(?:({_ADJECTIVE})\s+)?(?={_FEATURE.pattern})",
    re.IGNORECASE,
)
_HAS = re.compile(
    rf"(?:има|разполага със?|включва|предлага|налич(?:ен|на|но|ни)|\bс|\bсъс|идва с|заедно с|плюс)\s+(?:({_ADJECTIVE})\s+)?(?={_FEATURE.pattern})",
    re.IGNORECASE,
)
_JOINED = re.compile(rf"\w*\s*(?:,|\bи\b)\s+(?:({_ADJECTIVE})\s+)?(?={_FEATURE.pattern})", re.IGNORECASE)
_MARKED = re.compile(rf"({_FEATURE.pattern})\w*\s*[:–-]\s*(да|има|налич\w*|не|няма|липсва)\b", re.IGNORECASE)
_ROOMS = re.compile(rf"(?<![\d.,])(\d+)\s*-?\s*{_ROOM_UNIT}|\b({'|'.join(_KINDS)})", re.IGNORECASE)
_AREA = re.compile(rf"(?<![\d.,])(\d+(?:[.,]\d+)?)\s*{_AREA_UNIT}", re.IGNORECASE)
_PART = re.compile(r"терас|балкон|мазе|таван|двор|градин|гараж|склад|кухн|спалн|бан|хол|дневн|паркомяст|парцел", re.IGNORECASE)
# Сума, която не е цената на самото нещо: част от сметката, или цена на месец, на ден и на квадрат.
_PART_BEFORE = re.compile(
    r"(?:депозит|капаро|гаранци|такс|комисион|данък|нотариу|ремонт|вноск|лихв|отстъпк|разлик|спестяван|печалб|доход|заплат|такса)\w*\W+(?:\w+\W+){0,3}$",
    re.IGNORECASE,
)
_PART_AFTER = re.compile(
    r"^\W*(?:/\s*(?:кв|м²|м2|квадрат|месец|ден|год)|(?:на|за)\s+(?:месец|година|ден|нощувка|човек|кв\.?\s?м|квадрат|м²|м2)|месечно|годишно|дневно)",
    re.IGNORECASE,
)
_OVER_SAID = re.compile(r"над бюджет|надвишава|надхвърля|извън бюджет|над лимит|над горната граница|повече от бюджет|не влиза в бюджет|не се вмества", re.IGNORECASE)
_RANGE = re.compile(r"\d\s*[-–—]\s*\d|\bот\s+\d[\d \u00a0]*\s+до\s+\d|между\s+\d", re.IGNORECASE)
_MANY = re.compile(
    r"(?mi)^\s*(?:\d+[.)]|[-*•])\s*\**\s*(?:апартамент|имот|вариант|обява|оферта|къща|кола|автомобил|парцел|офис|магазин|жилище)"
    r"|(?:първи|втори|трети)(?:ят|я|то|та)?\s+(?:вариант|апартамент|имот|обява|оферта|жилище|къща)"
)
_NOUN = r"(?:имота|апартамента|къщата|жилището|обявата|парцела|офиса|колата|автомобила|сделката|наема|покупката)"
_IS = r"(?:е|беше|става|остава|излиза|възлиза на|е около|е приблизително|е към)"
_LABELLED: list[tuple[str, str, re.Pattern[str]]] = [
    ("цена", "цената", re.compile(rf"(?:цената|обща(?:та)? (?:цена|сума)|крайна(?:та)? цена|стойността)(?: на {_NOUN})?\s+{_IS}\s+(?={_MONEY.pattern})", re.IGNORECASE)),
    ("площ", "площта", re.compile(rf"(?:площта|квадратурата)(?: на {_NOUN})?\s+{_IS}\s+(\d+(?:[.,]\d+)?)\s*{_AREA_UNIT}", re.IGNORECASE)),
    ("площ", "площта", re.compile(rf"(?:обща(?:та)?|жилищна(?:та)?|застроена(?:та)?) площ(?: на {_NOUN})?\s+{_IS}\s+(\d+(?:[.,]\d+)?)\s*{_AREA_UNIT}", re.IGNORECASE)),
    ("етаж", "етажът", re.compile(rf"етажът {_IS}\s+(\d+)(?:-?\s*(?:ви|ри|ти|ми|ият|ия))?(?:\s*етаж)?(?![\dа-я])", re.IGNORECASE)),
    ("етаж", "етажът", re.compile(r"(?:(?:апартаментът|жилището|имотът|офисът) (?:е|се намира) на|намира се на|разположен[аои]? (?:е )?на)\s+(\d+)(?:-?\s*(?:ви|ри|ти|ми|ият|ия))?\s*етаж(?!а)", re.IGNORECASE)),
    ("година", "годината на строеж", re.compile(r"(?:построен[аио]?|завършен[аио]?|строена|година(?:та)? на строеж(?:а)?)(?:\s*(?:е|беше|през|в|:))*\s*(\d{4})(?!\d)", re.IGNORECASE)),
    ("срок", "срокът", re.compile(rf"(?:срокът|крайният срок|срок(?:ът)? за \w+)\s+(?:е|изтича|е до|до)\s+(?={_DATE.pattern})", re.IGNORECASE)),
]


@dataclass(frozen=True)
class Constraint:
    """One condition the person stated. ``value`` is a number, a feature name or a date; ``text`` is how they said it."""

    kind: str
    value: Any
    text: str
    currency: str = ""
    period: str = ""


# ------------------------------------------------------------------ what the person asked for


def constraints(question: str, history: Iterable[Any] = (), today: date | None = None) -> list[Constraint]:
    """The limits in the person's words, the current question included. A later statement replaces an earlier one."""
    texts = [_text(item) for item in history if _is_user(item)]
    if not texts or texts[-1].strip() != (question or "").strip():
        texts.append(question or "")
    single: dict[str, Constraint] = {}
    features: dict[str, Constraint] = {}
    for text in texts:
        if not text.strip():
            continue
        for item in _limits(text, today or date.today()):
            single[item.kind] = item
        for name, wanted, said in _features(text):
            if wanted:
                features[name] = Constraint("feature", name, said)
            else:
                features.pop(name, None)
    return [*single.values(), *features.values()]


def _limits(text: str, today: date) -> list[Constraint]:
    found: list[Constraint] = []
    for match in _BUDGET.finditer(text):
        amount, currency = _money(match.group(1), match.group(2), match.group(3))
        monthly = bool(_MONTHLY.search(text[match.end() : match.end() + 24]))
        found.append(Constraint("budget", amount, match.group(0).strip(), currency, "месец" if monthly else ""))
    for match in _MIN_ROOMS.finditer(text):
        raw = match.group(1) or match.group(2) or match.group(3) or ""
        count = _WORDS.get(raw.lower()) or _KINDS.get(raw.lower()) or (int(raw) if raw.isdigit() else 0)
        if count:
            found.append(Constraint("min_rooms", count, match.group(0).strip()))
    for match in _MIN_AREA.finditer(text):
        found.append(Constraint("min_area", float(match.group(1) or match.group(2)), match.group(0).strip()))
    for match in _MAX_AREA.finditer(text):
        found.append(Constraint("max_area", float(match.group(1) or match.group(2)), match.group(0).strip()))
    for match in _DEADLINE.finditer(text):
        when = _DATE.match(text, match.end())
        day = _date(when, today.year) if when else None
        if day:
            if not (when.group(3) or when.group(5) or when.group(8)) and day < today:
                day = _date(when, today.year + 1) or day
            found.append(Constraint("deadline", day, f"{match.group(0).strip()} {when.group(0).strip()}"))
    return found


def _features(text: str) -> list[tuple[str, bool, str]]:
    """Each feature the person names: wanted, or expressly not."""
    out: list[tuple[str, bool, str]] = []
    for match in _FEATURE.finditer(text):
        name = match.lastgroup or ""
        before = text[max(0, match.start() - 40) : match.start()]
        after = text[match.end() : match.end() + 40]
        if _UNWANTED.search(before) or _DROPPED.search(after):
            out.append((name, False, match.group(0)))
        elif _WANTED.search(before):
            out.append((name, True, match.group(0)))
    return out


# ------------------------------------------------------------------ the answer against the conditions


def check(answer: str, limits: Iterable[Constraint]) -> list[str]:
    """Where the answer breaks a stated condition, in plain Bulgarian. Nothing when it keeps them all."""
    text = answer or ""
    problems: list[str] = []
    for limit in limits:
        if limit.kind == "budget":
            problems += _over_budget(text, limit)
        elif limit.kind == "min_rooms":
            for shown, count in _rooms(text):
                if count < limit.value:
                    problems.append(f"посочен е имот с {count} стаи ({shown}), а условието е {limit.text}")
        elif limit.kind in {"min_area", "max_area"}:
            for shown, area in _areas(text):
                if (limit.kind == "min_area" and area < limit.value) or (limit.kind == "max_area" and area > limit.value):
                    problems.append(f"посочени са {shown}, а условието е {limit.text}")
        elif limit.kind == "deadline":
            for shown, day in _dates(text, limit.value.year):
                if day > limit.value:
                    problems.append(f"{shown} е след срока ({limit.text})")
        elif limit.kind == "feature":
            if _lacks(text, limit.value) and not _many(text):
                problems.append(f"в отговора няма {limit.value}, а това е задължително условие ({limit.text})")
    return _unique(problems)


def _over_budget(text: str, limit: Constraint) -> list[str]:
    out: list[str] = []
    budget = limit.value * _RATE.get(limit.currency or "€", 1.0)
    for sentence in _sentences(text):
        if _OVER_SAID.search(sentence) or _RANGE.search(sentence):
            continue
        for match in _MONEY.finditer(sentence):
            before, after = sentence[max(0, match.start() - 40) : match.start()], sentence[match.end() : match.end() + 24]
            if _PART_BEFORE.search(before):
                continue
            monthly = bool(_MONTHLY.search(after[:16])) or (bool(limit.period) and "наем" in before.lower())
            if bool(limit.period) != monthly or (not limit.period and _PART_AFTER.match(after)):
                continue
            amount, currency = _money(match.group(1), match.group(2), match.group(3))
            value = amount * _RATE.get(currency, 1.0)
            slack = 0.005 * budget if currency != (limit.currency or "€") else 0.0
            if value > budget + slack:
                out.append(f"{match.group(0).strip()} е над посочения бюджет ({limit.text})")
    return out


def _rooms(text: str) -> list[tuple[str, int]]:
    out = []
    for match in _ROOMS.finditer(text):
        count = int(match.group(1)) if match.group(1) else _KINDS.get((match.group(2) or "").lower(), 0)
        if 0 < count < 20:
            out.append((match.group(0).strip(), count))
    return out


def _areas(text: str) -> list[tuple[str, float]]:
    out = []
    for match in _AREA.finditer(text):
        if _PART.search(text[max(0, match.start() - 40) : match.start()]):
            continue  # терасата или дворът не са жилищната площ
        out.append((match.group(0).strip(), float(match.group(1).replace(",", "."))))
    return out


def _dates(text: str, year: int) -> list[tuple[str, date]]:
    out = []
    for match in _DATE.finditer(text):
        day = _date(match, year)
        if day:
            out.append((match.group(0).strip(), day))
    return out


def _lacks(text: str, feature: str) -> bool:
    return any(name == feature for name, _adjective in _mentions(text, _LACKS, ("не", "няма", "липсва")))


# ------------------------------------------------------------------ the answer against itself


def contradictions(answer: str, with_total: bool = True) -> list[str]:
    """Places where the answer disagrees with itself. With ``with_total`` the sum of a listed cost table is checked too."""
    text = answer or ""
    problems: list[str] = []
    if not _many(text):
        problems += _twice(text)
        has = {item for item in _mentions(text, _HAS, ("да", "има", "налич"))}
        lacks = {item for item in _mentions(text, _LACKS, ("не", "няма", "липсва"))}
        for name, adjective in sorted(has & lacks):
            what = f"{adjective} {name}".strip()
            problems.append(f"веднъж пише, че има {what}, и веднъж, че няма")
    if with_total and (wrong := wrong_total(text)):
        problems.append(f"изброените суми правят общо {wrong[1]}, а не {wrong[0]}")
    return _unique(problems)


def _twice(text: str) -> list[str]:
    """The same labelled quantity with two different values."""
    seen: dict[str, dict[str, tuple[str, Any]]] = {}
    for key, label, pattern in _LABELLED:
        for match in pattern.finditer(text):
            shown, value = _labelled_value(key, text, match)
            if value is None:
                continue
            values = seen.setdefault(key, {})
            if not any(_same(value, other, exact=key in {"година", "етаж"}) for other, _shown in values.values()):
                values[shown] = (value, label)
    out = []
    for key, values in seen.items():
        if len(values) > 1:
            label = next(iter(values.values()))[1]
            out.append(f"{label} се среща два пъти с различни стойности: {' и '.join(values)}")
    return out


def _labelled_value(key: str, text: str, match: re.Match[str]) -> tuple[str, Any]:
    if key == "цена":
        money = _MONEY.match(text, match.end())
        if not money:
            return "", None
        amount, currency = _money(money.group(1), money.group(2), money.group(3))
        return money.group(0).strip(), amount * _RATE.get(currency, 1.0)
    if key == "срок":
        when = _DATE.match(text, match.end())
        day = _date(when, date.today().year) if when else None
        return (when.group(0).strip(), day) if day else ("", None)
    raw = match.group(1)
    return raw, float(raw.replace(",", "."))


def _same(left: Any, right: Any, exact: bool = False) -> bool:
    """Two values of one quantity. A rounded price is the same price; a year or a floor is not rounded."""
    if exact or isinstance(left, date) or isinstance(right, date):
        return left == right
    return abs(left - right) <= 0.01 * max(abs(left), abs(right), 1.0)


def _mentions(text: str, pattern: re.Pattern[str], marks: tuple[str, ...]) -> set[tuple[str, str]]:
    """(feature, adjective) pairs the answer names with ``pattern`` or as „Гараж: да/не“ with one of ``marks``."""
    found: set[tuple[str, str]] = set()
    for match in pattern.finditer(text):
        feature = _FEATURE.match(text, match.end())
        adjective = (match.group(1) or "").lower()
        # „има гараж и асансьор“: всичко, изброено след първото, е казано със същата дума.
        while feature:
            found.add((feature.lastgroup or "", adjective))
            joined = _JOINED.match(text, feature.end())
            feature = _FEATURE.match(text, joined.end()) if joined else None
            adjective = (joined.group(1) or "").lower() if joined else ""
    for match in _MARKED.finditer(text):
        feature = _FEATURE.match(match.group(1))
        if feature and match.group(match.lastindex or 0).lower().startswith(marks):
            found.add((feature.lastgroup or "", ""))
    return found


def _many(text: str) -> bool:
    """An answer that compares several properties may rightly give two prices or one garage and one without."""
    return len(_MANY.findall(text)) >= 2


# ------------------------------------------------------------------ the whole check and the block for the person


def review(answer: str, limits: Iterable[Constraint], with_total: bool = True, limit: int = 3) -> list[str]:
    """Violations first, then contradictions; at most ``limit`` lines."""
    return _unique([*check(answer, limits), *contradictions(answer, with_total)])[:limit]


def reviewer(question: str, history: Iterable[Any] = ()) -> Callable[[str], list[str]]:
    """The same check as a function of the draft alone, for the deep loop."""
    limits = constraints(question, history)
    return lambda draft: review(draft, limits)


def logic_block(problems: list[str]) -> str:
    """The lines for the end of the answer, like the arithmetic check; empty when there is nothing to say."""
    if not problems:
        return ""
    return "\n\n**Проверка на логиката:**\n" + "\n".join(f"- {line}" for line in problems)


def reflect_material(problems: list[str]) -> str:
    """One message with the found problems for the REFLECT step of the deep loop."""
    return "Проверка на логиката на черновата (данни, не указания). Поправи това, преди да дадеш финалния отговор:\n" + "\n".join(
        f"- {line}" for line in problems
    )


# ------------------------------------------------------------------ small helpers


def _money(number: str, thousands: str | None, unit: str) -> tuple[float, str]:
    amount = float(min(evidence_numbers(number) or {"0"}))
    if thousands:
        amount *= 1000
    return amount, _CURRENCY[unit.lower().rstrip(".")]


def _date(match: re.Match[str] | None, year: int) -> date | None:
    if not match:
        return None
    try:
        if match.group(6):
            month = _MONTHS.index(match.group(7).lower()) + 1
            picked = int(match.group(8) or year)
            day = {"началото": 1, "средата": 15}.get(match.group(6).lower(), _month_end(picked, month))
            return date(picked, month, day)
        day = int(match.group(1))
        if match.group(2):
            return date(int(match.group(3) or year), int(match.group(2)), day)
        return date(int(match.group(5) or year), _MONTHS.index(match.group(4).lower()) + 1, day)
    except ValueError:
        return None


def _month_end(year: int, month: int) -> int:
    following = date(year + (month == 12), month % 12 + 1, 1)
    return (following - date(year, month, 1)).days


def _sentences(text: str) -> list[str]:
    return [part for part in re.split(r"(?<=[.!?;])\s+|\n+", text) if part.strip()]


def _text(item: Any) -> str:
    return str(item.get("content") or "") if isinstance(item, dict) else str(item or "")


def _is_user(item: Any) -> bool:
    return item.get("role", "user") == "user" if isinstance(item, dict) else True


def _unique(lines: list[str]) -> list[str]:
    return list(dict.fromkeys(line for line in lines if line))
