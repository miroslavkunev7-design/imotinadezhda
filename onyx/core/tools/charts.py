"""Charts from real numbers: the spec is checked here, the form is chosen by the data, the Studio draws the lines."""

from __future__ import annotations

import re
from typing import Any

from core.tools.surface_base import DynamicUIError, need_title, number_or_fail, read_number, rows_of, safe_text, unit_of

CHART_KINDS = ("bar", "line", "donut", "scatter")
MAX_POINTS = 60
MAX_SERIES = 6
MAX_SLICES = 6
SHAPE = (
    '{"title":"Продажби","chart":"line|bar|donut|scatter","unit":"€","labels":["април","май"],'
    '"series":[{"name":"2026","values":[3,7]}]}; по-кратко: "series":[{"label":"април","value":3}]; '
    'за scatter: "points":[{"x":92,"y":210000,"label":"Лозенец"}]'
)
_KIND_WORDS = {
    "bar": "bar", "bars": "bar", "column": "bar", "стълбове": "bar", "стълбовидна": "bar", "line": "line", "lines": "line",
    "area": "line", "линия": "line", "линейна": "line", "donut": "donut", "doughnut": "donut", "pie": "donut", "кръг": "donut",
    "кръгова": "donut", "scatter": "scatter", "точкова": "scatter", "точки": "scatter",
}
_MONTHS = ("януари", "февруари", "март", "април", "май", "юни", "юли", "август", "септември", "октомври", "ноември", "декември")
_MONTH = {name: index for index, name in enumerate(_MONTHS)}
_MONTH |= {name[:3]: index for name, index in list(_MONTH.items())} | {"септ": 8, "дек": 11}
_DAYS = {name: index for index, name in enumerate(("понеделник", "вторник", "сряда", "четвъртък", "петък", "събота", "неделя"))}


# --------------------------------------------------------------------------- the form of the chart


def time_order(label: str) -> tuple[int, ...] | None:
    """Where a label stands in time: „май“, „май 2026“, „12.05.2026“, „2026-05“, „2026 г.“, „Q2 2026“, „сряда“."""
    text = re.sub(r"\s+", " ", str(label or "").strip().lower()).rstrip(".")
    if text in _DAYS:
        return (_DAYS[text],)
    if match := re.fullmatch(r"(\d{4})(?:\s?г)?", text):
        return (int(match[1]),) if 1900 <= int(match[1]) <= 2100 else None
    if match := re.fullmatch(r"(\d{4})-(\d{1,2})(?:-(\d{1,2}))?", text):
        return (int(match[1]), int(match[2]), int(match[3] or 0))
    if match := re.fullmatch(r"(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?(?:\s?г)?", text):
        return (int(match[3] or 0), int(match[2]), int(match[1])) if 1 <= int(match[2]) <= 12 and int(match[1]) <= 31 else None
    if match := re.fullmatch(r"(?:q|т(?:римесечие)?\.?\s?)([1-4])(?:[ /]+(\d{4}))?", text):
        return (int(match[2] or 0), int(match[1]))
    if match := re.fullmatch(r"(?:(\d{1,2}) )?([а-я]{3,9})\.?(?: (\d{4}))?(?:\s?г)?", text):
        month = _MONTH.get(match[2])
        return (int(match[3] or 0), month, int(match[1] or 0)) if month is not None else None
    return None


def in_time(labels: list[str]) -> bool:
    """Whether the labels are moments that follow one another. „ноември, декември, януари“ goes over the new year."""
    moments = [time_order(label) for label in labels]
    if len(labels) < 2 or any(moment is None for moment in moments) or len({len(m) for m in moments if m}) != 1:
        return False
    drops = sum(1 for before, after in zip(moments, moments[1:]) if after <= before)
    return drops == 0 or (drops == 1 and all(len(moment) == 1 or moment[0] == 0 for moment in moments) and moments[-1] < moments[0])


def pick_chart(labels: list[str], series: list[dict[str, Any]], unit: str = "", points: bool = False) -> str:
    """Two measured columns are points, moments in order are a line, parts of 100% are a ring, everything else is bars."""
    if points:
        return "scatter"
    if in_time(labels):
        return "line"
    values = series[0]["values"] if len(series) == 1 else []
    if unit == "%" and 2 <= len(values) <= MAX_SLICES and all(value is not None and value >= 0 for value in values) and abs(sum(values) - 100) <= 1:
        return "donut"
    return "bar"


# --------------------------------------------------------------------------- the spec


