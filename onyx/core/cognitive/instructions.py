"""Instruction following: the limits the person puts on the form of the answer, applied to that very answer.

The CODE reads only what is said outright: „с едно изречение“, „до 50 думи“, „дай ми три идеи“, „без емоджи“, „само с да
или не“, „не споменавай ремонта“. They stand right before the question, so the model reads them last. When the answer
breaks one of them, the code repairs what can be repaired without changing a word (it stops at the last whole sentence,
drops the fourth of three ideas, the emojis, the table frame). What it cannot repair safely stays as written. No model call.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from core.cognitive.subtasks import pieces
from core.textmatch import stems

_NUMBERS = {
    "ед": 1, "дв": 2, "три": 3, "четири": 4, "пет": 5, "шест": 6, "седем": 7, "осем": 8, "девет": 9, "десет": 10, "дванадесет": 12, "двайсет": 20, "двадесет": 20,
}
_N = r"(?P<n>\d{1,3}(?:[ .]\d{3})?|ед(?:но|на|ин)|дв[ае]|три|четири|пет|шест|седем|осем|девет|десет|дванадесет|два(?:десет|йсет))"
_UP_TO = r"(?:в|с|със|до|най-много|максимум|не\s+повече\s+от|под|само|точно)"
_SENTENCES = re.compile(rf"(?<!\w){_UP_TO}\s+(?:(?:до|най-много|само|точно)\s+)?{_N}(?:\s*(?:-|–|или|до)\s*(?P<m>\d|две|три|четири|пет))?\s+(?:\w+\s+)?изречени[ея](?!\w)", re.IGNORECASE)
_WORDS = re.compile(rf"(?<!\w){_UP_TO}\s+(?:(?:до|най-много|само)\s+)?{_N}\s+дум[иа](?!\w)", re.IGNORECASE)
_CHARS = re.compile(rf"(?<!\w)(?:до|най-много|максимум|не\s+повече\s+от|под)\s+{_N}\s+(?:знака|символа)(?!\w)", re.IGNORECASE)
_THINGS = r"(?:точки|идеи|варианта|предложения|примера|причини|предимства|недостатъка|съвета|заглавия|въпроса|стъпки|неща|плюса|минуса|слогана|хаштага|аргумента|начина|имена)"
_COUNT = re.compile(rf"(?<!\w){_N}\s+(?:(?:кратки|най-\w+|различни|основни|\w{{3,}}[иа])\s+)?{_THINGS}(?!\w)", re.IGNORECASE)
_ANY_COUNT = re.compile(rf"(?<!\w){_N}\s+(?:\w+\s+)?\w{{4,}}", re.IGNORECASE)
_ORDER = re.compile(
    r"\b(?:отговори|отговаряй|кажи|напиши|пиши|обясни|опиши|обобщи|резюмирай|разкажи|дай|направи|съкрати|изброй|посочи|предложи|измисли|искам|сведи|бъди|събери|формулирай|състави|препоръчай"
    r"|отговорете|кажете|напишете|обяснете|опишете|обобщете|дайте|избройте|предложете)\b",
    re.IGNORECASE,
)
# „Клиентът писа с две изречения“, „имам текст от 50 думи“: разказ, не изискване.
_TOLD = re.compile(r"\b(?:писа|написа|каза|отговори\s+ми|прати|изпрати|получих|имам|имаме)\b[^.?!]{0,40}$", re.IGNORECASE)
_EMOJI = re.compile(r"\bбез\s+(?:никакви\s+)?(?:емоджи\w*|емотикон\w*|усмивки|човечета)\b|\bне\s+(?:слагай|използвай|ползвай|пиши)\s+(?:\w+\s+)?(?:емоджи\w*|емотикон\w*|усмивки)\b", re.IGNORECASE)
_TABLE = re.compile(r"\bбез\s+таблиц\w+|\bне\s+(?:прави|слагай|ползвай|използвай)\s+таблиц\w+", re.IGNORECASE)
_LIST = re.compile(r"\bбез\s+(?:списъ\w+|булет\w*|точки|изброяван\w+|номера(?:ция)?)\b", re.IGNORECASE)
_PLAIN = re.compile(r"\bбез\s+(?:форматиран\w*|маркдаун|markdown|звездички|удебелен\w*)\b|\bчист\s+текст\b", re.IGNORECASE)
_YES_NO = re.compile(r"\b(?:само|единствено)\s+(?:с\s+)?[„\"]?да[“\"]?\s+или\s+[„\"]?не[“\"]?(?!\w)|\bс\s+[„\"]?да[“\"]?\s+или\s+[„\"]?не[“\"]?(?!\w)", re.IGNORECASE)
_ONE_WORD = re.compile(r"\b(?:с|само)\s+(?:с\s+)?една(?:\s+единствена)?\s+дума\b(?!\s+казано)", re.IGNORECASE)
_BRIEFLY = re.compile(r"\bс\s+две\s+думи\b", re.IGNORECASE)
_LANGUAGE = re.compile(
    r"\bна\s+(?P<name>английски|немски|френски|италиански|испански|гръцки|турски|румънски|руски|сръбски|украински|български|португалски|полски|нидерландски|китайски|японски|корейски|арабски)\b",
    re.IGNORECASE,
)
_NEVER_SAY = re.compile(
    r"\b(?:не\s+(?:споменавай|споменавайте|включвай|посочвай|издавай)|без\s+да\s+(?:споменаваш|включваш|посочваш|казваш))\s+(?P<what>[^.;!?\n]{3,80})",
    re.IGNORECASE,
)
# Казано веднъж за целия разговор: „занапред отговаряй с едно изречение“.
_FROM_NOW_ON = re.compile(r"\b(?:занапред|от(?:тук|сега|\s+сега|\s+тук)\s+(?:нататък|насетне)|винаги|във\s+всеки\s+(?:твой\s+)?отговор|всеки\s+път)\b", re.IGNORECASE)
_LONGER = re.compile(r"\b(?:подробно|по-подробно|по-дълго|надълго|разшири|разкажи\s+повече|с\s+подробности)\b", re.IGNORECASE)
_EMOJI_AGAIN = re.compile(r"\b(?:може|сложи|добави|искам)\s+(?:\w+\s+)?(?:с\s+)?(?:емоджи|усмивки)", re.IGNORECASE)

_PICTURES = re.compile("[\U0001f000-\U0001faff\u2600-\u27bf\u2b00-\u2bff\ufe0f\u200d\u20e3]+[ \t]?")
_STOP = re.compile(r"(?<=[.!?…])(?<!\bг\.)(?<!\bгр\.)(?<!\bул\.)(?<!\bкв\.)(?<!\bбул\.)(?<!\bтел\.)(?<!\bнапр\.)(?<!\bет\.)(?<!\bап\.)(?<!\bлв\.)(?<!\d\.)[)“”\"*]*\s+|\n+")
_ITEM = re.compile(r"^\s{0,3}(?:\d{1,2}[.)]|[-•*])\s+\S")
_TABLE_LINE = re.compile(r"^\s*\|.*\|\s*$")
_RULE_LINE = re.compile(r"^\s*\|[\s:|-]+\|\s*$")


@dataclass(frozen=True)
class Limits:
    sentences: int = 0
    words: int = 0
    chars: int = 0
    items: int = 0
    yes_no: bool = False
    no_emoji: bool = False
    no_table: bool = False
    no_list: bool = False
    plain: bool = False
    language: str = ""
    never: tuple[str, ...] = field(default=())

    def __bool__(self) -> bool:
        return self != Limits()


def _number(raw: str) -> int:
    raw = raw.lower()
    if raw[0].isdigit():
        return int(re.sub(r"\D", "", raw))
    return next((value for word, value in sorted(_NUMBERS.items(), key=lambda item: -len(item[0])) if raw.startswith(word)), 0)


def _length(pattern: re.Pattern[str], text: str) -> int:
    """The number of a length limit that is really asked for: next to an order or a question, or a sentence of its own."""
    for sentence in pieces(text):
        found = pattern.search(sentence)
        if not found or _TOLD.search(sentence[: found.start()]):
            continue
        if _ORDER.search(sentence) or sentence.endswith("?") or len(sentence.split()) <= 6:
            return _number(found.groupdict().get("m") or found["n"])
    return 0


def _count(text: str) -> int:
    """„Дай ми три идеи“. Two different counts in one message („3 заглавия и 2 описания“) are left to the model."""
    asked = [
        _number(match["n"])
        for sentence in pieces(text)
        if _ORDER.search(sentence) and len(_ANY_COUNT.findall(sentence)) < 2
        for match in _COUNT.finditer(sentence)
        if not _TOLD.search(sentence[: match.start()])
    ]
    return asked[0] if len(asked) == 1 else 0


def _left_out(text: str) -> tuple[str, ...]:
    """„Не споменавай ремонта и цената“ gives both; „не споменавай ремонта и напиши…“ gives the first."""
    found: list[str] = []
    for match in _NEVER_SAY.finditer(text):
        for thing in re.split(r"\s*,\s*|\s+(?:и|или|нито)\s+", match["what"].strip()):
            if not thing or _ORDER.match(thing) or re.match(r"(?:а|но)\b", thing, re.IGNORECASE):
                break
            found.append(" ".join(thing.split()))
    return tuple(found[:3])


def limits_of(message: str) -> Limits:
    """What this message asks of the form of its answer. Only the person's own words, nothing guessed."""
    text = (message or "")[:4000]
    one_word = bool(_ONE_WORD.search(text)) and bool(_ORDER.search(text) or "?" in text)
    language = _LANGUAGE.search(text)
    words = 0 if _BRIEFLY.search(text) else _length(_WORDS, text)
    return Limits(
        sentences=_length(_SENTENCES, text) or (2 if _BRIEFLY.search(text) else 0),
        words=1 if one_word else words if words > 1 else 0,
        chars=_length(_CHARS, text),
        items=_count(text),
        yes_no=bool(_YES_NO.search(text)),
        no_emoji=bool(_EMOJI.search(text)),
        no_table=bool(_TABLE.search(text)),
        no_list=bool(_LIST.search(text)),
        plain=bool(_PLAIN.search(text)),
        language=language["name"].lower() if language and _ORDER.search(text) else "",
        never=_left_out(text),
    )


