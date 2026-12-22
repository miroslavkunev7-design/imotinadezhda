"""A document as headings, paragraphs, list items and table rows, page by page, whatever file it came in.

pypdf gives the words of a page in one stream: tables fall apart and every line of a paragraph ends with a break.
poppler also says where each word stands. From that the rows of a table, the paragraphs and the headings are put
together again, so the translation can be laid out as a document and not as a column of lines.
"""

from __future__ import annotations

import os
import re
import shutil
import statistics
import subprocess
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from core.tools.languages import SOURCE_ONLY, UNKNOWN, detect_language

MAX_PAGES = 200
# Сканираната страница носи само няколко знака служебен текст, ако изобщо има.
SCANNED_BELOW = 40
IMAGES = {".jpg", ".jpeg", ".png", ".webp"}
TEXTS = {".txt", ".md"}
_OCR_FIRST = "bul+eng"
_OCR_PACKS = {
    "de": "deu", "nl": "nld", "fr": "fra", "es": "spa", "it": "ita", "ro": "ron", "tr": "tur", "el": "ell", "ru": "rus", "uk": "ukr",
    "sr": "srp", "mk": "mkd", "pl": "pol", "pt": "por",
}
_PAGE_NUMBER = re.compile(r"^(?:page|pagina|seite|страница|стр\.|página|strona|sayfa|σελίδα)?\s*\d{1,4}(?:\s*(?:of|/|van|von|от|de|di|из)\s*\d{1,4})?$", re.IGNORECASE)
_BULLET = re.compile(r"^(?:[•●▪■◦·‣*¢°–—-]|o(?=\s))\s+")
_NUMBERED = re.compile(r"^(?:\d{1,2}(?:\.\d{1,2})*[.)]|[a-zа-я][.)]|\([a-zа-я\d]{1,2}\))\s+", re.IGNORECASE)
_SECTION = re.compile(r"^(?:article|artikel|art\.|section|§|член|чл\.|раздел|глава|статья|artículo|articolo|articol|madde|artykuł)\s*\S{1,6}\b", re.IGNORECASE)
_ENDS = re.compile(r"[.!?:;…。]['\"”“»)]*$")


class BlockError(RuntimeError):
    pass


@dataclass
class Block:
    """kind is h1, h2, p, li or row. A row keeps its cells, everything else its text."""

    kind: str
    text: str = ""
    cells: list[str] = field(default_factory=list)

    def units(self) -> list[str]:
        return self.cells if self.kind == "row" else [self.text]

    def public(self) -> dict[str, Any]:
        return {"kind": self.kind, "cells": self.cells} if self.kind == "row" else {"kind": self.kind, "text": self.text}


@dataclass
class Pages:
    pages: list[list[Block]]
    # Страници, прочетени от снимка, и числата, които двата прочита видяха различно.
    scanned: int = 0
    unclear: list[str] = field(default_factory=list)

    @property
    def text(self) -> str:
        return "\n".join(unit for page in self.pages for block in page for unit in block.units())


def read_blocks(path: Path) -> Pages:
    suffix = path.suffix.lower()
    if suffix == ".pdf":
        return _pdf(path)
    if suffix == ".docx":
        return Pages([_docx(path)])
    if suffix in TEXTS:
        return Pages([page for part in read_plain(path).split("\f") if (page := text_blocks(part))])
    if suffix in IMAGES:
        words, unclear = _ocr(path)
        return Pages([page] if (page := _layout(words, printed=False)) else [], 1, unclear)
    raise BlockError("за превод в PDF стават PDF, Word, TXT и снимки JPG, PNG и WEBP")


def read_plain(path: Path) -> str:
    return decode_text(path.read_bytes())[0]


def decode_text(data: bytes) -> tuple[str, str]:
    """The text of a plain file and its encoding. Older Windows programs still write Bulgarian in cp1251."""
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        return data.decode("utf-16", errors="replace"), "utf-16"
    try:
        return data.decode("utf-8-sig"), "utf-8-sig" if data.startswith(b"\xef\xbb\xbf") else "utf-8"
    except UnicodeDecodeError:
        pass
    # В cp1251 българският текст е с много малки букви от горната половина; в cp1252 те са ударени гласни.
    high = sum(byte >= 0xC0 for byte in data)
    coding = "cp1251" if high > len(data) * 0.2 else "cp1252"
    return data.decode(coding, errors="replace"), coding


