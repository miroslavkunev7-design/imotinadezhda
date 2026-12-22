"""Local computer vision through Ollama VLM. No cloud vision APIs."""

from __future__ import annotations

import base64
import io
import json
import uuid
from pathlib import Path
from typing import Any, Callable

import httpx

from core.config import Settings
from core.llm import parse_json_object
from core.tools.documents import DocumentError, resolve_inside, workspace_paths

IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg", ".webp"}
MODES = ("describe", "objects", "ocr_extract", "real_estate_inspect", "car_damage_inspect")
MAX_SIDE = 1280
JPEG_QUALITY = 82
MAX_IMAGE_BYTES = 12 * 1024 * 1024
VISION_FALLBACKS = ("onyx:vision", "qwen2.5vl:7b", "qwen2.5vl:3b")

MODE_PROMPTS = {
    "describe": (
        "Опиши снимката на български. Върни JSON: "
        '{"summary":"...","details":["..."],"setting":"..."}'
    ),
    "objects": (
        "Изброй обектите на снимката. Върни JSON: "
        '{"summary":"...","objects":[{"name":"...","count":1,"where":"..."}]}'
    ),
    "ocr_extract": (
        "Прочети целия видим текст от снимката. Върни JSON: "
        '{"summary":"...","text":"...","lines":["..."]}'
    ),
    "real_estate_inspect": (
        "Огледай имота на снимката като брокер. Върни JSON: "
        '{"summary":"...","rooms":["..."],"condition":"...","issues":["..."],'
        '"features":["..."],"next_steps":["..."]}'
    ),
    "car_damage_inspect": (
        "Огледай автомобила за щети. Върни JSON: "
        '{"summary":"...","damages":[{"part":"...","severity":"леко|средно|тежко","note":"..."}],'
        '"safe_to_drive":true,"next_steps":["..."]}'
    ),
}


class VisionError(RuntimeError):
    pass


def vision_setup_hint() -> str:
    return (
        "липсва локален vision модел. Пусни: "
        "ollama pull qwen2.5vl:7b && ollama create onyx:vision -f onyx/modelfiles/onyx-vision.Modelfile"
    )


def list_ollama_models(settings: Settings, timeout: float = 1.5) -> list[str]:
    try:
        response = httpx.get(f"{settings.ollama_url.rstrip('/')}/api/tags", timeout=timeout)
        response.raise_for_status()
        rows = response.json().get("models") or []
    except (httpx.HTTPError, ValueError, TypeError):
        return []
    names: list[str] = []
    for row in rows:
        name = str((row or {}).get("name") or "").strip()
        if name:
            names.append(name)
    return names


def _normalize_model(name: str) -> str:
    return (name or "").strip()


def resolve_vision_model(settings: Settings, available: list[str] | None = None) -> dict[str, Any]:
    names = {_normalize_model(item) for item in (available if available is not None else list_ollama_models(settings))}
    preferred = [_normalize_model(settings.onyx_vision_model), *VISION_FALLBACKS]
    seen: set[str] = set()
    for candidate in preferred:
        if not candidate or candidate in seen:
            continue
        seen.add(candidate)
        if any(item == candidate or item.startswith(f"{candidate}:") or item.split(":")[0] == candidate for item in names):
            match = next(
                item
                for item in names
                if item == candidate or item.startswith(f"{candidate}:") or item.split(":")[0] == candidate
            )
            return {"model": match, "fallback": match != settings.onyx_vision_model, "available": sorted(names)}
    return {
        "model": settings.onyx_vision_model,
        "fallback": True,
        "available": sorted(names),
        "missing": True,
        "reason": vision_setup_hint(),
    }


def resolve_image(settings: Settings, path: str) -> Path:
    raw = (path or "").strip()
    if not raw:
        raise VisionError("липсва път към изображение")
    try:
        target = resolve_inside(settings.onyx_workspace_dir, raw)
    except DocumentError as exc:
        raise VisionError(str(exc)) from exc
    if not target.is_file():
        raise VisionError(f"изображението липсва: {target.name}")
    if target.suffix.lower() not in IMAGE_SUFFIXES:
        raise VisionError("поддържат се PNG, JPG и WEBP")
    if target.stat().st_size > MAX_IMAGE_BYTES:
        raise VisionError("изображението е твърде голямо за локален анализ")
    return target


def prepare_image(source: Path, max_side: int = MAX_SIDE) -> dict[str, Any]:
    from PIL import Image, ImageOps

    try:
        image = Image.open(source)
        image = ImageOps.exif_transpose(image)
        image.load()
    except Exception as exc:
        raise VisionError("файлът не е валидно изображение") from exc
    original = image.size
    rgb = image.convert("RGB")
    rgb.thumbnail((max_side, max_side))
    buffer = io.BytesIO()
    rgb.save(buffer, format="JPEG", quality=JPEG_QUALITY, optimize=True)
    payload = buffer.getvalue()
    return {
        "bytes": payload,
        "base64": base64.b64encode(payload).decode("ascii"),
        "width": rgb.width,
        "height": rgb.height,
        "original_size": list(original),
        "format": "jpeg",
    }


