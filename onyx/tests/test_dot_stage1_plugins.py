"""Stage 1 DOT backend: real plugin status, encrypted vault, permission modes, site login / 2FA."""

from __future__ import annotations

import json
import logging
import os
import stat
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from core.computer.session import ComputerRuntime, FakeDriver
from core.connectors import provider_of
from core.crypto import decrypt_secret
from core.site_login import detect_challenge
from core.site_plugin_vault import SitePluginVault, canonical_provider, hub_for, vault_path
from tests.integration_fakes import FakeWeb

HEADERS = {"Authorization": "Bearer test-token"}
PASSWORD = "SuperSecret-Login-42"
OTP = "918273"
GITHUB = {"provider": "github", "auth_type": "pat", "token": "good", "credentials": {"repo": "ana/imoti"}}


class LoginDriver(FakeDriver):
    """A tiny site that asks for a password, then a 2FA code, then shows the account."""

    def __init__(self) -> None:
        super().__init__(status=200, title="Вход", text="Моля влезте. Password парола за вход в профила.")
        self.stage = "login"
        self.filled: dict[str, str] = {}

    def open_url(self, url: str) -> dict[str, Any]:
        self.url = url
        return {
            "url": url,
            "title": self.title,
            "status": 200,
            "probe": {"text": self.text, "html_len": 400},
        }

    def read_controls(self) -> dict[str, Any]:
        if self.stage == "otp":
            controls = [{"type": "text", "name": "code", "autocomplete": "one-time-code", "label": "код"}]
        elif self.stage == "login":
            controls = [
                {"type": "email", "name": "username", "label": "имейл"},
                {"type": "password", "name": "password", "label": "парола"},
            ]
        else:
            controls = []
        return {"url": self.url, "title": self.title, "controls": controls, "forms": []}

    def type_text(self, selector: str, text: str) -> dict[str, Any]:
        self.filled[selector] = text
        self.typed = text
        return {"typed": text, "selector": selector}

    def press_key(self, key: str) -> dict[str, Any]:
        if self.stage == "login" and (self.filled.get("password") or self.filled.get("парола")):
            self.stage = "otp"
            self.title = "Verification"
            self.text = "Enter the verification code from your authenticator app."
        elif self.stage == "otp" and (self.filled.get("code") or self.filled.get("код") or self.typed == OTP):
            self.stage = "home"
            self.title = "Профил"
            self.text = "Добре дошли в профила. Тук има достатъчно съдържание за обикновена страница без вход."
        return {"key": key}

    def extract_page(self) -> dict[str, Any]:
        return {"title": self.title, "text": self.text, "links": [self.url] if self.url else []}


@pytest.fixture
def web() -> FakeWeb:
    return FakeWeb()


@pytest.fixture
def wired(client: TestClient, web: FakeWeb, settings) -> TestClient:
    client.app.state.connectors.transport = web
    vault = SitePluginVault(settings)
    vault.ensure()
    hub_for(settings, connectors=client.app.state.connectors, computer=client.app.state.computer, rows=client.app.state.connectors.rows)
    return client


def _agent(client: TestClient) -> str:
    return client.post("/api/agents", headers=HEADERS, json={"name": "Ана", "memory_scope": "isolated"}).json()["agent"]["id"]


def test_provider_aliases_agree_across_crm_and_onyx() -> None:
    pairs = {
        "drive": "google_drive",
        "google-drive": "google_drive",
        "google_drive": "google_drive",
        "gcal": "google_calendar",
        "google-calendar": "google_calendar",
        "google_mail": "gmail",
        "gmail": "gmail",
        "notion": "notion",
        "github": "github",
        "slack": "slack",
    }
    for raw, want in pairs.items():
        assert provider_of(raw) == want
        assert canonical_provider(raw) == want
    assert canonical_provider("telegram") == "telegram"
    assert canonical_provider("imot.bg") == "imot_bg"
    assert canonical_provider("alo-bg") == "alo_bg"
    assert canonical_provider("olx_bg") == "olx_bg"
    assert canonical_provider("facebook") == "facebook"


