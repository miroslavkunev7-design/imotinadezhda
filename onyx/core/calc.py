"""Exact arithmetic for the chat: expressions, the agency's formulas and the inputs still missing.

Nothing is run as code. An expression is parsed with ``ast`` and only numbers, the arithmetic operators and
parentheses are allowed; every number is a ``Decimal``, so 0,1 + 0,2 is 0,3. Bulgarian number formats
(„78 000“, „1 234,50“, „3%“) are understood. The model never does the sums itself: it reads the ready lines.
"""

from __future__ import annotations

import ast
import re
from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Context, Decimal, DivisionByZero, InvalidOperation, Overflow
from typing import Any

MAX_EXPRESSION = 200
MAX_EXPONENT = Decimal(64)
MAX_DIGITS = 40
_CONTEXT = Context(prec=34, Emax=999_999, Emin=-999_999, traps=[Overflow, InvalidOperation, DivisionByZero])
_CENT = Decimal("0.01")
_PCT = "_pct"

_GROUP_SPACES = "\u00a0\u202f\u2009 "
_NUMBER_TOKEN = re.compile(rf"(?<![\w.,])\d(?:[\d{_GROUP_SPACES}.,']*\d)?(?![\w.,])")
# „3%“ е процент; „10 % 3“ остава остатък от деление.
_PERCENT = re.compile(r"(?<=[\d)])\s*%(?!\s*[\d(_])")
_SYMBOLS = {"×": "*", "·": "*", "∙": "*", ":": "/", "÷": "/", "^": "**", "−": "-", "–": "-", "—": "-", "，": ","}
# Кирилското „х“ между две числа е знак за умножение („3 х 4“), не буква.
_TIMES = re.compile(r"(?<=\d)\s*[хХ]\s*(?=\d)")

NAMES: dict[str, str] = {
    "expression": "изразът за смятане",
    "amount": "сумата",
    "percent": "процентът",
    "price": "цената",
    "commission_percent": "процентът комисиона",
    "tax_percent": "местният данък в проценти",
    "notary_fee": "нотариалната такса (нотариус и вписване)",
    "principal": "сумата на кредита",
    "annual_rate": "годишната лихва в проценти",
    "months": "срокът в месеци",
    "gross": "сумата с ДДС",
    "net": "сумата без ДДС",
    "vat_percent": "ставката на ДДС",
    "area": "площта в кв.м",
    "sqm_price": "цената на кв.м",
    "monthly_rent": "месечният наем",
}

# Българските имена на сметките: само те се показват на човека и на модела, не вътрешните ключове.
TITLES: dict[str, str] = {
    "expression": "сметка",
    "percent_of": "процент от сума",
    "commission": "комисиона",
    "purchase_costs": "общите разходи при покупка на имот",
    "loan_payment": "месечна вноска по кредит",
    "total_interest": "лихвата за целия срок на кредит",
    "net_from_gross": "сума без ДДС",
    "gross_from_net": "сума с ДДС",
    "price_per_sqm": "цена на кв.м",
    "area_price": "обща цена по площ",
    "rent_yield": "доходност от наем",
    "vat_amount": "ДДС върху сума",
    "after_commission": "сума след комисиона",
}


class CalcError(ValueError):
    """A calculation that cannot be done, said in Bulgarian for the person."""


class _Percent(Decimal):
    """„3%“ inside an expression: next to + or - it is a share of the left side, otherwise 3/100."""


@dataclass
class Calculation:
    """Ready lines for the answer. ``total`` is the figure the question was about."""

    operation: str
    title: str
    lines: list[str] = field(default_factory=list)
    total: Decimal = Decimal(0)
    unit: str = "€"
    places: int = 2

    @property
    def total_text(self) -> str:
        return format_number(self.total, self.places, self.unit)

    @property
    def table(self) -> str:
        return "\n".join(f"- {line}" for line in self.lines)

    def as_dict(self) -> dict[str, Any]:
        return {
            "operation": self.operation,
            "title": self.title,
            "lines": list(self.lines),
            "total": float(self.total.quantize(Decimal(10) ** -self.places, rounding=ROUND_HALF_UP)),
            "total_text": self.total_text,
            "table": self.table,
        }


# --------------------------------------------------------------------------- numbers


