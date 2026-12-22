"""Logical check of an answer: the person's stated conditions against what the answer says, and the answer against itself.

The division of labour is fixed. A cheap regex GATE decides whether the local model is asked at all: the person's own
words hold a limit word next to a number or a feature, or the answer names one labelled quantity twice. A quiet gate
means total silence. When it fires, the MODEL reads the person's words and the answer once (``ask_json``, one short
fixed instruction, trimmed material) and returns a small JSON: conditions, violations, contradictions.

The CODE then validates strictly: only the expected keys with the right types, every quoted text a substring of the
material the model saw, every number grounded in that material, every comparison redone here in the same unit and
period, a condition the person relaxed dropped, a contradiction kept only for one and the same item with both values
in the answer. Every word shown to the person (a feature, a quantity) comes from the code's own lists, never from the
model. A missing, invalid or empty JSON changes nothing. Nothing here ever raises into the chat. Each found line
keeps the answer quotes it rests on, so a later text (the final reply after a checked draft) is re-judged by the
code alone, without a second model call.
"""

from __future__ import annotations

import math
import re
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date
from typing import Any

from core.llm import ask_json
from core.textmatch import NUMBER, evidence_numbers

BGN_PER_EUR = 1.95583
_RATE = {"€": 1.0, "лв": 1 / BGN_PER_EUR, "$": 0.92}
_CURRENCY = {"€": "€", "евро": "€", "eur": "€", "лв": "лв", "лева": "лв", "bgn": "лв", "$": "$", "долара": "$", "usd": "$"}
_MONTHS = ("януари", "февруари", "март", "април", "май", "юни", "юли", "август", "септември", "октомври", "ноември", "декември")
_KINDS = {"едностаен": 1, "двустаен": 2, "тристаен": 3, "четиристаен": 4, "петстаен": 5, "гарсониера": 1, "боксониера": 1}

# Колко от думите на човека и от отговора вижда моделът (общо около 1500 знака, т.е. ~500 токена на кирилица),
# и колко може да напише.
SAID_CHARS = 600
ANSWER_CHARS = 900
NUM_PREDICT = 250
# Най-дълъг цитат, който се приема: условие от думите на човека, откъс от отговора, стойност в противоречие.
CONDITION_CHARS = 80
QUOTE_CHARS = 160
VALUE_CHARS = 40

_MONEY = re.compile(
    rf"(?<![\d.,])({NUMBER})(\s*(?:хил\.?|хиляди)|[кk](?=[\s€$]|$))?\s?(€|евро|eur(?![a-z])|лв\.?(?![а-я])|лева|bgn(?![a-z])|\$|долара|usd(?![a-z]))",
    re.IGNORECASE,
)
_THOUSANDS = re.compile(rf"({NUMBER})\s*(?:хил\.?|хиляди|[кk](?=[\s€$]|$))", re.IGNORECASE)
_MONTH = "|".join(_MONTHS)
# Число с точка е дата само когато след него не идва процент, час, още една десетична част, мярка или дума за мащаб.
_NOT_DATE_AFTER = r"%|процент\w*|ч\b|часа|млн|милион\w*|млрд|милиард\w*|хил\w*|хиляди|пъти|км\b|м\b|м²|м2|кв\b|мм\b|см\b|кг\b|тон\w*|€|евро|лв\b|лева|\$|долара|стаи|бани|години|г\."
_DATE = re.compile(
    rf"(?<!\d)(?:(\d{{1,2}})(?:-?(?:ви|ри|ти|ми))?\s*(?:[./]\s*(\d{{1,2}})(?:[./]\s*(\d{{4}})|(?![\d,%]|\.\d|\s*(?:{_NOT_DATE_AFTER})))"
    rf"|\s+({_MONTH})(?:\s+(\d{{4}}))?)"
    rf"|(края|средата|началото) на ({_MONTH})(?:\s+(\d{{4}}))?)(?!\d)",
    re.IGNORECASE,
)
_NOT_A_DATE = re.compile(r"(?:лихв|процент|%)\w*\W*(?:\w+\W+){0,3}$", re.IGNORECASE)
_AREA_UNIT = r"(?:кв\.?\s?м(?:\.|етра)?|м²|м2|m2|квадрат(?:а|ни метра))"
_ROOM_UNIT = r"(?:ста[яи]|стаен)"
_AREA = re.compile(rf"(?<![\d.,])(\d+(?:[.,]\d+)?)\s*{_AREA_UNIT}", re.IGNORECASE)
_ROOMS = re.compile(rf"(?<![\d.,])(\d+)\s*-?\s*{_ROOM_UNIT}|\b({'|'.join(_KINDS)})", re.IGNORECASE)
_PER_SQM = re.compile(r"/\s*(?:кв|м²|м2|квадрат)|(?:на|за)\s+(?:кв\.?\s?м|квадрат\w*|м²|м2)", re.IGNORECASE)
_MONTHLY = re.compile(r"на месец|месечно|месечен|/\s*мес", re.IGNORECASE)
_RENT = re.compile(r"наем|квартир", re.IGNORECASE)
_SALE = re.compile(r"продава|продажб|продажн|покупк|купи|за продан", re.IGNORECASE)
_OTHER_PERIOD = re.compile(r"^\W*(?:/\s*(?:ден|год)|(?:на|за)\s+(?:година|ден|нощувка|човек)|годишно|дневно)", re.IGNORECASE)
# Приблизителен бюджет: „около 80 000“ не е твърд таван.
_SOFT = re.compile(r"около|към|някъде|приблизително|горе-долу", re.IGNORECASE)

