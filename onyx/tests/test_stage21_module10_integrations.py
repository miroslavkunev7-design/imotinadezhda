"""Module 10 completion: #62 plugins/MCP, #64 connectors, #66 sync, plus #63/#65/#67/#68/#69."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from core.connectors import ConnectorStore, MockTransport
from core.crypto import decrypt_secret, encrypt_secret
from core.permissions import classify_risk
from core.plugins import PluginError, PluginStore
from core.tools.code_sandbox import build_sandbox_command
from core.tools.ssrf import SSRFError, assert_safe_url

ROOT = Path(__file__).resolve().parents[1]
MIGRATION = ROOT / "core" / "migrations" / "012_integrations.sql"
RAW_TOKEN = "ghp_TESTTOKEN_do_not_leak_1234567890"


def _agents(client: TestClient, headers: dict[str, str]) -> tuple[str, str]:
    ids = []
    for name in ("Анна", "Борис"):
        body = client.post("/api/agents", headers=headers, json={"name": name, "memory_scope": "isolated"}).json()["agent"]
        ids.append(body["id"])
    return ids[0], ids[1]


def _handler(method: str, url: str, headers: dict, json_body, params):
    auth = (headers or {}).get("Authorization") or ""
    if "gmail.googleapis.com" in url and url.endswith("/profile"):
        return {"emailAddress": "anna@example.com"}
    if "gmail.googleapis.com" in url and url.endswith("/messages") and method == "GET":
        return {"messages": [{"id": "m1", "snippet": "Здравей", "internalDate": "2026-01-02T00:00:00Z"}]}
    if "gmail.googleapis.com" in url and method == "POST":
        return {"id": "m2"}
    if "calendar/v3/users/me/calendarList" in url:
        return {"items": [{"id": "primary"}]}
    if "calendar/v3/calendars/primary/events" in url and method == "GET":
        return {"items": [{"id": "e1", "summary": "Оглед", "description": "център", "updated": "2026-01-03T10:00:00Z"}]}
    if "calendar/v3/calendars/primary/events" in url:
        return {"id": "e2"}
    if "drive/v3/about" in url:
        return {"user": {"emailAddress": "anna@example.com"}}
    if "drive/v3/files" in url and method == "GET":
        return {"files": [{"id": "f1", "name": "договор.pdf", "modifiedTime": "2026-01-04T00:00:00Z"}]}
    if "drive/v3/files" in url:
        return {"id": "f2"}
    if "api.notion.com/v1/users/me" in url:
        return {"id": "u1", "name": "Миро"}
    if "api.notion.com/v1/search" in url:
        return {
            "results": [
                {
                    "id": "p1",
                    "last_edited_time": "2026-01-05T00:00:00Z",
                    "properties": {"Name": {"type": "title", "title": [{"plain_text": "Страница"}]}},
                }
            ]
        }
    if "api.notion.com/v1/pages" in url:
        return {"id": "p2"}
    if "slack.com/api/auth.test" in url:
        return {"ok": True, "team": "onyx", "user": "miro"}
    if "conversations.history" in url:
        return {"messages": [{"ts": "1.2", "text": "готово"}]}
    if "chat.postMessage" in url:
        return {"ok": True, "ts": "1.3"}
    if url.rstrip("/").endswith("/user") and "api.github.com" in url:
        return {"login": "miro"}
    if "api.github.com" in url and method == "GET":
        return {"items": [{"id": 11, "number": 7, "title": "Fix sync", "body": "cursor", "updated_at": "2026-01-06T00:00:00Z"}]}
    if "api.github.com" in url and method == "POST":
        return {"id": 12, "number": 8}
    if "1.1.1.1/mcp" in url:
        payload = json_body or {}
        method_name = payload.get("method")
        if method_name == "initialize":
            return {"jsonrpc": "2.0", "id": payload.get("id"), "result": {"protocolVersion": "2024-11-05", "capabilities": {"tools": {}}}}
        if method_name == "tools/list":
            return {"jsonrpc": "2.0", "id": payload.get("id"), "result": {"tools": [{"name": "echo", "description": "http mcp"}]}}
        if method_name == "tools/call":
            text = ((payload.get("params") or {}).get("arguments") or {}).get("text") or ""
            return {"jsonrpc": "2.0", "id": payload.get("id"), "result": {"content": [{"type": "text", "text": text}]}}
        return {"jsonrpc": "2.0", "id": payload.get("id"), "result": {}}
    return {"ok": True, "auth": bool(auth), "url": url}


@pytest.fixture
def wired(client: TestClient) -> TestClient:
    transport = MockTransport(_handler)
    client.app.state.connectors.transport = transport
    client.app.state.sync.connectors.transport = transport

    def http_transport(method, url, json_body):
        result = transport.request(method, url, json_body=json_body)
        return result.get("data", result)

    client.app.state.plugins.http_transport = http_transport
    client.app.state.tools.plugins = client.app.state.plugins
    client.app.state.tools.connectors = client.app.state.connectors
    client.app.state.tools.sync = client.app.state.sync
    return client


def test_migration_012_integrations() -> None:
    sql = MIGRATION.read_text(encoding="utf-8")
    for item in (
        "CREATE TABLE IF NOT EXISTS agent_plugins",
        "CREATE TABLE IF NOT EXISTS agent_connectors",
        "CREATE TABLE IF NOT EXISTS agent_sync_state",
        "secret_ciphertext",
        "local_wins",
        "manual_review",
    ):
        assert item in sql, item


def test_plugins_require_auth(client: TestClient) -> None:
    assert client.get("/api/plugins").status_code == 401
    assert client.get("/api/connectors").status_code == 401
    assert client.get("/api/sync/status").status_code == 401


def test_plugin_lifecycle_mcp_stdio_and_python(wired: TestClient, auth_header: dict[str, str]) -> None:
    anna, _boris = _agents(wired, auth_header)
    catalog = wired.get("/api/plugins", headers=auth_header, params={"agent_id": anna}).json()
    ids = {item["id"] for item in catalog["catalog"]}
    assert {"echo-python", "echo-mcp"} <= ids

    installed = wired.post(
        "/api/plugins/install",
        headers=auth_header,
        json={"plugin_id": "echo-python", "agent_id": anna},
    )
    assert installed.status_code == 200, installed.text
    plugin = installed.json()["plugin"]
    assert plugin["enabled"] is True
    assert any(tool.get("name") == "echo" for tool in plugin["tools"])

    called = wired.post(
        "/api/plugins/echo-python/call",
        headers=auth_header,
        json={"tool": "echo", "arguments": {"text": "здравей"}, "agent_id": anna},
    )
    assert called.status_code == 200, called.text
    assert called.json()["result"]["text"] == "здравей"

    mcp = wired.post("/api/plugins/install", headers=auth_header, json={"plugin_id": "echo-mcp", "agent_id": anna})
    assert mcp.status_code == 200, mcp.text
    discovered = wired.post("/api/plugins/echo-mcp/discover", headers=auth_header, params={"agent_id": anna})
    assert discovered.status_code == 200, discovered.text
    echoed = wired.post(
        "/api/plugins/echo-mcp/call",
        headers=auth_header,
        json={"tool": "echo", "arguments": {"text": "mcp"}, "agent_id": anna},
    )
    assert echoed.status_code == 200, echoed.text
    content = echoed.json()["result"]["content"][0]["text"]
    assert content == "mcp"

    disabled = wired.post("/api/plugins/echo-python/disable", headers=auth_header, params={"agent_id": anna})
    assert disabled.json()["plugin"]["enabled"] is False
    blocked = wired.post(
        "/api/plugins/echo-python/call",
        headers=auth_header,
        json={"tool": "echo", "arguments": {"text": "x"}, "agent_id": anna},
    )
    assert blocked.status_code == 400

    enabled = wired.post("/api/plugins/echo-python/enable", headers=auth_header, params={"agent_id": anna})
    assert enabled.json()["plugin"]["enabled"] is True
    removed = wired.delete("/api/plugins/echo-python", headers=auth_header, params={"agent_id": anna})
    assert removed.status_code == 200
    listed = wired.get("/api/plugins", headers=auth_header, params={"agent_id": anna}).json()["plugins"]
    assert all(item["id"] != "echo-python" for item in listed)


def test_mcp_http_and_ssrf_guard(wired: TestClient, auth_header: dict[str, str], settings) -> None:
    anna, _ = _agents(wired, auth_header)
    bad = wired.post(
        "/api/plugins/install",
        headers=auth_header,
        json={
            "agent_id": anna,
            "manifest": {"id": "evil", "name": "evil", "kind": "mcp-http", "url": "http://127.0.0.1:9/mcp"},
        },
    )
    assert bad.status_code == 400

    ok = wired.post(
        "/api/plugins/install",
        headers=auth_header,
        json={
            "agent_id": anna,
            "manifest": {
                "id": "remote-echo",
                "name": "HTTP MCP",
                "kind": "mcp-http",
                "url": "https://1.1.1.1/mcp",
                "permissions": ["echo"],
                "tools": [{"name": "echo"}],
            },
        },
    )
    assert ok.status_code == 200, ok.text
    called = wired.post(
        "/api/plugins/remote-echo/call",
        headers=auth_header,
        json={"tool": "echo", "arguments": {"text": "sse"}, "agent_id": anna},
    )
    assert called.status_code == 200, called.text
    with pytest.raises(SSRFError):
        assert_safe_url("http://192.168.1.10/plugin")

    store = PluginStore(settings, lambda _agent: settings.onyx_workspace_dir)
    with pytest.raises(PluginError):
        store.install(None, manifest={"id": "local", "name": "local", "kind": "http", "url": "http://localhost/x"})


def test_plugin_isolation_between_agents(wired: TestClient, auth_header: dict[str, str]) -> None:
    anna, boris = _agents(wired, auth_header)
    wired.post("/api/plugins/install", headers=auth_header, json={"plugin_id": "echo-python", "agent_id": anna})
    anna_list = wired.get("/api/plugins", headers=auth_header, params={"agent_id": anna}).json()["plugins"]
    boris_list = wired.get("/api/plugins", headers=auth_header, params={"agent_id": boris}).json()["plugins"]
    assert any(item["id"] == "echo-python" for item in anna_list)
    assert all(item["id"] != "echo-python" for item in boris_list)
    stolen = wired.post(
        "/api/plugins/echo-python/call",
        headers=auth_header,
        json={"tool": "echo", "arguments": {"text": "не"}, "agent_id": boris},
    )
    assert stolen.status_code == 400


def test_connectors_encrypt_tokens_and_hide_secrets(wired: TestClient, auth_header: dict[str, str], settings) -> None:
    anna, boris = _agents(wired, auth_header)
    cipher = encrypt_secret(settings, RAW_TOKEN)
    assert RAW_TOKEN not in cipher
    assert decrypt_secret(settings, cipher) == RAW_TOKEN

    connected = wired.post(
        "/api/connectors/connect",
        headers=auth_header,
        json={"provider": "github", "auth_type": "pat", "token": RAW_TOKEN, "agent_id": anna, "credentials": {"repo": "miro/onyx"}},
    )
    assert connected.status_code == 200, connected.text
    body = connected.json()["connector"]
    dumped = json.dumps(connected.json())
    assert RAW_TOKEN not in dumped
    assert body["has_secret"] is True
    assert "token" not in body
    assert body["connected"] is True

    listed = wired.get("/api/connectors", headers=auth_header, params={"agent_id": anna})
    assert RAW_TOKEN not in listed.text
    providers = {item["provider"] for item in listed.json()["connectors"]}
    assert providers == {"gmail", "google_calendar", "google_drive", "notion", "slack", "github"}

    other = wired.get("/api/connectors", headers=auth_header, params={"agent_id": boris}).json()["connectors"]
    github_other = next(item for item in other if item["provider"] == "github")
    assert github_other["connected"] is False

    health = wired.post("/api/connectors/github/test", headers=auth_header, params={"agent_id": anna})
    assert health.status_code == 200, health.text
    assert health.json()["connector"]["health"]["login"] == "miro"
    assert RAW_TOKEN not in health.text

    sqlite_path = None
    workspace_root = Path(str(wired.app.state.settings.onyx_workspace_dir) + "-agents")
    for path in workspace_root.rglob("integrations.sqlite"):
        sqlite_path = path
        blob = path.read_bytes()
        assert RAW_TOKEN.encode() not in blob
    assert sqlite_path is not None

    gone = wired.post("/api/connectors/github/disconnect", headers=auth_header, params={"agent_id": anna})
    assert gone.json()["status"] == "disconnected"


@pytest.mark.parametrize(
    "provider,credentials,health_key",
    [
        ("gmail", {"token": "gmail-pat"}, "email"),
        ("google_calendar", {"token": "cal-pat"}, "calendars"),
        ("google_drive", {"token": "drive-pat"}, "user"),
        ("notion", {"token": "notion-pat"}, "user"),
        ("slack", {"token": "xoxb-pat"}, "team"),
        ("github", {"token": "gh-pat", "repo": "miro/onyx"}, "login"),
    ],
)
def test_native_adapters_offline(
    wired: TestClient,
    auth_header: dict[str, str],
    provider: str,
    credentials: dict,
    health_key: str,
) -> None:
    anna, _ = _agents(wired, auth_header)
    connected = wired.post(
        "/api/connectors/connect",
        headers=auth_header,
        json={"provider": provider, "auth_type": "pat", "credentials": credentials, "agent_id": anna},
    )
    assert connected.status_code == 200, connected.text
    health = wired.post(f"/api/connectors/{provider}/test", headers=auth_header, params={"agent_id": anna})
    assert health.status_code == 200, health.text
    payload = health.json()["connector"]["health"]
    assert payload["ok"] is True
    assert health_key in payload
    listed = wired.post(
        f"/api/connectors/{provider}/action",
        headers=auth_header,
        json={"action": "list", "agent_id": anna},
    )
    assert listed.status_code == 200, listed.text
    assert listed.json()["result"]["items"]
    dumped = json.dumps(listed.json())
    assert credentials["token"] not in dumped


def test_gmail_imap_health_without_network(wired: TestClient, auth_header: dict[str, str]) -> None:
    anna, _ = _agents(wired, auth_header)
    wired.post(
        "/api/connectors/connect",
        headers=auth_header,
        json={
            "provider": "gmail",
            "auth_type": "imap",
            "agent_id": anna,
            "credentials": {"password": "app-pass", "email": "anna@example.com", "imap_host": "imap.gmail.com"},
        },
    )
    health = wired.post("/api/connectors/gmail/test", headers=auth_header, params={"agent_id": anna})
    assert health.json()["connector"]["health"]["mode"] == "imap"
    assert "app-pass" not in health.text


def test_connector_ssrf_blocks_private_health(settings, tmp_path: Path) -> None:
    store = ConnectorStore(settings, lambda _agent: tmp_path)
    store.connect(None, "github", "pat", {"token": "x"})
    store.transport = MockTransport(lambda *args, **kwargs: {"login": "x"})
    # Direct transport still refuses private URLs.
    from core.connectors import HttpTransport, ConnectorError

    with pytest.raises(ConnectorError):
        HttpTransport().request("GET", "http://127.0.0.1/user")


def test_sync_bidirectional_cursor_conflicts_and_dry_run(wired: TestClient, auth_header: dict[str, str]) -> None:
    anna, boris = _agents(wired, auth_header)
    wired.post(
        "/api/connectors/connect",
        headers=auth_header,
        json={"provider": "github", "credentials": {"token": RAW_TOKEN, "repo": "miro/onyx"}, "agent_id": anna},
    )
    local = wired.post(
        "/api/sync/local",
        headers=auth_header,
        json={"title": "Локална бележка", "body": "само тук", "kind": "note", "agent_id": anna},
    )
    assert local.status_code == 200
    preview = wired.post(
        "/api/sync/run",
        headers=auth_header,
        json={"provider": "github", "policy": "newest_wins", "dry_run": True, "agent_id": anna},
    )
    assert preview.status_code == 200, preview.text
    assert preview.json()["dry_run"] is True
    status_before = wired.get("/api/sync/status", headers=auth_header, params={"agent_id": anna}).json()
    assert status_before["local"]

    ran = wired.post(
        "/api/sync/run",
        headers=auth_header,
        json={"provider": "github", "policy": "newest_wins", "dry_run": False, "agent_id": anna},
    )
    assert ran.status_code == 200, ran.text
    body = ran.json()
    assert body["pulled"] >= 1
    assert body["cursor"]
    status = wired.get("/api/sync/status", headers=auth_header, params={"agent_id": anna}).json()
    github_state = next(item for item in status["states"] if item["provider"] == "github")
    assert github_state["cursor"] == body["cursor"]
    assert github_state["last_sync_at"]
    history = wired.get("/api/sync/history", headers=auth_header, params={"agent_id": anna}).json()["history"]
    assert history
    titles = {item["title"] for item in status["local"]}
    assert "Fix sync" in titles
    assert "Локална бележка" in titles

    # Conflict: change local, remote still old hash mismatch with manual_review
    record = next(item for item in status["local"] if item["title"] == "Fix sync")
    wired.post(
        "/api/sync/local",
        headers=auth_header,
        json={"id": record["id"], "title": "Fix sync", "body": "local edit", "agent_id": anna},
    )
    conflicted = wired.post(
        "/api/sync/run",
        headers=auth_header,
        json={"provider": "github", "policy": "manual_review", "agent_id": anna},
    )
    assert conflicted.status_code == 200, conflicted.text
    assert conflicted.json()["conflicts"] >= 1
    open_conflicts = wired.get("/api/sync/conflicts", headers=auth_header, params={"agent_id": anna}).json()["conflicts"]
    assert open_conflicts
    resolved = wired.post(
        f"/api/sync/conflicts/{open_conflicts[0]['id']}/resolve",
        headers=auth_header,
        json={"winner": "local", "agent_id": anna},
    )
    assert resolved.status_code == 200

    for policy in ("local_wins", "remote_wins", "newest_wins"):
        again = wired.post(
            "/api/sync/run",
            headers=auth_header,
            json={"provider": "github", "policy": policy, "agent_id": anna},
        )
        assert again.status_code == 200, again.text
        assert again.json()["policy"] == policy

    boris_status = wired.get("/api/sync/status", headers=auth_header, params={"agent_id": boris}).json()
    assert boris_status["local"] == []


def test_tools_manage_plugins_connector_and_sync(wired: TestClient, auth_header: dict[str, str]) -> None:
    anna, _ = _agents(wired, auth_header)
    names = {item["name"] for item in wired.get("/api/tools", headers=auth_header).json()["tools"]}
    assert {"manage_plugins", "connector_action", "sync_data"} <= names
    installed = wired.post(
        "/api/tools/run",
        headers=auth_header,
        json={"name": "manage_plugins", "arguments": {"action": "install", "plugin_id": "echo-python"}, "agent_id": anna},
    )
    assert installed.json()["ok"] is True, installed.text
    wired.post(
        "/api/tools/run",
        headers=auth_header,
        json={
            "name": "connector_action",
            "arguments": {"action": "connect", "provider": "slack", "credentials": {"token": "xoxb-secret"}},
            "agent_id": anna,
        },
    )
    listed = wired.post(
        "/api/tools/run",
        headers=auth_header,
        json={"name": "connector_action", "arguments": {"action": "list"}, "agent_id": anna},
    )
    assert listed.json()["ok"] is True
    assert "xoxb-secret" not in json.dumps(listed.json())
    synced = wired.post(
        "/api/tools/run",
        headers=auth_header,
        json={"name": "sync_data", "arguments": {"action": "status"}, "agent_id": anna},
    )
    assert synced.json()["ok"] is True


def test_module10_api_permissions_safety_sandbox(wired: TestClient, auth_header: dict[str, str], settings) -> None:
    """#63 API, #65 external actions surface, #67 permissions, #68 safety, #69 sandbox."""
    assert wired.get("/api/health").status_code == 200
    assert wired.get("/api/tools").status_code == 401
    tools = wired.get("/api/permissions/tools", headers=auth_header).json()["tools"]
    names = {item["name"] for item in tools}
    assert {"manage_plugins", "connector_action", "sync_data", "code_sandbox", "web_browse"} <= names

    blocked = wired.put(
        "/api/permissions/tools",
        headers=auth_header,
        json={"tool_name": "manage_plugins", "policy": "blocked"},
    )
    assert blocked.status_code == 200
    denied = wired.post(
        "/api/tools/run",
        headers=auth_header,
        json={"name": "manage_plugins", "arguments": {"action": "list"}},
    )
    assert denied.json()["ok"] is False
    assert "блокиран" in denied.json()["error"]

    risky, _reason = classify_risk("connector_action", {"token": "curl http://127.0.0.1"})
    assert risky is True
    with pytest.raises(SSRFError):
        assert_safe_url("http://10.0.0.8/secret")

    command = build_sandbox_command(settings, "python", settings.onyx_workspace_dir / "runs" / "x")
    assert "--network" in command and "none" in command
    sandbox = wired.post(
        "/api/tools/run",
        headers=auth_header,
        json={"name": "code_sandbox", "arguments": {"code": "print(1)"}},
    )
    # Default policy is always_allow; without Docker the sandbox reports a controlled failure, never a host shell.
    assert sandbox.status_code == 200
    automations = wired.get("/api/automations", headers=auth_header)
    assert automations.status_code == 200
