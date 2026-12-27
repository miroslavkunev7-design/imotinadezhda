"""Text from a photo or a PDF, read on this machine with pypdf, poppler and tesseract. Files are not kept."""

from __future__ import annotations

import io
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any

from core.progress import current_job, say

MAX_BYTES = 12_000_000
MAX_PAGES = 12
MAX_CHARS = 24_000
MAX_PIXELS = 40_000_000
LANGUAGES = "bul+eng"
# Сканиран PDF понякога носи по няколко знака служебен текст на страница.
SCANNED_BELOW = 40
# По-дребна снимка се увеличава, по-едра се смалява: извън тези граници четенето е или неточно, или бавно.
SMALL_SIDE, LARGE_SIDE = 1600, 4000
# Под тази увереност посоката на листа е налучкана и обръщането би развалило прав лист.
SURE_ROTATION = 1.0


class FileTextError(RuntimeError):
    pass


def available() -> bool:
    return shutil.which("tesseract") is not None


def read_file_text(data: bytes, max_bytes: int = MAX_BYTES) -> dict[str, Any]:
    """{text, pages, read_pages, ocr}. The type comes from the content, never from the name the sender gave."""
    if not data:
        raise FileTextError("Файлът е празен.")
    if len(data) > max_bytes:
        raise FileTextError(f"Файлът е по-голям от {max_bytes // 1_000_000} MB.")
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
    except Exception:
        # След локална смяна на текст pypdf понякога не чете новия шрифт. pdfplumber и PyMuPDF остават на сървъра.
        recovered = _pdf_fallback(data)
        if recovered is None:
            raise FileTextError("PDF файлът е повреден и не може да се прочете.")
        texts, total = recovered
    scanned = [index for index, text in enumerate(texts) if len(text) < SCANNED_BELOW]
    ocr = False
    if scanned and available() and shutil.which("pdftoppm"):
        with tempfile.TemporaryDirectory(prefix="onyx-ocr-") as folder:
            source = Path(folder) / "in.pdf"
            source.write_bytes(data)
            for index in scanned:
                say(f"Чета страница {index + 1} от {total}")
                page = Path(folder) / f"p{index}"
                number = str(index + 1)
                _run(["pdftoppm", "-r", "200", "-scale-to", "2600", "-gray", "-png", "-singlefile", "-f", number, "-l", number, str(source), str(page)])
                picture = page.with_suffix(".png")
                if picture.is_file():
                    texts[index] = _ocr(picture) or texts[index]
                    ocr = True
    return _result(texts, total, ocr)


def _pdf_fallback(data: bytes) -> tuple[list[str], int] | None:
    """Text from pdfplumber or PyMuPDF when pypdf cannot read a page."""
    try:
        import pdfplumber

        with pdfplumber.open(io.BytesIO(data)) as pdf:
            total = len(pdf.pages)
            texts = [_clean(pdf.pages[index].extract_text() or "") for index in range(min(total, MAX_PAGES))]
            if any(texts):
                return texts, total
    except Exception:  # noqa: BLE001
        pass
    try:
        import pymupdf

        doc = pymupdf.open(stream=data, filetype="pdf")
        try:
            total = doc.page_count
            texts = [_clean(doc[index].get_text() or "") for index in range(min(total, MAX_PAGES))]
        finally:
            doc.close()
        if any(texts):
            return texts, total
    except Exception:  # noqa: BLE001
        return None
    return None


def _image(data: bytes) -> dict[str, Any]:
    from PIL import Image, ImageOps, UnidentifiedImageError

    try:
        with Image.open(io.BytesIO(data), formats=("JPEG", "PNG", "WEBP")) as picture:
            # Голяма снимка от телефон се отваря направо смалена, без да заема паметта.
            picture.draft("L", (LARGE_SIDE, LARGE_SIDE))
            if picture.width * picture.height > MAX_PIXELS:
                raise FileTextError("Снимката е твърде голяма.")
            upright = ImageOps.exif_transpose(picture).convert("L")
    except FileTextError:
        raise
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError, Image.DecompressionBombError) as exc:
        raise FileTextError("Поддържат се PDF, JPEG, PNG и WebP.") from exc
    if not available():
        raise FileTextError("Четенето на текст от снимки не е инсталирано на сървъра.")
    if max(upright.size) < SMALL_SIDE:
        # Tesseract чете дребните букви по-добре от увеличена снимка.
        scale = min(3.0, SMALL_SIDE / max(upright.size))
        upright = upright.resize((round(upright.width * scale), round(upright.height * scale)))
    upright.thumbnail((LARGE_SIDE, LARGE_SIDE))
    with tempfile.TemporaryDirectory(prefix="onyx-ocr-") as folder:
        source = Path(folder) / "in.png"
        upright.save(source)
        return _result([_ocr(source)], 1, True)


def _ocr(picture: Path) -> str:
    _stand_up(picture)
    return _clean(_run(["tesseract", str(picture), "stdout", "-l", LANGUAGES, "--psm", "3"]))


def _stand_up(picture: Path) -> None:
    """Turn a sheet that lies sideways or upside down. The photo does not always say how the phone was held."""
    from PIL import Image

    try:
        found = _run(["tesseract", str(picture), "stdout", "-l", "osd", "--psm", "0"])
    except FileTextError:
        # Твърде малко букви, за да се познае посоката. Листът се чете, както е.
        return
    turn = re.search(r"Rotate:\s*(\d+)", found)
    sure = re.search(r"Orientation confidence:\s*([\d.]+)", found)
    if turn and sure and int(turn[1]) % 360 and float(sure[1]) >= SURE_ROTATION:
        with Image.open(picture) as sheet:
            upright = sheet.rotate(-int(turn[1]), expand=True)
        upright.save(picture)


def _run(command: list[str]) -> str:
    job = current_job()
    job.check()
    try:
        done = subprocess.run(command, capture_output=True, timeout=max(1.0, job.left(60)), check=True, env={"PATH": "/usr/local/bin:/usr/bin:/bin", "OMP_THREAD_LIMIT": "2"})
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
