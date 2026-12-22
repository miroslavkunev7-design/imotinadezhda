"""Compile Bulgarian natural language into a local automation routine."""

from __future__ import annotations

import re
from datetime import datetime
from typing import Any

from core.automation.when import read_schedule

_LATIN = dict(
    zip(
        "абвгдежзийклмнопрстуфхцчшщъьюя",
        "a b v g d e zh z i y k l m n o p r s t u f h ts ch sh sht a y yu ya".split(),
        strict=True,
    )
)


def compile_nl_routine(text: str, now: datetime | None = None) -> dict[str, Any]:
    raw = (text or "").strip()
    if not raw:
        raise ValueError("празна рутина")
    lowered = raw.lower()
    trigger_type, trigger_config = read_schedule(raw, now)
    slug = _slugify(raw)[:48].strip("-") or "routine"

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


def _slugify(text: str) -> str:
    """The name in the address other systems call, so only Latin letters."""
    latin = "".join(_LATIN.get(char, char) for char in text.lower())
    return re.sub(r"[^a-z0-9]+", "-", latin).strip("-") or "routine"
