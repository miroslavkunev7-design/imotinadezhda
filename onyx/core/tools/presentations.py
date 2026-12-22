"""PowerPoint decks: every slide has text that fits, long lists and tables go on to a next slide, photos keep their shape."""

from __future__ import annotations

import io
import json
import re
from copy import deepcopy
from functools import lru_cache
from pathlib import Path
from typing import Any

from core.config import Settings
from core.tools.doc_blocks import open_pptx, small_image
from core.tools.doc_io import FONT_REGULAR, OFFICE_FONT, DocumentError, named, new_file, resolve_inside, source_file, workspace_paths, written
from core.tools.doc_sheet import heading_row

FONT = OFFICE_FONT
MAX_SLIDES = 40
# С продълженията на дългите списъци и таблици.
MAX_WITH_NEXT = 90
MAX_TEXT = 2000
MAX_COLUMNS = 10
SIZES = (24, 20, 18, 16, 14)
CELL_SIZES = (14, 12)
# Най-малката височина на ред в таблица, в инчове.
ROW = 0.34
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


class PresentationError(DocumentError):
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
    from pptx.util import Inches

    theme_name = _theme_name(theme)
    deck_title = _clip(title or "Презентация", 180)
    given = _normalize_slides(slides, deck_title, subtitle)
    if len(given) > MAX_SLIDES:
        raise PresentationError(f"най-много {MAX_SLIDES} слайда")
    specs = [part for spec in given for part in _spread(spec)]
    if len(specs) > MAX_WITH_NEXT:
        raise PresentationError(f"текстът стига за {len(specs)} слайда. Раздели го на две презентации")
    name = _output_name(filename, deck_title)

    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)
    prs.core_properties.title = deck_title
    prs.core_properties.author = _clip(author or "Onyx 7.3", 80)
    prs.core_properties.subject = deck_title
    prs.core_properties.keywords = f"onyx:{theme_name}"
    for spec in specs:
        _build(prs, spec, THEMES[theme_name], settings)
    with new_file(workspace_paths(settings)["outputs"], name) as target:
        prs.save(str(target))

    rows = [{"index": index, "type": spec["type"], "title": spec["title"], "notes": bool(spec["notes"])} for index, spec in enumerate(specs, start=1)]
    more = len(specs) - len(given)
    summary = f"{deck_title}: {slides_word(len(specs))}." + (f" Дългото съдържание продължава на {slides_word(more)} повече." if more else "")
    result = written(settings, target, summary)
    result["file"]["slide_count"] = len(specs)
    return {
        **result,
        "pptx_path": result["path"],
        "slide_count": len(specs),
        "slides": rows,
        "theme": theme_name,
        "preview": {"title": deck_title, "subtitle": _clip(subtitle or "", 240), "theme": theme_name, "slide_count": len(specs), "slides": rows, "font": FONT},
    }


def slides_word(count: int) -> str:
    return "1 слайд" if count == 1 else f"{count} слайда"


def _theme_name(theme: str) -> str:
    value = (theme or "dark").strip().lower().replace("_", "-")
    aliases = {
        "blue": "corporate-blue", "corporate": "corporate-blue", "navy": "corporate-blue", "light": "corporate-blue",
        "синя": "corporate-blue", "светла": "corporate-blue", "бяла": "corporate-blue", "тъмна": "dark", "черна": "dark",
    }
    value = aliases.get(value, value)
    if value not in THEMES:
        raise PresentationError("темата е тъмна или светла")
    return value


# --------------------------------------------------------------------------- what a slide may carry

_KNOWN = {
    "type", "kind", "layout", "title", "heading", "name", "subtitle", "notes", "speaker_notes", "bullets", "items", "content", "text", "body", "points", "description", "paragraphs",
    "left_title", "lefttitle", "right_title", "righttitle", "left_bullets", "right_bullets", "left", "right", "metrics", "kpis", "cards", "headers", "columns", "rows", "table",
    "image_path", "image", "path", "photo", "caption", "index", "number", "slide", "id",
}
_KINDS = {
    "cover": "title", "divider": "section", "bullet": "bullets", "list": "bullets", "text": "bullets", "content": "bullets", "compare": "comparison", "two-column": "comparison",
    "two_column": "comparison", "metrics": "kpi", "numbers": "kpi", "cards": "kpi", "photo": "image", "picture": "image",
}


