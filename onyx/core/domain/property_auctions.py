"""Local parser and per-agent watches for Bulgarian property auctions, plus property adverts. Parsing never uses the network."""

from __future__ import annotations

import asyncio
import inspect
import re
from collections.abc import Iterator
from datetime import date, datetime, time, timedelta, timezone
from typing import Any
from urllib.parse import unquote, urljoin
from uuid import uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import httpx

from core.db import Database
from core.domain.listings import (
    _MONTHS,
    _VAT_NOTES,
    EUR_BGN,
    MAX_ADVERT_SEGMENTS,
    MAX_HTML_CHARS,
    Facts,
    Page,
    _embedded_states,
    _guarded,
    _host,
    _listing_links,
    _looks_blocked,
    _match_domain,
    _plain,
    _types,
    _walk_json,
    clean_text,
    detect_property_source,
    is_listing_url,
    parse_money,
    parse_number,
    read_page,
)
from core.tools.ssrf import SSRFError, assert_safe_url

AUCTION_HOSTS = {
    "sales.bcpea.org": "chsi",
    "bcpea.org": "chsi",
    "nap.bg": "nap",
    "www.nap.bg": "nap",
    "nra.bg": "nap",
    "www.nra.bg": "nap",
    "sales.nra.bg": "nap",
}
CHSI_DEPOSIT_PERCENT = 10
FETCH_SECONDS = 20.0

try:
    SOFIA: Any = ZoneInfo("Europe/Sofia")
except ZoneInfoNotFoundError:
    SOFIA = timezone(timedelta(hours=2))

AUCTION_FIELDS = (
    "city", "property_type", "start_price", "currency", "deposit", "starts_at", "ends_at", "case_number", "area_sqm", "address",
    "bailiff_name", "bailiff_reg_no",
)
PROPERTY_FIELDS = (
    "deal", "property_type", "price", "currency", "area_sqm", "price_per_sqm", "city", "district", "floor", "construction", "year_built",
)


def detect_auction_source(url: str) -> str:
    host = _host(url)
    domain = _match_domain(host, AUCTION_HOSTS)
    if domain:
        return AUCTION_HOSTS[domain]
    if "chsi" in host:
        return "chsi"
    if "auction" in host or "turg" in host or "obshtina" in host:
        return "municipal"
    return "unknown"


# --------------------------------------------------------------------------- places, types, sizes

# First words of two-word Bulgarian place names; after any other word the name is complete.
_PLACE_FIRST = (
    r"Велик[оаи]|Малк[оаи]|Малък|Стар[аио]|Нов[аио]?|Горн[аио]|Долн[аио]|Бял[аоя]|Бели|Черн[аио]|Черен|Червен[аио]?|Злат(?:ни|на|но|ен)|Свет[иа]|Св\.|Слънчев"
    r"|Цар|Княз|Генерал|Ген\.|Капитан|Кап\.|Полковник|Майор|Отец|Гоце|Елин|Полски|Павел|Вълчи|Две|Сливо|Голем[аио]|Голям[ао]?|Средн[аио]|Средно"
    r"|Български?|Българско|Граф|Васил|Хаджи|Поп|Алеко|Йоаким|Патриарх|Сух[аио]|Дълг[аио]|Дълбок|Ясна|Добр[аио]|Каменн[аио]|Хан|Братя"
)
_NAME = r"[А-Я][А-Яа-я]+(?:-[А-Яа-я]+)?"
_PLACE = rf"(?:(?:{_PLACE_FIRST})\s?[А-Яа-я][А-Яа-я]+|{_NAME})"
_SETTLEMENT = re.compile(rf"(?<![А-Яа-яA-Za-z.])(гр\.|град|ГРАД|ГР\.|с\.|село|СЕЛО|к\.к\.|курорт)\s*({_PLACE})")
_OFFICE_BEFORE = re.compile(r"(?i)(?:кантора\w*|офис\w*|адрес на чси|с адрес|район на действие|окръжен съд|районен съд|ОС|РС|съд)\s*[:,–-]?\s*(?:в|на|при|гр\.)?\s*$")

_TYPES: tuple[tuple[str, re.Pattern[str]], ...] = tuple(
    (label, re.compile(pattern, re.IGNORECASE))
    for label, pattern in (
        ("мезонет", r"\bмезонет\w*"),
        ("ателие", r"\bателие(?:та|то)?\b"),
        (
            "апартамент",
            r"\bапартамент(?:и|а|ът|ите)?\b|\b(?:едно|дву|три|четири|пет|много)стаен(?:\s+жилищ\w+)?\b|\b[1-6]\s?-?\s?стаен\b|\bгарсониер[аи]\b|\bжилище\b",
        ),
        ("къща", r"\bкъщ(?:а|ата|и|ите)\b|\bвил(?:а|ата|и)\b|\bетаж от къща\b|\b(?:едно|дву|три)?фамилна жилищна сграда\b"),
        ("гараж", r"\bгараж(?:а|ът|и|ен|на)?\b"),
        ("паркомясто", r"\bпарко\s?м[яе]ст(?:о|а)\b|\bпаркинг\s?м[яе]ст(?:о|а)\b"),
        ("офис", r"\bофис(?:а|ът|и|но)?\b"),
        ("магазин", r"\bмагазин(?:а|ът|и|но)?\b"),
        ("заведение", r"\bзаведение\w*|\bресторант\w*|\bкафене\b"),
        ("хотел", r"\bхотел\w*"),
        ("склад", r"\bсклад(?:а|ът|ове|ово|ова|ов)?\b"),
        ("промишлен имот", r"\bпромишлен\w*|\bпроизводствен\w*|\bцех(?:а|ът|ове)?\b|\bфабрика\b"),
        ("земеделска земя", r"\bземеделск\w+\s+(?:земя|земи|имот\w*|територия|труд)|\bнив(?:а|и|ата)\b|\bливад[аи]\b|\bлозе\b|\bпасищ[ае]\b|\bовощна градина\b"),
        ("парцел", r"\bпарцел(?:а|ът|и)?\b|\bУПИ\b|\bурегулиран\w*\s+поземлен\w*\s+имот\w*|\bдворно място\b|\bпоземлен\w*\s+имот\w*"),
        ("сграда", r"(?<!\bв )(?<!\bна )(?<!\bот )\bсграда\b"),
    )
)
_PURPOSE = re.compile(r"(?i)\bпредназначение(?:\s+на\s+(?:обекта|имота))?\s*:?\s*([^.;\n]{3,80})")
_ROOMS = re.compile(r"(?i)\b(?:(едно|дву|три|четири|пет|много)|([1-6])\s?-?\s?)\s?-?\s?стаен\b")
_ROOM_WORDS = {"1": "едностаен", "2": "двустаен", "3": "тристаен", "4": "четиристаен", "5": "петстаен", "6": "многостаен"}

_AREA_UNIT = r"(кв\.?\s?м(?:етра|етър)?\b\.?|м2|м²|m2|m²|дка\b\.?|декар[аи]?\b)"
_AREA = re.compile(rf"(?<![\d.,/])([0-9][0-9 .,']{{0,14}})\s?{_AREA_UNIT}", re.IGNORECASE)
_AREA_WORDS = re.compile(r"(?i)(?:площ\w*|квадратура|ЗП|РЗП|застроен\w*)[^0-9;]{0,50}$")
_AREA_LABELS = {"площ", "квадратура", "застроена площ", "разгъната застроена площ", "рзп", "зп", "площ на имота", "обща площ"}


def _squeeze_place(value: Any) -> str | None:
    """гр. Стара Загора / град Варна, област Варна -> the name alone."""
    text = clean_text(value)[:120]
    settled = _SETTLEMENT.search(text)
    if settled:
        return settled.group(2)
    plain = re.match(rf"({_PLACE})\s*(?:$|[,;(/|-])", text)
    return plain.group(1) if plain and not re.match(r"(?i)област|община|район", text) else None


def _settlements(text: str) -> Iterator[tuple[str, str]]:
    for match in _SETTLEMENT.finditer(text):
        if not _OFFICE_BEFORE.search(text[max(0, match.start() - 40):match.start()]):
            prefix = {"град": "гр.", "село": "с.", "курорт": "к.к."}.get(match.group(1).lower(), match.group(1).lower())
            yield prefix, match.group(2)


