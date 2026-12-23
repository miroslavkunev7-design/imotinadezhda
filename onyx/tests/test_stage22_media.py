"""Module 6 as a person meets it: real tesseract, real ffmpeg, a program in place of the drawing one, a local model server."""

from __future__ import annotations

import asyncio
import io
import json
import os
import shutil
import stat
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageChops, ImageDraw, ImageFont

from core import file_text
from core.cognitive import media
from core.computer.session import ComputerRuntime, FakeDriver
from core.config import Settings
from core.effort import get_level, working_at
from core.progress import Job, in_thread, listen
from core.tools import images, video, vision
from core.tools.images import ImageError, draw_image, edit_image, english_prompt, generate_image
from core.tools.ocr import OcrError, extract_ocr
from core.tools.registry import ToolRegistry
from core.tools.screen_vision import ScreenVisionError, understand_screen
from core.tools.video import VideoError, analyze_video, moments, tell_story
from core.tools.vision import VisionError, analyze_image, ask_vision, resolve_vision_model

needs_ocr = pytest.mark.skipif(not file_text.available(), reason="tesseract не е инсталиран")
needs_ffmpeg = pytest.mark.skipif(not (shutil.which("ffmpeg") and shutil.which("ffprobe")), reason="ffmpeg не е инсталиран")
FONT = "DejaVuSans.ttf"


@pytest.fixture
def work(settings: Settings) -> Settings:
    (settings.onyx_workspace_dir / "uploads").mkdir(parents=True)
    return settings


def _photo(settings: Settings, name: str, size: tuple[int, int] = (640, 480), color: Any = (90, 120, 150), **save: Any) -> str:
    Image.new("RGBA" if len(color) == 4 else "RGB", size, color).save(settings.onyx_workspace_dir / "uploads" / name, **save)
    return f"uploads/{name}"


def _sheet(text: str = "Нотариален акт № 145\nгр. Шумен, цена 85 000 евро\nПродавач и купувач подписват\nдоговора на 12 март") -> Image.Image:
    sheet = Image.new("RGB", (1500, 620), "white")
    ImageDraw.Draw(sheet).text((60, 60), text, fill="black", font=ImageFont.truetype(FONT, 56), spacing=36)
    return sheet


# ---------------------------------------------------------------------- the local model server


class FakeOllama:
    """Speaks the same HTTP as the server of the models. What it was asked is kept for the test."""

    def __init__(self) -> None:
        self.models: list[dict[str, Any]] = [{"name": "onyx:vision", "capabilities": ["completion", "vision"]}]
        self.shown: dict[str, list[str]] = {}
        self.reply: Any = {"summary": "Светла стая с бюро."}
        self.status = 200
        self.pause = 0.0
        self.asked: list[dict[str, Any]] = []
        owner = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_args: Any) -> None:
                return

            def _json(self, status: int, body: Any) -> None:
                data = json.dumps(body).encode()
                self.send_response(status)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def do_GET(self) -> None:
                self._json(200, {"models": owner.models})

            def do_POST(self) -> None:
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                if self.path == "/api/show":
                    self._json(200, {"capabilities": owner.shown.get(body["model"], [])})
                    return
                owner.asked.append(body)
                if owner.status != 200:
                    self._json(owner.status, {"error": "boom"})
                    return
                said = owner.reply(body) if callable(owner.reply) else owner.reply
                said = said if isinstance(said, str) else json.dumps(said, ensure_ascii=False)
                self.send_response(200)
                self.end_headers()
                try:
                    for start in range(0, len(said), 12):
                        time.sleep(owner.pause)
                        self.wfile.write((json.dumps({"message": {"content": said[start : start + 12]}}) + "\n").encode())
                        self.wfile.flush()
                    self.wfile.write(b'{"done": true}\n')
                except OSError:
                    return

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.url = f"http://127.0.0.1:{self.server.server_port}"


@pytest.fixture
def ollama(work: Settings):
    fake = FakeOllama()
    work.ollama_url = fake.url
    yield fake
    fake.server.shutdown()
    fake.server.server_close()


# ---------------------------------------------------------------------- 36 drawing


# Пише точно каквото пише истинската програма (master-1288-addada6): редове с \r, стъпки и пътищата вътре в картинката.
DRAWER = """#!{python}
import json, sys, time
from PIL import Image, PngImagePlugin
args = sys.argv[1:]
known = {{"-m", "-p", "-o", "-W", "-H", "--steps", "--cfg-scale", "--seed", "-t", "--taesd"}}
given = dict(zip(args[::2], args[1::2]))
if set(args[::2]) - known or len(args) % 2:
    sys.exit("unknown argument")
open({log!r}, "a").write(json.dumps(given) + "\\n")
steps = int(given["--steps"])
print("[I] loading 372/1323 tensors from " + given["-m"] + " --- model_loader.cpp:1319")
print("\\r  |#########| 372/372 -   1.68GB/s\\x1b[K")
print(f"[I] sampling started: method=euler_a, steps={{steps}} --- sampling.cpp:59", flush=True)
for step in range(1, steps + 1):
    time.sleep({pause})
    print(f"\\r  |=====>   | {{step}}/{{steps}} -  39.27s/it - ETA 00:39\\x1b[K", end="", flush=True)
if {code}:
    print("failed to load tensor", file=sys.stderr)
    sys.exit({code})
inside = PngImagePlugin.PngInfo()
inside.add_text("parameters", given["-p"] + ", Model: " + given["-m"])
Image.new("RGB", (int(given["-W"]), int(given["-H"])), (200, 80, 40)).save(given["-o"], pnginfo=inside)
"""


def _drawer(settings: Settings, folder: Path, code: int = 0, pause: float = 0.0) -> Path:
    import sys

    program, calls = folder / "sd", folder / "calls.jsonl"
    program.write_text(DRAWER.format(python=sys.executable, log=str(calls), code=code, pause=pause), encoding="utf-8")
    program.chmod(program.stat().st_mode | stat.S_IXUSR)
    for name in ("model.gguf", "taesd.safetensors"):
        (folder / name).write_bytes(b"model")
    settings.onyx_sd_bin = str(program)
    settings.onyx_sd_model = str(folder / "model.gguf")
    settings.onyx_sd_taesd = str(folder / "taesd.safetensors")
    settings.onyx_image_threads = 3
    return calls


def _calls(log: Path) -> list[dict[str, str]]:
    return [json.loads(line) for line in log.read_text(encoding="utf-8").splitlines()]


class Translator:
    def __init__(self, answer: Any = None) -> None:
        self.answer = {"prompt": "a house with a red roof"} if answer is None else answer
        self.asked: list[str] = []

    async def chat(self, messages: list[dict[str, str]], model: str | None = None, stream: bool = False) -> str:
        self.asked.append(messages[-1]["content"])
        return self.answer if isinstance(self.answer, str) else json.dumps(self.answer, ensure_ascii=False)


