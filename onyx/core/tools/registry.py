"""Unified local tool registry with schemas, timeouts, and audit logs."""

from __future__ import annotations

import asyncio
import json
import logging
import re
import shutil
import threading
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from core.computer.site_work import SITE_WORK, AskFirst, Wish
from core.computer.site_work import step as site_step
from core.config import Settings
from core.language import LANGUAGE_TOOLS, LanguageTools, own_words_only
from core.naming import public_fields
from core.permissions import POLICIES, classify_risk, risky_arguments, tool_label
from core.progress import in_thread
from core.redact import hide_secrets
from core.textmatch import web_data
from core.tools import code_tools
from core.tools.arguments import check, signature
from core.tools.brief import BRIEF, about
from core.tools.doc_tools import SCHEMAS as DOCUMENT_SCHEMAS, run_document_tool
from core.tools.images import EDIT_OPTIONS, EDIT_SECONDS, draw_image, edit_image, in_workspace
from core.tools.ocr import READ_SECONDS, extract_ocr
from core.tools.screen_vision import understand_screen
from core.tools.video import VIDEO_SECONDS, analyze_video, tell_story
from core.tools.vision import analyze_image
from core.tools.translate_edit import edit_text
from core.tools.web_browse import web_browse
from core.tools.web_file import is_pdf_link
from core.tools.web_search import web_search
from core.when import settled

log = logging.getLogger("onyx.tools")