# ---------------------------------------------------------------------- PDF


def _pdf(path: Path) -> Pages:
    from pypdf import PdfReader

    try:
        reader = PdfReader(str(path))
        if reader.is_encrypted and not reader.decrypt(""):
            raise BlockError("PDF файлът е защитен с парола. Махни паролата и го прикачи пак")
        total = len(reader.pages)
        if total > MAX_PAGES:
            raise BlockError(f"документът е {total} страници, а най-много мога {MAX_PAGES}. Раздели го на части")
        plain = [(page.extract_text() or "").strip() for page in reader.pages]
    except BlockError:
        raise
    except Exception as exc:  # noqa: BLE001 - pypdf хвърля различни грешки за повредени файлове
        raise BlockError("PDF файлът е повреден и не може да се прочете") from exc
    placed = _placed_words(path)
    pages: list[list[Block]] = []
    scanned = 0
    unclear: list[str] = []
    for index, text in enumerate(plain):
        words = placed[index] if index < len(placed) else []
        printed = True
        if len(text) < SCANNED_BELOW and sum(len(word.text) for word in words) < SCANNED_BELOW:
            read, doubtful = _ocr_page(path, index + 1)
            if len(read) > len(words):
                words, printed = read, False
                scanned += 1
                unclear.extend(doubtful)
        page = _layout(words, printed) if words else text_blocks(text)
        if page:
            pages.append(page)
    return Pages(pages, scanned, unclear)


@dataclass(frozen=True)
class Word:
    text: str
    left: float
    top: float
    right: float
    bottom: float

    @property
    def height(self) -> float:
        return self.bottom - self.top


@dataclass
class Line:
    """One row of print: one or more segments that stand far from each other."""

    segments: list[list[Word]]

    @property
    def words(self) -> list[Word]:
        return [word for segment in self.segments for word in segment]

    @property
    def text(self) -> str:
        return " ".join(_segment_text(segment) for segment in self.segments)

    @property
    def top(self) -> float:
        return min(word.top for word in self.words)

    @property
    def bottom(self) -> float:
        return max(word.bottom for word in self.words)

    @property
    def right(self) -> float:
        return max(word.right for word in self.words)

    @property
    def left(self) -> float:
        return min(word.left for word in self.words)

    @property
    def height(self) -> float:
        return statistics.median(word.height for word in self.words)


def _segment_text(segment: list[Word]) -> str:
    return " ".join(word.text for word in segment)


def _placed_words(path: Path) -> list[list[Word]]:
    """The words of every page with their places, from poppler. Empty when it is missing: then plain text is used."""
    if shutil.which("pdftotext") is None:
        return []
    from lxml import etree

    with tempfile.TemporaryDirectory(prefix="onyx-pdf-") as folder:
        target = Path(folder) / "words.xml"
        try:
            done = subprocess.run(
                ["pdftotext", "-bbox", str(path), str(target)], capture_output=True, timeout=120, stdin=subprocess.DEVNULL, check=False
            )
        except (OSError, subprocess.TimeoutExpired):
            return []
        if done.returncode != 0 or not target.is_file():
            return []
        try:
            tree = etree.parse(str(target), etree.XMLParser(resolve_entities=False, no_network=True, recover=True))
        except etree.XMLSyntaxError:
            return []
    pages = []
    for page in tree.iter("{*}page"):
        words = []
        for item in page.iter("{*}word"):
            text = (item.text or "").strip()
            if text:
                left, top, right, bottom = (float(item.get(name) or 0) for name in ("xMin", "yMin", "xMax", "yMax"))
                words.append(Word(text, left, top, right, bottom))
        pages.append(words)
    return pages


def _lines(words: list[Word]) -> list[Line]:
    rows: list[list[Word]] = []
    for word in sorted(words, key=lambda item: (item.top + item.bottom) / 2):
        middle = (word.top + word.bottom) / 2
        if rows:
            last = rows[-1]
            center = statistics.median((item.top + item.bottom) / 2 for item in last)
            if abs(middle - center) <= 0.45 * min(word.height, statistics.median(item.height for item in last)) + 0.5:
                last.append(word)
                continue
        rows.append([word])
    lines = []
    for row in rows:
        row.sort(key=lambda item: item.left)
        segments = [[row[0]]]
        for before, word in zip(row, row[1:], strict=False):
            if word.left - before.right > max(9.0, 1.1 * word.height):
                segments.append([])
            segments[-1].append(word)
        lines.append(Line(segments))
    return lines


