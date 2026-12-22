"""Local OCR for Module 6 #39. Tesseract when present, otherwise the local vision model."""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path
from typing import Any, Callable

from core.config import Settings
from core.tools.documents import DocumentError, read_document, resolve_inside
from core.tools.vision import IMAGE_SUFFIXES, VisionError, analyze_image, resolve_image

DOC_SUFFIXES = {".pdf", ".docx", ".txt", ".md"}


class OcrError(RuntimeError):
    pass


def tesseract_available(binary: str = "tesseract") -> bool:
    return shutil.which(binary) is not None or Path(binary).is_file()


def _tesseract_text(source: Path, binary: str = "tesseract", runner: Callable[..., Any] | None = None) -> str:
    command = [binary, str(source), "stdout", "-l", "bul+eng"]
    execute = runner or subprocess.run
    try:
        completed = execute(command, check=False, capture_output=True, text=True, timeout=40)
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise OcrError("tesseract не успя да прочете изображението") from exc
    if getattr(completed, "returncode", 1) != 0:
        # Bulgarian language pack may be missing; retry with English only.
        retry = [binary, str(source), "stdout", "-l", "eng"]
        completed = execute(retry, check=False, capture_output=True, text=True, timeout=40)
    text = str(getattr(completed, "stdout", "") or "").strip()
    if getattr(completed, "returncode", 1) != 0 and not text:
        raise OcrError("tesseract не върна текст")
    return text


def extract_ocr(
    settings: Settings,
    path: str,
    vision_runner: Callable[..., Any] | None = None,
    tesseract_runner: Callable[..., Any] | None = None,
    prefer: str = "auto",
) -> dict[str, Any]:
    raw = (path or "").strip()
    if not raw:
        raise OcrError("липсва път към файл")
    try:
        target = resolve_inside(settings.onyx_workspace_dir, raw)
    except DocumentError as exc:
        raise OcrError(str(exc)) from exc
    if not target.is_file():
        raise OcrError(f"файлът липсва: {target.name}")

    suffix = target.suffix.lower()
    if suffix in DOC_SUFFIXES:
        if suffix == ".txt" or suffix == ".md":
            text = target.read_text(encoding="utf-8", errors="replace")[:20000]
            return {
                "capability": 39,
                "path": str(target.relative_to(settings.onyx_workspace_dir.resolve())),
                "engine": "text",
                "text": text,
                "summary": text[:240],
            }
        try:
            payload = read_document(settings, raw)
        except DocumentError as exc:
            raise OcrError(str(exc)) from exc
        text = str(payload.get("text") or "")
        return {
            "capability": 39,
            "path": str(target.relative_to(settings.onyx_workspace_dir.resolve())),
            "engine": "document",
            "text": text,
            "summary": text[:240],
            "pages": payload.get("pages"),
        }

    if suffix not in IMAGE_SUFFIXES:
        raise OcrError("OCR приема PNG, JPG, WEBP, PDF, DOCX или текст")

    try:
        source = resolve_image(settings, raw)
    except VisionError as exc:
        raise OcrError(str(exc)) from exc

    engine_pref = (prefer or "auto").lower()
    if engine_pref in {"auto", "tesseract"} and (tesseract_runner is not None or tesseract_available(settings.onyx_tesseract_bin)):
        try:
            text = _tesseract_text(source, settings.onyx_tesseract_bin, runner=tesseract_runner)
            if text or engine_pref == "tesseract":
                return {
                    "capability": 39,
                    "path": str(source.relative_to(settings.onyx_workspace_dir.resolve())),
                    "engine": "tesseract",
                    "text": text,
                    "summary": text[:240],
                    "lines": [line for line in text.splitlines() if line.strip()],
                }
        except OcrError:
            if engine_pref == "tesseract":
                raise

    try:
        vision = analyze_image(
            settings,
            raw,
            mode="ocr_extract",
            runner=vision_runner,
            available_models=[] if vision_runner is not None else None,
        )
    except VisionError as exc:
        raise OcrError(
            "няма локален OCR: инсталирай tesseract или vision модела. " + str(exc)
        ) from exc
    findings = vision.get("findings") or {}
    text = str(findings.get("text") or vision.get("summary") or "")
    return {
        "capability": 39,
        "path": vision["path"],
        "engine": "vision",
        "text": text,
        "summary": str(vision.get("summary") or text)[:240],
        "lines": findings.get("lines") or [],
        "thumbnail": vision.get("thumbnail"),
        "model": vision.get("model"),
    }
