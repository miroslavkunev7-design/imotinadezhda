"""The document tools as the model and the API call them: what they are called with, and what comes back to the model."""

from __future__ import annotations

import asyncio
from typing import Any

from core.config import Settings
from core.tools import doc_blocks, doc_read, doc_templates
from core.tools.deck_plan import plan_slides
from core.tools.doc_io import DocumentError, source_file
from core.tools.documents import edit_document, read_document, write_report
from core.tools.file_convert import convert_file
from core.tools.presentations import generate_presentation

# Толкова знака от един файл стигат до модела наведнъж. Останалото се иска с въпрос, страница или offset.
READ_CHARS = 6_000
_TEXT = {"type": "string"}
_NUMBER = {"type": "integer"}
_ROWS = {"type": "array", "items": {"type": "array"}}
_LINES = {"type": "array", "items": _TEXT}
EDIT_ACTIONS = [
    "replace", "add_paragraph", "add_section", "add_table", "add_row", "delete_paragraph", "update_cell", "set_range", "clear_range", "set_formula", "add_total",
    "delete_row", "delete_column", "sort", "filter", "number_format", "add_sheet", "add_page", "merge", "extract_pages", "delete_pages", "rotate_pages", "split",
    "set_slide", "add_slide", "delete_slide", "move_slide", "restore",
]