def save_thumbnail(settings: Settings, prepared: dict[str, Any], stem: str | None = None) -> str:
    paths = workspace_paths(settings)
    paths["outputs"].mkdir(parents=True, exist_ok=True)
    name = f"{stem or 'vision'}-{uuid.uuid4().hex[:8]}.jpg"
    target = resolve_inside(paths["outputs"], name)
    target.write_bytes(prepared["bytes"])
    return str(target.relative_to(paths["root"]))


def mode_prompt(mode: str, extra: str | None = None) -> str:
    chosen = (mode or "describe").strip().lower()
    if chosen not in MODES:
        raise VisionError("режими: describe, objects, ocr_extract, real_estate_inspect, car_damage_inspect")
    prompt = MODE_PROMPTS[chosen]
    if extra and extra.strip():
        prompt = f"{prompt}\nДопълнителна задача: {extra.strip()}"
    return prompt + "\nОтговори само с JSON на български."


def ask_vision(
    settings: Settings,
    prompt: str,
    image_b64: str,
    model: str | None = None,
    runner: Callable[..., Any] | None = None,
) -> str:
    chosen = model or settings.onyx_vision_model
    if runner is not None:
        return str(runner(prompt=prompt, image_b64=image_b64, model=chosen) or "")
    payload = {
        "model": chosen,
        "stream": False,
        "think": False,
        "messages": [{"role": "user", "content": prompt, "images": [image_b64]}],
        "options": {"temperature": 0.1, "num_predict": 900},
    }
    try:
        response = httpx.post(
            f"{settings.ollama_url.rstrip('/')}/api/chat",
            json=payload,
            timeout=float(settings.onyx_vision_timeout),
        )
    except httpx.HTTPError as exc:
        raise VisionError(vision_setup_hint()) from exc
    if response.status_code >= 400:
        raise VisionError(vision_setup_hint())
    try:
        data = response.json()
    except ValueError as exc:
        raise VisionError("локалният vision модел върна невалиден отговор") from exc
    content = str(((data.get("message") or {}).get("content")) or data.get("response") or "").strip()
    if not content:
        raise VisionError("празен отговор от локалния vision модел")
    return content


def parse_findings(text: str, mode: str) -> dict[str, Any]:
    parsed = parse_json_object(text)
    if parsed:
        return parsed
    cleaned = (text or "").strip()
    if mode == "ocr_extract":
        return {"summary": cleaned[:240], "text": cleaned, "lines": [line for line in cleaned.splitlines() if line.strip()]}
    return {"summary": cleaned[:500] or "няма описание", "details": [cleaned] if cleaned else []}


def analyze_image(
    settings: Settings,
    path: str,
    mode: str = "describe",
    prompt: str | None = None,
    runner: Callable[..., Any] | None = None,
    available_models: list[str] | None = None,
) -> dict[str, Any]:
    source = resolve_image(settings, path)
    chosen_mode = (mode or "describe").strip().lower()
    instruction = mode_prompt(chosen_mode, prompt)
    prepared = prepare_image(source)
    if runner is not None:
        resolved = {"model": settings.onyx_vision_model, "fallback": False, "available": available_models or []}
    else:
        resolved = resolve_vision_model(settings, available_models)
        if resolved.get("missing"):
            raise VisionError(str(resolved.get("reason") or vision_setup_hint()))
    raw = ask_vision(settings, instruction, prepared["base64"], model=str(resolved["model"]), runner=runner)
    findings = parse_findings(raw, chosen_mode)
    thumbnail = save_thumbnail(settings, prepared, stem="vision")
    summary = str(findings.get("summary") or findings.get("text") or raw)[:800]
    return {
        "capability": 38,
        "path": str(source.relative_to(settings.onyx_workspace_dir.resolve())),
        "mode": chosen_mode,
        "model": resolved["model"],
        "fallback": bool(resolved.get("fallback")),
        "thumbnail": thumbnail,
        "resized": {"width": prepared["width"], "height": prepared["height"], "original": prepared["original_size"]},
        "summary": summary,
        "findings": findings,
        "raw": raw[:4000],
    }


def vision_status(settings: Settings, available_models: list[str] | None = None) -> dict[str, Any]:
    resolved = resolve_vision_model(settings, available_models)
    return {
        "ok": True,
        "capability": 38,
        "model": resolved.get("model"),
        "ready": not resolved.get("missing"),
        "fallback": bool(resolved.get("fallback")),
        "available": resolved.get("available") or [],
        "setup": vision_setup_hint(),
        "modes": list(MODES),
    }
