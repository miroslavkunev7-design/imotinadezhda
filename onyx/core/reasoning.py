"""Logical check of an answer: the person's own conditions against what it offers, and the answer against itself.

The CODE reads the conditions out of the person's words (a budget, rooms, an area, a deadline, a wanted feature) and
compares them with the numbers of the answer, in one unit and period; it also looks for one labelled quantity with two
values. An answer that names the problem itself („малко над бюджета Ви“, „за съжаление няма гараж“), a number that is
not an offer (a loan, a deposit, an old price) and an alternative („с гараж или паркомясто“) are no suspicion.

Only a suspicion reaches the local MODEL, in one short call: is number 1 a real problem? The model never supplies a
number or a word of the line, it can only drop suspicions, so an ordinary answer costs no call and a slow, broken or
silent model changes nothing. A later text (the final reply after a checked draft) is judged again by the code alone.
Nothing here ever raises into the chat.
"""

from __future__ import annotations

import asyncio
import re
from collections.abc import Iterable, Iterator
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

# Колко от думите на човека се чете за условия и колко от отговора се сверява (само код, без модел).
SAID_CHARS = 1200
CHECKED_CHARS = 8000
# Колко от тях вижда моделът: само изреченията около съмнението, общо около 250 токена, и отговор от няколко знака.
ASKED_CHARS = 300
ANSWER_CHARS = 450
NUM_PREDICT = 40
# Отговорът вече е готов: проверката не го задържа повече от толкова.
LOGIC_SECONDS = 20.0
MAX_LINES = 3

_MONEY = re.compile(
    rf"(?<![\d.,])({NUMBER})(\s*(?:хиляди|хил\.?)|[кk](?=[\s€$]|$))?\s?(€|евро|eur(?![a-z])|лв\.?(?![а-я])|лева|bgn(?![a-z])|\$|долара|usd(?![a-z]))",
    re.IGNORECASE,
)
_BARE_AMOUNT = re.compile(rf"(?<![\d.,])({NUMBER})(\s*(?:хиляди|хил\.?)|[кk](?=[\s€$]|$))?(?!\s*(?:%|€|\$|евро|лв|лева|долара|кв|м2|м²|км|ст|г\.|год|мес|ч\b|\d))", re.IGNORECASE)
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
_AREA = re.compile(rf"(?<![\d.,])(\d+(?:[.,]\d+)?)\s*{_AREA_UNIT}", re.IGNORECASE)
_ROOM = rf"(?:\d+\s*-?\s*(?:ста[яи]|стаен)|(?:{'|'.join(_KINDS)})\w*)"
_ROOMS = re.compile(rf"(?<![\d.,])(\d+)\s*-?\s*(?:ста[яи]|стаен)|\b({'|'.join(_KINDS)})", re.IGNORECASE)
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

# ------------------------------------------------------------------ the person's conditions

