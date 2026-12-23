"""What every document tool shares: safe paths, free names, encodings, CSV, numbers and the font with Cyrillic."""

from __future__ import annotations

import csv
import io
import re
import shutil
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

from core.config import Settings

FONT_DIR = Path(__file__).resolve().parents[1] / "assets" / "fonts"
FONT_REGULAR = FONT_DIR / "DejaVuSans.ttf"
FONT_BOLD = FONT_DIR / "DejaVuSans-Bold.ttf"
# В Word и PowerPoint се ползва шрифт, който го има на всеки компютър и телефон и носи кирилица.
OFFICE_FONT = "Arial"
VERSIONS = ".versions"
MAX_NAME = 120

_naming = threading.Lock()


class DocumentError(RuntimeError):
    pass


def workspace_paths(settings: Settings) -> dict[str, Path]:
    root = settings.onyx_workspace_dir.resolve()
    outputs = (root / "outputs").resolve()
    runs = (root / "runs").resolve()
    return {"root": root, "outputs": outputs, "runs": runs}


def resolve_inside(base: Path, candidate: str) -> Path:
    base_resolved = base.resolve()
    try:
        raw = Path(candidate)
        target = raw.resolve() if raw.is_absolute() else (base_resolved / raw).resolve()
        target.relative_to(base_resolved)
    except (ValueError, OSError) as exc:
        raise DocumentError("този файл е извън папката на агента и не мога да го отворя") from exc
    return target


def source_file(settings: Settings, path: str) -> Path:
    """An existing file of this agent."""
    root = workspace_paths(settings)["root"]
    root.mkdir(parents=True, exist_ok=True)
    if not (path or "").strip():
        raise DocumentError("кажи с кой файл да работя")
    target = resolve_inside(root, path)
    if not target.is_file():
        raise DocumentError(f"файлът липсва: {target.name}")
    return target


def relative(settings: Settings, target: Path) -> str:
    """The path the person and the browser may see: never the folder of the server."""
    return target.resolve().relative_to(workspace_paths(settings)["root"]).as_posix()


def safe_name(filename: str) -> str:
    name = Path(filename).name
    if not name or name != filename or ".." in filename or name.startswith(".") or "\x00" in name:
        raise DocumentError("невалидно име на файл")
    return name


def named(wanted: str | None, fallback: str, suffix: str) -> str:
    """The name of a new file with the right ending. ``fallback`` may be a title written by a person."""
    if wanted:
        name = safe_name(str(wanted).strip())
        stem = name[: -len(Path(name).suffix)] if Path(name).suffix.lower() in KNOWN_SUFFIXES else name
    else:
        stem = re.sub(r"[^\w .()-]+", " ", fallback, flags=re.UNICODE)
        stem = re.sub(r"\s+", " ", stem).strip(" .") or "документ"
    return f"{stem[:MAX_NAME].rstrip(' .')}{suffix}"


@contextmanager
def new_file(folder: Path, name: str) -> Iterator[Path]:
    """A free name in the folder, taken at once: name.pdf, name-2.pdf … Nothing that exists is overwritten.

    When the writing fails, the empty place is given back.
    """
    folder.mkdir(parents=True, exist_ok=True)
    stem, suffix = Path(name).stem, Path(name).suffix
    target, number = resolve_inside(folder, name), 2
    with _naming:
        while target.exists():
            target = resolve_inside(folder, f"{stem}-{number}{suffix}")
            number += 1
        target.touch(exist_ok=False)
    try:
        yield target
        if not target.stat().st_size:
            raise DocumentError("файлът не се записа")
    except BaseException:
        target.unlink(missing_ok=True)
        raise


def keep_version(settings: Settings, target: Path) -> str:
    """A copy of the file as it was before a change in place. The change can be taken back."""
    folder = workspace_paths(settings)["root"] / VERSIONS
    folder.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S-%f")
    copy = folder / f"{stamp}~{relative(settings, target).replace('/', '~')}"
    shutil.copy2(target, copy)
    return copy.name


