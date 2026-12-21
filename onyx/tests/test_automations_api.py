from fastapi.testclient import TestClient


def test_automations_require_token(client: TestClient) -> None:
    assert client.get("/api/automations").status_code == 401
    assert client.get("/api/notifications").status_code == 401


def test_automation_crud_run_and_notifications(client: TestClient, auth_header: dict[str, str]) -> None:
    created = client.post(
        "/api/automations",
        headers=auth_header,
        json={"text": "всеки ден в 9 направи кратък оперативен бриф"},
    )
    assert created.status_code == 200
    automation = created.json()["automation"]
    automation_id = automation["id"]

    listed = client.get("/api/automations", headers=auth_header)
    assert any(item["id"] == automation_id for item in listed.json()["automations"])

    patched = client.patch(
        f"/api/automations/{automation_id}",
        headers=auth_header,
        json={"enabled": False},
    )
    assert patched.json()["automation"]["enabled"] is False

    ran = client.post(f"/api/automations/{automation_id}/run", headers=auth_header)
    assert ran.status_code == 200
    runs = client.get(f"/api/automations/{automation_id}/runs", headers=auth_header)
    assert runs.json()["runs"]

    notes = client.get("/api/notifications", headers=auth_header)
    notification_id = notes.json()["notifications"][0]["id"]
    marked = client.post(f"/api/notifications/{notification_id}/read", headers=auth_header)
    assert marked.json()["notification"]["read"] is True

    deleted = client.delete(f"/api/automations/{automation_id}", headers=auth_header)
    assert deleted.json()["deleted"] is True
