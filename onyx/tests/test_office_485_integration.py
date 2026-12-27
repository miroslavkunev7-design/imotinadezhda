"""Isolated checks for Onyx 7.3 office fixes №49–№52 and standing graphic-card defaults."""

from __future__ import annotations

import asyncio
import base64
import io
import json
from pathlib import Path
from typing import Any

import pytest
from docx import Document
from fastapi import FastAPI
from fastapi.testclient import TestClient
from openpyxl import load_workbook
from pptx import Presentation

from core.config import Settings
from core.office_485 import (
    build_purchase,
    deck_request,
    is_purchase,
    purchase_spec,
    slide_total,
    verify_deck,
)
from core.site_chat import (
    MAX_BODY,
    SiteChat,
    SiteChatRequest,
    _convert_target,
    build_pptx,
    build_xlsx,
    document_intent,
    gpt_light_default_theme,
    image_generation_request,
    inline_documents,
    site_media_dir,
)

WORD_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
PURCHASE_TEXT = "Купих 2 кг ябълки по 3.50 лв и 3 бр хляб по 1.20 лв. Общо 10.60 лв."
PURCHASE_DATA = {
    "currency": "лв",
    "items": ["2 кг ябълки по 3.50 лв", "3 бр хляб по 1.20 лв"],
    "checks": [["Общо 10.60 лв.", 1, 2]],
}


class FakePrepared:
    def __init__(self, text: str) -> None:
        self.messages = [{"role": "user", "content": text}]


class OfficeLLM:
    """Local model double: structured JSON for Word/Excel/PPTX, unused otherwise."""

    def __init__(self) -> None:
        self.chat_calls: list[dict[str, Any]] = []
        self.complete_calls: list[Any] = []

    async def chat(self, messages, model=None, response_format=None, options=None):
        self.chat_calls.append({"messages": messages, "model": model, "response_format": response_format})
        user = str(messages[-1].get("content") or "")
        if "tasks" in str(response_format) or "Задачи" in user or "таблица" in user.casefold():
            return json.dumps(
                {
                    "title": "Задачи по обекта",
                    "summary": "Код AB-12.",
                    "tasks": [
                        {"task": "Оглед на покрива", "owner": "Иван Петров", "deadline": "12 януари"},
                        {"task": "Оферта за ремонт", "owner": "Мария Георгиева", "deadline": "15 януари"},
                    ],
                },
                ensure_ascii=False,
            )
        if is_purchase(user) or "ябълки" in user:
            return json.dumps(PURCHASE_DATA, ensure_ascii=False)
        count = slide_total(user) or 3
        slides = [
            {"title": f"Тема {i}", "bullets": [f"Слайд {i} описва основната точка."]}
            for i in range(1, count + 1)
        ]
        return json.dumps({"title": "Продажби", "slides": slides}, ensure_ascii=False)

    async def complete(self, messages, model=None, options=None):
        self.complete_calls.append(messages)
        return {"message": {"content": json.dumps({"title": "Чернова", "sections": [{"paragraphs": ["Текст."]}]})}}


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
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


@pytest.fixture
def chat(settings: Settings) -> SiteChat:
    return SiteChat(settings, OfficeLLM())


def _docx_bytes(text: str = "Договор за наем на офис") -> bytes:
    buf = io.BytesIO()
    doc = Document()
    doc.add_paragraph(text)
    doc.save(buf)
    return buf.getvalue()


def _latest(folder: Path, suffix: str) -> Path:
    files = sorted(folder.glob(f"*.{suffix}"), key=lambda p: p.stat().st_mtime)
    assert files, f"няма записан .{suffix} файл"
    return files[-1]