def _normalize_slides(slides: list[dict[str, Any]] | str | None, title: str, subtitle: str | None) -> list[dict[str, Any]]:
    raw = slides
    if isinstance(raw, str) and raw.strip():
        try:
            raw = json.loads(raw)
        except json.JSONDecodeError as exc:
            raise PresentationError("не разбрах слайдовете. Дай списък, в който всеки има заглавие и текст") from exc
    if isinstance(raw, dict):
        raw = raw.get("slides") if isinstance(raw.get("slides"), list) else [raw]
    rows = raw if isinstance(raw, list) else []
    cover = {"type": "title", "title": title, "subtitle": subtitle or ""}
    if not rows:
        return [_normalize_slide(cover, title, 1)]
    first = rows[0] if isinstance(rows[0], dict) else {}
    kind = str(first.get("type") or "").lower()
    if _KINDS.get(kind, kind) != "title":
        rows = [cover, *rows]
    return [_normalize_slide(item, title, number) for number, item in enumerate(rows, start=1)]


def _normalize_slide(item: Any, fallback_title: str, number: int = 1) -> dict[str, Any]:
    """One slide in one shape, whatever names the model gave to its fields. Text that is not recognised is an error."""
    if isinstance(item, str) and item.strip():
        head, _mark, rest = item.partition("\n")
        item = {"title": head, "bullets": rest} if rest.strip() else {"type": "section", "title": head}
    if not isinstance(item, dict):
        raise PresentationError(f"слайд {number} няма заглавие и текст")
    item = {str(key).strip().lower(): value for key, value in item.items()}
    table = item.get("table") if isinstance(item.get("table"), dict) else {}
    rows = item.get("rows") or table.get("rows") or (item.get("table") if isinstance(item.get("table"), list) else None)
    headers = _strings(item.get("headers") or item.get("columns") or table.get("headers") or table.get("columns"))
    bullets = [text for key in ("bullets", "items", "points", "content", "text", "body", "description", "paragraphs") for text in _strings(item.get(key))]
    picture = item.get("image_path") or item.get("image") or item.get("photo") or item.get("path")
    spec = {
        "type": str(item.get("type") or item.get("kind") or "").strip().lower(),
        "title": _clip(item.get("title") or item.get("heading") or item.get("name") or fallback_title, 180),
        "subtitle": _clip(item.get("subtitle") or "", 240),
        "notes": str(item.get("notes") or item.get("speaker_notes") or "").strip()[:MAX_TEXT],
        "bullets": list(dict.fromkeys(bullets)),
        "left_title": _clip(item.get("left_title") or item.get("lefttitle") or "", 80),
        "right_title": _clip(item.get("right_title") or item.get("righttitle") or "", 80),
        "left_bullets": _strings(item.get("left_bullets") or item.get("left")),
        "right_bullets": _strings(item.get("right_bullets") or item.get("right")),
        "metrics": _metrics(item.get("metrics") or item.get("kpis") or item.get("cards")),
        "headers": headers,
        "rows": _table_rows(rows),
        "image_path": str(picture or "").strip() if isinstance(picture, str) else "",
        "caption": _clip(item.get("caption") or "", 240),
    }
    spec["type"] = _kind(spec, number)
    unknown = [key for key, value in item.items() if key not in _KNOWN and value not in (None, "", [], {})]
    if unknown and not _has_content(spec):
        raise PresentationError(f"слайд {number} „{spec['title']}“ остава празен: не познавам {', '.join(unknown)}. Дай текста като bullets")
    if spec["type"] == "bullets" and not _has_content(spec):
        # Слайд само със заглавие е разделител, а не празен списък.
        spec["type"] = "section"
    if spec["type"] in {"kpi", "table", "comparison", "image"} and not _has_content(spec):
        raise PresentationError(f"слайд {number} „{spec['title']}“ няма съдържание: " + {"kpi": "липсват показателите", "table": "липсват редовете", "comparison": "липсват двете страни", "image": "липсва снимката"}[spec["type"]])
    return spec


def _kind(spec: dict[str, Any], number: int) -> str:
    kind = _KINDS.get(spec["type"], spec["type"])
    if kind and kind not in SLIDE_TYPES:
        raise PresentationError(f"слайд {number}: няма вид „{kind}“. Може: {', '.join(SLIDE_TYPES)}")
    # Данните решават вида, когато моделът е сгрешил или пропуснал името му.
    if kind in {"", "bullets"}:
        kind = "table" if spec["rows"] else "kpi" if spec["metrics"] else "comparison" if spec["left_bullets"] or spec["right_bullets"] else "image" if spec["image_path"] else "bullets"
    has = {"table": spec["rows"], "kpi": spec["metrics"], "comparison": spec["left_bullets"] or spec["right_bullets"], "image": spec["image_path"]}
    return "bullets" if kind in has and not has[kind] and spec["bullets"] else kind