def test_a_bulgarian_description_is_translated_and_drawn_with_the_fast_settings(work: Settings, tmp_path: Path) -> None:
    log, llm = _drawer(work, tmp_path), Translator()
    made = asyncio.run(draw_image(work, llm, "къща с червен покрив", seed=7))
    flags = _calls(log)[0]
    assert flags["-p"] == "a house with a red roof"
    assert (flags["--steps"], flags["--cfg-scale"], flags["-t"], flags["--seed"]) == ("2", "1", "3", "7")
    assert (flags["-W"], flags["-H"]) == ("512", "512") and flags["--taesd"].endswith("taesd.safetensors")
    assert made["prompt"] == "къща с червен покрив" and made["english"] == "a house with a red roof"
    picture = Image.open(made["path"])
    assert picture.size == (512, 512) and made["seconds"] >= 0
    # Картинката се тегли и публикува: в нея не остават папки на сървъра, имена на модели и описанието.
    assert picture.info == {} and b"model.gguf" not in Path(made["path"]).read_bytes()


def test_the_three_levels_change_steps_and_size(work: Settings, tmp_path: Path) -> None:
    log = _drawer(work, tmp_path)
    for level in (1, 2, 3):
        generate_image(work, "a garden", level=level)
    seen = [(row["--steps"], row["-W"]) for row in _calls(log)]
    assert [steps for steps, _side in seen] == ["1", "2", "4"]
    assert int(seen[2][1]) > int(seen[0][1])


def test_the_effort_of_the_conversation_chooses_the_level(work: Settings, tmp_path: Path) -> None:
    log = _drawer(work, tmp_path)

    for level in ("basic", "pro", "ultra"):
        with working_at(get_level(level)):
            asyncio.run(draw_image(work, None, "a garden"))
    assert [row["--steps"] for row in _calls(log)] == ["1", "2", "4"]


def test_asked_sides_are_kept_in_shape_and_within_the_model(work: Settings, tmp_path: Path) -> None:
    log = _drawer(work, tmp_path)
    generate_image(work, "a garden", width=1920, height=1080)
    wide, high = int(_calls(log)[0]["-W"]), int(_calls(log)[0]["-H"])
    assert wide % 64 == high % 64 == 0 and wide <= 768 and 1.5 < wide / high < 2.1


def test_an_english_description_costs_no_model_call(work: Settings) -> None:
    llm = Translator()
    assert asyncio.run(english_prompt(llm, None, "a red car")) == "a red car"
    assert llm.asked == []


@pytest.mark.parametrize("answer", ["няма да стане", {"prompt": ""}, {"prompt": "къща"}])
def test_without_a_translation_nothing_is_drawn(work: Settings, tmp_path: Path, answer: Any) -> None:
    log = _drawer(work, tmp_path)
    with pytest.raises(ImageError, match="описанието"):
        asyncio.run(draw_image(work, Translator(answer), "къща"))
    assert not log.exists()


def test_a_missing_drawing_program_is_said_in_bulgarian(work: Settings) -> None:
    work.onyx_sd_bin = "/nowhere/sd"
    with pytest.raises(ImageError) as caught:
        asyncio.run(draw_image(work, Translator(), "къща"))
    assert str(caught.value) == images.NOT_INSTALLED and "/" not in str(caught.value)


def test_a_failed_drawing_leaves_no_file_and_no_english(work: Settings, tmp_path: Path) -> None:
    _drawer(work, tmp_path, code=3)
    with pytest.raises(ImageError) as caught:
        generate_image(work, "a garden")
    assert str(caught.value) == images.DRAW_FAILED
    assert not list((work.onyx_workspace_dir / "outputs").iterdir())


def test_the_steps_are_told_while_it_draws_and_stopping_kills_the_program(work: Settings, tmp_path: Path) -> None:
    _drawer(work, tmp_path, pause=0.6)
    events: list[dict[str, Any]] = []

    async def stopped() -> None:
        listen(lambda text: events.append({"status": text}))
        task = asyncio.create_task(draw_image(work, None, "a garden", level=3))
        while not any("стъпка 2 от 4" in str(event) for event in events):
            await asyncio.sleep(0.05)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task

    asyncio.run(asyncio.wait_for(stopped(), 20))
    assert [event["status"] for event in events][-3:] == ["Рисувам картинката", "Рисувам картинката: стъпка 1 от 4", "Рисувам картинката: стъпка 2 от 4"]
    time.sleep(0.3)
    running = subprocess.run(["pgrep", "-f", str(tmp_path / "sd")], capture_output=True, text=True).stdout.split()
    assert running == []
    assert not list((work.onyx_workspace_dir / "outputs").iterdir())


def test_the_time_limit_ends_the_drawing(work: Settings, tmp_path: Path) -> None:
    _drawer(work, tmp_path, pause=5)
    work.onyx_image_timeout = 1
    started = time.monotonic()
    with pytest.raises(ImageError, match="за 1 секунди"):
        generate_image(work, "a garden", level=3)
    assert time.monotonic() - started < 4


# ---------------------------------------------------------------------- 37 editing


def _changed(before: Path, after: str) -> tuple[int, int, int, int] | None:
    return ImageChops.difference(Image.open(before).convert("RGB"), Image.open(after).convert("RGB")).point(lambda v: 255 if v > 60 else 0).getbbox()


def test_bulgarian_text_is_letters_and_not_empty_boxes(work: Settings) -> None:
    path = _photo(work, "house.png", (1200, 800))
    source = work.onyx_workspace_dir / path
    box = _changed(source, edit_image(work, path, "text", text="Продава се")["path"])
    assert box and box[1] > 600 and 25 < box[3] - box[1] < 80
    # Празните кутийки са еднакви за всички букви. Истинските букви правят различна картина.
    first = Image.open(edit_image(work, path, "text", text="ЩЩЩЩ", position="център")["path"]).convert("L")
    second = Image.open(edit_image(work, path, "text", text="ЖЖЖЖ", position="център")["path"]).convert("L")
    assert ImageChops.difference(first, second).getbbox()


@pytest.mark.parametrize(("where", "left", "top"), [("горе вляво", True, True), ("долу вдясно", False, False), ("top right", False, True)])
def test_the_text_stands_where_it_was_asked(work: Settings, where: str, left: bool, top: bool) -> None:
    path = _photo(work, "house.png", (1200, 800))
    box = _changed(work.onyx_workspace_dir / path, edit_image(work, path, "text", text="Имот 12", position=where, size=6)["path"])
    assert box and (box[2] < 600) is left and (box[3] < 400) is top


def test_a_watermark_is_see_through_and_a_long_text_stays_inside(work: Settings) -> None:
    path = _photo(work, "dark.png", (900, 600), (0, 0, 0))
    marked = Image.open(edit_image(work, path, "watermark", text="Агенция", opacity=0.5)["path"]).convert("L")
    assert 100 < marked.getextrema()[1] < 170
    long = edit_image(work, path, "text", text="Тристаен апартамент с гледка към морето и паркомясто " * 3)
    box = _changed(work.onyx_workspace_dir / path, long["path"])
    assert box and box[0] > 0 and box[1] > 0 and box[2] < 900 and box[3] < 600


