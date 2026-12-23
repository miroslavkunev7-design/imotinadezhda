"""When a routine runs. The schedule is built here, so a wrong one is refused before it is saved."""

from __future__ import annotations

import re
from datetime import date, datetime
from typing import Any
from zoneinfo import ZoneInfo

TRIGGER_TYPES = {"cron", "interval", "once", "webhook", "file_watch"}
UNCLEAR = (
    "не е ясно кога да тръгва рутината. Кажи го например така: „всеки ден в 9:30“, „на всеки 2 часа“ или „утре в 10“"
)
PASSED = "този час вече е минал. Кога да бъде? Кажи го например така: „утре в 10“"
TIMEZONE = "Europe/Sofia"
# По реда на cron: неделята е 0.
DAYS = ("неделя", "понеделник", "вторник", "сряда", "четвъртък", "петък", "събота")
MONTHS = (
    "януари", "февруари", "март", "април", "май", "юни",
    "юли", "август", "септември", "октомври", "ноември", "декември",
)
_CRON_DAYS = ("sun", "mon", "tue", "wed", "thu", "fri", "sat")
_WEEKS = ("", "1st", "2nd", "3rd", "4th")
_FIRST = ("последн", "първ", "втор", "трет", "четвърт")


def build_trigger(automation: dict[str, Any]) -> Any | None:
    """The scheduler trigger, or None when the routine waits for an event. Raises ValueError with a message for the person."""
    from apscheduler.triggers.combining import OrTrigger
    from apscheduler.triggers.date import DateTrigger
    from apscheduler.triggers.interval import IntervalTrigger

    kind = automation.get("trigger_type")
    config = automation.get("trigger_config") or {}
    if kind in {"webhook", "file_watch"}:
        return None
    try:
        if kind == "cron":
            triggers = [_cron(line) for line in [str(config.get("cron") or "0 9 * * *"), *map(str, config.get("also") or [])]]
            return triggers[0] if len(triggers) == 1 else OrTrigger(triggers)
        if kind == "interval" and any(config.get(key) for key in ("days", "weeks", "months")):
            return _calendar(config)
        if kind == "interval":
            return IntervalTrigger(seconds=max(1, int(config.get("seconds") or 3600)), timezone=TIMEZONE)
        if kind == "once":
            return DateTrigger(run_date=once_at(automation), timezone=TIMEZONE)
    except (AttributeError, OverflowError, TypeError, ValueError) as exc:
        raise ValueError(UNCLEAR) from exc
    raise ValueError(UNCLEAR)


def once_at(automation: dict[str, Any]) -> datetime:
    """The moment of a one-time routine, in Bulgarian time when it says no zone."""
    moment = datetime.fromisoformat(str((automation.get("trigger_config") or {}).get("at") or ""))
    return moment if moment.tzinfo else moment.replace(tzinfo=ZoneInfo(TIMEZONE))


def _cron(expression: str) -> Any:
    """The usual five fields, plus „1#2“ for the second Monday, „5L“ for the last Friday and „L“ for the last day."""
    from apscheduler.triggers.cron import CronTrigger

    fields = expression.split()
    if len(fields) == 5:
        if nth := re.fullmatch(r"([0-7])(?:#([1-4])|(L))", fields[4]):
            day = _CRON_DAYS[int(nth[1]) % 7]
            fields[2], fields[4] = f"{'last' if nth[3] else _WEEKS[int(nth[2])]} {day}", "*"
        elif fields[2] == "L":
            fields[2] = "last"
    minute, hour, day, month, weekday = fields
    return CronTrigger(minute=minute, hour=hour, day=day, month=month, day_of_week=_weekdays(weekday), timezone=TIMEZONE)


def _calendar(config: dict[str, Any]) -> Any:
    """Every few days, weeks or months at the same hour, also after the clock changes."""
    from apscheduler.triggers.calendarinterval import CalendarIntervalTrigger

    hour, minute = (int(part) for part in str(config.get("at") or "09:00").split(":"))
    return CalendarIntervalTrigger(
        days=int(config.get("days") or 0),
        weeks=int(config.get("weeks") or 0),
        months=int(config.get("months") or 0),
        hour=hour,
        minute=minute,
        start_date=date.fromisoformat(str(config["start"])) if config.get("start") else None,
        timezone=TIMEZONE,
    )


def _weekdays(field: str) -> str:
    """In cron 0 is Sunday and in APScheduler it is Monday, so the days go in by name."""

    def names(match: re.Match[str]) -> str:
        first, last, step = int(match[1]), int(match[2] or match[1]), int(match[3] or 1)
        return ",".join(_CRON_DAYS[day % 7] for day in range(first, last + 1, step))

    return re.sub(r"(?<![/\d])([0-7])(?:-([0-7]))?(?:/(\d))?(?![-/\d])", names, field)