def parse_amount(text: Any) -> Decimal | None:
    """„78 000“, „1 234,50“, „1.234,50“, „18.500“ and „3%“ as exact numbers; None when the text is not one number."""
    if isinstance(text, bool) or text is None:
        return None
    if isinstance(text, Decimal):
        return text if text.is_finite() else None
    if isinstance(text, (int, float)):
        try:
            value = Decimal(str(text))
        except (InvalidOperation, ValueError):  # цяло число с хиляди цифри не се превръща в текст
            return None
        return value if value.is_finite() else None
    raw = str(text).strip().rstrip("%").strip()
    match = _NUMBER_TOKEN.fullmatch(raw)
    if not match:
        return None
    try:
        return Decimal(_canonical(match.group(0)))
    except (CalcError, InvalidOperation):
        return None


def _canonical(token: str) -> str:
    """One number as Python writes it. Groups of three may be split by a space, a dot or an apostrophe."""
    text = token.replace("'", " ")
    for space in _GROUP_SPACES:
        text = text.replace(space, " ")
    if " " in text:
        head, *groups = text.split(" ")
        last, _sep, fraction = groups[-1].partition(",") if "," in groups[-1] else groups[-1].partition(".")
        groups[-1] = last
        if not head.isdigit() or len(head) > 3 or any(not group.isdigit() or len(group) != 3 for group in groups):
            raise CalcError(f"неясно число: {token}")
        if fraction and not fraction.isdigit():
            raise CalcError(f"неясно число: {token}")
        return f"{head}{''.join(groups)}" + (f".{fraction}" if fraction else "")
    if "," in text and "." in text:
        decimal_sep = "," if text.rfind(",") > text.rfind(".") else "."
        thousands = "." if decimal_sep == "," else ","
        whole, _sep, fraction = text.partition(decimal_sep)
        groups = whole.split(thousands)
        if any(not group.isdigit() for group in groups) or any(len(group) != 3 for group in groups[1:]) or not fraction.isdigit():
            raise CalcError(f"неясно число: {token}")
        return f"{''.join(groups)}.{fraction}"
    for sep in (",", "."):
        if sep in text:
            groups = text.split(sep)
            if any(not group.isdigit() for group in groups):
                raise CalcError(f"неясно число: {token}")
            # „18.500“ и „18,500“ са хиляди, както ги чете и обявата; „12,5“ и „0.75“ са дроби.
            if len(groups) > 2 or (len(groups) == 2 and len(groups[1]) == 3 and len(groups[0]) <= 3 and groups[0] != "0"):
                if any(len(group) != 3 for group in groups[1:]):
                    raise CalcError(f"неясно число: {token}")
                return "".join(groups)
            return f"{groups[0]}.{groups[1]}"
    if not text.isdigit():
        raise CalcError(f"неясно число: {token}")
    return text


def format_number(value: Decimal | int | float, places: int = 2, unit: str = "") -> str:
    """83780 -> „83 780,00 €“: Bulgarian grouping and comma, rounded half up."""
    number = Decimal(str(value)) if not isinstance(value, Decimal) else value
    rounded = number.quantize(Decimal(10) ** -places, rounding=ROUND_HALF_UP) if places >= 0 else number
    text = f"{rounded:,.{max(places, 0)}f}".replace(",", " ").replace(".", ",")
    return f"{text}{unit}" if unit == "%" else f"{text} {unit}".rstrip()


# --------------------------------------------------------------------------- expressions

_OPERATORS = {
    ast.Add: lambda a, b: a + b,
    ast.Sub: lambda a, b: a - b,
    ast.Mult: lambda a, b: a * b,
    ast.Div: lambda a, b: a / b,
    ast.Mod: lambda a, b: a % b,
    ast.Pow: None,
}


def compute(expression: str) -> Decimal:
    """„(78 000 + 3%) * 2“ as an exact number. Names, calls, huge powers and anything else are refused."""
    value, percent = _compute(expression)
    return _CONTEXT.divide(value, Decimal(100)) if percent else value


def _compute(expression: str) -> tuple[Decimal, bool]:
    """The value and whether it is a percentage („3,5% + 1,2%“ is 4,7%, not 0,047)."""
    text = (expression or "").strip()
    if not text:
        raise CalcError("няма израз за смятане")
    if len(text) > MAX_EXPRESSION:
        raise CalcError("изразът е твърде дълъг")
    prepared = _prepare(text)
    try:
        tree = ast.parse(prepared, mode="eval")
    except (SyntaxError, ValueError) as exc:
        raise CalcError("не разчитам израза") from exc
    try:
        value = _evaluate(tree.body, prepared)
    except DivisionByZero as exc:
        raise CalcError("делене на нула") from exc
    except (Overflow, InvalidOperation) as exc:
        raise CalcError("числото е твърде голямо") from exc
    result = Decimal(value)
    # От 28 цифри нагоре закръглянето излиза извън точността и би изхвърлило сурова грешка вместо българска причина.
    if not result.is_finite() or result.adjusted() >= 28:
        raise CalcError("числото е твърде голямо")
    return result, isinstance(value, _Percent)


