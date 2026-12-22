"""Changes in Word, PDF and text files. What is not asked to change stays exactly as it was."""

from __future__ import annotations

import re
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

from core.config import Settings
from core.tools import doc_blocks, doc_pdf, doc_render
from core.tools.doc_blocks import Block, open_docx
from core.tools.doc_io import DocumentError, decode, source_file, workspace_paths

NO_PDF_REPLACE = (
    "Текстът вътре в PDF не се сменя, без да се развалят снимките, таблиците и подписите. "
    "Обърни файла в Word, смени текста там и после го върни в PDF"
)


def content(args: dict[str, Any]) -> list[Block]:
    """The new text from any of the shapes a tool call can carry."""
    blocks: list[Block] = []
    title = str(args.get("title") or "").strip()
    if title:
        blocks.append(Block("heading", doc_blocks.inline(title), 1))
    paragraphs = args.get("paragraphs") if args.get("paragraphs") is not None else args.get("paragraph")
    words = ""
    for text in map(str, paragraphs if isinstance(paragraphs, list) else [paragraphs] if paragraphs else []):
        # Редовете на една таблица остават заедно, всичко друго е отделен абзац.
        words += ("\n" if " | " in text and " | " in words.rsplit("\n", 1)[-1] else "\n\n") + text
    blocks += doc_blocks.from_markdown(words)
    blocks += doc_blocks.from_sections(args.get("sections"))
    rows = doc_blocks.rows_from(args.get("rows"))
    if rows:
        blocks.append(doc_blocks.table(rows))
    return blocks


# --------------------------------------------------------------------------- Word


def paragraphs_of(document: Any) -> Iterator[Any]:
    """Every paragraph of a Word file: text, tables, text boxes, headers and footers."""
    from docx.oxml.ns import qn

    roots = [document.element.body]
    for section in document.sections:
        for part in (section.header, section.first_page_header, section.even_page_header, section.footer, section.first_page_footer, section.even_page_footer):
            if not part.is_linked_to_previous:
                roots.append(part._element)
    seen = []
    for root in roots:
        if any(root is other for other in seen):
            continue
        seen.append(root)
        yield from root.iter(qn("w:p"))


def texts_of(paragraph: Any) -> list[Any]:
    """The pieces of text of one paragraph, without those of a text box standing in it."""
    from docx.oxml.ns import qn

    return [node for node in paragraph.iter(qn("w:t")) if next(node.iterancestors(qn("w:p"))) is paragraph]


def put_spans(nodes: list[Any], spans: list[tuple[int, int, str]]) -> None:
    """Put new text over places of the joined text. The first piece touched gives the look; the others only lose letters."""
    starts, at = [], 0
    for node in nodes:
        starts.append(at)
        at += len(node.text or "")
    for begin, end, new in sorted(spans, reverse=True):
        first = True
        for node, start in zip(nodes, starts, strict=True):
            text = node.text or ""
            low, high = max(begin - start, 0), min(end - start, len(text))
            if low >= len(text) or high <= 0 or low >= high:
                continue
            node.text = text[:low] + (new if first else "") + text[high:]
            node.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
            first = False
    for node in nodes:
        if "\n" in (node.text or ""):
            _break_lines(node)


def _break_lines(node: Any) -> None:
    from docx.oxml import OxmlElement

    lines = node.text.split("\n")
    node.text = lines[0]
    after = node
    for line in lines[1:]:
        for name in ("w:br", "w:t"):
            added = OxmlElement(name)
            after.addnext(added)
            after = added
        after.text = line
        after.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")


def replace_in_docx(document: Any, find: str, new: str) -> int:
    count = 0
    for paragraph in paragraphs_of(document):
        nodes = texts_of(paragraph)
        joined = "".join(node.text or "" for node in nodes)
        spans = [(match.start(), match.end(), new) for match in re.finditer(re.escape(find), joined)]
        if spans:
            put_spans(nodes, spans)
            count += len(spans)
    return count


