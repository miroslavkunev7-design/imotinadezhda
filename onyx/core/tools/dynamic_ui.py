"""Local Module 5 surfaces: generative UI, cards, charts, forms, tables, maps, web apps.

Every payload is a JSON spec. Text is stripped of tags. Nothing here talks to a paid API.
"""

from __future__ import annotations

import html
import re
from typing import Any
from uuid import uuid4

MAX_TEXT = 4000
MAX_NODES = 80
MAX_DEPTH = 6
MAX_ROWS = 200
MAX_COLS = 24
MAX_MARKERS = 80
MAX_HTML = 80_000

NODE_KINDS = (
    "card",
    "grid",
    "tabs",
    "metric",
    "badge",
    "callout",
    "checklist",
    "accordion",
    "button",
    "text",
)
TONES = ("good", "warn", "bad", "calm")
CHART_KINDS = ("bar", "line", "donut")
FORM_FIELDS = ("text", "number", "email", "select", "textarea", "checkbox")
CANVAS_KINDS = ("markdown", "text", "code")

_TAG = re.compile(r"<[^>]*>")
_UNSAFE = re.compile(
    r"(javascript:|vbscript:|data:text/html|on\w+\s*=|<\s*script|<\s*iframe|<\s*object|<\s*embed|"
    r"<\s*link|<\s*meta|expression\s*\(|@import)",
    re.IGNORECASE,
)
_PARENT = re.compile(r"\b(window\s*\.\s*)?(parent|top|opener)\b|document\s*\.\s*cookie", re.IGNORECASE)


class DynamicUIError(ValueError):
    pass


def safe_text(value: Any, limit: int = MAX_TEXT) -> str:
    raw = html.unescape(str(value if value is not None else "")).replace("\x00", "")
    if _UNSAFE.search(raw) or "dangerouslysetinnerhtml" in raw.lower():
        raise DynamicUIError("текстът съдържа небезопасен HTML или скрипт")
    text = _TAG.sub("", raw)
    return text.strip()[:limit]


def _need_title(payload: dict[str, Any], fallback: str) -> str:
    title = safe_text(payload.get("title") or fallback, 160)
    if not title:
        raise DynamicUIError("липсва title")
    return title


def _tone(value: Any) -> str:
    tone = str(value or "calm")
    return tone if tone in TONES else "calm"