SCHEMAS: dict[str, dict[str, Any]] = {
    "documents": {
        "name": "documents",
        "description": (
            "Чете файл (PDF, скан, Word, Excel, CSV, PowerPoint, текст, снимка) или прави нов. "
            'read: path, query=въпросът; page и to_page; за таблица sheet, cells "A1:D20", group_by и column. '
            'write: kind=pdf|docx|xlsx|csv|md|txt, title, paragraphs ["абзац"], rows [["Вид","Сума"],["Такса",100]], '
            'sections [{"heading":"..","paragraphs":[".."],"bullets":[".."],"table":[[".."]]}], letterhead=true за бланка. '
            'templates: списък на шаблоните. fill: template "договор за наем", values {"наемател":".."} само с казаното от човека, kind docx|pdf; за допълване path на вече попълнения.'
        ),
        "timeout_seconds": 150,
        "parameters": {
            "type": "object",
            "required": ["action"],
            "properties": {
                "action": {"type": "string", "enum": ["read", "write", "templates", "fill"]},
                "path": _TEXT,
                "query": _TEXT,
                "kind": {"type": "string", "enum": ["pdf", "docx", "xlsx", "csv", "md", "txt"]},
                "title": _TEXT,
                "paragraphs": _LINES,
                "sections": {
                    "type": "array",
                    "items": {"type": "object", "properties": {"heading": _TEXT, "level": _NUMBER, "paragraphs": _LINES, "bullets": _LINES, "table": _ROWS}},
                },
                "rows": _ROWS,
                "values": {"type": "object"},
                "template": _TEXT,
                "filename": _TEXT,
                "letterhead": {"type": "boolean"},
                "page": _NUMBER,
                "to_page": _NUMBER,
                "offset": _NUMBER,
                "sheet": _TEXT,
                "cells": _TEXT,
                "group_by": _TEXT,
                "column": _TEXT,
            },
        },
    },
    "edit_document": {
        "name": "edit_document",
        "description": (
            "Променя съществуващ файл; предишният вид се пази и action=restore го връща. "
            "Excel: update_cell (cell, value), set_range (range, values), set_formula (cell, formula), add_total (ред със сбор), add_row (row), delete_row (index), delete_column, "
            "sort и filter (column, value), number_format, add_sheet. Word: replace (find, replace), add_paragraph (paragraph), add_section, add_table (rows), add_row, delete_paragraph (find). "
            "PDF: replace (find, replace), add_page (paragraphs), merge (paths), extract_pages, delete_pages, rotate_pages (pages \"2-4\", angle), split. PowerPoint: set_slide, add_slide, delete_slide, move_slide (index, slide, to), replace. "
            "С output_name резултатът е нов файл."
        ),
        "timeout_seconds": 120,
        "parameters": {
            "type": "object",
            "required": ["path", "action"],
            "properties": {
                "path": _TEXT,
                "action": {"type": "string", "enum": EDIT_ACTIONS},
                "find": _TEXT,
                "replace": _TEXT,
                "cell": _TEXT,
                "value": {},
                "range": _TEXT,
                "values": _ROWS,
                "formula": _TEXT,
                "sheet": _TEXT,
                "column": _TEXT,
                "row": {"type": "array"},
                "rows": _ROWS,
                "index": _NUMBER,
                "to": _NUMBER,
                "paragraph": _TEXT,
                "paragraphs": _LINES,
                "title": _TEXT,
                "sections": {"type": "array", "items": {"type": "object"}},
                "slide": {"type": "object"},
                "pages": _TEXT,
                "angle": {"type": "integer", "enum": [90, 180, 270]},
                "paths": _LINES,
                "merge_path": _TEXT,
                "table": _NUMBER,
                "descending": {"type": "boolean"},
                "format": _TEXT,
                "output_name": _TEXT,
            },
        },
    },
    "generate_presentation": {
        "name": "generate_presentation",
        "description": (
            "Прави PowerPoint презентация. slides е списък от слайдове: "
            '{"title":"Предимства","bullets":["Юг","Асансьор"]}, {"title":"Цена","type":"kpi","metrics":[{"label":"Цена","value":"145 000 €"}]}, '
            '{"title":"Разходи","type":"table","headers":["Вид","Сума"],"rows":[["Такса","100"]]}, {"title":"Хол","type":"image","image_path":"uploads/1.jpg"}, '
            '{"title":"Сравнение","type":"comparison","left_title":"А","left":[".."],"right_title":"Б","right":[".."]}. '
            "От готов файл: path вместо slides. slide_count=колко слайда. theme dark или corporate-blue."
        ),
        "timeout_seconds": 240,
        "parameters": {
            "type": "object",
            "required": ["title"],
            "properties": {
                "title": _TEXT,
                "slides": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "required": ["title"],
                        "properties": {
                            "title": _TEXT, "type": {"type": "string", "enum": ["title", "section", "bullets", "comparison", "kpi", "table", "image"]}, "bullets": _LINES, "notes": _TEXT,
                            "metrics": {"type": "array"}, "headers": _LINES, "rows": _ROWS, "image_path": _TEXT, "left": _LINES, "right": _LINES,
                        },
                    },
                },
                "path": _TEXT,
                "slide_count": {"type": "integer", "minimum": 1, "maximum": 20},
                "source_text": _TEXT,
                "subtitle": _TEXT,
                "theme": {"type": "string", "enum": ["dark", "corporate-blue"]},
                "filename": _TEXT,
                "author": _TEXT,
            },
        },
    },
    "convert_file": {
        "name": "convert_file",
        "description": (
            "Превръща файл в друг вид: Word, Excel, PowerPoint, CSV, снимка или текст в PDF; PDF или скан в Word, Excel, текст или снимки; Excel в CSV и обратно. "
            "target=pdf|docx|xlsx|csv|png|jpg|webp|txt|md|html. path е файл или списък от снимки за един общ PDF. page=само тази страница."
        ),
        "timeout_seconds": 150,
        "parameters": {
            "type": "object",
            "required": ["path", "target"],
            "properties": {
                "path": {"type": ["string", "array"], "items": _TEXT},
                "target": {"type": "string", "enum": ["pdf", "docx", "xlsx", "csv", "png", "jpg", "webp", "txt", "md", "html"]},
                "output_name": _TEXT,
                "page": _NUMBER,
            },
        },
    },
    "find_files": {
        "name": "find_files",
        "description": (
            "Намира файл на човека по име и по това, което пише в него: query=думите, kind=pdf|word|excel|presentation|picture|text. Без query дава последните. "
            "Връща path за documents, edit_document и convert_file."
        ),
        "timeout_seconds": 60,
        "parameters": {
            "type": "object",
            "properties": {"query": _TEXT, "kind": _TEXT, "limit": {"type": "integer", "minimum": 1, "maximum": 20}},
        },
    },
}