def _has_content(spec: dict[str, Any]) -> bool:
    kind = spec["type"]
    needed = {"kpi": "metrics", "table": "rows", "image": "image_path"}.get(kind)
    if kind == "comparison":
        return bool(spec["left_bullets"] or spec["right_bullets"])
    return bool(spec[needed]) if needed else kind in {"title", "section"} or bool(spec["bullets"] or spec["subtitle"])


def _strings(value: Any) -> list[str]:
    """Bullets from a list, a text with lines, or a list of {title, text}. Nothing is cut."""
    if value is None:
        return []
    if isinstance(value, dict):
        value = [f"{key}: {item}" for key, item in value.items() if isinstance(item, (str, int, float))]
    parts = value if isinstance(value, list) else re.split(r"\n+", str(value))
    found = []
    for part in parts:
        if isinstance(part, dict):
            head = part.get("title") or part.get("label") or part.get("heading") or part.get("name") or ""
            text = part.get("text") or part.get("value") or part.get("description") or part.get("content") or ""
            part = ": ".join(str(item) for item in (head, text) if item)
        text = re.sub(r"\s+", " ", re.sub(r"\*\*|__", "", str(part))).strip()
        text = re.sub(r"^(?:[•▪◦*–—-]\s+)", "", text)
        if text:
            found.append(text)
    return found


def _metrics(value: Any) -> list[dict[str, str]]:
    if isinstance(value, dict):
        value = [{"label": key, "value": item} for key, item in value.items()]
    metrics = []
    for item in value if isinstance(value, list) else []:
        if isinstance(item, dict):
            number = item.get("value") if item.get("value") not in (None, "") else item.get("metric") or item.get("number")
            if number in (None, ""):
                continue
            metrics.append({"label": _clip(item.get("label") or item.get("title") or item.get("name") or "", 80), "value": _clip(number, 60), "hint": _clip(item.get("hint") or item.get("note") or item.get("description") or "", 160)})
        elif str(item).strip():
            label, mark, number = str(item).partition(":")
            metrics.append({"label": _clip(label, 80), "value": _clip(number, 60), "hint": ""} if mark and number.strip() else {"label": "", "value": _clip(item, 60), "hint": ""})
    return metrics


def _table_rows(value: Any) -> list[list[str]]:
    rows = value if isinstance(value, list) else []
    if rows and all(isinstance(row, dict) for row in rows):
        head = list(dict.fromkeys(key for row in rows for key in row))
        rows = [head, *[[row.get(key, "") for key in head] for row in rows]]
    cleaned = [[re.sub(r"\s+", " ", "" if cell is None else str(cell)).strip() for cell in row] if isinstance(row, (list, tuple)) else [_clip(row, 400)] for row in rows]
    if any(len(row) > MAX_COLUMNS for row in cleaned):
        raise PresentationError(f"таблицата има над {MAX_COLUMNS} колони и не се чете на слайд. Избери по-важните")
    return [row for row in cleaned if any(row)]


def _clip(value: Any, limit: int) -> str:
    text = re.sub(r"\s+", " ", str(value or "")).strip()
    return text if len(text) <= limit else f"{text[: limit - 1].rstrip()}…"


def _output_name(filename: str | None, title: str) -> str:
    slug = re.sub(r"[^\w\-]+", "-", title, flags=re.UNICODE).strip("-").lower() or "презентация"
    try:
        return named(filename, slug[:60], ".pptx")
    except DocumentError as exc:
        raise PresentationError(str(exc)) from exc


# --------------------------------------------------------------------------- how much fits


@lru_cache(maxsize=16)
def _measure(size: int) -> Any:
    from PIL import ImageFont

    # Мери се с DejaVu, който е по-широк от Arial: каквото се побира тук, се побира и на слайда.
    return ImageFont.truetype(str(FONT_REGULAR), size * 4)


def _line_count(text: str, size: int, width: float) -> int:
    """Lines the text takes in ``width`` inches."""
    font, room = _measure(size), width * 72 * 4
    lines, line = 1, ""
    for word in text.split(" "):
        trial = f"{line} {word}".strip()
        if font.getlength(trial) <= room:
            line = trial
            continue
        lines += bool(line)
        line = word
        while font.getlength(line) > room and len(line) > 1:
            fit = max(1, int(len(line) * room / font.getlength(line)))
            line, lines = line[fit:], lines + 1
    return lines


def _tall(texts: list[str], size: int, width: float) -> float:
    """Height in inches of paragraphs one under another."""
    return sum(_line_count(text, size, width) * size * 1.22 + 7 for text in texts) / 72