def _prepare(text: str) -> str:
    text = _TIMES.sub(" * ", text)
    for symbol, plain in _SYMBOLS.items():
        text = text.replace(symbol, plain)
    text = _NUMBER_TOKEN.sub(lambda match: _canonical(match.group(0)), text)
    return _PERCENT.sub(f" % {_PCT}", text)


def _evaluate(node: ast.AST, source: str) -> Decimal:
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)) and not isinstance(node.value, bool):
        literal = ast.get_source_segment(source, node) or str(node.value)
        if sum(char.isdigit() for char in literal) > MAX_DIGITS:
            raise CalcError("числото е твърде дълго")
        try:
            return _CONTEXT.create_decimal(literal)
        except InvalidOperation as exc:  # „1_000“, „0x10“: Python ги чете, но не са числа за сметка
            raise CalcError("не разчитам израза") from exc
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.UAdd, ast.USub)):
        value = _evaluate(node.operand, source)
        if isinstance(node.op, ast.USub):
            return _Percent(-value) if isinstance(value, _Percent) else -value
        return value
    if isinstance(node, ast.BinOp) and type(node.op) in _OPERATORS:
        if isinstance(node.op, ast.Mod) and isinstance(node.right, ast.Name) and node.right.id == _PCT:
            return _Percent(_evaluate(node.left, source))
        left, right = _evaluate(node.left, source), _evaluate(node.right, source)
        return _apply(node.op, left, right)
    if isinstance(node, (ast.Name, ast.Call, ast.Attribute, ast.Subscript)):
        raise CalcError("в израза може да има само числа и аритметични знаци")
    raise CalcError("не разчитам израза")


def _apply(op: ast.operator, left: Decimal, right: Decimal) -> Decimal:
    with_context = _CONTEXT
    if isinstance(right, _Percent) and not isinstance(left, _Percent):
        share = with_context.divide(Decimal(right), Decimal(100))
        if isinstance(op, ast.Add):
            return with_context.multiply(left, Decimal(1) + share)
        if isinstance(op, ast.Sub):
            return with_context.multiply(left, Decimal(1) - share)
        right = share
    elif isinstance(left, _Percent) and isinstance(right, _Percent) and isinstance(op, (ast.Add, ast.Sub)):
        return _Percent(_OPERATORS[type(op)](Decimal(left), Decimal(right)))
    elif isinstance(left, _Percent):
        left = with_context.divide(Decimal(left), Decimal(100))
    if isinstance(op, ast.Pow):
        if abs(right) > MAX_EXPONENT:
            raise CalcError("степента е твърде голяма")
        if left < 0 and right != right.to_integral_value():
            raise CalcError("отрицателно число не се степенува на дроб")
        return with_context.power(left, right)
    if isinstance(op, (ast.Div, ast.Mod)) and right == 0:
        raise CalcError("делене на нула")
    operation = _OPERATORS[type(op)]
    return with_context.create_decimal(operation(Decimal(left), Decimal(right)))


# --------------------------------------------------------------------------- formulas


def _money(value: Any, name: str) -> Decimal:
    number = parse_amount(value)
    if number is None:
        raise CalcError(f"{NAMES.get(name, name)} трябва да е число")
    if number < 0:
        raise CalcError(f"{NAMES.get(name, name)} не може да е отрицателно число")
    if number > Decimal(10) ** 12:
        raise CalcError(f"{NAMES.get(name, name)} е твърде голямо число")
    return number


def _cents(value: Decimal) -> Decimal:
    return value.quantize(_CENT, rounding=ROUND_HALF_UP)


def percent_of(percent: Any, amount: Any, unit: str = "€") -> Calculation:
    """3% of 78 000 is 2 340."""
    rate, base = _money(percent, "percent"), _money(amount, "amount")
    result = _cents(base * rate / 100)
    return Calculation(
        "percent_of",
        f"{format_number(rate, _places(rate), '%')} от {format_number(base, 2, unit)}",
        [f"{format_number(rate, _places(rate), '%')} от {format_number(base, 2, unit)} = {format_number(result, 2, unit)}"],
        result,
        unit,
    )


