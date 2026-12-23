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

__all__ = ["CALC_PROMPT", "OPERATIONS", "TITLES", "CalcRequest", "ask_block", "calc_gate", "calc_request", "plain_request", "read_calc_request", "ready_block"]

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

# Дума за сметка или знак между две числа. „колко“ и голото число не стигат: „Колко стаи има имотът на ул. Раковски 100?“.
_GATE_WORD = re.compile(
    r"%|\d\s*(?:плюс|минус)\s*\d|\b(?:сметн|сметк|изчисл|пресметн|вноск|лихв|кредит|заем|ипотек|процент|комисион|данък|нотариус|ддс|кв\.?\s?м|квадрат|доходност|общо|прави|излиза|струва)",
    re.IGNORECASE,
)
_IMPERATIVE = re.compile(r"\b(?:сметни|сметнете|сметнеш|изчисли|изчислете|изчислиш|пресметни|пресметнете|пресметнеш)\b", re.IGNORECASE)
# Думи, с които човек пита за число: „колко“, „каква е вноската“, „какво прави 3% от…“, „каква вноска“, „сметката“.
# „Каква е процедурата?“ и „Какво ще кажеш?“ не питат за число: след „каква е“ стои дума за сума до три думи.
_ASKS_FIGURE = re.compile(
    r"\bколко\b|\bсметк|\bкак(?:ва|ъв|во)\s+(?:прави|излиза|става|струва)\b"
    r"|\bкак(?:ва|ъв|во)\s+(?:(?:месечна|обща|крайна)\s+)?(?:вноск|сума|доходност|комисион)"
    r"|\bкак(?:ва|ъв|во)\s+(?:(?:е|са|ще|би|бъде|била|ми|ни|му|й|им)\s+){1,4}(?:[\w-]+\s+){0,2}(?:сум|цена|цената|вноск|лихв|комисион|данък|такс|доходност|ддс|стойност|разход)",
    re.IGNORECASE,
)
# „колко е 3% от 95000“, „Колко е 65*1200“: кратък въпрос без „?“ в началото на съобщението.
_BARE_QUESTION = re.compile(
    r"^(?:(?:а|и|ами|добре|кажи)[\s,]+)?(?:колко\s+(?:(?:ще|ми|ни)\s+){0,2}(?:е|са|бъде|прави|правят|излиза|излизат|става|стават)\b"
    r"|как(?:ва|ъв|во)\s+(?:(?:е|ще|ми|ни|бъде)\s+){1,3}(?:(?:месечна|обща|крайна)\w*\s+)?(?:вноск|комисион|сума|доходност))",
    re.IGNORECASE,
)
BARE_QUESTION_CHARS = 90
# „Колко време“, „колко често“, „колко стаи“: брой или срок, не сума.
_COUNTS = re.compile(r"\bколко\s+(?:време|често|дълго|бързо|дни|седмици|месеца|години|пъти|стаи|етажа|имота|апартамента|огледа|оферти|души|човека)\b", re.IGNORECASE)
# Въпрос „ли“ иска да или не, не число.
_YES_NO = re.compile(r"\b(?:ли|нали)\b", re.IGNORECASE)
# „А при 3,5%?“, „И за 25 години?“, „Колко е при 3%?“: кратко продължение, условие и число веднага след началото.
_FOLLOW_UP = re.compile(
    r"^(?:(?:а|и|ами|или)\s+(?:ако\s+|(?:при|за|с|със|без|от|на)\s+)|(?:а\s+)?колко\s+(?:е|става|излиза|ще\s+е)\s+(?:при|за|с|със)\s+)\D{0,20}\d",
    re.IGNORECASE,
)
FOLLOW_UP_CHARS = 60

# --------------------------------------------------------------------------- grounding

_NUMBER = r"\d(?:[\d \u00a0\u202f.,']*\d)?"
_TOKEN = re.compile(rf"(?<![\w.,+])(?P<number>{_NUMBER})(?!\d|[.,]\d)")
_GROUPED = re.compile(r"(?<![\d.,])\d{1,3}(?:[ \u00a0\u202f'.]\d{3})+(?:,\d+)?(?![\d.,])")
_DECIMAL = re.compile(r"(?<![\d.,])\d+(?:[.,]\d+)?(?![\d.,])")
# „80 хил.“, „26к“, „26k“: хиляди; „1,2 млн.“: милиони.
_THOUSANDS = re.compile(r"\s*(?:(?P<million>млн\.?|милион\w*)|хил(?:яди|\.)?|k|к)(?![а-яa-z])", re.IGNORECASE)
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
_A_NUMBER = r"\d[\d .,]*(?:\s*(?:%|€|евро|лв\.?|лева))?"
_ONLY_SUM = re.compile(r"^\s*(?P<sum>[\d(][\d\s.,()%]*(?:[-+*/×·÷−–]\s*[\d(][\d\s.,()%]*)+)(?P<end>=)?\s*\??\s*$")
_SPOKEN = (
    (re.compile(rf"^\s*(?:раздели|раздел(?:ете|иш))\s+(?P<a>{_A_NUMBER})\s+(?:на|по)\s+(?P<b>\d[\d .,]*)(?:\s*(?:души|човека|части|месеца|години))?\s*[.?!]?\s*$", re.IGNORECASE), " / "),
    (re.compile(rf"^\s*(?:умножи|умножете)\s+(?P<a>{_A_NUMBER})\s+(?:по|с|на)\s+(?P<b>{_A_NUMBER})\s*[.?!]?\s*$", re.IGNORECASE), " * "),
    (re.compile(rf"^\s*(?:събери|съберете)\s+(?P<a>{_A_NUMBER}(?:\s*,?\s+(?:и|с)\s+{_A_NUMBER})+)\s*[.?!]?\s*$", re.IGNORECASE), " + "),
    (re.compile(rf"^\s*(?:извади|извадете)\s+(?P<a>{_A_NUMBER})\s+от\s+(?P<b>{_A_NUMBER})\s*[.?!]?\s*$", re.IGNORECASE), " - "),
)
# Думата след числото е етикет: „+ 3% комисиона“, „+ 1 100 нотариус“. „С ДДС“ или „от …“ след нея вече не е.
_HOW_MUCH_IS = re.compile(r"^\s*(?:колко\s+(?:(?:ще|ми|ни)\s+){0,2}(?:е|са|прави|правят|става|стават|излиза)|(?:сметни|изчисли|пресметни)(?:\s+(?:ми|ни))?)\s*:?\s*(?P<sum>\d.*?)\s*[?.!]*\s*$", re.IGNORECASE)
_SUM_LABEL = re.compile(r"(?<=[\d%])\s+(?!(?:на|по|от|до|или|за|без|към|при|върху)\b)[а-я]{3,}\s*(?=[-+−–*/×]|$)", re.IGNORECASE)
_WHAT_REMAINS = re.compile(r"\bколко\s+(?:(?:ще|ми|ни|пари|още)\s+){0,3}(?:остава|остават|остане|останат)\b|\bкак(?:ъв|во)\s+е\s+остатък\w*", re.IGNORECASE)
_TAKEN_OUT = re.compile(r"капаро|депозит|самоучаст|аванс|отстъпк|комисион|предплат|първоначалн", re.IGNORECASE)
_SAME_SIGNS = {"×": "*", "·": "*", "∙": "*", "х": "*", "Х": "*", "x": "*", "X": "*", "÷": "/", ":": "/", "−": "-", "–": "-", "—": "-", "^": "**", "'": ""}
# „10-12 януари“, „65-70 кв.м“, „ул. Вазов 12/14“, „етаж 3/6“: период, адрес или етаж, не изваждане и делене.
_PAIR = re.compile(r"\d[\d .,]*\s?[-–—/]\s?\d[\d .,]*")
_ORDERED = re.compile(r"(?:\bколко\s+(?:е|са|прави|правят|дава)|\b(?:сметн|изчисл|пресметн)\w*(?:\s+(?:ми|ни))?)\s*:?\s*$|^\s*$", re.IGNORECASE)
_THING_AFTER = re.compile(r"\s*(?:януари|февруари|март|април|май|юни|юли|август|септември|октомври|ноември|декември|кв|м2|m2|ет\b|етаж|стаи|годин|месец|дни|дена|часа|ч\.)", re.IGNORECASE)
# „78 000 + 3% комисиона + 1 100 нотариус“: думата след числото е етикет, не край на израза.
_LABEL_WORD = re.compile(r"(?<=[\d%])\s*(?!ддс|евро|лев|лв|долар)[а-я]{3,}(?:\s+[а-я]{3,})?\s*(?=[+\-−–]\s*\d)", re.IGNORECASE)
# „78 000 евро + 3%“, „100 плюс 20“: валутата и думата за знак не променят поредицата от числа и знаци.
_MONEY_WORD = re.compile(r"(?<=\d)\s*(?:€|\$|евро\b|лв\.?|лева\b)", re.IGNORECASE)
_SIGN_WORDS = ((re.compile(r"(?<=[\d%])\s*\bплюс\b\s*(?=\d)", re.IGNORECASE), "+"), (re.compile(r"(?<=[\d%])\s*\bминус\b\s*(?=\d)", re.IGNORECASE), "-"))

