"""Local translate and edit via Ollama only."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from core.config import Settings
from core.llm import strip_cjk
from core.tools.documents import DocumentError, read_document, resolve_inside, workspace_paths, write_report

SUPPORTED_LANGS = {"bg", "en", "de", "fr", "es", "it", "ro", "tr", "el"}


class TranslateEditError(RuntimeError):
    pass


def _normalize_lang(code: str) -> str:
    value = (code or "").strip().lower()
    aliases = {
        "bulgarian": "bg",
        "български": "bg",
        "english": "en",
        "german": "de",
        "french": "fr",
        "spanish": "es",
    }
    value = aliases.get(value, value)
    if value not in SUPPORTED_LANGS:
        raise TranslateEditError(f"неподдържан език: {code}")
    return value


async def translate_text(
    llm: Any,
    text: str,
    source_lang: str,
    target_lang: str,
    model: str | None = None,
) -> dict[str, Any]:
    source = _normalize_lang(source_lang)
    target = _normalize_lang(target_lang)
    if not (text or "").strip():
        raise TranslateEditError("празен текст")
    prompt = (
        f"Преведи текста от {source} на {target}. "
        "Върни само превода, без обяснения.\n\n"
        f"{text}"
    )
    translated = await llm.chat(
        [{"role": "user", "content": prompt}],
        model=model,
        stream=False,
    )
    return {
        "source_lang": source,
        "target_lang": target,
        "text": strip_cjk(str(translated)).strip(),
        "model": model,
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


async def translate_document(
    settings: Settings,
    llm: Any,
    path: str,
    source_lang: str,
    target_lang: str,
    model: str | None = None,
    output_name: str | None = None,
) -> dict[str, Any]:
    payload = read_document(settings, path)
    if payload["type"] == "csv":
        original = "\n".join(",".join(row) for row in payload["rows"])
    elif payload["type"] == "xlsx":
        original = str(payload["sheets"])
    else:
        original = str(payload.get("text") or "")
    translated = await translate_text(llm, original, source_lang, target_lang, model=model)
    suffix = Path(path).suffix.lower().lstrip(".") or "docx"
    filename = output_name or f"{Path(path).stem}.{target_lang}.{suffix if suffix != 'pdf' else 'docx'}"
    kind = "docx" if suffix == "pdf" else suffix
    written = write_report(
        settings,
        filename=filename,
        kind=kind if kind in {"docx", "xlsx", "csv", "pdf"} else "docx",
        # Преводът започва със заглавието на самия документ. Друго заглавие клиентът не бива да вижда.
        title="",
        paragraphs=translated["text"].splitlines() or [translated["text"]],
        rows=[line.split(",") for line in translated["text"].splitlines()] if kind == "csv" else None,
    )
    written.update(translated)
    written["source_path"] = path
    return written
