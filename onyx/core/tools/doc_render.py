"""Blocks written as PDF and Word. The font with Cyrillic travels with the code, so letters never become squares."""

from __future__ import annotations

import base64
import html
import logging
import re
from collections.abc import Callable
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlsplit

from core.tools.doc_blocks import Block, Run, open_docx, small_image
from core.tools.doc_io import FONT_BOLD, FONT_REGULAR, OFFICE_FONT, DocumentError, as_number, resolve_inside

log = logging.getLogger("onyx.documents")

BLUE = "164C86"
INK = "1E293B"
PICTURES = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"}
# Шрифтовете, които готовите страници на Onyx сочат с пълен път. Друг файл извън папката на агента не се чете.
FONT_FILES = {
    FONT_REGULAR, FONT_BOLD,
    Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"), Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
    Path("/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"),
}
FONT_CSS = f"""
@font-face {{ font-family: "DejaVu Sans"; src: url("{FONT_REGULAR.as_uri()}"); }}
@font-face {{ font-family: "DejaVu Sans"; font-weight: bold; src: url("{FONT_BOLD.as_uri()}"); }}
html {{ font-family: "DejaVu Sans", "Liberation Sans", sans-serif; }}
"""
_CSS = f"""{FONT_CSS}
@page {{ size: A4; margin: 18mm 18mm 20mm 18mm;
  @bottom-right {{ content: "Страница " counter(page) " от " counter(pages); color: #5B6B80; font-size: 8.5pt; }} }}
body {{ margin: 0; color: #{INK}; font-size: 10.5pt; line-height: 1.45; }}
h1, h2, h3, h4, h5, h6 {{ color: #{BLUE}; line-height: 1.25; margin: 14pt 0 5pt; break-after: avoid; }}
h1 {{ font-size: 17pt; margin-top: 0; }} h2 {{ font-size: 13.5pt; }} h3 {{ font-size: 11.5pt; }} h4, h5, h6 {{ font-size: 10.5pt; }}
p {{ margin: 0 0 6pt; overflow-wrap: anywhere; }} ul, ol {{ margin: 0 0 6pt; padding-left: 16pt; }} li {{ margin-bottom: 2pt; }}
table {{ width: 100%; border-collapse: collapse; margin: 6pt 0 10pt; font-size: 9.5pt; }}
th, td {{ border: 0.6pt solid #C9D4E2; padding: 4pt 6pt; text-align: left; vertical-align: top; overflow-wrap: anywhere; }}
th {{ background: #E8EEF6; color: #0F2744; }} .num {{ text-align: right; white-space: nowrap; }} tr {{ break-inside: avoid; }}
img {{ max-width: 100%; max-height: 220mm; }} .page {{ break-after: page; }}
"""


# --------------------------------------------------------------------------- html


def to_html(blocks: list[Block], title: str = "") -> str:
    parts: list[str] = []
    opened: list[str] = []
    for block in blocks:
        wanted = {"bullet": ["ul"] * block.level, "number": ["ol"] * block.level}.get(block.kind, [])
        while opened and opened != wanted[: len(opened)]:
            parts.append(f"</{opened.pop()}>")
        while len(opened) < len(wanted):
            opened.append(wanted[len(opened)])
            parts.append(f"<{opened[-1]}>")
        if block.kind == "heading":
            level = min(max(block.level, 1), 6)
            parts.append(f"<h{level}>{_spans(block.runs)}</h{level}>")
        elif block.kind == "table":
            parts.append(_html_table(block.rows))
        elif block.kind == "image":
            data, _width, _height = small_image(block.image)
            kind = "png" if data.startswith(b"\x89PNG") else "jpeg"
            size = f' style="width:{block.width:.0f}pt"' if block.width else ""
            parts.append(f'<p><img{size} src="data:image/{kind};base64,{base64.b64encode(data).decode()}"/></p>')
        elif block.kind == "page":
            parts.append('<div class="page"></div>')
        else:
            tag = "li" if opened else "p"
            value = f' value="{block.number}"' if block.kind == "number" and block.number else ""
            parts.append(f"<{tag}{value}>{_spans(block.runs)}</{tag}>")
    parts += [f"</{tag}>" for tag in reversed(opened)]
    head = f"<title>{html.escape(title)}</title>" if title else ""
    return f'<!doctype html><html lang="bg"><head><meta charset="utf-8">{head}<style>{_CSS}</style></head><body>{"".join(parts)}</body></html>'