def commission(price: Any, commission_percent: Any, unit: str = "€", vat_percent: Any = None) -> Calculation:
    """The agency's fee on a price; „3% + ДДС“ adds the VAT on the fee as its own line."""
    base, rate = _money(price, "price"), _money(commission_percent, "commission_percent")
    fee = _cents(base * rate / 100)
    lines = [f"Цена: {format_number(base, 2, unit)}", f"Комисиона {format_number(rate, _places(rate), '%')}: {format_number(fee, 2, unit)}"]
    if vat_percent not in (None, ""):
        vat_rate = _money(vat_percent, "vat_percent")
        vat = _cents(fee * vat_rate / 100)
        fee += vat
        lines += [f"ДДС {format_number(vat_rate, _places(vat_rate), '%')}: {format_number(vat, 2, unit)}", f"Комисиона с ДДС: {format_number(fee, 2, unit)}"]
    return Calculation("commission", "Комисиона", lines, fee, unit)


def purchase_costs(price: Any, commission_percent: Any, tax_percent: Any, notary_fee: Any, unit: str = "€") -> Calculation:
    """What a buyer pays for a property in Bulgaria: price, the agency's commission, the local tax, notary and entry."""
    base = _money(price, "price")
    fee_rate, tax_rate = _money(commission_percent, "commission_percent"), _money(tax_percent, "tax_percent")
    notary = _money(notary_fee, "notary_fee")
    fee, tax = _cents(base * fee_rate / 100), _cents(base * tax_rate / 100)
    total = base + fee + tax + notary
    return Calculation(
        "purchase_costs",
        "Общи разходи при покупка",
        [
            f"Цена на имота: {format_number(base, 2, unit)}",
            f"Комисиона {format_number(fee_rate, _places(fee_rate), '%')}: {format_number(fee, 2, unit)}",
            f"Местен данък {format_number(tax_rate, _places(tax_rate), '%')}: {format_number(tax, 2, unit)}",
            f"Нотариус и вписване: {format_number(notary, 2, unit)}",
            f"Общо: {format_number(total, 2, unit)}",
        ],
        total,
        unit,
    )


def _annuity(principal: Decimal, annual_rate: Decimal, months: int) -> Decimal:
    if annual_rate == 0:
        return principal / months
    rate = annual_rate / 100 / 12
    factor = _CONTEXT.power(Decimal(1) + rate, Decimal(-months))
    return principal * rate / (Decimal(1) - factor)


def _months(value: Any) -> int:
    number = _money(value, "months")
    if number != number.to_integral_value() or number < 1 or number > 1200:
        raise CalcError("срокът трябва да е цяло число месеци до 1200")
    return int(number)


def loan_payment(principal: Any, annual_rate: Any, months: Any, unit: str = "€") -> Calculation:
    """The monthly annuity: 26 000 at 12% for 36 months is 863,57; with no interest it is the principal over the months."""
    amount, rate, term = _money(principal, "principal"), _money(annual_rate, "annual_rate"), _months(months)
    payment = _cents(_annuity(amount, rate, term))
    # Без лихва се връща само главницата; стотинката от закръглянето на вноската не е лихва.
    paid = amount if rate == 0 else payment * term
    return Calculation(
        "loan_payment",
        "Месечна вноска по кредит",
        [
            f"Кредит: {format_number(amount, 2, unit)}",
            f"Годишна лихва: {format_number(rate, _places(rate), '%')}",
            f"Срок: {term} месеца",
            f"Месечна вноска: {format_number(payment, 2, unit)}",
            f"Платено за целия срок: {format_number(paid, 2, unit)}",
            f"Платена лихва за срока: {format_number(paid - amount, 2, unit)}",
        ],
        payment,
        unit,
    )


def total_interest(principal: Any, annual_rate: Any, months: Any, unit: str = "€") -> Calculation:
    """All the interest over the life of an annuity loan."""
    amount, rate, term = _money(principal, "principal"), _money(annual_rate, "annual_rate"), _months(months)
    payment = _cents(_annuity(amount, rate, term))
    interest = Decimal(0) if rate == 0 else payment * term - amount
    return Calculation(
        "total_interest",
        "Лихва за целия срок",
        [
            f"Кредит: {format_number(amount, 2, unit)}",
            f"Годишна лихва: {format_number(rate, _places(rate), '%')}, срок {term} месеца",
            f"Месечна вноска: {format_number(payment, 2, unit)}",
            f"Платена лихва за срока: {format_number(interest, 2, unit)}",
        ],
        interest,
        unit,
    )


