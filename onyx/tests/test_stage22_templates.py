"""Module 8, component 49: templates with places to fill. The look stays, what is missing is asked for, nothing is invented."""

from __future__ import annotations

import io
from pathlib import Path
from typing import Any

import pytest
from docx import Document
from docx.shared import Pt, RGBColor

from core.config import Settings
from core.tools import doc_office
from core.tools.doc_io import DocumentError
from core.tools.doc_templates import fill_template, find_template, grounded, list_templates, save_template, template_copy
from core.tools.documents import read_document

OWN = ["Договор за наем", "Договор за посредничество", "Оферта", "Протокол за оглед"]


def _own_template() -> io.BytesIO:
    """A contract as a person makes it in Word: the place is split over runs, in a table and in the footer."""
    document = Document()
    line = document.add_paragraph("Наемател: ")
    for text in ("{{нае", "мат", "ел}}"):
        run = line.add_run(text)
        run.bold, run.font.size, run.font.color.rgb = True, Pt(15), RGBColor(0xC0, 0, 0)
    line.add_run(", наричан по-долу Наемател.")
    grid = document.add_table(rows=2, cols=2)
    grid.style = "Table Grid"
    for cell, text in zip([cell for row in grid.rows for cell in row.cells], ("Плащане", "Сума", "Наем", "{{ наем }} евро"), strict=True):
        cell.text = text
    document.sections[0].footer.paragraphs[0].text = "Договор с {{наемател}}, {{град}}"
    data = io.BytesIO()
    document.save(data)
    data.seek(0)
    return data


def _open(settings: Settings, result: dict[str, Any]) -> Any:
    return Document(str(settings.onyx_workspace_dir / result["path"]))


def test_four_templates_come_ready(settings: Settings) -> None:
    rows = list_templates(settings)
    assert [row["title"] for row in rows] == OWN and all(len(row["fields"]) > 10 and not row["own"] for row in rows)


@pytest.mark.parametrize("words,title", [("договора за наем", OWN[0]), ("посредничество", OWN[1]), ("оферта", OWN[2]), ("протокола", OWN[3]), ("Договор за наем.docx", OWN[0])])
def test_template_is_found_by_its_everyday_name(settings: Settings, words: str, title: str) -> None:
    assert find_template(settings, words)["title"] == title


def test_unclear_and_unknown_template_is_asked_for(settings: Settings) -> None:
    for words, answer in (("договор", "кой от шаблоните"), ("фактура", "няма шаблон „фактура“. Има: Договор за наем"), ("", "кажи кой шаблон")):
        with pytest.raises(DocumentError, match=answer):
            find_template(settings, words)


def test_own_template_keeps_its_look_with_the_values_in_place(settings: Settings) -> None:
    saved = save_template(settings, "Наш договор за наем.docx", _own_template())
    assert saved["fields"] == ["наемател", "наем", "град"] and saved["path"] == "templates/Наш договор за наем.docx"
    result = fill_template(settings, "наш договор за наем", {"Наемател": "Иван Петров", "наем": 850})
    document = _open(settings, result)
    line = document.paragraphs[0]
    assert line.text == "Наемател: Иван Петров, наричан по-долу Наемател."
    value = next(run for run in line.runs if "Иван" in run.text)
    assert (value.bold, value.font.size, value.font.color.rgb) == (True, Pt(15), RGBColor(0xC0, 0, 0))
    assert document.tables[0].cell(1, 1).text == "850 евро" and document.tables[0].style.name == "Table Grid"
    assert document.sections[0].footer.paragraphs[0].text.startswith("Договор с Иван Петров, …")
    assert result["missing"] == ["град"] and "Празни останаха: град" in result["summary"] and "note" not in result
    # Самият шаблон не се пипа.
    assert fill_template(settings, "наш договор за наем", {"наемател": "Мария"})["name"] != result["name"]


