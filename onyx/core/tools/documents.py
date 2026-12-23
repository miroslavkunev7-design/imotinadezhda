"""The assistant's documents: read any file, write PDF, Word, Excel, CSV and text, and change what already exists.

Reading is in doc_read, tables in doc_sheet, pages of PDF in doc_pdf, the look in doc_render, changes in doc_edit.
"""

from __future__ import annotations

import json
import os
import shutil
from pathlib import Path
from typing import Any

from core.config import Settings
from core.tools import doc_blocks, doc_edit, doc_office, doc_render, doc_sheet
from core.tools.doc_io import (
    VERSIONS,
    CsvFile,
    DocumentError,
    csv_cell,
    keep_version,
    last_version,
    named,
    new_file,
    resolve_inside,
    source_file,
    workspace_paths,
    write_csv,
    written,
)
from core.tools.doc_read import read_document

__all__ = ["DocumentError", "edit_document", "letterhead_file", "read_document", "resolve_inside", "workspace_paths", "write_report"]

KINDS = {"pdf", "docx", "xlsx", "csv", "md", "txt"}
KIND_NAMES = {"word": "docx", "doc": "docx", "excel": "xlsx", "xls": "xlsx", "markdown": "md", "text": "txt"}
LETTERHEAD = "бланка.docx"
SHEET_ACTIONS = {*doc_sheet.ACTIONS, "add_sheet"}


# --------------------------------------------------------------------------- writing


def letterhead_file(settings: Settings) -> Path:
    """The company's own sheet, given by the owner. Without it nothing is made up."""
    path = workspace_paths(settings)["root"] / "templates" / LETTERHEAD
    if not path.is_file():
        raise DocumentError("няма качена бланка на агенцията. Качи Word файл с името „бланка.docx“ при шаблоните и ще пиша върху нея")
    return path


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
    filename: str | None,
    kind: str,
    title: str = "",
    rows: Any = None,
    paragraphs: Any = None,
    sections: Any = None,
    letterhead: bool = False,
) -> dict[str, Any]:
    """A new file in outputs/. Only what was given is written; missing data is an error, never an example."""
    kind = str(kind or "").strip().lower().lstrip(".")
    kind = KIND_NAMES.get(kind, kind)
    if kind not in KINDS:
        raise DocumentError("мога да направя PDF, Word (docx), Excel (xlsx), CSV и текст")
    title = str(title or "").strip()
    args = {"rows": rows, "paragraphs": paragraphs, "sections": sections}
    name = named(filename, title or "документ", f".{kind}")
    if kind in {"xlsx", "csv"}:
        return _write_table(settings, name, kind, title, args)
    body = doc_edit.content(args)
    if not body:
        raise DocumentError("няма какво да запиша: липсва текстът на документа")
    first = body[0]
    blocks = body if not title or (first.kind == "heading" and first.text.strip().lower() == title.lower()) else [*doc_edit.content({"title": title}), *body]
    sheet = letterhead_file(settings) if letterhead else None
    with new_file(workspace_paths(settings)["outputs"], name) as target:
        if kind == "docx":
            doc_render.to_docx(blocks, title, sheet).save(str(target))
        elif kind == "pdf" and sheet:
            draft = target.with_name(f".{target.stem}.docx")
            try:
                doc_render.to_docx(blocks, title, sheet).save(str(draft))
                doc_office.office_convert(draft, target)
            finally:
                draft.unlink(missing_ok=True)
        elif kind == "pdf":
            doc_render.to_pdf(blocks, target, title)
        else:
            target.write_text(f"{doc_blocks.to_text(blocks, markdown=kind == 'md')}\n", encoding="utf-8")
    return written(settings, target, title or target.stem)


def _write_table(settings: Settings, name: str, kind: str, title: str, args: dict[str, Any]) -> dict[str, Any]:
    sheets = _tables(title, args)
    if not sheets:
        raise DocumentError("липсват данни за таблицата. Кажи какво да има в редовете ѝ")
    with new_file(workspace_paths(settings)["outputs"], name) as target:
        computed = True
        if kind == "xlsx":
            doc_sheet.new_book(sheets).save(str(target))
            if any(str(cell).startswith("=") for _name, rows in sheets for row in rows for cell in row):
                computed = doc_sheet.store_results(target)
        else:
            rows = [row for _name, rows in sheets for row in rows]
            write_csv(target, CsvFile([[csv_cell(cell) for cell in row] for row in rows]))
    count = sum(len(rows) for _name, rows in sheets)
    note = {} if computed else {"note": "Формулите ще се изчислят, когато отвориш файла в Excel."}
    return written(settings, target, f"{title or target.stem}, {count} реда", rows=count, **note)


