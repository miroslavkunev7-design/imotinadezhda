"""Any file of the agent as text: the whole of it, one page, or the parts that answer a question. It says what was left out."""

from __future__ import annotations

import math
import re
import tempfile
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from core.config import Settings
from core.textmatch import stems
from core.tools import doc_blocks, doc_office, doc_pdf, doc_sheet
from core.tools.doc_blocks import Block, say
from core.tools.doc_io import DocumentError, read_text, relative, source_file

TEXT_LIMIT = 20_000
CHUNK = 1_100
SECTIONS = 40
PICTURES = {".png", ".jpg", ".jpeg", ".webp", ".heic", ".heif"}
# Стари и чужди видове минават през LibreOffice, за да се четат като новите.
OLD = {".doc": ".docx", ".odt": ".docx", ".rtf": ".docx", ".xls": ".xlsx", ".ods": ".xlsx", ".ppt": ".pptx", ".odp": ".pptx"}
SHEETS = {".xlsx", ".csv", ".xls", ".ods"}
READABLE = {".pdf", ".docx", ".pptx", ".xlsx", ".csv", ".txt", ".md", ".html", ".htm", *OLD, *PICTURES}
WRONG_KIND = "мога да чета PDF, Word, Excel, CSV, PowerPoint, текст, уеб страница и снимка"
_WHOLE = re.compile(r"(?i)обобщ|резюм|накратко|за какво (?:е|става|се)|какво (?:пише|съдържа|има в)|преразкаж|основн\w* (?:точк|неща|моменти)|summar|прочети|преведи|провери")


@dataclass
class Loaded:
    blocks: list[Block] = field(default_factory=list)
    pages: int = 0
    first: int = 1
    ocr: list[int] = field(default_factory=list)
    unread: list[int] = field(default_factory=list)
    missing: int = 0
    sheets: list[doc_sheet.Sheet] = field(default_factory=list)
    lines: list[list[str]] = field(default_factory=list)
    computed: bool = True


# --------------------------------------------------------------------------- loading


def load(settings: Settings, target: Path, page: int | None = None, to_page: int | None = None, images: bool = False, seconds: float = doc_pdf.READ_SECONDS) -> Loaded:
    """The content of a file as blocks. For a table the sheets are given as well."""
    suffix = target.suffix.lower()
    if not target.stat().st_size:
        raise DocumentError(f"файлът {target.name} е празен")
    if suffix in OLD:
        with tempfile.TemporaryDirectory(prefix="onyx-read-") as folder:
            fresh = Path(folder) / f"file{OLD[suffix]}"
            doc_office.office_convert(target, fresh)
            return load(settings, fresh, page, to_page, images)
    if suffix == ".pdf":
        read = doc_pdf.read_pdf(settings, target, page or 1, to_page or page, seconds, images)
        for number, blocks in enumerate(read.pages, start=read.first):
            for block in blocks:
                block.page = number
        wanted = (min(to_page or page or read.total, read.total) - read.first + 1) if read.total else 0
        return Loaded([block for blocks in read.pages for block in blocks], read.total, read.first, read.ocr, read.unread, max(0, wanted - len(read.pages)))
    if suffix == ".docx":
        return Loaded(doc_blocks.from_docx(target, images))
    if suffix == ".pptx":
        blocks = doc_blocks.from_pptx(target)
        number = 0
        for block in blocks:
            number += block.kind == "heading"
            block.page = number
        return Loaded(_only_pages(blocks, number, page, to_page), number)
    if suffix == ".xlsx":
        sheets, computed = doc_sheet.read_book(target)
        return Loaded(_sheet_blocks(sheets), sheets=sheets, computed=computed)
    if suffix == ".csv":
        sheet, file = doc_sheet.csv_sheet(target)
        return Loaded(_sheet_blocks([sheet]), sheets=[sheet], lines=file.rows)
    if suffix in PICTURES:
        return Loaded(doc_pdf.text_blocks(read_picture(target)), 1, ocr=[1])
    if suffix == ".md":
        return Loaded(doc_blocks.from_markdown(read_text(target)))
    if suffix in {".html", ".htm"}:
        return Loaded(doc_blocks.from_html(read_text(target)))
    if suffix == ".txt":
        return Loaded(doc_blocks.from_text(read_text(target)))
    raise DocumentError(WRONG_KIND)