def _spans(runs: list[Run]) -> str:
    out = []
    for run in runs:
        text = html.escape(run.text).replace("\n", "<br/>")
        text = f"<b>{text}</b>" if run.bold else text
        out.append(f"<i>{text}</i>" if run.italic else text)
    return "".join(out)


def _html_table(rows: list[list[str]]) -> str:
    lines = []
    numbers = _number_columns(rows)
    for index, row in enumerate(rows):
        head = index == 0 and len(rows) > 1
        cells = []
        for column, cell in enumerate(row):
            mark = "th" if head else "td"
            right = ' class="num"' if (column in numbers if head else as_number(cell) is not None) else ""
            cells.append(f"<{mark}{right}>{html.escape(cell)}</{mark}>")
        line = f"<tr>{''.join(cells)}</tr>"
        lines.append(f"<thead>{line}</thead><tbody>" if head else line)
    return f"<table>{''.join(lines)}{'</tbody>' if len(rows) > 1 else ''}</table>"


def _number_columns(rows: list[list[str]]) -> set[int]:
    """Columns that hold only numbers: their heading stands on the right, above them."""
    body = rows[1:]
    return {at for at in range(len(rows[0])) if body and all(as_number(row[at]) is not None for row in body)}


# --------------------------------------------------------------------------- pdf


def allowed_file(url: str, root: Path | None, folder: Path | None = None) -> Path | None:
    """The local file an address in a page may read: a bundled font or a picture of this very agent. Nothing else.

    A page from a client can point at any file of the server or at an address inside the network, so the answer to
    everything that is not on this short list is no.
    """
    parts = urlsplit(url)
    if parts.scheme not in {"", "file"} or parts.netloc not in {"", "localhost"}:
        return None
    path = Path(unquote(parts.path))
    if not path.is_absolute():
        path = (folder or root or Path("/nonexistent")) / path
    if path in FONT_FILES and path.is_file():
        return path
    if root is None or path.suffix.lower() not in PICTURES:
        return None
    try:
        target = resolve_inside(root, str(path))
    except DocumentError:
        return None
    hidden = any(part.startswith(".") for part in target.relative_to(root.resolve()).parts)
    return target if target.is_file() and not hidden else None


def fetcher(root: Path | None) -> Any:
    """What WeasyPrint may open while it draws: data inside the page and the files from allowed_file."""
    from weasyprint.urls import URLFetcher, URLFetcherResponse

    class LocalOnly(URLFetcher):
        def fetch(self, url: str, headers: Any = None) -> URLFetcherResponse:
            if url.lower().startswith("data:"):
                return super().fetch(url, headers)
            path = allowed_file(url, root)
            if path is None:
                raise ValueError("адресът не е разрешен")
            return URLFetcherResponse(url, path.read_bytes())

    return LocalOnly(allowed_protocols={"data", "file"}, allow_redirects=False)


def html_to_pdf(html_text: str, target: Path, root: Path | None = None, folder: Path | None = None) -> None:
    """Draw a page as PDF. Raises when WeasyPrint is not usable on this machine."""
    from weasyprint import HTML

    if "<html" not in html_text.lower():
        html_text = f'<!doctype html><html lang="bg"><head><meta charset="utf-8"><style>{_CSS}</style></head><body>{html_text}</body></html>'
    elif FONT_REGULAR.as_uri() not in html_text:
        # Шрифтът с кирилица е първи, а собствените стилове на страницата идват след него и важат.
        html_text = re.sub(r"(?i)<html[^>]*>", lambda match: f"{match[0]}<style>{FONT_CSS}</style>", html_text, count=1)
    base = f"{(folder or root or target.parent).resolve().as_uri()}/"
    HTML(string=html_text, base_url=base, url_fetcher=fetcher(root)).write_pdf(str(target), presentational_hints=True)


