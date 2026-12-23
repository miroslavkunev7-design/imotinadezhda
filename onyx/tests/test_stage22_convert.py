"""Module 8, component 52: every road of the conversion, with real files on both ends."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from pypdf import PdfReader

from core.config import Settings
from core.tools import doc_blocks, doc_office, doc_pdf, doc_render, doc_sheet
from core.tools.documents import read_document
from core.tools.file_convert import ConvertError, convert_file
from tests.test_stage22_documents import OCR, OFFICE, _contract, _expenses, _Server


@pytest.fixture(autouse=True)
def folders(settings: Settings) -> None:
    (settings.onyx_workspace_dir / "uploads").mkdir(parents=True, exist_ok=True)


def _text(settings: Settings, path: str) -> str:
    return " ".join(" ".join(page.extract_text() for page in PdfReader(settings.onyx_workspace_dir / path).pages).split())


@pytest.mark.parametrize("office", [pytest.param(True, marks=OFFICE), False])
def test_word_table_survives_there_and_back(settings: Settings, monkeypatch: pytest.MonkeyPatch, office: bool) -> None:
    _contract(settings.onyx_workspace_dir / "uploads/d.docx")
    if not office:
        monkeypatch.setattr(doc_office, "_binary", lambda: None)
    pdf = convert_file(settings, "uploads/d.docx", "pdf")
    assert "Продажна цена 145 000 евро" in _text(settings, pdf["path"]) and "0,5 %" in _text(settings, pdf["path"])
    assert ("по-прост" in pdf["summary"]) is not office
    word = convert_file(settings, pdf["path"], "docx")
    from docx import Document

    document = Document(str(settings.onyx_workspace_dir / word["path"]))
    assert [cell.text for cell in document.tables[0].rows[1].cells] == ["Продажна цена", "145 000 евро"]
    assert any(item.style.name.startswith("Heading") and item.text == "Неустойка" for item in document.paragraphs)


@OFFICE
def test_three_word_files_at_once_all_keep_their_table(settings: Settings) -> None:
    for number in range(3):
        _contract(settings.onyx_workspace_dir / f"uploads/d{number}.docx")
    with ThreadPoolExecutor(3) as pool:
        made = list(pool.map(lambda number: convert_file(settings, f"uploads/d{number}.docx", "pdf"), range(3)))
    assert all("145 000 евро" in _text(settings, item["path"]) and "по-прост" not in item["summary"] for item in made)


def test_html_from_a_stranger_makes_no_request(settings: Settings, tmp_path: Path) -> None:
    (tmp_path / "env").write_text("ONYX_API_TOKEN=tajna", encoding="utf-8")
    with _Server() as server:
        (settings.onyx_workspace_dir / "x.html").write_text(
            f'<html><head><link rel=attachment href="{(tmp_path / "env").as_uri()}"></head><body><h1>Оферта</h1><img src="http://127.0.0.1:{server.port}/"></body></html>', encoding="utf-8"
        )
        pdf = convert_file(settings, "x.html", "pdf")
        convert_file(settings, "x.html", "docx")
        assert server.hits == []
    assert "Оферта" in _text(settings, pdf["path"]) and not PdfReader(settings.onyx_workspace_dir / pdf["path"]).attachments


def test_damaged_files_are_a_clear_error(settings: Settings) -> None:
    folder = settings.onyx_workspace_dir
    for name, target in (("a.pdf", "docx"), ("a.pdf", "png"), ("a.png", "jpg"), ("a.xlsx", "csv"), ("a.docx", "pdf"), ("a.docx", "txt"), ("a.csv", "xlsx")):
        (folder / name).write_bytes(b"\x00\x01\x02 broken" * 50)
        with pytest.raises(ConvertError, match="повреден|не е текст|не може"):
            convert_file(settings, name, target)
    assert not list((folder / "outputs").glob("*"))


def test_nothing_is_overwritten(settings: Settings) -> None:
    folder = settings.onyx_workspace_dir
    (folder / "outputs").mkdir()
    (folder / "outputs/dogovor.pdf").write_bytes(b"%PDF- moj")
    (folder / "uploads/dogovor.txt").write_text("Договор", encoding="utf-8")
    assert convert_file(settings, "uploads/dogovor.txt", "pdf")["path"] == "outputs/dogovor-2.pdf"
    assert (folder / "outputs/dogovor.pdf").read_bytes() == b"%PDF- moj"


def test_pages_become_real_pictures(settings: Settings) -> None:
    folder = settings.onyx_workspace_dir
    red = Image.new("RGB", (300, 200), (200, 30, 30))
    red.save(folder / "red.png")
    page = "<p>първа</p><img src='red.png' style='width:100mm'><div style='page-break-after:always'></div><p>втора</p>"
    doc_render.html_to_pdf(page, folder / "p.pdf", folder)
    made = convert_file(settings, "p.pdf", "png")
    assert made["pages"] == ["outputs/p-p1.png", "outputs/p-p2.png"]
    with Image.open(folder / "outputs/p-p1.png") as first:
        # Снимката от страницата е на мястото си: това е самата страница, а не преписан текст.
        assert first.size[1] > 1500 and first.convert("RGB").getpixel((400, 300)) == (200, 30, 30)
    one = convert_file(settings, "p.pdf", "jpg", page=2)
    assert "pages" not in one
    with pytest.raises(ConvertError, match="2 страници, няма страница 99"):
        convert_file(settings, "p.pdf", "png", page=99)


def test_photo_is_upright_and_transparent_is_white(settings: Settings) -> None:
    folder = settings.onyx_workspace_dir
    picture = Image.new("RGB", (400, 200), "blue")
    exif = picture.getexif()
    exif[0x0112] = 6
    picture.save(folder / "phone.jpg", exif=exif)
    with Image.open(folder / convert_file(settings, "phone.jpg", "png")["path"]) as turned:
        assert turned.size == (200, 400)
    Image.new("RGBA", (50, 50), (0, 0, 0, 0)).save(folder / "logo.png")
    with Image.open(folder / convert_file(settings, "logo.png", "jpg")["path"]) as flat:
        assert flat.getpixel((25, 25)) == (255, 255, 255)


def test_iphone_photo_is_read(settings: Settings) -> None:
    from pillow_heif import from_pillow

    from_pillow(Image.new("RGB", (320, 240), "green")).save(str(settings.onyx_workspace_dir / "IMG_1.heic"))
    with Image.open(settings.onyx_workspace_dir / convert_file(settings, "IMG_1.heic", "jpg")["path"]) as picture:
        assert picture.size == (320, 240)


def test_many_pictures_one_pdf(settings: Settings) -> None:
    folder = settings.onyx_workspace_dir
    for number, size in enumerate([(300, 600), (600, 300), (50, 50)]):
        Image.new("RGB", size, "teal").save(folder / f"s{number}.jpg")
    made = convert_file(settings, ["s0.jpg", "s1.jpg", "s2.jpg"], "pdf", output_name="снимки.pdf")
    pages = PdfReader(folder / made["path"]).pages
    assert len(pages) == 3 and pages[0].mediabox.width < pages[0].mediabox.height and pages[1].mediabox.width > pages[1].mediabox.height
    (folder / "t.txt").write_text("а", encoding="utf-8")
    with pytest.raises(ConvertError, match="само снимки"):
        convert_file(settings, ["s0.jpg", "t.txt"], "pdf")


def test_every_sheet_is_exported_and_csv_opens_in_excel(settings: Settings) -> None:
    folder = settings.onyx_workspace_dir
    _expenses(folder / "e.xlsx")
    made = convert_file(settings, "e.xlsx", "csv")
    assert [Path(item).name for item in made["pages"]] == ["e Разходи.csv", "e Празен.csv"] and "2 листа" in made["summary"]
    raw = (folder / made["path"]).read_bytes()
    assert raw.startswith(b"\xef\xbb\xbf") and "01.12.2026;вода;1001,5" in raw.decode("utf-8-sig")


def test_csv_becomes_numbers(settings: Settings) -> None:
    from openpyxl import load_workbook

    (settings.onyx_workspace_dir / "b.csv").write_bytes("Име;Сума;Тел\r\nИван;1 200,50;0888123456\r\n".encode("cp1251"))
    sheet = load_workbook(settings.onyx_workspace_dir / convert_file(settings, "b.csv", "xlsx")["path"]).active
    assert [cell.value for cell in sheet[2]] == ["Иван", 1200.5, "0888123456"] and sheet.title == "b"


@OFFICE
def test_table_and_slides_to_pdf(settings: Settings) -> None:
    from core.tools.presentations import generate_presentation

    folder = settings.onyx_workspace_dir
    wide = [[f"Колона {number}" for number in range(1, 13)], *[[f"стойност {row}-{number}" for number in range(12)] for row in range(80)]]
    doc_sheet.new_book([("Широк", wide)]).save(str(folder / "w.xlsx"))
    made = convert_file(settings, "w.xlsx", "pdf")
    pages = PdfReader(folder / made["path"]).pages
    # Всички колони са на една страница, а заглавията им се повтарят.
    assert "стойност 0-11" in pages[0].extract_text() and "Колона 12" in pages[-1].extract_text() and 2 <= len(pages) <= 4
    deck = generate_presentation(settings, "Лазур", slides=[{"title": "Цена", "bullets": ["145 000 евро"]}])
    assert "145 000 евро" in _text(settings, convert_file(settings, deck["path"], "pdf")["path"])
    assert len(convert_file(settings, deck["path"], "png")["pages"]) == 2


def test_amounts_from_csv_look_like_amounts(settings: Settings) -> None:
    from openpyxl import load_workbook

    (settings.onyx_workspace_dir / "i.csv").write_bytes("Имот;Цена;Година;Код\nДвустаен;145 000,50;2019;204123456\nТристаен;210000;2021;204123457\n".encode("cp1251"))
    sheet = load_workbook(settings.onyx_workspace_dir / convert_file(settings, "i.csv", "xlsx")["path"]).active
    assert sheet["B2"].value == 145000.5 and sheet["B3"].number_format == "#,##0.00" and sheet["C2"].number_format == sheet["D2"].number_format == "General"


def test_text_and_markdown_come_out(settings: Settings) -> None:
    folder = settings.onyx_workspace_dir
    _contract(folder / "d.docx")
    assert "| Продажна цена | 145 000 евро |" in (folder / convert_file(settings, "d.docx", "md")["path"]).read_text(encoding="utf-8")
    assert "Продажна цена | 145 000 евро" in (folder / convert_file(settings, "d.docx", "txt")["path"]).read_text(encoding="utf-8")
    page = (folder / convert_file(settings, "d.docx", "html")["path"]).read_text(encoding="utf-8")
    assert "<td>145 000 евро</td>" in page or "145 000 евро</td>" in page
    assert str(folder) not in page and "file://" not in page


def test_pdf_tables_to_excel(settings: Settings) -> None:
    folder = settings.onyx_workspace_dir
    doc_render.to_pdf([doc_blocks.table([["Стая", "Площ"], ["Хол", "24,5"]])], folder / "t.pdf")
    made = convert_file(settings, "t.pdf", "xlsx")
    assert read_document(settings, made["path"])["sheets"]["Таблица 1"] == [["Стая", "Площ"], ["Хол", 24.5]]
    doc_render.to_pdf(doc_blocks.from_text("Само текст без таблица и нищо друго тук."), folder / "n.pdf")
    with pytest.raises(ConvertError, match="не открих таблица"):
        convert_file(settings, "n.pdf", "xlsx")


@OCR
def test_scan_becomes_word_with_text(settings: Settings) -> None:
    folder = settings.onyx_workspace_dir
    doc_render.to_pdf(doc_blocks.from_text("Наемна цена 850 евро за месец декември"), folder / "a.pdf")
    doc_pdf.page_picture(folder / "a.pdf", 1, 170).save(folder / "scan.pdf")
    made = convert_file(settings, "scan.pdf", "docx")
    assert "850 евро" in read_document(settings, made["path"])["text"] and "разчетен от снимка" in made["summary"]


def test_route_answers_400_for_a_damaged_file(client: TestClient, auth_header: dict[str, str], settings: Settings) -> None:
    for name, target in (("bad.pdf", "docx"), ("bad.png", "jpg"), ("bad.xlsx", "csv")):
        (settings.onyx_workspace_dir / name).write_bytes(b"\x00broken" * 30)
        answer = client.post("/api/files/convert", headers=auth_header, json={"path": name, "target": target})
        assert answer.status_code == 400 and "повреден" in answer.json()["detail"], answer.text