def test_text_without_words_or_font_is_refused(work: Settings, monkeypatch) -> None:
    path = _photo(work, "house.png")
    with pytest.raises(ImageError, match="какъв текст"):
        edit_image(work, path, "watermark")
    monkeypatch.setattr("core.tools.images.FONT_REGULAR", Path("/no/font.ttf"))
    with pytest.raises(ImageError, match="шрифт"):
        edit_image(work, path, "text", text="Продава се")


def test_zero_is_a_real_value(work: Settings) -> None:
    path = _photo(work, "house.png", (300, 200))
    assert edit_image(work, path, "rotate", angle=0)["size"] == [300, 200]
    assert edit_image(work, path, "rotate")["size"] == [200, 300]
    assert Image.open(edit_image(work, path, "brightness", brightness=0)["path"]).convert("L").getextrema() == (0, 0)


def test_rotation_is_clockwise(work: Settings) -> None:
    picture = Image.new("RGB", (100, 60), "white")
    picture.paste((255, 0, 0), (0, 0, 20, 20))
    picture.save(work.onyx_workspace_dir / "uploads" / "mark.png")
    turned = Image.open(edit_image(work, "uploads/mark.png", "rotate", angle=90)["path"])
    assert turned.getpixel((55, 5)) == (255, 0, 0)


def test_one_side_keeps_the_shape_and_limits_hold(work: Settings) -> None:
    path = _photo(work, "house.png", (800, 600))
    assert edit_image(work, path, "resize", width=400)["size"] == [400, 300]
    assert edit_image(work, path, "resize", height=300)["size"] == [400, 300]
    for bad in ({"width": 0}, {"width": -5}, {"width": 9000}, {"width": 8000, "height": 8000}, {}):
        with pytest.raises(ImageError):
            edit_image(work, path, "resize", **bad)


def test_crop_by_shape_and_by_place(work: Settings) -> None:
    path = _photo(work, "house.png", (800, 600))
    assert edit_image(work, path, "crop", aspect="16:9")["size"] == [800, 450]
    assert edit_image(work, path, "crop", box=[700, 500, 2000, 2000])["size"] == [100, 100]
    for bad in ({"box": [900, 0, 1000, 10]}, {"box": [1, 2]}, {"box": ["а", 1, 2, 3]}, {"aspect": "0:9"}, {}):
        with pytest.raises(ImageError):
            edit_image(work, path, "crop", **bad)


def test_a_phone_photo_is_edited_upright_and_without_its_location(work: Settings) -> None:
    exif = Image.Exif()
    exif[0x0112] = 6
    exif[0x010F] = "Phone"
    path = _photo(work, "phone.jpg", (400, 200), exif=exif)
    made = edit_image(work, path, "contrast", contrast=1.1)
    result = Image.open(made["path"])
    assert result.size == (200, 400) and not dict(result.getexif())


def test_the_name_tells_the_format_and_nothing_is_overwritten(work: Settings) -> None:
    path = _photo(work, "house.png")
    made = edit_image(work, path, "convert", output_name="готова.png", fmt="jpg")
    assert Path(made["path"]).name == "готова.jpg" and Image.open(made["path"]).format == "JPEG"
    again = edit_image(work, path, "convert", output_name="готова.jpg")
    assert Path(again["path"]).name == "готова-2.jpg"


def test_transparent_becomes_white_in_jpeg(work: Settings) -> None:
    path = _photo(work, "logo.png", (50, 50), (0, 0, 0, 0))
    assert Image.open(edit_image(work, path, "convert", fmt="jpg")["path"]).getpixel((5, 5)) == (255, 255, 255)


def test_broken_files_and_unknown_wishes_are_answered_in_bulgarian(work: Settings) -> None:
    (work.onyx_workspace_dir / "uploads" / "bad.png").write_bytes(b"\x89PNG broken")
    for path, action in (("uploads/bad.png", "resize"), ("uploads/none.png", "resize"), ("", "resize"), ("uploads/bad.png", "remove_object")):
        with pytest.raises(ImageError) as caught:
            edit_image(work, path, action, width=10)
        text = str(caught.value)
        assert not any(word in text for word in ("resize", "crop", str(work.onyx_workspace_dir), "cannot"))
    assert "отделен предмет" in text


def test_the_background_is_cut_only_when_the_model_is_there(work: Settings) -> None:
    path = _photo(work, "car.png")
    work.onyx_cutout_model = "/nowhere/model.onnx"
    with pytest.raises(ImageError, match="още не е инсталирано"):
        edit_image(work, path, "remove_background")


@pytest.mark.skipif(not Path(os.environ.get("ONYX_TEST_CUTOUT", "/opt/onyx/models/u2netp.onnx")).is_file(), reason="няма модел за фона")
def test_the_real_model_cuts_out_the_subject(work: Settings) -> None:
    work.onyx_cutout_model = os.environ.get("ONYX_TEST_CUTOUT", "/opt/onyx/models/u2netp.onnx")
    picture = Image.new("RGB", (600, 400), (210, 225, 240))
    draw = ImageDraw.Draw(picture)
    draw.ellipse((200, 100, 400, 320), fill=(170, 40, 30))
    draw.rectangle((280, 60, 320, 110), fill=(60, 120, 40))
    picture.save(work.onyx_workspace_dir / "uploads" / "apple.jpg", quality=95)
    made = edit_image(work, "uploads/apple.jpg", "remove_background")
    alpha = Image.open(made["path"]).getchannel("A")
    assert made["format"] == "png" and alpha.getpixel((300, 210)) > 200 and alpha.getpixel((20, 20)) < 40


# ---------------------------------------------------------------------- 38 photos


def test_the_request_to_the_model_is_right(work: Settings, ollama: FakeOllama) -> None:
    ollama.reply = {"answer": "Има два прозореца.", "summary": "Стая с два прозореца.", "details": ["бюро"], "setting": "дом"}
    seen = analyze_image(work, _photo(work, "room.jpg", (3000, 2000)), prompt="Колко прозореца има?")
    sent = ollama.asked[0]
    assert sent["model"] == "onyx:vision" and sent["think"] is False and "num_ctx" not in sent["options"]
    assert sent["options"]["num_predict"] <= 700 and len(sent["messages"][0]["images"]) == 1
    assert "Колко прозореца има?" in sent["messages"][0]["content"] and "answer" in sent["format"]["required"]
    assert seen["answer"] == "Има два прозореца." and max(seen["resized"]["width"], seen["resized"]["height"]) <= vision.QUICK_SIDE
    assert "model" not in seen


def test_every_look_has_its_own_question_and_shape() -> None:
    shapes = {mode: vision.mode_schema(mode)["properties"].keys() for mode in vision.LOOKS}
    assert "safe_to_drive" in shapes["car_damage_inspect"] and "condition" in shapes["real_estate_inspect"] and "buttons" in shapes["screen"]
    assert vision.mode_prompt("screen").count("{") == 1
    for mode in vision.LOOKS:
        assert len(vision.mode_prompt(mode)) < 700


