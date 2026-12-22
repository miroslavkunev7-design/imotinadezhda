"""What a text claims in numbers and whether two sources say the same thing. Only rules: no model decides here.

Used in three places: the facts of "Научено" get the marks "confirmed by" and "contradicted by", the answer gets an
honest line when the sources differ, and every number of the answer is looked up in what was really read.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from typing import Any
from urllib.parse import urlparse

from core.textmatch import NUMBER, evidence_numbers, stems

BGN_PER_EUR = 1.95583
# Толкова изречения на страница стигат, за да се види дали тя спори с друга.
PAGE_CLAIMS = 12

_MONTHS = ("януари", "февруари", "март", "април", "май", "юни", "юли", "август", "септември", "октомври", "ноември", "декември")
_MONTH = "|".join(_MONTHS)
_DATE = re.compile(
    rf"(?<![\d.])(?P<d>\d{{1,2}})(?:-?(?:ти|ви|ри|ми|и))?\s+(?P<m>{_MONTH})(?:\s+(?P<y>(?:19|20)\d\d))?"
    r"|(?<![\d.])(?P<d2>\d{1,2})[./](?P<m2>\d{1,2})[./](?P<y2>(?:19|20)\d\d)(?!\d)"
    r"|(?<!\d)(?P<y3>(?:19|20)\d\d)-(?P<m3>\d\d)-(?P<d3>\d\d)(?!\d)",
    re.IGNORECASE,
)
_YEAR = re.compile(r"(?<![\d.,])(?:19|20)\d\d(?![\d%]|[.,]\d)")
_SAID_YEAR = re.compile(r"(?<![\d.,])(?P<year>(?:19|20)\d\d)\s?(?:г\b\.?|год(?:ина|ини|\.))|(?i:\b(?:през|от|до|след|преди|към|за)\s+)(?P<bare>(?:19|20)\d\d)(?![\d%]|[.,]\d)")
_ARTICLE = re.compile(r"(?i:\bчл(?:\.|ен)\s*)(?P<number>\d{1,4}[а-я]?)\b")
_UNITS: tuple[tuple[str, str, float], ...] = (
    ("percent", r"%|процент\w*|на\s+сто\b", 1.0),
    ("money", r"€|евро\b|eur\b", 1.0),
    ("money", r"лв\b|лева\b|bgn\b", 1 / BGN_PER_EUR),
    ("dollars", r"\$|долара\b|usd\b", 1.0),
    ("area", r"кв\.?\s?м\b|кв\.?\s?метр\w*|м²|м2\b|m²|m2\b|квадрат\w*", 1.0),
    ("area", r"дка\b|декар\w*", 1000.0),
    ("days", r"(?:работни\s+|календарни\s+)?(?:дни|дена|ден)\b", 1.0),
    ("days", r"седмиц\w+", 7.0),
    ("months", r"месец\w*", 1.0),
    ("years", r"години\b", 1.0),
    ("hours", r"час(?:а|ове)?\b", 1.0),
    ("people", r"души\b|жител\w+|човека\b", 1.0),
    ("points", r"точки\b", 1.0),
    ("distance", r"км\b|километр\w*", 1.0),
)
_MEASURE = re.compile(
    rf"(?<![\d.,])(?P<number>{NUMBER})\s?(?:-\s?)?(?:"
    + "|".join(f"(?P<u{index}>{pattern})" for index, (_kind, pattern, _scale) in enumerate(_UNITS))
    + ")",
    re.IGNORECASE,
)
_ONES = {
    1: "един една едно", 2: "два две двама", 3: "три трима", 4: "четири четирима", 5: "пет", 6: "шест", 7: "седем", 8: "осем",
    9: "девет", 10: "десет", 11: "единадесет единайсет", 12: "дванадесет дванайсет", 13: "тринадесет тринайсет",
    14: "четиринадесет четиринайсет", 15: "петнадесет петнайсет", 16: "шестнадесет шестнайсет", 17: "седемнадесет седемнайсет",
    18: "осемнадесет осемнайсет", 19: "деветнадесет деветнайсет", 20: "двадесет двайсет", 30: "тридесет трийсет",
    40: "четиридесет четирийсет", 50: "петдесет", 60: "шестдесет шейсет", 90: "деветдесет", 100: "сто",
}
_SPOKEN = {word: number for number, forms in _ONES.items() for word in forms.split()}
_SPOKEN_START = tuple(
    (stem, number)
    for stem, number in (
        ("едномесеч", 1), ("едногодиш", 1), ("двумесеч", 2), ("двугодиш", 2), ("тримесеч", 3), ("тригодиш", 3), ("четиримесеч", 4),
        ("петгодиш", 5), ("шестмесеч", 6), ("десетгодиш", 10), ("седемдневн", 7), ("двуседмич", 14), ("едноседмич", 7), ("десетдневн", 10),
        ("четиринадесетдневн", 14), ("четиринайсетдневн", 14), ("тридесетдневн", 30), ("тридневн", 3), ("петдневн", 5),
    )
)
_WORD_UNIT = re.compile(r"\b[а-я]+(?=\s+(?:(?:работни|календарни)\s+)?(?:ден|дни|дена|седмиц|месец|години|часа)\w*)", re.IGNORECASE)
# В отговора се проверяват и тези твърдения, не само парите и процентите.
_CHECKED = {"area", "days", "months", "hours", "people", "distance", "years"}

# „Отворен“ и „затворен“ в иначе същото изречение са промяна, а не същият факт.
TURNS = re.compile(r"\b(?:не|няма|без)\b|\b(?:отвор|затвор|забран|разреш|позвол|отмен|отпад|спрян|незадълж|безплат|платен)", re.IGNORECASE)

_PROPER = re.compile(r"(?:^|(?<=[.!?…]\s))[А-ЯA-Z][\w-]*(?:\s+[А-ЯA-Z][\w-]*)+|(?<=[^\s.!?…]\s)[А-ЯA-Z][\w-]+(?:\s+[А-ЯA-Z][\w-]*)*")
# Различни думи от една група значат различно нещо: седмичната и годишната винетка не спорят помежду си.
_KINDS = (
    r"дневн|уикенд|седмич|двуседмич|месеч|тримесеч|шестмесеч|годишн",
    r"лек\b|лека|леки|товар|камион|автобус|мотоцикл|ремарк|електр|бензин|дизел|хибрид",
    r"нов\b|нова\b|ново\b|нови\b|стар|употреб|втора ръка|минал",
    r"фиксир|плаващ|променлив|базов|гпр\b|рефинанс|ипотеч|потребител|неустой|наказател|законна",
    r"минимал|максимал|средн|не по-малко|не повече|най-малко|най-много|най-висок|най-нис|над\b|под\b",
    r"\bпърв|\bвтор|\bтрет|\bчетвърт|\bпоследн",
    r"физическ|юридическ|търгов|едноличн",
    r"жилищ|бизнес|офис|гараж|парцел|къщ|апартамент|земеделск|стопанск|общинск|държавн",
    r"едностаен|двустаен|тристаен|четиристаен",
    r"възрастн|детск|дете|деца|ученик|студент|пенсионер|мъже|жени",
    r"\bнощ|\bдневна\b|\bпик|\bвърхов",
    r"купув|покуп|продав|продаж|наемател|наемодател|заем|влог|депозит|дарен|наследств",
)
_KIND = tuple(re.compile(pattern, re.IGNORECASE) for pattern in _KINDS)
# Обявите за продажба имат различни цени по право: това не е спор между източници.
_OFFER = re.compile(r"\bобяв|\bоферт|\bпродава|\bпробег|\bкапаро|\bцена по договаряне", re.IGNORECASE)
# Думи, които не казват за какво става дума.
EMPTY_WORDS = stems(
    "струва струваше цена цената цени размер размера размерът възлиза достига плаща дължи определя определена общо сума сумата около"
    " приблизително точно според официално актуално действащ година години месец дни процента евро лева долара тази този това която"
    " когато където всички всеки всяка това сега вече днес беше била било бяха прави правят става дава получава"
)


def host_of(url: str) -> str:
    return (urlparse(url or "").hostname or "").lower().removeprefix("www.")


def plain(text: str) -> str:
    text = re.sub(r"[„“”\"'`«»’‘]", "", (text or "").lower().replace("ё", "е"))
    text = re.sub(r"[\u2010-\u2015]", "-", text)
    return re.sub(r"\s+", " ", text).strip()


def words(text: str) -> set[str]:
    """Stems, and marks such as X5 that are too short to be one."""
    return stems(text) | {word for word in re.findall(r"\w+", text.lower()) if re.search(r"\d", word) and not word.isdigit()}


def names(text: str) -> set[str]:
    return set().union(*(words(name) for name in _PROPER.findall(text)))


def same_names(left: str, right: str) -> bool:
    return names(left) <= words(right) and names(right) <= words(left)


# --------------------------------------------------------------------------- numbers with a unit


def _value(raw: str) -> float:
    return float(min(evidence_numbers(raw)))


def _dates(text: str) -> set[tuple[int, int]]:
    """Day and month of every date in the text, however it is written."""
    found = set()
    for match in _DATE.finditer(text or ""):
        day = match["d"] or match["d2"] or match["d3"]
        month = _MONTHS.index(match["m"].lower()) + 1 if match["m"] else int(match["m2"] or match["m3"])
        if 1 <= int(day) <= 31 and 1 <= month <= 12:
            found.add((int(day), month))
    return found


def _digits(text: str) -> str:
    """„Две седмици“ as „2 седмици“, so a term written with words is compared like any other."""
    return _WORD_UNIT.sub(lambda match: str(_SPOKEN.get(match[0].lower(), match[0])), text or "")


def measures(text: str) -> dict[str, dict[float, str]]:
    """The numbers with a unit: kind → {value: as written}. Leva are counted in euro, weeks in days."""
    found: dict[str, dict[float, str]] = {}
    for match in _MEASURE.finditer(_digits(text)):
        index = next(index for index in range(len(_UNITS)) if match[f"u{index}"])
        kind, _pattern, scale = _UNITS[index]
        found.setdefault(kind, {})[round(_value(match["number"]) * scale, 2)] = " ".join(match[0].split())
    return found


def _near(value: float, others: Iterable[float], kind: str) -> bool:
    # Само парите се закръглят при превалутиране; 2,40% и 2,41% са различни лихви.
    slack = 0.006 * abs(value) if kind == "money" else 0.001
    return any(abs(value - other) <= slack for other in others)


class Claim:
    """One sentence with its numbers and its subject, read once and then compared many times."""

    __slots__ = ("text", "url", "values", "dates", "years", "subject", "names", "words", "kinds", "turns", "plain", "offer")

    def __init__(self, text: str, url: str = "") -> None:
        self.text = " ".join((text or "").split())
        self.url = url
        self.values = measures(self.text)
        self.dates = _dates(self.text)
        self.years = {int(year) for year in _YEAR.findall(self.text)}
        bare = _MEASURE.sub(" ", _DATE.sub(" ", self.text))
        self.subject = {word for word in stems(bare) if not word.isdigit()} - EMPTY_WORDS
        self.names = names(self.text)
        self.words = words(self.text)
        # „2,40% годишно“ и „2,40%“ са едно: лихвата се казва за година и без тази дума.
        about = re.sub(r"\bгодишн\w+", " ", self.text) if "percent" in self.values else self.text
        self.kinds = tuple(frozenset(hit.lower()[:3] for hit in pattern.findall(about)) for pattern in _KIND)
        self.turns = tuple(turn.lower() for turn in TURNS.findall(self.text))
        self.plain = plain(self.text)
        self.offer = bool(_OFFER.search(self.text))

    def about_the_same(self, other: Claim) -> bool:
        shared = self.subject & other.subject
        fewest = min(len(self.subject), len(other.subject))
        if not shared or len(shared) < min(2, fewest) or len(shared) / fewest < 0.6:
            return False
        if len(shared) / len(self.subject | other.subject) < 0.35:
            return False
        return self.names <= other.words and other.names <= self.words

    def compare(self, other: Claim) -> str:
        """"same", "conflict", or "" when the two do not speak about the same thing or it cannot be told."""
        if self.plain == other.plain:
            return "same"
        if not self.about_the_same(other):
            return ""
        if self.years and other.years and not self.years & other.years:
            return ""  # друга година, а не друго мнение
        exact = self.kinds == other.kinds
        common = self.values.keys() & other.values.keys()
        if common:
            verdicts = set()
            for kind in common:
                mine, theirs = self.values[kind], other.values[kind]
                met = [_near(value, theirs, kind) for value in mine]
                back = [_near(value, mine, kind) for value in theirs]
                verdicts.add("same" if all(met) or all(back) else "" if any(met) else "conflict")
            if verdicts == {"same"}:
                return "same" if self.turns == other.turns else ""
            return "conflict" if "conflict" in verdicts and exact and not (self.offer or other.offer) else ""
        if self.values or other.values:
            return ""
        if self.dates and other.dates:
            if self.dates & other.dates:
                return "same"
            return "conflict" if exact else ""
        close = len(self.subject & other.subject) / len(self.subject | other.subject) >= 0.6
        if not close or self.dates or other.dates or evidence_numbers(self.text) != evidence_numbers(other.text):
            return ""
        if self.turns == other.turns:
            return "same"
        return "conflict" if exact else ""

    def value_against(self, other: Claim) -> str:
        """The number of this claim that the other one disputes, as it is written."""
        for kind in self.values.keys() & other.values.keys():
            for value, written in self.values[kind].items():
                if not _near(value, other.values[kind], kind):
                    return written
        match = _DATE.search(self.text) if self.dates else None
        return match[0].strip() if match else ""


def compare(left: str, right: str) -> str:
    return Claim(left).compare(Claim(right))


def same_subject(left: str, right: str) -> bool:
    """Whether two topics can be one. „Такса при продажба“ and „данък при покупка“ only sound alike to an embedding."""
    one, two = Claim(left), Claim(right)
    return bool(one.subject & two.subject) and all(not mine or not theirs or mine & theirs for mine, theirs in zip(one.kinds, two.kinds, strict=True))


def sentences(text: str) -> list[str]:
    parts = re.split(r"\n+|(?<=[.!?…])\s+(?=[А-ЯA-Z„\"])", text or "")
    return [part.strip() for part in parts if 12 <= len(part.strip()) <= 400]


def page_claims(text: str, about: str, url: str = "") -> list[Claim]:
    """The sentences of a page that give a number about the question."""
    wanted = {word for word in stems(about) if not word.isdigit()} - EMPTY_WORDS
    scored = []
    for index, sentence in enumerate(sentences(text)):
        if not re.search(r"\d", sentence):
            continue
        shared = len(wanted & stems(sentence))
        if shared >= min(2, len(wanted)) and shared:
            scored.append((-shared, index, sentence))
    claims = [Claim(sentence, url) for _shared, _index, sentence in sorted(scored)[: PAGE_CLAIMS * 2]]
    return [claim for claim in claims if claim.values or claim.dates][:PAGE_CLAIMS]


# --------------------------------------------------------------------------- sources that differ


def disagreements(pages: list[Any], about: str) -> list[list[tuple[str, str]]]:
    """Where sources of different sites give another number for the same thing: [[(url, value), …], …].

    A page that itself gives several numbers for the subject (a price list, a range) does not take part.
    """
    claims: list[list[Claim]] = []
    for page in pages:
        found = page_claims(page.text, about, page.url)
        claims.append([one for one in found if not any(one.compare(two) == "conflict" for two in found)])
    groups: list[list[tuple[str, str]]] = []
    told: set[str] = set()
    for index, left in enumerate(claims):
        for one in left:
            if one.plain in told:
                continue
            group: list[tuple[str, str]] = []
            for right in claims[index + 1 :]:
                verdicts = [(one.compare(two), two) for two in right if host_of(two.url) != host_of(one.url)]
                if any(verdict == "same" for verdict, _two in verdicts):
                    continue
                other = next((two for verdict, two in verdicts if verdict == "conflict"), None)
                if other is not None and (value := other.value_against(one)):
                    mine = one.value_against(other)
                    if mine and not group:
                        group.append((one.url, mine))
                    if mine:
                        group.append((other.url, value))
                        told.add(other.plain)
            if group and group not in groups:
                groups.append(group)
    return groups[:3]


def told_difference(group: list[tuple[str, str]]) -> str:
    return ", ".join(f"{host_of(url)} {value}" for url, value in group)


def fact_dispute(fact: dict[str, Any]) -> list[tuple[str, str]]:
    """A learned fact and the sites that say another number, in the form of ``disagreements``."""
    mine = measures(str(fact.get("text") or ""))
    group: list[tuple[str, str]] = []
    for item in fact.get("conflicts") or []:
        value = str(item.get("value") or "")
        same = next((kind for kind in measures(value) if kind in mine), None)
        if same:
            group = group or [(str(fact.get("url") or ""), next(iter(mine[same].values())))]
            group.append((str(item.get("url") or ""), value))
    return group


def disagreement_line(groups: list[list[tuple[str, str]]], reply: str) -> str:
    """The line the program adds when the answer gives one of the disputed numbers and is silent about the others."""
    shown = evidence_numbers(reply)
    parts = []
    for group in groups:
        numbers = [evidence_numbers(value) for _url, value in group]
        given = [bool(found) and found <= shown for found in numbers]
        if any(given) and not all(given):
            parts.append(told_difference(group))
    return f"Източниците се разминават: {'; '.join(parts)}." if parts else ""


def mark_facts(facts: list[dict[str, Any]], pages: list[Any] | None = None) -> list[dict[str, Any]]:
    """The facts with who else says the same (``agrees``) and who says something else (``conflicts``).

    Counted anew from the facts themselves and from the pages that were read. A mark that came from a site which was
    not read this time stays.
    """
    read = [Claim(str(fact.get("text") or ""), str(fact.get("url") or "")) for fact in facts]
    quotes = [Claim(_whole_sentence(fact, pages or []), str(fact.get("url") or "")) for fact in facts]
    marked = []
    for index, fact in enumerate(facts):
        about, quote = read[index], quotes[index]
        home = host_of(about.url)
        agrees: list[str] = [url for url in fact.get("agrees") or [] if isinstance(url, str)]
        conflicts = {str(item["url"]): str(item.get("value") or "") for item in fact.get("conflicts") or [] if isinstance(item, dict) and item.get("url")}
        for other, second in zip(read, quotes, strict=True):
            if host_of(other.url) == home:
                continue
            verdict = about.compare(other) or quote.compare(second)
            if verdict == "same":
                agrees.append(other.url)
                conflicts = _without_site(conflicts, other.url)
            elif verdict == "conflict":
                conflicts[other.url] = other.value_against(about) or second.value_against(quote) or other.text
        for page in pages or []:
            if host_of(page.url) == home or page.url in agrees:
                continue
            found = page_claims(page.text, about.text, page.url)
            verdicts = [(about.compare(claim) or quote.compare(claim), claim) for claim in found]
            if any(verdict == "same" for verdict, _claim in verdicts):
                agrees.append(page.url)
                conflicts = _without_site(conflicts, page.url)
            elif page.url not in conflicts:
                other = next((claim for verdict, claim in verdicts if verdict == "conflict"), None)
                if other is not None:
                    conflicts[page.url] = other.value_against(about) or other.value_against(quote) or other.text
        row = {key: value for key, value in fact.items() if key not in {"agrees", "conflicts"}}
        disputed = {host_of(url) for url in conflicts}
        if sites := [url for url in _one_per_site(agrees) if host_of(url) not in disputed]:
            row["agrees"] = sites
        if conflicts:
            row["conflicts"] = [{"url": url, "value": value[:120]} for url, value in list(conflicts.items())[:4]]
        marked.append(row)
    return marked


def _whole_sentence(fact: dict[str, Any], pages: list[Any]) -> str:
    """The sentence of the page around the quote. A short quote loses „за нови клиенти“, and with it what it is about."""
    quote = str(fact.get("quote") or fact.get("text") or "")
    home = next((page for page in pages if page.url == fact.get("url")), None)
    needle = plain(quote)
    return next((line for line in sentences(home.text) if needle in plain(line)), quote) if home and needle else quote


def _without_site(conflicts: dict[str, str], url: str) -> dict[str, str]:
    return {other: value for other, value in conflicts.items() if host_of(other) != host_of(url)}


def _one_per_site(urls: list[str]) -> list[str]:
    seen: dict[str, str] = {}
    for url in urls:
        seen.setdefault(host_of(url), url)
    return list(seen.values())[:4]


# --------------------------------------------------------------------------- numbers of the answer


def spoken_numbers(text: str) -> set[str]:
    """Numbers written with words: „тридесет дни“, „едномесечен срок“."""
    found = set()
    for word in re.findall(r"[а-я]+", (text or "").lower()):
        if word in _SPOKEN:
            found.add(str(_SPOKEN[word]))
        found |= {str(number) for stem, number in _SPOKEN_START if word.startswith(stem)}
    return found


def loose_claims(reply: str, known: str) -> list[str]:
    """Years, dates, articles of law, terms, areas and counts in the answer that stand nowhere in what was read or said."""
    numbers = evidence_numbers(known) | spoken_numbers(known)
    values = measures(known)
    dates = _dates(known)
    years = set(_YEAR.findall(known))
    articles = {match["number"].lower() for match in _ARTICLE.finditer(known)}
    loose: list[tuple[int, str]] = []
    for match in _DATE.finditer(reply):
        if (day := _dates(match[0])) and not day <= dates:
            loose.append((match.start(), match[0]))
    bare = _DATE.sub(lambda match: " " * len(match[0]), reply)
    for match in _SAID_YEAR.finditer(bare):
        year = match["year"] or match["bare"]
        if year not in years and year not in numbers:
            loose.append((match.start("year" if match["year"] else "bare"), f"{year} г."))
    for match in _ARTICLE.finditer(bare):
        if match["number"].lower() not in articles:
            loose.append((match.start(), match[0]))
    for match in _MEASURE.finditer(bare):
        index = next(index for index in range(len(_UNITS)) if match[f"u{index}"])
        kind, _pattern, scale = _UNITS[index]
        written = evidence_numbers(match["number"])
        value = _value(match["number"])
        if kind not in _CHECKED or value <= 1 or written <= numbers or _near(value * scale, values.get(kind, ()), kind):
            continue
        if kind == "years" and 1900 <= value <= 2100:
            continue
        loose.append((match.start(), " ".join(match[0].split())))
    return list(dict.fromkeys(text.strip() for _at, text in sorted(loose)))


# --------------------------------------------------------------------------- citations


_MARK = re.compile(r"\s?(?<![\w\])])\[\s?((?:стр(?:аница|\.)?\s*)?\d{1,2}(?:\s*[,;]\s*\d{1,2})*)\s?\](?!\()", re.IGNORECASE)
MAX_MARKS = 60
_SENTENCE_START = re.compile(r"[.!?…]\s+|\n")


def _supports(sentence: str, page: Any) -> bool:
    """Every number of the sentence is on the page, or, without numbers, most of its words are."""
    numbers = evidence_numbers(sentence)
    if numbers:
        return numbers <= evidence_numbers(page.text)
    wanted = {word for word in stems(sentence) if not word.isdigit()} - EMPTY_WORDS
    return bool(wanted) and len(wanted & stems(page.text)) / len(wanted) >= 0.5


def cite(reply: str, pages: list[Any]) -> str:
    """The marks [1], [2] of the model become links, but only to a page that really supports the sentence.

    A mark on a sentence that another page proves is moved to that page; one that nothing proves falls away.
    """
    if not pages or "[" not in reply:
        return reply
    pieces: list[str] = []
    at = 0
    said = ""
    for match in list(_MARK.finditer(reply))[:MAX_MARKS]:
        starts = [found.end() for found in _SENTENCE_START.finditer(reply[: match.start()].rstrip(" .!?…"))]
        # „Таксата е 0,75% [3], а данъкът е 3% [4]“: всеки номер отговаря за думите след предишния.
        piece = reply[max(starts[-1] if starts else 0, at) : match.start()]
        said = sentence = piece if re.search(r"\w", piece) else said
        asked = [int(number) - 1 for number in re.findall(r"\d+", match[1])]
        order = [pages[index] for index in asked if 0 <= index < len(pages)]
        good = [page for page in order if _supports(sentence, page)]
        good = good or [page for page in pages if _supports(sentence, page)][:1]
        links = {host_of(page.url): f"[{host_of(page.url)}]({_safe(page.url)})" for page in good}
        pieces.append(reply[at : match.start()])
        if links and host_of(good[0].url) not in reply[max(0, match.start() - 160) : match.start()].rpartition("\n")[2]:
            pieces.append(f" ({', '.join(links.values())})")
        at = match.end()
    return "".join([*pieces, reply[at:]])


def _safe(url: str) -> str:
    return re.sub(r"[\s<>\"]", "", url).replace("(", "%28").replace(")", "%29")
