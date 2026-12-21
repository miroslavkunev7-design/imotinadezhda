from pathlib import Path

from fastapi.testclient import TestClient

from core.voice.stt import VoiceError, safe_audio_filename
from core.voice.tts import strip_markdown


def test_strip_markdown_for_bulgarian_speech() -> None:
    raw = "# Заглавие\n\n**Миро**, виж [сайта](https://example.local) и `код`.\n\n- първо\n- второ\n"
    cleaned = strip_markdown(raw)
    assert "Заглавие" in cleaned
    assert "Миро" in cleaned
    assert "сайта" in cleaned
    assert "example.local" not in cleaned
    assert "**" not in cleaned
    assert "`" not in cleaned
    assert "първо" in cleaned


def test_audio_filename_rejects_traversal_and_injection() -> None:
    assert safe_audio_filename("speech.webm") == "speech.webm"
    for bad in ("../secret.wav", "..\\secret.wav", "note.wav;rm", "clip.exe", "/tmp/a.wav"):
        try:
            safe_audio_filename(bad)
        except VoiceError:
            continue
        raise AssertionError(f"трябваше да блокира {bad}")


def test_voice_endpoints_require_auth(client: TestClient) -> None:
    assert client.post("/api/voice/stt").status_code == 401
    assert client.post("/api/voice/tts", json={"text": "здравей"}).status_code == 401
    assert client.post("/api/voice/converse").status_code == 401


def test_stt_tts_and_converse(client: TestClient, auth_header: dict[str, str], settings) -> None:
    audio = ("speech.webm", b"fake-audio", "audio/webm")
    stt = client.post("/api/voice/stt", headers=auth_header, files={"file": audio})
    assert stt.status_code == 200
    assert stt.json()["text"] == "здравей от микрофона"
    assert stt.json()["language"] == "bg"

    tts = client.post(
        "/api/voice/tts",
        headers=auth_header,
        json={"text": "**Здравей**, Миро."},
    )
    assert tts.status_code == 200
    body = tts.json()
    assert body["text"] == "Здравей, Миро."
    assert body["audio_base64"]
    assert body["audio_url"].startswith("/api/files/download?path=voice/")
    wav_name = body["audio_url"].split("path=", 1)[1]
    downloaded = client.get("/api/files/download", headers=auth_header, params={"path": wav_name})
    assert downloaded.status_code == 200
    assert downloaded.content[:4] == b"RIFF"

    agents = client.get("/api/agents", headers=auth_header).json()["agents"]
    agent_id = agents[0]["id"]
    converse = client.post(
        "/api/voice/converse",
        headers=auth_header,
        files={"file": audio},
        data={"agent_id": agent_id, "mode": "ops", "depth": "fast"},
    )
    assert converse.status_code == 200
    payload = converse.json()
    assert payload["transcript"] == "здравей от микрофона"
    assert payload["reply"]
    assert payload["session_id"]
    assert payload["audio_base64"]
    assert (settings.onyx_workspace_dir / "voice").is_dir()


def test_stt_rejects_unsafe_upload(client: TestClient, auth_header: dict[str, str]) -> None:
    denied = client.post(
        "/api/voice/stt",
        headers=auth_header,
        files={"file": ("../escape.wav", b"xxxx", "audio/wav")},
    )
    assert denied.status_code == 400
    exe = client.post(
        "/api/voice/stt",
        headers=auth_header,
        files={"file": ("clip.exe", b"xxxx", "application/octet-stream")},
    )
    assert exe.status_code == 400


def test_converter_uses_argv_not_shell(tmp_path: Path, settings) -> None:
    from core.voice.stt import convert_to_wav

    source = tmp_path / "in.webm"
    dest = tmp_path / "out.wav"
    source.write_bytes(b"abc")
    seen: dict[str, object] = {}

    def runner(command, check=False, capture_output=True):
        seen["command"] = command
        dest.write_bytes(b"RIFF")

        class Result:
            returncode = 0

        return Result()

    convert_to_wav(settings, source, dest, runner=runner)
    command = seen["command"]
    assert isinstance(command, list)
    assert command[0] == settings.onyx_ffmpeg_bin
    assert str(source) in command
    assert ";" not in "".join(command)