# Думите, с които човек поставя условие от даден вид; стоят до 30 знака преди числото. Без тях то е факт, не граница.
_ASKS = {
    "budget": re.compile(r"\b(?:до|максимум|максимално|не повече|най-много|(?<!не )под|бюджет\w*|разполагам|мога да дам|не над)\b", re.IGNORECASE),
    "min_rooms": re.compile(r"\b(?:поне|минимум|минимално|най-малко|искам|търся|търси|трябва)\b", re.IGNORECASE),
    "min_area": re.compile(r"\b(?:поне|минимум|минимално|най-малко|(?<!не )над|(?<!не )повече)\b", re.IGNORECASE),
    "max_area": re.compile(r"\b(?:до|максимум|максимално|не повече|най-много|(?<!не )под)\b", re.IGNORECASE),
    "deadline": re.compile(r"\b(?:до|срок\w*|преди|най-късно|крайн\w*|нанес\w*)\b", re.IGNORECASE),
    "feature": re.compile(r"\b(?:с(?:ъс)?|задължително|непременно|искам|търся|търси|трябва|да има)\b", re.IGNORECASE),
}
_VERB = re.compile(r"^(?:искам|търся|търси|трябва)\s+(?:да има\s+)?", re.IGNORECASE)
_AFTER_ASKS = re.compile(r"^\W{0,2}(?:максимум|максимално|най-много|е (?:таванът|бюджетът|максимумът|максимум))", re.IGNORECASE)
# Обратното на условие: „не под 80 000“, „продавам за…“, „не искам гараж“, „до 3 стаи“ (горна, не долна граница).
_NOT_THE_LIMIT = {
    "budget": re.compile(r"\bне под\b|\bпоне\b|\bминимум\b|\bнай-малко\b|\bпродам\b|\bпродавам\w*|\bпродава\b|кредит|заем|самоучаст|вноск|заплат|комисион|ремонт|капаро|депозит|такс", re.IGNORECASE),
    "min_rooms": re.compile(r"\bне\s+(?:искам|търся|ми трябва)|\bбез\b|\bпродам\b|\bпродавам\w*|\b(?:до|максимум|не повече от|най-много)\W+$", re.IGNORECASE),
    "min_area": re.compile(r"\bне\s+(?:искам|търся|повече|над)\b|\bпродам\b|\bпродавам\w*", re.IGNORECASE),
    "max_area": re.compile(r"\bне под\b|\bпоне\b|\bминимум\b|\bпродам\b|\bпродавам\w*", re.IGNORECASE),
    "deadline": re.compile(r"\bне\s+(?:преди|по-рано)|\bслед\W+$", re.IGNORECASE),
    "feature": re.compile(r"\bне\s+(?:искам|търся|ми трябва|държа|е (?:нуж|задължит)\w*)|\bбез\b|\bпродам\b|\bпродавам\w*", re.IGNORECASE),
}
# Вариант до условието: „гараж или паркомясто“, „тристаен, може и двустаен“. Кое от двете е условието, не е казано.
_OR = r"(?:\bили\b|\bможе и\b|\bстава и\b|\bок е и\b|\bразглеждам и\b|/)"
_EITHER_ROOM = re.compile(rf"{_ROOM}\W+(?:[\w-]+\W+){{0,3}}?{_OR}\W*(?:[\w-]+\W+){{0,3}}?{_ROOM}|{_OR}\W*(?:[\w-]+\W+){{0,2}}?{_ROOM}|{_ROOM}\W*{_OR}", re.IGNORECASE)
_ANY_FEATURE = "|".join(FEATURES.values())
_EITHER_FEATURE = re.compile(rf"(?:{_ANY_FEATURE})\W+(?:[\w-]+\W+){{0,2}}?{_OR}|{_OR}\W*(?:[\w-]+\W+){{0,2}}?(?:{_ANY_FEATURE})", re.IGNORECASE)
# По-късно човекът сам вдига тавана: „може и малко над бюджета“, „покажи и по-скъпи“.
_BUDGET_LIFTED = re.compile(r"(?:може|мога|готов\w*|склон\w*|нека)\W+(?:[\w-]+\W+){0,3}(?:над|повече|надвиш\w*|по-скъп\w*)|\bпо-скъп\w*", re.IGNORECASE)

# ------------------------------------------------------------------ what in the answer is no violation

