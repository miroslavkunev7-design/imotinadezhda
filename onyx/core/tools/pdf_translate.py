"""A translated document as a clean corporate PDF, and the letterhead of the agency when it is asked for.

The rules of the owner: „Превод от <език> на български език“ stands only on the first page, in a full-width blue
banner, right before the translation; a multi-page original is marked „— Оригинал, стр. N —“; the translator
declaration stands only at the end of the last page; only the translated pages are in the file; the letterhead of
„Тина 96“ comes only with the words „сложи шапка“.
"""

from __future__ import annotations

import asyncio
import html
import json
import re
from collections.abc import Awaitable, Callable, Sequence
from pathlib import Path
from typing import Any

from core import progress
from core.config import Settings
from core.glossary import Term
from core.tools.document_blocks import Block, BlockError, Pages, read_blocks
from core.tools.documents import DocumentError, resolve_inside, workspace_paths
from core.tools.languages import UNKNOWN, LanguageError, detect_language, name_bg, name_en, normalize_lang, source_or_auto
from core.tools.translator import (
    TranslationError,
    Translator,
    make_brief,
    plan_pieces,
    problems_note,
    store_for,
    translation_model,
)

GLOBE_SVG = """
<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
  <circle cx="14" cy="14" r="12" fill="none" stroke="#164C86" stroke-width="1.6"/>
  <ellipse cx="14" cy="14" rx="6" ry="12" fill="none" stroke="#164C86" stroke-width="1.2"/>
  <path d="M2 14h24M4.5 8h19M4.5 20h19" fill="none" stroke="#164C86" stroke-width="1.2"/>
</svg>
"""


class PdfTranslateError(RuntimeError):
    pass


def language_label(code: str, target: str = "bg") -> str:
    """„Превод от нидерландски на български език“. Unknown source: „Превод на български език“."""
    if target == "bg":
        named = name_bg(code)
        return f"Превод от {named} на български език" if named else "Превод на български език"
    if target == "en":
        return f"Translation from {name_en(code)}" if name_en(code) else "Translation"
    return _TRANSLATION.get(target, "Translation")


# Над превод на друг език стои само думата: предлогът и падежът след нея са различни навсякъде.
_TRANSLATION = {
    "de": "Übersetzung", "fr": "Traduction", "es": "Traducción", "it": "Traduzione", "ro": "Traducere", "tr": "Çeviri", "el": "Μετάφραση",
    "ru": "Перевод", "uk": "Переклад", "nl": "Vertaling", "sr": "Превод", "mk": "Превод", "pl": "Tłumaczenie", "pt": "Tradução",
}
_PAGE_WORDS = {"bg": ("Страница ", " от "), "en": ("Page ", " of "), "de": ("Seite ", " von "), "ru": ("Страница ", " из ")}
_NUMERIC = re.compile(r"^[\s\d.,'’%+€$£()/-]*\d[\s\d.,'’%+€$£()/-]*(?:лв\.?|евро|eur|bgn|usd|кг|км|м2|м²|кв\.?\s?м\.?|бр\.?)?$", re.IGNORECASE)
_TOTAL = re.compile(r"^(?:общо|всичко|сума|total|gesamt|summe|totaal)\b", re.IGNORECASE)


def _font_css() -> str:
    candidates = [
        Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
        Path("/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"),
    ]
    faces = []
    for path in candidates:
        if path.is_file():
            family = "DejaVu Sans" if "DejaVu" in path.name else "Liberation Sans"
            faces.append(f"@font-face {{ font-family: '{family}'; src: url('file://{path}'); }}")
            bold = path.with_name(path.name.replace("-Regular", "").replace(".ttf", "-Bold.ttf"))
            if bold.is_file():
                faces.append(f"@font-face {{ font-family: '{family}'; font-weight: bold; src: url('file://{bold}'); }}")
    return "\n".join(faces)


def _letterhead_html() -> str:
    return f"""
    <header class="letterhead">
      <div class="brand">ТИНА {GLOBE_SVG} TINA</div>
      <div class="cols">
        <div>
          Преводаческа агенция<br/>
          офис: 9700 Шумен<br/>
          ул. Лайош Кошут 1<br/>
          GSM: 0899 710389<br/>
          e-mail: tina96ltd@abv.bg
        </div>
        <div class="center">
          "Тина 96" ЕООД<br/>
          TINA 96 LTD
        </div>
        <div class="right">
          Translation Agency<br/>
          office: 1, Layosh Koshut Str.<br/>
          9700 Shumen, Bulgaria<br/>
          mobile: +359 89 9710389<br/>
          e-mail: tina96ltd@abv.bg
        </div>
      </div>
      <div class="rule"></div>
    </header>
    """


