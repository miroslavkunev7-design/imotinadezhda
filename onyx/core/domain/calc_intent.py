"""Recognise „Каква е вноската за кредит 26 000 при 12% за 36 месеца?“, so the calculator answers instead of a guess.

The question names the formula, the numbers in it are the inputs. What is not in the message is not assumed:
the chat asks for it. Anything that is not clearly a question about a sum is left to the normal answer.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from decimal import Decimal
from typing import Any

from core.calc import FORMULAS, TITLES, CalcError, missing, parse_amount

__all__ = ["TITLES", "CalcRequest", "ask_block", "calc_request", "ready_block"]

# Чете се само началото: въпрос за сметка е кратък, а дълга пасната обява не бива да бави отговора.
MAX_CHARS = 1500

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
# „3 етаж“, „2 стаи“: брой, не сума.
_COUNT_WORDS = re.compile(r"\s*(?:ста[яи]|спал\w*|етаж\w*|бан[яи]|деца|души|човека)\b", re.IGNORECASE)
_UNIT_KINDS = {"percent", "money", "area", "months", "years"}
_AMOUNT_KINDS = {"money", "plain"}

_ASK = re.compile(
    r"\?|\bколко\b|\bкаква\b|\bкакъв\b|\bкакво\b|\bсметни\b|\bизчисли\b|\bпресметни\b|\bсметка\w*\b|\bструва\b|\bизлиза\b|\bизлезе\b|\bправи\b|=",
    re.IGNORECASE,
)
# Текст за писане, превод или обява не е въпрос за сметка, дори да има числа в него.
_OTHER_TOPIC = re.compile(r"\bнапиши\b|\bсъстави\b|\bпреведи\b|\bизготви\b|\bредактирай\b|\bобява\w*\b|\bдоговор\w*\b|\bимейл\w*\b|\bписмо\b", re.IGNORECASE)
_LEAD = re.compile(r"^\s*(?:колко\s+(?:е|са|прави|правят|става|излиза)|сметни(?:\s+ми)?|изчисли(?:\s+ми)?|пресметни(?:\s+ми)?)\s*:?\s*", re.IGNORECASE)
_EXPRESSION = re.compile(r"^[\d\s.,%+\-*/()^×·÷:−–—'хХ]+$")
_OPERATOR_BETWEEN = re.compile(r"\d\s*[+\-*/^×·÷:−–—хХ]\s*[\d(]")
_CLOCK = re.compile(r"\d{1,2}:\d{2}")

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
# Сметка с ДДС има фраза за сумата; регистрация, номер, оборот или праг са въпроси за правилата.
_VAT_SUM = re.compile(r"\bс\s+ддс|\bбез\s+ддс|ддс-?то|колко\s+(?:е|са|прави|става|излиза)\s+ддс|начисл\w*\s+ддс|ддс\s+върху", re.IGNORECASE)
_VAT_OTHER = re.compile(r"регистрац\w*|\bномер\w*|оборот\w*|\bпраг\w*", re.IGNORECASE)
_VAT_PHRASE = re.compile(r"\b(?:с|без)\s+ддс", re.IGNORECASE)
_ASK_LEAD_END = re.compile(r"(?:колко|каква|какво|какъв|сметни|изчисли|пресметни)(?:\s+(?:ми|е|са|става|прави|излиза|ще\s+\w+))*\s*$", re.IGNORECASE)
_PERCENT_OF = re.compile(r"(?:%|процента|на сто)\s+(?:от|на)\b|\bпроцент\w*", re.IGNORECASE)
_NO_INTEREST = re.compile(r"без\s+лихв\w*|безлихвен\w*|нулева\s+лихва", re.IGNORECASE)
# Процент до тези думи не е лихва.
_NOT_RATE = re.compile(r"самоучасти\w*|първоначал\w*\s+вноск\w*|такс\w*|комисион\w*", re.IGNORECASE)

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
    "amount": re.compile(r"\bот\b", re.IGNORECASE),
    # Само думата „цена“: „апартамент на 3 етаж“ не казва цената.
    "price": re.compile(r"цена\w*", re.IGNORECASE),
}
_PERCENT_INPUTS = {"commission_percent", "tax_percent", "annual_rate", "vat_percent", "percent"}
# Цена, кредит и сума: първо парична стойност; число без валута само когато няма парична и е поне 1 000.
_PRICE_LIKE = {"price", "principal", "amount"}
_PLAIN_FLOOR = Decimal(1000)
_NEAR = 28
# „20% самоучастие при 3,5%“: „при“, „и“, „а“ започват друга величина, думата преди тях не е етикет на числото след тях.
_SEPARATOR = re.compile(r"[,;.]\s*(?:и|а|но)\b|\bи\b|\bпри\b", re.IGNORECASE)


@dataclass
class _Token:
    value: Decimal
    kind: str  # percent, money, plain, area, months, years, count, year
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
    text = " ".join((message or "")[:MAX_CHARS].split())
    if not text or not re.search(r"\d", text) or _OTHER_TOPIC.search(text) or not _ASK.search(text):
        return None
    if expression := _as_expression(text):
        return CalcRequest("expression", {"expression": expression})
    tokens = _tokens(text)
    if not tokens or not _worth_a_sum(tokens):
        return None
    operation = _operation(text, tokens)
    if not operation:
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
    if not body or not _EXPRESSION.fullmatch(body) or not re.search(r"[+\-*/^×·÷:−–—%хХ]", body) or not re.search(r"\d", body):
        return ""
    # „12:30“ е час, не делене.
    if _CLOCK.fullmatch(body):
        return ""
    # Телефон или дата не са израз: трябва знак между две числа.
    return body if _OPERATOR_BETWEEN.search(body) or "%" in body else ""


def _worth_a_sum(tokens: list[_Token]) -> bool:
    """A sum has an amount of at least 100 and either a unit somewhere or a bare amount of at least 1 000.

    „Кои са 3-те най-добри банки за кредит?“, „документи за кредит през 2026“ and „ул. Витоша 15“ have neither.
    """
    amounts = [token for token in tokens if token.kind in _AMOUNT_KINDS]
    if not any(token.value >= 100 for token in amounts):
        return False
    return any(token.kind in _UNIT_KINDS for token in tokens) or any(token.kind == "plain" and token.value >= _PLAIN_FLOOR for token in amounts)


def _operation(text: str, tokens: list[_Token]) -> str:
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
        return _vat_operation(text, tokens)
    if _COMMISSION.search(text):
        return "commission"
    if _PERCENT_OF.search(text):
        return "percent_of"
    return ""


def _vat_operation(text: str, tokens: list[_Token]) -> str:
    """„1 000 евро без ДДС“ is a net amount and „1 200 евро с ДДС“ a gross one; the phrase in the question is what is asked."""
    amount = next((token for token in tokens if token.kind == "money"), None)
    if amount is None or _VAT_OTHER.search(text) or not _VAT_SUM.search(text):
        return ""
    label = _vat_label(text, amount)
    if label:
        return "gross_from_net" if label.lower().startswith("без") else "net_from_gross"
    return "net_from_gross" if _NET.search(text) and (_GROSS.search(text) or not re.search(r"\bбез\s+ддс\b.*\d", text, re.IGNORECASE)) else "gross_from_net"


def _vat_label(text: str, amount: _Token) -> str:
    """The „с ДДС“ or „без ДДС“ right after the amount, or right before it unless that is the question itself."""
    after = _VAT_PHRASE.search(text, amount.end)
    if after and after.start() - amount.end <= _NEAR and not re.search(r"\d", text[amount.end : after.start()]):
        return after.group(0)
    before = None
    for found in _VAT_PHRASE.finditer(text, 0, amount.start):
        if amount.start - found.end() <= _NEAR and not re.search(r"\d", text[found.end() : amount.start]):
            before = found
    if before and not _ASK_LEAD_END.search(text[: before.start()]):
        return before.group(0)
    return ""


def _tokens(text: str) -> list[_Token]:
    tokens: list[_Token] = []
    for match in _TOKEN.finditer(text):
        raw = match.group("number")
        try:
            value = parse_amount(raw)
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
        elif _COUNT_WORDS.match(text, match.end("number")):
            kind = "count"
        elif raw.isdigit() and 1900 <= value <= 2100:  # „през 2026“ е година, не сума
            kind = "year"
        tokens.append(_Token(value, kind, match.start(), match.end("number")))
    return tokens


def _nearest(text: str, label: re.Pattern[str], tokens: list[_Token], kinds: set[str], floor: Decimal = Decimal(0)) -> _Token | None:
    """The free token of these kinds closest to a label word, with nothing else between them.

    Tokens and label matches both come in text order, so one pointer walks forward and the loop stays linear.
    """
    best: tuple[int, _Token] | None = None
    low = 0
    for found in label.finditer(text):
        while low < len(tokens) and tokens[low].end < found.start() - _NEAR:
            low += 1
        for token in tokens[low:]:
            if token.start > found.end() + _NEAR:
                break
            if token.claimed or token.kind not in kinds or token.value < floor:
                continue
            gap = token.start - found.end() if token.start >= found.end() else found.start() - token.end
            between = text[min(found.end(), token.end) : max(found.start(), token.start)]
            if gap > _NEAR or re.search(r"\d", between) or _SEPARATOR.search(between):
                continue
            if best is None or gap < best[0]:
                best = (gap, token)
    return best[1] if best else None


def _claim(token: _Token | None) -> Decimal | None:
    if token is None:
        return None
    token.claimed = True
    return token.value


def _free(tokens: list[_Token], kinds: set[str], floor: Decimal = Decimal(0)) -> list[_Token]:
    return [token for token in tokens if not token.claimed and token.kind in kinds and token.value >= floor]


def _first(tokens: list[_Token], kinds: set[str], largest: bool = False) -> _Token | None:
    free = _free(tokens, kinds)
    if not free:
        return None
    return max(free, key=lambda token: token.value) if largest else free[0]


def _price_like(text: str, tokens: list[_Token], label: re.Pattern[str] | None = None) -> _Token | None:
    """A price, a loan or a base sum: money first; a bare number only when there is no money at all and it is at least 1 000."""
    if label is not None:
        found = _nearest(text, label, tokens, {"money"}) or _nearest(text, label, tokens, {"plain"}, _PLAIN_FLOOR)
        if found:
            return found
    if any(token.kind == "money" for token in tokens):
        return _first(tokens, {"money"}, largest=True)
    free = _free(tokens, {"plain"}, _PLAIN_FLOOR)
    return max(free, key=lambda token: token.value) if free else None


def _inputs(operation: str, text: str, tokens: list[_Token]) -> dict[str, Any]:
    values: dict[str, Any] = {}
    for key in FORMULAS[operation][1] + FORMULAS[operation][2]:
        if key in _PRICE_LIKE:
            values[key] = _claim(_price_like(text, tokens, _LABELS[key]) if key != "amount" else _nearest(text, _LABELS[key], tokens, _AMOUNT_KINDS))
        elif key in _LABELS:
            kinds = {"percent"} if key in _PERCENT_INPUTS else {"plain"} if key == "area" else _AMOUNT_KINDS
            values[key] = _claim(_nearest(text, _LABELS[key], tokens, kinds))
            if values[key] is None and key == "annual_rate":
                values[key] = _claim(_nearest(text, _LABELS[key], tokens, {"plain"}))
    if operation in {"loan_payment", "total_interest"}:
        if values.get("annual_rate") is None:
            values["annual_rate"] = Decimal(0) if _NO_INTEREST.search(text) else _claim(_rate(text, tokens))
        months, years = _first(tokens, {"months"}), _first(tokens, {"years"})
        values["months"] = _claim(months) if months else (_claim(years) * 12 if years else None)
    elif operation == "commission":
        if values.get("commission_percent") is None:
            values["commission_percent"] = _claim(_only(tokens, {"percent"}))
    elif operation == "percent_of":
        values["percent"] = _claim(_first(tokens, {"percent"}))
        if values.get("amount") is None:
            values["amount"] = _claim(_price_like(text, tokens))
    elif operation == "price_per_sqm":
        if values.get("area") is None:
            values["area"] = _claim(_first(tokens, {"area"}))
        if values.get("area") is None:
            values["area"] = _claim(_first(tokens, {"plain"}))
    elif operation == "rent_yield":
        if values.get("monthly_rent") is None:
            values["monthly_rent"] = _claim(_first(tokens, _AMOUNT_KINDS))
    elif operation in {"net_from_gross", "gross_from_net"}:
        key = "gross" if operation == "net_from_gross" else "net"
        values[key] = _claim(_first(tokens, {"money"}) or _price_like(text, tokens))
        if values.get("vat_percent") is None:
            values.pop("vat_percent", None)
    return {key: (str(value) if isinstance(value, Decimal) else value) for key, value in values.items()}


def _rate(text: str, tokens: list[_Token]) -> _Token | None:
    """The one percent that is not a down payment, a fee or a commission; with two candidates the chat asks."""
    free = [token for token in _free(tokens, {"percent"}) if _nearest(text, _NOT_RATE, [token], {"percent"}) is None]
    return free[0] if len(free) == 1 else None


def _only(tokens: list[_Token], kinds: set[str]) -> _Token | None:
    free = _free(tokens, kinds)
    return free[0] if len(free) == 1 else None


def _unit(text: str) -> str:
    if _LEVA.search(text):
        return "лв."
    if _DOLLARS.search(text):
        return "$"
    return "€"