# Сума в отговора, която не е оферта: кредит, депозит, такса, минала, оценена или средна цена, събрани лихви, самият бюджет.
_NOT_AN_OFFER = re.compile(
    r"кредит|банк|ипотек|депозит|капаро|такс|комисион|беше|бяха|продаде|продаден|продадо|минал\w*|средн\w*|\bстар\w*|първоначалн|искаха|\bсвали|\bнамал|оценк|оценен|застрахов"
    r"|лихв|\bвърн|спест|\bмежду\b|вдигн|бюджет|самоучаст|вноск|данък|данъц|мито|ддс|ремонт|разход|\bвместо\b|пазарн\w* (?:цен|стойн)|обикновено|в района|\bоста(?:в|н|т)\w+",
    re.IGNORECASE,
)
# „двустаен за 75 000 € с 3% комисиона“ е оферта; „двустайният, който беше продаден“ не е.
_NO_LONGER = re.compile(r"\bбеше\b|\bбяха\b|продаде|продаден|продадо|\bминал|\bсредн|обикновено|в района", re.IGNORECASE)
# „Цената е 100 000 евро“ над предишния бюджет: човекът вече говори за друга цена.
_PRICE_IS = re.compile(r"(?:\bцена\w*\W+(?:[\w-]+\W+){0,2}?(?:е|става)|\bструва)\s*$", re.IGNORECASE)
_SAYS_WHAT_IT_IS = re.compile(r"^\W*(?:е|са|беше)\s+(?:\w+\s+)?(?:оценк|кредит|депозит|капаро|бюджет|застрахов|такс|средн|пазарн)", re.IGNORECASE)
_FROM_X = re.compile(rf"\bот\s+{NUMBER}\s*(?:€|евро|лв\.?|лева)?\s*(?:на|до|-|–)?\s*$", re.IGNORECASE)
_TO_Y = re.compile(rf"^\s*(?:на|до|-|–)\s*{NUMBER}", re.IGNORECASE)
_FROM = re.compile(r"\bот\s*$", re.IGNORECASE)
# Отговорът сам казва, че офертата е над бюджета или че нещо липсва: същото не се повтаря отдолу.
_SAYS_OVER = re.compile(
    r"(?:над|извън|надвиш\w*|надхвърл\w*|превиш\w*|повече от)\W+(?:\w+\W+){0,3}(?:бюджет|таван|лимит|посочен|планиран)|бюджет\w*\W+(?:\w+\W+){0,3}(?:надвиш|надхвърл|превиш|вдигн|увелич)"
    r"|по-скъп|не (?:[вт]и )?предлагам|ако (?:сте|си) (?:склон|готов)|(?:вдигн|увелич)\w*\W+(?:\w+\W+){0,2}бюджет",
    re.IGNORECASE,
)
_ADMITS = re.compile(r"за съжаление|\bно\b|\bобаче\b|\bмакар\b|въпреки|може да се|точно както|не отговаря|вместо|\bсамо\b", re.IGNORECASE)
_INSTEAD = re.compile(r"\bвместо\b|\bне\s+(?:е\b|са\b|[вт]и\s+предлагам|предлагам)|\bняма\w*\b|\bосвен\b|\bотпад|\bизключ", re.IGNORECASE)

# Етикетирана величина в отговора: „цената е“, „общата площ е“, „срокът за плащане е“.
_LABEL = re.compile(
    r"\b((?:(?:обща(?:та)?|жилищна(?:та)?|застроена(?:та)?|чиста(?:та)?|нетна(?:та)?|разгъната(?:та)?|използваема(?:та)?)\s+площ(?:та)?"
    r"|площта|квадратурата|цената|стойността|крайна(?:та)?\s+цена|обща(?:та)?\s+(?:цена|сума)|срокът|крайният\s+срок|срок(?:ът)?\s+за\s+\w+"
    r"|етажът|годината\s+на\s+строеж)"
    r"(?:\s+на\s+(?:имота|апартамента|къщата|жилището|обявата|парцела|офиса|колата|автомобила|сделката|наема|покупката))?)"
    r"\s+(?:е|са|излиза|възлиза|изтича|остава|става)\b",
    re.IGNORECASE,
)
# С такава дума двете стойности са обяснени: със и без ДДС, по документи и реално, преди и сега, първи и втори имот.
_EXPLAINED = re.compile(
    r"\b(?:с|със|без)\s+(?:включен\w*\s+)?(?:ддс|гараж\w*|паркомяст\w*|обзавежд\w*|мазе\w*|ремонт\w*|отстъпк\w*)|по документи|реално|\bпреди\b|\bсега\b|\bстар\w*|\bнов\w*"
    r"|\bпърв\w*|\bвтор\w*|\bдруг\w*|\bедин\w*|\bедна\w*|вариант|\bслед\b|\bако\b|\bпри\b|в брой|изплащане|\bбеше\b",
    re.IGNORECASE,
)
# Дата, до която имотът е на човека; „данъкът се плаща до 30 април“ не е такава.
_READY = re.compile(r"готов|нанас|нанес|освобо|свобод|предав|завърш|достав|пристиг", re.IGNORECASE)
_NEXT_ITEM = re.compile(r"\n\s*(?:\d+[.)]|[-*•]|#|\n)", re.IGNORECASE)
_SENTENCE = re.compile(r"(?<=[.!?…])\s+(?=[\"„*(#\-–•]*[A-ZА-Я0-9])|\n+")


