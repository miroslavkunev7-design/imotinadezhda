"""Read „Каква е вноската за кредит 26 000 при 12% за 36 месеца?“ with the local model, check it in code, let the calculator answer.

The regexes are only a gate: a digit, a word about a sum and a question mark or an order. When the gate opens, the model
reads the message into a small JSON (which formula, which numbers). The code accepts only the formulas it knows, only
numbers that stand in the message, and does every sum itself. A shut gate, a „none“ or a JSON that does not check out
means silence: the chat answers as if this module did not exist.
"""

from __future__ import annotations

import asyncio
import logging
import re
from dataclasses import dataclass, field
from decimal import Decimal
from typing import Any

from core.calc import FORMULAS, MAX_EXPRESSION, TITLES, missing, parse_amount
from core.llm import ask_json

__all__ = ["CALC_PROMPT", "OPERATIONS", "TITLES", "CalcRequest", "ask_block", "calc_gate", "calc_request", "read_calc_request", "ready_block"]

log = logging.getLogger("onyx.calc")

# Чете се само началото: въпрос за сметка е кратък, а дълга пасната обява не бива да бави отговора.
MAX_CHARS = 1500
# Предишното съобщение на човека дава стойностите при „А при 4%?“; само началото му.
PREVIOUS_CHARS = 400
# Отговорът е малък JSON; повече токени са само бавене на процесора.
NUM_PREDICT = 250
# Толкова чака четенето на числата; след това въпросът отива при обикновения отговор.
READ_SECONDS = 120.0

# Сметките, които моделът може да назове. „none“ значи, че въпросът не е за сметка.
OPERATIONS = (
    "expression",
    "percent_of",
    "commission",
    "purchase_costs",
    "loan_payment",
    "total_interest",
    "net_from_gross",
    "gross_from_net",
    "price_per_sqm",
    "area_price",
    "rent_yield",
)
# Първият ред е отличителен: по него тестовете познават това питане.
CALC_PROMPT = (
    "Ти разчиташ въпрос за сметка в агенция за имоти и отговаряш само с JSON.\n"
    '{"operation": "...", "parameters": {...}, "asked": "какво пита човекът, с няколко думи"}\n'
    "operation: expression (expression: израз с + - * / и скоби) | percent_of (percent, amount) | "
    "commission (price, commission_percent) | purchase_costs (price, commission_percent, tax_percent, notary_fee) | "
    "loan_payment, total_interest (principal, annual_rate, years или months) | net_from_gross (gross, vat_percent) | "
    "gross_from_net (net, vat_percent) | price_per_sqm (price, area) | area_price (sqm_price, area) | "
    "rent_yield (price, monthly_rent) | none.\n"
    "parameters: само тези ключове и currency (EUR, BGN, USD); числата точно както са в текста, без единици; "
    "null за всичко неказано или с два варианта. Не предполагай и не смятай нищо сам.\n"
    "none: въпрос „ли“, избор или съвет за банки и оферти, минало или вече сметнато, описание на имот, "
    "срок, документи, правила, пазарни цени."
)

_NUMBER_KEYS = {
    "percent", "amount", "price", "commission_percent", "tax_percent", "notary_fee", "principal", "annual_rate",
    "years", "months", "gross", "net", "vat_percent", "area", "sqm_price", "monthly_rent",
}
_PERCENT_INPUTS = {"commission_percent", "tax_percent", "annual_rate", "vat_percent", "percent"}
_CURRENCIES: dict[str, tuple[str, re.Pattern[str]]] = {
    "EUR": ("€", re.compile(r"€|\bевро\b|\beur\b", re.IGNORECASE)),
    "BGN": ("лв.", re.compile(r"\bлв\.?|\bлева\b|\bbgn\b", re.IGNORECASE)),
    "USD": ("$", re.compile(r"\$|\bдолар\w*|\busd\b", re.IGNORECASE)),
}

# --------------------------------------------------------------------------- the gate

_GATE_WORD = re.compile(
    r"колко|сметни|изчисли|пресметни|вноск|лихв|кредит|процент|%|комисион|данък|нотариус|ддс|на\s+кв\.?\s?м|доходност|общо|прави|излиза|струва",
    re.IGNORECASE,
)
_IMPERATIVE = re.compile(r"\b(?:сметни|изчисли|пресметни)\b", re.IGNORECASE)