def _in_columns(lines: list[Line]) -> bool:
    """A page set in two columns of running text, which must not be read across."""
    pairs = [line for line in lines if len(line.segments) == 2]
    if len(pairs) < 8 or len(pairs) < 0.5 * len(lines):
        return False
    long = [line for line in pairs if min(len(_segment_text(segment)) for segment in line.segments) >= 25]
    return len(long) >= 0.6 * len(pairs)


def _layout(words: list[Word], printed: bool = True) -> list[Block]:
    """`printed` is False for a scan: there the height of a line is only roughly known."""
    lines = _lines(words)
    if _in_columns(lines):
        middle = statistics.median(line.segments[1][0].left for line in lines if len(line.segments) == 2) - 2
        left = [word for word in words if word.right <= middle or word.left < middle]
        return [*_page(_lines(left), printed), *_page(_lines([word for word in words if word not in left]), printed)]
    return _page(lines, printed)


def _page(lines: list[Line], printed: bool) -> list[Block]:
    if not lines:
        return []
    usual = statistics.median(word.height for line in lines for word in line.words)
    width = max(line.right for line in lines)
    blocks: list[Block] = []
    index = 0
    while index < len(lines):
        line = lines[index]
        # Номерът на страницата се слага наново от подредбата.
        if index >= len(lines) - 2 and len(line.segments) == 1 and _PAGE_NUMBER.match(line.text):
            index += 1
            continue
        if len(line.segments) > 1:
            table = [line]
            while index + len(table) < len(lines) and _same_table(table, lines[index + len(table)]):
                table.append(lines[index + len(table)])
            blocks.extend(_rows(table))
            index += len(table)
            continue
        kind = _heading(line, usual, first=not blocks, printed=printed)
        if kind:
            blocks.append(Block(kind, line.text))
            index += 1
            continue
        texts = [line.text]
        while index + len(texts) < len(lines) and _goes_on(lines[index + len(texts) - 1], lines[index + len(texts)], usual, width):
            texts.append(lines[index + len(texts)].text)
        blocks.append(_paragraph(_joined(texts)))
        index += len(texts)
    return blocks


def _same_table(table: list[Line], line: Line) -> bool:
    gap = line.top - table[-1].bottom
    if gap > 2.2 * line.height:
        return False
    if len(line.segments) > 1:
        return True
    # Продължение на клетка: един къс ред точно под някоя от колоните след първата.
    starts = [segment[0].left for segment in table[0].segments[1:]]
    return gap < 0.6 * line.height and any(abs(line.left - start) < 4 for start in starts)


def _rows(table: list[Line]) -> list[Block]:
    """The cells of a table under the columns they stand in."""
    starts: list[float] = []
    for left in sorted(segment[0].left for line in table for segment in line.segments):
        if not starts or left - starts[-1] > 14:
            starts.append(left)
    # Числата са подравнени вдясно и започват на различни места: колоните не са повече от най-дългия ред.
    most = max(len(line.segments) for line in table)
    if len(starts) > most:
        longest = max(table, key=lambda line: len(line.segments))
        starts = [segment[0].left for segment in longest.segments]
    rows: list[Block] = []
    for line in table:
        cells = [""] * len(starts)
        if len(line.segments) == len(starts):
            cells = [_segment_text(segment) for segment in line.segments]
        else:
            for segment in line.segments:
                middle = (segment[0].left + segment[-1].right) / 2
                column = min(range(len(starts)), key=lambda at: min(abs(segment[0].left - starts[at]), abs(middle - starts[at])))
                cells[column] = f"{cells[column]} {_segment_text(segment)}".strip()
        if len(line.segments) == 1 and rows and not cells[0]:
            rows[-1].cells = [f"{old} {new}".strip() for old, new in zip(rows[-1].cells, cells, strict=True)]
        else:
            rows.append(Block("row", cells=cells))
    return rows


def _heading(line: Line, usual: float, first: bool, printed: bool = True) -> str:
    text = line.text
    if len(text) > 110 or not re.search(r"[^\W\d_]{3,}", text):
        return ""
    if line.height > 1.35 * usual:
        return "h1" if first else "h2"
    return _heading_by_words(text, first) or ("h2" if printed and line.height > 1.15 * usual and not _ENDS.search(text) else "")