@dataclass(frozen=True)
class Condition:
    """One condition the person stated. ``value`` is a number, a feature name or a date; ``text`` is how they said it."""

    kind: str
    value: Any
    text: str
    currency: str = ""
    period: str = ""


@dataclass(frozen=True)
class Suspicion:
    """One line for the person and the piece of the answer it rests on."""

    line: str
    quote: str
    condition: str = ""


def said(history: Iterable[Any], limit: int = SAID_CHARS) -> str:
    """The person's own messages, newest last, trimmed to about ``limit`` characters: where their conditions stand."""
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


def conditions(asked: str, today: date | None = None) -> list[Condition]:
    """The conditions in the person's words that still stand; of one kind and period the one stated last."""
    now = today or date.today()
    single: dict[tuple[str, str], Condition] = {}
    features: dict[str, Condition] = {}
    for sentence in _sentences(asked):
        for item in _stated(sentence, asked, now):
            if item.kind == "feature":
                features[item.value] = item
            else:
                single[(item.kind, item.period)] = item
    lifted = _BUDGET_LIFTED.search(asked)
    kept = [item for item in single.values() if not (item.kind == "budget" and (lifted or _another_price(asked, item))) and not (item.kind == "min_rooms" and _another_room(asked, item))]
    return [*kept, *(item for name, item in features.items() if not _feature_dropped(asked, name))]


def _stated(sentence: str, asked: str, today: date) -> Iterator[Condition]:
    """Every condition of one sentence: a value with an ask word of its kind before it and none of the words that turn it around."""
    for match in _MONEY.finditer(sentence):
        amount, currency = _money(match.group(1), match.group(2), match.group(3))
        text = _limit_text("budget", sentence, match.start(), match.end() + _unit_end(sentence[match.end() :]))
        if text:
            yield Condition("budget", amount, text, currency, _period(sentence[max(0, match.start() - 30) : match.end() + 24]))
    if not _MONEY.search(sentence):
        # Без валута до числото тя е единствената валута, която човекът изобщо споменава.
        currency = _only_currency(asked)
        for match in _BARE_AMOUNT.finditer(sentence) if currency else ():
            amount = _money(match.group(1), match.group(2), currency)[0]
            text = _limit_text("budget", sentence, match.start(), match.end())
            if text and amount >= 1000:
                yield Condition("budget", amount, text, currency, _period(sentence))
    for match in _ROOMS.finditer(sentence):
        count = int(match.group(1)) if match.group(1) else _KINDS[match.group(2).lower()]
        text = _limit_text("min_rooms", sentence, match.start(), match.end())
        if text and 0 < count < 20:
            yield Condition("min_rooms", float(count), text)
    for match in _AREA.finditer(sentence):
        for kind in ("min_area", "max_area"):
            text = _limit_text(kind, sentence, match.start(), match.end())
            if text:
                yield Condition(kind, float(match.group(1).replace(",", ".")), text)
    for match in _DATE.finditer(sentence):
        day = _resolved(sentence, match, today)
        text = _limit_text("deadline", sentence, match.start(), match.end())
        if day and text:
            yield Condition("deadline", day, text)
    for name, pattern in FEATURES.items():
        for match in re.finditer(pattern, sentence, re.IGNORECASE):
            text = _limit_text("feature", sentence, match.start(), match.end())
            if text:
                yield Condition("feature", name, text)


def _limit_text(kind: str, sentence: str, start: int, end: int) -> str:
    """The person's own words from the ask word to the value, or nothing when it is a fact, a refusal or the opposite limit."""
    window = max(0, start - 30)
    before = sentence[window:start]
    asks = list(_ASKS[kind].finditer(before))
    after = _AFTER_ASKS.match(sentence[end : end + 30]) if kind == "budget" else None
    if (not asks and after is None) or _NOT_THE_LIMIT[kind].search(sentence[:start] if kind == "budget" and "прод" in sentence[:start].lower() else before):
        return ""
    if asks:
        # „Търся тристаен“ се показва като „тристаен“: глаголът е на човека, условието е след него.
        text = _VERB.sub("", _squeeze(sentence[window + asks[-1].start() : end])).rstrip(",;")
        return text[:1].lower() + text[1:]
    return _squeeze(sentence[start : end + (after.end() if after else 0)])