def _fit(texts: list[str], width: float, height: float, sizes: tuple[int, ...] = SIZES) -> int:
    """The largest size at which everything fits, or 0."""
    return next((size for size in sizes if _tall(texts, size, width) <= height), 0)


def _portions(texts: list[str], width: float, height: float) -> list[list[str]]:
    """The list in parts that each fit on a slide. One very long paragraph is cut between sentences."""
    if _fit(texts, width, height):
        return [texts]
    size = SIZES[-2]
    pieces: list[str] = []
    for text in texts:
        if _tall([text], size, width) <= height * 0.9:
            pieces.append(text)
            continue
        line = ""
        for bit in re.split(r"(?<=[.!?;])\s+", text):
            words = bit.split(" ")
            for part in [bit] if _tall([bit], size, width) <= height * 0.9 else [" ".join(words[at : at + 60]) for at in range(0, len(words), 60)]:
                if line and _tall([f"{line} {part}"], size, width) > height * 0.9:
                    pieces.append(line)
                    line = ""
                line = f"{line} {part}".strip()
        pieces += [line] if line else []
    parts: list[list[str]] = [[]]
    for piece in pieces:
        if parts[-1] and _tall([*parts[-1], piece], size, width) > height:
            parts.append([])
        parts[-1].append(piece)
    # Един самотен ред на последния слайд изглежда като грешка: взема си компания от предишния.
    if len(parts) > 1 and len(parts[-1]) == 1 and len(parts[-2]) > 2:
        parts[-1].insert(0, parts[-2].pop())
    return parts


_BODY = (11.5, 5.4)
_SIDE = (5.3, 4.4)
_BESIDE = (5.6, 5.0)


def _spread(spec: dict[str, Any]) -> list[dict[str, Any]]:
    """The slide, and as many more after it as its content needs. Their titles say „Заглавие (2)“."""
    kind = spec["type"]
    if kind == "bullets":
        parts = _portions(spec["bullets"] or [spec["subtitle"]], *_BODY)
        # Продължението е със същите букви като началото.
        size = min(_fit(part, *_BODY) or SIZES[-1] for part in parts)
        changes = [{"bullets": part, "size": size} for part in parts]
    elif kind == "comparison":
        left, right = _portions(spec["left_bullets"], *_SIDE), _portions(spec["right_bullets"], *_SIDE)
        changes = [{"left_bullets": left[at] if at < len(left) else [], "right_bullets": right[at] if at < len(right) else []} for at in range(max(len(left), len(right)))]
    elif kind == "kpi":
        metrics = spec["metrics"]
        step = 4 if len(metrics) % 4 != 1 or len(metrics) < 5 else 3
        changes = [{"metrics": metrics[at : at + step]} for at in range(0, len(metrics), step)]
    elif kind == "table":
        changes = _table_parts(spec)
    elif kind == "image" and spec["bullets"]:
        parts = _portions(spec["bullets"], *_BESIDE)
        changes = [{"bullets": parts[0]}] + [{"type": "bullets", "bullets": part, "size": 18} for part in parts[1:]]
    else:
        return [spec]
    return [{**spec, **change, "title": spec["title"] if index == 1 else f"{spec['title']} ({index})", "notes": spec["notes"] if index == 1 else ""} for index, change in enumerate(changes, start=1)]


def _table_parts(spec: dict[str, Any]) -> list[dict[str, Any]]:
    headers, rows = spec["headers"], spec["rows"]
    if not headers and heading_row(rows[:1]) == 0 and len(rows) > 1:
        headers, rows = rows[0], rows[1:]
    columns = max(len(row) for row in [headers, *rows])
    widths = _column_widths([headers, *rows], columns)

    def tall(row: list[str], size: int) -> float:
        lines = max(_line_count(cell, size, width - 0.22) for cell, width in zip(row, widths, strict=False)) if row else 0
        return max(ROW, (lines * size * 1.22 + 9) / 72)

    room = 5.6
    size = next((size for size in CELL_SIZES if tall(headers, size) + sum(tall(row, size) for row in rows) <= room), CELL_SIZES[-1])
    parts: list[list[list[str]]] = [[]]
    used = tall(headers, size)
    for row in rows:
        high = tall(row, size)
        if parts[-1] and used + high > room:
            parts.append([])
            used = tall(headers, size)
        parts[-1].append(row)
        used += high
    return [{"headers": headers, "rows": part, "widths": widths, "size": size} for part in parts]


def _column_widths(rows: list[list[str]], columns: int) -> list[float]:
    longest = [min(max([len(row[at]) for row in rows if at < len(row)] or [1]), 45) for at in range(columns)]
    longest = [max(length, 6) for length in longest]
    return [11.9 * length / sum(longest) for length in longest]


