"""Unified local tool registry with schemas, timeouts, and audit logs."""

from __future__ import annotations

import asyncio
import json
import logging
import re
import shutil
import threading
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

from core.config import Settings
from core.permissions import classify_risk, risky_arguments, tool_label
from core.redact import hide_secrets
from core.textmatch import web_data
from core.tools.code_sandbox import run_code_sandbox
from core.tools.codex import dispatch as codex_dispatch
from core.tools.codex import resolve_coder_model
from core.tools.coding import analyze_data, compute_math, debug_code, execute_code, explain_code, generate_code
from core.tools.documents import edit_document, read_document, write_report
from core.tools.file_convert import convert_file
from core.tools.images import edit_image, generate_image
from core.tools.ocr import extract_ocr
from core.tools.screen_vision import understand_screen
from core.tools.video import analyze_video
from core.tools.vision import analyze_image
from core.tools.pdf_translate import apply_letterhead_pdf, translate_document_pdf
from core.tools.presentations import generate_presentation
from core.tools.translate_edit import edit_text, translate_document, translate_text
from core.tools.web_browse import web_browse
from core.tools.web_search import web_search
from core.when import settled

log = logging.getLogger("onyx.tools")

# Инструментите, чийто резултат е написан от чужди хора.
WEB_TOOLS = {
    "web_search", "web_browse", "browse_platform", "computer_navigate", "connector_action", "manage_plugins", "sync_data",
}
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
                "kind": {"type": "string"},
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
                "action": {"type": "string"},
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
                "action": {"type": "string"},
                "output_name": {"type": "string"},
                "width": {"type": "integer"},
                "height": {"type": "integer"},
                "box": {"type": "array"},
                "angle": {"type": "number"},
                "text": {"type": "string"},
                "brightness": {"type": "number"},
                "contrast": {"type": "number"},
                "image_filter": {"type": "string"},
                "fmt": {"type": "string"},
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
        "description": "Локален OCR: tesseract или vision модел чете текст от снимка, PDF или документ. Module 6 #39.",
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
        "description": "Локален vision анализ на PNG/JPG/WEBP: describe, objects, ocr_extract, real_estate_inspect, car_damage_inspect. Module 6 #38.",
        "timeout_seconds": 120,
        "parameters": {
            "type": "object",
            "required": ["path"],
            "properties": {
                "path": {"type": "string"},
                "mode": {"type": "string"},
                "prompt": {"type": "string"},
            },
        },
    },
    "analyze_video": {
        "name": "analyze_video",
        "description": "Локален видео анализ: кадри с ffmpeg, Whisper транскрипт и сцена по сцена обобщение. Module 6 #40.",
        "timeout_seconds": 300,
        "parameters": {
            "type": "object",
            "required": ["path"],
            "properties": {
                "path": {"type": "string"},
                "interval": {"type": "number"},
                "max_frames": {"type": "integer"},
                "transcribe": {"type": "boolean"},
            },
        },
    },
    "understand_screen": {
        "name": "understand_screen",
        "description": "Разбира екран от Компютър или качена снимка: бутони, форми, грешки, цени, следващи стъпки. Module 6 #41.",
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
        "description": "Създава локална автоматизация от текст или готова рутина.",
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
                "card_type": {"type": "string"},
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
        "description": "Пуска, паузира, обновява или трие автоматизация.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "required": ["action"],
            "properties": {
                "action": {"type": "string", "enum": ["list", "run", "pause", "resume", "delete"]},
                "id": {"type": "string"},
                "slug": {"type": "string"},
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
                "target": {"type": "string"},
                "output_name": {"type": "string"},
                "page": {"type": "integer"},
            },
        },
    },
    "generate_code": {
        "name": "generate_code",
        "description": "Генерира код локално с coder/core модела. Module 4 #21.",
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
        "description": "Обяснява подаден код на български. Module 4 #22.",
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
        "description": "Диагностицира грешка в код и предлага поправка. Module 4 #23.",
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
        "description": "Изпълнява Python или Bash в изолирания sandbox. Module 4 #24.",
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
        "description": "Смята статистики и корелации върху локален CSV/JSON. Module 4 #25.",
        "timeout_seconds": 20,
        "parameters": {
            "type": "object",
            "required": ["path"],
            "properties": {"path": {"type": "string"}, "target": {"type": "string"}},
        },
    },
    "compute_math": {
        "name": "compute_math",
        "description": "Смята математически израз без eval. Module 4 #26.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "required": ["expression"],
            "properties": {"expression": {"type": "string"}, "variables": {"type": "object"}},
        },
    },
    "codex": {
        "name": "codex",
        "description": "Локален repo агент: workspace, търсене, четене, patch, git и тестове. Module 4 #27.",
        "timeout_seconds": 90,
        "parameters": {
            "type": "object",
            "required": ["action"],
            "properties": {
                "action": {"type": "string"},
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
        "description": "Рендира безопасен JSON UI (карти, мрежи, табове, метрики). Module 5 #28.",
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
        "description": "Интерактивна карта с факти и действия. Module 5 #29.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "properties": {"title": {"type": "string"}, "topic": {"type": "string"}, "payload": {"type": "object"}},
        },
    },
    "render_chart": {
        "name": "render_chart",
        "description": "Локална графика bar/line/donut без CDN. Module 5 #30.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "properties": {"title": {"type": "string"}, "topic": {"type": "string"}, "chart": {"type": "string"}, "series": {"type": "array"}, "payload": {"type": "object"}},
        },
    },
    "render_form": {
        "name": "render_form",
        "description": "Локална форма с полета за Studio. Module 5 #31.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "properties": {"title": {"type": "string"}, "topic": {"type": "string"}, "fields": {"type": "array"}, "payload": {"type": "object"}},
        },
    },
    "render_table": {
        "name": "render_table",
        "description": "Интерактивна таблица с търсене, сортиране и CSV. Module 5 #32.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "properties": {"title": {"type": "string"}, "topic": {"type": "string"}, "columns": {"type": "array"}, "rows": {"type": "array"}, "payload": {"type": "object"}},
        },
    },
    "render_map": {
        "name": "render_map",
        "description": "Карта OpenStreetMap с маркери и маршрути, без API ключ. Module 5 #33.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "properties": {"title": {"type": "string"}, "topic": {"type": "string"}, "markers": {"type": "array"}, "polylines": {"type": "array"}, "payload": {"type": "object"}},
        },
    },
    "generate_web_app": {
        "name": "generate_web_app",
        "description": "Локален HTML/CSS/JS преглед в sandbox iframe. Module 5 #34.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "properties": {"title": {"type": "string"}, "topic": {"type": "string"}, "html": {"type": "string"}, "css": {"type": "string"}, "js": {"type": "string"}, "payload": {"type": "object"}},
        },
    },
    "manage_canvas": {
        "name": "manage_canvas",
        "description": "Създава и редактира Canvas документи в SQLite на агента. Module 5 #35.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "properties": {
                "action": {"type": "string"},
                "id": {"type": "string"},
                "title": {"type": "string"},
                "content": {"type": "string"},
                "kind": {"type": "string"},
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
                "provider": {"type": "string", "enum": ["mail", "calendar", "google_drive", "notion", "slack", "github"]},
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
            },
        },
    },
}


