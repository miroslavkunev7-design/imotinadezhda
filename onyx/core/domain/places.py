"""Where a Bulgarian settlement or city quarter is. A file of ours, read once into memory: no address leaves the server.

The file has the settlements of the country and the known quarters of Sofia, Plovdiv, Varna and Burgas (GeoNames). It has
no streets, so an address is shown at its quarter or its city, and the answer says so.
"""

from __future__ import annotations

import re
from collections import defaultdict
from dataclasses import dataclass
from functools import lru_cache
from math import asin, cos, radians, sin, sqrt
from pathlib import Path

FILE = Path(__file__).resolve().parents[1] / "data" / "places_bg.tsv"
_PREFIX = re.compile(
    r"^(?:гр|с|град|село|кв|квартал|район|р-н|ж\.?\s?к|жк|к\.?\s?к|курорт|общ|община|обл|област)(?:\.\s*|\s+)", re.IGNORECASE
)
_STREET = re.compile(r"\b(?:ул|улица|бул|булевард|пл|площад|бл|блок|вх|ет|ап|№)\b", re.IGNORECASE)
_WORD = re.compile(r"[А-Яа-яЍѝ][А-Яа-яЍѝ0-9-]*|\d{1,2}(?![\d.,])|[А-Я]\.")
# Както се говори: кратките имена на големите места.
_SPOKEN = {
    "търново": "велико търново", "загора": "стара загора", "слънчака": "слънчев бряг", "студентски град": "студентски",
    "студентски": "студентски", "жп гара подуяне": "подуене", "подуяне": "подуене", "славейков": "п. р. славейков",
}
# Думи, които са и имена на села, но в изречение почти винаги значат друго.
_COMMON = {
    "център", "нова", "ново", "гора", "поляна", "извор", "изток", "запад", "север", "юг", "мост", "град", "село", "победа", "мир",
    "дружба", "свобода", "надежда", "искра", "младост", "изгрев", "залез", "роза", "пролет", "напредък", "средец", "баня", "бани",
    "воден", "кладенец", "пристан", "чифлик", "борово", "брод", "врата", "лес", "поле", "долина", "зора", "труд", "прогрес", "лодка",
    "цар", "княз", "море", "лозница", "пещера", "панорама", "обединение", "правда", "начево", "камен", "крепост", "камък", "мечта",
    "славянин", "българин", "млада", "младо", "приятелство", "любен", "лозен", "дълго", "високо", "малко", "голямо", "бяла", "черна",
    "рила", "пирин", "сърница", "долно", "горно", "оброчище", "планина", "река", "езеро", "остров", "острова", "дом", "къща", "ада",
}
_CASED = re.compile(r"^[А-Я]")


@dataclass(frozen=True)
class Place:
    name: str
    kind: str  # „място“ или „част“ (квартал)
    region: str
    city: str
    lat: float
    lng: float
    people: int

    @property
    def full(self) -> str:
        if self.kind == "част" and self.city:
            return f"{self.name}, {self.city}"
        return self.name if self.name == self.region or self.people > 50_000 else f"{self.name}, обл. {self.region}"


@dataclass(frozen=True)
class Found:
    """What was asked, the place it was found at and what the person must know about the match."""

    asked: str
    place: Place
    note: str = ""


def _key(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[„“”\"«»]", "", text or "").replace("ѝ", "и").strip(" .,;:!?()").lower())


@lru_cache(maxsize=1)
def _index() -> tuple[dict[str, list[Place]], list[Place]]:
    names: dict[str, list[Place]] = defaultdict(list)
    places = []
    for line in FILE.read_text(encoding="utf-8").splitlines():
        if line.startswith("#"):
            continue
        name, kind, region, city, lat, lng, people, others = line.split("\t")
        place = Place(name, kind, region, city, float(lat), float(lng), int(people))
        places.append(place)
        for known in dict.fromkeys([_key(name), *(_key(other) for other in others.split("|") if other)]):
            names[known].append(place)
    return dict(names), places


def _bare(text: str) -> str:
    """„гр. Пловдив“ → „пловдив“."""
    key = _key(text)
    while (shorter := _PREFIX.sub("", key)) != key:
        key = shorter
    return _SPOKEN.get(key, key)


def _named(text: str) -> list[Place]:
    names, _places = _index()
    key = _bare(text)
    found = names.get(key) or []
    if not found and (numbered := re.fullmatch(r"(.+?)\s*(?:\d|10)", key)):
        # „Младост 1“ и „Люлин 5“ са части от Младост и Люлин.
        found = [place for place in names.get(numbered[1]) or [] if place.kind == "част"]
    return found


