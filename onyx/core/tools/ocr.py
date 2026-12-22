"""Text from a photo, a scan or a document. Tesseract reads letters fast; the local model helps where it finds none."""

from __future__ import annotations

import re
import subprocess
from pathlib import Path
from typing import Any, Callable

from core import file_text
from core.config import Settings
from core.file_text import FileTextError, read_file_text
from core.tools.documents import DocumentError, read_document, resolve_inside
from core.progress import say
from core.tools.vision import IMAGE_SUFFIXES, VisionError, look_at, prepare_image, save_thumbnail

TEXT_SUFFIXES = {".txt", ".md"}
MAX_CHARS = 20_000
MAX_BYTES = 25_000_000
# Дванадесет сканирани страници, всяка с до половин минута.
READ_SECONDS = 360
NO_TEXT = "Няма четлив текст."
WHY = {
    "tesseract": "Текстът е прочетен буква по буква от снимката.",
    "scan": "Документът е сканиран и текстът е прочетен от страниците му.",
    "document": "Текстът е взет направо от документа.",
    "text": "Файлът е текстов.",
    "chosen": "Текстът е прочетен с разглеждане на снимката.",
    "helped": "Обикновеното четене не намери букви, затова снимката беше разгледана. Провери текста с оригинала.",
    "blank": "На листа няма нищо написано.",
    "unread": "Не различих букви. Опитай с по-ясна снимка, направена отблизо и на светло.",
}


class OcrError(RuntimeError):
    pass


def _readable(text: str) -> bool:
    """A photo without letters still gives single strokes and dots. That is not text."""
    return bool(re.search(r"[^\W\d_]{3,}|\d{2,}", text))


def _blank(source: Path) -> bool:
    from PIL import Image, ImageStat

    try:
        with Image.open(source, formats=("JPEG", "PNG", "WEBP")) as picture:
            picture.draft("L", (400, 400))
            return ImageStat.Stat(picture.convert("L").resize((200, 200))).stddev[0] < 2.0
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError):
        return False


def _letters(settings: Settings, source: Path, runner: Callable[..., Any] | None) -> dict[str, Any]:
    if runner is None:
        return read_file_text(source.read_bytes(), max_bytes=MAX_BYTES)
    try:
        done = runner([settings.onyx_tesseract_bin, str(source), "stdout", "-l", file_text.LANGUAGES], timeout=60)
    except (OSError, subprocess.SubprocessError) as exc:
        raise FileTextError("Файлът не можа да се прочете.") from exc
    return {"text": str(getattr(done, "stdout", "") or "").strip(), "pages": 1, "ocr": True}


def extract_ocr(
    settings: Settings,
    path: str,
    vision_runner: Callable[..., Any] | None = None,
    tesseract_runner: Callable[..., Any] | None = None,
    prefer: str = "auto",
) -> dict[str, Any]:
    raw = (path or "").strip()
    if not raw:
        raise OcrError("Не е избран файл за четене.")
    try:
        source = resolve_inside(settings.onyx_workspace_dir, raw)
    except DocumentError as exc:
        raise OcrError(str(exc)) from exc
    if not source.is_file():
        raise OcrError(f"Файлът „{source.name}“ го няма.")
    result: dict[str, Any] = {"capability": 39, "path": str(source.relative_to(settings.onyx_workspace_dir.resolve()))}
    suffix = source.suffix.lower()
    try:
        if suffix in TEXT_SUFFIXES:
            return _told(result, "text", source.read_text(encoding="utf-8", errors="replace"))
        if suffix == ".docx":
            return _told(result, "document", str(read_document(settings, raw).get("text") or ""))
        if suffix == ".pdf":
            return _pdf(result, source)
        if suffix not in IMAGE_SUFFIXES:
            raise OcrError("Чета текст от снимки PNG, JPG и WEBP, от PDF, DOCX и текстови файлове.")
        return _photo(settings, result, source, (prefer or "auto").strip().lower(), vision_runner, tesseract_runner)
    except (FileTextError, VisionError, DocumentError) as exc:
        raise OcrError(str(exc)) from exc


def _told(result: dict[str, Any], engine: str, text: str, why: str = "", **more: Any) -> dict[str, Any]:
    """The answer of every road in one shape: the text, how it was read and why that way."""
    whole = text.strip()
    result.update(
        engine=engine,
        text=whole[:MAX_CHARS],
        summary=whole[:240] or NO_TEXT,
        lines=[line.strip() for line in whole[:MAX_CHARS].splitlines() if line.strip()],
        why=WHY[why or engine],
        **more,
    )
    if len(whole) > MAX_CHARS or more.get("cut"):
        result["cut"] = True
    return result


def _pdf(result: dict[str, Any], source: Path) -> dict[str, Any]:
    say("Чета документа")
    read = read_file_text(source.read_bytes(), max_bytes=MAX_BYTES)
    if not read["text"] and not read["ocr"]:
        raise OcrError("Документът е сканиран, а четенето на сканирани страници не е инсталирано на сървъра.")
    more = {"pages": read["pages"], "read_pages": read["read_pages"], "cut": read["cut"]}
    if not _readable(read["text"]):
        return _told(result, "tesseract", "", "unread", **more)
    return _told(result, "tesseract" if read["ocr"] else "document", read["text"], "scan" if read["ocr"] else "", **more)


def _photo(
    settings: Settings,
    result: dict[str, Any],
    source: Path,
    prefer: str,
    vision_runner: Callable[..., Any] | None,
    tesseract_runner: Callable[..., Any] | None,
) -> dict[str, Any]:
    result["thumbnail"] = save_thumbnail(settings, prepare_image(source), stem="ocr")
    letters = prefer != "vision" and (tesseract_runner is not None or file_text.available())
    if prefer == "tesseract" and not letters:
        raise OcrError("Четенето на текст от снимки не е инсталирано на сървъра.")
    if letters:
        say("Чета текста")
        text = _letters(settings, source, tesseract_runner)["text"]
        if _readable(text):
            return _told(result, "tesseract", text)
        if _blank(source):
            return _told(result, "tesseract", "", "blank")
        if prefer == "tesseract":
            return _told(result, "tesseract", "", "unread")
    say("Разглеждам снимката за надписи")
    try:
        seen = look_at(settings, result["path"], "ocr_extract", runner=vision_runner)
    except VisionError:
        if letters:
            # Буквите ги е търсила програмата за четене и не ги е намерила. Това вече е отговор.
            return _told(result, "tesseract", "", "unread")
        raise
    text = str(seen["findings"].get("text") or "")
    return _told(result, "vision", text if _readable(text) else "", "helped" if letters else "chosen")
