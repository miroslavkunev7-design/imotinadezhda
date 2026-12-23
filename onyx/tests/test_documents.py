from pathlib import Path

import pytest

from core.config import Settings
from core.tools.documents import DocumentError, edit_document, read_document, write_report


def _settings(tmp_path: Path) -> Settings:
    workspace = tmp_path / "workspace"
    workspace.mkdir()
    return Settings(
        postgres_password="p",
        onyx_api_token="t",
        onyx_workspace_dir=workspace,
        onyx_memory_dir=tmp_path / "memory",
        onyx_skills_dir=tmp_path / "skills",
    )


def test_csv_create_read_edit(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    written = write_report(
        settings,
        filename="rows.csv",
        kind="csv",
        title="csv",
        rows=[["name", "city"], ["Miro", "Sofia"]],
    )
    (settings.onyx_workspace_dir / written["path"]).replace(settings.onyx_workspace_dir / "rows.csv")
    data = read_document(settings, "rows.csv")
    assert data["rows"][1][0] == "Miro"
    edit_document(settings, "rows.csv", action="replace", find="Sofia", replace="Plovdiv")
    edit_document(settings, "rows.csv", action="add_row", row=["Onyx", "Varna"])
    edited = read_document(settings, "rows.csv")
    assert ["Miro", "Plovdiv"] in edited["rows"]
    assert ["Onyx", "Varna"] in edited["rows"]


def test_xlsx_create_read_edit(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    written = write_report(
        settings,
        filename="book.xlsx",
        kind="xlsx",
        title="book",
        rows=[["item", "qty"], ["desk", 1]],
    )
    (settings.onyx_workspace_dir / written["path"]).replace(settings.onyx_workspace_dir / "book.xlsx")
    edit_document(settings, "book.xlsx", action="update_cell", cell="B2", value=4)
    edit_document(settings, "book.xlsx", action="add_row", row=["chair", 2])
    data = read_document(settings, "book.xlsx")
    rows = data["sheets"]["book"]
    assert rows[1][1] == 4
    assert rows[2][0] == "chair"


def test_docx_create_read_edit(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    written = write_report(
        settings,
        filename="note.docx",
        kind="docx",
        title="Note",
        paragraphs=["Hello Onyx"],
    )
    (settings.onyx_workspace_dir / written["path"]).replace(settings.onyx_workspace_dir / "note.docx")
    edit_document(settings, "note.docx", action="replace", find="Hello", replace="Hi")
    edit_document(settings, "note.docx", action="add_paragraph", paragraph="Stage 4")
    data = read_document(settings, "note.docx")
    assert "Hi Onyx" in data["text"]
    assert "Stage 4" in data["text"]


def test_pdf_create_read_edit_and_merge(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    first = write_report(settings, filename="a.pdf", kind="pdf", title="Alpha", paragraphs=["Alpha page"])
    second = write_report(settings, filename="b.pdf", kind="pdf", title="Beta", paragraphs=["Beta page"])
    (settings.onyx_workspace_dir / first["path"]).replace(settings.onyx_workspace_dir / "a.pdf")
    (settings.onyx_workspace_dir / second["path"]).replace(settings.onyx_workspace_dir / "b.pdf")
    text = read_document(settings, "a.pdf")["text"]
    assert "Alpha" in text
    edit_document(settings, "a.pdf", action="add_page", paragraph="Added page", output_name="a-edited.pdf")
    edited = read_document(settings, "outputs/a-edited.pdf")
    assert "Added page" in edited["text"]
    edit_document(settings, "a.pdf", action="merge", merge_path="b.pdf", output_name="merged.pdf")
    merged = read_document(settings, "outputs/merged.pdf")
    assert merged["pages"] >= 2


def test_document_path_traversal_blocked(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    with pytest.raises(DocumentError):
        read_document(settings, "../secret.txt")
    with pytest.raises(DocumentError):
        write_report(settings, filename="../escape.pdf", kind="pdf", title="x")