def test_the_main_model_looks_when_it_has_eyes(work: Settings, ollama: FakeOllama) -> None:
    ollama.models = [{"name": "onyx:core", "capabilities": ["completion"]}, {"name": "onyx:deep", "capabilities": ["completion", "vision"]}]
    assert resolve_vision_model(work)["model"] == "onyx:deep"
    # По-старите версии не казват в списъка какво умее моделът и трябва да се питат за него.
    ollama.models = [{"name": "onyx:core"}]
    ollama.shown = {"onyx:core": ["completion", "vision"]}
    assert resolve_vision_model(work)["model"] == "onyx:core"
    ollama.shown = {}
    assert resolve_vision_model(work)["missing"]


def test_a_chosen_model_without_eyes_is_not_asked(work: Settings, ollama: FakeOllama) -> None:
    ollama.models = [{"name": "onyx:vision", "capabilities": ["completion"]}]
    with pytest.raises(VisionError, match="още не е инсталирано"):
        analyze_image(work, _photo(work, "room.jpg"))
    assert ollama.asked == []


def test_each_failure_says_what_happened(work: Settings, ollama: FakeOllama) -> None:
    path = _photo(work, "room.jpg")
    ollama.status = 500
    with pytest.raises(VisionError, match="прекъсна"):
        analyze_image(work, path)
    ollama.status = 404
    with pytest.raises(VisionError, match="не е инсталирано"):
        ask_vision(work, "?", "aGk=", model="onyx:vision")
    ollama.status = 200
    ollama.reply = ""
    with pytest.raises(VisionError, match="не даде описание"):
        analyze_image(work, path)
    work.ollama_url = "http://127.0.0.1:9"
    with pytest.raises(VisionError, match="не отговаря"):
        analyze_image(work, path)


def test_the_deadline_keeps_the_finished_sentences(work: Settings, ollama: FakeOllama) -> None:
    ollama.reply = {"summary": "Голяма всекидневна.", "details": ["дълъг списък " * 40]}
    ollama.pause = 0.12
    work.onyx_vision_timeout = 2
    started = time.monotonic()
    seen = analyze_image(work, _photo(work, "room.jpg"))
    assert time.monotonic() - started < 5
    assert seen["summary"] == "Голяма всекидневна." and seen["findings"]["cut"] is True


def test_a_model_that_never_starts_is_a_clear_timeout(work: Settings, ollama: FakeOllama) -> None:
    ollama.pause = 6
    work.onyx_vision_timeout = 1
    with pytest.raises(VisionError, match="твърде дълго"):
        analyze_image(work, _photo(work, "room.jpg"))


def test_east_asian_characters_never_reach_the_person(work: Settings) -> None:
    said = json.dumps({"summary": "Стая 房间 с бюро", "details": ["窗户", "маса"]}, ensure_ascii=False)
    seen = analyze_image(work, _photo(work, "room.jpg"), runner=lambda **_kwargs: said)
    assert seen["summary"] == "Стая с бюро" and seen["findings"]["details"] == ["маса"]


def _live_model() -> str:
    """ONYX_LIVE_VISION names a model of the Ollama on this machine. Without it nothing is loaded."""
    return os.environ.get("ONYX_LIVE_VISION", "")


@pytest.mark.skipif(not _live_model(), reason="жив модел само при ONYX_LIVE_VISION=<име>")
@pytest.mark.parametrize(("name", "mode", "words"), [("shapes", "objects", ("кръг", "топк", "червен")), ("sheet", "ocr_extract", ("145",)), ("form", "screen", ("вход", "Вход"))])
def test_live_model_sees_three_pictures(work: Settings, name: str, mode: str, words: tuple[str, ...]) -> None:
    work.onyx_vision_model = _live_model()
    work.onyx_vision_timeout = 600
    picture = _sheet()
    if name == "shapes":
        picture = Image.new("RGB", (600, 400), "white")
        ImageDraw.Draw(picture).ellipse((200, 100, 400, 300), fill="red")
    if name == "form":
        picture = Image.new("RGB", (800, 500), "#eef2f7")
        draw = ImageDraw.Draw(picture)
        draw.rectangle((250, 330, 550, 400), fill="#164C86")
        draw.text((360, 340), "Вход", fill="white", font=ImageFont.truetype(FONT, 36))
        draw.text((250, 120), "Имейл и парола", fill="black", font=ImageFont.truetype(FONT, 36))
    picture.save(work.onyx_workspace_dir / "uploads" / f"{name}.png")
    seen = vision.look_at(work, f"uploads/{name}.png", mode)
    print(name, json.dumps(seen["findings"], ensure_ascii=False))
    assert any(word in json.dumps(seen["findings"], ensure_ascii=False) for word in words)


# ---------------------------------------------------------------------- 39 text


@needs_ocr
@pytest.mark.parametrize("turn", [0, 90, 180, 270])
def test_a_sheet_photographed_sideways_is_read(work: Settings, turn: int) -> None:
    _sheet().rotate(turn, expand=True).save(work.onyx_workspace_dir / "uploads" / "sheet.png")
    read = extract_ocr(work, "uploads/sheet.png")
    assert "Нотариален акт" in read["text"] and "85 000" in read["text"]
    assert read["engine"] == "tesseract" and read["why"]


@needs_ocr
def test_the_mark_of_the_phone_is_respected(work: Settings) -> None:
    exif = Image.Exif()
    exif[0x0112] = 6
    _sheet().rotate(90, expand=True).save(work.onyx_workspace_dir / "uploads" / "phone.jpg", exif=exif, quality=92)
    assert "Нотариален акт" in extract_ocr(work, "uploads/phone.jpg")["text"]


@needs_ocr
def test_a_scanned_pdf_is_read_page_by_page(work: Settings) -> None:
    pages = [_sheet(), _sheet("Приложение 2\nПлощ 95 кв. м\nЕтаж четвърти от шест")]
    pages[0].save(work.onyx_workspace_dir / "uploads" / "scan.pdf", save_all=True, append_images=pages[1:])
    read = extract_ocr(work, "uploads/scan.pdf")
    assert "Нотариален акт" in read["text"] and "95 кв" in read["text"]
    assert read["pages"] == 2 and "сканиран" in read["why"]


def test_a_scan_without_the_reader_is_refused_honestly(work: Settings, monkeypatch) -> None:
    _sheet().save(work.onyx_workspace_dir / "uploads" / "scan.pdf")
    monkeypatch.setattr(file_text, "available", lambda: False)
    with pytest.raises(OcrError, match="сканиран"):
        extract_ocr(work, "uploads/scan.pdf")


@needs_ocr
def test_an_empty_sheet_has_no_text_and_no_model_is_asked(work: Settings, ollama: FakeOllama) -> None:
    ollama.reply = {"summary": "текст", "text": "Измислен текст"}
    read = extract_ocr(work, _photo(work, "blank.png", (800, 600), (255, 255, 255)))
    assert read["text"] == "" and read["summary"] == "Няма четлив текст." and ollama.asked == []
    assert media.describe("extract_ocr", read).startswith("Няма четлив текст.")