# Чужди етикети: „20% самоучастие“ не е лихва, „наем 400 евро“ не е цена.
_LABELS: dict[str, str] = {
    "commission": r"комисион",
    "tax": r"данък|местн",
    "vat": r"ддс|ставк",
    "rate": r"лихв",
    "rent": r"наем",
    "notary": r"нотариус|нотариал|вписван",
    "loan": r"кредит|заем|ипотек|главниц",
    "property": r"цена|имот|апартамент|къща|жилищ|парцел|офис|гараж|магазин|обект|струва|покупк|продаж|стойност|оферт",
    "other": r"самоучаст|първоначалн|депозит|капаро|отстъпк|оскъпяв|доходн|неустойк|гпр|такс|спестяв",
}


def _labels(*names: str) -> re.Pattern[str]:
    return re.compile("|".join(_LABELS[name] for name in names), re.IGNORECASE)


@dataclass(frozen=True)
class _Cue:
    """How an input is recognised in the text.

    `label` is its own word, `weak` a word that is enough only for a number with no unit and no rival, `foreign` the
    words that make the number something else, `veto` a phrase right after it that does the same. `before` and `after`
    say how many words around the number and its unit are read.
    """

    label: re.Pattern[str] | None = None
    weak: re.Pattern[str] | None = None
    foreign: re.Pattern[str] | None = None
    veto: re.Pattern[str] | None = None
    required: bool = False
    before: int = 3
    after: int = 1