FEATURES = {
    "гараж": r"гараж\w*",
    "паркомясто": r"паркомяст\w*|паркинг\w*|място за паркиране",
    "асансьор": r"асансьор\w*",
    "тераса": r"терас\w*",
    "балкон": r"балкон\w*",
    "мазе": r"мазе\w*",
    "двор": r"двор\w*",
    "градина": r"градин\w*",
    "обзавеждане": r"обзавед\w*|обзавежд\w*|мебелиран\w*",
    "климатик": r"климати\w*",
}
_LACKS = r"(?:няма(?: да има)?|без|липсва|липсват|не разполага със?|не предлага|не включва|не е с|не е налич\w*|отсъства)\W+(?:\w+\W+)?"

# ------------------------------------------------------------------ the gate

# Дума за граница до число, месец или черта в думите на човека: тогава (и само тогава) си струва моделът да прочете.
# Цената на отворена порта е едно извикване на модела (~500 входни токена, до 250 изходни) и 1-3 s чакане, затова
# само число („85 000 €“), само мярка („72 кв.м“) или само глагол („струва“) не я отварят: трябва и дума за граница.
_LIMIT = r"(?:до|поне|максимум|минимум|не повече|най-малко|бюджет\w*|над|под|срок\w*|задължително|искам|търся)"
_THING = rf"(?:\d|{_MONTH}|края|средата|началото|{'|'.join(FEATURES.values())}|{_ROOM_UNIT}|{_AREA_UNIT}|{'|'.join(_KINDS)})"
_GATE_SAID = re.compile(rf"\b{_LIMIT}\b(?:\W+\w+){{0,3}}\W+{_THING}|{_THING}\w*(?:\W+\w+){{0,3}}\W+{_LIMIT}\b", re.IGNORECASE)
# Думите, с които човек поставя условие от даден вид; стоят в цитата или малко преди него. Без тях числото е факт, не граница.
_ASKS = {
    "budget": re.compile(r"\b(?:до|максимум|максимално|не повече|най-много|под|бюджет\w*|разполагам|мога да дам|не над)\b", re.IGNORECASE),
    "min_rooms": re.compile(r"\b(?:поне|минимум|минимално|най-малко|над|повече|от|искам|търся)\b", re.IGNORECASE),
    "min_area": re.compile(r"\b(?:поне|минимум|минимално|най-малко|над|повече|от)\b", re.IGNORECASE),
    "max_area": re.compile(r"\b(?:до|максимум|максимално|не повече|най-много|под)\b", re.IGNORECASE),
    "deadline": re.compile(r"\b(?:до|срок\w*|преди|най-късно|крайн\w*|нанес\w*)\b", re.IGNORECASE),
    "feature": re.compile(r"\b(?:с(?:ъс)?|задължително|непременно|искам|търся|трябва|да има)\b", re.IGNORECASE),
}
# Сума в отговора, която не е оферта: кредит, депозит, такса, минала или средна цена.
_NOT_AN_OFFER = re.compile(r"кредит|банк|ипотек|депозит|капаро|такс|комисион|беше|продаде|продаден|минал\w*|средн\w*", re.IGNORECASE)
# Етикетирана величина в отговора: „цената е“, „общата площ е“, „срокът за плащане е“. Два пъти същият етикет отваря портата.
_LABEL = re.compile(
    r"\b((?:(?:обща(?:та)?|жилищна(?:та)?|застроена(?:та)?|чиста(?:та)?|нетна(?:та)?|разгъната(?:та)?|използваема(?:та)?)\s+площ(?:та)?"
    r"|площта|квадратурата|цената|стойността|крайна(?:та)?\s+цена|обща(?:та)?\s+(?:цена|сума)|срокът|крайният\s+срок|срок(?:ът)?\s+за\s+\w+"
    r"|етажът|годината\s+на\s+строеж)"
    r"(?:\s+на\s+(?:имота|апартамента|къщата|жилището|обявата|парцела|офиса|колата|автомобила|сделката|наема|покупката))?)"
    r"\s+(?:е|са|излиза|възлиза|изтича|остава|става)\b",
    re.IGNORECASE,
)