def _only_pages(blocks: list[Block], total: int, page: int | None, to_page: int | None) -> list[Block]:
    if not page:
        return blocks
    if page > total:
        raise DocumentError(f"има само {total} слайда")
    return [block for block in blocks if page <= block.page <= (to_page or page)]


def _sheet_blocks(sheets: list[doc_sheet.Sheet]) -> list[Block]:
    blocks = []
    for sheet in sheets:
        if len(sheets) > 1:
            blocks.append(say("heading", sheet.name, 2))
        if sheet.rows:
            blocks.append(doc_blocks.table(sheet.rows))
    return blocks


def read_picture(target: Path) -> str:
    text = doc_pdf.ocr_picture(doc_blocks.open_picture(target.read_bytes()))
    if not text.strip():
        raise DocumentError("на снимката не открих текст")
    return text


# --------------------------------------------------------------------------- what the model gets


def read_document(
    settings: Settings,
    path: str,
    query: str = "",
    page: int | None = None,
    to_page: int | None = None,
    offset: int = 0,
    limit: int = TEXT_LIMIT,
    sheet: str | None = None,
    cells: str | None = None,
    group_by: str | None = None,
    column: str | None = None,
) -> dict[str, Any]:
    """The text of a file, or the parts of it that match ``query``. ``cut`` and ``shown`` tell what the reader did not get."""
    target = source_file(settings, path)
    suffix = target.suffix.lower()
    if suffix not in READABLE:
        raise DocumentError(WRONG_KIND)
    found = load(settings, target, page, to_page)
    result: dict[str, Any] = {"path": relative(settings, target), "name": target.name, "type": suffix.lstrip("."), "read": True}
    if found.sheets:
        return {**result, **_sheets(found, sheet, cells, group_by, column, limit)}
    text = _paged(found.blocks)
    if not text.strip():
        raise DocumentError(f"в {target.name} няма текст за четене")
    result["total_chars"] = len(text)
    if found.pages:
        result["pages"] = found.pages
    shown, note = _choose(found.blocks, text, query, max(0, offset), max(500, limit))
    result.update(text=shown, cut=len(shown) < len(text) or bool(found.missing or found.unread), ocr=bool(found.ocr))
    sections = doc_blocks.sections_of(found.blocks)
    if sections:
        result["sections"] = sections[:SECTIONS]
    notes = [note] if note else []
    if page:
        notes.append(f"Прочетени са само страници {page}-{to_page} от {found.pages}." if to_page and to_page > page else f"Прочетена е само страница {page} от {found.pages}.")
    if found.ocr:
        notes.append("Текстът е разчетен от снимка и може да има грешни букви или цифри.")
    if found.unread:
        notes.append(f"Без текст останаха страници: {', '.join(map(str, found.unread))}.")
    if found.missing:
        read = found.pages - found.missing if not page else 0
        notes.append(f"Времето стигна до страница {read} от {found.pages}. Поискай следващите отделно." if read else "Времето не стигна за всички страници.")
    if notes:
        result["shown"] = " ".join(notes)
    return result


def _paged(blocks: list[Block]) -> str:
    """The text with a mark at each new page, so an answer can say where it was found."""
    pages = sorted({block.page for block in blocks})
    if len(pages) < 2 or pages[0] == 0:
        return doc_blocks.to_text(blocks)
    parts = []
    for number in pages:
        text = doc_blocks.to_text([block for block in blocks if block.page == number])
        if text:
            parts.append(text if blocks[0].text.startswith("Слайд") else f"[страница {number}]\n{text}")
    return "\n\n".join(parts)