def _property_type(text: str) -> str | None:
    """The type that is named first: "апартамент ... ведно с гараж" is an apartment."""
    hits = [(match.start(), label) for label, pattern in _TYPES if (match := pattern.search(text))]
    if not hits:
        return None
    label = min(hits)[1]
    if label == "парцел" and any(name == "земеделска земя" for _, name in hits):
        return "земеделска земя"
    if label == "парцел" and re.search(r"(?i)(?:построен\w*|ведно с|заедно с|и)\s[^.;]{0,80}\b(?:къща|вила|жилищна сграда)\b", text):
        return "къща"
    return label


def _areas(text: str) -> list[tuple[float, bool]]:
    """(square metres, named as the area of the property) in text order."""
    found = []
    for match in _AREA.finditer(text):
        raw = match.group(1).strip(" .,")
        decares = match.group(2).lower().startswith(("дка", "дек"))
        # "5,250 дка" is 5250 square metres: decares are written with three decimals.
        value = float(raw.replace(",", ".")) if decares and re.fullmatch(r"\d{1,3}[.,]\d{3}", raw) else parse_number(raw)
        if not value:
            continue
        if decares:
            value *= 1000
        if 1 <= value <= 50_000_000:
            found.append((round(value, 2), bool(_AREA_WORDS.search(text[max(0, match.start() - 70):match.start()]))))
        if len(found) >= 60:
            break
    return found


def _choose_area(text: str) -> float | None:
    areas = _areas(text)
    named = [value for value, is_named in areas if is_named]
    if named:
        return named[0]
    return areas[0][0] if len({value for value, _ in areas}) == 1 else None


# --------------------------------------------------------------------------- labels

_LABEL_FIELDS = {
    "type": {"тип", "вид", "вид имот", "вид на имота", "тип имот", "тип на имота", "категория"},
    "city": {"населено място", "град", "град/село"},
    "court": {"окръжен съд"},
    "bailiff_name": {"частен съдебен изпълнител", "съдебен изпълнител", "чси", "име на чси"},
    "period": {"срок", "период", "срок на продажбата", "срок за подаване на предложения", "период на продажбата", "дата на провеждане"},
    "opening": {"обявяване на", "обявяване", "отваряне на предложенията", "дата на отваряне"},
    "address": {"адрес", "адрес на имота", "местонахождение"},
    "place": {"местоположение", "локация", "район"},
    "district": {"квартал", "жк", "ж.к."},
    "bailiff_reg_no": {"рег. № чси", "рег № чси", "рег. №", "регистрационен номер"},
    "case_number": {"изпълнително дело", "изп. дело", "изп.дело", "дело", "номер на дело", "изпълнително дело №", "дело №"},
    "description": {"описание", "описание на имота"},
    "construction": {"тип строителство", "строителство", "вид строителство", "конструкция"},
    "floor": {"етаж"},
    "floors_total": {"брой етажи на сградата", "брой етажи", "етажност"},
    "year_built": {"година на строителство", "завършено", "година на строеж", "строителство - година"},
    "area_sqm": _AREA_LABELS,
    "price": {"цена", "продажна цена"},
    "start_price": {"начална цена", "начална тръжна цена", "първоначална цена", "стартова цена", "начална продажна цена"},
    "rooms": {"тип апартамент", "брой стаи"},
    "starts_at": {"начало", "начална дата", "от дата"},
    "ends_at": {"край", "крайна дата", "краен срок", "до дата"},
}
_LABELS = {word: name for name, words in _LABEL_FIELDS.items() for word in words}


def _label_key(value: str) -> str:
    return re.sub(r"\s*[(\[][^)\]]{0,24}[)\]]\s*$", "", clean_text(value).casefold()).strip(" :.*•–-\t")


_LABELS = {_label_key(word): name for word, name in _LABELS.items()}


def _labelled(segments: list[str]) -> dict[str, str]:
    """{field: value} from "label" + next element, "label: value" and "label value unit" pairs. The first usable value wins."""
    found: dict[str, str] = {}
    for index, segment in enumerate(segments):
        if len(segment) > 220:
            continue
        name = _LABELS.get(_label_key(segment)) if len(segment) <= 60 else None
        if name:
            value = segments[index + 1] if index + 1 < len(segments) else ""
        else:
            head, mark, value = segment.partition(":")
            name = _LABELS.get(_label_key(head)) if mark and len(head) <= 50 else None
            if name and not value.strip():
                value = segments[index + 1] if index + 1 < len(segments) else ""
        value = clean_text(value)[:300]
        if not name or name in found or not value or _LABELS.get(_label_key(value)) or value.casefold() == "търси":
            continue
        found[name] = value
    return found


# --------------------------------------------------------------------------- dates

_MONTH_WORD = r"(?:ян(?:уари)?|февр?(?:уари)?|март?|апр(?:ил)?|май|юни|юли|авг(?:уст)?|септ?(?:ември)?|окт(?:омври)?|ное?(?:ември)?|дек(?:ември)?)\.?"
_DAY = re.compile(
    rf"(?:(?<![\d.,/-])|(?<=20\d\d-)|(?<=г\.-)|(?<=г-))([0-3]?\d)(?:\s?[./-]\s?([01]?\d)\s?[./-]\s?(20\d{{2}}|\d{{2}})"
    rf"(?![\d/]|\.\d|-(?![0-3]?\d\.[01]?\d\.(?:20)?\d\d))|\s+({_MONTH_WORD})\s+(20\d{{2}})(?!\d))",
    re.IGNORECASE,
)
_CLOCK_AFTER = re.compile(r"^\s?(?:г\.|год\.|година)?\s?,?\s?(?:в|от|до)?\s?(?:([01]?\d|2[0-3])[:.,]([0-5]\d)(?::[0-5]\d)?\s?(?:ч|$|[\s,;)–-])|([01]?\d|2[0-3])\s?ч(?:\.|ас))(?!\S{0,5}\s?на\s\d)")
_CLOCK_BEFORE = re.compile(r"(?<!\d)([01]?\d|2[0-3])[:.,]([0-5]\d)\s?(?:ч\.?|часа?)?\s?на\s$")
_RANGE_MARK = re.compile(r"\b(?:до|по)\b|[–—-]", re.IGNORECASE)
_RANGE_WORDS = re.compile(r"(?i)срок|период|проведе|продажба|търг|предложени|наддаван|продан")


def _days(text: str) -> list[tuple[int, int, str]]:
    """(start, end, "DD.MM.YYYY" or "DD.MM.YYYY HH:MM") for every real calendar date."""
    found = []
    for match in _DAY.finditer(text):
        month = int(match.group(2)) if match.group(2) else _month(match.group(4))
        year = int(match.group(3) or match.group(5))
        try:
            day = date(year + 2000 if year < 100 else year, month, int(match.group(1)))
        except ValueError:
            continue
        before = _CLOCK_BEFORE.search(text[max(0, match.start() - 20):match.start()])
        clock = None if before else _CLOCK_AFTER.match(text[match.end():match.end() + 34])
        stamp = day.strftime("%d.%m.%Y")
        if clock and clock.group(3):
            stamp += f" {int(clock.group(3)):02d}:00"
        elif clock or before:
            hours = clock or before
            stamp += f" {int(hours.group(1)):02d}:{hours.group(2)}"
        found.append((match.start(), match.end(), stamp))
        if len(found) >= 200:
            break
    return found


def _month(word: str) -> int:
    key = word.lower().rstrip(".")
    return next((number for name, number in _MONTHS.items() if name.startswith(key[:3])), 0)


def _period(text: str) -> tuple[str, str] | None:
    """The sale period "от ... до ...". A range near "срок" or "продажба" is preferred to any other."""
    days = _days(text)
    ranges = []
    for first, second in zip(days, days[1:], strict=False):
        gap = text[first[1]:second[0]]
        if len(gap) <= 45 and _RANGE_MARK.search(gap) and not re.search(r"(?<!г)(?<!ч)(?<!год)(?<!час)\.\s", gap):
            starts, ends = _as_dt(first[2]), _as_dt(second[2])
            if starts and ends and starts <= ends:
                ranges.append((not _RANGE_WORDS.search(text[max(0, first[0] - 120):first[0]]), first[2], second[2]))
    if not ranges:
        return None
    return min(ranges, key=lambda item: item[0])[1:]


