"""Local file conversion: one file, or several pictures into one PDF. Nothing is overwritten and nothing pretends."""

from __future__ import annotations

import io
import logging
import tempfile
from pathlib import Path
from typing import Any

from core.config import Settings
from core.tools import doc_blocks, doc_office, doc_pdf, doc_render, doc_sheet
from core.tools.doc_blocks import Block, say
from core.tools.doc_io import (
    CsvFile,
    DocumentError,
    csv_cell,
    named,
    new_file,
    read_text,
    relative,
    resolve_inside,
    safe_name,
    workspace_paths,
    write_csv,
)
from core.tools.doc_read import load

log = logging.getLogger("onyx.documents")

TARGET_ALIASES = {"jpeg": "jpg", "htm": "html", "markdown": "md", "excel": "xlsx", "word": "docx", "text": "txt", "powerpoint": "pptx", "doc": "docx", "xls": "xlsx"}
_IMAGES = {"png", "jpg", "webp"}
_TEXTS = {"md", "txt", "html"}
# От какво в какво. Всеки вид, който хората качват, води до всеки, в който им трябва.
PAIRS: dict[str, set[str]] = {
    **dict.fromkeys(("docx", "doc", "odt", "rtf"), {"pdf", "docx", *_TEXTS}),
    **dict.fromkeys(("md", "html", "txt"), {"pdf", "docx", *_TEXTS}),
    **dict.fromkeys(("xlsx", "xls", "ods"), {"pdf", "csv", "xlsx", "docx", "md"}),
    "csv": {"xlsx", "pdf", "docx", "md"},
    **dict.fromkeys(("pptx", "ppt", "odp"), {"pdf", "png", "jpg", "txt", "md"}),
    "pdf": {"docx", "xlsx", "png", "jpg", *_TEXTS},
    **dict.fromkeys(("png", "jpg", "webp", "heic", "heif"), {"pdf", "docx", "txt", *_IMAGES}),
}
ALLOWED_EXTS = {f".{name}" for name in PAIRS} | {".jpeg", ".htm"}
MAX_PICTURES = 40
DAMAGED = "файлът е повреден или не е от този вид"
SIMPLER = "Видът може да е по-прост от този на оригинала."


class ConvertError(RuntimeError):
    pass


def convert_file(
    settings: Settings,
    path: str | list[str],
    target: str,
    output_name: str | None = None,
    page: int | None = None,
) -> dict[str, Any]:
    """Convert a file of the agent and write the result under outputs/. A list of pictures becomes one PDF."""
    try:
        return _convert(settings, path, target, output_name, page)
    except DocumentError as exc:
        raise ConvertError(str(exc)) from exc
    except ConvertError:
        raise
    except Exception as exc:  # noqa: BLE001 - библиотеките за файлове хвърлят десетки свои грешки за повредени файлове
        log.warning("конверсията не успя", exc_info=True)
        raise ConvertError(DAMAGED) from exc


def _convert(settings: Settings, path: str | list[str], target: str, output_name: str | None, page: int | None) -> dict[str, Any]:
    root, outputs = workspace_paths(settings)["root"], workspace_paths(settings)["outputs"]
    given = path if isinstance(path, list) else [path]
    sources = [_source(settings, root, str(item)) for item in given]
    if not sources:
        raise ConvertError("кажи кой файл да обърна")
    source, wanted = sources[0], _normalize_target(target)
    kind = _kind(source)
    if len(sources) > 1:
        if wanted != "pdf" or any(_kind(item) not in PAIRS or not (_IMAGES | {"heic", "heif"}) & {_kind(item)} for item in sources):
            raise ConvertError("заедно се събират само снимки, и то в един PDF")
    elif kind == wanted:
        raise ConvertError("файлът вече е в този формат")
    elif wanted not in PAIRS.get(kind, set()):
        raise ConvertError(f"няма конверсия от {kind} към {wanted}. От {kind} мога към: {', '.join(sorted(PAIRS.get(kind, set()) - {kind}))}")
    if output_name:
        safe_name(output_name)
    name = named(output_name, source.stem, f".{wanted}")
    made, note = _make(settings, sources, wanted, outputs, name, page)
    for item in made:
        _check_size(settings, item)
    return _payload(settings, source, made, note, len(sources))


def _source(settings: Settings, root: Path, path: str) -> Path:
    root.mkdir(parents=True, exist_ok=True)
    source = resolve_inside(root, path)
    if not source.is_file():
        raise ConvertError(f"файлът липсва: {source.name}")
    _check_size(settings, source)
    if source.suffix.lower() not in ALLOWED_EXTS:
        raise ConvertError("този тип файл не се конвертира")
    if not source.stat().st_size:
        raise ConvertError(f"файлът {source.name} е празен")
    return source