_ANY_LABEL = re.compile(r"ддс|сума|цена|стойност|наем|комисион|хонорар|такс|фактур|\b(?:от|върху|на|за)\b", re.IGNORECASE)
_PER_SQM = re.compile(r"^\s*(?:/|(?:на|за)\s)\s*(?:един\s+|квадратен\s+)?(?:кв|м2|m2|метър)", re.IGNORECASE)
_PER_YEAR = re.compile(r"^\s*(?:/|на\s+|за\s+)?\s*(?:годи(?:на|шно|шен)|г\.)", re.IGNORECASE)
_PER_MONTH = re.compile(r"^\s*(?:/|на\s+|за\s+)?\s*(?:месец\b|месечн)", re.IGNORECASE)
# Етикетът на всяко число. Задължителен е там, където две суми или два процента в едно изречение могат да се разменят.
_CUES: dict[str, _Cue] = {
    "percent": _Cue(weak=re.compile(r"процент|сто", re.IGNORECASE), after=3),
    "commission_percent": _Cue(_labels("commission"), foreign=_labels("tax", "vat", "rate", "other"), required=True, after=3),
    "tax_percent": _Cue(_labels("tax"), foreign=_labels("commission", "vat", "rate", "other"), required=True, after=3),
    "vat_percent": _Cue(_labels("vat"), foreign=_labels("commission", "tax", "rate", "other"), required=True, after=3),
    "annual_rate": _Cue(_labels("rate"), weak=re.compile(r"процент|годишн", re.IGNORECASE), foreign=_labels("commission", "tax", "vat", "other"), veto=_PER_MONTH, after=3),
    "amount": _Cue(weak=re.compile(r"\b(?:от|върху|на)\b|сума|стойност|цена", re.IGNORECASE)),
    "price": _Cue(_labels("property"), weak=re.compile(r"\b(?:за|от|върху)\b", re.IGNORECASE), foreign=_labels("rent", "notary", "loan", "other"), veto=_PER_SQM),
    "principal": _Cue(_labels("loan"), weak=re.compile(r"сума|\bза\b", re.IGNORECASE), foreign=_labels("rent", "notary", "other"), veto=_PER_SQM),
    "notary_fee": _Cue(re.compile(_LABELS["notary"] + r"|\bтакс", re.IGNORECASE), foreign=_labels("property", "rent", "commission"), required=True, after=3),
    "gross": _Cue(weak=_ANY_LABEL, after=3),
    "net": _Cue(weak=_ANY_LABEL, after=3),
    "sqm_price": _Cue(re.compile(r"кв|м2|m2", re.IGNORECASE), required=True, after=3),
    "monthly_rent": _Cue(re.compile(r"наем|месеч", re.IGNORECASE), foreign=_labels("property"), veto=_PER_YEAR, required=True),
    "area": _Cue(weak=re.compile(r"площ|квадратур", re.IGNORECASE), after=0),
    "years": _Cue(),
    "months": _Cue(),
}
# Над толкова цена на кв.м няма: „апартамент 65 кв.м 78 000 евро“ е обща цена, не цена на квадрат.
MAX_SQM_PRICE = 20_000
# Думите, без които сметката не е тази: вноска без дума за кредит или ДДС без „ДДС“ е прочит на модела, не въпрос на човека.
_FITS: dict[str, re.Pattern[str]] = {
    "percent_of": re.compile(r"%|процент|на сто", re.IGNORECASE),
    "commission": re.compile(r"комисион", re.IGNORECASE),
    "purchase_costs": re.compile(r"комисион|данък|нотариус|нотариал|разход|покупк", re.IGNORECASE),
    "loan_payment": re.compile(r"вноск|кредит|заем|ипотек", re.IGNORECASE),
    "total_interest": re.compile(r"лихв", re.IGNORECASE),
    "net_from_gross": re.compile(r"ддс", re.IGNORECASE),
    "gross_from_net": re.compile(r"ддс", re.IGNORECASE),
    "price_per_sqm": re.compile(r"кв|м2|m2|квадрат", re.IGNORECASE),
    "area_price": re.compile(r"кв|м2|m2|квадрат", re.IGNORECASE),
    "rent_yield": re.compile(r"доходност|възвръщ|възвращ", re.IGNORECASE),
}
# Думи, при които сметката отговаря на друг въпрос: „колко остава след 3%“ не е самата комисиона.
_MISFITS: dict[str, re.Pattern[str]] = {
    # „3% + ДДС от 95 000“ иска и данъка върху процента; самият процент не е отговорът.
    "percent_of": re.compile(r"\bостава|\bостан|(?:\+|\b(?:плюс|с|със)\b)\s*(?:\d+\s*%\s*)?ддс", re.IGNORECASE),
    "commission": re.compile(r"\bостава|\bостан|\bструва\b(?!\s+комисион)|\bчист\w*|\bдвете\s+страни|\bполовин", re.IGNORECASE),
}
# Кое пита човекът: самата комисиона („колко е комисионата“, „сметни 3% комисиона“), а не цената с нея или остатъка след нея.
_ASKS_FEE = re.compile(
    r"\b(?:колко|как(?:ва|ъв|во)|(?:сметн|изчисл|пресметн)\w*)\s+(?:(?!(?:с|със|без|след|при|плюс|от|за)\b)[^\s,.;?!:]+\s+){0,5}комисион"
    r"|\bколко\s+(?:ще\s+)?(?:взима|взема|вземе|получава|получи|печели)\s+(?:[\w-]+\s+){0,1}(?:агенци|брокер|посредни)",
    re.IGNORECASE,
)
# „Имот 95 000 евро, комисиона 3% + ДДС, колко излиза общо?“: голият въпрос накрая е за току-що назованата комисиона.
_ASKS_ABOVE = re.compile(r"комисион[^.?!;]{0,30}[,.;:]\s*колко\s+(?:(?:е|са|прави|правят|излиза|излизат|става|стават|това|общо|ще|с|ддс|всичко)\b\s*)+\??\s*$", re.IGNORECASE)
# Добавен ДДС върху комисионата: „3% + ДДС“, „плюс 20% ДДС“, „с ДДС“. „С включен ДДС“ вече е в процента.
_PLUS_VAT = re.compile(r"(?:\+|\b(?:плюс|с|със)\b)\s*(?:(?P<rate>\d{1,2})\s*%\s*)?ддс(?:-то)?\b", re.IGNORECASE)
# За липсващо се пита само когато човекът пита точно за резултата на тази сметка.
_ASKS_OUTPUT: dict[str, re.Pattern[str]] = {
    "commission": re.compile(r"комисион", re.IGNORECASE),
    "loan_payment": re.compile(r"вноск|\b(?:сметн|изчисл|пресметн)\w*\s+(?:[\w-]+\s+){0,2}(?:кредит|заем|ипотек)", re.IGNORECASE),
    "total_interest": re.compile(r"лихв\w*\s+(?:[\w-]+\s+){0,4}(?:общо|за\s+целия|за\s+срока)|(?:колко|общо|плат\w+)\s+(?:[\w-]+\s+){0,2}лихв", re.IGNORECASE),
    "price_per_sqm": re.compile(r"\b(?:колко|как(?:ва|ъв|во)|(?:сметн|изчисл|пресметн)\w*)\s+(?:[\w-]+\s+){0,4}на\s+(?:един\s+)?(?:кв|м2|m2)", re.IGNORECASE),
    "area_price": re.compile(r"(?!)"),
    "purchase_costs": re.compile(r"общо|всичко|разход", re.IGNORECASE),
}
# Сметките, при които липсващото се пита; при другите непълният въпрос най-често е за правило или цена, не за сметка.
_MAY_ASK = ("loan_payment", "total_interest", "price_per_sqm", "purchase_costs")
# Общият разход за покупка се пита с дума за всичко, не с „колко е нотариусът“.
_ASKS_TOTAL = re.compile(r"общо|всичко|струва|излиза|излезе|разход|покупк|плат", re.IGNORECASE)
# „78 000 с 3% отстъпка“, „падна с 5%“: процентът се прибавя или вади, не се пита самият той.
_CHANGES_BY = re.compile(r"\b(?:с|със|без|след|плюс|минус)$", re.IGNORECASE)
_LOANS = ("loan_payment", "total_interest")
_HALF_YEAR = re.compile(r"\s*год\w*\s+и\s+половина\b", re.IGNORECASE)
_MONTHS_AFTER = re.compile(r"\s*(?:год\w*|г\.?)\s*(?:,|и|,\s*и)?\s*(?P<months>\d{1,2})\s*(?:мес\w*|м\.?(?=[\s,?!]|$))", re.IGNORECASE)
_ANY = re.compile("")
# Собствени пари до цената: кредитът е по-малък от нея и колко точно, е сметка на човека, не наша догадка.
_OWN_FUNDS = re.compile(r"самоучаст|първоначалн|собствени|финансира|налични|спестен|\b(?:давам\w*|дам|имам\w*|внасям\w*|разполагам\w*\s+с)\s+(?:[а-я]+\s+)?\d", re.IGNORECASE)
# „65 кв.м по 1 200 евро“: „по“ до площта казва цена на квадрат.
_PER_AREA = re.compile(r"(?:кв\.?\s?м\.?|кв|м2|m2|квадрат\w*)\s+по\s*$", re.IGNORECASE)
# Кодът сам познава сметката само по тези думи; всичко друго чете моделът.
PLAIN_NUMBERS = 6
_ASK = r"(?:\bколко|\bкак(?:ва|ъв|во)|\b(?:сметн|изчисл|пресметн)\w*)\s+(?:(?:е|са|ще|би|ми|ни|да|прави|излиза|плащам|плаща|платя|очаквам|месечна|месечната|общо|общата|обща)\s+){0,4}"
_WRITTEN_SUM = re.compile(
    r"(?:\bколко\s+(?:е|са|прави|правят)|\b(?:сметн|изчисл|пресметн)\w*(?:\s+(?:ми|ни))?)\s*:?\s*(?P<sum>[\d(][\d\s.,()%]*(?:(?:\s*(?:евро|лв\.?|лева|€|\$))?\s*[-+*/×·÷:хx−–]\s*[\d(][\d\s.,()%]*)+)(?=\s*(?:евро|лв\.?|лева|€|\$)?\s*[?.!]?\s*$)",
    re.IGNORECASE,
)
_ASKED: dict[str, re.Pattern[str]] = {
    "loan_payment": re.compile(_ASK + r"вноск", re.IGNORECASE),
    "total_interest": re.compile(_ASK + r"лихв\w*\s+(?:[а-я]+\s+){0,2}(?:общо|за\s+целия)|\bколко\s+(?:общо\s+)?лихв\w*\s+(?:общо\s+)?ще\s+(?:платя|платим|върна)", re.IGNORECASE),
    "percent_of": re.compile(_ASK + r"\d[\d.,]*\s*(?:%|процента?|на\s+сто)\s*(?:отстъпка\s+)?(?:от|върху)\s", re.IGNORECASE),
    "commission": re.compile(r"комисион", re.IGNORECASE),
    "purchase_costs": re.compile(r"нотари", re.IGNORECASE),
    "price_per_sqm": re.compile(_ASK + r"(?:цената\s+)?на\s+(?:един\s+)?(?:кв|м2|m2)", re.IGNORECASE),
    "area_price": re.compile(_ASK + r"(?:струва\w*\s+|излизат\s+)?\d[\d.,]*\s*(?:кв\.?\s?м\.?|м2|m2|квадрата)\s+по\s", re.IGNORECASE),
    "gross_from_net": re.compile(_ASK + r"(?:\d[\d .]*\s*(?:евро|лв\.?|лева|€)?\s*с(?:ъс)?\s+ддс|ддс(?:-?то)?\s+(?:върху|на|за)\s+(?:сума(?:та)?\s+(?:от\s+)?)?\d)", re.IGNORECASE),
    "net_from_gross": re.compile(_ASK + r"\d[\d .]*\s*(?:евро|лв\.?|лева|€)?\s*без\s+ддс", re.IGNORECASE),
    "rent_yield": re.compile(_ASK + r"(?:[а-я]+\s+)?доходност", re.IGNORECASE),
}
# „3% от“: процентът вече си има сума.
_PERCENT_OF = re.compile(r"\b(?:от|върху|на)\b", re.IGNORECASE)
# Страните на ДДС: „с ДДС“ и „без ДДС“.
_VAT_SIDE = re.compile(r"(?P<net>\bбез\s+(?:ддс|\?)|\b(?:махн|извад|приспадн)\w*\s+ддс)|(?P<gross>(?:\b(?:с|със|плюс)|\+)\s*(?:\d+\s*%\s*)?(?:ддс|\?)|\bначисл\w*\s+ддс)", re.IGNORECASE)
_ASK_POINT = re.compile(r"\bколко\b|\bкак(?:ва|ъв|во)\b|\b(?:сметн|изчисл|пресметн)\w*", re.IGNORECASE)
_ASKS_VAT_ITSELF = re.compile(r"^\s*(?:(?:ми|е|са|прави|излиза|ще|бъде)\s+)*ддс", re.IGNORECASE)
# „20 или 25 години“, „3-4%“: два варианта, човекът не е казал кой.
_OR_WORD = re.compile(r"\s*(?:или|до)\s*", re.IGNORECASE)
_RANGE_DASH = re.compile(r"\s*[-–—]\s*")
_CURRENT = "\nСегашно съобщение: "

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
            if key not in NAMES or key in {"unit", "expression"} or value in (None, ""):
                continue
            number = parse_amount(value)
            shown = format_number(number, 0 if number == number.to_integral_value() else 2, "%" if key in _PERCENT_INPUTS else "") if number is not None else str(value)
            rows.append(f"{NAMES[key]}: {shown}")
        return rows


