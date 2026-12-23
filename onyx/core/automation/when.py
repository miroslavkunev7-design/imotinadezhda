"""Reads from a Bulgarian sentence when something has to run.

The result is a trigger type and its settings. A time that is not understood raises ValueError with a question for
the person: nothing is ever turned into a schedule they did not ask for.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from core.automation.triggers import MONTHS, PASSED, UNCLEAR

SOFIA = ZoneInfo("Europe/Sofia")
# Частите на деня и часът, когато човекът не е казал друг.
PARTS = {"сутрин": 8, "обяд": 12, "обед": 12, "следобед": 15, "вечер": 20, "нощ": 23}
NO_HOUR = "не е ясно кога точно. В колко часа да бъде? Кажи го например така: „днес в 18:30“"
TWO_ROUTINES = "в едно изречение има две различни задачи с различно време. Кажи ги една по една, за да не объркам часовете"

_NUMBERS = {
    "един": 1, "една": 1, "едно": 1, "два": 2, "две": 2, "три": 3, "четири": 4, "пет": 5, "шест": 6, "седем": 7, "осем": 8,
    "девет": 9, "десет": 10, "единайсет": 11, "единадесет": 11, "дванайсет": 12, "дванадесет": 12, "петнайсет": 15,
    "петнадесет": 15, "двайсет": 20, "двадесет": 20, "трийсет": 30, "тридесет": 30, "четирийсет": 40, "четиридесет": 40,
}
_WD = (
    r"(?:понеделни(?:к(?:а|ът)?|ци(?:те)?)|вторни(?:к(?:а|ът)?|ци(?:те)?)|сряд(?:ата|ите|а|и)|четвъртъ(?:к(?:а|ът)?|ци(?:те)?)"
    r"|петъ(?:к(?:а|ът)?|ци(?:те)?)|събот(?:ата|ите|а|и)|недел(?:ята|ите|я|и))"
)
_WD_PLURAL = r"(?:понеделниците|вторниците|средите|срядите|четвъртъците|петъците|съботите|неделите)"
_STARTS = {"не": 0, "по": 1, "вт": 2, "ср": 3, "че": 4, "пе": 5, "съ": 6}
_PART = r"(?:сутрин(?:та)?|обяд|обед|следобед|след\s+об[ея]д|вечер(?:та)?|нощ(?:ем|та)?|през\s+нощта)"
_LIST = rf"{_WD}\b(?:\s*(?:,\s*и|,|и)\s*(?:вс(?:еки|яка)\s+|в(?:ъв)?\s+)?{_WD}\b)*"
_UNITS = r"(секунд[аи]?|минут[аи]?|мин|часа?|дни|ден|седмиц[аи]|месец(?:а|и)?)"
_WORKDAYS = r"(?:работ(?:ен|ни(?:те)?)\s+(?:ден|дни)|делни(?:к|чен\s+ден|чни(?:те)?\s+дни|ци(?:те)?))"
_WEEKEND = r"(?:уикенд(?:а|и(?:те)?)?|почив(?:ен|ни(?:те)?)\s+(?:ден|дни))"
_ORDINALS = {"първ": 1, "втор": 2, "трет": 3, "четвърт": 4, "последн": 0}
_MONTH = "|".join(MONTHS)
_SUFFIX = r"(?:-?(?:ти|ви|ри|ми|и|о|то|во|ро|мо|я|ия)\b)"
_MONTH_DAYS = rf"(\d{{1,2}}{_SUFFIX}?(?:\s*(?:,|и)\s*(?:на\s+)?\d{{1,2}}{_SUFFIX}?)*(?:\s+(?:число|дата))?)"

# Повторение по дни. Редът е важен: по-точното е преди по-общото.
_REPEAT: tuple[tuple[str, str], ...] = (
    ("nth", rf"(?:(?:на|в(?:ъв)?|вс(?:еки|яка))\s+)?(първ|втор|трет|четвърт|последн)(?:и|ия|ият|а|ата)\s+({_WD})\s+(?:от|на|в(?:ъв)?|през)\s+(?:вс(?:еки|яка)\s+)?месец[а]?\b"),
    ("range", rf"(?:вс(?:еки|яка)\s+(?:ден|седмица)\s+)?от\s+({_WD})\s+до\s+({_WD})\b"),
    ("days", rf"(?:вс(?:еки|яка|ички)|по)\s+({_LIST})"),
    ("days", rf"(?:в(?:ъв)?\s+)?({_WD_PLURAL}(?:\s*(?:,|и)\s*(?:в(?:ъв)?\s+)?{_WD_PLURAL})*)\b"),
    ("days", rf"(?:в(?:ъв)?\s+)?({_WD}\b(?:\s*(?:,\s*и|,|и)\s*(?:в(?:ъв)?\s+)?{_WD}\b)+)"),
    ("workdays", rf"(?:(?:вс(?:еки|яка|ички)|в(?:ъв)?|през)\s+)?{_WORKDAYS}\b"),
    ("weekend", rf"(?:вс(?:еки|яка|ички)\s+{_WEEKEND}|(?:в(?:ъв)?|през)\s+(?:уикендите|почивните\s+дни))\b"),
    ("daily", r"вс(?:еки|ички)\s+(?:ден|дни)\b|ежедневно\b|всекидневно\b|веднъж\s+(?:(?:на|в(?:ъв)?)\s+ден(?:я)?|дневно)\b"),
    ("times", r"\d+\s+пъти\s+(?:(?:на|в(?:ъв)?)\s+ден(?:я)?|дневно)\b"),
    ("part", rf"вс(?:еки|яка)\s+({_PART})\b"),
    ("part", r"^\s*(сутрин|вечер|нощем)\b(?!\s*,)"),
    ("month", rf"(?:вс(?:еки|яко)|на)\s+{_MONTH_DAYS}\s+(?:на|от)\s+(?:вс(?:еки|яка)\s+)?месец[а]?\b"),
    ("month", r"вс(?:еки|яка)\s+месец\b|ежемесечно\b|веднъж\s+(?:(?:на|в(?:ъв)?)\s+месец[а]?|месечно)\b"),
    ("week", r"вс(?:яка|еки)\s+седмица\b|ежеседмично\b|веднъж\s+(?:(?:на|в(?:ъв)?)\s+седмица(?:та)?|седмично)\b"),
    ("year", r"вс(?:яка|еки)\s+година\b|ежегодно\b|веднъж\s+(?:(?:на|в(?:ъв)?)\s+година(?:та)?|годишно)\b"),
)
_EVERY = re.compile(
    rf"(?:(?:на\s+)?вс(?:еки|яка)|веднъж\s+на|през)\s+(?:(\d+)\s*)?{_UNITS}\b|(ежечасно)\b"
)
# „Когато дойде нов файл“ е събитие. Само думата „файл“ не е: „анализирай файл продажби.xlsx всеки ден в 9“.
_EVENT = r"(?:когато|щом|винаги\s+когато|веднага\s+щом|след\s+като|ако|при)"
_FILE = r"(?:файл|документ|снимк|фактур|inbox|папка)\w*"
_ARRIVE = r"(?:дойд|дойде|появ|пристиг|кач|пус[кн]|добав|слож|влез|получ|има\s+нов|нов(?:а|о|и|ия)?\b|постъп|падне)"
_FILE_EVENT = re.compile(
    rf"\b{_EVENT}\b[^.!?]{{0,60}}?(?:{_ARRIVE}\w*[^.!?]{{0,60}}?\b{_FILE}|\b{_FILE}[^.!?]{{0,40}}?{_ARRIVE})"
    rf"|\b(?:(?:за|на)\s+)?вс(?:еки|яка)\s+нов(?:а)?\s+{_FILE}"
)
_HOOK_WORD = r"(?:webhook|уебхук|уеб\s*кука|кука(?:та)?)\b"
_HOOK_EVENT = re.compile(
    rf"\b{_EVENT}\b[^.!?]{{0,60}}?(?:{_HOOK_WORD}|заявка|сигнал\s+от|друга(?:та)?\s+(?:система|програма)|сайтът|извика)"
)


@dataclass
class _Clock:
    hour: int
    minute: int
    end: int


def read_schedule(text: str, now: datetime | None = None) -> tuple[str, dict[str, Any]]:
    """The trigger type and settings for a sentence. Raises ValueError with a question when it says no clear time."""
    now = (now or datetime.now(SOFIA)).astimezone(SOFIA)
    text = _plain(text)
    interval = _interval(text, now)
    if repeated := _repeated(text, interval):
        return "cron", repeated
    if interval:
        return "interval", interval
    if _FILE_EVENT.search(text):
        return "file_watch", {"path": "inbox"}
    if _HOOK_EVENT.search(text):
        return "webhook", {}
    if re.search(rf"\bвс(?:еки|яка)\s+(?:[а-я]+\s+)?(?:{_UNITS}|{_PART}|{_WD})\b", text):
        raise ValueError(UNCLEAR)
    if moment := _once(text, now):
        return "once", {"at": moment.isoformat(timespec="minutes")}
    if re.search(_HOOK_WORD, text):
        return "webhook", {}
    if "inbox" in text:
        return "file_watch", {"path": "inbox"}
    raise ValueError(UNCLEAR)


def _plain(text: str) -> str:
    """Lower case, words for numbers and hours as digits."""
    text = re.sub(r"\s+", " ", (text or "").lower().replace("ѝ", "и")).strip()
    text = re.sub(r"\bполовин час\b", "30 минути", text)
    text = re.sub(r"\bчас и половина\b", "90 минути", text)
    text = re.sub(r"\b(?:на|по)\s+об[ея]д\b", "в 12:00", text)
    text = re.sub(r"\b(?:в|на)\s+полунощ\b", "в 0:00", text)
    text = re.sub(
        r"\b(?:на\s+)?вс(?:еки|яка)\s+(втор|трет|четвърт)[иа]\s+(ден|седмица|час|месец)\b(?!\s+(?:от|на)\s+(?:вс\w+\s+)?(?:седмица|месец))",
        lambda match: f"на всеки {_ORDINALS[match[1]]} {match[2]}",
        text,
    )
    words = "|".join(sorted(_NUMBERS, key=len, reverse=True))
    tens = {word: value for word, value in _NUMBERS.items() if value >= 20}
    text = re.sub(
        rf"\b({'|'.join(tens)})\s+и\s+({words})\b(?=\s*(?:час|минут|дни|секунд))",
        lambda match: str(tens[match[1]] + _NUMBERS[match[2]]),
        text,
    )
    # „в девет часа“ е час, а „в един имот“ не е.
    follows = rf"(?=\s*(?:час|ч\b|минут|мин\b|секунд|дни|ден\b|седмиц|месец|пъти|и половина|и четвърт|без|{_PART}|$|[.,!?]))"
    text = re.sub(rf"\b({words})\b{follows}", lambda match: str(_NUMBERS[match[1]]), text)
    text = re.sub(r"\b(\d{1,2})\s+и\s+половина\b", r"\1:30", text)
    text = re.sub(r"\b(\d{1,2})\s*(?:часа?|ч\.?)\s+и\s+(\d{1,2})\s*(?:минути|мин\b\.?)", r"\1:\2", text)
    text = re.sub(r"\b(\d{1,2})\s+и\s+четвърт\b", r"\1:15", text)
    return re.sub(
        r"\bв\s+(\d{1,2})\s+без\s+(5|10|15|20|25|четвърт)\b",
        lambda match: f"в {(int(match[1]) - 1) % 24}:{60 - (15 if match[2] == 'четвърт' else int(match[2])):02d}",
        text,
    )


# ------------------------------------------------------------------ hours


def _clock(text: str, part: str | None = None) -> _Clock | None:
    """The hour right after the day, or None when the person did not name one."""
    match = re.match(r"(\s*,?\s*(?:в(?:ъв)?|от|към|около)\s+)?\s*(\d{1,2})(?:[:.](\d{2}))?(?!\d)\s*(часа?\b|ч\b\.?)?\s*", text)
    if not match:
        return None
    at, unit, after = match[1], match[4], text[match.end() :]
    hour, minute = int(match[2]), int(match[3] or 0)
    named = re.match(_PART, after)
    # „30 минути преди работа“, „2 часа преди работа“, „3 пъти“ и „5 новини“ не са час от деня.
    amount = re.match(r"(?:мин|минут[аи]|пъти)\b", after) or (
        unit and not at and re.match(r"(?:преди|след)\b(?!\s+об[ея]д)", after)
    )
    if amount or hour > 23 or minute > 59 or not (at or unit or match[3] or named or not after):
        if at:
            raise ValueError(UNCLEAR)
        return None
    hour = _by_part(hour, named.group() if named else part or "")
    return _Clock(hour, minute, match.end() + (named.end() if named else 0))


def _by_part(hour: int, word: str) -> int:
    if hour == 12 and ("вечер" in word or "нощ" in word):
        return 0
    if hour < 12 and (word.startswith(("вечер", "след")) or (hour > 7 and "нощ" in word)):
        return hour + 12
    return hour + 12 if hour < 4 and word in {"обяд", "обед"} else hour


def _more_clocks(text: str, first: _Clock, part: str | None) -> list[_Clock]:
    """The other hours of „в 9 и в 18“ and „в 9, 13:30 и 18 часа“."""
    listed = r"\d{1,2}(?:[:.]\d{2})?\s*(?:(?:,|и)\s*\d{1,2}(?:[:.]\d{2})?\s*)*"
    found = [first]
    while True:
        rest = text[found[-1].end :]
        link = re.match(rf"\s*(?:,\s*и|,|и)\s*(?=в(?:ъв)?\s+\d|\d{{1,2}}[:.]\d{{2}}|{listed}(?:часа?|ч)\b)", rest)
        if not link:
            return found
        bare = re.match(r"(\d{1,2})(?=\s*(?:,|и)\s*\d)", rest[link.end() :])
        clock = _Clock(_by_part(int(bare[1]), part or ""), 0, bare.end()) if bare and int(bare[1]) < 24 else _clock(rest[link.end() :], part)
        if not clock:
            return found
        clock.end += found[-1].end + link.end()
        found.append(clock)


def _clock_elsewhere(before: str, after: str, part: str | None) -> list[_Clock]:
    """„В 8:30 всеки ден …“ or „всеки ден ми пращай новините в 8:30“: the hour is not right after the day."""
    if match := re.search(r"(?:^|\s)(в(?:ъв)?\s+\d{1,2}(?:[:.]\d{2})?\s*(?:часа?|ч\.?)?)\s*,?$", before.rstrip()):
        if clock := _clock(match[1], part):
            return [clock]
    # Само ясно казан час: „в 8:30“, „в 8 часа“ или „в 8“ накрая на изречението.
    for match in re.finditer(rf"\bв(?:ъв)?\s+\d{{1,2}}(?:[:.]\d{{2}}|\s*(?:часа?|ч)\b|(?=\s*(?:$|[.,!?;]|да\b|и\s+в(?:ъв)?\s+\d))|\s*{_PART})", f"{before} | {after}".replace("| ", "")):
        whole = f"{before} | {after}".replace("| ", "")[match.start() :]
        if re.match(r"в(?:ъв)?\s+\d{1,2}(?:[:.]\d{2})?\s*(?:часа?|ч)\s+(?:преди|след)\b(?!\s+об[ея]д)", whole):
            continue
        if clock := _clock(f" {whole}", part):
            return _more_clocks(f" {whole}", clock, part)
    return []


def _part_of(word: str | None) -> str | None:
    if not word:
        return None
    if re.match(r"след", word):
        return "следобед"
    return next((name for name in PARTS if name in word), None)


# ------------------------------------------------------------------ repetitions


def _interval(text: str, now: datetime) -> dict[str, Any] | None:
    found = (_interval_at(text, match, now) for match in _EVERY.finditer(text))
    return next((config for config in found if config), None)


def _interval_at(text: str, match: re.Match[str], now: datetime) -> dict[str, Any] | None:
    if match[3]:
        return {"seconds": 3600}
    amount, unit = int(match[1] or 1), match[2]
    skipping = match[0].startswith("през")
    if amount < 1:
        raise ValueError(UNCLEAR)
    if unit.startswith("сек"):
        return {"seconds": amount}
    if unit.startswith("мин"):
        return {"seconds": amount * 60}
    if unit.startswith("час"):
        return {"seconds": amount * 3600}
    # „Всеки ден“ и „всяка седмица“ имат свой час и ден. Тук са „на всеки 3 дни“, „през ден“ и „на всеки 2 седмици“.
    if not match[1]:
        if not skipping or unit.startswith("месец"):
            return None
        amount = 2
    before, after = text[: match.start()], text[match.end() :]
    found = re.match(rf"\s+(?:в(?:ъв)?\s+)?({_WD})\b", after)
    clocks = _clocks_for(before, after[found.end() :] if found else after)
    clock = clocks[0] if clocks else _Clock(9, 0, 0)
    if len(clocks) > 1:
        raise ValueError(UNCLEAR)
    start = now.date()
    if found and unit.startswith("седмиц"):
        start = _next_weekday(start, _weekday(found[1]))
    if datetime.combine(start, time(clock.hour, clock.minute), SOFIA) <= now:
        start += timedelta(days=7 if found and unit.startswith("седмиц") else 1)
    if unit.startswith("месец"):
        if on := re.search(r"\bна\s+(\d{1,2})(?!\d|[:.]\d)", after):
            start = _next_day_of_month(now.date(), int(on[1]))
        key = "months"
    else:
        key = "weeks" if unit.startswith("седмиц") else "days"
    return {key: amount, "at": f"{clock.hour:02d}:{clock.minute:02d}", "start": start.isoformat()}


def _clocks_for(before: str, after: str, part: str | None = None) -> list[_Clock]:
    clock = _clock(after, part)
    return _more_clocks(after, clock, part) if clock else _clock_elsewhere(before, after, part)


def _repeated(text: str, interval: dict[str, Any] | None) -> dict[str, Any] | None:
    found = _first_repeat(text)
    if interval and "seconds" in interval:
        return _within_days(text, found, interval["seconds"])
    if not found:
        return None
    kind, match = found
    if interval and kind in {"week", "days", "month"} and any(key in interval for key in ("weeks", "months")):
        return None
    before, after = text[: match.start()], text[match.end() :]
    if kind == "month":
        return _crons([(_month_day(text, after), "*", _monthly_clocks(before, after))])
    if kind == "year":
        day, month = _yearly_date(text)
        return _crons([(f"{day} {month}", "*", _clocks_for(before, _after_date(after)))])
    if kind == "nth":
        week, day = _ORDINALS[match[1]], _weekday(match[2])
        return _crons([("*", f"{day}#{week}" if week else f"{day}L", _clocks_for(before, after))])
    if kind == "week":
        listed = re.search(_LIST, after) or re.search(_LIST, before)
        days = _weekdays_in(listed[0]) if listed else [1]
        if listed and listed.re.pattern == _LIST and text.find(listed[0], match.end()) >= 0:
            after = after[listed.end() :]
        return _crons([("*", _days_field(days), _clocks_for(before, after))])
    return _crons(_groups(text, kind, match))


def _repeats(text: str) -> list[tuple[str, re.Match[str]]]:
    """Every repetition the sentence names: the earliest first and, on the same place, the more exact one."""
    found = [(kind, match) for kind, pattern in _REPEAT if (match := re.search(rf"(?<![а-яa-z0-9])(?:{pattern})", text))]
    return sorted(found, key=lambda item: item[1].start())


def _first_repeat(text: str) -> tuple[str, re.Match[str]] | None:
    return next(iter(_repeats(text)), None)


def _groups(text: str, kind: str, match: re.Match[str]) -> list[tuple[str, str, list[_Clock]]]:
    """„Всеки понеделник в 9 и четвъртък в 14“ is two groups of days, each with its own hours."""
    before, groups, position = text[: match.start()], [], match.end()
    days, part = _days_of(kind, match), _part_of(match[1]) if kind == "part" else None
    while True:
        after = text[position:]
        if not part and (named := re.match(rf"\s+({_PART})\b", after)):
            part, after, position = _part_of(named[1]), after[named.end() :], position + named.end()
        clocks = _clocks_for(before if not groups else "", after, part) if not groups else ([first] if (first := _clock(after, part)) else [])
        near = _clock(after, part)
        if near and groups:
            clocks = _more_clocks(after, near, part)
        if not clocks and part:
            clocks = [_Clock(PARTS[part], 0, 0)]
        groups.append((days, clocks))
        if near:
            position += clocks[-1].end
        rest = text[position:]
        more = re.match(rf"\s*(?:,\s*[аи]|,|и|а)\s*(?:вс(?:еки|яка)\s+|в(?:ъв)?\s+)?({_LIST}|{_WEEKEND}|{_PART})\b", rest)
        if not more or (kind == "times"):
            break
        word = more[1]
        if re.match(_PART, word):
            days, part = groups[-1][0], _part_of(word)
        else:
            days, part = ([6, 0] if re.match(_WEEKEND, word) else _weekdays_in(word)), None
        position += more.end()
    if kind == "times" and not groups[0][1]:
        raise ValueError(f"{UNCLEAR.split('.')[0]}. В кои часове да бъде? Кажи го например така: „всеки ден в 9 и в 18“")
    if any(re.match(r"вс", other[0]) and _clock(text[position + other.end() :]) for _kind, other in _repeats(text[position:])):
        raise ValueError(TWO_ROUTINES)
    default = next((clocks for _days, clocks in groups if clocks), [])
    skipped = _skipped(text)
    return [("*", _days_field([day for day in days if day not in skipped]), clocks or default) for days, clocks in groups]


def _days_of(kind: str, match: re.Match[str]) -> list[int]:
    if kind == "days":
        return _weekdays_in(match[1])
    if kind == "range":
        first, last = _weekday(match[1]), _weekday(match[2])
        return [(first + step) % 7 for step in range((last - first) % 7 + 1)]
    return {"workdays": [1, 2, 3, 4, 5], "weekend": [6, 0]}.get(kind, list(range(7)))


def _skipped(text: str) -> set[int]:
    """„Всеки ден освен неделя“, „всяка сутрин без уикенда“."""
    match = re.search(rf"\b(?:освен|без)\s+(?:в(?:ъв)?\s+|през\s+)?({_LIST}|{_WEEKEND})", text)
    if not match:
        return set()
    return {6, 0} if re.match(_WEEKEND, match[1]) else set(_weekdays_in(match[1]))


def _within_days(text: str, found: tuple[str, re.Match[str]] | None, seconds: int) -> dict[str, Any] | None:
    """„На всеки час от 9 до 18 в работни дни“: an interval inside given hours or days."""
    kind = found[0] if found else "daily"
    days = _days_field([day for day in (_days_of(*found) if found else range(7)) if day not in _skipped(text)])
    window = re.search(r"\bот\s+(\d{1,2})(?::00)?\s*(?:часа?|ч\.?)?\s+до\s+(\d{1,2})(?::00)?\b(?!\.\d)", text)
    if days == "*" and not window:
        return None
    first, last = (int(window[1]), int(window[2])) if window else (0, 23)
    if kind in {"month", "year", "nth"} or not 0 <= first < last <= 23:
        raise ValueError(UNCLEAR)
    hours = f"{first}-{last}" if window else "*"
    if seconds % 3600 == 0 and 24 % (seconds // 3600) == 0:
        step = seconds // 3600
        return {"cron": f"0 {hours if step == 1 else f'{first}-{last}/{step}'} * * {days}"}
    if seconds % 60 == 0 and 60 % (seconds // 60) == 0:
        return {"cron": f"*/{seconds // 60} {f'{first}-{last - 1}' if window else '*'} * * {days}"}
    raise ValueError(UNCLEAR)


def _crons(groups: Iterable[tuple[str, str, list[_Clock]]]) -> dict[str, Any]:
    hours: dict[tuple[str, str, int], set[int]] = {}
    for date_field, days, clocks in groups:
        if not days:
            raise ValueError(UNCLEAR)
        for clock in clocks or [_Clock(9, 0, 0)]:
            hours.setdefault((date_field, days, clock.minute), set()).add(clock.hour)
    rows = []
    for (date_field, days, minute), chosen in hours.items():
        day, _space, month = date_field.partition(" ")
        rows.append(f"{minute} {','.join(map(str, sorted(chosen)))} {day} {month or '*'} {days}")
    return {"cron": rows[0], **({"also": rows[1:]} if rows[1:] else {})}


def _days_field(days: list[int]) -> str:
    chosen = set(days)
    if len(chosen) == 7:
        return "*"
    if chosen == {1, 2, 3, 4, 5}:
        return "1-5"
    return ",".join(map(str, sorted(chosen, key=lambda day: day or 7)))


def _month_day(text: str, after: str) -> str:
    if re.search(r"\bпоследн(?:ия|ият|о(?:то)?)\s+(?:ден|число)\b", text):
        return "L"
    on = re.search(rf"\bна\s+(?:всяко\s+)?{_MONTH_DAYS}(?![:.]\d|\s*(?:часа?|ч)\b)", after) or re.search(
        rf"\b(?:на|всеки|всяко)\s+{_MONTH_DAYS}(?![:.]\d|\s*(?:часа?|ч)\b)", text
    )
    days = sorted({int(day) for day in re.findall(r"\d+", on[1])}) if on else [1]
    if not all(1 <= day <= 31 for day in days):
        raise ValueError(UNCLEAR)
    return ",".join(map(str, days))


def _monthly_clocks(before: str, after: str) -> list[_Clock]:
    on = re.match(rf"\s*,?\s*на\s+(?:всяко\s+)?(?:{_MONTH_DAYS}|последн\w+)(?:\s+(?:число|ден)(?:\s+от\s+месеца)?)?(?![:.]\d)", after)
    return _clocks_for(before, after[on.end() :] if on else after)


def _yearly_date(text: str) -> tuple[int, int]:
    found = _calendar_date(text)
    if not found:
        raise ValueError(UNCLEAR)
    return found[0], found[1]


def _after_date(after: str) -> str:
    found = _calendar_date(after)
    return after[found[3] :] if found else after


# ------------------------------------------------------------------ once


def _once(text: str, now: datetime) -> datetime | None:
    if match := re.search(rf"\bслед\s+(?:(\d+)\s*)?{_UNITS}\b", text):
        return _after_amount(match, text, now)
    found = _date_named(text, now)
    if found is None:
        named = re.match(rf"\s*({_PART})\b", text)
        clocks = _clocks_for("", text[named.end() :], _part_of(named[1])) if named else _clock_elsewhere("", text, None)
        if not clocks:
            return None
        moment = datetime.combine(now.date(), time(clocks[0].hour, clocks[0].minute), SOFIA)
        return moment if moment > now else _day_later(moment)
    day, part, start, end, today = found
    after = text[end:]
    if named := re.match(rf"\s+({_PART})\b", after):
        part, after = _part_of(named[1]), after[named.end() :]
    clocks = _clocks_for(text[:start], after, part)
    if len(clocks) > 1 or re.match(r"\s*(?:,|и)\s*(?:на|в(?:ъв)?)\s", after) and _date_named(after, now):
        raise ValueError(f"{UNCLEAR.split('.')[0]}: казани са няколко дати или часа. Кажи една, например „утре в 10“")
    if not clocks and today and not part:
        raise ValueError(NO_HOUR)
    clock = clocks[0] if clocks else _Clock(PARTS.get(part or "", 9), 0, 0)
    moment = datetime.combine(day, time(clock.hour, clock.minute), SOFIA)
    # „Днес в 12 през нощта“ е полунощ, тоест началото на следващия ден.
    if clock.hour == 0 and part in {"вечер", "нощ"} or (today and clock.hour == 0 and moment <= now):
        moment = _day_later(moment)
    if moment > now:
        return moment
    if text[start:end].split()[-1][:2] in _STARTS and re.search(_WD, text[start:end]):
        return _day_later(moment, 7)
    raise ValueError(PASSED)


def _after_amount(match: re.Match[str], text: str, now: datetime) -> datetime:
    amount, unit = int(match[1] or 1), match[2]
    now = now.replace(second=0, microsecond=0)
    # Аритметиката по часовник минава през UTC, за да е вярна и в нощта на смяната на времето.
    exact = {"сек": timedelta(seconds=max(60, amount)), "мин": timedelta(minutes=amount), "час": timedelta(hours=amount)}
    if step := exact.get(unit[:3]):
        return (now.astimezone(ZoneInfo("UTC")) + step).astimezone(SOFIA)
    if unit.startswith("месец"):
        month = now.month - 1 + amount
        year, month = now.year + month // 12, month % 12 + 1
        day = min(now.day, _days_in(year, month))
        target = date(year, month, day)
    else:
        target = now.date() + timedelta(days=amount * (7 if unit.startswith("седмиц") else 1))
    part = _part_of(named[1]) if (named := re.match(rf"\s+({_PART})\b", text[match.end() :])) else None
    after = text[match.end() + (named.end() if named else 0) :]
    clocks = _clocks_for(text[: match.start()], after, part)
    clock = clocks[0] if clocks else _Clock(PARTS[part], 0, 0) if part else _Clock(now.hour, now.minute, 0)
    return datetime.combine(target, time(clock.hour, clock.minute), SOFIA)


def _date_named(text: str, now: datetime) -> tuple[date, str | None, int, int, bool] | None:
    """The day a sentence names: the date, part of the day, where it stands and whether it is today."""
    today = now.date()
    if match := re.search(rf"\b(?:тази|днес)\s+({_PART})\b", text):
        return today, _part_of(match[1]), match.start(), match.end(), True
    if match := re.search(r"\b(довечера|днес)\b", text):
        return today, "вечер" if match[1] == "довечера" else None, match.start(), match.end(), True
    if match := re.search(r"\b(вдругиден|други\s?ден|утре)\b", text):
        return today + timedelta(days=1 if match[1] == "утре" else 2), None, match.start(), match.end(), False
    if match := re.search(rf"\b(?:следващата|идната|другата)\s+седмица(?:\s+(?:в(?:ъв)?\s+)?({_WD}))?\b", text):
        if not match[1]:
            raise ValueError(UNCLEAR)
        monday = today - timedelta(days=today.weekday()) + timedelta(days=7)
        return monday + timedelta(days=(_weekday(match[1]) - 1) % 7), None, match.start(), match.end(), False
    if match := re.search(rf"\b(в(?:ъв)?|за|този|тази|следващ(?:ия|ата)|идн(?:ия|ата)|друг(?:ия|ата))\s+({_WD})\b", text):
        later = match[1].startswith(("следв", "идн", "друг"))
        day = _next_weekday(today + timedelta(days=1 if later else 0), _weekday(match[2]))
        return day, None, match.start(), match.end(), False
    if found := _calendar_date(text):
        day, month, year, end, start = found
        chosen = _real_date(year or today.year, month, day)
        if not year and chosen < today:
            chosen = _real_date(today.year + 1, month, day)
        return chosen, None, start, end, chosen == today and bool(year)
    if match := re.search(r"\bна\s+(\d{1,2})(?:-?(?:ти|ви|ри|и|о|то|во|ро)\b(?:\s+число)?|\s+число)", text):
        return _next_day_of_month(today, int(match[1])), None, match.start(), match.end(), False
    return None


def _calendar_date(text: str) -> tuple[int, int, int | None, int, int] | None:
    """Day, month, year or None, and where the date ends and starts."""
    if match := re.search(rf"\b(\d{{1,2}})(?:-?(?:ти|ви|ри|и))?\s+({_MONTH})\b(?:\s+(20\d\d)\b(?:\s*г(?:\.|одина)?)?)?", text):
        day, month, year = int(match[1]), MONTHS.index(match[2]) + 1, int(match[3]) if match[3] else None
    elif match := re.search(r"\b(20\d\d)-(\d{2})-(\d{2})\b", text):
        day, month, year = int(match[3]), int(match[2]), int(match[1])
    elif match := re.search(r"\b(?:на|за)\s+(\d{1,2})[./](\d{1,2})(?:[./](20\d\d))?(?!\d)(?:\s*г\.?\b)?", text):
        day, month, year = int(match[1]), int(match[2]), int(match[3]) if match[3] else None
    else:
        return None
    _real_date(year or 2028, month, day)
    before = re.search(r"\b(?:на|за)\s+$", text[: match.start()])
    return day, month, year, match.end(), before.start() if before else match.start()


def _real_date(year: int, month: int, day: int) -> date:
    try:
        return date(year, month, day)
    except ValueError as exc:
        raise ValueError(f"такава дата няма: {day:02d}.{month:02d}. {UNCLEAR[0].upper()}{UNCLEAR[1:]}") from exc


def _days_in(year: int, month: int) -> int:
    return (date(year + month // 12, month % 12 + 1, 1) - timedelta(days=1)).day


def _next_weekday(start: date, weekday: int) -> date:
    return start + timedelta(days=(weekday - 1 - start.weekday()) % 7)


def _next_day_of_month(start: date, day: int) -> date:
    if not 1 <= day <= 31:
        raise ValueError(UNCLEAR)
    year, month = start.year, start.month
    for _ in range(13):
        if day <= _days_in(year, month) and date(year, month, day) >= start:
            return date(year, month, day)
        year, month = year + month // 12, month % 12 + 1
    raise ValueError(UNCLEAR)


def _day_later(moment: datetime, days: int = 1) -> datetime:
    return datetime.combine(moment.date() + timedelta(days=days), moment.time(), SOFIA)


def _weekday(word: str) -> int:
    return _STARTS[word[:2]]


def _weekdays_in(text: str) -> list[int]:
    return [_weekday(word) for word in re.findall(rf"\b(?:{_WD}|{_WD_PLURAL})\b", text)]