def _kind(path: Path) -> str:
    kind = path.suffix.lower().lstrip(".")
    return {"jpeg": "jpg", "htm": "html"}.get(kind, kind)


def _normalize_target(target: str) -> str:
    value = (target or "").strip().lower().lstrip(".")
    value = TARGET_ALIASES.get(value, value)
    if value not in {name for names in PAIRS.values() for name in names}:
        raise ConvertError("целевият формат не се поддържа")
    return value


def _check_size(settings: Settings, path: Path) -> None:
    if path.stat().st_size > int(settings.onyx_upload_max_mb) * 1024 * 1024:
        raise ConvertError(f"файлът е твърде голям: най-много {settings.onyx_upload_max_mb} MB")


def _payload(settings: Settings, source: Path, made: list[Path], note: str, count: int = 1) -> dict[str, Any]:
    first = made[0]
    path, kind = relative(settings, first), first.suffix.lower().lstrip(".")
    summary = f"{f'{count} снимки' if count > 1 else source.name} → {first.name}" + (f" и още {len(made) - 1}" if len(made) > 1 else "")
    payload: dict[str, Any] = {
        "path": path,
        "source_path": relative(settings, source),
        "download_url": f"/api/files/download?path={path}",
        "kind": kind,
        "name": first.name,
        "bytes": first.stat().st_size,
        "summary": f"{summary}. {note}" if note else summary,
        "preview": {"source": source.name, "target": first.name, "kind": kind},
        "file": {"kind": kind, "name": first.name, "path": path, "summary": summary},
    }
    if note:
        payload["note"] = note
    if kind == "pdf":
        payload["pdf_path"] = path
    if len(made) > 1:
        payload["pages"] = [relative(settings, item) for item in made]
        payload["files"] = [{"kind": kind, "name": item.name, "path": relative(settings, item), "summary": item.name} for item in made]
    return payload


# --------------------------------------------------------------------------- each road


def _make(settings: Settings, sources: list[Path], wanted: str, outputs: Path, name: str, page: int | None) -> tuple[list[Path], str]:
    """(files, a note the person should know)."""
    source, kind = sources[0], _kind(sources[0])
    root = workspace_paths(settings)["root"]
    if kind in _IMAGES | {"heic", "heif"} and wanted in _IMAGES | {"pdf"}:
        with new_file(outputs, name) as target:
            images_to_pdf(sources, target) if wanted == "pdf" else _image(source, target, wanted)
        return [target], ""
    if wanted in _IMAGES:
        return _pages(source, kind, wanted, outputs, name, page)
    if wanted == "csv":
        return _to_csv(source, kind, outputs, name)
    note = ""
    with new_file(outputs, name) as target:
        if wanted == "xlsx":
            note = _to_xlsx(settings, source, kind, target)
        elif wanted == "pdf":
            note = _to_pdf(settings, source, kind, target, root)
        else:
            note = _to_text_or_word(settings, source, kind, target, wanted, root)
    return [target], note


def _to_pdf(settings: Settings, source: Path, kind: str, target: Path, root: Path) -> str:
    if kind == "html":
        text = read_text(source)
        try:
            doc_render.html_to_pdf(text, target, root, source.parent)
            return ""
        except Exception:  # noqa: BLE001 - без тази библиотека страницата се нарежда от собствените ни блокове
            log.warning("страницата не се нарисува направо", exc_info=True)
            doc_render.to_pdf(doc_blocks.from_html(text, doc_render.picture_reader(root, source.parent)), target, source.stem)
            return SIMPLER
    if kind in {"md", "txt"}:
        text = read_text(source)
        doc_render.to_pdf(doc_blocks.from_markdown(text) if kind == "md" else _lines(text), target, source.stem)
        return ""
    if kind in {"xlsx", "xls", "ods", "csv"}:
        return _table_to_pdf(settings, source, kind, target)
    if doc_office.available():
        doc_office.office_convert(source, target)
        return ""
    if kind != "docx":
        raise DocumentError(doc_office.MISSING)
    doc_render.to_pdf(doc_blocks.from_docx(source, images=True), target, source.stem)
    return SIMPLER


def _lines(text: str) -> list[Block]:
    """Plain text keeps its own lines and empty lines."""
    return [say("paragraph", part.strip("\n")) for part in text.split("\n\n") if part.strip()] or [say("paragraph", " ")]