def _tables(title: str, args: dict[str, Any]) -> list[tuple[str, list[list[Any]]]]:
    """[(sheet, rows)]. Rows as given keep their numbers; text without a table becomes one row per line, never lost."""
    rows = doc_blocks.rows_from(args["rows"])
    found = [(title or "Таблица", rows)] if rows else []
    heading = title
    loose: list[list[Any]] = []
    for item in args["sections"] if isinstance(args["sections"], list) else []:
        part = doc_blocks.rows_from(item.get("table") or item.get("rows")) if isinstance(item, dict) else []
        if part:
            found.append((str(item.get("heading") or item.get("title") or title or "Таблица"), part))
    for block in doc_edit.content({"paragraphs": args["paragraphs"], "sections": None if found else args["sections"]}):
        if block.kind == "heading":
            heading = block.text
        elif block.kind == "table":
            found.append((heading or "Таблица", block.rows))
        else:
            loose.append([block.text])
    if loose:
        found.append((title if title and not found else "Текст", loose))
    return found


# --------------------------------------------------------------------------- changing


def edit_document(settings: Settings, path: str, action: str, output_name: str | None = None, **args: Any) -> dict[str, Any]:
    """Change a file. In place the version before is kept and can come back; with ``output_name`` the file is not touched."""
    source = source_file(settings, path)
    action = str(action or "").strip().lower()
    if action == "restore":
        return _restore(settings, source)
    if action == "split":
        return _split(settings, source, path, args)
    suffix = source.suffix.lower()
    change = _changer(suffix)
    if change is None:
        raise DocumentError("мога да променям PDF, Word, Excel, CSV, PowerPoint и текст. Друг файл първо обърни в един от тези видове")
    if output_name or action in doc_edit.NEW_FILE:
        ending = {"merge": "слят", "extract_pages": "страници"}.get(action, "нов")
        with new_file(workspace_paths(settings)["outputs"], named(output_name, f"{source.stem} {ending}", suffix)) as target:
            result = change(settings, source, target, action, args)
        return written(settings, target, **result)
    draft = source.with_name(f".{source.stem}.draft{suffix}")
    try:
        result = change(settings, source, draft, action, args)
        version = keep_version(settings, source)
        os.replace(draft, source)
    finally:
        draft.unlink(missing_ok=True)
    result["summary"] += ". Предишният вид е запазен"
    return written(settings, source, version=version, **result)


def _changer(suffix: str) -> Any:
    if suffix == ".xlsx":
        return lambda _settings, source, target, action, args: doc_sheet.change_book(source, target, action, args)
    if suffix == ".csv":
        return lambda _settings, source, target, action, args: doc_sheet.change_csv(source, target, action, args)
    if suffix == ".pptx":
        from core.tools.presentations import change_presentation

        return change_presentation
    return doc_edit.CHANGERS.get(suffix)


def _restore(settings: Settings, source: Path) -> dict[str, Any]:
    """The version before the last change. The present one is kept too, so this can be taken back as well."""
    before = last_version(settings, source)
    if before is None:
        raise DocumentError(f"няма запазен предишен вид на {source.name}")
    keep_version(settings, source)
    shutil.copy2(before, source)
    before.unlink()
    return written(settings, source, "върнат е предишният вид")


def _split(settings: Settings, source: Path, path: str, args: dict[str, Any]) -> dict[str, Any]:
    if source.suffix.lower() != ".pdf":
        raise DocumentError("на страници се разделя само PDF")
    made = doc_edit.split(settings, path, args)
    files = [written(settings, item, item.name)["file"] for item in made]
    first = written(settings, made[0], f"разделен на {len(made)} файла")
    return {**first, "files": files, "pages": len(made)}


def versions_folder(settings: Settings) -> Path:
    return workspace_paths(settings)["root"] / VERSIONS
