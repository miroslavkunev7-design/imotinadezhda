"""Read „Каква е вноската за кредит 26 000 при 12% за 36 месеца?“ with the local model, check it in code, let the calculator answer.

The regexes are only a gate: a digit, a word about a sum and a question that asks for a figure, or an order. When the
gate opens, the model reads the message into a small JSON (which formula, which numbers). The code accepts only the
formulas it knows and only when the message asks for that kind of sum; every number must stand in the message next to
its meaning (its unit or its label word), an expression must be the one the person wrote; the code does every sum
itself. A shut gate, a „none“ or a JSON that does not check out means silence: the chat answers as if this module did
not exist. Nothing the model returns can raise: the whole check runs inside the same guard as the call.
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
# Толкова чака четенето на числата; бавен модел не бива да задържа отговора минути, въпросът отива при обикновения отговор.
READ_SECONDS = 40.0
# Сума в агенцията няма повече цифри; по-дълго число от модела е грешка, не стойност.
MAX_INPUT_DIGITS = 15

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
    '{"operation": "...", "parameters": {...}}\n'
    "operation: expression (expression: изразът точно както е написан, с + - * / и скоби) | percent_of (percent, amount) | "
    "commission (price, commission_percent) | purchase_costs (price, commission_percent, tax_percent, notary_fee) | "
    "loan_payment, total_interest (principal, annual_rate, years или months) | net_from_gross (gross, vat_percent) | "
    "gross_from_net (net, vat_percent) | price_per_sqm (price, area) | area_price (sqm_price, area) | "
    "rent_yield (price, monthly_rent) | none.\n"
    "parameters: само тези ключове и currency (EUR, BGN, USD); числата точно както са в текста, без единици; "
    "години в years, месеци в months; null за всичко неказано или с два варианта. Не предполагай и не смятай нищо сам.\n"
    "none: въпрос „ли“, избор или съвет за банки и оферти, минало или вече сметнато, описание на имот, "
    "срок, документи, правила, пазарни цени."
)

_PERCENT_INPUTS = {"commission_percent", "tax_percent", "annual_rate", "vat_percent", "percent"}
_MONEY_INPUTS = {"amount", "price", "notary_fee", "principal", "gross", "net", "sqm_price", "monthly_rent"}
# Видът на всяко число: процент, пари, площ, години или месеци. Число с друг вид до себе си не влиза в този ред.
_KIND: dict[str, str] = {
    **{key: "percent" for key in _PERCENT_INPUTS},
    **{key: "money" for key in _MONEY_INPUTS},
    "area": "area",
    "years": "years",
    "months": "months",
}
_NUMBER_KEYS = set(_KIND)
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
# Думи, с които човек пита за число: „колко“, „каква е“, „какво прави“, „сметката“.
_ASKS_FIGURE = re.compile(r"колко|как(?:ва|ъв|во)\s+(?:е|ще|би|прави|излиза|става|струва)|сметни|изчисли|пресметни|сметк", re.IGNORECASE)
# Въпрос „ли“ иска да или не, не число.
_YES_NO = re.compile(r"\b(?:ли|нали)\b", re.IGNORECASE)
# „А при 3,5%?“, „И за 25 години?“: кратко продължение на предишния въпрос за сметка.
_FOLLOW_UP = re.compile(r"^(?:а|и|ами|или)\b", re.IGNORECASE)
FOLLOW_UP_CHARS = 60

# --------------------------------------------------------------------------- grounding

_NUMBER = r"\d(?:[\d \u00a0\u202f.,']*\d)?"
_TOKEN = re.compile(rf"(?<![\w.,+])(?P<number>{_NUMBER})(?!\d|[.,]\d)")
_GROUPED = re.compile(r"(?<![\d.,])\d{1,3}(?:[ \u00a0\u202f'.]\d{3})+(?:,\d+)?(?![\d.,])")
_DECIMAL = re.compile(r"(?<![\d.,])\d+(?:[.,]\d+)?(?![\d.,])")
# „80 хил.“, „26к“, „26k“: хиляди.
_THOUSANDS = re.compile(r"\s*(?:хил(?:яди|\.)?|k|к)(?![а-яa-z])", re.IGNORECASE)
# Телефон, ЕГН, номер на обява: число, което никога не е сума.
_ID_BEFORE = re.compile(r"(?:№|\bтел\.?|\bЕГН|\+359|\bномер)\s*[:.]?\s*$", re.IGNORECASE)
# Какво стои непосредствено след числото и казва вида му: „3%“, „78 000 евро“, „65 кв.м“, „20 години“, „36 месеца“.
_SUFFIX = re.compile(
    r"\s*(?:(?P<percent>%|процент\w*|на\s+сто\b)"
    r"|(?P<money>€|\$|евро\b|лв\.?|лева\b|долар\w*|eur\b|bgn\b|usd\b)"
    r"|(?P<area>кв\.?\s?м\.?|кв\b|м2|m2|квадрат\w*)"
    r"|(?P<years>год\w*|г\.|г\b)"
    r"|(?P<months>мес\w*))",
    re.IGNORECASE,
)
# Дотук стига думата-етикет: до препинателен знак, друго число, „%“ или съюз.
_STOP = re.compile(r"[,;?!:()\n%\d]|\.(?=\s|$)|\b(?:и|или|а|но|ама)\b", re.IGNORECASE)
_ZERO_RATE = re.compile(r"без\s+лихв|безлихвен|нулева\s+лихв", re.IGNORECASE)

_EXPRESSION = re.compile(r"^[\d\s.,%+\-*/()^×·÷:−–—'хХxX]+$")
_OPERATOR_BETWEEN = re.compile(r"[\d%)]\s*(?:\*\*|[+\-*/^×·÷:−–—хХxX])\s*[\d(]")
# „14:30“ е час, „19.12.2026“ е дата, не делене.
_CLOCK = re.compile(r"\d{1,2}:\d{2}")
_DATE = re.compile(r"\d{1,2}[./]\d{1,2}[./]\d{2,4}")
# Еднакъв запис на знаците, за да се сравни изразът на модела с написаното от човека.
_SAME_SIGNS = {"×": "*", "·": "*", "∙": "*", "х": "*", "Х": "*", "x": "*", "X": "*", "÷": "/", ":": "/", "−": "-", "–": "-", "—": "-", "^": "**", "'": ""}
# Знак или цифра, залепени за израза в текста, значат, че моделът е взел само част от него.
_GLUE = set("0123456789.,%+-*/()")


@dataclass(frozen=True)
class _Cue:
    """Where the label word of an input may stand: `before` words before the number, `after` words after its unit."""

    label: re.Pattern[str] | None
    required: bool = False
    before: int = 3
    after: int = 1


# Етикетът на всяко число. Задължителен е там, където две суми или два процента в едно изречение могат да се разменят.
_CUES: dict[str, _Cue] = {
    "percent": _Cue(re.compile(r"процент|на сто", re.IGNORECASE), after=3),
    "commission_percent": _Cue(re.compile(r"комисион", re.IGNORECASE), required=True, after=3),
    "tax_percent": _Cue(re.compile(r"данък|такс", re.IGNORECASE), required=True, after=3),
    "vat_percent": _Cue(re.compile(r"ддс|ставк", re.IGNORECASE), required=True, after=3),
    "annual_rate": _Cue(re.compile(r"лихв|процент|годишн", re.IGNORECASE), after=3),
    "amount": _Cue(re.compile(r"\b(?:от|върху|на)\b|сума|стойност|цена", re.IGNORECASE)),
    "price": _Cue(re.compile(r"цена|имот|апартамент|къща|жилищ|парцел|офис|гараж|магазин|обект|струва|покупк|продаж|стойност|оферт|\bза\b", re.IGNORECASE)),
    "principal": _Cue(re.compile(r"кредит|заем|ипотек|главниц|сума|\bза\b", re.IGNORECASE)),
    "notary_fee": _Cue(re.compile(r"нотариус|нотариал|вписван|такс", re.IGNORECASE), required=True, after=3),
    "gross": _Cue(re.compile(r"ддс|сума|цена|стойност|наем|комисион|хонорар|такс|фактур", re.IGNORECASE), after=3),
    "net": _Cue(re.compile(r"ддс|сума|цена|стойност|наем|комисион|хонорар|такс|фактур", re.IGNORECASE), after=3),
    "sqm_price": _Cue(re.compile(r"кв|м2|m2|квадрат", re.IGNORECASE), required=True, after=3),
    "monthly_rent": _Cue(re.compile(r"наем|месеч", re.IGNORECASE), required=True),
    "area": _Cue(re.compile(r"площ|квадратур", re.IGNORECASE), after=0),
    "years": _Cue(None),
    "months": _Cue(None),
}
# Думите, без които сметката не е тази: вноска без дума за кредит или ДДС без „ДДС“ е прочит на модела, не въпрос на човека.
_FITS: dict[str, re.Pattern[str]] = {
    "percent_of": re.compile(r"%|процент|на сто", re.IGNORECASE),
    "commission": re.compile(r"комисион", re.IGNORECASE),
    "purchase_costs": re.compile(r"комисион|данък|нотариус|нотариал|разход|покупк", re.IGNORECASE),
    "loan_payment": re.compile(r"вноск|кредит|заем|ипотек", re.IGNORECASE),
    "total_interest": re.compile(r"лихв|кредит|заем|ипотек", re.IGNORECASE),
    "net_from_gross": re.compile(r"ддс", re.IGNORECASE),
    "gross_from_net": re.compile(r"ддс", re.IGNORECASE),
    "price_per_sqm": re.compile(r"кв|м2|m2|квадрат", re.IGNORECASE),
    "area_price": re.compile(r"кв|м2|m2|квадрат", re.IGNORECASE),
    "rent_yield": re.compile(r"наем|доходност", re.IGNORECASE),
}

Span = tuple[int, int]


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


def calc_gate(message: str, previous: str = "") -> str:
    """The head of the message when it may ask for a sum, else ''.

    Needed: a digit, a word about a sum, and either an order („сметни“) or a „?“ with a word that asks for a figure
    („колко“, „каква е“) and no „ли“; a short „А при 3,5%?“ borrows the asking word from the previous message when
    that one passed the gate. Every open gate costs one local-model call (seconds on Gemma 4) before the ordinary
    reply, so a bare digit, a verb like „струва“ alone or a „ли“ question must not open it: on a battery of 49 agency
    messages this gate opens for all 7 sums and for 9 of the 42 others.
    """
    text = " ".join(_head(message or "", MAX_CHARS).split())
    if not text or not re.search(r"\d", text) or not _GATE_WORD.search(text):
        return ""
    if _IMPERATIVE.search(text):
        return text
    if "?" not in text or _YES_NO.search(text):
        return ""
    if _ASKS_FIGURE.search(text):
        return text
    if previous and len(text) <= FOLLOW_UP_CHARS and _FOLLOW_UP.match(text) and calc_gate(previous):
        return text
    return ""


async def read_calc_request(llm: Any, message: str, model: str | None = None, previous: str = "") -> CalcRequest | None:
    """One short model call that reads the message into JSON; the code then checks every piece of it. Never raises."""
    text = calc_gate(message, previous)
    if not text:
        return None
    material = _material(text, previous)
    prompt = [{"role": "system", "content": CALC_PROMPT}, {"role": "user", "content": material}]
    try:
        parsed = await asyncio.wait_for(ask_json(llm, prompt, model, num_predict=NUM_PREDICT), READ_SECONDS)
        # Проверката е в същия пазач като повикването: каквото и да върне моделът, грешка не стига до човека.
        return calc_request(parsed, material)
    except Exception:  # noqa: BLE001 - без прочетени числа въпросът отива при обикновения отговор
        log.warning("числата не се прочетоха от модела", exc_info=True)
        return None


def calc_request(parsed: Any, material: str) -> CalcRequest | None:
    """The model's JSON checked in code: a known formula the message asks for, numbers that stand next to their meaning."""
    if not isinstance(parsed, dict):
        return None
    operation = parsed.get("operation")
    if not isinstance(operation, str) or operation.strip().lower() not in OPERATIONS:
        return None
    operation = operation.strip().lower()
    raw = parsed.get("parameters")
    if not isinstance(raw, dict):
        return None
    fit = _FITS.get(operation)
    if fit is not None and not fit.search(material):
        return None
    found = _numbers(material)
    if operation == "expression":
        expression = _expression(raw.get("expression"), material, found)
        return CalcRequest("expression", {"expression": expression}, []) if expression else None
    values: dict[str, Decimal] = {}
    written: list[str] = []
    used: list[Span] = []
    invented = False
    for key, value in raw.items():
        if key not in _NUMBER_KEYS or value is None:
            continue
        number = _clean(key, value)
        if number == 0 and key == "annual_rate" and _ZERO_RATE.search(material):
            values[key] = number
            continue
        hit = _ground(key, number, material, found, used) if number is not None else None
        if hit is None:
            # Число, което го няма в текста до смисъла си, е измислено, сметнато или разместено от модела: пада, а с него и правото да се пита.
            invented = True
            continue
        span, kind, suffix = hit
        used.append(span)
        if key == "months" and kind == "years":
            # Моделът е записал годините в месеците: текстът казва „години“, кодът ги умножава.
            key = "years"
        if kind == "money":
            written.append(suffix)
        values[key] = number
    # Годините са в текста, месеците ги смята кодът.
    if "months" not in values and "years" in values:
        values["months"] = values["years"] * 12
    _function, required, optional = FORMULAS[operation]
    arguments: dict[str, Any] = {key: format(values[key].normalize(), "f") for key in (*required, *optional) if key in values}
    arguments["unit"] = _unit(raw.get("currency"), material, written)
    absent = missing(arguments, required)
    if absent and (invented or not _ASKS_FIGURE.search(material) or _YES_NO.search(material)):
        # Пита се за липсващо само когато човекът наистина иска число; съвет или въпрос „ли“ не е повод за разпит.
        return None
    return CalcRequest(operation, arguments, absent)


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