def net_from_gross(gross: Any, vat_percent: Any = 20, unit: str = "€") -> Calculation:
    """1 200 with VAT is 1 000 without it and 200 VAT."""
    amount, rate = _money(gross, "gross"), _money(vat_percent, "vat_percent")
    net = _cents(amount * 100 / (100 + rate))
    return Calculation(
        "net_from_gross",
        "Сума без ДДС",
        [
            f"С ДДС: {format_number(amount, 2, unit)}",
            f"ДДС {format_number(rate, _places(rate), '%')}: {format_number(amount - net, 2, unit)}",
            f"Без ДДС: {format_number(net, 2, unit)}",
        ],
        net,
        unit,
    )


def gross_from_net(net: Any, vat_percent: Any = 20, unit: str = "€") -> Calculation:
    """1 000 without VAT is 1 200 with it."""
    amount, rate = _money(net, "net"), _money(vat_percent, "vat_percent")
    vat = _cents(amount * rate / 100)
    return Calculation(
        "gross_from_net",
        "Сума с ДДС",
        [
            f"Без ДДС: {format_number(amount, 2, unit)}",
            f"ДДС {format_number(rate, _places(rate), '%')}: {format_number(vat, 2, unit)}",
            f"С ДДС: {format_number(amount + vat, 2, unit)}",
        ],
        amount + vat,
        unit,
    )


def price_per_sqm(price: Any, area: Any, unit: str = "€") -> Calculation:
    """78 000 for 65 kv.m is 1 200 per kv.m."""
    base, size = _money(price, "price"), _money(area, "area")
    if size == 0:
        raise CalcError("площта не може да е нула")
    per = _cents(base / size)
    return Calculation(
        "price_per_sqm",
        "Цена на кв.м",
        [
            f"Цена: {format_number(base, 2, unit)}",
            f"Площ: {format_number(size, _places(size), 'кв.м')}",
            f"Цена на кв.м: {format_number(per, 2, _per_sqm(unit))}",
        ],
        per,
        _per_sqm(unit),
    )


def rent_yield(price: Any, monthly_rent: Any, unit: str = "€") -> Calculation:
    """Gross yearly yield: 12 rents over the price."""
    base, rent = _money(price, "price"), _money(monthly_rent, "monthly_rent")
    if base == 0:
        raise CalcError("цената не може да е нула")
    yearly = rent * 12
    share = (yearly / base * 100).quantize(_CENT, rounding=ROUND_HALF_UP)
    return Calculation(
        "rent_yield",
        "Брутна годишна доходност",
        [
            f"Цена: {format_number(base, 2, unit)}",
            f"Наем на месец: {format_number(rent, 2, unit)}",
            f"Наем за година: {format_number(yearly, 2, unit)}",
            f"Брутна доходност: {format_number(share, 2, '%')} годишно",
        ],
        share,
        "%",
    )


def area_price(sqm_price: Any, area: Any, unit: str = "€") -> Calculation:
    """2 500 per kv.m for 65 kv.m is 162 500."""
    per, size = _money(sqm_price, "sqm_price"), _money(area, "area")
    total = _cents(per * size)
    return Calculation(
        "area_price",
        "Обща цена по площ",
        [
            f"Цена на кв.м: {format_number(per, 2, _per_sqm(unit))}",
            f"Площ: {format_number(size, _places(size), 'кв.м')}",
            f"Обща цена: {format_number(total, 2, unit)}",
        ],
        total,
        unit,
    )


def vat_amount(amount: Any, vat_percent: Any = 20, unit: str = "€") -> Calculation:
    """The VAT on 1 000 is 200."""
    base, rate = _money(amount, "amount"), _money(vat_percent, "vat_percent")
    vat = _cents(base * rate / 100)
    return Calculation(
        "vat_amount",
        "ДДС върху сума",
        [
            f"Сума без ДДС: {format_number(base, 2, unit)}",
            f"ДДС {format_number(rate, _places(rate), '%')}: {format_number(vat, 2, unit)}",
            f"С ДДС: {format_number(base + vat, 2, unit)}",
        ],
        vat,
        unit,
    )