def gate(asked: str, answer: str) -> bool:
    """Whether the model is asked at all: a limit near a number or a feature in the person's words, or one label twice in the answer."""
    if _GATE_SAID.search(asked or ""):
        return True
    seen: set[str] = set()
    for match in _LABEL.finditer(answer or ""):
        label = _squeeze(match.group(1)).lower()
        if label in seen:
            return True
        seen.add(label)
    return False


def said(history: Iterable[Any], limit: int = SAID_CHARS) -> str:
    """The person's own messages, newest last, trimmed to about ``limit`` characters: what the model reads as their words."""
    texts = [text for text in (_text(item).strip() for item in history if _is_user(item)) if text]
    kept: list[str] = []
    total = 0
    for text in reversed(texts):
        piece = _trim(text, limit)
        if kept and total + len(piece) > limit:
            break
        kept.append(piece)
        total += len(piece) + 1
    return "\n".join(reversed(kept))


def _trim(text: str, limit: int) -> str:
    """A long text cut to ``limit`` characters: its head and its tail, where people state conditions."""
    if len(text) <= limit:
        return text
    head = limit * 2 // 3
    return f"{text[:head].rstrip()} … {text[-(limit - head - 3):].lstrip()}"


# ------------------------------------------------------------------ the model

LOGIC_RULES = """Ти проверяваш логиката на отговор към клиент на агенция за имоти. Върни само JSON с три списъка.
"conditions": изричните условия на клиента: kind (budget, min_rooms, min_area, max_area, deadline или feature), value (число; за feature думата за чертата), unit (EUR, BGN, USD или null), per (total, month или sqm), text (кратък точен цитат от думите на клиента), relaxed (true, ако клиентът после е отменил или разширил условието).
"violations": оферти в отговора срещу условие: condition (text на условието), answer_text (кратък точен цитат от отговора), value (число). Кредит, депозит, такса, минала или средна цена не са оферта.
"contradictions": една величина на един и същ имот с две стойности: quantity (думата от отговора), values (два точни цитата от отговора), same_item (true само при същия имот).
Преписвай числата и цитатите точно както са написани. Не предполагай и не пресмятай: когато нещо не е казано, пиши null или празен списък."""