def _day_after(text: str, words: str) -> str | None:
    """First date within a few words of a label."""
    days = _days(text)
    for match in re.finditer(rf"(?i)(?<![А-Яа-яA-Za-z])(?:{words})(?![А-Яа-яA-Za-z])", text):
        near = next((stamp for start, _, stamp in days if 0 <= start - match.end() <= 30), None)
        if near:
            return near
    return None


# --------------------------------------------------------------------------- case, bailiff, encumbrances

_CASE = re.compile(
    r"(?i)(?<![а-яa-z.])(изп(?:ълнително|ълн|\.)?\s?(?:дело|д\.)|и\.\s?д\.|дело)\s*(?:с\s)?(?:№|номер|no\.?|n:?)?\s*:?\s*"
    r"(\d{4} \d{3} \d{2} \d{5}|\d{1,8}\s?/\s?(?:(?:19|20)\d{2}|\d{2})(?!\d)|\d{3,20})"
)
_CASE_VALUE = re.compile(r"\d{4} \d{3} \d{2} \d{5}|\d{1,8}\s?/\s?(?:(?:19|20)\d{2}|\d{2})(?!\d)|\d{3,20}")
_PERSON = r"[А-Я][А-Яа-я]+(?:-[А-Я][А-Яа-я]+)?(?:\s[А-Я][А-Яа-я]+(?:\s?-\s?[А-Я][А-Яа-я]+)?){1,3}"
_BAILIFF = re.compile(rf"(?:\bЧСИ|(?i:частен\s+съдебен\s+изпълнител))\s*[:–,-]?\s*({_PERSON})")
_BAILIFF_AFTER_NAME = re.compile(rf"(?:\bДолуподписан\w+\s|\bПодписан\w+\s|(?<![А-Яа-я]))({_PERSON})\s*[–,-]\s*(?:ЧСИ\b|(?i:частен\s+съдебен\s+изпълнител))")
_REG_NO = re.compile(r"(?i)рег(?:истрационен|\.)?\s*(?:№|номер|no\.?)\s*(?:на\s+)?(?:чси)?\s*:?\s*(\d{1,4})(?![\d/.])")
_SHARE = re.compile(r"(?<![\d/])(\d{1,5}\s?/\s?\d{1,6})\s*(?:\([^)]{0,40}\)\s*)?(?:идеалн\w+\s+част\w*|ид\.\s?ч)", re.IGNORECASE)
_SHARE_COMMON = re.compile(r"(?i)^[^.;]{0,30}(?:от\s+)?(?:общите части|правото на строеж|дворното място|мястото|терена|сградата)")

_ENCUMBRANCES: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("ипотека", re.compile(r"(?i)\bипотек\w*")),
    ("възбрана", re.compile(r"(?i)\bвъзбран\w*")),
    ("договор за наем", re.compile(r"(?i)\bдоговор\w*\s+за\s+(?:наем|аренда)|\b(?:отдаден\w*\s+)?под\s+(?:наем|аренда)|\bнаемател\w*|\bнаемн\w+\s+(?:договор|правоотнош)\w*")),
    ("делба", re.compile(r"(?i)\bделб\w*")),
    ("право на ползване", re.compile(r"(?i)\bправо\s+на\s+ползване")),
    ("вписана искова молба", re.compile(r"(?i)\bискова\s+молба")),
    ("вписана тежест", re.compile(r"(?i)\bвписан\w*\s+(?:\w+\s+)?тежест\w*|\bс\s+тежест\w*|\bтежести\s*:\s*(?=да\b)")),
)
_NEGATION_BEFORE = re.compile(
    r"(?i)\b(?:няма|нямат|без|липсват?|не\s+(?:са|е|се|тежат?|съществуват?|фигурират?)|свобод\w+\s+от|заличен\w*|погасен\w*|вдигнат\w*|отпадн\w+)\b"
)
_NEGATION_AFTER = re.compile(r"(?i)^[^,;]{0,12}[\s:–-](?:няма|нямат|не(?:\s+(?:са|е|се|тежат?)\b|\s*$)|липсват?|заличен\w*|погасен\w*|вдигнат\w*)(?![а-я])|^\s*[:–-]\s*не(?![а-я])|^\s+(?:са|е)\s+(?:заличен|погасен|вдигнат)\w*")
_CONTRAST = re.compile(r"(?i)\b(?:но|освен|обаче|а|с изключение на)\b")
_CLAUSE_END = re.compile(r"(?<!гр)(?<!ул)(?<!бл)(?<!изп)(?<!бул)(?<!кв)\.(?=\s|$)|[;\n]")
_CLEAR = re.compile(r"(?i)\b(?:без|няма|не\s+са\s+вписани|свобод\w+\s+от)\s+(?:\w+\s+){0,2}(?:тежест\w*|ипотек\w*|възбран\w*)|\bтежести\s*[:–-]?\s*(?:няма|не)\b")


def _encumbrances(text: str) -> list[str]:
    """Encumbrances the notice says exist. "Няма ипотеки", "без тежести" and "наематели не са известни" are not such."""
    found: list[str] = []
    for clause in _CLAUSE_END.split(text):
        for label, pattern in _ENCUMBRANCES:
            if label in found:
                continue
            for match in pattern.finditer(clause):
                before = _CONTRAST.split(clause[max(0, match.start() - 90):match.start()])[-1]
                if not _NEGATION_BEFORE.search(before) and not _NEGATION_AFTER.search(clause[match.end():match.end() + 40]):
                    found.append(label)
                    break
    return found


def _case(text: str) -> str | None:
    general = None
    for match in _CASE.finditer(text):
        number = re.sub(r"\s?/\s?", "/", match.group(2))
        if not match.group(1).lower().startswith("дело"):
            return number
        if general is None and not re.search(r"(?i)(?:гр(?:ажданско|\.)?|наказателно|търговско|т\.)\s*$", text[max(0, match.start() - 16):match.start()]):
            general = number
    return general


def _ideal_share(text: str) -> str | None:
    for match in _SHARE.finditer(text):
        if not _SHARE_COMMON.search(text[match.end():match.end() + 60]):
            return re.sub(r"\s", "", match.group(1))
    return None


# --------------------------------------------------------------------------- auctions


def parse_auction_html(url: str, html: str | bytes, now: datetime | None = None) -> dict[str, Any]:
    """One auction notice. A field that is not in the notice is None and is named in `missing`."""
    page = read_page(url, html)
    source = detect_auction_source(url)
    facts = Facts()
    if _looks_blocked(page, has_vehicle=False):
        facts.note("Сайтът върна страница за проверка вместо обявлението.")
        return _auction_result(url, page, source, facts, "blocked", now)
    if not is_listing_url(url) and len(_listing_links(page, 6)) >= 5:
        facts.note("Страницата е списък с продажби; отворете една конкретна обява.")
        return _auction_result(url, page, source, facts, "results", now)
    segments = page.segments[:MAX_ADVERT_SEGMENTS]
    # What follows "РЕГ. № ЧСИ" on the bailiffs' register is the bailiff's own office, not the property.
    office = next((index for index, segment in enumerate(segments) if _LABELS.get(_label_key(segment)) == "bailiff_reg_no"), len(segments))
    labels = _labelled(segments[:office])
    labels.update({key: value for key, value in _labelled(segments[office:office + 2]).items() if key == "bailiff_reg_no"})
    text = "\n".join(segments[:office])
    flat = " ".join(segments[:office])
    whole = "\n".join(segments)

    _auction_price(text, labels, facts)
    _auction_deposit(flat, source, facts)
    _auction_dates(flat, labels, facts)
    _auction_place(flat, labels, facts)
    _auction_type(segments[:office], labels, page, facts)
    _auction_people(whole, labels, facts)
    area = _choose_area(labels.get("area_sqm", "")) or _choose_area(labels.get("description", "")) or _choose_area(flat)
    facts.put("area_sqm", area, f"площ: {area} кв.м", 0.8)
    case = _CASE_VALUE.search(labels.get("case_number", ""))
    facts.put("case_number", re.sub(r"\s?/\s?", "/", case.group(0)) if case else _case(flat), "номер на дело в обявлението", 0.8)
    share = _ideal_share(flat)
    if share:
        facts.put("ideal_share", share, f"{share} идеална част", 0.9)
        facts.note(f"Продава се само {share} идеална част, а не целият имот.")
    facts.values["encumbrances"] = _encumbrances(flat)
    facts.values["clear_statement"] = bool(_CLEAR.search(flat))
    documents = (_document(page, href) for href in page.hrefs if re.search(r"(?i)\.(?:pdf|docx?|jpe?g)(?:$|\?)", href))
    facts.values["documents"] = list(dict.fromkeys(link for link in documents if link))[:10]
    return _auction_result(url, page, source, facts, "listing", now)


