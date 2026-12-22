"""Local PowerPoint decks with python-pptx, Cyrillic fonts, and path isolation."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from core.config import Settings
from core.tools.documents import DocumentError, resolve_inside, workspace_paths

FONT = "DejaVu Sans"
MAX_SLIDES = 40
MAX_BULLETS = 12
MAX_TEXT = 2000
SLIDE_TYPES = ("title", "section", "bullets", "comparison", "kpi", "table", "image")

THEMES: dict[str, dict[str, str]] = {
    "dark": {
        "bg": "07080B",
        "panel": "12151C",
        "title": "F4F7FF",
        "body": "D5DCEC",
        "muted": "8B97AB",
        "accent": "8AA4FF",
        "accent_text": "07080B",
        "line": "2A3144",
        "card": "1A2030",
    },
    "corporate-blue": {
        "bg": "F4F7FB",
        "panel": "FFFFFF",
        "title": "0F2744",
        "body": "1E293B",
        "muted": "5B6B80",
        "accent": "164C86",
        "accent_text": "FFFFFF",
        "line": "D5DEEA",
        "card": "E8EEF6",
    },
}


class PresentationError(RuntimeError):
    pass


def generate_presentation(
    settings: Settings,
    title: str,
    slides: list[dict[str, Any]] | str | None = None,
    theme: str = "dark",
    filename: str | None = None,
    subtitle: str | None = None,
    author: str | None = None,
) -> dict[str, Any]:
    """Build a .pptx in the agent outputs folder and return download metadata."""
    from pptx import Presentation
    from pptx.util import Emu, Inches

    paths = workspace_paths(settings)
    paths["outputs"].mkdir(parents=True, exist_ok=True)
    theme_name = _theme_name(theme)
    palette = THEMES[theme_name]
    deck_title = _clip(title or "Onyx презентация", 180)
    specs = _normalize_slides(slides, deck_title, subtitle)
    if not specs:
        raise PresentationError("няма слайдове за презентацията")
    if len(specs) > MAX_SLIDES:
        raise PresentationError(f"най-много {MAX_SLIDES} слайда")

    safe_name = _output_name(filename, deck_title)
    target = resolve_inside(paths["outputs"], safe_name)
    if target.suffix.lower() != ".pptx":
        target = target.with_suffix(".pptx")
        target = resolve_inside(paths["outputs"], target.name)

    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)
    prs.core_properties.title = deck_title
    prs.core_properties.author = _clip(author or "Onyx 7.3", 80)
    prs.core_properties.subject = deck_title
    blank = prs.slide_layouts[6]

    summary_rows: list[dict[str, Any]] = []
    for index, spec in enumerate(specs, start=1):
        slide = prs.slides.add_slide(blank)
        _paint_background(slide, palette["bg"])
        kind = spec["type"]
        if kind == "title":
            _title_slide(slide, spec, palette)
        elif kind == "section":
            _section_slide(slide, spec, palette)
        elif kind == "comparison":
            _comparison_slide(slide, spec, palette)
        elif kind == "kpi":
            _kpi_slide(slide, spec, palette)
        elif kind == "table":
            _table_slide(slide, spec, palette)
        elif kind == "image":
            _image_slide(slide, spec, palette, settings)
        else:
            _bullets_slide(slide, spec, palette)
        notes = _clip(spec.get("notes") or "", MAX_TEXT)
        if notes:
            slide.notes_slide.notes_text_frame.text = notes
        summary_rows.append(
            {
                "index": index,
                "type": kind,
                "title": spec.get("title") or deck_title,
                "notes": bool(notes),
            }
        )

    # Keep a thin accent bar so the deck is recognisable even as a thumbnail.
    for slide in prs.slides:
        bar = slide.shapes.add_shape(1, Emu(0), Emu(0), prs.slide_width, Inches(0.08))
        bar.fill.solid()
        bar.fill.fore_color.rgb = _rgb(palette["accent"])
        bar.line.fill.background()

    prs.save(str(target))
    relative = f"outputs/{target.name}"
    summary = f"{deck_title}: {len(summary_rows)} слайда, тема {theme_name}."
    preview = {
        "title": deck_title,
        "subtitle": _clip(subtitle or "", 240),
        "theme": theme_name,
        "slide_count": len(summary_rows),
        "slides": summary_rows,
        "font": FONT,
    }
    return {
        "path": relative,
        "pptx_path": relative,
        "download_url": f"/api/files/download?path={relative}",
        "kind": "pptx",
        "name": target.name,
        "bytes": target.stat().st_size,
        "slide_count": len(summary_rows),
        "slides": summary_rows,
        "summary": summary,
        "theme": theme_name,
        "preview": preview,
        "file": {"kind": "pptx", "name": target.name, "path": relative, "summary": summary, "slide_count": len(summary_rows)},
    }


def _theme_name(theme: str) -> str:
    value = (theme or "dark").strip().lower().replace("_", "-")
    aliases = {"blue": "corporate-blue", "corporate": "corporate-blue", "navy": "corporate-blue", "light": "corporate-blue"}
    value = aliases.get(value, value)
    if value not in THEMES:
        raise PresentationError("темата е dark или corporate-blue")
    return value


def _normalize_slides(slides: list[dict[str, Any]] | str | None, title: str, subtitle: str | None) -> list[dict[str, Any]]:
    raw = slides
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except json.JSONDecodeError as exc:
            raise PresentationError("слайдовете трябва да са JSON списък") from exc
    rows = raw if isinstance(raw, list) else []
    specs: list[dict[str, Any]] = []
    if not rows:
        specs.append({"type": "title", "title": title, "subtitle": subtitle or "", "notes": ""})
        return specs
    first = rows[0] if isinstance(rows[0], dict) else {}
    if str(first.get("type") or "").lower() != "title":
        specs.append({"type": "title", "title": title, "subtitle": subtitle or "", "notes": ""})
    for item in rows:
        if not isinstance(item, dict):
            raise PresentationError("всеки слайд трябва да е обект")
        specs.append(_normalize_slide(item, title))
    return specs


def _normalize_slide(item: dict[str, Any], fallback_title: str) -> dict[str, Any]:
    kind = str(item.get("type") or item.get("kind") or "bullets").strip().lower()
    aliases = {
        "cover": "title",
        "divider": "section",
        "bullet": "bullets",
        "list": "bullets",
        "compare": "comparison",
        "two-column": "comparison",
        "metrics": "kpi",
        "cards": "kpi",
        "photo": "image",
        "picture": "image",
    }
    kind = aliases.get(kind, kind)
    if kind not in SLIDE_TYPES:
        raise PresentationError(f"непознат тип слайд: {kind}")
    spec = {
        "type": kind,
        "title": _clip(item.get("title") or fallback_title, 180),
        "subtitle": _clip(item.get("subtitle") or "", 240),
        "notes": _clip(item.get("notes") or item.get("speaker_notes") or "", MAX_TEXT),
        "bullets": _string_list(item.get("bullets") or item.get("items")),
        "left_title": _clip(item.get("left_title") or item.get("leftTitle") or "Вариант А", 80),
        "right_title": _clip(item.get("right_title") or item.get("rightTitle") or "Вариант Б", 80),
        "left_bullets": _string_list(item.get("left_bullets") or item.get("left")),
        "right_bullets": _string_list(item.get("right_bullets") or item.get("right")),
        "metrics": _metrics(item.get("metrics") or item.get("kpis") or item.get("cards")),
        "headers": _string_list(item.get("headers") or item.get("columns")),
        "rows": _table_rows(item.get("rows")),
        "image_path": str(item.get("image_path") or item.get("image") or item.get("path") or "").strip(),
        "caption": _clip(item.get("caption") or "", 240),
    }
    return spec


def _title_slide(slide: Any, spec: dict[str, Any], palette: dict[str, str]) -> None:
    from pptx.util import Inches

    _box(slide, Inches(0.8), Inches(2.1), Inches(11.6), Inches(1.6), spec["title"], 40, palette["title"], bold=True)
    if spec.get("subtitle"):
        _box(slide, Inches(0.8), Inches(3.8), Inches(11.6), Inches(1.2), spec["subtitle"], 20, palette["muted"])
    _box(slide, Inches(0.8), Inches(6.6), Inches(11.6), Inches(0.4), "Onyx 7.3", 14, palette["accent"], bold=True)


def _section_slide(slide: Any, spec: dict[str, Any], palette: dict[str, str]) -> None:
    from pptx.util import Inches

    _rect(slide, Inches(0), Inches(0), Inches(0.22), Inches(7.5), palette["accent"])
    _box(slide, Inches(0.9), Inches(2.8), Inches(11.4), Inches(1.4), spec["title"], 36, palette["title"], bold=True)
    if spec.get("subtitle"):
        _box(slide, Inches(0.9), Inches(4.3), Inches(11.4), Inches(0.8), spec["subtitle"], 18, palette["muted"])


def _bullets_slide(slide: Any, spec: dict[str, Any], palette: dict[str, str]) -> None:
    from pptx.util import Inches

    _box(slide, Inches(0.7), Inches(0.35), Inches(12), Inches(0.8), spec["title"], 28, palette["title"], bold=True)
    bullets = spec.get("bullets") or [spec.get("subtitle") or ""]
    _bullets(slide, Inches(0.9), Inches(1.4), Inches(11.5), Inches(5.5), bullets, palette)


def _comparison_slide(slide: Any, spec: dict[str, Any], palette: dict[str, str]) -> None:
    from pptx.util import Inches

    _box(slide, Inches(0.7), Inches(0.35), Inches(12), Inches(0.7), spec["title"], 28, palette["title"], bold=True)
    _rect(slide, Inches(0.6), Inches(1.25), Inches(5.9), Inches(5.6), palette["card"])
    _rect(slide, Inches(6.8), Inches(1.25), Inches(5.9), Inches(5.6), palette["card"])
    _box(slide, Inches(0.85), Inches(1.4), Inches(5.4), Inches(0.55), spec["left_title"], 20, palette["accent"], bold=True)
    _box(slide, Inches(7.05), Inches(1.4), Inches(5.4), Inches(0.55), spec["right_title"], 20, palette["accent"], bold=True)
    _bullets(slide, Inches(0.9), Inches(2.1), Inches(5.3), Inches(4.4), spec.get("left_bullets") or [], palette)
    _bullets(slide, Inches(7.1), Inches(2.1), Inches(5.3), Inches(4.4), spec.get("right_bullets") or [], palette)


def _kpi_slide(slide: Any, spec: dict[str, Any], palette: dict[str, str]) -> None:
    from pptx.util import Inches

    _box(slide, Inches(0.7), Inches(0.35), Inches(12), Inches(0.7), spec["title"], 28, palette["title"], bold=True)
    metrics = spec.get("metrics") or []
    if not metrics:
        metrics = [{"label": "Показател", "value": "—", "hint": ""}]
    count = min(len(metrics), 4)
    width = 12.0 / count
    for index, metric in enumerate(metrics[:4]):
        left = 0.6 + index * width
        _rect(slide, Inches(left), Inches(1.8), Inches(width - 0.25), Inches(3.8), palette["card"])
        _box(slide, Inches(left + 0.2), Inches(2.1), Inches(width - 0.65), Inches(1.3), metric["value"], 32, palette["accent"], bold=True)
        _box(slide, Inches(left + 0.2), Inches(3.5), Inches(width - 0.65), Inches(0.7), metric["label"], 16, palette["title"], bold=True)
        if metric.get("hint"):
            _box(slide, Inches(left + 0.2), Inches(4.3), Inches(width - 0.65), Inches(0.9), metric["hint"], 13, palette["muted"])


def _table_slide(slide: Any, spec: dict[str, Any], palette: dict[str, str]) -> None:
    from pptx.oxml.ns import nsmap
    from pptx.util import Inches, Pt
    from pptx.dml.color import RGBColor

    _box(slide, Inches(0.7), Inches(0.35), Inches(12), Inches(0.7), spec["title"], 28, palette["title"], bold=True)
    headers = spec.get("headers") or []
    rows = spec.get("rows") or []
    if not headers and rows:
        headers = [f"Колона {i + 1}" for i in range(len(rows[0]))]
    if not headers:
        headers = ["Колона"]
        rows = [["—"]]
    cols = len(headers)
    table_rows = 1 + min(len(rows), 8)
    table = slide.shapes.add_table(table_rows, cols, Inches(0.7), Inches(1.3), Inches(11.9), Inches(5.4)).table
    for col, header in enumerate(headers):
        cell = table.cell(0, col)
        cell.text = header
        _style_cell(cell, palette["accent"], palette["accent_text"], bold=True)
    for row_index, row in enumerate(rows[:8], start=1):
        for col in range(cols):
            cell = table.cell(row_index, col)
            cell.text = str(row[col]) if col < len(row) else ""
            bg = palette["card"] if row_index % 2 else palette["panel"]
            _style_cell(cell, bg, palette["body"], bold=False)
    # Silence unused imports that keep table XML namespaces available on older python-pptx.
    _ = (nsmap, Pt, RGBColor)


def _image_slide(slide: Any, spec: dict[str, Any], palette: dict[str, str], settings: Settings) -> None:
    from pptx.util import Inches

    _box(slide, Inches(0.7), Inches(0.35), Inches(12), Inches(0.7), spec["title"], 28, palette["title"], bold=True)
    image_path = spec.get("image_path") or ""
    if not image_path:
        raise PresentationError("липсва image_path за слайд със снимка")
    try:
        source = resolve_inside(workspace_paths(settings)["root"], image_path)
    except DocumentError as exc:
        raise PresentationError(str(exc)) from exc
    if not source.is_file():
        raise PresentationError(f"снимката липсва: {source.name}")
    if source.suffix.lower() not in {".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"}:
        raise PresentationError("слайдът приема PNG, JPG, WEBP, GIF или BMP")
    picture_path = source
    if source.suffix.lower() == ".webp":
        picture_path = _webp_as_png(source, settings)
    slide.shapes.add_picture(str(picture_path), Inches(1.4), Inches(1.25), Inches(10.5), Inches(5.2))
    if spec.get("caption"):
        _box(slide, Inches(0.7), Inches(6.6), Inches(12), Inches(0.45), spec["caption"], 14, palette["muted"])


def _webp_as_png(source: Path, settings: Settings) -> Path:
    from PIL import Image

    outputs = workspace_paths(settings)["outputs"]
    target = resolve_inside(outputs, f".{source.stem}-pptx.png")
    with Image.open(source) as image:
        image.convert("RGBA").save(target, format="PNG")
    return target


def _paint_background(slide: Any, color: str) -> None:
    fill = slide.background.fill
    fill.solid()
    fill.fore_color.rgb = _rgb(color)


def _rect(slide: Any, left: Any, top: Any, width: Any, height: Any, color: str) -> None:
    shape = slide.shapes.add_shape(1, left, top, width, height)
    shape.fill.solid()
    shape.fill.fore_color.rgb = _rgb(color)
    shape.line.fill.background()


def _box(slide: Any, left: Any, top: Any, width: Any, height: Any, text: str, size: int, color: str, bold: bool = False) -> None:
    from pptx.enum.text import PP_ALIGN
    from pptx.util import Pt

    box = slide.shapes.add_textbox(left, top, width, height)
    frame = box.text_frame
    frame.word_wrap = True
    paragraph = frame.paragraphs[0]
    paragraph.alignment = PP_ALIGN.LEFT
    run = paragraph.add_run()
    run.text = text or ""
    _font(run, size, color, bold)
    paragraph.font.size = Pt(size)


def _bullets(slide: Any, left: Any, top: Any, width: Any, height: Any, items: list[str], palette: dict[str, str]) -> None:
    from pptx.util import Pt

    box = slide.shapes.add_textbox(left, top, width, height)
    frame = box.text_frame
    frame.word_wrap = True
    lines = items[:MAX_BULLETS] or [" "]
    for index, item in enumerate(lines):
        paragraph = frame.paragraphs[0] if index == 0 else frame.add_paragraph()
        paragraph.level = 0
        paragraph.space_after = Pt(8)
        run = paragraph.add_run()
        run.text = f"• {item}"
        _font(run, 18, palette["body"], False)


def _style_cell(cell: Any, bg: str, fg: str, bold: bool) -> None:
    from pptx.oxml.ns import qn
    from lxml import etree

    cell.fill.solid()
    cell.fill.fore_color.rgb = _rgb(bg)
    for paragraph in cell.text_frame.paragraphs:
        for run in paragraph.runs:
            _font(run, 14, fg, bold)
        if not paragraph.runs and paragraph.text:
            run = paragraph.add_run()
            run.text = paragraph.text
            _font(run, 14, fg, bold)
    tc = cell._tc
    tcPr = tc.get_or_add_tcPr()
    for border in ("lnL", "lnR", "lnT", "lnB"):
        line = etree.SubElement(tcPr, qn(f"a:{border}"), w="6350")
        solid = etree.SubElement(line, qn("a:solidFill"))
        etree.SubElement(solid, qn("a:srgbClr"), val="2A3144")


def _font(run: Any, size: int, color: str, bold: bool) -> None:
    from pptx.oxml.ns import qn
    from pptx.util import Pt

    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = _rgb(color)
    run.font.name = FONT
    rPr = run._r.get_or_add_rPr()
    for tag in ("latin", "ea", "cs"):
        node = rPr.find(qn(f"a:{tag}"))
        if node is None:
            node = rPr.makeelement(qn(f"a:{tag}"), {})
            rPr.append(node)
        node.set("typeface", FONT)


def _rgb(value: str) -> Any:
    from pptx.dml.color import RGBColor

    return RGBColor.from_string(value)


def _output_name(filename: str | None, title: str) -> str:
    if filename:
        name = Path(filename).name
        if not name or name != filename or ".." in filename:
            raise PresentationError("невалидно име на файл")
        return name if name.lower().endswith(".pptx") else f"{name}.pptx"
    slug = re.sub(r"[^\w\-]+", "-", title, flags=re.UNICODE).strip("-").lower() or "prezentaciya"
    return f"{slug[:60]}.pptx"


def _clip(value: Any, limit: int) -> str:
    text = re.sub(r"\s+", " ", str(value or "")).strip()
    return text[:limit]


def _string_list(value: Any) -> list[str]:
    if value is None:
        return []
    if isinstance(value, str):
        parts = [part.strip() for part in re.split(r"[\n;]+", value) if part.strip()]
        return [_clip(part, 240) for part in parts[:MAX_BULLETS]]
    if isinstance(value, list):
        return [_clip(item, 240) for item in value if str(item).strip()][:MAX_BULLETS]
    return [_clip(value, 240)]


def _metrics(value: Any) -> list[dict[str, str]]:
    rows = value if isinstance(value, list) else []
    metrics = []
    for item in rows[:4]:
        if isinstance(item, dict):
            metrics.append(
                {
                    "label": _clip(item.get("label") or item.get("title") or "Показател", 60),
                    "value": _clip(item.get("value") or item.get("metric") or "—", 40),
                    "hint": _clip(item.get("hint") or item.get("note") or "", 80),
                }
            )
        else:
            metrics.append({"label": "Показател", "value": _clip(item, 40), "hint": ""})
    return metrics


def _table_rows(value: Any) -> list[list[str]]:
    rows = value if isinstance(value, list) else []
    cleaned = []
    for row in rows[:12]:
        if isinstance(row, list):
            cleaned.append([_clip(cell, 80) for cell in row[:8]])
        else:
            cleaned.append([_clip(row, 80)])
    return cleaned
