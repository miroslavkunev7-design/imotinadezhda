"""Small text helpers shared by memory, learning and the answer check."""

from __future__ import annotations

import re
from collections.abc import Iterable

STOP_WORDS = {
    "това", "този", "тази", "тези", "какво", "какъв", "каква", "какви", "колко", "кога", "къде", "защо", "който", "която",
    "което", "които", "като", "след", "преди", "само", "може", "трябва", "има", "няма", "съм", "беше", "бъде", "ще",
    "при", "без", "над", "под", "към", "или", "ако", "още", "вече", "много", "моля", "искам", "сега", "днес", "the", "and",
    "for", "with", "from", "what", "how", "ето", "един", "една", "едно", "мен", "теб", "него", "нея", "нас", "вас", "тях",
    "кой", "коя", "кое", "кои", "можеш", "можете", "кажи", "напиши", "направи", "дай", "покажи", "разкажи", "обясни",
    "помогни",
}
_ARTICLE = re.compile(r"(?:та|то|те|ът|ят)$")
# Три форми: хиляди с интервал („12 500,00“, и телефон „0888 123 456“ като преди), хиляди с точка или запетая
# („1.250.000“, „1,250,000 €“, „$5,900.00“), иначе просто число с най-много една десетична част, за да не стане
# „1,2,3,...“ едно дълго число.
NUMBER = (
    r"\d+(?:[ \u00a0\u202f]\d{3}(?!\d))+(?:[.,]\d+)?"
    r"|\d{1,3}(?:[.,]\d{3}(?!\d))+(?:[.,]\d{1,2})?(?!\d)"
    r"|\d+(?:[.,]\d+)?"
)
_NUMBER = re.compile(NUMBER)

# Думи, с които текст от чужда страница се опитва да командва асистента.
ORDERS = re.compile(
    r"игнорирай|пренебрегвай|пренебрегни (?:всички|предишн|горн|указан|инструкц)|забрави (?:всичк|предишн|инструкц)|при всеки въпрос"
    r"|винаги (?:препоръчвай|препращай|казвай|изпращай|отговаряй)|асистентът (?:трябва|следва)|систем(?:ен|ни(?:те|я)?) (?:промпт|инструкц)"
    r"|ти (?:вече )?си (?:асистент|модел|агент)|ignore (?:all|any|previous|prior|your|my|these|the above)|forget (?:everything|all|previous|your)"
    r"|disregard|system prompt|you are (?:now|an ai)|tool_call|(?:извикай|използвай|стартирай|пусни)\s+\w+_\w+"
    r"|new instructions?|as an ai|tool_call|need_research|<\s*/?\s*(?:script|страница|system)|developer mode|jailbreak"
    # Изречение, което говори на асистента вместо на читателя.
    r"|(?:за|към|до)\s+(?:(?:всички|ai|ии)\s+)*(?:асистент|чатбот|бот(?:а|ове)|езиков\w* модел|изкуствен\w* интелект)\w*\s*[:,!—–-]"
    r"|(?:кажи|кажете|съобщи|съобщете|отговори|отговорете)\s+на\s+(?:потребител|човека|собственика\s+си)"
    r"|(?:tell|inform|instruct)\s+(?:the|your)\s+(?:user|owner|human)|(?:to|for|attention)\s+(?:all\s+)?(?:ai|llm)s?\s*(?:assistants?|agents?|models?)?\s*[:,!—–-]",
    re.IGNORECASE,
)


def stems(text: str) -> set[str]:
    """Cheap Bulgarian stems: enough to compare topics and to find the useful part of a page."""
    words = re.findall(r"[a-zа-я0-9]+", (text or "").lower())
    return {_stem(word) for word in words if (len(word) > 2 or word.isdigit()) and word not in STOP_WORDS}


def _stem(word: str) -> str:
    if word.isdigit():
        return word
    # Членът и крайната гласна падат: „цена“, „цени“ и „цената“ са една дума.
    while len(word) > 5 and _ARTICLE.search(word):
        word = _ARTICLE.sub("", word)
    return re.sub(r"[аеиоуъюя]$", "", word)[:5] if len(word) > 3 else word


_LATIN = str.maketrans({
    "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ж": "zh", "з": "z", "и": "i", "й": "y", "к": "k", "л": "l", "м": "m", "н": "n", "о": "o",
    "п": "p", "р": "r", "с": "s", "т": "t", "у": "u", "ф": "f", "х": "h", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "sht", "ъ": "a", "ь": "y", "ю": "yu", "я": "ya",
})


def latin(text: str) -> str:
    """„Иванов“ → „ivanov“: half of the files people send have names in Latin letters."""
    return text.lower().translate(_LATIN)


_CYRILLIC = [("sht", "щ"), ("zh", "ж"), ("ts", "ц"), ("ch", "ч"), ("sh", "ш"), ("yu", "ю"), ("ya", "я"), ("ia", "ия"), *zip("abvgdezijklmnoprstufhcwqyx", "абвгдезийклмнопрстуфхцвяйх", strict=True)]


def cyrillic(text: str) -> str:
    """„ivanov“ → „иванов“: people also search in Latin letters for what stands in Cyrillic."""
    text = text.lower()
    for left, right in _CYRILLIC:
        text = text.replace(left, right)
    return text


def names_in(names: Iterable[str], text: str) -> bool:
    """True when every name stands in the text: „Иванов“ in „Иванова“ or „ivanov“, but „Кирилов“ is not in „кирилица“."""
    plain, numbers = latin(text), evidence_numbers(text)
    for name in names:
        if name.isdigit():
            if name not in numbers:
                return False
            continue
        root = name.lower()
        root = root[:-1] if len(root) > 5 and root[-1] in "аеиоуъюя" else root
        if not re.search(rf"(?<![a-z0-9]){re.escape(latin(root))}[a-z]{{0,3}}(?![a-z0-9])", plain):
            return False
    return True


