"""Local file conversion with path isolation, size limits, and pure-Python fallbacks."""

from __future__ import annotations

import csv
import html
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any

from core.config import Settings
from core.tools.documents import DocumentError, resolve_inside, workspace_paths

IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp"}
DOC_EXTS = {".docx", ".pdf", ".xlsx", ".csv", ".md", ".html", ".htm", ".txt"}
ALLOWED_EXTS = IMAGE_EXTS | DOC_EXTS
TARGET_ALIASES = {
    "jpeg": "jpg",
    "htm": "html",
    "markdown": "md",
    "excel": "xlsx",
    "word": "docx",
}
FONT_CANDIDATES = [
    Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
    Path("/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"),
]


class ConvertError(RuntimeError):
    pass


def convert_file(
    settings: Settings,
    path: str,
    target: str,
    output_name: str | None = None,
    page: int | None = None,
) -> dict[str, Any]:
    """Convert a workspace file and write the result under outputs/."""
    paths = workspace_paths(settings)
    paths["root"].mkdir(parents=True, exist_ok=True)
    paths["outputs"].mkdir(parents=True, exist_ok=True)
    try:
        source = resolve_inside(paths["root"], path)
    except DocumentError as exc:
        raise ConvertError(str(exc)) from exc
    if not source.is_file():
        raise ConvertError(f"файлът липсва: {source.name}")
    _check_size(settings, source)
    source_ext = source.suffix.lower()
    if source_ext not in ALLOWED_EXTS:
        raise ConvertError("този тип файл не се конвертира")
    target_ext = _normalize_target(target)
    if source_ext == f".{target_ext}" or (source_ext == ".jpeg" and target_ext == "jpg") or (source_ext == ".htm" and target_ext == "html"):
        raise ConvertError("файлът вече е в този формат")
    _assert_pair(source_ext, target_ext)

    destination = _destination(paths["outputs"], source, target_ext, output_name)
    engine = _convert(settings, source, destination, source_ext, target_ext, page)
    if not destination.is_file():
        raise ConvertError("конверсията не записа файл")
    _check_size(settings, destination)
    relative = f"outputs/{destination.name}"
    kind = destination.suffix.lower().lstrip(".")
    summary = f"{source.name} → {destination.name}"
    payload: dict[str, Any] = {
        "path": relative,
        "source_path": str(source.relative_to(paths["root"])),
        "download_url": f"/api/files/download?path={relative}",
        "kind": kind,
        "name": destination.name,
        "bytes": destination.stat().st_size,
        "engine": engine,
        "summary": summary,
        "preview": {"source": source.name, "target": destination.name, "kind": kind, "engine": engine},
        "file": {"kind": kind, "name": destination.name, "path": relative, "summary": summary},
    }
    if kind == "pdf":
        payload["pdf_path"] = relative
    extras = sorted(paths["outputs"].glob(f"{destination.stem}-p*.{kind}"))
    if extras:
        payload["pages"] = [f"outputs/{item.name}" for item in extras]
    return payload


def _normalize_target(target: str) -> str:
    value = (target or "").strip().lower().lstrip(".")
    value = TARGET_ALIASES.get(value, value)
    if value not in {"pdf", "docx", "xlsx", "csv", "png", "jpg", "webp", "html", "md", "txt"}:
        raise ConvertError("целевият формат не се поддържа")
    return value


def _assert_pair(source_ext: str, target: str) -> None:
    source = source_ext.lstrip(".")
    if source == "jpeg":
        source = "jpg"
    if source == "htm":
        source = "html"
    allowed = {
        ("docx", "pdf"),
        ("pdf", "docx"),
        ("xlsx", "csv"),
        ("csv", "xlsx"),
        ("md", "pdf"),
        ("md", "docx"),
        ("html", "pdf"),
        ("html", "docx"),
        ("txt", "pdf"),
        ("txt", "docx"),
        ("pdf", "png"),
        ("pdf", "jpg"),
        ("png", "jpg"),
        ("png", "webp"),
        ("png", "pdf"),
        ("jpg", "png"),
        ("jpg", "webp"),
        ("jpg", "pdf"),
        ("webp", "png"),
        ("webp", "jpg"),
        ("webp", "pdf"),
    }
    if (source, target) not in allowed:
        raise ConvertError(f"няма конверсия от {source} към {target}")


def _destination(outputs: Path, source: Path, target_ext: str, output_name: str | None) -> Path:
    if output_name:
        name = Path(output_name).name
        if not name or name != output_name or ".." in output_name:
            raise ConvertError("невалидно име на файл")
        if not name.lower().endswith(f".{target_ext}"):
            name = f"{Path(name).stem}.{target_ext}"
    else:
        name = f"{source.stem}.{target_ext}"
    try:
        return resolve_inside(outputs, name)
    except DocumentError as exc:
        raise ConvertError(str(exc)) from exc