@needs_ocr
def test_the_model_helps_only_where_no_letters_were_found(work: Settings, ollama: FakeOllama) -> None:
    ollama.reply = {"summary": "ръкописна бележка", "text": "Ключът е при Мария"}
    picture = Image.effect_noise((600, 400), 60).convert("RGB")
    picture.save(work.onyx_workspace_dir / "uploads" / "note.png")
    read = extract_ocr(work, "uploads/note.png")
    assert read["engine"] == "vision" and read["text"] == "Ключът е при Мария" and "Провери" in read["why"]


# ---------------------------------------------------------------------- 40 video


def _clip(settings: Settings, name: str, *more: str, late: int = 6) -> str:
    """Ten seconds: blue, and red from ``late`` on."""
    target = settings.onyx_workspace_dir / "uploads" / name
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", f"color=c=blue:s=320x240:d={late}:r=10", "-f", "lavfi", "-i", f"color=c=red:s=320x240:d={10 - late}:r=10",
         *more, "-filter_complex", "[0:v][1:v]concat=n=2:v=1[v]", "-map", "[v]", *(["-map", "2:a", "-shortest"] if more else []), "-pix_fmt", "yuv420p", str(target)],
        check=True,
    )  # fmt: skip
    return f"uploads/{name}"


def _color_runner(prompt: str, image_b64: str, model: str) -> str:
    import base64

    red, _green, blue = Image.open(io.BytesIO(base64.b64decode(image_b64))).convert("RGB").resize((1, 1)).getpixel((0, 0))
    return json.dumps({"summary": "червено" if red > blue else "синьо"})


def test_the_moments_cover_the_whole_clip() -> None:
    assert moments(100, 4) == [12.5, 37.5, 62.5, 87.5]
    assert moments(100, 4, interval=2) == moments(100, 4)
    assert moments(2, 8) == [0.5, 1.5]
    assert moments(0, 8) == [0.0]


@needs_ffmpeg
def test_what_happens_late_in_the_clip_is_seen(work: Settings) -> None:
    seen = analyze_video(work, _clip(work, "late.mp4", late=8), max_frames=5, vision_runner=_color_runner)
    assert [row["summary"] for row in seen["frames"]] == ["синьо"] * 4 + ["червено"]
    assert [row["t"] for row in seen["frames"]] == [1.0, 3.0, 5.0, 7.0, 9.0] and seen["covered"] == [1.0, 9.0]
    assert "Видеото е без звук." in seen["notes"]


@needs_ffmpeg
def test_silence_is_not_turned_into_words(work: Settings, monkeypatch) -> None:
    monkeypatch.setattr("core.voice.stt.SpeechToText.transcribe_file", lambda *_args: {"text": "Абонирайте се"})
    silent = _clip(work, "silent.mp4", "-f", "lavfi", "-i", "anullsrc=r=16000:cl=mono")
    seen = analyze_video(work, silent, max_frames=2, vision_runner=_color_runner)
    assert seen["transcript"] == "" and "Във видеото не се чува говор." in seen["notes"]
    loud = _clip(work, "loud.mp4", "-f", "lavfi", "-i", "sine=frequency=300:r=16000")
    assert analyze_video(work, loud, max_frames=2, vision_runner=_color_runner)["transcript"] == "Абонирайте се"


@needs_ffmpeg
def test_speech_that_cannot_be_read_is_said(work: Settings, monkeypatch) -> None:
    def broken(*_args: Any) -> dict[str, str]:
        raise RuntimeError("model.bin not found")

    monkeypatch.setattr("core.voice.stt.SpeechToText.transcribe_file", broken)
    seen = analyze_video(work, _clip(work, "loud.mp4", "-f", "lavfi", "-i", "sine=frequency=300:r=16000"), max_frames=2, vision_runner=_color_runner)
    assert "Говорът във видеото не можа да се разчете." in seen["notes"]


@needs_ffmpeg
def test_a_browser_recording_without_length_is_measured(work: Settings) -> None:
    whole = work.onyx_workspace_dir / _clip(work, "whole.webm")
    piped = work.onyx_workspace_dir / "uploads" / "live.webm"
    with whole.open("rb") as source, piped.open("wb") as target:
        subprocess.run(["ffmpeg", "-v", "error", "-i", "-", "-c", "copy", "-f", "webm", "-live", "1", "-"], stdin=source, stdout=target, check=True)
    seen = analyze_video(work, "uploads/live.webm", max_frames=5, vision_runner=_color_runner)
    assert 9 <= seen["duration"] <= 11 and seen["frames"][-1]["summary"] == "червено"


@needs_ffmpeg
@pytest.mark.parametrize("listing", ["ffconcat version 1.0\nfile {name}\n", "#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXTINF:10,\nfile://{path}\n#EXT-X-ENDLIST\n"])
def test_a_list_of_other_files_dressed_as_a_clip_is_refused(work: Settings, listing: str) -> None:
    other = work.onyx_workspace_dir / _clip(work, "own.mp4")
    fake = work.onyx_workspace_dir / "uploads" / "fake.mp4"
    fake.write_text(listing.format(name=other.name, path=other), encoding="utf-8")
    with pytest.raises(VideoError, match="не може да се отвори"):
        analyze_video(work, "uploads/fake.mp4", vision_runner=_color_runner)


@needs_ffmpeg
def test_when_time_runs_out_the_seen_part_is_told(work: Settings) -> None:
    path = _clip(work, "late.mp4", late=5)

    def slow(**kwargs: Any) -> str:
        time.sleep(0.8)
        return _color_runner(**kwargs)

    seen = asyncio.run(in_thread(5, analyze_video, work, path, max_frames=8, transcribe=False, vision_runner=slow))
    assert 2 <= seen["frame_count"] < seen["frames_wanted"] == 8
    assert {row["summary"] for row in seen["frames"]} == {"синьо", "червено"}
    assert any("Времето не стигна" in note and "от 8" in note for note in seen["notes"])


def test_one_call_tells_the_story_and_answers_the_question() -> None:
    llm = Translator({"answer": "Кухнята е в края.", "summary": "Първо се вижда хол, после кухня."})
    seen = {"frames": [{"t": 1, "summary": "хол"}, {"t": 65, "summary": "кухня"}], "transcript": "Ето и кухнята.", "duration": 70, "notes": []}
    told = asyncio.run(tell_story(llm, None, seen, "Къде е кухнята?"))
    assert len(llm.asked) == 1 and "1:05 кухня" in llm.asked[0] and "Ето и кухнята." in llm.asked[0]
    text = media.describe("analyze_video", told)
    assert text.startswith("Кухнята е в края.") and "- 1:05 кухня" in text


def test_without_the_story_the_frames_remain() -> None:
    seen = {"frames": [{"t": 1, "summary": "хол"}, {"t": 5, "summary": "кухня"}], "transcript": "", "duration": 6, "notes": [], "summary": "2 кадъра. хол"}
    told = asyncio.run(tell_story(Translator("не е json"), None, seen))
    assert told["summary"] == "2 кадъра. хол" and "разказ не се получи" in told["notes"][0]


# ---------------------------------------------------------------------- 41 screen


def _screen_runner(prompt: str, image_b64: str, model: str) -> str:
    assert prompt.count("Върни само JSON") == 1
    return json.dumps({"answer": "Натисни „Вход“.", "summary": "Форма за вход", "buttons": ["Вход"], "errors": ["Грешна парола"]}, ensure_ascii=False)


