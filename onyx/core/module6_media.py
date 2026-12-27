"""Module 6 — images and multimedia for the site chat (items 36–41).

Local only: Pillow, Tesseract, ffmpeg/ffprobe, and optional Ollama
(onyx:pro / onyx:basic / onyx:vision). No paid or external APIs.
"""

from __future__ import annotations

import io
import json
import logging
import os
import re
import secrets
import shutil
import subprocess
import tempfile
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Callable

log = logging.getLogger("onyx.module6")

VIDEO_SUFFIXES = ("mp4", "mov", "mkv", "avi", "webm")
ALWAYS_VIDEO_SUFFIXES = ("mp4", "mov", "mkv", "avi")
IMAGE_SUFFIXES = ("jpg", "jpeg", "png", "webp")

FONT_CANDIDATES = (
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf",
)

SIGN_GLOSSARY = {
    "OPEN": "ОТВОРЕНО",
    "CLOSED": "ЗАТВОРЕНО",
    "EXIT": "ИЗХОД",
    "ENTRANCE": "ВХОД",
    "NO PARKING": "ПАРКИРАНЕТО ЗАБРАНЕНО",
    "FOR SALE": "ПРОДАВА СЕ",
    "SALE": "ПРОДАЖБА",
    "WELCOME": "ДОБРЕ ДОШЛИ",
    "STOP": "СТОП",
    "CAUTION": "ВНИМАНИЕ",
    "PRIVATE": "ЧАСТНА СОБСТВЕНОСТ",
    "PUSH": "БУТНИ",
    "PULL": "ДЪРПАЙ",
    "OFFICE": "ОФИС",
    "NO SMOKING": "ПУШЕНЕТО ЗАБРАНЕНО",
    "DANGER": "ОПАСНОСТ",
    "WARNING": "ПРЕДУПРЕЖДЕНИЕ",
}

_EDIT_RE = re.compile(
    r"(?:"
    r"редактир\w*\s+(?:снимк|изображен|картин|фото)|"
    r"замени\s+(?:само\s+)?(?:надписа|текста)|"
    r"замени.{0,40}надпис|"
    r"превед\w*\s+надписа|"
    r"превед\w*.{0,40}(?:снимк|табел|надпис)|"
    r"върни\s+(?:самата\s+)?снимк|"
    r"върни\s+(?:самото\s+)?изображен|"
    r"смени\s+(?:надписа|текста)|"
    r"replace\s+(?:the\s+)?(?:sign\s+)?text|"
    r"edit\s+(?:the\s+)?(?:image|photo|picture)|"
    r"translate\s+(?:the\s+)?(?:sign|text).{0,30}(?:image|photo|picture)|"
    r"завърт\w*|rotate|"
    r"черно[\s-]?бял|grayscale|grey\s*scale|"
    r"по-светл|по-тъмн|brighten|darken|"
    r"изрежи|crop|"
    r"преоразме|resize|умали|уголеми"
    r")",
    re.I,
)
_SIGN_REPLACE_RE = re.compile(
    r"замени|смени|превед\w*\s+надпис|надпис|табел|sign|translate.{0,20}(?:text|sign)|върни\s+(?:самата\s+)?снимк",
    re.I,
)
_BASIC_EDIT_RE = re.compile(
    r"завърт\w*|rotate|черно[\s-]?бял|grayscale|grey\s*scale|"
    r"по-светл|по-тъмн|brighten|darken|изрежи|crop|преоразме|resize|умали|уголеми",
    re.I,
)
_VIDEO_ASK_RE = re.compile(
    r"видео|клип|video|кадър|кадри|преход|цвят|цветове|какво\s+(?:се\s+)?случва|анализ",
    re.I,
)
_SHAPES_RE = re.compile(r"фигур|кръг|квадрат|триъгъл|вляво|вдясно|shape|left", re.I)
_RECEIPT_RE = re.compile(r"квитанц|касов\s+бон|receipt|номер.{0,20}дата|дата.{0,20}сума", re.I)
_SCREEN_RE = re.compile(
    r"екран|бутон|деактивиран|disabled|интерфейс|screenshot|ui\b|снимка\s+от\s+екрана",
    re.I,
)
_COLOR_BG = {
    "червен": (200, 30, 30),
    "зелен": (30, 160, 50),
    "син": (30, 60, 200),
    "жълт": (220, 200, 40),
    "бял": (240, 240, 240),
    "черен": (15, 15, 15),
    "оранжев": (230, 130, 30),
    "лилав": (140, 50, 180),
    "сив": (140, 140, 140),
}