# --------------------------------------------------------------------------- grounding

_NUMBER = r"\d(?:[\d \u00a0\u202f.,']*\d)?"
_TOKEN = re.compile(rf"(?<![\w.,+])(?P<number>{_NUMBER})(?!\d|[.,]\d)")
_GROUPED = re.compile(r"(?<![\d.,])\d{1,3}(?:[ \u00a0\u202f'.]\d{3})+(?:,\d+)?(?![\d.,])")
_DECIMAL = re.compile(r"(?<![\d.,])\d+(?:[.,]\d+)?(?![\d.,])")
# „80 хил.“, „26к“, „26k“: хиляди.
_THOUSANDS = re.compile(r"\s*(?:хил(?:яди|\.)?|k|к)(?![а-яa-z])", re.IGNORECASE)
_EXPRESSION = re.compile(r"^[\d\s.,%+\-*/()^×·÷:−–—'хХ]+$")
_OPERATOR_BETWEEN = re.compile(r"[\d%)]\s*(?:\*\*|[+\-*/^×·÷:−–—хХ])\s*[\d(]")
# „14:30“ е час, „19.12.2026“ е дата, не делене.
_CLOCK = re.compile(r"\d{1,2}:\d{2}")
_DATE = re.compile(r"\d{1,2}[./]\d{1,2}[./]\d{2,4}")


@dataclass(frozen=True)
class CalcRequest:
    """Which formula the person asked for, the inputs found in the message and the ones still to ask for."""

    operation: str
    arguments: dict[str, Any]
    missing: list[str] = field(default_factory=list)
    asked: str = ""

    @property
    def title(self) -> str:
        return TITLES.get(self.operation, "сметка")

    @property
    def known(self) -> list[str]:
        from core.calc import NAMES, format_number

        rows = []
        for key, value in self.arguments.items():
            if key in {"unit", "expression"} or value in (None, ""):
                continue
            number = parse_amount(value)
            shown = format_number(number, 0 if number == number.to_integral_value() else 2, "%" if key in _PERCENT_INPUTS else "") if number is not None else str(value)
            rows.append(f"{NAMES.get(key, key)}: {shown}")
        return rows


def calc_gate(message: str) -> str:
    """The head of the message when it may ask for a sum: a digit, a word about a sum and „?“ or an order. Else ''."""
    text = " ".join(_head(message or "", MAX_CHARS).split())
    if not text or not re.search(r"\d", text) or not _GATE_WORD.search(text):
        return ""
    if "?" not in text and not _IMPERATIVE.search(text):
        return ""
    return text


async def read_calc_request(llm: Any, message: str, model: str | None = None, previous: str = "") -> CalcRequest | None:
    """One short model call that reads the message into JSON; the code then checks every piece of it. Never raises."""
    text = calc_gate(message)
    if not text:
        return None
    material = _material(text, previous)
    prompt = [{"role": "system", "content": CALC_PROMPT}, {"role": "user", "content": material}]
    try:
        parsed = await asyncio.wait_for(ask_json(llm, prompt, model, num_predict=NUM_PREDICT), READ_SECONDS)
    except Exception:  # noqa: BLE001 - без прочетени числа въпросът отива при обикновения отговор
        log.warning("числата не се прочетоха от модела", exc_info=True)
        return None
    return calc_request(parsed, material)


