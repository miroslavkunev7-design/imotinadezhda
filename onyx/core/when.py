"""Dates and hours as people and services write them, always with a time zone."""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

SOFIA = ZoneInfo("Europe/Sofia")
_DAYS = {"днес": 0, "утре": 1, "вдругиден": 2, "в други ден": 2}
_WEEKDAYS = ("понеделник", "вторник", "сряда", "четвъртък", "петък", "събота", "неделя")
_MONTHS = ("януари", "февруари", "март", "април", "май", "юни", "юли", "август", "септември", "октомври", "ноември", "декември")
_CLOCK = re.compile(r"(?:\b(?:в|от|до)\s+|[T ])?(\d{1,2})(?:[:.](\d{2}))?(?:\s*(?:ч\b\.?|часа?\b))?\s*$", re.IGNORECASE)


class WhenError(ValueError):
    pass


def to_utc(value: Any) -> datetime | None:
    """Every service writes time in its own way: ISO text, milliseconds (Gmail), seconds with a dot (Slack)."""
    if isinstance(value, datetime):
        return (value if value.tzinfo else value.replace(tzinfo=timezone.utc)).astimezone(timezone.utc)
    text = str(value or "").strip()
    if not text:
        return None
    if re.fullmatch(r"\d{9,17}(?:\.\d+)?", text):
        number = float(text)
        return datetime.fromtimestamp(number / 1000 if number > 1e11 else number, tz=timezone.utc)
    try:
        return to_utc(datetime.fromisoformat(text))
    except ValueError:
        return None


def parse_when(value: Any, now: datetime | None = None) -> datetime:
    """„2026-12-23T10:00“, „23.12.2026 10:00“, „23 декември в 10“, „утре в 10“ or „в петък от 14:30“, in Bulgarian time."""
    now = (now or datetime.now(SOFIA)).astimezone(SOFIA)
    text = " ".join(str(value or "").lower().replace(",", " ").split())
    if not text:
        raise WhenError("кажи деня и часа")
    try:
        exact = datetime.fromisoformat(text.upper().replace("Z", "+00:00"))
        if len(text) > 10:
            return exact if exact.tzinfo else exact.replace(tzinfo=SOFIA)
    except ValueError:
        pass
    day, rest = _day(text, now)
    if day is None:
        raise WhenError(f"не разбирам кога е „{value}“; напиши деня и часа, например 23.12.2026 10:00")
    clock = _CLOCK.search(rest)
    if not clock or not rest.strip() or not 0 <= int(clock[1]) < 24 or int(clock[2] or 0) > 59:
        raise WhenError("кажи и часа, например 10:00")
    return datetime(day.year, day.month, day.day, int(clock[1]), int(clock[2] or 0), tzinfo=SOFIA)


def _day(text: str, now: datetime) -> tuple[date | None, str]:
    for word, ahead in _DAYS.items():
        if re.search(rf"\b{word}\b", text):
            return now.date() + timedelta(days=ahead), re.sub(rf"\b{word}\b", "", text)
    if found := re.search(r"\b(\d{4})-(\d{2})-(\d{2})\b", text):
        return _date(int(found[1]), int(found[2]), int(found[3])), text.replace(found[0], "")
    if found := re.search(r"\b(\d{1,2})[./](\d{1,2})(?:[./](\d{4}))?(?:\s*г\.?)?(?=\s|$)", text):
        return _dated(now, int(found[1]), int(found[2]), found[3]), text.replace(found[0], "", 1)
    if found := re.search(rf"\b(\d{{1,2}})\s+({'|'.join(_MONTHS)})(?:\s+(\d{{4}}))?(?:\s*г\.?)?(?=\s|$)", text):
        return _dated(now, int(found[1]), _MONTHS.index(found[2]) + 1, found[3]), text.replace(found[0], "", 1)
    for index, word in enumerate(_WEEKDAYS):
        if re.search(rf"\b{word}\b", text):
            return now.date() + timedelta(days=(index - now.weekday() - 1) % 7 + 1), re.sub(rf"\b(?:във?\s+)?{word}\b", "", text)
    return None, text


def _dated(now: datetime, day: int, month: int, year: str | None) -> date | None:
    found = _date(int(year or now.year), month, day)
    # Дата без година, която вече е минала, е за следващата година.
    return _date(now.year + 1, month, day) if found and not year and found < now.date() else found


def _date(year: int, month: int, day: int) -> date | None:
    try:
        return date(year, month, day)
    except ValueError:
        return None


def event_span(start: Any, end: Any = None, now: datetime | None = None) -> tuple[datetime, datetime]:
    """Start and end of a meeting. One hour when nobody says how long; an hour alone means the same day."""
    begins = parse_when(start, now)
    if not end:
        return begins, begins + timedelta(hours=1)
    try:
        ends = parse_when(end, now)
    except WhenError:
        clock = _CLOCK.search(str(end).strip().lower())
        if not clock or int(clock[1]) > 23:
            raise
        ends = begins.replace(hour=int(clock[1]), minute=int(clock[2] or 0))
    if ends <= begins:
        raise WhenError("краят е преди началото")
    return begins, ends


def shown(value: Any) -> str:
    """„23.12.2026, 10:00“ in Bulgarian time, for the person."""
    moment = to_utc(value)
    return moment.astimezone(SOFIA).strftime("%d.%m.%Y, %H:%M") if moment else str(value or "")


def settled(args: dict[str, Any], now: datetime | None = None) -> dict[str, Any]:
    """„утре в 10“ becomes a date at the moment it is said. A call may wait for approval past midnight."""
    fixed = {name: settled(value, now) if name == "arguments" and isinstance(value, dict) else value for name, value in args.items()}
    try:
        if fixed.get("start"):
            begins, ends = event_span(fixed["start"], fixed.get("end"), now)
            fixed["start"] = begins.isoformat()
            if fixed.get("end"):
                fixed["end"] = ends.isoformat()
    except WhenError:
        # Каквото не се разбира, остава както е казано: приложението само ще попита за него.
        pass
    return fixed
