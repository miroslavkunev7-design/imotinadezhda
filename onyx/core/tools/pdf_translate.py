"""Local PDF translation and Tina 96 letterhead rendering."""

from __future__ import annotations

import html
import json
import re
from pathlib import Path
from typing import Any

from core.config import Settings
from core.llm import strip_cjk
from core.tools.documents import DocumentError, resolve_inside, workspace_paths

LANG_NAMES = {
    "nl": "нидерландски",
    "en": "английски",
    "de": "немски",
    "fr": "френски",
    "tr": "турски",
    "es": "испански",
    "it": "италиански",
    "ro": "румънски",
    "el": "гръцки",
    "bg": "български",
}

LANG_HINTS = {
    "nl": (" de ", " het ", " een ", " van ", " voor ", " niet ", " zijn "),
    "en": (" the ", " and ", " of ", " to ", " for ", " with ", " this "),
    "de": (" der ", " die ", " das ", " und ", " nicht ", " ist ", " ein "),
    "fr": (" le ", " la ", " les ", " des ", " une ", " pour ", " dans "),
    "tr": (" bir ", " ve ", " için ", " bu ", " ile ", " değil "),
    "es": (" el ", " la ", " los ", " una ", " para ", " por "),
    "it": (" il ", " della ", " che ", " per ", " una ", " sono "),
    "ro": (" și ", " pentru ", " este ", " din ", " care "),
}

GLOBE_SVG = """
<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
  <circle cx="14" cy="14" r="12" fill="none" stroke="#164C86" stroke-width="1.6"/>
  <ellipse cx="14" cy="14" rx="6" ry="12" fill="none" stroke="#164C86" stroke-width="1.2"/>
  <path d="M2 14h24M4.5 8h19M4.5 20h19" fill="none" stroke="#164C86" stroke-width="1.2"/>
</svg>
"""


class PdfTranslateError(RuntimeError):
    pass


def detect_language(text: str) -> str:
    sample = f" {(text or '').lower()} "
    scores = {code: sum(sample.count(hint) for hint in hints) for code, hints in LANG_HINTS.items()}
    if re.search(r"[äöüß]", sample):
        scores["de"] = scores.get("de", 0) + 2
    if re.search(r"[ğıüşöçİ]", sample):
        scores["tr"] = scores.get("tr", 0) + 2
    if "ij" in sample or " van " in sample:
        scores["nl"] = scores.get("nl", 0) + 1
    best = max(scores, key=scores.get)
    return best if scores[best] > 0 else "en"


def language_label(code: str) -> str:
    return f"Превод от {LANG_NAMES.get(code, code)}"


def _font_css() -> str:
    candidates = [
        Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
        Path("/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"),
    ]
    faces = []
    for path in candidates:
        if path.is_file():
            family = "DejaVu Sans" if "DejaVu" in path.name else "Liberation Sans"
            faces.append(
                f"@font-face {{ font-family: '{family}'; src: url('file://{path}'); }}"
            )
    return "\n".join(faces)


def extract_pages(settings: Settings, source_path: str) -> list[str]:
    root = workspace_paths(settings)["root"]
    target = resolve_inside(root, source_path)
    if not target.is_file():
        raise PdfTranslateError(f"файлът липсва: {target.name}")
    suffix = target.suffix.lower()
    if suffix == ".pdf":
        from pypdf import PdfReader

        pages = [(page.extract_text() or "").strip() for page in PdfReader(str(target)).pages]
    elif suffix == ".docx":
        from docx import Document

        text = "\n".join(paragraph.text for paragraph in Document(str(target)).paragraphs)
        pages = [text]
    elif suffix in {".txt", ".md"}:
        pages = target.read_text(encoding="utf-8").split("\f")
    else:
        raise PdfTranslateError("поддържат се PDF, DOCX и TXT")
    return [page for page in pages if page.strip()]


async def _translate_page(llm: Any, text: str, source_lang: str, model: str | None) -> str:
    prompt = (
        f"Преведи документа на български от {LANG_NAMES.get(source_lang, source_lang)}. "
        "Върни само българския превод, без оригиналния текст и без обяснения.\n\n"
        f"{text}"
    )
    translated = await llm.chat([{"role": "user", "content": prompt}], model=model, stream=False)
    # Източникът може да е китайски, японски или корейски, но резултатът е само на български.
    return strip_cjk(str(translated)).strip()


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