def change_docx(settings: Settings, source: Path, target: Path, action: str, args: dict[str, Any]) -> dict[str, Any]:
    document = open_docx(source)
    if action == "replace":
        find = str(args.get("find") or "")
        if not find:
            raise DocumentError("липсва текст за търсене")
        count = replace_in_docx(document, find, str(args.get("replace") or ""))
        if not count:
            raise DocumentError(f"„{find}“ го няма в документа")
        note = f"сменени са {count} места" if count > 1 else "сменено е 1 място"
    elif action in {"add_paragraph", "add_section", "add_table"}:
        blocks = content(args)
        if not blocks:
            raise DocumentError("липсва текст за добавяне")
        doc_render.append_blocks(document, blocks)
        note = "текстът е добавен в края"
    elif action == "add_row":
        note = _add_docx_row(document, args)
    elif action == "delete_paragraph":
        note = _delete_paragraph(document, str(args.get("find") or args.get("paragraph") or ""))
    else:
        raise DocumentError("в Word мога: замяна на текст, нов абзац, нов раздел, таблица, ред в таблица и триене на абзац")
    document.save(str(target))
    return {"summary": note}


def _add_docx_row(document: Any, args: dict[str, Any]) -> str:
    """A new row under the last one of a table, with the same look."""
    from copy import deepcopy

    row = args.get("row") or args.get("values")
    if not document.tables:
        raise DocumentError("в документа няма таблица")
    number = int(args.get("table") or len(document.tables))
    if not 1 <= number <= len(document.tables):
        raise DocumentError(f"в документа има {len(document.tables)} таблици")
    if not isinstance(row, list) or not row:
        raise DocumentError("липсват стойности за реда")
    grid = document.tables[number - 1]
    grid._tbl.append(deepcopy(grid.rows[-1]._tr))
    for cell, value in zip(doc_blocks._once_cells(grid.rows[-1]), [*row, *[""] * 50], strict=False):
        nodes = [node for paragraph in cell.paragraphs for node in texts_of(paragraph._p)]
        for node in nodes[1:]:
            node.text = ""
        if nodes:
            nodes[0].text = str(value)
        else:
            cell.paragraphs[0].add_run(str(value))
    return f"добавен е ред в таблица {number}"


def _delete_paragraph(document: Any, find: str) -> str:
    if not find.strip():
        raise DocumentError("кажи кой абзац да изтрия: напиши думи от него")
    found = [item for item in document.paragraphs if find.strip().lower() in item.text.lower()]
    if len(found) != 1:
        raise DocumentError(f"„{find}“ го няма в документа" if not found else f"„{find}“ го има в {len(found)} абзаца. Напиши повече думи от точния")
    found[0]._p.getparent().remove(found[0]._p)
    return "абзацът е изтрит"


# --------------------------------------------------------------------------- PDF