def _another_price(asked: str, item: Condition) -> bool:
    """„Цената е 100 000 евро“ after „до 80 000“: the talk is about a dearer thing now, the old limit says nothing of it."""
    later = asked[max(0, asked.lower().rfind(item.text.lower())) :]
    return any(_PRICE_IS.search(later[: match.start()]) and _above(item, *_money(match.group(1), match.group(2), match.group(3))) for match in _MONEY.finditer(later))


def _another_room(asked: str, item: Condition) -> bool:
    """„тристаен, може и двустаен“, or a smaller flat the person asks about later: the room count is no longer a condition."""
    if _EITHER_ROOM.search(asked):
        return True
    place = asked.lower().rfind(item.text.lower().split()[-1])
    return any((int(match.group(1)) if match.group(1) else _KINDS[match.group(2).lower()]) < item.value for match in _ROOMS.finditer(asked[max(place, 0) :]))


def _feature_dropped(asked: str, name: str) -> bool:
    """„гараж или паркомясто“, „може и без гараж“, „гаражът не е задължителен“."""
    pattern = FEATURES[name]
    near = [asked[max(0, match.start() - 40) : match.end() + 40] for match in re.finditer(pattern, asked, re.IGNORECASE)]
    free = re.compile(rf"\bбез\W+(?:\w+\W+)?(?:{pattern})|(?:{pattern})\W+(?:\w+\W+)?не (?:е|ми|държа)|не (?:държа|ми трябва|е нужн\w*|е задължит\w*)\W+(?:\w+\W+)?(?:{pattern})", re.IGNORECASE)
    return any(_EITHER_FEATURE.search(piece) or free.search(piece) for piece in near)


def _only_currency(asked: str) -> str:
    """The one currency the person's words name anywhere, or nothing when they name none or several."""
    found = {_CURRENCY[match.group(3).lower().rstrip(".")] for match in _MONEY.finditer(asked)}
    found |= {_CURRENCY[word] for word in ("евро", "лева", "долара") if re.search(rf"\b{word}\b", asked, re.IGNORECASE)}
    return next(iter(found)) if len(found) == 1 else ""


def _period(words: str) -> str:
    if _PER_SQM.search(words):
        return "кв.м"
    return "месец" if _MONTHLY.search(words) or _RENT.search(words) else ""


# ------------------------------------------------------------------ the answer against them


def suspicions(asked: str, answer: str, today: date | None = None, limit: int = MAX_LINES) -> list[Suspicion]:
    """What the code finds wrong in the answer: broken conditions first, then one quantity with two values."""
    now = today or date.today()
    body = (answer or "")[:CHECKED_CHARS].replace("\u00a0", " ").replace("\u202f", " ").replace("**", "")
    sentences = _sentences(body)
    found: dict[str, Suspicion] = {}
    for item in conditions(asked, now):
        for hit in _broken(item, sentences, asked, now):
            found.setdefault(hit.line, hit)
    for hit in _two_values(body):
        found.setdefault(hit.line, hit)
    return list(found.values())[:limit]


def _broken(item: Condition, sentences: list[str], asked: str, today: date) -> Iterator[Suspicion]:
    if item.kind == "budget":
        yield from _over_budget(item, sentences, asked)
    elif item.kind == "min_rooms":
        yield from _too_few_rooms(item, sentences)
    elif item.kind in ("min_area", "max_area"):
        yield from _wrong_area(item, sentences, asked)
    elif item.kind == "deadline":
        for sentence in sentences:
            for match in _DATE.finditer(sentence):
                day = _resolved(sentence, match, today)
                clause = _clause(sentence, match.start(), match.end())
                if day and day > item.value and _READY.search(clause) and not _ADMITS.search(sentence):
                    yield Suspicion(f"{match.group(0).strip()} е след срока ({item.text})", match.group(0).strip(), item.text)
    else:
        lacks = re.compile(rf"{_LACKS}(?:{FEATURES[item.value]})|\bне е (?:обзавед|мебелиран)\w*|\bнеобзаведен\w*" if item.value == "обзавеждане" else rf"{_LACKS}(?:{FEATURES[item.value]})", re.IGNORECASE)
        has = re.compile(rf"\b(?:с|със|има)\W+(?:\w+\W+)?(?:{FEATURES[item.value]})", re.IGNORECASE)
        if not any(has.search(lacks.sub(" ", sentence)) for sentence in sentences):
            for sentence in sentences:
                match = lacks.search(sentence)
                if match and not _ADMITS.search(sentence):
                    yield Suspicion(f"имотът няма {item.value}, а условието е {item.text}", match.group(0), item.text)