def render_html(artifact: dict[str, Any], with_letterhead: bool) -> str:
    pages = artifact.get("pages") or []
    sheets = []
    for index, page in enumerate(pages):
        title = html.escape(str(page.get("title") or artifact.get("title") or "Превод"))
        body = html.escape(str(page.get("text") or "")).replace("\n", "<br/>")
        label = ""
        head = ""
        if index == 0:
            if with_letterhead:
                head = _letterhead_html()
            label = f'<p class="source-label">{html.escape(artifact["label"])}</p>'
        sheets.append(
            f'<section class="sheet">{head}{label}<h1>{title}</h1><div class="body">{body}</div></section>'
        )
    footer_left = html.escape(str(artifact.get("footer") or "Onyx · Документи"))
    return f"""<!doctype html>
<html lang="bg">
<head>
<meta charset="utf-8"/>
<style>
{_font_css()}
@page {{
  size: A4;
  margin: 18mm 18mm 20mm 18mm;
  @bottom-left {{ content: "{footer_left}"; color: #1E293B; font-size: 9pt; font-family: "DejaVu Sans", "Liberation Sans", sans-serif; }}
  @bottom-right {{ content: "Страница " counter(page) " от " counter(pages); color: #1E293B; font-size: 9pt; font-family: "DejaVu Sans", "Liberation Sans", sans-serif; }}
}}
body {{ margin: 0; color: #1E293B; font-family: "DejaVu Sans", "Liberation Sans", sans-serif; background: white; }}
.sheet {{ break-after: page; }}
.sheet:last-child {{ break-after: auto; }}
h1 {{ color: #164C86; font-size: 16pt; break-after: avoid; border-bottom: 1px solid #164C86; padding-bottom: 4px; }}
.source-label {{ color: #164C86; font-size: 9pt; font-weight: 700; margin: 0 0 6px 0; }}
.body {{ font-size: 11pt; line-height: 1.45; }}
table {{ width: 100%; border-collapse: collapse; break-inside: avoid; }}
td.num {{ text-align: right; font-variant-numeric: tabular-nums; }}
tr.total td {{ font-weight: 700; border-top: 1px solid #164C86; }}
tr {{ border-bottom: 1px solid #DCE4EE; }}
.letterhead {{ margin-bottom: 10px; }}
.brand {{ text-align: center; color: #164C86; font-weight: 700; font-size: 16pt; }}
.brand svg {{ vertical-align: middle; }}
.cols {{ display: table; width: 100%; margin-top: 8px; font-size: 8.5pt; }}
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
    if stem != Path(raw).stem or ".." in raw:
        raise PdfTranslateError("невалидно име на файл")
    return stem


async def translate_document_pdf(
    settings: Settings,
    llm: Any,
    path: str,
    target_language: str = "bg",
    with_letterhead: bool = False,
    output_name: str | None = None,
    model: str | None = None,
) -> dict[str, Any]:
    if (target_language or "bg").lower() not in {"bg", "bulgarian", "български"}:
        raise PdfTranslateError("този инструмент връща само български PDF")
    pages = extract_pages(settings, path)
    if not pages:
        raise PdfTranslateError("няма непразни страници за превод")
    source_lang = detect_language("\n".join(pages))
    translated_pages = []
    for page in pages:
        text = await _translate_page(llm, page, source_lang, model or settings.onyx_core_model)
        title = text.splitlines()[0][:80] if text else "Превод"
        translated_pages.append({"title": title, "text": text})
    stem = _safe_stem(output_name, Path(path).name)
    outputs = workspace_paths(settings)["outputs"]
    outputs.mkdir(parents=True, exist_ok=True)
    artifact = {
        "source_path": path,
        "source_lang": source_lang,
        "label": language_label(source_lang),
        "title": translated_pages[0]["title"],
        "footer": "Onyx · Документи",
        "pages": translated_pages,
        "with_letterhead": bool(with_letterhead),
        "pdf_name": f"{stem}.pdf",
    }
    html_text = render_html(artifact, bool(with_letterhead))
    pdf_path = outputs / f"{stem}.pdf"
    json_path = outputs / f"{stem}.translation.json"
    html_path = outputs / f"{stem}.translation.html"
    write_pdf(html_text, pdf_path)
    json_path.write_text(json.dumps(artifact, ensure_ascii=False, indent=2), encoding="utf-8")
    html_path.write_text(html_text, encoding="utf-8")
    _remember_latest(settings, stem)
    return {
        "pdf_path": f"outputs/{stem}.pdf",
        "json_path": f"outputs/{stem}.translation.json",
        "html_path": f"outputs/{stem}.translation.html",
        "label": artifact["label"],
        "source_lang": source_lang,
        "with_letterhead": bool(with_letterhead),
        "pages": len(translated_pages),
    }


def apply_letterhead_pdf(
    settings: Settings,
    with_letterhead: bool = True,
    artifact_stem: str | None = None,
) -> dict[str, Any]:
    outputs = workspace_paths(settings)["outputs"]
    stem = artifact_stem or _latest_stem(settings)
    if not stem:
        raise PdfTranslateError("няма последен превод за шапка")
    json_path = resolve_inside(outputs, f"{stem}.translation.json")
    if not json_path.is_file():
        raise PdfTranslateError("шапка се слага само на PDF, който аз съм превел. За друг документ го направи наново върху бланката")
    artifact = json.loads(json_path.read_text(encoding="utf-8"))
    artifact["with_letterhead"] = bool(with_letterhead)
    html_text = render_html(artifact, bool(with_letterhead))
    pdf_path = outputs / f"{stem}.pdf"
    write_pdf(html_text, pdf_path)
    json_path.write_text(json.dumps(artifact, ensure_ascii=False, indent=2), encoding="utf-8")
    (outputs / f"{stem}.translation.html").write_text(html_text, encoding="utf-8")
    _remember_latest(settings, stem)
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
