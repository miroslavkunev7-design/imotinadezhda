from pathlib import Path

from fastapi.testclient import TestClient


def test_system_stats_requires_auth(client: TestClient) -> None:
    assert client.get("/api/system/stats").status_code == 401


def test_system_stats_payload(client: TestClient, auth_header: dict[str, str], monkeypatch) -> None:
    async def fake_stats(_settings):
        return {
            "cpu_percent": 12.5,
            "memory": {"total": 100, "used": 40, "percent": 40.0},
            "disk": {"total": 200, "used": 50, "percent": 25.0},
            "ollama": {"ok": True, "models": [{"name": "onyx:core"}]},
            "agent_name": "Onyx 7.3",
            "version": "7.3",
        }

    monkeypatch.setattr("core.app.system_stats", fake_stats)
    response = client.get("/api/system/stats", headers=auth_header)
    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is True
    assert body["cpu_percent"] == 12.5
    assert body["ollama"]["models"][0]["name"] == "onyx:core"
    assert "memory" in body and "disk" in body


def test_file_upload_download_and_traversal(
    client: TestClient,
    auth_header: dict[str, str],
    settings,
) -> None:
    settings.onyx_workspace_dir.mkdir(parents=True, exist_ok=True)
    uploaded = client.post(
        "/api/files/upload",
        headers=auth_header,
        files={"file": ("note.txt", b"lokalno", "text/plain")},
    )
    assert uploaded.status_code == 200
    path = uploaded.json()["path"]
    assert path == "uploads/note.txt"
    downloaded = client.get("/api/files/download", headers=auth_header, params={"path": path})
    assert downloaded.status_code == 200
    assert downloaded.content == b"lokalno"

    traversal = client.get(
        "/api/files/download",
        headers=auth_header,
        params={"path": "../secrets.txt"},
    )
    assert traversal.status_code == 400

    outside = client.get(
        "/api/files/download",
        headers=auth_header,
        params={"path": str(Path("/etc/passwd"))},
    )
    assert outside.status_code == 400

    bad_name = client.post(
        "/api/files/upload",
        headers=auth_header,
        files={"file": ("../evil.txt", b"x", "text/plain")},
    )
    assert bad_name.status_code == 400
