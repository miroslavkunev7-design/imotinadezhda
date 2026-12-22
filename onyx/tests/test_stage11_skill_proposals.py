from pathlib import Path

from fastapi.testclient import TestClient


def test_create_proposal_via_tool_and_api(client: TestClient, auth_header: dict[str, str]) -> None:
    agent_id = client.get("/api/agents", headers=auth_header).json()["agents"][0]["id"]
    created = client.post(
        "/api/skill-proposals",
        headers=auth_header,
        json={
            "kind": "skill",
            "slug": "daily-brief",
            "title": "Дневен бриф",
            "description": "Умение за кратък дневен бриф.",
            "skill_markdown": "# Дневен бриф\n",
            "agent_id": agent_id,
        },
    )
    assert created.status_code == 200
    assert created.json()["proposal"]["status"] == "pending"

    tool = client.post(
        "/api/tools/run",
        headers=auth_header,
        json={
            "name": "propose_skill_or_tool",
            "agent_id": agent_id,
            "arguments": {
                "kind": "skill",
                "slug": "voice-notes",
                "title": "Гласови бележки",
                "description": "Умение за кратки гласови бележки.",
                "skill_markdown": "# Гласови бележки\n",
            },
        },
    )
    assert tool.status_code == 200
    assert tool.json()["ok"] is True
    assert tool.json()["result"]["skill_proposal"]["slug"] == "voice-notes"
    listed = client.get("/api/skill-proposals", headers=auth_header, params={"agent_id": agent_id})
    assert listed.status_code == 200
    assert len(listed.json()["proposals"]) >= 2


def test_decline_does_not_write_skill(client: TestClient, auth_header: dict[str, str], settings) -> None:
    agent_id = client.get("/api/agents", headers=auth_header).json()["agents"][0]["id"]
    created = client.post(
        "/api/skill-proposals",
        headers=auth_header,
        json={
            "kind": "skill",
            "slug": "decline-me",
            "title": "Отказ",
            "description": "Няма да се инсталира.",
            "skill_markdown": "# Отказ\n",
            "agent_id": agent_id,
        },
    ).json()["proposal"]
    declined = client.post(f"/api/skill-proposals/{created['id']}/decline", headers=auth_header)
    assert declined.status_code == 200
    assert declined.json()["status"] == "declined"
    skill_path = Path(settings.onyx_workspace_dir) / "skills" / "decline-me" / "SKILL.md"
    assert not skill_path.exists()


def test_install_skill_writes_file_and_agent_skills(
    client: TestClient,
    auth_header: dict[str, str],
    settings,
) -> None:
    agent_id = client.get("/api/agents", headers=auth_header).json()["agents"][0]["id"]
    created = client.post(
        "/api/skill-proposals",
        headers=auth_header,
        json={
            "kind": "skill",
            "slug": "installed-brief",
            "title": "Инсталиран бриф",
            "description": "Умение след инсталация.",
            "skill_markdown": "# Инсталиран бриф\n",
            "agent_id": agent_id,
        },
    ).json()["proposal"]
    installed = client.post(f"/api/skill-proposals/{created['id']}/install", headers=auth_header)
    assert installed.status_code == 200
    body = installed.json()
    assert body["ok"] is True
    assert body["status"] == "installed"
    skill_path = Path(settings.onyx_workspace_dir) / "skills" / "installed-brief" / "SKILL.md"
    assert skill_path.is_file()
    skills = client.get("/api/skills", headers=auth_header, params={"agent_id": agent_id}).json()["skills"]
    assert any(item["slug"] == "installed-brief" for item in skills)
    settings_body = client.get(f"/api/agents/{agent_id}/settings", headers=auth_header).json()["settings"]
    assert "installed-brief" in settings_body["skills"]


def test_install_tool_proposal_enables_permission(client: TestClient, auth_header: dict[str, str]) -> None:
    agent_id = client.get("/api/agents", headers=auth_header).json()["agents"][0]["id"]
    client.put(
        "/api/permissions/tools",
        headers=auth_header,
        json={"tool_name": "web_browse", "policy": "blocked", "agent_id": agent_id},
    )
    created = client.post(
        "/api/skill-proposals",
        headers=auth_header,
        json={
            "kind": "tool",
            "slug": "web-browse",
            "title": "Уеб преглед",
            "description": "Включи локалния web_browse за агента.",
            "tool_name": "web_browse",
            "agent_id": agent_id,
        },
    ).json()["proposal"]
    installed = client.post(f"/api/skill-proposals/{created['id']}/install", headers=auth_header)
    assert installed.json()["tool_name"] == "web_browse"
    tools = client.get("/api/permissions/tools", headers=auth_header, params={"agent_id": agent_id}).json()["tools"]
    browse = next(item for item in tools if item["name"] == "web_browse")
    assert browse["effective_policy"] == "always_allow"


def test_unsafe_slug_rejected(client: TestClient, auth_header: dict[str, str]) -> None:
    response = client.post(
        "/api/skill-proposals",
        headers=auth_header,
        json={
            "kind": "skill",
            "slug": "../escape",
            "title": "Лош slug",
            "description": "Не трябва да мине.",
            "skill_markdown": "# x\n",
        },
    )
    assert response.status_code == 400