def _table_html(rows: list[list[str]]) -> str:
    """Rows of one table. The first is a header when it names the columns and does not already hold a value."""
    header = (
        len(rows) > 1
        and len(rows[0]) > 1
        and all(cell.strip() for cell in rows[0])
        and not any(_NUMERIC.match(cell) or cell.rstrip().endswith(":") for cell in rows[0])
        and any(_NUMERIC.match(cell) for row in rows[1:] for cell in row)
    )
    # Надясно се подравнява само колона, в която има единствено числа; заглавието ѝ стои над тях.
    body = rows[1:] if header else rows
    columns = [[row[at] for row in body if at < len(row) and row[at].strip()] for at in range(max(map(len, rows)))]
    numeric = [bool(cells) and all(_NUMERIC.match(cell) for cell in cells) for cells in columns]
    lines = []
    for index, row in enumerate(rows):
        tag = "th" if header and index == 0 else "td"
        cells = "".join(f'<{tag}{" class=num" if numeric[at] else ""}>{html.escape(cell)}</{tag}>' for at, cell in enumerate(row))
        lines.append(f'<tr{" class=total" if row and _TOTAL.match(row[0]) else ""}>{cells}</tr>')
    return f"<table>{''.join(lines)}</table>"


def _blocks_html(blocks: list[dict[str, Any]]) -> str:
    parts: list[str] = []
    index = 0
    while index < len(blocks):
        kind = blocks[index].get("kind")
        run = [blocks[index]]
        if kind in {"li", "row"}:
            while index + len(run) < len(blocks) and blocks[index + len(run)].get("kind") == kind:
                run.append(blocks[index + len(run)])
        if kind == "row":
            parts.append(_table_html([[str(cell) for cell in block.get("cells") or []] for block in run]))
        elif kind == "li":
            parts.append("<ul>" + "".join(f"<li>{html.escape(str(block.get('text') or ''))}</li>" for block in run) + "</ul>")
        else:
            tag = kind if kind in {"h1", "h2"} else "p"
            parts.append(f"<{tag}>{html.escape(str(blocks[index].get('text') or ''))}</{tag}>")
        index += len(run)
    return "".join(parts)


def _doc_stem(artifact: dict[str, Any]) -> str:
    raw = str(artifact.get("doc_name") or artifact.get("source_path") or artifact.get("pdf_name") or "").strip()
    return Path(raw).stem if raw else ""


def original_page_marker(number: int) -> str:
    return f"— Оригинал, стр. {number} —"


def translator_declaration(artifact: dict[str, Any], page_count: int) -> tuple[str, str, str]:
    """The last-page declaration, in the same words as the agency translation PDF."""
    source = name_bg(str(artifact.get("source_lang") or ""))
    target = name_bg(str(artifact.get("target_lang") or "bg")) or "български"
    langs = f"от {source} на {target} език" if source else f"на {target} език"
    doc_name = _doc_stem(artifact)
    named = f" („{doc_name}“)" if doc_name else ""
    pages_word = "страница" if page_count == 1 else "страници"
    body = (
        "Аз, долуподписаният/ата ........................................................................................, "
        f"декларирам, че извършеният от мен превод {langs} на приложения документ{named}, "
        f"състоящ се от {page_count} {pages_word}, е пълен и верен спрямо оригиналния документ."
    )
    sign = "Дата: ............................      Преводач: .............................................      Подпис: ............................"
    return "ДЕКЛАРАЦИЯ НА ПРЕВОДАЧА", body, sign


def _declaration_html(artifact: dict[str, Any], page_count: int) -> str:
    if str(artifact.get("target_lang") or "bg") != "bg":
        return ""
    title, body, sign = translator_declaration(artifact, page_count)
    return (
        '<div class="translator-declaration">'
        f'<p class="decl-title">{html.escape(title)}</p>'
        f"<p>{html.escape(body)}</p>"
        f'<p class="decl-sign">{html.escape(sign)}</p>'
        "</div>"
    )


def _page_html(page: dict[str, Any], artifact: dict[str, Any]) -> str:
    if page.get("blocks") is not None:
        return _blocks_html(page["blocks"])
    # Преводи, запазени преди подредбата по блокове, пак получават или губят шапка.
    title = html.escape(str(page.get("title") or artifact.get("title") or "Превод"))
    body = html.escape(str(page.get("text") or "")).replace("\n", "<br/>")
    return f'<h1>{title}</h1><div class="body">{body}</div>'


