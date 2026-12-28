from uuid import uuid4

from fastapi.testclient import TestClient


def test_agents_crud_and_default_protection(client: TestClient, auth_header: dict[str, str]) -> None:
    listed = client.get("/api/agents", headers=auth_header)
    assert listed.status_code == 200
    agents = listed.json()["agents"]
    default = next(item for item in agents if item["is_default"])
    assert default["slug"] == "onyx-7-3"
    assert default["name"] == "Onyx 7.3"

    created = client.post(
        "/api/agents",
        headers=auth_header,
        json={
            "name": "Стратег",
            "slug": "strateg",
            "system_prompt": "Ти си стратегът на Миро.",
            "default_mode": "strategist",
            "default_depth": "deep",
            "allowed_tools": ["web_search"],
            "memory_scope": "isolated",
        },
    )
    assert created.status_code == 200
    agent = created.json()["agent"]
    assert agent["slug"] == "strateg"
    assert agent["is_default"] is False

    patched = client.patch(
        f"/api/agents/{agent['id']}",
        headers=auth_header,
        json={"role": "advisor"},
    )
    assert patched.status_code == 200
    assert patched.json()["agent"]["role"] == "advisor"

    denied = client.delete(f"/api/agents/{default['id']}", headers=auth_header)
    assert denied.status_code == 403

    deleted = client.delete(f"/api/agents/{agent['id']}", headers=auth_header)
    assert deleted.status_code == 200
    remaining = client.get("/api/agents", headers=auth_header).json()["agents"]
    assert all(item["id"] != agent["id"] for item in remaining)


def test_chat_applies_agent_prompt_mode_and_tools(
    client: TestClient,
    auth_header: dict[str, str],
) -> None:
    created = client.post(
        "/api/agents",
        headers=auth_header,
        json={
            "name": "Строител",
            "system_prompt": "Ти си уникалният строител AGENT-PROMPT-XYZ.",
            "default_mode": "builder",
            "default_depth": "fast",
            "allowed_tools": ["documents"],
        },
    ).json()["agent"]
    response = client.post(
        "/api/chat",
        headers=auth_header,
        json={"message": "Кажи кратко здравей", "agent_id": created["id"]},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["agent_id"] == created["id"]
    assert body["mode"] == "builder"
    llm = client.app.state.llm
    system = llm.last_messages[0]["content"]
    assert "AGENT-PROMPT-XYZ" in system
    assert "documents" in system
    assert "web_search" not in system


def test_chat_unknown_agent_is_404(client: TestClient, auth_header: dict[str, str]) -> None:
    response = client.post(
        "/api/chat",
        headers=auth_header,
        json={"message": "здравей", "agent_id": str(uuid4())},
    )
    assert response.status_code == 404


def test_delegate_runs_as_target_agent(client: TestClient, auth_header: dict[str, str]) -> None:
    created = client.post(
        "/api/agents",
        headers=auth_header,
        json={
            "name": "Делегат",
            "system_prompt": "Ти си делегираният агент DELEGATE-MARKER.",
            "default_mode": "ops",
        },
    ).json()["agent"]
    response = client.post(
        f"/api/agents/{created['id']}/delegate",
        headers=auth_header,
        json={"message": "направи кратък бриф"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is True
    assert body["agent_id"] == created["id"]
    assert "DELEGATE-MARKER" in client.app.state.llm.last_messages[0]["content"]
