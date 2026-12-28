from fastapi.testclient import TestClient


def test_memory_catalog_requires_auth(client: TestClient) -> None:
    assert client.get("/api/memory/projects").status_code == 401
    assert client.get("/api/memory/decisions").status_code == 401
    assert client.get("/api/memory/preferences").status_code == 401
    assert client.get("/api/memory/files/profile.md").status_code == 401


def test_memory_catalog_and_markdown_editor(
    client: TestClient,
    auth_header: dict[str, str],
    fake_db,
    settings,
) -> None:
    fake_db.upsert_preference("language", "bg")
    fake_db.upsert_project("Onyx", summary="локален мозък", next_steps="преглед")
    fake_db.add_decision("етап", "само Stage 6", "чака преглед")

    projects = client.get("/api/memory/projects", headers=auth_header)
    decisions = client.get("/api/memory/decisions", headers=auth_header)
    preferences = client.get("/api/memory/preferences", headers=auth_header)
    assert projects.status_code == 200
    assert decisions.status_code == 200
    assert preferences.status_code == 200
    assert projects.json()["projects"][0]["name"] == "Onyx"
    assert decisions.json()["decisions"][0]["topic"] == "етап"
    assert preferences.json()["preferences"][0]["key"] == "language"

    settings.onyx_memory_dir.mkdir(parents=True, exist_ok=True)
    written = client.put(
        "/api/memory/files/profile.md",
        headers=auth_header,
        json={"content": "# профил\nМиро\n"},
    )
    assert written.status_code == 200
    loaded = client.get("/api/memory/files/profile.md", headers=auth_header)
    assert loaded.status_code == 200
    assert "Миро" in loaded.json()["content"]
    assert (settings.onyx_memory_dir / "profile.md").read_text(encoding="utf-8").startswith("# профил")

    other = client.put(
        "/api/memory/files/secrets.md",
        headers=auth_header,
        json={"content": "nope"},
    )
    assert other.status_code == 400
    traversal = client.get("/api/memory/files/passwd", headers=auth_header)
    assert traversal.status_code == 400