def _document(page: Page, href: str) -> str | None:
    try:
        link = urljoin(page.url, href)
    except ValueError:
        return None
    return link if _host(link) == _host(page.url) and len(link) < 600 and "/upload" in unquote(link).lower() else None


def _auction_price(text: str, labels: dict[str, str], facts: Facts) -> None:
    items = parse_money(text)
    usable = [item for item in items if item["context"] is None]
    starts = [item for item in usable if item["kind"] == "start_price"]
    named = starts or [item for item in usable if item["kind"] == "price"]
    if not named and len({(item["amount"], item["currency"]) for item in usable}) == 1:
        named = usable
        facts.note("Сумата не е наречена изрично „начална цена“; проверете я в обявлението.")
    if named:
        chosen = next((item for item in named if item["currency"] == "EUR"), named[0])
        facts.put("start_price", chosen["amount"], f"{chosen['kind']}: {chosen['raw']}", 0.9)
        facts.put("currency", chosen["currency"], chosen["raw"], 0.9)
        if len({item["amount"] for item in starts if item["currency"] == chosen["currency"]}) > 1:
            facts.note("В обявлението има повече от една начална цена; взета е първата.")
        return
    bare = re.search(r"(?i)(?:начална|стартова|тръжна)\s+(?:\w+\s+)?цена[^0-9]{0,20}([0-9][0-9 .,']{2,16})", labels.get("start_price") or text)
    value = parse_number(bare.group(1)) if bare else parse_number(labels.get("start_price"))
    if value and value >= 1:
        facts.put("start_price", value, f"начална цена: {value}", 0.7)
        # "24 000 (двадесет и четири хиляди) евро"
        spelled = re.match(r"(?i)\s*\([^)]{3,160}\)\s*(евро|eur|€|лв|лева|bgn)", bare.string[bare.end():]) if bare else None
        if spelled:
            facts.put("currency", "EUR" if spelled.group(1).lower() in {"евро", "eur", "€"} else "BGN", spelled.group(1), 0.85)
            return
        facts.note("Валутата на началната цена не е написана; проверете дали е в евро.")


_NOT_DEPOSIT = re.compile(
    r"(?i)документаци|\bстъпка|\bтакса|\bнаддаван|\bцена\s+на\b|\bоглед|(?<!\bлв)(?<!\bг)(?<!\bчл)(?<!\bал)(?<!\bт)(?<!\d)\.\s+(?=[А-Я])"
)


def _auction_deposit(flat: str, source: str, facts: Facts) -> None:
    """A deposit stated in the notice wins; otherwise 10% applies only to sales by enforcement agents."""
    price, currency = facts.values.get("start_price"), facts.values.get("currency")
    word = r"(?:задатък\w*|депозит\w*|гаранци\w+\s+за\s+участие)"
    for match in re.finditer(rf"(?i)\b{word}", flat):
        after = flat[match.start():match.start() + 170]
        percent = re.search(r"(?<![\d.,])(\d{1,2})\s?(?:%|на\s+сто|процента)", after)
        # Another label or a new sentence means the amount after it is not the deposit.
        other = _NOT_DEPOSIT.search(after, len(match.group(0)))
        if other:
            after = after[: other.start()]
            percent = percent if percent and percent.start() < other.start() else None
        # "депозит 10% от началната цена 120 000 лв": the amount here is the price, not the deposit.
        amounts = [item for item in parse_money(after) if item["context"] != "converted" and item["amount"] != price]
        first = after.find(amounts[0]["raw"]) if amounts else -1
        if percent and price and first > percent.start() and abs(amounts[0]["amount"] - price * int(percent.group(1)) / 100) > 1:
            amounts = []
        if amounts and price and amounts[0]["currency"] == currency and amounts[0]["amount"] < price:
            facts.put("deposit", amounts[0]["amount"], f"депозит: {amounts[0]['raw']}", 0.9)
            facts.values["deposit_note"] = "Размерът е посочен в обявлението."
            return
        if percent and price and 1 <= int(percent.group(1)) <= 50:
            facts.put("deposit", round(price * int(percent.group(1)) / 100, 2), f"депозит: {percent.group(0)} от {price}", 0.9)
            facts.values["deposit_note"] = f"{percent.group(1)}% от началната цена, както е посочено в обявлението."
            return
    if source == "chsi" or source == "unknown" and re.search(r"\bЧСИ\b|(?i:съдебен\s+изпълнител|изп(?:ълнително|\.)\s?дело)", flat):
        if price:
            facts.put("deposit", round(price * CHSI_DEPOSIT_PERCENT / 100, 2), "10% от началната цена", 0.7)
        facts.values["deposit_note"] = "10% от началната цена по чл. 489 от Гражданския процесуален кодекс; плаща се преди подаване на предложението."
    elif source == "nap":
        facts.values["deposit_note"] = "НАП определя депозита в обявлението; тук не е намерен, проверете го там."
    else:
        facts.values["deposit_note"] = "Депозитът не е посочен в прочетения текст; проверете тръжните условия."


def _auction_dates(flat: str, labels: dict[str, str], facts: Facts) -> None:
    period = _period(labels.get("period", "")) or _period(flat)
    if period:
        facts.put("starts_at", period[0], f"срок: от {period[0]} до {period[1]}", 0.9)
        facts.put("ends_at", period[1], f"срок: от {period[0]} до {period[1]}", 0.9)
    single = _days(labels.get("period", ""))
    facts.put("starts_at", single[0][2] if single else None, f"дата: {labels.get('period')}", 0.85)
    for name, words in (("starts_at", "начало|начална дата|започва|ще се проведе(?: на)?|дата на провеждане(?: на търга)?|start"), ("ends_at", "край|крайна дата|краен срок|приключва|end")):
        labelled = _days(labels.get(name, ""))
        stamp = labelled[0][2] if labelled else _day_after(flat, words)
        facts.put(name, stamp, f"{words.split('|')[0]}: {stamp}", 0.8)
    opening = _days(labels.get("opening", ""))
    stamp = opening[0][2] if opening else _day_after(flat, "обявяване(?:то)?(?: на)?(?: купувача?)?|отваряне(?:то)?(?: на)?(?: предложенията)?")
    facts.put("opening_at", stamp, f"обявяване: {stamp}", 0.8)


def _auction_place(flat: str, labels: dict[str, str], facts: Facts) -> None:
    for name in ("city", "place", "address"):
        city = _squeeze_place(labels.get(name))
        if city:
            facts.put("city", city, f"{name}: {labels[name]}", 0.9)
            break
    prefix, name = next(_settlements(labels.get("description", "")), None) or next(_settlements(flat), (None, None))
    facts.put("city", name, f"{prefix} {name}", 0.75)
    settled = _SETTLEMENT.search(labels.get("city", "") or labels.get("address", ""))
    prefix = next(_settlements(settled.group(0)), (None, None))[0] if settled else prefix if name == facts.values.get("city") else None
    if facts.values.get("city") and prefix:
        facts.put("settlement", f"{prefix} {facts.values['city']}", "", 0.75)
    address = labels.get("address")
    if not address or not re.search(r"[А-Яа-я]{3}", address):
        address = _street_address(flat)
    facts.put("address", clean_text(address)[:200].strip(" ,.") if address else None, f"адрес: {address}", 0.7)
    facts.put("court", labels.get("court") if len(labels.get("court", "")) <= 40 else None, "окръжен съд", 0.8)
    facts.put("construction", labels.get("construction") if len(labels.get("construction", "")) <= 40 else None, "тип строителство", 0.8)