def _rank(place: Place) -> tuple[bool, int]:
    """A quarter of the four big cities goes before a village of the same name, but not before a town."""
    return (place.kind == "част" and not place.city, -max(place.people, 5_000 if place.city else 0))


def geocode(text: str, near: str = "") -> Found | None:
    """„Лозенец, София“, „гр. Банско“, „ул. Шипка 5, Варна“. None when nothing in it is a known place.

    ``near`` is a city already named in the conversation: „Тракия“ next to „Пловдив“ is the quarter of Plovdiv.
    """
    asked = re.sub(r"\s+", " ", (text or "").strip())[:200]
    parts = [part for part in re.split(r"[,;/]|\s-\s", asked) if part.strip()]
    if not parts:
        return None
    known = [(part, _named(part)) for part in parts]
    if len(parts) == 1 and not known[0][1]:
        # „Лозенец София“ без запетая: по-дългите имена са преди по-късите.
        known = [(word, _named(word)) for word in split_names(asked)] or known
    cities = {place.name for _part, found in known for place in found if place.people > 30_000}
    regions = {place.region for _part, found in known for place in found if place.name in cities} | {
        _key(part).removeprefix("обл. ").removeprefix("област ").capitalize() for part in parts if re.match(r"\s*обл", part, re.IGNORECASE)
    }
    best: tuple[Place, str, int] | None = None
    for part, found in known:
        if not found:
            continue
        if len(known) > 1 and all(place.name in cities for place in found[:1]) and best is None and any(f for p, f in known if p != part and f):
            others = [place for p, f in known if p != part for place in f if place.city in cities or place.region in regions]
            if others:
                continue
        inside = [place for place in found if place.city in cities] or [place for place in found if place.region in regions and place.name not in cities]
        close = [place for place in found if near and place.city == near]
        ranked = sorted(inside or close or found, key=_rank)
        # Кандидат, десет пъти по-малък от намерения, не е истинска двусмислица.
        rivals = [place for place in ranked if max(place.people, 500) * 10 > ranked[0].people]
        best = (ranked[0], part, 1 if inside or close else len(rivals))
        break
    if best is None:
        return None
    place, part, same = best
    missed = [other for other, found in known if not found] if len(parts) > 1 else []
    note = ""
    if _STREET.search(asked) or missed:
        note = f"Точният адрес не е в картата. Показано е: {place.full}"
    elif same > 1:
        note = f"Има {same} места с това име. Показано е: {place.full}"
    elif place.kind == "част":
        note = "Приблизително, центърът на квартала"
    return Found(asked=asked, place=place, note=note)


def split_names(text: str) -> list[str]:
    """The place names inside a sentence, in order: „от Пловдив до Стара Загора“ → [„Пловдив“, „Стара Загора“]."""
    names, _places = _index()
    words = [(match[0], match.start(), match.end()) for match in _WORD.finditer(text or "")]
    out, at = [], 0
    while at < len(words):
        for size in (3, 2, 1):
            chunk = words[at : at + size]
            if len(chunk) < size or not _CASED.match(chunk[0][0]):
                continue
            said = text[chunk[0][1] : chunk[-1][2]]
            if re.search(r"[,.;:!?\n]\s", said) and not re.search(r"^[А-Я]\.\s", said):
                continue
            key = _SPOKEN.get(_key(said), _key(said))
            hit = names.get(key) or (size == 2 and chunk[1][0].isdigit() and [p for p in names.get(_key(chunk[0][0])) or [] if p.kind == "част"])
            if hit and not (size == 1 and at == 0 and key in _COMMON and len(words) > 3):
                out.append(said)
                at += size
                break
        else:
            at += 1
    return out


def nearby(south: float, west: float, north: float, east: float, limit: int = 60) -> list[Place]:
    """The places inside a rectangle, the big ones first: the names on our own simple map."""
    _names, places = _index()
    inside = [place for place in places if south <= place.lat <= north and west <= place.lng <= east]
    return sorted(inside, key=lambda place: (-place.people, place.kind != "част"))[: max(1, min(limit, 200))]


def distance_km(first: tuple[float, float], second: tuple[float, float]) -> float:
    """The straight line over the ground, not the road."""
    lat1, lng1, lat2, lng2 = (radians(value) for value in (*first, *second))
    half = sin((lat2 - lat1) / 2) ** 2 + cos(lat1) * cos(lat2) * sin((lng2 - lng1) / 2) ** 2
    return 2 * 6371.0 * asin(sqrt(half))
