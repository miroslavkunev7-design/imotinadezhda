"""Translate and edit texts and office files with the local model only."""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable, Sequence
from pathlib import Path
from typing import Any

from core import progress
from core.config import Settings
from core.glossary import Term
from core.tools.document_blocks import IMAGES, read_plain
from core.tools.documents import DocumentError, resolve_inside, workspace_paths
from core.tools.languages import LANGUAGES, LanguageError, name_bg, normalize_lang, source_or_auto
from core.tools.translate_files import (
    OFFICE,
    PLAIN,
    FileTranslateError,
    read_office,
    translate_csv,
    translate_office,
    translate_plain,
)
from core.tools.translator import (
    Translation,
    TranslationError,
    Translator,
    make_brief,
    plan_pieces,
    problems_note,
    store_for,
    translation_model,
)

SUPPORTED_LANGS = set(LANGUAGES)
# Толкова от превода на файл се връща и в разговора; целият е във файла.
PREVIEW_CHARS = 4000

TermsFor = Callable[[str, str], Sequence[Term]]


class TranslateEditError(RuntimeError):
    pass


async def translate_text(
    llm: Any,
    text: str,
    source_lang: str | None,
    target_lang: str | None,
    model: str | None = None,
    context: str | None = None,
    terms_for: TermsFor | None = None,
    fallback_model: str = "",
) -> dict[str, Any]:
    if not (text or "").strip():
        raise TranslateEditError("няма текст за превод. Прати ми го или го постави в съобщението")
    try:
        target = normalize_lang(target_lang or "bg", target=True)
        source = source_or_auto(source_lang, text)
    except LanguageError as exc:
        raise TranslateEditError(str(exc)) from exc
    if source == target:
        raise TranslateEditError(f"текстът вече е на {name_bg(target)}. Кажи ми на кой език да го преведа")
    brief = make_brief(text, source, target, terms_for(source, target) if terms_for else (), context)
    try:
        translated = await Translator(llm, str(model or ""), fallback_model).translate(text.strip().split("\n"), brief, written=progress.write)
    except TranslationError as exc:
        raise TranslateEditError(str(exc)) from exc
    progress.report("")
    return {
        "source_lang": source,
        "target_lang": target,
        "text": translated.text.strip(),
        "model": model,
        "warning": problems_note(translated.problems),
    }


async def edit_text(
    llm: Any,
    text: str,
    instruction: str = "proofread",
    model: str | None = None,
) -> dict[str, Any]:
    if not (text or "").strip():
        raise TranslateEditError("празен текст")
    styles = {
        "proofread": "Коригирай правопис и пунктуация, запази смисъла.",
        "style": "Подобри стила, запази смисъла.",
        "tone": "Направи тона по-ясен и професионален.",
        "shorten": "Съкрати текста, запази ключовите факти.",
        "expand": "Разшири текста с полезни детайли, без да измисляш факти.",
    }
    guide = styles.get(instruction, instruction)
    edited = await llm.chat(
        [
            {
                "role": "user",
                "content": f"{guide}\nВърни само редактирания текст.\n\n{text}",
            }
        ],
        model=model,
        stream=False,
    )
    return {"instruction": instruction, "text": str(edited).strip(), "model": model}


def is_layout_document(path: str) -> bool:
    """A PDF or a picture has no text to change in place: its translation is laid out as a new PDF."""
    return Path(path).suffix.lower() in {".pdf", *IMAGES}


async def translate_document(
    settings: Settings,
    llm: Any,
    path: str,
    source_lang: str | None,
    target_lang: str | None,
    model: str | None = None,
    output_name: str | None = None,
    context: str | None = None,
    terms_for: TermsFor | None = None,
    wait: Callable[[], Awaitable[None]] | None = None,
) -> dict[str, Any]:
    """A translated copy in the same format: Word, PowerPoint, Excel, CSV, TXT and Markdown."""
    paths = workspace_paths(settings)
    source = resolve_inside(paths["root"], path)
    if not source.is_file():
        raise DocumentError(f"файлът липсва: {source.name}")
    if is_layout_document(path):
        from core.tools.pdf_translate import translate_document_pdf

        name = f"{Path(output_name).stem}.pdf" if output_name else f"{source.stem}.{normalize_lang(target_lang or 'bg')}.pdf"
        return await translate_document_pdf(
            settings, llm, path, target_lang or "bg", False, name, model, source_lang, context, terms_for, wait
        )
    suffix = source.suffix.lower()
    if suffix not in OFFICE | PLAIN:
        raise DocumentError("превеждам PDF, Word, PowerPoint, Excel, CSV, TXT и снимки JPG, PNG и WEBP")
    try:
        target = normalize_lang(target_lang or "bg", target=True)
        sample = await asyncio.to_thread(document_text, source)
        original = source_or_auto(source_lang, sample)
    except LanguageError as exc:
        raise TranslateEditError(str(exc)) from exc
    if original == target:
        raise TranslateEditError(f"документът вече е на {name_bg(target)}. Кажи ми на кой език да го преведа")
    filename = output_name or f"{source.stem}.{target}{suffix}"
    if Path(filename).name != filename or ".." in filename:
        raise DocumentError("невалидно име на файл")
    destination = resolve_inside(paths["outputs"], str(Path(filename).with_suffix(suffix)))
    if destination == source:
        destination = destination.with_name(f"{destination.stem}-{target}{suffix}")
    brief = make_brief(sample, original, target, terms_for(original, target) if terms_for else (), context)
    store = store_for(paths["runs"] / "translations", source.name, target)
    translator = Translator(llm, translation_model(settings, model), settings.onyx_core_model, store, wait)
    done: list[Translation] = []

    async def units(texts: Sequence[str]) -> Sequence[str]:
        done.append(await translator.translate(texts, brief))
        return done[-1].units

    notes: list[str] = []
    try:
        if suffix in OFFICE:
            texts = await translate_office(source, destination, original, units, notes)
        else:
            texts = await (translate_plain if suffix in {".txt", ".md"} else translate_csv)(source, destination, original, units)
    except (TranslationError, FileTranslateError) as exc:
        raise TranslateEditError(str(exc)) from exc
    store.forget()
    progress.report("")
    whole = "\n".join(texts)
    return {
        "path": str(destination),
        "file": f"outputs/{destination.name}",
        "type": suffix.lstrip("."),
        "bytes": destination.stat().st_size,
        "title": f"Превод: {source.stem}",
        "source_path": path,
        "source_lang": original,
        "target_lang": target,
        "text": whole[:PREVIEW_CHARS],
        "characters": len(whole),
        "parts": sum(item.pieces for item in done),
        "model": translator.model,
        "warning": " ".join([*notes, problems_note([problem for item in done for problem in item.problems])]).strip(),
    }


def document_text(source: Path) -> str:
    """All texts of an office or plain file, in order. Nothing is cut."""
    return "\n".join(read_office(source)) if source.suffix.lower() in OFFICE else read_plain(source)


def count_file_pieces(source: Path) -> int:
    return len(plan_pieces(list(dict.fromkeys(document_text(source).split("\n")))))