Translator = Callable[[str], str | None]


def _which(binary: str) -> bool:
    return Path(binary).is_file() or shutil.which(binary) is not None


def ffmpeg_bin(settings: Any = None) -> str:
    return str(getattr(settings, "onyx_ffmpeg_bin", None) or "ffmpeg")


def ffprobe_bin(settings: Any = None) -> str:
    ffmpeg = ffmpeg_bin(settings)
    if ffmpeg.endswith("ffmpeg"):
        return ffmpeg[: -len("ffmpeg")] + "ffprobe"
    return "ffprobe"


def tesseract_bin(settings: Any = None) -> str:
    return str(getattr(settings, "onyx_tesseract_bin", None) or "tesseract")


def site_media_folder(settings: Any) -> Path:
    folder = Path(getattr(settings, "onyx_workspace_dir", Path("/opt/onyx/workspace"))) / "outputs" / "site-media"
    folder.mkdir(parents=True, exist_ok=True)
    return folder


def save_site_png(settings: Any, data: bytes, download_name: str = "edited.png") -> tuple[str, Path]:
    name = secrets.token_hex(16) + ".png"
    folder = site_media_folder(settings)
    path = folder / name
    path.write_bytes(data)
    if download_name:
        try:
            (folder / (name + ".name")).write_text(download_name, encoding="utf-8")
        except OSError:
            pass
    return name, path


def is_image_edit_request(question: str, has_image: bool = False) -> bool:
    if not has_image:
        return False
    text = question or ""
    return bool(_EDIT_RE.search(text) or _SIGN_REPLACE_RE.search(text) and re.search(r"снимк|табел|изображен|photo|image", text, re.I))


def wants_sign_text_replace(question: str) -> bool:
    text = question or ""
    if _BASIC_EDIT_RE.search(text) and not _SIGN_REPLACE_RE.search(text):
        return False
    return bool(_SIGN_REPLACE_RE.search(text) or re.search(r"редактир", text, re.I))


def is_video_analysis_request(question: str, has_video: bool = False) -> bool:
    if not has_video:
        return False
    text = question or ""
    return True


def is_shape_question(question: str) -> bool:
    return bool(_SHAPES_RE.search(question or ""))


def is_receipt_question(question: str) -> bool:
    return bool(_RECEIPT_RE.search(question or ""))


def is_screen_ui_question(question: str) -> bool:
    return bool(_SCREEN_RE.search(question or ""))


def classify_module6_intent(question: str, *, has_image: bool = False, has_video: bool = False) -> int | None:
    if has_video:
        return 40
    if is_image_edit_request(question, has_image):
        return 37
    if has_image and is_screen_ui_question(question):
        return 41
    if has_image and is_receipt_question(question):
        return 39
    if has_image and is_shape_question(question):
        return 38
    if has_image:
        return 36
    return None


def suffix_of(name: str | None) -> str:
    return Path(str(name or "")).suffix.lower().lstrip(".")


def looks_like_video_name(name: str | None, mime: str | None = None) -> bool:
    suffix = suffix_of(name)
    mime = str(mime or "").lower().split(";")[0].strip()
    if suffix in ALWAYS_VIDEO_SUFFIXES:
        return True
    if mime.startswith("video/") and suffix != "webm" and mime != "video/webm":
        return True
    if suffix == "webm" or mime in {"video/webm", "audio/webm"}:
        return False  # decided after probing the bytes
    return mime.startswith("video/")


def probe_has_video_stream(raw: bytes, settings: Any = None, suffix: str = "mp4") -> bool:
    probe = ffprobe_bin(settings)
    if not raw or not _which(probe):
        return suffix in ALWAYS_VIDEO_SUFFIXES
    with tempfile.TemporaryDirectory(prefix="onyx-probe-") as folder:
        path = Path(folder) / f"clip.{suffix or 'mp4'}"
        path.write_bytes(raw)
        try:
            done = subprocess.run(
                [
                    probe, "-v", "error", "-select_streams", "v:0",
                    "-show_entries", "stream=codec_type", "-of", "csv=p=0", str(path),
                ],
                capture_output=True, timeout=15, check=False,
            )
        except (OSError, subprocess.SubprocessError):
            return suffix in ALWAYS_VIDEO_SUFFIXES
        text = (done.stdout or b"").decode("utf-8", "replace").strip().lower()
        return "video" in text