def validate_node(node: Any, depth: int = 0, seen: list[int] | None = None) -> dict[str, Any]:
    if depth > MAX_DEPTH:
        raise DynamicUIError("подредбата е твърде дълбока")
    if not isinstance(node, dict):
        raise DynamicUIError("всеки елемент е обект")
    count = seen if seen is not None else [0]
    count[0] += 1
    if count[0] > MAX_NODES:
        raise DynamicUIError("подредбата има твърде много елементи")
    kind = str(node.get("kind") or node.get("type") or "")
    if kind not in NODE_KINDS:
        raise DynamicUIError(f"непознат елемент: {kind or 'празен'}")
    blob = str(node).lower()
    if "dangerouslysetinnerhtml" in blob or "<script" in blob:
        raise DynamicUIError("суров HTML не се приема")

    if kind == "text":
        return {"kind": "text", "text": safe_text(node.get("text") or node.get("body") or "")}
    if kind == "badge":
        return {"kind": "badge", "text": safe_text(node.get("text") or node.get("label") or "", 80), "tone": _tone(node.get("tone"))}
    if kind == "metric":
        return {
            "kind": "metric",
            "label": safe_text(node.get("label") or "", 80),
            "value": safe_text(node.get("value") or "", 80),
            "hint": safe_text(node.get("hint") or "", 160),
        }
    if kind == "callout":
        return {"kind": "callout", "text": safe_text(node.get("text") or node.get("body") or ""), "tone": _tone(node.get("tone"))}
    if kind == "button":
        action = str(node.get("action") or "none")
        if action not in {"none", "copy", "canvas"}:
            action = "none"
        return {"kind": "button", "label": safe_text(node.get("label") or "Действие", 80), "action": action, "value": safe_text(node.get("value") or "", 400)}
    if kind == "card":
        children = node.get("children") if isinstance(node.get("children"), list) else []
        return {
            "kind": "card",
            "title": safe_text(node.get("title") or "", 160),
            "body": safe_text(node.get("body") or node.get("text") or ""),
            "children": [validate_node(child, depth + 1, count) for child in children],
        }
    if kind == "grid":
        children = node.get("children")
        if not isinstance(children, list) or not children:
            raise DynamicUIError("grid изисква children")
        columns = int(node.get("columns") or 2)
        return {
            "kind": "grid",
            "columns": max(1, min(columns, 3)),
            "children": [validate_node(child, depth + 1, count) for child in children],
        }
    if kind == "tabs":
        tabs = node.get("tabs")
        if not isinstance(tabs, list) or not tabs:
            raise DynamicUIError("tabs изисква tabs")
        cleaned = []
        for tab in tabs[:8]:
            if not isinstance(tab, dict):
                raise DynamicUIError("всеки таб е обект")
            kids = tab.get("children") if isinstance(tab.get("children"), list) else []
            cleaned.append(
                {
                    "label": safe_text(tab.get("label") or tab.get("title") or "Таб", 80),
                    "children": [validate_node(child, depth + 1, count) for child in kids],
                }
            )
        return {"kind": "tabs", "tabs": cleaned}
    if kind == "checklist":
        items = node.get("items")
        if not isinstance(items, list) or not items:
            raise DynamicUIError("checklist изисква items")
        cleaned = []
        for index, item in enumerate(items[:40]):
            if isinstance(item, str):
                cleaned.append({"id": f"item-{index}", "text": safe_text(item, 240), "done": False})
            elif isinstance(item, dict):
                cleaned.append(
                    {
                        "id": safe_text(item.get("id") or f"item-{index}", 40) or f"item-{index}",
                        "text": safe_text(item.get("text") or item.get("label") or "", 240),
                        "done": bool(item.get("done")),
                    }
                )
            else:
                raise DynamicUIError("елементът в checklist е текст или обект")
        return {"kind": "checklist", "items": cleaned}
    if kind == "accordion":
        items = node.get("items")
        if not isinstance(items, list) or not items:
            raise DynamicUIError("accordion изисква items")
        cleaned = []
        for item in items[:20]:
            if not isinstance(item, dict):
                raise DynamicUIError("accordion item е обект")
            kids = item.get("children") if isinstance(item.get("children"), list) else []
            cleaned.append(
                {
                    "title": safe_text(item.get("title") or "Раздел", 160),
                    "body": safe_text(item.get("body") or item.get("text") or ""),
                    "children": [validate_node(child, depth + 1, count) for child in kids],
                }
            )
        return {"kind": "accordion", "items": cleaned}
    raise DynamicUIError("непознат елемент")