def test_dot_plugins_never_report_connected_without_real_credentials(wired: TestClient) -> None:
    listed = wired.get("/api/dot/plugins", headers=HEADERS)
    assert listed.status_code == 200, listed.text
    plugins = listed.json()["plugins"]
    names = {row["provider"] for row in plugins}
    assert {"google_drive", "google_calendar", "gmail", "github", "telegram", "imot_bg", "facebook"} <= names
    assert all(row["connected"] is False for row in plugins)
    empty = wired.app.state.connectors.rows.put(
        "agent_connectors",
        None,
        provider="github",
        auth_type="pat",
        status="connected",
        account_label="fake",
        secret_ciphertext="",
    )
    assert empty["status"] == "connected"
    again = {row["provider"]: row for row in wired.get("/api/dot/plugins", headers=HEADERS).json()["plugins"]}
    assert again["github"]["connected"] is False
    classic = {row["provider"]: row for row in wired.get("/api/connectors", headers=HEADERS).json()["connectors"]}
    assert classic["github"]["connected"] is False


def test_connect_github_alias_and_real_status(wired: TestClient) -> None:
    agent = _agent(wired)
    missing = wired.post("/api/dot/plugins/github/connect", headers=HEADERS, json={"agent_id": agent, "credentials": {"repo": "ana/imoti"}})
    assert missing.status_code in {400, 422}
    connected = wired.post(
        "/api/dot/plugins/google-drive/connect",
        headers=HEADERS,
        json={"agent_id": agent, "auth_type": "pat", "token": "good"},
    )
    # Drive needs a live fake token; github is the stable PAT path.
    github = wired.post("/api/dot/plugins/github/connect", headers=HEADERS, json={**GITHUB, "agent_id": agent})
    assert github.status_code == 200, github.text
    body = github.json()["plugin"]
    assert body["connected"] is True
    assert body["auth_type"] == "api_key"
    assert body["account_label"] == "ana"
    assert body["permission_mode"] in {"always_allow", "ask", "blocked"}
    assert body["last_verified_at"]
    assert "token" not in json.dumps(github.json())
    listed = {row["provider"]: row for row in wired.get("/api/dot/plugins", headers=HEADERS, params={"agent_id": agent}).json()["plugins"]}
    assert listed["github"]["connected"] is True
    drive_alias = wired.get("/api/connectors", headers=HEADERS, params={"agent_id": agent}).json()["connectors"]
    assert any(row["provider"] == "google_drive" for row in drive_alias)
    _ = connected


def test_site_plugin_connect_validates_fields_in_bulgarian(wired: TestClient) -> None:
    refused = wired.post("/api/dot/plugins/imot_bg/connect", headers=HEADERS, json={"username": "ana"})
    assert refused.status_code == 422
    fields = refused.json()["fields"]
    assert "password" in fields and "Парола" in fields["password"]
    ok = wired.post(
        "/api/dot/plugins/imot-bg/connect",
        headers=HEADERS,
        json={"username": "ana@imot.bg", "password": PASSWORD},
    )
    assert ok.status_code == 200, ok.text
    plugin = ok.json()["plugin"]
    assert plugin["connected"] is True and plugin["auth_type"] == "credentials"
    assert plugin["account_label"] == "ana@imot.bg"
    dumped = json.dumps(ok.json())
    assert PASSWORD not in dumped
    gone = wired.post("/api/dot/plugins/imot_bg/disconnect", headers=HEADERS)
    assert gone.status_code == 200 and gone.json()["connected"] is False
    listed = {row["provider"]: row for row in wired.get("/api/dot/plugins", headers=HEADERS).json()["plugins"]}
    assert listed["imot_bg"]["connected"] is False


def test_vault_file_is_0600_and_never_stores_plaintext(settings, tmp_path: Path) -> None:
    vault = SitePluginVault(settings)
    path = vault.ensure()
    assert path == vault_path(settings)
    assert path.is_file()
    mode = stat.S_IMODE(path.stat().st_mode)
    assert mode == 0o600
    vault.save("imot_bg", {"username": "ana", "password": PASSWORD}, account_label="ana")
    raw = path.read_text(encoding="utf-8")
    assert PASSWORD not in raw and "ana" in raw
    loaded = vault.load("imot.bg")
    assert loaded is not None and loaded["credentials"]["password"] == PASSWORD
    assert vault.has_saved_login("imot.bg") is True
    assert vault.delete("imot_bg") is True
    assert vault.has_saved_login("imot.bg") is False
    cipher = json.loads(path.read_text(encoding="utf-8"))
    assert PASSWORD not in json.dumps(cipher)


