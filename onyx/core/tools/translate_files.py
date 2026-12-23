"""Word, PowerPoint, Excel, CSV and text files translated in place: a copy of the original with other words in it.

The office formats are archives of XML. Only the texts inside are replaced and every other part is copied byte for
byte, so tables, pictures, charts, formulas, numbers, headers, columns and colours stay exactly as they were.
"""

from __future__ import annotations

import asyncio
import csv
import io
import re
import zipfile
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from lxml import etree

from core.tools.document_blocks import decode_text
from core.tools.languages import script_counts

OFFICE = {".docx", ".pptx", ".xlsx"}
PLAIN = {".csv", ".tsv", ".txt", ".md"}
MAX_XML_BYTES = 80_000_000
MAX_GROUPS = 6

_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
_A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
_X = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
_SPACE = "{http://www.w3.org/XML/1998/namespace}space"
_PARTS = {
    ".docx": re.compile(r"^word/(?:document|header\d*|footer\d*|footnotes|endnotes)\.xml$"),
    ".pptx": re.compile(r"^ppt/(?:slides/slide\d+|notesSlides/notesSlide\d+)\.xml$"),
    ".xlsx": re.compile(r"^xl/(?:sharedStrings|worksheets/sheet[^/]*|tables/table[^/]*)\.xml$"),
}
# Настройки на шрифта, които не се виждат в текста и не делят изречението.
_UNSEEN = {"lang", "noProof", "rFonts", "rsid", "kern", "spacing", "w", "szCs", "bCs", "iCs", "ea", "cs", "sym", "latin"}
_TAGS = "abcdefgh"
_TAG = re.compile(r"<(/?)([a-h])>")

TranslateUnits = Callable[[Sequence[str]], Awaitable[Sequence[str]]]


class FileTranslateError(RuntimeError):
    pass


@dataclass
class Segment:
    """Text between two tabs or line breaks: the XML nodes that carry it, grouped by how they look."""

    groups: list[list[Any]]

    def __post_init__(self) -> None:
        sizes = [len(_text(group)) for group in self.groups]
        self.base = _look(self.groups[sizes.index(max(sizes))][0]) if self.groups else ""

    @property
    def plain(self) -> str:
        return "".join(_text(group) for group in self.groups)

    def unit(self) -> str:
        """The text with <a>…</a> around the words that look different, as long as there are only a few."""
        marked = [index for index, group in enumerate(self.groups) if _look(group[0]) != self.base]
        if not marked or len(marked) > MAX_GROUPS:
            return self.plain
        return "".join(
            f"<{_TAGS[marked.index(index)]}>{_text(group)}</{_TAGS[marked.index(index)]}>" if index in marked else _text(group)
            for index, group in enumerate(self.groups)
        )

    def put(self, text: str) -> None:
        """The translation back into the same nodes. When the marks did not come back whole, all of it in the usual look."""
        parts = _split_marks(text)
        marked = [index for index, group in enumerate(self.groups) if _look(group[0]) != self.base]
        names = [name for name, _ in parts if name]
        if names != list(_TAGS[: len(marked)]) or len(marked) > MAX_GROUPS:
            home = next(group for group in self.groups if _look(group[0]) == self.base)
            for group in self.groups:
                _fill(group, _TAG.sub("", text) if group is home else "")
            return
        texts = [""] * len(self.groups)
        at = 0
        for name, value in parts:
            if name:
                at = marked[_TAGS.index(name)]
                texts[at] = value
                at += 1
            else:
                # Обикновен текст там, където в оригинала е нямало: залепва се за съседния.
                spot = at if at < len(self.groups) and at not in marked else max(at - 1, 0)
                texts[spot] += value
        for group, value in zip(self.groups, texts, strict=True):
            _fill(group, value)


def _text(nodes: Sequence[Any]) -> str:
    return "".join(node.text or "" for node in nodes)


def _fill(nodes: Sequence[Any], text: str) -> None:
    for index, node in enumerate(nodes):
        node.text = text if index == 0 else ""
        if text != text.strip() and node.tag.startswith((_W, _X)):
            node.set(_SPACE, "preserve")