# --------------------------------------------------------------------------- drawing


def _build(prs: Any, spec: dict[str, Any], palette: dict[str, str], settings: Settings) -> Any:
    from pptx.util import Emu, Inches

    kind = spec["type"]
    slide = prs.slides.add_slide(prs.slide_layouts[1 if kind == "bullets" else 0 if kind == "title" and spec["subtitle"] else 5])
    fill = slide.background.fill
    fill.solid()
    fill.fore_color.rgb = _rgb(palette["bg"])
    {"title": _title_slide, "section": _section_slide, "comparison": _comparison_slide, "kpi": _kpi_slide, "table": _table_slide}.get(kind, _bullets_slide)(slide, spec, palette) if kind != "image" else _image_slide(slide, spec, palette, settings)
    # A thin accent bar keeps the deck recognisable even as a thumbnail.
    bar = _rect(slide, Emu(0), Emu(0), Inches(13.333), Inches(0.08), palette["accent"])
    bar.name = "Лента"
    if spec["notes"]:
        slide.notes_slide.notes_text_frame.text = spec["notes"]
    return slide


def _heading(slide: Any, text: str, palette: dict[str, str], place: tuple[float, float, float, float] = (0.7, 0.35, 12.0, 0.85), size: int = 28) -> None:
    """The title goes in the title place of the slide, so the outline and a screen reader can find it."""
    from pptx.enum.text import MSO_ANCHOR

    left, top, width, height = place
    while size > 18 and _line_count(text, size, width - 0.3) * size * 1.2 / 72 > height:
        size -= 2
    _fill(slide.shapes.title, place, [text], size, palette["title"], bold=True)
    slide.shapes.title.text_frame.vertical_anchor = MSO_ANCHOR.MIDDLE


def _fill(shape: Any, place: tuple[float, float, float, float], texts: list[str], size: int, color: str, bold: bool = False, bullets: bool = False) -> None:
    from pptx.enum.text import MSO_AUTO_SIZE, PP_ALIGN
    from pptx.oxml.ns import qn
    from pptx.util import Inches, Pt

    shape.left, shape.top, shape.width, shape.height = (Inches(value) for value in place)
    frame = shape.text_frame
    frame.word_wrap = True
    frame.auto_size = MSO_AUTO_SIZE.NONE
    for index, text in enumerate(texts):
        paragraph = frame.paragraphs[0] if index == 0 else frame.add_paragraph()
        paragraph.alignment = PP_ALIGN.LEFT
        if bullets:
            paragraph.space_before, paragraph.space_after = Pt(0), Pt(7)
            settings = paragraph._p.get_or_add_pPr()
            settings.set("marL", "285750")
            settings.set("indent", "-285750")
            for tag, attributes in (("a:buFont", {"typeface": FONT}), ("a:buChar", {"char": "•"})):
                node = settings.makeelement(qn(tag), attributes)
                settings.append(node)
        run = paragraph.add_run()
        run.text = text
        _font(run, size, color, bold)


def _title_slide(slide: Any, spec: dict[str, Any], palette: dict[str, str]) -> None:
    _heading(slide, spec["title"], palette, (0.8, 2.0, 11.6, 1.8), 40)
    if spec["subtitle"]:
        _fill(slide.placeholders[1], (0.8, 3.9, 11.6, 1.3), [spec["subtitle"]], 20, palette["muted"])
    _box(slide, (0.8, 6.6, 11.6, 0.45), "Onyx 7.3", 14, palette["accent"], bold=True)


def _section_slide(slide: Any, spec: dict[str, Any], palette: dict[str, str]) -> None:
    from pptx.util import Inches

    _rect(slide, Inches(0), Inches(0), Inches(0.22), Inches(7.5), palette["accent"])
    _heading(slide, spec["title"], palette, (0.9, 2.6, 11.4, 1.6), 36)
    if spec["subtitle"]:
        _box(slide, (0.9, 4.3, 11.4, 1.2), spec["subtitle"], 18, palette["muted"])


def _bullets_slide(slide: Any, spec: dict[str, Any], palette: dict[str, str]) -> None:
    _heading(slide, spec["title"], palette)
    size = spec.get("size") or _fit(spec["bullets"], *_BODY) or SIZES[-1]
    _fill(slide.placeholders[1], (0.8, 1.45, 11.8, 5.6), spec["bullets"], size, palette["body"], bullets=True)