def last_version(settings: Settings, target: Path) -> Path | None:
    folder = workspace_paths(settings)["root"] / VERSIONS
    ending = f"~{relative(settings, target).replace('/', '~')}"
    copies = sorted(item for item in folder.glob("*") if item.name.partition("~")[2] == ending[1:]) if folder.is_dir() else []
    return copies[-1] if copies else None


def written(settings: Settings, target: Path, summary: str, **extra: Any) -> dict[str, Any]:
    """The result of every tool that made a file. The nested ``file`` is what becomes a card in the chat."""
    path, kind = relative(settings, target), target.suffix.lower().lstrip(".")
    return {
        "path": path,
        "type": kind,
        "kind": kind,
        "name": target.name,
        "bytes": target.stat().st_size,
        "download_url": f"/api/files/download?path={path}",
        "summary": summary,
        "file": {"kind": kind, "name": target.name, "path": path, "summary": summary},
        **extra,
    }


# --------------------------------------------------------------------------- text

KNOWN_SUFFIXES = {
    ".pdf", ".docx", ".doc", ".odt", ".rtf", ".xlsx", ".xls", ".ods", ".csv", ".pptx", ".ppt", ".odp", ".md", ".txt",
    ".html", ".htm", ".png", ".jpg", ".jpeg", ".webp", ".heic", ".heif",
}


def decode(data: bytes) -> tuple[str, str]:
    """(text, encoding). Bulgarian programs still write cp1251, and Excel puts a mark before utf-8."""
    if data[:2] in {b"\xff\xfe", b"\xfe\xff"}:
        return data.decode("utf-16", "replace"), "utf-16"
    if b"\x00" in data[:4096]:
        raise DocumentError("файлът не е текст или е повреден")
    try:
        return data.decode("utf-8-sig"), "utf-8-sig" if data.startswith(b"\xef\xbb\xbf") else "utf-8"
    except UnicodeDecodeError:
        # Кирилицата в cp1251 идва на поредици, а немските и френските букви стоят поединично между латински.
        name = "cp1251" if re.search(rb"[\xc0-\xff]{2}", data) else "cp1252"
        return data.decode(name, "replace"), name


def read_text(path: Path) -> str:
    return decode(path.read_bytes())[0].replace("\r\n", "\n").replace("\r", "\n")


# --------------------------------------------------------------------------- csv


@dataclass
class CsvFile:
    rows: list[list[str]] = field(default_factory=list)
    delimiter: str = ";"
    encoding: str = "utf-8-sig"


def read_csv(path: Path) -> CsvFile:
    """A CSV as Bulgarian Excel, a bank or a program writes it: utf-8 or cp1251, with ; , or a tab."""
    text, encoding = decode(path.read_bytes())
    delimiter = ""
    first, _mark, rest = text.partition("\n")
    if match := re.fullmatch(r"sep=(.)\s*", first):
        delimiter, text = match[1], rest
    delimiter = delimiter or _delimiter(text)
    try:
        rows = [row for row in csv.reader(io.StringIO(text, newline=""), delimiter=delimiter) if row]
    except csv.Error as exc:
        raise DocumentError("таблицата е повредена и не може да се прочете") from exc
    return CsvFile(rows, delimiter, encoding)


def _delimiter(text: str) -> str:
    """The mark that cuts most rows into the same number of columns. A decimal comma does not win over ;."""
    sample = "\n".join(text.splitlines()[:60])
    best, chosen = (0.0, 0), ","
    for mark in (";", "\t", ",", "|"):
        try:
            widths = [len(row) for row in csv.reader(io.StringIO(sample, newline=""), delimiter=mark) if row]
        except csv.Error:
            continue
        if not widths:
            continue
        usual = max(set(widths), key=widths.count)
        score = (round(widths.count(usual) / len(widths), 2), usual) if usual > 1 else (0.0, 0)
        if score > best:
            best, chosen = score, mark
    return chosen


