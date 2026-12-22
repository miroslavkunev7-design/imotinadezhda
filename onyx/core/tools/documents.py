"""Read, create, and edit local office documents with path-traversal protection."""

from __future__ import annotations

import csv
import json
from pathlib import Path
from typing import Any

from core.config import Settings


class DocumentError(RuntimeError):
    pass


def workspace_paths(settings: Settings) -> dict[str, Path]:
    root = settings.onyx_workspace_dir.resolve()
    outputs = (root / "outputs").resolve()
    runs = (root / "runs").resolve()
    return {"root": root, "outputs": outputs, "runs": runs}


def resolve_inside(base: Path, candidate: str) -> Path:
    base_resolved = base.resolve()
    raw = Path(candidate)
    target = raw.resolve() if raw.is_absolute() else (base_resolved / raw).resolve()
    try:
        target.relative_to(base_resolved)
    except ValueError as exc:
        raise DocumentError("този файл е извън папката на агента и не мога да го отворя") from exc
    return target


def _safe_output_name(filename: str) -> str:
    safe_name = Path(filename).name
    if not safe_name or safe_name != filename or ".." in filename:
        raise DocumentError("невалидно име на файл")
    return safe_name


def read_document(settings: Settings, path: str) -> dict[str, Any]:
    paths = workspace_paths(settings)
    paths["root"].mkdir(parents=True, exist_ok=True)
    target = resolve_inside(paths["root"], path)
    if not target.is_file():
        raise DocumentError(f"файлът липсва: {target.name}")
    suffix = target.suffix.lower()
    if suffix == ".csv":
        with target.open(encoding="utf-8", newline="") as handle:
            rows = list(csv.reader(handle))
        return {"path": str(target), "type": "csv", "rows": rows[:500]}
    if suffix == ".xlsx":
        from openpyxl import load_workbook

        book = load_workbook(target, read_only=True, data_only=True)
        sheets = {}
        for name in book.sheetnames:
            sheet = book[name]
            sheets[name] = [[cell for cell in row] for row in sheet.iter_rows(values_only=True)]
        return {"path": str(target), "type": "xlsx", "sheets": sheets}
    if suffix == ".pdf":
        from pypdf import PdfReader

        reader = PdfReader(str(target))
        text = "\n".join((page.extract_text() or "") for page in reader.pages)
        return {"path": str(target), "type": "pdf", "pages": len(reader.pages), "text": text[:20000]}
    if suffix == ".docx":
        from docx import Document

        document = Document(str(target))
        text = "\n".join(paragraph.text for paragraph in document.paragraphs)
        return {"path": str(target), "type": "docx", "text": text[:20000]}
    raise DocumentError("поддържат се PDF, DOCX, XLSX и CSV")


def _table(rows: Any) -> list[list[Any]]:
    """Rows as lists. The model also writes them as objects, whose keys then become the first row."""
    given = rows if isinstance(rows, list) else []
    if given and all(isinstance(row, dict) for row in given):
        head = list(dict.fromkeys(key for row in given for key in row))
        return [head, *([_cell(row.get(key)) for key in head] for row in given)]
    return [[_cell(value) for value in row] if isinstance(row, list | tuple) else [_cell(row)] for row in given]


def _cell(value: Any) -> Any:
    return json.dumps(value, ensure_ascii=False) if isinstance(value, dict | list) else value


def write_report(
    settings: Settings,
    filename: str,
    kind: str,
    title: str,
    rows: list[list[Any]] | None = None,
    paragraphs: list[str] | None = None,
) -> dict[str, Any]:
    paths = workspace_paths(settings)
    paths["outputs"].mkdir(parents=True, exist_ok=True)
    target = resolve_inside(paths["outputs"], _safe_output_name(filename))
    kind_l = (kind or "").lower()
    if kind_l in {"xlsx", "excel", "csv"}:
        rows = _table(rows)
        if not rows:
            raise DocumentError("няма данни за таблицата. Кажи какви редове да има")
    paragraphs = paragraphs or [title]

    if kind_l in {"xlsx", "excel"}:
        from openpyxl import Workbook

        if target.suffix.lower() != ".xlsx":
            target = target.with_suffix(".xlsx")
        book = Workbook()
        sheet = book.active
        sheet.title = "report"
        for row in rows:
            sheet.append(list(row))
        book.save(target)
    elif kind_l == "docx":
        from docx import Document

        if target.suffix.lower() != ".docx":
            target = target.with_suffix(".docx")
        document = Document()
        document.add_heading(title, level=1)
        for paragraph in paragraphs:
            document.add_paragraph(str(paragraph))
        document.save(target)
    elif kind_l == "pdf":
        _write_pdf(target if target.suffix.lower() == ".pdf" else target.with_suffix(".pdf"), title, paragraphs)
        target = target if target.suffix.lower() == ".pdf" else target.with_suffix(".pdf")
    elif kind_l == "csv":
        if target.suffix.lower() != ".csv":
            target = target.with_suffix(".csv")
        with target.open("w", encoding="utf-8", newline="") as handle:
            writer = csv.writer(handle)
            for row in rows:
                writer.writerow(list(row))
    else:
        raise DocumentError("генерират се PDF, Excel, DOCX и CSV")
    return {"path": str(target), "type": kind_l, "bytes": target.stat().st_size}