def test_standing_defaults_are_preserved() -> None:
    field = SiteChatRequest.model_fields["deadline_ms"]
    assert field.default == 240_000
    bounds = {type(item).__name__: item for item in field.metadata}
    assert bounds["Ge"].ge == 1_000
    assert bounds["Le"].le == 900_000
    SiteChatRequest(messages=[{"role": "user", "content": "Здравей"}], deadline_ms=900_000)
    with pytest.raises(Exception):
        SiteChatRequest(messages=[{"role": "user", "content": "Здравей"}], deadline_ms=900_001)
    assert MAX_BODY == 2_000_000
    theme = gpt_light_default_theme()
    assert theme["bg"] == "#ffffff"
    assert theme["text"] == "#0f172a"
    assert theme["accent"] == "#16a34a"
    assert theme["accent_secondary"] == "#2563eb"
    assert theme["mode"] == "light"


def test_49_word_task_table_still_builds(chat: SiteChat, settings: Settings) -> None:
    question = (
        "Направи Word документ с таблица задачи, отговорник и срок: "
        "Иван Петров оглед на покрива до 12 януари; "
        "Мария Георгиева оферта за ремонт до 15 януари. Код AB-12."
    )
    reply = asyncio.run(chat._create_document_for_site("docx", question, FakePrepared(question), None))
    assert "Документ.docx" in reply
    assert chat.llm.chat_calls and not chat.llm.complete_calls
    doc = Document(str(_latest(site_media_dir(settings), "docx")))
    assert len(doc.tables) == 1
    assert [[cell.text for cell in row.cells] for row in doc.tables[0].rows] == [
        ["Задача", "Отговорник", "Срок"],
        ["Оглед на покрива", "Иван Петров", "12 януари"],
        ["Оферта за ремонт", "Мария Георгиева", "15 януари"],
    ]


def test_50_purchase_formulas_autocalc_and_currency() -> None:
    spec = purchase_spec(PURCHASE_TEXT, PURCHASE_DATA)
    rows = spec["sheets"][0]["rows"]
    assert rows[0][3] == "=B2*C2" and rows[1][3] == "=B3*C3" and rows[2][3] == "=SUM(D2:D3)"
    raw, formulas = build_purchase(PURCHASE_TEXT, PURCHASE_DATA, build_xlsx)
    assert formulas == 3
    book = load_workbook(io.BytesIO(raw))
    sheet = book.active
    assert sheet["D2"].value == "=B2*C2"
    assert sheet["D3"].value == "=B3*C3"
    assert sheet["D4"].value == "=SUM(D2:D3)"
    assert book.calculation.calcMode == "auto"
    assert book.calculation.fullCalcOnLoad is True
    assert "лв" in (sheet["C2"].number_format or "")


@pytest.mark.parametrize(
    "label",
    ["Междинна сума", "междинна сума", "Крайна сума", "Обща сума", "subtotal", "grand total", "Total", "Общо", "Сбор"],
)
def test_50_subtotal_rows_are_not_double_counted(label: str) -> None:
    spec = {
        "title": "Разходи",
        "sheets": [{"name": "Лист", "columns": ["Позиция", "Сума"], "rows": [["Наем", 10], ["Ток", 20], [label, 30]]}],
    }
    raw, formulas = build_xlsx(spec)
    sheet = load_workbook(io.BytesIO(raw), data_only=False).active
    values = [row[0] for row in sheet.iter_rows(min_row=2, max_col=1, values_only=True)]
    assert values.count("Общо") == (1 if label.casefold() == "общо" else 0)
    assert formulas == 1
    assert sheet["B4"].value == "=SUM(B2:B3)"


def test_50_plain_numeric_sheet_still_gets_a_sum() -> None:
    spec = {"title": "Разходи", "sheets": [{"name": "Лист", "columns": ["Позиция", "Сума"], "rows": [["Наем", 10], ["Ток", 20]]}]}
    raw, formulas = build_xlsx(spec)
    sheet = load_workbook(io.BytesIO(raw)).active
    assert formulas == 1
    assert sheet["A4"].value == "Общо" and sheet["B4"].value == "=SUM(B2:B3)"