def _look(node: Any) -> str:
    """How the run of this text looks, without what the eye does not see."""
    run = node.getparent()
    link = "link" if run.getparent() is not None and run.getparent().tag == f"{_W}hyperlink" else ""
    for child in run:
        if etree.QName(child).localname == "rPr":
            seen = [
                f"{etree.QName(item).localname}={sorted((etree.QName(key).localname, value) for key, value in item.attrib.items())}"
                f"{etree.tostring(item, encoding='unicode', method='c14n') if len(item) else ''}"
                for item in child
                if etree.QName(item).localname not in _UNSEEN
            ]
            own = [f"{key}={value}" for key, value in sorted(child.attrib.items()) if key in {"b", "i", "u", "strike", "sz", "baseline"}]
            return "|".join([link, *own, *sorted(seen)])
    return link


def _split_marks(text: str) -> list[tuple[str, str]]:
    parts: list[tuple[str, str]] = []
    at, name = 0, ""
    for mark in _TAG.finditer(text):
        value = text[at : mark.start()]
        if mark.group(1):
            if mark.group(2) != name:
                return [("?", text)]
            parts.append((name, value))
            name = ""
        else:
            if name:
                return [("?", text)]
            if value:
                parts.append(("", value))
            name = mark.group(2)
        at = mark.end()
    if name:
        return [("?", text)]
    if text[at:]:
        parts.append(("", text[at:]))
    return parts


# ---------------------------------------------------------------------- Word and PowerPoint


def _segments(root: Any, space: str) -> list[Segment]:
    """Every text of a Word or PowerPoint part, also in tables, text boxes and groups."""
    found: list[Segment] = []
    breaks = {f"{space}{name}" for name in ("tab", "br", "cr", "fldChar", "drawing", "pict", "object", "footnoteReference", "endnoteReference")}
    for paragraph in root.iter(f"{space}p"):
        groups: list[list[Any]] = []

        def close(groups: list[list[Any]] = groups) -> None:
            if groups and re.search(r"[^\W\d_]", "".join(_text(group) for group in groups)):
                found.append(Segment([list(group) for group in groups]))
            groups.clear()

        for node in _own(paragraph, space):
            if node.tag in breaks:
                close()
            elif node.tag == f"{space}t" and node.text:
                if groups and (_look(groups[-1][0]) == _look(node) or not node.text.strip()):
                    groups[-1].append(node)
                else:
                    groups.append([node])
        close()
    return found


def _own(paragraph: Any, space: str) -> list[Any]:
    """The nodes of this paragraph in order, without the paragraphs of a text box inside it and without fields."""
    nodes: list[Any] = []

    def walk(item: Any) -> None:
        for child in item:
            if not isinstance(child.tag, str) or child.tag in {f"{space}p", f"{space}rPr", f"{space}pPr", f"{space}fld", f"{space}del"}:
                continue
            nodes.append(child)
            walk(child)

    walk(paragraph)
    return nodes


# ---------------------------------------------------------------------- Excel


@dataclass
class _Cell:
    """One shared text of the workbook, plain or with its own formatting inside."""

    segment: Segment

    @property
    def key(self) -> str:
        return self.segment.plain


def _sheet_texts(roots: dict[str, Any]) -> list[_Cell]:
    cells: list[_Cell] = []
    for root in roots.values():
        for item in [*root.iter(f"{_X}si"), *root.iter(f"{_X}is")]:
            groups: list[list[Any]] = []
            for node in item.iter(f"{_X}t"):
                if node.getparent().tag == f"{_X}rPh" or not node.text:
                    continue
                if groups and _look(groups[-1][0]) == _look(node):
                    groups[-1].append(node)
                else:
                    groups.append([node])
            if groups:
                cells.append(_Cell(Segment(groups)))
    return cells


def _columns(roots: dict[str, Any]) -> dict[str, list[Any]]:
    """Names of table columns. They have to say the same as the cells above them, or Excel repairs the file."""
    found: dict[str, list[Any]] = {}
    for root in roots.values():
        for column in root.iter(f"{_X}tableColumn"):
            found.setdefault(column.get("name") or "", []).append(column)
    return found


def _named_in_formulas(roots: dict[str, Any]) -> set[str]:
    """Texts a formula, a drop-down list or a colour rule looks for: ="Платено", Таблица[Цена]."""
    named: set[str] = set()
    for root in roots.values():
        for tag in ("f", "calculatedColumnFormula", "totalsRowFormula", "formula", "formula1", "formula2"):
            for node in root.iter(f"{_X}{tag}"):
                named.update(re.findall(r"\[([^\[\]]+)\]", node.text or ""))
                for quoted in re.findall(r'"((?:[^"]|"")*)"', node.text or ""):
                    named.update([quoted, *(part.strip() for part in quoted.split(","))])
    return named