def limits_for(message: str, earlier: list[str]) -> Limits:
    """The limits of this message on top of those the person set for the whole conversation. The newer word wins."""
    now = limits_of(message)
    standing = [limits_of(text) for text in earlier if _FROM_NOW_ON.search(text or "")]
    free = bool(_LONGER.search(message or ""))
    merged = now
    for past in reversed(standing):
        merged = Limits(
            sentences=merged.sentences or (0 if free or merged.words or merged.items else past.sentences),
            words=merged.words or (0 if free or merged.sentences or merged.items else past.words),
            chars=merged.chars or (0 if free else past.chars),
            items=now.items,
            yes_no=now.yes_no,
            no_emoji=merged.no_emoji or (past.no_emoji and not _EMOJI_AGAIN.search(message or "")),
            no_table=merged.no_table or past.no_table,
            no_list=merged.no_list or past.no_list,
            plain=merged.plain or past.plain,
            language=merged.language or past.language,
            never=merged.never or past.never,
        )
    return merged


def limits_block(limits: Limits) -> str:
    """The limits as the last thing before the question."""
    if not limits:
        return ""
    lines = [
        limits.yes_no and "само „Да“ или „Не“, без нищо друго",
        limits.words == 1 and "само една дума",
        limits.words > 1 and f"най-много {limits.words} думи",
        limits.sentences == 1 and "точно едно изречение",
        limits.sentences > 1 and f"най-много {limits.sentences} изречения",
        limits.chars and f"най-много {limits.chars} знака",
        limits.items == 1 and "точно едно предложение",
        limits.items > 1 and f"точно {limits.items}, номерирани, нито повече, нито по-малко",
        limits.language and f"на {limits.language} език",
        limits.no_emoji and "без емоджи",
        limits.no_table and "без таблица",
        limits.no_list and "без списък и точки, свързан текст",
        limits.plain and "чист текст без звездички и заглавия",
        *(f"не споменавай {what}" for what in limits.never),
    ]
    return (
        "Изисквания на човека към този отговор, с предимство пред всяко друго указание за вид и дължина: "
        + "; ".join(line for line in lines if line)
        + ". Спази ги точно и не ги коментирай."
    )


