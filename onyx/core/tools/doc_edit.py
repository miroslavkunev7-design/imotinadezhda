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

NO_PDF_REPLACE = "„{find}“ го няма в PDF файла"
_FONT_CANDIDATES = (
    Path(__file__).resolve().parents[1] / "assets" / "fonts" / "DejaVuSans.ttf",
    Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
    Path("/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"),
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


def pdf_font_path() -> Path:
    """A font that keeps Bulgarian Cyrillic. Never a base-14 face that turns letters into boxes."""
    for path in _FONT_CANDIDATES:
        if path.is_file():
            return path
    raise DocumentError("липсва шрифт с кирилица (DejaVuSans)")


def replace_pdf_bytes(data: bytes, find: str, replace: str) -> tuple[bytes, dict[str, Any]]:
    """Replace every occurrence of ``find`` and keep pages, tables and the rest of the text."""
    needle = str(find or "")
    if not needle:
        raise DocumentError("липсва текст за търсене")
    new = str(replace or "")
    try:
        return _replace_pdf_pymupdf(data, needle, new)
    except ImportError:
        return _replace_pdf_fallback(data, needle, new)


def replace_pdf_file(source: Path, target: Path, find: str, replace: str) -> dict[str, Any]:
    data, info = replace_pdf_bytes(source.read_bytes(), find, replace)
    target.write_bytes(data)
    return info


def _replace_pdf_pymupdf(data: bytes, find: str, replace: str) -> tuple[bytes, dict[str, Any]]:
    import pymupdf

    fontfile = str(pdf_font_path())
    font = pymupdf.Font(fontfile=fontfile)
    doc = pymupdf.open(stream=data, filetype="pdf")
    try:
        pages_before = doc.page_count
        hits = 0
        for page in doc:
            found = _pdf_hits(page, find)
            if not found:
                continue
            planned: list[tuple[Any, float, tuple[float, float, float], tuple[float, float, float]]] = []
            for rect in found:
                size, color = _span_look(page, rect)
                planned.append((rect, size, color, _background(page, rect)))
            for rect, _size, _color, fill in planned:
                page.add_redact_annot(rect, fill=fill)
            page.apply_redactions(images=getattr(pymupdf, "PDF_REDACT_IMAGE_NONE", 0))
            for rect, size, color, _fill in planned:
                _write_pdf_text(page, rect, replace, size, color, font, fontfile)
                hits += 1
        if not hits:
            raise DocumentError(NO_PDF_REPLACE.format(find=find))
        out = doc.tobytes(deflate=True, garbage=4)
        if doc.page_count != pages_before:
            raise DocumentError("броят страници се промени при смяната")
    finally:
        doc.close()
    return out, {"summary": f"сменени са {hits} места" if hits > 1 else "сменено е 1 място", "pages": pages_before, "count": hits}


def _pdf_hits(page: Any, find: str) -> list[Any]:
    hits = list(page.search_for(find) or [])
    if hits:
        return hits
    words = page.get_text("words") or []
    tokens = find.split()
    if not tokens or not words:
        return []
    texts = [str(item[4]) for item in words]
    found = []
    width = len(tokens)
    for index in range(len(texts) - width + 1):
        if texts[index:index + width] != tokens:
            continue
        piece = words[index:index + width]
        found.append(type(page.rect)(min(w[0] for w in piece), min(w[1] for w in piece), max(w[2] for w in piece), max(w[3] for w in piece)))
    return found


def _span_look(page: Any, rect: Any) -> tuple[float, tuple[float, float, float]]:
    size, color = 11.0, (0.0, 0.0, 0.0)
    try:
        blocks = page.get_text("dict").get("blocks") or []
    except Exception:  # noqa: BLE001
        return size, color
    for block in blocks:
        if block.get("type") != 0:
            continue
        for line in block.get("lines") or []:
            for span in line.get("spans") or []:
                box = span.get("bbox") or (0, 0, 0, 0)
                if rect.x1 < box[0] or rect.x0 > box[2] or rect.y1 < box[1] or rect.y0 > box[3]:
                    continue
                size = float(span.get("size") or size)
                raw = int(span.get("color") or 0)
                color = ((raw >> 16) & 255) / 255, ((raw >> 8) & 255) / 255, (raw & 255) / 255
                return size, color
    return size, color


def _background(page: Any, rect: Any) -> tuple[float, float, float]:
    """The page colour just left of the letters, so the redaction does not leave a white patch on a tinted cell."""
    import pymupdf

    x1 = max(rect.x0 - 0.4, 0.4)
    x0 = max(x1 - 3.0, 0.0)
    clip = pymupdf.Rect(x0, rect.y0, x1, max(rect.y1, rect.y0 + 1))
    try:
        pix = page.get_pixmap(clip=clip, dpi=72)
        if pix.width and pix.height:
            sample = pix.pixel(0, pix.height // 2)
            return sample[0] / 255, sample[1] / 255, sample[2] / 255
    except Exception:  # noqa: BLE001
        pass
    return 1.0, 1.0, 1.0


def _write_pdf_text(page: Any, rect: Any, text: str, size: float, color: tuple[float, float, float], font: Any, fontfile: str) -> None:
    import html
    import pymupdf

    fontsize = max(float(size or 11), 6.0)
    width = max(rect.width, 4.0)
    while fontsize > 6 and font.text_length(text, fontsize=fontsize) > width + 1:
        fontsize -= 0.4
    needed = font.text_length(text, fontsize=fontsize) + 2
    box = pymupdf.Rect(rect.x0, rect.y0 - 0.6, rect.x0 + max(width, needed), rect.y1 + 1.2)
    rgb = tuple(max(0, min(255, round(channel * 255))) for channel in color)
    css = (
        "<div style='font-family: \"DejaVu Sans\", sans-serif; "
        f"font-size: {fontsize:.2f}px; color: rgb({rgb[0]},{rgb[1]},{rgb[2]}); "
        "margin: 0; padding: 0; line-height: 1;'>"
        f"{html.escape(text)}</div>"
    )
    try:
        page.insert_htmlbox(box, css)
        return
    except Exception:  # noqa: BLE001
        page.insert_font(fontname="DejaVuSans", fontfile=fontfile)
        baseline = rect.y1 - max(1.0, fontsize * 0.15)
        page.insert_text((rect.x0, baseline), text, fontname="DejaVuSans", fontsize=fontsize, color=color)


def _replace_pdf_fallback(data: bytes, find: str, replace: str) -> tuple[bytes, dict[str, Any]]:
    """pdfplumber finds the boxes, pypdf keeps the pages, reportlab writes the new Cyrillic line."""
    from io import BytesIO

    import pdfplumber
    from pypdf import PdfReader, PdfWriter
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.pdfgen.canvas import Canvas

    fontfile = str(pdf_font_path())
    pdfmetrics.registerFont(TTFont("OnyxDejaVu", fontfile))
    reader = PdfReader(BytesIO(data))
    writer = PdfWriter()
    hits = 0
    with pdfplumber.open(BytesIO(data)) as pdf:
        if len(pdf.pages) != len(reader.pages):
            raise DocumentError("PDF файлът не може да се прочете за смяна на текст")
        for index, plumber_page in enumerate(pdf.pages):
            page = reader.pages[index]
            width, height = float(page.mediabox.width), float(page.mediabox.height)
            boxes = _plumber_hits(plumber_page, find)
            if boxes:
                overlay = BytesIO()
                canvas = Canvas(overlay, pagesize=(width, height))
                for x0, top, x1, bottom, size in boxes:
                    canvas.setFillColorRGB(1, 1, 1)
                    canvas.rect(x0 - 0.6, height - bottom - 0.6, (x1 - x0) + 8, (bottom - top) + 1.4, fill=1, stroke=0)
                    canvas.setFillColorRGB(0, 0, 0)
                    canvas.setFont("OnyxDejaVu", size)
                    canvas.drawString(x0, height - bottom + 1.2, replace)
                    hits += 1
                canvas.save()
                overlay.seek(0)
                page.merge_page(PdfReader(overlay).pages[0])
                _blank_pdf_literal(page, find)
            writer.add_page(page)
    if not hits:
        raise DocumentError(NO_PDF_REPLACE.format(find=find))
    out = BytesIO()
    writer.write(out)
    return out.getvalue(), {"summary": f"сменени са {hits} места" if hits > 1 else "сменено е 1 място", "pages": len(reader.pages), "count": hits}


def _plumber_hits(page: Any, find: str) -> list[tuple[float, float, float, float, float]]:
    words = page.extract_words() or []
    tokens = find.split()
    texts = [str(item.get("text") or "") for item in words]
    found: list[tuple[float, float, float, float, float]] = []
    width = len(tokens)
    if not width:
        return found
    for index in range(len(texts) - width + 1):
        if texts[index:index + width] != tokens:
            continue
        piece = words[index:index + width]
        found.append((
            min(float(item["x0"]) for item in piece),
            min(float(item["top"]) for item in piece),
            max(float(item["x1"]) for item in piece),
            max(float(item["bottom"]) for item in piece),
            max(float(item.get("height") or 11) for item in piece),
        ))
    if found:
        return found
    whole = page.extract_text() or ""
    if find in whole:
        # Last resort: one box covering the first visual line that contains the phrase.
        for item in words:
            if find.split()[0] == item.get("text"):
                found.append((float(item["x0"]), float(item["top"]), float(item["x1"]) + 80, float(item["bottom"]), float(item.get("height") or 11)))
                break
    return found


def _blank_pdf_literal(page: Any, find: str) -> None:
    """Drop a literal Tj string when the producer stored the phrase as plain text."""
    try:
        contents = page.get_contents()
        if contents is None:
            return
        data = contents.get_data()
        raw = find.encode("utf-8")
        if raw in data:
            contents.set_data(data.replace(raw, b""))
            page[page.indirect_reference]  # keep a reference so the change sticks
    except Exception:  # noqa: BLE001
        return


def change_pdf(settings: Settings, source: Path, target: Path, action: str, args: dict[str, Any]) -> dict[str, Any]:
    if action == "replace":
        find = str(args.get("find") or "")
        if not find:
            raise DocumentError("липсва текст за търсене")
        info = replace_pdf_file(source, target, find, str(args.get("replace") or args.get("new") or ""))
        return {"summary": info["summary"], "pages": info["pages"]}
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
__all__ = ["CHANGERS", "NEW_FILE", "content", "paragraphs_of", "put_spans", "replace_pdf_bytes", "replace_pdf_file", "split", "texts_of", "workspace_paths"]
