"""Module 8 through the tools, as the model and the API call them."""

from __future__ import annotations

import json
from typing import Any

import pytest
from fastapi.testclient import TestClient
from openpyxl import Workbook, load_workbook

from core.config import Settings
from core.tools import doc_office
from core.tools.doc_io import DocumentError
from core.tools.doc_tools import EDIT_ACTIONS, SCHEMAS
from core.tools.documents import edit_document, read_document
from tests.test_stage22_documents import _contract


@pytest.fixture()
def run(client: TestClient, auth_header: dict[str, str]) -> Any:
    def call(name: str, **args: Any) -> dict[str, Any]:
        answer = client.post("/api/tools/run", headers=auth_header, json={"name": name, "arguments": args})
        assert answer.status_code == 200, answer.text
        return answer.json()

    return call


def test_schemas_are_short_and_name_every_excel_action() -> None:
    """The model sees the description and nine names. A long one costs seconds on a CPU in every turn."""
    from core.tools.doc_sheet import ACTIONS

    assert set(ACTIONS) <= set(EDIT_ACTIONS)
    for schema in SCHEMAS.values():
        assert len(schema["description"]) + len(", ".join(list(schema["parameters"]["properties"])[:9])) < 1_250, schema["name"]


def test_read_gives_the_model_little_and_says_how_to_get_more(run: Any, settings: Settings) -> None:
    (settings.onyx_workspace_dir / "uploads").mkdir(parents=True, exist_ok=True)
    _contract(settings.onyx_workspace_dir / "uploads/d.docx", filler=30)
    found = run("documents", action="read", path="uploads/d.docx", query="неустойка")
    text = json.dumps(found, ensure_ascii=False)
    assert "0,5 %" in found["result"]["text"] and len(text) < 11_000 and found["result"]["read"] is True
    assert str(settings.onyx_workspace_dir) not in text and "sheets" not in found["result"]


def test_write_guesses_the_kind_and_keeps_the_old_file(run: Any, settings: Settings) -> None:
    first = run("documents", action="write", title="Разходи", rows=[["Вид", "Сума"], ["Такса", 100]])["result"]
    second = run("documents", action="write", title="Разходи", rows=[["Вид", "Сума"], ["Такса", 200]])["result"]
    assert first["path"].endswith(".xlsx") and first["path"] != second["path"]
    assert load_workbook(settings.onyx_workspace_dir / first["path"]).active["B2"].value == 100
    assert run("documents", action="write", title="Писмо", paragraphs=["Здравейте"])["result"]["path"].endswith(".docx")


def test_total_row(settings: Settings) -> None:
    folder = settings.onyx_workspace_dir / "uploads"
    folder.mkdir(parents=True)
    book = Workbook()
    for row in (["Имот", "Година", "Наем", "Такса"], ["Лазур", 2019, 850, 40.5], ["Център", 2021, 1100, "=C3*0.05"]):
        book.active.append(row)
    book.active["C2"].number_format = book.active["C3"].number_format = '#,##0.00\\ "€"'
    book.save(folder / "n.xlsx")
    result = edit_document(settings, "uploads/n.xlsx", "add_total")
    sheet = load_workbook(folder / "n.xlsx").active
    assert [cell.value for cell in sheet[4]] == ["Общо", None, "=SUM(C2:C3)", "=SUM(D2:D3)"]
    assert sheet["C4"].font.b and "€" in sheet["C4"].number_format and not sheet["C3"].font.b
    if doc_office.available():
        assert result["totals"] == {"Наем": 1950, "Такса": 95.5} and "1 950" in result["summary"].replace("\u00a0", " ")
        assert "95,5" in read_document(settings, "uploads/n.xlsx")["text"]
    with pytest.raises(DocumentError, match="вече има сбор"):
        edit_document(settings, "uploads/n.xlsx", "add_total")


def test_find_files_runs_through_the_permissions(run: Any, client: TestClient, auth_header: dict[str, str], settings: Settings) -> None:
    folder = settings.onyx_workspace_dir / "uploads"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "bележка.txt").write_text("Ключът на Стоянов е при портиера", encoding="utf-8")
    found = run("find_files", query="ключ Стоянов")["result"]
    assert [row["path"] for row in found["files"]] == ["uploads/bележка.txt"] and "matched" not in found["files"][0]
    client.put("/api/permissions/tools", headers=auth_header, json={"tool_name": "find_files", "policy": "blocked"})
    denied = run("find_files", query="ключ Стоянов")
    assert not denied.get("ok") and "портиера" not in json.dumps(denied, ensure_ascii=False)


def test_presentation_from_a_file_needs_no_model(run: Any, settings: Settings) -> None:
    folder = settings.onyx_workspace_dir / "uploads"
    folder.mkdir(parents=True, exist_ok=True)
    _contract(folder / "d.docx")
    made = run("generate_presentation", title="", path="uploads/d.docx")
    assert made["ok"] and made["result"]["slide_count"] >= 3, made
    empty = run("generate_presentation", title="Нещо", slide_count=5)
    assert not empty["ok"] and "няма материал" in empty["error"]


def test_html_to_pdf_does_not_open_the_server(run: Any, settings: Settings) -> None:
    folder = settings.onyx_workspace_dir / "uploads"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "x.html").write_text('<h1>Оферта</h1><img src="http://127.0.0.1:8000/x"><link rel="attachment" href="file:///etc/passwd">', encoding="utf-8")
    made = run("convert_file", path="uploads/x.html", target="pdf")
    data = (settings.onyx_workspace_dir / made["result"]["path"]).read_bytes()
    assert made["ok"] and b"root:x:0" not in data and b"EmbeddedFile" not in data