# --------------------------------------------------------------------------- the finished answer


def keep_to(reply: str, limits: Limits) -> str:
    """The answer inside the limits, in its own words. Whatever cannot be cut without breaking the sense stays."""
    if not limits or not (reply or "").strip():
        return reply
    text = reply
    if limits.no_emoji:
        text = re.sub(r"[ \t]+(?=[.,!?]|$)", "", _PICTURES.sub("", text), flags=re.MULTILINE).strip()
    if limits.no_table or limits.no_list or limits.plain:
        text = _without_table(text)
    if limits.plain:
        text = re.sub(r"\*\*|__|`", "", re.sub(r"(?m)^\s{0,3}#{1,6}\s+", "", text))
    if limits.no_list:
        text = _without_list(text)
    for what in limits.never:
        text = _without_mention(text, what)
    if limits.items:
        text = _first_items(text, limits.items)
    if limits.yes_no and (said := re.match(r"\W*(да|не)\s*(?:[.,!:;–—-]|$)", text, re.IGNORECASE)):
        text = f"{said[1].capitalize()}."
    if limits.words == 1 and len(first := re.findall(r"[\w-]+", text.split("\n")[0])) > 1:
        # „Да, разбира се“: първата дума е отговорът само когато стои сама пред знак.
        text = f"{first[0]}." if re.match(r"\W*[\w-]+\s*[.,!–:]", text) else text
    if limits.sentences or limits.words > 1 or limits.chars:
        text = _shorter(text, limits)
    return text.strip() or reply