def render_html(artifact: dict[str, Any], with_letterhead: bool) -> str:
    pages = list(artifact.get("pages") or [])
    sheets = []
    for index, page in enumerate(pages):
        head = _letterhead_html() if index == 0 and with_letterhead else ""
        label = f'<p class="source-label">{html.escape(artifact["label"])}</p>' if index == 0 else ""
        marker = (
            f'<p class="orig-page">{html.escape(original_page_marker(index + 1))}</p>'
            if len(pages) > 1
            else ""
        )
        declaration = _declaration_html(artifact, len(pages)) if index == len(pages) - 1 else ""
        sheets.append(f'<section class="sheet">{head}{label}{marker}{_page_html(page, artifact)}{declaration}</section>')
    footer_left = html.escape(str(artifact.get("footer") or "Onyx · Документи")).replace("\\", "").replace("\n", " ")
    language = str(artifact.get("target_lang") or "bg")
    before, between = _PAGE_WORDS.get(language, ("", " / "))
    return f"""<!doctype html>
<html lang="{html.escape(language)}">
<head>
<meta charset="utf-8"/>
<title>{html.escape(str(artifact.get("title") or "Превод"))}</title>
<style>
{_font_css()}
@page {{
  size: A4;
  margin: 18mm 18mm 20mm 18mm;
  @bottom-left {{ content: "{footer_left}"; color: #1E293B; font-size: 9pt; font-family: "DejaVu Sans", "Liberation Sans", sans-serif; }}
  @bottom-right {{ content: "{before}" counter(page) "{between}" counter(pages); color: #1E293B; font-size: 9pt; font-family: "DejaVu Sans", "Liberation Sans", sans-serif; }}
}}
body {{ margin: 0; color: #1E293B; font-family: "DejaVu Sans", "Liberation Sans", sans-serif; background: white; font-size: 10.5pt; line-height: 1.45; }}
.sheet {{ break-after: page; }}
.sheet:last-child {{ break-after: auto; }}
h1 {{ color: #164C86; font-size: 16pt; line-height: 1.25; margin: 0 0 10px 0; break-after: avoid; border-bottom: 1px solid #164C86; padding-bottom: 4px; }}
h2 {{ color: #164C86; font-size: 12pt; line-height: 1.3; margin: 14px 0 5px 0; break-after: avoid; }}
p {{ margin: 0 0 7px 0; orphans: 2; widows: 2; }}
ul {{ margin: 0 0 8px 0; padding-left: 18px; }}
li {{ margin: 0 0 3px 0; }}
li::marker {{ color: #164C86; }}
.source-label {{ display: block; width: 100%; box-sizing: border-box; background: #164C86; color: #FFFFFF; text-align: center; font-size: 9.5pt; font-weight: 700; padding: 5px 12px; margin: 0 0 12px 0; border-radius: 2px; }}
.orig-page {{ color: #64748B; font-size: 7.5pt; margin: 0 0 6px 0; }}
.translator-declaration {{ break-inside: avoid; margin-top: 18px; }}
.translator-declaration p {{ font-size: 9.5pt; }}
.translator-declaration p.decl-title {{ font-weight: 700; font-size: 10.5pt; margin: 0 0 8px 0; }}
.translator-declaration p.decl-sign {{ font-size: 9.5pt; margin-top: 16px; letter-spacing: 0.01em; }}
.body {{ font-size: 11pt; line-height: 1.45; }}
table {{ width: 100%; border-collapse: collapse; margin: 4px 0 10px 0; }}
th {{ color: #164C86; text-align: left; border-bottom: 1px solid #164C86; padding: 4px 8px 4px 0; }}
td {{ padding: 4px 8px 4px 0; vertical-align: top; }}
td.num, th.num {{ text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }}
tr {{ border-bottom: 1px solid #DCE4EE; break-inside: avoid; }}
tr.total td {{ font-weight: 700; border-top: 1px solid #164C86; }}
.letterhead {{ margin-bottom: 10px; }}
.brand {{ text-align: center; color: #164C86; font-weight: 700; font-size: 16pt; }}
.brand svg {{ vertical-align: middle; }}
.cols {{ display: table; width: 100%; margin-top: 8px; font-size: 8.5pt; line-height: 1.35; }}
.cols > div {{ display: table-cell; width: 33%; vertical-align: top; }}
.center {{ text-align: center; font-weight: 700; color: #164C86; }}
.right {{ text-align: right; }}
.rule {{ border-top: 2px solid #164C86; margin-top: 8px; }}
</style>
</head>
<body>
{''.join(sheets)}
</body>
</html>
"""