def _heading_by_words(text: str, first: bool = False) -> str:
    letters = [letter for letter in text if letter.isalpha()]
    upper = len(letters) >= 5 and len(text) <= 90 and sum(letter.isupper() for letter in letters) > 0.9 * len(letters)
    if upper:
        return "h1" if first else "h2"
    return "h2" if len(text) <= 70 and _SECTION.match(text) and not _ENDS.search(text) else ""


def _goes_on(before: Line, line: Line, usual: float, width: float) -> bool:
    """Whether this line continues the paragraph above it."""
    open_end = line.text[:1].islower() and not _ENDS.search(before.text)
    if len(line.segments) > 1 or line.top - before.bottom > (1.2 if open_end else 0.75) * usual:
        return False
    if not open_end and abs(line.height - before.height) > 0.2 * usual:
        return False
    if _BULLET.match(line.text) or _NUMBERED.match(line.text) or _heading(line, usual, first=False):
        return False
    full = before.right > 0.82 * width
    if _ENDS.search(before.text) and not full:
        return False
    return full or line.text[:1].islower()


def _joined(lines: list[str]) -> str:
    text = lines[0]
    for line in lines[1:]:
        # „на-“ в края на реда е пренесена дума само когато следва малка буква.
        text = text[:-1] + line if re.search(r"[^\W\d_]-$", text) and line[:1].islower() else f"{text} {line}"
    return " ".join(text.split())


def _paragraph(text: str) -> Block:
    if _BULLET.match(text):
        return Block("li", _BULLET.sub("", text, count=1))
    return Block("p", text)


# ---------------------------------------------------------------------- plain text, Word, pictures


def text_blocks(text: str) -> list[Block]:
    """Blocks of a text without places: TXT, Markdown and what was read from a picture."""
    blocks: list[Block] = []
    for part in re.split(r"\n\s*\n", text.replace("\r\n", "\n")):
        lines = [line.strip() for line in part.split("\n") if line.strip()]
        current: list[str] = []
        longest = max((len(line) for line in lines), default=0)

        def close() -> None:
            if current:
                blocks.append(_paragraph(_joined(current)))
                current.clear()

        for line in lines:
            if re.fullmatch(r"[|:\s-]+", line) and "|" in line or _PAGE_NUMBER.match(line) and len(lines) == 1 and blocks:
                continue
            mark = re.match(r"^(#{1,6})\s+(.+)$", line)
            if mark:
                close()
                blocks.append(Block("h1" if len(mark.group(1)) == 1 else "h2", mark.group(2).strip("# ")))
            elif line.count("|") >= 2:
                close()
                blocks.append(Block("row", cells=[cell.strip() for cell in line.strip("|").split("|")]))
            elif heading := _heading_by_words(line, first=not blocks and not current):
                close()
                blocks.append(Block(heading, line))
            elif _BULLET.match(line) or _NUMBERED.match(line):
                close()
                current.append(line)
            else:
                # Ред, който стига до края, продължава на следващия; къс ред е свършил.
                open_end = bool(current) and line[:1].islower() and not _ENDS.search(current[-1])
                if current and not open_end and (len(current[-1]) < 0.7 * longest or longest < 45):
                    close()
                current.append(line)
        close()
    return blocks


def _docx(path: Path) -> list[Block]:
    from docx import Document
    from docx.table import Table

    try:
        document = Document(str(path))
    except Exception as exc:  # noqa: BLE001 - повреден zip или друг файл с това разширение
        raise BlockError("Word файлът е повреден и не може да се отвори") from exc
    blocks: list[Block] = []
    for item in document.iter_inner_content():
        if isinstance(item, Table):
            for row in item.rows:
                cells: list[str] = []
                seen: set[Any] = set()
                for cell in row.cells:
                    # Слятата клетка идва по веднъж за всяка колона, която заема.
                    if cell._tc in seen:
                        continue
                    seen.add(cell._tc)
                    cells.append(" ".join(cell.text.split()))
                if any(cells):
                    blocks.append(Block("row", cells=cells))
            continue
        text = item.text.strip()
        if not text:
            continue
        style = (item.style.name if item.style is not None else "").lower()
        if style.startswith(("title", "heading 1")):
            blocks.append(Block("h1" if not blocks or style.startswith("title") else "h2", " ".join(text.split())))
        elif style.startswith(("heading", "subtitle")):
            blocks.append(Block("h2", " ".join(text.split())))
        elif "list" in style:
            blocks.append(Block("li", " ".join(text.split())))
        else:
            blocks.extend(
                Block(heading, line) if (heading := _heading_by_words(line, first=not blocks)) else _paragraph(line)
                for part in text.split("\n")
                if (line := " ".join(part.split()))
            )
    return blocks


