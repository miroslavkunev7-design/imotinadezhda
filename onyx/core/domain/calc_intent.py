"""Recognise „Каква е вноската за кредит 26 000 при 12% за 36 месеца?“, so the calculator answers instead of a guess.

The question names the formula, the numbers in it are the inputs. What is not in the message is not assumed:
the chat asks for it. Anything that is not clearly a question about a sum is left to the normal answer, and so is
every message that allows two readings: Onyx prefers silence to a false alarm, the model can still call the tool.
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
_UNIT = (
    r"%|процента|на сто|евро|€|eur\b|лв\.?|лева|bgn\b|\$|долара|usd\b|хил(?:яди|\.)?|k\b|к\b"
    r"|кв\.?\s?м\b|м2|м²|квадрат\w*|месец\w*|мес\.|годин\w*|г\."
)
# „+359 …“ е телефон, не число; „26k“ и „65кв.м“ са число с мерна единица, а „320d“ е модел, не число.
_TOKEN = re.compile(
    rf"(?<![\w.,+])(?P<number>{_NUMBER})(?!\d|[.,]\d)(?:(?={_UNIT})|(?!\w))\s*(?P<unit>{_UNIT})?",
    re.IGNORECASE,
)
# Номер на обява, ЕГН, телефон или код пред числото: това е идентификатор, не сума.
_ID_BEFORE = re.compile(
    r"(?:№|#|\bномер\w*|\bобява|\bоферта|\bреф\.?|\bid|\bегн|\bтел\.?|\bтелефон\w*|\bбулстат|\biban|\bкод|\bпин|\bул\.?|\bбул\.?|\bбл\.?|\bап\.?|\bет\.?)\s*:?\s*$",
    re.IGNORECASE,
)
_PERCENT_UNITS = {"%", "процента", "на сто"}
_SCALE_UNITS = {"хил", "хиляди", "хил.", "k", "к"}
_AREA_UNITS = re.compile(r"кв|м2|м²|квадрат", re.IGNORECASE)
_MONTH_UNITS = re.compile(r"месец|мес\.", re.IGNORECASE)
_YEAR_UNITS = re.compile(r"годин|г\.", re.IGNORECASE)
_LEVA = re.compile(r"\bлв\.?|\bлева\b|\bbgn\b", re.IGNORECASE)
_DOLLARS = re.compile(r"\$|\bдолар\w*|\busd\b", re.IGNORECASE)
# „3 етаж“, „2 стаи“, „3 апартамента“: брой, не сума.
_COUNT_WORDS = re.compile(
    r"\s*(?:ста[яи]|спал\w*|етаж\w*|бан[яи]|деца|души|човека|бро[йя]|апартамент\w*|имот\w*|къщ\w*|гараж\w*|офис\w*|парцел\w*|магазин\w*|оферт\w*|обяв\w*)\b",
    re.IGNORECASE,
)
_UNIT_KINDS = {"percent", "money", "area", "months", "years"}
_AMOUNT_KINDS = {"money", "plain"}

# Въпрос за сметка казва изрично какво да се сметне; само „?“ не стига.
_ASK = re.compile(
    r"\bколко\b|\bсметни\b|\bизчисли\b|\bпресметни\b|\bструва\w*\b|\bизлиза\b|\bизлезе\b|=|"
    r"\bкак(?:ва|ъв|во)\b[^.?!;]{0,30}?\b(?:вноск|лихв|комисион|данък|доходност|цен|сум|ддс|разход)\w*",
    re.IGNORECASE,
)
# Текст за писане или превод, въпрос „ли“, избор „кой/коя“, разговор за банки, съвет или условията на агенцията не са сметка.
_OTHER_TOPIC = re.compile(
    r"\bнапиши\b|\bсъстави\b|\bпреведи\b|\bизготви\b|\bредактирай\b|\bобява\w*\b|\bдоговор\w*\b|\bимейл\w*\b|\bписмо\b"
    r"|\bли\b|\bко[йяе]\b|\bкои\b|\bбанк\w*|\bдава\b|\bдават\b|\bпредлага\w*|\bмисли\w*|\bсъвет\w*|\bпрепоръч\w*|\bпредлож\w*|да\s+прав\w*"
    r"|\bви\b|\bваш\w*",
    re.IGNORECASE,
)
_LEAD = re.compile(r"^\s*(?:колко\s+(?:е|са|прави|правят|става|излиза)|сметни(?:\s+ми)?|изчисли(?:\s+ми)?|пресметни(?:\s+ми)?)\s*:?\s*", re.IGNORECASE)
_EXPRESSION = re.compile(r"^[\d\s.,%+\-*/()^×·÷:−–—'хХ]+$")
_OPERATOR_BETWEEN = re.compile(r"[\d%)]\s*(?:\*\*|[+\-*/^×·÷:−–—хХ])\s*[\d(]")
_CLOCK = re.compile(r"\d{1,2}:\d{2}")
_DATE = re.compile(r"\d{1,2}[./]\d{1,2}[./]\d{2,4}")

# Кредит: думата за заема и величината, която се пита (вноска, месечно, лихва общо). „Каква е лихвата“ пита за условия.
_LOAN_WORDS = re.compile(r"\bвноск\w*|\bкредит\w*|\bипотек\w*|\bзаем\w*|\bглавниц\w*", re.IGNORECASE)
_INTEREST_TOTAL = re.compile(r"колко\s+лихва|общо\s+лихва|лихва\w*\s+общо|надплат\w*|цялата\s+лихва|общата\s+лихва|лихва\w*\s+за\s+целия", re.IGNORECASE)
_LOAN_ASKED = re.compile(rf"\bвноск\w*|\bмесечн\w*|на\s+месец|{_INTEREST_TOTAL.pattern}", re.IGNORECASE)
_PURCHASE = re.compile(r"струва\s+общо|излиза\s+общо|\bобщо\b|\bвсичко\b|крайна\w*\s+цена|всички\s+разходи|\bразходи\w*", re.IGNORECASE)
# Истинските части на покупката; само „такса“ не е.
_PURCHASE_PARTS = re.compile(r"комисион\w*|данък\w*|нотариу\w*|нотариал\w*|вписван\w*", re.IGNORECASE)
_PROPERTY = re.compile(r"имот\w*|апартамент\w*|къща\w*|гараж\w*|парцел\w*|офис\w*|магазин\w*|жилищ\w*|покупк\w*", re.IGNORECASE)
_COMMISSION = re.compile(r"комисион\w*", re.IGNORECASE)
_REMAINS = re.compile(r"ще\s+получ\w*|\bчисто\b|\bостава\w*|\bостан\w*|\bнето\b", re.IGNORECASE)
# Цена на кв.м се пита с фразата „на кв.м“; само „65 кв.м“ описва имота.
_SQM = re.compile(r"на\s+кв|за\s+кв|на\s+квадрат|цена\w*\s+(?:на|за)\s+кв", re.IGNORECASE)
# „2 500 евро на кв.м“, „1 200 евро/кв.м“, „50 кв.м по 1 200“: единична цена, не обща.
_UNIT_PRICE = re.compile(rf"{_NUMBER}\s*(?:евро|€|лв\.?|лева)?\s*(?:на|за|/)\s*(?:кв|м2|м²|квадрат)", re.IGNORECASE)
_BY_PRICE = re.compile(rf"\bпо\s+{_NUMBER}", re.IGNORECASE)
_YIELD = re.compile(r"доходност\w*|възвръщаемост\w*", re.IGNORECASE)
_VAT = re.compile(r"\bддс\b", re.IGNORECASE)
_NET = re.compile(r"без\s+ддс|\bнето\b|чист\w*\s+(?:цена|сума)", re.IGNORECASE)
_GROSS = re.compile(r"с\s+ддс|включ\w*|\bбруто\b|крайна\w*|общо", re.IGNORECASE)
# Сметка с ДДС има фраза за сумата; регистрация, номер, оборот или праг са въпроси за правилата.
_VAT_SUM = re.compile(r"\bс\s+ддс|\bбез\s+ддс|начисл\w*\s+ддс", re.IGNORECASE)
# „ДДС-то“, „ДДС върху“, „колко е ДДС“: пита се самият данък, не сумата с него.
_VAT_ITSELF = re.compile(rf"ддс-?то\b|ддс\s+върху|колко\s+(?:е|са|прави|става|излиза)\s+(?:{_NUMBER}\s*%\s+)?ддс\b", re.IGNORECASE)
# Ставката на ДДС е процентът плътно до думата: „20% ДДС“, „ДДС 9%“, „ДДС от 9%“.
_VAT_RATE_BEFORE = re.compile(r"ддс\s*(?:от|по|при)?\s*$", re.IGNORECASE)
_VAT_RATE_AFTER = re.compile(r"\s*(?:%|процента|на сто)\s*ддс\b", re.IGNORECASE)
_VAT_OTHER = re.compile(r"регистрац\w*|\bномер\w*|оборот\w*|\bпраг\w*", re.IGNORECASE)
_VAT_PHRASE = re.compile(r"\b(?:с|без)\s+ддс", re.IGNORECASE)
_ASK_LEAD_END = re.compile(r"(?:колко|каква|какво|какъв|сметни|изчисли|пресметни)(?:\s+(?:ми|е|са|става|прави|излиза|ще\s+\w+))*\s*$", re.IGNORECASE)
_PERCENT_OF = re.compile(r"(?:%|процента|на сто)\s+(?:от|на)\b", re.IGNORECASE)
_NO_INTEREST = re.compile(r"без\s+лихв\w*|безлихвен\w*|нулева\s+лихва", re.IGNORECASE)
# Процент до тези думи не е лихва.
_NOT_RATE = re.compile(r"самоучасти\w*|първоначал\w*\s+вноск\w*|такс\w*|комисион\w*", re.IGNORECASE)
# Над толкова процента не е годишна лихва („100% сигурно“).
_MAX_RATE = Decimal(50)

# Думата до числото казва кой вход е то.
_LABELS: dict[str, re.Pattern[str]] = {
    "commission_percent": re.compile(r"комисион\w*", re.IGNORECASE),
    "tax_percent": re.compile(r"данък\w*|такс\w*\s+(?:за\s+)?(?:прехвърлян\w*|придобиван\w*)|общин\w*", re.IGNORECASE),
    "notary_fee": re.compile(r"нотариу\w*|нотариал\w*|вписван\w*", re.IGNORECASE),
    "annual_rate": re.compile(r"лихв\w*|глп\b|гпр\b", re.IGNORECASE),
    "principal": re.compile(r"кредит\w*|заем\w*|ипотек\w*|главниц\w*", re.IGNORECASE),
    "monthly_rent": re.compile(r"наем\w*", re.IGNORECASE),
    "area": re.compile(r"площ\w*", re.IGNORECASE),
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
    text = " ".join(_head(message or "").split())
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


def _head(message: str) -> str:
    """The first MAX_CHARS, cut at a space so that a number is never split („78 000“ -> „78 0“)."""
    if len(message) <= MAX_CHARS:
        return message
    head = message[:MAX_CHARS]
    return head[: head.rfind(" ")] if " " in head else head


def _as_expression(text: str) -> str:
    body = _LEAD.sub("", text).strip().rstrip("?=").strip()
    if not body or not _EXPRESSION.fullmatch(body) or not re.search(r"\d", body):
        return ""
    # „12:30“ е час, „19.12.2026“ е дата, не делене.
    if _CLOCK.fullmatch(body) or _DATE.fullmatch(body):
        return ""
    # Телефон или дата не са израз: трябва знак между две числа.
    return body if _OPERATOR_BETWEEN.search(body) else ""


def _worth_a_sum(tokens: list[_Token]) -> bool:
    """A sum has an amount of at least 100 and either a unit somewhere or a bare amount of at least 1 000.

    „Кои са 3-те най-добри банки за кредит?“, „документи за кредит през 2026“ and „ул. Витоша 15“ have neither.
    """
    amounts = [token for token in tokens if token.kind in _AMOUNT_KINDS]
    if not any(token.value >= 100 for token in amounts):
        return False
    return any(token.kind in _UNIT_KINDS for token in tokens) or any(token.kind == "plain" and token.value >= _PLAIN_FLOOR for token in amounts)


def _operation(text: str, tokens: list[_Token]) -> str:
    """The formula the message clearly asks for; '' whenever two readings are possible."""
    if _YIELD.search(text):
        return "rent_yield"
    if _LOAN_WORDS.search(text) and _LOAN_ASKED.search(text):
        return "total_interest" if _INTEREST_TOTAL.search(text) and not re.search(r"вноск", text, re.IGNORECASE) else "loan_payment"
    if _UNIT_PRICE.search(text) or _BY_PRICE.search(text):
        return _area_price(text, tokens)
    if _purchase(text, tokens):
        return "purchase_costs"
    if _SQM.search(text):
        return "price_per_sqm"
    if _VAT.search(text):
        return _vat_operation(text, tokens)
    # „общо“ до комисиона или процент пита за сбор, не за дела: тази сметка остава за модела.
    if _COMMISSION.search(text):
        return "" if _PURCHASE.search(text) else "after_commission" if _REMAINS.search(text) else "commission"
    if _PERCENT_OF.search(text):
        return "" if _PURCHASE.search(text) else "percent_of"
    return ""


def _area_price(text: str, tokens: list[_Token]) -> str:
    """„2 500 евро на кв.м за 65 кв.м“: one unit price and one area give the whole price; anything else is left alone."""
    if len(_free(tokens, {"area"})) != 1 or len(_free(tokens, {"money"})) != 1 or _free(tokens, {"percent"}):
        return ""
    # „на кв.м по 78 000 евро“: „по“ казва цената на имота, не единичната; тогава не е ясно кое е кое.
    if not _UNIT_PRICE.search(text) and _SQM.search(text):
        return ""
    return "area_price"


def _purchase(text: str, tokens: list[_Token]) -> bool:
    """The buyer's whole bill: named parts of it, or a property with one price and a „общо“ question."""
    parts = {part.lower()[:5] for part in _PURCHASE_PARTS.findall(text)}
    if len(parts) >= 2:
        return True
    if not _PURCHASE.search(text) or not _PROPERTY.search(text):
        return False
    return bool(parts) or (len(_free(tokens, {"money"})) == 1 and not _free(tokens, {"percent"}))


