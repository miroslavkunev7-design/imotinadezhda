from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from core.canvas import CanvasStore
from core.tools.dynamic_ui import (
    DynamicUIError,
    sample_chart,
    sample_dynamic_ui,
    sample_form,
    sample_interactive_card,
    sample_map,
    sample_table,
    sample_web_app,
    table_csv,
    validate_chart,
    validate_dynamic_ui,
    validate_form,
    validate_interactive_card,
    validate_map,
    validate_table,
    validate_web_app,
)
from core.visual_cards import build_card, validate_card


def test_module5_schemas_and_xss_guards() -> None:
    ui = sample_dynamic_ui("апартамент")
    assert ui["capability"] == 28
    validate_dynamic_ui(ui)
    try:
        validate_dynamic_ui({"title": "x", "layout": [{"kind": "text", "text": "<script>alert(1)</script>"}]})
    except DynamicUIError:
        pass
    else:
        raise AssertionError("script в dynamic UI трябва да се откаже")
    try:
        validate_dynamic_ui({"title": "x", "layout": [{"kind": "card", "dangerouslySetInnerHTML": {"__html": "<b>x</b>"}}]})
    except DynamicUIError:
        pass
    else:
        raise AssertionError("dangerouslySetInnerHTML трябва да се откаже")

    card = sample_interactive_card("кола")
    assert card["capability"] == 29
    validate_interactive_card(card)
    chart = sample_chart("цени")
    assert chart["capability"] == 30
    validate_chart(chart)
    form = sample_form("оглед")
    assert form["capability"] == 31
    validate_form(form)

    table = sample_table("имоти")
    assert table["capability"] == 32
    csv_text = table_csv(table)
    assert "София" in csv_text and "Цена" in csv_text

    mapped = sample_map("София")
    assert mapped["capability"] == 33
    assert mapped["offline_fallback"] is True
    try:
        validate_map({"title": "x", "markers": [{"lat": 120, "lng": 23}]})
    except DynamicUIError:
        pass
    else:
        raise AssertionError("невалидна ширина трябва да се откаже")

    app = sample_web_app("калк")
    assert app["capability"] == 34
    assert app["sandbox"] == "allow-scripts"
    assert app["allow_same_origin"] is False
    try:
        validate_web_app({"title": "x", "html": "<p>ok</p>", "js": "window.parent.document.cookie"})
    except DynamicUIError:
        pass
    else:
        raise AssertionError("достъп до parent/cookie трябва да се откаже")

    for card_type in ("plan_accordion", "progress_kpi", "donut_chart", "diagram", "composite"):
        validate_card(build_card("имот", card_type))


def test_canvas_sqlite_is_isolated_per_agent(tmp_path: Path) -> None:
    roots = {"anna": tmp_path / "anna", "boris": tmp_path / "boris"}
    store = CanvasStore(lambda agent_id: roots[str(agent_id)])
    anna = store.create(title="Тайна", content="само Анна", agent_id="anna")
    store.create(title="Друго", content="само Борис", agent_id="boris")
    assert [row["title"] for row in store.list("anna")] == ["Тайна"]
    assert store.get(anna["id"], "boris") is None
    updated = store.update(anna["id"], content="нова версия", agent_id="anna")
    assert updated and updated["version"] == 2
    assert store.versions(anna["id"], "anna")[0]["version"] == 2
    assert (roots["anna"] / "canvas.sqlite").exists()
    assert (roots["boris"] / "canvas.sqlite").exists()


