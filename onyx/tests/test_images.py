from pathlib import Path
from types import SimpleNamespace

import pytest
from PIL import Image

from core.config import Settings
from core.tools.documents import DocumentError
from core.tools.images import ImageError, edit_image, generate_image


def _settings(tmp_path: Path) -> Settings:
    workspace = tmp_path / "workspace"
    workspace.mkdir()
    return Settings(
        postgres_password="p",
        onyx_api_token="t",
        onyx_workspace_dir=workspace,
        onyx_memory_dir=tmp_path / "memory",
        onyx_skills_dir=tmp_path / "skills",
        onyx_sd_bin=str(tmp_path / "missing-sd"),
        onyx_sd_model=str(tmp_path / "missing-model"),
    )


def _png(path: Path) -> None:
    Image.new("RGB", (40, 20), color=(20, 40, 80)).save(path)


def test_pillow_edit_resize_crop_convert(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    source = settings.onyx_workspace_dir / "in.png"
    _png(source)
    resized = edit_image(settings, "in.png", action="resize", width=10, height=8, output_name="out.png")
    cropped = edit_image(settings, "in.png", action="crop", box=[0, 0, 10, 10], output_name="crop.png")
    converted = edit_image(settings, "in.png", action="convert", fmt="webp", output_name="out.webp")
    assert Image.open(resized["path"]).size == (10, 8)
    assert Image.open(cropped["path"]).size == (10, 10)
    assert Path(converted["path"]).suffix == ".webp"


def test_image_path_traversal_blocked(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    with pytest.raises((ImageError, DocumentError)):
        edit_image(settings, "../secret.png", action="resize", width=1, height=1)


def test_generate_image_mocked_local_backend(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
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

    result = generate_image(settings, "a quiet office", output_name="gen.png", runner=runner)
    assert Path(result["path"]).is_file()
    assert result["backend"] == "sdcpp"
