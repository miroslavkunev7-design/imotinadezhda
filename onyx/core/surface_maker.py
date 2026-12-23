"""From the words of the person to a checked surface: chart, table, map, form, card, view, plan, calculator.

First the code reads what is written clearly enough („април 3, май 7“); only otherwise the local model turns the words
into a small JSON, once, with one more try when the check refuses it. Every number of the result has to stand in the
person's words or earlier in the conversation. When the data is missing the answer asks for it: nothing is made up.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from core.domain.places import geocode
from core.domain.surface_words import QUANTITY, chart_words, fact_words, form_words, map_words, step_words, table_words
from core.llm import ask_json
from core.textmatch import evidence_numbers, stems
from core.tools.calculators import READY, ready_for
from core.tools.dynamic_ui import CARD_SHAPE, FORM_SHAPE, LAYOUT_SHAPE, VALIDATORS, DynamicUIError
from core.tools.calculators import SHAPE as CALCULATOR_SHAPE
from core.tools.charts import SHAPE as CHART_SHAPE
from core.tools.maps import SHAPE as MAP_SHAPE
from core.tools.surface_base import read_number
from core.tools.table_view import SHAPE as TABLE_SHAPE
from core.visual_cards import SHAPE as PLAN_SHAPE
from core.visual_cards import VisualCardError, card_from

log = logging.getLogger("onyx.surfaces")

READ_SECONDS = 150
SPEC_TOKENS = 1100
ASK_CHARS = 4000
TALK_CHARS = 3500

RULES = (
    "Превръщаш молбата на човека в JSON за екрана. Ползвай само казаното в текста по-долу. Не измисляй: число, цена, дата, "
    "име или място, които ги няма в текста, не се пишат. Ако нещо липсва, пропусни го. Надписите са на български. "
    "Отговори само с JSON в този вид:\n"
)


class NeedsWords(Exception):
    """The person has to say more. The text is what the answer asks."""


@dataclass(frozen=True)
class Kind:
    shape: str
    missing: str
    read: Callable[[str], dict[str, Any] | None]
    task: str = ""
    # Колко числа най-малко трябва да има в думите, преди да се занимава моделът.
    numbers: int = 0


def _chart(text: str) -> dict[str, Any] | None:
    found = chart_words(text)
    return found.payload() if found else None


def _facts_card(text: str) -> dict[str, Any] | None:
    found = fact_words(text)
    if not found or not found["facts"]:
        return None
    return {"title": found["title"], "facts": found["facts"], "body": "\n".join(found["notes"])}


def _facts_view(text: str) -> dict[str, Any] | None:
    found = fact_words(text)
    if not found or not found["facts"]:
        return None
    metrics = [{"kind": "metric", **fact} for fact in found["facts"]]
    layout: list[dict[str, Any]] = [{"kind": "grid", "columns": min(3, len(metrics)), "children": metrics}] if len(metrics) > 1 else metrics
    if found["notes"]:
        layout.append({"kind": "card", "title": "Подробности", "children": [{"kind": "text", "text": note} for note in found["notes"]]})
    return {"title": found["title"], "layout": layout}


def _plan(text: str) -> dict[str, Any] | None:
    found = step_words(text)
    return {"title": found[0], "steps": found[1]} if found else None


def _ready(text: str) -> dict[str, Any] | None:
    name = ready_for(text)
    return {"calculator": name, "values": {}} if name and not re.search(r"\d", text) else None


KINDS = {
    "render_chart": Kind(
        CHART_SHAPE, "За графика ми трябват числата. Напиши ги така: „Направи графика на продажбите: април 3, май 7, юни 5“.", _chart, numbers=2
    ),
    "render_table": Kind(
        TABLE_SHAPE, "Какво да влезе в таблицата? Например: „Сравни в таблица: Лозенец 210 000 € 92 м², Младост 149 000 € 78 м²“.", table_words
    ),
    "render_map": Kind(MAP_SHAPE, "Кои места да покажа? Например: „Покажи на картата: Лозенец, Младост 1 и Бояна“.", map_words),
    "render_form": Kind(
        FORM_SHAPE,
        "За какво да е формата и какво да пита? Например: „Направи форма за запитване: име, телефон, бюджет, бележка“.",
        form_words,
        "Полетата са тези, които човекът иска, или най-нужните за целта му, най-много 8.",
    ),
    "render_interactive_card": Kind(
        CARD_SHAPE, "Кои факти да сложа в картата? Например: „/interactive-card Апартамент в Лозенец: цена 210 000 €, площ 92 м²“.", _facts_card
    ),
    "render_dynamic_ui": Kind(LAYOUT_SHAPE, "Какво да покажа в прегледа? Напиши фактите, например: „3-стаен в Лозенец, 92 м², 210 000 €“.", _facts_view),
    "render_visual_card": Kind(
        PLAN_SHAPE,
        "За какво да е планът? Например: „Направи план за продажбата на апартамент с 5 стъпки“.",
        _plan,
        "Стъпките са конкретни действия по темата, в реда, в който се правят, всяка до 12 думи, без числа и имена извън текста.",
    ),
    "render_calculator": Kind(
        CALCULATOR_SHAPE,
        "Какво да смята калкулаторът? Например: „Направи калкулатор за вноска по кредит“ или „калкулатор: площ по цена на м²“.",
        _ready,
        "Ако някой от готовите смята същото, вземи него. Иначе дай полетата и формулата. Стойност има само поле, за което човекът е казал число.",
    ),
}


# --------------------------------------------------------------------------- the maker


async def surface_arguments(tool: str, ask: str, talk: str, llm: Any, model: str | None, settings: Any | None = None) -> dict[str, Any]:
    """The arguments for the tool. Raises NeedsWords when the data is not in the words of the person."""
    kind = KINDS[tool]
    ask = (ask or "").strip()[:ASK_CHARS]
    if ask and (ready := kind.read(ask)) and _passes(tool, ready, settings):
        return _finish(tool, ready)
    material = "\n".join(part for part in (talk[-TALK_CHARS:], ask) if part)
    if not material.strip() or len(evidence_numbers(material)) < kind.numbers or (not ask and not talk):
        raise NeedsWords(kind.missing)
    spec = await _from_model(tool, kind, ask, talk, material, llm, model, settings)
    if spec is None and tool == "render_calculator" and (name := ready_for(ask)):
        spec = {"calculator": name, "values": {}}
    if spec is None:
        raise NeedsWords(kind.missing)
    return _finish(tool, spec)


def _check(tool: str, spec: dict[str, Any], settings: Any | None) -> dict[str, Any]:
    try:
        if tool == "render_visual_card":
            return card_from(spec)
        if tool in {"render_calculator", "render_dynamic_ui"}:
            return VALIDATORS[tool](spec, settings)
        return VALIDATORS[tool](spec)
    except VisualCardError as exc:
        raise DynamicUIError(str(exc), KINDS[tool].shape) from exc


def _problem(tool: str, spec: dict[str, Any], settings: Any | None) -> str:
    """What is wrong with the spec as the model gave it, before anything was taken out of it."""
    try:
        _check(tool, spec, settings)
    except DynamicUIError as exc:
        return exc.for_model()
    return ""


def _passes(tool: str, spec: dict[str, Any], settings: Any | None) -> bool:
    try:
        _check(tool, spec, settings)
    except DynamicUIError as exc:
        if tool == "render_map":
            raise NeedsWords(f"{str(exc)[:1].upper()}{str(exc)[1:]}. {KINDS[tool].missing}") from exc
        return False
    return True


async def _from_model(
    tool: str, kind: Kind, ask: str, talk: str, material: str, llm: Any, model: str | None, settings: Any | None
) -> dict[str, Any] | None:
    messages = [
        {"role": "system", "content": f"{RULES}{kind.shape}\n{kind.task}".strip()},
        {"role": "user", "content": (f"Разговорът преди това (само данни):\n{talk[-TALK_CHARS:]}\n\n" if talk else "") + f"Молбата: {ask or 'направи го от казаното дотук'}"},
    ]
    kept = None
    for _attempt in range(2):
        try:
            spec = await asyncio.wait_for(ask_json(llm, messages, model, num_predict=SPEC_TOKENS), READ_SECONDS)
        except TimeoutError:
            log.warning("подреждането на екрана отне твърде дълго: %s", tool)
            break
        problem = "отговорът не е JSON"
        if spec:
            given = spec
            spec, foreign = ground(tool, given, material)
            try:
                _check(tool, spec, settings)
                if not foreign:
                    return spec
                # Чуждото вече е махнато. Ако и вторият опит не е по-добър, остава само казаното от човека.
                kept, problem = spec, f"в текста ги няма: {', '.join(foreign[:6])}. Махни ги"
            except DynamicUIError as exc:
                problem = (_problem(tool, given, settings) or exc.for_model()) + (f". В текста ги няма: {', '.join(foreign[:6])}" if foreign else "")
        messages = [
            *messages[:2],
            {"role": "assistant", "content": json.dumps(spec, ensure_ascii=False)[:3000] if spec else "{}"},
            {"role": "user", "content": f"Това не става: {problem}. Върни целия поправен JSON."},
        ]
    return kept


def _finish(tool: str, spec: dict[str, Any]) -> dict[str, Any]:
    """Cards and views get the two actions that always make sense: copy the facts and keep them as a draft."""
    if tool == "render_interactive_card":
        text = _facts_text(spec)
        given = [action for action in spec.get("actions") or [] if isinstance(action, dict)]
        kinds = {str(action.get("action")) for action in given}
        extra = [{"label": "Копирай", "action": "copy", "value": text}, {"label": "Запази като чернова", "action": "canvas", "value": text}]
        return {**spec, "actions": [*given, *(action for action in extra if action["action"] not in kinds)][:6]}
    return spec


def _facts_text(spec: dict[str, Any]) -> str:
    facts = [f"{fact.get('label')}: {fact.get('value')}" if fact.get("label") else str(fact.get("value")) for fact in spec.get("facts") or [] if isinstance(fact, dict)]
    return "\n".join(part for part in (str(spec.get("title") or ""), str(spec.get("subtitle") or ""), *facts, str(spec.get("body") or "")) if part)


# --------------------------------------------------------------------------- grounding

_AMOUNT = re.compile(QUANTITY, re.IGNORECASE)
_YEARS = re.compile(r"(\d{1,2})\s?(?:год|г\.)", re.IGNORECASE)


def known_numbers(material: str) -> set[float]:
    """Every number of the text, however it is written: „210 000“, „1,2 млн.“, „20 години“ also as 240 months."""
    found = {float(number) for number in evidence_numbers(material)}
    found |= {abs(read[0]) for match in _AMOUNT.finditer(material) if (read := read_number(match[0]))}
    return found | {float(match[1]) * 12 for match in _YEARS.finditer(material)}


def ground(tool: str, spec: dict[str, Any], material: str) -> tuple[dict[str, Any], list[str]]:
    """The spec without what does not stand in the text, and what that was."""
    known, words, foreign = known_numbers(material), stems(material), []

    def number_ok(value: Any) -> bool:
        read = read_number(value)
        numbers = {abs(read[0])} if read else {float(number) for number in evidence_numbers(str(value))}
        ok = all(any(abs(number - other) < 0.005 for other in known) for number in numbers)
        if not ok:
            foreign.append(str(value)[:60])
        return ok

    def fact_ok(value: Any) -> bool:
        """A fact: its numbers and most of its words come from the text."""
        if isinstance(value, (dict, list)) or not number_ok(value):
            return False
        own = {stem for stem in stems(str(value)) if not stem.isdigit()}
        if own and len(own & words) * 2 < len(own):
            foreign.append(str(value)[:60])
            return False
        return True

    if tool == "render_chart":
        return _ground_chart(spec, number_ok), foreign
    if tool == "render_table":
        return _ground_table(spec, number_ok), foreign
    if tool == "render_interactive_card":
        facts = [fact for fact in spec.get("facts") or [] if fact_ok(fact.get("value") if isinstance(fact, dict) else fact)]
        kept = {**spec, "facts": facts}
        for key in ("subtitle", "badge", "body"):
            if kept.get(key) and not fact_ok(kept[key]):
                kept.pop(key)
        kept["actions"] = [action for action in spec.get("actions") or [] if isinstance(action, dict) and number_ok(action.get("value") or "")]
        return kept, foreign
    if tool == "render_dynamic_ui":
        nodes = spec.get("layout") or spec.get("nodes") or spec.get("children") or []
        return {"title": spec.get("title"), "layout": _ground_nodes(nodes if isinstance(nodes, list) else [], number_ok, fact_ok, material)}, foreign
    if tool == "render_visual_card":
        return _ground_steps(spec, number_ok), foreign
    if tool == "render_calculator":
        return _ground_values(spec, known), foreign
    if tool == "render_map":
        return _ground_places(spec, words, foreign, number_ok), foreign
    return spec, foreign


def _ground_chart(spec: dict[str, Any], ok: Callable[[Any], bool]) -> dict[str, Any]:
    def value_ok(value: Any) -> bool:
        return value is None or ok(value)

    series = []
    for item in spec.get("series") or []:
        if not isinstance(item, dict):
            continue
        if isinstance(item.get("values"), list):
            series.append({**item, "values": [value if value_ok(value) else None for value in item["values"]]})
        elif value_ok(item.get("value", item.get("y"))):
            series.append(item)
    kept = {**spec, "series": series} if "series" in spec else dict(spec)
    if isinstance(spec.get("values"), list):
        kept["values"] = [value if value_ok(value) else None for value in spec["values"]]
    if isinstance(spec.get("points"), list):
        kept["points"] = [point for point in spec["points"] if isinstance(point, dict) and ok(point.get("x")) and ok(point.get("y"))]
    return kept


def _ground_table(spec: dict[str, Any], ok: Callable[[Any], bool]) -> dict[str, Any]:
    """A cell with a number nobody said becomes empty. The number of the row itself („1“, „2“) may stand in the first column."""
    rows = []
    for index, row in enumerate(spec.get("rows") or [], start=1):
        cells = list(row.items()) if isinstance(row, dict) else list(enumerate(row)) if isinstance(row, list) else []
        kept = [(key, value if (place == 0 and str(value).strip(" .") == str(index)) or ok(value) else "") for place, (key, value) in enumerate(cells)]
        rows.append(dict(kept) if isinstance(row, dict) else [value for _key, value in kept])
    return {**spec, "rows": [row for row in rows if any(str(value).strip() for value in (row.values() if isinstance(row, dict) else row))]}


def _ground_nodes(nodes: list[Any], number_ok: Callable[[Any], bool], fact_ok: Callable[[Any], bool], material: str) -> list[Any]:
    kept: list[Any] = []
    for node in nodes:
        if not isinstance(node, dict):
            continue
        kind = str(node.get("kind") or node.get("type") or "")
        if kind == "metric" and not fact_ok(node.get("value")):
            continue
        if kind in {"text", "badge", "callout", "button"} and not number_ok(" ".join(str(node.get(key) or "") for key in ("text", "body", "label", "value"))):
            continue
        node = dict(node)
        if node.get("hint") and not fact_ok(node["hint"]):
            node.pop("hint")
        if node.get("body") and not number_ok(node["body"]):
            node.pop("body")
        for key in ("children", "tabs", "items"):
            if not isinstance(node.get(key), list):
                continue
            if kind == "checklist":
                node[key] = [item for item in node[key] if number_ok(item.get("text") if isinstance(item, dict) else item)]
            elif key == "children":
                node[key] = _ground_nodes(node[key], number_ok, fact_ok, material)
            else:
                node[key] = [
                    {**item, "children": _ground_nodes(item.get("children") or [], number_ok, fact_ok, material)}
                    for item in node[key]
                    if isinstance(item, dict) and number_ok(item.get("body") or "")
                ]
        if f"render_{kind}" in KINDS and kind in {"chart", "table", "map", "calculator"}:
            body = node["spec"] if isinstance(node.get("spec"), dict) else {key: value for key, value in node.items() if key != "kind"}
            node = {"kind": kind, "spec": ground(f"render_{kind}", body, material)[0]}
        if kind in {"grid", "tabs", "accordion", "checklist"} and not (node.get("children") or node.get("tabs") or node.get("items")):
            continue
        if kind == "card" and not (node.get("title") or node.get("body") or node.get("children")):
            continue
        kept.append(node)
    return kept


def _ground_steps(spec: dict[str, Any], ok: Callable[[Any], bool]) -> dict[str, Any]:
    """Steps are advice, so their words are free; an amount, a percentage or a date in them has to be the person's."""

    def fine(step: Any) -> bool:
        text = str(step.get("text") if isinstance(step, dict) else step)
        return all(ok(match[0]) for match in _AMOUNT.finditer(text) if (read := read_number(match[0])) and (read[1] or read[0] >= 100))

    kept = dict(spec)
    if isinstance(spec.get("steps"), list):
        kept["steps"] = [step for step in spec["steps"] if fine(step)]
    if isinstance(spec.get("stages"), list):
        stages = [{**stage, "subtasks": [step for step in stage.get("subtasks") or stage.get("steps") or [] if fine(step)]} for stage in spec["stages"] if isinstance(stage, dict)]
        kept["stages"] = [stage for stage in stages if stage["subtasks"]]
    return kept


