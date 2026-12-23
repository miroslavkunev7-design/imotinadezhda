from fastapi.testclient import TestClient

from core.permissions import classify_risk


def test_permissions_require_auth(client: TestClient) -> None:
    assert client.get("/api/permissions/tools").status_code == 401
    assert client.get("/api/approvals").status_code == 401


def test_permission_modes_override_bulk_and_approvals(
    client: TestClient,
    auth_header: dict[str, str],
    monkeypatch,
) -> None:
    async def fake_search(settings, query, limit=5):
        return {"query": query, "results": [{"title": "Onyx", "url": "https://example.com", "snippet": "local"}]}

    monkeypatch.setattr("core.tools.registry.web_search", fake_search)
    agents = client.get("/api/agents", headers=auth_header).json()["agents"]
    agent_id = agents[0]["id"]

    listed = client.get("/api/permissions/tools", headers=auth_header, params={"agent_id": agent_id})
    assert listed.status_code == 200
    names = {item["name"] for item in listed.json()["tools"]}
    assert {"web_search", "code_sandbox", "generate_image"} <= names
    policies = {item["name"]: item["effective_policy"] for item in listed.json()["tools"]}
    assert policies["web_search"] == policies["translate_text"] == "always_allow"
    assert policies["code_sandbox"] in {"auto_review", "needs_approval"}, "нов агент не пуска код без да пита"
    assert policies["codex"] in {"auto_review", "needs_approval"}, "проект с чужд код се пита още от началото"

    blocked = client.put(
        "/api/permissions/tools",
        headers=auth_header,
        json={"tool_name": "web_search", "policy": "blocked"},
    )
    assert blocked.status_code == 200
    denied = client.post(
        "/api/tools/run",
        headers=auth_header,
        json={"name": "web_search", "arguments": {"query": "onyx"}},
    )
    assert denied.json()["ok"] is False
    assert "блокиран" in denied.json()["error"]

    client.put(
        "/api/permissions/tools",
        headers=auth_header,
        json={"tool_name": "web_search", "policy": "always_allow", "agent_id": agent_id},
    )
    allowed = client.post(
        "/api/tools/run",
        headers=auth_header,
        json={"name": "web_search", "arguments": {"query": "onyx"}, "agent_id": agent_id},
    )
    assert allowed.json()["ok"] is True

    client.put(
        "/api/permissions/tools",
        headers=auth_header,
        json={
            "updates": [
                {"tool_name": "web_search", "policy": "needs_approval"},
                {"tool_name": "code_sandbox", "policy": "auto_review"},
            ]
        },
    )
    queued = client.post(
        "/api/tools/run",
        headers=auth_header,
        json={"name": "web_search", "arguments": {"query": "onyx"}},
    )
    assert queued.json()["queued"] is True
    approval_id = queued.json()["approval_id"]
    pending = client.get("/api/approvals", headers=auth_header).json()["approvals"]
    assert any(item["id"] == approval_id for item in pending)

    approved = client.post(f"/api/approvals/{approval_id}/approve", headers=auth_header)
    assert approved.status_code == 200
    assert approved.json()["result"]["ok"] is True

    risky = client.post(
        "/api/tools/run",
        headers=auth_header,
        json={"name": "code_sandbox", "arguments": {"code": "print(1)"}},
    )
    assert risky.json()["queued"] is True
    deny_id = risky.json()["approval_id"]
    denied_row = client.post(f"/api/approvals/{deny_id}/deny", headers=auth_header)
    assert denied_row.status_code == 200
    assert denied_row.json()["approval"]["status"] == "denied"

    safe, reason = classify_risk("translate_text", {"text": "здравей"})
    assert safe is False
    assert reason
    risky_args, _ = classify_risk("documents", {"path": "../../etc/passwd"})
    assert risky_args is True


def test_permissions_migration_file() -> None:
    from pathlib import Path

    path = Path(__file__).resolve().parents[1] / "core" / "migrations" / "005_permissions.sql"
    sql = path.read_text(encoding="utf-8")
    assert "CREATE TABLE IF NOT EXISTS tool_permissions" in sql
    assert "CREATE TABLE IF NOT EXISTS tool_approvals" in sql
    assert "always_allow" in sql
