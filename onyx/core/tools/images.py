"""Local image edit with Pillow and optional local CPU generation."""

from __future__ import annotations

import subprocess
import uuid
from pathlib import Path
from typing import Any

from core.config import Settings
from core.tools.documents import DocumentError, resolve_inside, workspace_paths


class ImageError(RuntimeError):
    pass


def _outputs(settings: Settings) -> Path:
    paths = workspace_paths(settings)
    paths["outputs"].mkdir(parents=True, exist_ok=True)
    return paths["outputs"]


def _open_image(settings: Settings, path: str):
    from PIL import Image

    source = resolve_inside(settings.onyx_workspace_dir, path)
    if not source.is_file():
        raise ImageError(f"изображението липсва: {source.name}")
    return Image.open(source), source


def edit_image(
    settings: Settings,
    path: str,
    action: str,
    output_name: str | None = None,
    width: int | None = None,
    height: int | None = None,
    box: list[int] | None = None,
    angle: float | None = None,
    text: str | None = None,
    brightness: float | None = None,
    contrast: float | None = None,
    image_filter: str | None = None,
    fmt: str | None = None,
) -> dict[str, Any]:
    from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

    image, _source = _open_image(settings, path)
    action_l = (action or "").lower()
    if action_l == "resize":
        image = image.resize((int(width or image.width), int(height or image.height)))
    elif action_l == "crop":
        if not box or len(box) != 4:
            raise ImageError("crop изисква box [left, top, right, bottom]")
        image = image.crop(tuple(int(v) for v in box))
    elif action_l == "rotate":
        image = image.rotate(float(angle or 90), expand=True)
    elif action_l in {"text", "watermark"}:
        overlay = image.convert("RGBA")
        draw = ImageDraw.Draw(overlay)
        draw.text((12, 12), text or "Onyx 7.3", fill=(255, 255, 255, 180), font=ImageFont.load_default())
        image = overlay.convert("RGB")
    elif action_l == "brightness":
        image = ImageEnhance.Brightness(image).enhance(float(brightness or 1.2))
    elif action_l == "contrast":
        image = ImageEnhance.Contrast(image).enhance(float(contrast or 1.2))
    elif action_l == "filter":
        chosen = (image_filter or "sharpen").lower()
        mapping = {
            "sharpen": ImageFilter.SHARPEN,
            "blur": ImageFilter.BLUR,
            "contour": ImageFilter.CONTOUR,
            "detail": ImageFilter.DETAIL,
        }
        if chosen not in mapping:
            raise ImageError("непознат филтър")
        image = image.filter(mapping[chosen])
    elif action_l == "convert":
        pass
    else:
        raise ImageError("поддържат се resize, crop, rotate, text, watermark, brightness, contrast, filter, convert")

    ext = (fmt or Path(output_name or path).suffix.lstrip(".") or "png").lower()
    if ext == "jpg":
        ext = "jpeg"
    if ext not in {"png", "jpeg", "webp"}:
        raise ImageError("изходни формати: PNG, JPG, WEBP")
    filename = output_name or f"edit-{uuid.uuid4().hex[:8]}.{ 'jpg' if ext == 'jpeg' else ext }"
    if Path(filename).name != filename or ".." in filename:
        raise ImageError("невалидно име на файл")
    target = resolve_inside(_outputs(settings), filename)
    save_kwargs = {"format": ext.upper() if ext != "jpeg" else "JPEG"}
    to_save = image.convert("RGB") if ext in {"jpeg", "webp"} else image
    to_save.save(target, **save_kwargs)
    return {"path": str(target), "action": action_l, "format": ext, "size": list(to_save.size)}


def generate_image(
    settings: Settings,
    prompt: str,
    output_name: str | None = None,
    runner: Any | None = None,
) -> dict[str, Any]:
    if not (prompt or "").strip():
        raise ImageError("празен prompt")
    filename = output_name or f"gen-{uuid.uuid4().hex[:8]}.png"
    if Path(filename).name != filename or ".." in filename:
        raise ImageError("невалидно име на файл")
    target = resolve_inside(_outputs(settings), filename)
    backend = (settings.onyx_image_backend or "sdcpp").lower()
    timeout = int(settings.onyx_image_timeout)
    if backend == "diffusers":
        return _generate_diffusers(settings, prompt, target)
    binary = Path(settings.onyx_sd_bin)
    model = Path(settings.onyx_sd_model)
    if not binary.is_file() or not model.is_file():
        raise ImageError("липсва локален stable-diffusion.cpp binary или модел")
    command = [
        str(binary),
        "-m",
        str(model),
        "-p",
        prompt,
        "-o",
        str(target),
        "-W",
        "512",
        "-H",
        "512",
        "-t",
        "10",
    ]
    execute = runner or _run
    try:
        completed = execute(command, timeout=timeout)
    except subprocess.TimeoutExpired as exc:
        raise ImageError("timeout при локално генериране на изображение") from exc
    if getattr(completed, "returncode", 1) != 0 or not target.is_file():
        raise ImageError("локалното генериране не създаде PNG")
    return {"path": str(target), "backend": "sdcpp", "prompt": prompt}


def _generate_diffusers(settings: Settings, prompt: str, target: Path) -> dict[str, Any]:
    try:
        import torch
        from diffusers import AutoPipelineForText2Image
    except ImportError as exc:
        raise ImageError("diffusers CPU backend не е инсталиран") from exc
    model_id = settings.onyx_sd_model
    pipe = AutoPipelineForText2Image.from_pretrained(model_id, torch_dtype=torch.float32)
    pipe = pipe.to("cpu")
    image = pipe(prompt, num_inference_steps=4).images[0]
    image.save(target)
    return {"path": str(target), "backend": "diffusers", "prompt": prompt}


def _run(command: list[str], timeout: int) -> subprocess.CompletedProcess[str]:
    return subprocess.run(command, check=False, capture_output=True, text=True, timeout=timeout)