def validate_dynamic_ui(payload: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise DynamicUIError("спецификацията е JSON обект")
    layout = payload.get("layout") or payload.get("nodes") or payload.get("children")
    if not isinstance(layout, list) or not layout:
        raise DynamicUIError("dynamic UI изисква layout")
    return {
        "type": "dynamic_ui",
        "capability": 28,
        "title": _need_title(payload, "Динамичен изглед"),
        "layout": [validate_node(node) for node in layout],
    }


def sample_dynamic_ui(topic: str = "имот") -> dict[str, Any]:
    subject = safe_text(topic, 80) or "имот"
    return validate_dynamic_ui(
        {
            "title": f"Преглед: {subject}",
            "layout": [
                {"kind": "callout", "tone": "calm", "text": f"Локален изглед за {subject}. Без външни API."},
                {
                    "kind": "grid",
                    "columns": 2,
                    "children": [
                        {"kind": "metric", "label": "Оферти", "value": "12", "hint": "активни"},
                        {"kind": "metric", "label": "Средна цена", "value": "185 000 €"},
                    ],
                },
                {
                    "kind": "tabs",
                    "tabs": [
                        {
                            "label": "Обобщение",
                            "children": [
                                {"kind": "badge", "text": "София", "tone": "good"},
                                {"kind": "text", "text": "Подбрани обяви за преглед в Студиото."},
                            ],
                        },
                        {
                            "label": "Стъпки",
                            "children": [
                                {
                                    "kind": "checklist",
                                    "items": [
                                        {"id": "s1", "text": "Прегледай картата", "done": False},
                                        {"id": "s2", "text": "Сравни цените", "done": False},
                                    ],
                                }
                            ],
                        },
                    ],
                },
                {
                    "kind": "accordion",
                    "items": [{"title": "Бележки", "body": "Данните остават на този сървър."}],
                },
                {"kind": "button", "label": "Копирай заглавието", "action": "copy", "value": subject},
            ],
        }
    )


def validate_interactive_card(payload: dict[str, Any]) -> dict[str, Any]:
    facts = payload.get("facts") or payload.get("items") or []
    if not isinstance(facts, list):
        raise DynamicUIError("interactive card изисква facts")
    cleaned = []
    for fact in facts[:16]:
        if isinstance(fact, dict):
            cleaned.append({"label": safe_text(fact.get("label") or "", 80), "value": safe_text(fact.get("value") or "", 160)})
        else:
            cleaned.append({"label": "", "value": safe_text(fact, 160)})
    actions = []
    for action in payload.get("actions") or []:
        if isinstance(action, dict):
            actions.append({"label": safe_text(action.get("label") or "Отвори", 80), "value": safe_text(action.get("value") or "", 200)})
        else:
            actions.append({"label": safe_text(action, 80), "value": ""})
    return {
        "type": "interactive_card",
        "capability": 29,
        "title": _need_title(payload, "Карта"),
        "subtitle": safe_text(payload.get("subtitle") or "", 200),
        "badge": safe_text(payload.get("badge") or "", 40),
        "facts": cleaned,
        "actions": actions[:6],
        "body": safe_text(payload.get("body") or payload.get("text") or ""),
    }


def sample_interactive_card(topic: str = "имот") -> dict[str, Any]:
    subject = safe_text(topic, 80) or "имот"
    return validate_interactive_card(
        {
            "title": subject,
            "subtitle": "Интерактивна карта в чата",
            "badge": "обява",
            "facts": [
                {"label": "Град", "value": "София"},
                {"label": "Цена", "value": "189 000 €"},
                {"label": "Площ", "value": "78 м²"},
            ],
            "actions": [{"label": "Запази в Canvas", "value": subject}],
            "body": "Картата е локална и може да се отвори отново от разговора.",
        }
    )


def validate_chart(payload: dict[str, Any]) -> dict[str, Any]:
    kind = str(payload.get("chart") or payload.get("chart_type") or payload.get("kind") or "bar")
    if kind not in CHART_KINDS:
        raise DynamicUIError("графиката е bar, line или donut")
    series = payload.get("series") or payload.get("slices") or payload.get("items")
    if not isinstance(series, list) or not series:
        raise DynamicUIError("графиката изисква series")
    cleaned = []
    for item in series[:24]:
        if not isinstance(item, dict):
            raise DynamicUIError("всяка точка е обект")
        try:
            value = float(item.get("value") or 0)
        except (TypeError, ValueError) as exc:
            raise DynamicUIError("стойността трябва да е число") from exc
        cleaned.append(
            {
                "label": safe_text(item.get("label") or "", 80),
                "value": value,
                "color": _color(item.get("color")),
            }
        )
    return {
        "type": "chart",
        "capability": 30,
        "title": _need_title(payload, "Графика"),
        "chart": kind,
        "series": cleaned,
    }


def sample_chart(topic: str = "цени") -> dict[str, Any]:
    return validate_chart(
        {
            "title": f"Графика: {safe_text(topic, 80) or 'цени'}",
            "chart": "bar",
            "series": [
                {"label": "Център", "value": 240, "color": "#8aa4ff"},
                {"label": "Лозенец", "value": 210, "color": "#6ee7b7"},
                {"label": "Младост", "value": 150, "color": "#fbbf24"},
                {"label": "Люлин", "value": 120, "color": "#fb7185"},
            ],
        }
    )


def validate_form(payload: dict[str, Any]) -> dict[str, Any]:
    fields = payload.get("fields")
    if not isinstance(fields, list) or not fields:
        raise DynamicUIError("формата изисква fields")
    cleaned = []
    for index, field in enumerate(fields[:20]):
        if not isinstance(field, dict):
            raise DynamicUIError("всяко поле е обект")
        kind = str(field.get("kind") or field.get("type") or "text")
        if kind not in FORM_FIELDS:
            raise DynamicUIError("непознат тип поле")
        options = [safe_text(option, 80) for option in (field.get("options") or []) if str(option).strip()][:20]
        if kind == "select" and not options:
            raise DynamicUIError("select изисква options")
        cleaned.append(
            {
                "id": safe_text(field.get("id") or f"field-{index}", 40) or f"field-{index}",
                "label": safe_text(field.get("label") or f"Поле {index + 1}", 80),
                "kind": kind,
                "required": bool(field.get("required")),
                "placeholder": safe_text(field.get("placeholder") or "", 80),
                "options": options,
            }
        )
    return {
        "type": "form",
        "capability": 31,
        "title": _need_title(payload, "Форма"),
        "submit_label": safe_text(payload.get("submit_label") or "Изпрати", 40),
        "fields": cleaned,
    }


def sample_form(topic: str = "запитване") -> dict[str, Any]:
    return validate_form(
        {
            "title": f"Форма: {safe_text(topic, 80) or 'запитване'}",
            "fields": [
                {"id": "name", "label": "Име", "kind": "text", "required": True, "placeholder": "Иван"},
                {"id": "phone", "label": "Телефон", "kind": "text", "placeholder": "08…"},
                {"id": "city", "label": "Град", "kind": "select", "options": ["София", "Пловдив", "Варна", "Бургас"]},
                {"id": "note", "label": "Бележка", "kind": "textarea"},
            ],
        }
    )


def validate_table(payload: dict[str, Any]) -> dict[str, Any]:
    columns = payload.get("columns")
    rows = payload.get("rows")
    if not isinstance(columns, list) or not columns:
        raise DynamicUIError("таблицата изисква columns")
    if not isinstance(rows, list):
        raise DynamicUIError("таблицата изисква rows")
    cleaned_cols = []
    keys: list[str] = []
    for index, column in enumerate(columns[:MAX_COLS]):
        if isinstance(column, str):
            key = f"c{index}"
            cleaned_cols.append({"key": key, "label": safe_text(column, 80), "sortable": True, "filterable": True})
            keys.append(key)
        elif isinstance(column, dict):
            key = safe_text(column.get("key") or column.get("id") or f"c{index}", 40) or f"c{index}"
            cleaned_cols.append(
                {
                    "key": key,
                    "label": safe_text(column.get("label") or column.get("title") or key, 80),
                    "sortable": column.get("sortable") is not False,
                    "filterable": column.get("filterable") is not False,
                }
            )
            keys.append(key)
        else:
            raise DynamicUIError("колоната е текст или обект")
    cleaned_rows = []
    for row in rows[:MAX_ROWS]:
        if isinstance(row, dict):
            cleaned_rows.append({key: _cell(row.get(key)) for key in keys})
        elif isinstance(row, list):
            cleaned_rows.append({keys[i]: _cell(row[i] if i < len(row) else "") for i in range(len(keys))})
        else:
            raise DynamicUIError("редът е обект или списък")
    return {
        "type": "interactive_table",
        "capability": 32,
        "title": _need_title(payload, "Таблица"),
        "columns": cleaned_cols,
        "rows": cleaned_rows,
        "csv": True,
    }


def sample_table(topic: str = "имоти") -> dict[str, Any]:
    return validate_table(
        {
            "title": f"Таблица: {safe_text(topic, 80) or 'имоти'}",
            "columns": [
                {"key": "city", "label": "Град"},
                {"key": "kind", "label": "Тип"},
                {"key": "area", "label": "Площ м²"},
                {"key": "price", "label": "Цена €"},
            ],
            "rows": [
                {"city": "София", "kind": "апартамент", "area": 78, "price": 189000},
                {"city": "Пловдив", "kind": "къща", "area": 140, "price": 165000},
                {"city": "Варна", "kind": "апартамент", "area": 62, "price": 142000},
                {"city": "Бургас", "kind": "студио", "area": 41, "price": 89000},
            ],
        }
    )


def table_csv(payload: dict[str, Any]) -> str:
    table = validate_table(payload)
    headers = [column["label"] for column in table["columns"]]
    keys = [column["key"] for column in table["columns"]]
    lines = [",".join(_csv_cell(header) for header in headers)]
    for row in table["rows"]:
        lines.append(",".join(_csv_cell(row.get(key, "")) for key in keys))
    return "\n".join(lines) + "\n"


def _coord(value: Any, kind: str) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError) as exc:
        raise DynamicUIError(f"{kind} трябва да е число") from exc
    if kind == "lat" and not -90 <= number <= 90:
        raise DynamicUIError("ширината е между -90 и 90")
    if kind == "lng" and not -180 <= number <= 180:
        raise DynamicUIError("дължината е между -180 и 180")
    return number