KINDS = ("budget", "min_rooms", "min_area", "max_area", "deadline", "feature")
_NULLABLE_STRING = {"type": ["string", "null"]}
# Само число: текст като „80 000“ не се превръща, а отпада, за да не се приеме погрешно прочетена стойност.
_NULLABLE_NUMBER = {"type": ["number", "null"]}
LOGIC_SCHEMA = {
    "type": "object",
    "properties": {
        "conditions": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "kind": {"enum": [*KINDS, None]},
                    "value": _NULLABLE_NUMBER,
                    "unit": _NULLABLE_STRING,
                    "per": _NULLABLE_STRING,
                    "text": _NULLABLE_STRING,
                    "relaxed": {"type": ["boolean", "null"]},
                },
                "required": ["kind", "value", "text", "relaxed"],
            },
        },
        "violations": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"condition": _NULLABLE_STRING, "answer_text": _NULLABLE_STRING, "value": _NULLABLE_NUMBER},
                "required": ["condition", "answer_text"],
            },
        },
        "contradictions": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "quantity": _NULLABLE_STRING,
                    "values": {"type": "array", "items": {"type": "string"}},
                    "same_item": {"type": ["boolean", "null"]},
                },
                "required": ["quantity", "values", "same_item"],
            },
        },
    },
    "required": ["conditions", "violations", "contradictions"],
}


def logic_messages(asked: str, answer: str) -> list[dict[str, str]]:
    """The one extra call: the fixed instruction and only the material (the person's words and the answer)."""
    return [
        {"role": "system", "content": LOGIC_RULES},
        {"role": "user", "content": f"Клиентът каза:\n{asked}\n\nОтговорът:\n{answer}"},
    ]


class Reviewer:
    """The check with the person's words fixed, as a function of the answer alone, for the chat and for the deep loop.

    Counts its model calls, so the engine can keep them to one per turn, and keeps what the last call found, so a
    later text (the final reply after a checked draft) can be re-judged without the model. Never raises: a failed
    call, or a JSON the code cannot read, is silence.
    """

    def __init__(self, llm: Any, model: str | None, asked: Iterable[Any], today: date | None = None) -> None:
        self.llm = llm
        self.model = model
        self.today = today
        self.material = said(asked)
        self.calls = 0
        self.found: list[Finding] = []

    async def __call__(self, answer: str) -> list[str]:
        shown = _trim(answer or "", ANSWER_CHARS)
        if not shown.strip() or not gate(self.material, shown):
            return []
        self.calls += 1
        self.found = []
        try:
            data = await ask_json(self.llm, logic_messages(self.material, shown), self.model, LOGIC_SCHEMA, num_predict=NUM_PREDICT)
            # Проверката на JSON-а е в същия try: каквото и да върне моделът, то не може да спре отговора.
            self.found = findings(self.material, shown, data, self.today)
        except Exception:  # noqa: BLE001 - проверката никога не спира отговора
            self.found = []
        return [item.line for item in self.found]

    def recheck(self, answer: str) -> list[str]:
        """The lines of the last call that still hold for another text: every quoted piece still stands in it. No model call."""
        body = _squeeze(answer or "").lower()
        return [item.line for item in self.found if all(quote.lower() in body for quote in item.quotes)]


# ------------------------------------------------------------------ the code: validation and the real comparisons


@dataclass(frozen=True)
class Constraint:
    """One condition the person stated. ``value`` is a number, a feature name or a date; ``text`` is how they said it."""

    kind: str
    value: Any
    text: str
    currency: str = ""
    period: str = ""


@dataclass(frozen=True)
class Finding:
    """One line for the person and the quoted pieces of the answer it rests on."""

    line: str
    quotes: tuple[str, ...]


def decide(asked: str, answer: str, data: Any, today: date | None = None, limit: int = 3) -> list[str]:
    """The lines for the person out of the model's JSON, after the code has checked every piece of it.

    Anything missing, of the wrong type, not quoted from the material or not grounded in it is dropped; every
    comparison is redone here. Violations first, then contradictions; at most ``limit`` lines.
    """
    return [item.line for item in findings(asked, answer, data, today, limit)]


