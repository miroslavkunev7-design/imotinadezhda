"""Compile Bulgarian natural language into a local automation routine."""

from __future__ import annotations

import re
from typing import Any

from core.automation.triggers import UNCLEAR

# По реда на cron: неделята е 0.
DAYS = ("неделя", "понеделник", "вторник", "сряда", "четвъртък", "петък", "събота")
# Частите на деня и часът, когато човекът не е казал друг.
PARTS = {"сутрин": 8, "следобед": 15, "вечер": 20, "нощ": 23}


def compile_nl_routine(text: str) -> dict[str, Any]:
    raw = (text or "").strip()
    if not raw:
        raise ValueError("празна рутина")
    lowered = raw.lower()
    trigger_type = "interval"
    trigger_config: dict[str, Any] = {"seconds": 3600}
    slug = _slugify(raw)[:48] or "routine"

    cron = _cron_from_text(lowered)
    interval = _interval_from_text(lowered)
    if "webhook" in lowered or "уебхук" in lowered or "кука" in lowered:
        trigger_type = "webhook"
        trigger_config = {}
    elif "файл" in lowered or "inbox" in lowered or "file" in lowered:
        trigger_type = "file_watch"
        trigger_config = {"path": "inbox"}
    elif cron:
        trigger_type = "cron"
        trigger_config = {"cron": cron}
    elif interval:
        trigger_type = "interval"
        trigger_config = {"seconds": interval}

    mode = "ops"
    if any(word in lowered for word in ("стратег", "бриф", "анализ")):
        mode = "strategist"
    elif any(word in lowered for word in ("архитект", "код", "sandbox")):
        mode = "builder"

    return {
        "name": raw[:80],
        "description": raw,
        "webhook_slug": slug,
        "enabled": True,
        "trigger_type": trigger_type,
        "trigger_config": trigger_config,
        "prompt_template": raw,
        "mode": mode,
        "max_retries": 3,
    }


def _cron_from_text(text: str) -> str | None:
    days = {"ден": "*", "работен ден": "1-5", "делник": "1-5", **{day: str(number) for number, day in enumerate(DAYS)}}
    match = re.search(
        rf"(?:вс(?:еки|яка)\s+({'|'.join(days)}|месец|{'|'.join(PARTS)})|(ежедневно))\b(?:\s+({'|'.join(PARTS)})\b)?(.*)",
        text,
        re.DOTALL,
    )
    if not match:
        return None
    what, part, rest = match[1] or "ден", match[3], match[4]
    if what in PARTS:
        what, part = "ден", what
    date = "*"
    if what == "месец":
        on = re.match(r"\s+на\s+(\d{1,2})(?:-?[а-я]{1,2})?(?:\s+число)?\b(.*)", rest, re.DOTALL)
        date, rest = (on[1], on[2]) if on else ("1", rest)
        if not 1 <= int(date) <= 31:
            raise ValueError(UNCLEAR)
    clock = _clock(rest, part)
    if what == "ден" and not part and not clock and _interval_from_text(text):
        return None
    hour, minute = clock or (PARTS.get(part or "", 9), 0)
    return f"{minute} {hour} {int(date) if date != '*' else date} * {days.get(what, '*')}"


def _clock(text: str, part: str | None = None) -> tuple[int, int] | None:
    """The hour right after the day, or None when the person did not name one."""
    match = re.match(r"(\s+в)?\s*(\d{1,2})(?:[:.](\d{2}))?(?!\d)\s*(часа?\b|ч\b\.?)?\s*(.*)", text, re.DOTALL)
    if not match:
        return None
    at, unit, after = match.group(1), match.group(4), match.group(5)
    hour, minute = int(match.group(2)), int(match.group(3) or 0)
    named = re.match(r"сутрин|вечер|следобед|след\s+обяд|през\s+нощта", after)
    # „30 минути преди работа“, „2 часа преди работа“, „3 пъти“ и „5 новини“ не са час от деня.
    amount = re.match(r"(?:мин|минут[аи]|пъти)\b", after) or (
        unit and not at and re.match(r"(?:преди|след)\b(?!\s+обяд)", after)
    )
    if amount or hour > 23 or minute > 59 or not (at or unit or match.group(3) or named or not after):
        if at:
            raise ValueError(UNCLEAR)
        return None
    word = named.group() if named else part or ""
    if hour == 12 and word in {"вечер", "нощ", "през нощта"}:
        hour = 0
    elif hour < 12 and (word.startswith(("вечер", "след")) or (hour > 7 and "нощ" in word)):
        hour += 12
    return hour, minute


def _interval_from_text(text: str) -> int | None:
    match = re.search(r"на всеки\s+(\d+)\s*(минут|мин|час|часа|секунд)", text)
    if not match:
        return None
    amount = int(match.group(1))
    unit = match.group(2)
    if unit.startswith("сек"):
        return amount
    if unit.startswith("мин"):
        return amount * 60
    return amount * 3600


def _slugify(text: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9а-яА-Я]+", "-", text.lower()).strip("-")
    return slug or "routine"