def _choose(blocks: list[Block], text: str, query: str, offset: int, limit: int) -> tuple[str, str]:
    """(what is shown, a note about it)."""
    if len(text) <= limit and not offset:
        return text, ""
    if offset or not query.strip():
        end = min(offset + limit, len(text))
        if offset >= len(text):
            raise DocumentError(f"документът има {len(text)} знака и свършва преди това място")
        # Частта свършва на край на ред, за да не се разреже число.
        stop = text.rfind("\n", offset + limit // 2, end) if end < len(text) else end
        stop = stop if stop > 0 else end
        rest = f" Следва още от знак {stop}." if stop < len(text) else ""
        return text[offset:stop], f"Това са знаци {offset + 1}-{stop} от общо {len(text)}.{rest}"
    parts = chunks(blocks)
    if _WHOLE.search(query) and not _specific(query, parts):
        shown = _digest(parts, limit)
        return shown, f"Документът е дълъг ({len(text)} знака). Това са началата на всичките му {len(parts)} части, не целият текст."
    picked = best(parts, query, limit)
    if not picked:
        return _digest(parts, limit), f"Документът е дълъг ({len(text)} знака). В него няма думите от въпроса; това са началата на частите му."
    shown = "\n\n[…]\n\n".join(parts[index] for index in picked)
    return shown[: limit + CHUNK], f"Документът е дълъг ({len(text)} знака). Това са частите, които отговарят на въпроса, не целият текст."


def _specific(query: str, parts: list[str]) -> bool:
    """„Обобщи клаузата за неустойка“ is about one part, „обобщи договора“ about all of them."""
    words = stems(_WHOLE.sub(" ", query)) - stems("документ файл договор текст прикачен моля точки важните ключовите бележки")
    return any(sum(word in stems(part) for part in parts) for word in words)


def chunks(blocks: list[Block]) -> list[str]:
    """Pieces of about CHUNK characters. Each starts with the heading and the page it belongs to; a table is cut by rows."""
    pieces: list[str] = []
    heading, page, words = "", 0, ""

    def flush() -> None:
        nonlocal words
        if words.strip():
            place = f"[страница {page}]\n" if page and not heading.startswith("Слайд") else ""
            pieces.append(f"{place}{f'# {heading}' + chr(10) if heading else ''}{words.strip()}")
        words = ""

    for block in blocks:
        if block.kind == "heading":
            flush()
            heading, page = block.text.strip()[:160], block.page
            continue
        if block.page != page:
            flush()
            page = block.page
        lines = [" | ".join(cell.replace("\n", " ") for cell in row) for row in block.rows] if block.kind == "table" else _sentences(block.text.strip())
        head = f"{lines[0]}\n" if block.kind == "table" and lines else ""
        for index, line in enumerate(lines):
            if words and len(words) + len(line) > CHUNK:
                flush()
                words = head if index and head else ""
            words += ("- " if block.kind == "bullet" else "") + line + "\n"
    flush()
    return pieces or [f"# {heading}"]


def _sentences(text: str) -> list[str]:
    """A paragraph as it is; one longer than a piece is cut between sentences."""
    if len(text) <= CHUNK:
        return [text]
    lines, line = [], ""
    for part in re.split(r"(?<=[.!?;])\s+", text):
        for bit in ([part] if len(part) <= CHUNK else [part[at : at + CHUNK] for at in range(0, len(part), CHUNK)]):
            if line and len(line) + len(bit) > CHUNK:
                lines.append(line)
                line = ""
            line = f"{line} {bit}".strip()
    return [*lines, line] if line else lines


# Как хората питат и как пише в договорите.
_ALSO = {
    "цен": "продажна цена сума възнаграждение наемна", "наем": "наемна месечен наемател", "неустойк": "неустойка санкция лихва забава просрочие", "неуст": "неустойка санкция лихва забава просрочие",
    "срок": "срок дата период месеца години", "депоз": "депозит гаранция", "капар": "капаро задатък аванс", "плащ": "плащане плаща заплаща банков превод вноска",
    "комис": "комисионна възнаграждение", "квадр": "площ квадратни кв", "площ": "площ квадратни кв застроена", "прекр": "прекратяване прекратява развалване предизвестие",
    "кога": "дата срок", "кой": "страни продавач купувач наемател наемодател", "стран": "продавач купувач наемател наемодател възложител изпълнител",
}


def best(parts: list[str], query: str, limit: int) -> list[int]:
    """The pieces that answer the question, in the order of the document. Rare words of the question weigh more."""
    words = stems(query)
    also = {stem for word in words for key, more in _ALSO.items() if word.startswith(key) or key.startswith(word) for stem in stems(more)} - words
    bags = [Counter(_stem_list(part)) for part in parts]
    if not words or not any(word in bag for bag in bags for word in words | also):
        return []

    def weight(word: str) -> float:
        return math.log(1 + len(parts) / (1 + sum(word in bag for bag in bags)))

    def score(bag: Counter[str]) -> float:
        size = 0.6 + 0.4 * sum(bag.values()) / 120
        return sum(share * weight(word) * bag[word] / (bag[word] + size) for group, share in ((words, 1.0), (also, 0.45)) for word in group if bag[word])

    scores = [score(bag) for bag in bags]
    order = sorted((index for index in range(len(parts)) if scores[index] > 0), key=lambda index: -scores[index])
    picked, room = [], limit
    # Всяка дума от въпроса получава най-добрата си част, преди останалите места да се раздадат по точки.
    for word in sorted(words, key=weight, reverse=True):
        holder = max((index for index in range(len(parts)) if bags[index][word]), key=lambda index: (bags[index][word] > 0, scores[index]), default=None)
        if holder is not None and holder not in picked and len(parts[holder]) <= room:
            picked.append(holder)
            room -= len(parts[holder])
    for index in order:
        if index not in picked and len(parts[index]) <= room and scores[index] > scores[order[0]] * 0.12:
            picked.append(index)
            room -= len(parts[index])
    return sorted(picked) or order[:1]


def _stem_list(text: str) -> list[str]:
    return [stem for word in re.findall(r"[A-Za-zА-Яа-я0-9]+", text) for stem in stems(word)]


def _digest(parts: list[str], limit: int) -> str:
    share = max(160, limit // len(parts) - 8)
    out, room = [], limit
    for part in parts:
        piece = part if len(part) <= share else part[:share].rsplit(" ", 1)[0] + " …"
        if len(piece) > room:
            break
        out.append(piece)
        room -= len(piece) + 2
    return "\n\n".join(out)


# --------------------------------------------------------------------------- tables


def _sheets(found: Loaded, name: str | None, cells: str | None, group_by: str | None, column: str | None, limit: int) -> dict[str, Any]:
    sheets = found.sheets
    if name:
        wanted = [sheet for sheet in sheets if name.strip().lower() in sheet.name.lower()]
        if not wanted:
            raise DocumentError(f"няма лист „{name}“. Листовете са: {', '.join(sheet.name for sheet in sheets)}")
        sheets = wanted[:1]
    result: dict[str, Any] = {"sizes": {sheet.name: {"rows": sheet.total_rows, "columns": sheet.total_columns} for sheet in found.sheets}}
    if cells:
        sheets = [doc_sheet.part(sheets[0], cells)]
    notes, texts, cut = [], [], False
    if group_by:
        rows = doc_sheet.grouped(next((sheet for sheet in sheets if sheet.rows), sheets[0]), group_by, column)
        result["groups"] = rows
        texts.append(doc_blocks.to_text([doc_blocks.table(rows)]))
    else:
        width = max((sum(len(str(cell or "")) + 3 for cell in row) for sheet in sheets for row in sheet.rows[:200]), default=20)
        room = max(10, limit // max(1, width) // max(1, sum(bool(sheet.rows) for sheet in sheets)))
        for sheet in sheets:
            text, short = doc_sheet.sheet_text(sheet, min(room, doc_sheet.SHOW_ROWS))
            texts.append(text)
            cut = cut or short
    numbers = {sheet.name: computed for sheet in sheets if not group_by and (computed := doc_sheet.totals(sheet))}
    if numbers:
        result["totals"] = numbers
        texts += [f"Сметнато по листа „{name}“:\n{doc_sheet.totals_text(item)}" for name, item in numbers.items()]
    if cut:
        notes.append("Показани са само част от редовете, но сборовете са по всички. За други редове поискай клетки, например A200:D260.")
    if not found.computed:
        notes.append("Някои формули още нямат резултат, защото файлът не е бил изчислен.")
    result.update(text="\n\n".join(texts), cut=cut)
    result["total_chars"] = len(result["text"])
    if notes:
        result["shown"] = " ".join(notes)
    result["sheets"] = {sheet.name: sheet.rows[:500] for sheet in sheets}
    result["formulas"] = {sheet.name: sheet.formulas for sheet in sheets if sheet.formulas}
    if found.lines and not cells:
        result["rows"] = found.lines[:500]
    return result