_ADDRESS_START = re.compile(
    rf"(?:гр\.|град|с\.|село)\s?{_PLACE}\s*,\s*(?=[^;\n]{{0,40}}?(?:ул\.|бул\.|ж\.\s?к\.|жк\b|кв\.\s?[А-Я„\"]|р-н|район|бл\.|пл\.|местност|№))"
)
_ADDRESS_END = re.compile(
    r"[;\n]|[\s,]+(?:с\s+площ|със\s+застроена|с\s+идентификатор|начална|състоящ|при\s+граници|при\s+съседи|заедно|ведно|изп\.|предназначение|площ|цели?ят|цялата"
    r"|по\s+плана|представлява|както\s+и|вид\b|срок|цена|тел\b|тел\.)|(?<![А-Яа-я-][а-я])(?<!бул)(?<!-н)(?<!\bс)(?<!\bк)\.\s+(?=[А-Я])",
    re.IGNORECASE,
)


def _street_address(flat: str) -> str | None:
    """Settlement with street, block or quarter from running text, but not the address of an office."""
    for match in _ADDRESS_START.finditer(flat):
        if _OFFICE_BEFORE.search(flat[max(0, match.start() - 40):match.start()]):
            continue
        tail = flat[match.start():match.start() + 170]
        end = _ADDRESS_END.search(tail, match.end() - match.start())
        return tail[:end.start()] if end else tail.rsplit(",", 1)[0]
    return None


def _auction_type(segments: list[str], labels: dict[str, str], page: Page, facts: Facts) -> None:
    facts.put("property_type", _property_type(labels.get("type", "")), f"вид: {labels.get('type')}", 0.95)
    for segment in segments:
        # The register shows the type as an element of its own.
        if len(segment) <= 30 and any(pattern.fullmatch(segment) for _, pattern in _TYPES):
            facts.put("property_type", _property_type(segment), segment, 0.9)
            break
    flat = " ".join(segments)
    purpose = _PURPOSE.search(flat)
    for value in (*page.headings[:2], purpose.group(1) if purpose else "", page.title, labels.get("description", ""), flat):
        kind = _property_type(value)
        if kind:
            facts.put("property_type", kind, value[:80], 0.75)
            break


def _auction_people(whole: str, labels: dict[str, str], facts: Facts) -> None:
    name = labels.get("bailiff_name", "")
    if not re.fullmatch(_PERSON, name):
        match = _BAILIFF_AFTER_NAME.search(whole) or _BAILIFF.search(whole.replace("\n", " \n "))
        name = clean_text(match.group(1)) if match else ""
    if name and not re.match(r"(?i)(?:продажба|камара|регистър|всички|обяв)", name):
        facts.put("bailiff_name", name, f"съдебен изпълнител: {name}", 0.85)
    number = re.search(r"\d{1,4}", labels.get("bailiff_reg_no", "")) or None
    match = _REG_NO.search(whole)
    facts.put("bailiff_reg_no", number.group(0) if number else match.group(1) if match else None, "рег. № на съдебния изпълнител", 0.9)


def _auction_result(url: str, page: Page, source: str, facts: Facts, page_type: str, now: datetime | None) -> dict[str, Any]:
    values = facts.values
    price, currency = values.get("start_price"), values.get("currency")
    in_euro = {"EUR": price, "BGN": round(price / EUR_BGN, 2) if price else None}.get(currency or "") if price else None
    if currency == "BGN":
        facts.note("Цената е само в левове: обявлението вероятно е отпреди 2026 г. Проверете дали още е валидно.")
    found = [name for name in AUCTION_FIELDS if values.get(name) is not None]
    encumbrances = values.get("encumbrances") or []
    if encumbrances:
        note = "В обявлението се споменават: " + ", ".join(encumbrances) + ". Вземете удостоверение за тежести преди депозита."
    elif values.get("clear_statement"):
        note = "В обявлението пише, че няма тежести. Потвърдете го с удостоверение за тежести преди депозита."
    else:
        note = "В обявлението не се споменават тежести. Това не значи, че няма: проверете ипотеки, възбрани и договори преди депозита."
    return {
        "ok": True,
        "url": url,
        "source": source,
        "city": values.get("city"),
        "property_type": values.get("property_type"),
        "start_price": price,
        "deposit": values.get("deposit"),
        "starts_at": values.get("starts_at"),
        "ends_at": values.get("ends_at"),
        "case_number": values.get("case_number"),
        "encumbrances": encumbrances,
        "currency": currency,
        "start_price_eur": in_euro,
        "deposit_note": values.get("deposit_note"),
        "encumbrances_note": note if page_type == "listing" else None,
        "opening_at": values.get("opening_at"),
        "status": auction_status(values.get("starts_at"), values.get("ends_at"), now),
        "settlement": values.get("settlement"),
        "address": values.get("address"),
        "area_sqm": values.get("area_sqm"),
        "construction": values.get("construction"),
        "ideal_share": values.get("ideal_share"),
        "court": values.get("court"),
        "bailiff_name": values.get("bailiff_name"),
        "bailiff_reg_no": values.get("bailiff_reg_no"),
        "documents": values.get("documents") or [],
        "title": None if page_type == "blocked" else page.title or (page.headings[0] if page.headings else None),
        "page_type": page_type,
        "blocked_like": page_type == "blocked",
        "fields_found": found,
        "missing": [name for name in AUCTION_FIELDS if name not in found],
        "evidence": {name: facts.evidence[name] for name in found if facts.evidence.get(name)},
        "notes": list(facts.notes),
    }


def auction_status(starts_at: Any, ends_at: Any, now: datetime | None = None) -> str | None:
    """предстояща, текуща (offers are being accepted) or приключила; None when the dates do not tell."""
    current = _aware(now)
    starts, ends = _as_dt(starts_at), _end_of(ends_at)
    if ends and ends < current:
        return "приключила"
    if starts and starts > current:
        return "предстояща"
    if starts and ends:
        return "текуща"
    return "предстояща" if ends and not starts else None


def extract_auction(url: str, html: str | None = None, fetcher: Any | None = None) -> dict[str, Any]:
    page: str | bytes | None = html
    if page is None:
        try:
            assert_safe_url(url)
            getter = fetcher or _fetch
            page = getter(url)
        except (SSRFError, httpx.HTTPError, httpx.InvalidURL, OSError) as exc:
            return {"ok": False, "url": url, "error": f"търгът не можа да се извлече: {exc}"}
    parsed = parse_auction_html(url, page or "")
    if parsed["page_type"] == "blocked":
        return {
            "ok": False,
            "url": url,
            "blocked_like": True,
            "error": "сайтът върна страница за проверка или празна страница вместо обявлението; отворете го в браузъра и поставете текста",
        }
    if parsed["page_type"] == "results":
        return {"ok": False, "url": url, "error": "това е списък с продажби, а не една обява; дайте адреса на конкретната продажба"}
    return parsed


# --------------------------------------------------------------------------- property adverts

_LD_PROPERTY = {
    "realestatelisting", "product", "apartment", "house", "singlefamilyresidence", "residence", "accommodation", "place", "offer",
    "individualproduct", "landform",
}
_NEIGHBOURS = re.compile(r"(?i)itemlistelement|isrelatedto|issimilarto|recommend|similar")
_TITLE_PLACE = re.compile(
    rf"(?:\s[-–]\s|\sв\s|,\s)(?:(?:гр\.|град|с\.|село)\s?)?({_PLACE})\s*,\s*((?:(?:кв\.|ж\.к\.|жк)\s?)?[А-Я0-9][А-Яа-я0-9 .\-]{{1,40}}?)(?=\s[-–•|]|\s*$|,|::)"
)
_NOT_DISTRICT = re.compile(r"(?i)^(?:област|община|обява|българия|\d+$|етаж|цена|продава|тухла|панел)")
_NO_PRICE = re.compile(r"(?i)не е обявена|при запитване|по договаряне|по споразумение")


