"""Tables as people really keep them: Excel or a CSV saved from a Bulgarian Excel, with gaps, units and a total row.

The code reads, groups and counts; the model only chooses the columns. Nothing is dropped in silence: skipped cells,
rows left out and a guess about a separator are all said in ``notes``.
"""

from __future__ import annotations

import csv
import io
import json
import math
import re
import statistics
from collections import Counter
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from datetime import date, datetime, time
from pathlib import Path
from typing import Any

from core.calc import format_number
from core.config import Settings
from core.textmatch import stems
from core.tools.documents import DocumentError
from core.tools.inputs import workspace_file

MAX_ROWS = 100_000
MAX_COLUMNS = 200
MAX_CELLS = 3_000_000
MAX_BYTES = 60_000_000
MAX_GROUPS = 40
MAX_TOP = 50
PREVIEW = 5
BGN_PER_EUR = 1.95583

NUMBER, DATE, TEXT = "number", "date", "text"
AGGREGATES: dict[str, tuple[str, Callable[[list[float]], float]]] = {
    "mean": ("средно", statistics.fmean),
    "median": ("медиана", statistics.median),
    "sum": ("сбор", math.fsum),
    "min": ("най-малко", min),
    "max": ("най-голямо", max),
    "count": ("брой", len),
}
_AGG_WORDS = (
    ("median", r"медиан"),
    ("mean", r"средн|осреднен|average|\bmean\b|\bavg\b"),
    ("sum", r"\bсбор|\bсума|\bобщ[аои]\b|\bвсичко\b|\bsum\b|\btotal\b"),
    ("max", r"най-(?:висок|голям|скъп|мног)|максим|\bmax\b"),
    ("min", r"най-(?:нис|малк|евтин)|миним|\bmin\b"),
    ("count", r"\bброй|\bбройк|\bколко\s+(?:са|имоти|реда|обяви|души|клиент|сделк)|\bcount\b"),
)
_UNITS = (
    ("€", r"€|\beur\b|евро"),
    ("лв", r"\bлв\b\.?|\bлева\b|\bbgn\b"),
    ("$", r"\$|\busd\b|долар\w*"),
    ("£", r"£|\bgbp\b"),
    ("%", r"%|процент\w*|на сто"),
    ("кв.м", r"кв\.?\s?м\.?|м²|m²|\bm2\b|\bм2\b"),
    ("км", r"\bкм\b\.?|\bkm\b"),
    ("бр.", r"\bбр\b\.?"),
)
_UNIT = re.compile("|".join(f"(?P<u{index}>{pattern})" for index, (_name, pattern) in enumerate(_UNITS)), re.IGNORECASE)
_CURRENCIES = {"€", "лв", "$", "£"}
_SPACES = str.maketrans({"\u00a0": "", "\u202f": "", "\u2009": "", " ": "", "'": "", "’": "", "−": "-", "–": "-"})
_DIGITS = re.compile(r"[+-]?(?:\d[\d.,]*|[.,]\d+)(?:[eE][+-]?\d+)?")
_DAY_FIRST = re.compile(r"(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})(?:\s*г\.?)?(?:[ T,]+\d{1,2}:\d{2}(?::\d{2})?)?")
_YEAR_FIRST = re.compile(r"(\d{4})[./-](\d{1,2})[./-](\d{1,2})(?:[ T]+\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?")
_TOTAL_ROW = re.compile(r"\s*(?:общо|всичко|сума|сбор|средно|total|grand total|sum)\s*:?\s*", re.IGNORECASE)
_EMPTY = {"", "-", "–", "—", "null", "none", "nan"}
_OPERATORS = {"==": "=", "=": "=", "!=": "!=", "<>": "!=", ">=": ">=", "<=": "<=", ">": ">", "<": "<", "~": "~", "contains": "~", "съдържа": "~", "е": "="}
_CONDITION = re.compile(r"^\s*(.+?)\s*(>=|<=|!=|<>|==|=|>|<|~|\bсъдържа\b)\s*(.+?)\s*$", re.IGNORECASE)
_TREND = re.compile(r"тенденц|тренд|във времето|по месеци|по години|по дни|как се (?:променя|движи|развива)|раст[еа]|спад[аа]|\btrend\b", re.IGNORECASE)
_RELATION = re.compile(r"връзк|зависи|зависимост|корелац|влия", re.IGNORECASE)


class CodingError(RuntimeError):
    """What went wrong, in words for the person."""


@dataclass
class Column:
    name: str
    raw: list[Any]
    kind: str = TEXT
    # Числата или датите по редове; None пази мястото на липсващата клетка, за да останат редовете подравнени.
    values: list[Any] = field(default_factory=list)
    empty: int = 0
    skipped: int = 0
    examples: list[str] = field(default_factory=list)
    unit: str = ""
    notes: list[str] = field(default_factory=list)

    def numbers(self, rows: Iterable[int]) -> list[float]:
        return [self.values[row] for row in rows if self.values[row] is not None]


@dataclass
class Table:
    path: str
    columns: list[Column]
    rows: int
    total_rows: int
    truncated: bool
    notes: list[str]

    def names(self, kind: str = "") -> list[str]:
        return [column.name for column in self.columns if not kind or column.kind == kind]