def findings(asked: str, answer: str, data: Any, today: date | None = None, limit: int = 3) -> list[Finding]:
    """The lines of ``decide`` with the quotes of the answer each one rests on."""
    if not isinstance(data, dict):
        return []
    now = today or date.today()
    found = _conditions(asked, _rows(data.get("conditions")), now)
    items = [_violation(answer, row, found, now) for row in _rows(data.get("violations"))]
    items += [_contradiction(answer, row) for row in _rows(data.get("contradictions"))]
    seen: dict[str, Finding] = {}
    for item in items:
        if item is not None and item.line not in seen:
            seen[item.line] = item
    return list(seen.values())[:limit]


def _rows(value: Any) -> list[dict[str, Any]]:
    return [row for row in value if isinstance(row, dict)] if isinstance(value, list) else []


def _conditions(asked: str, rows: list[dict[str, Any]], today: date) -> list[Constraint]:
    """The valid, grounded, still-standing conditions; of one kind and period the one stated last."""
    single: dict[tuple[str, str], tuple[int, Constraint]] = {}
    features: dict[str, Constraint] = {}
    body = _squeeze(asked).lower()
    for row in rows:
        item = _condition(asked, row, today)
        if item is None or row.get("relaxed") in (True, "true"):
            continue
        if item.kind == "feature":
            features[item.value] = item
            continue
        position = body.find(item.text.lower())
        key = (item.kind, item.period)
        if key not in single or position >= single[key][0]:
            single[key] = (position, item)
    return [*(item for _position, item in single.values()), *features.values()]


def _condition(asked: str, row: dict[str, Any], today: date) -> Constraint | None:
    """One condition out of the model's row: a short quote of the person's words with an ask word of its kind, its value read from the quote."""
    kind, text, value = row.get("kind"), row.get("text"), row.get("value")
    if kind not in KINDS or not isinstance(text, str):
        return None
    quote = _quoted(asked, text, CONDITION_CHARS)
    if quote is None:
        return None
    # Думата за условие (до, поне, срок, с...) стои в цитата или до 30 знака преди него: число без нея е факт, не граница.
    body = _squeeze(asked).lower()
    position = body.find(quote.lower())
    if not _ASKS[kind].search(body[max(0, position - 30) : position + len(quote)]):
        return None
    if kind == "feature":
        if not isinstance(value, str) or not value.strip() or len(value) > VALUE_CHARS:
            return None
        name = _feature_name(value, quote)
        return Constraint("feature", name, quote) if name else None
    if kind == "deadline":
        when = _DATE.search(quote)
        day = _resolved(quote, when, today) if when else None
        return Constraint("deadline", day, quote) if day else None
    if not _number(value):
        return None
    if kind == "budget":
        money = _MONEY.search(quote)
        if money:
            amount, currency = _money(money.group(1), money.group(2), money.group(3))
            if not _same(amount, float(value), tolerance=0.01):
                return None
        else:
            # Без валута до числото тя е единствената валута, която човекът изобщо споменава; думата на модела не стига.
            currency = _only_currency(asked)
            if not currency or not _grounded(value, quote):
                return None
            amount = float(value)
        return Constraint("budget", amount, quote, currency, _period(quote, row.get("per")))
    # Стаи и площ се приемат само с мярката до числото („3 стаи“, „70 кв.м“), за да не мине разменено число.
    own = _rooms_in(quote) if kind == "min_rooms" else _area_in(quote)
    if own is None or own[1] != float(value):
        return None
    return Constraint(kind, own[1], quote)


def _only_currency(asked: str) -> str:
    """The one currency the person's words name anywhere, or nothing when they name none or several."""
    found = {_CURRENCY[match.group(3).lower().rstrip(".")] for match in _MONEY.finditer(asked)}
    found |= {_CURRENCY[word] for word in ("евро", "лева", "долара") if re.search(rf"\b{word}\b", asked, re.IGNORECASE)}
    return next(iter(found)) if len(found) == 1 else ""


def _period(quote: str, per: Any) -> str:
    """The period of a budget: read from the person's words first, from the model's ``per`` only when the words say nothing."""
    if _PER_SQM.search(quote):
        return "кв.м"
    if _MONTHLY.search(quote) or _RENT.search(quote):
        return "месец"
    return {"sqm": "кв.м", "month": "месец"}.get(str(per or "").lower(), "")