def _table_to_pdf(settings: Settings, source: Path, kind: str, target: Path) -> str:
    """Every column on the width of the page, the headings again on each page."""
    if doc_office.available():
        with tempfile.TemporaryDirectory(prefix="onyx-table-") as folder:
            ready = Path(folder) / "table.xlsx"
            if kind == "csv":
                sheet, _file = doc_sheet.csv_sheet(source)
                doc_sheet.new_book([(source.stem, sheet.rows)]).save(str(ready))
            elif kind == "xlsx":
                ready.write_bytes(source.read_bytes())
            else:
                doc_office.office_convert(source, ready)
            _fit_pages(ready)
            doc_office.office_convert(ready, target)
        return ""
    if kind not in {"xlsx", "csv"}:
        raise DocumentError(doc_office.MISSING)
    doc_render.to_pdf(load(settings, source).blocks, target, source.stem)
    return SIMPLER


def _fit_pages(path: Path) -> None:
    from openpyxl.worksheet.properties import PageSetupProperties

    book = doc_sheet.open_book(path)
    for sheet in book.worksheets:
        if sheet.sheet_properties.pageSetUpPr is not None and sheet.sheet_properties.pageSetUpPr.fitToPage:
            continue
        rows, columns = doc_sheet._used(sheet)
        width = sum((sheet.column_dimensions[letter].width or 9) for letter in {cell.column_letter for cell in sheet[1] if hasattr(cell, "column_letter")}) if rows else 0
        sheet.page_setup.orientation = "landscape" if width > 95 or columns > 7 else "portrait"
        sheet.page_setup.paperSize = sheet.PAPERSIZE_A4
        sheet.sheet_properties.pageSetUpPr = PageSetupProperties(fitToPage=True)
        sheet.page_setup.fitToWidth, sheet.page_setup.fitToHeight = 1, 0
        sheet.print_options.gridLines = True
        if rows > 40 and not sheet.print_title_rows:
            sheet.print_title_rows = "1:1"
    book.save(path)


def _to_text_or_word(settings: Settings, source: Path, kind: str, target: Path, wanted: str, root: Path) -> str:
    if kind == "html" and wanted == "docx":
        blocks, found = doc_blocks.from_html(read_text(source), doc_render.picture_reader(root, source.parent)), None
    elif kind == "txt":
        blocks, found = _lines(read_text(source)), None
    elif kind in {"doc", "odt", "rtf"} and wanted == "docx":
        doc_office.office_convert(source, target)
        return ""
    else:
        found = load(settings, source, images=wanted in {"docx", "html"}, seconds=doc_pdf.READ_SECONDS)
        blocks = found.blocks
        if wanted == "docx":
            blocks = _with_page_breaks(blocks) if kind == "pdf" else blocks
    if not any(block.text.strip() or block.rows or block.image for block in blocks):
        raise DocumentError("във файла няма текст за прехвърляне")
    if wanted == "docx":
        doc_render.to_docx(blocks, source.stem).save(str(target))
    elif wanted == "html":
        target.write_text(doc_render.to_html(blocks, source.stem).replace(doc_render.FONT_CSS, "html { font-family: sans-serif; }"), encoding="utf-8")
    else:
        target.write_text(f"{doc_blocks.to_text(blocks, markdown=wanted == 'md')}\n", encoding="utf-8")
    return _warning(found) if found else ""


def _with_page_breaks(blocks: list[Block]) -> list[Block]:
    out: list[Block] = []
    for block in blocks:
        if out and block.page != out[-1].page:
            out.append(Block("page", page=block.page))
        out.append(block)
    return out


def _warning(found: Any) -> str:
    notes = ["Текстът е разчетен от снимка, прегледай цифрите и имената."] if found.ocr else []
    if found.unread:
        notes.append(f"Без текст останаха страници: {', '.join(map(str, found.unread))}.")
    if found.missing:
        notes.append(f"Времето не стигна за последните {found.missing} страници. Раздели файла и опитай пак.")
    return " ".join(notes)


def _to_xlsx(settings: Settings, source: Path, kind: str, target: Path) -> str:
    if kind == "csv":
        sheet, _file = doc_sheet.csv_sheet(source)
        doc_sheet.new_book([(source.stem, sheet.rows)]).save(str(target))
        return ""
    if kind in {"xls", "ods"}:
        doc_office.office_convert(source, target)
        return ""
    found = load(settings, source)
    tables = [block for block in found.blocks if block.kind == "table"]
    if not tables:
        raise DocumentError("в този файл не открих таблица за Excel")
    doc_sheet.new_book([(f"Таблица {number}", block.rows) for number, block in enumerate(tables, start=1)]).save(str(target))
    return " ".join(filter(None, [f"Пренесени са {len(tables)} таблици, всяка в свой лист." if len(tables) > 1 else "", _warning(found)]))


