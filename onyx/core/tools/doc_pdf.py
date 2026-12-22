"""PDF: reading with tables and OCR, work with pages, pictures of pages. Everything runs on this machine."""

from __future__ import annotations

import hashlib
import json
import logging
import re
import tempfile
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

from core import file_text
from core.config import Settings
from core.tools.doc_blocks import _PAGE_MARK, Block, Run, say, table
from core.tools.doc_io import DocumentError, new_file, source_file, workspace_paths

log = logging.getLogger("onyx.documents")

# Четенето спира малко преди времето на инструмента, за да върне прочетеното дотук, а не грешка.
READ_SECONDS = 90
MAX_PAGES = 400
OCR_DPI = 200
CACHE_VERSION = 1
CACHE_FILES = 400
LOCKED = "PDF файлът е защитен с парола. Свали защитата и го качи отново"
BROKEN = "PDF файлът е повреден и не може да се отвори"
NO_OCR = "страницата е снимка, а четенето на текст от снимки не е инсталирано на сървъра"

# pdfium не бива да се вика от две нишки наведнъж.
_pdfium = threading.Lock()


@dataclass
class PdfText:
    """What was read. ``read`` is less than ``total`` when the time ran out."""

    pages: list[list[Block]] = field(default_factory=list)
    total: int = 0
    first: int = 1
    ocr: list[int] = field(default_factory=list)
    unread: list[int] = field(default_factory=list)


# --------------------------------------------------------------------------- reading


def read_pdf(settings: Settings, path: Path, first: int = 1, last: int | None = None, seconds: float = READ_SECONDS, images: bool = False) -> PdfText:
    """Blocks page by page. A page without text is read from its picture. Each page is read once and then remembered.

    With ``images`` the pictures on the pages come too, for a conversion.
    """
    import pdfplumber
    from pdfminer.pdfdocument import PDFPasswordIncorrect

    data = path.read_bytes()
    until = time.monotonic() + seconds
    store = _Cache(settings, data)
    result = PdfText(first=first)
    try:
        with pdfplumber.open(path) as pdf:
            result.total = len(pdf.pages)
            if first > result.total:
                raise DocumentError(f"в документа има {pages_word(result.total)}, няма страница {first}")
            end = min(last or result.total, result.total, first + MAX_PAGES - 1)
            for number in range(first, end + 1):
                found = None if images else store.get(number)
                if found is None:
                    if result.pages and time.monotonic() > until:
                        break
                    page = pdf.pages[number - 1]
                    found = _read_page(path, page, number, images)
                    page.close()
                    if not images:
                        store.put(number, found)
                blocks, how = found
                result.pages.append(blocks)
                if how == "ocr":
                    result.ocr.append(number)
                elif how:
                    result.unread.append(number)
    except DocumentError:
        raise
    except Exception as exc:  # noqa: BLE001 - PDF библиотеките хвърлят много различни грешки за повредени файлове
        if isinstance(exc, PDFPasswordIncorrect) or isinstance(getattr(exc, "args", [None])[0] if exc.args else None, PDFPasswordIncorrect):
            raise DocumentError(LOCKED) from exc
        raise DocumentError(BROKEN) from exc
    if result.unread and not any(result.pages):
        raise DocumentError(NO_OCR if not file_text.available() else "в този PDF не открих текст, нито с разчитане на снимката")
    return result


def pages_word(count: int) -> str:
    return "1 страница" if count == 1 else f"{count} страници"


def _read_page(path: Path, page: Any, number: int, images: bool = False) -> tuple[list[Block], str]:
    """(blocks, how): how is empty for ordinary text, „ocr“ for a picture, „unread“ when nothing could be read."""
    blocks = page_blocks(page, _pictures(path, page, number) if images else [])
    text = "".join(block.text + "".join(map("".join, block.rows)) for block in blocks)
    bare = re.sub(r"\s", "", text)
    broken = text.count("(cid:") > 3 or bare.count("\ufffd") > len(bare) / 10
    if len(bare) >= file_text.SCANNED_BELOW and not broken:
        return blocks, ""
    # Почти празна страница без снимка върху нея е просто почти празна.
    if not broken and not page.images and len(page.curves) + len(page.rects) < 200:
        return blocks, "" if bare else "blank" if _is_blank(page) else "unread"
    if not file_text.available():
        return blocks, "" if bare and not broken else "unread"
    try:
        read = ocr_page(path, number)
    except (file_text.FileTextError, DocumentError):
        log.warning("страница %s не се разчете", number, exc_info=True)
        return blocks, "" if bare and not broken else "unread"
    if len(re.sub(r"\s", "", read)) <= len(bare) and not broken:
        return blocks, "" if bare else "unread"
    return text_blocks(read), "ocr"