def test_module5_tools_chat_and_canvas_api(client: TestClient, auth_header: dict[str, str]) -> None:
    listed = client.get("/api/permissions/tools", headers=auth_header).json()["tools"]
    names = {item["name"] for item in listed}
    for tool in (
        "render_dynamic_ui",
        "render_interactive_card",
        "render_chart",
        "render_form",
        "render_table",
        "render_map",
        "generate_web_app",
        "manage_canvas",
        "render_visual_card",
    ):
        assert tool in names

    commands = {
        "/dynamic-ui офис": ("dynamic-ui", "dynamic_ui", 28),
        "/interactive-card къща": ("interactive-card", "interactive_card", 29),
        "/chart пазар": ("chart", "chart", 30),
        "/form оглед": ("form", "form", 31),
        "/table обяви": ("table", "interactive_table", 32),
        "/map София": ("map", "map", 33),
        "/web-app калкулатор": ("web-app", "web_app", 34),
    }
    for message, (route, kind, capability) in commands.items():
        chat = client.post("/api/chat", headers=auth_header, json={"message": message, "stream": False})
        assert chat.status_code == 200, chat.text
        body = chat.json()
        assert body["route"] == route
        assert body["surface"]["type"] == kind
        assert body["surface"]["capability"] == capability

    canvas_chat = client.post("/api/chat", headers=auth_header, json={"message": "/canvas Бележка", "stream": False})
    assert canvas_chat.status_code == 200
    assert canvas_chat.json()["canvas"]["document"]["title"] == "Бележка"

    created = client.post("/api/canvas", headers=auth_header, json={"title": "План", "content": "# План", "kind": "markdown"})
    assert created.status_code == 200
    doc_id = created.json()["document"]["id"]
    loaded = client.get(f"/api/canvas/{doc_id}", headers=auth_header)
    assert loaded.status_code == 200
    assert loaded.json()["document"]["content"] == "# План"
    updated = client.put(f"/api/canvas/{doc_id}", headers=auth_header, json={"title": "План 2", "content": "текст", "kind": "text"})
    assert updated.json()["document"]["version"] == 2
    listed_docs = client.get("/api/canvas", headers=auth_header).json()["documents"]
    assert any(row["id"] == doc_id for row in listed_docs)
    deleted = client.delete(f"/api/canvas/{doc_id}", headers=auth_header)
    assert deleted.status_code == 200
    assert client.get(f"/api/canvas/{doc_id}", headers=auth_header).status_code == 404

    xss = client.post(
        "/api/tools/run",
        headers=auth_header,
        json={"name": "render_dynamic_ui", "arguments": {"title": "x", "layout": [{"kind": "text", "text": "<img src=x onerror=alert(1)>"}]}},
    )
    assert xss.json()["ok"] is False

    sandbox = client.post(
        "/api/tools/run",
        headers=auth_header,
        json={"name": "generate_web_app", "arguments": {"title": "x", "html": "<p>ok</p>", "js": "document.cookie"}},
    )
    assert sandbox.json()["ok"] is False


def test_canvas_api_isolates_agents(client: TestClient, auth_header: dict[str, str], fake_db) -> None:
    anna = client.post("/api/agents", headers=auth_header, json={"name": "Анна", "system_prompt": "Анна"}).json()["agent"]["id"]
    boris = client.post("/api/agents", headers=auth_header, json={"name": "Борис", "system_prompt": "Борис"}).json()["agent"]["id"]
    fake_db.private_agents.update({anna, boris})
    created = client.post(
        "/api/canvas",
        headers=auth_header,
        json={"title": "Само Анна", "content": "тайна", "agent_id": anna},
    )
    assert created.status_code == 200
    doc_id = created.json()["document"]["id"]
    mine = client.get("/api/canvas", headers=auth_header, params={"agent_id": anna}).json()["documents"]
    other = client.get("/api/canvas", headers=auth_header, params={"agent_id": boris}).json()["documents"]
    assert any(row["id"] == doc_id for row in mine)
    assert all(row["id"] != doc_id for row in other)
    stolen = client.get(f"/api/canvas/{doc_id}", headers=auth_header, params={"agent_id": boris})
    assert stolen.status_code == 404


def test_visual_cards_still_work(client: TestClient, auth_header: dict[str, str]) -> None:
    chat = client.post("/api/chat", headers=auth_header, json={"message": "/graphics-card апартамент", "stream": False})
    assert chat.status_code == 200
    assert chat.json()["visual_card"]["payload"]["type"] == "composite"


def test_canvas_requires_auth(client: TestClient) -> None:
    assert client.get("/api/canvas").status_code == 401
    assert client.post("/api/canvas", json={"title": "x"}).status_code == 401