def _over_budget(item: Condition, sentences: list[str], asked: str) -> Iterator[Suspicion]:
    """Offers above the budget in the same unit and period; an amount the answer explains anywhere is left alone."""
    known = evidence_numbers(asked)
    lines: dict[str, Suspicion] = {}
    explained: set[float] = set()
    for index, sentence in enumerate(sentences):
        around = " ".join(sentences[max(0, index - 1) : index + 2])
        for match in _MONEY.finditer(sentence):
            amount, currency = _money(match.group(1), match.group(2), match.group(3))
            if not _above(item, amount, currency):
                continue
            before = re.split(r"[,;(]|\s[-–]\s", sentence[max(0, match.start() - 60) : match.start()])[-1]
            after = sentence[match.end() : match.end() + 30]
            unit = _unit(after)
            if not unit and item.period == "месец" and _RENT.search(before) and not _SALE.search(before):
                unit = "месец"  # „наемът е 520 €“ е сума на месец; „продава се за 85 000 €“ не е
            if unit != item.period:
                continue
            quiet = _SAYS_OVER.search(around) or _NOT_AN_OFFER.search(before) or _SAYS_WHAT_IT_IS.match(after) or _FROM_X.search(before) or (_FROM.search(before) and _TO_Y.match(after))
            if quiet or (match.group(1) and evidence_numbers(match.group(0)) & known):
                explained.add(amount)
                continue
            suffix = {"кв.м": "/кв.м", "месец": " на месец"}.get(item.period, "")
            shown = match.group(0).strip()
            lines.setdefault(str(amount), Suspicion(f"{shown}{suffix} е над посочения бюджет ({item.text})", shown, item.text))
    yield from (hit for amount, hit in lines.items() if float(amount) not in explained)


def _above(item: Condition, amount: float, currency: str) -> bool:
    budget = item.value * _RATE.get(item.currency, 1.0)
    slack = 0.1 * budget if _SOFT.search(item.text) else 0.005 * budget if currency != item.currency else 0.0
    return amount * _RATE.get(currency, 1.0) > budget + slack


def _too_few_rooms(item: Condition, sentences: list[str]) -> Iterator[Suspicion]:
    """A smaller flat than asked for, when nothing in the answer is big enough and it does not say so itself."""
    offers = [(sentence, match, float(match.group(1) or _KINDS[(match.group(2) or "едностаен").lower()])) for sentence in sentences for match in _ROOMS.finditer(sentence)]
    if any(count >= item.value for _sentence, _match, count in offers):
        return
    for sentence, match, count in offers:
        before = re.split(r"[,;:(]", sentence[max(0, match.start() - 40) : match.start()])[-1]
        if re.match(r"\d", match.group(0)) or _INSTEAD.search(before) or _ADMITS.search(sentence) or _NOT_AN_OFFER.search(sentence[: match.end()]) or _NO_LONGER.search(sentence):
            continue
        yield Suspicion(f"посочен е имот с {_rooms_text(int(count))} ({match.group(0).strip().lower()}), а условието е {item.text}", match.group(0), item.text)
        return


