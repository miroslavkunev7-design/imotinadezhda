from fastapi.testclient import TestClient


def test_health_ok(client: TestClient) -> None:
    response = client.get("/api/health")
    assert response.status_code == 200
    body = response.json()
    assert body["db"] is True
    assert body["ollama"] is True
    assert body["status"] == "ok"


def test_memory_requires_token(client: TestClient) -> None:
    response = client.post("/api/memory/add", json={"content": "тайна"})
    assert response.status_code == 401


def test_chat_requires_token(client: TestClient) -> None:
    response = client.post("/api/chat", json={"message": "здравей"})
    assert response.status_code == 401


def test_search_requires_token(client: TestClient) -> None:
    response = client.get("/api/memory/search", params={"q": "кафе"})
    assert response.status_code == 401
