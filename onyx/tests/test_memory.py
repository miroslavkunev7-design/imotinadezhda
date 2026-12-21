from fastapi.testclient import TestClient


def test_memory_add_and_search(client: TestClient, auth_header: dict[str, str]) -> None:
    added = client.post(
        "/api/memory/add",
        headers=auth_header,
        json={
            "category": "preference",
            "importance": 5,
            "content": "Миро пие кафе сутрин и ползва локална кафемашина.",
        },
    )
    assert added.status_code == 200
    assert added.json()["ok"] is True

    search = client.get(
        "/api/memory/search",
        headers=auth_header,
        params={"q": "сутрешно кафе", "limit": 5},
    )
    assert search.status_code == 200
    results = search.json()["results"]
    assert results
    assert any("кафе" in item["content"] for item in results)