def parse_property_listing_html(url: str, html: str | bytes) -> dict[str, Any]:
    """Property advert (imot.bg, imoti.net, alo.bg, olx.bg and similar). Sellers' phones and names are never extracted."""
    source = detect_property_source(url)
    page = read_page(url, html)
    facts = Facts()
    if _looks_blocked(page, has_vehicle=False):
        facts.note("Сайтът върна страница за проверка вместо обявата.")
        return _property_result(url, page, source, facts, "blocked")
    if not is_listing_url(url) and len(_listing_links(page, 6)) >= 5:
        facts.note("Страницата е списък с обяви, а не една обява; отворете конкретна обява.")
        return _property_result(url, page, source, facts, "results")
    _guarded(_property_from_ld, page, facts)
    _guarded(_property_from_olx, page, facts)
    title = page.metas.get("og:title") or page.title
    headline = " | ".join(clean_text(value) for value in dict.fromkeys((*page.headings[:1], title, page.title)) if value)[:600]
    near = page.advert[:160]
    labels = _labelled(near)
    _property_details(labels, headline, near, facts)
    _property_price(page, labels, near, headline, facts)
    text = "\n".join(near)
    note = _VAT_NOTES.search(text)
    facts.put("vat_note", clean_text(note.group(0)) if note else None, "текст", 0.8)
    if re.search(r"(?i)обявата\s+(?:е\s+(?:архивирана|изтекла|неактивна|свалена)|не е активна)", " ".join(page.segments[:400])):
        facts.put("availability", "archived", "обявата е архивирана", 0.9)
        facts.note("Обявата е архивирана.")
    known = {"deal", "property_type", "price", "area_sqm"} & set(facts.values)
    return _property_result(url, page, source, facts, "listing" if len(known) >= 2 or source and known else "unknown")


def read_property_page(url: str, html: str | bytes) -> dict[str, Any]:
    """The advert or the auction notice on a known property site, or an empty dict."""
    source = detect_property_source(url)
    if not source:
        return {}
    auction = source in {"chsi", "nap"}
    row = parse_auction_html(url, html) if auction else parse_property_listing_html(url, html)
    if row.get("page_type") in {"results", "blocked"} or not row.get("fields_found"):
        return {}
    return {**row, "kind": "auction" if auction else "advert"}


_PROPERTY_LINES = (
    ("deal", "Сделка"), ("property_type", "Вид"), ("rooms", "Стаи"), ("city", "Населено място"), ("district", "Район"),
    ("address", "Адрес"), ("area_sqm", "Площ, кв.м"), ("floor", "Етаж"), ("floors_total", "Етажи в сградата"),
    ("construction", "Строителство"), ("year_built", "Година"), ("vat_note", "ДДС"), ("ideal_share", "Идеална част"),
    ("case_number", "Дело"), ("bailiff_name", "Съдебен изпълнител"), ("bailiff_reg_no", "Рег. № на съдебния изпълнител"),
)


def property_context(row: dict[str, Any]) -> str:
    """Plain Bulgarian facts about one advert or auction for the language model; never more than what was read."""
    if not row:
        return ""
    auction = row.get("kind") == "auction"
    lines = ["Обявление за продажба на търг:" if auction else "Обява за имот:", f"- Адрес на страницата: {row.get('url')}"]
    lines.extend(f"- {label}: {row[name]}" for name, label in _PROPERTY_LINES if row.get(name) not in (None, "", []))
    if auction:
        lines.append(f"- Начална цена: {_amount(row, 'start_price')}")
        lines.append(f"- Депозит: {_amount(row, 'deposit')}")
        for name, label in (("starts_at", "Начало"), ("ends_at", "Край"), ("opening_at", "Отваряне на офертите")):
            if row.get(name) or name != "opening_at":
                lines.append(f"- {label}: {_local(row.get(name)) or 'няма посочена дата'}")
        if row.get("status"):
            lines.append(f"- Състояние: {row['status']}")
        lines.extend(str(row[name]) for name in ("deposit_note", "encumbrances_note") if row.get(name))
    else:
        lines.append(f"- Цена: {_amount(row, 'price')}")
        if row.get("price_per_sqm"):
            lines.append(f"- Цена на кв.м: {_amount(row, 'price_per_sqm')}")
    lines.extend(f"Бележка: {clean_text(str(note))[:200]}" for note in (row.get("notes") or [])[:4])
    lines.append("Каквото не е изброено тук, го няма в прочетеното. Не го измисляй, а кажи, че липсва.")
    return "\n".join(lines)


def _property_from_ld(page: Page, facts: Facts) -> None:
    for block in page.json_ld[:20]:
        for _, node, parents in _walk_json(block, skip=_NEIGHBOURS):
            kinds = _types(node)
            if not kinds & _LD_PROPERTY or "offer" in kinds and parents:
                continue
            offers = node.get("offers") or (node if "offer" in kinds else None)
            for offer in (offers if isinstance(offers, list) else [offers])[:3]:
                if isinstance(offer, dict):
                    amount = _plain(offer.get("price"))
                    facts.add_price(amount, str(_plain(offer.get("priceCurrency")) or ""), "price", f"json-ld offers.price = {amount}", 0.95)
            size = node.get("floorSize") or node.get("area")
            if isinstance(size, dict) and str(size.get("unitCode") or "MTK").upper() in {"MTK", "M2"}:
                facts.put("area_sqm", parse_number(_plain(size)), f"json-ld floorSize = {_plain(size)}", 0.95)
            address = node.get("address")
            if isinstance(address, dict):
                facts.put("city", _squeeze_place(_plain(address.get("addressLocality"))), "json-ld address", 0.85)


def _property_from_olx(page: Page, facts: Facts) -> None:
    """OLX keeps the advert in __PRERENDERED_STATE__.ad.ad."""
    advert = next(
        (
            state["ad"]["ad"]
            for _, state in _embedded_states(page)
            if isinstance(state, dict) and isinstance(state.get("ad"), dict) and isinstance(state["ad"].get("ad"), dict)
        ),
        None,
    )
    if not advert:
        return
    price = (advert.get("price") or {}).get("regularPrice") or {}
    facts.add_price(price.get("value"), price.get("currencyCode"), "price", f"ad.price = {price.get('value')}", 0.95)
    location = advert.get("location") or {}
    facts.put("city", _squeeze_place(location.get("cityName")), f"ad.location.cityName = {location.get('cityName')}", 0.95)
    facts.put("district", clean_text(location.get("districtName"))[:60], "ad.location.districtName", 0.95)
    pairs = [f"{param.get('name')}: {param.get('value')}" for param in (advert.get("params") or [])[:60] if isinstance(param, dict) and param.get("value")]
    _property_details(_labelled(pairs), clean_text(advert.get("title")), [], facts)


