from fastapi.testclient import TestClient

from core.visual_cards import VisualCardError, build_card, validate_card


def test_visual_card_schemas() -> None:
    for card_type in ("plan_accordion", "progress_kpi", "donut_chart", "diagram", "composite"):
        card = build_card("имот", card_type)
        assert card["type"] == card_type
        validate_card(card)
    try:
        validate_card({"type": "diagram", "title": "x", "cycle": ["Observe"], "layers": ["n8n"]})
    except VisualCardError:
        pass
    else:
        raise AssertionError("диаграма с n8n трябва да се откаже")


def test_visual_cards_require_auth(client: TestClient) -> None:
    assert client.get("/api/visual-cards").status_code == 401
    assert client.post("/api/visual-cards", json={"topic": "x"}).status_code == 401


def test_plan_persist_and_toggle_subtask(client: TestClient, auth_header: dict[str, str]) -> None:
    created = client.post(
        "/api/visual-cards",
        headers=auth_header,
        json={"topic": "продажба", "card_type": "plan_accordion"},
    )
    assert created.status_code == 200
    card = created.json()["card"]
    loaded = client.get(f"/api/visual-cards/{card['id']}", headers=auth_header)
    assert loaded.status_code == 200
    patched = client.patch(
        f"/api/visual-cards/{card['id']}/subtask",
        headers=auth_header,
        json={"subtask_id": "observe-1", "done": True},
    )
    assert patched.status_code == 200
    stages = patched.json()["card"]["payload"]["stages"]
    task = stages[0]["subtasks"][0]
    assert task["id"] == "observe-1"
    assert task["done"] is True
    again = client.get(f"/api/visual-cards/{card['id']}", headers=auth_header).json()["card"]
    assert again["payload"]["stages"][0]["subtasks"][0]["done"] is True


def test_graphics_card_route_tool_and_permission(
    client: TestClient,
    auth_header: dict[str, str],
) -> None:
    listed = client.get("/api/permissions/tools", headers=auth_header).json()["tools"]
    tool = next(item for item in listed if item["name"] == "render_visual_card")
    assert tool["effective_policy"] == "always_allow"

    chat = client.post(
        "/api/chat",
        headers=auth_header,
        json={"message": "/graphics-card апартамент в София", "stream": False},
    )
    assert chat.status_code == 200
    body = chat.json()
    assert body["route"] == "graphics-card"
    assert body["visual_card"]["payload"]["type"] == "composite"
    cards = client.get(
        "/api/visual-cards",
        headers=auth_header,
        params={"conversation_id": body["session_id"]},
    ).json()["cards"]
    assert cards

    client.put(
        "/api/permissions/tools",
        headers=auth_header,
        json={"tool_name": "render_visual_card", "policy": "blocked"},
    )
    blocked = client.post(
        "/api/tools/run",
        headers=auth_header,
        json={"name": "render_visual_card", "arguments": {"topic": "тест"}},
    )
    assert blocked.json()["ok"] is False
    assert "блокиран" in blocked.json()["error"]
