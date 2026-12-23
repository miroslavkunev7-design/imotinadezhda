"""Module 7, components 42, 43 and 45: recognition, the voice and the transcription of recordings.

ffmpeg, the files and the server are real. Only the speech model is replaced, because it is not part of the repository.
"""

from __future__ import annotations

import os
import shutil
import stat
import subprocess
import sys
import threading
import time
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import numpy as np
import pytest
from docx import Document
from fastapi.testclient import TestClient

from core.jobs import JobError, JobRunner, JobStore
from core.tools import transcribe as transcribe_module
from core.voice import stt as stt_module
from core.voice.stt import SpeechToText, VoiceError, convert_to_wav, safe_audio_filename, sound_windows, wav_seconds
from core.voice.tts import TextToSpeech, silent_wav, strip_markdown

needs_ffmpeg = pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg липсва")


def make_sound(path: Path, seconds: float = 2, *codec: str) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    command = ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"sine=frequency=220:duration={seconds}", *codec, str(path)]
    subprocess.run(command, check=True, timeout=60)
    return path


class FakeWhisper:
    """Stands for faster_whisper.WhisperModel and remembers how it was made and asked."""

    made: list[dict[str, Any]] = []
    asked: list[dict[str, Any]] = []
    heard = ("bg", 0.95)

    def __init__(self, folder: str, **options: Any) -> None:
        time.sleep(0.05)
        FakeWhisper.made.append({"folder": folder, **options})

    def detect_language(self, samples: Any, vad_filter: bool = False) -> tuple[str, float, list[Any]]:
        return (*FakeWhisper.heard, [])

    def transcribe(self, samples: Any, **options: Any) -> tuple[Any, Any]:
        FakeWhisper.asked.append({"samples": samples, **options})
        rows = [(0.0, 1.0, " Добър ден. "), (1.1, 2.0, "Апартаментът струва 85 000 евро."), (6.0, 7.0, "Огледът е в събота.")]
        return iter(SimpleNamespace(start=a, end=b, text=t) for a, b, t in rows), SimpleNamespace(language=options["language"])