def _property_details(labels: dict[str, str], headline: str, near: list[str], facts: Facts) -> None:
    rent = re.search(r"(?i)\bпод наем\b|\bнаем\b|\bнощувк", headline)
    sale = re.search(r"(?i)\bпродава(?:м|ме)?\b|\bпродажба\b|\bпродан\b", headline)
    facts.put("deal", "наем" if rent and not sale else "продажба" if sale else None, headline, 0.85)
    room = _ROOMS.search(labels.get("rooms", "")) or _ROOMS.search(headline)
    if room:
        word = f"{room.group(1).lower()}стаен" if room.group(1) else _ROOM_WORDS[room.group(2)]
        facts.put("rooms", word, room.group(0), 0.9)
    facts.put("property_type", _property_type(headline) or ("апартамент" if room else None), headline, 0.85)
    area = parse_number(labels.get("area_sqm")) if re.fullmatch(r"[\d .,]+", labels.get("area_sqm", "")) else _choose_area(labels.get("area_sqm", ""))
    facts.put("area_sqm", area, f"площ: {labels.get('area_sqm')}", 0.9)
    titled = _areas(headline)
    facts.put("area_sqm", titled[0][0] if titled else None, headline, 0.85)
    named = {value for value, is_named in _areas("\n".join(near)) if is_named}
    facts.put("area_sqm", named.pop() if len(named) == 1 else None, "площ в текста", 0.7)
    floor = re.match(r"(?i)\s*(партер|сутерен|\d{1,2})(?:\s?-?\s?(?:ти|ви|ри|ми|и|ят|ия))?(?:\s*(?:етаж)?\s*(?:от|/)\s*(\d{1,2}))?(?!\d|\s?-\s?\d)", labels.get("floor", ""))
    if floor:
        level = {"партер": 0, "сутерен": -1}.get(floor.group(1).lower())
        facts.put("floor", int(floor.group(1)) if level is None else level, f"етаж: {labels['floor']}", 0.9)
        facts.put("floors_total", int(floor.group(2)) if floor.group(2) else None, f"етаж: {labels['floor']}", 0.9)
    total = re.match(r"\s*(\d{1,2})\b", labels.get("floors_total", ""))
    facts.put("floors_total", int(total.group(1)) if total else None, f"етажи: {labels.get('floors_total')}", 0.9)
    material = re.search(r"(?i)\b(тухла|панел|епк|гредоред|стоманобетон\w*|пк|сглобяема|метална)\b", labels.get("construction", ""))
    facts.put("construction", material.group(1).lower() if material else None, f"строителство: {labels.get('construction')}", 0.9)
    built = re.search(r"\b(1[89]\d{2}|20[0-4]\d)\b", f"{labels.get('year_built', '')} | {labels.get('construction', '')}")
    facts.put("year_built", int(built.group(1)) if built else None, "година на строителство", 0.85)
    for name in ("city", "place", "address"):
        value = labels.get(name, "")
        parts = [part.strip() for part in value.split(",")]
        city = _squeeze_place(value)
        if city:
            facts.put("city", city, f"{name}: {value}", 0.85)
            if name != "address" and len(parts) > 1 and not _NOT_DISTRICT.match(parts[1]):
                facts.put("district", parts[1][:60], f"{name}: {value}", 0.8)
    facts.put("district", labels.get("district", "")[:60] or None, "квартал", 0.85)
    for value in (*headline.split(" | "), *[segment for segment in near[:14] if len(segment) <= 60]):
        match = _TITLE_PLACE.search(f" - {value}" if re.fullmatch(rf"{_PLACE}, [А-Я][А-Яа-я0-9 .-]{{1,40}}", value) else value)
        if match and not _NOT_DISTRICT.match(match.group(2)):
            facts.put("city", match.group(1), value, 0.8)
            if match.group(1) == facts.values.get("city"):
                facts.put("district", clean_text(match.group(2)), value, 0.8)
    prefix_name = next(_settlements(headline), None)
    facts.put("city", prefix_name[1] if prefix_name else None, headline, 0.75)


def _property_price(page: Page, labels: dict[str, str], near: list[str], headline: str, facts: Facts) -> None:
    if facts.prices:
        return
    rent = facts.values.get("deal") == "наем"
    if _NO_PRICE.search(labels.get("price", "")):
        facts.note("Цената не е обявена.")
        return
    allowed = {None, "instalment"} if rent else {None}
    for where, text in (
        ("етикет цена", f"Цена: {labels['price']}" if labels.get("price") else ""),
        ("поле за цена", page.price_blocks[0] if page.price_blocks else ""),
        ("заглавие", headline.split(" | ")[-1]),
        ("текст", "\n".join(near[:40])),
    ):
        items = [item for item in parse_money(text) if item["context"] in allowed and item["amount"] >= 10]
        if items and (where != "текст" or len({(item["amount"], item["currency"]) for item in items}) == 1):
            chosen = next((item for item in items if item["currency"] == "EUR"), items[0])
            facts.add_price(chosen["amount"], chosen["currency"], "price", f"{where}: {chosen['raw']}", 0.8)
            return
    unit = next((item for item in parse_money("\n".join(near[:40])) if item["context"] == "per_unit"), None)
    if unit:
        facts.put("price_per_sqm", unit["amount"], unit["raw"], 0.8)
        facts.put("currency", unit["currency"], unit["raw"], 0.8)
        facts.note("Обявена е само цена на квадратен метър, не и обща цена.")


def _property_result(url: str, page: Page, source: str | None, facts: Facts, page_type: str) -> dict[str, Any]:
    values = facts.values
    usable = [item for item in facts.prices if item["amount"] >= 1]
    price = next((item for item in usable if item["currency"] == "EUR"), usable[0] if usable else None)
    if price:
        facts.put("price", price["amount"], price["evidence"], price["trust"])
        facts.put("currency", price["currency"], price["evidence"], price["trust"])
    amount, currency, area = values.get("price"), values.get("currency"), values.get("area_sqm")
    in_euro = {"EUR": amount, "BGN": round(amount / EUR_BGN, 2) if amount else None}.get(currency or "") if amount else None
    if amount and area:
        facts.values.pop("price_per_sqm", None)
        facts.put("price_per_sqm", round(amount / area, 2), f"{amount} / {area} кв.м", 0.9)
    if page_type == "unknown":
        facts.note("На страницата не е открита обява за имот.")
    found = [name for name in PROPERTY_FIELDS if values.get(name) is not None]
    key_fields = ("property_type", "price", "area_sqm", "city")
    confidence = sum(facts.trust[name] for name in key_fields if name in found) / len(key_fields)
    return {
        "ok": True,
        "url": url,
        "source": source or "unknown",
        "title": None if page_type == "blocked" else page.title or None,
        "deal": values.get("deal"),
        "property_type": values.get("property_type"),
        "rooms": values.get("rooms"),
        "price": amount,
        "currency": currency,
        "price_eur": in_euro,
        "area_sqm": area,
        "price_per_sqm": values.get("price_per_sqm"),
        "city": values.get("city"),
        "district": values.get("district"),
        "floor": values.get("floor"),
        "floors_total": values.get("floors_total"),
        "construction": values.get("construction"),
        "year_built": values.get("year_built"),
        "vat_note": values.get("vat_note"),
        "availability": values.get("availability"),
        "page_type": page_type,
        "blocked_like": page_type == "blocked",
        "fields_found": found,
        "missing": [name for name in PROPERTY_FIELDS if name not in found],
        "evidence": {name: facts.evidence[name] for name in found},
        "notes": list(facts.notes),
        "confidence": round(confidence, 2),
    }


# --------------------------------------------------------------------------- watches


class PropertyWatchStore:
    def __init__(self, db: Any | None = None) -> None:
        self.db = db
        self._rows: dict[str, dict[str, Any]] = {}
        self.reminded: dict[tuple[str, str, str], object] = {}

    def _use_db(self) -> bool:
        return isinstance(self.db, Database) or (
            self.db is not None and hasattr(self.db, "pool") and hasattr(self.db, "list_property_watches")
        )

    def list_watches(self, agent_id: str) -> list[dict[str, Any]]:
        if self._use_db():
            return self.db.list_property_watches(str(agent_id))
        return [row for row in self._rows.values() if str(row["agent_id"]) == str(agent_id)]

    def create_watch(self, agent_id: str, parsed: dict[str, Any]) -> dict[str, Any]:
        payload = {
            "agent_id": str(agent_id),
            "source_url": parsed.get("url"),
            "city": parsed.get("city"),
            "property_type": parsed.get("property_type"),
            "start_price": parsed.get("start_price"),
            "deposit": parsed.get("deposit"),
            "starts_at": parsed.get("starts_at"),
            "ends_at": parsed.get("ends_at"),
            "case_number": parsed.get("case_number"),
            "encumbrances": parsed.get("encumbrances") or [],
            "payload": parsed,
        }
        if self._use_db():
            payload = dict(payload)
            payload["starts_at"] = _as_dt(payload.get("starts_at"))
            payload["ends_at"] = _as_dt(payload.get("ends_at"))
            return self.db.create_property_watch(payload)
        row = {"id": str(uuid4()), **payload, "created_at": datetime.now(timezone.utc)}
        self._rows[row["id"]] = row
        return row

    def delete_watch(self, agent_id: str, watch_id: str) -> bool:
        if self._use_db():
            return self.db.delete_property_watch(str(agent_id), str(watch_id))
        row = self._rows.get(str(watch_id))
        if not row or str(row["agent_id"]) != str(agent_id):
            return False
        self._rows.pop(str(watch_id), None)
        return True

    def upcoming(self, agent_id: str, now: datetime | None = None) -> list[dict[str, Any]]:
        current = _aware(now)
        rows = []
        for row in self.list_watches(agent_id):
            ends = _end_of(row.get("ends_at") or row.get("starts_at"))
            if ends is None or ends >= current - timedelta(hours=1):
                rows.append(row)
        return rows


