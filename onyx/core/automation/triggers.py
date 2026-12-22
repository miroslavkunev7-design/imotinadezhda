"""When a routine runs. The schedule is built here, so a wrong one is refused before it is saved."""

from __future__ import annotations

import re
from typing import Any

TRIGGER_TYPES = {"cron", "interval", "webhook", "file_watch"}
UNCLEAR = "не е ясно кога да тръгва рутината. Кажи го например така: „всеки ден в 9:30“ или „на всеки 2 часа“"


def build_trigger(automation: dict[str, Any]) -> Any | None:
    """The scheduler trigger, or None when the routine waits for an event. Raises ValueError with a message for the person."""
    from apscheduler.triggers.cron import CronTrigger
    from apscheduler.triggers.interval import IntervalTrigger

    kind = automation.get("trigger_type")
    config = automation.get("trigger_config") or {}
    if kind in {"webhook", "file_watch"}:
        return None
    try:
        if kind == "cron":
            fields = str(config.get("cron") or "0 9 * * *").split()
            return CronTrigger.from_crontab(" ".join([*fields[:4], *map(_weekdays, fields[4:])]), timezone="Europe/Sofia")
        if kind == "interval":
            return IntervalTrigger(seconds=max(1, int(config.get("seconds") or 3600)), timezone="Europe/Sofia")
    except (AttributeError, OverflowError, TypeError, ValueError) as exc:
        raise ValueError(UNCLEAR) from exc
    raise ValueError(UNCLEAR)


def _weekdays(field: str) -> str:
    """In cron 0 is Sunday and in APScheduler it is Monday, so the days go in by name."""

    def names(match: re.Match[str]) -> str:
        first, last, step = int(match[1]), int(match[2] or match[1]), int(match[3] or 1)
        return ",".join(("sun", "mon", "tue", "wed", "thu", "fri", "sat")[day % 7] for day in range(first, last + 1, step))

    return re.sub(r"(?<![/\d])([0-7])(?:-([0-7]))?(?:/(\d))?(?![-/\d])", names, field)