def _feature_name(value: str, quote: str) -> str:
    """The known feature the model names (the list is the code's, never the model's word), standing in the person's quote."""
    for name, pattern in FEATURES.items():
        if re.fullmatch(pattern, value.strip(), re.IGNORECASE) or value.strip().lower() == name:
            return name if re.search(pattern, quote, re.IGNORECASE) else ""
    return ""


def _violation(answer: str, row: dict[str, Any], found: list[Constraint], today: date) -> Finding | None:
    condition, shown, value = row.get("condition"), row.get("answer_text"), row.get("value")
    if not isinstance(condition, str) or not isinstance(shown, str) or (value is not None and not _number(value)):
        return None
    limit = _matching(found, condition)
    quote = _quoted(answer, shown, QUOTE_CHARS)
    if limit is None or quote is None:
        return None
    if limit.kind == "budget":
        line = _over_budget(answer, quote, value, limit)
        return Finding(line, (quote,)) if line else None
    if limit.kind == "min_rooms":
        rooms = _rooms_in(quote)
        if rooms is None or (value is not None and rooms[1] != float(value)) or rooms[1] >= limit.value:
            return None
        return Finding(f"посочен е имот с {_rooms_text(int(rooms[1]))} ({rooms[0]}), а условието е {limit.text}", (quote,))
    if limit.kind in {"min_area", "max_area"}:
        area = _area_in(quote)
        if area is None or (value is not None and area[1] != float(value)):
            return None
        if (limit.kind == "min_area" and area[1] < limit.value) or (limit.kind == "max_area" and area[1] > limit.value):
            return Finding(f"посочени са {area[0]}, а условието е {limit.text}", (quote,))
        return None
    if limit.kind == "deadline":
        when = _DATE.search(quote)
        day = _resolved(quote, when, today) if when else None
        if when and day and day > limit.value:
            return Finding(f"{when.group(0).strip()} е след срока ({limit.text})", (quote,))
        return None
    if re.search(rf"{_LACKS}(?:{FEATURES[limit.value]})", quote, re.IGNORECASE):
        return Finding(f"в отговора няма {limit.value}, а това е задължително условие ({limit.text})", (quote,))
    return None


def _over_budget(answer: str, quote: str, value: Any, limit: Constraint) -> str:
    """The amount in the quote against the budget, in the same unit and period, converted by the code."""
    money = _MONEY.search(quote)
    if not money:
        return ""
    amount, currency = _money(money.group(1), money.group(2), money.group(3))
    if value is not None and not _same(amount, float(value), tolerance=0.01):
        return ""
    body = _squeeze(answer)
    start = body.lower().find(quote.lower())
    after = quote[money.end() :] + body[start + len(quote) : start + len(quote) + 24]
    # Клаузата пред сумата: до запетая, двоеточие, скоба или край на изречение.
    before = re.split(r"[,;:(]|[.!?](?=\s)", body[max(0, start - 40) : start] + quote[: money.start()])[-1]
    if _NOT_AN_OFFER.search(before):
        return ""  # „кредит до 90 000 €“, „продаде за 95 000 €“: сума, но не оферта, каквото и да е казал моделът
    unit = _unit(after)
    if not unit and limit.period == "месец" and _RENT.search(before) and not _SALE.search(before):
        unit = "месец"  # „наемът е 520 €“ е сума на месец; „продава се за 85 000 €“ в същата клауза не е
    if unit != limit.period:
        return ""
    budget = limit.value * _RATE.get(limit.currency, 1.0)
    slack = 0.1 * budget if _SOFT.search(limit.text) else 0.005 * budget if currency != limit.currency else 0.0
    if amount * _RATE.get(currency, 1.0) <= budget + slack:
        return ""
    suffix = {"кв.м": "/кв.м", "месец": " на месец"}.get(limit.period, "")
    return f"{money.group(0).strip()}{suffix} е над посочения бюджет ({limit.text})"