def calc_request(parsed: Any, material: str) -> CalcRequest | None:
    """The model's JSON checked in code: a known formula, numbers that stand in the material, nothing taken on trust."""
    if not isinstance(parsed, dict):
        return None
    operation = parsed.get("operation")
    if not isinstance(operation, str) or operation.strip().lower() not in OPERATIONS:
        return None
    operation = operation.strip().lower()
    raw = parsed.get("parameters")
    if not isinstance(raw, dict):
        return None
    asked = " ".join(str(parsed.get("asked") or "").split())[:120] if isinstance(parsed.get("asked"), str) else ""
    found = _numbers(material)
    if operation == "expression":
        expression = _expression(raw.get("expression"), found)
        return CalcRequest("expression", {"expression": expression}, [], asked) if expression else None
    values: dict[str, Decimal] = {}
    invented = False
    for key, value in raw.items():
        if key not in _NUMBER_KEYS or value is None:
            continue
        number = parse_amount(value) if not isinstance(value, (dict, list)) else None
        if number is not None and number in found:
            values[str(key)] = number
        else:
            # Число, което го няма в текста, е измислено или сметнато от модела: пада, а с него и правото да се пита.
            invented = True
    # Годините са в текста, месеците ги смята кодът.
    if "months" not in values and "years" in values:
        values["months"] = values["years"] * 12
    _function, required, optional = FORMULAS[operation]
    arguments: dict[str, Any] = {key: format(values[key].normalize(), "f") for key in (*required, *optional) if key in values}
    arguments["unit"] = _unit(raw.get("currency"), material)
    absent = missing(arguments, required)
    if absent and invented:
        return None
    return CalcRequest(operation, arguments, absent, asked)


def ready_block(result: dict[str, Any]) -> str:
    """The lines for the prompt, in the same spirit as the import calculator: the model shows them, it does not redo them."""
    return (
        f"Готова сметка ({result.get('title') or 'сметка'}). Числата са точни, не я преизчислявай и не променяй редовете. "
        f"Покажи ги един по един и чак накрая общото ({result.get('total_text') or ''}).\n{result.get('table') or ''}"
    ).rstrip()


def ask_block(request: CalcRequest) -> str:
    """Tells the model which value to ask for instead of guessing it."""
    known = f" Известно е: {'; '.join(request.known)}." if request.known else ""
    return (
        f"Човекът иска сметка за {request.title}, но за нея липсва: {', '.join(request.missing)}.{known} "
        "Не смятай с предположени стойности и не давай ориентировъчно число. Попитай с едно кратко изречение "
        "точно за липсващото и кажи, че веднага ще сметнеш."
    )


# --------------------------------------------------------------------------- helpers


def _head(message: str, limit: int) -> str:
    """The first `limit` characters, cut at a space so that a number is never split („78 000“ -> „78 0“)."""
    if len(message) <= limit:
        return message
    head = message[:limit]
    return head[: head.rfind(" ")] if " " in head else head


def _material(text: str, previous: str) -> str:
    """Only what the model needs: the message, and before it the person's previous message when there is one."""
    before = " ".join(_head(previous or "", PREVIOUS_CHARS).split())
    return f"Предишно съобщение: {before}\nСегашно съобщение: {text}" if before else text


def _numbers(text: str) -> set[Decimal]:
    """Every number written in the text, in all the forms it may take: „80 000“, „80000“, „80.000“, „80 хил.“, „3%“."""
    found: set[Decimal] = set()
    for pattern in (_TOKEN, _GROUPED, _DECIMAL):
        for match in pattern.finditer(text):
            raw = match.group(0)
            value = parse_amount(raw)
            if value is None and pattern is _DECIMAL:
                try:
                    value = Decimal(raw.replace(",", "."))
                except ArithmeticError:
                    value = None
            if value is None:
                continue
            found.add(value)
            if _THOUSANDS.match(text, match.end()):
                found.add(value * 1000)
    return found


def _expression(value: Any, found: set[Decimal]) -> str:
    """An expression the person really wrote: only numbers and signs, a sign between numbers, every number in the text."""
    if not isinstance(value, str):
        return ""
    body = " ".join(value.split()).strip().rstrip("?=").strip()
    if not body or len(body) > MAX_EXPRESSION or not _EXPRESSION.fullmatch(body) or not _OPERATOR_BETWEEN.search(body):
        return ""
    if _CLOCK.search(body) or _DATE.search(body):
        return ""
    numbers = _numbers(body)
    return body if numbers and numbers <= found else ""


def _unit(currency: Any, text: str) -> str:
    """The currency the model names, when the text really holds it; else the only currency written; else euro."""
    present = [unit for unit, pattern in _CURRENCIES.values() if pattern.search(text)]
    if isinstance(currency, str) and currency.strip().upper() in _CURRENCIES:
        unit, pattern = _CURRENCIES[currency.strip().upper()]
        if pattern.search(text):
            return unit
    return present[0] if len(present) == 1 else "€"