def to_pdf(blocks: list[Block], target: Path, title: str = "") -> str:
    """The name of the engine that drew it. Without WeasyPrint the same blocks are drawn by reportlab."""
    try:
        html_to_pdf(to_html(blocks, title), target)
        return "weasyprint"
    except DocumentError:
        raise
    except Exception:  # noqa: BLE001 - липсваща системна библиотека не бива да спира документа
        log.warning("WeasyPrint не нарисува документа, ползвам reportlab", exc_info=True)
        _reportlab(blocks, target, title)
        return "reportlab"


def _reportlab(blocks: list[Block], target: Path, title: str) -> None:
    from io import BytesIO

    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.platypus import Image, PageBreak, Paragraph, SimpleDocTemplate, Table, TableStyle

    pdfmetrics.registerFont(TTFont("OnyxSans", str(FONT_REGULAR)))
    pdfmetrics.registerFont(TTFont("OnyxSans-Bold", str(FONT_BOLD)))
    pdfmetrics.registerFontFamily("OnyxSans", normal="OnyxSans", bold="OnyxSans-Bold", italic="OnyxSans", boldItalic="OnyxSans-Bold")
    plain = ParagraphStyle("plain", fontName="OnyxSans", fontSize=10.5, leading=15, spaceAfter=5, textColor=f"#{INK}")
    small = ParagraphStyle("cell", parent=plain, fontSize=9, leading=12, spaceAfter=0)
    width = A4[0] - 100
    story: list[Any] = []
    number = 0
    for block in blocks:
        number = block.number or number + 1 if block.kind == "number" else 0
        if block.kind == "heading":
            size = {1: 17, 2: 13.5, 3: 11.5}.get(block.level, 10.5)
            style = ParagraphStyle("head", parent=plain, fontName="OnyxSans-Bold", fontSize=size, leading=size * 1.3, spaceBefore=8, textColor=f"#{BLUE}")
            story.append(Paragraph(_spans(block.runs), style))
        elif block.kind == "table" and block.rows:
            columns = [width / len(block.rows[0])] * len(block.rows[0])
            grid = Table([[Paragraph(html.escape(cell), small) for cell in row] for row in block.rows], colWidths=columns, repeatRows=1)
            grid.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.6, colors.HexColor("#C9D4E2")), ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#E8EEF6")), ("VALIGN", (0, 0), (-1, -1), "TOP")]))
            story.append(grid)
        elif block.kind == "image":
            data, wide, high = small_image(block.image)
            scale = min((block.width or wide) / wide, width / wide, 640 / high)
            story.append(Image(BytesIO(data), wide * scale, high * scale))
        elif block.kind == "page":
            story.append(PageBreak())
        elif block.kind in {"bullet", "number"}:
            style = ParagraphStyle("item", parent=plain, leftIndent=16 * block.level, bulletIndent=16 * block.level - 12, bulletFontName="OnyxSans")
            story.append(Paragraph(_spans(block.runs), style, bulletText=f"{number}." if number else "•"))
        elif block.kind == "paragraph":
            story.append(Paragraph(_spans(block.runs), plain))
    SimpleDocTemplate(str(target), pagesize=A4, title=title, leftMargin=50, rightMargin=50, topMargin=50, bottomMargin=50).build(story or [Paragraph(" ", plain)])


# --------------------------------------------------------------------------- docx


def to_docx(blocks: list[Block], title: str = "", letterhead: Path | None = None) -> Any:
    """A Word document. With ``letterhead`` it is written on the company's own sheet, whose header and footer stay."""
    from docx import Document

    document = open_docx(letterhead) if letterhead else Document()
    if letterhead:
        body = document.element.body
        for child in list(body):
            if not child.tag.endswith("}sectPr"):
                body.remove(child)
    else:
        _own_styles(document)
        _page_numbers(document.sections[0].footer.paragraphs[0])
    if title:
        document.core_properties.title = title[:250]
    document.core_properties.author = "Onyx 7.3"
    document.core_properties.comments = ""
    append_blocks(document, blocks)
    return document