def _ocr_page(path: Path, number: int) -> tuple[list[Word], list[str]]:
    if shutil.which("pdftoppm") is None or shutil.which("tesseract") is None:
        raise BlockError("документът е сканиран, а четенето на текст от снимка още не е инсталирано на сървъра")
    with tempfile.TemporaryDirectory(prefix="onyx-ocr-") as folder:
        target = Path(folder) / "page"
        page = str(number)
        _run(["pdftoppm", "-r", "200", "-scale-to", "2600", "-gray", "-png", "-singlefile", "-f", page, "-l", page, str(path), str(target)])
        picture = target.with_suffix(".png")
        return _ocr(picture) if picture.is_file() else ([], [])


def _ocr(picture: Path) -> tuple[list[Word], list[str]]:
    """Bulgarian and English first; when the page turns out to be in another language, once more in it."""
    if shutil.which("tesseract") is None:
        raise BlockError("четенето на текст от снимка още не е инсталирано на сървъра")
    words = _tesseract(picture, _OCR_FIRST)
    language = detect_language(" ".join(word.text for word in words))
    if language in {"bg", UNKNOWN}:
        return words, []
    # Без пакет за езика латиницата се чете само с английския: заедно с българския „€ 180“ става „Е 180“.
    pack = _OCR_PACKS.get(language, "eng")
    if pack not in _run(["tesseract", "--list-langs"]).split():
        pack = "" if language in {"ru", "uk", "sr", "mk", "el", *SOURCE_ONLY} else "eng"
    again = _tesseract(picture, pack) if pack else []
    return (again, _disputed(words, again)) if again else (words, [])


def _disputed(first: list[Word], second: list[Word]) -> list[str]:
    """Numbers the two readings of one picture do not agree about. An amount read wrong is worse than a letter."""
    seen = {digits for word in first if (digits := re.sub(r"\D", "", word.text))}
    return [word.text for word in second if len(digits := re.sub(r"\D", "", word.text)) > 1 and digits not in seen]


def _tesseract(picture: Path, languages: str) -> list[Word]:
    """The words of a picture with their places, on the scale of an A4 page."""
    table = _run(["tesseract", str(picture), "stdout", "-l", languages, "--psm", "3", "tsv"])
    scale = 1.0
    lines: dict[tuple[str, ...], tuple[float, float]] = {}
    words: list[Word] = []
    for row in table.splitlines()[1:]:
        parts = row.split("\t")
        if len(parts) < 12:
            continue
        left, top, width, height = (float(value) for value in parts[6:10])
        if parts[0] == "1":
            scale = 842 / max(width, height, 1)
        elif parts[0] == "4":
            lines[tuple(parts[1:5])] = (top * scale, (top + height) * scale)
        elif parts[0] == "5" and parts[11].strip() and float(parts[10]) >= 20:
            # „aan“ и „de“ са различно високи; мярката е целият ред, стига да не е наклонен.
            upper, lower = lines.get(tuple(parts[1:5]), (top * scale, (top + height) * scale))
            if lower - upper > 2.2 * height * scale:
                upper, lower = top * scale, (top + height) * scale
            words.append(Word(parts[11].strip(), left * scale, upper, (left + width) * scale, lower))
    return words


def _run(command: list[str]) -> str:
    # С няколко нишки tesseract се бави многократно, щом процесорът е зает и с модела.
    env = {**os.environ, "OMP_THREAD_LIMIT": "1"}
    try:
        done = subprocess.run(command, capture_output=True, timeout=120, stdin=subprocess.DEVNULL, check=False, env=env)
    except (OSError, subprocess.TimeoutExpired):
        return ""
    return done.stdout.decode("utf-8", errors="replace") if done.returncode == 0 else ""