def calc_gate(message: str, previous: str = "") -> str:
    """The head of the message when it may ask for a sum, else ''.

    Needed: a digit, a word about a sum (or a sign between two numbers), and either an order („сметни“) or a „?“ with a
    word that asks for a figure („колко“, „каква е вноската“) and no „ли“; and some formula whose numbers could be
    there. A short „А при 3,5%?“ borrows these words from the previous message when that one passed the gate.

    The cost: every open gate is one local-model call before the ordinary reply (about 500 tokens in, up to
    NUM_PREDICT out, at most READ_SECONDS), so a bare digit, a verb like „струва“ alone, a count („колко стаи“) or a
    „ли“ question must not open it. The two message lists in tests/test_calc.py hold this measure.
    """
    text = " ".join(_head(message or "", MAX_CHARS).split())
    if not text or not re.search(r"\d", text):
        return ""
    if _spoken_sum(text) or _said_in_words(text):
        return text
    if _GATE_WORD.search(text) or _writes_a_sum(text):
        asked = "?" in text or (len(text) <= BARE_QUESTION_CHARS and _BARE_QUESTION.match(text))
        if (_IMPERATIVE.search(text) or (asked and _wants_figure(text))) and _countable(text, _material(text, previous) if previous else text):
            return text
    if "?" in text and previous and _is_follow_up(text) and calc_gate(previous):
        return text
    return ""


# „А при 1%?“, „А за 120 000?“, „А с ДДС?“ след готова сметка: същата сметка с едно число сменено.
_ADDS_VAT = re.compile(r"^\s*(?:а|и|ами)\s+(?:с|със|плюс|заедно\s+с)\s+(?:\d+\s*%\s*)?ддс\W*$", re.IGNORECASE)
_DROPS_VAT = re.compile(r"^\s*(?:а|и|ами)\s+без\s+ддс\W*$", re.IGNORECASE)
_SAME_SUM = re.compile(
    r"^\s*(?:а|и|ами)\s+(?:ако\s+(?:(?:е|са|го|я|ги|взема|купя|продам|цената|сумата)\s+){0,3}|(?:при|за|с|със|от|на|върху)\s+)?\d[\d\s.,]*"
    r"(?:\s*(?:%|процента?|на\s+сто|хил(?:яди|\.)?|к|k|млн\.?|милиона?|евро|€|лв\.?|лева|долара|\$|кв\.?\s?м\.?|м2|квадрата|годин[аи]|г\.|месеца?|мес\.)){0,2}\s*\?*\s*$",
    re.IGNORECASE,
)


def next_sum(last: dict[str, Any] | None, text: str) -> CalcRequest | None:
    """The sum of the previous message with the one thing this short message changes in it; None when it is not that.

    `last` is what the calculator really used ({"operation", "arguments"}), so a chain of changes keeps the newest value
    of each input. The new number must be of the kind of exactly one input: a percent, money, an area or a term.
    """
    operation, arguments = str((last or {}).get("operation") or ""), dict((last or {}).get("arguments") or {})
    if operation not in FORMULAS or operation == "expression" or _YES_NO.search(text):
        return None
    if _ADDS_VAT.match(text) or _DROPS_VAT.match(text):
        return _vat_changed(operation, arguments, bool(_ADDS_VAT.match(text)))
    found = _numbers(text)
    if len(text) > FOLLOW_UP_CHARS or len(found) != 1 or not _SAME_SUM.match(text):
        return None
    (value, spans), = found.items()
    kind, unit, _tail = _suffix(text, spans[0][1])
    kind = kind or ("money" if value >= 100 and not 1900 <= value <= 2100 else None)
    if kind == "years":
        kind, value = "months", value * 12
    keys = [key for key in arguments if _KIND.get(key) == kind and key != "vat_percent"]
    if kind is None or len(keys) != 1 or _clean(keys[0], value) is None or kind == "months" and not 1 <= value <= 600:
        return None
    if unit and kind == "money":
        arguments["unit"] = _unit(None, text, [unit])
    return CalcRequest(operation, {**arguments, keys[0]: format(value.normalize(), "f")})


def _vat_changed(operation: str, arguments: dict[str, Any], adds: bool) -> CalcRequest | None:
    """„А с ДДС?“ adds it to a commission; after „1 200 без ДДС“ the same number is taken the other way."""
    if operation == "commission":
        kept = {key: value for key, value in arguments.items() if key != "vat_percent"}
        return CalcRequest(operation, {**kept, "vat_percent": "20"} if adds else kept) if adds != ("vat_percent" in arguments) else None
    turned = {("net_from_gross", True): ("gross", "gross_from_net", "net"), ("gross_from_net", False): ("net", "net_from_gross", "gross")}.get((operation, adds))
    if not turned or turned[0] not in arguments:
        return None
    old, name, new = turned
    return CalcRequest(name, {**{key: value for key, value in arguments.items() if key != old}, new: arguments[old]})