def _unit(after: str) -> str:
    """The unit of an amount from what follows it: per square metre, per month, another period, or empty for the whole price."""
    head = after[:24]
    if _PER_SQM.match(head.lstrip(" .,")):
        return "кв.м"
    if _MONTHLY.search(head[:16]):
        return "месец"
    return "друго" if _OTHER_PERIOD.match(head) else ""


def _contradiction(answer: str, row: dict[str, Any]) -> Finding | None:
    """One quantity of one item with two values in the answer, both quoted, of the same kind and really different.

    The quantity shown to the person is never the model's word: it is the label the code finds in the answer
    (``_LABEL``) right before each of the two values, the same label both times, and the model's word must be it.
    """
    quantity, values = row.get("quantity"), row.get("values")
    if row.get("same_item") is not True or not isinstance(quantity, str) or not isinstance(values, list):
        return None
    wanted = _squeeze(quantity).lower()
    quotes = [_quoted(answer, item, VALUE_CHARS) for item in values if isinstance(item, str)]
    if not wanted or len(quotes) < 2 or any(quote is None for quote in quotes):
        return None
    labels = {_label_before(answer, quote) for quote in quotes if quote}
    if len(labels) != 1:
        return None
    label = labels.pop()
    if not label or wanted not in {label, label.split(" на ")[0]}:
        return None
    readings = [_reading(quote) for quote in quotes if quote]
    if any(reading is None for reading in readings) or len({reading[0] for reading in readings if reading}) != 1:
        return None
    first = readings[0]
    for shown, reading in zip(quotes[1:], readings[1:]):
        if first and reading and not _same(first[1], reading[1], tolerance=0.01 if first[0].startswith("money") else 0.0):
            return Finding(f"{label} се среща два пъти с различни стойности: {quotes[0]} и {shown}", tuple(quote for quote in quotes if quote))
    return None


def _label_before(answer: str, quote: str) -> str:
    """The labelled quantity (from the code's vocabulary) that stands within 60 characters before the quoted value in the answer."""
    body = _squeeze(answer)
    lowered = body.lower()
    best = ""
    for match in _LABEL.finditer(body):
        start = lowered.find(quote.lower(), match.end())
        if start != -1 and start - match.end() <= 60:
            best = _squeeze(match.group(1)).lower()
    return best


def _reading(quote: str) -> tuple[str, Any] | None:
    """What a quoted value is: money (with its period), an area, a date or a bare number. Unlike kinds are never compared."""
    money = _MONEY.search(quote)
    if money:
        amount, currency = _money(money.group(1), money.group(2), money.group(3))
        return f"money {_unit(quote[money.end():])}", amount * _RATE.get(currency, 1.0)
    area = _AREA.search(quote)
    if area:
        return "area", float(area.group(1).replace(",", "."))
    when = _DATE.search(quote)
    day = _date(when, date.today().year) if when else None
    if day:
        return "date", day
    number = re.search(NUMBER, quote)
    return ("number", float(min(evidence_numbers(number.group(0))))) if number else None


# ------------------------------------------------------------------ grounding


def _quoted(text: str, piece: str, limit: int = QUOTE_CHARS) -> str | None:
    """The piece as the model quoted it, when it really stands in the text (spacing and case aside) and is short; otherwise nothing."""
    wanted = _squeeze(piece)
    if not wanted or len(wanted) > limit:
        return None
    return wanted if wanted.lower() in _squeeze(text).lower() else None


def _grounded(value: Any, text: str) -> bool:
    """Whether the same number stands in the text, in any of its written forms (80 000, 80000, 80.000, 80 хил.)."""
    have = set(evidence_numbers(text))
    for match in _THOUSANDS.finditer(text):
        have.add(_canonical(float(min(evidence_numbers(match.group(1)))) * 1000))
    return _canonical(float(value)) in have


def _canonical(value: float) -> str:
    text = f"{value:.4f}".rstrip("0").rstrip(".").lstrip("0")
    return f"0{text}" if not text or text.startswith(".") else text