# Търсенето и страниците минават през проучването (NEED_RESEARCH), а не през ръчно извикване.
PROMPT_HIDDEN = {"web_search", "web_browse", "computer_navigate", "browse_platform"}
# Тези се показват само с това, което агентът наистина има: включени разширения и свързани приложения.
INTEGRATIONS = {"manage_plugins", "connector_action", "sync_data"}
NOT_KNOWN_IF_DONE = "услугата не отговори навреме; провери там дали е станало, преди да опиташ пак"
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

    def tools_prompt(self, allowed: list[str] | None = None, excluded: set[str] | None = None, agent_id: str | None = None) -> str:
        hidden = PROMPT_HIDDEN | INTEGRATIONS | (excluded or set())
        permissions = getattr(self, "permissions", None)
        blocked = permissions.blocked_tools(agent_id) if permissions is not None else set()
        hidden |= blocked
        rows = [
            f"- {name}({', '.join(list(schema['parameters']['properties'])[:9])}): {schema['description']}"
            for name, schema in TOOL_SCHEMAS.items()
            if (not allowed or name in allowed) and name not in hidden
        ]
        rows += self._integration_rows({name for name in INTEGRATIONS if (not allowed or name in allowed) and name not in blocked | (excluded or set())}, agent_id)
        if not rows:
            return ""
        names = {name for name in TOOL_SCHEMAS if (not allowed or name in allowed) and name not in hidden}
        lines = [
            "Вътрешни инструменти. Те са само за теб: не ги изброявай, не ги назовавай и не говори за тях.",
            *rows,
            "Когато задачата наистина изисква инструмент (файл, превод на документ, рутина, сметка за внос, точна сметка с числа), "
            "първият ред на отговора е само това, без друг текст:",
            'TOOL_CALL {"name":"...","arguments":{...}}',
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
    ) -> dict[str, Any]:
        """``review`` is a reason to ask the person first, whatever the rights of the agent say."""
        tool = (name or "").strip()
        args = arguments if isinstance(arguments, dict) else {}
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
        if self.permissions is not None:
            subject = "" if bypass_policy else await self._subject(tool, args, agent)
            decision = self._authorize(tool, args, agent, conversation_id, review, agreed=bypass_policy, subject=subject)
            if decision is not None:
                return decision
        timeout = int(TOOL_SCHEMAS[tool]["timeout_seconds"])
        try:
            call = ToolCall(agent, conversation_id, self.settings_for(agent))
            self.ensure_workspace(call.settings)
            payload = await asyncio.wait_for(self._dispatch(tool, args, call), timeout=timeout)
            result = {"ok": True, "tool": tool, "result": web_data(payload) if tool in WEB_TOOLS else payload}
        except TimeoutError:
            result = {"ok": False, "tool": tool, "error": NOT_KNOWN_IF_DONE if tool in INTEGRATIONS else f"времето от {timeout} секунди изтече"}
        except Exception as exc:
            result = {"ok": False, "tool": tool, "error": str(exc) or type(exc).__name__}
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
        policy = self.plugins.judge(agent_id, args) if plugin_call else self.permissions.get_policy(tool, agent_id)
        if policy == "blocked":
            return self._refuse(tool, args, agent_id, f"„{label}“ е блокирано за този агент в правата му")
        if agreed:
            return None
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

    async def run_from_text(
        self,
        text: str,
        allowed: list[str] | None = None,
        agent_id: str | None = None,
        conversation_id: str | None = None,
        limit: int = 4,
    ) -> list[dict[str, Any]]:
        results = []
        for call in parse_tool_calls(text)[:limit]:
            name = call["name"]
            plugin = name not in TOOL_SCHEMAS and self.plugins is not None and self.plugins.resolve(agent_id, name)
            if allowed and ("manage_plugins" if plugin else name) not in allowed:
                results.append({"ok": False, "error": f"„{tool_label(name)}“ не е разрешено за този агент"})
                continue
            results.append(
                await self.run(name, call.get("arguments") or {}, agent_id=agent_id, conversation_id=conversation_id)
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
                title=str(args.get("title") or "Onyx report"),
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
        if name == "browse_platform":
            if self.computer is None:
                raise RuntimeError("липсва локален компютър")
            return await self.computer.abrowse_platform(
                str(args.get("url") or ""), int(args.get("steps") or 3), agent_id=call.agent_id
            )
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
        from core.automation.nl_compiler import compile_nl_routine

        if self.automation_store is None:
            raise RuntimeError("липсва automation store")
        given = args.get("routine")
        text = str(args.get("text") or "")
        if isinstance(given, dict) and given.get("trigger_type"):
            routine = given
        else:
            # Моделът понякога слага тук изречението или измислено име, а не готова рутина.
            routine = compile_nl_routine(text or (given if isinstance(given, str) and " " in given else ""))
        created = self.automation_store.create_automation({**routine, "agent_id": call.agent_id})
        if self.automation_engine is not None and created.get("enabled"):
            self.automation_engine.schedule(created)
        return created

    async def _manage_automation(self, args: dict[str, Any], call: ToolCall) -> dict[str, Any]:
        if self.automation_store is None:
            raise RuntimeError("липсва automation store")
        action = str(args.get("action") or "list")
        if action == "list":
            return {"automations": self.automation_store.list_automations(call.agent_id)}
        automation = None
        if args.get("id"):
            automation = self.automation_store.get_automation(str(args["id"]))
        elif args.get("slug"):
            automation = self.automation_store.get_by_slug(str(args["slug"]))
        if not automation or (call.agent_id and str(automation.get("agent_id") or "") != call.agent_id):
            raise RuntimeError("автоматизацията не е намерена")
        automation_id = str(automation["id"])
        if action == "run":
            if self.automation_runner is None:
                raise RuntimeError("липсва automation runner")
            return await self.automation_runner.run(automation_id, trigger_source="tool")
        if action == "pause":
            updated = self.automation_store.update_automation(automation_id, {"enabled": False})
            if self.automation_engine is not None:
                self.automation_engine.unschedule(automation_id)
            return updated or automation
        if action == "resume":
            updated = self.automation_store.update_automation(automation_id, {"enabled": True})
            if self.automation_engine is not None and updated:
                self.automation_engine.schedule(updated)
            return updated or automation
        if action == "delete":
            if self.automation_engine is not None:
                self.automation_engine.unschedule(automation_id)
            return {"deleted": self.automation_store.delete_automation(automation_id)}
        raise RuntimeError(f"непознато действие: {action}")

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