def _comparison_slide(slide: Any, spec: dict[str, Any], palette: dict[str, str]) -> None:
    from pptx.util import Inches

    _heading(slide, spec["title"], palette)
    size = min(_fit(spec["left_bullets"], *_SIDE) or 14, _fit(spec["right_bullets"], *_SIDE) or 14)
    for left, name in ((0.6, "left"), (6.8, "right")):
        _rect(slide, Inches(left), Inches(1.35), Inches(5.9), Inches(5.6), palette["card"])
        if spec[f"{name}_title"]:
            _box(slide, (left + 0.2, 1.45, 5.5, 0.6), spec[f"{name}_title"], 20, palette["accent"], bold=True)
        if spec[f"{name}_bullets"]:
            shape = slide.shapes.add_textbox(0, 0, 0, 0)
            _fill(shape, (left + 0.2, 2.15, 5.5, 4.6), spec[f"{name}_bullets"], size, palette["body"], bullets=True)


def _kpi_slide(slide: Any, spec: dict[str, Any], palette: dict[str, str]) -> None:
    from pptx.util import Inches

    _heading(slide, spec["title"], palette)
    metrics = spec["metrics"]
    width = 12.0 / len(metrics)
    inside = width - 0.65
    size = min(_fit([metric["value"]], inside - 0.2, 1.3, (32, 28, 24, 20, 16)) or 14 for metric in metrics)
    for index, metric in enumerate(metrics):
        left = 0.6 + index * width
        _rect(slide, Inches(left), Inches(1.8), Inches(width - 0.25), Inches(3.9), palette["card"])
        _box(slide, (left + 0.2, 2.0, inside, 1.4), metric["value"], size, palette["accent"], bold=True, low=True)
        if metric["label"]:
            _box(slide, (left + 0.2, 3.45, inside, 0.9), metric["label"], _fit([metric["label"]], inside - 0.2, 0.8, (16, 14)) or 12, palette["title"], bold=True)
        if metric["hint"]:
            _box(slide, (left + 0.2, 4.35, inside, 1.2), metric["hint"], _fit([metric["hint"]], inside - 0.2, 1.1, (13, 12)) or 11, palette["muted"])


def _table_slide(slide: Any, spec: dict[str, Any], palette: dict[str, str]) -> None:
    from pptx.util import Inches

    from core.tools.doc_io import as_number

    _heading(slide, spec["title"], palette)
    rows = [spec["headers"], *spec["rows"]] if spec["headers"] else spec["rows"]
    columns = len(spec["widths"])
    grid = slide.shapes.add_table(len(rows), columns, Inches(0.7), Inches(1.35), Inches(11.9), Inches(ROW * len(rows))).table
    for column, width in enumerate(spec["widths"]):
        grid.columns[column].width = Inches(width)
    for index, row in enumerate(rows):
        head = bool(spec["headers"]) and index == 0
        for column in range(columns):
            cell = grid.cell(index, column)
            cell.text = row[column] if column < len(row) else ""
            colors = (palette["accent"], palette["accent_text"]) if head else (palette["card"] if index % 2 else palette["panel"], palette["body"])
            _style_cell(cell, *colors, bold=head, size=spec["size"], right=not head and as_number(cell.text) is not None)


def _image_slide(slide: Any, spec: dict[str, Any], palette: dict[str, str], settings: Settings) -> None:
    """The photo keeps its shape: it is scaled into its place and centred. With text it stands on the left."""
    from pptx.util import Inches

    _heading(slide, spec["title"], palette)
    try:
        source = source_file(settings, spec["image_path"])
        data, wide, high = small_image(source.read_bytes(), side=2000)
    except DocumentError as exc:
        raise PresentationError(str(exc)) from exc
    left, top, width, height = (0.7, 1.35, 6.0, 5.6 if not spec["caption"] else 5.1) if spec["bullets"] else (0.7, 1.35, 11.9, 5.6 if not spec["caption"] else 5.1)
    scale = min(width / wide, height / high)
    size = (wide * scale, high * scale)
    picture = slide.shapes.add_picture(io.BytesIO(data), Inches(left + (width - size[0]) / 2), Inches(top + (height - size[1]) / 2), Inches(size[0]), Inches(size[1]))
    picture._element.nvPicPr.cNvPr.set("descr", spec["caption"] or spec["title"])
    if spec["bullets"]:
        shape = slide.shapes.add_textbox(0, 0, 0, 0)
        _fill(shape, (6.9, 1.35, 5.8, 5.2), spec["bullets"], _fit(spec["bullets"], *_BESIDE) or 14, palette["body"], bullets=True)
    if spec["caption"]:
        _box(slide, (0.7, 6.6, 12.0, 0.5), spec["caption"], 14, palette["muted"])


