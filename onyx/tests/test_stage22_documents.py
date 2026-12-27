"""Module 8: reading, PDF, Word, Excel. Real files are written and read back; nothing here is mocked but the model."""

from __future__ import annotations

import io
import shutil
import threading
import zipfile
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import pytest

from core import file_text
from core.config import Settings
from core.tools import doc_blocks, doc_office, doc_pdf, doc_render, doc_sheet
from core.tools.documents import DocumentError, edit_document, read_document, write_report

OCR = pytest.mark.skipif(not file_text.available(), reason="няма tesseract")
OFFICE = pytest.mark.skipif(not doc_office.available(), reason="няма LibreOffice")
CONTRACT = "Договор за наем между Иван Петров и Мария Иванова, кв. Лазур, ъгъл, щъркел, юг"


@pytest.fixture()
def settings(tmp_path: Path) -> Settings:
    workspace = tmp_path / "workspace"
    (workspace / "uploads").mkdir(parents=True)
    return Settings(postgres_password="p", onyx_api_token="t", onyx_workspace_dir=workspace, onyx_memory_dir=tmp_path / "memory", onyx_skills_dir=tmp_path / "skills")


def _contract(path: Path, filler: int = 0) -> None:
    """A Word contract as an office writes it: price in a table, penalty clause at the end, header and automatic numbers."""
    from docx import Document

    document = Document()
    document.sections[0].header.paragraphs[0].text = "Агенция „Пример“, рег. № 77"
    document.add_heading("Договор за продажба", 1)
    document.add_paragraph("Страни: Продавач Петър Колев и купувач Анна Димова.")
    document.add_heading("Цена", 2)
    grid = document.add_table(3, 2)
    for row, line in enumerate([["Описание", "Стойност"], ["Продажна цена", "145 000 евро"], ["Площ", "68 кв.м"]]):
        for column, text in enumerate(line):
            grid.cell(row, column).text = text
    for number in range(filler):
        document.add_heading(f"Раздел {number + 1}", 2)
        document.add_paragraph("Страните уреждат отношенията си добросъвестно и пазят поверителност за всичко, което научат. " * 9)
    document.add_heading("Неустойка", 2)
    document.add_paragraph("При забава купувачът дължи неустойка от 0,5 % на ден, но не повече от 10 %.", style="List Number")
    document.save(str(path))


# --------------------------------------------------------------------------- 47 reading


def test_word_tables_header_and_numbers_are_read(settings: Settings) -> None:
    _contract(settings.onyx_workspace_dir / "uploads/d.docx")
    data = read_document(settings, "uploads/d.docx")
    assert "Продажна цена | 145 000 евро" in data["text"]
    assert "Агенция „Пример“, рег. № 77" in data["text"]
    assert "1. При забава" in data["text"]
    assert data["path"] == "uploads/d.docx" and not data["cut"]
    assert [item["title"] for item in data["sections"]][:3] == ["Договор за продажба", "Цена", "Неустойка"]
    # Таблицата стои на мястото си, а не накрая.
    assert data["text"].index("145 000") < data["text"].index("При забава")


def test_long_document_gives_the_parts_that_answer(settings: Settings) -> None:
    _contract(settings.onyx_workspace_dir / "uploads/d.docx", filler=30)
    data = read_document(settings, "uploads/d.docx", query="Каква е цената и каква е неустойката?", limit=6000)
    assert data["total_chars"] > 25_000 and data["cut"] and len(data["text"]) < 7_200
    assert "145 000 евро" in data["text"] and "0,5 %" in data["text"]
    assert "не целият текст" in data["shown"]
    # Без въпрос се чете подред и се казва откъде нататък.
    first = read_document(settings, "uploads/d.docx", limit=6000)
    assert "0,5 %" not in first["text"] and "Следва още от знак" in first["shown"]
    rest = read_document(settings, "uploads/d.docx", offset=first["total_chars"] - 1500, limit=6000)
    assert "0,5 %" in rest["text"]
    # „Обобщи“ стига до всички части, не само до първите.
    whole = read_document(settings, "uploads/d.docx", query="Обобщи договора", limit=8000)
    assert "Раздел 1\n" in whole["text"] and "Неустойка" in whole["text"] and "началата" in whole["shown"]


