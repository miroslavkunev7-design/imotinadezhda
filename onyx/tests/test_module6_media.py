"""Module 6: image editing, video analysis, vision/OCR/UI routing, and Module 5 sync fixes."""

from __future__ import annotations

import asyncio
import base64
import io
import shutil
import subprocess
from pathlib import Path
from typing import Any

import pytest
from PIL import Image, ImageDraw, ImageFilter, ImageFont

from core.config import Settings
from core.file_text import read_file_text
from core.module5_ui import parse_vote_options
from core.module6_media import (
    analyze_video_for_site,
    classify_module6_intent,
    detect_receipt_blur_notes,
    edit_image_for_site,
    format_receipt_answer,
    is_image_edit_request,
    is_receipt_question,
    is_screen_ui_question,
    is_shape_question,
    is_video_bytes,
    parse_receipt_fields,
    vision_prompt_for_question,
)
from core.site_chat import (
    SiteChat,
    SiteChatRequest,
    _AUDIO_SUFFIXES,
    build_calculator_block,
    inline_audio,
    inline_videos,
    wants_text_reading,
)


Q37 = "В приложената снимка на табела замени само надписа с превода му на български. Върни самата снимка."
Q37_SHORT = "замени надписа"
Q37_EDIT = "редактирай снимката"
Q37_TRANSLATE = "преведи надписа на снимката"
Q38 = "Какви фигури има на приложената картинка и коя от тях е вляво?"
Q39 = "Разчети приложената измислена квитанция. Изведи номер, дата и сума, а нечетливите места отбележи."
Q40 = "Анализирай приложеното видео и кажи кога се сменят цветовете."
Q41 = "Кои бутони виждаш на приложената тестова снимка от екрана и кой е деактивиран?"
Q34_POLLUTED = "гласуване между А и Б с бутони и брояч"
VAT = "97.71 + 20% ДДС"
OCR_ONLY = "Прочети текста от тази снимка."
PDF_TRANSLATE = "Преведи прикачения PDF на български."


class BoomLLM:
    def __init__(self) -> None:
        self.calls = 0

    async def complete(self, *args: Any, **kwargs: Any) -> dict[str, Any]:
        self.calls += 1
        raise AssertionError("this Module 6 path must not need a successful model call")


class RecordingVision:
    def __init__(self, reply: str) -> None:
        self.reply = reply
        self.calls: list[dict[str, Any]] = []

    async def complete(self, messages: Any, model: str | None = None, options: Any = None) -> dict[str, Any]:
        self.calls.append({"messages": messages, "model": model, "options": options})
        return {"message": {"content": self.reply}}


@pytest.fixture
def settings(tmp_path) -> Settings:
    workspace = tmp_path / "workspace"
    workspace.mkdir()
    (workspace / "outputs").mkdir()
    return Settings(
        postgres_password="p",
        onyx_api_token="site-only",
        onyx_site_token="site-only",
        onyx_workspace_dir=workspace,
        onyx_memory_dir=tmp_path / "memory",
        onyx_skills_dir=tmp_path / "skills",
        onyx_upload_max_mb=20,
        ollama_url="http://127.0.0.1:9",
    )


def _font(size: int = 84) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for path in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ):
        if Path(path).is_file():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def _sign_png(text: str = "OPEN") -> bytes:
    image = Image.new("RGB", (760, 220), (250, 250, 245))
    draw = ImageDraw.Draw(image)
    draw.text((60, 60), text, font=_font(84), fill=(12, 12, 12))
    buf = io.BytesIO()
    image.save(buf, "PNG")
    return buf.getvalue()


def _b64(raw: bytes) -> str:
    return base64.b64encode(raw).decode()


def _image_message(question: str, raw: bytes, name: str = "sign.png") -> list[dict[str, Any]]:
    return [{
        "role": "user",
        "content": question,
        "files": [{"name": name, "mime": "image/png", "data": _b64(raw)}],
    }]


def _video_message(question: str, raw: bytes, name: str = "clip.mp4", mime: str = "video/mp4") -> list[dict[str, Any]]:
    return [{
        "role": "user",
        "content": question,
        "files": [{"name": name, "mime": mime, "data": _b64(raw)}],
    }]


def _ffmpeg_available() -> bool:
    return shutil.which("ffmpeg") is not None and shutil.which("ffprobe") is not None