def _rect(slide: Any, left: Any, top: Any, width: Any, height: Any, color: str) -> Any:
    shape = slide.shapes.add_shape(1, left, top, width, height)
    shape.fill.solid()
    shape.fill.fore_color.rgb = _rgb(color)
    shape.line.fill.background()
    shape.shadow.inherit = False
    return shape


def _box(slide: Any, place: tuple[float, float, float, float], text: str, size: int, color: str, bold: bool = False, low: bool = False) -> None:
    from pptx.enum.text import MSO_ANCHOR

    shape = slide.shapes.add_textbox(0, 0, 0, 0)
    _fill(shape, place, [text], size, color, bold)
    if low:
        shape.text_frame.vertical_anchor = MSO_ANCHOR.BOTTOM


def _style_cell(cell: Any, bg: str, fg: str, bold: bool, size: int = 14, right: bool = False) -> None:
    from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
    from pptx.util import Pt

    cell.fill.solid()
    cell.fill.fore_color.rgb = _rgb(bg)
    cell.vertical_anchor = MSO_ANCHOR.MIDDLE
    cell.margin_top = cell.margin_bottom = Pt(4)
    for paragraph in cell.text_frame.paragraphs:
        paragraph.alignment = PP_ALIGN.RIGHT if right else PP_ALIGN.LEFT
        for run in paragraph.runs:
            _font(run, size, fg, bold)


def _font(run: Any, size: int, color: str, bold: bool) -> None:
    from pptx.oxml.ns import qn
    from pptx.util import Pt

    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = _rgb(color)
    run.font.name = FONT
    properties = run._r.get_or_add_rPr()
    for tag in ("ea", "cs"):
        node = properties.makeelement(qn(f"a:{tag}"), {"typeface": FONT})
        properties.append(node)


def _rgb(value: str) -> Any:
    from pptx.dml.color import RGBColor

    return RGBColor.from_string(value)


# --------------------------------------------------------------------------- changing a deck


def change_presentation(settings: Settings, source: Path, target: Path, action: str, args: dict[str, Any]) -> dict[str, Any]:
    """Change, add, delete or move a slide. The other slides stay as they are."""
    prs = open_pptx(source)
    total = len(prs.slides)
    if action == "replace":
        note = _replace(prs, str(args.get("find") or ""), str(args.get("replace") or ""))
    elif action in {"set_slide", "add_slide"}:
        note = _put_slide(settings, prs, action, args, total)
    elif action == "delete_slide":
        index = _slide_number(args, total)
        if total == 1:
            raise PresentationError("това е единственият слайд")
        _drop(prs, index)
        note = f"слайд {index} е изтрит, остават {total - 1}"
    elif action == "move_slide":
        index, to = _slide_number(args, total), _slide_number({"index": args.get("to") or args.get("position")}, total)
        ids = prs.slides._sldIdLst
        moved = ids[index - 1]
        ids.remove(moved)
        ids.insert(to - 1, moved)
        note = f"слайд {index} вече е {to}"
    else:
        raise PresentationError("в презентация мога: смяна, добавяне, триене и местене на слайд и замяна на текст")
    prs.save(str(target))
    return {"summary": note, "slide_count": len(prs.slides)}


def _slide_number(args: dict[str, Any], total: int) -> int:
    given = args.get("index") or args.get("slide_number") or args.get("page")
    text = str(given or "").strip().lower()
    number = total if text.startswith("последн") else int(text) if text.isdigit() else 0
    if not 1 <= number <= total:
        raise PresentationError(f"кажи кой слайд, от 1 до {total}")
    return number


def _drop(prs: Any, index: int) -> None:
    ids = prs.slides._sldIdLst
    prs.part.drop_rel(ids[index - 1].rId)
    ids.remove(ids[index - 1])


def _put_slide(settings: Settings, prs: Any, action: str, args: dict[str, Any], total: int) -> str:
    given = args.get("slide") if isinstance(args.get("slide"), dict) else {key: value for key, value in args.items() if key in _KNOWN - {"index", "number", "slide", "id", "path", "kind"} and value not in (None, "")}
    if not given:
        raise PresentationError("кажи какво да пише на слайда")
    if action == "set_slide":
        index = _slide_number(args, total)
        slide = prs.slides[index - 1]
        if set(given) <= {"title", "bullets", "content", "text", "body", "points", "notes"} and _set_texts(slide, given):
            return f"слайд {index} е сменен"
        old = slide.shapes.title.text_frame.text if slide.shapes.title is not None else ""
        given = {"title": old, **given}
    else:
        index = _slide_number(args, total + 1) if args.get("index") else total + 1
    parts = _spread(_normalize_slide(given, "Слайд", index))
    for offset, spec in enumerate(parts):
        _build_like(prs, spec, settings)
        ids = prs.slides._sldIdLst
        moved = ids[-1]
        ids.remove(moved)
        ids.insert(index - 1 + offset, moved)
    if action == "set_slide":
        _drop(prs, index + len(parts))
        return f"слайд {index} е направен наново"
    return f"добавен е слайд {index}" if len(parts) == 1 else f"добавени са {len(parts)} слайда от {index} нататък"


