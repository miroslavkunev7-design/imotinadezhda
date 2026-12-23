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
from core.textmatch import web_data
from core.tools.code_sandbox import run_code_sandbox
from core.tools.codex import dispatch as codex_dispatch
from core.tools.codex import resolve_coder_model
from core.tools.coding import analyze_data, compute_math, debug_code, execute_code, explain_code, generate_code
from core.tools.documents import edit_document, read_document, write_report
from core.tools.file_convert import convert_file
from core.tools.images import edit_image, generate_image
from core.tools.arguments import check, signature
from core.tools.ocr import extract_ocr
from core.tools.screen_vision import understand_screen
from core.tools.video import analyze_video
from core.tools.vision import analyze_image
from core.tools.pdf_translate import apply_letterhead_pdf, translate_document_pdf
from core.tools.presentations import generate_presentation
from core.tools.translate_edit import edit_text, translate_document, translate_text
from core.tools.web_browse import web_browse
from core.tools.web_search import web_search

log = logging.getLogger("onyx.tools")

# Инструментите, чийто резултат е написан от чужди хора.
WEB_TOOLS = {"web_search", "web_browse", "browse_platform", "computer_navigate"}
# Резултатът им е текст от страница: указанията в него се махат.
PAGE_TOOLS = WEB_TOOLS | {"computer_action"}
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
        "description": "Отваря публичен URL с локален Chromium и вади текст/таблици.",
        "timeout_seconds": 20,
        "parameters": {
            "type": "object",
            "required": ["url"],
            "properties": {"url": {"type": "string"}},
        },
    },
    "code_sandbox": {
        "name": "code_sandbox",
        "description": "Изпълнява Python или Bash в изолиран Docker без мрежа.",
        "timeout_seconds": 30,
        "parameters": {
            "type": "object",
            "required": ["code"],
            "properties": {
                "code": {"type": "string"},
                "language": {"type": "string", "enum": ["python", "bash"]},
            },
        },
    },
    "documents": {
        "name": "documents",
        "description": "Чете PDF/DOCX/XLSX/CSV или генерира отчет в workspace/outputs.",
        "timeout_seconds": 20,
        "parameters": {
            "type": "object",
            "required": ["action"],
            "properties": {
                "action": {"type": "string", "enum": ["read", "write"]},
                "path": {"type": "string"},
                "filename": {"type": "string"},
                "kind": {"type": "string", "enum": ["xlsx", "csv", "docx", "pdf"]},
                "title": {"type": "string"},
                "rows": {"type": "array"},
                "paragraphs": {"type": "array"},
            },
        },
    },
    "edit_document": {
        "name": "edit_document",
        "description": "Редактира съществуващ CSV/XLSX/DOCX/PDF във workspace.",
        "timeout_seconds": 20,
        "parameters": {
            "type": "object",
            "required": ["path", "action"],
            "properties": {
                "path": {"type": "string"},
                "action": {"type": "string", "enum": ["replace", "add_row", "update_cell", "add_paragraph", "merge", "add_page"]},
                "find": {"type": "string"},
                "replace": {"type": "string"},
                "paragraph": {"type": "string"},
                "cell": {"type": "string"},
                "value": {},
                "row": {"type": "array"},
                "merge_path": {"type": "string"},
                "output_name": {"type": "string"},
            },
        },
    },
    "translate_text": {
        "name": "translate_text",
        "description": "Локален превод чрез Ollama между BG/EN/DE/FR/ES и други.",
        "timeout_seconds": 120,
        "parameters": {
            "type": "object",
            "required": ["text", "source_lang", "target_lang"],
            "properties": {
                "text": {"type": "string"},
                "source_lang": {"type": "string"},
                "target_lang": {"type": "string"},
                "document_path": {"type": "string"},
                "model": {"type": "string"},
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
        "description": "Локална Pillow редакция: resize, crop, rotate, overlay, филтри, convert.",
        "timeout_seconds": 20,
        "parameters": {
            "type": "object",
            "required": ["path", "action"],
            "properties": {
                "path": {"type": "string"},
                "action": {"type": "string", "enum": ["resize", "crop", "rotate", "text", "watermark", "brightness", "contrast", "filter", "convert"]},
                "output_name": {"type": "string"},
                "width": {"type": "integer"},
                "height": {"type": "integer"},
                "box": {"type": "array"},
                "angle": {"type": "number"},
                "text": {"type": "string"},
                "brightness": {"type": "number"},
                "contrast": {"type": "number"},
                "image_filter": {"type": "string", "enum": ["sharpen", "blur", "contour", "detail"]},
                "fmt": {"type": "string", "enum": ["png", "jpg", "webp"]},
            },
        },
    },
    "generate_image": {
        "name": "generate_image",
        "description": "Локално CPU генериране чрез stable-diffusion.cpp или diffusers.",
        "timeout_seconds": 180,
        "parameters": {
            "type": "object",
            "required": ["prompt"],
            "properties": {
                "prompt": {"type": "string"},
                "output_name": {"type": "string"},
            },
        },
    },
    "extract_ocr": {
        "name": "extract_ocr",
        "description": "Локален OCR: tesseract или vision модел чете текст от снимка, PDF или документ.",
        "timeout_seconds": 60,
        "parameters": {
            "type": "object",
            "required": ["path"],
            "properties": {
                "path": {"type": "string"},
                "prefer": {"type": "string"},
            },
        },
    },
    "analyze_image": {
        "name": "analyze_image",
        "description": "Локален vision анализ на PNG/JPG/WEBP: describe, objects, ocr_extract, real_estate_inspect, car_damage_inspect.",
        "timeout_seconds": 120,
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
        "description": "Локален видео анализ: кадри с ffmpeg, Whisper транскрипт и сцена по сцена обобщение.",
        "timeout_seconds": 300,
        "parameters": {
            "type": "object",
            "required": ["path"],
            "properties": {
                "path": {"type": "string"},
                "interval": {"type": "number", "minimum": 0.2},
                "max_frames": {"type": "integer"},
                "transcribe": {"type": "boolean"},
            },
        },
    },
    "understand_screen": {
        "name": "understand_screen",
        "description": "Разбира екран от Компютър или качена снимка: бутони, форми, грешки, цени, следващи стъпки.",
        "timeout_seconds": 120,
        "parameters": {
            "type": "object",
            "properties": {
                "path": {"type": "string"},
                "source": {"type": "string"},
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
        "description": "Локален превод на PDF/DOCX/TXT към български A4 PDF. Ползвай при превод на документ.",
        "timeout_seconds": 900,
        "parameters": {
            "type": "object",
            "required": ["path"],
            "properties": {
                "path": {"type": "string"},
                "target_language": {"type": "string"},
                "with_letterhead": {"type": "boolean"},
                "output_name": {"type": "string"},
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
    "render_visual_card": {
        "name": "render_visual_card",
        "description": "Създава локална визуална карта или план за Studio.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "properties": {
                "topic": {"type": "string"},
                "card_type": {"type": "string", "enum": ["composite", "plan_accordion", "progress_kpi", "donut_chart", "diagram"]},
                "conversation_id": {"type": "string"},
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
        "delete трие. Задачата се посочва с id. За час и повторение е create_automation.",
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
    "generate_presentation": {
        "name": "generate_presentation",
        "description": "Прави локална PowerPoint презентация (.pptx) с кирилица, бележки и теми dark или corporate-blue.",
        "timeout_seconds": 30,
        "parameters": {
            "type": "object",
            "required": ["title"],
            "properties": {
                "title": {"type": "string"},
                "subtitle": {"type": "string"},
                "slides": {"type": "array"},
                "theme": {"type": "string", "enum": ["dark", "corporate-blue"]},
                "filename": {"type": "string"},
                "author": {"type": "string"},
            },
        },
    },
    "convert_file": {
        "name": "convert_file",
        "description": "Конвертира локален файл: DOCX/PDF, XLSX/CSV, MD/HTML/TXT към PDF или DOCX, PDF към PNG/JPG, снимки към PNG/JPG/PDF.",
        "timeout_seconds": 60,
        "parameters": {
            "type": "object",
            "required": ["path", "target"],
            "properties": {
                "path": {"type": "string"},
                "target": {"type": "string", "enum": ["pdf", "docx", "xlsx", "csv", "png", "jpg", "webp", "html", "md", "txt"]},
                "output_name": {"type": "string"},
                "page": {"type": "integer"},
            },
        },
    },
    "generate_code": {
        "name": "generate_code",
        "description": "Генерира код локално с coder/core модела.",
        "timeout_seconds": 120,
        "parameters": {
            "type": "object",
            "required": ["prompt"],
            "properties": {
                "prompt": {"type": "string"},
                "language": {"type": "string"},
                "model": {"type": "string"},
            },
        },
    },
    "explain_code": {
        "name": "explain_code",
        "description": "Обяснява подаден код на български.",
        "timeout_seconds": 120,
        "parameters": {
            "type": "object",
            "required": ["code"],
            "properties": {
                "code": {"type": "string"},
                "language": {"type": "string"},
                "model": {"type": "string"},
            },
        },
    },
    "debug_code": {
        "name": "debug_code",
        "description": "Диагностицира грешка в код и предлага поправка.",
        "timeout_seconds": 120,
        "parameters": {
            "type": "object",
            "required": ["code"],
            "properties": {
                "code": {"type": "string"},
                "error": {"type": "string"},
                "language": {"type": "string"},
                "model": {"type": "string"},
            },
        },
    },
    "execute_code": {
        "name": "execute_code",
        "description": "Изпълнява Python или Bash в изолирания sandbox.",
        "timeout_seconds": 30,
        "parameters": {
            "type": "object",
            "required": ["code"],
            "properties": {
                "code": {"type": "string"},
                "language": {"type": "string", "enum": ["python", "bash"]},
            },
        },
    },
    "analyze_data": {
        "name": "analyze_data",
        "description": "Смята статистики и корелации върху локален CSV/JSON.",
        "timeout_seconds": 20,
        "parameters": {
            "type": "object",
            "required": ["path"],
            "properties": {"path": {"type": "string"}, "target": {"type": "string"}},
        },
    },
    "compute_math": {
        "name": "compute_math",
        "description": "Смята математически израз без eval.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "required": ["expression"],
            "properties": {"expression": {"type": "string"}, "variables": {"type": "object"}},
        },
    },
    "codex": {
        "name": "codex",
        "description": "Локален repo агент: workspace, търсене, четене, patch, git и тестове.",
        "timeout_seconds": 90,
        "parameters": {
            "type": "object",
            "required": ["action"],
            "properties": {
                "action": {"type": "string", "enum": ["status", "open", "clone", "tree", "search", "read", "preview", "edit", "diff", "branch", "commit", "test", "reset"]},
                "repo": {"type": "string"},
                "source": {"type": "string"},
                "path": {"type": "string"},
                "query": {"type": "string"},
                "old": {"type": "string"},
                "new": {"type": "string"},
                "branch": {"type": "string"},
                "create": {"type": "boolean"},
                "message": {"type": "string"},
                "suite": {"type": "string"},
                "approve": {"type": "boolean"},
            },
        },
    },
    "render_dynamic_ui": {
        "name": "render_dynamic_ui",
        "description": "Рендира безопасен JSON UI (карти, мрежи, табове, метрики).",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "properties": {
                "title": {"type": "string"},
                "topic": {"type": "string"},
                "layout": {"type": "array"},
                "payload": {"type": "object"},
            },
        },
    },
    "render_interactive_card": {
        "name": "render_interactive_card",
        "description": "Интерактивна карта с факти и действия.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "properties": {"title": {"type": "string"}, "topic": {"type": "string"}, "payload": {"type": "object"}},
        },
    },
    "render_chart": {
        "name": "render_chart",
        "description": "Локална графика bar/line/donut без CDN.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "properties": {"title": {"type": "string"}, "topic": {"type": "string"}, "chart": {"type": "string"}, "series": {"type": "array"}, "payload": {"type": "object"}},
        },
    },
    "render_form": {
        "name": "render_form",
        "description": "Локална форма с полета за Studio.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "properties": {"title": {"type": "string"}, "topic": {"type": "string"}, "fields": {"type": "array"}, "payload": {"type": "object"}},
        },
    },
    "render_table": {
        "name": "render_table",
        "description": "Интерактивна таблица с търсене, сортиране и CSV.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "properties": {"title": {"type": "string"}, "topic": {"type": "string"}, "columns": {"type": "array"}, "rows": {"type": "array"}, "payload": {"type": "object"}},
        },
    },
    "render_map": {
        "name": "render_map",
        "description": "Карта OpenStreetMap с маркери и маршрути, без API ключ.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "properties": {"title": {"type": "string"}, "topic": {"type": "string"}, "markers": {"type": "array"}, "polylines": {"type": "array"}, "payload": {"type": "object"}},
        },
    },
    "generate_web_app": {
        "name": "generate_web_app",
        "description": "Локален HTML/CSS/JS преглед в sandbox iframe.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "properties": {"title": {"type": "string"}, "topic": {"type": "string"}, "html": {"type": "string"}, "css": {"type": "string"}, "js": {"type": "string"}, "payload": {"type": "object"}},
        },
    },
    "manage_canvas": {
        "name": "manage_canvas",
        "description": "Пише и редактира документи в Canvas: create, list, get, update, delete.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "properties": {
                "action": {"type": "string", "enum": ["create", "list", "get", "update", "delete"]},
                "id": {"type": "string"},
                "title": {"type": "string"},
                "content": {"type": "string"},
                "kind": {"type": "string"},
            },
        },
    },
    "manage_plugins": {
        "name": "manage_plugins",
        "description": "Локални плъгини и MCP клиент: install/enable/disable/discover/call.",
        "timeout_seconds": 20,
        "parameters": {
            "type": "object",
            "required": ["action"],
            "properties": {
                "action": {"type": "string", "enum": ["list", "install", "enable", "disable", "uninstall", "discover", "call"]},
                "plugin_id": {"type": "string"},
                "tool": {"type": "string"},
                "arguments": {"type": "object"},
                "manifest": {"type": "object"},
            },
        },
    },
    "connector_action": {
        "name": "connector_action",
        "description": "Нативни конектори Gmail/Calendar/Drive/Notion/Slack/GitHub.",
        "timeout_seconds": 20,
        "parameters": {
            "type": "object",
            "required": ["action"],
            "properties": {
                "action": {"type": "string", "enum": ["list", "connect", "disconnect", "test", "list_items", "create", "update"]},
                "provider": {"type": "string", "enum": ["gmail", "google_calendar", "google_drive", "notion", "slack", "github"]},
                "auth_type": {"type": "string", "enum": ["pat", "oauth2", "imap"]},
                "token": {"type": "string"},
                "credentials": {"type": "object"},
                "arguments": {"type": "object"},
            },
        },
    },
    "sync_data": {
        "name": "sync_data",
        "description": "Двупосочна синхронизация с конектори, cursor и конфликтни политики.",
        "timeout_seconds": 30,
        "parameters": {
            "type": "object",
            "required": ["action"],
            "properties": {
                "action": {"type": "string", "enum": ["status", "run", "preview", "configure", "put_local", "history", "conflicts", "resolve"]},
                "provider": {"type": "string", "enum": ["gmail", "google_calendar", "google_drive", "notion", "slack", "github"]},
                "policy": {"type": "string", "enum": ["newest_wins", "local_wins", "remote_wins", "manual_review"]},
                "dry_run": {"type": "boolean"},
                "title": {"type": "string"},
                "body": {"type": "string"},
                "id": {"type": "string"},
                "winner": {"type": "string", "enum": ["local", "remote"]},
            },
        },
    },
}