def _to_csv(source: Path, kind: str, outputs: Path, name: str) -> tuple[list[Path], str]:
    """Every sheet with data becomes its own file."""
    with tempfile.TemporaryDirectory(prefix="onyx-table-") as folder:
        ready = source
        if kind != "xlsx":
            ready = Path(folder) / "table.xlsx"
            doc_office.office_convert(source, ready)
        sheets, computed = doc_sheet.read_book(ready)
    sheets = [sheet for sheet in sheets if sheet.rows]
    if not sheets:
        raise DocumentError("в този файл няма данни")
    made = []
    for sheet in sheets:
        own = name if len(sheets) == 1 else named(None, f"{Path(name).stem} {sheet.name}", ".csv")
        with new_file(outputs, own) as target:
            write_csv(target, CsvFile([[csv_cell(cell) for cell in row] for row in sheet.rows]))
        made.append(target)
    notes = [f"Файлът има {len(sheets)} листа, всеки е в свой CSV."] if len(sheets) > 1 else []
    if not computed:
        notes.append("Някои формули нямаха резултат и клетките им са празни.")
    return made, " ".join(notes)


# --------------------------------------------------------------------------- pictures


def _image(source: Path, target: Path, wanted: str) -> None:
    from PIL import Image

    picture = doc_blocks.open_picture(source.read_bytes())
    if wanted == "jpg":
        if picture.mode in {"RGBA", "LA", "P"}:
            # Прозрачното става бяло като лист, не черно.
            layer = picture.convert("RGBA")
            white = Image.new("RGB", layer.size, "white")
            white.paste(layer, mask=layer.getchannel("A"))
            picture = white
        picture.convert("RGB").save(target, format="JPEG", quality=92)
    elif wanted == "webp":
        picture.convert("RGBA" if "A" in picture.mode or picture.mode == "P" else "RGB").save(target, format="WEBP", quality=90)
    else:
        picture.save(target, format="PNG")


def images_to_pdf(sources: list[Path], target: Path) -> None:
    """Each picture on its own A4 page, as big as it fits, turned the way it was taken."""
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.utils import ImageReader
    from reportlab.pdfgen import canvas

    if len(sources) > MAX_PICTURES:
        raise DocumentError(f"наведнъж събирам най-много {MAX_PICTURES} снимки")
    sheet = canvas.Canvas(str(target), pagesize=A4)
    sheet.setTitle(target.stem)
    margin = 28
    for source in sources:
        data, width, height = doc_blocks.small_image(source.read_bytes(), side=2600)
        size = landscape(A4) if width > height else A4
        sheet.setPageSize(size)
        scale = min((size[0] - 2 * margin) / width, (size[1] - 2 * margin) / height)
        wide, high = width * scale, height * scale
        sheet.drawImage(ImageReader(io.BytesIO(data)), (size[0] - wide) / 2, (size[1] - high) / 2, wide, high, mask="auto")
        sheet.showPage()
    sheet.save()


def _pages(source: Path, kind: str, wanted: str, outputs: Path, name: str, page: int | None) -> tuple[list[Path], str]:
    """Pictures of the pages exactly as they look."""
    with tempfile.TemporaryDirectory(prefix="onyx-pages-") as folder:
        ready = source
        if kind != "pdf":
            ready = Path(folder) / "slides.pdf"
            doc_office.office_convert(source, ready)
        with doc_pdf.opened(ready) as reader:
            total = len(reader.pages)
        if page is not None and not 1 <= int(page) <= total:
            raise DocumentError(f"в документа има {doc_pdf.pages_word(total)}, няма страница {page}")
        numbers = [int(page)] if page else list(range(1, min(total, MAX_PICTURES) + 1))
        made = []
        for number in numbers:
            own = name if len(numbers) == 1 else f"{Path(name).stem}-p{number}.{wanted}"
            with new_file(outputs, own) as target:
                picture = doc_pdf.page_picture(ready, number, dpi=150)
                picture.save(target, format="PNG") if wanted == "png" else picture.save(target, format="JPEG" if wanted == "jpg" else "WEBP", quality=90)
            made.append(target)
    return made, f"Направени са първите {MAX_PICTURES} от {total} страници." if not page and total > MAX_PICTURES else ""