def validate_map(payload: dict[str, Any]) -> dict[str, Any]:
    markers_in = payload.get("markers") or []
    if not isinstance(markers_in, list):
        raise DynamicUIError("markers е списък")
    markers = []
    for marker in markers_in[:MAX_MARKERS]:
        if not isinstance(marker, dict):
            raise DynamicUIError("маркерът е обект")
        markers.append(
            {
                "lat": _coord(marker.get("lat"), "lat"),
                "lng": _coord(marker.get("lng") if marker.get("lng") is not None else marker.get("lon"), "lng"),
                "title": safe_text(marker.get("title") or marker.get("label") or "Точка", 120),
                "popup": safe_text(marker.get("popup") or marker.get("text") or "", 400),
            }
        )
    lines = []
    for line in payload.get("polylines") or payload.get("routes") or []:
        points_in = line.get("points") if isinstance(line, dict) else line
        if not isinstance(points_in, list) or len(points_in) < 2:
            raise DynamicUIError("маршрутът има поне две точки")
        points = []
        for point in points_in[:80]:
            if isinstance(point, dict):
                points.append([_coord(point.get("lat"), "lat"), _coord(point.get("lng") if point.get("lng") is not None else point.get("lon"), "lng")])
            elif isinstance(point, (list, tuple)) and len(point) >= 2:
                points.append([_coord(point[0], "lat"), _coord(point[1], "lng")])
            else:
                raise DynamicUIError("точката е [lat, lng]")
        color = _color(line.get("color") if isinstance(line, dict) else None)
        lines.append({"points": points, "color": color, "label": safe_text((line.get("label") if isinstance(line, dict) else "") or "", 80)})
    center = payload.get("center")
    if isinstance(center, (list, tuple)) and len(center) >= 2:
        center_pair = [_coord(center[0], "lat"), _coord(center[1], "lng")]
    elif markers:
        center_pair = [markers[0]["lat"], markers[0]["lng"]]
    else:
        center_pair = [42.6977, 23.3219]
    bounds = payload.get("bounds")
    cleaned_bounds = None
    if isinstance(bounds, (list, tuple)) and len(bounds) == 2:
        south_west, north_east = bounds
        cleaned_bounds = [
            [_coord(south_west[0], "lat"), _coord(south_west[1], "lng")],
            [_coord(north_east[0], "lat"), _coord(north_east[1], "lng")],
        ]
    elif markers:
        lats = [item["lat"] for item in markers]
        lngs = [item["lng"] for item in markers]
        cleaned_bounds = [[min(lats), min(lngs)], [max(lats), max(lngs)]]
    zoom = int(payload.get("zoom") or 12)
    return {
        "type": "map",
        "capability": 33,
        "title": _need_title(payload, "Карта"),
        "center": center_pair,
        "zoom": max(3, min(zoom, 18)),
        "markers": markers,
        "polylines": lines,
        "bounds": cleaned_bounds,
        "tiles": "openstreetmap",
        "offline_fallback": True,
    }


