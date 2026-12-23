"""What the person already said clearly enough to draw without asking the model: „април 3, май 7“, „Лозенец 210 000 € 92 м²“.

Every reader here is strict: when one piece of the text does not fit, it gives nothing and the model reads the message
instead. A value is always a piece of the person's own text.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any

from core.domain.places import geocode, split_names
from core.tools.charts import time_order
from core.tools.surface_base import UNIT, read_number, unit_of

_NUMBER = r"[+\-−]?\d{1,3}(?:[ \u00a0\u202f.]\d{3})+(?:,\d+)?(?!\d)|[+\-−]?\d+(?:[.,]\d+)?"
_SCALE = r"(?:\s?(?:хил\.?|хиляди|млн\.?|милиона?))?"
# Цифра, залепена за буква („X5“, „A4“), е част от име.
QUANTITY = rf"(?<![A-Za-zА-Яа-я\d])(?:[€$£]\s?)?(?:{_NUMBER}){_SCALE}(?:\s?(?:{UNIT})(?![\wа-я]))?"
_QUANTITY = re.compile(QUANTITY, re.IGNORECASE)
# „Младост 1“, „Люлин 5“: цифрата е част от името на квартала, не от числото след нея.
_NUMBERED = re.compile(r"\b(Младост|Люлин|Дружба|Надежда|Левски|Тракия)\s(\d{1,2})(?=\s+\d|\s*[:=–—-])", re.IGNORECASE)
_HOLD = {digit: chr(0xE010 + digit) for digit in range(10)}
_MAKE = r"(?:моля[, ]+)?(?:направи|направете|начертай|нарисувай|покажи|изобрази|сложи|подреди|сравни|дай|създай|състави|построй|изгради|генерирай|искам|трябва ми|напиши)"
# Думите след молбата, които не казват за какво е тя: „Сравни в таблица“, „Покажи на картата“.
_IN_FORM = re.compile(r"^\s*(?:в|на|като|с|във)\s+(?:една?\s+)?(?:таблица(?:та)?|графика(?:та)?|диаграма(?:та)?|карта(?:та)?|картата)\b\s*", re.IGNORECASE)
_LEAD = re.compile(
    rf"^\s*(?:{_MAKE})?\s*(?:ми|ни)?\s*(?:една|един|едно|малка|малък|проста|прост|красива)?\s*"
    r"(?P<adjective>кръгова|линейна|стълбовидна|точкова|интерактивна|динамична)?\s*(?P<noun>графика|диаграма|таблица|карта|картичка|визитка|форма|формуляр|анкета|въпросник|калкулатор|преглед|табло|изглед|план|приложение|уеб приложение)?\b",
    re.IGNORECASE,
)
_ORDER = re.compile(rf"\b{_MAKE}\b|график|диаграм|таблиц|карта|преглед|оферт", re.IGNORECASE)
_CHART_KIND = (("donut", r"кръгов|кръг\b|пай\b|пица"), ("line", r"линейн|линия"), ("bar", r"стълб|колон"), ("scatter", r"точков"))


@dataclass
class Series:
    title: str
    kind: str
    labels: list[str] = field(default_factory=list)
    series: list[dict[str, Any]] = field(default_factory=list)
    unit: str = ""

    def payload(self) -> dict[str, Any]:
        return {"title": self.title, "chart": self.kind, "unit": self.unit, "labels": self.labels, "series": self.series}


def chart_words(text: str) -> Series | None:
    """The points of a chart written as name and number, one or several series."""
    lead, body = _split_lead(text)
    kind = next((name for name, pattern in _CHART_KIND if re.search(pattern, lead or text, re.IGNORECASE)), "")
    groups = [group for group in re.split(r"[;\n]", body) if group.strip()]
    named = [re.match(r"\s*([^:]{1,60}):\s*(.+)$", group, re.DOTALL) for group in groups]
    units: set[str] = set()
    if len(groups) > 1 and all(named) and all(len(chunks(match[2])) > 1 for match in named if match):
        read = [(match[1].strip(), _pairs(match[2], units)) for match in named if match]
        if any(pairs is None for _name, pairs in read):
            return None
        labels = list(dict.fromkeys(label for _name, pairs in read for label, _value in pairs or []))
        series = [{"name": name, "values": [dict(pairs or []).get(label) for label in labels]} for name, pairs in read]
    else:
        pairs = _pairs(body, units)
        if not pairs or len(pairs) < 2 or len({label for label, _value in pairs}) != len(pairs):
            return None
        labels, series = [label for label, _value in pairs], [{"name": "", "values": [value for _label, value in pairs]}]
    if len(units - {""}) > 1:
        return None
    return Series(_chart_title(lead), kind, labels, series, next(iter(units - {""}), ""))


def _split_lead(text: str) -> tuple[str, str]:
    """„Направи графика на продажбите: април 3, май 7“ → the order and the data."""
    text = re.sub(r"^\s*/\S+\s*", "", text or "").strip()
    # „Направи графика …: данни“. „2025: април 3“ и „Лозенец: 210 000“ нямат молба пред двоеточието, там то е част от данните.
    head = next((text[: mark.start()] for mark in re.finditer(r":(?!\d)", text) if _ORDER.search(text[: mark.start()])), "")
    first = re.search(r"\d", text)
    colon = text.find(":", 0, first.start()) if first else text.find(":")
    if not head and colon > 0 and re.search(r"[,;\n]", text[colon:]) and not re.match(r":\s*[+\-−€$]?\d", text[colon:]):
        head = text[:colon]
    if head:
        return head.strip(), text[len(head) + 1 :].strip()
    if not head and re.match(rf"\s*{_MAKE}\b|\s*(?:графика|диаграма|таблица)\b", text, re.IGNORECASE):
        chunk = chunks(text)[0] if chunks(text) else ""
        number = _QUANTITY.search(chunk)
        words = chunk[: number.start()].split() if number else []
        if len(words) > 2:
            cut = text.index(words[-1], sum(len(word) for word in words[:-1]))
            return text[:cut].strip(), text[cut:].strip()
    return "", text


def chunks(text: str) -> list[str]:
    """The items of a list. A comma inside „3,5“ or „1,250,000“ does not split; „и“ splits only between two numbers."""
    parts = re.split(r"[;\n]|,(?!\d)|(?<=\d),(?=\d{4}\b)|(?<=[\d€%$²])\s+и\s+(?=\D)", text or "")
    return [part.strip(" .\t") for part in parts if part.strip(" .\t")]


def _hold(text: str) -> str:
    """The digit of a numbered quarter stops being a digit while the numbers are read."""
    return _NUMBERED.sub(lambda match: f"{match[1]} {''.join(_HOLD[int(digit)] for digit in match[2])}", text)


def _release(text: str) -> str:
    return "".join(str(ord(char) - 0xE010) if 0xE010 <= ord(char) <= 0xE019 else char for char in text)


def _pairs(text: str, units: set[str]) -> list[tuple[str, float]] | None:
    pairs = []
    for chunk in chunks(text):
        held = _hold(chunk)
        match = re.fullmatch(
            rf"(?:и\s+)?(?P<label>(?:19|20)\d\d(?:\s?г\.?)?|\d{{1,2}}\.\d{{1,2}}(?:\.\d{{4}})?|(?:Q|T)[1-4](?:\s\d{{4}})?|\D[^:=]*?)\s*(?:[:=–—]|\s-\s|-(?=\s))?\s*(?P<number>{QUANTITY})",
            held,
            re.IGNORECASE,
        )
        found = read_number(match["number"]) if match else None
        label = re.sub(r"(?<=[A-Za-zА-Яа-я])\d+", "", match["label"]) if match else ""
        if not match or not found or (re.search(r"\d", label) and not time_order(match["label"])):
            return None
        units.add(found[1])
        pairs.append((_release(match["label"]).strip(" :–—-"), found[0]))
    return pairs


def _chart_title(lead: str) -> str:
    subject = _subject(lead)
    return f"Графика {subject}" if re.match(r"(?:на|за|по|от)\s", subject) else subject[:1].upper() + subject[1:] if subject else "Графика"


def _subject(lead: str) -> str:
    """What stands after the order: „Направи графика на продажбите“ → „на продажбите“."""
    rest = _IN_FORM.sub("", _LEAD.sub("", lead or "", count=1))
    # „графика стълбове печалба“: видът е казан за рисунката и не е част от името ѝ.
    rest = re.sub(r"^\s*(?:с(?:ъс)?\s+|като\s+)?(?:стълбове|стълбчета|колони|линия|кръг|точки)\b(?:\s+(?:с|на|за)\b(?=\s*$))?", "", rest, flags=re.IGNORECASE).strip(" ,:–—-")
    return re.sub(r"\s+", " ", rest)[:100]


# --------------------------------------------------------------------------- tables and facts

_COLUMN = {"€": "Цена", "лв.": "Цена", "$": "Цена", "£": "Цена", "м²": "Площ", "%": "Процент", "км": "Пробег", "дка": "Площ", "бр.": "Брой"}


def table_words(text: str) -> dict[str, Any] | None:
    """„Лозенец 210 000 € 92 м², Младост 149 000 € 78 м²“ as rows. The cells are the pieces of the text, unchanged."""
    lead, body = _split_lead(text)
    rows: list[tuple[str, list[str]]] = []
    for chunk in chunks(body):
        held = _hold(chunk)
        found = list(_QUANTITY.finditer(held))
        label = (held[: found[0].start()] if found else held).strip(" :–—-")
        rest = _QUANTITY.sub(" ", held[found[0].start() :]).strip(" :–—-/и") if found else ""
        label = _release(label)
        if rest or len(label) > 60:
            return None
        values = [match[0].strip() for match in found]
        if label:
            rows.append((label, values))
        elif rows:
            rows[-1][1].extend(values)
        else:
            return None
    if len(rows) < 2 or any(not values for _label, values in rows):
        return None
    units = [[(read_number(value) or (0, ""))[1] for value in values] for _label, values in rows]
    order = max(units, key=len)
    if len(set(order)) != len(order) or ("" in order and len(order) > 1) or any(len(set(own)) != len(own) or not set(own) <= set(order) for own in units):
        return None
    heads = [_COLUMN.get(unit, "Стойност") for unit in order]
    if len(set(heads)) != len(heads):
        heads = [f"{head} ({unit})" if unit else head for head, unit in zip(heads, order)]
    cells = [[label, *(dict(zip(own, values)).get(unit, "") for unit in order)] for (label, values), own in zip(rows, units)]
    first = "Място" if all(geocode(label) for label, _values in rows) else "Име"
    subject = _subject(lead)
    return {"title": subject[:1].upper() + subject[1:] if len(subject) > 3 else "Сравнение", "columns": [first, *heads], "rows": cells}


def fact_words(text: str) -> dict[str, Any] | None:
    """An offer said in one breath: „3-стаен в Лозенец, 92 м², 210 000 €, капаро до петък“. Measured pieces get the name of
    their measure, the rest stay sentences. Nothing is added."""
    lead, body = _split_lead(text)
    facts: list[dict[str, str]] = []
    notes: list[str] = []
    for chunk in chunks(body):
        # „цена: 210 000 €“ и „цена 210 000 €“: името стои пред стойността.
        labelled = re.fullmatch(r"([^:\d]{2,40}):\s*(.+)", chunk) or re.fullmatch(rf"([^\W\d]+(?:\s[^\W\d]+)?)\s+({QUANTITY})", chunk, re.IGNORECASE)
        found = _QUANTITY.fullmatch(chunk)
        unit = unit_of(re.sub(r"[\d\s.,+\-−]|хил\.?|хиляди|млн\.?|милиона?", "", chunk, flags=re.IGNORECASE)) if found else ""
        if labelled:
            label = labelled[1].strip()
            facts.append({"label": label[:1].upper() + label[1:], "value": labelled[2].strip()})
        elif unit in _COLUMN:
            facts.append({"label": _COLUMN[unit], "value": chunk})
        else:
            notes.append(chunk)
    if len(facts) + len(notes) < 2:
        return None
    subject = _subject(lead)
    title = re.sub(r"^(?:на|за)\s+(?:тази|този|това|тая)?\s*", "", subject)
    return {"title": title[:1].upper() + title[1:] or "Преглед", "facts": facts, "notes": notes}


# --------------------------------------------------------------------------- forms, steps, places

_FIELD_KIND = (
    ("tel", r"телефон|мобил|gsm"),
    ("email", r"имейл|e-?mail|поща"),
    ("date", r"\bдата|\bден\b|рожден"),
    ("time", r"\bчас\b|\bчаса\b"),
    ("textarea", r"бележк|коментар|описание|съобщение|забележк|изисквания"),
    ("checkbox", r"съглас|отметка|потвърждавам|\bли\b"),
    ("number", r"бюджет|цена|сума|брой|площ|квадрат|стаи|етаж|възраст|наем"),
)


def form_words(text: str) -> dict[str, Any] | None:
    """„Запитване: име, телефон, бюджет, бележка“ as fields. A list of choices in brackets is a choice."""
    text = re.sub(r"^\s*/\S+\s*", "", text or "").strip()
    head, colon, body = text.partition(":")
    if not colon and (match := re.search(r"\s+с\s+(?:полета\s+)?(?=[^,]+,)", text)):
        head, body = text[: match.start()], text[match.end() :]
    if not body.strip():
        return None
    names = [name.strip(" .") for name in re.split(r"[,;\n](?![^()]*\))|\s+и\s+(?![^()]*\))", body) if name.strip(" .")]
    if len(names) < 2 or any(len(name) > 90 for name in names):
        return None
    fields = []
    for name in names:
        choice = re.fullmatch(r"(.+?)\s*\(([^()]+)\)", name)
        options = [option.strip() for option in re.split(r"[,/;]|\s+или\s+", choice[2]) if option.strip()] if choice else []
        label = re.sub(r"\*$", "", choice[1] if len(options) > 1 and choice else name).strip()
        kind = "select" if len(options) > 1 else next((kind for kind, pattern in _FIELD_KIND if re.search(pattern, label, re.IGNORECASE)), "text")
        fields.append({"label": label[:1].upper() + label[1:], "kind": kind, "required": name.endswith("*"), "options": options})
    subject = re.sub(r"^(?:за|на)\s+", "", _subject(head))
    return {"title": subject[:1].upper() + subject[1:] or "Форма", "fields": fields}


def step_words(text: str) -> tuple[str, list[str]] | None:
    """The steps a person listed: „Продажба: снимки; обява; огледи“, or lines with numbers and dashes."""
    text = re.sub(r"^\s*/\S+\s*", "", text or "").strip()
    head, colon, body = text.partition(":")
    if not colon:
        head, _line, body = text.partition("\n")
    steps = [re.sub(r"^\s*(?:[-•*]|\d{1,2}[.)])\s*", "", step).strip(" .") for step in re.split(r"[;\n]", body)]
    steps = [step for step in steps if step]
    if len(steps) == 1:
        steps = [step.strip(" .") for step in re.split(r",(?!\d)", steps[0]) if step.strip(" .")]
    return (head.strip(), steps) if len(steps) > 1 and head.strip() else None


_ROUTE = re.compile(r"\bмаршрут|\bпът(?:я|ят)?\s+(?:от|между|до)|\bобиколка|\bразстояни|\bот\s+[А-Я][^,.]*\s+до\s+[А-Я]", re.IGNORECASE)


def map_words(text: str) -> dict[str, Any] | None:
    """The places named in the message, joined by a line when the person speaks of a route."""
    text = re.sub(r"^\s*/\S+\s*", "", text or "").strip()
    addresses = [part.strip() for part in re.split(r"[;\n]", text) if re.search(r"\b(?:ул|бул|пл|ж\.?\s?к|кв)\b\.?", part, re.IGNORECASE)]
    names = [part.partition(":")[2].strip() or part for part in addresses] if addresses else split_names(text)
    cities = [found.place.name for name in names if (found := geocode(name)) and found.place.people > 30_000]
    if len(names) > 1 and len(cities) == 1 and not _ROUTE.search(text) and any((geocode(name, cities[0]) or geocode(name)).place.city == cities[0] for name in names if geocode(name)):
        # „имоти в Пловдив: Тракия, Прослав“: градът казва къде са кварталите, не е отделна точка.
        names = [name for name in names if (geocode(name) and geocode(name).place.name != cities[0])]
    if not names:
        return None
    if via := re.search(r"\s+през\s+", text):
        # „от София до Пловдив през Пазарджик“: междинните места са преди крайното.
        ahead = [name for name in names if text.find(name) < via.start()]
        names = [*ahead[:-1], *(name for name in names if name not in ahead), *ahead[-1:]]
    payload: dict[str, Any] = {"title": "Карта", "markers": [{"place": name} for name in dict.fromkeys(names)], "city": cities[0] if len(cities) == 1 else ""}
    if len(names) > 1 and _ROUTE.search(text):
        payload |= {"title": "Маршрут", "routes": [{"places": names}]}
    elif len(names) == 1:
        payload["title"] = names[0]
    return payload