def _clashing(roots: dict[str, Any], names: dict[str, str]) -> set[str]:
    """Column names that would become the same in one table, which Excel does not allow."""
    clashes: set[str] = set()
    for root in roots.values():
        seen: set[str] = set()
        for column in root.iter(f"{_X}tableColumn"):
            name = column.get("name") or ""
            new = names.get(name, name).lower()
            if new in seen:
                clashes.add(name)
            seen.add(new)
    return clashes


# ---------------------------------------------------------------------- the files


async def _once(units: Sequence[str], translate: TranslateUnits) -> dict[str, str]:
    """Texts that repeat are translated once and the same everywhere. A cell of several lines keeps its lines."""
    texts = list(dict.fromkeys(units))
    lines = [line for text in texts for line in text.split("\n")]
    ready = iter(await translate(lines))
    return {text: "\n".join(next(ready) for _ in text.split("\n")) for text in texts}


def needs_translation(text: str, source: str) -> bool:
    """A brand or a code in Latin letters inside a Cyrillic document stays as it is."""
    counts = script_counts(text)
    if source in {"bg", "ru", "uk", "mk"}:
        return counts["cyrillic"] > 0 or counts["latin"] > 40
    return sum(counts.values()) > 1


def _open(source: Path) -> dict[str, Any]:
    """The parts of the archive that hold text, in the order they are read."""
    suffix = source.suffix.lower()
    try:
        with zipfile.ZipFile(source) as archive:
            names = [info for info in archive.infolist() if _PARTS[suffix].match(info.filename)]
            if sum(info.file_size for info in names) > MAX_XML_BYTES:
                raise FileTranslateError("файлът е твърде голям за превод наведнъж. Раздели го на части")
            parser = etree.XMLParser(resolve_entities=False, no_network=True, huge_tree=False)
            return {info.filename: etree.fromstring(archive.read(info), parser) for info in sorted(names, key=lambda info: _order(info.filename))}
    except (zipfile.BadZipFile, etree.XMLSyntaxError, KeyError) as exc:
        raise FileTranslateError("файлът е повреден и не може да се отвори") from exc


def read_office(source: Path) -> list[str]:
    """Every text of a Word, PowerPoint or Excel file, uncut, for its language, kind and length."""
    roots = _open(source)
    if source.suffix.lower() == ".xlsx":
        return [cell.key for cell in _sheet_texts(roots)]
    space = _W if source.suffix.lower() == ".docx" else _A
    return [segment.plain for root in roots.values() for segment in _segments(root, space)]


async def translate_office(
    source: Path, target: Path, language: str, translate: TranslateUnits, notes: list[str] | None = None
) -> list[str]:
    """Write the translated copy and return the translated texts in the order they stand.

    What had to stay in the original language is said in `notes`.
    """
    suffix = source.suffix.lower()
    roots = await asyncio.to_thread(_open, source)
    if suffix == ".xlsx":
        changed = await _office_cells(roots, language, translate, notes if notes is not None else [])
    else:
        changed = await _office_text(roots, suffix, language, translate)
    target.parent.mkdir(parents=True, exist_ok=True)
    spare = target.with_name(f".{target.name}.part")
    with zipfile.ZipFile(source) as archive, zipfile.ZipFile(spare, "w", zipfile.ZIP_DEFLATED) as copy:
        for info in archive.infolist():
            if info.filename in roots:
                data = etree.tostring(roots[info.filename], xml_declaration=True, encoding="UTF-8", standalone=True)
            else:
                data = archive.read(info)
            copy.writestr(info, data, compress_type=info.compress_type)
    spare.replace(target)
    return changed


def _order(name: str) -> tuple[int, int, str]:
    """The document before its headers, slide 2 before slide 10."""
    number = re.search(r"(\d+)\.xml$", name)
    return (0 if re.search(r"document|/slide\d|sharedStrings", name) else 1, int(number.group(1)) if number else 0, name)