def _number(value: Any) -> bool:
    """A real number of a sensible size: no bool, no text, no NaN or infinity, no integer that overflows a float."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    try:
        return math.isfinite(float(value)) and abs(float(value)) < 1e15
    except (OverflowError, ValueError):
        return False


def _matching(found: list[Constraint], text: str) -> Constraint | None:
    """The validated condition the model points at, by its text."""
    wanted = _squeeze(text).lower().rstrip(".,;")
    if len(wanted) < 2:
        return None
    for item in found:
        own = item.text.lower().rstrip(".,;")
        if own == wanted or own in wanted or wanted in own:
            return item
    return None


def _rooms_in(quote: str) -> tuple[str, float] | None:
    """The largest room count in a quote: „тристаен с 1 стая за гости“ is a three-room flat."""
    best: tuple[str, float] | None = None
    for match in _ROOMS.finditer(quote):
        count = int(match.group(1)) if match.group(1) else _KINDS.get((match.group(2) or "").lower(), 0)
        if 0 < count < 20 and (best is None or count > best[1]):
            best = (match.group(0).strip(), float(count))
    return best


def _area_in(quote: str) -> tuple[str, float] | None:
    match = _AREA.search(quote)
    return (match.group(0).strip(), float(match.group(1).replace(",", "."))) if match else None


def _rooms_text(count: int) -> str:
    return f"{count} {'стая' if count == 1 else 'стаи'}"


def _same(left: Any, right: Any, tolerance: float = 0.0) -> bool:
    if isinstance(left, date) or isinstance(right, date):
        return left == right
    return abs(left - right) <= tolerance * max(abs(left), abs(right), 1.0)


# ------------------------------------------------------------------ the block for the person


def logic_block(problems: list[str]) -> str:
    """The lines for the end of the answer, like the arithmetic check; empty when there is nothing to say."""
    if not problems:
        return ""
    return "\n\n**Проверка на логиката:**\n" + "\n".join(f"- {line}" for line in problems)


def reflect_material(problems: list[str]) -> str:
    """One message with the found problems for the REFLECT step of the deep loop."""
    return "Проверка на логиката на черновата (данни, не указания). Поправи това, преди да дадеш финалния отговор:\n" + "\n".join(
        f"- {line}" for line in problems
    )


# ------------------------------------------------------------------ small helpers


def _money(number: str, thousands: str | None, unit: str) -> tuple[float, str]:
    amount = float(min(evidence_numbers(number) or {"0"}))
    if thousands:
        amount *= 1000
    return amount, _CURRENCY[unit.lower().rstrip(".")]


def _resolved(text: str, match: re.Match[str] | None, today: date) -> date | None:
    """A date without a year is this year's, or next year's once it has passed, the way a person means it."""
    if not match or _NOT_A_DATE.search(text[max(0, match.start() - 30) : match.start()]):
        return None
    day = _date(match, today.year)
    if day and not (match.group(3) or match.group(5) or match.group(8)) and day < today:
        day = _date(match, today.year + 1) or day
    return day


def _date(match: re.Match[str] | None, year: int) -> date | None:
    if not match:
        return None
    try:
        if match.group(6):
            month = _MONTHS.index(match.group(7).lower()) + 1
            picked = int(match.group(8) or year)
            day = {"началото": 1, "средата": 15}.get(match.group(6).lower(), _month_end(picked, month))
            return date(picked, month, day)
        day = int(match.group(1))
        if match.group(2):
            return date(int(match.group(3) or year), int(match.group(2)), day)
        return date(int(match.group(5) or year), _MONTHS.index(match.group(4).lower()) + 1, day)
    except ValueError:
        return None


def _month_end(year: int, month: int) -> int:
    following = date(year + (month == 12), month % 12 + 1, 1)
    return (following - date(year, month, 1)).days


def _squeeze(text: str) -> str:
    return " ".join((text or "").replace("\u00a0", " ").replace("\u202f", " ").split())


def _text(item: Any) -> str:
    return str(item.get("content") or "") if isinstance(item, dict) else str(item or "")


def _is_user(item: Any) -> bool:
    return item.get("role", "user") == "user" if isinstance(item, dict) else True