def _is_blank(page: Any) -> bool:
    return not (page.chars or page.images or page.curves or page.rects or page.lines)


def text_blocks(text: str) -> list[Block]:
    """OCR gives lines. An empty line ends a paragraph; a line that ends a sentence too."""
    blocks: list[Block] = []
    for part in re.split(r"\n\s*\n", text):
        words = ""
        for line in part.splitlines():
            line = line.strip()
            if not line:
                continue
            if words and len(words.splitlines()[-1]) > 45 and not re.search(r"[.:;!?]$", words) and re.match(r"[а-яa-z(]", line):
                words = words.removesuffix("-") + ("" if words.endswith("-") else " ") + line
            elif words:
                blocks.append(say("paragraph", words))
                words = line
            else:
                words = line
        if words:
            blocks.append(say("paragraph", words))
    return blocks


def _pictures(path: Path, page: Any, number: int) -> list[tuple[float, Block]]:
    """The photos of a page, cut from its picture. A photo over the whole page is a scan and goes to OCR."""
    from io import BytesIO

    boxes = []
    for item in page.images:
        box = (max(item["x0"], 0), max(item["top"], 0), min(item["x1"], page.width), min(item["bottom"], page.height))
        wide, high = box[2] - box[0], box[3] - box[1]
        if wide > 40 and high > 40 and wide * high < page.width * page.height * 0.85:
            boxes.append(box)
    if not boxes:
        return []
    whole = page_picture(path, number, 150)
    scale = whole.width / float(page.width)
    found = []
    for box in boxes[:20]:
        buffer = BytesIO()
        whole.crop(tuple(round(side * scale) for side in box)).save(buffer, "PNG")
        found.append((box[1], Block("image", image=buffer.getvalue(), width=float(box[2] - box[0]))))
    return found


def page_blocks(page: Any, pictures: list[tuple[float, Block]] | None = None) -> list[Block]:
    """One page as headings, paragraphs, bullets and tables, in the order a person reads them."""
    found = [(item.bbox, rows) for item in page.find_tables() if (rows := _table_rows(item.extract()))]
    words = page.extract_words(extra_attrs=["size", "fontname"], x_tolerance_ratio=0.2, keep_blank_chars=False)
    words = [word for word in words if not any(_inside(word, box) for box, _rows in found)]
    placed: list[tuple[float, Block]] = [(box[1], table(rows)) for box, rows in found] + (pictures or [])
    if not words:
        return [block for _top, block in sorted(placed, key=lambda item: item[0])]
    columns = _columns(words, float(page.width))
    if len(columns) == 1 or not placed:
        for column in columns:
            lines = _lines(column)
            blocks = _paragraphs(lines, _body_size(words))
            if len(columns) > 1:
                placed += [(0.0, block) for _top, block in blocks]
            else:
                placed += blocks
    else:
        placed += _paragraphs(_lines(words), _body_size(words))
    return [block for _top, block in sorted(placed, key=lambda item: item[0])]


def _table_rows(rows: list[list[str | None]]) -> list[list[str]]:
    """A frame around a paragraph is not a table: at least two columns and two cells with text."""
    clean = [[re.sub(r"\s+", " ", cell or "").strip() for cell in row] for row in rows]
    clean = [row for row in clean if any(row)]
    if not clean:
        return []
    keep = [at for at in range(len(clean[0])) if any(at < len(row) and row[at] for row in clean)]
    clean = [[row[at] if at < len(row) else "" for at in keep] for row in clean]
    return clean if len(keep) > 1 and sum(bool(cell) for row in clean for cell in row) > 2 else []


def _inside(word: dict[str, Any], box: tuple[float, float, float, float]) -> bool:
    x, y = (word["x0"] + word["x1"]) / 2, (word["top"] + word["bottom"]) / 2
    return box[0] <= x <= box[2] and box[1] <= y <= box[3]


def _columns(words: list[dict[str, Any]], width: float) -> list[list[dict[str, Any]]]:
    """Two columns of text (a contract in two languages) are read one after the other, not line by line across."""
    for middle in (width * share / 100 for share in range(42, 59, 2)):
        left = [word for word in words if word["x1"] <= middle + 1]
        right = [word for word in words if word["x0"] >= middle - 1]
        if len(left) + len(right) < len(words) or min(len(left), len(right)) < 60:
            continue
        gap = min(word["x0"] for word in right) - max(word["x1"] for word in left)
        rows = [len({round(word["top"] / 4) for word in side}) for side in (left, right)]
        if gap >= 9 and min(rows) >= 8 and min(len(side) / count for side, count in zip((left, right), rows, strict=True)) >= 3:
            return [left, right]
    return [words]


