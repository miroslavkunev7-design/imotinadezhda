"""Module 8 (№47 and №48): multi-document reading and PDF text replacement that keeps the layout."""

from __future__ import annotations

import asyncio
import base64
import io
from pathlib import Path
from typing import Any

from pypdf import PdfReader
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Table, TableStyle

from core.config import Settings
from core.office_485 import labelled_document_context, parse_pdf_replacements
from core.site_chat import (
    SiteChat,
    SiteChatRequest,
    document_intent,
    extract_labelled_documents,
    inline_documents,
    site_media_dir,
)
from core.tools.doc_edit import replace_pdf_bytes

Q48 = (
    "В приложения двустраничен PDF поправи само името на тестовия продукт "
    "(от „Стар Продукт X“ на „Нов Продукт Y“), запази таблицата и върни новия PDF."
)
Q47 = "Прочети двата тестови документа. Извади разликите по суми и срокове и отбележи коя информация липсва."
OLD_NAME = "Стар Продукт X"
NEW_NAME = "Нов Продукт Y"
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"


class FakePrepared:
    def __init__(self, text: str) -> None:
        self.messages = [{"role": "user", "content": text}]


class BoomLLM:
    async def complete(self, *args: Any, **kwargs: Any) -> dict[str, Any]:
        raise AssertionError("Module 8 native docs must not need a successful model call")

    async def chat(self, *args: Any, **kwargs: Any) -> str:
        raise AssertionError("Module 8 native docs must not need a successful model call")


def _settings(tmp_path: Path) -> Settings:
    workspace = tmp_path / "workspace"
    workspace.mkdir()
    return Settings(
        postgres_password="p",
        onyx_api_token="site-only",
        onyx_site_token="site-only",
        onyx_workspace_dir=workspace,
        onyx_memory_dir=tmp_path / "memory",
        onyx_skills_dir=tmp_path / "skills",
        onyx_upload_max_mb=20,
    )


def _b64(raw: bytes) -> str:
    return base64.b64encode(raw).decode("ascii")


def _two_page_pdf() -> bytes:
    pdfmetrics.registerFont(TTFont("DejaVu", FONT))
    style = ParagraphStyle("n", fontName="DejaVu", fontSize=12, leading=16)
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4)
    table = Table(
        [["Количество", "Цена", "Сума"], ["2", "150.00 лв", "300.00 лв"], ["Общо", "", "300.00 лв"]],
        colWidths=[120, 120, 120],
    )
    table.setStyle(TableStyle([
        ("FONTNAME", (0, 0), (-1, -1), "DejaVu"),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.black),
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#E8EEF6")),
    ]))
    doc.build([
        Paragraph("Оферта за тестов продукт", style),
        Paragraph(f"Продукт: {OLD_NAME}", style),
        table,
        Paragraph("Сума по офертата: 300.00 лв", style),
        PageBreak(),
        Paragraph("Страница 2: условия", style),
        Paragraph("Срок на доставка: петък", style),
        Paragraph("Плащане до 12 януари.", style),
    ])
    return buf.getvalue()


def _pdf_text(raw: bytes) -> tuple[str, list[str]]:
    reader = PdfReader(io.BytesIO(raw))
    pages = [(page.extract_text() or "") for page in reader.pages]
    return "\n".join(pages), pages


def test_48_parse_bulgarian_quotes() -> None:
    pairs = parse_pdf_replacements(Q48)
    assert pairs == [{"find": OLD_NAME, "replace": NEW_NAME}]
    assert document_intent(Q48, True, False) == ("replace_pdf", {})
    assert parse_pdf_replacements('replace "Old Name" with "New Name"')[0]["replace"] == "New Name"
    assert parse_pdf_replacements("замени „Алфа“ с „Бета“")[0] == {"find": "Алфа", "replace": "Бета"}


def test_48_replace_keeps_pages_table_and_cyrillic() -> None:
    raw = _two_page_pdf()
    before, before_pages = _pdf_text(raw)
    assert len(before_pages) == 2
    assert OLD_NAME in before and "300.00" in before and "петък" in before
    edited, info = replace_pdf_bytes(raw, OLD_NAME, NEW_NAME)
    text, pages = _pdf_text(edited)
    assert info["pages"] == 2 and len(pages) == 2
    assert NEW_NAME in text
    assert OLD_NAME not in text
    assert "Количество" in text and "150.00" in text and "300.00" in text
    assert "петък" in text and "12 януари" in text
    assert "???" not in text and "□" not in text