def _build_like(prs: Any, spec: dict[str, Any], settings: Settings) -> None:
    """In the look of the deck: our own theme, or the closest of the two by the brightness of a stranger's slide."""
    from pptx.util import Inches

    match = re.search(r"onyx:([\w-]+)", prs.core_properties.keywords or "")
    theme = match[1] if match and match[1] in THEMES else "corporate-blue"
    slide = _build(prs, spec, THEMES[theme], settings)
    scale = prs.slide_width / Inches(13.333)
    if abs(scale - 1) > 0.01:
        for shape in slide.shapes:
            shape.left, shape.width = int(shape.left * scale), int(shape.width * scale)


def _set_texts(slide: Any, given: dict[str, Any]) -> bool:
    """Put new words in the shapes that are there, in their own font. False when the slide has no such place."""
    title, notes = given.get("title"), given.get("notes")
    bullets = [text for key in ("bullets", "content", "text", "body", "points") for text in _strings(given.get(key))]
    texts = [shape for shape in slide.shapes if shape.has_text_frame and shape != slide.shapes.title and shape.text_frame.text.strip()]
    body = next((shape for shape in slide.placeholders if shape.placeholder_format.idx == 1), None) or max(texts, key=lambda shape: len(shape.text_frame.text), default=None)
    if (title and slide.shapes.title is None) or (bullets and body is None):
        return False
    if bullets and body is not None and not _fit(bullets, body.width / 914400 - 0.3, body.height / 914400, (14,)):
        return False
    if title:
        _rewrite(slide.shapes.title.text_frame, [_clip(title, 180)])
    if bullets:
        _rewrite(body.text_frame, bullets)
        size = _fit(bullets, body.width / 914400 - 0.3, body.height / 914400) or 14
        from pptx.util import Pt

        for paragraph in body.text_frame.paragraphs:
            for run in paragraph.runs:
                run.font.size = Pt(min(size, int(run.font.size.pt)) if run.font.size else size)
    if notes:
        slide.notes_slide.notes_text_frame.text = str(notes)[:MAX_TEXT]
    return True


def _rewrite(frame: Any, texts: list[str]) -> None:
    pattern = deepcopy(next((item for item in frame.paragraphs if item.runs), frame.paragraphs[0])._p)
    for paragraph in list(frame.paragraphs)[1:]:
        paragraph._p.getparent().remove(paragraph._p)
    for index, text in enumerate(texts):
        if index:
            frame._txBody.append(deepcopy(pattern))
        elif frame.paragraphs[0]._p is not pattern:
            frame._txBody.replace(frame.paragraphs[0]._p, deepcopy(pattern))
        paragraph = frame.paragraphs[-1]
        for run in list(paragraph.runs)[1:]:
            run._r.getparent().remove(run._r)
        (paragraph.runs[0] if paragraph.runs else paragraph.add_run()).text = text


def _replace(prs: Any, find: str, new: str) -> str:
    from core.tools.doc_blocks import _shapes

    if not find:
        raise PresentationError("липсва текст за търсене")
    count = 0
    for slide in prs.slides:
        frames = [shape.text_frame for shape in _shapes(slide.shapes) if shape.has_text_frame]
        frames += [cell.text_frame for shape in _shapes(slide.shapes) if getattr(shape, "has_table", False) and shape.has_table for row in shape.table.rows for cell in row.cells]
        frames += [slide.notes_slide.notes_text_frame] if slide.has_notes_slide and slide.notes_slide.notes_text_frame else []
        for paragraph in (item for frame in frames for item in frame.paragraphs):
            joined = "".join(run.text for run in paragraph.runs)
            found = joined.count(find)
            if not found:
                continue
            count += found
            if any(find in run.text for run in paragraph.runs) and sum(run.text.count(find) for run in paragraph.runs) == found:
                for run in paragraph.runs:
                    run.text = run.text.replace(find, new)
            else:
                paragraph.runs[0].text = joined.replace(find, new)
                for run in paragraph.runs[1:]:
                    run.text = ""
    if not count:
        raise PresentationError(f"„{find}“ го няма в презентацията")
    return f"сменени са {count} места" if count > 1 else "сменено е 1 място"


__all__ = ["PresentationError", "change_presentation", "generate_presentation", "resolve_inside"]