# ------------------------------------------------------------------ the same schedule in words


def describe_schedule(automation: dict[str, Any]) -> str:
    """The schedule as a person would say it, so they can see at once whether it was understood."""
    kind, config = automation.get("trigger_type"), automation.get("trigger_config") or {}
    if kind == "webhook":
        return "когато друга система извика адреса ѝ"
    if kind == "file_watch":
        return "когато в папката за нови файлове се появи файл"
    try:
        if kind == "once":
            moment = once_at(automation).astimezone(ZoneInfo(TIMEZONE))
            day = f"{DAYS[(moment.weekday() + 1) % 7]}, {moment.day} {MONTHS[moment.month - 1]} {moment.year} г."
            return f"веднъж: {day} в {moment.hour}:{moment.minute:02d} ч."
        if kind == "interval":
            return _describe_interval(config)
        if kind == "cron":
            return " и ".join(_describe_cron(str(line)) for line in [config.get("cron") or "0 9 * * *", *(config.get("also") or [])])
    except (IndexError, TypeError, ValueError):
        pass
    return "по свой график"


def _describe_interval(config: dict[str, Any]) -> str:
    for key, one, many in (("days", "ден", "дни"), ("weeks", "седмица", "седмици"), ("months", "месец", "месеца")):
        if amount := int(config.get(key) or 0):
            start = f", от {date.fromisoformat(config['start']):%d.%m.%Y} г." if config.get("start") else ""
            hour, minute = str(config.get("at") or "09:00").split(":")
            return f"на {'всеки' if key != 'weeks' or amount > 1 else 'всяка'} {one if amount == 1 else f'{amount} {many}'} в {int(hour)}:{minute} ч.{start}"
    seconds = max(1, int(config.get("seconds") or 3600))
    for size, every, one, many in ((86400, "всеки", "ден", "дни"), (3600, "всеки", "час", "часа"), (60, "всяка", "минута", "минути")):
        if seconds % size == 0:
            amount = seconds // size
            return f"на {every} {one}" if amount == 1 else f"на всеки {amount} {many}"
    return f"на всеки {seconds} секунди"


def _describe_cron(line: str) -> str:
    minute, hour, day, month, weekday = line.split()
    return f"{_describe_days(day, month, weekday)} {_describe_hours(minute, hour)}"


def _describe_hours(minute: str, hour: str) -> str:
    span = re.fullmatch(r"(\d+)-(\d+)(?:/(\d+))?", hour)
    if every := re.fullmatch(r"\*/(\d+)", minute):
        within = f" от {span[1]} до {int(span[2]) + 1} ч." if span else ""
        return f"на всеки {every[1]} минути{within}"
    if span or hour == "*":
        step = int(span[3] or 1) if span else 1
        within = f" от {span[1]} до {span[2]} ч." if span and (span[1], span[2]) != ("0", "23") else ""
        return f"на всеки {'час' if step == 1 else f'{step} часа'}{within}"
    hours = [f"{int(item)}:{int(minute):02d}" for item in hour.split(",")]
    return f"в {_joined(hours)} ч."


def _describe_days(day: str, month: str, weekday: str) -> str:
    if nth := re.fullmatch(r"([0-7])(?:#([1-4])|L)", weekday):
        number = int(nth[1]) % 7
        return f"{'всяка' if DAYS[number].endswith(('а', 'я')) else 'всеки'} {_ordinal(int(nth[2] or 0), number)} {DAYS[number]} от месеца"
    if month != "*":
        return f"всяка година на {int(day)} {MONTHS[int(month) - 1]}"
    if day == "L":
        return "в последния ден от всеки месец"
    if day != "*":
        return f"всеки месец на {_joined([f'{int(item)}-о' for item in day.split(',')])} число"
    if weekday == "*":
        return "всеки ден"
    if weekday == "1-5":
        return "всеки работен ден"
    numbers = [int(item) % 7 for item in weekday.split(",")]
    if set(numbers) == {6, 0}:
        return "всяка събота и неделя"
    first = "всяка" if DAYS[numbers[0]].endswith(("а", "я")) else "всеки"
    return f"{first} {_joined([DAYS[number] for number in numbers])}"


def _ordinal(week: int, day: int) -> str:
    ending = "а" if DAYS[day].endswith(("а", "я")) else "и"
    return f"{_FIRST[week]}{ending}"


def _joined(items: list[str]) -> str:
    return items[0] if len(items) == 1 else f"{', '.join(items[:-1])} и {items[-1]}"