def change_pdf(settings: Settings, source: Path, target: Path, action: str, args: dict[str, Any]) -> dict[str, Any]:
    if action == "replace":
        raise DocumentError(NO_PDF_REPLACE)
    if action in {"add_page", "add_paragraph", "add_section", "add_table"}:
        blocks = content(args)
        if not blocks:
            raise DocumentError("липсва текст за новата страница")
        extra = target.with_name(f".{target.stem}-page.pdf")
        try:
            doc_render.to_pdf(blocks, extra)
            before = _count(source)
            total = doc_pdf.append_pdf(source, [extra], target)
        finally:
            extra.unlink(missing_ok=True)
        added = total - before
        return {"summary": f"добавена е страница {total}" if added == 1 else f"добавени са {added} страници", "pages": total}
    if action == "merge":
        paths = args.get("paths") or args.get("merge_path") or args.get("path_to_merge")
        paths = paths if isinstance(paths, list) else [paths] if paths else []
        if not paths:
            raise DocumentError("кажи с кой файл да го слея")
        others = [source_file(settings, str(item)) for item in paths]
        if any(item.suffix.lower() != ".pdf" for item in others):
            raise DocumentError("слива се само PDF с PDF. Първо обърни другия файл в PDF")
        total = doc_pdf.append_pdf(source, others, target)
        return {"summary": f"слети са {len(others) + 1} файла, общо {doc_pdf.pages_word(total)}", "pages": total}
    with doc_pdf.opened(source) as reader:
        total = len(reader.pages)
        everything = list(range(1, total + 1))
        given = args.get("pages") if args.get("pages") not in (None, "") else args.get("page")
        if action == "extract_pages":
            chosen = doc_pdf.page_list(given, total)
            doc_pdf.write_pages(reader, chosen, target)
            return {"summary": f"извадени са {doc_pdf.pages_word(len(chosen))}" if len(chosen) > 1 else f"извадена е страница {chosen[0]}", "pages": len(chosen)}
        if action == "delete_pages":
            gone = doc_pdf.page_list(given, total)
            left = [number for number in everything if number not in gone]
            if not left:
                raise DocumentError("така не остава нито една страница")
            doc_pdf.write_pages(reader, left, target)
            return {"summary": (f"изтрити са {len(gone)}" if len(gone) > 1 else "изтрита е 1") + f", {'остава' if len(left) == 1 else 'остават'} {doc_pdf.pages_word(len(left))}", "pages": len(left)}
        if action == "rotate_pages":
            try:
                angle = int(args.get("angle") or args.get("value") or 90)
            except (TypeError, ValueError) as exc:
                raise DocumentError("ъгълът е 90, 180 или 270 градуса") from exc
            if angle % 90 or not angle % 360:
                raise DocumentError("ъгълът е 90, 180 или 270 градуса")
            chosen = everything if given in (None, "") else doc_pdf.page_list(given, total)
            doc_pdf.write_pages(reader, everything, target, dict.fromkeys(chosen, angle % 360))
            return {"summary": f"завъртени са {doc_pdf.pages_word(len(chosen))}" if len(chosen) > 1 else f"завъртяна е страница {chosen[0]}", "pages": total}
    raise DocumentError("в PDF мога: нова страница, сливане, изваждане, триене, завъртане и разделяне на страници")


def _count(path: Path) -> int:
    with doc_pdf.opened(path) as reader:
        return len(reader.pages)


def split(settings: Settings, path: str, args: dict[str, Any]) -> list[Path]:
    given = args.get("pages")
    groups = None
    if given not in (None, "", []):
        with doc_pdf.opened(source_file(settings, path)) as reader:
            total = len(reader.pages)
        parts = given if isinstance(given, list) else re.split(r"[,;]", str(given))
        groups = [doc_pdf.page_list(part, total) for part in parts if str(part).strip()]
    return doc_pdf.split_pdf(settings, path, groups)


# --------------------------------------------------------------------------- plain text


def change_text(settings: Settings, source: Path, target: Path, action: str, args: dict[str, Any]) -> dict[str, Any]:
    text, encoding = decode(source.read_bytes())
    if action == "replace":
        find = str(args.get("find") or "")
        count = text.count(find) if find else 0
        if not count:
            raise DocumentError(f"„{find}“ го няма във файла" if find else "липсва текст за търсене")
        text, note = text.replace(find, str(args.get("replace") or "")), f"сменени са {count} места"
    elif action in {"add_paragraph", "add_section", "add_table"}:
        added = doc_blocks.to_text(content(args), markdown=source.suffix.lower() == ".md")
        if not added:
            raise DocumentError("липсва текст за добавяне")
        if source.suffix.lower() in {".html", ".htm"}:
            raise DocumentError("в уеб страница мога само да сменям текст")
        text, note = f"{text.rstrip()}\n\n{added}\n", "текстът е добавен в края"
    else:
        raise DocumentError("в този файл мога да сменям текст и да добавям абзац")
    try:
        data = text.encode(encoding)
    except UnicodeEncodeError:
        data = text.encode("utf-8")
    target.write_bytes(data)
    return {"summary": note}


CHANGERS: dict[str, Callable[[Settings, Path, Path, str, dict[str, Any]], dict[str, Any]]] = {
    ".docx": change_docx, ".pdf": change_pdf, ".txt": change_text, ".md": change_text, ".html": change_text, ".htm": change_text,
}
NEW_FILE = {"merge", "extract_pages"}
__all__ = ["CHANGERS", "NEW_FILE", "content", "paragraphs_of", "put_spans", "split", "texts_of", "workspace_paths"]