def is_video_bytes(raw: bytes, name: str | None = None, mime: str | None = None, settings: Any = None) -> bool:
    suffix = suffix_of(name)
    mime = str(mime or "").lower().split(";")[0].strip()
    if suffix in ALWAYS_VIDEO_SUFFIXES or (mime.startswith("video/") and "webm" not in mime and suffix != "webm"):
        if suffix == "webm" or mime.endswith("webm"):
            return probe_has_video_stream(raw, settings, "webm")
        return True
    if suffix == "webm" or mime in {"video/webm", "audio/webm"} or mime == "video/webm":
        return probe_has_video_stream(raw, settings, "webm")
    if mime.startswith("video/"):
        return probe_has_video_stream(raw, settings, suffix or "mp4")
    return False


def glossary_translate(text: str) -> str | None:
    key = re.sub(r"[^A-Za-z ]+", " ", text or "")
    key = " ".join(key.split()).upper()
    if not key:
        return None
    if key in SIGN_GLOSSARY:
        return SIGN_GLOSSARY[key]
    # Prefer longer phrases first.
    for phrase, bg in sorted(SIGN_GLOSSARY.items(), key=lambda item: -len(item[0])):
        if phrase == key or phrase in key:
            return bg
    return None


def ollama_translate(text: str, settings: Any = None, models: tuple[str, ...] = ("onyx:pro", "onyx:basic")) -> str | None:
    base = str(getattr(settings, "ollama_url", None) or os.environ.get("OLLAMA_URL") or "http://127.0.0.1:11434").rstrip("/")
    prompt = (
        "Translate the following sign text into Bulgarian. Reply with only the Bulgarian translation, "
        "uppercase if the source is uppercase, no quotes.\n\n" + text
    )
    for model in models:
        payload = json.dumps({"model": model, "prompt": prompt, "stream": False, "options": {"temperature": 0.1}}).encode()
        req = urllib.request.Request(base + "/api/generate", data=payload, headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=8) as resp:
                data = json.loads(resp.read().decode("utf-8", "replace"))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError, ValueError):
            continue
        out = str(data.get("response") or "").strip().strip("\"'«»")
        if out:
            return out.splitlines()[0][:80]
    return None


def translate_to_bulgarian(text: str, settings: Any = None, translator: Translator | None = None) -> str:
    found = glossary_translate(text)
    if found:
        return found
    if translator:
        try:
            extra = translator(text)
        except Exception:  # noqa: BLE001
            extra = None
        if extra:
            return extra
    extra = ollama_translate(text, settings)
    return extra or text


def _load_font(size: int):
    from PIL import ImageFont

    for path in FONT_CANDIDATES:
        if Path(path).is_file():
            try:
                return ImageFont.truetype(path, size=size)
            except OSError:
                continue
    return ImageFont.load_default()


def _median_rgb(pixels: list[tuple[int, int, int]]) -> tuple[int, int, int]:
    if not pixels:
        return (255, 255, 255)
    rs = sorted(p[0] for p in pixels)
    gs = sorted(p[1] for p in pixels)
    bs = sorted(p[2] for p in pixels)
    mid = len(pixels) // 2
    return (rs[mid], gs[mid], bs[mid])


def _luma(rgb: tuple[int, int, int]) -> float:
    r, g, b = rgb
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def _contrast_color(bg: tuple[int, int, int], fg: tuple[int, int, int]) -> tuple[int, int, int]:
    if abs(_luma(bg) - _luma(fg)) >= 70:
        return fg
    return (0, 0, 0) if _luma(bg) >= 140 else (255, 255, 255)