def test_48_native_chat_returns_downloadable_pdf(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    chat = SiteChat(settings, BoomLLM())
    raw = _two_page_pdf()
    messages = [{
        "role": "user",
        "content": Q48,
        "files": [{"name": "oferta.pdf", "mime": "application/pdf", "data": _b64(raw)}],
    }]
    docs = inline_documents(messages)
    assert len(docs) == 1 and docs[0][1] == "pdf"
    native = asyncio.run(chat._native_docs(SiteChatRequest(messages=messages), FakePrepared(Q48)))
    assert native is not None
    content = native[0]["content"]
    assert "/sm/" in content and ".pdf" in content
    assert "<" not in content
    assert OLD_NAME in content and NEW_NAME in content
    assert "2 страници" in content
    saved = list(site_media_dir(settings).glob("*.pdf"))
    assert saved
    text, pages = _pdf_text(saved[-1].read_bytes())
    assert len(pages) == 2
    assert NEW_NAME in text and OLD_NAME not in text
    assert "300.00" in text and "Количество" in text
    assert native[1]["total_tokens"] == 0


def test_47_two_documents_are_labelled_in_full() -> None:
    first = (
        "Оферта Алфа\n"
        "Сума: 1200 лв\n"
        "Срок: петък\n"
        "Плащане: банков превод\n"
    ).encode("utf-8")
    second = (
        "Оферта Бета\n"
        "Сума: 1500 лв\n"
        "Плащане: банков превод\n"
    ).encode("utf-8")
    messages = [{
        "role": "user",
        "content": Q47,
        "files": [
            {"name": "alfa.txt", "mime": "text/plain", "data": _b64(first)},
            {"name": "beta.txt", "mime": "text/plain", "data": _b64(second)},
        ],
    }]
    docs = inline_documents(messages)
    assert [item[0] for item in docs] == ["alfa.txt", "beta.txt"]
    extracted = extract_labelled_documents(docs)
    assert len(extracted) == 2
    context = labelled_document_context(extracted)
    assert "=== Документ 1: alfa.txt ===" in context
    assert "=== Документ 2: beta.txt ===" in context
    assert "1200 лв" in context and "1500 лв" in context
    assert "петък" in context
    assert context.index("Документ 1") < context.index("Документ 2")
    assert "Срок: петък" in extracted[0][1]
    assert "Срок:" not in extracted[1][1]


def test_47_native_compare_reports_amounts_deadlines_and_missing(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    chat = SiteChat(settings, BoomLLM())
    first = "Договор А\nСума: 1200 лв\nСрок: петък\nМясто: Шумен\n".encode("utf-8")
    second = "Договор Б\nСума: 1500 лв\nМясто: Шумен\n".encode("utf-8")
    messages = [{
        "role": "user",
        "content": Q47,
        "files": [
            {"name": "dogovor-a.txt", "mime": "text/plain", "data": _b64(first)},
            {"name": "dogovor-b.txt", "mime": "text/plain", "data": _b64(second)},
        ],
    }]
    native = asyncio.run(chat._native_docs(SiteChatRequest(messages=messages), FakePrepared(Q47)))
    assert native is not None
    content = native[0]["content"]
    assert "=== Документ 1: dogovor-a.txt ===" in content
    assert "=== Документ 2: dogovor-b.txt ===" in content
    assert "1200" in content and "1500" in content
    assert "петък" in content
    assert "липсва" in content.lower()
    assert native[1]["total_tokens"] == 0


def test_site_chat_request_accepts_codex_and_legacy_effort_levels() -> None:
    messages = [{"role": "user", "content": "Здравей"}]
    for effort in ("light", "medium", "high", "xhigh", "max", "ultra", "basic", "pro"):
        body = SiteChatRequest(messages=messages, effort=effort)
        assert body.effort in {"light", "medium", "high", "xhigh", "max", "ultra"}
    assert SiteChatRequest(messages=messages, effort="basic").effort == "light"
    assert SiteChatRequest(messages=messages, effort="pro").effort == "medium"
    assert SiteChatRequest(messages=messages, effort="ultracode").effort == "max"
    assert SiteChatRequest(messages=messages, effort="extra_high").effort == "xhigh"