@OCR
def test_scanned_pdf_is_read_by_ocr(settings: Settings) -> None:
    folder = settings.onyx_workspace_dir / "uploads"
    doc_render.to_pdf(doc_blocks.from_markdown(f"# Протокол\n\n{CONTRACT}\n\n| Вид | Сума |\n|---|---|\n| Наемна цена | 850 евро |"), folder / "good.pdf")
    doc_pdf.page_picture(folder / "good.pdf", 1, 170).save(folder / "scan.pdf")
    data = read_document(settings, "uploads/scan.pdf")
    assert "Наемна цена 850 евро" in data["text"] and "Иван Петров" in data["text"]
    assert data["ocr"] is True and "разчетен от снимка" in data["shown"]


def test_scan_without_ocr_says_so(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    from PIL import Image

    Image.new("RGB", (900, 1200), "white").save(settings.onyx_workspace_dir / "scan.pdf")
    monkeypatch.setattr(file_text, "available", lambda: False)
    with pytest.raises(DocumentError, match="не е инсталирано"):
        read_document(settings, "scan.pdf")


@OCR
def test_photo_and_plain_files_are_read(settings: Settings) -> None:
    folder = settings.onyx_workspace_dir
    doc_render.to_pdf(doc_blocks.from_text("Нотариален акт номер 45, том втори"), folder / "a.pdf")
    doc_pdf.page_picture(folder / "a.pdf", 1, 150).crop((0, 0, 1240, 420)).save(folder / "photo.jpg")
    assert "Нотариален акт" in read_document(settings, "photo.jpg")["text"]
    (folder / "note.md").write_text("# Бележка\n\n- **важно** нещо", encoding="utf-8")
    assert read_document(settings, "note.md")["text"] == "# Бележка\n- важно нещо"
    (folder / "old.txt").write_bytes("Наемът е 850 лв.".encode("cp1251"))
    assert read_document(settings, "old.txt")["text"] == "Наемът е 850 лв."
    (folder / "page.html").write_text("<html><head><style>p{}</style><script>alert(1)</script></head><body><h1>Оферта</h1><p>Цена <b>90 000</b> евро</p></body></html>", encoding="utf-8")
    assert read_document(settings, "page.html")["text"] == "# Оферта\nЦена 90 000 евро"
    with pytest.raises(DocumentError, match="мога да чета"):
        (folder / "x.exe").write_bytes(b"MZ")
        read_document(settings, "x.exe")


def test_pdf_tables_pages_and_two_columns(settings: Settings) -> None:
    folder = settings.onyx_workspace_dir
    text = "# Първа\n\n| Стая | Площ |\n|---|---|\n| Хол | 24 |\n| Спалня | 14 |\n"
    blocks = [*doc_blocks.from_markdown(text), doc_blocks.Block("page"), *doc_blocks.from_markdown("# Втора\n\nСамо тук пише Созопол.")]
    doc_render.to_pdf(blocks, folder / "t.pdf")
    data = read_document(settings, "t.pdf")
    assert "Хол | 24" in data["text"] and data["pages"] == 2 and "[страница 2]" in data["text"]
    second = read_document(settings, "t.pdf", page=2)
    assert "Созопол" in second["text"] and "Хол" not in second["text"]
    with pytest.raises(DocumentError, match="2 страници, няма страница 9"):
        read_document(settings, "t.pdf", page=9)
    left = "".join(f"<p>лява {index} дума още текст тук</p>" for index in range(20))
    right = "".join(f"<p>right {index} word more text here</p>" for index in range(20))
    doc_render.html_to_pdf(f"<div style='columns:2;column-gap:12mm'>{left}{right}</div>", folder / "two.pdf")
    two = read_document(settings, "two.pdf")["text"]
    assert two.index("лява 19") < two.index("right 0")


def test_locked_and_broken_files_answer_in_bulgarian(settings: Settings) -> None:
    from pypdf import PdfReader, PdfWriter

    folder = settings.onyx_workspace_dir
    doc_render.to_pdf(doc_blocks.from_text(CONTRACT), folder / "a.pdf")
    writer = PdfWriter(clone_from=PdfReader(folder / "a.pdf"))
    writer.encrypt("тайна")
    writer.write(folder / "locked.pdf")
    with pytest.raises(DocumentError, match="защитен с парола"):
        read_document(settings, "locked.pdf")
    for name in ("b.pdf", "b.docx", "b.xlsx", "b.pptx"):
        (folder / name).write_bytes(b"\x00\x01garbage" * 40)
        with pytest.raises(DocumentError, match="повреден"):
            read_document(settings, name)


# --------------------------------------------------------------------------- 48 PDF


def test_created_pdf_keeps_cyrillic_and_long_lines(settings: Settings) -> None:
    from pypdf import PdfReader

    long = "Наемателят се задължава да плаща наема до пето число на месеца. " * 6
    made = write_report(settings, "договор.pdf", "pdf", "Договор за наем", paragraphs=[CONTRACT, long, "**Важно:** ключовете са два."])
    assert made["path"] == "outputs/договор.pdf"
    text = " ".join(" ".join(page.extract_text() for page in PdfReader(settings.onyx_workspace_dir / made["path"]).pages).split())
    assert CONTRACT in text and long.strip() in text and "■" not in text and "**" not in text


def test_reportlab_fallback_keeps_cyrillic_and_tables(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(doc_render, "html_to_pdf", lambda *args, **kwargs: (_ for _ in ()).throw(OSError("няма pango")))
    write_report(settings, "f.pdf", "pdf", "Опис", paragraphs=[CONTRACT], rows=[["Вещ", "Брой"], ["Стол", 4]])
    text = read_document(settings, "outputs/f.pdf")["text"]
    assert CONTRACT in " ".join(text.split()) and "Стол | 4" in text


def test_add_page_keeps_the_pages_that_are_there(settings: Settings) -> None:
    from pypdf import PdfReader

    folder = settings.onyx_workspace_dir
    write_report(settings, "a.pdf", "pdf", "Договор", paragraphs=[CONTRACT])
    before = PdfReader(folder / "outputs/a.pdf").pages[0].get_contents().get_data()
    result = edit_document(settings, "outputs/a.pdf", "add_page", paragraph="Приложение: опис на вещите")
    pages = PdfReader(folder / "outputs/a.pdf").pages
    assert len(pages) == 2 and result["pages"] == 2
    assert pages[0].get_contents().get_data() == before
    assert "Приложение: опис на вещите" in pages[1].extract_text()
    # Предишният вид се връща с една стъпка.
    edit_document(settings, "outputs/a.pdf", "restore")
    assert len(PdfReader(folder / "outputs/a.pdf").pages) == 1


def test_pdf_text_is_not_flattened_by_replace(settings: Settings) -> None:
    from pypdf import PdfReader

    write_report(settings, "a.pdf", "pdf", "Договор", paragraphs=[CONTRACT])
    edit_document(settings, "outputs/a.pdf", "replace", find="Иван Петров", replace="Петър Колев")
    pages = PdfReader(settings.onyx_workspace_dir / "outputs/a.pdf").pages
    text = " ".join((page.extract_text() or "") for page in pages)
    assert "Петър Колев" in text and "Иван Петров" not in text
    assert "Мария Иванова" in text


def test_pages_are_taken_deleted_rotated_and_split(settings: Settings) -> None:
    from pypdf import PdfReader

    folder = settings.onyx_workspace_dir
    blocks: list[doc_blocks.Block] = []
    for number in range(1, 6):
        blocks += [doc_blocks.say("paragraph", f"Това е лист номер {number}"), doc_blocks.Block("page")]
    doc_render.to_pdf(blocks[:-1], folder / "five.pdf")

    def seen(path: str) -> list[str]:
        return [page.extract_text().split("номер ")[1][0] for page in PdfReader(folder / path).pages]

    assert seen(edit_document(settings, "five.pdf", "extract_pages", pages="2-3, 5")["path"]) == ["2", "3", "5"]
    assert seen(edit_document(settings, "five.pdf", "delete_pages", pages=[1], output_name="без първа.pdf")["path"]) == ["2", "3", "4", "5"]
    turned = edit_document(settings, "five.pdf", "rotate_pages", pages="последната", angle=90, output_name="r.pdf")
    assert [page.rotation for page in PdfReader(folder / turned["path"]).pages] == [0, 0, 0, 0, 90]
    parts = edit_document(settings, "five.pdf", "split", pages="1-2, 3-5")
    assert [len(PdfReader(folder / item["path"]).pages) for item in parts["files"]] == [2, 3]
    assert seen("five.pdf") == ["1", "2", "3", "4", "5"]
    with pytest.raises(DocumentError, match="5 страници, няма страница 9"):
        edit_document(settings, "five.pdf", "extract_pages", pages="9")


# --------------------------------------------------------------------------- what a page from a stranger may read


class _Server:
    """A small local server that remembers who came."""

    def __enter__(self) -> _Server:
        hits = self.hits = []

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self) -> None:
                hits.append(self.path)
                self.send_response(404)
                self.end_headers()

            do_HEAD = do_OPTIONS = do_PROPFIND = do_GET

            def log_message(self, *args: object) -> None:
                pass

        self.server = HTTPServer(("127.0.0.1", 0), Handler)
        self.port = self.server.server_port
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        return self

    def __exit__(self, *args: object) -> None:
        self.server.shutdown()


def test_html_to_pdf_reads_no_foreign_file_and_no_address(settings: Settings, tmp_path: Path) -> None:
    from PIL import Image

    folder = settings.onyx_workspace_dir
    secret = tmp_path / "secret.txt"
    secret.write_text("PAROLA-12345", encoding="utf-8")
    Image.new("RGB", (40, 40), "red").save(tmp_path / "outside.png")
    Image.new("RGB", (40, 40), "red").save(folder / "uploads/own.png")
    with _Server() as server:
        page = f"""<html><head><link rel=attachment href="{secret.as_uri()}"><link rel=stylesheet href="http://127.0.0.1:{server.port}/s.css">
        <link rel=attachment href="http://127.0.0.1:{server.port}/a"></head><body><p>Оферта за Лазур</p>
        <img src="http://127.0.0.1:{server.port}/x.png"><img src="{(tmp_path / 'outside.png').as_uri()}"><img src="../../outside.png">
        <img src="own.png"><img src="//127.0.0.1:{server.port}/y.png"></body></html>"""
        doc_render.html_to_pdf(page, folder / "p.pdf", folder, folder / "uploads")
        assert server.hits == []
    from pypdf import PdfReader

    reader = PdfReader(folder / "p.pdf")
    assert not reader.attachments and b"PAROLA" not in (folder / "p.pdf").read_bytes()
    assert "Оферта за Лазур" in reader.pages[0].extract_text()
    assert len(reader.pages[0].images) == 1


@OFFICE
def test_linked_pictures_in_word_are_not_fetched(settings: Settings, tmp_path: Path) -> None:
    from docx import Document
    from PIL import Image
    from pypdf import PdfReader

    folder = settings.onyx_workspace_dir
    Image.new("RGB", (300, 200), "red").save(tmp_path / "outside.png")
    document = Document()
    document.add_paragraph("Договор")
    document.add_picture(str(tmp_path / "outside.png"))
    plain = io.BytesIO()
    document.save(plain)
    with _Server() as server:
        for name, address in (("net.docx", f"http://127.0.0.1:{server.port}/x.png"), ("local.docx", (tmp_path / "outside.png").as_uri())):
            with zipfile.ZipFile(plain) as package, zipfile.ZipFile(folder / name, "w") as copy:
                for item in package.infolist():
                    data = package.read(item)
                    if item.filename == "word/_rels/document.xml.rels":
                        data = data.replace(b'Target="media/image1.png"', f'Target="{address}" TargetMode="External"'.encode())
                    copy.writestr(item, data.replace(b"r:embed=", b"r:link=") if item.filename == "word/document.xml" else data)
            clean = tmp_path / f"clean-{name}"
            doc_office.without_links(folder / name, clean)
            assert address.encode() not in b"".join(zipfile.ZipFile(clean).read(item) for item in zipfile.ZipFile(clean).namelist())
            doc_office.office_convert(folder / name, folder / f"{name}.pdf")
            assert "Договор" in PdfReader(folder / f"{name}.pdf").pages[0].extract_text()
            assert not PdfReader(folder / f"{name}.pdf").pages[0].images
        assert server.hits == []


# --------------------------------------------------------------------------- 49 writing


def test_word_has_headings_lists_tables_and_page_numbers(settings: Settings) -> None:
    from docx import Document

    made = write_report(
        settings, None, "docx", "Оферта",
        sections=[
            {"heading": "Имотът", "paragraphs": ["Двустаен в **Лазур**"], "bullets": ["балкон", "мазе"]},
            {"heading": "Цени", "table": [["Вид", "Сума"], ["Цена", "145 000"]], "numbered": ["първо", "второ"]},
        ],
    )
    assert made["path"] == "outputs/Оферта.docx"
    document = Document(str(settings.onyx_workspace_dir / made["path"]))
    styles = [(item.style.name, item.text) for item in document.paragraphs if item.text]
    assert ("Heading 1", "Оферта") in styles and ("Heading 2", "Цени") in styles and ("List Bullet", "мазе") in styles
    assert next(item for item in document.paragraphs if "Лазур" in item.text).runs[1].bold
    assert document.tables[0].cell(1, 1).text == "145 000"
    assert "PAGE" in document.sections[0].footer._element.xml


def test_nothing_is_invented_and_nothing_is_lost(settings: Settings) -> None:
    with pytest.raises(DocumentError, match="липсват данни за таблицата"):
        write_report(settings, "t.xlsx", "xlsx", "Разходи")
    with pytest.raises(DocumentError, match="липсва текстът"):
        write_report(settings, "t.docx", "docx", "Договор")
    assert not list((settings.onyx_workspace_dir / "outputs").glob("*")) if (settings.onyx_workspace_dir / "outputs").exists() else True
    write_report(settings, "t.xlsx", "xlsx", "Бележки", paragraphs=["Наемът е платен", "Токът не е"])
    rows = read_document(settings, "outputs/t.xlsx")["sheets"]["Бележки"]
    assert rows == [["Наемът е платен"], ["Токът не е"]]


def test_files_with_the_same_name_live_side_by_side(settings: Settings) -> None:
    names = [write_report(settings, "отчет.docx", "docx", "Отчет", paragraphs=[f"вариант {number}"])["name"] for number in range(3)]
    assert names == ["отчет.docx", "отчет-2.docx", "отчет-3.docx"]
    assert "вариант 0" in read_document(settings, "outputs/отчет.docx")["text"]


def test_letterhead_is_the_owners_and_never_made_up(settings: Settings) -> None:
    from docx import Document

    with pytest.raises(DocumentError, match="няма качена бланка"):
        write_report(settings, "x.docx", "docx", "Писмо", paragraphs=["Текст"], letterhead=True)
    sheet = Document()
    sheet.sections[0].header.paragraphs[0].text = "Агенция Пример ЕООД"
    sheet.add_paragraph("стар текст")
    (settings.onyx_workspace_dir / "templates").mkdir()
    sheet.save(str(settings.onyx_workspace_dir / "templates/бланка.docx"))
    write_report(settings, "x.docx", "docx", "Писмо", paragraphs=["Нов текст"], letterhead=True)
    text = read_document(settings, "outputs/x.docx")["text"]
    assert "Агенция Пример ЕООД" in text and "Нов текст" in text and "стар текст" not in text


def test_word_replace_keeps_the_look_and_reaches_tables(settings: Settings) -> None:
    from docx import Document

    path = settings.onyx_workspace_dir / "d.docx"
    document = Document()
    paragraph = document.add_paragraph("Наемател: ")
    paragraph.add_run("Иван ").bold = True
    paragraph.add_run("Петров").bold = True
    paragraph.add_run(", ЕГН не е записан").italic = True
    document.add_table(1, 1).cell(0, 0).text = "Подпис: Иван Петров"
    document.sections[0].footer.paragraphs[0].text = "Иван Петров"
    document.save(str(path))
    result = edit_document(settings, "d.docx", "replace", find="Иван Петров", replace="Мария Колева")
    after = Document(str(path))
    assert after.paragraphs[0].text == "Наемател: Мария Колева, ЕГН не е записан"
    assert [(run.text, run.bold, run.italic) for run in after.paragraphs[0].runs if run.text] == [("Наемател: ", None, None), ("Мария Колева", True, None), (", ЕГН не е записан", None, True)]
    assert after.tables[0].cell(0, 0).text == "Подпис: Мария Колева" and after.sections[0].footer.paragraphs[0].text == "Мария Колева"
    assert "3 места" in result["summary"]
    with pytest.raises(DocumentError, match="го няма"):
        edit_document(settings, "d.docx", "replace", find="Георги", replace="x")
    edit_document(settings, "d.docx", "restore")
    assert "Иван Петров" in Document(str(path)).paragraphs[0].text


# --------------------------------------------------------------------------- 50 tables


def _expenses(path: Path) -> None:
    write = [["Дата", "Описание", "Сума"]] + [[f"{day:02d}.12.2026", ["ток", "вода", "наем"][day % 3], f"1 {day:03d},50"] for day in range(1, 11)]
    doc_sheet.new_book([("Разходи", write), ("Празен", [["а"]])]).save(str(path))


def test_numbers_and_dates_are_real(settings: Settings) -> None:
    from datetime import datetime

    from openpyxl import load_workbook

    _expenses(settings.onyx_workspace_dir / "e.xlsx")
    sheet = load_workbook(settings.onyx_workspace_dir / "e.xlsx")["Разходи"]
    assert sheet["C2"].value == 1001.5 and sheet["A2"].value == datetime(2026, 12, 1)
    values = [doc_sheet.value_for(text) for text in ("0888 123 456", "007", "1.250.000", "12,5", "3 500", "145 000,00", "1,5,7", "ул. 5")]
    assert values == ["0888 123 456", "007", 1250000, 12.5, 3500, 145000, "1,5,7", "ул. 5"]


@OFFICE
def test_formula_is_set_computed_and_read(settings: Settings) -> None:
    from openpyxl import load_workbook

    path = settings.onyx_workspace_dir / "e.xlsx"
    _expenses(path)
    result = edit_document(settings, "e.xlsx", "set_formula", cell="C12", formula="=СУМА(C2:C11)", sheet="разходи")
    assert result["value"] == 10060 and "10060" in result["summary"]
    assert load_workbook(path)["Разходи"]["C12"].value == "=SUM(C2:C11)"
    # Резултатът стои и във файла: телефонът го показва без да смята.
    assert load_workbook(path, data_only=True)["Разходи"]["C12"].value == 10060
    data = read_document(settings, "e.xlsx")
    assert data["formulas"]["Разходи"] == {"C12": "=SUM(C2:C11)"} and data["sheets"]["Разходи"][11][2] == 10060
    edit_document(settings, "e.xlsx", "add_row", row=["11.12.2026", "ток", "39,50"], sheet="Разходи", index=12)
    assert "C13 =SUM" in read_document(settings, "e.xlsx", sheet="Разходи")["text"]


@OFFICE
def test_old_workbook_without_results_is_computed(settings: Settings) -> None:
    from openpyxl import Workbook

    book = Workbook()
    for row in ([1200], [300], ["=SUM(A1:A2)"]):
        book.active.append(row)
    book.save(settings.onyx_workspace_dir / "f.xlsx")
    data = read_document(settings, "f.xlsx")
    assert data["sheets"]["Sheet"][2][0] == 1500


def test_without_office_the_missing_results_are_said(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    _expenses(settings.onyx_workspace_dir / "e.xlsx")
    monkeypatch.setattr(doc_office, "_binary", lambda: None)
    result = edit_document(settings, "e.xlsx", "set_formula", cell="C12", formula="SUM(C2:C11)", sheet="Разходи")
    assert "value" not in result and "ще се изчислят" in result["note"]
    assert "нямат резултат" in read_document(settings, "e.xlsx")["shown"]


@pytest.mark.parametrize("formula", ["=SUM(C2:C11", "=НЯМА(A1)", "=A1+*2", "=WEBSERVICE(\"http://x\")", "=[x.xlsx]a!A1", "=сума общо", "="])
def test_wrong_formula_is_refused(settings: Settings, formula: str) -> None:
    _expenses(settings.onyx_workspace_dir / "e.xlsx")
    before = (settings.onyx_workspace_dir / "e.xlsx").read_bytes()
    with pytest.raises(DocumentError):
        edit_document(settings, "e.xlsx", "set_formula", cell="C12", formula=formula)
    assert (settings.onyx_workspace_dir / "e.xlsx").read_bytes() == before


def test_bulgarian_formula_marks(settings: Settings) -> None:
    assert doc_sheet.check_formula('=АКО(A1>1,5;"да;не";0)') == '=IF(A1>1.5,"да;не",0)'
    assert doc_sheet.check_formula("SUM($B$2:B10)*20%") == "=SUM($B$2:B10)*20%"


def test_ranges_rows_columns_sort_filter_and_sheets(settings: Settings) -> None:
    from openpyxl import load_workbook

    path = settings.onyx_workspace_dir / "e.xlsx"
    _expenses(path)
    edit_document(settings, "e.xlsx", "set_range", range="E1:F2", values=[["Име", "Дял"], ["Иван", "12,5"]], sheet="Разходи")
    assert read_document(settings, "e.xlsx", sheet="Разходи", cells="E1:F2")["sheets"]["Разходи"] == [["Име", "Дял"], ["Иван", 12.5]]
    edit_document(settings, "e.xlsx", "clear_range", range="E1:F2", sheet="Разходи")
    edit_document(settings, "e.xlsx", "sort", column="Сума", descending=True, sheet="Разходи")
    sheet = load_workbook(path)["Разходи"]
    assert [sheet.cell(row, 3).value for row in (2, 3, 11)] == [1010.5, 1009.5, 1001.5] and sheet["E1"].value is None
    edit_document(settings, "e.xlsx", "filter", column="Описание", value="ток", sheet="Разходи")
    hidden = [row for row, item in load_workbook(path)["Разходи"].row_dimensions.items() if item.hidden]
    assert len(hidden) == 7
    edit_document(settings, "e.xlsx", "delete_row", index=2, sheet="Разходи")
    edit_document(settings, "e.xlsx", "delete_column", column="Описание", sheet="Разходи")
    edit_document(settings, "e.xlsx", "number_format", column="Сума", format="евро", sheet="Разходи")
    sheet = load_workbook(path)["Разходи"]
    assert [cell.value for cell in sheet[1]] == ["Дата", "Сума"] and sheet["B2"].value == 1009.5 and "€" in sheet["B2"].number_format
    edit_document(settings, "e.xlsx", "add_sheet", sheet="Обобщение", values=[["Вид", "Сума"], ["ток", 5]])
    assert load_workbook(path).sheetnames == ["Разходи", "Празен", "Обобщение"]
    with pytest.raises(DocumentError, match="няма лист „Юли“. Листовете са: Разходи"):
        edit_document(settings, "e.xlsx", "update_cell", cell="A1", value=1, sheet="Юли")


def test_formulas_follow_the_rows(settings: Settings) -> None:
    from openpyxl import load_workbook

    path = settings.onyx_workspace_dir / "m.xlsx"
    doc_sheet.new_book([("Каса", [["Вид", "Сума", "ДДС"], ["ток", 10, "=B2*0.2"], ["вода", 20, "=B3*0.2"], ["Общо", "=SUM(B2:B3)", "=SUM(C2:C3)"]])]).save(str(path))
    edit_document(settings, "m.xlsx", "add_row", row=["газ", 5])
    sheet = load_workbook(path)["Каса"]
    assert [sheet.cell(4, column).value for column in (1, 2)] == ["газ", 5] and sheet["B5"].value == "=SUM(B2:B4)"
    edit_document(settings, "m.xlsx", "delete_row", index=2)
    sheet = load_workbook(path)["Каса"]
    assert sheet["C2"].value == "=B2*0.2" and sheet["B4"].value == "=SUM(B2:B3)"


def test_totals_and_groups_are_computed_by_code(settings: Settings) -> None:
    _expenses(settings.onyx_workspace_dir / "e.xlsx")
    data = read_document(settings, "e.xlsx", sheet="Разходи")
    assert data["totals"]["Разходи"]["Сума"] == {"sum": 10060, "average": 1006, "min": 1001.5, "max": 1010.5, "count": 10}
    groups = read_document(settings, "e.xlsx", group_by="описание", column="сума")["groups"]
    assert groups[0] == ["Описание", "брой", "сбор Сума", "средно"] and ["вода", 4, 4024, 1006] in groups


@pytest.mark.parametrize(("encoding", "text"), [("cp1251", "Име;Сума\nИван;1 200,50\n"), ("utf-8-sig", "Име;Сума\nИван;1 200,50\n"), ("utf-8", "Име\tСума\nИван\t1 200,50\n"), ("utf-8", 'Име,Сума\nИван,"1200.50"\n'), ("utf-16", "Име;Сума\nИван;1200,5\n")])
def test_bulgarian_csv(settings: Settings, encoding: str, text: str) -> None:
    path = settings.onyx_workspace_dir / "b.csv"
    path.write_bytes(text.encode(encoding))
    data = read_document(settings, "b.csv")
    assert data["sheets"]["b"] == [["Име", "Сума"], ["Иван", 1200.5]]
    edit_document(settings, "b.csv", "add_row", row=["Ана", "300"])
    again = path.read_bytes().decode(encoding)
    assert "Ана" in again and again.splitlines()[0] == text.splitlines()[0].lstrip("\ufeff")


def test_big_table_is_shown_in_part_but_counted_whole(settings: Settings) -> None:
    rows = [["Имот", "Цена"], *[[f"имот {number}", number] for number in range(1, 1001)]]
    doc_sheet.new_book([("Имоти", rows)]).save(str(settings.onyx_workspace_dir / "big.xlsx"))
    data = read_document(settings, "big.xlsx", limit=6000)
    assert data["cut"] and len(data["text"]) < 7000 and data["sizes"]["Имоти"] == {"rows": 1001, "columns": 2}
    assert data["totals"]["Имоти"]["Цена"]["sum"] == 500_500 and "сбор 500 500" in data["text"].replace("\u00a0", " ")


def test_paths_stay_relative_and_inside(settings: Settings) -> None:
    write_report(settings, "a.docx", "docx", "А", paragraphs=["б"])
    root = str(settings.onyx_workspace_dir)
    for result in (read_document(settings, "outputs/a.docx"), edit_document(settings, "outputs/a.docx", "add_paragraph", paragraph="в")):
        assert root not in str(result)
    for path in ("../../etc/passwd", "/etc/passwd"):
        with pytest.raises(DocumentError):
            edit_document(settings, path, "add_paragraph", paragraph="x")


def test_old_office_formats_are_read(settings: Settings) -> None:
    if not doc_office.available():
        pytest.skip("няма LibreOffice")
    _contract(settings.onyx_workspace_dir / "d.docx")
    doc_office.office_convert(settings.onyx_workspace_dir / "d.docx", settings.onyx_workspace_dir / "old.doc")
    assert shutil.which("soffice") and "145 000 евро" in read_document(settings, "old.doc")["text"]
