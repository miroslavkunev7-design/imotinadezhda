from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from core.tools.dynamic_ui import (
    DynamicUIError,
    validate_dynamic_ui,
    validate_form,
    validate_interactive_card,
    validate_map,
    validate_table,
    validate_web_app,
)


def refused(check, payload: dict) -> str:
    with pytest.raises(DynamicUIError) as caught:
        check(payload)
    return str(caught.value)


@pytest.mark.parametrize("check", [validate_dynamic_ui, validate_interactive_card, validate_form, validate_table, validate_map, validate_web_app])
def test_a_spec_without_data_is_an_error_and_never_a_sample(check) -> None:
    message = refused(check, {"title": "офис"})
    assert message and not any(word in message for word in ("layout", "facts", "rows", "kind"))


def test_text_is_kept_exactly_as_written() -> None:
    """„<“ and „<b>“ are text for the Studio, which draws no HTML; they are neither refused nor changed."""
    raw = "цена < 100 000 € и <b>торг</b> & <img src=x onerror=alert(1)>"
    view = validate_dynamic_ui({"title": "x", "layout": [{"kind": "text", "text": raw}]})
    assert view["layout"][0]["text"] == raw
    assert "непознат" in refused(validate_dynamic_ui, {"title": "x", "layout": [{"kind": "html", "text": "<b>x</b>"}]})
    assert "празна карта" in refused(validate_dynamic_ui, {"title": "x", "layout": [{"kind": "card", "dangerouslySetInnerHTML": {"__html": "<b>x</b>"}}]})


def test_a_button_has_to_do_something_real() -> None:
    assert "трябва да прави нещо" in refused(validate_dynamic_ui, {"title": "x", "layout": [{"kind": "button", "label": "Купи"}]})
    assert "https://" in refused(validate_interactive_card, {"title": "x", "facts": [{"label": "а", "value": "1"}], "actions": [{"label": "Виж", "action": "link", "value": "javascript:alert(1)"}]})
    view = validate_dynamic_ui({"title": "x", "layout": [{"kind": "button", "label": "Запази", "action": "canvas", "value": "текст"}]})
    assert view["layout"][0] == {"kind": "button", "label": "Запази", "action": "canvas", "value": "текст"}


def test_view_holds_charts_tables_forms_and_maps() -> None:
    view = validate_dynamic_ui(
        {
            "title": "x",
            "layout": [
                {"kind": "chart", "spec": {"title": "Продажби", "series": [{"label": "май", "value": 3}, {"label": "юни", "value": 5}]}},
                {"kind": "table", "spec": {"columns": ["Име"], "rows": [["Анна"]]}},
                {"kind": "form", "spec": {"fields": ["Име"]}},
                {"kind": "map", "spec": {"markers": ["Варна"]}},
            ],
        }
    )
    assert [node["spec"]["type"] for node in view["layout"]] == ["chart", "interactive_table", "form", "map"]


def test_module5_tools_and_canvas_api(client: TestClient, auth_header: dict[str, str]) -> None:
    listed = client.get("/api/permissions/tools", headers=auth_header).json()["tools"]
    policies = {item["name"]: item["effective_policy"] for item in listed}
    for tool in (
        "render_dynamic_ui", "render_interactive_card", "render_calculator", "render_chart", "render_form", "render_table", "render_map",
        "generate_web_app", "manage_canvas", "render_visual_card",
    ):
        assert tool in policies
    assert policies["render_calculator"] == "always_allow"

    created = client.post("/api/canvas", headers=auth_header, json={"title": "План", "content": "# План", "kind": "markdown"})
    assert created.status_code == 200
    doc_id = created.json()["document"]["id"]
    loaded = client.get(f"/api/canvas/{doc_id}", headers=auth_header)
    assert loaded.json()["document"]["content"] == "# План"
    updated = client.put(f"/api/canvas/{doc_id}", headers=auth_header, json={"title": "План 2", "content": "текст", "kind": "text"})
    assert updated.json()["document"]["version"] == 2
    assert any(row["id"] == doc_id for row in client.get("/api/canvas", headers=auth_header).json()["documents"])
    assert client.delete(f"/api/canvas/{doc_id}", headers=auth_header).status_code == 200
    assert client.get(f"/api/canvas/{doc_id}", headers=auth_header).status_code == 404


def test_canvas_api_isolates_agents(client: TestClient, auth_header: dict[str, str], fake_db) -> None:
    anna = client.post("/api/agents", headers=auth_header, json={"name": "Анна", "system_prompt": "Анна"}).json()["agent"]["id"]
    boris = client.post("/api/agents", headers=auth_header, json={"name": "Борис", "system_prompt": "Борис"}).json()["agent"]["id"]
    fake_db.private_agents.update({anna, boris})
    created = client.post("/api/canvas", headers=auth_header, json={"title": "Само Анна", "content": "тайна", "agent_id": anna})
    doc_id = created.json()["document"]["id"]
    mine = client.get("/api/canvas", headers=auth_header, params={"agent_id": anna}).json()["documents"]
    other = client.get("/api/canvas", headers=auth_header, params={"agent_id": boris}).json()["documents"]
    assert any(row["id"] == doc_id for row in mine)
    assert all(row["id"] != doc_id for row in other)
    assert client.get(f"/api/canvas/{doc_id}", headers=auth_header, params={"agent_id": boris}).status_code == 404
    for change in (
        client.put(f"/api/canvas/{doc_id}", headers=auth_header, json={"title": "x", "content": "x", "agent_id": boris}),
        client.delete(f"/api/canvas/{doc_id}", headers=auth_header, params={"agent_id": boris}),
        client.post(f"/api/canvas/{doc_id}/restore", headers=auth_header, json={"version": 1, "agent_id": boris}),
        client.post(f"/api/canvas/{doc_id}/suggest", headers=auth_header, json={"text": "x", "instruction": "shorten", "agent_id": boris}),
    ):
        assert change.status_code == 404
    assert client.get(f"/api/canvas/{doc_id}", headers=auth_header, params={"agent_id": anna}).json()["document"]["content"] == "тайна"


def test_module5_routes_require_auth(client: TestClient) -> None:
    assert client.get("/api/canvas").status_code == 401
    assert client.post("/api/canvas", json={"title": "x"}).status_code == 401
    for path in ("/api/map/config", "/api/map/places?south=42&west=23&north=43&east=24", "/api/forms/entries", "/api/web-apps"):
        assert client.get(path).status_code == 401
    assert client.post("/api/calculators/evaluate", json={"spec": {}}).status_code == 401