def _clean(key: str, value: Any) -> Decimal | None:
    """The model's value as a number fit for this input: no bools, lists, NaN, huge numbers or rates above 100."""
    if isinstance(value, (bool, dict, list, tuple, set)):
        return None
    number = parse_amount(value)
    if number is None or not number.is_finite() or number < 0:
        return None
    if number.adjusted() >= MAX_INPUT_DIGITS or len(number.as_tuple().digits) > 2 * MAX_INPUT_DIGITS:
        return None
    if key in _PERCENT_INPUTS and number > 100:
        return None
    if key == "years" and number > 100:
        return None
    return number


def _numbers(text: str) -> dict[Decimal, list[Span]]:
    """Every number written in the text and where it stands: „80 000“, „80000“, „80.000“, „80 хил.“, „3%“.

    Phone numbers, EGN, listing numbers and the digits inside a bigger number are not numbers of a sum.
    """
    found: dict[Decimal, list[Span]] = {}
    taken: list[Span] = []
    for pattern in (_TOKEN, _GROUPED, _DECIMAL):
        for match in pattern.finditer(text):
            start, end = match.span()
            if pattern is not _TOKEN and any(s <= start and end <= e for s, e in taken):
                continue
            raw = match.group(0)
            if _is_an_id(raw, text, start):
                if pattern is _TOKEN:
                    taken.append((start, end))
                continue
            value = parse_amount(raw)
            if value is None and pattern is _DECIMAL:
                try:
                    value = Decimal(raw.replace(",", "."))
                except ArithmeticError:
                    value = None
            if value is None:
                continue
            if pattern is _TOKEN:
                taken.append((start, end))
            thousands = _THOUSANDS.match(text, end)
            if thousands:
                found.setdefault(value * 1000, []).append((start, thousands.end()))
            else:
                found.setdefault(value, []).append((start, end))
    return found