def validate_chart(payload: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise DynamicUIError("графиката е обект", SHAPE)
    wanted = _wanted_kind(payload)
    points = _points(payload)
    if points:
        return _spec(payload, "scatter", unit=safe_text(payload.get("unit"), 12), points=points)
    if wanted == "scatter":
        raise DynamicUIError("точковата графика иска двойки числа x и y", SHAPE)
    labels, series, unit = _table_of(payload)
    unit = unit_of(str(payload.get("unit") or "")) or safe_text(payload.get("unit"), 12) or unit
    kind = wanted or pick_chart(labels, series, unit)
    if kind == "donut":
        _check_donut(labels, series)
    return _spec(payload, kind, unit=unit, labels=labels, series=series)


def _spec(payload: dict[str, Any], kind: str, **data: Any) -> dict[str, Any]:
    return {
        "type": "chart",
        "capability": 31,
        "title": need_title(payload, "Графика"),
        "chart": kind,
        "x_label": safe_text(payload.get("x_label"), 60),
        "y_label": safe_text(payload.get("y_label"), 60),
        "source": safe_text(payload.get("source"), 200),
        "labels": [],
        "series": [],
        "points": [],
        **data,
    }


def _wanted_kind(payload: dict[str, Any]) -> str:
    said = payload.get("chart") or payload.get("chart_type") or payload.get("kind") or ""
    if not said or str(said).lower() in {"auto", "chart"}:
        return ""
    kind = _KIND_WORDS.get(str(said).strip().lower())
    if not kind:
        raise DynamicUIError("видът на графиката е стълбове, линия, кръг или точки", SHAPE)
    return kind


def _table_of(payload: dict[str, Any]) -> tuple[list[str], list[dict[str, Any]], str]:
    """Every accepted way to write the data, as one table: labels across, series down."""
    data = payload.get("data") if isinstance(payload.get("data"), dict) else payload
    labels_in = data.get("labels") if isinstance(data.get("labels"), list) else None
    series_in = data.get("series") or data.get("datasets") or data.get("slices") or data.get("items") or payload.get("data")
    if series_in is None and labels_in and isinstance(data.get("values"), list):
        series_in = [{"values": data["values"]}]
    series_in = rows_of(series_in, "липсват данните за графиката", SHAPE)
    if any(not isinstance(item, dict) for item in series_in):
        raise DynamicUIError("всяка точка има име и стойност", SHAPE)
    units: list[str] = []
    nested = [item for item in series_in if isinstance(item.get("values", item.get("data", item.get("points"))), list)]
    if not nested:
        labels, values = _pairs(series_in, units)
        return labels, [{"name": safe_text(payload.get("name"), 60), "values": values}], _one_unit(units)
    if len(nested) > MAX_SERIES:
        raise DynamicUIError(f"най-много {MAX_SERIES} серии в една графика", SHAPE)
    if labels_in is not None:
        labels = [safe_text(label, 80) for label in labels_in][:MAX_POINTS]
        series = [_aligned(item, labels, units) for item in nested]
    else:
        labels, series = _joined(nested, units)
    if not labels or not any(value is not None for item in series for value in item["values"]):
        raise DynamicUIError("липсват данните за графиката", SHAPE)
    return labels, series, _one_unit(units)


def _pairs(rows: list[dict[str, Any]], units: list[str]) -> tuple[list[str], list[float | None]]:
    if len(rows) > MAX_POINTS:
        raise DynamicUIError(f"най-много {MAX_POINTS} точки в една графика", SHAPE)
    labels, values = [], []
    for row in rows:
        label = safe_text(next((row[key] for key in ("label", "name", "x", "date", "category") if row.get(key) not in (None, "")), ""), 80)
        if not label:
            raise DynamicUIError("всяка точка има име", SHAPE)
        raw = next((row[key] for key in ("value", "y", "amount", "count") if key in row), None)
        labels.append(label)
        values.append(_value(raw, label, units))
    return labels, values


def _aligned(item: dict[str, Any], labels: list[str], units: list[str]) -> dict[str, Any]:
    values = item.get("values", item.get("data"))
    if len(values) != len(labels):
        raise DynamicUIError("имената и стойностите не са равен брой", SHAPE)
    name = safe_text(item.get("name") or item.get("label"), 60)
    return {"name": name, "values": [None if value is None else _value(value, label, units) for value, label in zip(values, labels)]}


def _joined(nested: list[dict[str, Any]], units: list[str]) -> tuple[list[str], list[dict[str, Any]]]:
    """Series that carry their own labels, over one common axis. A label a series does not have stays empty."""
    read = []
    for item in nested:
        rows = item.get("values", item.get("data", item.get("points")))
        if any(not isinstance(row, dict) for row in rows):
            raise DynamicUIError("липсват имената на точките", SHAPE)
        read.append((safe_text(item.get("name") or item.get("label"), 60), dict(zip(*_pairs(rows, units)))))
    labels = list(dict.fromkeys(label for _name, row in read for label in row))[:MAX_POINTS]
    return labels, [{"name": name, "values": [row.get(label) for label in labels]} for name, row in read]


def _value(raw: Any, label: str, units: list[str]) -> float:
    number = number_or_fail(raw, f"стойността за „{label}“", SHAPE)
    unit = (read_number(raw) or (0, ""))[1]
    if unit:
        units.append(unit)
    return number


def _one_unit(units: list[str]) -> str:
    if len(set(units)) > 1:
        raise DynamicUIError("данните са в различни единици и не стоят на една ос", SHAPE)
    return units[0] if units else ""


def _points(payload: dict[str, Any]) -> list[dict[str, Any]]:
    """Pairs of two measured numbers. „x“ as a name („май“) is a category and not a point."""
    rows = payload.get("points")
    if rows is None and isinstance(payload.get("series"), list):
        flat = payload["series"]
        rows = flat if all(isinstance(row, dict) and "x" in row and "y" in row and isinstance(row["x"], (int, float)) for row in flat) else None
        if rows and in_time([str(row["x"]) for row in rows]):
            rows = None
    if not isinstance(rows, list) or not rows:
        return []
    if len(rows) > 200 or any(not isinstance(row, dict) for row in rows):
        raise DynamicUIError("точките са до 200 двойки x и y", SHAPE)
    return [
        {
            "x": number_or_fail(row.get("x"), "x", SHAPE),
            "y": number_or_fail(row.get("y"), "y", SHAPE),
            "label": safe_text(row.get("label") or row.get("name"), 80),
        }
        for row in rows
    ]


def _check_donut(labels: list[str], series: list[dict[str, Any]]) -> None:
    if len(series) != 1:
        raise DynamicUIError("кръгът показва само една серия", SHAPE)
    values = series[0]["values"]
    if any(value is None or value < 0 for value in values):
        raise DynamicUIError("кръгът показва части от цяло и не приема отрицателни числа", SHAPE)
    if sum(values) <= 0:
        raise DynamicUIError("сборът на частите е нула", SHAPE)
    if len(labels) > MAX_SLICES:
        raise DynamicUIError(f"кръгът се чете до {MAX_SLICES} части, за повече са стълбовете", SHAPE)


# --------------------------------------------------------------------------- from the rows of a table


def chart_from_rows(rows: list[dict[str, Any]], title: str = "", columns: list[str] | None = None) -> dict[str, Any] | None:
    """The chart of a real table: its first column with words names the points, its number columns are the values."""
    names = columns or (list(rows[0]) if rows else [])
    if len(rows) < 2 or not names:
        return None
    read = {name: [read_number(row.get(name)) for row in rows] for name in names}
    numeric = [name for name in names if all(read[name]) and not in_time([str(row.get(name)) for row in rows])]
    words = [name for name in names if name not in numeric and all(str(row.get(name) or "").strip() for row in rows)]
    if not numeric:
        return None
    if words and len(rows) <= MAX_POINTS and len({str(row[words[0]]) for row in rows}) == len(rows):
        unit = read[numeric[0]][0][1]
        same = [name for name in numeric if read[name][0][1] == unit and _near(read[numeric[0]], read[name])][:MAX_SERIES]
        payload = {
            "title": title,
            "unit": unit,
            "labels": [str(row[words[0]]) for row in rows],
            "x_label": words[0],
            "series": [{"name": name, "values": [item[0] for item in read[name]]} for name in same],
        }
    elif len(numeric) >= 2 and not words:
        points = [{"x": x[0], "y": y[0]} for x, y in zip(read[numeric[0]], read[numeric[1]])][:200]
        payload = {"title": title, "points": points, "x_label": numeric[0], "y_label": numeric[1]}
    else:
        return None
    return validate_chart(payload)


def _near(first: list[Any], other: list[Any]) -> bool:
    """One axis for both columns only when their sizes are comparable: a price and an area are not."""
    top, bottom = max(abs(item[0]) for item in first) or 1, max(abs(item[0]) for item in other) or 1
    return 0.05 <= top / bottom <= 20