def append_blocks(document: Any, blocks: list[Block]) -> None:
    """The blocks at the end of a document, in its own styles."""
    counting, last = None, 0
    for block in blocks:
        if block.kind != "number":
            counting = None
        if block.kind == "heading":
            _write(document.add_paragraph(style=_style(document, f"Heading {min(max(block.level, 1), 6)}")), block.runs)
        elif block.kind == "table" and block.rows:
            _docx_table(document, block.rows)
        elif block.kind == "image":
            _docx_picture(document, block.image, block.width)
        elif block.kind == "page":
            document.add_page_break()
        elif block.kind == "bullet":
            style = _style(document, "List Bullet" if block.level == 1 else f"List Bullet {min(block.level, 3)}")
            _write(document.add_paragraph(style=style), block.runs if style else [Run("• "), *block.runs])
        elif block.kind == "number":
            style = _style(document, "List Number")
            paragraph = document.add_paragraph(style=style)
            wanted = block.number or (last + 1 if counting else 1)
            if not counting or wanted != last + 1:
                counting = _new_list(document, wanted)
            last = wanted
            if counting:
                marks = paragraph._p.get_or_add_pPr().get_or_add_numPr()
                marks.get_or_add_numId().val, marks.get_or_add_ilvl().val = counting, 0
            _write(paragraph, block.runs if counting else [Run(f"{wanted}. "), *block.runs])
        elif block.kind == "paragraph":
            _write(document.add_paragraph(), block.runs)


def _style(document: Any, name: str) -> Any:
    """A style by name when the company's sheet has it."""
    try:
        return document.styles[name]
    except KeyError:
        return None


def _write(paragraph: Any, runs: list[Run]) -> None:
    for run in runs:
        piece = paragraph.add_run(run.text)
        piece.bold = True if run.bold else None
        piece.italic = True if run.italic else None


def _own_styles(document: Any) -> None:
    from docx.oxml.ns import qn
    from docx.shared import Cm, Pt, RGBColor

    sizes = {"Normal": 11, "Heading 1": 17, "Heading 2": 13.5, "Heading 3": 11.5, "Heading 4": 11, "Heading 5": 11, "Heading 6": 11}
    for name, size in sizes.items():
        style = document.styles[name]
        style.font.name, style.font.size = OFFICE_FONT, Pt(size)
        fonts = style.element.get_or_add_rPr().get_or_add_rFonts()
        for key in list(fonts.attrib):
            if key.endswith("Theme"):
                del fonts.attrib[key]
        for key in ("w:ascii", "w:hAnsi", "w:cs", "w:eastAsia"):
            fonts.set(qn(key), OFFICE_FONT)
        if name != "Normal":
            style.font.color.rgb, style.font.bold, style.font.italic = RGBColor.from_string(BLUE), True, False
            style.paragraph_format.space_before, style.paragraph_format.space_after = Pt(12), Pt(4)
    document.styles["Normal"].paragraph_format.space_after = Pt(6)
    section = document.sections[0]
    section.page_width, section.page_height = Cm(21), Cm(29.7)
    section.left_margin = section.right_margin = Cm(2.2)
    section.top_margin = section.bottom_margin = Cm(2)


def _page_numbers(paragraph: Any) -> None:
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Pt, RGBColor

    paragraph.alignment = WD_ALIGN_PARAGRAPH.RIGHT

    def piece(text: str = "") -> Any:
        run = paragraph.add_run(text)
        run.font.size, run.font.color.rgb = Pt(8.5), RGBColor.from_string("5B6B80")
        return run

    def counter(code: str) -> None:
        for kind in ("begin", "instr", "separate", "text", "end"):
            run = piece("1" if kind == "text" else "")
            if kind == "text":
                continue
            node = OxmlElement("w:instrText" if kind == "instr" else "w:fldChar")
            if kind == "instr":
                node.text = code
            else:
                node.set(qn("w:fldCharType"), kind)
            run._r.append(node)

    piece("Страница ")
    counter("PAGE")
    piece(" от ")
    counter("NUMPAGES")