def _is_an_id(raw: str, text: str, start: int) -> bool:
    """„0888 123 456“, „8001011234“, „№ 12345“, „тел. 02 987 6543“: an identifier, never an amount."""
    if len(raw) > 1 and raw[0] == "0" and raw[1].isdigit():
        return True
    if raw.isdigit() and len(raw) >= 9:
        return True
    return bool(_ID_BEFORE.search(text[max(0, start - 12) : start]))


def _before(text: str, start: int, words: int) -> str:
    """The last `words` words before the number, within the same clause."""
    segment = _STOP.split(text[max(0, start - 80) : start])[-1]
    return " ".join(segment.split()[-words:]) if words else ""


def _after(text: str, end: int, words: int) -> str:
    """The first `words` words after the number and its unit, within the same clause."""
    segment = text[end : end + 80]
    stop = _STOP.search(segment)
    if stop:
        segment = segment[: stop.start()]
    return " ".join(segment.split()[:words]) if words else ""


def _ground(key: str, value: Decimal, text: str, found: dict[Decimal, list[Span]], used: list[Span]) -> tuple[Span, str | None, str] | None:
    """The place where `value` stands next to the meaning of `key`: its span, the kind of its suffix and the suffix text.

    A number is accepted for an input only when the unit after it is of the input's kind („%“ for a rate, „евро“ for a
    sum, „кв.м“ for an area, „години“ or „месеца“ for a term) or, with no unit, when the label word stands within a
    few words of it („кредит“, „наем“, „комисиона“). Some labels are required even with a unit, so that two sums in
    one sentence cannot be swapped. Each place serves one input.
    """
    kind, cue = _KIND[key], _CUES[key]
    for span in found.get(value, ()):
        start, end = span
        if any(s < end and start < e for s, e in used):
            continue
        suffix = _SUFFIX.match(text, end)
        suffix_kind = next((name for name, hit in suffix.groupdict().items() if hit), None) if suffix else None
        if key == "months" and suffix_kind == "years":
            return span, "years", ""
        if suffix_kind not in (None, kind):
            continue
        if kind in ("years", "months") and suffix_kind is None:
            continue
        tail = suffix.end() if suffix else end
        labelled = cue.label is not None and bool(cue.label.search(_before(text, start, cue.before)) or cue.label.search(_after(text, tail, cue.after)))
        if (cue.required or suffix_kind is None) and not labelled:
            continue
        return span, suffix_kind, (suffix.group(0).strip() if suffix else "")
    return None