async def read_calc_request(llm: Any, message: str, model: str | None = None, previous: str = "") -> CalcRequest | None:
    """One short model call that reads the message into JSON; the code then checks every piece of it. Never raises."""
    text = calc_gate(message, previous)
    if not text:
        return None
    plain = plain_request(message, previous)
    if plain is not None:
        return plain
    material = _material(text, previous)
    prompt = [{"role": "system", "content": CALC_PROMPT}, {"role": "user", "content": material}]
    try:
        parsed = await asyncio.wait_for(ask_json(llm, prompt, model, num_predict=NUM_PREDICT), READ_SECONDS)
        # Проверката е в същия пазач като повикването: каквото и да върне моделът, грешка не стига до човека.
        return calc_request(parsed, material)
    except Exception:  # noqa: BLE001 - без прочетени числа въпросът отива при обикновения отговор
        log.warning("числата не се прочетоха от модела", exc_info=True)
        return None


def plain_request(message: str, previous: str = "") -> CalcRequest | None:
    """The same reading without the model, when the words leave nothing to guess; None sends the message to the model.

    One kind of sum is asked for, each of its inputs has exactly one number that fits, and no number is left over. The
    proposal then goes through the same check as a model's reading. On a processor this saves the whole extra call for
    „Колко е 3% от 78 000 евро?“ and „Каква е вноската за кредит 100 000 евро при 4% за 20 години?“.
    """
    text = calc_gate(message, previous)
    if not text:
        return None
    if spoken := _spoken_sum(text) or _said_in_words(text):
        return CalcRequest("expression", {"expression": spoken})
    follow_up = bool(previous) and _is_follow_up(text)
    material = _material(text, previous if follow_up else "")
    border = len(material) - len(text)
    asked = material[:border] if follow_up and not _asked_operations(text) else text
    operations = _asked_operations(asked)
    if len(operations) != 1:
        return None
    operation = operations[0]
    if operation == "expression":
        written = _WRITTEN_SUM.search(text)
        return calc_request({"operation": operation, "parameters": {"expression": written.group("sum") if written else ""}}, material)
    readable = _PLUS_VAT.sub(lambda hit: " " * len(hit.group(0)), material) if operation == "commission" else material
    found = _numbers(readable)
    if len(found) > PLAIN_NUMBERS:
        return None
    values: dict[str, Any] = {}
    taken: list[Span] = []
    for key in FORMULAS[operation][1]:
        names = ("years", "months") if key == "months" else (key,)
        hits = [(name, value, hit[0]) for name in names for value in found if _clean(name, value) is not None for hit in [_ground(name, value, readable, found, [], border, follow_up)] if hit and not (name == "months" and hit[1] == "years")]
        fresh = [hit for hit in hits if hit[2][0] >= border] or hits
        if key != "months" and len(fresh) > 1:
            return None
        for name, value, span in fresh:
            values[name] = value
            taken.append(span)
    if len(set(taken)) != len(taken) or any(start >= border and (start, end) not in taken for spans in found.values() for start, end in spans):
        return None
    request = calc_request({"operation": operation, "parameters": values}, material)
    # За липсващо пита кодът само при вноска: „Каква е комисионата ви за имот за 78 000 евро?“ не е сметка с пропуснат процент.
    return request if request and (not request.missing or operation == "loan_payment") else None


def _asked_operations(text: str) -> list[str]:
    """The kinds of sum the asking words name; more than one means the person asks for more than the code can tell apart."""
    if _WRITTEN_SUM.search(text):
        return ["expression"]
    return [operation for operation, pattern in _ASKED.items() if pattern.search(text) and _fits(operation, text)]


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
    # Каквото човекът пита, е в сегашното съобщение; предишното дава само стойности, а думите си – само на „А при 4%?“.
    split = material.find(_CURRENT)
    border = split + len(_CURRENT) if split >= 0 else 0
    current, before = material[border:], material[: max(split, 0)]
    follow_up = bool(before) and _is_follow_up(current)
    asked = before if follow_up and not (operation in _FITS and _FITS[operation].search(current)) else current
    if not _fits(operation, asked):
        return None
    if operation == "expression":
        expression = _expression(raw.get("expression"), current)
        return CalcRequest("expression", {"expression": expression}, []) if expression else None
    added_vat = None
    if operation == "commission":
        # „3% + ДДС“ се маха от текста, преди да се търсят числата: то е отделен ред, не етикет на трите процента.
        hits = [hit for hit in _PLUS_VAT.finditer(material) if hit.start() >= border or follow_up]
        added_vat = (hits[-1].group("rate") or "20") if hits else None
        material = _PLUS_VAT.sub(lambda hit: " " * len(hit.group(0)), material)
    found = _numbers(material)
    values: dict[str, Decimal] = {}
    places: dict[str, Span] = {}
    written: list[str] = []
    invented = False
    for key, value in raw.items():
        if key not in _NUMBER_KEYS or value is None:
            continue
        number = _clean(key, value)
        if number == 0 and key == "annual_rate" and _ZERO_RATE.search(material):
            values[key] = number
            continue
        hit = _ground(key, number, material, found, list(places.values()), border, follow_up) if number is not None else None
        if hit is None:
            # Число, което го няма в текста до смисъла си, е измислено, сметнато или разместено от модела: пада, а с него и правото да се пита.
            invented = True
            continue
        span, kind, suffix = hit
        if key == "months" and kind == "years":
            # Моделът е записал годините в месеците: текстът казва „години“, кодът ги умножава.
            key = "years"
        if kind == "money":
            written.append(suffix)
        places[key] = span
        values[key] = number
    if operation in _LOANS:
        term = _term(material, found, border)
        if term == "unclear":
            return None
        if isinstance(term, tuple):
            # „5 години и 6 месеца“ са 66 месеца, каквото и от двете да е прочел моделът; сборът е на кода.
            values["months"] = term[0]
            values.pop("years", None)
            places.update({f"term{index}": span for index, span in enumerate(term[1])})
            invented = invented and any(key not in ("years", "months") and value is not None and key in _NUMBER_KEYS and key not in values for key, value in raw.items())
        elif "years" in values and ("months" not in values or places.get("months", (border,))[0] < border <= places["years"][0]):
            values["months"] = values["years"] * 12
    if follow_up and not invented:
        # „А за 120 000 евро?“: премълчаното от модела стои в предишния въпрос, не се пита втори път.
        for key in FORMULAS[operation][1]:
            if key in values or (key == "months" and operation in _LOANS and "years" in values):
                continue
            hits = [(value, hit) for value in found for hit in [_ground(key, value, material, found, list(places.values()), border)] if hit and hit[0][0] < border]
            if len(hits) == 1:
                (value, (span, kind, suffix)), = hits
                values[key], places[key] = value * 12 if key == "months" and kind == "years" else value, span
                if kind == "money":
                    written.append(suffix)
    if not _whole_reading(operation, places, material, found, border, follow_up):
        return None
    if len({unit for suffix in written for unit in _currencies(suffix)}) > 1:
        # „78 000 евро“ и „1 100 лв.“ не се събират без курс.
        return None
    _function, required, optional = FORMULAS[operation]
    arguments: dict[str, Any] = {key: format(values[key].normalize(), "f") for key in (*required, *optional) if key in values}
    if added_vat:
        arguments["vat_percent"] = added_vat
    arguments["unit"] = _unit(raw.get("currency"), material, written)
    absent = missing(arguments, required)
    if absent and (invented or not places or not _wants_figure(asked) or not _ASKS_OUTPUT.get(operation, _ANY).search(asked)):
        # Пита се за липсващо само когато човекът наистина иска точно това число и вече е дал поне едно; иначе е разпит.
        return None
    return CalcRequest(operation, arguments, absent)