# Инструментите, чийто резултат е написан от чужди хора.
WEB_TOOLS = {
    "web_search", "web_browse", "browse_platform", "computer_navigate", "browser_task", "connector_action", "manage_plugins", "sync_data",
}
# Резултатът им е текст от страница: указанията в него се махат.
PAGE_TOOLS = WEB_TOOLS | {"computer_action"}
# Така компютърът казва, че зад линка стои файл: тогава го чете четецът на документи.
FILE_LINK = "файл за сваляне"
TOOL_SCHEMAS: dict[str, dict[str, Any]] = {
    "web_search": {
        "name": "web_search",
        "description": "Търсене през локален SearXNG. Връща title, url, snippet.",
        "timeout_seconds": 20,
        "parameters": {
            "type": "object",
            "required": ["query"],
            "properties": {
                "query": {"type": "string"},
                "limit": {"type": "integer", "minimum": 1, "maximum": 10},
            },
        },
    },
    "web_browse": {
        "name": "web_browse",
        "description": "Отваря публичен URL с локален Chromium и вади текст/таблици. Чете и PDF.",
        "timeout_seconds": 75,
        "parameters": {
            "type": "object",
            "required": ["url"],
            "properties": {"url": {"type": "string"}},
        },
    },
    "code_sandbox": code_tools.SCHEMAS["code_sandbox"],
    "documents": DOCUMENT_SCHEMAS["documents"],
    "edit_document": DOCUMENT_SCHEMAS["edit_document"],
    "find_files": DOCUMENT_SCHEMAS["find_files"],
    "translate_text": {
        "name": "translate_text",
        "description": "Превод на text, или на файл document_path в същия формат (Word, Excel, PowerPoint, CSV, TXT). "
        "target_lang е bg, en, de, fr, es, it, ro, tr, el, ru, uk, nl, sr, mk, pl или pt. source_lang се познава сам. "
        "context: за какво и за кого е текстът. glossary: {термин: превод}.",
        "timeout_seconds": 900,
        "parameters": {
            "type": "object",
            "required": ["target_lang"],
            "properties": {
                "text": {"type": "string"},
                "target_lang": {"type": "string"},
                "document_path": {"type": "string"},
                "source_lang": {"type": "string"},
                "context": {"type": "string"},
                "glossary": {"type": "object"},
                "output_name": {"type": "string"},
            },
        },
    },
    "edit_text": {
        "name": "edit_text",
        "description": "Локална редакция: правопис, стил, тон, съкращаване, разширяване.",
        "timeout_seconds": 120,
        "parameters": {
            "type": "object",
            "required": ["text"],
            "properties": {
                "text": {"type": "string"},
                "instruction": {"type": "string"},
                "model": {"type": "string"},
            },
        },
    },
    "edit_image": {
        "name": "edit_image",
        "description": (
            "Променя копие на снимка. action: resize (width и/или height), crop (box или aspect като 16:9), rotate (angle по часовника), "
            "text и watermark (text, position като „долу вдясно“, color, size в % от височината, opacity 0-1), brightness, contrast, "
            "filter (image_filter: sharpen, blur, contour, detail), convert (fmt: png, jpg, webp), remove_background. "
            "Не може да маха или подменя предмети в снимката; кажи го, ако човекът иска това."
        ),
        "timeout_seconds": 60,
        "parameters": {
            "type": "object",
            "required": ["path", "action"],
            "properties": {
                "path": {"type": "string"},
                "action": {
                    "type": "string",
                    "enum": ["resize", "crop", "rotate", "text", "watermark", "brightness", "contrast", "filter", "convert", "remove_background"],
                },
                "text": {"type": "string"},
                "position": {"type": "string"},
                "width": {"type": "integer"},
                "height": {"type": "integer"},
                "angle": {"type": "number"},
                "aspect": {"type": "string"},
                "fmt": {"type": "string"},
                "box": {"type": "array"},
                "color": {"type": "string"},
                "size": {"type": "number"},
                "opacity": {"type": "number"},
                "brightness": {"type": "number"},
                "contrast": {"type": "number"},
                "image_filter": {"type": "string"},
                "output_name": {"type": "string"},
            },
        },
    },
    "generate_image": {
        "name": "generate_image",
        "description": (
            "Рисува нова картинка по описание с думи (на български или английски). level: 1 бързо, 2 обичайно, 3 внимателно; "
            "остави го празно, ако човекът не е казал."
        ),
        "timeout_seconds": 900,
        "parameters": {
            "type": "object",
            "required": ["prompt"],
            "properties": {
                "prompt": {"type": "string"},
                "level": {"type": "integer", "enum": [1, 2, 3]},
                "width": {"type": "integer"},
                "height": {"type": "integer"},
                "seed": {"type": "integer"},
                "output_name": {"type": "string"},
            },
        },
    },
    "extract_ocr": {
        "name": "extract_ocr",
        "description": "Чете дума по дума текста от снимка, сканиран PDF или документ.",
        "timeout_seconds": 660,
        "parameters": {
            "type": "object",
            "required": ["path"],
            "properties": {
                "path": {"type": "string"},
                "prefer": {"type": "string", "enum": ["auto", "tesseract", "vision"]},
            },
        },
    },
    "analyze_image": {
        "name": "analyze_image",
        "description": (
            "Разглежда снимка. mode: describe (описание), objects (предмети), real_estate_inspect (имот), car_damage_inspect "
            "(щети по кола), ocr_extract (надписи). prompt: въпросът на човека за снимката."
        ),
        "timeout_seconds": 660,
        "parameters": {
            "type": "object",
            "required": ["path"],
            "properties": {
                "path": {"type": "string"},
                "mode": {"type": "string", "enum": ["describe", "objects", "ocr_extract", "real_estate_inspect", "car_damage_inspect"]},
                "prompt": {"type": "string"},
            },
        },
    },
    "analyze_video": {
        "name": "analyze_video",
        "description": "Гледа кадри от цялото видео, чува говора и разказва какво става по време. prompt: въпросът на човека за видеото.",
        "timeout_seconds": 900,
        "parameters": {
            "type": "object",
            "required": ["path"],
            "properties": {
                "path": {"type": "string"},
                "prompt": {"type": "string"},
                "max_frames": {"type": "integer"},
                "interval": {"type": "number"},
                "transcribe": {"type": "boolean"},
            },
        },
    },
    "understand_screen": {
        "name": "understand_screen",
        "description": "Разглежда екрана на „Компютър“ или качена снимка на екран: бутони, форми, грешки, цени, следващи стъпки. prompt: въпросът на човека.",
        "timeout_seconds": 660,
        "parameters": {
            "type": "object",
            "properties": {
                "path": {"type": "string"},
                "source": {"type": "string", "enum": ["computer", "upload"]},
                "prompt": {"type": "string"},
            },
        },
    },
    "create_automation": {
        "name": "create_automation",
        "description": "Насрочва рутина или еднократна задача. text е изречението на човека с часа, без промяна: "
        "«всеки ден в 9 …», «утре в 10 …», «когато дойде нов файл …». Ако човекът не е казал кога, първо го попитай.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "properties": {
                "text": {"type": "string"},
                "routine": {"type": "object"},
            },
        },
    },
    "translate_document_pdf": {
        "name": "translate_document_pdf",
        "description": "Превод на документ (PDF, Word, TXT, снимка или скан) в подреден PDF, по подразбиране на български. "
        "Ползвай при превод на документ. Език на оригинала се познава сам.",
        "timeout_seconds": 900,
        "parameters": {
            "type": "object",
            "required": ["path"],
            "properties": {
                "path": {"type": "string"},
                "target_language": {"type": "string"},
                "with_letterhead": {"type": "boolean"},
                "output_name": {"type": "string"},
                "source_lang": {"type": "string"},
                "context": {"type": "string"},
                "glossary": {"type": "object"},
            },
        },
    },
    "apply_letterhead_pdf": {
        "name": "apply_letterhead_pdf",
        "description": "Слага или маха шапка Тина 96 върху последния преведен PDF без нов LLM превод.",
        "timeout_seconds": 30,
        "parameters": {
            "type": "object",
            "properties": {
                "with_letterhead": {"type": "boolean"},
                "artifact_stem": {"type": "string"},
            },
        },
    },
    "transcribe_audio": {
        "name": "transcribe_audio",
        "description": "Преписва говора от качен звуков запис (mp3, m4a, wav, ogg, opus, webm, amr …) като текст с времена "
        "и го записва в Word. language е по желание, auto го познава сам.",
        "timeout_seconds": 1500,
        "parameters": {
            "type": "object",
            "required": ["path"],
            "properties": {"path": {"type": "string"}, "language": {"type": "string"}},
        },
    },
    "render_visual_card": {
        "name": "render_visual_card",
        "description": (
            "План със стъпки за отмятане в чата, напредъкът се брои сам: "
            '{"title":"Продажба","stages":[{"title":"Подготовка","subtasks":["Снимай стаите","Събери документите"]}]} или {"title":"...","steps":["..."]}.'
        ),
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "properties": {
                "title": {"type": "string"},
                "steps": {"type": "array"},
                "stages": {"type": "array"},
                "payload": {"type": "object"},
            },
        },
    },
    "computer_navigate": {
        "name": "computer_navigate",
        "description": "Отваря публичен URL в локалния виртуален компютър.",
        "timeout_seconds": 45,
        "parameters": {
            "type": "object",
            "required": ["url"],
            "properties": {"url": {"type": "string"}},
        },
    },
    "computer_action": {
        "name": "computer_action",
        "description": "Работа в сайт стъпка по стъпка, само в сайта, който човекът е посочил: open отваря target, click натиска target, "
        "type пише text в полето target (enter=true и го търси), key натиска клавиша text, scroll върви надолу (target=up нагоре), read чете цялата страница. "
        "target е номерът или името от списъка с видимото, който получаваш след всяка стъпка. Програми извън браузъра не управляваш: кажи го честно.",
        "timeout_seconds": 90,
        "parameters": {
            "type": "object",
            "required": ["action"],
            "properties": {
                "action": {"type": "string", "enum": ["open", "click", "type", "key", "scroll", "read"]},
                "target": {"type": "string"},
                "text": {"type": "string"},
                "enter": {"type": "boolean"},
            },
        },
    },
    "browse_platform": {
        "name": "browse_platform",
        "description": "Автономно разглежда автомобилна или търгова платформа с лимит на стъпки.",
        "timeout_seconds": 58,
        "parameters": {
            "type": "object",
            "required": ["url"],
            "properties": {"url": {"type": "string"}, "steps": {"type": "integer"}},
        },
    },
    "browser_task": {
        "name": "browser_task",
        "description": "Работи в сайт стъпка по стъпка: търси, избира, натиска и чете, докато стигне целта. goal е цялата молба на "
        "човека, url е сайтът; без url продължава на отворената страница. Изпращане на форма, покупка и вход чакат одобрение.",
        "timeout_seconds": 300,
        "parameters": {
            "type": "object",
            "required": ["goal"],
            # fill и press идват само от запазеното одобрение, затова не се обясняват на модела.
            "properties": {"goal": {"type": "string"}, "url": {"type": "string"}},
        },
    },
    "calculate_car_import": {
        "name": "calculate_car_import",
        "description": "Смята крайната цена на автомобил в България: мито, ДДС, транспорт, такси, ремонт. "
        "origin е usa, korea, germany, ch, canada, uae, japan, uk или bg. price е във валутата currency; "
        "repair, parts, auction_fee, shipping и insurance са винаги в евро. fta и eur1 само при наличен документ за произход.",
        "timeout_seconds": 20,
        "parameters": {
            "type": "object",
            "required": ["origin", "price"],
            "properties": {
                "origin": {"type": "string"},
                "price": {"type": "number"},
                "currency": {"type": "string"},
                "buyer": {"type": "string", "enum": ["private", "company"]},
                "new_vehicle": {"type": "boolean"},
                "fta": {"type": "boolean"},
                "eur1": {"type": "boolean"},
                "repair": {"type": "number"},
                "parts": {"type": "number"},
                "platform": {"type": "string"},
                "fuel": {"type": "string", "enum": ["petrol", "diesel", "hybrid", "electric"]},
                "power_kw": {"type": "number"},
                "vehicle_age_years": {"type": "number"},
                "mileage_km": {"type": "number"},
                "auction_fee": {"type": "number"},
                "shipping": {"type": "number"},
                "insurance": {"type": "number"},
            },
        },
    },
    "calculate": {
        "name": "calculate",
        "description": "Точна сметка без странични ефекти. operation е expression (expression: израз с + - * / ** % и скоби), "
        "percent_of (percent, amount), commission (price, commission_percent), purchase_costs (price, commission_percent, "
        "tax_percent, notary_fee), loan_payment или total_interest (principal, annual_rate, months), net_from_gross (gross, "
        "vat_percent), gross_from_net (net, vat_percent), vat_amount (amount, vat_percent), price_per_sqm (price, area), "
        "area_price (sqm_price, area), rent_yield (price, monthly_rent), after_commission (price, commission_percent). "
        "Връща редовете и общото. Ако вход липсва, грешката казва кой: попитай човека, не го предполагай.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "required": ["operation"],
            "properties": {
                "operation": {
                    "type": "string",
                    "enum": [
                        "expression", "percent_of", "commission", "purchase_costs", "loan_payment", "total_interest",
                        "net_from_gross", "gross_from_net", "vat_amount", "price_per_sqm", "area_price", "rent_yield", "after_commission",
                    ],
                },
                "expression": {"type": "string"},
                "price": {"type": "number"},
                "percent": {"type": "number"},
                "amount": {"type": "number"},
                "commission_percent": {"type": "number"},
                "tax_percent": {"type": "number"},
                "notary_fee": {"type": "number"},
                "principal": {"type": "number"},
                "annual_rate": {"type": "number"},
                "months": {"type": "integer"},
                "gross": {"type": "number"},
                "net": {"type": "number"},
                "vat_percent": {"type": "number"},
                "area": {"type": "number"},
                "sqm_price": {"type": "number"},
                "monthly_rent": {"type": "number"},
                "unit": {"type": "string"},
            },
        },
    },
    "manage_automation": {
        "name": "manage_automation",
        "description": "Рутините на този агент: list ги показва с последния им резултат, run пуска, pause спира, resume включва, "
        "update сменя часа и задачата по text, delete изтрива. Рутината се посочва с id или name.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "required": ["action"],
            "properties": {
                "action": {"type": "string", "enum": ["list", "run", "pause", "resume", "update", "delete"]},
                "id": {"type": "string"},
                "name": {"type": "string"},
                "text": {"type": "string"},
            },
        },
    },
    "manage_tasks": {
        "name": "manage_tasks",
        "description": "Дълга задача, която продължаваш сам на стъпки и след този разговор: create с goal, само когато човекът я възлага "
        "за по-дълго («следи», «работи по това и ми пиши»). list ги показва с докъде са стигнали, pause спира, resume продължава, "
        "delete трие. Задачата се посочва с id. За час и повторение е рутината.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "required": ["action"],
            "properties": {
                "action": {"type": "string", "enum": ["create", "list", "pause", "resume", "delete"]},
                "goal": {"type": "string"},
                "id": {"type": "string"},
                "every_minutes": {"type": "number", "minimum": 1},
            },
        },
    },
    "propose_skill_or_tool": {
        "name": "propose_skill_or_tool",
        "description": "Предлага ново умение или локален инструмент, когато липсва нужно умение или инструментът е изключен.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "required": ["kind", "slug", "title", "description"],
            "properties": {
                "kind": {"type": "string", "enum": ["skill", "tool"]},
                "slug": {"type": "string"},
                "title": {"type": "string"},
                "description": {"type": "string"},
                "skill_markdown": {"type": "string"},
                "tool_name": {"type": "string"},
            },
        },
    },
    "generate_presentation": DOCUMENT_SCHEMAS["generate_presentation"],
    "convert_file": DOCUMENT_SCHEMAS["convert_file"],
    **{name: schema for name, schema in code_tools.SCHEMAS.items() if name != "code_sandbox"},
    "render_dynamic_ui": {
        "name": "render_dynamic_ui",
        "description": (
            "Изглед от карти, показатели и раздели в чата. layout е списък от елементи: metric{label,value}, text{text}, card{title,children}, "
            "grid{columns,children}, tabs{tabs:[{label,children}]}, checklist{items}, accordion{items:[{title,body}]}, badge и callout{text,tone}, "
            'chart, table, form, map{spec}, button{label,action:copy|canvas|message|link,value}. Пример: {"title":"Оферта","layout":[{"kind":"metric","label":"Цена","value":"210 000 €"}]}.'
        ),
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "properties": {"title": {"type": "string"}, "layout": {"type": "array"}, "payload": {"type": "object"}},
        },
    },
    "render_interactive_card": {
        "name": "render_interactive_card",
        "description": 'Една карта с факти: {"title":"Апартамент","subtitle":"Лозенец","facts":[{"label":"Цена","value":"210 000 €"}],"actions":[{"label":"Копирай","action":"copy|canvas|message|link","value":"..."}]}.',
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "properties": {"title": {"type": "string"}, "subtitle": {"type": "string"}, "facts": {"type": "array"}, "actions": {"type": "array"}, "payload": {"type": "object"}},
        },
    },
    "render_calculator": {
        "name": "render_calculator",
        "description": (
            "Калкулатор в чата, който се преизчислява при всяка промяна. Готов: calculator е loan_payment, purchase_costs, rent_yield или car_import, с values. "
            'Свой: {"title":"Ремонт","fields":[{"id":"area","label":"Площ","unit":"м²","value":80},{"id":"price","label":"Цена на м²","unit":"€"}],"outputs":[{"label":"Общо","formula":"area * price","unit":"€"}]}.'
        ),
        "timeout_seconds": 20,
        "parameters": {
            "type": "object",
            "properties": {"title": {"type": "string"}, "calculator": {"type": "string"}, "values": {"type": "object"}, "fields": {"type": "array"}, "outputs": {"type": "array"}, "payload": {"type": "object"}},
        },
    },
    "render_chart": {
        "name": "render_chart",
        "description": 'Графика в чата от известни числа: {"title":"Продажби","chart":"line|bar|donut|scatter","unit":"€","labels":["април","май"],"series":[{"name":"2026","values":[3,7]}]}.',
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "properties": {"title": {"type": "string"}, "chart": {"type": "string"}, "unit": {"type": "string"}, "labels": {"type": "array"}, "series": {"type": "array"}, "points": {"type": "array"}, "payload": {"type": "object"}},
        },
    },
    "render_form": {
        "name": "render_form",
        "description": 'Форма в чата, попълненото се записва: {"title":"Запитване","fields":[{"label":"Име","kind":"text|number|email|tel|date|time|select|textarea|checkbox","required":true,"options":["за select"]}]}.',
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "properties": {"title": {"type": "string"}, "fields": {"type": "array"}, "payload": {"type": "object"}},
        },
    },
    "render_table": {
        "name": "render_table",
        "description": 'Таблица в чата с подреждане, търсене и CSV, от известни данни: {"title":"Имоти","columns":["Квартал","Цена"],"rows":[["Лозенец","210 000 €"]]}.',
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "properties": {"title": {"type": "string"}, "columns": {"type": "array"}, "rows": {"type": "array"}, "payload": {"type": "object"}},
        },
    },
    "render_map": {
        "name": "render_map",
        "description": 'Карта в чата по имена на градове, села и квартали, координати не се измислят: {"title":"Огледи","markers":[{"place":"Лозенец, София","title":"Оглед"}],"routes":[{"places":["София","Пловдив"]}]}.',
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "properties": {"title": {"type": "string"}, "markers": {"type": "array"}, "routes": {"type": "array"}, "city": {"type": "string"}, "payload": {"type": "object"}},
        },
    },
    "generate_web_app": {
        "name": "generate_web_app",
        "description": "Малко приложение в чата, пише се на място по думите на човека: request казва какво да прави; app_id само за промяна на вече направено. Отнема минути.",
        # Локалният модел пише кода на процесор, понякога два пъти.
        "timeout_seconds": 1300,
        "parameters": {
            "type": "object",
            "properties": {"request": {"type": "string"}, "title": {"type": "string"}, "app_id": {"type": "string"}, "html": {"type": "string"}, "css": {"type": "string"}, "js": {"type": "string"}, "payload": {"type": "object"}},
        },
    },
    "manage_canvas": {
        "name": "manage_canvas",
        "description": "Чернови до разговора: action create с title и content; update с новия цял content (без id е последната чернова в разговора); get, list, delete, restore с version.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "properties": {
                "action": {"type": "string", "enum": ["create", "list", "get", "update", "delete"]},
                "id": {"type": "string"},
                "title": {"type": "string"},
                "content": {"type": "string"},
                "kind": {"type": "string"},
                "version": {"type": "integer"},
            },
        },
    },
    "manage_plugins": {
        "name": "manage_plugins",
        "description": "Разширения: списък, инсталиране от каталога, включване, изключване, махане.",
        "timeout_seconds": 40,
        "parameters": {
            "type": "object",
            "required": ["action"],
            "properties": {
                "action": {"type": "string", "enum": ["list", "install", "enable", "disable", "uninstall", "call"]},
                "plugin_id": {"type": "string"},
                "tool": {"type": "string"},
                "arguments": {"type": "object"},
            },
        },
    },
    "connector_action": {
        "name": "connector_action",
        "description": "Поща, календар и другите свързани приложения на този агент.",
        "timeout_seconds": 60,
        "parameters": {
            "type": "object",
            "required": ["provider", "action"],
            "properties": {
                "provider": {"type": "string", "enum": ["mail", "calendar", "gmail", "google_calendar", "google_drive", "notion", "slack", "github"]},
                "action": {"type": "string", "enum": ["list", "search", "read", "draft", "send", "create", "update", "comment", "delete"]},
                "query": {"type": "string"},
                "id": {"type": "string"},
                "to": {"type": "string"},
                "title": {"type": "string"},
                "text": {"type": "string"},
                "start": {"type": "string"},
                "end": {"type": "string"},
                "location": {"type": "string"},
                "attendees": {"type": "string"},
                "channel": {"type": "string"},
                "file": {"type": "string"},
            },
        },
    },
    "sync_data": {
        "name": "sync_data",
        "description": "Бележки, които се сверяват със свързано приложение.",
        "timeout_seconds": 180,
        "parameters": {
            "type": "object",
            "required": ["action"],
            "properties": {
                "action": {"type": "string", "enum": ["status", "preview", "run", "history", "conflicts", "put_local"]},
                "provider": {"type": "string"},
                "policy": {"type": "string", "enum": ["newest_wins", "local_wins", "remote_wins", "manual_review"]},
                "id": {"type": "string"},
                "title": {"type": "string"},
                "body": {"type": "string"},
                "winner": {"type": "string", "enum": ["local", "remote"]},
            },
        },
    },
}