def test_the_screen_is_photographed_now_and_not_read_from_an_old_shot(work: Settings) -> None:
    computer = ComputerRuntime(work, driver_factory=FakeDriver, url_check=lambda url: url)
    computer.navigate("https://example.com/", agent_id="a1")
    before = computer.status(agent_id="a1")["latest_screenshot"]
    seen = understand_screen(work, source="computer", prompt="Как да вляза?", computer=computer, agent_id="a1", runner=_screen_runner)
    assert computer.status(agent_id="a1")["latest_screenshot"] != before
    assert seen["answer"] == "Натисни „Вход“." and seen["buttons"] == ["Вход"] and "note" not in seen


def test_an_old_shot_says_when_it_is_from_and_a_very_old_one_is_refused(work: Settings, tmp_path: Path) -> None:
    class Closed:
        shot = tmp_path / f"a-{int((time.time() - 600) * 1000)}.png"

        def status(self, agent_id=None):
            return {"active": False}

        def screenshot_path(self, name=None, agent_id=None):
            return self.shot

    closed = Closed()
    Image.new("RGB", (40, 40)).save(closed.shot)
    seen = understand_screen(work, source="computer", computer=closed, runner=_screen_runner)
    assert "последната ѝ снимка" in seen["note"] and "вече е затворена" in media.describe("understand_screen", seen)
    closed.shot = closed.shot.rename(tmp_path / f"a-{int((time.time() - 9000) * 1000)}.png")
    with pytest.raises(ScreenVisionError, match="няма отворена страница"):
        understand_screen(work, source="computer", computer=closed, runner=_screen_runner)


# ---------------------------------------------------------------------- the commands


@pytest.mark.parametrize(
    ("typed", "tool", "arguments"),
    [
        ("/vision uploads/a.png", "analyze_image", {"path": "uploads/a.png"}),
        ("/vision имот uploads/моят хол.jpg\nИма ли влага?", "analyze_image", {"mode": "real_estate_inspect", "path": "uploads/моят хол.jpg", "prompt": "Има ли влага?"}),
        ('/VISION "uploads/a b.png" Какво е това?', "analyze_image", {"path": "uploads/a b.png", "prompt": "Какво е това?"}),
        ("/video uploads/clip.mp4 къде е кухнята", "analyze_video", {"path": "uploads/clip.mp4", "prompt": "къде е кухнята"}),
        ("/screen какво да натисна", "understand_screen", {"source": "computer", "prompt": "какво да натисна"}),
        ("/screen uploads/s.png\nкъде е цената", "understand_screen", {"source": "upload", "path": "uploads/s.png", "prompt": "къде е цената"}),
        ("/ocr uploads/акт.pdf", "extract_ocr", {"path": "uploads/акт.pdf"}),
        # Точно така ги изпращат бутоните на Студиото.
        ('/vision щети "uploads/кола (1).jpg"\nМоже ли да се кара?', "analyze_image", {"mode": "car_damage_inspect", "path": "uploads/кола (1).jpg", "prompt": "Може ли да се кара?"}),
        ('/vision надписи "uploads/tabela.webp"', "analyze_image", {"mode": "ocr_extract", "path": "uploads/tabela.webp"}),
        ('/video "uploads/obhod.MOV"\nКъде е кухнята?', "analyze_video", {"path": "uploads/obhod.MOV", "prompt": "Къде е кухнята?"}),
        ('/screen "uploads/ekran-17.png"', "understand_screen", {"source": "upload", "path": "uploads/ekran-17.png"}),
        ('/ocr "uploads/акт.docx"', "extract_ocr", {"path": "uploads/акт.docx"}),
        ("/image 3 къща край морето", "generate_image", {"prompt": "къща край морето", "level": 3}),
        ("/image 3 стаи с изглед", "generate_image", {"prompt": "стаи с изглед", "level": 3}),
        ("/image къща с 3 етажа", "generate_image", {"prompt": "къща с 3 етажа"}),
    ],
)
def test_the_command_reads_the_file_and_the_question(typed: str, tool: str, arguments: dict[str, Any]) -> None:
    command = media.parse(typed)
    assert command and command.tool == tool and command.arguments == arguments and not command.missing


def test_only_a_whole_word_is_a_command() -> None:
    assert media.parse("/visionary идея") is None and media.parse("/ocr2 x.png") is None and media.parse("виж /vision x.png") is None
    assert "Качи снимка" in media.parse("/vision какво е това").missing


def test_the_car_the_property_and_the_objects_are_told_in_bulgarian() -> None:
    car = {"summary": "Удар отпред.", "findings": {"summary": "Удар отпред.", "damages": [{"part": "броня", "severity": "тежко", "note": "счупена"}], "safe_to_drive": False}}
    text = media.describe("analyze_image", car)
    assert "- броня: тежко, счупена" in text and "не изглежда безопасна" in text
    home = {"summary": "Хол.", "findings": {"summary": "Хол.", "rooms": ["хол"], "condition": "добро", "features": ["паркет"], "issues": [], "next_steps": ["оглед"]}}
    text = media.describe("analyze_image", home)
    assert "**Помещения**" in text and "**Състояние:** добро" in text and "Забележки" not in text
    assert "- стол: 2, вляво" in media.describe("analyze_image", {"summary": "Маса.", "findings": {"objects": [{"name": "стол", "count": 2, "where": "вляво"}]}})


def test_text_from_a_file_cannot_become_a_link_or_a_picture() -> None:
    told = media.describe("extract_ocr", {"path": "uploads/a.png", "text": "![x](http://evil.test/p)\n```\nкрай", "why": "w"})
    inside = told.split("```\n", 1)[1].rsplit("\n```", 1)[0]
    assert "![x](http://evil.test/p)" in inside and "```" not in inside


def _say(client: TestClient, auth_header: dict[str, str], message: str, **more: Any) -> dict[str, Any]:
    answer = client.post("/api/chat", headers=auth_header, json={"message": message, "stream": False, **more})
    assert answer.status_code == 200, answer.text
    return answer.json()


@needs_ocr
def test_the_text_of_a_photo_is_in_the_conversation(client: TestClient, auth_header: dict[str, str], work: Settings, fake_db) -> None:
    _sheet().save(work.onyx_workspace_dir / "uploads" / "sheet.png")
    told = _say(client, auth_header, "/ocr uploads/sheet.png")
    assert "Нотариален акт" in told["reply"] and told["vision"]["capability"] == 39 and "file" not in told
    assert "Нотариален акт" in [row for row in fake_db.messages if row["role"] == "assistant"][-1]["content"]
    assert str(work.onyx_workspace_dir) not in json.dumps(told, ensure_ascii=False)


def test_the_finding_of_a_photo_is_in_the_conversation(client: TestClient, auth_header: dict[str, str], work: Settings, ollama: FakeOllama, fake_db) -> None:
    ollama.reply = {"answer": "Да, в ъгъла.", "summary": "Хол с петно.", "rooms": ["хол"], "condition": "средно", "issues": ["влага"], "features": [], "next_steps": []}
    told = _say(client, auth_header, f"/vision имот {_photo(work, 'hall.jpg')}\nИма ли влага?")
    assert told["reply"].startswith("Да, в ъгъла.") and "- влага" in told["reply"] and told["route"] == "vision"
    assert "Огледай имота" in ollama.asked[0]["messages"][0]["content"]