@pytest.fixture
def whisper(settings: Any, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Any:
    """Settings with a complete model folder on the disk and the stand-in instead of the library."""
    import faster_whisper

    folder = tmp_path / "models" / "whisper" / "small"
    folder.mkdir(parents=True)
    for name in ("model.bin", "config.json", "tokenizer.json"):
        (folder / name).write_bytes(b"x")
    FakeWhisper.made, FakeWhisper.asked, FakeWhisper.heard = [], [], ("bg", 0.95)
    monkeypatch.setattr(faster_whisper, "WhisperModel", FakeWhisper)
    monkeypatch.setattr(stt_module, "has_speech", lambda _samples: True)
    return settings.model_copy(update={"onyx_voice_dir": tmp_path / "models"})


# ---------------------------------------------------------------------- 42 speech to text


@needs_ffmpeg
@pytest.mark.parametrize(
    ("name", "codec"),
    [
        ("микрофон.webm", ("-c:a", "libopus")),
        ("iPhone запис.m4a", ("-c:a", "aac")),
        ("запис.mp3", ("-c:a", "libmp3lame")),
        ("Viber.ogg", ("-c:a", "libopus")),
        ("a.flac", ()),
        ("a.aac", ("-c:a", "aac")),
        ("a.opus", ("-c:a", "libopus")),
    ],
)
def test_every_kind_of_recording_becomes_the_same_sound(settings: Any, tmp_path: Path, name: str, codec: tuple[str, ...]) -> None:
    wav = convert_to_wav(settings, make_sound(tmp_path / name, 2, *codec), tmp_path / "out.wav")
    windows = list(sound_windows(wav))
    assert 1.9 < wav_seconds(wav) < 2.2
    assert len(windows) == 1 and windows[0][1].dtype == np.float32
    assert 1.9 * 16000 < len(windows[0][1]) < 2.2 * 16000


@needs_ffmpeg
def test_whisper_gets_samples_the_language_and_never_the_network(whisper: Any, tmp_path: Path) -> None:
    """The samples are given directly: the file reader of faster-whisper 1.1.0 fails with the present PyAV."""
    content = make_sound(tmp_path / "s.webm", 2, "-c:a", "libopus").read_bytes()
    result = SpeechToText(whisper).transcribe_bytes("speech.webm", content)
    assert result["text"] == "Добър ден. Апартаментът струва 85 000 евро. Огледът е в събота."
    assert result["language"] == "bg"
    assert result["segments"][1] == {"start": 1.1, "end": 2.0, "text": "Апартаментът струва 85 000 евро."}
    asked, made = FakeWhisper.asked[0], FakeWhisper.made[0]
    assert isinstance(asked["samples"], np.ndarray) and asked["language"] == "bg" and asked["vad_filter"] is True
    assert made["local_files_only"] is True and Path(made["folder"]).is_dir()


def test_missing_model_is_said_in_bulgarian(settings: Any, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(stt_module, "has_speech", lambda _samples: True)
    stt = SpeechToText(settings.model_copy(update={"onyx_voice_dir": tmp_path}), converter=lambda _s, source, target: shutil.copy(source, target))
    assert stt.ready() is False
    with pytest.raises(VoiceError, match="още не е инсталиран моделът за разпознаване на реч"):
        stt.transcribe_bytes("a.wav", silent_wav(500))


def test_silence_gives_an_empty_text_and_no_model_is_loaded(settings: Any, tmp_path: Path) -> None:
    """The real speech detector. Whisper itself writes „Благодаря за гледането“ on silence."""
    stt = SpeechToText(settings.model_copy(update={"onyx_voice_dir": tmp_path}), converter=lambda _s, source, target: shutil.copy(source, target))
    result = stt.transcribe_bytes("a.wav", silent_wav(3000))
    assert result["text"] == "" and result["duration"] == 3.0


def test_parallel_first_requests_load_the_model_once(whisper: Any) -> None:
    stt = SpeechToText(whisper)
    threads = [threading.Thread(target=stt.warm) for _ in range(5)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert len(FakeWhisper.made) == 1


def test_stuck_conversion_is_stopped(settings: Any, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    program = tmp_path / "ffmpeg"
    program.write_text("#!/bin/sh\nexec sleep 30\n")
    program.chmod(0o755)
    monkeypatch.setattr(stt_module, "FFMPEG_SECONDS", 0.3)
    started = time.monotonic()
    with pytest.raises(VoiceError, match="отне твърде дълго"):
        convert_to_wav(settings.model_copy(update={"onyx_ffmpeg_bin": str(program)}), tmp_path / "a.mp3", tmp_path / "b.wav")
    assert time.monotonic() - started < 5


@needs_ffmpeg
def test_a_list_of_addresses_is_not_a_recording(settings: Any, tmp_path: Path) -> None:
    """An .mp3 that is really a playlist would open other files or addresses."""
    secret = make_sound(tmp_path / "secret.wav")
    fake = tmp_path / "list.mp3"
    fake.write_text(f"#EXTM3U\n#EXTINF:2,\nfile://{secret}\n#EXT-X-ENDLIST\n")
    with pytest.raises(VoiceError, match="повреден"):
        convert_to_wav(settings, fake, tmp_path / "out.wav")


def test_names_with_cyrillic_and_spaces_are_accepted_and_paths_are_not() -> None:
    assert safe_audio_filename("Разговор с клиент 12.03.mp3") == "Разговор с клиент 12.03.mp3"
    for bad in ("../a.mp3", "a/b.mp3", "..\\a.mp3", "a\x00.mp3", "бележка.txt", ".."):
        with pytest.raises(VoiceError):
            safe_audio_filename(bad)


def test_long_sound_is_read_in_pieces_cut_in_a_pause(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(stt_module, "WINDOW_SECONDS", 10)
    monkeypatch.setattr(stt_module, "QUIET_SEARCH_SECONDS", 4)
    rate = 16000
    loud = (np.sin(np.arange(25 * rate) / 10) * 9000).astype(np.int16)
    loud[int(7.5 * rate) : int(8.1 * rate)] = 0
    from core.voice.call import to_wav

    (tmp_path / "long.wav").write_bytes(to_wav(loud))
    windows = list(sound_windows(tmp_path / "long.wav"))
    assert len(windows) >= 3
    assert 7.5 < windows[1][0] < 8.1
    assert sum(len(samples) for _start, samples in windows) == len(loud)


# ---------------------------------------------------------------------- 43 text to speech


PIPER = """#!{python}
import sys, wave
text = sys.stdin.read()
target = sys.argv[sys.argv.index("--output_file") + 1]
assert sys.argv[sys.argv.index("--model") + 1].endswith(".onnx")
with wave.open(target, "wb") as handle:
    handle.setnchannels(1); handle.setsampwidth(2); handle.setframerate(22050)
    handle.writeframes(b"\\x01\\x00" * (len(text) * 100))
"""


def _program(path: Path, body: str) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(body)
    path.chmod(path.stat().st_mode | stat.S_IXUSR)
    return path


@pytest.fixture
def voice_settings(settings: Any, tmp_path: Path) -> Any:
    model = tmp_path / "voice" / "bg_BG-dimitar-medium.onnx"
    model.parent.mkdir()
    model.write_bytes(b"x")
    return settings.model_copy(
        update={"onyx_voice_dir": model.parent, "onyx_piper_model": model, "onyx_piper_bin": "piper", "onyx_espeak_bin": "espeak-ng"}
    )


def test_piper_next_to_the_interpreter_is_found_with_the_short_path_of_the_service(
    voice_settings: Any, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _program(tmp_path / "venv" / "bin" / "piper", PIPER.format(python=sys.executable))
    monkeypatch.setattr(sys, "executable", str(tmp_path / "venv" / "bin" / "python"))
    monkeypatch.setenv("PATH", "/usr/local/sbin:/usr/sbin")
    tts = TextToSpeech(voice_settings)
    spoken = tts.speak("**Здравей**, говоря с гласа на Onyx.")
    assert spoken["engine"] == "piper" and spoken["fallback"] is False
    assert spoken["audio"][:4] == b"RIFF" and len(spoken["audio"]) > 3000
    assert tts.ready() == {"engine": "piper", "fallback": False, "ready": True}


def test_the_reserve_voice_is_named_and_logged(voice_settings: Any, tmp_path: Path, caplog: pytest.LogCaptureFixture) -> None:
    reserve = _program(tmp_path / "espeak-ng", f"#!/bin/sh\ncat > /dev/null\nprintf RIFFxxxx > \"$4\"\n")
    broken = _program(tmp_path / "piper", "#!/bin/sh\necho 'model is broken' >&2\nexit 1\n")
    scoped = voice_settings.model_copy(update={"onyx_piper_bin": str(broken), "onyx_espeak_bin": str(reserve)})
    spoken = TextToSpeech(scoped).speak("Здравей")
    assert spoken["engine"] == "espeak" and spoken["fallback"] is True
    assert "резервния" in caplog.text


def test_a_stuck_voice_program_is_killed(voice_settings: Any, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from core.voice import tts as tts_module

    marker = tmp_path / "late"
    stuck = _program(tmp_path / "piper", f"#!{sys.executable}\nimport time, pathlib\ntime.sleep(3)\npathlib.Path({str(marker)!r}).write_text('x')\n")
    monkeypatch.setattr(tts_module, "START_SECONDS", 0.3)
    scoped = voice_settings.model_copy(update={"onyx_piper_bin": str(stuck), "onyx_espeak_bin": str(tmp_path / "missing")})
    started = time.monotonic()
    with pytest.raises(VoiceError, match="Отговорът остава написан"):
        TextToSpeech(scoped).speak("Здравей")
    assert time.monotonic() - started < 2.5
    time.sleep(3)
    assert not marker.exists()


@pytest.mark.parametrize(
    ("written", "spoken"),
    [
        ("Етаж < 5 и цена > 300 евро", "Етаж < 5 и цена > 300 евро"),
        ("Файлът my_file_name.pdf е готов", "Файлът my_file_name.pdf е готов"),
        ("2 * 3 * 4 = 24", "2 * 3 * 4 = 24"),
        ("| Площ | Цена |\n|---|:--:|\n| 64 кв. м | 85 000 евро |", "Площ, Цена\n64 кв. м, 85 000 евро"),
        ("Това е <b>важно</b><br/>и *ясно*", "Това е важно и ясно"),
    ],
)
def test_what_is_read_aloud(written: str, spoken: str) -> None:
    assert strip_markdown(written) == spoken


# ---------------------------------------------------------------------- 45 transcription of files


@pytest.fixture
def heard(client: TestClient) -> TestClient:
    """The server with a recogniser that gives phrases with times."""
    rows = [
        {"start": 0.0, "end": 2.0, "text": "Добър ден, обаждам се за апартамента."},
        {"start": 2.1, "end": 5.0, "text": "Цената е 85 000 евро."},
        {"start": 9.0, "end": 12.0, "text": "Огледът е в събота."},
    ]
    client.app.state.stt.transcriber = lambda _wav: {"text": " ".join(row["text"] for row in rows), "segments": rows, "language": "bg"}
    client.app.state.stt.converter = None
    return client


def _workspace(client: TestClient, agent_id: str | None) -> Path:
    return client.app.state.tools.settings_for(agent_id).onyx_workspace_dir


@needs_ffmpeg
def test_recording_attached_in_the_chat_is_transcribed(heard: TestClient, auth_header: dict[str, str]) -> None:
    agent = heard.get("/api/agents", headers=auth_header).json()["agents"][0]["id"]
    sound = make_sound(_workspace(heard, agent) / "uploads" / "Разговор с клиент.mp3", 3, "-c:a", "libmp3lame")
    body = {"message": f"Прегледай този файл.\n\nФайл: uploads/{sound.name}", "agent_id": agent}
    reply = heard.post("/api/chat", headers=auth_header, json=body).json()
    assert "Цената е 85 000 евро." in reply["reply"] and "[00:09] Огледът" in reply["reply"]
    assert "Провери ги по записа" in reply["reply"]
    assert reply["file"]["path"] == "outputs/Разговор с клиент-препис.docx" and reply["file"]["kind"] == "docx"
    saved = Document(str(_workspace(heard, agent) / reply["file"]["path"]))
    lines = [paragraph.text for paragraph in saved.paragraphs]
    assert lines[2:] == ["[00:00] Добър ден, обаждам се за апартамента. Цената е 85 000 евро.", "[00:09] Огледът е в събота."]


@needs_ffmpeg
def test_question_about_a_recording_is_answered_by_the_model_from_the_transcript(heard: TestClient, auth_header: dict[str, str]) -> None:
    agent = heard.get("/api/agents", headers=auth_header).json()["agents"][0]["id"]
    make_sound(_workspace(heard, agent) / "uploads" / "a.wav", 2)
    seen: list[str] = []
    llm = heard.app.state.llm
    original = llm.chat

    async def chat(messages: Any, *args: Any, **kwargs: Any) -> Any:
        seen.append(str(messages))
        return await original(messages, *args, **kwargs)

    llm.chat = chat
    body = {"message": "Колко струва апартаментът според него?\n\nФайл: uploads/a.wav", "agent_id": agent}
    reply = heard.post("/api/chat", headers=auth_header, json=body).json()
    assert reply["file"]["name"] == "a-препис.docx"
    assert "transcribe_audio" in reply["tools_used"]
    if hasattr(llm, "chat_stream"):
        assert reply["reply"]


@needs_ffmpeg
def test_transcription_api_needs_the_owner_and_an_existing_recording(heard: TestClient, auth_header: dict[str, str]) -> None:
    assert heard.post("/api/language/transcribe", json={"path": "uploads/a.mp3"}).status_code == 401
    assert heard.get("/api/language/jobs").status_code == 401
    missing = heard.post("/api/language/transcribe", headers=auth_header, json={"path": "uploads/няма.mp3"})
    assert missing.status_code == 400 and "записът липсва" in missing.json()["detail"]
    outside = heard.post("/api/language/transcribe", headers=auth_header, json={"path": "../../etc/a.mp3"})
    assert outside.status_code == 400 and "/etc" not in outside.json()["detail"]
    assert outside.json().get("queued") is not True
    # Истински запис в папката на собственика се преписва. Чужд отделен агент не го вижда.
    owner, stranger = _isolated(heard, auth_header, "Собственик"), _isolated(heard, auth_header, "Чужденец")
    sound = make_sound(_workspace(heard, owner) / "uploads" / "среща.wav", 2)
    done = heard.post("/api/language/transcribe", headers=auth_header, json={"path": f"uploads/{sound.name}", "agent_id": owner})
    assert done.status_code == 200 and done.json()["ok"] is True
    assert "Цената е 85 000 евро." in done.json()["text"]
    assert (_workspace(heard, owner) / done.json()["file"]).is_file()
    stolen = heard.post(
        "/api/language/transcribe", headers=auth_header, json={"path": f"uploads/{sound.name}", "agent_id": stranger}
    )
    assert stolen.status_code == 400 and "записът липсва" in stolen.json()["detail"]
    assert not (_workspace(heard, stranger) / "outputs" / "среща-препис.docx").exists()
    heard.put("/api/permissions/tools", headers=auth_header, json={"tool_name": "transcribe_audio", "policy": "blocked", "agent_id": owner})
    blocked = heard.post("/api/language/transcribe", headers=auth_header, json={"path": f"uploads/{sound.name}", "agent_id": owner})
    assert blocked.status_code == 403 and "спряно" in blocked.json()["detail"]


def _isolated(client: TestClient, header: dict[str, str], name: str) -> str:
    created = client.post("/api/agents", headers=header, json={"name": name, "slug": name.lower(), "memory_scope": "isolated"})
    assert created.status_code in {200, 201}, created.text
    return created.json()["agent"]["id"]


def _wait_for(client: TestClient, header: dict[str, str], job_id: str, agent: str) -> dict[str, Any]:
    for _ in range(100):
        job = client.get(f"/api/language/jobs/{job_id}", headers=header, params={"agent_id": agent}).json()["job"]
        if job["status"] not in {"queued", "running"}:
            return job
        time.sleep(0.05)
    raise AssertionError(f"задачата не свърши: {job}")


@needs_ffmpeg
def test_long_recording_goes_on_in_the_background_and_reports_in_its_conversation(
    heard: TestClient, auth_header: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(transcribe_module, "DIRECT_SECONDS", 1)
    first, second = _isolated(heard, auth_header, "Първи"), _isolated(heard, auth_header, "Втори")
    make_sound(_workspace(heard, first) / "uploads" / "дълъг.m4a", 3, "-c:a", "aac")
    body = {"message": "Препиши записа\n\nФайл: uploads/дълъг.m4a", "agent_id": first}
    reply = heard.post("/api/chat", headers=auth_header, json=body).json()
    assert "на заден план" in reply["reply"] and "Цената" not in reply["reply"]
    job = _wait_for(heard, auth_header, reply["file"]["job_id"], first)
    assert job["status"] == "done" and job["file"] == reply["file"]["path"] == "outputs/дълъг-препис.docx"
    assert (_workspace(heard, first) / job["file"]).is_file()
    # Другият агент не вижда нито задачата, нито файла.
    assert heard.get(f"/api/language/jobs/{job['id']}", headers=auth_header, params={"agent_id": second}).status_code == 404
    assert heard.get("/api/language/jobs", headers=auth_header, params={"agent_id": second}).json()["jobs"] == []
    assert not (_workspace(heard, second) / job["file"]).exists()
    messages = [row for row in heard.app.state.db.messages if row["role"] == "assistant"]
    assert "е готов" in messages[-1]["content"] and "дълъг-препис.docx" in messages[-1]["content"]
    notes = heard.get("/api/notifications", headers=auth_header, params={"agent_id": first}).json()["notifications"]
    assert any("дълъг-препис.docx" in note["body"] for note in notes)


@needs_ffmpeg
def test_too_long_recording_is_refused_before_the_work(heard: TestClient, auth_header: dict[str, str], monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(transcribe_module, "MAX_SECONDS", 1)
    make_sound(_workspace(heard, None) / "uploads" / "a.mp3", 3, "-c:a", "libmp3lame")
    refused = heard.post("/api/language/transcribe", headers=auth_header, json={"path": "uploads/a.mp3"})
    assert refused.status_code == 400 and "Раздели го на части" in refused.json()["detail"]


@needs_ffmpeg
def test_foreign_recording_is_heard_in_its_language_and_a_doubt_stays_bulgarian(whisper: Any, tmp_path: Path) -> None:
    source = make_sound(tmp_path / "a.wav", 2)
    FakeWhisper.heard = ("de", 0.97)
    assert SpeechToText(whisper).transcribe_file(source)["language"] == "de"
    FakeWhisper.heard = ("mk", 0.45)
    assert SpeechToText(whisper).transcribe_file(source)["language"] == "bg"
    assert SpeechToText(whisper).transcribe_file(source, "en")["language"] == "en"


@needs_ffmpeg
def test_video_says_why_its_sound_has_no_text(settings: Any, tmp_path: Path) -> None:
    from core.tools.video import _speech

    source = tmp_path / "v.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=300:r=16000:d=2", "-c:a", "aac", str(source)], check=True)
    shared = SimpleNamespace(transcribe_file=lambda _path: {"text": "здравей"})
    assert _speech(settings, source, True, None, shared) == ("здравей", "")

    def fail(_path: Path) -> Any:
        raise VoiceError("на сървъра още не е инсталиран моделът за разпознаване на реч")

    text, why = _speech(settings, source, True, None, SimpleNamespace(transcribe_file=fail))
    assert text == "" and "още не е инсталиран моделът за разпознаване на реч" in why


# ---------------------------------------------------------------------- jobs


@pytest.mark.asyncio
async def test_jobs_run_one_at_a_time_survive_a_restart_and_can_be_stopped() -> None:
    import asyncio

    store, running, most, told = JobStore(), 0, 0, []

    async def work(job: dict[str, Any], _stop: threading.Event) -> dict[str, Any]:
        nonlocal running, most
        running += 1
        most = max(most, running)
        try:
            await asyncio.sleep(job["arguments"].get("wait", 0.01))
        finally:
            running -= 1
        if job["arguments"].get("fail"):
            raise RuntimeError("Traceback: something English")
        return {"file": "outputs/x.docx", "kind": "docx"}

    def runner() -> JobRunner:
        made = JobRunner(store, finished=lambda job: told.append((job["title"], job["status"])))
        made.handlers["translate"] = work
        return made

    first = runner()
    slow = first.submit("translate", "бавна", {"wait": 5}, "a", None)
    await asyncio.sleep(0.05)
    assert store.get(slow["id"], "a")["status"] == "running"
    await first.close()
    # Сървърът е спрян по средата. След пускането работата се взима отново.
    assert store.get(slow["id"], "a")["status"] == "running"
    store.update(slow["id"], arguments={})
    second = runner()
    second.start()
    bad = second.submit("translate", "грешна", {"fail": True}, "a", None)
    stopped = second.submit("translate", "спряна", {"wait": 5}, "a", None)
    for _ in range(100):
        if store.get(stopped["id"], "a")["status"] == "running":
            break
        await asyncio.sleep(0.01)
    assert second.cancel(stopped["id"], "друг") is None
    assert second.cancel(stopped["id"], "a")["status"] == "cancelled"
    await asyncio.sleep(0.05)
    assert most == 1 and running == 0
    assert told == [("бавна", "done"), ("грешна", "failed")]
    assert "English" not in store.get(bad["id"], "a")["error"]
    with pytest.raises(JobError):
        for number in range(12):
            second.submit("translate", str(number), {"wait": 5}, "a", None)
    await second.close()


@pytest.mark.asyncio
async def test_background_work_waits_while_somebody_waits_for_an_answer() -> None:
    import asyncio

    busy = True
    runner = JobRunner(JobStore(), busy=lambda: busy)
    done = asyncio.Event()

    async def work(_job: dict[str, Any], _stop: threading.Event) -> dict[str, Any]:
        done.set()
        return {}

    runner.handlers["translate"] = work
    runner.submit("translate", "x", {}, None, None)
    await asyncio.sleep(0.2)
    assert not done.is_set()
    busy = False
    await asyncio.wait_for(done.wait(), 3)
    await runner.close()


@pytest.mark.skipif(not os.environ.get("ONYX_SPEECH_MODELS"), reason="без истински модел на диска")
def test_real_round_trip_of_the_voice_and_the_recogniser(settings: Any, tmp_path: Path) -> None:
    """ONYX_SPEECH_MODELS is a folder with whisper/small and bg_BG-dimitar-medium.onnx, as the setup script makes it."""
    folder = Path(os.environ["ONYX_SPEECH_MODELS"])
    real = settings.model_copy(
        update={"onyx_voice_dir": folder, "onyx_piper_model": folder / "bg_BG-dimitar-medium.onnx", "onyx_whisper_threads": 2}
    )
    spoken = TextToSpeech(real).speak("Добър ден. Апартаментът в Габрово струва осемдесет и пет хиляди евро.")
    assert spoken["engine"] == "piper"
    (tmp_path / "a.wav").write_bytes(spoken["audio"])
    for name, codec in (("a.mp3", "libmp3lame"), ("a.m4a", "aac"), ("a.webm", "libopus")):
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(tmp_path / "a.wav"), "-c:a", codec, str(tmp_path / name)], check=True)
        text = SpeechToText(real).transcribe_file(tmp_path / name)["text"].lower()
        assert "габрово" in text and "евро" in text


@needs_ffmpeg
def test_microphone_accepts_bulgarian_english_and_auto(whisper: Any, tmp_path: Path) -> None:
    wav = make_sound(tmp_path / "mic.wav", 2)
    bulgarian = SpeechToText(whisper).transcribe_bytes("mic.wav", wav.read_bytes(), "bg")
    english = SpeechToText(whisper).transcribe_bytes("mic.wav", wav.read_bytes(), "en")
    FakeWhisper.heard = ("en", 0.96)
    automatic = SpeechToText(whisper).transcribe_bytes("mic.wav", wav.read_bytes(), "auto")
    assert bulgarian["language"] == "bg" and english["language"] == "en" and automatic["language"] == "en"
    with pytest.raises(VoiceError, match="език за разпознаване"):
        SpeechToText(whisper).transcribe_bytes("mic.wav", wav.read_bytes(), "клингонски")
    leak = " ".join(("whisper", "piper", "ffmpeg", "livekit", "traceback"))
    try:
        SpeechToText(whisper).transcribe_bytes("mic.wav", b"", "auto")
    except VoiceError as exc:
        assert all(word not in str(exc).lower() for word in leak.split())


@needs_ffmpeg
def test_stt_api_reads_a_real_wav_and_keeps_auth(client: TestClient, auth_header: dict[str, str], tmp_path: Path) -> None:
    wav = make_sound(tmp_path / "speech.wav", 1)
    denied = client.post("/api/voice/stt", files={"file": ("speech.wav", wav.read_bytes(), "audio/wav")})
    assert denied.status_code == 401
    heard = client.post(
        "/api/voice/stt",
        headers=auth_header,
        params={"language": "auto"},
        files={"file": ("speech.wav", wav.read_bytes(), "audio/wav")},
    )
    assert heard.status_code == 200 and heard.json()["text"]
    english = client.post(
        "/api/voice/stt",
        headers=auth_header,
        params={"language": "en"},
        files={"file": ("speech.wav", wav.read_bytes(), "audio/wav")},
    )
    assert english.status_code == 200


@pytest.mark.skipif(shutil.which("espeak-ng") is None, reason="липсва локалният глас")
def test_local_voice_returns_playable_bulgarian_and_english_wav(settings: Any, tmp_path: Path) -> None:
    tts = TextToSpeech(
        settings.model_copy(
            update={
                "onyx_tts_engine": "espeak",
                "onyx_espeak_bin": "espeak-ng",
                "onyx_piper_model": tmp_path / "missing.onnx",
                "onyx_voice_dir": tmp_path,
            }
        )
    )
    bulgarian = tts.speak("Добър ден, апартаментът е свободен.")
    english = tts.speak("Good afternoon, the apartment is ready for a viewing.")
    forced = tts.speak("The price is eighty five thousand.", language="en")
    for spoken, language in ((bulgarian, "bg"), (english, "en"), (forced, "en")):
        assert spoken["audio"][:4] == b"RIFF" and len(spoken["audio"]) > 1000
        assert spoken["language"] == language
        assert spoken["engine"] == "espeak"


def test_english_text_does_not_use_the_bulgarian_voice(voice_settings: Any, tmp_path: Path) -> None:
    english = tmp_path / "voice" / "en_US-lessac-medium.onnx"
    english.write_bytes(b"x")
    piper = _program(tmp_path / "piper", PIPER.format(python=sys.executable))
    scoped = voice_settings.model_copy(update={"onyx_piper_bin": str(piper), "onyx_voice_dir": english.parent})
    spoken = TextToSpeech(scoped).speak("Good afternoon, the apartment is ready.")
    assert spoken["engine"] == "piper" and spoken["language"] == "en"
    assert spoken["audio"][:4] == b"RIFF"


def test_voice_errors_hide_engine_and_model_names(settings: Any, tmp_path: Path) -> None:
    silent = settings.model_copy(
        update={
            "onyx_voice_dir": tmp_path,
            "onyx_piper_model": tmp_path / "missing.onnx",
            "onyx_piper_bin": str(tmp_path / "no-piper"),
            "onyx_espeak_bin": str(tmp_path / "no-espeak"),
            "onyx_tts_engine": "piper",
        }
    )
    with pytest.raises(VoiceError) as raised:
        TextToSpeech(silent).speak("Здравей")
    text = str(raised.value).lower()
    assert "гласът" in str(raised.value)
    for leak in ("piper", "espeak", "xtts", "whisper", "onnx", "traceback", "tts"):
        assert leak not in text


@needs_ffmpeg
def test_blocked_transcription_stays_blocked_on_basic_effort(heard: TestClient, auth_header: dict[str, str]) -> None:
    agent = heard.get("/api/agents", headers=auth_header).json()["agents"][0]["id"]
    make_sound(_workspace(heard, None) / "uploads" / "basic.wav", 2)
    heard.put("/api/permissions/tools", headers=auth_header, json={"tool_name": "transcribe_audio", "policy": "blocked"})
    reply = heard.post("/api/chat", headers=auth_header, json={"message": "Препиши записа\n\nФайл: uploads/basic.wav", "agent_id": agent, "effort": "basic"})
    assert "спряно" in reply.json()["reply"]
    heard.put("/api/permissions/tools", headers=auth_header, json={"tool_name": "transcribe_audio", "policy": "always_allow"})
    done = heard.post("/api/language/transcribe", headers=auth_header, json={"path": "uploads/basic.wav"})
    assert done.status_code == 200 and "Цената е 85 000 евро." in done.json()["text"]


def test_two_recordings_with_one_name_keep_a_transcript_each(tmp_path: Path) -> None:
    from core.tools.transcribe import _own_file, save_transcript

    heard = {"language": "bg", "duration": 3.0}
    first = _own_file(tmp_path, Path("среща.m4a"))
    save_transcript(first, "среща.m4a", heard, [(0.0, "Едно")])
    second = _own_file(tmp_path, Path("среща.mp3"))
    save_transcript(second, "среща.mp3", heard, [(0.0, "Две")])
    assert (first.name, second.name) == ("среща-препис.docx", "среща-препис 2.docx")
    assert _own_file(tmp_path, Path("среща.m4a")) == first and _own_file(tmp_path, Path("среща.mp3")) == second