def _shorter(text: str, limits: Limits) -> str:
    """The whole sentences that fit. A list or a table is never cut in half, and one sentence too long stays whole."""

    def fits(part: str, count: int) -> bool:
        return (
            (not limits.sentences or count <= limits.sentences)
            and (limits.words <= 1 or len(re.findall(r"[^\W_]+(?:-[^\W_]+)*", part)) <= limits.words)
            and (not limits.chars or len(part) <= limits.chars)
        )

    ends = [match.start() for match in _STOP.finditer(text)] + [len(text)]
    if fits(text, len(ends)) or any(_TABLE_LINE.match(line) or _ITEM.match(line) for line in text.splitlines()):
        return text
    best = ""
    for count, end in enumerate(ends, start=1):
        part = text[:end].rstrip()
        if not fits(part, count):
            break
        best = part
    return best if best and re.search(r"[.!?…)“”\"*]$", best) else text


def _first_items(text: str, count: int) -> str:
    """Three ideas asked, five given: the first three with their own lines, then what follows the list."""
    lines = text.splitlines()
    starts = [index for index, line in enumerate(lines) if _ITEM.match(line)]
    numbered = [index for index in starts if re.match(r"\s{0,3}\d", lines[index])]
    starts = numbered if len(numbered) > 1 else [index for index in starts if not lines[index].startswith(" ")]
    if len(starts) <= count or not count:
        return text
    last = starts[-1] + 1
    while last < len(lines) and (lines[last].startswith((" ", "\t")) and lines[last].strip()):
        last += 1
    return "\n".join([*lines[: starts[count]], *lines[last:]]).rstrip()


def _without_table(text: str) -> str:
    """„| Мито | 1 200 € |“ becomes „Мито: 1 200 €“: the same words without the frame."""
    out: list[str] = []
    lines = text.splitlines()
    for index, line in enumerate(lines):
        if not _TABLE_LINE.match(line):
            out.append(line)
            continue
        heading = index + 1 < len(lines) and _RULE_LINE.match(lines[index + 1])
        if _RULE_LINE.match(line) or heading:
            continue
        cells = [cell.strip() for cell in line.strip().strip("|").split("|") if cell.strip()]
        out.append(f"{cells[0]}: {', '.join(cells[1:])}" if len(cells) > 1 else "".join(cells))
    return "\n".join(out)


def _without_list(text: str) -> str:
    out: list[str] = []
    for line in text.splitlines():
        if not _ITEM.match(line):
            out.append(line)
            continue
        item = re.sub(r"^\s*(?:\d{1,2}[.)]|[-•*])\s+", "", line).rstrip()
        item = item if re.search(r"[.!?…:;]$", item) else f"{item}."
        if out and out[-1].strip() and not out[-1].rstrip().endswith("\n"):
            out[-1] = f"{out[-1].rstrip()} {item}"
        else:
            out.append(item)
    return "\n".join(out)


def _without_mention(text: str, what: str) -> str:
    """Drops the one or two sentences that say what the person asked to leave out, when most of the answer remains."""
    wanted = stems(what)
    if not wanted:
        return text
    cuts = [0, *(match.end() for match in _STOP.finditer(text)), len(text)]
    parts = [text[start:end] for start, end in zip(cuts, cuts[1:], strict=False)]
    kept = [part for part in parts if not wanted <= stems(part)]
    left = "".join(kept).strip()
    return left if 0 < len(parts) - len(kept) <= 2 and len(left) * 2 >= len(text.strip()) else text


__all__ = ["Limits", "keep_to", "limits_block", "limits_for", "limits_of"]