# --------------------------------------------------------------------------- the question


def analyze_data(
    settings: Settings,
    path: str,
    target: str | None = None,
    *,
    group_by: str | None = None,
    agg: str | None = None,
    filter: Any = None,
    sort: str | None = None,
    limit: Any = None,
    date_by: str | None = None,
    sheet: str | None = None,
    question: str = "",
) -> dict[str, Any]:
    """#25: totals, groups, filters, the first rows by a column, relations and a trend, all counted by code."""
    table = load_table(settings, path, sheet)
    question = question or ""
    mentioned = columns_in(question, table)
    rows = list(range(table.rows))
    notes = list(table.notes)
    conditions = read_filter(filter, table)
    for condition in conditions:
        rows = [row for row in rows if _passes(condition, row)]
    if conditions:
        notes.append(f"Филтър: {'; '.join(_condition_text(item) for item in conditions)}. Остават {counted(len(rows), 'ред', 'реда')}.")
    grouping = find_column(group_by, table, strict=True) or _group_from(question, mentioned)
    chosen = find_column(target, table, strict=True) or _target_from(mentioned, grouping, table)
    how = _aggregate(agg) or _aggregate(question)
    numeric = {column.name: column for column in table.columns if column.kind == NUMBER}
    stats = {name: described for name, column in numeric.items() if (described := describe(column.numbers(rows)))}
    used = [column for column in (chosen, grouping, *mentioned) if column] or list(numeric.values())
    for column in dict.fromkeys(item.name for item in used):
        notes += _column_notes(next(item for item in table.columns if item.name == column))
    result: dict[str, Any] = {
        "capability": 25,
        "path": table.path,
        "rows": len(rows),
        "total_rows": table.total_rows,
        "truncated": table.truncated,
        "columns": table.names(),
        "numeric": stats,
        "target": chosen.name if chosen else None,
        "correlation": None,
        "preview": [_shown_row(table, row) for row in rows[:PREVIEW]],
    }
    text = []
    if grouping and grouping is not chosen:
        measure = chosen if chosen and chosen.kind == NUMBER else None
        kind = how or ("mean" if measure else "count")
        result["group_by"], result["agg"] = grouping.name, kind
        result["groups"], lost = _groups(grouping, measure, kind, rows)
        text.append(_groups_text(grouping, measure, kind, result["groups"]))
        if lost:
            notes.append(f"{counted(lost, 'ред не влиза', 'реда не влизат')} в групите заради липсваща стойност.")
    if chosen and chosen.name in stats:
        others = [column for name, column in numeric.items() if name != chosen.name and column is not grouping]
        pairs = {column.name: correlation(chosen, column, rows) for column in others}
        result["correlation"] = {name: found[0] for name, found in pairs.items()}
        result["correlation_n"] = {name: found[1] for name, found in pairs.items()}
        if not grouping or how is None or len(mentioned) < 2:
            text.append(_describe_text(chosen, stats[chosen.name]))
        asked = [column.name for column in mentioned if column.name in pairs] if mentioned else list(pairs)
        if _RELATION.search(question) or (not question and target):
            text += [_pair_text(chosen.name, name, *pairs[name]) for name in asked[:6]]
    elif not grouping:
        text += [_describe_text(column, stats[name]) for name, column in list(numeric.items())[:8] if name in stats]
    ordering = find_column((sort or "").rsplit(" ", 1)[0] if _direction(sort) else sort, table, strict=True)
    if ordering or limit:
        ordering = ordering or chosen
        if ordering:
            falling = _direction(sort) != "asc"
            result["top"] = _top(table, ordering, rows, falling, _whole(limit, 10))
            text.append(_top_text(ordering, falling, result["top"]))
    when = find_column(date_by, table, strict=True) or (
        next((column for column in table.columns if column.kind == DATE), None) if _TREND.search(question) else None
    )
    if when and when.kind == DATE and chosen and chosen.kind == NUMBER:
        result["trend"] = _trend(when, chosen, rows)
        text.append(_trend_text(when, chosen, result["trend"]))
    if not rows:
        text = ["Няма редове, които отговарят на условието."]
    elif not text:
        text = [f"В таблицата няма числови колони. Колони: {', '.join(table.names())}."]
    result["notes"] = list(dict.fromkeys(notes))
    result["table"] = "\n\n".join([*text, *([f"Бележки: {' '.join(result['notes'])}"] if result["notes"] else [])])
    result["summary"] = f"{counted(len(rows), 'ред', 'реда')}, {counted(len(table.columns), 'колона', 'колони')}"
    return result


def _group_from(question: str, mentioned: list[Column]) -> Column | None:
    """„средна цена по район“: the column right after „по“, „за всеки“ or „между“."""
    for match in re.finditer(r"(?:\bпо|\bза вс(?:еки|яка|яко)|\bспоред|\bв(?:ъв)? вс(?:еки|яка|яко)|\bby)\s+(.{2,60})", question, re.IGNORECASE):
        after = match[1]
        nearest = [(place, column) for column in mentioned if (place := _place(column.name, after)) is not None]
        if nearest and min(nearest, key=lambda item: item[0])[0] <= 1:
            return min(nearest, key=lambda item: item[0])[1]
    return None


