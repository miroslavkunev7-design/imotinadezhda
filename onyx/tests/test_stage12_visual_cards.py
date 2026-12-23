from fastapi.testclient import TestClient

from core.visual_cards import VisualCardError, plan_card, toggle_subtask, validate_card


def fails(payload: dict) -> str:
    try:
        validate_card(payload)
    except VisualCardError as exc:
        return str(exc)
    raise AssertionError(f"картата трябваше да се откаже: {payload}")


def test_visual_card_schemas() -> None:
    plan = validate_card({"type": "plan_accordion", "title": "Имот", "stages": [{"title": "Оглед", "subtasks": ["Обади се"]}]})
    assert plan["stages"][0]["subtasks"] == [{"id": "step-1", "text": "Обади се", "done": False}]
    assert validate_card({"type": "donut_chart", "title": "Дял", "slices": [{"label": "а", "value": 3}, {"label": "б", "value": "5"}]})["slices"][1]["value"] == 5
    assert "n8n" in fails({"type": "diagram", "title": "x", "cycle": ["Гледа"], "layers": ["n8n"]})
    assert "дяла" in fails({"type": "donut_chart", "title": "Дял", "slices": []})
    assert "заглавие" in fails({"type": "plan_accordion", "stages": [{"title": "Оглед", "subtasks": ["Обади се"]}]})


def test_steps_get_their_own_ids_and_no_step_is_empty() -> None:
    card = plan_card("Имот", stages=[{"title": "А", "subtasks": [{"id": "x", "text": "едно"}, {"id": "x", "text": "две"}, "три"]}])
    ids = [step["id"] for step in card["sections"][0]["stages"][0]["subtasks"]]
    assert len(set(ids)) == 3 and ids[0] == "x"
    assert "празна стъпка" in fails({"type": "plan_accordion", "title": "Имот", "stages": [{"title": "А", "subtasks": ["едно", "  "]}]})
    assert "няма стъпки" in fails({"type": "plan_accordion", "title": "Имот", "stages": [{"title": "А", "subtasks": []}]})


def test_progress_is_counted_from_the_ticks() -> None:
    card = plan_card("Имот", stages=[{"title": "А", "subtasks": ["1", "2"]}, {"title": "Б", "subtasks": ["3"]}])
    first = card["sections"][0]["stages"][0]["subtasks"][0]["id"]
    progress = toggle_subtask(card, first, True)["sections"][1]
    assert progress["items"] == [{"label": "А", "value": 50}, {"label": "Б", "value": 0}]
    assert {item["label"]: item["value"] for item in progress["metrics"]} == {"Стъпки": "3", "Готови": "1", "Остават": "2", "Изпълнено": "33%"}


def test_visual_cards_require_auth(client: TestClient) -> None:
    assert client.get("/api/visual-cards").status_code == 401
    assert client.post("/api/visual-cards", json={"topic": "x"}).status_code == 401


def test_plan_persist_and_toggle_subtask(client: TestClient, auth_header: dict[str, str]) -> None:
    empty = client.post("/api/visual-cards", headers=auth_header, json={"topic": "продажба"})
    assert empty.status_code == 400 and "няма стъпки" in empty.json()["detail"]
    created = client.post("/api/visual-cards", headers=auth_header, json={"topic": "продажба", "steps": ["Снимки", "Обява"]})
    assert created.status_code == 200
    card = created.json()["card"]
    step = card["payload"]["sections"][0]["stages"][0]["subtasks"][0]
    patched = client.patch(f"/api/visual-cards/{card['id']}/subtask", headers=auth_header, json={"subtask_id": step["id"], "done": True})
    assert patched.status_code == 200
    again = client.get(f"/api/visual-cards/{card['id']}", headers=auth_header).json()["card"]
    assert again["payload"]["sections"][0]["stages"][0]["subtasks"][0]["done"] is True
    assert again["payload"]["sections"][1]["items"][0]["value"] == 50


def test_graphics_card_route_tool_and_permission(client: TestClient, auth_header: dict[str, str]) -> None:
    listed = client.get("/api/permissions/tools", headers=auth_header).json()["tools"]
    tool = next(item for item in listed if item["name"] == "render_visual_card")
    assert tool["effective_policy"] == "always_allow"

    message = "/graphics-card Апартамент в София: снимки; обява; огледи"
    chat = client.post("/api/chat", headers=auth_header, json={"message": message, "stream": False})
    assert chat.status_code == 200
    body = chat.json()
    assert body["route"] == "graphics-card"
    assert body["visual_card"]["payload"]["type"] == "composite"
    assert [step["text"] for step in body["visual_card"]["payload"]["sections"][0]["stages"][0]["subtasks"]] == ["снимки", "обява", "огледи"]
    cards = client.get("/api/visual-cards", headers=auth_header, params={"conversation_id": body["session_id"]}).json()["cards"]
    assert cards

    client.put("/api/permissions/tools", headers=auth_header, json={"tool_name": "render_visual_card", "policy": "blocked"})
    blocked = client.post("/api/tools/run", headers=auth_header, json={"name": "render_visual_card", "arguments": {"title": "тест", "steps": ["а"]}})
    assert blocked.json()["ok"] is False
    assert "блокиран" in blocked.json()["error"]
