from __future__ import annotations

import json
import subprocess
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from core.config import Settings
from core.tools.documents import DocumentError
from core.tools.images import ImageError, edit_image, generate_image
from core.tools.ocr import OcrError, extract_ocr
from core.tools.screen_vision import ScreenVisionError, understand_screen
from core.tools.video import VideoError, analyze_video
from core.tools.vision import VisionError, analyze_image, prepare_image, resolve_image


def _settings(tmp_path: Path) -> Settings:
    workspace = tmp_path / "workspace"
    workspace.mkdir()
    (workspace / "outputs").mkdir()
    (workspace / "uploads").mkdir()
    return Settings(
        postgres_password="p",
        onyx_api_token="t",
        onyx_workspace_dir=workspace,
        onyx_memory_dir=tmp_path / "memory",
        onyx_skills_dir=tmp_path / "skills",
        onyx_sd_bin=str(tmp_path / "missing-sd"),
        onyx_sd_model=str(tmp_path / "missing-model"),
        onyx_computer_shots_dir=tmp_path / "shots",
        ollama_url="http://127.0.0.1:9",
    )


def _png(path: Path, size: tuple[int, int] = (1600, 900), color: tuple[int, int, int] = (20, 40, 80)) -> None:
    Image.new("RGB", size, color=color).save(path)


def _vision_runner(prompt: str, image_b64: str, model: str) -> str:
    assert image_b64
    assert model
    lowered = prompt.lower()
    if "ocr" in lowered or "текст" in lowered:
        return json.dumps({"summary": "намерен текст", "text": "ONYX 18500 EUR", "lines": ["ONYX 18500 EUR"]})
    if "имот" in lowered or "стаи" in lowered:
        return json.dumps(
            {
                "summary": "светла всекидневна",
                "rooms": ["всекидневна"],
                "condition": "добро",
                "issues": [],
                "features": ["паркет"],
                "next_steps": ["оглед на място"],
            }
        )
    if "автомобил" in lowered or "щет" in lowered:
        return json.dumps(
            {
                "summary": "лека драскотина",
                "damages": [{"part": "броня", "severity": "леко", "note": "драскотина"}],
                "safe_to_drive": True,
                "next_steps": ["снимка отблизо"],
            }
        )
    if "обект" in lowered:
        return json.dumps({"summary": "два обекта", "objects": [{"name": "стол", "count": 2, "where": "ляво"}]})
    if "екран" in lowered or "ui елементи" in lowered or "бутони" in lowered:
        return json.dumps(
            {
                "summary": "форма за вход",
                "elements": [{"kind": "button", "label": "Вход"}],
                "buttons": ["Вход"],
                "forms": ["имейл"],
                "errors": [],
                "prices": ["18500 EUR"],
                "next_steps": ["попълни формата"],
            }
        )
    return json.dumps({"summary": "тих офис с бюро", "details": ["бюро", "прозорец"], "setting": "офис"})