def sample_map(topic: str = "София") -> dict[str, Any]:
    return validate_map(
        {
            "title": f"Карта: {safe_text(topic, 80) or 'София'}",
            "center": [42.6977, 23.3219],
            "zoom": 12,
            "markers": [
                {"lat": 42.6977, "lng": 23.3219, "title": "Център", "popup": "София център"},
                {"lat": 42.6880, "lng": 23.3180, "title": "Лозенец", "popup": "Жилищен район"},
                {"lat": 42.6500, "lng": 23.3790, "title": "Младост", "popup": "Обяви наблизо"},
            ],
            "polylines": [
                {
                    "label": "Център → Младост",
                    "color": "#8aa4ff",
                    "points": [[42.6977, 23.3219], [42.6880, 23.3400], [42.6500, 23.3790]],
                }
            ],
        }
    )


def validate_web_app(payload: dict[str, Any]) -> dict[str, Any]:
    html_src = str(payload.get("html") or "")
    css = str(payload.get("css") or "")
    js = str(payload.get("js") or payload.get("javascript") or "")
    if not html_src and not payload.get("document"):
        raise DynamicUIError("web app изисква html")
    if payload.get("document"):
        html_src = str(payload.get("document") or html_src)
    if len(html_src) + len(css) + len(js) > MAX_HTML:
        raise DynamicUIError("приложението е твърде голямо")
    for blob in (html_src, css, js):
        if _PARENT.search(blob):
            raise DynamicUIError("кодът не може да пипа parent, top или бисквитки")
        if re.search(r"allow-same-origin", blob, re.IGNORECASE):
            raise DynamicUIError("sandbox не приема allow-same-origin")
    document = wrap_web_app(html_src, css, js, _need_title(payload, "Уеб приложение"))
    return {
        "type": "web_app",
        "capability": 34,
        "title": _need_title(payload, "Уеб приложение"),
        "html": html_src,
        "css": css,
        "js": js,
        "document": document,
        "sandbox": "allow-scripts",
        "allow_same_origin": False,
    }


