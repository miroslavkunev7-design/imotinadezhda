from fastapi.testclient import TestClient

from core.tools.code_sandbox import build_sandbox_command
from core.tools.registry import ToolRegistry


def test_tools_require_token(client: TestClient) -> None:
    assert client.get("/api/tools").status_code == 401
    assert client.post("/api/tools/run", json={"name": "web_search", "arguments": {"query": "x"}}).status_code == 401


def test_list_tools_includes_new_stage4_tools(client: TestClient, auth_header: dict[str, str]) -> None:
    response = client.get("/api/tools", headers=auth_header)
    assert response.status_code == 200
    names = {item["name"] for item in response.json()["tools"]}
    assert {
        "web_search",
        "web_browse",
        "code_sandbox",
        "documents",
        "edit_document",
        "translate_text",
        "edit_text",
        "edit_image",
        "generate_image",
        "extract_ocr",
        "analyze_image",
        "analyze_video",
        "understand_screen",
    } <= names


def test_run_web_search_mocked(client: TestClient, auth_header: dict[str, str], monkeypatch) -> None:
    async def fake_search(settings, query, limit=5):
        return {"query": query, "results": [{"title": "Onyx", "url": "https://example.com", "snippet": "local"}]}

    monkeypatch.setattr("core.tools.registry.web_search", fake_search)
    response = client.post(
        "/api/tools/run",
        headers=auth_header,
        json={"name": "web_search", "arguments": {"query": "onyx", "limit": 3}},
    )
    body = response.json()
    assert response.status_code == 200
    assert body["ok"] is True
    assert body["result"]["results"][0]["title"] == "Onyx"


def test_sandbox_command_and_timeout_args(settings) -> None:
    run_dir = settings.onyx_workspace_dir / "runs" / "abc"
    command = build_sandbox_command(settings, "python", run_dir)
    assert command[:3] == ["docker", "run", "--rm"]
    assert "--network" in command and "none" in command
    assert "--memory" in command and "1g" in command
    assert "--cpus" in command and "2" in command
    assert "--pids-limit" in command and "64" in command
    registry = ToolRegistry(settings)
    assert registry.list_tools()