def _compact(text: str) -> str:
    """The signs written one way and no spaces, so that „3 х 4“ and „3*4“ compare equal."""
    for sign, plain in _SAME_SIGNS.items():
        text = text.replace(sign, plain)
    return re.sub(r"\s+", "", text)


def _expression(value: Any, material: str, found: dict[Decimal, list[Span]]) -> str:
    """An expression the person really wrote: the same numbers and signs in the same order, whole, not a part of it."""
    if not isinstance(value, str):
        return ""
    body = " ".join(value.split()).strip().rstrip("?=").strip()
    if not body or len(body) > MAX_EXPRESSION or not _EXPRESSION.fullmatch(body) or not _OPERATOR_BETWEEN.search(body):
        return ""
    if _CLOCK.search(body) or _DATE.search(body):
        return ""
    numbers = set(_numbers(body))
    if not numbers or not numbers <= set(found):
        return ""
    compact, text = _compact(body), _compact(material)
    for match in re.finditer(re.escape(compact), text):
        before = text[match.start() - 1] if match.start() else ""
        after = text[match.end()] if match.end() < len(text) else ""
        if before not in _GLUE and after not in _GLUE:
            return body
    return ""


def _unit(currency: Any, text: str, written: list[str]) -> str:
    """The currency written next to the sum taken; else the one the model names when the text holds it; else the only one written; else none."""
    for suffix in written:
        for unit, pattern in _CURRENCIES.values():
            if pattern.search(suffix):
                return unit
    present = [unit for unit, pattern in _CURRENCIES.values() if pattern.search(text)]
    if isinstance(currency, str) and currency.strip().upper() in _CURRENCIES:
        unit, pattern = _CURRENCIES[currency.strip().upper()]
        if pattern.search(text):
            return unit
    return present[0] if len(present) == 1 else ""