async def _office_text(roots: dict[str, Any], suffix: str, language: str, translate: TranslateUnits) -> list[str]:
    space = _W if suffix == ".docx" else _A
    segments = [
        segment for root in roots.values() for segment in _segments(root, space) if needs_translation(segment.plain, language)
    ]
    if not segments:
        raise FileTranslateError("във файла не намерих текст за превод")
    ready = await _once([segment.unit() for segment in segments], translate)
    for segment in segments:
        segment.put(ready[segment.unit()])
    return [segment.plain for segment in segments]


async def _office_cells(roots: dict[str, Any], language: str, translate: TranslateUnits, notes: list[str]) -> list[str]:
    # Текст, който участва във формула, се оставя: преведен, той би я счупил.
    fixed = _named_in_formulas(roots)
    texts = [cell for cell in _sheet_texts(roots) if needs_translation(cell.key, language)]
    cells = [cell for cell in texts if cell.key not in fixed]
    if not cells:
        raise FileTranslateError("в таблицата не намерих текст за превод")
    ready = await _once([cell.segment.unit() for cell in cells], translate)
    names = {cell.key: _TAG.sub("", ready[cell.segment.unit()]) for cell in cells}
    clashes = _clashing(roots, names)
    kept = list(dict.fromkeys([cell.key for cell in texts if cell.key in fixed] + sorted(clashes)))
    if kept:
        listed = ", ".join(f"„{text}“" for text in kept[:5]) + (f" и още {len(kept) - 5}" if len(kept) > 5 else "")
        notes.append(f"Без превод останаха {listed}, защото формулите в таблицата ги търсят точно така.")
    for cell in cells:
        if cell.key not in clashes:
            cell.segment.put(ready[cell.segment.unit()])
    for name, places in _columns(roots).items():
        for column in places:
            if name in names and name not in clashes:
                column.set("name", names[name].replace("\n", "_x000a_"))
    return [_TAG.sub("", text) for text in ready.values()]


async def translate_csv(source: Path, target: Path, language: str, translate: TranslateUnits) -> list[str]:
    text, coding = decode_text(source.read_bytes())
    sample = text[:4000]
    delimiter = "\t" if source.suffix.lower() == ".tsv" else max(";,\t|", key=lambda mark: _steady(sample, mark))
    rows = list(csv.reader(io.StringIO(text, newline=""), delimiter=delimiter))
    units = [cell for row in rows for cell in row if needs_translation(cell, language)]
    if not units:
        raise FileTranslateError("в таблицата не намерих текст за превод")
    ready = await _once(units, translate)
    out = io.StringIO(newline="")
    csv.writer(out, delimiter=delimiter, lineterminator="\r\n" if "\r\n" in sample else "\n").writerows(
        [[ready.get(cell, cell) for cell in row] for row in rows]
    )
    _write_plain(target, out.getvalue(), coding)
    return list(ready.values())


def _steady(sample: str, mark: str) -> tuple[bool, int]:
    """A delimiter stands the same number of times on every line; a comma inside a sentence does not."""
    counts = [line.count(mark) for line in sample.splitlines()[:20] if line.strip()]
    return (bool(counts) and min(counts) > 0 and len(set(counts[:-1] or counts)) == 1, sum(counts))


async def translate_plain(source: Path, target: Path, language: str, translate: TranslateUnits) -> list[str]:
    """Text and Markdown: the marks at the start of the lines, the empty lines and the code stay in place."""
    text, coding = decode_text(source.read_bytes())
    lines = text.replace("\r\n", "\n").split("\n")
    places: list[tuple[int, str]] = []
    units: list[str] = []
    code = False
    for index, line in enumerate(lines):
        if line.lstrip().startswith("```"):
            code = not code
            continue
        head = re.match(r"^\s*(?:#{1,6}\s+|[-*+•]\s+|\d{1,3}[.)]\s+|>\s+)?", line)
        start = head.group(0) if head else ""
        rest = line[len(start) :]
        if not code and needs_translation(rest, language):
            places.append((index, start))
            units.append(rest)
    if not units:
        raise FileTranslateError("във файла не намерих текст за превод")
    ready = list(await translate(units))
    for (index, start), value in zip(places, ready, strict=True):
        lines[index] = start + value
    _write_plain(target, "\n".join(lines), coding)
    return ready


def _write_plain(target: Path, text: str, coding: str) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    try:
        data = text.encode(coding)
    except UnicodeEncodeError:
        # Новият език не се побира в старата кодировка. С този знак Excel познава, че е Unicode.
        data = text.encode("utf-8-sig")
    target.write_bytes(data)
