"""What all surfaces share: the error for a wrong spec, plain text, numbers as people write them."""

from __future__ import annotations

import math
import re
from typing import Any

from core.calc import parse_amount

MAX_TEXT = 4000
_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
# Валута, мерна единица или процент до числото: „185 000 €“, „92 м²“, „6,5 %“, „$12 000“.
UNIT = r"€|евро|EUR|лв\.?|лева|BGN|\$|USD|долара|£|%|кв\.?\s?м\.?|м²|м2|m²|m2|км\.?|km|дка|декара|бр\.?|броя"
_AROUND = re.compile(rf"^\s*(?:(?P<front>{UNIT})\s*)?(?P<number>[+\-−]?\s?\d[\d\s.,'\u00a0\u202f]*)\s*(?P<scale>хил\.?|хиляди|млн\.?|милиона?)?\s*(?P<unit>{UNIT})?\s*$", re.IGNORECASE)
_UNITS = {
    "€": "€", "евро": "€", "eur": "€", "лв": "лв.", "лева": "лв.", "bgn": "лв.", "$": "$", "usd": "$", "долара": "$", "£": "£",
    "%": "%", "м²": "м²", "м2": "м²", "m²": "м²", "m2": "м²", "квм": "м²", "км": "км", "km": "км", "дка": "дка", "декара": "дка",
    "бр": "бр.", "броя": "бр.",
}
_SCALE = {"хил": 1000, "хиляди": 1000, "млн": 1_000_000, "милион": 1_000_000, "милиона": 1_000_000}


class DynamicUIError(ValueError):
    """A spec that cannot be shown. ``shape`` says what is accepted; it is for the model, never for the person."""

    def __init__(self, message: str, shape: str = "") -> None:
        super().__init__(message)
        self.shape = shape

    def for_model(self) -> str:
        return f"{self}. Приема се: {self.shape}" if self.shape else str(self)


def safe_text(value: Any, limit: int = MAX_TEXT) -> str:
    """The text exactly as it is written, only without control characters and not longer than the limit.

    It is never HTML: the Studio draws it as text, so „цена < 100 000 €“ and „<b>“ stay what the person wrote.
    """
    if value is None:
        return ""
    if isinstance(value, bool):
        return "да" if value else "не"
    if isinstance(value, (dict, list)):
        raise DynamicUIError("на това място стои текст, а не списък или обект")
    return _CONTROL.sub("", str(value)).strip()[:limit]


def unit_of(text: str) -> str:
    """„евро“, „EUR“ and „€“ are one unit, written one way."""
    return _UNITS.get(re.sub(r"[\s.]", "", (text or "").lower()), "")


def read_number(value: Any) -> tuple[float, str] | None:
    """The number and its unit from „185 000 €“, „3,5“, „-12 %“ or 7. None for anything that is not one finite number."""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        try:
            number = float(value)
        except OverflowError:
            return None
        return (number, "") if math.isfinite(number) else None
    match = _AROUND.match(str(value)[:80])
    if not match:
        return None
    raw = match["number"].strip()
    amount = parse_amount(raw.lstrip("+-− "))
    if amount is None:
        return None
    number = (-1 if raw[0] in "-−" else 1) * float(amount) * _SCALE.get((match["scale"] or "").lower().rstrip("."), 1)
    return (number, unit_of(match["unit"] or match["front"] or "")) if math.isfinite(number) else None


def number_or_fail(value: Any, what: str, shape: str = "") -> float:
    found = read_number(value)
    if found is None:
        raise DynamicUIError(f"{what} не е число", shape)
    return found[0]


def need_title(payload: dict[str, Any], fallback: str) -> str:
    return safe_text(payload.get("title"), 160) or fallback


def rows_of(value: Any, what: str, shape: str) -> list[Any]:
    if not isinstance(value, list) or not value:
        raise DynamicUIError(what, shape)
    return value