def _sample_box_colors(image, box: tuple[int, int, int, int]) -> tuple[tuple[int, int, int], tuple[int, int, int]]:
    x0, y0, x1, y1 = box
    w, h = image.size
    rgb = image.convert("RGB")
    px = rgb.load()
    border: list[tuple[int, int, int]] = []
    inner: list[tuple[int, int, int]] = []
    pad = 3
    for x in range(max(0, x0 - pad), min(w, x1 + pad)):
        for y in (max(0, y0 - pad), min(h - 1, y1 + pad - 1)):
            border.append(px[x, y])
    for y in range(max(0, y0 - pad), min(h, y1 + pad)):
        for x in (max(0, x0 - pad), min(w - 1, x1 + pad - 1)):
            border.append(px[x, y])
    for y in range(max(0, y0), min(h, y1)):
        for x in range(max(0, x0), min(w, x1)):
            inner.append(px[x, y])
    bg = _median_rgb(border or inner)
    # Text pixels: those farther from the background colour.
    contrasting = [p for p in inner if abs(_luma(p) - _luma(bg)) >= 40] or inner
    # Prefer the darker or lighter cluster opposite the background.
    if _luma(bg) >= 128:
        contrasting = sorted(contrasting, key=_luma)[: max(1, len(contrasting) // 2)] or contrasting
    else:
        contrasting = sorted(contrasting, key=_luma, reverse=True)[: max(1, len(contrasting) // 2)] or contrasting
    fg = _contrast_color(bg, _median_rgb(contrasting))
    return bg, fg


def _fit_font(text: str, box_w: int, box_h: int):
    from PIL import ImageDraw, Image as PILImage

    dummy = PILImage.new("RGB", (max(box_w, 8), max(box_h, 8)))
    draw = ImageDraw.Draw(dummy)
    lo, hi = 8, max(10, min(box_h - 2, 160))
    best = _load_font(lo)
    while lo <= hi:
        mid = (lo + hi) // 2
        font = _load_font(mid)
        bbox = draw.textbbox((0, 0), text, font=font)
        tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
        if tw <= max(4, box_w - 4) and th <= max(4, box_h - 2):
            best = font
            lo = mid + 1
        else:
            hi = mid - 1
    return best


def tesseract_line_boxes(image_bytes: bytes, settings: Any = None) -> list[dict[str, Any]]:
    """Word boxes from local Tesseract, grouped into clean line boxes."""
    binary = tesseract_bin(settings)
    if not _which(binary):
        return []
    from PIL import Image

    with Image.open(io.BytesIO(image_bytes)) as src:
        image = src.convert("RGB")
        scale = 1.0
        if max(image.size) < 800:
            scale = 800 / max(image.size)
            image = image.resize((round(image.width * scale), round(image.height * scale)))
        gray = image.convert("L")
        with tempfile.TemporaryDirectory(prefix="onyx-tsv-") as folder:
            path = Path(folder) / "in.png"
            gray.save(path)
            done = None
            for psm in ("6", "7", "11"):
                try:
                    attempt = subprocess.run(
                        [binary, str(path), "stdout", "-l", "eng+bul", "--psm", psm, "tsv"],
                        capture_output=True, timeout=30, check=False,
                    )
                except (OSError, subprocess.SubprocessError) as exc:
                    log.warning("tesseract tsv failed: %s", exc)
                    continue
                text = (attempt.stdout or b"").decode("utf-8", "replace")
                words = [ln for ln in text.splitlines()[1:] if ln.strip() and not ln.endswith("\t")]
                if any(len(ln.split("\t")) >= 12 and ln.split("\t")[-1].strip() for ln in text.splitlines()[1:]):
                    done = attempt
                    break
                done = attempt
            if done is None:
                return []
    raw = (done.stdout or b"").decode("utf-8", "replace")
    rows = [line.split("\t") for line in raw.splitlines() if line.strip()]
    if not rows:
        return []
    header = rows[0]
    idx = {name: i for i, name in enumerate(header)}
    groups: dict[tuple[str, str, str], list[dict[str, Any]]] = {}
    for row in rows[1:]:
        if len(row) < 12:
            continue
        try:
            conf = float(row[idx.get("conf", 10)])
            text = row[idx.get("text", 11)].strip()
            left, top = int(row[idx.get("left", 6)]), int(row[idx.get("top", 7)])
            width, height = int(row[idx.get("width", 8)]), int(row[idx.get("height", 9)])
        except (ValueError, IndexError, KeyError):
            continue
        if not text or conf < 20:
            continue
        key = (row[idx.get("block_num", 2)], row[idx.get("par_num", 3)], row[idx.get("line_num", 4)])
        groups.setdefault(key, []).append(
            {"text": text, "left": left, "top": top, "width": width, "height": height, "conf": conf}
        )
    lines: list[dict[str, Any]] = []
    inv = 1.0 / scale
    for words in groups.values():
        words.sort(key=lambda item: item["left"])
        text = " ".join(item["text"] for item in words)
        left = min(item["left"] for item in words)
        top = min(item["top"] for item in words)
        right = max(item["left"] + item["width"] for item in words)
        bottom = max(item["top"] + item["height"] for item in words)
        lines.append(
            {
                "text": text,
                "box": (
                    max(0, int(left * inv)),
                    max(0, int(top * inv)),
                    int(right * inv),
                    int(bottom * inv),
                ),
            }
        )
    lines.sort(key=lambda item: (item["box"][1], item["box"][0]))
    return lines


def replace_sign_text(image_bytes: bytes, settings: Any = None, translator: Translator | None = None) -> tuple[bytes, list[dict[str, str]]]:
    from PIL import Image, ImageDraw

    with Image.open(io.BytesIO(image_bytes)) as src:
        image = src.convert("RGB")
    lines = tesseract_line_boxes(image_bytes, settings)
    draw = ImageDraw.Draw(image)
    replaced: list[dict[str, str]] = []
    pad = 4
    w, h = image.size
    for line in lines:
        original = line["text"]
        translated = translate_to_bulgarian(original, settings, translator)
        x0, y0, x1, y1 = line["box"]
        box = (max(0, x0 - pad), max(0, y0 - pad), min(w, x1 + pad), min(h, y1 + pad))
        bg, fg = _sample_box_colors(image, (x0, y0, x1, y1))
        draw.rectangle(box, fill=bg)
        font = _fit_font(translated, box[2] - box[0], box[3] - box[1])
        tb = draw.textbbox((0, 0), translated, font=font)
        tw, th = tb[2] - tb[0], tb[3] - tb[1]
        tx = box[0] + max(0, (box[2] - box[0] - tw) // 2) - tb[0]
        ty = box[1] + max(0, (box[3] - box[1] - th) // 2) - tb[1]
        draw.text((tx, ty), translated, font=font, fill=fg)
        replaced.append({"from": original, "to": translated})
    out = io.BytesIO()
    image.save(out, "PNG")
    return out.getvalue(), replaced


def apply_basic_edit(image_bytes: bytes, question: str) -> bytes:
    from PIL import Image, ImageEnhance, ImageOps

    with Image.open(io.BytesIO(image_bytes)) as src:
        image = src.convert("RGB")
    text = question or ""
    if re.search(r"завърт\w*|rotate", text, re.I):
        angle = 90
        found = re.search(r"(-?\d+)\s*(?:градус|deg|°)", text, re.I)
        if found:
            angle = int(found.group(1))
        elif re.search(r"наляво|ляво|left|обратно", text, re.I):
            angle = 90
        elif re.search(r"надясно|дясно|right", text, re.I):
            angle = -90
        image = image.rotate(angle, expand=True)
    if re.search(r"черно[\s-]?бял|grayscale|grey\s*scale", text, re.I):
        image = ImageOps.grayscale(image).convert("RGB")
    if re.search(r"по-светл|brighten", text, re.I):
        image = ImageEnhance.Brightness(image).enhance(1.35)
    if re.search(r"по-тъмн|darken", text, re.I):
        image = ImageEnhance.Brightness(image).enhance(0.7)
    if re.search(r"изрежи|crop", text, re.I):
        w, h = image.size
        image = image.crop((w // 10, h // 10, w - w // 10, h - h // 10))
    if re.search(r"преоразме|resize|умали|уголеми", text, re.I):
        w, h = image.size
        factor = 0.5 if re.search(r"умали", text, re.I) else 1.5 if re.search(r"уголеми", text, re.I) else 0.75
        found = re.search(r"(\d{2,4})\s*[x×]\s*(\d{2,4})", text)
        if found:
            image = image.resize((int(found.group(1)), int(found.group(2))))
        else:
            image = image.resize((max(1, int(w * factor)), max(1, int(h * factor))))
    out = io.BytesIO()
    image.save(out, "PNG")
    return out.getvalue()


def edit_image_for_site(
    image: bytes,
    prompt: str,
    settings: Any,
    translator: Translator | None = None,
) -> dict[str, Any]:
    """Edit an attached picture locally and store the PNG in the site media folder."""
    question = prompt or ""
    translations: list[dict[str, str]] = []
    if wants_sign_text_replace(question) or not _BASIC_EDIT_RE.search(question):
        edited, translations = replace_sign_text(image, settings, translator)
        if _BASIC_EDIT_RE.search(question):
            edited = apply_basic_edit(edited, question)
    else:
        edited = apply_basic_edit(image, question)
    name, path = save_site_png(settings, edited, "edited.png")
    return {
        "png": edited,
        "name": name,
        "path": path,
        "translations": translations,
        "changed": edited != image,
    }


def color_name_bg(rgb: tuple[float, float, float] | tuple[int, int, int]) -> str:
    r, g, b = [float(x) for x in rgb]
    mx, mn = max(r, g, b), min(r, g, b)
    sat = 0 if mx == 0 else (mx - mn) / mx
    val = mx / 255.0
    if val < 0.18:
        return "черен"
    if sat < 0.12:
        return "бял" if val > 0.82 else "сив"
    if r >= g and r >= b:
        if g > 140 and b < 100:
            return "жълт" if g > 170 else "оранжев"
        if b > 120 and g < 100:
            return "лилав"
        if g > 90 and r > 180:
            return "оранжев"
        return "червен"
    if g >= r and g >= b:
        return "зелен"
    if b >= r and b >= g:
        if r > 120:
            return "лилав"
        return "син"
    return "сив"


def _mean_rgb(image) -> tuple[float, float, float]:
    small = image.convert("RGB").resize((32, 32))
    pixels = list(small.getdata())
    n = max(1, len(pixels))
    r = sum(p[0] for p in pixels) / n
    g = sum(p[1] for p in pixels) / n
    b = sum(p[2] for p in pixels) / n
    return (r, g, b)


def _mad(a, b) -> float:
    from PIL import ImageChops, ImageStat

    left = a.convert("RGB").resize((64, 64))
    right = b.convert("RGB").resize((64, 64))
    diff = ImageChops.difference(left, right)
    stat = ImageStat.Stat(diff)
    return sum(stat.mean) / 3.0


def probe_duration(path: Path, settings: Any = None) -> float:
    probe = ffprobe_bin(settings)
    done = subprocess.run(
        [probe, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
        capture_output=True, timeout=15, check=False,
    )
    try:
        return max(0.1, float((done.stdout or b"0").decode().strip() or 0))
    except ValueError:
        return 0.1


def sample_times(duration: float) -> list[float]:
    duration = max(0.1, float(duration))
    times: list[float] = []
    if duration <= 12:
        times.extend([0.5, 1.5, 2.0, 2.5, 3.5, 4.0, 4.5, 5.5])
        second = 0
        while second <= duration + 1e-6:
            times.append(float(second))
            second += 1
    else:
        for i in range(8):
            times.append(duration * (i + 0.5) / 8)
    cleaned = []
    for t in times:
        stamp = min(max(t, 0.0), max(duration - 0.05, 0.0))
        if not cleaned or abs(stamp - cleaned[-1]) > 0.04:
            cleaned.append(round(stamp, 3))
        elif stamp not in cleaned:
            cleaned.append(round(stamp, 3))
    return sorted(set(cleaned))


def extract_frame(video: Path, stamp: float, dest: Path, settings: Any = None) -> bool:
    ffmpeg = ffmpeg_bin(settings)
    try:
        done = subprocess.run(
            [
                ffmpeg, "-y", "-ss", f"{stamp:.3f}", "-i", str(video),
                "-frames:v", "1", "-q:v", "2", str(dest),
            ],
            capture_output=True, timeout=20, check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return False
    return dest.is_file() and dest.stat().st_size > 32 and done.returncode == 0


def _ordinal_second(second: float) -> str:
    n = int(round(second))
    names = {
        1: "1-вата",
        2: "2-рата",
        3: "3-тата",
        4: "4-тата",
        5: "5-тата",
        6: "6-тата",
        7: "7-мата",
        8: "8-мата",
        9: "9-тата",
        10: "10-тата",
    }
    return names.get(n, f"{n}-тата")


def maybe_vision_notes(frames: list[tuple[float, Path]], settings: Any = None) -> str:
    """Optional onyx:vision enrichment. Failures are ignored."""
    base = str(getattr(settings, "ollama_url", None) or "http://127.0.0.1:11434").rstrip("/")
    model = str(getattr(settings, "onyx_vision_model", None) or "onyx:vision")
    notes: list[str] = []
    import base64

    for stamp, path in frames[:3]:
        try:
            raw = path.read_bytes()
        except OSError:
            continue
        payload = json.dumps(
            {
                "model": model,
                "prompt": f"Describe this video frame at {stamp:.1f}s in one short Bulgarian sentence.",
                "images": [base64.b64encode(raw).decode()],
                "stream": False,
            }
        ).encode()
        req = urllib.request.Request(base + "/api/generate", data=payload, headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=4) as resp:
                data = json.loads(resp.read().decode("utf-8", "replace"))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError, ValueError):
            return ""
        text = str(data.get("response") or "").strip()
        if text:
            notes.append(f"{stamp:.1f}s: {text.splitlines()[0][:180]}")
    return "\n".join(notes)


def analyze_video_for_site(video: bytes, prompt: str, settings: Any, suffix: str = "mp4") -> dict[str, Any]:
    from PIL import Image

    ffmpeg = ffmpeg_bin(settings)
    if not _which(ffmpeg) or not _which(ffprobe_bin(settings)):
        return {"ok": False, "answer": "ffmpeg не е наличен на сървъра, затова видеото не може да се анализира локално.", "frames": []}
    with tempfile.TemporaryDirectory(prefix="onyx-video-") as folder:
        root = Path(folder)
        src = root / f"clip.{suffix or 'mp4'}"
        src.write_bytes(video)
        duration = probe_duration(src, settings)
        stamps = sample_times(duration)
        frames_meta: list[dict[str, Any]] = []
        opened: list[tuple[float, Any, Path]] = []
        for stamp in stamps:
            dest = root / f"f{stamp:.3f}.png"
            if not extract_frame(src, stamp, dest, settings):
                continue
            with Image.open(dest) as frame:
                rgb_image = frame.convert("RGB")
                mean = _mean_rgb(rgb_image)
                frames_meta.append(
                    {
                        "t": stamp,
                        "mean_rgb": [round(mean[0], 1), round(mean[1], 1), round(mean[2], 1)],
                        "color": color_name_bg(mean),
                    }
                )
                opened.append((stamp, rgb_image.copy(), dest))
        transitions: list[dict[str, Any]] = []
        for i in range(1, len(opened)):
            prev_t, prev_im, _ = opened[i - 1]
            cur_t, cur_im, _ = opened[i]
            delta = _mad(prev_im, cur_im)
            prev_color = frames_meta[i - 1]["color"]
            cur_color = frames_meta[i]["color"]
            frames_meta[i]["mad"] = round(delta, 2)
            if delta >= 18 and prev_color != cur_color:
                transitions.append(
                    {
                        "t": cur_t,
                        "from": prev_color,
                        "to": cur_color,
                        "mad": round(delta, 2),
                    }
                )
        vision = maybe_vision_notes([(t, p) for t, _, p in opened], settings)
        lines = [
            f"Прегледах видеото локално ({duration:.1f} s) кадър по кадър.",
            "",
        ]
        for frame in frames_meta:
            rgb = frame["mean_rgb"]
            lines.append(
                f"- {frame['t']:.1f} s: преобладаващ цвят {frame['color']} "
                f"(средно RGB {rgb[0]:.0f}, {rgb[1]:.0f}, {rgb[2]:.0f})"
            )
        lines.append("")
        if transitions:
            lines.append("Открити преходи:")
            for item in transitions:
                lines.append(
                    f"- около {_ordinal_second(item['t'])} секунда: промяна от {item['from']} към {item['to']}"
                )
        else:
            lines.append("Не открих рязка смяна на преобладаващия цвят между съседните кадри.")
        if vision:
            lines.extend(["", "Допълнителен поглед от локалния vision модел:", vision])
        answer = "\n".join(lines)
        return {
            "ok": True,
            "duration": duration,
            "frames": frames_meta,
            "transitions": transitions,
            "answer": answer,
        }


def vision_prompt_for_question(question: str) -> str:
    ask = question or "Опиши какво виждаш."
    if is_screen_ui_question(ask):
        return (
            "Ти гледаш тестова снимка от екран / потребителски интерфейс. "
            "Изброй ВСИЧКИ видими бутони с точните им надписи. "
            "Кажи ясно кой бутон е деактивиран или сив (disabled / grayed out) и защо личи. "
            "Не пропускай бутон. Отговори на български.\n\n"
            "Въпрос: " + ask
        )
    if is_receipt_question(ask):
        return (
            "Ти гледаш измислена квитанция. Извлечи структурирано: Номер, Дата, Сума. "
            "Ако някое поле е нечетливо, замъглено или липсва, напиши точно: нечетливо. "
            "Не измисляй стойности. Отговори на български в редове:\n"
            "Номер: ...\nДата: ...\nСума: ...\n\n"
            "Въпрос: " + ask
        )
    if is_shape_question(ask):
        return (
            "Ти гледаш картинка с геометрични фигури. Назови ВСИЧКИ фигури. "
            "Подреди ги отляво надясно и кажи ясно коя фигура е най-вляво. "
            "Не измисляй фигури, които ги няма. Отговори на български.\n\n"
            "Въпрос: " + ask
        )
    return (
        "Ти гледаш прикачената снимка. Отговори на български, подробно и точно само по това, което се вижда: "
        "основни обекти, хора, текст (препиши го дословно), цветове, обстановка, стил. Не измисляй.\n\n"
        "Въпрос на служителя: " + ask
    )


def parse_receipt_fields(ocr_text: str) -> dict[str, str]:
    text = ocr_text or ""
    number = "нечетливо"
    date = "нечетливо"
    amount = "нечетливо"
    num = re.search(r"(?:номер|№|no\.?|number)\s*[:#]?\s*([A-Z0-9\-\/]{2,})", text, re.I)
    if not num:
        num = re.search(r"\b(\d{4,})\b", text)
    if num and not re.search(r"[?]{2,}|█|░", num.group(1)):
        number = num.group(1)
    dt = re.search(r"\b(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})\b", text)
    if dt:
        date = dt.group(1)
    text_no_dates = re.sub(r"\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b", " ", text)
    money = re.search(
        r"(?:сума|total|общо|всичко|платено)\s*[:\-]?\s*(\d+(?:[.,]\d{1,2})?)(?:\s*(лв\.?|€|eur|bgn))?",
        text_no_dates,
        re.I,
    )
    if not money:
        money = re.search(r"(\d+[.,]\d{2})\s*(лв\.?|€|eur|bgn)", text_no_dates, re.I)
    if not money:
        money = re.search(r"\b(\d+[.,]\d{2})\b(?!\.\d)", text_no_dates)
    if money:
        amount = money.group(1)
        currency = money.group(2) if money.lastindex and money.lastindex >= 2 else None
        if currency:
            amount = f"{amount} {currency}"
    if re.search(r"нечетлив|blur|█|░|\?\?\?", text, re.I):
        if number != "нечетливо" and re.search(r"номер.{0,12}(?:нечет|\?)", text, re.I):
            number = "нечетливо"
    return {"number": number, "date": date, "amount": amount}


def detect_receipt_blur_notes(raw: bytes) -> list[str]:
    """Flag receipt bands whose edges are much weaker than the sharpest text band."""
    from PIL import Image, ImageFilter, ImageStat

    notes: list[str] = []
    try:
        with Image.open(io.BytesIO(raw)) as src:
            gray = src.convert("L")
    except Exception:  # noqa: BLE001 - unreadable bytes are not a receipt
        return notes
    width, height = gray.size
    if width < 1 or height < 8:
        return notes
    band_h = max(1, height // 8)
    bands: list[dict[str, float | int | bool]] = []
    for index in range(8):
        y0 = index * band_h
        y1 = height if index == 7 else min(height, (index + 1) * band_h)
        crop = gray.crop((0, y0, width, max(y0 + 1, y1)))
        lum = ImageStat.Stat(crop)
        mean_lum = float(lum.mean[0])
        std_lum = float(lum.stddev[0])
        edges = crop.filter(ImageFilter.FIND_EDGES)
        edge_mean = float(ImageStat.Stat(edges).mean[0])
        bands.append(
            {
                "index": index,
                "mean_lum": mean_lum,
                "std_lum": std_lum,
                "edge_mean": edge_mean,
                "blank": not (mean_lum < 252.0 and std_lum > 4.0),
            }
        )
    content = [band for band in bands if not band["blank"]]
    if not content:
        return notes
    max_edge = max(float(band["edge_mean"]) for band in content)
    if max_edge <= 8.0:
        return notes
    seen: set[str] = set()
    for band in content:
        edge_mean = float(band["edge_mean"])
        std_lum = float(band["std_lum"])
        if edge_mean / max_edge < 0.35 and std_lum < 38.0:
            index = int(band["index"])
            if index <= 2:
                pos = "горната част"
            elif index <= 4:
                pos = "средната част"
            else:
                pos = "долната част"
            if pos in seen:
                continue
            seen.add(pos)
            notes.append(f"Замъглен/нечетлив ред в {pos} на бележката — нечетливо.")
    return notes


def format_receipt_answer(fields: dict[str, str], ocr_text: str = "", blur_notes: list[str] | None = None) -> str:
    number = fields.get("number") or "нечетливо"
    date = fields.get("date") or "нечетливо"
    amount = fields.get("amount") or "нечетливо"
    lines = [
        "Разчетох квитанцията локално:",
        f"Номер: {number}",
        f"Дата: {date}",
        f"Сума: {amount}",
    ]
    notes: list[str] = []
    missing = [
        label
        for label, value in (("Номер", number), ("Дата", date), ("Сума", amount))
        if not value or value == "нечетливо"
    ]
    if missing:
        notes.append(", ".join(missing) + " — нечетливо")
    for note in blur_notes or []:
        text = str(note or "").strip()
        if text and text not in notes:
            notes.append(text)
    if notes:
        illegible = "; ".join(notes)
    else:
        illegible = "Няма нечетливи места — всички полета са четливи."
    lines.append(f"- **Нечетливи места:** {illegible}")
    if ocr_text.strip():
        lines.extend(["", "Прочетен текст:", ocr_text.strip()[:1500]])
    return "\n".join(lines)