def _place(name: str, text: str) -> int | None:
    """Which word of the text the column name starts at."""
    wanted = stems(name)
    for index, word in enumerate(re.findall(r"[\w²]+", text)):
        if stems(word) & wanted:
            return index
    return None


def _target_from(mentioned: list[Column], grouping: Column | None, table: Table) -> Column | None:
    named = next((column for column in mentioned if column is not grouping and column.kind == NUMBER), None)
    if named:
        return named
    numeric = [column for column in table.columns if column.kind == NUMBER and column is not grouping]
    return numeric[0] if len(numeric) == 1 else None


def _aggregate(value: Any) -> str | None:
    text = str(value or "").strip().lower()
    if text in AGGREGATES:
        return text
    return next((name for name, words in _AGG_WORDS if re.search(words, text, re.IGNORECASE)), None) if text else None


def find_column(name: str | None, table: Table, strict: bool = False) -> Column | None:
    """The column the person means: exact, then without case, then by word stems („районите“ is „Район“)."""
    wanted = str(name or "").strip()
    if not wanted:
        return None
    for same in (lambda text: text, lambda text: _plain(text)):
        for column in table.columns:
            if same(column.name) == same(wanted):
                return column
    asked = stems(wanted)
    scored = [(len(asked & stems(column.name)) / (len(asked | stems(column.name)) or 1), column) for column in table.columns]
    scored.sort(key=lambda item: item[0], reverse=True)
    if scored and scored[0][0] > 0 and (len(scored) == 1 or scored[0][0] > scored[1][0]):
        return scored[0][1]
    if strict:
        raise CodingError(f"няма колона „{wanted}“. Колоните са: {', '.join(table.names())}")
    return None


def columns_in(question: str, table: Table) -> list[Column]:
    """The columns the question names, in the order in which it names them."""
    found = []
    words = re.findall(r"[\w²]+", question or "")
    for column in table.columns:
        wanted = stems(column.name)
        places = [index for index, word in enumerate(words) if stems(word) & wanted]
        if places:
            # „цена“ и „цена на кв.м“: печели колоната, от чието име стоят повече думи.
            found.append((places[0], -len(places), column))
    found.sort(key=lambda item: (item[0], item[1]))
    out: dict[int, Column] = {}
    for place, _score, column in found:
        out.setdefault(place, column)
    return list(out.values())


# --------------------------------------------------------------------------- numbers of one or two columns


def describe(values: list[float]) -> dict[str, Any]:
    """Count, spread and what stands out. ``stdev`` is of a sample (n - 1), the quartiles are those of Excel."""
    if not values:
        return {}
    ordered = sorted(values)
    low, middle, high = (quantile(ordered, part) for part in (0.25, 0.5, 0.75))
    fence = 1.5 * (high - low)
    outside = [value for value in ordered if value < low - fence or value > high + fence]
    common = Counter(ordered).most_common(2)
    single = common[0][1] > 1 and (len(common) == 1 or common[0][1] > common[1][1])
    return {
        "count": len(values),
        "min": ordered[0],
        "q1": low,
        "median": middle,
        "q3": high,
        "max": ordered[-1],
        "mean": statistics.fmean(values),
        "mode": common[0][0] if single else None,
        "stdev": statistics.stdev(values) if len(values) > 1 else 0.0,
        "sum": math.fsum(values),
        "outliers": len(outside),
        "outlier_values": [outside[0], *outside[-2:]][:3] if len(outside) > 3 else outside,
    }


def quantile(ordered: list[float], part: float) -> float:
    place = (len(ordered) - 1) * part
    low = math.floor(place)
    high = min(low + 1, len(ordered) - 1)
    return ordered[low] + (ordered[high] - ordered[low]) * (place - low)


def paired(left: Column, right: Column, rows: Iterable[int]) -> tuple[list[float], list[float]]:
    """Only the rows where both cells have a value, still side by side."""
    both = [(left.values[row], right.values[row]) for row in rows if left.values[row] is not None and right.values[row] is not None]
    return [pair[0] for pair in both], [pair[1] for pair in both]


def correlation(left: Column, right: Column, rows: Iterable[int]) -> tuple[float | None, int]:
    xs, ys = paired(left, right, rows)
    return pearson(xs, ys), len(xs)


def pearson(xs: list[float], ys: list[float]) -> float | None:
    if len(xs) < 2:
        return None
    mean_x, mean_y = statistics.fmean(xs), statistics.fmean(ys)
    spread_x = math.fsum((x - mean_x) ** 2 for x in xs)
    spread_y = math.fsum((y - mean_y) ** 2 for y in ys)
    if spread_x == 0 or spread_y == 0:
        return None
    shared = math.fsum((x - mean_x) * (y - mean_y) for x, y in zip(xs, ys, strict=True))
    return max(-1.0, min(1.0, shared / math.sqrt(spread_x) / math.sqrt(spread_y)))


# --------------------------------------------------------------------------- filter, groups, top, trend