def write_pdf(html_text: str, destination: Path) -> Path:
    from core.tools.doc_render import html_to_pdf

    destination.parent.mkdir(parents=True, exist_ok=True)
    # Преведеният текст идва от чужд документ: страницата чете само шрифтовете и нищо от мрежата или сървъра.
    html_to_pdf(html_text, destination)
    return destination


def _safe_stem(name: str | None, fallback: str) -> str:
    raw = Path(name or fallback).name
    stem = Path(raw).stem or "prevod"
    if ".." in raw or (name and Path(name).name != name):
        raise PdfTranslateError("невалидно име на файл")
    return stem


def _own_stem(outputs: Path, stem: str, path: str, target: str) -> str:
    """The same document translated again replaces its PDF. Another file or another language never writes over it."""
    for name in (stem, f"{stem}-{target}", *(f"{stem} {number}" for number in range(2, 1000))):
        if not (outputs / f"{name}.pdf").exists():
            return name
        try:
            made = json.loads((outputs / f"{name}.translation.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if (made.get("source_path"), made.get("target_lang", "bg")) == (path, target):
            return name
    raise PdfTranslateError("вече има твърде много файлове с това име. Дай друго име на превода")


def _render(settings: Settings, artifact: dict[str, Any], stem: str, with_letterhead: bool) -> None:
    """The PDF, and next to it what it was made from, so the letterhead comes and goes without a new translation."""
    outputs = workspace_paths(settings)["outputs"]
    outputs.mkdir(parents=True, exist_ok=True)
    artifact["with_letterhead"] = with_letterhead
    html_text = render_html(artifact, with_letterhead)
    write_pdf(html_text, outputs / f"{stem}.pdf")
    (outputs / f"{stem}.translation.json").write_text(json.dumps(artifact, ensure_ascii=False, indent=2), encoding="utf-8")
    (outputs / f"{stem}.translation.html").write_text(html_text, encoding="utf-8")
    _remember_latest(settings, stem)


def count_pieces(pages: Pages) -> int:
    return len(plan_pieces([unit for page in pages.pages for block in page for unit in block.units()]))


def open_document(settings: Settings, path: str) -> tuple[Path, Pages]:
    """The document split into blocks. Slow for scans, so it is called in a thread."""
    try:
        target = resolve_inside(workspace_paths(settings)["root"], path)
    except DocumentError as exc:
        raise PdfTranslateError(str(exc)) from exc
    if not target.is_file():
        raise PdfTranslateError(f"файлът липсва: {target.name}")
    try:
        pages = read_blocks(target)
    except BlockError as exc:
        raise PdfTranslateError(str(exc)) from exc
    if not any(pages.pages):
        raise PdfTranslateError("в документа не намерих текст за превод")
    return target, pages


async def translate_document_pdf(
    settings: Settings,
    llm: Any,
    path: str,
    target_language: str = "bg",
    with_letterhead: bool = False,
    output_name: str | None = None,
    model: str | None = None,
    source_lang: str | None = None,
    context: str | None = None,
    terms_for: Callable[[str, str], Sequence[Term]] | None = None,
    wait: Callable[[], Awaitable[None]] | None = None,
    opened: tuple[Path, Pages] | None = None,
) -> dict[str, Any]:
    source, pages = opened or await asyncio.to_thread(open_document, settings, path)
    try:
        target = normalize_lang(target_language or "bg", target=True)
        original = source_or_auto(source_lang, pages.text)
    except LanguageError as exc:
        raise PdfTranslateError(str(exc)) from exc
    if original == target:
        raise PdfTranslateError(f"документът вече е на {name_bg(target)}. Кажи ми на кой език да го преведа")
    outputs = workspace_paths(settings)["outputs"]
    stem = _own_stem(outputs, _safe_stem(output_name, source.name), path, target)
    terms = terms_for(original, target) if terms_for else ()
    brief = make_brief(pages.text, original, target, terms, context, task="Преведи документа")
    store = store_for(workspace_paths(settings)["runs"] / "translations", source.name, target)
    translator = Translator(llm, translation_model(settings, model), settings.onyx_core_model, store, wait)
    units = [unit for page in pages.pages for block in page for unit in block.units()]
    try:
        translated = await translator.translate(units, brief)
    except TranslationError as exc:
        raise PdfTranslateError(str(exc)) from exc
    progress.report("Подреждам превода")
    ready = _put_back(pages, translated.units)
    title = next((block.text for block in ready[0] if block.kind == "h1"), "") or f"Превод: {source.stem}"
    artifact = {
        "source_path": path,
        "source_lang": original,
        "target_lang": target,
        "label": language_label(original, target),
        "title": title[:120],
        "doc_name": source.stem,
        "footer": f"Превод – {stem}" if target == "bg" else "Onyx",
        "pages": [
            {
                "title": next((block.text for block in page if block.kind in {"h1", "h2"}), title)[:80],
                "text": "\n".join(" | ".join(block.cells) if block.kind == "row" else block.text for block in page),
                "blocks": [block.public() for block in page],
            }
            for page in ready
        ],
        "pdf_name": f"{stem}.pdf",
    }
    await asyncio.to_thread(_render, settings, artifact, stem, bool(with_letterhead))
    store.forget()
    progress.report("")
    return {
        "pdf_path": f"outputs/{stem}.pdf",
        "json_path": f"outputs/{stem}.translation.json",
        "html_path": f"outputs/{stem}.translation.html",
        "label": artifact["label"],
        "title": artifact["title"],
        "source_lang": original,
        "target_lang": target,
        "with_letterhead": bool(with_letterhead),
        "pages": len(ready),
        "parts": translated.pieces,
        "text": "\n".join(page["text"] for page in artifact["pages"])[:4000],
        "warning": " ".join(filter(None, [_scan_note(pages), problems_note(translated.problems)])),
    }


def _put_back(pages: Pages, units: list[str]) -> list[list[Block]]:
    """The translated texts in the places of the original ones."""
    rest = iter(units)
    ready = []
    for page in pages.pages:
        blocks = []
        for block in page:
            if block.kind == "row":
                blocks.append(Block("row", cells=[next(rest) for _ in block.cells]))
            else:
                blocks.append(Block(block.kind, next(rest)))
        ready.append(blocks)
    first = ready[0][0]
    # Кратък първи ред без точка е заглавието на документа, дори да е набран с обикновен шрифт.
    if first.kind == "p" and len(first.text) <= 80 and not first.text.rstrip().endswith((".", ":", ",", ";")):
        ready[0][0] = Block("h1", first.text)
    return ready


def _scan_note(pages: Pages) -> str:
    if not pages.scanned:
        return ""
    unclear = f", особено {', '.join(pages.unclear[:5])}" if pages.unclear else ""
    return f"Документът е сканиран и е прочетен от снимка, затова сравни числата и имената с оригинала{unclear}."


def apply_letterhead_pdf(
    settings: Settings,
    with_letterhead: bool = True,
    artifact_stem: str | None = None,
) -> dict[str, Any]:
    outputs = workspace_paths(settings)["outputs"]
    stem = _safe_stem(None, artifact_stem) if artifact_stem else _latest_stem(settings)
    if not stem:
        raise PdfTranslateError("още няма преведен документ, на който да сложа или махна шапка")
    json_path = resolve_inside(outputs, f"{stem}.translation.json")
    if not json_path.is_file():
        raise PdfTranslateError("шапка се слага само на PDF, който аз съм превел. За друг документ го направи наново върху бланката")
    artifact = json.loads(json_path.read_text(encoding="utf-8"))
    _render(settings, artifact, stem, bool(with_letterhead))
    return {
        "pdf_path": f"outputs/{stem}.pdf",
        "json_path": f"outputs/{stem}.translation.json",
        "with_letterhead": bool(with_letterhead),
        "label": artifact.get("label"),
    }


def _remember_latest(settings: Settings, stem: str) -> None:
    marker = workspace_paths(settings)["outputs"] / ".latest-translation"
    marker.write_text(stem, encoding="utf-8")


def _latest_stem(settings: Settings) -> str | None:
    marker = workspace_paths(settings)["outputs"] / ".latest-translation"
    if marker.is_file():
        return marker.read_text(encoding="utf-8").strip() or None
    return None


__all__ = [
    "PdfTranslateError",
    "UNKNOWN",
    "apply_letterhead_pdf",
    "count_pieces",
    "detect_language",
    "language_label",
    "open_document",
    "original_page_marker",
    "render_html",
    "translator_declaration",
    "translate_document_pdf",
]