def _new_list(document: Any, first: int = 1) -> int | None:
    """A numbered list with its own first number, not one that goes on from where the previous ended."""
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn

    try:
        style = document.styles["List Number"].element
        root = document.part.numbering_part.element
        source = root.num_having_numId(style.pPr.numPr.numId.val)
        added = root.add_num(source.abstractNumId.val)
    except (AttributeError, KeyError, NotImplementedError):
        return None
    override = OxmlElement("w:lvlOverride")
    override.set(qn("w:ilvl"), "0")
    start = OxmlElement("w:startOverride")
    start.set(qn("w:val"), str(first))
    override.append(start)
    added.append(override)
    return added.numId


def _docx_table(document: Any, rows: list[list[str]]) -> None:
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Pt

    grid = document.add_table(len(rows), len(rows[0]))
    grid.autofit = False
    frame_table(grid)
    section = document.sections[-1]
    room = section.page_width - section.left_margin - section.right_margin
    for column, share in enumerate(_shares(rows)):
        grid.columns[column].width = int(room * share)
        for cell in grid.columns[column].cells:
            cell.width = int(room * share)
    numbers = _number_columns(rows)
    for index, row in enumerate(rows):
        head = index == 0 and len(rows) > 1
        if head:
            grid.rows[0]._tr.get_or_add_trPr().append(OxmlElement("w:tblHeader"))
        for column, text in enumerate(row):
            cell = grid.cell(index, column)
            paragraph = cell.paragraphs[0]
            paragraph.paragraph_format.space_after = Pt(2)
            run = paragraph.add_run(text)
            run.font.size = Pt(10)
            if head:
                run.bold = True
                shade = OxmlElement("w:shd")
                for key, value in (("w:val", "clear"), ("w:color", "auto"), ("w:fill", "E8EEF6")):
                    shade.set(qn(key), value)
                cell._tc.get_or_add_tcPr().append(shade)
            if column in numbers if head else as_number(text) is not None:
                paragraph.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    document.add_paragraph().paragraph_format.space_after = Pt(2)


def frame_table(grid: Any) -> None:
    """Thin lines around every cell, also on a company sheet that has no table style."""
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn

    borders = OxmlElement("w:tblBorders")
    for side in ("top", "left", "bottom", "right", "insideH", "insideV"):
        line = OxmlElement(f"w:{side}")
        for key, value in (("w:val", "single"), ("w:sz", "4"), ("w:space", "0"), ("w:color", "B8C4D4")):
            line.set(qn(key), value)
        borders.append(line)
    grid._tbl.tblPr.append(borders)


def _shares(rows: list[list[str]]) -> list[float]:
    """How wide each column is, by the longest text in it, none of them too narrow to read."""
    widths = [min(max(max(len(cell) for cell in column), 4), 40) for column in zip(*rows, strict=True)]
    total = sum(widths)
    least = min(0.1, 0.6 / len(widths))
    shares = [max(width / total, least) for width in widths]
    return [share / sum(shares) for share in shares]


def _docx_picture(document: Any, image: bytes, points: float = 0) -> None:
    from io import BytesIO

    from docx.shared import Emu

    data, width, height = small_image(image)
    section = document.sections[-1]
    room = section.page_width - section.left_margin - section.right_margin
    tall = int((section.page_height - section.top_margin - section.bottom_margin) * 0.85)
    natural = points * 12700 or width * 9525
    wide = min(room, natural, int(tall * width / height))
    document.add_picture(BytesIO(data), width=Emu(int(wide)))


def picture_reader(root: Path, folder: Path) -> Callable[[str], bytes | None]:
    """For HTML that becomes Word: pictures inside the page or beside it, never from the network."""

    def read(url: str) -> bytes | None:
        try:
            if url.lower().startswith("data:image/"):
                return small_image(base64.b64decode(url.partition(",")[2]))[0]
            path = allowed_file(url, root, folder)
            return small_image(path.read_bytes())[0] if path else None
        except (DocumentError, ValueError):
            return None

    return read