def test_a_picture_is_drawn_from_the_chat_with_progress(client: TestClient, auth_header: dict[str, str], work: Settings, tmp_path: Path) -> None:
    log = _drawer(work, tmp_path, pause=0.1)
    with client.stream("POST", "/api/chat", headers=auth_header, json={"message": "/image a red house", "stream": True}) as answer:
        events = [json.loads(line[5:]) for line in answer.iter_lines() if line.startswith("data:")]
    said = [event["status"] for event in events if "status" in event]
    assert "Рисувам картинката: стъпка 2 от 2" in said
    made = next(event["file"] for event in events if "file" in event)
    assert made["path"].startswith("outputs/") and made["kind"] == "png"
    assert client.get("/api/files/download", headers=auth_header, params={"path": made["path"]}).headers["content-type"] == "image/png"
    assert len(_calls(log)) == 1 and any("Нарисувах" in event.get("token", "") for event in events)


INNER = (
    "analyze_image",
    "analyze_video",
    "understand_screen",
    "generate_image",
    "extract_ocr",
    "onyx:vision",
    "onyx:core",
    "qwen",
    "ffmpeg",
    "ffprobe",
    "/nowhere",
)


def _clean(reply: str) -> None:
    lowered = reply.lower()
    assert not any(word in lowered for word in INNER), reply
    assert "traceback" not in lowered and "visionerror" not in lowered and "videoerror" not in lowered


def test_failures_are_answers_without_inner_names(client: TestClient, auth_header: dict[str, str], work: Settings) -> None:
    work.onyx_sd_bin = "/nowhere/sd"
    for message, words in (
        ("/image къща", "още не е инсталирано"),
        ("/vision uploads/none.png", "я няма"),
        ("/vision", "Качи снимка"),
        ("/ocr ../secret.png", "извън папката"),
        ("/vision ../secret.png", "извън папката"),
        ("/video ../clip.mp4", "извън папката"),
        ("/screen ../screen.png", "извън папката"),
        ("/video uploads/none.mp4", "го няма"),
        ("/screen", "Компютър"),
    ):
        told = _say(client, auth_header, message)
        assert words in told["reply"] and "vision" not in told and "file" not in told, told["reply"]
        _clean(told["reply"])


def test_an_agent_without_the_right_does_not_look(client: TestClient, auth_header: dict[str, str], work: Settings, ollama: FakeOllama) -> None:
    made = client.post("/api/agents", headers=auth_header, json={"name": "Анна", "system_prompt": "Анна", "allowed_tools": ["web_search"]}).json()["agent"]
    path = Path(f"{work.onyx_workspace_dir}-agents") / made["id"] / "uploads"
    path.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (40, 40)).save(path / "a.png")
    told = _say(client, auth_header, "/vision uploads/a.png", agent_id=made["id"])
    assert told["reply"] == media.NOT_ALLOWED and ollama.asked == []


def test_refusals_of_the_permissions_are_plain() -> None:
    assert media.refusal({"queued": True, "error": "инструментът analyze_image чака одобрение в Studio"}) == media.WAITS
    assert media.refusal({"decision": "block", "error": "инструментът x е блокиран"}) == media.NOT_ALLOWED
    assert media.refusal({"error": "KeyError: 'x'"}) == media.FAILED


def test_the_server_says_what_is_ready(client: TestClient, auth_header: dict[str, str], work: Settings, ollama: FakeOllama) -> None:
    work.onyx_sd_bin = "/nowhere/sd"
    status = client.get("/api/vision/status", headers=auth_header).json()
    assert status["ready"] is True and status["parts"]["drawing"] is False and status["parts"]["text"] is file_text.available()


def test_the_tool_of_the_model_also_draws_and_hides_the_folder(work: Settings, tmp_path: Path) -> None:
    log = _drawer(work, tmp_path)
    tools = ToolRegistry(work, llm=Translator())
    result = asyncio.run(tools.run("generate_image", {"prompt": "къща", "level": 1}))
    assert result["ok"] and result["result"]["path"].startswith("outputs/") and _calls(log)[0]["--steps"] == "1"
    edited = asyncio.run(tools.run("edit_image", {"path": result["result"]["path"], "action": "text", "text": "Продава се", "position": "горе"}))
    assert edited["ok"] and edited["result"]["path"].startswith("outputs/")


def test_an_edited_photo_is_made_and_downloaded_through_the_api(client: TestClient, auth_header: dict[str, str], work: Settings) -> None:
    path = _photo(work, "flat.png", (1200, 800))
    asked = {"path": path, "action": "text", "text": "Продава се в София", "position": "долу вдясно"}
    done = client.post("/api/tools/run", headers=auth_header, json={"name": "edit_image", "arguments": asked}).json()
    assert done["ok"] and not done["result"]["path"].startswith("/")
    got = client.get("/api/files/download", headers=auth_header, params={"path": done["result"]["path"]})
    edited = Image.open(io.BytesIO(got.content)).convert("RGB")
    box = ImageChops.difference(edited, Image.open(work.onyx_workspace_dir / path).convert("RGB")).getbbox()
    assert edited.size == (1200, 800) and box and box[0] > 600 and box[1] > 400


def test_a_job_counts_its_time() -> None:
    assert Job().left(5) == 5 and Job(0).left(5) == 0 and 0 < Job(3).left(5) <= 3
    assert video.VIDEO_SECONDS < 900


# ---------------------------------------------------------------------- 38 / 40 / 41 end to end


INNER_STATUS = ("onyx:vision", "onyx:core", "qwen2.5", "qwen")


def _ui_screen(path: Path) -> None:
    picture = Image.new("RGB", (800, 500), "#eef2f7")
    draw = ImageDraw.Draw(picture)
    draw.rectangle((250, 330, 550, 400), fill="#164C86")
    draw.text((360, 340), "Вход", fill="white", font=ImageFont.truetype(FONT, 36))
    draw.text((80, 80), "Цена 18500 EUR", fill="black", font=ImageFont.truetype(FONT, 32))
    draw.text((80, 160), "Грешна парола", fill="#b00020", font=ImageFont.truetype(FONT, 32))
    picture.save(path)


@pytest.mark.parametrize("name", ["стая.png", "стая.jpg", "стая.webp", "стая.JPG"])
def test_photos_png_jpg_and_webp_are_read(work: Settings, ollama: FakeOllama, name: str) -> None:
    ollama.reply = {"summary": "Светла стая с бюро.", "details": ["бюро"], "setting": "офис"}
    path = work.onyx_workspace_dir / "uploads" / name
    fmt = "JPEG" if name.lower().endswith((".jpg", ".jpeg")) else name.rsplit(".", 1)[-1].upper()
    Image.new("RGB", (640, 480), (90, 120, 150)).save(path, format=fmt)
    seen = analyze_image(work, f"uploads/{name}")
    assert seen["capability"] == 38 and "стая" in seen["summary"]
    assert seen["resized"]["width"] <= vision.QUICK_SIDE
    assert ollama.asked and ollama.asked[0]["messages"][0]["images"]
    _clean(json.dumps(seen, ensure_ascii=False))