def _vat_operation(text: str, tokens: list[_Token]) -> str:
    """„1 000 евро без ДДС“ is a net amount and „1 200 евро с ДДС“ a gross one; the phrase in the question is what is asked."""
    money = _free(tokens, {"money"})
    if len(money) != 1 or _VAT_OTHER.search(text):
        return ""
    # „ДДС-то върху комисионата от 3%“: процент, който не е ставката, прави сметката двусмислена.
    rate = _vat_rate(text, tokens)
    if any(token is not rate for token in _free(tokens, {"percent"})):
        return ""
    label = _vat_label(text, money[0])
    if _VAT_ITSELF.search(text):
        # ДДС-то в сума с ДДС е друга сметка; тя остава за модела.
        return "" if label.lower().startswith("с") else "vat_amount"
    if not _VAT_SUM.search(text):
        return ""
    if label:
        return "gross_from_net" if label.lower().startswith("без") else "net_from_gross"
    return "net_from_gross" if _NET.search(text) and (_GROSS.search(text) or not re.search(r"\bбез\s+ддс\b.*\d", text, re.IGNORECASE)) else "gross_from_net"


def _vat_rate(text: str, tokens: list[_Token]) -> _Token | None:
    """The percent right next to „ДДС“; a percent further away belongs to something else."""
    for token in _free(tokens, {"percent"}):
        if _VAT_RATE_BEFORE.search(text, max(0, token.start - 12), token.start) or _VAT_RATE_AFTER.match(text, token.end, token.end + 14):
            return token
    return None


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
        if value is None or _ID_BEFORE.search(text, max(0, match.start() - 20), match.start()):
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