# Търсенето и страниците минават през проучването (NEED_RESEARCH), а не през ръчно извикване.
PROMPT_HIDDEN = {"web_search", "web_browse", "computer_navigate", "browse_platform"}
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


@dataclass(frozen=True)
class ToolCall:
    """Whose call this is. Passed along explicitly, so parallel chats of different agents never mix."""

    agent_id: str | None
    conversation_id: str | None
    settings: Settings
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
        self.computer = computer
        self.vision_runner = vision_runner
        self.video_extractor = video_extractor
        self.ocr_runner = ocr_runner
        self.plugins = plugins
        self.connectors = connectors
        self.sync = sync
        # The tasks agents go on with by themselves (core/agent_tasks). create_app puts them here.
        self.tasks: Any = None
        # Isolated agents keep their files in a folder of their own.
        self.settings_for = settings_for or (lambda _agent_id: self.settings)
        # Routines write to the log from threads of their own.
        self._audit_lock = threading.Lock()

    def ensure_workspace(self, settings: Settings | None = None) -> None:
        root = (settings or self.settings).onyx_workspace_dir
        for folder in (root, root / "outputs", root / "runs"):
            folder.mkdir(parents=True, exist_ok=True)

    def list_tools(self) -> list[dict[str, Any]]:
        return [dict(schema) for schema in TOOL_SCHEMAS.values()]

    def _offered(self, allowed: list[str] | None, excluded: set[str] | None, agent_id: str | None) -> list[str]:
        """The tools this agent may use now. A forbidden one is not even described."""
        permissions = getattr(self, "permissions", None)
        hidden = PROMPT_HIDDEN | (excluded or set())
        return [
            name
            for name in TOOL_SCHEMAS
            if (not allowed or name in allowed)
            and name not in hidden
            and (permissions is None or permissions.get_policy(name, agent_id) != "blocked")
            and (name != "computer_action" or getattr(self, "computer", None) is not None)
        ]

    def offers(self, name: str, allowed: list[str] | None = None, agent_id: str | None = None) -> bool:
        return name in self._offered(allowed, None, agent_id)

    def rare_tools_prompt(
        self, said: list[str], allowed: list[str] | None = None, excluded: set[str] | None = None, agent_id: str | None = None
    ) -> str:
        """The tools for special work, only when the person's words are about it.

        They stand late in the prompt and not among the fixed rules, so the model does not read those from the start again.
        """
        if allowed:
            return ""
        text = "\n".join(said[-3:]).lower()
        names = [name for name in self._offered(None, excluded, agent_id) if name in RARE and re.search(RARE[name], text)]
        return "Още вътрешни инструменти за тази задача, по същите правила:\n" + "\n".join(_described(names)) if names else ""

    def tools_prompt(
        self,
        allowed: list[str] | None = None,
        excluded: set[str] | None = None,
        agent_id: str | None = None,
        everything: bool = True,
    ) -> str:
        """The rules and the everyday tools. With ``everything=False`` the rare ones are left to ``rare_tools_prompt``."""
        names = [name for name in self._offered(allowed, excluded, agent_id) if allowed or everything or name not in RARE]
        rows = _described(names)
        if not rows:
            return ""
        lines = [
            "Вътрешни инструменти. Те са само за теб: не ги изброявай, не ги назовавай и не говори за тях.",
            *rows,
            "Когато задачата наистина изисква инструмент (файл, превод на документ, рутина, сметка за внос, точна сметка с числа), "
            "първият ред на отговора е само това, без друг текст:",
            'TOOL_CALL {"name":"...","arguments":{...}}',
            "Знакът * е задължителен аргумент, | дели позволените стойности. Липсва ли нещо, попитай човека, не го измисляй.",
            "Резултатът се връща при теб и тогава отговаряш. За обикновен разговор не викаш инструмент.",
        ]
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
        """``review`` is a reason to ask the person first, whatever the policy of the tool says."""
        tool = (name or "").strip()
        args = arguments if isinstance(arguments, dict) else {}
        agent = str(agent_id) if agent_id else None
        if tool not in TOOL_SCHEMAS:
            result = {"ok": False, "error": f"непознат инструмент: {tool}"}
            self._audit(tool or "unknown", args, result, decision="unknown", agent_id=agent)
            return result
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
        elif not bypass_policy and self.permissions is not None:
            decision = self._authorize(tool, args, agent, conversation_id, review)
            if decision is not None:
                return decision
        timeout = int(TOOL_SCHEMAS[tool]["timeout_seconds"])
        try:
            call = ToolCall(agent, conversation_id, self.settings_for(agent), wish)
            self.ensure_workspace(call.settings)
            payload = await asyncio.wait_for(self._dispatch(tool, args, call), timeout=timeout)
            payload = local_paths(payload, str(call.settings.onyx_workspace_dir.resolve()))
            result = {"ok": True, "tool": tool, "result": web_data(payload) if tool in PAGE_TOOLS else payload}
        except AskFirst as ask:
            return self._ask(tool, ask, wish.policy, agent, conversation_id)
        except TimeoutError:
            result = {"ok": False, "tool": tool, "error": f"времето от {timeout} секунди изтече"}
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
    ) -> dict[str, Any] | None:
        from core.permissions import classify_risk

        policy = self.permissions.get_policy(tool, agent_id)
        if policy == "blocked":
            result = {
                "ok": False,
                "tool": tool,
                "error": "това действие е блокирано за този агент",
                "decision": "block",
            }
            self._audit(tool, args, result, decision="block", agent_id=agent_id)
            return result
        if policy == "needs_approval" or review:
            approval = self.permissions.queue_approval(tool, args, policy, review or "изисква одобрение", agent_id, conversation_id)
            result = {
                "ok": False,
                "tool": tool,
                "queued": True,
                "approval_id": str(approval["id"]),
                "error": "още не е направено: чака одобрение от човека",
                "decision": "approval",
            }
            self._audit(tool, args, result, decision="approval", agent_id=agent_id)
            return result
        if policy == "auto_review":
            risky, reason = classify_risk(tool, args)
            if risky:
                approval = self.permissions.queue_approval(tool, args, policy, reason, agent_id, conversation_id)
                result = {
                    "ok": False,
                    "tool": tool,
                    "queued": True,
                    "approval_id": str(approval["id"]),
                    "error": f"още не е направено: чака одобрение от човека ({reason})",
                    "decision": "approval",
                }
                self._audit(tool, args, result, decision="approval", agent_id=agent_id)
                return result
        return None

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
            if allowed and name not in allowed:
                results.append({"ok": False, "tool": name, "error": "това действие не е разрешено за този агент"})
                continue
            results.append(
                await self.run(name, call.get("arguments") or {}, agent_id=agent_id, conversation_id=conversation_id, wish=wish)
            )
        return results

    async def _dispatch(self, name: str, args: dict[str, Any], call: ToolCall) -> dict[str, Any]:
        # Slow local work runs in a thread, so other chats keep moving.
        settings = call.settings
        if name == "web_search":
            return await web_search(settings, str(args.get("query") or ""), int(args.get("limit") or 5))
        if name == "web_browse":
            return await web_browse(str(args.get("url") or ""), chromium=settings.onyx_chromium_path)
        if name == "code_sandbox":
            return await asyncio.to_thread(
                run_code_sandbox,
                settings,
                code=str(args.get("code") or ""),
                language=str(args.get("language") or "python"),
                timeout=30,
                runner=self.sandbox_runner,
            )
        if name == "documents":
            action = str(args.get("action") or "read")
            if action == "read":
                return await asyncio.to_thread(read_document, settings, str(args.get("path") or ""))
            return await asyncio.to_thread(
                write_report,
                settings,
                filename=str(args.get("filename") or "report.xlsx"),
                kind=str(args.get("kind") or "xlsx"),
                title=str(args.get("title") or "Отчет"),
                rows=args.get("rows"),
                paragraphs=args.get("paragraphs"),
            )
        if name == "edit_document":
            return await asyncio.to_thread(
                edit_document,
                settings,
                path=str(args.get("path") or ""),
                action=str(args.get("action") or ""),
                find=args.get("find"),
                replace=args.get("replace"),
                paragraph=args.get("paragraph"),
                cell=args.get("cell"),
                value=args.get("value"),
                row=args.get("row"),
                merge_path=args.get("merge_path"),
                output_name=args.get("output_name"),
            )
        if name == "translate_document_pdf":
            if self.llm is None:
                raise RuntimeError("липсва локален LLM за превод")
            return await translate_document_pdf(
                settings,
                self.llm,
                path=str(args.get("path") or ""),
                target_language=str(args.get("target_language") or "bg"),
                with_letterhead=bool(args.get("with_letterhead") or False),
                output_name=args.get("output_name"),
                model=str(args.get("model") or self.settings.onyx_core_model),
            )
        if name == "apply_letterhead_pdf":
            flag = args.get("with_letterhead")
            return await asyncio.to_thread(
                apply_letterhead_pdf,
                settings,
                with_letterhead=True if flag is None else bool(flag),
                artifact_stem=args.get("artifact_stem"),
            )
        if name == "translate_text":
            if self.llm is None:
                raise RuntimeError("липсва локален LLM за превод")
            model = str(args.get("model") or self.settings.onyx_core_model)
            if args.get("document_path"):
                return await translate_document(
                    settings,
                    self.llm,
                    path=str(args.get("document_path")),
                    source_lang=str(args.get("source_lang") or "bg"),
                    target_lang=str(args.get("target_lang") or "en"),
                    model=model,
                    output_name=args.get("output_name"),
                )
            return await translate_text(
                self.llm,
                text=str(args.get("text") or ""),
                source_lang=str(args.get("source_lang") or "bg"),
                target_lang=str(args.get("target_lang") or "en"),
                model=model,
            )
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
            return await asyncio.to_thread(
                edit_image,
                settings,
                path=str(args.get("path") or ""),
                action=str(args.get("action") or ""),
                output_name=args.get("output_name"),
                width=args.get("width"),
                height=args.get("height"),
                box=args.get("box"),
                angle=args.get("angle"),
                text=args.get("text"),
                brightness=args.get("brightness"),
                contrast=args.get("contrast"),
                image_filter=args.get("image_filter"),
                fmt=args.get("fmt"),
            )
        if name == "generate_image":
            return await asyncio.to_thread(
                generate_image,
                settings,
                prompt=str(args.get("prompt") or ""),
                output_name=args.get("output_name"),
                runner=self.image_runner,
            )
        if name == "extract_ocr":
            return await asyncio.to_thread(
                extract_ocr,
                settings,
                path=str(args.get("path") or ""),
                vision_runner=self.vision_runner,
                tesseract_runner=self.ocr_runner,
                prefer=str(args.get("prefer") or "auto"),
            )
        if name == "analyze_image":
            return await asyncio.to_thread(
                analyze_image,
                settings,
                path=str(args.get("path") or ""),
                mode=str(args.get("mode") or "describe"),
                prompt=args.get("prompt"),
                runner=self.vision_runner,
            )
        if name == "analyze_video":
            frames = args.get("max_frames")
            return await asyncio.to_thread(
                analyze_video,
                settings,
                path=str(args.get("path") or ""),
                interval=float(args.get("interval") or 2.0),
                max_frames=int(frames) if frames not in (None, "") else 8,
                transcribe=True if args.get("transcribe") is None else bool(args.get("transcribe")),
                vision_runner=self.vision_runner,
                extractor=self.video_extractor,
            )
        if name == "understand_screen":
            return await asyncio.to_thread(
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
            "generate_web_app",
        }:
            return self._render_module5(name, args)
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
        if name == "generate_presentation":
            return await asyncio.to_thread(
                generate_presentation,
                settings,
                title=str(args.get("title") or "Onyx презентация"),
                slides=args.get("slides"),
                theme=str(args.get("theme") or "dark"),
                filename=args.get("filename"),
                subtitle=args.get("subtitle"),
                author=args.get("author"),
            )
        if name == "convert_file":
            page = args.get("page")
            return await asyncio.to_thread(
                convert_file,
                settings,
                path=str(args.get("path") or ""),
                target=str(args.get("target") or args.get("format") or ""),
                output_name=args.get("output_name"),
                page=int(page) if page not in (None, "") else None,
            )
        if name == "generate_code":
            if self.llm is None:
                raise RuntimeError("липсва локален LLM за генериране на код")
            model = str(args.get("model") or resolve_coder_model(settings)["model"])
            return await generate_code(
                self.llm,
                prompt=str(args.get("prompt") or ""),
                language=str(args.get("language") or "python"),
                model=model,
            )
        if name == "explain_code":
            if self.llm is None:
                raise RuntimeError("липсва локален LLM за обяснение на код")
            model = str(args.get("model") or resolve_coder_model(settings)["model"])
            return await explain_code(
                self.llm,
                code=str(args.get("code") or ""),
                language=str(args.get("language") or "python"),
                model=model,
            )
        if name == "debug_code":
            if self.llm is None:
                raise RuntimeError("липсва локален LLM за debug")
            model = str(args.get("model") or resolve_coder_model(settings)["model"])
            return await debug_code(
                self.llm,
                code=str(args.get("code") or ""),
                error=str(args.get("error") or ""),
                language=str(args.get("language") or "python"),
                model=model,
            )
        if name == "execute_code":
            return await asyncio.to_thread(
                execute_code,
                settings,
                code=str(args.get("code") or ""),
                language=str(args.get("language") or "python"),
                timeout=30,
                runner=self.sandbox_runner,
            )
        if name == "analyze_data":
            return await asyncio.to_thread(
                analyze_data,
                settings,
                path=str(args.get("path") or ""),
                target=args.get("target"),
            )
        if name == "compute_math":
            variables = args.get("variables") if isinstance(args.get("variables"), dict) else None
            return compute_math(str(args.get("expression") or ""), variables)
        if name == "codex":
            return await asyncio.to_thread(codex_dispatch, settings, str(args.get("action") or "status"), args)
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
            return await self.computer.abrowse_platform(
                str(args.get("url") or ""), int(args.get("steps") or 3), agent_id=call.agent_id
            )
        if name == "manage_plugins":
            if self.plugins is None:
                raise RuntimeError("липсва plugin store")
            return await asyncio.to_thread(self.plugins.dispatch, args, call.agent_id)
        if name == "connector_action":
            if self.connectors is None:
                raise RuntimeError("липсва connector store")
            return await asyncio.to_thread(self.connectors.dispatch, args, call.agent_id)
        if name == "sync_data":
            if self.sync is None:
                raise RuntimeError("липсва sync engine")
            return await asyncio.to_thread(self.sync.dispatch, args, call.agent_id)
        raise RuntimeError(f"няма dispatcher за {name}")

    def _calculate_car_import(self, args: dict[str, Any]) -> dict[str, Any]:
        from core.car_import import calculate_turnkey_import, format_breakdown_bg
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
                extra[key] = convert_to_eur(extra[key], str(code), settings=self.settings)["eur"]
        price = _amount(args.get("price"), "price")
        result = calculate_turnkey_import(str(args.get("origin") or ""), price, settings=self.settings, **extra)
        return {**result, "table": format_breakdown_bg(result)}

    def _propose_skill_or_tool(self, args: dict[str, Any], call: ToolCall) -> dict[str, Any]:
        if self.proposals is None:
            raise RuntimeError("липсва proposal store")
        created = self.proposals.create(
            {
                **args,
                "agent_id": call.agent_id or args.get("agent_id"),
                "conversation_id": call.conversation_id,
            }
        )
        return {"skill_proposal": created}

    def _render_visual_card(self, args: dict[str, Any], call: ToolCall) -> dict[str, Any]:
        from core.visual_cards import VisualCardError, build_card, validate_card

        if self.visual_cards is None:
            raise RuntimeError("липсва visual card store")
        try:
            payload = args.get("payload") or build_card(
                str(args.get("topic") or "Onyx план"),
                str(args.get("card_type") or "composite"),
            )
            card = validate_card(payload) if args.get("payload") else payload
        except VisualCardError as exc:
            raise RuntimeError(str(exc)) from exc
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

    def _render_module5(self, name: str, args: dict[str, Any]) -> dict[str, Any]:
        from core.tools.dynamic_ui import (
            DynamicUIError,
            sample_chart,
            sample_dynamic_ui,
            sample_form,
            sample_interactive_card,
            sample_map,
            sample_table,
            sample_web_app,
            validate_chart,
            validate_dynamic_ui,
            validate_form,
            validate_interactive_card,
            validate_map,
            validate_table,
            validate_web_app,
        )

        topic = str(args.get("topic") or args.get("title") or "Onyx")
        payload = args.get("payload") if isinstance(args.get("payload"), dict) else args
        try:
            if name == "render_dynamic_ui":
                spec = payload if payload.get("layout") else sample_dynamic_ui(topic)
                return validate_dynamic_ui(spec)
            if name == "render_interactive_card":
                spec = payload if payload.get("facts") else sample_interactive_card(topic)
                return validate_interactive_card(spec)
            if name == "render_chart":
                spec = payload if payload.get("series") or payload.get("slices") else sample_chart(topic)
                return validate_chart(spec)
            if name == "render_form":
                spec = payload if payload.get("fields") else sample_form(topic)
                return validate_form(spec)
            if name == "render_table":
                spec = payload if payload.get("columns") else sample_table(topic)
                return validate_table(spec)
            if name == "render_map":
                spec = payload if payload.get("markers") else sample_map(topic)
                return validate_map(spec)
            spec = payload if payload.get("html") or payload.get("document") else sample_web_app(topic)
            return validate_web_app(spec)
        except DynamicUIError as exc:
            raise RuntimeError(str(exc)) from exc

    def _manage_canvas(self, args: dict[str, Any], call: ToolCall) -> dict[str, Any]:
        from core.canvas import CanvasError, manage_canvas

        if self.canvas is None:
            raise RuntimeError("липсва canvas store")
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
        preview = json.dumps(result, ensure_ascii=False, default=str)[:1000]
        safe_args = arguments
        if name in {"connector_action", "manage_plugins", "sync_data"}:
            from core.crypto import redact_mapping

            safe_args = redact_mapping(arguments)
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
                    arguments=arguments,
                    ok=record["ok"],
                    result_preview=preview,
                    error=record["error"],
                    agent_id=agent_id,
                )
            except Exception:
                pass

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