def _wrong_area(item: Condition, sentences: list[str], asked: str) -> Iterator[Suspicion]:
    """The flat's area against the limit; a terrace, a cellar or an area of any part of it is not the flat's area."""
    areas = [
        (sentence, match, float(match.group(1).replace(",", ".")))
        for sentence in sentences
        for match in _AREA.finditer(sentence)
        if not re.search(rf"(?:{_ANY_FEATURE}|хол|дневна|спалн|кухн|стая|баня|общ|застроен|разгънат|части|/|\bна)\W*(?:\w+\W+){{0,2}}$", sentence[max(0, match.start() - 30) : match.start()], re.IGNORECASE)
    ]
    good = (lambda size: size >= item.value) if item.kind == "min_area" else (lambda size: size <= item.value)
    if any(good(size) for _sentence, _match, size in areas):
        return
    for sentence, match, _size in areas:
        if _ADMITS.search(sentence) or evidence_numbers(match.group(1)) & evidence_numbers(asked):
            continue
        yield Suspicion(f"посочени са {match.group(0).strip(' .')}, а условието е {item.text}", match.group(0), item.text)
        return


def _two_values(body: str) -> Iterator[Suspicion]:
    """One labelled quantity said twice with different values and with no word that explains the difference."""
    seen: dict[str, tuple[int, str, tuple[str, Any]]] = {}
    for match in _LABEL.finditer(body):
        label = _squeeze(match.group(1)).lower()
        value = _value_after(body, match.end())
        if value is None:
            continue
        shown, reading = value
        first = seen.setdefault(label, (match.start(), shown, reading))
        if first[0] == match.start() or first[2][0] != reading[0] or _same(first[2][1], reading[1], 0.01 if reading[0].startswith("money") else 0.0):
            continue
        stretch = body[_sentence_start(body, first[0]) : _sentence_end(body, match.end() + len(shown))]
        if not _EXPLAINED.search(stretch) and not _NEXT_ITEM.search(body[first[0] : match.start()]):
            yield Suspicion(f"{label} се среща два пъти с различни стойности: {first[1]} и {shown}", shown)


def _value_after(body: str, start: int) -> tuple[str, tuple[str, Any]] | None:
    """The value that belongs to a label: the first number after it, within 40 characters of the same clause."""
    piece = body[start : start + 60]
    digit = re.search(rf"\d|(?:края|средата|началото) на (?:{_MONTH})", piece, re.IGNORECASE)
    if digit is None or digit.start() > 40 or re.search(r"[,;:!?]|\.\s", piece[: digit.start()]):
        return None
    for pattern in (_MONEY, _AREA, _DATE):
        match = pattern.match(piece, digit.start())
        if match is None:
            continue
        if pattern is _MONEY:
            amount, currency = _money(match.group(1), match.group(2), match.group(3))
            return match.group(0).strip(), (f"money {_unit(piece[match.end():])}", amount * _RATE.get(currency, 1.0))
        if pattern is _AREA:
            return match.group(0).strip(" ."), ("area", float(match.group(1).replace(",", ".")))
        day = _date(match, date.today().year)
        return (match.group(0).strip(), ("date", day)) if day else None
    number = re.compile(NUMBER).match(piece, digit.start())
    return (number.group(0), ("number", float(min(evidence_numbers(number.group(0)))))) if number and evidence_numbers(number.group(0)) else None


# ------------------------------------------------------------------ the model, only on a suspicion

LOGIC_RULES = """Ти преценяваш съмнения за грешка в отговор към клиент на агенция за имоти и връщаш само JSON: {"confirmed": [номера]}.
Съмнението е вярно, когато отговорът предлага точно това на клиента и той още държи на условието, или когато казва две различни стойности за едно и също нещо на един и същ имот.
Невярно е при друга вещ, пример, минала цена, кредит, такса, отменено условие или два различни имота. При колебание върни празен списък."""
LOGIC_SCHEMA = {"type": "object", "properties": {"confirmed": {"type": "array", "items": {"type": "integer"}}}, "required": ["confirmed"]}


def logic_messages(asked: str, answer: str, found: list[Suspicion]) -> list[dict[str, str]]:
    """The one extra call: the fixed instruction, the sentences around the suspicions and the numbered suspicions."""
    words = _around(asked, [item.condition for item in found if item.condition], ASKED_CHARS)
    text = _around(answer, [item.quote for item in found], ANSWER_CHARS)
    doubts = "\n".join(f"{number}. {item.line}" for number, item in enumerate(found, 1))
    return [
        {"role": "system", "content": LOGIC_RULES},
        {"role": "user", "content": f"Клиентът каза:\n{words}\n\nОтговорът:\n{text}\n\nСъмнения:\n{doubts}"},
    ]


