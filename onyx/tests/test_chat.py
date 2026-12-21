from fastapi.testclient import TestClient


def test_chat_non_streaming(client: TestClient, auth_header: dict[str, str], settings) -> None:
    client.post(
        "/api/memory/add",
        headers=auth_header,
        json={"content": "Миро пие кафе сутрин", "category": "preference", "importance": 5},
    )
    response = client.post(
        "/api/chat",
        headers=auth_header,
        json={"message": "Какъв навик за кафе имам?", "stream": False},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is True
    assert body["reply"]
    assert body["session_id"]
    assert (settings.onyx_memory_dir / "profile.md").is_file()


def test_chat_streaming(client: TestClient, auth_header: dict[str, str]) -> None:
    with client.stream(
        "POST",
        "/api/chat",
        headers=auth_header,
        json={"message": "Кажи кратко здравей", "stream": True},
    ) as response:
        assert response.status_code == 200
        payload = "".join(response.iter_text())
    assert "Потвърждавам" in payload
    assert '"done": true' in payload
