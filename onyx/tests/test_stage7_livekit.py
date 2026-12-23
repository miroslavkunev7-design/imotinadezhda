from pathlib import Path

import jwt
from fastapi.testclient import TestClient

from core.voice.livekit import LiveKitError, issue_livekit_token
from core.voice.livekit_agent import VoiceTurnPipeline
from core.voice.stt import SpeechToText
from core.voice.tts import TextToSpeech, silent_wav

ROOT = Path(__file__).resolve().parents[1]


def test_livekit_token_and_status_require_auth(client: TestClient) -> None:
    assert client.post("/api/voice/livekit/token", json={}).status_code == 401
    assert client.get("/api/voice/livekit/status").status_code == 401


def test_livekit_token_jwt_grants(client: TestClient, auth_header: dict[str, str]) -> None:
    agents = client.get("/api/agents", headers=auth_header).json()["agents"]
    agent_id = agents[0]["id"]
    response = client.post(
        "/api/voice/livekit/token",
        headers=auth_header,
        json={"room": "onyx-test", "agent_id": agent_id},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["room"] == "onyx-test"
    assert body["agent_id"] == agent_id
    assert body["url"]
    claims = jwt.decode(body["token"], "onyxsecret", algorithms=["HS256"])
    assert claims["iss"] == "onyxkey"
    assert claims["video"]["roomJoin"] is True
    assert claims["video"]["room"] == "onyx-test"
    assert claims["video"]["canPublish"] is True
    assert claims["video"]["canSubscribe"] is True


def test_livekit_status_is_local(client: TestClient, auth_header: dict[str, str]) -> None:
    response = client.get("/api/voice/livekit/status", headers=auth_header)
    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is True
    assert body["cloud"] is False
    assert body["configured"] is True
    assert "reachable" in body


def test_livekit_yaml_and_caddy_proxy() -> None:
    yaml_text = (ROOT / "livekit.yaml").read_text(encoding="utf-8")
    assert "port: 7880" in yaml_text
    assert "tcp_port: 7881" in yaml_text
    assert "port_range_start: 50000" in yaml_text
    assert "port_range_end: 50100" in yaml_text
    caddy = (ROOT / "Caddyfile").read_text(encoding="utf-8")
    assert "handle_path /livekit/*" in caddy
    assert "reverse_proxy 127.0.0.1:7880" in caddy
    compose = (ROOT / "docker-compose.yml").read_text(encoding="utf-8")
    assert "onyx-livekit" in compose
    assert "livekit/livekit-server:latest" in compose


def test_livekit_errors_hide_key_names_and_bad_rooms(client: TestClient, auth_header: dict[str, str], settings) -> None:
    bare = settings.model_copy(update={"livekit_api_key": "", "livekit_api_secret": ""})
    try:
        issue_livekit_token(bare, identity="miro", room="onyx-test")
        raise AssertionError("трябваше да откаже без ключове")
    except LiveKitError as exc:
        text = str(exc)
        assert "настроени" in text
        assert "LIVEKIT" not in text and "SECRET" not in text and "KEY" not in text
    refused = client.post("/api/voice/livekit/token", headers=auth_header, json={"room": "../etc/passwd"})
    assert refused.status_code == 503
    assert "/etc" not in refused.json()["detail"] and "passwd" not in refused.json()["detail"]
    unknown = client.post(
        "/api/voice/livekit/token",
        headers=auth_header,
        json={"agent_id": "11111111-2222-3333-4444-555555555555"},
    )
    assert unknown.status_code == 404


def test_voice_turn_pipeline_uses_local_chat(settings) -> None:
    pipeline = VoiceTurnPipeline(
        settings,
        stt=SpeechToText(
            settings,
            transcriber=lambda _wav: "кажи статус",
            converter=lambda _settings, source, destination: destination.write_bytes(b"wav") or destination,
        ),
        tts=TextToSpeech(settings, synthesizer=lambda text: silent_wav()),
        chat=lambda text, agent_id: f"локален отговор: {text}",
    )
    result = pipeline.run(b"audio", filename="speech.wav", agent_id=None)
    assert result["transcript"] == "кажи статус"
    assert "кажи статус" in result["reply"]
    assert result["audio"][:4] == b"RIFF"