def _only(tokens: list[_Token], kinds: set[str], floor: Decimal = Decimal(0)) -> _Token | None:
    """The one free token of these kinds; with two candidates nothing is chosen and the chat asks."""
    free = _free(tokens, kinds, floor)
    return free[0] if len(free) == 1 else None


def _price_like(text: str, tokens: list[_Token], label: re.Pattern[str] | None = None) -> _Token | None:
    """A price, a loan or a base sum: the labelled one, else the only money token, else the only bare number of at least 1 000.

    „78 000 евро … а съседният е 85 000 евро“ names two prices and no label: none is taken, the chat asks.
    """
    if label is not None:
        found = _nearest(text, label, tokens, {"money"}) or _nearest(text, label, tokens, {"plain"}, _PLAIN_FLOOR)
        if found:
            return found
    if _free(tokens, {"money"}):
        return _only(tokens, {"money"})
    return _only(tokens, {"plain"}, _PLAIN_FLOOR)


def _inputs(operation: str, text: str, tokens: list[_Token]) -> dict[str, Any]:
    values: dict[str, Any] = {}
    # Първо етикетираните стойности („наем 400“, „900 евро нотариус“), после цената: тя е единствената останала сума.
    for key in sorted(FORMULAS[operation][1] + FORMULAS[operation][2], key=lambda name: name in _PRICE_LIKE):
        if key in _PRICE_LIKE:
            values[key] = _claim(_price_like(text, tokens, _LABELS[key]) if key != "amount" else _nearest(text, _LABELS[key], tokens, _AMOUNT_KINDS))
        elif key in _LABELS:
            kinds = {"percent"} if key in _PERCENT_INPUTS else {"area", "plain"} if key == "area" else _AMOUNT_KINDS
            values[key] = _claim(_nearest(text, _LABELS[key], tokens, kinds))
            if values[key] is None and key == "annual_rate":
                # „лихва 4 за 20 години“: число без знак за процент е лихва само когато е до 50.
                found = _nearest(text, _LABELS[key], tokens, {"plain"})
                values[key] = _claim(found) if found and found.value <= _MAX_RATE else None
    if operation in {"loan_payment", "total_interest"}:
        if values.get("annual_rate") is None:
            values["annual_rate"] = Decimal(0) if _NO_INTEREST.search(text) else _claim(_rate(text, tokens))
        months, years = _only(tokens, {"months"}), _only(tokens, {"years"})
        values["months"] = _claim(months) if months and not years else _claim(years) * 12 if years and not months else None
    elif operation in {"commission", "after_commission"}:
        if values.get("commission_percent") is None:
            values["commission_percent"] = _claim(_only(tokens, {"percent"}))
    elif operation == "percent_of":
        values["percent"] = _claim(_only(tokens, {"percent"}))
        if values.get("amount") is None:
            values["amount"] = _claim(_price_like(text, tokens))
    elif operation == "price_per_sqm":
        if values.get("area") is None:
            values["area"] = _claim(_only(tokens, {"area"}))
    elif operation == "area_price":
        values["sqm_price"], values["area"] = _claim(_only(tokens, {"money"})), _claim(_only(tokens, {"area"}))
    elif operation == "rent_yield":
        if values.get("monthly_rent") is None:
            values["monthly_rent"] = _claim(_only(tokens, _AMOUNT_KINDS))
    elif operation in {"net_from_gross", "gross_from_net", "vat_amount"}:
        key = "gross" if operation == "net_from_gross" else "net" if operation == "gross_from_net" else "amount"
        if values.get(key) is None:
            values[key] = _claim(_only(tokens, {"money"}))
        rate = _claim(_vat_rate(text, tokens))
        if rate is not None:
            values["vat_percent"] = rate
    return {key: (str(value) if isinstance(value, Decimal) else value) for key, value in values.items()}


def _rate(text: str, tokens: list[_Token]) -> _Token | None:
    """The one percent up to 50 that is not a down payment, a fee or a commission; with two candidates the chat asks."""
    free = [token for token in _free(tokens, {"percent"}) if token.value <= _MAX_RATE and _nearest(text, _NOT_RATE, [token], {"percent"}) is None]
    return free[0] if len(free) == 1 else None


def _unit(text: str) -> str:
    if _LEVA.search(text):
        return "лв."
    if _DOLLARS.search(text):
        return "$"
    return "€"