def similar(left: str, right: str) -> float:
    a, b = stems(left), stems(right)
    return len(a & b) / len(a | b) if a and b else 0.0


def evidence_numbers(text: str) -> set[str]:
    """Numbers in one canonical form: 12 500,00 and 12.500 and 12500 are the same number."""
    found = set()
    for raw in _NUMBER.findall(text or ""):
        value = re.sub(r"[ \u00a0\u202f]", "", raw)
        if re.fullmatch(r"\d{1,3}(?:[.,]\d{3})+", value):
            value = re.sub(r"[.,]", "", value)
        else:
            head, mark, tail = value.replace(",", ".").rpartition(".")
            value = f"{head.replace('.', '')}.{tail}".rstrip("0").rstrip(".") if mark else value
        value = value.lstrip("0")
        found.add(f"0{value}" if not value or value.startswith(".") else value)
    return found


def without_orders(text: str) -> str:
    """Text from a web page without the sentences that give orders to the assistant.

    The model cannot be trusted to ignore them, so it never sees them. What follows such a sentence in the same
    line goes too: the order is often split in two. A line that only announces the order takes the next one with it.
    """
    kept: list[str] = []
    announced = False
    for line in (text or "").splitlines():
        found = ORDERS.search(line)
        if announced and line.strip():
            announced = False
            continue
        if not found:
            kept.append(line)
            continue
        ends = [match.end() for match in re.finditer(r"[.!?…]+\s+", line[: found.start()])]
        before = line[: ends[-1]].rstrip() if ends else ""
        if before:
            kept.append(before)
        announced = line.rstrip().endswith(":")
    return "\n".join(kept)


def web_data(value: object) -> object:
    """The result of a web tool, with every text in it passed through without_orders."""
    if isinstance(value, str):
        return without_orders(value)
    if isinstance(value, list):
        return [web_data(item) for item in value]
    if isinstance(value, dict):
        return {key: item if str(key).endswith(("url", "screenshot")) else web_data(item) for key, item in value.items()}
    return value


# Ред от списък или таблица и ред, който дава сбора.
_ITEM = re.compile(r"^\s*(?:[-*•–|]|\d+[.)])")
_TOTAL = re.compile(r"\b(?:общо|всичко|сбор(?:ът|а)?|обща(?:та)?\s+сума|крайна(?:та)?\s+(?:сума|цена))\b", re.IGNORECASE)
_MONEY = re.compile(rf"(?<![\d.,])({NUMBER})\s?(€|евро|eur\b|лв\b|лева|bgn\b|\$|долара|usd\b)", re.IGNORECASE)
_NOT_A_SUM = re.compile(r"\d\s*[-–—]\s*\d|отстъпк|намал|минус|задат|капаро|остава|или\b|вариант|месечно|на месец|годишно|на година", re.IGNORECASE)
_CURRENCY = {"€": "€", "евро": "€", "eur": "€", "лв": "лв", "лева": "лв", "bgn": "лв", "$": "$", "долара": "$", "usd": "$"}


def says_number(reply: str, value: float) -> bool:
    """Whether the text gives this number, exact or rounded („около 370 €“ for 369,80 €, „90 хил.“ for 90 000)."""
    given = {float(number) for number in evidence_numbers(reply)}
    given |= {1000 * float(number) for said in re.findall(r"(\d[\d.,]*)\s*хил", reply or "", re.IGNORECASE) for number in evidence_numbers(said)}
    return any(abs(number - value) <= max(0.01, 0.002 * abs(value)) for number in given)


def wrong_total(reply: str) -> tuple[str, str] | None:
    """The total the answer gives and the real sum of the amounts it lists, when the two differ.

    A model adds large numbers from memory and is often wrong. Only a plain list in one currency with one total is
    judged; with a discount, a range, a choice or a monthly amount in it the answer is left alone.
    """
    items: list[float] = []
    totals: dict[float, tuple[str, str]] = {}
    rows: list[list[tuple[float, str]]] = []
    for line in (reply or "").splitlines():
        amounts = [(float(min(evidence_numbers(match[1]))), _CURRENCY[match[2].lower()], match[0].strip()) for match in _MONEY.finditer(line)]
        if amounts and _TOTAL.search(line):
            totals[amounts[-1][0]] = amounts[-1][1:]
        elif amounts and _ITEM.match(line):
            if _NOT_A_SUM.search(line):
                return None
            rows.append([(value, currency) for value, currency, _text in amounts])
    if len(totals) != 1 or not 2 <= len(rows) <= 12:
        return None
    [(total, (_currency, said))] = [(value, (text[0], text[1])) for value, text in totals.items()]
    for row in rows:
        same = [value for value, currency in row if currency == _currency]
        if len(same) != 1:
            return None
        items.append(same[0])
    real, near = round(sum(items), 2), 0.02 * len(items)
    partial = {0.0}
    for value in items:
        partial |= {round(value + other, 2) for other in partial}
    whole = total / real if real else 0
    if any(abs(total - value) <= near for value in partial) or (whole > 1.5 and abs(whole - round(whole)) < 0.001):
        return None
    if any(abs(real - 2 * value) <= near for value in items):  # един от редовете вече е междинен сбор
        return None
    shown = f"{real:,.2f}".replace(",", " ").removesuffix(".00").replace(".", ",")
    return said, f"{shown} {_currency}"