def read_filter(value: Any, table: Table) -> list[tuple[Column, str, Any]]:
    """„район = Лозенец“, {"column":…,"op":…,"value":…} or a list of these."""
    if value in (None, "", [], {}):
        return []
    items = value if isinstance(value, list) else [value]
    conditions = []
    for item in items:
        if isinstance(item, str):
            for part in re.split(r"\s+(?:и|and|&&)\s+|;", item):
                found = _CONDITION.match(part)
                if not found:
                    raise CodingError(f"не разбирам условието „{part}“. Пример: цена > 100000")
                conditions.append(_condition(found[1], found[2], found[3], table))
        elif isinstance(item, dict) and item.get("column"):
            conditions.append(_condition(item["column"], item.get("op") or item.get("operator") or "=", item.get("value"), table))
        elif isinstance(item, dict):
            conditions += [_condition(name, "=", wanted, table) for name, wanted in item.items()]
        else:
            raise CodingError("не разбирам условието. Пример: цена > 100000")
    return conditions


def _condition(name: Any, operator: Any, value: Any, table: Table) -> tuple[Column, str, Any]:
    column = find_column(str(name).strip("„“\"' "), table, strict=True)
    assert column
    sign = _OPERATORS.get(str(operator).strip().lower())
    if not sign:
        raise CodingError(f"непознато сравнение „{operator}“")
    if isinstance(value, str):
        value = value.strip("„“\"' ")
    if column.kind == NUMBER and sign != "~":
        number, _unit = one_number(value)
        if number is None:
            raise CodingError(f"„{value}“ не е число, а колоната „{column.name}“ е с числа")
        return column, sign, number
    if column.kind == DATE and sign != "~":
        day = one_date(value)
        if day is None:
            raise CodingError(f"„{value}“ не е дата, а колоната „{column.name}“ е с дати")
        return column, sign, day
    if sign not in {"=", "!=", "~"}:
        raise CodingError(f"„{column.name}“ е с текст и не може да се сравнява с „{operator}“")
    return column, sign, _plain(value)


def _passes(condition: tuple[Column, str, Any], row: int) -> bool:
    column, sign, wanted = condition
    if column.kind == TEXT or sign == "~":
        have = _plain(column.raw[row])
        return wanted in have if sign == "~" else (have == wanted) == (sign == "=")
    have = column.values[row]
    if have is None:
        return False
    return {"=": have == wanted, "!=": have != wanted, ">": have > wanted, "<": have < wanted, ">=": have >= wanted, "<=": have <= wanted}[sign]


def _condition_text(condition: tuple[Column, str, Any]) -> str:
    column, sign, wanted = condition
    shown = shown_number(wanted, column.unit) if column.kind == NUMBER and sign != "~" else _shown(wanted)
    return f"{column.name} {'съдържа' if sign == '~' else sign} {shown}"


def group_rows(column: Column, rows: Iterable[int]) -> dict[str, list[int]]:
    """Rows by value. „Лозенец “ and „лозенец“ are one group, shown the way most rows write it."""
    found: dict[str, list[int]] = {}
    for row in rows:
        key = _plain(column.raw[row])
        if key not in _EMPTY:
            found.setdefault(key, []).append(row)
    return {
        Counter(_shown(column.raw[row]) for row in members).most_common(1)[0][0]: members for members in found.values()
    }


def _groups(column: Column, measure: Column | None, how: str, rows: list[int]) -> tuple[list[dict[str, Any]], int]:
    found, used = [], 0
    for name, members in group_rows(column, rows).items():
        values = measure.numbers(members) if measure else [1.0] * len(members)
        used += len(values)
        if values:
            found.append({"group": name, "n": len(values), "value": float(AGGREGATES[how][1](values))})
    found.sort(key=lambda item: (-item["value"], item["group"]))
    return found[:MAX_GROUPS], len(rows) - used


def _top(table: Table, column: Column, rows: list[int], falling: bool, limit: int) -> list[dict[str, Any]]:
    known = [row for row in rows if (column.values[row] is not None if column.kind != TEXT else _plain(column.raw[row]) not in _EMPTY)]
    known.sort(key=lambda row: column.values[row] if column.kind != TEXT else _plain(column.raw[row]), reverse=falling)
    return [_shown_row(table, row) for row in known[: max(1, min(limit, MAX_TOP))]]


def _trend(when: Column, measure: Column, rows: list[int]) -> dict[str, Any]:
    pairs = sorted((when.values[row], measure.values[row]) for row in rows if when.values[row] is not None and measure.values[row] is not None)
    months: dict[str, list[float]] = {}
    for day, value in pairs:
        months.setdefault(f"{day:%m.%Y}", []).append(value)
    points = [{"month": month, "n": len(values), "mean": statistics.fmean(values)} for month, values in months.items()]
    slope = None
    if len({day for day, _value in pairs}) > 2:
        xs = [(day - pairs[0][0]).days / 30.4375 for day, _value in pairs]
        ys = [value for _day, value in pairs]
        mean_x, mean_y = statistics.fmean(xs), statistics.fmean(ys)
        slope = math.fsum((x - mean_x) * (y - mean_y) for x, y in zip(xs, ys, strict=True)) / math.fsum((x - mean_x) ** 2 for x in xs)
    first, last = (points[0]["mean"], points[-1]["mean"]) if points else (0.0, 0.0)
    change = (last - first) / abs(first) * 100 if len(points) > 1 and first else None
    return {"date": when.name, "n": len(pairs), "per_month": slope, "change_percent": change, "months": points[-24:]}