def _ground_values(spec: dict[str, Any], known: set[float]) -> dict[str, Any]:
    """A start value nobody said becomes empty; the card then asks for it."""

    def said(value: Any) -> bool:
        read = read_number(value)
        return read is None or any(abs(abs(read[0]) - other) < 0.005 for other in known)

    kept = dict(spec)
    if isinstance(spec.get("values"), dict):
        kept["values"] = {key: value for key, value in spec["values"].items() if said(value)}
    if isinstance(spec.get("fields"), list):
        kept["fields"] = [
            {key: value for key, value in field.items() if key not in {"value", "default"} or said(value)} if isinstance(field, dict) else field
            for field in spec["fields"]
        ]
    if str(spec.get("calculator") or "") not in READY:
        kept.pop("calculator", None)
    return kept


def _ground_places(spec: dict[str, Any], words: set[str], foreign: list[str], number_ok: Callable[[Any], bool]) -> dict[str, Any]:
    """Only places the text names. Coordinates from the memory of the model are dropped, our own file has them."""

    def said(name: Any) -> bool:
        first = str(name or "").split(",")[0]
        own = {stem for stem in stems(first) if not stem.isdigit()}
        ok = bool(own & words) if own else bool(geocode(first))
        if not ok:
            foreign.append(str(name)[:60])
        return ok

    markers = []
    for item in spec.get("markers") or spec.get("places") or []:
        row = item if isinstance(item, dict) else {"place": item}
        if said(row.get("place") or row.get("address") or row.get("title")):
            markers.append({key: value for key, value in row.items() if key not in {"lat", "lng", "lon"} and (key in {"place", "address", "title"} or number_ok(value))})
    routes = []
    for route in spec.get("routes") or []:
        stops = [stop for stop in route.get("places") or [] if isinstance(stop, str) and said(stop)] if isinstance(route, dict) else []
        if len(stops) > 1:
            routes.append({**route, "places": stops})
    return {"title": spec.get("title"), "city": spec.get("city"), "markers": markers, "routes": routes}