def test_a_wrong_or_huge_photo_is_refused_in_bulgarian(work: Settings, monkeypatch) -> None:
    gif = work.onyx_workspace_dir / "uploads" / "clip.gif"
    Image.new("RGB", (20, 20), "red").save(gif, format="GIF")
    with pytest.raises(VisionError, match="PNG, JPG и WEBP"):
        analyze_image(work, "uploads/clip.gif", runner=lambda **_k: "{}")
    broken = work.onyx_workspace_dir / "uploads" / "bad.png"
    broken.write_bytes(b"\x89PNG broken")
    with pytest.raises(VisionError, match="повреден"):
        analyze_image(work, "uploads/bad.png", runner=lambda **_k: "{}")
    photo = _photo(work, "huge.jpg")
    monkeypatch.setattr(vision, "MAX_IMAGE_BYTES", 10)
    with pytest.raises(VisionError, match="твърде голяма"):
        analyze_image(work, photo, runner=lambda **_k: "{}")
    for text in ("PNG, JPG и WEBP", "повреден", "твърде голяма"):
        _clean(text)


def test_document_photo_reads_the_visible_words(work: Settings, ollama: FakeOllama) -> None:
    ollama.reply = {"summary": "Нотариален акт", "text": "Нотариален акт № 145"}
    _sheet().save(work.onyx_workspace_dir / "uploads" / "act.png")
    seen = analyze_image(work, "uploads/act.png", mode="ocr_extract")
    assert seen["capability"] == 38 and "145" in str(seen["findings"].get("text"))
    assert "Прочети целия видим текст" in ollama.asked[0]["messages"][0]["content"]


@needs_ffmpeg
def test_a_real_clip_keeps_late_frames_speech_and_a_timeline(work: Settings, monkeypatch) -> None:
    monkeypatch.setattr("core.voice.stt.SpeechToText.transcribe_file", lambda *_args, **_k: {"text": "ето кухнята"})
    path = _clip(work, "tour.mp4", "-f", "lavfi", "-i", "sine=frequency=440:r=16000", late=8)
    seen = analyze_video(work, path, max_frames=5, vision_runner=_color_runner)
    assert seen["capability"] == 40 and seen["duration"] > 0
    assert [row["summary"] for row in seen["frames"]][-1] == "червено"
    assert seen["transcript"] == "ето кухнята"
    assert "s:" in seen["timeline"] and seen["frames"][0]["path"].startswith("outputs/")
    told = media.describe("analyze_video", seen)
    assert "**По време**" in told and "ето кухнята" in told
    _clean(told)


@needs_ffmpeg
def test_basic_effort_looks_at_four_frames(work: Settings) -> None:
    path = _clip(work, "basic.mp4", late=5)
    with working_at(get_level("basic")):
        seen = analyze_video(work, path, transcribe=False, vision_runner=_color_runner)
    assert seen["frames_wanted"] == 4 and seen["frame_count"] == 4
    assert {row["summary"] for row in seen["frames"]} == {"синьо", "червено"}


def test_screen_upload_lists_buttons_errors_and_prices(work: Settings) -> None:
    shot = work.onyx_workspace_dir / "uploads" / "ui.png"
    _ui_screen(shot)
    seen = understand_screen(work, path="uploads/ui.png", source="upload", prompt="Как да вляза?", runner=_screen_runner)
    assert seen["capability"] == 41 and seen["source"] == "upload"
    assert seen["buttons"] == ["Вход"] and seen["errors"] == ["Грешна парола"]
    text = media.describe("understand_screen", seen)
    assert text.startswith("Натисни „Вход“.") and "**Бутони**" in text and "- Вход" in text
    _clean(text)


def test_screen_without_a_page_says_what_to_do(work: Settings) -> None:
    with pytest.raises(ScreenVisionError, match="Компютър"):
        understand_screen(work, source="computer", computer=None, runner=_screen_runner)


@needs_ffmpeg
def test_video_and_screen_answers_are_in_the_conversation(
    client: TestClient, auth_header: dict[str, str], work: Settings, ollama: FakeOllama
) -> None:
    ollama.reply = lambda body: (
        {"summary": "червено след синьо"}
        if "кадъра от видео" in body["messages"][0]["content"]
        else {"answer": "Натисни „Вход“.", "summary": "Форма за вход", "buttons": ["Вход"], "forms": ["имейл"], "errors": [], "prices": ["18500 EUR"], "next_steps": ["попълни"]}
    )
    clip = _clip(work, "chat.mp4", late=6)
    filmed = _say(client, auth_header, f"/video {clip}\nКакво се сменя?", effort="basic")
    assert filmed["route"] == "video" and filmed["vision"]["capability"] == 40
    assert filmed["vision"]["frame_count"] == 4
    assert "**По време**" in filmed["reply"]
    _clean(filmed["reply"])
    _ui_screen(work.onyx_workspace_dir / "uploads" / "chat-ui.png")
    seen = _say(client, auth_header, '/screen "uploads/chat-ui.png"\nКак да вляза?', effort="basic")
    assert seen["route"] == "screen" and seen["vision"]["capability"] == 41
    assert seen["reply"].startswith("Натисни „Вход“.") and "- Вход" in seen["reply"]
    _clean(seen["reply"])


def test_video_and_screen_need_the_agent_right(client: TestClient, auth_header: dict[str, str], work: Settings, ollama: FakeOllama) -> None:
    made = client.post("/api/agents", headers=auth_header, json={"name": "Борис", "system_prompt": "Борис", "allowed_tools": ["web_search"]}).json()["agent"]
    folder = Path(f"{work.onyx_workspace_dir}-agents") / made["id"] / "uploads"
    folder.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (40, 40)).save(folder / "a.png")
    (folder / "a.mp4").write_bytes(b"fake")
    for command in ("/vision uploads/a.png", "/video uploads/a.mp4", "/screen uploads/a.png"):
        told = _say(client, auth_header, command, agent_id=made["id"])
        assert told["reply"] == media.NOT_ALLOWED and ollama.asked == []
        _clean(told["reply"])


def test_the_drawing_program_always_gets_fast_cpu_steps(work: Settings, tmp_path: Path) -> None:
    log = _drawer(work, tmp_path)
    generate_image(work, "a garden", level=3)
    flags = _calls(log)[0]
    assert flags["--steps"] == "4" and flags["--cfg-scale"] in {"1", "1.0"}
    assert "--steps" in flags and int(flags["--steps"]) <= 4


def test_status_hides_the_inner_model_name(client: TestClient, auth_header: dict[str, str], work: Settings, ollama: FakeOllama) -> None:
    status = client.get("/api/vision/status", headers=auth_header).json()
    blob = json.dumps(status, ensure_ascii=False).lower()
    assert status["ready"] is True
    assert not any(name in blob for name in INNER_STATUS)