# --------------------------------------------------------------------------- the lines for the answer


def counted(number: int, one: str, many: str) -> str:
    """„1 ред“, „5 реда“."""
    return f"{format_number(float(number), 0)} {one if number == 1 else many}"


def shown_number(value: float, unit: str = "") -> str:
    size = abs(value)
    places = 0 if float(value).is_integer() else 2 if size >= 1 else 4 if size >= 0.01 else 8
    return format_number(float(value), places, unit)


def _describe_text(column: Column, stats: dict[str, Any]) -> str:
    def say(key: str) -> str:
        return shown_number(stats[key], column.unit)

    text = (
        f"{column.name}: {counted(stats['count'], 'стойност', 'стойности')}, средно {say('mean')}, медиана {say('median')}, от {say('min')} до {say('max')}, "
        f"сбор {say('sum')}, стандартно отклонение {say('stdev')}."
    )
    if stats["outliers"]:
        text += f" Необичайни стойности: {stats['outliers']} ({', '.join(shown_number(value, column.unit) for value in stats['outlier_values'])})."
    return text


def _groups_text(column: Column, measure: Column | None, how: str, groups: list[dict[str, Any]]) -> str:
    label = f"{measure.name} – {AGGREGATES[how][0]}" if measure else "Брой"
    lines = [f"| {column.name} | {label} | редове |", "| --- | --- | --- |"]
    unit = measure.unit if measure and how != "count" else ""
    lines += [f"| {item['group']} | {shown_number(item['value'], unit)} | {item['n']} |" for item in groups]
    return "\n".join(lines)


def _pair_text(left: str, right: str, value: float | None, n: int) -> str:
    if value is None:
        return f"Връзка между {left} и {right}: не може да се сметне от {counted(n, 'ред', 'реда')}."
    return f"Връзка между {left} и {right}: коефициент {format_number(value, 3)} по {counted(n, 'ред', 'реда')} с двете стойности ({strength(value)})."


def strength(value: float) -> str:
    size = abs(value)
    word = "почти пълна" if size >= 0.9 else "силна" if size >= 0.7 else "умерена" if size >= 0.4 else "слаба" if size >= 0.2 else "почти никаква"
    return f"{word} {'права' if value > 0 else 'обратна'} връзка" if size >= 0.2 else f"{word} връзка"


def _top_text(column: Column, falling: bool, rows: list[dict[str, Any]]) -> str:
    if not rows:
        return ""
    names = list(rows[0])[:8]
    head = f"Първите {len(rows)} по „{column.name}“, {'от най-голямото' if falling else 'от най-малкото'}:"
    lines = [f"| {' | '.join(names)} |", f"|{' --- |' * len(names)}"]
    lines += [f"| {' | '.join(str(row[name]).replace('|', '/') for name in names)} |" for row in rows[:20]]
    return "\n".join([head, "", *lines])


def _trend_text(when: Column, measure: Column, trend: dict[str, Any]) -> str:
    if not trend["months"]:
        return f"Няма редове с дата и „{measure.name}“."
    lines = [f"| месец | {measure.name} – средно | редове |", "| --- | --- | --- |"]
    lines += [f"| {item['month']} | {shown_number(item['mean'], measure.unit)} | {item['n']} |" for item in trend["months"]]
    if trend["per_month"] is not None:
        lines += ["", f"Средна промяна на месец: {shown_number(trend['per_month'], measure.unit)} ({counted(trend['n'], 'ред', 'реда')}, подредени по „{when.name}“)."]
    if trend["change_percent"] is not None:
        lines.append(f"От първия до последния месец: {format_number(trend['change_percent'], 1, '%')}.")
    return "\n".join(lines)


def _column_notes(column: Column) -> list[str]:
    notes = list(column.notes)
    if column.kind != TEXT and column.skipped:
        shown = ", ".join(f"„{item}“" for item in column.examples)
        notes.append(f"В „{column.name}“ {counted(column.skipped, 'клетка', 'клетки')} без {'число' if column.kind == NUMBER else 'дата'} {'е пропусната' if column.skipped == 1 else 'са пропуснати'} ({shown}).")
    if column.kind != TEXT and column.empty:
        notes.append(f"В „{column.name}“ има {counted(column.empty, 'празна клетка', 'празни клетки')}.")
    return notes


def _shown_row(table: Table, row: int) -> dict[str, Any]:
    return {column.name: _shown(column.raw[row]) for column in table.columns}


def _shown(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, datetime):
        return f"{value:%d.%m.%Y}" if value.time() == time() else f"{value:%d.%m.%Y %H:%M}"
    if isinstance(value, date):
        return f"{value:%d.%m.%Y}"
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return " ".join(str(value).split())[:200]


def _plain(value: Any) -> str:
    return _shown(value).casefold()


def _direction(sort: str | None) -> str:
    last = (sort or "").strip().lower().rsplit(" ", 1)[-1]
    return "asc" if last in {"asc", "възходящо"} else "desc" if last in {"desc", "низходящо"} else ""


def _whole(value: Any, default: int) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


# --------------------------------------------------------------------------- reading the file


