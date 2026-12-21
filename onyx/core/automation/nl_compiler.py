"""Compile Bulgarian natural language into a local automation routine."""

from __future__ import annotations

import re
from typing import Any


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
        "slug": slug,
        "enabled": True,
        "trigger_type": trigger_type,
        "trigger_config": trigger_config,
        "prompt": raw,
        "mode": mode,
        "depth": "auto",
        "timezone": "Europe/Sofia",
        "max_retries": 3,
    }


def _cron_from_text(text: str) -> str | None:
    match = re.search(r"всеки ден(?: в)?\s*(\d{1,2})(?::(\d{2}))?", text)
    if match:
        hour = int(match.group(1))
        minute = int(match.group(2) or 0)
        return f"{minute} {hour} * * *"
    match = re.search(r"всеки(?: понеделник| вторник| сряда| четвъртък| петък)", text)
    days = {
        "понеделник": "1",
        "вторник": "2",
        "сряда": "3",
        "четвъртък": "4",
        "петък": "5",
    }
    if match:
        for name, number in days.items():
            if name in text:
                return f"0 9 * * {number}"
    if "всяка сутрин" in text:
        return "0 8 * * *"
    return None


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