def after_commission(price: Any, commission_percent: Any, unit: str = "€") -> Calculation:
    """What the seller keeps after the agency's fee."""
    base, rate = _money(price, "price"), _money(commission_percent, "commission_percent")
    fee = _cents(base * rate / 100)
    return Calculation(
        "after_commission",
        "Сума след комисиона",
        [
            f"Цена: {format_number(base, 2, unit)}",
            f"Комисиона {format_number(rate, _places(rate), '%')}: {format_number(fee, 2, unit)}",
            f"Остава: {format_number(base - fee, 2, unit)}",
        ],
        base - fee,
        unit,
    )


def _per_sqm(unit: str) -> str:
    """„€/кв.м“ with a currency, „на кв.м“ without one: the text named no currency, so none is claimed."""
    return f"{unit}/кв.м" if unit else "на кв.м"


def _places(value: Decimal) -> int:
    """„3%“, „2,5%“, „65 кв.м“: only the decimals a rate or an area really has, at most two."""
    exponent = value.normalize().as_tuple().exponent
    return max(0, min(-int(exponent), 2)) if isinstance(exponent, int) else 2


# --------------------------------------------------------------------------- the tool

FORMULAS: dict[str, tuple[Any, tuple[str, ...], tuple[str, ...]]] = {
    # operation: (function, required inputs, optional inputs)
    "expression": (None, ("expression",), ()),
    "percent_of": (percent_of, ("percent", "amount"), ()),
    "commission": (commission, ("price", "commission_percent"), ("vat_percent",)),
    "purchase_costs": (purchase_costs, ("price", "commission_percent", "tax_percent", "notary_fee"), ()),
    "loan_payment": (loan_payment, ("principal", "annual_rate", "months"), ()),
    "total_interest": (total_interest, ("principal", "annual_rate", "months"), ()),
    "net_from_gross": (net_from_gross, ("gross",), ("vat_percent",)),
    "gross_from_net": (gross_from_net, ("net",), ("vat_percent",)),
    "price_per_sqm": (price_per_sqm, ("price", "area"), ()),
    "area_price": (area_price, ("sqm_price", "area"), ()),
    "rent_yield": (rent_yield, ("price", "monthly_rent"), ()),
    "vat_amount": (vat_amount, ("amount",), ("vat_percent",)),
    "after_commission": (after_commission, ("price", "commission_percent"), ()),
}
_ALIASES = {"percent": "commission_percent", "rate": "annual_rate", "fee": "notary_fee", "rent": "monthly_rent", "term": "months"}


def missing(values: dict[str, Any], required: tuple[str, ...] | list[str]) -> list[str]:
    """The Bulgarian names of the inputs that are still empty, in the order they are needed."""
    return [NAMES.get(key, key) for key in required if values.get(key) in (None, "")]


def run_calculation(operation: str, arguments: dict[str, Any]) -> dict[str, Any]:
    """The local tool: a formula by name with its inputs. Raises CalcError naming what is wrong or missing."""
    name = str(operation or "").strip().lower()
    if name not in FORMULAS:
        raise CalcError(f"непозната сметка: {name or 'без име'}. Възможни: {', '.join(TITLES.values())}")
    function, required, optional = FORMULAS[name]
    values = {str(key): value for key, value in (arguments or {}).items()}
    for alias, real in _ALIASES.items():
        if alias in values and real in required and values.get(real) in (None, ""):
            values[real] = values[alias]
    if name == "percent_of" and values.get("percent") in (None, "") and values.get("commission_percent") not in (None, ""):
        values["percent"] = values["commission_percent"]
    absent = missing(values, required)
    if absent:
        raise CalcError(f"за сметката липсва: {', '.join(absent)}")
    # Без подаден unit сметката е в евро; подадено празно значи, че текстът не е казал валута и никоя не се твърди.
    unit = "€" if values.get("unit") is None else str(values["unit"])
    if name == "expression":
        expression = str(values["expression"])
        result, percent = _compute(expression)
        places = _result_places(result)
        calculation = Calculation("expression", "Сметка", [f"{expression.strip()} = {format_number(result, places, '%' if percent else '')}"], result, "%" if percent else "")
        calculation.places = places
        return calculation.as_dict()
    inputs = {key: values[key] for key in (*required, *optional) if values.get(key) not in (None, "")}
    return function(**inputs, unit=unit).as_dict()


def _result_places(value: Decimal) -> int:
    """As many decimals as the result has, up to six: 7/2 is „3,5“, 100/3 is „33,333333“."""
    exponent = value.normalize().as_tuple().exponent
    return max(0, min(-int(exponent), 6)) if isinstance(exponent, int) else 2
