"""#64 Native app connectors. Tokens stay Fernet-encrypted; HTTP is mockable and SSRF-guarded."""

from __future__ import annotations

import json
import sqlite3
import threading
from collections.abc import Callable
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlencode

import httpx

from core.config import Settings
from core.crypto import decrypt_secret, encrypt_secret, fingerprint, redact_mapping
from core.tools.ssrf import SSRFError, assert_safe_url

PROVIDERS = ("gmail", "google_calendar", "google_drive", "notion", "slack", "github")
AUTH_TYPES = ("pat", "oauth2", "imap")
SCHEMA = """
CREATE TABLE IF NOT EXISTS connectors (
    provider TEXT PRIMARY KEY,
    agent_id TEXT,
    auth_type TEXT NOT NULL,
    status TEXT NOT NULL,
    account_label TEXT,
    secret_ciphertext TEXT NOT NULL,
    secret_fingerprint TEXT,
    last_health TEXT,
    last_error TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
"""

CATALOG = {
    "gmail": {
        "provider": "gmail",
        "name": "Gmail",
        "auth_types": ["pat", "oauth2", "imap"],
        "health_url": "https://gmail.googleapis.com/gmail/v1/users/me/profile",
        "resource": "messages",
    },
    "google_calendar": {
        "provider": "google_calendar",
        "name": "Google Calendar",
        "auth_types": ["pat", "oauth2"],
        "health_url": "https://www.googleapis.com/calendar/v3/users/me/calendarList",
        "resource": "events",
    },
    "google_drive": {
        "provider": "google_drive",
        "name": "Google Drive",
        "auth_types": ["pat", "oauth2"],
        "health_url": "https://www.googleapis.com/drive/v3/about?fields=user",
        "resource": "files",
    },
    "notion": {
        "provider": "notion",
        "name": "Notion",
        "auth_types": ["pat", "oauth2"],
        "health_url": "https://api.notion.com/v1/users/me",
        "resource": "pages",
    },
    "slack": {
        "provider": "slack",
        "name": "Slack",
        "auth_types": ["pat", "oauth2"],
        "health_url": "https://slack.com/api/auth.test",
        "resource": "messages",
    },
    "github": {
        "provider": "github",
        "name": "GitHub",
        "auth_types": ["pat", "oauth2"],
        "health_url": "https://api.github.com/user",
        "resource": "issues",
    },
}


class ConnectorError(ValueError):
    pass


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


class HttpTransport:
    def request(
        self,
        method: str,
        url: str,
        headers: dict[str, str] | None = None,
        json_body: Any = None,
        params: dict[str, Any] | None = None,
        timeout: int = 20,
    ) -> dict[str, Any]:
        try:
            assert_safe_url(url)
        except SSRFError as exc:
            raise ConnectorError(str(exc)) from exc
        with httpx.Client(timeout=timeout, follow_redirects=False) as client:
            response = client.request(method, url, headers=headers, json=json_body, params=params)
            payload: Any
            try:
                payload = response.json()
            except ValueError:
                payload = {"text": response.text[:2000]}
            return {"status": response.status_code, "ok": response.is_success, "data": payload}


class MockTransport:
    """Deterministic offline transport for tests. handler(method, url, headers, json, params) -> dict."""

    def __init__(self, handler: Callable[..., dict[str, Any]]) -> None:
        self.handler = handler
        self.calls: list[dict[str, Any]] = []

    def request(
        self,
        method: str,
        url: str,
        headers: dict[str, str] | None = None,
        json_body: Any = None,
        params: dict[str, Any] | None = None,
        timeout: int = 20,
    ) -> dict[str, Any]:
        self.calls.append({"method": method, "url": url, "headers": headers or {}, "json": json_body, "params": params})
        result = self.handler(method, url, headers or {}, json_body, params)
        if "status" not in result:
            result = {"status": 200, "ok": True, "data": result}
        return result


