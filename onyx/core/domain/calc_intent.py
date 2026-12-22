"""Recognise „Каква е вноската за кредит 26 000 при 12% за 36 месеца?“, so the calculator answers instead of a guess.

The question names the formula, the numbers in it are the inputs. What is not in the message is not assumed:
the chat asks for it. Anything that is not clearly a question about a sum is left to the normal answer.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from decimal import Decimal
from typing import Any

from core.calc import FORMULAS, CalcError, missing, parse_amount

_NUMBER = r"\d(?:[\d \u00a0\u202f.,']*\d)?"
_TOKEN = re.compile(
    rf"(?<![\w.,])(?P<number>{_NUMBER})(?![\w.,])\s*"
    r"(?P<unit>%|процента|на сто|евро|€|eur\b|лв\.?|лева|bgn\b|\$|долара|usd\b|хил(?:яди|\.)?|k\b|к\b"
    r"|кв\.?\s?м\b|м2|м²|квадрат\w*|месец\w*|мес\.|годин\w*|г\.)?",
    re.IGNORECASE,
)
_PERCENT_UNITS = {"%", "процента", "на сто"}
_SCALE_UNITS = {"хил", "хиляди", "хил.", "k", "к"}
_AREA_UNITS = re.compile(r"кв|м2|м²|квадрат", re.IGNORECASE)
_MONTH_UNITS = re.compile(r"месец|мес\.", re.IGNORECASE)
_YEAR_UNITS = re.compile(r"годин|г\.", re.IGNORECASE)
_LEVA = re.compile(r"\bлв\.?|\bлева\b|\bbgn\b", re.IGNORECASE)
_DOLLARS = re.compile(r"\$|\bдолар\w*|\busd\b", re.IGNORECASE)

_ASK = re.compile(
    r"\?|\bколко\b|\bкаква\b|\bкакъв\b|\bкакво\b|\bсметни\b|\bизчисли\b|\bпресметни\b|\bсметка\w*\b|\bструва\b|\bизлиза\b|\bизлезе\b|\bправи\b|=",
    re.IGNORECASE,
)
# Текст за писане, превод или обява не е въпрос за сметка, дори да има числа в него.
_OTHER_TOPIC = re.compile(r"\bнапиши\b|\bсъстави\b|\bпреведи\b|\bизготви\b|\bредактирай\b|\bобява\w*\b|\bдоговор\w*\b|\bимейл\w*\b|\bписмо\b", re.IGNORECASE)
_LEAD = re.compile(r"^\s*(?:колко\s+(?:е|са|прави|правят|става|излиза)|сметни(?:\s+ми)?|изчисли(?:\s+ми)?|пресметни(?:\s+ми)?)\s*:?\s*", re.IGNORECASE)
_EXPRESSION = re.compile(r"^[\d\s.,%+\-*/()^×·÷:−–—']+$")

_LOAN = re.compile(r"\bвноск\w*|\bкредит\w*|\bипотек\w*|\bзаем\w*|\bлихв\w*", re.IGNORECASE)
_INTEREST_TOTAL = re.compile(r"колко\s+лихва|общо\s+лихва|лихва\w*\s+общо|надплат\w*|цялата\s+лихва|общата\s+лихва|лихва\w*\s+за\s+целия", re.IGNORECASE)
_PURCHASE = re.compile(r"струва\s+общо|излиза\s+общо|\bобщо\b|\bвсичко\b|крайна\w*\s+цена|всички\s+разходи|\bразходи\w*", re.IGNORECASE)
_PURCHASE_PARTS = re.compile(r"комисион\w*|данък\w*|нотариу\w*|нотариал\w*|вписван\w*|такс\w*", re.IGNORECASE)
_PROPERTY = re.compile(r"имот\w*|апартамент\w*|къща\w*|гараж\w*|парцел\w*|офис\w*|магазин\w*|жилищ\w*|покупк\w*", re.IGNORECASE)
_COMMISSION = re.compile(r"комисион\w*", re.IGNORECASE)
_SQM = re.compile(r"на\s+кв\.?\s?м|кв\.?\s?м\b|м2|м²|квадрат\w*|квадратен\s+метър", re.IGNORECASE)
_YIELD = re.compile(r"доходност\w*|възвръщаемост\w*", re.IGNORECASE)
_VAT = re.compile(r"\bддс\b", re.IGNORECASE)
_NET = re.compile(r"без\s+ддс|\bнето\b|чист\w*\s+(?:цена|сума)", re.IGNORECASE)
_GROSS = re.compile(r"с\s+ддс|включ\w*|\bбруто\b|крайна\w*|общо", re.IGNORECASE)
_PERCENT_OF = re.compile(r"(?:%|процента|на сто)\s+(?:от|на)\b|\bпроцент\w*", re.IGNORECASE)
_NO_INTEREST = re.compile(r"без\s+лихв\w*|безлихвен\w*|нулева\s+лихва", re.IGNORECASE)

# Думата до числото казва кой вход е то.
_LABELS: dict[str, re.Pattern[str]] = {
    "commission_percent": re.compile(r"комисион\w*", re.IGNORECASE),
    "tax_percent": re.compile(r"данък\w*|такс\w*\s+(?:за\s+)?(?:прехвърлян\w*|придобиван\w*)|общин\w*", re.IGNORECASE),
    "notary_fee": re.compile(r"нотариу\w*|нотариал\w*|вписван\w*", re.IGNORECASE),
    "annual_rate": re.compile(r"лихв\w*|глп\b|гпр\b", re.IGNORECASE),
    "principal": re.compile(r"кредит\w*|заем\w*|ипотек\w*|главниц\w*", re.IGNORECASE),
    "monthly_rent": re.compile(r"наем\w*", re.IGNORECASE),
    "area": re.compile(r"площ\w*", re.IGNORECASE),
    "vat_percent": re.compile(r"ддс", re.IGNORECASE),
    "price": re.compile(r"цена\w*|имот\w*|апартамент\w*|къща\w*|гараж\w*|парцел\w*|офис\w*|магазин\w*", re.IGNORECASE),
}
_PERCENT_INPUTS = {"commission_percent", "tax_percent", "annual_rate", "vat_percent", "percent"}
_NEAR = 28

TITLES = {
    "expression": "сметка",
    "percent_of": "процент от сума",
    "commission": "комисиона",
    "purchase_costs": "общите разходи при покупка на имот",
    "loan_payment": "месечна вноска по кредит",
    "total_interest": "лихвата за целия срок на кредит",
    "net_from_gross": "сума без ДДС",
    "gross_from_net": "сума с ДДС",
    "price_per_sqm": "цена на кв.м",
    "rent_yield": "доходност от наем",
}


@dataclass
class _Token:
    value: Decimal
    kind: str  # percent, money, plain, area, months, years
    start: int
    end: int
    claimed: bool = False


@dataclass(frozen=True)
class CalcRequest:
    """Which formula the person asked for, the inputs found in the message and the ones still to ask for."""

    operation: str
    arguments: dict[str, Any]
    missing: list[str] = field(default_factory=list)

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


def calc_request(message: str) -> CalcRequest | None:
    """The calculation the message asks for, or None when it is not clearly one."""
    text = " ".join((message or "").split())
    if not text or not re.search(r"\d", text) or _OTHER_TOPIC.search(text) or not _ASK.search(text):
        return None
    if expression := _as_expression(text):
        return CalcRequest("expression", {"expression": expression})
    operation = _operation(text)
    if not operation:
        return None
    tokens = _tokens(text)
    if not tokens:
        return None
    values = _inputs(operation, text, tokens)
    values["unit"] = _unit(text)
    required = FORMULAS[operation][1]
    return CalcRequest(operation, values, missing(values, required))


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


# --------------------------------------------------------------------------- reading the message


def _as_expression(text: str) -> str:
    body = _LEAD.sub("", text).strip().rstrip("?=").strip()
    if not body or not _EXPRESSION.fullmatch(body) or not re.search(r"[+\-*/^×·÷:−–—%]", body) or not re.search(r"\d", body):
        return ""
    # Телефон или дата не са израз: трябва знак между две числа.
    return body if re.search(r"\d\s*[+\-*/^×·÷:−–—]\s*[\d(]", body) or "%" in body else ""


def _operation(text: str) -> str:
    if _LOAN.search(text) and not _YIELD.search(text):
        return "total_interest" if _INTEREST_TOTAL.search(text) and not re.search(r"вноск", text, re.IGNORECASE) else "loan_payment"
    parts = _PURCHASE_PARTS.findall(text)
    if _PURCHASE.search(text) and (parts or _PROPERTY.search(text)) or len({part.lower()[:5] for part in parts}) >= 2:
        return "purchase_costs"
    if _SQM.search(text) and not _YIELD.search(text):
        return "price_per_sqm"
    if _YIELD.search(text):
        return "rent_yield"
    if _VAT.search(text):
        return "net_from_gross" if _NET.search(text) and (_GROSS.search(text) or not re.search(r"\bбез\s+ддс\b.*\d", text, re.IGNORECASE)) else "gross_from_net"
    if _COMMISSION.search(text):
        return "commission"
    if _PERCENT_OF.search(text):
        return "percent_of"
    return ""


def _tokens(text: str) -> list[_Token]:
    tokens: list[_Token] = []
    for match in _TOKEN.finditer(text):
        try:
            value = parse_amount(match.group("number"))
        except CalcError:
            value = None
        if value is None:
            continue
        unit = (match.group("unit") or "").lower().strip()
        kind = "plain"
        if unit in _PERCENT_UNITS:
            kind = "percent"
        elif unit in _SCALE_UNITS:
            value, kind = value * 1000, "money"
        elif unit and _AREA_UNITS.search(unit):
            kind = "area"
        elif unit and _MONTH_UNITS.search(unit):
            kind = "months"
        elif unit and _YEAR_UNITS.search(unit):
            if value > 60:  # „2026 г.“ е дата, не срок
                continue
            kind = "years"
        elif unit:
            kind = "money"
        tokens.append(_Token(value, kind, match.start(), match.end("number")))
    return tokens


def _nearest(text: str, label: re.Pattern[str], tokens: list[_Token], kinds: set[str]) -> _Token | None:
    best: tuple[int, _Token] | None = None
    for found in label.finditer(text):
        for token in tokens:
            if token.claimed or token.kind not in kinds:
                continue
            gap = token.start - found.end() if token.start >= found.end() else found.start() - token.end
            between = text[min(found.end(), token.end) : max(found.start(), token.start)]
            if gap > _NEAR or re.search(r"\d", between) or re.search(r"[,;.]\s*(?:и|а|но)\b|\bи\b", between):
                continue
            if best is None or gap < best[0]:
                best = (gap, token)
    return best[1] if best else None


def _claim(token: _Token | None) -> Decimal | None:
    if token is None:
        return None
    token.claimed = True
    return token.value


def _first(tokens: list[_Token], kinds: set[str], largest: bool = False) -> _Token | None:
    free = [token for token in tokens if not token.claimed and token.kind in kinds]
    if not free:
        return None
    return max(free, key=lambda token: token.value) if largest else free[0]


def _inputs(operation: str, text: str, tokens: list[_Token]) -> dict[str, Any]:
    values: dict[str, Any] = {}
    amounts = {"money", "plain"}
    for key in FORMULAS[operation][1] + FORMULAS[operation][2]:
        if key in _LABELS:
            kinds = {"percent"} if key in _PERCENT_INPUTS else {"plain"} if key == "area" else amounts
            values[key] = _claim(_nearest(text, _LABELS[key], tokens, kinds))
            if values[key] is None and key == "annual_rate":
                values[key] = _claim(_nearest(text, _LABELS[key], tokens, {"plain"}))
    if operation in {"loan_payment", "total_interest"}:
        if values.get("annual_rate") is None:
            values["annual_rate"] = Decimal(0) if _NO_INTEREST.search(text) else _claim(_first(tokens, {"percent"}))
        months, years = _first(tokens, {"months"}), _first(tokens, {"years"})
        values["months"] = _claim(months) if months else (_claim(years) * 12 if years else None)
        if values.get("principal") is None:
            values["principal"] = _claim(_first(tokens, amounts, largest=True))
    elif operation == "purchase_costs":
        if values.get("price") is None:
            values["price"] = _claim(_first(tokens, {"money"}) or _first(tokens, amounts, largest=True))
    elif operation == "commission":
        if values.get("commission_percent") is None:
            values["commission_percent"] = _claim(_only(tokens, {"percent"}))
        if values.get("price") is None:
            values["price"] = _claim(_first(tokens, amounts, largest=True))
    elif operation == "percent_of":
        values["percent"] = _claim(_first(tokens, {"percent"}))
        values["amount"] = _claim(_first(tokens, amounts, largest=True))
    elif operation == "price_per_sqm":
        if values.get("area") is None:
            values["area"] = _claim(_first(tokens, {"area"}))
        if values.get("price") is None:
            values["price"] = _claim(_first(tokens, {"money"}) or _first(tokens, amounts, largest=True))
        if values.get("area") is None:
            values["area"] = _claim(_first(tokens, {"plain"}))
    elif operation == "rent_yield":
        if values.get("price") is None:
            values["price"] = _claim(_first(tokens, amounts, largest=True))
        if values.get("monthly_rent") is None:
            values["monthly_rent"] = _claim(_first(tokens, amounts))
    elif operation in {"net_from_gross", "gross_from_net"}:
        key = "gross" if operation == "net_from_gross" else "net"
        values[key] = _claim(_first(tokens, {"money"}) or _first(tokens, amounts, largest=True))
        if values.get("vat_percent") is None:
            values.pop("vat_percent", None)
    return {key: (str(value) if isinstance(value, Decimal) else value) for key, value in values.items()}


def _only(tokens: list[_Token], kinds: set[str]) -> _Token | None:
    free = [token for token in tokens if not token.claimed and token.kind in kinds]
    return free[0] if len(free) == 1 else None


def _unit(text: str) -> str:
    if _LEVA.search(text):
        return "лв."
    if _DOLLARS.search(text):
        return "$"
    return "€"