def edit_document(
    settings: Settings,
    path: str,
    action: str,
    find: str | None = None,
    replace: str | None = None,
    paragraph: str | None = None,
    cell: str | None = None,
    value: Any = None,
    row: list[Any] | None = None,
    merge_path: str | None = None,
    output_name: str | None = None,
) -> dict[str, Any]:
    paths = workspace_paths(settings)
    paths["root"].mkdir(parents=True, exist_ok=True)
    paths["outputs"].mkdir(parents=True, exist_ok=True)
    source = resolve_inside(paths["root"], path)
    if not source.is_file():
        raise DocumentError(f"файлът липсва: {source.name}")
    suffix = source.suffix.lower()
    destination = source
    if output_name:
        destination = resolve_inside(paths["outputs"], _safe_output_name(output_name))

    if suffix == ".csv":
        _edit_csv(source, destination, action, find, replace, row)
    elif suffix == ".xlsx":
        _edit_xlsx(source, destination, action, cell, value, row)
    elif suffix == ".docx":
        _edit_docx(source, destination, action, find, replace, paragraph)
    elif suffix == ".pdf":
        extra = resolve_inside(paths["root"], merge_path) if merge_path else None
        _edit_pdf(source, destination, action, find, replace, paragraph, extra)
    else:
        raise DocumentError("редактират се PDF, DOCX, XLSX и CSV")
    return {"path": str(destination), "type": suffix.lstrip("."), "action": action}


def _edit_csv(
    source: Path,
    destination: Path,
    action: str,
    find: str | None,
    replace: str | None,
    row: list[Any] | None,
) -> None:
    with source.open(encoding="utf-8", newline="") as handle:
        rows = list(csv.reader(handle))
    if action == "add_row":
        if not row:
            raise DocumentError("липсва row")
        rows.append([str(item) for item in row])
    elif action == "replace":
        if find is None or replace is None:
            raise DocumentError("нужни са find и replace")
        rows = [[cell.replace(find, replace) for cell in current] for current in rows]
    else:
        raise DocumentError("CSV поддържа replace и add_row")
    destination.parent.mkdir(parents=True, exist_ok=True)
    with destination.open("w", encoding="utf-8", newline="") as handle:
        csv.writer(handle).writerows(rows)


def _edit_xlsx(
    source: Path,
    destination: Path,
    action: str,
    cell: str | None,
    value: Any,
    row: list[Any] | None,
) -> None:
    from openpyxl import load_workbook

    book = load_workbook(source)
    sheet = book.active
    if action == "update_cell":
        if not cell:
            raise DocumentError("липсва cell")
        sheet[cell] = value
    elif action == "add_row":
        if not row:
            raise DocumentError("липсва row")
        sheet.append(list(row))
    else:
        raise DocumentError("XLSX поддържа update_cell и add_row")
    destination.parent.mkdir(parents=True, exist_ok=True)
    book.save(destination)


def _edit_docx(
    source: Path,
    destination: Path,
    action: str,
    find: str | None,
    replace: str | None,
    paragraph: str | None,
) -> None:
    from docx import Document

    document = Document(str(source))
    if action == "replace":
        if find is None or replace is None:
            raise DocumentError("нужни са find и replace")
        for item in document.paragraphs:
            if find in item.text:
                item.text = item.text.replace(find, replace)
    elif action == "add_paragraph":
        if not paragraph:
            raise DocumentError("липсва paragraph")
        document.add_paragraph(paragraph)
    else:
        raise DocumentError("DOCX поддържа replace и add_paragraph")
    destination.parent.mkdir(parents=True, exist_ok=True)
    document.save(str(destination))


def _edit_pdf(
    source: Path,
    destination: Path,
    action: str,
    find: str | None,
    replace: str | None,
    paragraph: str | None,
    extra: Path | None,
) -> None:
    from pypdf import PdfReader, PdfWriter

    reader = PdfReader(str(source))
    writer = PdfWriter()
    if action == "merge":
        if extra is None or not extra.is_file():
            raise DocumentError("липсва merge_path")
        for page in reader.pages:
            writer.add_page(page)
        other = PdfReader(str(extra))
        for page in other.pages:
            writer.add_page(page)
        destination.parent.mkdir(parents=True, exist_ok=True)
        with destination.open("wb") as handle:
            writer.write(handle)
        return

    text = "\n".join((page.extract_text() or "") for page in reader.pages)
    if action == "replace":
        if find is None or replace is None:
            raise DocumentError("нужни са find и replace")
        text = text.replace(find, replace)
    elif action == "add_page":
        if not paragraph:
            raise DocumentError("липсва paragraph")
        text = (text + "\n" + paragraph).strip()
    else:
        raise DocumentError("PDF поддържа merge, replace и add_page")
    _write_pdf(destination, source.stem, text.splitlines() or [text])


def _write_pdf(target: Path, title: str, paragraphs: list[str]) -> None:
    from reportlab.lib.pagesizes import A4
    from reportlab.pdfgen import canvas

    target.parent.mkdir(parents=True, exist_ok=True)
    pdf = canvas.Canvas(str(target), pagesize=A4)
    pdf.setTitle(title)
    y = 800
    pdf.drawString(50, y, title[:90])
    for paragraph in paragraphs:
        y -= 20
        if y < 50:
            pdf.showPage()
            y = 800
        pdf.drawString(50, y, str(paragraph)[:100])
    pdf.save()
