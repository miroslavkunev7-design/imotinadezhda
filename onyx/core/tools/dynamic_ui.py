"""The surfaces the chat can show: a composed view, a card with actions, a form, a web app; charts, tables, maps and
calculators have files of their own next to this one.

Every payload is a JSON spec that is checked here. Text is plain text, exactly as written: the Studio draws it as text
and never as HTML. Nothing is filled in with samples: a spec without data is an error that says what is missing.
"""

from __future__ import annotations

import hashlib
import html
import re
from collections.abc import Callable
from typing import Any
from urllib.parse import urlsplit

from core.tools.calculators import SHAPE as CALCULATOR_SHAPE
from core.tools.calculators import validate_calculator
from core.tools.charts import SHAPE as CHART_SHAPE
from core.tools.charts import validate_chart
from core.tools.maps import SHAPE as MAP_SHAPE
from core.tools.maps import validate_map
from core.tools.surface_base import DynamicUIError, need_title, rows_of, safe_text
from core.tools.table_view import SHAPE as TABLE_SHAPE
from core.tools.table_view import table_csv, validate_table

__all__ = [
    "CANVAS_KINDS", "DynamicUIError", "SHAPES", "VALIDATORS", "safe_text", "table_csv", "validate_calculator", "validate_chart",
    "validate_dynamic_ui", "validate_form", "validate_interactive_card", "validate_map", "validate_table", "validate_web_app",
]

MAX_NODES = 80
MAX_DEPTH = 6
MAX_HTML = 200_000

NODE_KINDS = ("card", "grid", "tabs", "metric", "badge", "callout", "checklist", "accordion", "button", "text")
EMBEDDED = ("chart", "table", "form", "map", "calculator")
TONES = ("good", "warn", "bad", "calm")
FORM_FIELDS = ("text", "number", "email", "tel", "date", "time", "select", "textarea", "checkbox")
CANVAS_KINDS = ("markdown", "text", "code")
# Действията на бутон. „canvas“ записва чернова, „message“ праща думите в разговора.
ACTIONS = ("copy", "canvas", "message", "link")

LAYOUT_SHAPE = (
    '{"title":"Оферта","layout":[...]}, където всеки елемент е един от: text{text}, metric{label,value,hint}, badge{text,tone}, '
    "callout{text,tone}, checklist{items:[текст]}, card{title,body,children}, grid{columns,children}, tabs{tabs:[{label,children}]}, "
    "accordion{items:[{title,body}]}, button{label,action:copy|canvas|message|link,value}, chart, table, form, map, calculator{spec}; "
    'tone е good, warn, bad или calm. Пример: {"title":"Оферта","layout":[{"kind":"metric","label":"Цена","value":"210 000 €"}]}'
)
CARD_SHAPE = (
    '{"title":"Апартамент","subtitle":"Лозенец","badge":"нов","facts":[{"label":"Цена","value":"210 000 €"}],"body":"...",'
    '"actions":[{"label":"Копирай","action":"copy|canvas|message|link","value":"..."}]}'
)
FORM_SHAPE = (
    '{"title":"Запитване","fields":[{"label":"Име","kind":"text|number|email|tel|date|time|select|textarea|checkbox",'
    '"required":true,"options":["само за select"]}]}'
)
WEB_APP_SHAPE = '{"title":"Списък","html":"<main>...</main>","css":"...","js":"..."}'


def _tone(value: Any) -> str:
    tone = str(value or "calm")
    return tone if tone in TONES else "calm"


def _action(value: dict[str, Any], shape: str) -> dict[str, Any]:
    """A button does something real, or it is not a button."""
    label = safe_text(value.get("label"), 80)
    action = str(value.get("action") or value.get("kind_of_action") or "").strip().lower()
    text = safe_text(value.get("value"), 20_000 if action == "canvas" else 2000)
    if not label:
        raise DynamicUIError("бутонът има надпис", shape)
    if action not in ACTIONS:
        raise DynamicUIError(f"бутонът „{label}“ трябва да прави нещо", shape)
    if not text:
        raise DynamicUIError(f"бутонът „{label}“ няма какво да {'отвори' if action == 'link' else 'използва'}", shape)
    if action == "link" and not (urlsplit(text).scheme in {"http", "https"} and urlsplit(text).netloc):
        raise DynamicUIError("връзката започва с https://", shape)
    return {"label": label, "action": action, "value": text}


