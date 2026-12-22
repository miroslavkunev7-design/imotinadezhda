"""Recognise „колко ще ми излезе кола от САЩ за 12 000 $“, so the calculator answers instead of a guess."""

from __future__ import annotations

import re
from typing import Any

ORIGINS: tuple[tuple[str, str], ...] = (
    ("usa", r"сащ|щатите|америка\w*|\busa\b|copart|iaai|\biaa\b|manheim"),
    ("korea", r"коре[яй]\w*|encar"),
    ("ch", r"швейцар\w+"),
    ("canada", r"канад\w+"),
    ("uae", r"дубай|\bоае\b|емират\w+"),
    ("japan", r"япони\w+"),
    ("uk", r"англия|великобритания|обединеното кралство"),
    ("germany", r"германи\w+|mobile\.de|autoscout"),
    ("eu", r"белгия|холандия|нидерландия|италия|франция|австрия|испания|полша|чехия|швеция|дания|румъния|европа"),
)
_IMPORT = re.compile(r"внос\w*|внес\w*|внас\w*|докара\w*|карам|излез\w*|излиза\w*|до ключ|крайна цена|до българия|сметн\w+|изчисл\w+", re.IGNORECASE)
_VEHICLE = re.compile(
    r"\bкол[аи]\w*|автомобил\w*|\bджип\w*|\bбус\w*|\bbmw\b|бмв|mercedes|мерцедес|audi|ауди|volkswagen|\bvw\b|голф|toyota|тойота"
    r"|hyundai|хюндай|\bkia\b|киа|porsche|порше|ford|форд|tesla|тесла|lexus|лексус|volvo|волво|honda|хонда|opel|опел|skoda|шкода"
    r"|copart|iaai|encar|mobile\.de",
    re.IGNORECASE,
)
_CURRENCY = (
    r"us\$|\$|usd|долар\w*|€|eur|евро|chf|франк\w*|cad|c\$|канадски долар\w*|aed|дирхам\w*|jpy|¥|йен\w*|gbp|£|паунд\w*|лир\w*"
    r"|krw|₩|вон\w*|만원|лв\.?|лева|bgn"
)
_AMOUNT = r"\d{1,3}(?:[ .,\u00a0]\d{3})+(?!\d)|\d+(?:[.,]\d+)?"
_PRICE = re.compile(
    rf"(?P<before>{_CURRENCY})\s*(?P<a>{_AMOUNT})\s*(?P<ka>хил\w*\.?|k\b|к\b)?|(?P<b>{_AMOUNT})\s*(?P<kb>хил\w*\.?|k\b|к\b)?\s*(?P<after>{_CURRENCY})",
    re.IGNORECASE,
)
_CODES = (
    ("CAD", r"cad|c\$|канадски"), ("USD", r"us\$|\$|usd|долар"), ("CHF", r"chf|франк"), ("AED", r"aed|дирхам"),
    ("JPY", r"jpy|¥|йен"), ("GBP", r"gbp|£|паунд|лир"), ("만원", r"만원"), ("KRW", r"krw|₩|вон"), ("BGN", r"лв|лева|bgn"), ("EUR", r"€|eur|евро"),
)


def _money(match: re.Match[str]) -> tuple[float, str]:
    raw = match["a"] or match["b"]
    compact = re.sub(r"[ \u00a0]", "", raw)
    if re.fullmatch(r"\d{1,3}(?:[.,]\d{3})+", compact):
        amount = float(re.sub(r"[.,]", "", compact))
    else:
        amount = float(compact.replace(",", "."))
    if match["ka"] or match["kb"]:
        amount *= 1000
    mark = (match["before"] or match["after"] or "").lower()
    code = next(name for name, pattern in _CODES if re.search(pattern, mark))
    return amount, code


def import_arguments(message: str) -> dict[str, Any] | None:
    """Calculator arguments when the message really asks for the cost of importing a car with a stated price."""
    text = message or ""
    if not _IMPORT.search(text) or not _VEHICLE.search(text) or re.search(r"https?://", text):
        return None
    origin = next((code for code, pattern in ORIGINS if re.search(pattern, text, re.IGNORECASE)), None)
    repair = re.search(rf"(?:ремонт\w*|щет\w*|поправк\w*)\D{{0,20}}?(?P<value>{_AMOUNT})", text, re.IGNORECASE)
    prices = [match for match in _PRICE.finditer(text) if not repair or not repair.start() <= match.start() < repair.end()]
    if origin is None or not prices:
        return None
    amount, currency = _money(prices[0])
    if amount < 200:
        return None
    arguments: dict[str, Any] = {
        "origin": origin,
        "price": amount,
        "currency": currency,
        "buyer": "company" if re.search(r"\bфирма\w*|\bеоод\b|\bоод\b|юридическо лице", text, re.IGNORECASE) else "private",
        "new_vehicle": bool(re.search(r"\b(?:чисто )?нов(?:а|о)? (?:кола|автомобил|джип)|\b0 км\b", text, re.IGNORECASE)),
    }
    if repair:
        arguments["repair"] = float(re.sub(r"[ .,\u00a0](?=\d{3})", "", repair["value"]).replace(",", "."))
    if re.search(r"eur\.?\s?1\b", text, re.IGNORECASE):
        arguments["eur1"] = True
    if re.search(r"\bfta\b|декларация за произход|доказан\w* произход|сертификат за произход", text, re.IGNORECASE):
        arguments["fta"] = True
    for name in ("copart", "iaai", "manheim", "encar"):
        if name in text.lower():
            arguments["platform"] = name
    return arguments
