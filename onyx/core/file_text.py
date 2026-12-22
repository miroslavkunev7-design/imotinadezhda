"""Text from a photo or a PDF, read on this machine with pypdf, poppler and tesseract. Files are not kept."""

from __future__ import annotations

import io
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any

MAX_BYTES = 12_000_000
MAX_PAGES = 12
MAX_CHARS = 24_000
MAX_PIXELS = 40_000_000
LANGUAGES = "bul+eng"
# Сканиран PDF понякога носи по няколко знака служебен текст на страница.
SCANNED_BELOW = 40


class FileTextError(RuntimeError):
    pass


def available() -> bool:
    return shutil.which("tesseract") is not None


def read_file_text(data: bytes) -> dict[str, Any]:
    """{text, pages, read_pages, ocr}. The type comes from the content, never from the name the sender gave."""
    if not data:
        raise FileTextError("Файлът е празен.")
    if len(data) > MAX_BYTES:
        raise FileTextError("Файлът е по-голям от 12 MB.")
    if data[:1024].lstrip().startswith(b"%PDF"):
        return _pdf(data)
    return _image(data)


def _pdf(data: bytes) -> dict[str, Any]:
    from pypdf import PdfReader

    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted and not reader.decrypt(""):
            raise FileTextError("PDF файлът е защитен с парола.")
        total = len(reader.pages)
        texts = [_clean(reader.pages[index].extract_text() or "") for index in range(min(total, MAX_PAGES))]
    except FileTextError:
        raise
    except Exception as exc:  # noqa: BLE001 - pypdf хвърля много различни грешки за повредени файлове
        raise FileTextError("PDF файлът е повреден и не може да се прочете.") from exc
    scanned = [index for index, text in enumerate(texts) if len(text) < SCANNED_BELOW]
    ocr = False
    if scanned and available() and shutil.which("pdftoppm"):
        with tempfile.TemporaryDirectory(prefix="onyx-ocr-") as folder:
            source = Path(folder) / "in.pdf"
            source.write_bytes(data)
            for index in scanned:
                page = Path(folder) / f"p{index}"
                number = str(index + 1)
                _run(["pdftoppm", "-r", "200", "-scale-to", "2600", "-gray", "-png", "-singlefile", "-f", number, "-l", number, str(source), str(page)])
                picture = page.with_suffix(".png")
                if picture.is_file():
                    texts[index] = _ocr(picture) or texts[index]
                    ocr = True
    return _result(texts, total, ocr)


def _image(data: bytes) -> dict[str, Any]:
    from PIL import Image, ImageOps, UnidentifiedImageError

    try:
        with Image.open(io.BytesIO(data), formats=("JPEG", "PNG", "WEBP")) as picture:
            if picture.width * picture.height > MAX_PIXELS:
                raise FileTextError("Снимката е твърде голяма.")
            upright = ImageOps.exif_transpose(picture).convert("L")
    except FileTextError:
        raise
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError, Image.DecompressionBombError) as exc:
        raise FileTextError("Поддържат се PDF, JPEG, PNG и WebP.") from exc
    if not available():
        raise FileTextError("Четенето на текст от снимки не е инсталирано на сървъра.")
    if max(upright.size) < 1600:
        # Tesseract чете дребните букви по-добре от увеличена снимка.
        scale = min(3.0, 1600 / max(upright.size))
        upright = upright.resize((round(upright.width * scale), round(upright.height * scale)))
    with tempfile.TemporaryDirectory(prefix="onyx-ocr-") as folder:
        source = Path(folder) / "in.png"
        upright.save(source)
        return _result([_ocr(source)], 1, True)


def _ocr(picture: Path) -> str:
    return _clean(_run(["tesseract", str(picture), "stdout", "-l", LANGUAGES, "--psm", "3"]))


def _run(command: list[str]) -> str:
    try:
        done = subprocess.run(command, capture_output=True, timeout=60, check=True, env={"PATH": "/usr/local/bin:/usr/bin:/bin", "OMP_THREAD_LIMIT": "2"})
    except subprocess.TimeoutExpired as exc:
        raise FileTextError("Четенето на файла отне твърде дълго.") from exc
    except (subprocess.CalledProcessError, OSError) as exc:
        raise FileTextError("Файлът не можа да се прочете.") from exc
    return done.stdout.decode("utf-8", "replace")


def _clean(text: str) -> str:
    text = text.replace("\x00", "").replace("\f", "\n")
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in text.splitlines()]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


def _result(texts: list[str], total: int, ocr: bool) -> dict[str, Any]:
    whole = "\n\n".join(text for text in texts if text)
    return {
        "text": whole[:MAX_CHARS],
        "pages": total,
        "read_pages": len(texts),
        "ocr": ocr,
        "cut": len(whole) > MAX_CHARS or total > len(texts),
    }