def auction_prompt(rows: list[dict[str, Any]]) -> str:
    if not rows:
        return ""
    lines = ["Активни/предстоящи търгове за този агент:"]
    for row in rows:
        status = auction_status(row.get("starts_at"), row.get("ends_at"))
        lines.append(
            f"- {row.get('city') or 'неизвестен град'}: {row.get('property_type') or 'имот'}, "
            f"начална цена {_amount(row, 'start_price')}, депозит {_amount(row, 'deposit')}, "
            f"дело {row.get('case_number') or 'не е посочено'}, "
            f"начало {_local(row.get('starts_at')) or 'не е посочено'}, край {_local(row.get('ends_at')) or 'не е посочен'}"
            + (f", {status}" if status else "")
        )
    return "\n".join(lines)


def remind_due_auctions(store: PropertyWatchStore, notifications: Any, agent_id: str, now: datetime | None = None) -> list[dict[str, Any]]:
    """Notify when a sale starts or its offers close within two days: once per watch and calendar day, also after a restart."""
    current = _aware(now)
    day = current.astimezone(SOFIA).date()
    guard = getattr(store, "reminded", None)
    if not isinstance(guard, dict):
        guard = {}
    for key in [key for key in list(guard) if key[2] != day.isoformat()]:
        guard.pop(key, None)
    sent: set[str] | None = None
    created = []
    for row in store.upcoming(agent_id, current):
        starts, ends = _as_dt(row.get("starts_at")), _end_of(row.get("ends_at"))
        soon = [name for name, moment in (("start", starts), ("end", ends)) if moment and timedelta(0) <= moment - current <= timedelta(days=2)]
        if not soon:
            continue
        key = (str(agent_id), str(row.get("id") or row.get("source_url") or ""), day.isoformat())
        token = object()
        if guard.setdefault(key, token) is not token:
            continue
        try:
            body = _reminder(row, closing="start" not in soon)
            if sent is None:
                sent = _sent_today(notifications, agent_id, day)
            if body not in sent:
                created.append(_notify(notifications, agent_id, body))
        except Exception:
            guard.pop(key, None)
            raise
    return created


_REMINDER_TITLE = "Предстоящ търг"


def _reminder(row: dict[str, Any], closing: bool = False) -> str:
    kind = str(row.get("property_type") or "имот").capitalize()
    place = f" в {row['city']}" if row.get("city") else ""
    when = f"приемането на предложения свършва на {_local(row.get('ends_at'))}" if closing else f"продажбата започва на {_local(row.get('starts_at'))}"
    text = f"{kind}{place}: {when}. Начална цена {_amount(row, 'start_price')}, депозит {_amount(row, 'deposit')}."
    if row.get("ends_at") and not closing:
        text += f" Краен срок {_local(row['ends_at'])}."
    if row.get("case_number"):
        text += f" Дело {row['case_number']}."
    link = str(row.get("source_url") or "")
    return f"{text} {link}" if re.match(r"https?://", link) else text


def _notify(notifications: Any, agent_id: str, body: str) -> dict[str, Any]:
    extra = {"agent_id": str(agent_id)} if _accepts(notifications.add_notification, "agent_id") else {}
    return notifications.add_notification(title=_REMINDER_TITLE, body=body, severity="warn", **extra)


def _sent_today(notifications: Any, agent_id: str, day: date) -> set[str]:
    """Reminders already stored today, so that a restart does not repeat them."""
    lister = getattr(notifications, "list_notifications", None)
    if not callable(lister):
        return set()
    options: dict[str, Any] = {"limit": 200} if _accepts(lister, "limit") else {}
    if _accepts(lister, "agent_id"):
        options["agent_id"] = str(agent_id)
    sent = set()
    for item in lister(**options) or []:
        stamp = _as_dt(item.get("created_at"))
        if item.get("title") == _REMINDER_TITLE and stamp and stamp.astimezone(SOFIA).date() == day:
            sent.add(str(item.get("body")))
    return sent


def _accepts(function: Any, name: str) -> bool:
    try:
        parameters = inspect.signature(function).parameters
    except (TypeError, ValueError):
        return False
    return name in parameters or any(item.kind is inspect.Parameter.VAR_KEYWORD for item in parameters.values())


def _amount(row: dict[str, Any], name: str) -> str:
    value = row.get(name)
    if value is None:
        return "не е посочен" if name == "deposit" else "не е посочена"
    payload = row.get("payload") if isinstance(row.get("payload"), dict) else {}
    unit = {"EUR": "евро", "BGN": "лв."}.get(row.get("currency") or payload.get("currency") or "", "(валутата не е посочена)")
    number = f"{float(value):,.2f}".replace(",", " ").removesuffix(".00")
    return f"{number.replace('.', ',')} {unit}"


def _local(value: Any) -> str | None:
    moment = _as_dt(value)
    if moment is None:
        return None
    if _date_only(moment):
        return moment.strftime("%d.%m.%Y")
    return moment.astimezone(SOFIA).strftime("%d.%m.%Y, %H:%M ч.")


def _fetch(url: str) -> bytes:
    return fetch_page(url)[0]


def fetch_page(url: str) -> tuple[bytes, str | None]:
    """Page bytes and the charset from the header. Call it from a worker thread.

    The httpx timeout is for one read only, so a site that sends a byte now and then needs a limit for the whole page.
    """
    try:
        return asyncio.run(asyncio.wait_for(_download(url), FETCH_SECONDS))
    except TimeoutError as exc:
        raise httpx.ReadTimeout("сайтът не отговори навреме") from exc


async def _download(url: str) -> tuple[bytes, str | None]:
    async with httpx.AsyncClient(timeout=12.0, follow_redirects=False) as client:
        for _ in range(6):
            # A redirect must not lead to an internal address either.
            assert_safe_url(url)
            async with client.stream("GET", url, headers={"User-Agent": "OnyxLocal/7.3"}) as response:
                if response.is_redirect and response.headers.get("location"):
                    url = urljoin(url, response.headers["location"])
                    continue
                response.raise_for_status()
                body = bytearray()
                async for chunk in response.aiter_bytes():
                    body.extend(chunk)
                    if len(body) >= MAX_HTML_CHARS:
                        break
                return bytes(body), response.charset_encoding
    raise httpx.HTTPError("твърде много пренасочвания")


# --------------------------------------------------------------------------- time helpers


def _aware(value: datetime | None) -> datetime:
    current = value or datetime.now(timezone.utc)
    return current if current.tzinfo else current.replace(tzinfo=timezone.utc)


def _date_only(moment: datetime) -> bool:
    """A date without an hour is stored as midnight UTC."""
    utc = moment.astimezone(timezone.utc)
    return (utc.hour, utc.minute, utc.second) == (0, 0, 0)


def _end_of(value: Any) -> datetime | None:
    """A deadline given only as a date lasts until the end of that day."""
    moment = _as_dt(value)
    if not moment or not _date_only(moment):
        return moment
    return datetime.combine(moment.astimezone(timezone.utc).date(), time.max, SOFIA).astimezone(timezone.utc)


def _as_dt(value: Any) -> datetime | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    text = str(value).strip()
    timed = re.fullmatch(r"(\d{1,2}[./]\d{1,2}[./]\d{4}) (\d{1,2}:\d{2})", text)
    if timed:
        try:
            local = datetime.strptime(f"{timed.group(1).replace('/', '.')} {timed.group(2)}", "%d.%m.%Y %H:%M")
            return local.replace(tzinfo=SOFIA).astimezone(timezone.utc)
        except ValueError:
            return None
    if re.match(r"\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}", text):
        try:
            return _aware(datetime.fromisoformat(text.replace("Z", "+00:00")))
        except ValueError:
            pass
    for fmt in ("%d.%m.%Y", "%d/%m/%Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(text[:10], fmt).replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    return None