def _term(text: str, found: dict[Decimal, list[Span]], border: int) -> tuple[Decimal, list[Span]] | str | None:
    """The loan's term when it takes two numbers: „5 години и 6 месеца“, „5 години и половина“.

    None when one number says it all, „unclear“ when years and months stand apart („20 години с 6 месеца гратисен
    период“): which of them is the term is for the person to say. The current message goes before the previous one.
    """
    terms = sorted(
        (span, kind, value)
        for value, spans in found.items()
        for span in spans
        for kind in [_suffix(text, span[1])[0]]
        if kind in ("years", "months") and value < 1900
    )
    scope = [term for term in terms if term[0][0] >= border] or terms
    halves = [term for term in scope if term[1] == "years" and _HALF_YEAR.match(text, term[0][1])]
    if len(scope) == 1 and halves:
        return halves[0][2] * 12 + 6, [halves[0][0]]
    pair = [term for term in scope if term[1] == "years" and _MONTHS_AFTER.match(text, term[0][1])]
    if len({kind for _span, kind, _value in scope}) < 2 and not pair:
        return "unclear" if halves else None
    if len(scope) > 2 or not pair:
        return "unclear"
    months = _MONTHS_AFTER.match(text, pair[0][0][1])
    if months is None or int(months.group("months")) > 11 or pair[0][2] != pair[0][2].to_integral_value():
        return "unclear"
    return pair[0][2] * 12 + int(months.group("months")), [pair[0][0], months.span("months")]


def outcome_line(result: dict[str, Any]) -> str:
    """The result under its own name („Месечна вноска: 863,57 €“), not as „общо“."""
    total = str(result.get("total_text") or "")
    return next((line for line in result.get("lines") or [] if total and total in line), total)


