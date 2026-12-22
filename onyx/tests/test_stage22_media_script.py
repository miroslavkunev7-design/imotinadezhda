"""The server script of Module 6: its parts run here with stand-in programs and a temporary folder."""

import hashlib
import os
import re
import subprocess
from pathlib import Path

import pytest

from core.config import Settings

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "stage22-media.sh"


@pytest.fixture
def server(tmp_path: Path):
    """Runs functions of the script against a temporary /opt/onyx, with only the given programs replaced."""
    root = tmp_path / "opt"
    for name in ("bin", "models", "modelfiles"):
        (root / name).mkdir(parents=True)
    fakes = tmp_path / "fakes"
    fakes.mkdir()

    def run(what: str, env: str = "", **programs: str) -> subprocess.CompletedProcess[str]:
        if not (root / ".env").exists() or env:
            (root / ".env").write_text(env, encoding="utf-8")
        for name, body in programs.items():
            (fakes / name).write_text(f"#!/usr/bin/env bash\n{body}\n", encoding="utf-8")
            (fakes / name).chmod(0o755)
        return subprocess.run(
            ["bash", "-c", f'source "{SCRIPT}"; {what}'],
            capture_output=True,
            text=True,
            timeout=60,
            check=False,
            env={**os.environ, "ONYX_ROOT": str(root), "PATH": f"{fakes}:{os.environ['PATH']}", "FAKES": str(fakes)},
        )

    run.root = root
    return run


def test_script_is_valid_and_everything_from_outside_is_pinned() -> None:
    assert subprocess.run(["bash", "-n", str(SCRIPT)], check=False).returncode == 0
    text = SCRIPT.read_text(encoding="utf-8")
    assert os.access(SCRIPT, os.X_OK)
    assert "set -euo pipefail" in text
    assert re.search(r'SD_COMMIT="[0-9a-f]{40}"', text)
    assert len(re.findall(r'_SHA="[0-9a-f]{64}"', text)) == 3
    assert "/resolve/main/" not in text


def test_settings_are_replaced_once_and_the_rest_of_the_file_stays(server) -> None:
    old = "ONYX_API_TOKEN=keep/me|as&is\nONYX_SD_MODEL=/opt/onyx/models/sdxl-turbo.gguf\nONYX_IMAGE_TIMEOUT=180\nONYX_VISION_TIMEOUT=600\nONYX_LAST=1"
    first = server("write_settings", env=old)
    assert first.returncode == 0, first.stderr
    written = (server.root / ".env").read_text(encoding="utf-8")
    rows = dict(line.split("=", 1) for line in written.splitlines())
    assert rows["ONYX_API_TOKEN"] == "keep/me|as&is"
    assert rows["ONYX_LAST"] == "1"
    assert rows["ONYX_SD_MODEL"].endswith("/models/sd_turbo-f16-q8_0.gguf")
    assert rows["ONYX_IMAGE_TIMEOUT"] == "300"
    assert rows["ONYX_VISION_TIMEOUT"] == "600"
    again = server("write_settings")
    assert again.stdout == ""
    assert (server.root / ".env").read_text(encoding="utf-8") == written


def test_settings_of_the_script_are_the_ones_the_core_reads(server, monkeypatch) -> None:
    server("write_settings", env="POSTGRES_PASSWORD=x\n")
    for line in (server.root / ".env").read_text(encoding="utf-8").splitlines():
        monkeypatch.setenv(*line.split("=", 1))
    settings = Settings(_env_file=None)
    assert Path(settings.onyx_sd_bin) == server.root / "bin" / "sd"
    assert Path(settings.onyx_sd_model).parent == server.root / "models"
    assert Path(settings.onyx_sd_taesd).name == "taesd.safetensors"
    assert Path(settings.onyx_cutout_model).name == "u2netp.onnx"
    assert (settings.onyx_image_threads, settings.onyx_image_timeout, settings.onyx_vision_timeout) == (0, 300, 300)


def test_a_wrong_download_is_refused_and_a_right_one_is_not_downloaded_again(server) -> None:
    # The stand-in writes the asked file and counts how often it was called.
    curl = 'while [[ $# -gt 0 ]]; do [[ "$1" == -o ]] && printf "%s" "$BODY" >"$2"; shift; done; echo x >>"$FAKES/calls"'
    good = hashlib.sha256(b"model").hexdigest()
    target = server.root / "models" / "m.bin"
    bad = server(f'export BODY=broken; fetch http://x "{target}" {good} "модел"', curl=curl)
    assert bad.returncode == 1
    assert "не е очакваният" in bad.stderr
    assert list(target.parent.iterdir()) == []
    for _ in range(2):
        assert server(f'export BODY=model; fetch http://x "{target}" {good} "модел"', curl=curl).returncode == 0
    assert target.read_bytes() == b"model"
    assert (Path(server.root).parent / "fakes" / "calls").read_text().count("x") == 2


@pytest.mark.parametrize(
    ("seeing", "pulled", "chosen"),
    [("onyx:vision", False, "onyx:vision"), ("onyx:core", False, "onyx:core"), ("", True, "onyx:vision")],
)
def test_vision_model_is_downloaded_only_when_nothing_here_can_see(server, seeing: str, pulled: bool, chosen: str) -> None:
    ollama = (
        'case "$1" in\n'
        f'  show) if [[ "$2" == "{seeing}" || -f "$FAKES/made-$2" ]]; then echo "    vision"; else echo "    completion"; echo "    Ти си vision модул"; fi ;;\n'
        '  pull) echo "$2" >"$FAKES/pulled" ;;\n'
        '  create) touch "$FAKES/made-$2" ;;\n'
        "esac"
    )
    done = server("need_space() { :; }; install_vision", env="ONYX_VISION_MODEL=onyx:vision\n", ollama=ollama)
    assert done.returncode == 0, done.stderr
    assert (Path(server.root).parent / "fakes" / "pulled").exists() is pulled
    assert f"ONYX_VISION_MODEL={chosen}\n" in (server.root / ".env").read_text(encoding="utf-8")


def test_the_trial_picture_must_really_appear(server) -> None:
    program = server.root / "bin" / "sd"
    program.write_text("#!/usr/bin/env bash\necho 'load model failed'\nexit 0\n", encoding="utf-8")
    program.chmod(0o755)
    empty = server("draw_once", env="ONYX_IMAGE_THREADS=3\n")
    assert empty.returncode == 1
    assert "load model failed" in empty.stderr and "не се получи" in empty.stderr
    program.write_text(
        '#!/usr/bin/env bash\necho "$*" >"$FAKES/args"\nwhile [[ $# -gt 0 ]]; do [[ "$1" == -o ]] && echo png >"$2"; shift; done\n',
        encoding="utf-8",
    )
    drawn = server("draw_once")
    assert drawn.returncode == 0, drawn.stderr
    asked = (Path(server.root).parent / "fakes" / "args").read_text(encoding="utf-8")
    assert "-t 3" in asked and "--steps 1" in asked and "--cfg-scale 1" in asked and "--taesd" in asked
