"""Module 10 over the API, from the first press to the last: #62 plugins, #64 connections, #66 sync, #67 rights, #68 safety, #69 sandbox.

The details of each part are in tests/test_stage22_module10_*.py. The services here remember what they were sent.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from core.connector_base import ConnectorError, HttpTransport
from core.crypto import decrypt_secret, encrypt_secret
from core.permissions import classify_risk
from core.plugins import PluginError
from core.tools.code_sandbox import build_sandbox_command
from core.tools.ssrf import SSRFError, assert_safe_url
from tests.integration_fakes import PARENT, FakeWeb, LocalRunner

ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = ROOT / "core" / "migrations"
GITHUB = {"provider": "github", "auth_type": "pat", "token": "good", "credentials": {"repo": "ana/imoti"}}


def _agents(client: TestClient, headers: dict[str, str]) -> tuple[str, str]:
    ids = []
    for name in ("Анна", "Борис"):
        body = client.post("/api/agents", headers=headers, json={"name": name, "memory_scope": "isolated"}).json()["agent"]
        ids.append(body["id"])
    return ids[0], ids[1]


@pytest.fixture
def web() -> FakeWeb:
    return FakeWeb()


@pytest.fixture
def wired(client: TestClient, web: FakeWeb) -> TestClient:
    client.app.state.connectors.transport = web
    client.app.state.plugins.runner = LocalRunner()
    return client


def test_migrations_012_and_022() -> None:
    first, second = ((MIGRATIONS / name).read_text(encoding="utf-8") for name in ("012_integrations.sql", "022_integrations.sql"))
    for item in ("agent_plugins", "agent_connectors", "agent_sync_state", "secret_ciphertext"):
        assert item in first, item
    for item in ("agent_sync_records", "agent_sync_links", "agent_sync_conflicts", "agent_oauth_states", "safety_events", "arguments_ciphertext"):
        assert item in second, item
    creates = [line for line in second.splitlines() if line.strip().upper().startswith(("CREATE TABLE", "CREATE INDEX", "CREATE UNIQUE"))]
    assert creates and all("IF NOT EXISTS" in line for line in creates)


def test_everything_requires_auth(client: TestClient) -> None:
    for path in ("/api/plugins", "/api/connectors", "/api/sync/status", "/api/sync/local", "/api/permissions/tools", "/api/approvals"):
        assert client.get(path).status_code == 401, path


def test_plugin_lifecycle(wired: TestClient, auth_header: dict[str, str]) -> None:
    anna, boris = _agents(wired, auth_header)
    listed = lambda agent: [row["id"] for row in wired.get("/api/plugins", headers=auth_header, params={"agent_id": agent}).json()["plugins"]]  # noqa: E731
    costs = {"tool": "purchase_costs", "arguments": {"price_eur": 100000, "local_tax_percent": 3}, "agent_id": anna}
    installed = wired.post("/api/plugins/install", headers=auth_header, json={"plugin_id": "property-costs", "agent_id": anna})
    assert installed.status_code == 200, installed.text
    assert installed.json()["plugin"]["enabled"] is True and listed(anna) == ["property-costs"] and listed(boris) == []
    called = wired.post("/api/plugins/property-costs/call", headers=auth_header, json=costs)
    assert called.status_code == 200 and called.json()["result"]["total_eur"] == pytest.approx(3665.49)
    assert wired.post("/api/plugins/property-costs/discover", headers=auth_header, params={"agent_id": anna}).status_code == 200
    assert wired.post("/api/plugins/property-costs/call", headers=auth_header, json={**costs, "agent_id": boris}).status_code == 400
    wired.post("/api/plugins/property-costs/disable", headers=auth_header, params={"agent_id": anna})
    assert wired.post("/api/plugins/property-costs/call", headers=auth_header, json=costs).status_code == 400
    wired.post("/api/plugins/property-costs/enable", headers=auth_header, params={"agent_id": anna})
    assert wired.post("/api/plugins/property-costs/call", headers=auth_header, json=costs).status_code == 200
    assert wired.delete("/api/plugins/property-costs", headers=auth_header, params={"agent_id": anna}).status_code == 200
    assert listed(anna) == []


def test_mcp_http_and_ssrf_guard(wired: TestClient, auth_header: dict[str, str]) -> None:
    anna, _ = _agents(wired, auth_header)
    install = lambda url: wired.post("/api/plugins/install", headers=auth_header, json={"agent_id": anna, "manifest": {"id": "far", "name": "Далечно", "kind": "mcp-http", "url": url}})  # noqa: E731
    assert install("http://127.0.0.1:9/mcp").status_code == 400

    def reply(_method, _url, payload):
        results = {"tools/list": {"tools": [{"name": "echo"}]}, "tools/call": {"content": [{"type": "text", "text": "дойде"}]}}
        return {"jsonrpc": "2.0", "id": payload.get("id"), "result": results.get(payload["method"], {})}

    wired.app.state.plugins.http_transport = reply
    assert install("https://1.1.1.1/mcp").status_code == 200
    waiting = wired.post("/api/plugins/far/call", headers=auth_header, json={"tool": "echo", "arguments": {}, "agent_id": anna})
    assert waiting.status_code == 202, "разширение с мрежа пита"
    done = wired.post(f"/api/approvals/{waiting.json()['approval_id']}/approve", headers=auth_header, params={"agent_id": anna}).json()
    assert "дойде" in str(done["result"])
    with pytest.raises(SSRFError):
        assert_safe_url("http://192.168.1.10/plugin")
    with pytest.raises(PluginError):
        wired.app.state.plugins.install(None, manifest={"id": "local", "name": "local", "kind": "http", "url": "http://localhost/x"})


def test_connectors_encrypt_tokens_and_hide_secrets(wired: TestClient, auth_header: dict[str, str], settings, web) -> None:
    raw = "ghp_TESTTOKEN_do_not_leak_1234567890"
    cipher = encrypt_secret(settings, raw)
    assert raw not in cipher and decrypt_secret(settings, cipher) == raw
    anna, boris = _agents(wired, auth_header)
    connected = wired.post("/api/connectors/connect", headers=auth_header, json={**GITHUB, "agent_id": anna})
    assert connected.status_code == 200, connected.text
    body = connected.json()["connector"]
    assert body["connected"] is True and body["account_label"] == "ana" and "token" not in body
    row = wired.app.state.connectors.rows.one("agent_connectors", anna, provider="github")
    assert '"good"' not in str(row) and json.loads(decrypt_secret(settings, row["secret_ciphertext"]))["token"] == "good"
    listed = wired.get("/api/connectors", headers=auth_header, params={"agent_id": anna})
    assert row["secret_ciphertext"] not in listed.text
    assert {item["provider"] for item in listed.json()["connectors"]} == {"mail", "calendar", "gmail", "google_calendar", "google_drive", "notion", "slack", "github"}
    others = wired.get("/api/connectors", headers=auth_header, params={"agent_id": boris}).json()["connectors"]
    assert not any(item["connected"] for item in others)
    assert wired.post("/api/connectors/github/test", headers=auth_header, params={"agent_id": anna}).json()["connector"]["health"]["ok"] is True
    # Нищо от връзките не стои във файл, който може да се изтегли.
    folder = Path(str(wired.app.state.settings.onyx_workspace_dir)).parent
    assert not list(folder.rglob("integrations.sqlite"))
    assert wired.post("/api/connectors/github/disconnect", headers=auth_header, params={"agent_id": anna}).json()["status"] == "disconnected"
    assert wired.app.state.connectors.rows.one("agent_connectors", anna, provider="github") is None


@pytest.mark.parametrize(
    ("provider", "credentials"),
    [
        ("gmail", {}), ("google_calendar", {}), ("google_drive", {}), ("notion", {"parent_page": PARENT}), ("slack", {"channel": "ogledi"}), ("github", {"repo": "ana/imoti"}),
    ],
)  # fmt: skip
def test_every_service_connects_and_lists_what_is_in_it(wired: TestClient, auth_header: dict[str, str], web, provider: str, credentials: dict) -> None:
    web.gmail.add("Иван <ivan@example.com>", "Оферта", "185 000")
    web.calendar.add("Оглед", "2099-01-05T10:00:00+02:00", "2099-01-05T11:00:00+02:00")
    web.drive.add("Протокол", "62 кв.м")
    web.notion.add("Клиент", ["0888"])
    web.github.add("Задача")
    anna, _ = _agents(wired, auth_header)
    body = {"provider": provider, "auth_type": "pat", "token": "wrong", "credentials": credentials, "agent_id": anna}
    assert wired.post("/api/connectors/connect", headers=auth_header, json=body).status_code == 400
    connected = wired.post("/api/connectors/connect", headers=auth_header, json={**body, "token": "good"})
    assert connected.status_code == 200, connected.text
    listed = wired.post(f"/api/connectors/{provider}/action", headers=auth_header, json={"action": "list", "agent_id": anna})
    assert listed.status_code == 200 and listed.json()["result"]["items"], listed.text


def test_the_network_layer_refuses_inner_addresses() -> None:
    for url in ("http://127.0.0.1/user", "http://10.0.0.8/x", "http://169.254.169.254/latest"):
        with pytest.raises(ConnectorError):
            HttpTransport().request("GET", url)


def test_sync_both_ways_with_preview_conflict_and_history(wired: TestClient, auth_header: dict[str, str], web) -> None:
    anna, boris = _agents(wired, auth_header)
    web.github.add("Поправи офертата", "първи текст")
    wired.post("/api/connectors/connect", headers=auth_header, json={**GITHUB, "agent_id": anna})
    run = lambda **more: wired.post("/api/sync/run", headers=auth_header, json={"provider": "github", "agent_id": anna, **more}).json()  # noqa: E731
    status = lambda agent: wired.get("/api/sync/status", headers=auth_header, params={"agent_id": agent}).json()  # noqa: E731
    wired.post("/api/sync/local", headers=auth_header, json={"title": "Само тук", "body": "лично", "agent_id": anna})
    wired.post("/api/sync/local", headers=auth_header, json={"title": "За двамата", "body": "общо", "share_with": ["github"], "agent_id": anna})
    preview = run(dry_run=True)
    assert (preview["pulled"], preview["pushed"]) == (1, 1) and web.writes() == [] and len(status(anna)["local"]) == 2
    done = run()
    assert (done["pulled"], done["pushed"]) == (1, 1) and status(anna)["states"][0]["cursor"]
    assert sorted(row["title"] for row in web.github.issues.values()) == ["За двамата", "Поправи офертата"]
    again = run()
    assert (again["pulled"], again["pushed"]) == (0, 0) and len(web.writes()) == 1
    record = next(row for row in status(anna)["local"] if row["title"] == "Поправи офертата")
    wired.post("/api/sync/local", headers=auth_header, json={"id": record["id"], "title": "Поправи офертата", "body": "мой текст", "agent_id": anna})
    web.github.edit(1, body="техен текст")
    assert run(policy="manual_review")["conflicts"] == 1 and run(policy="manual_review")["conflicts"] == 1
    conflicts = wired.get("/api/sync/conflicts", headers=auth_header, params={"agent_id": anna}).json()["conflicts"]
    assert len(conflicts) == 1 and (conflicts[0]["local"]["body"], conflicts[0]["remote"]["body"]) == ("мой текст", "техен текст")
    path = f"/api/sync/conflicts/{conflicts[0]['id']}/resolve"
    assert wired.post(path, headers=auth_header, json={"winner": "local", "agent_id": boris}).status_code in (400, 404)
    assert wired.post(path, headers=auth_header, json={"winner": "local", "agent_id": anna}).status_code == 200
    assert web.github.issues[1]["body"] == "мой текст"
    assert wired.get("/api/sync/history", headers=auth_header, params={"agent_id": anna}).json()["history"]
    assert status(boris)["local"] == [] and status(boris)["conflicts"] == []


def test_the_tools_of_the_model_reach_the_same_things(wired: TestClient, auth_header: dict[str, str], web) -> None:
    anna, _ = _agents(wired, auth_header)
    web.github.add("Обади се")
    wired.post("/api/connectors/connect", headers=auth_header, json={**GITHUB, "agent_id": anna})
    run = lambda name, **arguments: wired.post("/api/tools/run", headers=auth_header, json={"name": name, "arguments": arguments, "agent_id": anna}).json()  # noqa: E731
    assert "Обади се" in str(run("connector_action", action="list", provider="github")["result"])
    assert run("connector_action", action="create", provider="github", title="Нова")["queued"] is True and web.writes() == []
    assert run("manage_plugins", action="install", plugin_id="bg-checks")["queued"] is True
    assert run("manage_plugins", action="list")["ok"] is True and run("sync_data", action="status")["ok"] is True


def test_module10_api_permissions_safety_sandbox(wired: TestClient, auth_header: dict[str, str], settings) -> None:
    tools = wired.get("/api/permissions/tools", headers=auth_header).json()["tools"]
    assert {"manage_plugins", "connector_action", "sync_data", "code_sandbox", "web_browse"} <= {item["name"] for item in tools}
    assert wired.put("/api/permissions/tools", headers=auth_header, json={"tool_name": "manage_plugins", "policy": "blocked"}).status_code == 200
    denied = wired.post("/api/tools/run", headers=auth_header, json={"name": "manage_plugins", "arguments": {"action": "list"}}).json()
    assert denied["ok"] is False and "блокиран" in denied["error"]
    assert classify_risk("connector_action", {"action": "list", "token": "curl http://127.0.0.1"})[0] is True
    command = " ".join(build_sandbox_command(settings, "python", settings.onyx_workspace_dir / "runs" / "x"))
    assert "--network none" in command
    waiting = wired.post("/api/tools/run", headers=auth_header, json={"name": "code_sandbox", "arguments": {"code": "print(1)"}}).json()
    assert waiting["ok"] is False and waiting["queued"] is True