def _check_size(settings: Settings, path: Path) -> None:
    limit = int(settings.onyx_upload_max_mb) * 1024 * 1024
    if path.stat().st_size > limit:
        raise ConvertError(f"файлът е твърде голям: най-много {settings.onyx_upload_max_mb} MB")


def _convert(
    settings: Settings,
    source: Path,
    destination: Path,
    source_ext: str,
    target_ext: str,
    page: int | None,
) -> str:
    destination.parent.mkdir(parents=True, exist_ok=True)
    if source_ext in IMAGE_EXTS or source_ext == ".jpeg":
        return _convert_image(source, destination, target_ext)
    if source_ext == ".xlsx" and target_ext == "csv":
        _xlsx_to_csv(source, destination)
        return "openpyxl"
    if source_ext == ".csv" and target_ext == "xlsx":
        _csv_to_xlsx(source, destination)
        return "openpyxl"
    if source_ext == ".pdf" and target_ext in {"png", "jpg"}:
        return _pdf_to_image(source, destination, target_ext, page)
    if source_ext in {".md", ".html", ".htm", ".txt"} and target_ext == "pdf":
        return _markup_to_pdf(source, destination, source_ext)
    if source_ext in {".md", ".html", ".htm", ".txt"} and target_ext == "docx":
        _markup_to_docx(source, destination, source_ext)
        return "python-docx"
    if source_ext == ".docx" and target_ext == "pdf":
        if _libreoffice(source, destination, "pdf"):
            return "libreoffice"
        _docx_to_pdf(source, destination)
        return "python-docx+reportlab"
    if source_ext == ".pdf" and target_ext == "docx":
        if _libreoffice(source, destination, "docx"):
            return "libreoffice"
        _pdf_to_docx(source, destination)
        return "pypdf+python-docx"
    raise ConvertError("конверсията не е реализирана")


def _convert_image(source: Path, destination: Path, target_ext: str) -> str:
    from PIL import Image

    with Image.open(source) as image:
        if target_ext == "pdf":
            rgb = image.convert("RGB")
            rgb.save(destination, format="PDF", resolution=150)
            return "pillow"
        converted = image.convert("RGB") if target_ext in {"jpg", "jpeg"} else image.convert("RGBA") if image.mode in {"P", "RGBA"} else image
        fmt = {"jpg": "JPEG", "png": "PNG", "webp": "WEBP"}[target_ext]
        save_kw: dict[str, Any] = {"quality": 90} if fmt in {"JPEG", "WEBP"} else {}
        if fmt == "JPEG" and converted.mode != "RGB":
            converted = converted.convert("RGB")
        converted.save(destination, format=fmt, **save_kw)
    return "pillow"


def _xlsx_to_csv(source: Path, destination: Path) -> None:
    from openpyxl import load_workbook

    book = load_workbook(source, read_only=True, data_only=True)
    sheet = book.active
    with destination.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        for row in sheet.iter_rows(values_only=True):
            writer.writerow(["" if cell is None else cell for cell in row])
    book.close()


def _csv_to_xlsx(source: Path, destination: Path) -> None:
    from openpyxl import Workbook

    book = Workbook()
    sheet = book.active
    sheet.title = "sheet"
    with source.open(encoding="utf-8", newline="") as handle:
        for row in csv.reader(handle):
            sheet.append(row)
    book.save(destination)


def _pdf_to_image(source: Path, destination: Path, target_ext: str, page: int | None) -> str:
    pdftoppm = shutil.which("pdftoppm")
    if pdftoppm:
        with tempfile.TemporaryDirectory() as tmp:
            prefix = Path(tmp) / "page"
            fmt = "png" if target_ext == "png" else "jpeg"
            command = [pdftoppm, f"-{fmt}", "-r", "120", str(source), str(prefix)]
            if page:
                command[1:1] = ["-f", str(page), "-l", str(page)]
            try:
                subprocess.run(command, check=True, capture_output=True, timeout=60)
            except (subprocess.CalledProcessError, subprocess.TimeoutExpired, OSError):
                pdftoppm = None
            else:
                produced = sorted(Path(tmp).glob(f"page*.{ 'png' if target_ext == 'png' else 'jpg'}"))
                if not produced:
                    produced = sorted(Path(tmp).glob("page*"))
                if produced:
                    chosen = produced[0] if page or len(produced) == 1 else produced[0]
                    shutil.copyfile(chosen, destination)
                    if not page and len(produced) > 1:
                        for index, item in enumerate(produced, start=1):
                            extra = destination.with_name(f"{destination.stem}-p{index}{destination.suffix}")
                            shutil.copyfile(item, extra)
                    return "pdftoppm"
    _render_pdf_fallback(source, destination, target_ext, page)
    return "pypdf+pillow"


