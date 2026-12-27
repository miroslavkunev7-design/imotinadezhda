from fastapi.testclient import TestClient


def test_modes_and_skills_require_token(client: TestClient) -> None:
    assert client.get("/api/modes").status_code == 401
    assert client.get("/api/skills").status_code == 401


def test_get_modes_and_skills(client: TestClient, auth_header: dict[str, str]) -> None:
    modes = client.get("/api/modes", headers=auth_header)
    skills = client.get("/api/skills", headers=auth_header)
    assert modes.status_code == 200
    assert skills.status_code == 200
    assert {item["id"] for item in modes.json()["modes"]} == {"ops", "strategist", "builder"}
    slugs = {item["slug"] for item in skills.json()["skills"]}
    assert "real-estate-strategist" in slugs
    assert "code-architect" in slugs


def test_chat_fast_route_keeps_stage2_fields(client: TestClient, auth_header: dict[str, str]) -> None:
    response = client.post(
        "/api/chat",
        headers=auth_header,
        json={"message": "Кажи кратко здравей", "stream": False},
    )
    body = response.json()
    assert response.status_code == 200
    assert body["ok"] is True
    assert body["reply"]
    assert body["session_id"]
    assert body["route"] == "fast"
    # Името на модела за човека е едно. Кое ниво е отговорило, пише отделно.
    assert body["model"] == "Onyx 7.3" and body["effort"] == {"id": "medium", "title": "Medium"}
    assert body["mode"] == "ops"
    assert "skills_used" in body
    assert "reasoning" not in body


def test_chat_deep_strategy_and_reasoning(client: TestClient, auth_header: dict[str, str]) -> None:
    response = client.post(
        "/api/chat",
        headers=auth_header,
        json={
            "message": "Направи стратегия за продажба на апартамент и следващ разговор с клиента.",
            "mode": "strategist",
            "depth": "auto",
            "include_reasoning": True,
            "stream": False,
        },
    )
    body = response.json()
    assert response.status_code == 200
    assert body["route"] == "deep"
    assert body["model"] == "Onyx 7.3"
    assert body["mode"] == "strategist"
    assert "real-estate-strategist" in body["skills_used"]
    assert body["reasoning"]["plan"]
    assert body["reasoning"]["reflect"]
    assert "самопреглед" in body["reply"] or body["reply"]


def test_chat_builder_architecture(client: TestClient, auth_header: dict[str, str]) -> None:
    response = client.post(
        "/api/chat",
        headers=auth_header,
        json={
            "message": "Предложи архитектура и код за локален модул.",
            "mode": "builder",
            "stream": False,
        },
    )
    body = response.json()
    assert body["mode"] == "builder"
    assert body["route"] == "deep"
    assert "code-architect" in body["skills_used"]