def _body_size(words: list[dict[str, Any]]) -> float:
    weights: dict[float, int] = {}
    for word in words:
        size = round(word["size"] * 2) / 2
        weights[size] = weights.get(size, 0) + len(word["text"])
    return max(weights, key=lambda size: weights[size]) or 10.0


def _lines(words: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Words on one height become a line; far apart words in it become separate pieces."""
    lines: list[list[dict[str, Any]]] = []
    for word in sorted(words, key=lambda item: ((item["top"] + item["bottom"]) / 2, item["x0"])):
        middle = (word["top"] + word["bottom"]) / 2
        last = lines[-1] if lines else None
        if last and abs(middle - sum(item["top"] + item["bottom"] for item in last) / 2 / len(last)) < max(2.5, word["size"] * 0.4):
            last.append(word)
        else:
            lines.append([word])
    result = []
    for line in lines:
        line.sort(key=lambda item: item["x0"])
        size = max(word["size"] for word in line)
        pieces: list[list[dict[str, Any]]] = [[line[0]]]
        for before, word in zip(line, line[1:], strict=False):
            if word["x0"] - before["x1"] > max(14.0, size * 1.6):
                pieces.append([word])
            else:
                pieces[-1].append(word)
        result.append({
            "pieces": pieces, "size": size, "top": min(word["top"] for word in line), "bottom": max(word["bottom"] for word in line),
            "x0": line[0]["x0"], "x1": line[-1]["x1"], "bold": all("bold" in word["fontname"].lower() for word in line if re.search(r"\w", word["text"])),
        })
    return result


_BULLET = re.compile("^[•▪◦●○■□–—·\uf0b7\uf0a7\uf0d8\uf076-]$")


def _paragraphs(lines: list[dict[str, Any]], body: float) -> list[tuple[float, Block]]:
    left = min((line["x0"] for line in lines), default=0.0)
    right = max((line["x1"] for line in lines), default=0.0)
    out: list[tuple[float, Block]] = []
    index = 0
    previous: dict[str, Any] | None = None
    while index < len(lines):
        rows = _loose_table(lines, index)
        if rows:
            out.append((lines[index]["top"], table(rows)))
            index += len(rows)
            previous = None
            continue
        line = lines[index]
        index += 1
        words = [word for piece in line["pieces"] for word in piece]
        text = " ".join(word["text"] for word in words)
        if _PAGE_MARK.fullmatch(text) and index in {1, len(lines)}:
            continue
        if _BULLET.match(words[0]["text"]) and len(words) > 1:
            out.append((line["top"], Block("bullet", _runs_of(words[1:]), 1 + min(2, int((line["x0"] - left) // 24)))))
        elif level := _heading_level(line, text, body):
            if previous and out[-1][1].kind == "heading" and out[-1][1].level == level and line["top"] - previous["bottom"] < line["size"] * 0.7:
                _join(out[-1][1], _runs_of(words))
            else:
                out.append((line["top"], Block("heading", _runs_of(words, plain=True), level)))
        elif previous and out[-1][1].kind in {"paragraph", "bullet"} and _continues(previous, line, right, text):
            _join(out[-1][1], _runs_of(words))
        else:
            out.append((line["top"], Block("paragraph", _runs_of(words))))
        previous = line
    return out


def _heading_level(line: dict[str, Any], text: str, body: float) -> int:
    if len(text) > 140 or len(line["pieces"]) > 1 or not re.search(r"\w", text):
        return 0
    ratio = line["size"] / body
    if ratio >= 1.45:
        return 1
    if ratio >= 1.18:
        return 2
    return 3 if line["bold"] and len(text) < 90 and not text.endswith((",", ";", ".")) else 0


def _continues(before: dict[str, Any], line: dict[str, Any], right: float, text: str) -> bool:
    """The next line of the same paragraph: close below, the line above is full or stops in the middle of a word."""
    if abs(before["size"] - line["size"]) > 0.6 or line["top"] - before["bottom"] > line["size"] * 0.75:
        return False
    if re.match(r"(?:\d{1,2}(?:\.\d{1,2})*[.)]|[а-яa-z]\)|чл\.|§)\s", text, re.IGNORECASE):
        return False
    return right - before["x1"] < max(60.0, (right - before["x0"]) * 0.18)


def _runs_of(words: list[dict[str, Any]], plain: bool = False) -> list[Run]:
    runs: list[Run] = []
    before: dict[str, Any] | None = None
    for word in words:
        name = word["fontname"].lower()
        bold, italic = not plain and "bold" in name, not plain and ("italic" in name or "oblique" in name)
        # Смяна на шрифта дели „2026 г.“ и запетаята след него на две думи, които стоят долепени.
        gap = "" if before is None or word["x0"] - before["x1"] < word["size"] * 0.12 else " "
        if runs and (runs[-1].bold, runs[-1].italic) == (bold, italic):
            runs[-1].text += gap + word["text"]
        else:
            if runs:
                runs[-1].text += gap
            runs.append(Run(word["text"], bold, italic))
        before = word
    return runs


def _join(block: Block, runs: list[Run]) -> None:
    last = block.runs[-1]
    if re.search(r"\w[-\u00ad]$", last.text) and re.match(r"[а-яa-z]", runs[0].text):
        last.text = last.text[:-1]
    else:
        last.text += " "
    for run in runs:
        if (block.runs[-1].bold, block.runs[-1].italic) == (run.bold, run.italic):
            block.runs[-1].text += run.text
        else:
            block.runs.append(run)


def _loose_table(lines: list[dict[str, Any]], start: int) -> list[list[str]]:
    """A table without lines: three or more rows in a row with the same number of pieces, one under the other."""
    count = len(lines[start]["pieces"])
    if count < 2:
        return []
    rows = []
    for line in lines[start:]:
        same = len(line["pieces"]) == count and all(
            min(abs(piece[0]["x0"] - other[0]["x0"]), abs(piece[-1]["x1"] - other[-1]["x1"])) < 8
            for piece, other in zip(line["pieces"], lines[start]["pieces"], strict=False)
        )
        if not same:
            break
        rows.append([" ".join(word["text"] for word in piece) for piece in line["pieces"]])
    return rows if len(rows) >= 3 else []


# --------------------------------------------------------------------------- pictures of pages and OCR


def open_pdfium(path: Path) -> Any:
    import pypdfium2

    try:
        return pypdfium2.PdfDocument(str(path))
    except pypdfium2.PdfiumError as exc:
        raise DocumentError(LOCKED if "password" in str(exc).lower() else BROKEN) from exc


def page_picture(path: Path, number: int, dpi: int = 150, side: int = 3000) -> Any:
    """The page exactly as it looks, as a Pillow image."""
    with _pdfium:
        document = open_pdfium(path)
        try:
            if not 1 <= number <= len(document):
                raise DocumentError(f"в документа има {pages_word(len(document))}, няма страница {number}")
            page = document[number - 1]
            scale = min(dpi / 72, side / max(page.get_size()))
            return page.render(scale=scale).to_pil().convert("RGB")
        finally:
            document.close()


def ocr_page(path: Path, number: int) -> str:
    return ocr_picture(page_picture(path, number, OCR_DPI))


def ocr_picture(picture: Any) -> str:
    """Bulgarian and English text from a picture. A row of a table stays one line."""
    if not file_text.available():
        raise DocumentError("четенето на текст от снимки не е инсталирано на сървъра")
    grey = picture.convert("L")
    if max(grey.size) < 1600:
        # Tesseract чете дребните букви по-добре от увеличена снимка.
        scale = min(3.0, 1600 / max(grey.size))
        grey = grey.resize((round(grey.width * scale), round(grey.height * scale)))
    with tempfile.TemporaryDirectory(prefix="onyx-ocr-") as folder:
        source = Path(folder) / "in.png"
        grey.save(source, dpi=(OCR_DPI, OCR_DPI))
        return file_text._ocr(source)


class _Cache:
    """Pages already read, kept in the agent's own folder. The key is the content, so a changed file is read again."""

    def __init__(self, settings: Settings, data: bytes) -> None:
        self.folder = workspace_paths(settings)["root"] / ".cache" / "text"
        self.key = f"{hashlib.sha256(data).hexdigest()[:32]}-{CACHE_VERSION}{'o' if file_text.available() else 'n'}"

    def get(self, number: int) -> tuple[list[Block], str] | None:
        try:
            saved = json.loads((self.folder / f"{self.key}-{number}.json").read_text(encoding="utf-8"))
            blocks = [Block(item["kind"], [Run(**run) for run in item["runs"]], item["level"], item["rows"], number=item["number"]) for item in saved["blocks"]]
            return blocks, saved["how"]
        except (OSError, ValueError, KeyError, TypeError):
            return None

    def put(self, number: int, found: tuple[list[Block], str]) -> None:
        blocks = [{key: value for key, value in asdict(block).items() if key != "image"} for block in found[0]]
        try:
            self.folder.mkdir(parents=True, exist_ok=True)
            (self.folder / f"{self.key}-{number}.json").write_text(json.dumps({"blocks": blocks, "how": found[1]}, ensure_ascii=False), encoding="utf-8")
            old = sorted(self.folder.glob("*.json"), key=lambda item: item.stat().st_mtime)
            for item in old[:-CACHE_FILES]:
                item.unlink(missing_ok=True)
        except OSError:
            log.warning("прочетената страница не се запази", exc_info=True)


# --------------------------------------------------------------------------- work with pages


@contextmanager
def opened(path: Path) -> Iterator[Any]:
    """A pypdf reader whose errors are said in Bulgarian."""
    from pypdf import PdfReader
    from pypdf.errors import PyPdfError

    try:
        reader = PdfReader(str(path))
        if reader.is_encrypted and not reader.decrypt(""):
            raise DocumentError(LOCKED)
        len(reader.pages)
        yield reader
    except DocumentError:
        raise
    except (PyPdfError, OSError, ValueError, KeyError, TypeError, AttributeError, RecursionError) as exc:
        raise DocumentError(BROKEN) from exc


def page_list(spec: Any, total: int) -> list[int]:
    """[2, 3, 4] from 2, [2, 3, 4], "2-4", "2, 3-4" or "последната". Unknown pages are said, never skipped."""
    if spec is None or spec == "":
        raise DocumentError("кажи кои страници, например 2-4")
    if isinstance(spec, (list, tuple)):
        found = [number for item in spec for number in page_list(item, total)]
    elif isinstance(spec, (int, float)):
        found = [int(spec)]
    else:
        text = re.sub(r"последн\w*|last", str(total), str(spec).lower())
        text = re.sub(r"\s*(?:-|–|—|до|to)\s*", "-", text)
        found = []
        for part in filter(None, re.split(r"[,;\s]+|и", re.sub(r"страниц\w*|стр\.?|от|pages?", " ", text))):
            match = re.fullmatch(r"(\d+)(?:-(\d+))?", part)
            if not match:
                raise DocumentError("не разбрах кои страници. Напиши ги така: 2-4, 7")
            low, high = int(match[1]), int(match[2] or match[1])
            if high > total or low > high:
                raise DocumentError(f"в документа има {pages_word(total)}, няма {low}-{high}" if high != low else f"в документа има {pages_word(total)}, няма страница {low}")
            found += range(low, high + 1)
    wrong = [number for number in found if not 1 <= number <= total]
    if wrong or not found:
        raise DocumentError(f"в документа има {pages_word(total)}, няма страница {wrong[0] if wrong else 0}")
    return list(dict.fromkeys(found))


def write_pages(reader: Any, numbers: list[int], target: Path, turn: dict[int, int] | None = None) -> None:
    from pypdf import PdfWriter

    writer = PdfWriter()
    for number in numbers:
        page = writer.add_page(reader.pages[number - 1])
        if turn and number in turn:
            page.rotate(turn[number])
    with target.open("wb") as handle:
        writer.write(handle)


def append_pdf(first: Path, others: list[Path], target: Path) -> int:
    """The files one after another, every page as it is. The number of pages in the result."""
    from pypdf import PdfWriter

    writer = PdfWriter()
    for path in [first, *others]:
        with opened(path) as reader:
            writer.append(reader)
    with target.open("wb") as handle:
        writer.write(handle)
    return len(writer.pages)


def split_pdf(settings: Settings, path: str, parts: list[list[int]] | None = None) -> list[Path]:
    """One file per page, or per group of pages when the groups are given."""
    source = source_file(settings, path)
    outputs = workspace_paths(settings)["outputs"]
    made: list[Path] = []
    with opened(source) as reader:
        total = len(reader.pages)
        groups = parts or [[number] for number in range(1, total + 1)]
        if len(groups) > 60:
            raise DocumentError(f"в документа има {pages_word(total)}. Кажи на какви части да го разделя, например 1-20, 21-40")
        for group in groups:
            name = f"{source.stem}-стр-{group[0]}{f'-{group[-1]}' if len(group) > 1 else ''}.pdf"
            with new_file(outputs, name) as target:
                write_pages(reader, group, target)
            made.append(target)
    return made