def _render_pdf_fallback(source: Path, destination: Path, target_ext: str, page: int | None) -> None:
    from PIL import Image, ImageDraw, ImageFont
    from pypdf import PdfReader

    reader = PdfReader(str(source))
    pages = list(reader.pages)
    if not pages:
        raise ConvertError("PDF файлът няма страници")
    index = 0 if not page else max(0, min(len(pages) - 1, int(page) - 1))
    selected = [pages[index]] if page or len(pages) == 1 else pages
    font = _pil_font(22)
    small = _pil_font(16)
    images: list[Image.Image] = []
    for number, item in enumerate(selected, start=1 if not page else index + 1):
        text = (item.extract_text() or "").strip() or "(няма извлечен текст)"
        canvas = Image.new("RGB", (1240, 1754), "white")
        draw = ImageDraw.Draw(canvas)
        draw.rectangle((0, 0, 1240, 70), fill="#164C86")
        draw.text((40, 22), f"Onyx 7.3 · страница {number}", fill="white", font=small)
        y = 100
        for line in _wrap(text, 78)[:48]:
            draw.text((48, y), line, fill="#1E293B", font=font)
            y += 32
        images.append(canvas)
    first = images[0]
    if target_ext == "jpg":
        first.save(destination, format="JPEG", quality=90)
    else:
        first.save(destination, format="PNG")
    if not page and len(images) > 1:
        for number, image in enumerate(images, start=1):
            extra = destination.with_name(f"{destination.stem}-p{number}{destination.suffix}")
            if target_ext == "jpg":
                image.save(extra, format="JPEG", quality=90)
            else:
                image.save(extra, format="PNG")


def _markup_to_pdf(source: Path, destination: Path, source_ext: str) -> str:
    text = source.read_text(encoding="utf-8")
    html_text = text if source_ext in {".html", ".htm"} else _to_html(text, markdown=source_ext == ".md")
    if _weasyprint(html_text, destination):
        return "weasyprint"
    _text_to_pdf(destination, source.stem, _plain_text(html_text) if source_ext in {".html", ".htm"} else text)
    return "reportlab"


def _markup_to_docx(source: Path, destination: Path, source_ext: str) -> None:
    from docx import Document
    from docx.oxml.ns import qn
    from docx.shared import Pt

    text = source.read_text(encoding="utf-8")
    plain = _plain_text(text) if source_ext in {".html", ".htm"} else text
    document = Document()
    style = document.styles["Normal"]
    style.font.name = "DejaVu Sans"
    style.font.size = Pt(12)
    style.element.rPr.rFonts.set(qn("w:eastAsia"), "DejaVu Sans")
    for line in plain.splitlines() or [plain]:
        stripped = line.strip()
        if source_ext == ".md" and stripped.startswith("#"):
            level = min(len(stripped) - len(stripped.lstrip("#")), 3)
            document.add_heading(stripped.lstrip("#").strip() or stripped, level=level)
        elif stripped:
            document.add_paragraph(stripped)
    document.save(str(destination))


def _docx_to_pdf(source: Path, destination: Path) -> None:
    from docx import Document

    document = Document(str(source))
    paragraphs = [paragraph.text for paragraph in document.paragraphs if paragraph.text.strip()]
    title = paragraphs[0] if paragraphs else source.stem
    body = paragraphs[1:] if len(paragraphs) > 1 else paragraphs
    html_text = _to_html("\n".join(paragraphs), markdown=False)
    if _weasyprint(html_text, destination):
        return
    _text_to_pdf(destination, title, "\n".join(body or paragraphs))


def _pdf_to_docx(source: Path, destination: Path) -> None:
    from docx import Document
    from pypdf import PdfReader

    reader = PdfReader(str(source))
    document = Document()
    document.add_heading(source.stem, level=1)
    for index, page in enumerate(reader.pages, start=1):
        text = (page.extract_text() or "").strip()
        document.add_heading(f"Страница {index}", level=2)
        for line in (text.splitlines() or [text or " "]):
            document.add_paragraph(line)
    document.save(str(destination))