def test_50_hardcoded_vat_and_total_become_real_formulas() -> None:
    spec = {
        "title": "Бюджет",
        "sheets": [{
            "name": "Лист",
            "columns": ["Описание", "Сума (EUR)", "ДДС (20%)"],
            "rows": [
                ["Наем Апартамент", 1200, 240],
                ["Реклама (Онлайн/ТВ)", 600, 120],
                ["Софтуер (CRM/Анализ)", 200, 40],
                ["Общо", 2000, 300],
            ],
            "totals": False,
        }],
    }
    raw, formulas = build_xlsx(spec)
    book = load_workbook(io.BytesIO(raw), data_only=False)
    sheet = book.active
    assert sheet["C2"].value == "=B2*0.2"
    assert sheet["C3"].value == "=B3*0.2"
    assert sheet["C4"].value == "=B4*0.2"
    assert sheet["B5"].value == "=SUM(B2:B4)"
    assert sheet["C5"].value == "=SUM(C2:C4)"
    assert formulas == 5
    assert book.calculation.calcMode == "auto"
    assert book.calculation.fullCalcOnLoad is True


def test_50_long_xlsx_and_pptx_requests_are_refused(chat: SiteChat) -> None:
    long_xlsx = "направи excel таблица " + ("ред с данни " * 200)
    long_pptx = "направи презентация " + ("тема за слайд " * 200)
    assert len(" ".join(long_xlsx.split())) > 1500
    assert len(" ".join(long_pptx.split())) > 1500
    for text in (long_xlsx, long_pptx):
        body = SiteChatRequest(messages=[{"role": "user", "content": text}])
        native = asyncio.run(chat._native_docs(body, FakePrepared(text)))
        assert native is not None
        assert "твърде дълга" in native[0]["content"]
        assert native[1]["total_tokens"] == 0


def test_51_presentation_requests_route_to_pptx_not_image() -> None:
    for question in (
        "направи презентация за продажбите",
        "искам презентация с 5 слайда",
        "създай pptx с 3 слайда",
        "дай ми презентация от 8 слайда",
    ):
        assert deck_request(question) is True
        assert image_generation_request(question) is None
        assert document_intent(question, False, False) == ("create", {"format": "pptx"})
    picture = "направи снимка за презентацията"
    assert deck_request(picture) is False
    assert image_generation_request(picture) == picture
    assert document_intent(picture, False, False) is None
    assert image_generation_request("нарисувай снимка на къща") == "нарисувай снимка на къща"


@pytest.mark.parametrize("count", [1, 2, 5, 8, 20])
def test_51_requested_slide_count_has_no_extra_cover(count: int) -> None:
    slides = [{"title": f"Слайд {i}", "bullets": [f"Точка {i} е записана."]} for i in range(1, count + 1)]
    spec = {"title": "Тема", "total_slides": count, "slides": slides}
    data, rendered = build_pptx(spec)
    assert rendered == count
    verify_deck(data, rendered, spec)
    deck = Presentation(io.BytesIO(data))
    assert len(deck.slides) == count
    first = "\n".join(shape.text for shape in deck.slides[0].shapes if shape.has_text_frame)
    assert "Слайд 1" in first
    assert "DeepShark" not in first


def test_51_unspecified_count_keeps_the_cover_slide() -> None:
    spec = {"title": "Тема", "slides": [{"title": "Съдържание", "bullets": ["Една точка."]}]}
    data, rendered = build_pptx(spec)
    assert rendered == 2
    verify_deck(data, rendered, spec)


def test_51_slide_total_accepts_one_through_twenty_and_rejects_the_rest() -> None:
    assert slide_total("направи презентация с 1 слайд") == 1
    assert slide_total("искам презентация с двадесет слайда") == 20
    assert slide_total("презентация") is None
    with pytest.raises(ValueError, match="out of range"):
        slide_total("презентация с 21 слайда")
    with pytest.raises(ValueError, match="Ambiguous"):
        slide_total("презентация с 3-5 слайда")