def write_csv(path: Path, file: CsvFile) -> None:
    buffer = io.StringIO(newline="")
    csv.writer(buffer, delimiter=file.delimiter).writerows([[_guard(cell) for cell in row] for row in file.rows])
    try:
        data = buffer.getvalue().encode(file.encoding)
    except UnicodeEncodeError:
        data = buffer.getvalue().encode("utf-8-sig")
    path.write_bytes(data)


def _guard(cell: str) -> str:
    """Text from a stranger that begins like a formula stays text when the file is opened in Excel."""
    return f"'{cell}" if cell[:1] in {"=", "@"} else cell


def csv_cell(value: Any) -> str:
    """A value the way Bulgarian Excel writes it: decimal comma and day.month.year."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "ДА" if value else "НЕ"
    if isinstance(value, float):
        return repr(int(value)) if value.is_integer() and abs(value) < 1e15 else repr(value).replace(".", ",")
    return date_text(value) if isinstance(value, date) else str(value)


def date_text(value: date) -> str:
    if isinstance(value, datetime) and (value.hour or value.minute):
        return value.strftime("%d.%m.%Y %H:%M")
    return value.strftime("%d.%m.%Y")


# --------------------------------------------------------------------------- numbers

_SPACES = re.compile(r"(?<=\d)[ \u00a0\u202f'](?=\d{3}(?!\d))")
_PLAIN = re.compile(r"[-−]?\d+(?:[.,]\d+)*")
_DATE = re.compile(r"(\d{1,2})[./](\d{1,2})[./](\d{4})(?:\s?г\.?)?|(\d{4})-(\d{2})-(\d{2})")


def typed(text: Any, decimal: str = ",") -> Any:
    """A number or a date from what a person writes; anything else stays as it is.

    A phone, an EGN and a code with a zero in front are text. ``decimal`` settles only „1.200“ and „1,200“.
    """
    if not isinstance(text, str):
        return text
    value = text.strip()
    if match := _DATE.fullmatch(value):
        day, month, year = (match[1], match[2], match[3]) if match[1] else (match[6], match[5], match[4])
        try:
            return date(int(year), int(month), int(day))
        except ValueError:
            return text
    compact = _SPACES.sub("", value)
    if not _PLAIN.fullmatch(compact) or re.match(r"[-−]?0\d", compact) or sum(ch.isdigit() for ch in compact) > 15:
        return text
    number = compact.replace("−", "-")
    marks = [ch for ch in number if ch in ".,"]
    if len(set(marks)) == 2:
        last = marks[-1]
        if marks.count(last) > 1:
            return text
        number = number.replace("." if last == "," else ",", "").replace(",", ".")
    elif len(marks) > 1:
        if not re.fullmatch(r"-?\d{1,3}(?:[.,]\d{3})+", number):
            return text
        number = re.sub(r"[.,]", "", number)
    elif marks and marks[0] != decimal and re.fullmatch(r"-?[1-9]\d{0,2}[.,]\d{3}", number):
        number = re.sub(r"[.,]", "", number)
    else:
        number = number.replace(",", ".")
    result = float(number)
    return int(result) if "." not in number else result


_MONEY = re.compile(r"\s*(?:€|евро|eur|лв\.?|лева|bgn|\$|usd|кв\.?\s?м\.?|м2|м²|%|бр\.?)\s*$", re.IGNORECASE)


def as_number(value: Any, decimal: str = ",") -> float | None:
    """A number for a sum, also when the cell reads „1 200,50 лв.“."""
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    if not isinstance(value, str):
        return None
    result = typed(_MONEY.sub("", value.strip().removeprefix("€").removeprefix("$").strip()), decimal)
    return float(result) if isinstance(result, (int, float)) and not isinstance(result, bool) else None


def number_text(value: float) -> str:
    """1234567.5 as „1 234 567,50“."""
    text = f"{value:,.2f}".replace(",", "\u00a0").replace(".", ",")
    return text.removesuffix(",00")