def _libreoffice(source: Path, destination: Path, target_ext: str) -> bool:
    binary = shutil.which("soffice") or shutil.which("libreoffice")
    if not binary:
        return False
    with tempfile.TemporaryDirectory() as tmp:
        try:
            subprocess.run(
                [binary, "--headless", "--norestore", "--convert-to", target_ext, "--outdir", tmp, str(source)],
                check=True,
                capture_output=True,
                timeout=90,
            )
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired, OSError):
            return False
        produced = Path(tmp) / f"{source.stem}.{target_ext}"
        if not produced.is_file():
            matches = list(Path(tmp).glob(f"*.{target_ext}"))
            if not matches:
                return False
            produced = matches[0]
        shutil.copyfile(produced, destination)
        return destination.is_file()


def _weasyprint(html_text: str, destination: Path) -> bool:
    try:
        from weasyprint import HTML
    except Exception:
        return False
    wrapped = html_text if "<html" in html_text.lower() else _wrap_html(html_text)
    try:
        HTML(string=wrapped, base_url=".").write_pdf(str(destination))
        return destination.is_file()
    except Exception:
        return False


def _text_to_pdf(destination: Path, title: str, text: str) -> None:
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.pdfgen import canvas
    from reportlab.lib.pagesizes import A4

    font_name = "Helvetica"
    for path in FONT_CANDIDATES:
        if path.is_file():
            pdfmetrics.registerFont(TTFont("OnyxSans", str(path)))
            font_name = "OnyxSans"
            break
    pdf = canvas.Canvas(str(destination), pagesize=A4)
    pdf.setTitle(title)
    width, height = A4
    y = height - 50
    pdf.setFont(font_name, 14)
    pdf.drawString(40, y, title[:90])
    y -= 28
    pdf.setFont(font_name, 11)
    for raw in (text or "").splitlines() or [""]:
        for line in _wrap(raw, 95) or [""]:
            if y < 50:
                pdf.showPage()
                pdf.setFont(font_name, 11)
                y = height - 50
            pdf.drawString(40, y, line)
            y -= 16
    pdf.save()


def _to_html(text: str, markdown: bool) -> str:
    if not markdown:
        blocks = "".join(f"<p>{html.escape(line)}</p>" for line in text.splitlines() if line.strip())
        return _wrap_html(blocks or f"<p>{html.escape(text)}</p>")
    parts: list[str] = []
    for line in text.splitlines():
        stripped = line.strip()
        if stripped.startswith("### "):
            parts.append(f"<h3>{html.escape(stripped[4:])}</h3>")
        elif stripped.startswith("## "):
            parts.append(f"<h2>{html.escape(stripped[3:])}</h2>")
        elif stripped.startswith("# "):
            parts.append(f"<h1>{html.escape(stripped[2:])}</h1>")
        elif stripped.startswith(("- ", "* ")):
            parts.append(f"<li>{html.escape(stripped[2:])}</li>")
        elif stripped:
            parts.append(f"<p>{html.escape(stripped)}</p>")
    return _wrap_html("".join(parts) or "<p></p>")


def _wrap_html(body: str) -> str:
    faces = []
    for path in FONT_CANDIDATES:
        if path.is_file():
            family = "DejaVu Sans" if "DejaVu" in path.name else "Liberation Sans"
            faces.append(f"@font-face {{ font-family: '{family}'; src: url('file://{path}'); }}")
    css = "\n".join(faces) + """
body { font-family: "DejaVu Sans", "Liberation Sans", sans-serif; color: #1E293B; margin: 24px; }
h1,h2,h3 { color: #164C86; }
"""
    return f"<!doctype html><html><head><meta charset='utf-8'><style>{css}</style></head><body>{body}</body></html>"


def _plain_text(value: str) -> str:
    text = re.sub(r"(?is)<(script|style).*?>.*?</\1>", " ", value)
    text = re.sub(r"(?i)<br\s*/?>", "\n", text)
    text = re.sub(r"(?i)</p>", "\n", text)
    text = re.sub(r"<[^>]+>", " ", text)
    return html.unescape(re.sub(r"[ \t]+", " ", text)).strip()


def _pil_font(size: int):
    from PIL import ImageFont

    for path in FONT_CANDIDATES:
        if path.is_file():
            return ImageFont.truetype(str(path), size=size)
    return ImageFont.load_default()


def _wrap(text: str, width: int) -> list[str]:
    lines: list[str] = []
    for paragraph in (text or "").splitlines() or [""]:
        current = ""
        for word in paragraph.split() or [""]:
            trial = f"{current} {word}".strip()
            if len(trial) <= width:
                current = trial
            else:
                if current:
                    lines.append(current)
                current = word
        lines.append(current)
    return lines