def ready_block(result: dict[str, Any]) -> str:
    """The lines for the prompt, in the same spirit as the import calculator: the model shows them, it does not redo them."""
    outcome = outcome_line(result)
    return (
        f"Готова сметка ({result.get('title') or 'сметка'}). Числата са точни, не я преизчислявай и не променяй редовете. "
        f"Покажи ги един по един и накрая резултата: {outcome}.\n{result.get('table') or ''}"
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


def _wants_figure(text: str) -> bool:
    """An order to count, or a word that asks for a figure in a question that is neither „ли“ nor a count of things."""
    if _IMPERATIVE.search(text):
        return True
    return bool(_ASKS_FIGURE.search(text)) and not _YES_NO.search(text) and not _COUNTS.search(text)


def _writes_a_sum(text: str) -> bool:
    """A sign between two numbers that is a sum: not a clock time, a date, „65-70 кв.м“ or „ул. Вазов 12/14“."""
    rest = _CLOCK.sub(" ", _DATE.sub(" ", text))
    rest = _PAIR.sub(lambda pair: pair.group(0) if _is_a_sum(pair.group(0).strip(), rest) else " ", rest)
    return bool(_OPERATOR_BETWEEN.search(_compact(rest)))


def _countable(text: str, material: str) -> bool:
    """Whether any formula fits the words and its numbers can stand in the text; „Колко струва огледът на №4521?“ has none."""
    if _writes_a_sum(text):
        return True
    kinds: dict[str, int] = {}
    for value, spans in _numbers(material).items():
        for start, end in spans:
            unit = _suffix(material, end)[0] or ("money" if value >= 100 and not _is_a_year(value, material, start) else "")
            kinds[unit] = kinds.get(unit, 0) + 1
    for operation, (_function, required, _optional) in FORMULAS.items():
        if operation not in OPERATIONS or operation == "expression" or not _fits(operation, text):
            continue
        needed: dict[str, int] = {}
        for key in required:
            needed[_KIND[key]] = needed.get(_KIND[key], 0) + 1
        have = {kind: kinds.get(kind, 0) + (kinds.get("years", 0) if kind == "months" else 0) for kind in needed}
        if all(have[kind] >= count for kind, count in needed.items()):
            return True
        if any(have.values()) and operation in _MAY_ASK and _ASKS_OUTPUT[operation].search(text):
            return True
    return False


def _is_follow_up(text: str) -> bool:
    """„А при 3,5%?“: short, and a condition with a number comes right away. „А защо ми предлагат 3,5%?“ is not one."""
    return len(text) <= FOLLOW_UP_CHARS and bool(_FOLLOW_UP.match(text)) and not _YES_NO.search(text)


def _material(text: str, previous: str) -> str:
    """Only what the model needs, MAX_CHARS at most: the message, and before it the person's previous message if there is room."""
    room = min(PREVIOUS_CHARS, MAX_CHARS - len(text))
    before = " ".join(_head(previous or "", room).split()) if room > 0 else ""
    return f"Предишно съобщение: {before}{_CURRENT}{text}" if before else text


def _fits(operation: str, text: str) -> bool:
    """Whether the message asks for this kind of sum: a loan word for a loan, „ДДС“ on the right side for VAT."""
    fit, misfit = _FITS.get(operation), _MISFITS.get(operation)
    if (fit is not None and not fit.search(text)) or (misfit is not None and misfit.search(text)):
        return False
    if operation == "purchase_costs":
        return bool(_ASKS_TOTAL.search(text))
    if operation == "commission":
        return bool(_ASKS_FEE.search(text) or _ASKS_ABOVE.search(text))
    if operation in ("net_from_gross", "gross_from_net"):
        return _vat_operation(text) == operation
    return True


def _vat_operation(text: str) -> str:
    """Which way the VAT goes: „1 000 евро с ДДС?“ adds it, „1 200 евро без ДДС?“ takes it out.

    The side after the asking word is the asked one, unless it belongs to a number and another side follows it („1 200
    с ДДС без ДДС?“). With no side there, the stated one is turned around: „Цената с ДДС е 1 200, колко е ДДС?“.
    """
    points = list(_ASK_POINT.finditer(text))
    start = points[-1].end() if points else 0
    tail = text[start:]
    sides = list(_VAT_SIDE.finditer(tail))
    if sides and not _ASKS_VAT_ITSELF.match(tail):
        stated = re.search(r"\d\s*(?:€|\$|евро|лв\.?|лева)?\s*$", tail[: sides[0].start()], re.IGNORECASE)
        side = sides[1] if len(sides) > 1 and stated else sides[0]
        return "net_from_gross" if side.group("net") else "gross_from_net"
    known = sides or list(_VAT_SIDE.finditer(text[:start]))
    return "net_from_gross" if known and known[-1].group("gross") else "gross_from_net"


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
                found.setdefault(value * (1_000_000 if thousands.group("million") else 1000), []).append((start, thousands.end()))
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


def _before(text: str, start: int, words: int) -> list[str]:
    """The last `words` words before the number, nearest first, within the clause and without the previous number's unit."""
    window = text[max(0, start - 80) : start]
    stops = list(_STOP.finditer(window))
    if stops:
        last = stops[-1]
        window = window[last.end() :]
        if last.group(0).isdigit():
            scale = _THOUSANDS.match(window)
            window = window[scale.end() :] if scale else window
            unit = _SUFFIX.match(window)
            window = window[unit.end() :] if unit else window
    return window.split()[::-1][:words]


def _after(text: str, end: int, words: int) -> list[str]:
    """The first `words` words after the number and its unit, within the same clause."""
    window = text[end : end + 80]
    stop = _STOP.search(window)
    return (window[: stop.start()] if stop else window).split()[:words]


def _distance(pattern: re.Pattern[str] | None, before: list[str], after: list[str]) -> int:
    """How many words away the nearest match stands; 99 when there is none."""
    if pattern is None:
        return 99
    return min((index for side in (before, after) for index, word in enumerate(side, 1) if pattern.search(word)), default=99)


def _suffix(text: str, end: int) -> tuple[str | None, str, int]:
    """The kind of the unit right after a number, the unit itself and where it ends."""
    match = _SUFFIX.match(text, end)
    if match is None:
        return None, "", end
    return next(name for name, hit in match.groupdict().items() if hit), match.group(0).strip(), match.end()


def _standing(key: str, span: Span, text: str) -> str:
    """„own“ when the nearest label word is this input's, „foreign“ when it is another's or as near, else „none“."""
    cue = _CUES[key]
    tail = _suffix(text, span[1])[2]
    before, after = _before(text, span[0], cue.before), _after(text, tail, cue.after)
    own, foreign = _distance(cue.label, before, after), _distance(cue.foreign, before, after)
    return "own" if own < foreign else "foreign" if foreign < 99 else "none"


def _ground(key: str, value: Decimal, text: str, found: dict[Decimal, list[Span]], used: list[Span], border: int, follow_up: bool = False) -> tuple[Span, str | None, str] | None:
    """The place where `value` stands next to the meaning of `key`: its span, the kind of its unit and the unit text.

    The unit after the number must be of the input's kind („%“ for a rate, „евро“ for a sum, „години“ for a term) or,
    with no unit, a label word must stand within a few words. The label of another input that is as near turns the
    number down, and so does a rival number that does carry the label. Each place serves one input; the current
    message goes before the previous one. In a follow-up („А за 120 000 евро?“, „А при 2%?“) the only number of its
    kind takes the place, and the label, of the previous one.
    """
    kind, cue = _KIND[key], _CUES[key]
    for span in sorted(found.get(value, ()), key=lambda place: place[0] < border):
        start, end = span
        if any(s < end and start < e for s, e in used):
            continue
        unit_kind, unit, tail = _suffix(text, end)
        if key == "months" and unit_kind == "years":
            kind = "years"
        if unit_kind not in (None, kind) or (kind in ("years", "months") and unit_kind is None):
            continue
        if kind != "area" and _has_an_alternative(span, kind, text, found):
            continue
        if cue.veto is not None and cue.veto.match(text[tail : tail + 40]) and not (cue.veto is _PER_SQM and value > MAX_SQM_PRICE):
            continue
        if key == "annual_rate" and re.search(r"месечн\w*\s+лихв\w*\s*(?:от|е|на)?\s*$", text[max(0, start - 40) : start], re.IGNORECASE):
            continue
        if key == "sqm_price" and value > MAX_SQM_PRICE:
            continue
        if kind == "money" and unit_kind is None and _is_a_year(value, text, start):
            continue
        standing = _standing(key, span, text)
        if standing == "none" and (key == "sqm_price" and _PER_AREA.search(text[:start]) or follow_up and start >= border and _takes_the_place(key, kind, text, found, border)):
            standing = "own"
        if standing == "foreign" or (cue.required and standing != "own" and not (key == "commission_percent" and _is_the_only_rate(span, text, tail, found))):
            continue
        if standing == "none":
            if unit_kind is None and _distance(cue.weak, _before(text, start, cue.before), _after(text, tail, cue.after)) == 99:
                continue
            if cue.label is not None and _has_a_rival(key, value, kind, text, found):
                continue
            if key == "principal" and _OWN_FUNDS.search(text):
                # Кредитът е цената без самоучастието; коя от сумите е той, не е казано.
                continue
        return span, unit_kind, unit
    return None


def _takes_the_place(key: str, kind: str, text: str, found: dict[Decimal, list[Span]], border: int) -> bool:
    """„А при 2%?“ after „комисионата 3% за 95 000 евро“: one new number of this kind, and one before it that had this meaning."""
    same = [
        span
        for value, spans in found.items()
        for span in spans
        for unit_kind in [_suffix(text, span[1])[0]]
        if unit_kind == kind or (unit_kind is None and kind == "money" and value >= 1000 and not _is_a_year(value, text, span[0]))
    ]
    earlier = [span for span in same if span[0] < border]
    return len(same) - len(earlier) == 1 and (len(earlier) == 1 or any(_standing(key, span, text) == "own" for span in earlier))


def _has_a_rival(key: str, value: Decimal, kind: str, text: str, found: dict[Decimal, list[Span]]) -> bool:
    """Another number of the same kind that does carry the label: „апартамент 120 000 евро с кредит 90 000 евро“."""
    return any(
        _suffix(text, span[1])[0] in (None, kind) and _standing(key, span, text) == "own"
        for other, spans in found.items()
        if other != value
        for span in spans
        if _suffix(text, span[1])[0] == kind or other >= 1000
    )


def _is_the_only_rate(span: Span, text: str, tail: int, found: dict[Decimal, list[Span]]) -> bool:
    """„Колко е комисионата за имот 78 000 евро при 3%?“: one percent, one thing it can be, and not a change of the price."""
    if not _CUES["commission_percent"].label.search(text) or _CUES["commission_percent"].foreign.search(text):
        return False
    if any(place != span and _suffix(text, place[1])[0] == "percent" for places in found.values() for place in places):
        return False
    return bool(re.search(r"\b(?:при|от|по)\s*$", text[max(0, span[0] - 6) : span[0]], re.IGNORECASE)) and not re.match(r"\s*по-", text[tail:])


def _has_an_alternative(span: Span, kind: str, text: str, found: dict[Decimal, list[Span]]) -> bool:
    """„20 или 25 години“, „3-4%“: a second variant right beside the number, so the person has not said which one."""
    for spans in found.values():
        for other in spans:
            left, right = (other, span) if other[0] < span[0] else (span, other)
            if left == right or right[0] - left[1] > 24:
                continue
            left_kind, _unit_text, left_end = _suffix(text, left[1])
            right_kind = _suffix(text, right[1])[0]
            between = text[left_end : right[0]]
            word = bool(_OR_WORD.fullmatch(between)) and kind != "money"
            if not word and not _RANGE_DASH.fullmatch(between):
                continue
            if left_kind in (None, kind) and right_kind == kind or word and left_kind == kind and right_kind is None:
                return True
    return False


def _is_a_year(value: Decimal, text: str, start: int) -> bool:
    """„продажбите за 2024“: a bare year after a word about time, not a sum."""
    if value != value.to_integral_value() or not 1990 <= value <= 2099:
        return False
    return bool(re.search(r"\b(?:за|през|към|до|година|след|преди)\s*$", text[max(0, start - 12) : start], re.IGNORECASE))


def _whole_reading(operation: str, places: dict[str, Span], text: str, found: dict[Decimal, list[Span]], border: int, follow_up: bool = False) -> bool:
    """Whether the reading leaves out nothing that would change the sum: the current message's numbers, a stated VAT rate, the percent of this very amount."""
    used = list(places.values())
    unused = [span for spans in found.values() for span in spans if not any(s < span[1] and span[0] < e for s, e in used)]
    if border and any(start < border for start, _end in used) and any(start >= border for start, _end in unused):
        # „А при 3,5%?“, а моделът взима старите 4%: стойност от предишното съобщение само допълва сегашното.
        return False
    if operation in _LOANS and "principal" in places:
        # Втора сума или процент до цена без дума за кредит са собствени пари или дял на банката: заемът не е цялата цена.
        spare = [span for span in unused if span[0] >= (0 if places["principal"][0] < border else border) and _suffix(text, span[1])[0] in ("money", "percent")]
        if spare and not follow_up and not _is_the_loan(places["principal"], text):
            return False
    if operation in ("net_from_gross", "gross_from_net") and "vat_percent" not in places:
        # „с 9% ДДС“ без прочетена ставка щеше да мине с обичайните 20%.
        return not any(_suffix(text, end)[0] == "percent" and (start >= border or _standing("vat_percent", (start, end), text) == "own") for start, end in unused)
    if operation == "percent_of" and "percent" in places:
        start, end = places["percent"]
        words = _before(text, start, 1)
        if words and _CHANGES_BY.search(words[0]):
            return False
        if "amount" in places:
            amount = places["amount"]
            tail = _suffix(text, end)[2]
            # Процентът и сумата трябва да са съседи: в „3% от 78 000 евро и 20% ДДС“ двайсетте не са от тази сума.
            if end > amount[0] and any(e <= amount[0] and _suffix(text, e)[0] == "percent" and _PERCENT_OF.search(text[e : amount[0]]) for _s, e in unused):
                return False
            low, high = (tail, amount[0]) if end <= amount[0] else (amount[1], start)
            return not any(low <= s and e <= high for s, e in unused)
    return True


def _is_the_loan(span: Span, text: str) -> bool:
    """„кредит 90 000 евро“ is the loan; in „кредит за апартамент 100 000 евро“ the nearest word says it is the price."""
    around = _before(text, span[0], 3), _after(text, _suffix(text, span[1])[2], 1)
    return _distance(_CUES["principal"].label, *around) < min(99, _distance(_CUES["price"].label, *around))


def _spoken_sum(text: str) -> str:
    """„12000*1.2“, „Раздели 78 000 на 65“ and „Извади 1 100 от 80 000“ as an expression, when that is the whole message."""
    if (written := _ONLY_SUM.match(text)) and (written["end"] or re.search(r"[*×·÷+]", written["sum"])) and not (_CLOCK.search(text) or _DATE.search(text)):
        return written["sum"].strip()
    for pattern, order in _SPOKEN:
        if match := pattern.match(text):
            parts = [_MONEY_WORD.sub("", part).strip() for part in re.split(r"\s+(?:и|с)\s+", match["a"]) + ([match["b"]] if "b" in pattern.groupindex else [])]
            return order.join(parts if order != " - " else reversed(parts)) if len(_currencies(text)) < 2 else ""
    return ""


def _said_in_words(text: str) -> str:
    """„Колко прави 78 000 евро + 3% комисиона?“ and „… 100 000 евро, капаро 10%, колко остава?“ as an expression."""
    if len(_currencies(text)) > 1:
        return ""
    if asked := _HOW_MUCH_IS.match(text):
        body = _MONEY_WORD.sub("", asked["sum"])
        for pattern, sign in _SIGN_WORDS:
            body = pattern.sub(sign, body)
        body = " ".join(_SUM_LABEL.sub(" ", body).split())
        if body != asked["sum"].strip() and _EXPRESSION.fullmatch(body) and _OPERATOR_BETWEEN.search(body) and not _PAIR.fullmatch(body) and body.count("%") < 2:
            return body
    found = _numbers(text)
    spans = [(value, _suffix(text, span[1])[0]) for value, places in found.items() for span in places]
    shares, sums = [value for value, kind in spans if kind == "percent"], [value for value, kind in spans if kind == "money" or kind is None and value >= 1000]
    if _WHAT_REMAINS.search(text) and _TAKEN_OUT.search(text) and len(spans) == 2 and len(shares) == len(sums) == 1 and shares[0] < 100:
        return f"{sums[0]:,f} - {shares[0]:f}%".replace(",", " ")
    return ""


def _compact(text: str) -> str:
    """The signs written one way, no currency words and no spaces, so that „3 х 4 евро“ and „3*4“ compare equal."""
    if len(_currencies(text)) < 2:
        # С две валути думите остават: „10 000 евро + 5 000 лв“ не е сбор без курс.
        text = _MONEY_WORD.sub(" ", text)
    for pattern, sign in _SIGN_WORDS:
        text = pattern.sub(sign, text)
    for sign, plain in _SAME_SIGNS.items():
        text = text.replace(sign, plain)
    return re.sub(r"\s+", "", text)


def _expression(value: Any, text: str) -> str:
    """An expression the person really wrote: the same numbers and signs in the same order, whole, not a part of it."""
    if not isinstance(value, str) or len(value) > 2 * MAX_EXPRESSION:
        return ""
    body = " ".join(value.split()).strip().rstrip("?=").strip()
    if len(_currencies(body)) < 2:
        body = " ".join(_MONEY_WORD.sub(" ", body).split())
    if not body or len(body) > MAX_EXPRESSION or not _EXPRESSION.fullmatch(body) or not _OPERATOR_BETWEEN.search(body):
        return ""
    if _CLOCK.search(body) or _DATE.search(body) or (_PAIR.fullmatch(body) and not _is_a_sum(body, text)):
        return ""
    plain = _LABEL_WORD.sub(" ", _MONEY_WORD.sub(" ", text) if len(_currencies(text)) < 2 else text)
    if plain.count("%") > 1:
        # С два процента думите решават върху какво е вторият; такъв израз се взима само дословно.
        plain = text
    compact = _compact(body)
    for written in (_compact(plain), _compact(text)):
        for match in re.finditer(re.escape(compact), written):
            if not _goes_on(written, match.start(), match.end()):
                return body
        if compact in written:
            return ""
    return ""


def _is_a_sum(body: str, text: str) -> bool:
    """Two numbers with „-“ or „/“ between them are a sum when asked for („колко е 12/4“, „сметни 78 000 - 5 000“), not a range or an address."""
    place = re.search(r"\s*".join(re.escape(part) for part in body.split()), text)
    if place is None:
        return True
    before, after = text[: place.start()], text[place.end() :]
    spaced = bool(re.search(r"\s[-–—/]\s", body))
    return (bool(_ORDERED.search(before)) or spaced) and not _THING_AFTER.match(after)


def _goes_on(text: str, start: int, end: int) -> bool:
    """Whether the expression in the text is longer than this piece. „Сметни: 5 + 3.“ ends here; „2,5 + 3“ does not start at 5."""
    before, after = text[:start][-2:], text[end:][:2]
    if re.search(r"[\d(%+\-]$|[\d%)][*/.,]$", before) or before.endswith("**"):
        return True
    return bool(re.match(r"[\d%*/+\-)(]|[.,]\d|и\d", after))


def _currencies(text: str) -> set[str]:
    return {unit for unit, pattern in _CURRENCIES.values() if pattern.search(text)}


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