def test_what_was_not_said_stays_blank_and_is_listed(settings: Settings) -> None:
    result = fill_template(settings, "договор за наем", {"наемател": "Иван Петров", "наем": "850 евро", "любим цвят": "син"})
    text = read_document(settings, result["path"])["text"]
    assert "Иван Петров" in text and "850 евро" in text and "{{" not in text and "……" in text
    assert "наемодател" in result["missing"] and "срок" in result["missing"] and result["unused"] == ["любим цвят"]
    assert "юрист" in result["note"]
    with pytest.raises(DocumentError, match="още нямам нито една стойност. Нужни са: дата, град, наемодател"):
        fill_template(settings, "договор за наем", {})


def test_missing_values_are_added_later_to_the_same_document(settings: Settings) -> None:
    first = fill_template(settings, "протокол за оглед", {"клиент": "Петър Колев", "час": "14:30"})
    second = fill_template(settings, values={"брокер": "Анна Димова"}, path=first["path"])
    text = read_document(settings, second["path"])["text"]
    assert "Петър Колев" in text and "14:30" in text and "Анна Димова" in text and "брокер" not in second["missing"]
    with pytest.raises(DocumentError, match="не е попълнен от шаблон"):
        fill_template(settings, values={"брокер": "А"}, path="outputs/друг.docx")


def test_table_row_is_repeated_for_every_item(settings: Settings) -> None:
    items = [{"вещ": "хладилник", "брой": 1, "състояние": "нов"}, {"вещ": "маса", "брой": 2}, ["стол", 4, "добро"]]
    result = fill_template(settings, "договор за наем", {"опис": items})
    grid = next(table for table in _open(settings, result).tables if table.cell(0, 0).text == "Вещ")
    rows = [[cell.text for cell in row.cells] for row in grid.rows][1:]
    assert rows[0] == ["хладилник", "1", "нов"] and rows[1][:2] == ["маса", "2"] and rows[1][2].startswith("…") and rows[2] == ["стол", "4", "добро"]


@pytest.mark.skipif(not doc_office.available(), reason="няма LibreOffice")
def test_filled_template_as_pdf(settings: Settings) -> None:
    result = fill_template(settings, "оферта", {"имот": "Двустаен в Лазур", "цена": "145 000 €"}, kind="pdf")
    text = read_document(settings, result["path"])["text"]
    assert result["type"] == "pdf" and "Двустаен в Лазур" in text and "145 000 €" in text
    assert [item.name for item in Path(settings.onyx_workspace_dir / "outputs").iterdir()] == [result["name"]]


def test_bad_uploads_are_refused(settings: Settings) -> None:
    plain = io.BytesIO()
    Document().save(plain)
    plain.seek(0)
    for name, data, answer in (("а.docx", plain, "няма места за попълване"), ("а.pdf", io.BytesIO(b"%PDF"), "Word файл"), ("а.docx", io.BytesIO(b"PK???"), "повреден|не е")):
        with pytest.raises(DocumentError, match=answer):
            save_template(settings, name, data)
    assert not list((settings.onyx_workspace_dir / "templates").glob("*"))


def test_ready_template_can_be_copied_and_changed(settings: Settings) -> None:
    copy = template_copy(settings, "оферта")
    assert copy["path"] == "templates/оферта.docx"
    rows = list_templates(settings)
    assert rows[0]["own"] and sum(row["title"] == "Оферта" for row in rows) == 1


def test_only_what_the_person_said_is_filled() -> None:
    words = "Попълни договора за наем: Иван Петров, 850 евро, от 1 май за 12 месеца, днешна дата"
    given = {"наемател": "Иван Петров", "наем": "850 евро", "срок": "12 месеца", "депозит": "1700 евро", "наемодател": "Георги Иванов", "дата": "днес", "град": "{{град}}", "опис": [{"вещ": "диван"}]}
    assert grounded(given, words) == {"наемател": "Иван Петров", "наем": "850 евро", "срок": "12 месеца", "дата": "днес"}