def _around(text: str, pieces: list[str], limit: int) -> str:
    """The sentences that hold the pieces with one on each side, and the last one; the whole text when it is short."""
    if len(text) <= limit:
        return text
    sentences = _sentences(text)
    wanted = {index + step for index, sentence in enumerate(sentences) for piece in pieces if piece.lower() in _squeeze(sentence).lower() for step in (-1, 0, 1)}
    kept = [sentence for index, sentence in enumerate(sentences) if index in wanted or index == len(sentences) - 1]
    return _trim("\n".join(kept), limit)


class Reviewer:
    """The check with the person's words fixed, as a function of the answer alone, for the chat and for the deep loop.

    Counts its model calls, so the engine can keep them to one per turn, and keeps the lines the model confirmed, so a
    later text (the final reply after a checked draft) is judged again without the model. Never raises: a failed, slow
    or unreadable call is silence.
    """

    def __init__(self, llm: Any, model: str | None, asked: Iterable[Any], today: date | None = None) -> None:
        self.llm = llm
        self.model = model
        self.today = today
        self.material = said(asked)
        self.calls = 0
        self.confirmed: list[str] = []

    async def __call__(self, answer: str) -> list[str]:
        self.confirmed = []
        try:
            found = suspicions(self.material, answer, self.today)
            if not found:
                return []
            self.calls += 1
            messages = logic_messages(self.material, answer.strip(), found)
            data = await asyncio.wait_for(ask_json(self.llm, messages, self.model, LOGIC_SCHEMA, num_predict=NUM_PREDICT), LOGIC_SECONDS)
            picked = data.get("confirmed") if isinstance(data, dict) else None
            numbers = {number for number in picked if isinstance(number, int) and not isinstance(number, bool)} if isinstance(picked, list) else set()
            self.confirmed = [item.line for number, item in enumerate(found, 1) if number in numbers]
        except Exception:  # noqa: BLE001 - проверката никога не спира отговора
            self.confirmed = []
        return list(self.confirmed)

    def recheck(self, answer: str) -> list[str]:
        """The confirmed lines that the code still finds in another text, with its new context. No model call."""
        if not self.confirmed:
            return []
        try:
            return [item.line for item in suspicions(self.material, answer, self.today) if item.line in self.confirmed]
        except Exception:  # noqa: BLE001
            return []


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


def _sentences(text: str) -> list[str]:
    return [piece.strip() for piece in _SENTENCE.split((text or "").replace("\u00a0", " ").replace("\u202f", " ")) if piece and piece.strip()]


def _sentence_start(body: str, place: int) -> int:
    return max((match.end() for match in _SENTENCE.finditer(body, 0, place)), default=0)


def _sentence_end(body: str, place: int) -> int:
    match = _SENTENCE.search(body, place)
    return match.start() if match else len(body)


def _clause(sentence: str, start: int, end: int) -> str:
    left = max(sentence.rfind(sign, 0, start) for sign in ",;(")
    right = [place for place in (sentence.find(sign, end) for sign in ",;)") if place >= 0]
    return sentence[left + 1 : min(right, default=len(sentence))]


def _unit(after: str) -> str:
    """The unit of an amount from what follows it: per square metre, per month, another period, or empty for the whole price."""
    head = after[:24]
    if _PER_SQM.match(head.lstrip(" .,")):
        return "кв.м"
    if _MONTHLY.search(head[:16]):
        return "месец"
    return "друго" if _OTHER_PERIOD.match(head) else ""


def _unit_end(after: str) -> int:
    """How far „на кв.м“ or „на месец“ goes right after an amount, so the person's words are quoted whole."""
    match = re.match(r"\s*(?:(?:на|за|/)\s*(?:кв\.?\s?м\b\.?|квадрат\w*|месец)|месечно)", after, re.IGNORECASE)
    return match.end() if match else 0


def _rooms_text(count: int) -> str:
    return f"{count} {'стая' if count == 1 else 'стаи'}"


def _same(left: Any, right: Any, tolerance: float = 0.0) -> bool:
    if isinstance(left, date) or isinstance(right, date):
        return left == right
    return abs(left - right) <= tolerance * max(abs(left), abs(right), 1.0)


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