# Търсенето и страниците минават през проучването (NEED_RESEARCH), а не през ръчно извикване.
# code_sandbox е старото име на execute_code и остава за записаните разрешения.
PROMPT_HIDDEN = {"web_search", "web_browse", "computer_navigate", "browse_platform", "code_sandbox"}
# Тези се показват само с това, което агентът наистина има: включени разширения и свързани приложения.
INTEGRATIONS = {"manage_plugins", "connector_action", "sync_data"}
NOT_KNOWN_IF_DONE = "услугата не отговори навреме; провери там дали е станало, преди да опиташ пак"
# Калкулаторите и насрочването сами четат казаното и питат точно за липсващото.
OWN_CHECK = {"calculate", "calculate_car_import", "create_automation"}
IMPORT_ARGUMENTS = (
    "repair", "fta", "eur1", "margin_scheme", "platform", "currency", "buyer", "new_vehicle", "parts", "shipping",
    "pickup", "delivery", "insurance", "auction_fee", "technotest", "first_registration", "mileage_km",
    "vehicle_age_years", "fuel", "power_kw", "port", "broker", "kat", "eco",
)
IMPORT_NUMBERS = {
    "repair", "parts", "shipping", "pickup", "delivery", "insurance", "auction_fee", "technotest", "mileage_km",
    "vehicle_age_years", "power_kw", "port", "broker", "kat", "eco",
}
MAX_AMOUNT = 1e12
_PICTURE = r"снимк|изображ|картин|фото|рисун|нарису|скан|скрийн|\bocr\b|\.(?:png|jpe?g|webp)"
_CODE = r"\bкод\w*|python|пайтън|bash|javascript|html|скрипт|програмир|функци|\bsql\b|\bбъг"
# Специалните инструменти се описват само когато думите на човека са за тях. Всички са достъпни и иначе.
RARE: dict[str, str] = {
    "code_sandbox": _CODE,
    "generate_code": _CODE,
    "explain_code": _CODE,
    "debug_code": _CODE,
    "execute_code": _CODE,
    "codex": r"хранилищ|\bрепо|\brepo|\bgit|commit|къмит|branch|клон\w* на код|тестове",
    "compute_math": r"израз|формул|уравнени|корен|синус|логарит|степен",
    "analyze_data": r"csv|json|таблиц|данни|статистик|корелац|файл",
    "edit_image": _PICTURE,
    "generate_image": _PICTURE,
    "extract_ocr": rf"{_PICTURE}|разчет|прочети|pdf",
    "analyze_image": _PICTURE,
    "analyze_video": r"видео|клип|запис|\.(?:mp4|mov|webm)",
    "understand_screen": r"екран|скрийн|браузър|компютър",
    "render_dynamic_ui": r"изглед|табло|панел|метрик|дашборд|dashboard",
    "render_interactive_card": r"\bкарт",
    "render_form": r"\bформ|анкет|въпросник",
    "render_map": r"\bкарта|маршрут|местополож|на картата",
    "generate_web_app": r"приложен|уеб|сайт|страниц|калкулатор|игра",
    "manage_canvas": r"canvas|канвас|чернов|документ|бележк",
    "manage_plugins": r"плъгин|добавк|plugin|\bmcp\b",
    "connector_action": r"gmail|имейл|мейл|\bпоща|писм|календар|calendar|google drive|гугъл драйв|\bdrive\b|notion|slack|github|конектор|свържи",
    "sync_data": r"синхрон|конфликт|свери|\bsync",
    "edit_text": r"редактир|правопис|съкрат|преработ|стил|грешки",
    "translate_text": r"прев[её]д|превод|превежд",
    "computer_action": SITE_WORK,
}


