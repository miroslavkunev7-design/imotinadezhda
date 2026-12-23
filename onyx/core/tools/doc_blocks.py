"""One shape for every document: a list of blocks. Each format is read into it and written from it.

So a table from Word stays a table in PDF, Markdown and in the text the model reads.
"""

from __future__ import annotations

import io
import re
from collections.abc import Callable, Iterator
from contextlib import suppress
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from core.tools.doc_io import DocumentError, csv_cell

MAX_IMAGE_PIXELS = 40_000_000


@dataclass
class Run:
    text: str
    bold: bool = False
    italic: bool = False


@dataclass
class Block:
    """kind is heading, paragraph, bullet, number, table, image or page (a page break)."""

    kind: str
    runs: list[Run] = field(default_factory=list)
    level: int = 1
    rows: list[list[str]] = field(default_factory=list)
    image: bytes = b""
    width: float = 0
    page: int = 0
    number: int = 0

    @property
    def text(self) -> str:
        return "".join(run.text for run in self.runs)


def say(kind: str, text: str, level: int = 1, bold: bool = False) -> Block:
    return Block(kind, [Run(text, bold)], level)


def table(rows: list[list[Any]]) -> Block:
    clean = [[csv_cell(cell).strip() for cell in row] for row in rows]
    width = max((len(row) for row in clean), default=0)
    return Block("table", rows=[row + [""] * (width - len(row)) for row in clean])


# --------------------------------------------------------------------------- text and markdown

_INLINE = re.compile(r"(\*\*|__)(?P<bold>\S(?:.*?\S)?)\1|(?<![\w*])\*(?P<star>[^\s*](?:[^*]*[^\s*])?)\*(?![\w*])|(?<!\w)_(?P<line>[^\s_](?:[^_]*[^\s_])?)_(?!\w)")
_LINK = re.compile(r"!?\[([^\]]*)\]\(([^)\s]+)[^)]*\)")
_RULE = re.compile(r"\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*")


def inline(text: str) -> list[Run]:
    """**bold** and *italic* of Markdown. A link keeps its words and its address."""
    text = _LINK.sub(lambda match: match[1] if not match[1] or match[2].startswith(("#", "data:")) else f"{match[1]} ({match[2]})", text)
    runs: list[Run] = []
    at = 0
    for match in _INLINE.finditer(text):
        if match.start() > at:
            runs.append(Run(text[at : match.start()]))
        bold = match["bold"]
        runs.append(Run(bold or match["star"] or match["line"], bold=bool(bold), italic=not bold))
        at = match.end()
    if at < len(text) or not runs:
        runs.append(Run(text[at:]))
    return [Run(run.text.replace("`", ""), run.bold, run.italic) for run in runs]


def from_text(text: str) -> list[Block]:
    return [say("paragraph", line.strip()) for line in text.splitlines() if line.strip()]