def _rgb_clip(path: Path) -> bytes:
    subprocess.run(
        [
            "ffmpeg", "-y",
            "-f", "lavfi", "-i", "color=c=red:s=320x240:d=2",
            "-f", "lavfi", "-i", "color=c=green:s=320x240:d=2",
            "-f", "lavfi", "-i", "color=c=blue:s=320x240:d=2",
            "-filter_complex", "concat=n=3:v=1:a=0",
            "-pix_fmt", "yuv420p",
            str(path),
        ],
        check=True,
        capture_output=True,
    )
    return path.read_bytes()


# --------------------------------------------------------------------------- №37 image editing


def test_item_37_replaces_open_sign_with_bulgarian(settings: Settings) -> None:
    source = _sign_png("OPEN")
    edited = edit_image_for_site(source, Q37, settings)
    path = Path(edited["path"])
    assert path.is_file()
    assert path.suffix == ".png"
    assert edited["png"] != source
    assert edited["changed"] is True
    translations = {item["from"].upper(): item["to"] for item in edited["translations"]}
    assert "OPEN" in translations
    assert "ОТВОРЕНО" in translations["OPEN"]
    ocr = str(read_file_text(edited["png"]).get("text") or "")
    assert "ОТВОРЕНО" in ocr.replace(" ", "") or "ОТВОРЕНО" in ocr


def test_item_37_no_parking_glossary(settings: Settings) -> None:
    source = _sign_png("NO PARKING")
    edited = edit_image_for_site(source, Q37_SHORT, settings)
    assert Path(edited["path"]).is_file()
    assert edited["png"] != source
    joined = " ".join(item["to"] for item in edited["translations"])
    assert "ПАРКИРАНЕТО ЗАБРАНЕНО" in joined


def test_item_37_site_chat_returns_inline_image_and_download(settings: Settings) -> None:
    chat = SiteChat(settings, BoomLLM())
    data = asyncio.run(
        chat.answer(SiteChatRequest(messages=_image_message(Q37, _sign_png("OPEN")), deadline_ms=30_000))
    )
    message = data["choices"][0]["message"]
    content = str(message.get("content") or "")
    assert "site-media" in content
    assert content.count("![Редактирана снимка]") == 1
    assert "[Изтегли снимката](" in content
    assert "?dl=1)" in content
    assert content.count("[Изтегли снимката]") == 1
    assert message.get("images")
    assert chat.llm.calls == 0
    saved = list((settings.onyx_workspace_dir / "outputs" / "site-media").glob("*.png"))
    assert saved


def test_item_37_basic_rotate_edit(settings: Settings) -> None:
    source = _sign_png("OPEN")
    edited = edit_image_for_site(source, "Завърти снимката на 90 градуса", settings)
    assert Path(edited["path"]).is_file()
    assert edited["png"] != source
    with Image.open(io.BytesIO(source)) as before, Image.open(io.BytesIO(edited["png"])) as after:
        assert after.size == (before.size[1], before.size[0])


# --------------------------------------------------------------------------- №40 video analysis


@pytest.mark.skipif(not _ffmpeg_available(), reason="ffmpeg is not installed")
def test_item_40_detects_red_green_blue_transitions(settings: Settings, tmp_path: Path) -> None:
    raw = _rgb_clip(tmp_path / "rgb.mp4")
    seen = analyze_video_for_site(raw, Q40, settings, "mp4")
    assert seen["ok"] is True
    answer = seen["answer"]
    assert "червен" in answer and "зелен" in answer and "син" in answer
    assert "2-рата секунда" in answer
    assert "4-тата секунда" in answer
    pairs = {(item["from"], item["to"]) for item in seen["transitions"]}
    assert ("червен", "зелен") in pairs
    assert ("зелен", "син") in pairs
    times = [item["t"] for item in seen["transitions"]]
    assert any(1.5 <= t <= 2.6 for t in times)
    assert any(3.5 <= t <= 4.6 for t in times)


@pytest.mark.skipif(not _ffmpeg_available(), reason="ffmpeg is not installed")
def test_item_40_mp4_is_not_routed_to_audio(settings: Settings, tmp_path: Path) -> None:
    raw = _rgb_clip(tmp_path / "rgb.mp4")
    messages = _video_message(Q40, raw)
    assert "mp4" not in _AUDIO_SUFFIXES
    assert inline_audio(messages) == []
    videos = inline_videos(messages)
    assert videos and videos[0][0].endswith(".mp4")
    assert is_video_bytes(raw, "clip.mp4", "video/mp4", settings) is True
    chat = SiteChat(settings, BoomLLM())
    data = asyncio.run(chat.answer(SiteChatRequest(messages=messages, deadline_ms=40_000)))
    content = str(data["choices"][0]["message"].get("content") or "")
    assert "Транскрипция" not in content
    assert "червен" in content and "зелен" in content
    assert chat.llm.calls == 0