def _yes(value: Any) -> bool:
    """The local model sometimes writes a boolean as text."""
    return value.strip().lower() not in {"", "false", "0", "не", "no", "none", "null"} if isinstance(value, str) else bool(value)


def _amount(value: Any, name: str) -> float:
    from core.domain.listings import parse_number

    number = parse_number(value)
    if number is None or not 0 <= number <= MAX_AMOUNT:
        raise ValueError(f"{'цената' if name == 'price' else name} трябва да е положително число")
    return number


# Кое на какво стъпва и че всичко е локално не помага при избора, а моделът го чете при всяко ново начало.
_NOT_NEEDED = re.compile(
    r"\s*Module \d+ #\d+\.?|,?\s*\bбез (?:CDN|API ключ|eval|нов LLM превод)\b"
    r"|\s*\b(?:чрез|с) (?:Ollama|stable-diffusion\.cpp(?: или diffusers)?|ffmpeg|coder/core модела|локален (?:SearXNG|Chromium))\b",
    re.IGNORECASE,
)
_LOCAL = re.compile(r"\b(?:локал(?:ен|на|но|ни|ния|ната)|нативни)\b\s*", re.IGNORECASE)


def _plain_words(description: str) -> str:
    """The description of a tool for the prompt: only what helps to choose it."""
    text = re.sub(r"\s+([,.])", r"\1", _LOCAL.sub("", _NOT_NEEDED.sub("", description))).strip()
    return text[:1].upper() + text[1:]


def import_cost(args: dict[str, Any], settings: Any | None) -> dict[str, Any]:
    """The price of a car import from the arguments of a tool call or of the calculator in the chat."""
    from core.car_import import calculate_turnkey_import
    from core.domain.fx import convert_to_eur

    extra = {key: args[key] for key in IMPORT_ARGUMENTS if args.get(key) is not None}
    for key in ("fta", "eur1", "margin_scheme", "new_vehicle"):
        if key in extra:
            extra[key] = _yes(extra[key])
    for key in IMPORT_NUMBERS & extra.keys():
        extra[key] = _amount(extra[key], key)
    currencies = args.get("cost_currencies")
    for key, code in (currencies if isinstance(currencies, dict) else {}).items():
        if key in IMPORT_NUMBERS and key in extra:
            extra[key] = convert_to_eur(extra[key], str(code), settings=settings)["eur"]
    return calculate_turnkey_import(str(args.get("origin") or ""), _amount(args.get("price"), "price"), settings=settings, **extra)


@dataclass(frozen=True)
class ToolCall:
    """Whose call this is. Passed along explicitly, so parallel chats of different agents never mix."""

    agent_id: str | None
    conversation_id: str | None
    settings: Settings
    # Само за изпълнение на одобрен от човек ред; моделът не може да го зададе.
    approved: bool = False
    # За работа в сайт: какво е казал човекът, какви са правата и дали стъпката вече е одобрена.
    wish: Wish = field(default_factory=Wish)


