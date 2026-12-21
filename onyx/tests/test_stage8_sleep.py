from datetime import datetime, timezone
from uuid import uuid4

from fastapi.testclient import TestClient

from core.sleep.consolidate import cosine, find_duplicate_pairs


def _vector(first: float) -> list[float]:
    values = [0.0] * 1024
    values[0] = first
    values[1] = 1.0 - first
    return values


def test_duplicate_pairs_require_cosine_above_092() -> None:
    close = [
        {"id": "a", "embedding": _vector(1.0), "importance": 3},
        {"id": "b", "embedding": _vector(0.99), "importance": 4},
    ]
    far = [
        {"id": "c", "embedding": _vector(1.0), "importance": 3},
        {"id": "d", "embedding": [0.0] * 1023 + [1.0], "importance": 3},
    ]
    assert cosine(close[0]["embedding"], close[1]["embedding"]) > 0.92
    assert find_duplicate_pairs(close)
    assert cosine(far[0]["embedding"], far[1]["embedding"]) < 0.92
    assert find_duplicate_pairs(far) == []


def test_sleep_run_requires_auth(client: TestClient) -> None:
    assert client.post("/api/sleep/run").status_code == 401


def test_sleep_run_merges_writes_markdown_and_insight(
    client: TestClient,
    auth_header: dict[str, str],
    fake_db,
    settings,
) -> None:
    now = datetime.now(timezone.utc)
    fake_db.memories.extend(
        [
            {
                "id": uuid4(),
                "category": "fact",
                "content": "Миро пие кафе сутрин",
                "importance": 3,
                "embedding": _vector(1.0),
                "created_at": now,
                "updated_at": now,
            },
            {
                "id": uuid4(),
                "category": "fact",
                "content": "Миро пие кафе сутрин.",
                "importance": 5,
                "embedding": _vector(0.995),
                "created_at": now,
                "updated_at": now,
            },
        ]
    )
    fake_db.upsert_project("Onyx", summary="локален мозък")
    fake_db.add_decision("етап", "Stage 8", "финален")
    response = client.post("/api/sleep/run", headers=auth_header)
    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is True
    assert body["merged"]
    assert body["insights"]
    assert 1 <= len(body["insights"]) <= 3
    assert len(fake_db.memories) == 1
    daily = list((settings.onyx_memory_dir / "daily").glob("*.md"))
    assert daily
    assert (settings.onyx_memory_dir / "projects.md").is_file()
    assert (settings.onyx_memory_dir / "decisions.md").is_file()
    assert "Onyx" in (settings.onyx_memory_dir / "projects.md").read_text(encoding="utf-8")
    notes = client.get("/api/notifications", headers=auth_header).json()["notifications"]
    assert any(item["title"] == "Сутрешен Onyx Инсайт" for item in notes)