async def run_document_tool(name: str, args: dict[str, Any], settings: Settings, llm: Any = None, library: Any = None, agent_id: str | None = None, conversation_id: str | None = None) -> dict[str, Any]:
    """Slow work runs in a thread, so other chats keep moving."""
    if name == "find_files":
        if library is None:
            raise DocumentError("търсенето във файловете не е включено")
        return await library.search(agent_id, str(args.get("query") or ""), str(args.get("kind") or ""), whole(args.get("limit")) or 8, names=[str(item) for item in args.get("names") or []])
    if name == "edit_document":
        rest = {key: value for key, value in args.items() if key not in {"path", "action", "output_name"} and value is not None}
        return await asyncio.to_thread(edit_document, settings, str(args.get("path") or ""), str(args.get("action") or ""), args.get("output_name"), **rest)
    if name == "convert_file":
        path = args.get("path") or args.get("paths")
        return await asyncio.to_thread(
            convert_file, settings, path if isinstance(path, list) else str(path or ""), str(args.get("target") or args.get("format") or ""), args.get("output_name"), whole(args.get("page"))
        )
    if name == "generate_presentation":
        return await _presentation(args, settings, llm)
    action = str(args.get("action") or "read").strip().lower()
    if action == "read":
        return await asyncio.to_thread(_read, settings, args)
    if action == "templates":
        rows = await asyncio.to_thread(doc_templates.list_templates, settings)
        return {"read": True, "templates": [{"title": row["title"], "fields": row["fields"], "own": row["own"]} for row in rows if not row["letterhead"]]}
    if action == "fill":
        return await asyncio.to_thread(
            doc_templates.fill_template, settings, str(args.get("template") or ""), args.get("values"), args.get("output_name") or args.get("filename"),
            str(args.get("kind") or "docx"), str(args.get("path") or ""), str(conversation_id or ""),
        )
    return await asyncio.to_thread(
        write_report, settings, filename=args.get("filename") or None, kind=str(args.get("kind") or _kind_of(args)), title=str(args.get("title") or ""),
        rows=args.get("rows"), paragraphs=args.get("paragraphs"), sections=args.get("sections"), letterhead=args.get("letterhead") in (True, "true", "да", 1),
    )


def _kind_of(args: dict[str, Any]) -> str:
    """Without a kind the name of the file says it, then the content: only rows are a table."""
    ending = str(args.get("filename") or "").rpartition(".")[2].lower()
    if ending in {"pdf", "docx", "xlsx", "csv", "md", "txt"}:
        return ending
    return "xlsx" if args.get("rows") and not (args.get("paragraphs") or args.get("sections")) else "docx"


def _read(settings: Settings, args: dict[str, Any]) -> dict[str, Any]:
    """What the model gets of a file: the text that answers, and what was left out. Never the whole table twice."""
    limit = min(max(whole(args.get("limit")) or READ_CHARS, 500), 20_000)
    found = read_document(
        settings, str(args.get("path") or ""), query=str(args.get("query") or ""), page=whole(args.get("page")), to_page=whole(args.get("to_page")), offset=whole(args.get("offset")) or 0,
        limit=limit, sheet=args.get("sheet"), cells=args.get("cells") or args.get("range"), group_by=args.get("group_by"), column=args.get("column"),
    )
    for key in ("sheets", "rows", "groups"):
        found.pop(key, None)
    if found.get("sections"):
        found["sections"] = [item["title"] for item in found["sections"][:25]]
    if found.get("formulas"):
        found["formulas"] = {name: dict(list(cells.items())[:30]) for name, cells in found["formulas"].items()}
    return found


async def _presentation(args: dict[str, Any], settings: Settings, llm: Any) -> dict[str, Any]:
    title, slides = str(args.get("title") or "").strip(), args.get("slides")
    path, text = str(args.get("path") or args.get("source") or "").strip(), str(args.get("source_text") or "").strip()
    if not slides and (path or text):
        blocks = await asyncio.to_thread(_source_blocks, settings, path) if path else doc_blocks.from_markdown(text)
        title, slides = await plan_slides(llm, blocks, title, whole(args.get("slide_count")) or 0)
    elif not slides and whole(args.get("slide_count")):
        raise DocumentError("няма материал за слайдовете. Дай текста, данните или файла, от който да ги направя")
    return await asyncio.to_thread(
        generate_presentation, settings, title=title or "Презентация", slides=slides, theme=str(args.get("theme") or ("corporate-blue" if path else "dark")),
        filename=args.get("filename"), subtitle=args.get("subtitle"), author=args.get("author"),
    )


def _source_blocks(settings: Settings, path: str) -> list[Any]:
    target = source_file(settings, path)
    if target.suffix.lower() not in doc_read.READABLE:
        raise DocumentError(doc_read.WRONG_KIND)
    blocks = doc_read.load(settings, target).blocks
    if not any(block.text.strip() or block.rows for block in blocks):
        raise DocumentError(f"в {target.name} няма текст за презентация")
    return blocks


def whole(value: Any) -> int | None:
    """The model writes page numbers also as „3“ or 3.0."""
    try:
        return int(float(value)) if value not in (None, "", False) else None
    except (TypeError, ValueError):
        return None