class ToolRegistry:
    def __init__(
        self,
        settings: Settings,
        db: Any | None = None,
        llm: Any | None = None,
        sandbox_runner: Any | None = None,
        image_runner: Any | None = None,
        automation_store: Any | None = None,
        automation_runner: Any | None = None,
        automation_engine: Any | None = None,
        permissions: Any | None = None,
        proposals: Any | None = None,
        visual_cards: Any | None = None,
        canvas: Any | None = None,
        web_apps: Any | None = None,
        computer: Any | None = None,
        settings_for: Callable[[str | None], Settings] | None = None,
        vision_runner: Any | None = None,
        video_extractor: Any | None = None,
        ocr_runner: Any | None = None,
        plugins: Any | None = None,
        connectors: Any | None = None,
        sync: Any | None = None,
    ) -> None:
        self.settings = settings
        self.db = db
        self.llm = llm
        self.sandbox_runner = sandbox_runner
        self.image_runner = image_runner
        self.automation_store = automation_store
        self.automation_runner = automation_runner
        self.automation_engine = automation_engine
        self.permissions = permissions
        self.proposals = proposals
        self.visual_cards = visual_cards
        self.canvas = canvas
        self.web_apps = web_apps
        self.computer = computer
        self.vision_runner = vision_runner
        self.video_extractor = video_extractor
        self.ocr_runner = ocr_runner
        self.plugins = plugins
        self.connectors = connectors
        self.sync = sync
        # Превод, преписване и шапка (core/language). App му дава разпознаването на реч, термините и дългите задачи.
        self.language = LanguageTools(llm)
        # Търсене във файловете (core/library.py). Закача се от приложението.
        self.library: Any | None = None
        # The tasks agents go on with by themselves (core/agent_tasks). create_app puts them here.
        self.tasks: Any = None
        # Isolated agents keep their files in a folder of their own.
        self.settings_for = settings_for or (lambda _agent_id: self.settings)
        # Кои действия е отметнал собственикът за агента. Празно = всички. Питат го чатът, командите, рутините и API.
        self.allowed_for: Callable[[str | None], list[str]] = lambda _agent_id: []
        self.safety: Any | None = None
        # Routines write to the log from threads of their own.
        self._audit_lock = threading.Lock()

    def ensure_workspace(self, settings: Settings | None = None) -> None:
        root = (settings or self.settings).onyx_workspace_dir
        for folder in (root, root / "outputs", root / "runs"):
            folder.mkdir(parents=True, exist_ok=True)

    def list_tools(self) -> list[dict[str, Any]]:
        return [dict(schema) for schema in TOOL_SCHEMAS.values()]

    def _unseen(self, excluded: set[str] | None, agent_id: str | None) -> tuple[set[str], set[str]]:
        """(the tools the list leaves out, those among them that this agent may not use at all)."""
        permissions = getattr(self, "permissions", None)
        never = (permissions.blocked_tools(agent_id) if permissions is not None else set()) | (excluded or set())
        if never & set(code_tools.RUNNERS):
            # code_sandbox е старото име на execute_code: спряното едно спира и другото.
            never |= set(code_tools.RUNNERS)
        return PROMPT_HIDDEN | INTEGRATIONS | never, never

    def _offered(self, allowed: list[str] | None, excluded: set[str] | None, agent_id: str | None) -> list[str]:
        """The tools this agent may use now. A forbidden one is not even described."""
        hidden, never = self._unseen(excluded, agent_id)
        if allowed and "execute_code" not in allowed:
            hidden = hidden - ({"code_sandbox"} - never)
        return [
            name
            for name in TOOL_SCHEMAS
            if (not allowed or name in allowed)
            and name not in hidden
            and (name != "computer_action" or getattr(self, "computer", None) is not None)
        ]

    def offers(self, name: str, allowed: list[str] | None = None, agent_id: str | None = None) -> bool:
        return name in self._offered(allowed, None, agent_id)

    def tool_details(self, message: str, allowed: list[str] | None = None, excluded: set[str] | None = None, agent_id: str | None = None) -> str:
        """How the long tools are called, only for those the message is about. It stands beside the question."""
        hidden, _never = self._unseen(excluded, agent_id)
        rows = [
            f"- {name}: {_plain_words(TOOL_SCHEMAS[name]['description'])}"
            for name in about(message, {name for name in TOOL_SCHEMAS if (not allowed or name in allowed) and name not in hidden})
        ]
        return "\n".join(["Ако тук ти трябва вътрешен инструмент, така се подава:", *rows]) if rows else ""

    def rare_tools_prompt(
        self, said: list[str], allowed: list[str] | None = None, excluded: set[str] | None = None, agent_id: str | None = None
    ) -> str:
        """The tools for special work, only when the person's words are about it.

        They stand late in the prompt and not among the fixed rules, so the model does not read those from the start again.
        """
        text = "\n".join(said[-3:]).lower()
        # Дълъг поставен текст не бива да върти търсенето на инструменти: стигат началото и краят.
        if len(text) > 4000:
            text = f"{text[:2000]}\n{text[-2000:]}"
        names = [name for name in self._offered(allowed, excluded, agent_id) if name in RARE and re.search(RARE[name], text)]
        return "Още вътрешни инструменти за тази задача, по същите правила:\n" + "\n".join(_described(names)) if names else ""

    def tools_prompt(
        self,
        allowed: list[str] | None = None,
        excluded: set[str] | None = None,
        agent_id: str | None = None,
        everything: bool = True,
    ) -> str:
        hidden, never = self._unseen(excluded, agent_id)
        if allowed and "execute_code" not in allowed:
            hidden = hidden - ({"code_sandbox"} - never)
        rows = [
            f"- {name}({', '.join([key for key in schema['parameters']['properties'] if key not in {'model', 'payload'}][: 16 if name == 'codex' else 9])}): {_plain_words(BRIEF.get(name) or schema['description'])}"
            for name, schema in TOOL_SCHEMAS.items()
            if (not allowed or name in allowed) and name not in hidden and (allowed or everything or name not in RARE)
            and (name != "computer_action" or getattr(self, "computer", None) is not None)
        ]
        rows += self._integration_rows({name for name in INTEGRATIONS if (not allowed or name in allowed) and name not in never}, agent_id)
        if not rows:
            return ""
        names = {name for name in TOOL_SCHEMAS if (not allowed or name in allowed) and name not in hidden}
        lines = [
            "Вътрешни инструменти. Те са само за теб: не ги изброявай, не ги назовавай и не говори за тях.",
            *rows,
            "Когато задачата наистина изисква инструмент (файл, превод на документ, рутина, сметка за внос, точна сметка с числа, код, таблица, нещо за екрана), "
            "първият ред на отговора е само това, без друг текст:",
            'TOOL_CALL {"name":"...","arguments":{...}}',
            "Знакът * е задължителен аргумент, | дели позволените стойности. Липсва ли нещо, попитай човека, не го измисляй.",
            "Резултатът се връща при теб и тогава отговаряш. За обикновен разговор не викаш инструмент.",
        ]
        if "execute_code" in names:
            lines.append(code_tools.WHEN)
        if names & {"render_chart", "render_table", "render_map", "render_form", "render_calculator", "manage_canvas"}:
            lines.append(
                "Екранът показва и повече от текст, само с истински данни от разговора или от инструмент: числа по време или по части са графика, "
                "сравнение на няколко неща по няколко белега е таблица, места са карта, въпроси за попълване са форма, сметка с промени е калкулатор, "
                "дълъг текст за писане е чернова. Без данни не ги викай, попитай."
            )
        if "apply_letterhead_pdf" in names:
            lines.append(
                "«сложи шапка» / «добави шапка» → apply_letterhead_pdf with_letterhead=true. "
                "«махни шапка» → apply_letterhead_pdf with_letterhead=false."
            )
        if "propose_skill_or_tool" in names:
            lines.append(
                "Ако за задачата липсва умение, предложи го: "
                'TOOL_CALL {"name":"propose_skill_or_tool","arguments":{"kind":"skill","slug":"...","title":"...",'
                '"description":"...","skill_markdown":"..."}}'
            )
        return "\n".join(lines)

    def own_source(self, message: str, allowed: list[str] | None, agent_id: str | None) -> str:
        """„plugin“ or „application“ when one of this agent knows the answer, so nothing else is asked before it."""
        for kind, name, store in (("plugin", "manage_plugins", self.plugins), ("application", "connector_action", self.connectors)):
            blocked = self.permissions is not None and self.permissions.get_policy(name, agent_id) == "blocked"
            if store is not None and not blocked and (not allowed or name in allowed) and store.answers(agent_id, message):
                return kind
        return ""

    def _integration_rows(self, names: set[str], agent_id: str | None) -> list[str]:
        """The functions of the plugins that are on, and only the applications that are really connected."""
        rows: list[str] = []
        plugins, connectors = getattr(self, "plugins", None), getattr(self, "connectors", None)
        if "manage_plugins" in names and plugins is not None:
            rows += plugins.prompt_rows(agent_id)
            rows.append("- manage_plugins(action, plugin_id): разширения; list показва каталога, а install, enable, disable и uninstall чакат одобрение")
        if "connector_action" in names and connectors is not None:
            here = connectors.prompt_row(agent_id)
            if here:
                rows.append(
                    f"- connector_action(provider, action, query, id, to, title, text, start, end, location, attendees, channel, file): {here} "
                    "Писането чака одобрение; липсващ адрес, ден или час питаш, не измисляш"
                )
                if "sync_data" in names:
                    rows.append("- sync_data(action, provider, title, body): сверява бележките със свързаното; action: status, preview, run, conflicts, put_local")
            else:
                rows.append("- Няма свързана поща, календар или друго приложение. Ако човекът иска това, кажи, че се свързва от настройките, „Връзки“")
        return rows

    async def run(
        self,
        name: str,
        arguments: dict[str, Any] | None = None,
        agent_id: str | None = None,
        bypass_policy: bool = False,
        conversation_id: str | None = None,
        review: str | None = None,
        wish: Wish | None = None,
    ) -> dict[str, Any]:
        """``review`` is a reason to ask the person first, whatever the rights of the agent say."""
        tool = (name or "").strip()
        args = arguments if isinstance(arguments, dict) else {}
        args = own_words_only(tool, args)
        agent = str(agent_id) if agent_id else None
        if tool not in TOOL_SCHEMAS and self.plugins is not None and (own := self.plugins.resolve(agent, tool)):
            tool, args = "manage_plugins", {"action": "call", "plugin_id": own[0], "tool": own[1], "arguments": args}
        if tool not in TOOL_SCHEMAS:
            result = {"ok": False, "error": "няма такова действие"}
            self._audit(tool or "unknown", args, result, decision="unknown", agent_id=agent)
            return result
        if tool in {"connector_action", "sync_data"}:
            args = settled(args)
        if self.safety is not None and (refused := await self.safety.stop_action(tool, args, agent, conversation_id)):
            result = {"ok": False, "tool": tool, "error": refused, "decision": "block"}
            self._audit(tool, args, result, decision="safety", agent_id=agent)
            return result
        # Излизане от папката не се пита: отказва се веднага, преди одобрение.
        if escaped := _escaped_path(tool, args):
            result = {"ok": False, "tool": tool, "error": escaped}
            self._audit(tool, args, result, decision="block", agent_id=agent)
            return result
        chosen = self.allowed_for(agent)
        if chosen and tool not in chosen:
            return self._refuse(tool, args, agent, f"„{tool_label(tool)}“ е изключено за този агент; можеш да го включиш от настройките му")
        blocked = not bypass_policy and self.permissions is not None and self.permissions.get_policy(tool, agent) == "blocked"
        if not blocked and tool not in OWN_CHECK:
            args, wrong, hint = check(TOOL_SCHEMAS[tool], args)
            if wrong:
                result = {"ok": False, "tool": tool, "error": wrong, "hint": hint}
                self._audit(tool, args, result, decision="invalid", agent_id=agent)
                return result
        wish = wish or Wish()
        if tool == "computer_action" and not blocked and not review:
            # Кое иска одобрение се знае едва на самата страница, затова въпросът идва оттам.
            wish.approved = bypass_policy
            wish.policy = "always_allow" if self.permissions is None else self.permissions.get_policy(tool, agent)
        elif self.permissions is not None:
            subject = "" if bypass_policy else await self._subject(tool, args, agent)
            decision = self._authorize(tool, args, agent, conversation_id, review, agreed=bypass_policy, subject=subject)
            if decision is not None:
                return decision
        timeout = int(TOOL_SCHEMAS[tool]["timeout_seconds"])
        try:
            call = ToolCall(agent, conversation_id, self.settings_for(agent), approved=bypass_policy, wish=wish)
            self.ensure_workspace(call.settings)
            payload = await asyncio.wait_for(self._dispatch(tool, args, call), timeout=timeout)
            payload = local_paths(payload, str(call.settings.onyx_workspace_dir.resolve()))
            shown = web_data(payload) if tool in PAGE_TOOLS else public_fields(payload)
            result = {"ok": True, "tool": tool, "result": shown}
        except AskFirst as ask:
            return self._ask(tool, ask, wish.policy, agent, conversation_id)
        except TimeoutError:
            result = {"ok": False, "tool": tool, "error": NOT_KNOWN_IF_DONE if tool in INTEGRATIONS else f"времето от {timeout} секунди изтече"}
        except Exception as exc:
            result = {"ok": False, "tool": tool, "error": _in_words(tool, exc)}
        self._audit(tool, args, result, decision="allow", agent_id=agent)
        return result

    def _authorize(
        self,
        tool: str,
        args: dict[str, Any],
        agent_id: str | None,
        conversation_id: str | None = None,
        review: str | None = None,
        agreed: bool = False,
        subject: str = "",
    ) -> dict[str, Any] | None:
        """The rights of this agent. Every road ends here: the chat, a slash command, the API and a routine.

        ``agreed``: the person has just approved this call. What was switched off in the meantime stays off.
        """
        label = tool_label(tool)
        chosen = self.allowed_for(agent_id)
        if chosen and tool not in chosen:
            return self._refuse(tool, args, agent_id, f"„{label}“ е изключено за този агент; можеш да го включиш от настройките му")
        plugin_call = tool == "manage_plugins" and str(args.get("action") or "") == "call" and self.plugins is not None
        policy = self.plugins.judge(agent_id, args) if plugin_call else code_tools.policy_for(self.permissions, tool, args, agent_id)
        if tool == "browser_task":
            # Работата в сайт не може да е по-свободна от самото отваряне на страници.
            policy = max(policy, self.permissions.get_policy("browse_platform", agent_id), key=POLICIES.index)
        plugin_mode = self._plugin_permission(tool, args, agent_id)
        if plugin_mode == "blocked":
            return self._refuse(tool, args, agent_id, "тази връзка е блокирана в правата на плъгина")
        if policy == "blocked":
            return self._refuse(tool, args, agent_id, f"„{label}“ е блокирано за този агент в правата му")
        if agreed:
            return None
        if plugin_mode == "ask":
            try:
                approval = self.permissions.queue_approval(tool, args, "needs_approval", "плъгинът пита преди всяко действие", agent_id, conversation_id)
            except ValueError as exc:
                return self._refuse(tool, args, agent_id, str(exc))
            result = {
                "ok": False,
                "tool": tool,
                "queued": True,
                "approval_id": str(approval["id"]),
                "error": f"„{label}“ чака твоето одобрение (плъгинът пита преди всяко действие)",
                "decision": "approval",
            }
            self._audit(tool, args, result, decision="approval", agent_id=agent_id)
            return result
        reason = "настроено е да пита всеки път" if self.permissions.choice(tool, agent_id) else "действието е по-рисково"
        if plugin_call:
            reason = self.plugins.why(agent_id, args)
        if policy == "auto_review":
            risky, reason = (False, "") if plugin_call else classify_risk(tool, args)
        else:
            risky = policy == "needs_approval"
            if not risky and risky_arguments(tool, args):
                # Разрешението важи за обикновената работа. Команда или вътрешен адрес винаги се питат.
                risky, reason = True, "в него има команда или вътрешен адрес"
        if review:
            risky, reason = True, review
        if not risky:
            return None
        try:
            # Името идва отвън, затова е само за човека и не отива при модела.
            told = f"{reason}; отнася се за „{subject}“" if subject else reason
            approval = self.permissions.queue_approval(tool, args, policy, told, agent_id, conversation_id)
        except ValueError as exc:
            return self._refuse(tool, args, agent_id, str(exc))
        result = {
            "ok": False,
            "tool": tool,
            "queued": True,
            "approval_id": str(approval["id"]),
            "error": f"„{label}“ чака твоето одобрение ({reason})",
            "decision": "approval",
        }
        self._audit(tool, args, result, decision="approval", agent_id=agent_id)
        return result

    def _plugin_permission(self, tool: str, args: dict[str, Any], agent_id: str | None) -> str:
        """Per-plugin always_allow / ask / blocked. Empty when the call is not about a saved connection."""
        if tool != "connector_action" or self.connectors is None:
            return ""
        provider = str(args.get("provider") or "").strip()
        if not provider:
            return ""
        try:
            return str(self.connectors.permission_mode(agent_id, provider) or "")
        except Exception:  # noqa: BLE001 - unknown provider is handled later by the dispatcher
            return ""

    async def _subject(self, tool: str, args: dict[str, Any], agent_id: str | None) -> str:
        """The name of what will be changed, when the call will surely stop for the person. A service that is late says nothing."""
        chosen = self.allowed_for(agent_id)
        if tool != "connector_action" or self.connectors is None or (chosen and tool not in chosen):
            return ""
        if self.permissions.get_policy(tool, agent_id) not in {"auto_review", "needs_approval"}:
            return ""
        try:
            return await asyncio.wait_for(asyncio.to_thread(self.connectors.subject, agent_id, args), timeout=10)
        except Exception:
            return ""

    def _refuse(self, tool: str, args: dict[str, Any], agent_id: str | None, error: str) -> dict[str, Any]:
        result = {"ok": False, "tool": tool, "error": error, "decision": "block"}
        self._audit(tool, args, result, decision="block", agent_id=agent_id)
        return result

    def _ask(self, tool: str, ask: AskFirst, policy: str, agent_id: str | None, conversation_id: str | None) -> dict[str, Any]:
        """The step stopped by itself: the person sees what will be pressed or typed and where."""
        said = f"{ask.what[:1].upper()}{ask.what[1:]}"
        if self.permissions is None:
            result: dict[str, Any] = {"ok": False, "tool": tool, "error": f"иска одобрение от човека: {ask.what}"}
        else:
            approval = self.permissions.queue_approval(tool, ask.arguments, policy, said, agent_id, conversation_id)
            result = {
                "ok": False,
                "tool": tool,
                "queued": True,
                "approval_id": str(approval["id"]),
                "label": ask.what,
                "error": f"още не е направено, чака одобрение от човека: {ask.what}",
                "decision": "approval",
            }
        self._audit(tool, ask.arguments, result, decision="approval", agent_id=agent_id)
        return result

    async def run_from_text(
        self,
        text: str,
        allowed: list[str] | None = None,
        agent_id: str | None = None,
        conversation_id: str | None = None,
        limit: int = 4,
        wish: Wish | None = None,
    ) -> list[dict[str, Any]]:
        results = []
        for call in parse_tool_calls(text)[:limit]:
            name = call["name"]
            plugin = name not in TOOL_SCHEMAS and self.plugins is not None and self.plugins.resolve(agent_id, name)
            if allowed and ("manage_plugins" if plugin else name) not in allowed:
                results.append({"ok": False, "error": f"„{tool_label(name)}“ не е разрешено за този агент"})
                continue
            arguments = call.get("arguments") or {}
            result = await self.run(name, arguments, agent_id=agent_id, conversation_id=conversation_id, wish=wish)
            results.append({**result, "arguments": arguments})
        return results

    async def _dispatch(self, name: str, args: dict[str, Any], call: ToolCall) -> dict[str, Any]:
        # Slow local work runs in a thread, so other chats keep moving.
        settings = call.settings
        if name == "web_search":
            return await web_search(settings, str(args.get("query") or ""), int(args.get("limit") or 5))
        if name == "web_browse":
            return await web_browse(str(args.get("url") or ""), chromium=settings.onyx_chromium_path)
        if name in code_tools.NAMES:
            return await code_tools.call(
                name,
                args,
                settings,
                llm=self.llm,
                runner=self.sandbox_runner,
                permissions=self.permissions,
                agent_id=call.agent_id,
                approved=call.approved,
            )
        if name in DOCUMENT_SCHEMAS:
            return await run_document_tool(name, args, settings, self.llm, self.library, call.agent_id, call.conversation_id)
        if name in LANGUAGE_TOOLS:
            return await self.language.run(name, args, settings, call.agent_id, call.conversation_id)
        if name == "edit_text":
            if self.llm is None:
                raise RuntimeError("липсва локален LLM за редакция")
            return await edit_text(
                self.llm,
                text=str(args.get("text") or ""),
                instruction=str(args.get("instruction") or "proofread"),
                model=str(args.get("model") or self.settings.onyx_core_model),
            )
        if name == "edit_image":
            edited = await in_thread(
                EDIT_SECONDS,
                edit_image,
                settings,
                path=str(args.get("path") or ""),
                action=str(args.get("action") or ""),
                **{key: args.get(key) for key in EDIT_OPTIONS},
            )
            return in_workspace(settings, edited)
        if name == "generate_image":
            drawn = await draw_image(
                settings,
                self.llm,
                str(args.get("prompt") or ""),
                runner=self.image_runner,
                **{key: args.get(key) for key in ("level", "seed", "width", "height", "output_name")},
            )
            return in_workspace(settings, drawn)
        if name == "extract_ocr":
            return await in_thread(
                READ_SECONDS,
                extract_ocr,
                settings,
                path=str(args.get("path") or ""),
                vision_runner=self.vision_runner,
                tesseract_runner=self.ocr_runner,
                prefer=str(args.get("prefer") or "auto"),
            )
        if name == "analyze_image":
            return await in_thread(
                settings.onyx_vision_timeout,
                analyze_image,
                settings,
                path=str(args.get("path") or ""),
                mode=str(args.get("mode") or "describe"),
                prompt=args.get("prompt"),
                runner=self.vision_runner,
            )
        if name == "analyze_video":
            seen = await in_thread(
                VIDEO_SECONDS,
                analyze_video,
                settings,
                path=str(args.get("path") or ""),
                interval=args.get("interval"),
                max_frames=args.get("max_frames"),
                transcribe=True if args.get("transcribe") is None else bool(args.get("transcribe")),
                vision_runner=self.vision_runner,
                extractor=self.video_extractor,
                stt=self.language.stt,
            )
            return await tell_story(self.llm, settings.onyx_core_model, seen, args.get("prompt"))
        if name == "understand_screen":
            return await in_thread(
                settings.onyx_vision_timeout,
                understand_screen,
                settings,
                path=args.get("path"),
                source=str(args.get("source") or ("computer" if not args.get("path") else "upload")),
                prompt=args.get("prompt"),
                computer=self.computer,
                agent_id=call.agent_id,
                runner=self.vision_runner,
            )
        if name == "render_visual_card":
            return self._render_visual_card(args, call)
        if name in {
            "render_dynamic_ui",
            "render_interactive_card",
            "render_chart",
            "render_form",
            "render_table",
            "render_map",
            "render_calculator",
        }:
            return self._render_module5(name, args, call)
        if name == "generate_web_app":
            return await self._generate_web_app(args, call)
        if name == "manage_canvas":
            return self._manage_canvas(args, call)
        if name == "create_automation":
            return self._create_automation(args, call)
        if name == "manage_automation":
            return await self._manage_automation(args, call)
        if name == "manage_tasks":
            if self.tasks is None:
                raise RuntimeError("задачите не работят в момента")
            return self.tasks.from_chat(args, call.agent_id, call.conversation_id)
        if name == "propose_skill_or_tool":
            return self._propose_skill_or_tool(args, call)
        if name == "calculate_car_import":
            return await asyncio.to_thread(self._calculate_car_import, args)
        if name == "calculate":
            from core.calc import run_calculation

            return run_calculation(str(args.get("operation") or ""), args)
        if name == "computer_navigate":
            if self.computer is None:
                raise RuntimeError("липсва локален компютър")
            return await self.computer.anavigate(str(args.get("url") or ""), agent_id=call.agent_id)
        if name == "computer_action":
            if self.computer is None:
                raise RuntimeError("Виртуалният компютър не е включен на този сървър.")
            return await asyncio.to_thread(site_step, self.computer, args, call.wish, call.agent_id)
        if name == "browse_platform":
            if self.computer is None:
                raise RuntimeError("липсва локален компютър")
            url = str(args.get("url") or "")
            if is_pdf_link(url):
                return await web_browse(url, chromium=settings.onyx_chromium_path)
            seen = await self.computer.abrowse_platform(url, int(args.get("steps") or 3), agent_id=call.agent_id)
            if seen.get("blocked") and FILE_LINK in str(seen.get("message")):
                return await web_browse(url, chromium=settings.onyx_chromium_path)
            return seen
        if name == "browser_task":
            return await self._browser_task(args, call)
        if name == "manage_plugins":
            if self.plugins is None:
                raise RuntimeError("тази възможност не е включена на сървъра")
            return await asyncio.to_thread(self.plugins.dispatch, args, call.agent_id)
        if name == "connector_action":
            if self.connectors is None:
                raise RuntimeError("тази възможност не е включена на сървъра")
            return await asyncio.to_thread(self.connectors.dispatch, args, call.agent_id)
        if name == "sync_data":
            if self.sync is None:
                raise RuntimeError("тази възможност не е включена на сървъра")
            return await asyncio.to_thread(self.sync.dispatch, args, call.agent_id)
        raise RuntimeError(f"няма dispatcher за {name}")

    async def _browser_task(self, args: dict[str, Any], call: ToolCall) -> dict[str, Any]:
        """Work on a site. What sends, buys or signs in is stored as an approval and runs only from there."""
        from core.computer.agent import BrowserTask

        if self.computer is None:
            raise RuntimeError("липсва локален компютър")
        queue = None
        if self.permissions is not None:

            def queue(arguments: dict[str, Any], reason: str) -> dict[str, Any]:
                return self.permissions.queue_approval("browser_task", arguments, "needs_approval", reason, call.agent_id, call.conversation_id)

        goal, url = str(args.get("goal") or ""), str(args.get("url") or "")
        task = BrowserTask(self.computer, self.llm, call.settings.onyx_core_model, goal, agent_id=call.agent_id, queue=queue)
        if not (args.get("fill") or args.get("press")):
            return await task.run(url)
        fill = args.get("fill") if isinstance(args.get("fill"), dict) else {}
        if not call.approved:
            return task.ask_first(url, fill, str(args.get("press") or ""))
        sent = await task.confirm(url, fill, str(args.get("press") or ""))
        if not sent["finished"]:
            # Одобреното не е станало: това е грешка, а не „изпълнено“.
            raise RuntimeError(sent["message"] or "страницата не се отвори")
        return sent

    def _calculate_car_import(self, args: dict[str, Any]) -> dict[str, Any]:
        from core.car_import import format_breakdown_bg

        result = import_cost(args, self.settings)
        return {**result, "table": format_breakdown_bg(result)}

    def _propose_skill_or_tool(self, args: dict[str, Any], call: ToolCall) -> dict[str, Any]:
        if self.proposals is None:
            raise RuntimeError("тази възможност не е включена на сървъра")
        created = self.proposals.create(
            {
                **args,
                "agent_id": call.agent_id or args.get("agent_id"),
                "conversation_id": call.conversation_id,
            }
        )
        return {"skill_proposal": created}

    def _render_visual_card(self, args: dict[str, Any], call: ToolCall) -> dict[str, Any]:
        from core.visual_cards import SHAPE, VisualCardError, card_from

        if self.visual_cards is None:
            raise RuntimeError("картите не са налични в момента")
        try:
            card = card_from(args)
        except VisualCardError as exc:
            raise RuntimeError(f"{exc}. Приема се: {SHAPE}") from exc
        conversation_id = call.conversation_id or args.get("conversation_id")
        stored = self.visual_cards.create(
            card,
            conversation_id=str(conversation_id) if conversation_id else None,
            agent_id=call.agent_id,
            topic=str(args.get("topic") or card.get("title") or "карта"),
        )
        return {
            key: (value.isoformat() if hasattr(value, "isoformat") else str(value) if key in {"id", "conversation_id", "agent_id"} and value is not None else value)
            for key, value in stored.items()
        }

    def _render_module5(self, name: str, args: dict[str, Any], call: ToolCall) -> dict[str, Any]:
        """The checked surface. A spec without data is an error that tells the model what is accepted, never an example."""
        from core.tools.dynamic_ui import VALIDATORS, DynamicUIError

        payload = args.get("payload") if isinstance(args.get("payload"), dict) else args
        try:
            if name in {"render_calculator", "render_dynamic_ui"}:
                return VALIDATORS[name](payload, call.settings)
            return VALIDATORS[name](payload)
        except DynamicUIError as exc:
            raise RuntimeError(exc.for_model()) from exc

    async def _generate_web_app(self, args: dict[str, Any], call: ToolCall) -> dict[str, Any]:
        """Code that is given is checked and kept; a request in words goes to the local coder model first."""
        from core.tools.codex import coder_model
        from core.web_apps import write_app

        if self.web_apps is None:
            raise RuntimeError("приложенията не са налични в момента")
        payload = args.get("payload") if isinstance(args.get("payload"), dict) else args
        request = str(args.get("request") or args.get("topic") or "").strip()
        app = self.web_apps.find(args.get("app_id"), call.agent_id) if args.get("app_id") else None
        if args.get("app_id") and not app:
            raise RuntimeError("приложението не е намерено")
        if payload.get("html") or payload.get("document") or payload.get("js"):
            spec = self._render_module5("generate_web_app", args, call)
        elif not request:
            raise RuntimeError("липсва какво да прави приложението: дай request с думите на човека")
        elif self.llm is None:
            raise RuntimeError("липсва локален модел за код")
        else:
            model = await asyncio.to_thread(coder_model, call.settings)
            spec = await write_app(self.llm, model, request, str(args.get("title") or ""), self.web_apps.code(app) | {"title": app["title"]} if app else None)
        return self.web_apps.save(spec, request, call.agent_id, call.conversation_id, app["id"] if app else None)

    def _manage_canvas(self, args: dict[str, Any], call: ToolCall) -> dict[str, Any]:
        from core.canvas import CanvasError, manage_canvas

        if self.canvas is None:
            raise RuntimeError("черновите не са налични в момента")
        try:
            return manage_canvas(self.canvas, args, call.agent_id, call.conversation_id)
        except CanvasError as exc:
            raise RuntimeError(str(exc)) from exc

    def _create_automation(self, args: dict[str, Any], call: ToolCall) -> dict[str, Any]:
        from core.automation.chat import create_routine

        if self.automation_store is None:
            raise RuntimeError("рутините не работят в момента")
        return create_routine(self.automation_store, self.automation_engine, args, call.agent_id)

    async def _manage_automation(self, args: dict[str, Any], call: ToolCall) -> dict[str, Any]:
        from core.automation.chat import manage_routine

        if self.automation_store is None:
            raise RuntimeError("рутините не работят в момента")
        return await manage_routine(self.automation_store, self.automation_engine, self.automation_runner, args, call.agent_id)

    def _audit(
        self,
        name: str,
        arguments: dict[str, Any],
        result: dict[str, Any],
        decision: str = "allow",
        agent_id: str | None = None,
    ) -> None:
        # Тайните се махат преди всеки запис, и във файла, и в базата.
        safe_args = hide_secrets(arguments)
        preview = json.dumps(hide_secrets(result), ensure_ascii=False, default=str)[:1000]
        record = {
            "tool_name": name,
            "agent_id": agent_id,
            "arguments": safe_args,
            "ok": bool(result.get("ok")),
            "result_preview": preview,
            "error": result.get("error"),
            "decision": decision,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        path = self.settings.audit_log
        try:
            with self._audit_lock:
                path.parent.mkdir(parents=True, exist_ok=True)
                with path.open("a", encoding="utf-8") as handle:
                    handle.write(json.dumps(record, ensure_ascii=False, default=str) + "\n")
        except OSError:
            # The work is done already; a full disk must not turn it into an error.
            log.exception("дневникът %s не може да се запише", path)
        if self.db is not None and hasattr(self.db, "add_tool_audit"):
            try:
                self.db.add_tool_audit(
                    tool_name=name,
                    arguments=safe_args,
                    ok=record["ok"],
                    result_preview=preview,
                    error=record["error"],
                    agent_id=agent_id,
                )
            except Exception:
                log.exception("действието не се записа в дневника на базата")

    def move_old_audit(self) -> None:
        """Before Stage 15 the log was in the workspace, where every shared agent could open it."""
        old, path = self.settings.onyx_workspace_dir / "audit.jsonl", self.settings.audit_log
        if not old.is_file() or old.resolve() == path.resolve():
            return
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            with self._audit_lock, old.open("rb") as source, path.open("ab") as target:
                shutil.copyfileobj(source, target)
            old.unlink()
        except OSError:
            log.exception("старият дневник %s не можа да се премести", old)

    def forget_agent(self, agent_id: str) -> None:
        """Take the rows of a deleted agent out of the log file. In Postgres the foreign key does this."""
        path = self.settings.audit_log
        if not path.is_file():
            return
        rest = path.with_name(f"{path.name}.tmp")
        text = {"encoding": "utf-8", "errors": "surrogateescape"}
        try:
            with self._audit_lock:
                with path.open(**text) as source, rest.open("w", **text) as target:
                    target.writelines(line for line in source if not _written_by(line, agent_id))
                rest.replace(path)
        except OSError:
            log.exception("редовете на агент %s не можаха да се махнат от %s", agent_id, path)


def _written_by(line: str, agent_id: str) -> bool:
    if agent_id not in line:
        return False
    try:
        return str(json.loads(line).get("agent_id")) == agent_id
    except (AttributeError, ValueError):
        return False


_FILE_TOOLS = {
    "documents", "edit_document", "extract_ocr", "analyze_image", "analyze_video", "understand_screen",
    "transcribe_audio", "translate_document_pdf", "apply_letterhead_pdf", "convert_file", "generate_presentation",
    "analyze_data", "analyze_statistics", "execute_code", "code_sandbox", "debug_code", "codex",
}
_PATH_KEYS = {"path", "paths", "file", "files", "filename", "source", "target"}


def _escaped_path(tool: str, args: dict[str, Any]) -> str:
    """A local path that leaves the agent's folder is refused at once, without asking for approval."""
    if tool not in _FILE_TOOLS:
        return ""
    for key, value in args.items():
        if key not in _PATH_KEYS:
            continue
        items = value if isinstance(value, list) else [value]
        for item in items:
            raw = str(item or "").strip()
            if not raw:
                continue
            parts = raw.replace("\\", "/").split("/")
            if raw.startswith(("/", "~")) or ".." in parts:
                return "пътят трябва да е вътре в проекта" if tool == "codex" else "този файл е извън папката на агента и не мога да го отворя"
    return ""


def _in_words(tool: str, exc: Exception) -> str:
    """Our own errors are in Bulgarian. A library's English one goes to the log, and the person reads that it failed."""
    said = str(exc)
    if re.search(r"[а-яА-Я]", said):
        return said
    logging.getLogger(__name__).warning("%s failed: %s: %s", tool, type(exc).__name__, said)
    return "нещо се обърка при изпълнението. Опитай пак или дай друг файл или адрес"


def _described(names: list[str]) -> list[str]:
    """A sentence that sends to another tool stays only when that tool is described too."""
    others = re.compile("|".join(rf"\b{name}\b" for name in TOOL_SCHEMAS if name not in names) or r"(?!)")
    rows = []
    for name in names:
        words = " ".join(piece for piece in re.split(r"(?<=\.) ", TOOL_SCHEMAS[name]["description"]) if not others.search(piece))
        rows.append(f"- {signature(TOOL_SCHEMAS[name], plain=name in OWN_CHECK)}: {words}")
    return rows


def local_paths(value: Any, root: str) -> Any:
    """Files are named by their place in the agent's folder. The folder of the server itself stays inside."""
    if isinstance(value, str):
        return value.replace(f"{root}/", "") if root in value else value
    if isinstance(value, dict):
        return {key: local_paths(item, root) for key, item in value.items()}
    if isinstance(value, list):
        return [local_paths(item, root) for item in value]
    return value


def parse_tool_calls(text: str) -> list[dict[str, Any]]:
    calls: list[dict[str, Any]] = []
    decoder = json.JSONDecoder()
    for match in re.finditer(r"(?m)^[\s*`>-]*TOOL_CALL[\s*`:]*", text or ""):
        rest = text[match.end() :]
        if not rest.startswith("{"):
            continue
        try:
            # The model may break the JSON over several lines or add a word after it.
            data, _end = decoder.raw_decode(rest)
        except json.JSONDecodeError:
            continue
        if isinstance(data, dict) and data.get("name"):
            calls.append({**data, "arguments": _arguments(data.get("arguments"))})
    return calls


def _arguments(value: Any) -> dict[str, Any]:
    """Gemma sometimes writes the arguments as JSON inside a string."""
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except json.JSONDecodeError:
            return {}
    return value if isinstance(value, dict) else {}