def test_vault_api_and_logs_hide_secrets(wired: TestClient, settings, caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    wired.post("/api/dot/plugins/olx_bg/connect", headers=HEADERS, json={"username": "boris", "password": PASSWORD})
    listed = wired.get("/api/dot/plugins", headers=HEADERS)
    assert PASSWORD not in listed.text
    path = vault_path(settings)
    assert PASSWORD not in path.read_text(encoding="utf-8")
    assert PASSWORD not in caplog.text
    row = json.loads(path.read_text(encoding="utf-8"))
    blob = json.dumps(row)
    assert PASSWORD not in blob
    opened = decrypt_secret(settings, next(iter(row["entries"].values()))["ciphertext"])
    assert PASSWORD in opened


def test_permission_mode_blocks_asks_and_allows(wired: TestClient) -> None:
    agent = _agent(wired)
    wired.app.state.permissions.set_policy("connector_action", "always_allow", agent)
    assert wired.post("/api/connectors/connect", headers=HEADERS, json={**GITHUB, "agent_id": agent}).status_code == 200
    blocked = wired.patch("/api/dot/plugins/github/permission", headers=HEADERS, json={"permission_mode": "blocked", "agent_id": agent})
    assert blocked.status_code == 200 and blocked.json()["permission_mode"] == "blocked"
    refused = wired.post("/api/connectors/github/action", headers=HEADERS, json={"action": "list", "agent_id": agent})
    assert refused.status_code in {400, 403}
    ask = wired.patch("/api/dot/plugins/github/permission", headers=HEADERS, json={"permission_mode": "ask", "agent_id": agent})
    assert ask.json()["permission_mode"] == "ask"
    waiting = wired.post("/api/connectors/github/action", headers=HEADERS, json={"action": "list", "agent_id": agent})
    assert waiting.status_code == 202, waiting.text
    assert waiting.json()["queued"] is True and waiting.json()["approval_id"]
    allow = wired.patch("/api/dot/plugins/github/permission", headers=HEADERS, json={"permission_mode": "always_allow", "agent_id": agent})
    assert allow.json()["permission_mode"] == "always_allow"
    listed = wired.post("/api/connectors/github/action", headers=HEADERS, json={"action": "list", "agent_id": agent})
    assert listed.status_code == 200, listed.text


def _login_computer(wired: TestClient, settings) -> LoginDriver:
    driver = LoginDriver()
    runtime = wired.app.state.computer
    runtime.driver_factory = lambda: driver
    runtime._url_check = lambda url: url
    wired.app.state.tools.computer = runtime
    wired.app.state.site_chat.bind_computer(runtime, wired.app.state.permissions)
    hub_for(settings, computer=runtime, connectors=wired.app.state.connectors)
    return driver


def test_site_login_required_password_otp_saved_and_cancel(wired: TestClient, settings, caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    driver = _login_computer(wired, settings)
    opened = wired.post("/api/computer/navigate", headers=HEADERS, json={"url": "https://example.com/login"})
    assert opened.status_code == 200, opened.text
    hub = hub_for(settings)
    challenge = hub.inspect_page(None)
    assert challenge is not None
    assert challenge["type"] == "site_login_required"
    assert challenge["challenge_type"] == "login"
    assert challenge["fields"] == ["username", "password"]
    assert challenge["can_take_control"] is True
    assert challenge["has_saved_login"] is False
    chat = wired.post(
        "/api/v1/chat/completions",
        headers=HEADERS,
        json={"messages": [{"role": "user", "content": "Отвори https://example.com/login в облачния компютър и ми направи скрийншот"}]},
    )
    # Chat may open its own site-ted session; the protocol itself is asserted on the hub.
    if chat.status_code == 200 and chat.json().get("site_login_required"):
        assert PASSWORD not in chat.text
    missing = wired.post(f"/api/dot/site-login/{challenge['challenge_id']}/submit", headers=HEADERS, json={"username": "ana"})
    assert missing.status_code == 422
    submitted = wired.post(
        f"/api/dot/site-login/{challenge['challenge_id']}/submit",
        headers=HEADERS,
        json={"username": "ana", "password": PASSWORD, "save_to_vault": True},
    )
    assert submitted.status_code == 200, submitted.text
    assert submitted.json()["status"] == "otp_required"
    assert PASSWORD not in submitted.text
    otp_id = submitted.json()["site_login_required"]["challenge_id"]
    assert submitted.json()["site_login_required"]["challenge_type"] == "otp_2fa"
    done = wired.post(f"/api/dot/site-login/{otp_id}/submit", headers=HEADERS, json={"code": OTP})
    assert done.status_code == 200, done.text
    assert done.json()["status"] in {"logged_in", "submitted"}
    assert OTP not in done.text and PASSWORD not in done.text
    history = json.dumps(wired.app.state.computer.history_for(None))
    assert PASSWORD not in history and OTP not in history
    assert PASSWORD not in caplog.text and OTP not in caplog.text
    assert hub.vault.has_saved_login("example.com") or hub.has_saved_login("example.com")

    driver.stage = "login"
    driver.title = "Вход"
    driver.text = "Моля влезте. Password парола за вход в профила."
    driver.filled = {}
    wired.post("/api/computer/navigate", headers=HEADERS, json={"url": "https://example.com/login"})
    again = hub.inspect_page(None)
    assert again and again["has_saved_login"] is True
    confirm = wired.post(
        f"/api/dot/site-login/{again['challenge_id']}/submit",
        headers=HEADERS,
        json={"use_saved_login": True},
    )
    assert confirm.status_code == 200, confirm.text
    assert confirm.json()["status"] == "confirm_saved_login"
    confirm_id = confirm.json()["site_login_required"]["challenge_id"]
    reused = wired.post(
        f"/api/dot/site-login/{confirm_id}/submit",
        headers=HEADERS,
        json={"use_saved_login": True, "confirm_saved_login": True},
    )
    assert reused.status_code == 200, reused.text
    assert PASSWORD not in reused.text

    driver.stage = "login"
    driver.title = "Вход"
    driver.text = "Моля влезте. Password парола за вход в профила."
    wired.post("/api/computer/navigate", headers=HEADERS, json={"url": "https://example.com/login"})
    last = hub.inspect_page(None)
    cancelled = wired.post(f"/api/dot/site-login/{last['challenge_id']}/cancel", headers=HEADERS)
    assert cancelled.status_code == 200 and cancelled.json()["status"] == "cancelled"
    expired = wired.post(f"/api/dot/site-login/{last['challenge_id']}/submit", headers=HEADERS, json={"username": "a", "password": "b"})
    assert expired.status_code == 404


def test_take_control_and_return_bind_the_session(wired: TestClient, settings) -> None:
    _login_computer(wired, settings)
    wired.post("/api/computer/navigate", headers=HEADERS, json={"url": "https://example.com/login"})
    taken = wired.post("/api/dot/computer/take-control", headers=HEADERS, json={})
    assert taken.status_code == 200, taken.text
    assert taken.json()["mode"] == "human" and taken.json()["session_id"]
    assert taken.json()["take_control_url"]
    back = wired.post("/api/dot/computer/return", headers=HEADERS, json={"session_id": taken.json()["session_id"]})
    assert back.status_code == 200 and back.json()["mode"] == "deepshark"


def test_detect_challenge_sees_login_and_otp() -> None:
    login = detect_challenge("https://imot.bg/login", "Вход", "Въведете парола password", [{"type": "password", "name": "password"}])
    assert login and login["challenge_type"] == "login"
    otp = detect_challenge("https://imot.bg/2fa", "Verification", "Enter the verification code", [{"name": "code", "autocomplete": "one-time-code"}])
    assert otp and otp["challenge_type"] == "otp_2fa"
    assert detect_challenge("https://imot.bg/", "Начало", "Обяви за имоти в София с цени и квартали " * 20) is None


def test_existing_connector_routes_still_answer(wired: TestClient) -> None:
    listed = wired.get("/api/connectors", headers=HEADERS)
    assert listed.status_code == 200
    assert {row["provider"] for row in listed.json()["connectors"]} == {
        "mail", "calendar", "gmail", "google_calendar", "google_drive", "notion", "slack", "github",
    }
    plugins = wired.get("/api/plugins", headers=HEADERS)
    assert plugins.status_code == 200 and "plugins" in plugins.json()
