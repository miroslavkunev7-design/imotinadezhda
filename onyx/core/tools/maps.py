"""Maps: places named in words get their coordinates from our own file, straight lines get their length, nothing is guessed."""

from __future__ import annotations

from typing import Any

from core.domain.places import distance_km, geocode
from core.tools.surface_base import DynamicUIError, need_title, read_number, safe_text

MAX_MARKERS = 80
MAX_LINES = 20
SHAPE = (
    '{"title":"Огледи","markers":[{"place":"Лозенец, София","title":"Оглед 10:00"}],'
    '"routes":[{"places":["София","Пловдив"],"label":"Обиколка"}]}; координати lat и lng се дават само когато са известни от източник'
)
STRAIGHT = "права линия, не е маршрут по пътя"
UNCHECKED = "Координатите не са проверени"


def validate_map(payload: dict[str, Any], given: bool = False) -> dict[str, Any]:
    """``given``: the coordinates come from a source (a listing, a tool) and not from the memory of the model."""
    if not isinstance(payload, dict):
        raise DynamicUIError("картата е обект", SHAPE)
    markers_in = _items(payload.get("markers") or payload.get("places"), "точките са списък")
    lines_in = _items(payload.get("routes") or payload.get("polylines"), "маршрутите са списък")
    if not markers_in and not lines_in:
        raise DynamicUIError("липсват местата за картата", SHAPE)
    near = safe_text(payload.get("city"), 60)
    lost: list[str] = []
    markers = [marker for item in markers_in[:MAX_MARKERS] if (marker := _marker(item, near, given, lost))]
    lines = [line for item in lines_in[:MAX_LINES] if (line := _line(item, near, lost))]
    if not markers and not lines:
        raise DynamicUIError(f"не намирам на картата: {', '.join(lost)}", SHAPE)
    points = [*((marker["lat"], marker["lng"]) for marker in markers), *(tuple(point) for line in lines for point in line["points"])]
    lats, lngs = [point[0] for point in points], [point[1] for point in points]
    zoom = read_number(payload.get("zoom"))
    return {
        "type": "map",
        "capability": 33,
        "title": need_title(payload, "Карта"),
        "center": [round((min(lats) + max(lats)) / 2, 6), round((min(lngs) + max(lngs)) / 2, 6)],
        "zoom": max(5, min(int(zoom[0]), 18)) if zoom else None,
        "bounds": [[min(lats), min(lngs)], [max(lats), max(lngs)]],
        "markers": markers,
        "polylines": lines,
        "not_found": lost,
    }


def _items(value: Any, problem: str) -> list[Any]:
    if value in (None, ""):
        return []
    if not isinstance(value, list):
        raise DynamicUIError(problem, SHAPE)
    return value


def _coordinates(item: dict[str, Any]) -> tuple[float, float] | None:
    lat, lng = item.get("lat"), item.get("lng", item.get("lon"))
    if lat is None and lng is None:
        return None
    read = [value if isinstance(value, (int, float)) and not isinstance(value, bool) else None for value in (lat, lng)]
    try:
        read = [float(raw) if number is None else number for number, raw in zip(read, (lat, lng))]
    except (TypeError, ValueError) as exc:
        raise DynamicUIError("координатите са числа", SHAPE) from exc
    if not (-90 <= read[0] <= 90 and -180 <= read[1] <= 180):
        raise DynamicUIError("ширината е между -90 и 90, дължината между -180 и 180", SHAPE)
    return read[0], read[1]


def _marker(item: Any, near: str, given: bool, lost: list[str]) -> dict[str, Any] | None:
    if isinstance(item, str):
        item = {"place": item}
    if not isinstance(item, dict):
        raise DynamicUIError("точката е име на място или обект", SHAPE)
    asked = safe_text(item.get("place") or item.get("address"), 200)
    title = safe_text(item.get("title") or item.get("label") or asked, 120)
    popup = safe_text(item.get("popup") or item.get("text"), 400)
    # Името, което човекът може да провери, е по-сигурно от координати, казани по памет.
    found = geocode(asked or title, near) if asked or not _coordinates(item) else None
    if found and not (given and _coordinates(item)):
        place = found.place
        return {
            "lat": place.lat,
            "lng": place.lng,
            "title": title or place.full,
            "place": place.full,
            "popup": popup,
            "note": found.note,
            "exact": False,
        }
    point = _coordinates(item)
    if point is None:
        lost.append(asked or title or "място без име")
        return None
    return {
        "lat": point[0],
        "lng": point[1],
        "title": title or "Точка",
        "place": asked,
        "popup": popup,
        "note": "" if given else UNCHECKED,
        "exact": given,
    }


def _line(item: Any, near: str, lost: list[str]) -> dict[str, Any] | None:
    stops = item.get("places") or item.get("points") if isinstance(item, dict) else item
    if not isinstance(stops, list) or len(stops) < 2:
        raise DynamicUIError("линията минава през поне две места", SHAPE)
    points, names = [], []
    for stop in stops[:MAX_MARKERS]:
        if isinstance(stop, (list, tuple)) and len(stop) >= 2:
            stop = {"lat": stop[0], "lng": stop[1]}
        marker = _marker(stop, near, False, lost)
        if marker:
            points.append([marker["lat"], marker["lng"]])
            names.append(marker["place"])
    if len(points) < 2:
        return None
    length = sum(distance_km((a[0], a[1]), (b[0], b[1])) for a, b in zip(points, points[1:]))
    label = safe_text(item.get("label") if isinstance(item, dict) else "", 80)
    return {"points": points, "label": label or " – ".join(name.split(",")[0] for name in names if name), "km": round(length, 1), "note": STRAIGHT}