def validate_node(node: Any, depth: int = 0, seen: list[int] | None = None, settings: Any | None = None) -> dict[str, Any]:
    count = seen if seen is not None else [0]
    count[0] += 1
    if depth > MAX_DEPTH or count[0] > MAX_NODES:
        raise DynamicUIError("подредбата е твърде голяма", LAYOUT_SHAPE)
    if not isinstance(node, dict):
        raise DynamicUIError("всеки елемент е обект", LAYOUT_SHAPE)
    kind = str(node.get("kind") or node.get("type") or "")
    kind = {"interactive_table": "table"}.get(kind, kind)

    def children(value: Any) -> list[dict[str, Any]]:
        return [validate_node(child, depth + 1, count, settings) for child in value] if isinstance(value, list) else []

    if kind in EMBEDDED:
        body = node.get("spec") if isinstance(node.get("spec"), dict) else {key: value for key, value in node.items() if key != "kind"}
        spec = validate_calculator(body, settings) if kind == "calculator" else _EMBEDDED[kind](body)
        return {"kind": kind, "spec": spec}
    if kind == "button":
        return {"kind": "button", **_action(node, LAYOUT_SHAPE)}
    if kind in {"text", "badge", "callout"}:
        text = safe_text(node.get("text") or node.get("body") or node.get("label"), 80 if kind == "badge" else 4000)
        if not text:
            raise DynamicUIError("празен текст", LAYOUT_SHAPE)
        return {"kind": kind, "text": text} | ({} if kind == "text" else {"tone": _tone(node.get("tone"))})
    if kind == "metric":
        label, value = safe_text(node.get("label"), 80), safe_text(node.get("value"), 80)
        if not value:
            raise DynamicUIError(f"„{label or 'показателят'}“ няма стойност", LAYOUT_SHAPE)
        return {"kind": "metric", "label": label, "value": value, "hint": safe_text(node.get("hint"), 160)}
    if kind == "card":
        card = {"kind": "card", "title": safe_text(node.get("title"), 160), "body": safe_text(node.get("body") or node.get("text")), "children": children(node.get("children"))}
        if not (card["title"] or card["body"] or card["children"]):
            raise DynamicUIError("празна карта", LAYOUT_SHAPE)
        return card
    if kind == "grid":
        rows = rows_of(node.get("children"), "мрежата няма елементи", LAYOUT_SHAPE)
        columns = node.get("columns")
        return {"kind": "grid", "columns": max(1, min(columns, 3)) if isinstance(columns, int) else 2, "children": children(rows)}
    if kind == "tabs":
        tabs = []
        for tab in rows_of(node.get("tabs"), "разделите са празни", LAYOUT_SHAPE)[:8]:
            label = safe_text(tab.get("label") or tab.get("title"), 80) if isinstance(tab, dict) else ""
            if not label:
                raise DynamicUIError("всеки раздел има име", LAYOUT_SHAPE)
            tabs.append({"label": label, "children": children(tab.get("children"))})
        return {"kind": "tabs", "tabs": tabs}
    if kind == "checklist":
        return {"kind": "checklist", "items": _checklist(rows_of(node.get("items"), "списъкът е празен", LAYOUT_SHAPE))}
    if kind == "accordion":
        items = []
        for item in rows_of(node.get("items"), "разделите са празни", LAYOUT_SHAPE)[:20]:
            title = safe_text(item.get("title") or item.get("label"), 160) if isinstance(item, dict) else ""
            if not title:
                raise DynamicUIError("всеки раздел има заглавие", LAYOUT_SHAPE)
            items.append({"title": title, "body": safe_text(item.get("body") or item.get("text")), "children": children(item.get("children"))})
        return {"kind": "accordion", "items": items}
    raise DynamicUIError(f"непознат елемент: {kind or 'без вид'}", LAYOUT_SHAPE)


def _checklist(items: list[Any]) -> list[dict[str, Any]]:
    cleaned: list[dict[str, Any]] = []
    for item in items[:40]:
        row = item if isinstance(item, dict) else {"text": item}
        text = safe_text(row.get("text") or row.get("label"), 240)
        if not text:
            raise DynamicUIError("редът в списъка е празен", LAYOUT_SHAPE)
        cleaned.append({"id": f"item-{len(cleaned) + 1}", "text": text, "done": row.get("done") is True})
    return cleaned