def test_module6_generate_and_edit_still_work(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    source = settings.onyx_workspace_dir / "in.png"
    _png(source, (40, 20))
    edited = edit_image(settings, "in.png", action="resize", width=10, height=8, output_name="out.png")
    assert Image.open(edited["path"]).size == (10, 8)

    binary = tmp_path / "sd"
    model = tmp_path / "model.gguf"
    binary.write_text("#!/bin/sh\n", encoding="utf-8")
    model.write_text("model", encoding="utf-8")
    settings.onyx_sd_bin = str(binary)
    settings.onyx_sd_model = str(model)

    def runner(command, timeout):
        output = Path(command[command.index("-o") + 1])
        Image.new("RGB", (8, 8), color=(1, 2, 3)).save(output)
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    generated = generate_image(settings, "a quiet office", output_name="gen.png", runner=runner)
    assert Path(generated["path"]).is_file()
    with pytest.raises((ImageError, DocumentError)):
        edit_image(settings, "../secret.png", action="resize", width=1, height=1)


def test_analyze_image_modes_resize_and_path_security(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    source = settings.onyx_workspace_dir / "uploads" / "office.png"
    _png(source)
    prepared = prepare_image(source)
    assert prepared["width"] <= 1280
    assert prepared["original_size"] == [1600, 900]
    assert prepared["base64"]

    described = analyze_image(settings, "uploads/office.png", mode="describe", runner=_vision_runner)
    assert described["capability"] == 38
    assert described["mode"] == "describe"
    assert "офис" in described["summary"]
    assert Path(settings.onyx_workspace_dir / described["thumbnail"]).is_file()
    assert described["resized"]["width"] <= 1280

    objects = analyze_image(settings, "uploads/office.png", mode="objects", runner=_vision_runner)
    assert objects["findings"]["objects"][0]["name"] == "стол"

    ocr_mode = analyze_image(settings, "uploads/office.png", mode="ocr_extract", runner=_vision_runner)
    assert "ONYX" in str(ocr_mode["findings"].get("text"))

    estate = analyze_image(settings, "uploads/office.png", mode="real_estate_inspect", runner=_vision_runner)
    assert estate["findings"]["rooms"] == ["всекидневна"]

    car = analyze_image(settings, "uploads/office.png", mode="car_damage_inspect", runner=_vision_runner)
    assert car["findings"]["damages"][0]["part"] == "броня"

    with pytest.raises(VisionError):
        analyze_image(settings, "uploads/office.png", mode="unknown", runner=_vision_runner)
    with pytest.raises((VisionError, DocumentError)):
        resolve_image(settings, "../secret.png")
    with pytest.raises(VisionError):
        analyze_image(settings, "uploads/missing.png", runner=_vision_runner)


def test_analyze_image_missing_model_is_clear(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    source = settings.onyx_workspace_dir / "uploads" / "office.jpg"
    Image.new("RGB", (32, 32), color=(9, 9, 9)).save(source, format="JPEG")
    with pytest.raises(VisionError, match="не е инсталирано"):
        analyze_image(settings, "uploads/office.jpg", available_models=[])


def test_ocr_tesseract_and_vision_fallback(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    source = settings.onyx_workspace_dir / "uploads" / "scan.png"
    _png(source, (80, 40))

    def tesseract_runner(command, **_kwargs):
        return SimpleNamespace(returncode=0, stdout="Фактура 12\n", stderr="")

    local = extract_ocr(settings, "uploads/scan.png", tesseract_runner=tesseract_runner, prefer="tesseract")
    assert local["capability"] == 39
    assert local["engine"] == "tesseract"
    assert "Фактура" in local["text"]

    vision = extract_ocr(settings, "uploads/scan.png", vision_runner=_vision_runner, prefer="vision")
    assert vision["engine"] == "vision"
    assert "ONYX" in vision["text"]

    note = settings.onyx_workspace_dir / "uploads" / "note.txt"
    note.write_text("локален текст", encoding="utf-8")
    text = extract_ocr(settings, "uploads/note.txt")
    assert text["engine"] == "text"
    with pytest.raises((OcrError, DocumentError)):
        extract_ocr(settings, "../secret.png")


def _write_frames(source: Path, dest_dir: Path, max_frames: int) -> list[dict[str, object]]:
    dest_dir.mkdir(parents=True, exist_ok=True)
    rows = []
    for index in range(min(3, max_frames)):
        path = dest_dir / f"frame-{index + 1:02d}.jpg"
        Image.new("RGB", (64, 36), color=(10 * index, 40, 80)).save(path, format="JPEG")
        rows.append({"path": path, "t": float(index)})
    return rows


def test_analyze_video_timeline_and_limits(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    video = settings.onyx_workspace_dir / "uploads" / "clip.mp4"
    video.write_bytes(b"fake-video")

    def probe_runner(command, **_kwargs):
        payload = {"format": {"duration": "4.0"}, "streams": [{"codec_type": "video", "width": 640, "height": 360}]}
        return SimpleNamespace(returncode=0, stdout=json.dumps(payload), stderr="")

    result = analyze_video(
        settings,
        "uploads/clip.mp4",
        interval=1.0,
        max_frames=6,
        transcribe=True,
        vision_runner=_vision_runner,
        probe_runner=probe_runner,
        extractor=_write_frames,
        transcriber=lambda _path: "здравей от видеото",
    )
    assert result["capability"] == 40
    assert result["frame_count"] == 3
    assert result["resolution"] == [640, 360]
    assert result["transcript"] == "здравей от видеото"
    assert "0.0s" in result["timeline"]
    assert result["frames"][0]["summary"]

    with pytest.raises((VideoError, DocumentError)):
        analyze_video(settings, "../clip.mp4", extractor=_write_frames, vision_runner=_vision_runner)

    huge = settings.onyx_workspace_dir / "uploads" / "long.mp4"
    huge.write_bytes(b"fake")

    def long_probe(command, **_kwargs):
        payload = {"format": {"duration": "400"}, "streams": [{"width": 10, "height": 10}]}
        return SimpleNamespace(returncode=0, stdout=json.dumps(payload), stderr="")

    with pytest.raises(VideoError, match="дълго"):
        analyze_video(
            settings,
            "uploads/long.mp4",
            vision_runner=_vision_runner,
            probe_runner=long_probe,
            extractor=_write_frames,
        )


def test_analyze_video_ffmpeg_when_available(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    video = settings.onyx_workspace_dir / "uploads" / "real.mp4"
    made = subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "color=c=blue:s=320x240:d=2",
            "-pix_fmt",
            "yuv420p",
            str(video),
        ],
        check=False,
        capture_output=True,
        text=True,
    )
    if made.returncode != 0 or not video.is_file():
        pytest.skip("ffmpeg не успя да направи тестово видео")
    result = analyze_video(
        settings,
        "uploads/real.mp4",
        interval=1.0,
        max_frames=6,
        transcribe=False,
        vision_runner=_vision_runner,
    )
    assert result["frame_count"] >= 1
    assert result["duration"] > 0
    assert result["frames"][0]["path"].startswith("outputs/")


def test_understand_screen_upload_and_computer(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    shot = settings.onyx_workspace_dir / "uploads" / "screen.png"
    _png(shot, (390, 844), (12, 16, 24))
    uploaded = understand_screen(settings, path="uploads/screen.png", source="upload", runner=_vision_runner)
    assert uploaded["capability"] == 41
    assert uploaded["buttons"] == ["Вход"]
    assert uploaded["prices"] == ["18500 EUR"]
    assert uploaded["next_steps"]

    class FakeComputer:
        def screenshot_path(self, name=None, agent_id=None):
            return shot

        def status(self, agent_id=None):
            return {"active": True}

    captured = understand_screen(
        settings,
        source="computer",
        computer=FakeComputer(),
        agent_id="agent-1",
        runner=_vision_runner,
    )
    assert captured["source"] == "computer"
    assert captured["buttons"] == ["Вход"]
    with pytest.raises(ScreenVisionError):
        understand_screen(settings, source="computer", computer=None, runner=_vision_runner)


def test_module6_api_tools_and_agent_isolation(
    client: TestClient,
    auth_header: dict[str, str],
    settings: Settings,
    fake_db,
    monkeypatch,
) -> None:
    settings.onyx_workspace_dir.mkdir(parents=True, exist_ok=True)
    (settings.onyx_workspace_dir / "uploads").mkdir(exist_ok=True)
    image = settings.onyx_workspace_dir / "uploads" / "office.png"
    _png(image, (64, 48))

    def fake_analyze(settings_obj, path, mode="describe", prompt=None, runner=None, available_models=None):
        return analyze_image(settings_obj, path, mode=mode, prompt=prompt, runner=_vision_runner)

    def fake_video(settings_obj, path, **kwargs):
        kwargs["vision_runner"] = _vision_runner
        kwargs["extractor"] = _write_frames
        kwargs["transcriber"] = lambda _path: "тон"
        kwargs["probe_runner"] = lambda command, **_k: SimpleNamespace(
            returncode=0,
            stdout=json.dumps({"format": {"duration": "3"}, "streams": [{"width": 320, "height": 240, "codec_type": "video"}]}),
            stderr="",
        )
        return analyze_video(settings_obj, path, **kwargs)

    def fake_screen(settings_obj, **kwargs):
        kwargs["runner"] = _vision_runner
        return understand_screen(settings_obj, **kwargs)

    def fake_ocr(settings_obj, path, **kwargs):
        kwargs["vision_runner"] = _vision_runner
        kwargs["tesseract_runner"] = lambda command, **_k: SimpleNamespace(returncode=0, stdout="OCR OK", stderr="")
        kwargs["prefer"] = "tesseract"
        return extract_ocr(settings_obj, path, **kwargs)

    monkeypatch.setattr("core.tools.registry.analyze_image", fake_analyze)
    monkeypatch.setattr("core.tools.registry.analyze_video", fake_video)
    monkeypatch.setattr("core.tools.registry.understand_screen", fake_screen)
    monkeypatch.setattr("core.tools.registry.extract_ocr", fake_ocr)

    listed = {item["name"] for item in client.get("/api/tools", headers=auth_header).json()["tools"]}
    assert {"generate_image", "edit_image", "extract_ocr", "analyze_image", "analyze_video", "understand_screen"} <= listed

    analyzed = client.post("/api/vision/analyze", headers=auth_header, json={"path": "uploads/office.png", "mode": "describe"})
    assert analyzed.status_code == 200, analyzed.text
    assert analyzed.json()["capability"] == 38
    assert analyzed.json()["summary"]

    objects = client.post(
        "/api/tools/run",
        headers=auth_header,
        json={"name": "analyze_image", "arguments": {"path": "uploads/office.png", "mode": "objects"}},
    )
    assert objects.json()["ok"] is True

    ocr = client.post("/api/vision/ocr", headers=auth_header, json={"path": "uploads/office.png"})
    assert ocr.status_code == 200
    assert ocr.json()["capability"] == 39

    video = settings.onyx_workspace_dir / "uploads" / "clip.mp4"
    video.write_bytes(b"fake-video")
    filmed = client.post("/api/vision/video", headers=auth_header, json={"path": "uploads/clip.mp4", "max_frames": 6})
    assert filmed.status_code == 200, filmed.text
    assert filmed.json()["frame_count"] >= 1

    screen = settings.onyx_workspace_dir / "uploads" / "screen.png"
    _png(screen, (120, 200))
    seen = client.post("/api/vision/screen", headers=auth_header, json={"path": "uploads/screen.png", "source": "upload"})
    assert seen.status_code == 200, seen.text
    assert seen.json()["capability"] == 41

    stolen = client.post("/api/vision/analyze", headers=auth_header, json={"path": "../office.png"})
    assert stolen.status_code == 400

    anna = client.post("/api/agents", headers=auth_header, json={"name": "Анна", "system_prompt": "Анна"}).json()["agent"]["id"]
    boris = client.post("/api/agents", headers=auth_header, json={"name": "Борис", "system_prompt": "Борис"}).json()["agent"]["id"]
    fake_db.private_agents.update({anna, boris})
    anna_dir = Path(f"{settings.onyx_workspace_dir}-agents") / anna / "uploads"
    anna_dir.mkdir(parents=True, exist_ok=True)
    _png(anna_dir / "secret.png", (32, 32), (200, 10, 10))
    mine = client.post(
        "/api/vision/analyze",
        headers=auth_header,
        json={"path": "uploads/secret.png", "agent_id": anna},
    )
    assert mine.status_code == 200, mine.text
    other = client.post(
        "/api/vision/analyze",
        headers=auth_header,
        json={"path": "uploads/secret.png", "agent_id": boris},
    )
    assert other.status_code == 400

    chat = client.post("/api/chat", headers=auth_header, json={"message": "/vision uploads/office.png", "stream": False})
    assert chat.status_code == 200, chat.text
    assert chat.json()["route"] == "vision"
    assert chat.json()["vision"]["capability"] == 38

    assert client.post("/api/vision/analyze", json={"path": "uploads/office.png"}).status_code == 401
    status = client.get("/api/vision/status", headers=auth_header)
    assert status.status_code == 200
    assert "modes" in status.json()