# --------------------------------------------------------------------------- routing №37–№41


def test_routing_item_37_not_hijacked_by_ocr_or_pdf_translation() -> None:
    assert is_image_edit_request(Q37, True) is True
    assert is_image_edit_request(Q37_SHORT, True) is True
    assert is_image_edit_request(Q37_EDIT, True) is True
    assert is_image_edit_request(Q37_TRANSLATE, True) is True
    assert wants_text_reading(Q37) is False
    assert classify_module6_intent(Q37, has_image=True) == 37
    assert classify_module6_intent(PDF_TRANSLATE, has_image=True) != 37 or is_image_edit_request(PDF_TRANSLATE, True) is False
    assert is_image_edit_request(OCR_ONLY, True) is False
    assert wants_text_reading(OCR_ONLY) is True


def test_routing_item_38_shapes_prompt() -> None:
    assert is_shape_question(Q38) is True
    assert classify_module6_intent(Q38, has_image=True) == 38
    prompt = vision_prompt_for_question(Q38)
    assert "вляво" in prompt or "отляво" in prompt
    assert "фигур" in prompt.casefold()


def test_routing_item_39_receipt_prompt() -> None:
    assert is_receipt_question(Q39) is True
    assert classify_module6_intent(Q39, has_image=True) == 39
    prompt = vision_prompt_for_question(Q39)
    assert "Номер" in prompt and "Дата" in prompt and "Сума" in prompt
    assert "нечетливо" in prompt


def test_parse_receipt_amount_ignores_full_date() -> None:
    fields = parse_receipt_fields("Номер: 000482\nДата: 14.03.2026\nСума: 48.60 лв.")
    assert fields["amount"] == "48.60 лв."
    assert fields["amount"] != "14.03"
    assert fields["date"] == "14.03.2026"
    assert fields["number"] == "000482"


def _receipt_with_blurred_band() -> bytes:
    image = Image.new("RGB", (720, 640), (255, 255, 255))
    draw = ImageDraw.Draw(image)
    font = _font(48)
    draw.text((30, 20), "НОМЕР 000482 КАСА 1", font=font, fill=(0, 0, 0))
    draw.text((30, 80), "МАГАЗИН ИМОТИ НАДЕЖДА", font=font, fill=(0, 0, 0))
    draw.text((30, 540), "СУМА 48.60 лв. ПЛАТЕНО", font=font, fill=(0, 0, 0))
    band = Image.new("RGB", (720, 120), (255, 255, 255))
    ImageDraw.Draw(band).text((30, 30), "ДАТА 14.03.2026 ЧАС 12:40", font=font, fill=(20, 20, 20))
    band = band.filter(ImageFilter.GaussianBlur(radius=14))
    image.paste(band, (0, 250))
    buf = io.BytesIO()
    image.save(buf, "PNG")
    return buf.getvalue()


def test_detect_receipt_blur_notes_marks_blurred_band() -> None:
    notes = detect_receipt_blur_notes(_receipt_with_blurred_band())
    assert notes
    assert any("нечетливо" in note for note in notes)
    answer = format_receipt_answer(
        {"number": "000482", "date": "нечетливо", "amount": "48.60 лв."},
        "Номер: 000482\nСума: 48.60 лв.",
        blur_notes=notes,
    )
    assert "Нечетливи места" in answer
    assert "нечетливо" in answer


def test_routing_item_40_video_intent() -> None:
    assert classify_module6_intent(Q40, has_video=True) == 40
    assert classify_module6_intent(Q40, has_image=True, has_video=True) == 40


def test_routing_item_41_screen_ui_prompt() -> None:
    assert is_screen_ui_question(Q41) is True
    assert classify_module6_intent(Q41, has_image=True) == 41
    prompt = vision_prompt_for_question(Q41)
    assert "бутон" in prompt.casefold()
    assert "деактивиран" in prompt.casefold() or "disabled" in prompt.casefold()


def test_item_38_site_chat_uses_spatial_vision_prompt(settings: Settings) -> None:
    llm = RecordingVision("Вляво е кръг, после квадрат и триъгълник.")
    chat = SiteChat(settings, llm)
    picture = _sign_png("A")
    data = asyncio.run(chat.answer(SiteChatRequest(messages=_image_message(Q38, picture, "shapes.png"), deadline_ms=20_000)))
    content = str(data["choices"][0]["message"].get("content") or "")
    assert "кръг" in content.casefold() or llm.calls
    assert llm.calls
    sent = llm.calls[0]["messages"][0]["content"]
    assert "вляво" in sent or "отляво" in sent
    assert llm.calls[0]["model"] == "onyx:vision"