def test_51_create_path_honours_requested_count(chat: SiteChat, settings: Settings) -> None:
    question = "направи презентация с 4 слайда за продажбите"
    reply = asyncio.run(chat._create_document_for_site("pptx", question, FakePrepared(question), None))
    assert "4 слайда" in reply
    deck = Presentation(str(_latest(site_media_dir(settings), "pptx")))
    assert len(deck.slides) == 4


def test_51_verify_deck_rejects_missing_content() -> None:
    spec = {"title": "Тема", "total_slides": 1, "slides": [{"title": "Липсва", "bullets": ["Няма го в слайда."]}]}
    data, rendered = build_pptx({"title": "Тема", "total_slides": 1, "slides": [{"title": "Друго", "bullets": ["Друг текст."]}]})
    with pytest.raises(ValueError, match="Missing content"):
        verify_deck(data, rendered, spec)


@pytest.mark.parametrize(
    ("question", "target"),
    [
        ("конвертирай в PDF, не в DOCX", "pdf"),
        ("Конвертирай файла в PDF, не в DOCX", "pdf"),
        ("преобразувай в PDF, не в DOCX", "pdf"),
        ("convert to PDF, not to DOCX", "pdf"),
        ("запиши като PDF, не като DOCX", "pdf"),
        ("конвертирай във PDF, не във DOCX", "pdf"),
        ("конвертирай PDF, не в DOCX", "pdf"),
        ("конвертирай в DOCX", "docx"),
        ("конвертирай в PDF", "pdf"),
    ],
)
def test_52_convert_target_skips_negated_formats(question: str, target: str) -> None:
    assert _convert_target(question) == target
    assert document_intent(question, True, False) == ("convert", {"target": target})


def test_52_inline_docx_handoff_converts_to_pdf(chat: SiteChat, settings: Settings) -> None:
    raw = _docx_bytes()
    payload = base64.b64encode(raw).decode("ascii")
    messages = [
        {
            "role": "user",
            "content": "конвертирай в PDF, не в DOCX",
            "files": [{"name": "dogovor.docx", "mime": WORD_MIME, "data": payload}],
        }
    ]
    docs = inline_documents(messages)
    assert len(docs) == 1 and docs[0][0] == "dogovor.docx" and docs[0][1] == "docx" and docs[0][2][:2] == b"PK"
    body = SiteChatRequest(messages=messages)
    native = asyncio.run(chat._native_docs(body, FakePrepared(messages[0]["content"])))
    assert native is not None
    text = native[0]["content"]
    assert "PDF" in text and "DOCX" in text
    pdf = _latest(site_media_dir(settings), "pdf")
    assert pdf.read_bytes()[:5] == b"%PDF-"


def test_52_body_limit_is_two_megabytes(settings: Settings, chat: SiteChat) -> None:
    app = FastAPI()
    from core.site_chat import build_router

    app.include_router(build_router(settings, chat))
    client = TestClient(app)
    headers = {"Authorization": "Bearer site-only", "Content-Type": "application/json"}
    too_big = b'{"messages":[{"role":"user","content":"' + (b"a" * (MAX_BODY + 10)) + b'"}]}'
    reply = client.post("/api/v1/chat/completions", headers=headers, content=too_big)
    assert reply.status_code == 413
    raw = _docx_bytes()
    body = {
        "messages": [
            {
                "role": "user",
                "content": "конвертирай в PDF, не в DOCX",
                "files": [{"name": "dogovor.docx", "mime": WORD_MIME, "data": base64.b64encode(raw).decode("ascii")}],
            }
        ]
    }
    encoded = json.dumps(body).encode("utf-8")
    assert len(encoded) < MAX_BODY
    ok = client.post("/api/v1/chat/completions", headers=headers, content=encoded)
    assert ok.status_code == 200
    content = ok.json()["choices"][0]["message"]["content"]
    assert "PDF" in content and "site-media" in content and "Чернова" not in content