def wrap_web_app(html_src: str, css: str, js: str, title: str) -> str:
    if "<html" in html_src.lower():
        document = html_src
        if css and "</head>" in document.lower():
            document = re.sub(r"</head>", f"<style>{css}</style></head>", document, count=1, flags=re.IGNORECASE)
        if js:
            document = document + f"<script>{js}</script>"
        return document
    return (
        "<!DOCTYPE html><html lang='bg'><head><meta charset='utf-8'>"
        "<meta name='viewport' content='width=device-width, initial-scale=1'>"
        f"<title>{html.escape(title)}</title><style>"
        "html,body{margin:0;padding:12px;font-family:system-ui,sans-serif;background:#0d1016;color:#e8ecf4;}"
        f"{css}</style></head><body>{html_src}<script>{js}</script></body></html>"
    )


def sample_web_app(topic: str = "калкулатор") -> dict[str, Any]:
    return validate_web_app(
        {
            "title": safe_text(topic, 80) or "Калкулатор",
            "html": (
                "<main><h1>Лихвен калкулатор</h1>"
                "<label>Сума <input id='sum' type='number' value='100000'></label>"
                "<label>Лихва % <input id='rate' type='number' value='3.5'></label>"
                "<button id='go' type='button'>Сметни</button>"
                "<p id='out'>Натисни Сметни.</p></main>"
            ),
            "css": "label,button,input{display:block;width:100%;min-height:44px;margin:8px 0;font-size:16px}"
            "button{background:#8aa4ff;color:#07080b;border:0;border-radius:12px}",
            "js": (
                "document.getElementById('go').onclick=function(){"
                "var s=Number(document.getElementById('sum').value)||0;"
                "var r=Number(document.getElementById('rate').value)||0;"
                "document.getElementById('out').textContent='Годишна лихва: '+(s*r/100).toFixed(2)+' €';};"
            ),
        }
    )


def _cell(value: Any) -> str | int | float:
    if isinstance(value, bool):
        return "да" if value else "не"
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return value
    return safe_text(value, 240)


def _csv_cell(value: Any) -> str:
    text = str(value).replace('"', '""')
    if any(char in text for char in ",\"\n"):
        return f'"{text}"'
    return text


def _color(value: Any) -> str:
    text = str(value or "#8aa4ff")
    if re.fullmatch(r"#?[0-9a-fA-F]{3,8}", text):
        return text if text.startswith("#") else f"#{text}"
    return "#8aa4ff"


def new_id() -> str:
    return str(uuid4())