def test_item_39_blur_notes_run_on_raw_image_bytes(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    seen: list[bytes] = []

    def fake_blur(raw: bytes) -> list[str]:
        seen.append(raw)
        return ["лента 4: нечетливо"]

    monkeypatch.setattr("core.site_chat.detect_receipt_blur_notes", fake_blur)
    llm = RecordingVision("Номер: 000482\nДата: нечетливо\nСума: 48.60 лв.")
    chat = SiteChat(settings, llm)
    raw = _receipt_with_blurred_band()
    data = asyncio.run(
        chat.answer(SiteChatRequest(messages=_image_message(Q39, raw, "receipt.png"), deadline_ms=25_000))
    )
    content = str(data["choices"][0]["message"].get("content") or "")
    assert seen, "receipt reading must inspect the raw image bytes for blur"
    assert seen[0] == raw
    assert "нечетливо" in content.casefold()


def test_item_39_receipt_lists_fields_and_illegible(settings: Settings) -> None:
    llm = RecordingVision("Номер: 1042\nДата: нечетливо\nСума: 18.50")
    chat = SiteChat(settings, llm)
    receipt = Image.new("RGB", (640, 360), (255, 255, 255))
    draw = ImageDraw.Draw(receipt)
    draw.text((30, 40), "RECEIPT No 1042", font=_font(36), fill=(0, 0, 0))
    draw.text((30, 120), "DATE ####", font=_font(36), fill=(180, 180, 180))
    draw.text((30, 200), "TOTAL 18.50", font=_font(36), fill=(0, 0, 0))
    buf = io.BytesIO()
    receipt.save(buf, "PNG")
    data = asyncio.run(
        chat.answer(SiteChatRequest(messages=_image_message(Q39, buf.getvalue(), "receipt.png"), deadline_ms=25_000))
    )
    content = str(data["choices"][0]["message"].get("content") or "")
    assert "Номер" in content and "Дата" in content and "Сума" in content
    assert "нечетливо" in content.casefold()
    if llm.calls:
        sent = llm.calls[0]["messages"][0]["content"]
        assert "OCR" in sent or "Номер" in sent


def test_item_41_screen_prompt_lists_disabled_button(settings: Settings) -> None:
    llm = RecordingVision("Бутони: Запази, Отказ, Изпрати. Деактивиран е бутонът Изпрати.")
    chat = SiteChat(settings, llm)
    screen = Image.new("RGB", (640, 360), (245, 245, 245))
    draw = ImageDraw.Draw(screen)
    draw.rectangle((40, 260, 160, 310), fill=(16, 163, 127))
    draw.rectangle((180, 260, 300, 310), fill=(180, 180, 180))
    buf = io.BytesIO()
    screen.save(buf, "PNG")
    data = asyncio.run(
        chat.answer(SiteChatRequest(messages=_image_message(Q41, buf.getvalue(), "screen.png"), deadline_ms=20_000))
    )
    content = str(data["choices"][0]["message"].get("content") or "")
    assert "Изпрати" in content or "деактивиран" in content.casefold()
    assert llm.calls
    sent = llm.calls[0]["messages"][0]["content"]
    assert "бутон" in sent.casefold()
    assert "деактивиран" in sent.casefold() or "disabled" in sent.casefold()


# --------------------------------------------------------------------------- Module 5 sync regressions


def test_module5_between_re_ignores_trailing_buttons_clause() -> None:
    assert parse_vote_options(Q34_POLLUTED) == ["А", "Б"]
    assert parse_vote_options("Направи уеб приложение за гласуване между А и Б.") == ["А", "Б"]


def test_vat_calculator_adds_twenty_percent() -> None:
    built = build_calculator_block(VAT)
    assert built["calc"]["title"] == "Калкулатор за ДДС"
    ids = {item["id"]: item for item in built["calc"]["inputs"]}
    assert ids["amount"]["value"] == pytest.approx(97.71)
    assert ids["vat_percent"]["value"] == pytest.approx(20.0)
    assert ids["qty"]["counter"] is True
    outputs = {item["id"]: item for item in built["calc"]["outputs"]}
    assert outputs["vat"]["expr"] == "amount * vat_percent / 100 * qty"
    assert outputs["total"]["expr"] == "amount * (1 + vat_percent / 100) * qty"
    assert built["total"] == pytest.approx(117.25)
    vat = round(97.71 * 20 / 100, 2)
    assert vat == pytest.approx(19.54)
    card = built["card"]
    hero = next(section for section in card["sections"] if section.get("type") == "kpi_hero")
    assert hero["value"] == "117.25"