class ConnectorStore:
    def __init__(
        self,
        settings: Settings,
        workspace_for: Callable[[str | None], Any],
        transport: Any | None = None,
    ) -> None:
        self.settings = settings
        self.workspace_for = workspace_for
        self.transport = transport or HttpTransport()
        self._lock = threading.Lock()

    def _db(self, agent_id: str | None) -> sqlite3.Connection:
        root = self.workspace_for(agent_id)
        root.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(root / "integrations.sqlite")
        conn.row_factory = sqlite3.Row
        conn.executescript(SCHEMA)
        return conn

    def catalog(self) -> list[dict[str, Any]]:
        return [dict(item) for item in CATALOG.values()]

    def list_connectors(self, agent_id: str | None) -> list[dict[str, Any]]:
        with self._db(agent_id) as conn:
            rows = conn.execute("SELECT * FROM connectors ORDER BY provider").fetchall()
        found = {row["provider"]: self._public(dict(row)) for row in rows}
        out = []
        for provider in PROVIDERS:
            if provider in found:
                out.append(found[provider])
            else:
                meta = CATALOG[provider]
                out.append(
                    {
                        "provider": provider,
                        "name": meta["name"],
                        "status": "disconnected",
                        "auth_type": None,
                        "account_label": None,
                        "connected": False,
                        "has_secret": False,
                    }
                )
        return out

    def connect(
        self,
        agent_id: str | None,
        provider: str,
        auth_type: str = "pat",
        credentials: dict[str, Any] | None = None,
        account_label: str | None = None,
    ) -> dict[str, Any]:
        provider = _provider(provider)
        auth_type = (auth_type or "pat").strip().lower()
        if auth_type not in AUTH_TYPES:
            raise ConnectorError("непознат вид удостоверяване")
        creds = dict(credentials or {})
        secret = _extract_secret(creds)
        if not secret:
            raise ConnectorError("липсва токен или OAuth тайна")
        blob = json.dumps(creds, ensure_ascii=False)
        cipher = encrypt_secret(self.settings, blob)
        now = _now()
        with self._lock, self._db(agent_id) as conn:
            conn.execute(
                """
                INSERT INTO connectors (provider, agent_id, auth_type, status, account_label, secret_ciphertext,
                    secret_fingerprint, last_health, last_error, created_at, updated_at)
                VALUES (?, ?, ?, 'connected', ?, ?, ?, NULL, NULL, ?, ?)
                ON CONFLICT(provider) DO UPDATE SET
                    auth_type = excluded.auth_type,
                    status = 'connected',
                    account_label = excluded.account_label,
                    secret_ciphertext = excluded.secret_ciphertext,
                    secret_fingerprint = excluded.secret_fingerprint,
                    updated_at = excluded.updated_at
                """,
                (
                    provider,
                    str(agent_id) if agent_id else None,
                    auth_type,
                    account_label or creds.get("account") or creds.get("email"),
                    cipher,
                    fingerprint(secret),
                    now,
                    now,
                ),
            )
            conn.commit()
        return self.get_public(agent_id, provider)

    def disconnect(self, agent_id: str | None, provider: str) -> dict[str, Any]:
        provider = _provider(provider)
        with self._lock, self._db(agent_id) as conn:
            conn.execute("DELETE FROM connectors WHERE provider = ?", (provider,))
            conn.commit()
        return {"ok": True, "provider": provider, "status": "disconnected"}

    def get_public(self, agent_id: str | None, provider: str) -> dict[str, Any]:
        row = self._row(agent_id, provider)
        if not row:
            raise ConnectorError("конекторът не е свързан")
        return self._public(row)

    def test(self, agent_id: str | None, provider: str) -> dict[str, Any]:
        adapter = self.adapter(agent_id, provider)
        try:
            health = adapter.health()
            status = "connected" if health.get("ok") else "error"
            error = None if health.get("ok") else str(health.get("error") or "health failed")
        except Exception as exc:
            health = {"ok": False, "error": str(exc)}
            status = "error"
            error = str(exc)
        with self._lock, self._db(agent_id) as conn:
            conn.execute(
                "UPDATE connectors SET status = ?, last_health = ?, last_error = ?, updated_at = ? WHERE provider = ?",
                (status, _now(), error, _now(), _provider(provider)),
            )
            conn.commit()
        public = self.get_public(agent_id, provider)
        public["health"] = health
        return public

    def action(self, agent_id: str | None, provider: str, action: str, arguments: dict[str, Any] | None = None) -> dict[str, Any]:
        adapter = self.adapter(agent_id, provider)
        args = arguments if isinstance(arguments, dict) else {}
        result = adapter.run(action or "list", args)
        return {"ok": True, "provider": _provider(provider), "action": action, "result": redact_mapping(result) if isinstance(result, dict) else result}

    def adapter(self, agent_id: str | None, provider: str) -> "BaseAdapter":
        provider = _provider(provider)
        row = self._row(agent_id, provider)
        if not row:
            raise ConnectorError("конекторът не е свързан")
        creds = json.loads(decrypt_secret(self.settings, row["secret_ciphertext"]))
        cls = ADAPTERS[provider]
        return cls(self.transport, creds, row.get("auth_type") or "pat")

    def dispatch(self, args: dict[str, Any], agent_id: str | None) -> dict[str, Any]:
        action = str(args.get("action") or "list")
        if action == "list":
            return {"connectors": self.list_connectors(agent_id), "catalog": self.catalog()}
        provider = str(args.get("provider") or "")
        if action == "connect":
            return self.connect(
                agent_id,
                provider,
                str(args.get("auth_type") or "pat"),
                args.get("credentials") if isinstance(args.get("credentials"), dict) else {"token": args.get("token")},
                args.get("account_label"),
            )
        if action == "disconnect":
            return self.disconnect(agent_id, provider)
        if action == "test":
            return self.test(agent_id, provider)
        return self.action(agent_id, provider, action, args.get("arguments") if isinstance(args.get("arguments"), dict) else args)

    def _row(self, agent_id: str | None, provider: str) -> dict[str, Any] | None:
        with self._db(agent_id) as conn:
            row = conn.execute("SELECT * FROM connectors WHERE provider = ?", (_provider(provider),)).fetchone()
        if not row:
            return None
        data = dict(row)
        if agent_id and data.get("agent_id") and str(data["agent_id"]) != str(agent_id):
            return None
        return data

    def _public(self, row: dict[str, Any]) -> dict[str, Any]:
        meta = CATALOG.get(row["provider"], {})
        return {
            "provider": row["provider"],
            "name": meta.get("name") or row["provider"],
            "auth_type": row.get("auth_type"),
            "status": row.get("status"),
            "account_label": row.get("account_label"),
            "connected": row.get("status") == "connected",
            "has_secret": bool(row.get("secret_ciphertext")),
            "secret_fingerprint": row.get("secret_fingerprint"),
            "last_health": row.get("last_health"),
            "last_error": row.get("last_error"),
            "updated_at": row.get("updated_at"),
        }