def load_table(settings: Settings, path: str, sheet: str | None = None) -> Table:
    try:
        source = workspace_file(settings, path)
    except DocumentError as exc:
        raise CodingError(str(exc)) from exc
    if source.stat().st_size > MAX_BYTES:
        raise CodingError("таблицата е твърде голяма за анализ наведнъж")
    try:
        grid, notes, records = _read(source, sheet)
    except CodingError:
        raise
    except Exception as exc:
        raise CodingError(f"„{source.name}“ не можа да се прочете като таблица") from exc
    names, body = _header(grid) if not records else (grid[0] if grid else [], grid[1:])
    body = [row for row in body if any(_plain(cell) not in _EMPTY for cell in row)]
    totals = [row for row in body[-3:] if _TOTAL_ROW.fullmatch(_plain(next((cell for cell in row if _plain(cell) not in _EMPTY), "")))]
    if totals and len(body) > len(totals):
        body = [row for row in body if row not in totals]
        notes.append(f"Редът „{_shown(next(cell for cell in totals[0] if _plain(cell) not in _EMPTY))}“ е сбор и не влиза в сметките.")
    if not body or not names:
        raise CodingError("таблицата е празна")
    total = len(body)
    limit = min(MAX_ROWS, MAX_CELLS // max(1, len(names)))
    if total > limit:
        body = body[:limit]
        notes.append(f"Таблицата има {format_number(float(total), 0)} реда; сметнати са първите {format_number(float(limit), 0)}.")
    columns = [read_column(name, [row[index] if index < len(row) else None for row in body]) for index, name in enumerate(names)]
    root = settings.onyx_workspace_dir.resolve()
    return Table(str(source.relative_to(root)), columns, len(body), total, total > limit, notes)


def _read(source: Path, sheet: str | None) -> tuple[list[list[Any]], list[str], bool]:
    """The cells, notes about how they were read, and whether the first row is surely the header."""
    with source.open("rb") as handle:
        start = handle.read(8)
    suffix = source.suffix.lower()
    if start.startswith(b"PK"):
        return (*_xlsx(source, sheet), False)
    if start.startswith(b"\xd0\xcf\x11\xe0"):
        return (*_xls(source, sheet), False)
    if suffix == ".json":
        return (*_json(source), True)
    if suffix not in {".csv", ".tsv", ".txt", ".tab", ".xls"}:
        raise CodingError("анализът приема Excel, CSV, TSV или JSON")
    text = _decoded(source.read_bytes())
    if re.match(r"\s*<(?:!doctype|html|table|\?xml)", text, re.IGNORECASE):
        raise CodingError("това е уеб страница, записана като таблица. Отвори я в Excel, запази я като .xlsx и я качи пак")
    return (*_text_table(text), False)


def _xlsx(source: Path, wanted: str | None) -> tuple[list[list[Any]], list[str]]:
    from openpyxl import load_workbook

    book = load_workbook(source, read_only=True, data_only=True)
    try:
        return _sheet({page.title: page.iter_rows(values_only=True, max_col=MAX_COLUMNS) for page in book.worksheets}, wanted)
    finally:
        book.close()


def _xls(source: Path, wanted: str | None) -> tuple[list[list[Any]], list[str]]:
    """The Excel format from before 2007."""
    try:
        import xlrd
    except ImportError as exc:
        raise CodingError("старият формат .xls не може да се прочете тук. Запази файла като .xlsx и го качи пак") from exc
    book = xlrd.open_workbook(source)

    def cell(item: Any) -> Any:
        if item.ctype == xlrd.XL_CELL_DATE:
            return xlrd.xldate_as_datetime(item.value, book.datemode)
        return None if item.ctype in {xlrd.XL_CELL_EMPTY, xlrd.XL_CELL_BLANK, xlrd.XL_CELL_ERROR} else item.value

    return _sheet({page.name: ([cell(item) for item in page.row(row)[:MAX_COLUMNS]] for row in range(page.nrows)) for page in book.sheets()}, wanted)


def _sheet(pages: dict[str, Iterable[Any]], wanted: str | None) -> tuple[list[list[Any]], list[str]]:
    """The sheet asked for, otherwise the first one with data; the others are only named."""
    chosen = next((name for name in pages if wanted and _plain(name) == _plain(wanted)), None)
    if wanted and not chosen:
        raise CodingError(f"няма лист „{wanted}“. Листовете са: {', '.join(pages)}")
    full: list[tuple[str, list[list[Any]]]] = []
    for name in [chosen] if chosen else pages:
        rows = []
        for row in pages[name]:
            if any(cell not in (None, "") for cell in row):
                rows.append(list(row))
            if len(rows) > (2 * MAX_ROWS if not full else 1):
                break
        if len(rows) > 1:
            full.append((name, rows))
    if not full:
        raise CodingError("таблицата е празна")
    others = [title for title, _rows in full[1:]]
    return full[0][1], [f"Прочетен е листът „{full[0][0]}“. Има и: {', '.join(others)}."] if others else []


def _json(source: Path) -> tuple[list[list[Any]], list[str]]:
    try:
        data = json.loads(_decoded(source.read_bytes()))
    except ValueError as exc:
        raise CodingError("файлът не е валиден JSON") from exc
    if isinstance(data, dict):
        data = next((value for value in (data.get("rows"), data.get("data"), *data.values()) if isinstance(value, list)), None)
    rows = [row for row in data or [] if isinstance(row, dict)] if isinstance(data, list) else []
    if not rows:
        raise CodingError("JSON файлът трябва да е списък от редове с имена на колоните")
    names = list(dict.fromkeys(str(key) for row in rows for key in row))[:MAX_COLUMNS]
    cells = [[value if not isinstance(value := row.get(name), (dict, list)) else json.dumps(value, ensure_ascii=False) for name in names] for row in rows]
    return [names, *cells], []


def _decoded(data: bytes) -> str:
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        return data.decode("utf-16", "replace")
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        # Българският Excel записва CSV така.
        return data.decode("cp1251", "replace")


def _text_table(text: str) -> tuple[list[list[Any]], list[str]]:
    given = re.match(r"\s*sep=(.)\r?\n", text)
    if given:
        text = text[given.end() :]
    mark = given[1] if given else _delimiter(text)
    csv.field_size_limit(10_000_000)
    rows = [row[:MAX_COLUMNS] for row in csv.reader(io.StringIO(text, newline=""), delimiter=mark) if any(cell.strip() for cell in row)]
    return rows, []


def _delimiter(text: str) -> str:
    """The sign that splits most lines into the same number of cells. „120,5;45“ is two cells, not three."""
    head = "\n".join(text.splitlines()[:60])
    best, score = ",", (0.0, 0)
    for mark in (";", "\t", "|", ","):
        widths = [len(row) for row in csv.reader(io.StringIO(head, newline=""), delimiter=mark) if any(cell.strip() for cell in row)]
        if not widths:
            continue
        width, times = Counter(widths).most_common(1)[0]
        if width > 1 and (times / len(widths), width) > score and (times / len(widths) > score[0] + 0.1 or width > score[1]):
            best, score = mark, (times / len(widths), width)
    return best


def _header(grid: list[list[Any]]) -> tuple[list[str], list[list[Any]]]:
    """Titles above the table are skipped; a table without a header gets „колона 1“, „колона 2“."""
    grid = [row for row in grid if any(_plain(cell) not in _EMPTY for cell in row)]
    if not grid:
        return [], []

    def filled(row: list[Any]) -> int:
        return sum(_plain(cell) not in _EMPTY for cell in row)

    width = Counter(filled(row) for row in grid[:200]).most_common(1)[0][0]
    start = next((index for index, row in enumerate(grid[:20]) if filled(row) >= max(1, min(width, 2)) and filled(row) * 2 > width), 0)
    first = grid[start]
    size = max(len(row) for row in grid[start:])
    while size and all(size > len(row) or _plain(row[size - 1]) in _EMPTY for row in grid[start:]):
        size -= 1
    values = [cell for cell in first if _plain(cell) not in _EMPTY]
    headed = not all(one_number(cell)[0] is not None or one_date(cell) is not None for cell in values)
    names: list[str] = []
    for index in range(size):
        name = _shown(first[index]) if headed and index < len(first) else ""
        name = name or f"колона {index + 1}"
        number = 2
        while name in names:
            name = re.sub(r" \(\d+\)$", "", name) + f" ({number})"
            number += 1
        names.append(name)
    return names, grid[start + 1 :] if headed else grid[start:]


# --------------------------------------------------------------------------- the meaning of the cells


def read_column(name: str, raw: list[Any]) -> Column:
    """Numbers, dates or text, decided for the whole column. A few odd cells do not take the rest with them."""
    column = Column(name=name, raw=raw)
    column.empty = sum(_plain(cell) in _EMPTY for cell in raw)
    known = len(raw) - column.empty
    if not known:
        return column
    values, units, notes = _numbers(raw)
    found = sum(value is not None for value in values)
    days = [one_date(cell) for cell in raw] if found * 2 < known else []
    dated = sum(day is not None for day in days)
    if found and found * 2 >= known:
        column.kind, column.values, column.notes = NUMBER, values, [f"„{name}“: {note}" for note in notes]
        column.unit = units or _header_unit(name)
    elif dated and dated * 2 >= known:
        column.kind, column.values = DATE, days
    else:
        column.values = [None] * len(raw)
        return column
    odd = [_shown(cell) for cell, value in zip(raw, column.values, strict=True) if value is None and _plain(cell) not in _EMPTY]
    column.skipped, column.examples = len(odd), list(dict.fromkeys(odd))[:3]
    return column


def _header_unit(name: str) -> str:
    """„Цена (EUR)“ and „Площ, кв.м“ carry the unit in the name of the column."""
    found = _UNIT.search(name)
    return _UNITS[int(found.lastgroup[1:])][0] if found and found.lastgroup else ""


def _numbers(raw: list[Any]) -> tuple[list[float | None], str, list[str]]:
    """The cells as numbers, their unit and what was decided. One separator rule for the whole column."""
    parts = [_split_unit(cell) for cell in raw]
    texts = [text for text, _unit in parts if isinstance(text, str)]
    point, guessed = decimal_sign(texts)
    values = [_to_number(text, point) for text, _unit in parts]
    units = Counter(unit for (text, unit), value in zip(parts, values, strict=True) if unit and value is not None)
    notes = []
    if guessed:
        example = next(text for text in texts if guessed in text)
        notes.append(f"„{example}“ е прочетено като {shown_number(_to_number(example, point) or 0)}.")
    money = [unit for unit in units if unit in _CURRENCIES]
    if set(money) == {"€", "лв"}:
        # Официалният курс е постоянен, затова преводът е точен.
        values = [value / BGN_PER_EUR if value is not None and unit == "лв" else value for (_text, unit), value in zip(parts, values, strict=True)]
        notes.append(f"{counted(units['лв'], 'сума в лева е превърната', 'суми в лева са превърнати')} в евро по 1,95583.")
        return values, "€", notes
    if len(money) > 1:
        main = max(money, key=lambda unit: units[unit])
        values = [value if unit in ("", main) else None for (_text, unit), value in zip(parts, values, strict=True)]
        notes.append(f"има суми в различни валути; влизат само тези в {main}.")
        return values, main, notes
    return values, units.most_common(1)[0][0] if units else "", notes


def _split_unit(cell: Any) -> tuple[Any, str]:
    if isinstance(cell, bool) or cell is None or isinstance(cell, (datetime, date, time)):
        return None, ""
    if isinstance(cell, (int, float)):
        return cell, ""
    text = str(cell).strip()
    if len(text) > 60 or not re.search(r"\d", text) or one_date(text):
        return None, ""
    unit = ""
    found = _UNIT.search(text)
    if found and found.lastgroup:
        unit = _UNITS[int(found.lastgroup[1:])][0]
        text = _UNIT.sub("", text)
    negative = text.strip().startswith("(") and text.strip().endswith(")")
    text = text.strip(" ()\t").translate(_SPACES).rstrip(".")
    if not _DIGITS.fullmatch(text) or re.fullmatch(r"0\d{5,}", text):
        # Телефон, ЕГН или номер с водеща нула не е количество.
        return None, ""
    return f"-{text}" if negative else text, unit


def decimal_sign(texts: list[str]) -> tuple[str, str]:
    """(the decimal sign of the column, the sign that could also have been a decimal one).

    „120,000“ alone is 120000, as the listings read it; one „12,5“ in the same column makes every comma decimal.
    """
    both = [text for text in texts if "," in text and "." in text]
    if both:
        last = Counter("," if text.rfind(",") > text.rfind(".") else "." for text in both)
        return last.most_common(1)[0][0], ""
    for sign in (",", "."):
        having = [text for text in texts if sign in text]
        if not having:
            continue
        if any(text.count(sign) > 1 for text in having):
            return "." if sign == "," else ",", ""
        if any(not re.fullmatch(rf"[+-]?[1-9]\d{{0,2}}{re.escape(sign)}\d{{3}}", text) for text in having):
            return sign, ""
        return "." if sign == "," else ",", sign
    return ".", ""


def _to_number(text: Any, point: str) -> float | None:
    if text is None:
        return None
    if isinstance(text, (int, float)):
        return float(text) if math.isfinite(text) else None
    other = "," if point == "." else "."
    try:
        number = float(text.replace(other, "").replace(point, "."))
    except ValueError:
        return None
    return number if math.isfinite(number) else None


def one_number(value: Any) -> tuple[float | None, str]:
    """A single value outside a column, for example from a condition."""
    text, unit = _split_unit(value)
    if text is None:
        return None, ""
    return _to_number(text, decimal_sign([text])[0] if isinstance(text, str) else "."), unit


def one_date(value: Any) -> date | None:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    text = str(value or "").strip()
    try:
        if found := _YEAR_FIRST.fullmatch(text):
            return date(int(found[1]), int(found[2]), int(found[3]))
        if found := _DAY_FIRST.fullmatch(text):
            year = int(found[3])
            return date(year + 2000 if year < 100 else year, int(found[2]), int(found[1]))
    except ValueError:
        return None
    return None


def describe_file(settings: Settings, path: str) -> str:
    """How a script has to open this file: the place, the kind, the separator and the columns as they really are."""
    source = workspace_file(settings, path)
    with source.open("rb") as handle:
        start = handle.read(200_000)
    place = f"input/{source.name}"
    if start.startswith((b"PK", b"\xd0\xcf\x11\xe0")) or source.suffix.lower() == ".json":
        table = load_table(settings, path)
        shown = ", ".join(f"{column.name} ({_shown(next((cell for cell in column.raw if cell not in (None, '')), ''))})" for column in table.columns[:20])
        return f"Файл {place} ({'JSON' if source.suffix.lower() == '.json' else 'Excel'}). Колони с пример: {shown}."
    encoding = "utf-16" if start.startswith((b"\xff\xfe", b"\xfe\xff")) else "utf-8-sig"
    try:
        # Отрязаният последен знак не е грешка в кодирането.
        start.rsplit(b"\n", 1)[0].decode(encoding)
    except UnicodeDecodeError:
        encoding = "cp1251"
    text = start.decode(encoding, "replace")
    lines = [line for line in text.splitlines() if line.strip()][:3]
    return f"Файл {place}: текст с кодиране {encoding} и разделител {_delimiter(text)!r}. Първите редове:\n" + "\n".join(line[:300] for line in lines)