def validate_dynamic_ui(payload: dict[str, Any], settings: Any | None = None) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise DynamicUIError("изгледът е обект", LAYOUT_SHAPE)
    layout = rows_of(payload.get("layout") or payload.get("nodes") or payload.get("children"), "изгледът няма съдържание", LAYOUT_SHAPE)
    count = [0]
    return {
        "type": "dynamic_ui",
        "capability": 28,
        "title": need_title(payload, "Преглед"),
        "layout": [validate_node(node, 0, count, settings) for node in layout],
    }


def validate_interactive_card(payload: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise DynamicUIError("картата е обект", CARD_SHAPE)
    facts = []
    for fact in payload.get("facts") or payload.get("items") or []:
        row = fact if isinstance(fact, dict) else {"value": fact}
        value = safe_text(row.get("value"), 240)
        if value:
            facts.append({"label": safe_text(row.get("label"), 80), "value": value})
    body = safe_text(payload.get("body") or payload.get("text"))
    if not facts and not body:
        raise DynamicUIError("картата няма факти", CARD_SHAPE)
    actions = [_action(action, CARD_SHAPE) if isinstance(action, dict) else _action({"label": action}, CARD_SHAPE) for action in payload.get("actions") or []]
    return {
        "type": "interactive_card",
        "capability": 29,
        "title": need_title(payload, "Карта"),
        "subtitle": safe_text(payload.get("subtitle"), 200),
        "badge": safe_text(payload.get("badge"), 40),
        "facts": facts[:24],
        "actions": actions[:6],
        "body": body,
    }


def validate_form(payload: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise DynamicUIError("формата е обект", FORM_SHAPE)
    fields: list[dict[str, Any]] = []
    for field in rows_of(payload.get("fields"), "формата няма полета", FORM_SHAPE)[:30]:
        row = field if isinstance(field, dict) else {"label": field}
        label = safe_text(row.get("label") or row.get("name") or row.get("id"), 80)
        if not label:
            raise DynamicUIError("всяко поле има надпис", FORM_SHAPE)
        kind = str(row.get("kind") or row.get("type") or "text").lower()
        if kind not in FORM_FIELDS:
            raise DynamicUIError(f"непознат вид поле за „{label}“", FORM_SHAPE)
        options = [safe_text(option, 80) for option in row.get("options") or [] if safe_text(option, 80)][:30]
        if kind == "select" and len(options) < 2:
            raise DynamicUIError(f"изборът „{label}“ има поне две възможности", FORM_SHAPE)
        fields.append(
            {
                "id": f"f{len(fields) + 1}",
                "label": label,
                "kind": kind,
                "required": row.get("required") is True,
                "placeholder": safe_text(row.get("placeholder"), 80),
                "options": options if kind == "select" else [],
            }
        )
    title = need_title(payload, "Форма")
    # Една и съща форма има един и същ ключ: записаните отговори се събират под нея и след презареждане.
    key = hashlib.sha256("\n".join([title, *(f"{field['label']}|{field['kind']}" for field in fields)]).encode()).hexdigest()[:16]
    return {
        "type": "form",
        "capability": 28,
        "form_key": key,
        "title": title,
        "submit_label": safe_text(payload.get("submit_label"), 40) or "Запази",
        "fields": fields,
    }


# --------------------------------------------------------------------------- web app

# Приложението няма мрежа, не вижда Студиото и не може да праща форми. Това е преди всеки друг ред на документа.
CSP = (
    "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; font-src data:; "
    "media-src data: blob:; connect-src 'none'; frame-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'"
)
# Без allow-forms браузърът спира и самото събитие „submit“, и Enter в поле не прави нищо. Пращането навън го спира form-action.
SANDBOX = "allow-scripts allow-forms"
# Грешките излизат навън само като текст. Паметта на браузъра е забранена в пясъчника, затова има заместител в паметта.
# Външна връзка и нов прозорец се спират тук: сваленият файл няма рамката на Студиото.
BRIDGE = (
    "<script>(function(){"
    "function tell(kind,text){parent.postMessage({onyx:kind,message:String(text).slice(0,400)},'*');}"
    "addEventListener('error',function(e){tell('app-error',e.message||'грешка в приложението');});"
    "addEventListener('unhandledrejection',function(e){tell('app-error',(e.reason&&e.reason.message)||e.reason||'грешка в приложението');});"
    "addEventListener('securitypolicyviolation',function(e){tell('app-blocked',e.effectiveDirective||'');});"
    "window.open=function(){tell('app-blocked','open');return null;};"
    "document.addEventListener('click',function(e){"
    "var a=e.target&&e.target.closest?e.target.closest('a[href],area[href]'):null;if(!a)return;"
    "var href=a.getAttribute('href')||'';"
    "if(/^(?:https?:|\\/\\/|javascript:)/i.test(href)||(a.target&&a.target!=='_self')){e.preventDefault();tell('app-blocked','link');}"
    "},true);"
    "function box(){var m={};return{getItem:function(k){return k in m?m[k]:null;},setItem:function(k,v){m[k]=String(v);},"
    "removeItem:function(k){delete m[k];},clear:function(){m={};},key:function(i){return Object.keys(m)[i]||null;},"
    "get length(){return Object.keys(m).length;}};}"
    "['localStorage','sessionStorage'].forEach(function(n){try{window[n].length;}catch(e){"
    "Object.defineProperty(window,n,{value:box(),configurable:true});}});"
    "})();</script>"
)
_OUTSIDE = re.compile(
    r"(?:"
    r"\b(?:window|self|globalThis|frames|this)\s*(?:\.\s*|\[\s*['\"])(?:parent|top|opener)\b"
    r"|\b(?:parent|top|opener)\s*(?:\.|\[)"
    r"|\bwindow\s*\.\s*open\s*\("
    r"|(?<![\w.$])open\s*\("
    r"|\b(?:document\s*\.\s*)?location\s*(?:\.\s*(?:href|assign|replace)\b|\s*=)"
    r"|\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|Worker|SharedWorker|importScripts)\b"
    r"|\bnavigator\s*\.\s*sendBeacon\b"
    r"|\bimport\s*\("
    r")",
    re.IGNORECASE,
)
_CLOSING = re.compile(r"</(script|style)", re.IGNORECASE)
_META_CSP = re.compile(r"<meta[^>]+http-equiv[^>]*>", re.IGNORECASE)
_OUTSIDE_SOURCE = re.compile(
    r"""<(?:script|link|img|iframe|video|audio|source|object|embed|track|image|use|input)\b[^>]*?\b"""
    r"""(?:src|href|data|poster|srcset|xlink:href)\s*=\s*["']?(?:https?:)?//""",
    re.IGNORECASE,
)
_OUTSIDE_CSS = re.compile(r"@import|url\(\s*['\"]?(?:https?:)?//", re.IGNORECASE)
_OUTSIDE_LINK = re.compile(
    r"""\b(?:href|src|action|formaction|ping)\s*=\s*["']?\s*(?:javascript:|(?:https?:)?//)""",
    re.IGNORECASE,
)
_HANDLER = re.compile(r"""\son\w+\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))""", re.IGNORECASE)


def validate_web_app(payload: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise DynamicUIError("приложението е обект", WEB_APP_SHAPE)
    markup = str(payload.get("document") or payload.get("html") or "").strip()
    css, js = str(payload.get("css") or ""), str(payload.get("js") or payload.get("javascript") or "")
    if not markup and not js.strip():
        raise DynamicUIError("липсва кодът на приложението", WEB_APP_SHAPE)
    if len(markup) + len(css) + len(js) > MAX_HTML:
        raise DynamicUIError("приложението е твърде голямо", WEB_APP_SHAPE)
    if _cut(markup):
        raise DynamicUIError("кодът е прекъснат преди края. Напиши го цял и по-кратко", WEB_APP_SHAPE)
    handlers = "\n".join(part for match in _HANDLER.findall(markup) for part in match if part)
    scripts = "\n".join([js, handlers, *re.findall(r"<script\b[^>]*>([\s\S]*?)</script", markup, re.IGNORECASE)])
    if _OUTSIDE.search(scripts):
        raise DynamicUIError("приложението не може да излиза извън своята рамка", WEB_APP_SHAPE)
    # Политиката и base на модела се махат при сглобяването; проверката гледа това, което остава.
    scanned = re.sub(r"<base\b[^>]*>", "", _META_CSP.sub("", markup), flags=re.IGNORECASE)
    if _OUTSIDE_SOURCE.search(scanned) or _OUTSIDE_CSS.search(css) or _OUTSIDE_CSS.search(scanned) or _OUTSIDE_LINK.search(scanned):
        raise DynamicUIError("приложението не може да тегли нищо от интернет: стилът, скриптът и картинките са вътре в него", WEB_APP_SHAPE)
    title = need_title(payload, "Приложение")
    return {
        "type": "web_app",
        "capability": 34,
        "title": title,
        "html": markup,
        "css": css,
        "js": js,
        "document": wrap_web_app(markup, css, js, title),
        "sandbox": SANDBOX,
    }


def _cut(markup: str) -> bool:
    """The answer of the model ended in the middle: a script or a style without its end, or a page without its end."""
    text = markup.lower()
    if any(len(re.findall(rf"<{tag}\b", text)) > text.count(f"</{tag}") for tag in ("script", "style")):
        return True
    return bool(re.search(r"<(?:html|body)\b", text)) and "</body" not in text and "</html" not in text


def wrap_web_app(markup: str, css: str, js: str, title: str) -> str:
    """One document whose first line in the head is the policy. A page the model wrote whole is taken apart and rebuilt the
    same way, so nothing in it can stand before the policy."""
    head, body, attributes = "", markup, ""
    if re.search(r"<(?:!doctype|html|head|body)\b", markup, re.IGNORECASE):
        found = re.search(r"<head\b[^>]*>([\s\S]*?)</head\s*>", markup, re.IGNORECASE)
        head = found[1] if found else ""
        rest = markup[found.end() :] if found else re.sub(r"<!doctype[^>]*>|</?html[^>]*>", "", markup, flags=re.IGNORECASE)
        opened = re.search(r"<body\b([^>]*)>", rest, re.IGNORECASE)
        attributes = opened[1] if opened else ""
        body = re.sub(r"</?(?:html|body)\b[^>]*>", "", rest[opened.end() :] if opened else rest, flags=re.IGNORECASE)
    head = re.sub(r"<title\b[^>]*>[\s\S]*?</title\s*>|<base\b[^>]*>", "", _META_CSP.sub("", head), flags=re.IGNORECASE)
    style = (
        "html,body{margin:0;font-family:system-ui,sans-serif;background:#0d1016;color:#e8ecf4}"
        "body{padding:12px}*{box-sizing:border-box}"
        "img,video,svg,canvas,table,pre{max-width:100%}"
        "input,button,select,textarea{font:inherit;max-width:100%;min-height:44px}"
        "label{display:inline-block;margin:8px 8px 4px 0}"
    )
    script = f"<script>{_CLOSING.sub(r'<\\/\1', js)}</script>" if js.strip() else ""
    return (
        f'<!DOCTYPE html><html lang="bg"><head><meta http-equiv="Content-Security-Policy" content="{CSP}"><meta charset="utf-8">'
        f'<meta name="viewport" content="width=device-width, initial-scale=1"><title>{html.escape(title)}</title>'
        f"{BRIDGE}<style>{style}</style>{head}<style>{_CLOSING.sub(r'<\\/\1', css)}</style></head>"
        f"<body{attributes}>{_META_CSP.sub('', body)}{script}</body></html>"
    )


_EMBEDDED: dict[str, Callable[[dict[str, Any]], dict[str, Any]]] = {
    "chart": validate_chart,
    "table": validate_table,
    "form": validate_form,
    "map": validate_map,
}
# Инструмент → проверката на спецификацията му и какво приема тя.
VALIDATORS: dict[str, Callable[..., dict[str, Any]]] = {
    "render_dynamic_ui": validate_dynamic_ui,
    "render_interactive_card": validate_interactive_card,
    "render_calculator": validate_calculator,
    "render_chart": validate_chart,
    "render_form": validate_form,
    "render_table": validate_table,
    "render_map": validate_map,
    "generate_web_app": validate_web_app,
}
SHAPES = {
    "render_dynamic_ui": LAYOUT_SHAPE,
    "render_interactive_card": CARD_SHAPE,
    "render_calculator": CALCULATOR_SHAPE,
    "render_chart": CHART_SHAPE,
    "render_form": FORM_SHAPE,
    "render_table": TABLE_SHAPE,
    "render_map": MAP_SHAPE,
    "generate_web_app": WEB_APP_SHAPE,
}