def _provider(value: str) -> str:
    provider = (value or "").strip().lower().replace("-", "_")
    aliases = {"calendar": "google_calendar", "drive": "google_drive", "gcal": "google_calendar"}
    provider = aliases.get(provider, provider)
    if provider not in PROVIDERS:
        raise ConnectorError("непознат конектор")
    return provider


def _extract_secret(creds: dict[str, Any]) -> str:
    for key in ("token", "access_token", "pat", "api_key", "password", "refresh_token", "client_secret"):
        value = creds.get(key)
        if value:
            return str(value)
    return ""


class BaseAdapter:
    provider = ""

    def __init__(self, transport: Any, credentials: dict[str, Any], auth_type: str) -> None:
        self.transport = transport
        self.credentials = credentials
        self.auth_type = auth_type

    def token(self) -> str:
        return _extract_secret(self.credentials)

    def headers(self) -> dict[str, str]:
        token = self.token()
        headers = {"Accept": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        return headers

    def request(self, method: str, url: str, json_body: Any = None, params: dict[str, Any] | None = None) -> dict[str, Any]:
        result = self.transport.request(method, url, headers=self.headers(), json_body=json_body, params=params)
        if not result.get("ok", True) and int(result.get("status") or 0) >= 400:
            raise ConnectorError(f"{self.provider} върна {result.get('status')}")
        data = result.get("data")
        return data if isinstance(data, dict) else {"items": data}

    def health(self) -> dict[str, Any]:
        raise NotImplementedError

    def list_items(self) -> list[dict[str, Any]]:
        raise NotImplementedError

    def upsert_item(self, item: dict[str, Any]) -> dict[str, Any]:
        raise NotImplementedError

    def run(self, action: str, arguments: dict[str, Any]) -> dict[str, Any]:
        if action in {"health", "test"}:
            return self.health()
        if action in {"list", "list_items"}:
            return {"items": self.list_items()}
        if action in {"upsert", "create", "update"}:
            return self.upsert_item(arguments)
        raise ConnectorError(f"непознато действие: {action}")


class GmailAdapter(BaseAdapter):
    provider = "gmail"

    def health(self) -> dict[str, Any]:
        if self.auth_type == "imap":
            host = str(self.credentials.get("imap_host") or "imap.gmail.com")
            if host not in {"imap.gmail.com", "imap.googlemail.com"}:
                raise ConnectorError("IMAP е позволен само към Gmail")
            return {"ok": True, "mode": "imap", "host": host, "user": self.credentials.get("email") or self.credentials.get("account")}
        data = self.request("GET", CATALOG["gmail"]["health_url"])
        return {"ok": True, "email": data.get("emailAddress") or data.get("email"), "mode": "rest"}

    def list_items(self) -> list[dict[str, Any]]:
        data = self.request("GET", "https://gmail.googleapis.com/gmail/v1/users/me/messages", params={"maxResults": 20})
        items = []
        for row in data.get("messages") or data.get("items") or []:
            items.append(
                {
                    "id": str(row.get("id") or ""),
                    "title": str(row.get("snippet") or row.get("title") or row.get("id") or ""),
                    "body": str(row.get("snippet") or row.get("body") or ""),
                    "updated_at": str(row.get("internalDate") or row.get("updated_at") or ""),
                    "kind": "mail",
                }
            )
        return items

    def upsert_item(self, item: dict[str, Any]) -> dict[str, Any]:
        payload = {"raw": item.get("raw"), "snippet": item.get("body") or item.get("title")}
        data = self.request("POST", "https://gmail.googleapis.com/gmail/v1/users/me/messages", json_body=payload)
        return {"id": data.get("id"), "ok": True}


class CalendarAdapter(BaseAdapter):
    provider = "google_calendar"

    def health(self) -> dict[str, Any]:
        data = self.request("GET", CATALOG["google_calendar"]["health_url"])
        return {"ok": True, "calendars": len(data.get("items") or data.get("calendars") or [])}

    def list_items(self) -> list[dict[str, Any]]:
        data = self.request("GET", "https://www.googleapis.com/calendar/v3/calendars/primary/events")
        items = []
        for row in data.get("items") or []:
            start = row.get("start") or {}
            items.append(
                {
                    "id": str(row.get("id") or ""),
                    "title": str(row.get("summary") or ""),
                    "body": str(row.get("description") or ""),
                    "updated_at": str(row.get("updated") or start.get("dateTime") or start.get("date") or ""),
                    "kind": "event",
                }
            )
        return items

    def upsert_item(self, item: dict[str, Any]) -> dict[str, Any]:
        payload = {"summary": item.get("title"), "description": item.get("body")}
        event_id = item.get("id")
        if event_id:
            data = self.request(
                "PATCH",
                f"https://www.googleapis.com/calendar/v3/calendars/primary/events/{event_id}",
                json_body=payload,
            )
        else:
            data = self.request("POST", "https://www.googleapis.com/calendar/v3/calendars/primary/events", json_body=payload)
        return {"id": data.get("id"), "ok": True}


class DriveAdapter(BaseAdapter):
    provider = "google_drive"

    def health(self) -> dict[str, Any]:
        data = self.request("GET", "https://www.googleapis.com/drive/v3/about?fields=user")
        user = data.get("user") or {}
        return {"ok": True, "user": user.get("emailAddress") or user.get("displayName")}

    def list_items(self) -> list[dict[str, Any]]:
        data = self.request("GET", "https://www.googleapis.com/drive/v3/files", params={"pageSize": 20})
        items = []
        for row in data.get("files") or data.get("items") or []:
            items.append(
                {
                    "id": str(row.get("id") or ""),
                    "title": str(row.get("name") or row.get("title") or ""),
                    "body": str(row.get("description") or ""),
                    "updated_at": str(row.get("modifiedTime") or row.get("updated_at") or ""),
                    "kind": "file",
                }
            )
        return items

    def upsert_item(self, item: dict[str, Any]) -> dict[str, Any]:
        payload = {"name": item.get("title"), "description": item.get("body")}
        data = self.request("POST", "https://www.googleapis.com/drive/v3/files", json_body=payload)
        return {"id": data.get("id"), "ok": True}


class NotionAdapter(BaseAdapter):
    provider = "notion"

    def headers(self) -> dict[str, str]:
        headers = super().headers()
        headers["Notion-Version"] = "2022-06-28"
        return headers

    def health(self) -> dict[str, Any]:
        data = self.request("GET", CATALOG["notion"]["health_url"])
        return {"ok": True, "user": (data.get("name") or data.get("id"))}

    def list_items(self) -> list[dict[str, Any]]:
        data = self.request("POST", "https://api.notion.com/v1/search", json_body={"page_size": 20})
        items = []
        for row in data.get("results") or data.get("items") or []:
            title = _notion_title(row)
            items.append(
                {
                    "id": str(row.get("id") or ""),
                    "title": title,
                    "body": title,
                    "updated_at": str(row.get("last_edited_time") or ""),
                    "kind": "page",
                }
            )
        return items

    def upsert_item(self, item: dict[str, Any]) -> dict[str, Any]:
        parent = item.get("parent") or self.credentials.get("parent_page") or self.credentials.get("database_id")
        payload = {
            "parent": {"page_id": parent} if parent else {"page_id": "local"},
            "properties": {"title": {"title": [{"text": {"content": str(item.get("title") or "Onyx")}}]}},
        }
        data = self.request("POST", "https://api.notion.com/v1/pages", json_body=payload)
        return {"id": data.get("id"), "ok": True}


class SlackAdapter(BaseAdapter):
    provider = "slack"

    def health(self) -> dict[str, Any]:
        data = self.request("POST", CATALOG["slack"]["health_url"])
        if data.get("ok") is False:
            raise ConnectorError(str(data.get("error") or "slack health"))
        return {"ok": True, "team": data.get("team"), "user": data.get("user")}

    def list_items(self) -> list[dict[str, Any]]:
        channel = str(self.credentials.get("channel") or "general")
        data = self.request("GET", "https://slack.com/api/conversations.history", params={"channel": channel, "limit": 20})
        items = []
        for row in data.get("messages") or data.get("items") or []:
            items.append(
                {
                    "id": str(row.get("ts") or row.get("id") or ""),
                    "title": str(row.get("text") or "")[:80],
                    "body": str(row.get("text") or ""),
                    "updated_at": str(row.get("ts") or ""),
                    "kind": "message",
                }
            )
        return items

    def upsert_item(self, item: dict[str, Any]) -> dict[str, Any]:
        payload = {"channel": item.get("channel") or self.credentials.get("channel") or "general", "text": item.get("body") or item.get("title")}
        data = self.request("POST", "https://slack.com/api/chat.postMessage", json_body=payload)
        return {"id": data.get("ts"), "ok": True}


class GitHubAdapter(BaseAdapter):
    provider = "github"

    def headers(self) -> dict[str, str]:
        headers = super().headers()
        headers["Accept"] = "application/vnd.github+json"
        headers["X-GitHub-Api-Version"] = "2022-11-28"
        return headers

    def health(self) -> dict[str, Any]:
        data = self.request("GET", CATALOG["github"]["health_url"])
        return {"ok": True, "login": data.get("login")}

    def list_items(self) -> list[dict[str, Any]]:
        repo = str(self.credentials.get("repo") or "")
        if repo:
            url = f"https://api.github.com/repos/{repo}/issues"
        else:
            url = "https://api.github.com/user/issues"
        data = self.request("GET", url)
        rows = data.get("items") if isinstance(data.get("items"), list) else data if isinstance(data, list) else data.get("issues") or []
        if isinstance(data, dict) and not rows:
            # GitHub returns a bare list; MockTransport wraps lists as {"items": ...} only if we stored dict.
            rows = data.get("data") if isinstance(data.get("data"), list) else []
        items = []
        for row in rows:
            if not isinstance(row, dict):
                continue
            items.append(
                {
                    "id": str(row.get("id") or row.get("number") or ""),
                    "title": str(row.get("title") or ""),
                    "body": str(row.get("body") or ""),
                    "updated_at": str(row.get("updated_at") or ""),
                    "kind": "issue",
                }
            )
        return items

    def upsert_item(self, item: dict[str, Any]) -> dict[str, Any]:
        repo = str(item.get("repo") or self.credentials.get("repo") or "")
        if not repo:
            raise ConnectorError("GitHub изисква repo във форма owner/name")
        payload = {"title": item.get("title"), "body": item.get("body")}
        data = self.request("POST", f"https://api.github.com/repos/{repo}/issues", json_body=payload)
        return {"id": data.get("id") or data.get("number"), "ok": True}


ADAPTERS = {
    "gmail": GmailAdapter,
    "google_calendar": CalendarAdapter,
    "google_drive": DriveAdapter,
    "notion": NotionAdapter,
    "slack": SlackAdapter,
    "github": GitHubAdapter,
}


def _notion_title(row: dict[str, Any]) -> str:
    props = row.get("properties") or {}
    for value in props.values():
        if isinstance(value, dict) and value.get("type") == "title":
            bits = value.get("title") or []
            return "".join(str((bit.get("plain_text") or (bit.get("text") or {}).get("content") or "")) for bit in bits)
    return str(row.get("title") or row.get("id") or "")


def oauth_authorize_url(provider: str, client_id: str, redirect_uri: str, state: str) -> str:
    provider = _provider(provider)
    scopes = {
        "gmail": "https://www.googleapis.com/auth/gmail.modify",
        "google_calendar": "https://www.googleapis.com/auth/calendar",
        "google_drive": "https://www.googleapis.com/auth/drive",
        "notion": "",
        "slack": "channels:history chat:write",
        "github": "repo read:user",
    }
    bases = {
        "gmail": "https://accounts.google.com/o/oauth2/v2/auth",
        "google_calendar": "https://accounts.google.com/o/oauth2/v2/auth",
        "google_drive": "https://accounts.google.com/o/oauth2/v2/auth",
        "notion": "https://api.notion.com/v1/oauth/authorize",
        "slack": "https://slack.com/oauth/v2/authorize",
        "github": "https://github.com/login/oauth/authorize",
    }
    query = urlencode(
        {
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "state": state,
            "scope": scopes[provider],
        }
    )
    url = f"{bases[provider]}?{query}"
    assert_safe_url(bases[provider])
    return url