def from_markdown(text: str) -> list[Block]:
    blocks: list[Block] = []
    words: list[str] = []
    lines = text.splitlines()

    def flush() -> None:
        if words:
            blocks.append(Block("paragraph", inline(" ".join(words))))
            words.clear()

    index = 0
    while index < len(lines):
        line = lines[index].rstrip()
        stripped = line.strip()
        index += 1
        if stripped.startswith("```"):
            flush()
            while index < len(lines) and not lines[index].strip().startswith("```"):
                blocks.append(say("paragraph", lines[index].rstrip()))
                index += 1
            index += 1
        elif not stripped:
            flush()
        elif match := re.fullmatch(r"(#{1,6})\s+(.*?)\s*#*", stripped):
            flush()
            blocks.append(Block("heading", inline(match[2]), len(match[1])))
        elif "|" in stripped and index < len(lines) and _RULE.fullmatch(lines[index]) and "-" in lines[index]:
            flush()
            rows = [_cells(stripped)]
            index += 1
            while index < len(lines) and "|" in lines[index]:
                rows.append(_cells(lines[index]))
                index += 1
            blocks.append(table(rows))
        elif _pipes(stripped) and index < len(lines) and _pipes(lines[index]) == _pipes(stripped):
            # Таблица без ред с тирета: така я пише прочетеният документ и така се връща от превода.
            flush()
            rows = [_cells(stripped)]
            while index < len(lines) and _pipes(lines[index]) == _pipes(stripped):
                rows.append(_cells(lines[index]))
                index += 1
            blocks.append(table(rows))
        elif match := re.match(r"(\s*)[-*+•]\s+(.*)", line):
            flush()
            blocks.append(Block("bullet", inline(match[2]), 1 + min(len(match[1].expandtabs(4)) // 2, 2)))
        elif match := re.match(r"\s*(\d{1,3})[.)]\s+(.*)", line):
            flush()
            blocks.append(Block("number", inline(match[2]), number=int(match[1])))
        elif re.fullmatch(r"([-*_])(?:\s*\1){2,}", stripped):
            flush()
        else:
            words.append(stripped.removeprefix("> "))
            # Два интервала или обратна черта в края на реда са нов ред и в Markdown.
            if lines[index - 1].endswith(("  ", "\\")):
                words[-1] = words[-1].rstrip("\\ ")
                flush()
    flush()
    return blocks


def _pipes(line: str) -> int:
    return len(re.findall(r"\s\|\s", line.strip().strip("|")))


def _cells(line: str) -> list[str]:
    parts = re.split(r"(?<!\\)\|", line.strip().strip("|"))
    return ["".join(run.text for run in inline(part.strip().replace("\\|", "|"))) for part in parts]


# --------------------------------------------------------------------------- html

_SKIP = {"script", "style", "head", "template", "noscript", "svg", "iframe", "object", "embed", "meta", "link", "title"}
_GROUP = {
    "html", "body", "div", "section", "article", "main", "header", "footer", "aside", "nav", "figure", "blockquote", "form",
    "fieldset", "center", "address", "details", "dl", "pre", "p", "dt", "dd", "figcaption", "summary", "[document]",
}


def from_html(text: str, picture: Callable[[str], bytes | None] | None = None) -> list[Block]:
    """The visible content of a page. ``picture`` decides which images may be read; without it none are."""
    from bs4 import BeautifulSoup, NavigableString, Tag

    soup = BeautifulSoup(text, "lxml")
    blocks: list[Block] = []
    line: list[Run] = []

    def flush(kind: str = "paragraph", level: int = 1) -> None:
        joined = "".join(run.text for run in line).strip()
        if joined:
            blocks.append(Block(kind, _tidy(line), level))
        line.clear()

    def walk(node: Any, bold: bool, italic: bool, depth: int) -> None:
        for child in list(node.children):
            if isinstance(child, NavigableString):
                if type(child) is NavigableString:
                    line.append(Run(re.sub(r"\s+", " ", str(child)), bold, italic))
                continue
            if not isinstance(child, Tag) or child.name in _SKIP:
                continue
            name = child.name
            if name == "br":
                flush()
            elif re.fullmatch(r"h[1-6]", name):
                flush()
                walk(child, False, False, depth)
                flush("heading", int(name[1]))
            elif name in {"ul", "ol"}:
                flush()
                walk(child, bold, italic, depth + 1)
                flush()
            elif name == "li":
                flush()
                start = len(blocks)
                walk(child, bold, italic, depth)
                kind = "number" if child.parent is not None and child.parent.name == "ol" else "bullet"
                flush(kind, min(depth, 3))
                for block in blocks[start:]:
                    if block.kind == "paragraph":
                        block.kind, block.level = kind, min(depth, 3)
                    if block.kind == "number" and not block.number:
                        block.number = len(child.find_previous_siblings("li")) + 1
            elif name == "table":
                flush()
                rows = [
                    [re.sub(r"\s+", " ", cell.get_text(" ")).strip() for cell in row.find_all(["td", "th"], recursive=False)]
                    for row in child.find_all("tr")
                    if row.find_parent("table") is child
                ]
                if any(rows):
                    blocks.append(table([row for row in rows if row]))
            elif name == "img":
                data = picture(str(child.get("src") or "")) if picture else None
                if data:
                    flush()
                    wide = re.match(r"\d+", str(child.get("width") or "")) or re.search(r"(?<!-)width:\s*(\d+)px", str(child.get("style") or ""))
                    blocks.append(Block("image", image=data, width=int(wide[wide.re.groups]) * 0.75 if wide and "%" not in str(child.get("width")) else 0))
                elif child.get("alt"):
                    line.append(Run(str(child["alt"]), bold, italic))
            elif name in _GROUP:
                flush()
                walk(child, bold, italic, depth)
                flush()
            else:
                walk(child, bold or name in {"b", "strong", "th"}, italic or name in {"i", "em"}, depth)

    walk(soup, False, False, 0)
    flush()
    return blocks


def _tidy(runs: list[Run]) -> list[Run]:
    """Runs without the spaces HTML does not show."""
    kept: list[Run] = []
    for run in runs:
        text = run.text
        if not kept or kept[-1].text.endswith(" "):
            text = text.lstrip()
        if text:
            kept.append(Run(text, run.bold, run.italic))
    if kept:
        kept[-1].text = kept[-1].text.rstrip()
    return kept


# --------------------------------------------------------------------------- docx


def from_docx(source: Path | Any, images: bool = False) -> list[Block]:
    """A Word file in its own order: the header, then headings, lists, tables and text boxes of the body, then the footer."""
    document = source if hasattr(source, "element") else open_docx(source)
    numbers = _Numbers(document)
    body = list(_docx_body(document, document, images, numbers))

    def edge(name: str) -> list[Block]:
        parts = [part for section in document.sections if not (part := getattr(section, name)).is_linked_to_previous]
        found = [block for part in parts for block in _docx_body(document, part, False, numbers)]
        return _once([block for block in found if block.rows or not _PAGE_MARK.fullmatch(block.text.strip())])

    return [*edge("header"), *body, *edge("footer")]


# „Страница 3 от 8“ в долното поле не е част от текста на документа.
_PAGE_MARK = re.compile(r"(?i)(?:страница|стр\.?|page)?\s*\d*\s*(?:от|/|of)?\s*\d*")


def open_docx(path: Path | Any) -> Any:
    from docx import Document
    from docx.opc.exceptions import PackageNotFoundError

    try:
        return Document(str(path) if isinstance(path, Path) else path)
    except (PackageNotFoundError, KeyError, ValueError, OSError, SyntaxError) as exc:
        raise DocumentError("Word файлът е повреден или е защитен с парола") from exc
    except Exception as exc:  # noqa: BLE001 - zip и XML библиотеките хвърлят свои грешки за повреден файл
        raise DocumentError("Word файлът е повреден и не може да се отвори") from exc


def _docx_body(document: Any, parent: Any, images: bool, numbers: _Numbers) -> Iterator[Block]:
    from docx.oxml.ns import qn
    from docx.table import Table
    from docx.text.paragraph import Paragraph

    element = parent.element.body if hasattr(parent, "element") else parent._element
    for child in _unwrapped(element):
        if child.tag == qn("w:tbl"):
            yield table([[_cell_text(cell) for cell in _once_cells(row)] for row in Table(child, parent).rows])
        elif child.tag == qn("w:p"):
            yield from _docx_paragraph(document, Paragraph(child, parent), images, numbers)


def _unwrapped(element: Any) -> Iterator[Any]:
    """Children of the body, also those inside a content control of Word."""
    from docx.oxml.ns import qn

    for child in element.iterchildren():
        if child.tag == qn("w:sdt"):
            content = child.find(qn("w:sdtContent"))
            if content is not None:
                yield from _unwrapped(content)
        else:
            yield child


def _once_cells(row: Any) -> list[Any]:
    """A merged cell is given once for every column it covers; its text is wanted once."""
    cells, seen = [], set()
    for cell in row.cells:
        if cell._tc not in seen:
            seen.add(cell._tc)
            cells.append(cell)
    return cells


def _cell_text(cell: Any) -> str:
    parts = [paragraph.text.strip() for paragraph in cell.paragraphs]
    parts += [_cell_text(inner) for nested in cell.tables for row in nested.rows for inner in _once_cells(row)]
    return " ".join(part for part in parts if part)


def _docx_paragraph(document: Any, paragraph: Any, images: bool, numbers: _Numbers) -> Iterator[Block]:
    from docx.oxml.ns import qn

    element = paragraph._p
    if images:
        for picture in element.iter(qn("a:blip")):
            part = document.part.related_parts.get(picture.get(qn("r:embed")) or "")
            if part is not None and str(part.content_type).startswith("image/"):
                size = next((node for parent in picture.iterancestors() for node in parent.findall(qn("wp:extent"))), None)
                yield Block("image", image=part.blob, width=int(size.get("cx") or 0) / 12700 if size is not None else 0)
    runs = [Run(run.text, bool(run.bold), bool(run.italic)) for run in _runs(paragraph) if run.text]
    text = "".join(run.text for run in runs)
    if text.strip():
        style = str(getattr(paragraph.style, "name", "") or "")
        kind, level = _docx_kind(paragraph, style)
        mark, depth = numbers.mark(paragraph)
        if kind == "paragraph" and mark == "•":
            yield Block("bullet", runs, min(depth + 1, 3))
        elif kind == "paragraph" and re.fullmatch(r"\d{1,3}[.)]", mark):
            yield Block("number", runs, 1, number=int(mark[:-1]))
        else:
            # „1.2.“ и „а)“ се изписват: по тях страните сочат клаузите в договора.
            yield Block(kind, [Run(f"{mark} "), *runs] if mark and mark != "•" else runs, level)
    for box in element.iter(qn("w:txbxContent")):
        # Word пази текстовото поле два пъти: веднъж за новите и веднъж за старите версии.
        if any(parent.tag == "{http://schemas.openxmlformats.org/markup-compatibility/2006}Fallback" for parent in box.iterancestors()):
            continue
        for inner in box.iter(qn("w:p")):
            words = "".join(node.text or "" for node in inner.iter(qn("w:t"))).strip()
            if words:
                yield say("paragraph", words)
    if any(node.get(qn("w:type")) == "page" for node in element.iter(qn("w:br"))):
        yield Block("page")


def _runs(paragraph: Any) -> list[Any]:
    from docx.text.hyperlink import Hyperlink

    return [run for item in paragraph.iter_inner_content() for run in (item.runs if isinstance(item, Hyperlink) else [item])]


def _docx_kind(paragraph: Any, style: str) -> tuple[str, int]:
    from docx.oxml.ns import qn

    if match := re.fullmatch(r"(?i)(?:heading|заглавие) (\d)", style):
        return "heading", int(match[1])
    if style in {"Title", "Заглавие"}:
        return "heading", 1
    level = paragraph._p.find(f".//{qn('w:outlineLvl')}")
    if level is not None and (level.get(qn("w:val")) or "9").isdigit() and int(level.get(qn("w:val"))) < 6:
        return "heading", int(level.get(qn("w:val"))) + 1
    return "paragraph", 1


class _Numbers:
    """The numbers Word draws in front of list items. They are not in the text of the file, so they are counted here."""

    def __init__(self, document: Any) -> None:
        from docx.oxml.ns import qn

        self.levels: dict[tuple[str, int], tuple[str, str, int]] = {}
        self.lists: dict[int, tuple[str, dict[int, int]]] = {}
        self.counts: dict[str, dict[int, int]] = {}
        self.met: set[tuple[int, int]] = set()
        try:
            root = document.part.numbering_part.element
        except (KeyError, NotImplementedError):
            return

        def value(node: Any, name: str, default: str) -> str:
            found = node.find(qn(name)) if node is not None else None
            return default if found is None else found.get(qn("w:val")) or default

        for abstract in root.findall(qn("w:abstractNum")):
            for level in abstract.findall(qn("w:lvl")):
                depth = int(level.get(qn("w:ilvl")) or 0)
                start = value(level, "w:start", "1")
                self.levels[abstract.get(qn("w:abstractNumId")), depth] = (value(level, "w:numFmt", "decimal"), value(level, "w:lvlText", ""), int(start) if start.isdigit() else 1)
        for number in root.findall(qn("w:num")):
            starts = {}
            for override in number.findall(qn("w:lvlOverride")):
                start = value(override, "w:startOverride", "")
                if start.isdigit():
                    starts[int(override.get(qn("w:ilvl")) or 0)] = int(start)
            self.lists[int(number.get(qn("w:numId")))] = (value(number, "w:abstractNumId", ""), starts)

    def mark(self, paragraph: Any) -> tuple[str, int]:
        """(„•“, „3.“, „2.1.“ or nothing, depth)."""
        number, depth = self._place(paragraph)
        if not number or number not in self.lists:
            return "", 0
        abstract, starts = self.lists[number]
        kind, pattern, start = self.levels.get((abstract, depth), ("bullet", "", 1))
        if kind in {"bullet", "none"}:
            return ("•" if kind == "bullet" else ""), depth
        counts = self.counts.setdefault(abstract, {})
        if depth in starts and (number, depth) not in self.met:
            counts[depth] = starts[depth] - 1
        self.met.add((number, depth))
        counts[depth] = counts.get(depth, start - 1) + 1
        for deeper in [level for level in counts if level > depth]:
            del counts[deeper]

        def shown(match: re.Match[str]) -> str:
            level = int(match[1]) - 1
            form, _pattern, first = self.levels.get((abstract, level), ("decimal", "", 1))
            return _numeral(counts.get(level, first), form)

        return re.sub(r"%(\d)", shown, pattern).strip(), depth

    def _place(self, paragraph: Any) -> tuple[int, int]:
        """(list, depth) from the paragraph itself or from its style."""
        holders = [paragraph._p.pPr]
        style = paragraph.style
        while style is not None:
            holders.append(style.element.pPr)
            style = style.base_style
        for holder in holders:
            marks = holder.numPr if holder is not None else None
            if marks is not None and marks.numId is not None:
                return int(marks.numId.val or 0), int(marks.ilvl.val if marks.ilvl is not None else 0)
        return 0, 0


def _numeral(value: int, form: str) -> str:
    letters = {"lowerLetter": "abcdefghijklmnopqrstuvwxyz", "russianLower": "абвгдежзийклмнопрстуфхцчшщэюя", "russianUpper": "АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЭЮЯ", "upperLetter": "ABCDEFGHIJKLMNOPQRSTUVWXYZ"}
    if form in letters and value > 0:
        return letters[form][(value - 1) % len(letters[form])]
    if form in {"upperRoman", "lowerRoman"} and 0 < value < 400:
        text = ""
        for size, sign in ((100, "C"), (90, "XC"), (50, "L"), (40, "XL"), (10, "X"), (9, "IX"), (5, "V"), (4, "IV"), (1, "I")):
            text += sign * (value // size)
            value %= size
        return text if form == "upperRoman" else text.lower()
    return str(value)


def _once(blocks: list[Block]) -> list[Block]:
    seen: set[str] = set()
    return [block for block in blocks if (key := f"{block.text}{block.rows}") not in seen and not seen.add(key)]


# --------------------------------------------------------------------------- pptx


def from_pptx(path: Path) -> list[Block]:
    """Slide by slide: the title as a heading, then the text, the tables and the speaker's notes."""
    blocks: list[Block] = []
    for number, slide in enumerate(open_pptx(path).slides, start=1):
        name = slide.shapes.title.text_frame.text.strip() if slide.shapes.title is not None else ""
        blocks.append(say("heading", f"Слайд {number}: {name}" if name else f"Слайд {number}", 2))
        for shape in _shapes(slide.shapes):
            if shape.has_text_frame and shape != slide.shapes.title:
                blocks += [say("bullet", text) for line in shape.text_frame.paragraphs if (text := line.text.strip().removeprefix("• "))]
            if getattr(shape, "has_table", False) and shape.has_table:
                blocks.append(table([[cell.text for cell in row.cells] for row in shape.table.rows]))
        notes = slide.notes_slide.notes_text_frame.text.strip() if slide.has_notes_slide and slide.notes_slide.notes_text_frame else ""
        if notes:
            blocks.append(say("paragraph", f"Бележки: {notes}"))
    return blocks


def open_pptx(path: Path) -> Any:
    from pptx import Presentation

    try:
        return Presentation(str(path))
    except Exception as exc:  # noqa: BLE001 - zip и XML библиотеките хвърлят свои грешки за повреден файл
        raise DocumentError("презентацията е повредена и не може да се отвори") from exc


def _shapes(shapes: Any) -> Iterator[Any]:
    for shape in shapes:
        if shape.shape_type == 6:  # група
            yield from _shapes(shape.shapes)
        else:
            yield shape


# --------------------------------------------------------------------------- from what a tool was given


def from_sections(sections: Any) -> list[Block]:
    """[{heading, level, paragraphs, bullets, numbered, table}] as the model writes it. Text may be a string or a list."""
    if isinstance(sections, dict):
        sections = [sections]
    if isinstance(sections, str):
        return from_markdown(sections)
    blocks: list[Block] = []
    for item in sections if isinstance(sections, list) else []:
        if not isinstance(item, dict):
            blocks += from_markdown(str(item))
            continue
        heading = item.get("heading") or item.get("title")
        if heading:
            level = item.get("level")
            blocks.append(Block("heading", inline(str(heading)), level if isinstance(level, int) and 1 <= level <= 6 else 2))
        for text in _texts(item.get("paragraphs") or item.get("text") or item.get("content")):
            blocks += from_markdown(text)
        blocks += [Block("bullet", inline(text)) for text in _texts(item.get("bullets"))]
        blocks += [Block("number", inline(text), number=index) for index, text in enumerate(_texts(item.get("numbered")), start=1)]
        rows = rows_from(item.get("table") or item.get("rows"))
        if rows:
            blocks.append(table(rows))
    return blocks


def _texts(value: Any) -> list[str]:
    values = value if isinstance(value, list) else [value] if value else []
    return [str(item).strip() for item in values if str(item).strip()]


def rows_from(value: Any) -> list[list[Any]]:
    """Rows of a table: lists, dicts with the same keys, or {headers, rows}. Anything else gives nothing."""
    if isinstance(value, dict):
        body = value.get("rows")
        head = value.get("headers") or value.get("columns")
        rows = rows_from(body)
        return [list(head), *rows] if isinstance(head, list) and head and not (body and isinstance(body[0], dict)) else rows
    if not isinstance(value, list) or not value:
        return []
    if all(isinstance(row, dict) for row in value):
        head = list(dict.fromkeys(key for row in value for key in row))
        return [head, *[[row.get(key) for key in head] for row in value]]
    return [list(row) if isinstance(row, (list, tuple)) else [row] for row in value]


# --------------------------------------------------------------------------- out: text and markdown


def to_text(blocks: list[Block], markdown: bool = False) -> str:
    """Text for the model and for .txt and .md. A row of a table is one line, its cells are cut by |."""
    lines: list[str] = []
    number = 0
    for block in blocks:
        number = block.number or number + 1 if block.kind == "number" else 0
        if block.kind == "heading":
            lines += ["", f"{'#' * min(block.level, 6)} {block.text.strip()}"]
        elif block.kind == "table":
            rows = [" | ".join(cell.replace("\n", " ").replace("|", "/") for cell in row) for row in block.rows]
            if markdown and rows:
                rows = [f"| {row} |" for row in rows]
                rows.insert(1, "|" + " --- |" * len(block.rows[0]))
            lines += ["", *rows, ""]
        elif block.kind == "bullet":
            lines.append(f"{'  ' * (block.level - 1)}- {_marked(block, markdown)}")
        elif block.kind == "number":
            lines.append(f"{number}. {_marked(block, markdown)}")
        elif block.kind == "paragraph":
            lines += ([""] if markdown else []) + [_marked(block, markdown)]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


def _marked(block: Block, markdown: bool) -> str:
    if not markdown:
        return block.text.strip()
    out = []
    for run in block.runs:
        body = run.text.strip()
        mark = "**" if run.bold else "*" if run.italic else ""
        out.append(run.text.replace(body, f"{mark}{body}{mark}", 1) if body and mark else run.text)
    return "".join(out).strip()


def sections_of(blocks: list[Block]) -> list[dict[str, Any]]:
    """The headings of the document with the size of the text under each."""
    found: list[dict[str, Any]] = []
    for block in blocks:
        if block.kind == "heading":
            found.append({"title": block.text.strip()[:160], "level": block.level, "chars": 0})
        elif found:
            found[-1]["chars"] += len(block.text) + sum(len(cell) for row in block.rows for cell in row)
    return found


def open_picture(data: bytes) -> Any:
    """A Pillow image turned upright, also from an iPhone (HEIC)."""
    from PIL import Image, ImageOps

    with suppress(ImportError):
        from pillow_heif import register_heif_opener

        register_heif_opener()
    try:
        picture = Image.open(io.BytesIO(data))
        if picture.width * picture.height > MAX_IMAGE_PIXELS:
            raise DocumentError("снимката е твърде голяма")
        return ImageOps.exif_transpose(picture)
    except DocumentError:
        raise
    except Exception as exc:  # noqa: BLE001 - Pillow хвърля много различни грешки за повредени снимки
        raise DocumentError("снимката е повредена или не е от познат вид") from exc


def small_image(data: bytes, side: int = 1600) -> tuple[bytes, int, int]:
    """A picture turned upright and in a format every program opens: (bytes, width, height)."""
    upright = open_picture(data)
    upright.thumbnail((side, side))
    keep = upright.mode in {"RGBA", "LA", "P"}
    buffer = io.BytesIO()
    upright.convert("RGBA" if keep else "RGB").save(buffer, "PNG" if keep else "JPEG", **({} if keep else {"quality": 88}))
    return buffer.getvalue(), upright.width, upright.height
