"""Encrypted site-plugin vault and the DeepShark DOT plugin / site-login API.

Credentials live only as Fernet ciphertext in a 0600 file. Chat, logs and API answers never see them.
"""

from __future__ import annotations

import json
import logging
import os
import secrets
import tempfile
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from fastapi import APIRouter, Header, HTTPException, Request
from fastapi.responses import JSONResponse

from core.computer.site import site_of
from core.connector_base import ConnectorError
from core.connectors import ADAPTERS, CATALOG, ConnectorStore, name_of, provider_of
from core.crypto import CryptoError, decrypt_secret, encrypt_secret
from core.site_login import detect_challenge, domain_of, field_selector, public_challenge

log = logging.getLogger("onyx.plugins")

PERMISSIONS = ("always_allow", "ask", "blocked")
AUTH_PUBLIC = {
    "oauth2": "oauth",
    "oauth": "oauth",
    "pat": "api_key",
    "api_key": "api_key",
    "password": "credentials",
    "imap": "credentials",
    "ics": "credentials",
    "credentials": "credentials",
    "browser_session": "browser_session",
}
CHALLENGE_TTL_S = 600
VAULT_NAME = "site_plugin_vault.enc.json"

# CRM names and Onyx names for the same service.
ALIASES = {
    "email": "mail",
    "imap": "mail",
    "drive": "google_drive",
    "gdrive": "google_drive",
    "google_drive": "google_drive",
    "gcal": "google_calendar",
    "google_calendar": "google_calendar",
    "google_mail": "gmail",
    "googlemail": "gmail",
    "gmail": "gmail",
    "calendar": "calendar",
    "mail": "mail",
    "notion": "notion",
    "github": "github",
    "slack": "slack",
    "telegram": "telegram",
    "tg": "telegram",
    "imot": "imot_bg",
    "imot_bg": "imot_bg",
    "alo": "alo_bg",
    "alo_bg": "alo_bg",
    "olx": "olx_bg",
    "olx_bg": "olx_bg",
    "facebook": "facebook",
    "fb": "facebook",
}

SITE_PLUGINS: dict[str, dict[str, Any]] = {
    "telegram": {
        "name": "Telegram",
        "domain": "web.telegram.org",
        "auth_type": "api_key",
        "fields": [("token", "Ключ на бота", True), ("username", "Потребител", False)],
        "oauth": False,
    },
    "imot_bg": {
        "name": "imot.bg",
        "domain": "imot.bg",
        "auth_type": "credentials",
        "fields": [("username", "Потребител или имейл", False), ("password", "Парола", True)],
        "oauth": False,
    },
    "alo_bg": {
        "name": "alo.bg",
        "domain": "alo.bg",
        "auth_type": "credentials",
        "fields": [("username", "Потребител или имейл", False), ("password", "Парола", True)],
        "oauth": False,
    },
    "olx_bg": {
        "name": "olx.bg",
        "domain": "olx.bg",
        "auth_type": "credentials",
        "fields": [("username", "Потребител или имейл", False), ("password", "Парола", True)],
        "oauth": False,
    },
    "facebook": {
        "name": "Facebook",
        "domain": "facebook.com",
        "auth_type": "credentials",
        "fields": [("username", "Имейл или телефон", False), ("password", "Парола", True)],
        "oauth": False,
    },
}

CONNECTOR_DOMAINS = {
    "mail": "",
    "gmail": "mail.google.com",
    "calendar": "",
    "google_calendar": "calendar.google.com",
    "google_drive": "drive.google.com",
    "notion": "notion.so",
    "slack": "slack.com",
    "github": "github.com",
}

_HUBS: dict[str, "PluginHub"] = {}
_HUB_LOCK = threading.Lock()


class VaultError(ValueError):
    def __init__(self, message: str, status: int = 400, fields: dict[str, str] | None = None) -> None:
        super().__init__(message)
        self.status = status
        self.fields = fields or {}


def canonical_provider(value: Any) -> str:
    raw = str(value or "").strip().lower().replace("-", "_").replace(" ", "_").replace(".", "_")
    if raw.endswith("_bg") is False and raw in {"imot", "alo", "olx"}:
        raw = f"{raw}_bg"
    name = ALIASES.get(raw, raw)
    if name in ADAPTERS or name in SITE_PLUGINS:
        return name
    raise VaultError("непозната услуга; избери връзка от списъка с плъгини", 400)


def public_auth_type(value: Any) -> str | None:
    if not value:
        return None
    return AUTH_PUBLIC.get(str(value).strip().lower(), str(value))


def vault_path(settings: Any) -> Path:
    explicit = getattr(settings, "onyx_site_plugin_vault", None)
    if explicit:
        return Path(explicit)
    workspace = Path(getattr(settings, "onyx_workspace_dir", "/opt/onyx/workspace"))
    preferred = Path("/opt/onyx/data") / VAULT_NAME if str(workspace).startswith("/opt/onyx") else workspace.parent / "data" / VAULT_NAME
    try:
        preferred.parent.mkdir(parents=True, exist_ok=True)
        probe = preferred.parent / ".write_check"
        probe.write_text("ok", encoding="utf-8")
        probe.unlink(missing_ok=True)
        return preferred
    except OSError:
        fallback = Path(tempfile.gettempdir()) / "onyx-data" / VAULT_NAME
        fallback.parent.mkdir(parents=True, exist_ok=True)
        return fallback


def hub_for(settings: Any, **bound: Any) -> "PluginHub":
    key = str(vault_path(settings))
    with _HUB_LOCK:
        hub = _HUBS.get(key)
        if hub is None:
            hub = PluginHub(settings)
            _HUBS[key] = hub
        hub.bind(**bound)
        return hub


class SitePluginVault:
    """One encrypted file for saved site and plugin credentials."""

    def __init__(self, settings: Any, path: Path | None = None) -> None:
        self.settings = settings
        self.path = Path(path) if path else vault_path(settings)
        self._lock = threading.RLock()

    def ensure(self) -> Path:
        folder = self.path.parent
        folder.mkdir(parents=True, exist_ok=True)
        try:
            os.chmod(folder, 0o700)
        except OSError:
            pass
        if not self.path.exists():
            self.path.write_text(json.dumps({"v": 1, "entries": {}}), encoding="utf-8")
        try:
            os.chmod(self.path, 0o600)
        except OSError:
            pass
        return self.path

    def save(
        self,
        provider: str,
        credentials: dict[str, Any],
        *,
        agent_id: str | None = None,
        account_label: str | None = None,
        auth_type: str = "credentials",
        permission_mode: str = "ask",
        domain: str | None = None,
    ) -> dict[str, Any]:
        provider = canonical_provider(provider)
        cleaned = {str(k): str(v).strip() for k, v in (credentials or {}).items() if v not in (None, "")}
        if not cleaned:
            raise VaultError("липсват данни за вход", 422, {"credentials": "Попълни данните за вход."})
        now = datetime.now(timezone.utc).isoformat()
        entry = {
            "provider": provider,
            "agent_id": str(agent_id or ""),
            "domain": domain or domain_for(provider),
            "account_label": (account_label or _label_of(cleaned) or "")[:200] or None,
            "auth_type": public_auth_type(auth_type) or "credentials",
            "permission_mode": permission_mode if permission_mode in PERMISSIONS else "ask",
            "ciphertext": self._seal(cleaned),
            "updated_at": now,
            "last_verified_at": now,
        }
        with self._lock:
            data = self._read()
            data["entries"][self._key(agent_id, provider)] = entry
            self._write(data)
        return self.public_entry(entry)

    def save_domain(
        self,
        domain: str,
        credentials: dict[str, Any],
        *,
        agent_id: str | None = None,
        account_label: str | None = None,
    ) -> dict[str, Any]:
        host = domain_of(domain) or str(domain or "").strip().lower()
        if not host:
            raise VaultError("липсва домейн", 422, {"domain": "Липсва домейнът на сайта."})
        cleaned = {str(k): str(v).strip() for k, v in (credentials or {}).items() if v not in (None, "")}
        if not cleaned:
            raise VaultError("липсват данни за вход", 422, {"credentials": "Попълни данните за вход."})
        now = datetime.now(timezone.utc).isoformat()
        key_name = host.replace(".", "_")
        entry = {
            "provider": key_name,
            "agent_id": str(agent_id or ""),
            "domain": host,
            "account_label": (account_label or _label_of(cleaned) or "")[:200] or None,
            "auth_type": "browser_session",
            "permission_mode": "ask",
            "ciphertext": self._seal(cleaned),
            "updated_at": now,
            "last_verified_at": now,
        }
        with self._lock:
            data = self._read()
            data["entries"][self._key(agent_id, key_name)] = entry
            self._write(data)
        return self.public_entry(entry)

    def load(self, provider: str, agent_id: str | None = None) -> dict[str, Any] | None:
        try:
            provider = canonical_provider(provider)
        except VaultError:
            provider = str(provider or "").strip().lower().replace(".", "_")
        with self._lock:
            entry = self._read()["entries"].get(self._key(agent_id, provider))
        if not entry:
            return None
        opened = dict(entry)
        opened["credentials"] = self._open(entry.get("ciphertext") or "")
        return opened

    def delete(self, provider: str, agent_id: str | None = None) -> bool:
        try:
            provider = canonical_provider(provider)
        except VaultError:
            provider = str(provider or "").strip().lower().replace(".", "_")
        with self._lock:
            data = self._read()
            gone = data["entries"].pop(self._key(agent_id, provider), None)
            if gone:
                self._write(data)
        return bool(gone)

    def has_saved_login(self, domain_or_provider: str, agent_id: str | None = None) -> bool:
        return self.find(domain_or_provider, agent_id) is not None

    def find(self, domain_or_provider: str, agent_id: str | None = None) -> dict[str, Any] | None:
        needle = str(domain_or_provider or "").strip().lower()
        if not needle:
            return None
        try:
            provider = canonical_provider(needle)
        except VaultError:
            provider = ""
        host = domain_of(needle)
        with self._lock:
            entries = list(self._read()["entries"].values())
        for entry in entries:
            if agent_id and entry.get("agent_id") not in {"", str(agent_id)}:
                continue
            if provider and entry.get("provider") == provider and self._valid(entry):
                return self.public_entry(entry)
            if host and (entry.get("domain") == host or site_of(str(entry.get("domain") or "")) == host) and self._valid(entry):
                return self.public_entry(entry)
        return None

    def set_permission(self, provider: str, mode: str, agent_id: str | None = None) -> dict[str, Any]:
        if mode not in PERMISSIONS:
            raise VaultError("правото трябва да е always_allow, ask или blocked", 422, {"permission_mode": "Избери always_allow, ask или blocked."})
        provider = canonical_provider(provider)
        with self._lock:
            data = self._read()
            key = self._key(agent_id, provider)
            entry = data["entries"].get(key)
            if not entry:
                entry = {
                    "provider": provider,
                    "agent_id": str(agent_id or ""),
                    "domain": domain_for(provider),
                    "account_label": None,
                    "auth_type": None,
                    "permission_mode": mode,
                    "ciphertext": "",
                    "updated_at": datetime.now(timezone.utc).isoformat(),
                    "last_verified_at": None,
                }
            else:
                entry = dict(entry)
                entry["permission_mode"] = mode
                entry["updated_at"] = datetime.now(timezone.utc).isoformat()
            data["entries"][key] = entry
            self._write(data)
        return self.public_entry(entry)

    def permission_mode(self, provider: str, agent_id: str | None = None) -> str:
        try:
            provider = canonical_provider(provider)
        except VaultError:
            return "ask"
        with self._lock:
            entry = self._read()["entries"].get(self._key(agent_id, provider))
        mode = str((entry or {}).get("permission_mode") or "")
        return mode if mode in PERMISSIONS else ("always_allow" if provider in ADAPTERS else "ask")

    def list_public(self, agent_id: str | None = None) -> list[dict[str, Any]]:
        with self._lock:
            entries = list(self._read()["entries"].values())
        return [self.public_entry(entry) for entry in entries if not agent_id or entry.get("agent_id") in {"", str(agent_id)}]

    def public_entry(self, entry: dict[str, Any]) -> dict[str, Any]:
        valid = self._valid(entry)
        return {
            "provider": entry.get("provider"),
            "domain": entry.get("domain"),
            "connected": valid,
            "auth_type": public_auth_type(entry.get("auth_type")),
            "permission_mode": entry.get("permission_mode") if entry.get("permission_mode") in PERMISSIONS else "ask",
            "account_label": entry.get("account_label"),
            "last_verified_at": entry.get("last_verified_at"),
            "has_secret": valid,
        }

    def credentials_of(self, domain_or_provider: str, agent_id: str | None = None) -> dict[str, Any] | None:
        """Internal use only: fill a browser. Never return this through chat or logs."""
        found = self.find(domain_or_provider, agent_id)
        if not found:
            return None
        loaded = self.load(str(found["provider"]), agent_id)
        creds = (loaded or {}).get("credentials") or {}
        return creds if _has_secret(creds) else None

    def _valid(self, entry: dict[str, Any] | None) -> bool:
        if not entry:
            return False
        cipher = str(entry.get("ciphertext") or "").strip()
        if not cipher:
            return False
        try:
            creds = self._open(cipher)
        except VaultError:
            return False
        return _has_secret(creds)

    def _seal(self, value: dict[str, Any]) -> str:
        try:
            return encrypt_secret(self.settings, json.dumps(value, ensure_ascii=False))
        except CryptoError as exc:
            raise VaultError(str(exc), 500) from exc

    def _open(self, ciphertext: str) -> dict[str, Any]:
        try:
            data = json.loads(decrypt_secret(self.settings, ciphertext))
        except (CryptoError, ValueError, TypeError) as exc:
            raise VaultError("запазеният вход не може да се отключи", 400) from exc
        return dict(data) if isinstance(data, dict) else {}

    def _read(self) -> dict[str, Any]:
        self.ensure()
        try:
            data = json.loads(self.path.read_text(encoding="utf-8") or "{}")
        except (OSError, ValueError):
            data = {}
        entries = data.get("entries") if isinstance(data.get("entries"), dict) else {}
        return {"v": 1, "entries": entries}

    def _write(self, data: dict[str, Any]) -> None:
        folder = self.path.parent
        folder.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        os.chmod(tmp, 0o600)
        tmp.replace(self.path)
        os.chmod(self.path, 0o600)

    @staticmethod
    def _key(agent_id: str | None, provider: str) -> str:
        return f"{agent_id or ''}::{provider}"


class ChallengeStore:
    def __init__(self) -> None:
        self._rows: dict[str, dict[str, Any]] = {}
        self._lock = threading.Lock()

    def put(self, row: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            self._purge()
            self._rows[row["challenge_id"]] = dict(row)
        return dict(row)

    def get(self, challenge_id: str) -> dict[str, Any] | None:
        with self._lock:
            self._purge()
            row = self._rows.get(str(challenge_id or ""))
            return dict(row) if row else None

    def drop(self, challenge_id: str) -> dict[str, Any] | None:
        with self._lock:
            return self._rows.pop(str(challenge_id or ""), None)

    def _purge(self) -> None:
        now = time.time()
        self._rows = {key: row for key, row in self._rows.items() if float(row.get("expires_at") or 0) > now}


class PluginHub:
    """Vault, connector store, computer and pending login challenges for one server."""

    def __init__(self, settings: Any) -> None:
        self.settings = settings
        self.vault = SitePluginVault(settings)
        self.challenges = ChallengeStore()
        self.connectors: ConnectorStore | None = None
        self.computer: Any = None
        self.permissions: Any = None
        self.rows: Any = None
        self.control: dict[str, str] = {}
        try:
            self.vault.ensure()
        except OSError:
            log.warning("plugin vault path is not writable yet")

    def bind(self, **bound: Any) -> None:
        for name in ("connectors", "computer", "permissions", "rows"):
            if bound.get(name) is not None:
                setattr(self, name, bound[name])

    def list_plugins(self, agent_id: str | None = None) -> list[dict[str, Any]]:
        seen: dict[str, dict[str, Any]] = {}
        if self.connectors is not None:
            for row in self.connectors.list_connectors(agent_id):
                seen[row["provider"]] = self._from_connector(row, agent_id)
        for provider in SITE_PLUGINS:
            seen[provider] = self._from_vault(provider, agent_id)
        for entry in self.vault.list_public(agent_id):
            provider = str(entry.get("provider") or "")
            if provider and provider not in seen:
                seen[provider] = self._from_vault(provider, agent_id)
            elif provider in seen and entry.get("connected") and not seen[provider].get("connected"):
                seen[provider] = {**seen[provider], **{k: entry[k] for k in entry if k != "provider"}, "connected": True}
        return [seen[name] for name in list(ADAPTERS) + list(SITE_PLUGINS) if name in seen]

    def _note_plugin(self, agent_id: str | None, action: str, provider: str, extra: dict[str, Any] | None = None) -> None:
        if not agent_id:
            return
        try:
            from core.dot_activity import record_dot_activity

            titles = {
                "connect": f"Плъгинът {provider} е свързан",
                "disconnect": f"Плъгинът {provider} е откачен",
                "login": f"Вход в {provider}",
            }
            record_dot_activity(
                "default",
                str(agent_id),
                "plugin_event",
                "success" if action != "disconnect" else "info",
                titles.get(action, f"Плъгин {provider}"),
                action,
                {"provider": provider, "action": action, **(extra or {})},
            )
        except Exception:  # noqa: BLE001
            log.debug("plugin activity skipped", exc_info=True)

    def status_of(self, provider: str, agent_id: str | None = None) -> dict[str, Any]:
        provider = canonical_provider(provider)
        for row in self.list_plugins(agent_id):
            if row["provider"] == provider:
                return row
        return self._absent(provider)

    def connect(self, provider: str, body: dict[str, Any], agent_id: str | None = None) -> dict[str, Any]:
        provider = canonical_provider(provider)
        creds = _credentials_from(body)
        auth_type = str(body.get("auth_type") or "").strip().lower()
        if provider in ADAPTERS and self.connectors is not None:
            result = self._connect_adapter(provider, body, creds, auth_type, agent_id)
        else:
            result = self._connect_site(provider, creds, auth_type, agent_id, str(body.get("account_label") or "") or None)
        self._note_plugin(agent_id, "connect", provider)
        return result

    def disconnect(self, provider: str, agent_id: str | None = None) -> dict[str, Any]:
        provider = canonical_provider(provider)
        self.vault.delete(provider, agent_id)
        if provider in ADAPTERS and self.connectors is not None:
            try:
                self.connectors.disconnect(agent_id, provider)
            except ConnectorError:
                pass
        elif self.rows is not None:
            self.rows.drop("agent_connectors", agent_id, provider=provider)
        self._note_plugin(agent_id, "disconnect", provider)
        return {"ok": True, "provider": provider, "status": "disconnected", "connected": False}

    def set_permission(self, provider: str, mode: str, agent_id: str | None = None) -> dict[str, Any]:
        provider = canonical_provider(provider)
        saved = self.vault.set_permission(provider, mode, agent_id)
        if self.connectors is not None and provider in ADAPTERS:
            self.connectors.set_permission(agent_id, provider, mode)
        return {"ok": True, "provider": provider, "permission_mode": saved["permission_mode"]}

    def permission_mode(self, provider: str, agent_id: str | None = None) -> str:
        if self.connectors is not None:
            try:
                return self.connectors.permission_mode(agent_id, provider)
            except Exception:  # noqa: BLE001 - vault still answers
                pass
        return self.vault.permission_mode(provider, agent_id)

    def has_saved_login(self, domain_or_provider: str, agent_id: str | None = None) -> bool:
        if self.vault.has_saved_login(domain_or_provider, agent_id):
            return True
        if self.connectors is None:
            return False
        try:
            provider = canonical_provider(domain_or_provider)
        except VaultError:
            provider = ""
            host = domain_of(domain_or_provider)
            provider = next((name for name, domain in {**CONNECTOR_DOMAINS, **{k: v["domain"] for k, v in SITE_PLUGINS.items()}}.items() if domain and domain == host), "")
        if not provider:
            return False
        try:
            row = self.connectors._row(agent_id, provider) if provider in ADAPTERS else None
        except ConnectorError:
            row = None
        return bool(row and self.connectors.secret_ready(row))

    def inspect_page(self, agent_id: str | None = None) -> dict[str, Any] | None:
        computer = self.computer
        if computer is None:
            return None
        status = computer.status(agent_id=agent_id)
        if not status.get("active") or not status.get("url"):
            return None
        text, title, controls = "", str(status.get("title") or ""), []
        try:
            extracted = computer.action("extract_page", {}, agent_id=agent_id)
            text = str(extracted.get("text") or "")
            title = str(extracted.get("title") or title)
        except Exception:  # noqa: BLE001
            text = ""
        try:
            controls = list((computer.action("read_controls", {}, agent_id=agent_id) or {}).get("controls") or [])
        except Exception:  # noqa: BLE001
            controls = []
        found = detect_challenge(str(status.get("url") or ""), title, text, controls, status.get("blocked"))
        if not found:
            return None
        return self.open_challenge(
            domain=domain_of(str(status.get("url") or "")),
            url=str(status.get("url") or ""),
            session_id=status.get("session_id"),
            agent_id=agent_id,
            challenge_type=found["challenge_type"],
            fields=found["fields"],
            title=found["title"],
        )

    def open_challenge(
        self,
        *,
        domain: str,
        url: str,
        session_id: Any,
        agent_id: str | None,
        challenge_type: str,
        fields: list[str],
        title: str,
    ) -> dict[str, Any]:
        row = {
            "challenge_id": secrets.token_urlsafe(18),
            "session_id": session_id,
            "agent_id": agent_id,
            "domain": domain,
            "url": url,
            "challenge_type": challenge_type,
            "fields": fields,
            "title": title,
            "has_saved_login": self.has_saved_login(domain or "", agent_id),
            "take_control_url": "/api/dot/computer/take-control",
            "expires_at": time.time() + CHALLENGE_TTL_S,
            "created_at": time.time(),
        }
        self.challenges.put(row)
        self._persist_challenge(row)
        return public_challenge(row)

    def submit(self, challenge_id: str, body: dict[str, Any]) -> dict[str, Any]:
        row = self._challenge(challenge_id)
        agent_id = row.get("agent_id")
        domain = str(row.get("domain") or "")
        if body.get("use_saved_login"):
            result = self._use_saved(row, body)
            self._note_plugin(str(agent_id) if agent_id else None, "login", _provider_for_domain(domain) or domain, {"domain": domain, "saved": True})
            return result
        if row.get("challenge_type") == "otp_2fa" or body.get("code"):
            code = str(body.get("code") or "").strip()
            if not code:
                raise VaultError("липсва кодът за потвърждение", 422, {"code": "Въведи кода за потвърждение."})
            self._inject(agent_id, {"code": code})
            result = self._after_submit(row, saved=False)
            self._note_plugin(str(agent_id) if agent_id else None, "login", _provider_for_domain(domain) or domain, {"domain": domain, "otp": True})
            return result
        username = str(body.get("username") or body.get("email") or "").strip()
        password = str(body.get("password") or "")
        missing = {}
        if not username:
            missing["username"] = "Попълни потребителското име или имейла."
        if not password:
            missing["password"] = "Попълни паролата."
        if missing:
            raise VaultError("липсват данни за вход", 422, missing)
        self._inject(agent_id, {"username": username, "password": password})
        if body.get("save_to_vault"):
            provider = _provider_for_domain(domain)
            if provider:
                self.vault.save(
                    provider,
                    {"username": username, "password": password},
                    agent_id=agent_id,
                    account_label=username,
                    auth_type="credentials",
                    domain=domain,
                )
            else:
                self.vault.save_domain(domain, {"username": username, "password": password}, agent_id=agent_id, account_label=username)
        result = self._after_submit(row, saved=bool(body.get("save_to_vault")))
        self._note_plugin(str(agent_id) if agent_id else None, "login", _provider_for_domain(domain) or domain, {"domain": domain})
        return result

    def cancel(self, challenge_id: str) -> dict[str, Any]:
        row = self.challenges.drop(challenge_id)
        if not row:
            raise VaultError("заявката за вход е изтекла или вече е използвана", 404)
        return {"ok": True, "status": "cancelled", "domain": row.get("domain"), "challenge_id": challenge_id}

    def take_control(self, session_id: str | None = None, agent_id: str | None = None) -> dict[str, Any]:
        status = self.computer.status(agent_id=agent_id) if self.computer is not None else {}
        sid = str(session_id or status.get("session_id") or "")
        if not sid:
            raise VaultError("няма активна сесия на облачния компютър", 409)
        self.control[sid] = "human"
        return {
            "ok": True,
            "mode": "human",
            "session_id": sid,
            "url": status.get("url"),
            "take_control_url": "/api/dot/computer/take-control",
            "computer_status_url": "/api/computer/status",
            "return_url": "/api/dot/computer/return",
        }

    def return_control(self, session_id: str | None = None, agent_id: str | None = None) -> dict[str, Any]:
        status = self.computer.status(agent_id=agent_id) if self.computer is not None else {}
        sid = str(session_id or status.get("session_id") or "")
        if sid:
            self.control[sid] = "deepshark"
        return {"ok": True, "mode": "deepshark", "session_id": sid or None, "url": status.get("url")}

    def _connect_adapter(
        self, provider: str, body: dict[str, Any], creds: dict[str, Any], auth_type: str, agent_id: str | None
    ) -> dict[str, Any]:
        ways = [way["auth_type"] for way in CATALOG[provider]["ways"]]
        auth = auth_type if auth_type in ways or auth_type == "pat" else (ways[0] if ways else "pat")
        if auth in {"credentials", "api_key"}:
            auth = "password" if "password" in ways else "pat"
        if body.get("token") and "token" not in creds:
            creds["token"] = str(body["token"])
        try:
            row = self.connectors.connect(agent_id, provider, auth, creds, body.get("account_label"))
        except ConnectorError as exc:
            raise VaultError(str(exc), 400) from exc
        self.vault.save(
            provider,
            creds,
            agent_id=agent_id,
            account_label=row.get("account_label"),
            auth_type=row.get("auth_type") or auth,
            permission_mode=self.permission_mode(provider, agent_id),
            domain=domain_for(provider),
        )
        return {"ok": True, "plugin": self.status_of(provider, agent_id), "connector": _public_connector(row)}

    def _connect_site(
        self, provider: str, creds: dict[str, Any], auth_type: str, agent_id: str | None, label: str | None
    ) -> dict[str, Any]:
        spec = SITE_PLUGINS[provider]
        missing: dict[str, str] = {}
        if provider == "telegram":
            if not (creds.get("token") or (creds.get("username") and creds.get("password"))):
                missing["token"] = "Попълни ключ на бота или потребител и парола."
        else:
            for name, title, required in spec["fields"]:
                if required and not str(creds.get(name) or "").strip():
                    missing[name] = f"Попълни полето „{title}“."
        if missing:
            raise VaultError("липсват задължителни полета", 422, missing)
        saved = self.vault.save(
            provider,
            creds,
            agent_id=agent_id,
            account_label=label or _label_of(creds),
            auth_type=auth_type or spec["auth_type"],
            permission_mode="ask",
            domain=spec["domain"],
        )
        self._record_connector(agent_id, provider, saved, creds)
        return {"ok": True, "plugin": self.status_of(provider, agent_id)}

    def _record_connector(self, agent_id: str | None, provider: str, saved: dict[str, Any], creds: dict[str, Any]) -> None:
        if self.rows is None:
            return
        try:
            cipher = encrypt_secret(self.settings, json.dumps({"saved": True, "provider": provider}, ensure_ascii=False))
            self.rows.put(
                "agent_connectors",
                agent_id,
                provider=provider,
                auth_type=saved.get("auth_type") or "credentials",
                status="connected",
                account_label=saved.get("account_label"),
                secret_ciphertext=cipher,
                permission_mode=saved.get("permission_mode") or "ask",
                last_health=datetime.now(timezone.utc),
                last_error=None,
            )
        except Exception as exc:  # noqa: BLE001 - vault is the source of truth for site plugins
            log.warning("connector row skipped: %s", type(exc).__name__)

    def _from_connector(self, row: dict[str, Any], agent_id: str | None) -> dict[str, Any]:
        provider = row["provider"]
        ready = False
        last_verified = row.get("last_health") or row.get("updated_at")
        if self.connectors is not None:
            stored = self.connectors.rows.one("agent_connectors", agent_id, provider=provider)
            ready = bool(stored and self.connectors.secret_ready(stored))
            last_verified = (stored or {}).get("last_health") or last_verified
        connected = bool(row.get("connected") and ready)
        oauth_url = None
        if any(way.get("auth_type") == "oauth2" for way in CATALOG.get(provider, {}).get("ways") or []):
            oauth_url = f"/api/connectors/{provider}/oauth/start"
        return {
            "provider": provider,
            "name": row.get("name") or name_of(provider),
            "connected": connected,
            "status": "connected" if connected else (row.get("status") or "disconnected"),
            "auth_type": public_auth_type(row.get("auth_type")) if connected or row.get("auth_type") else _default_auth(provider),
            "oauth_url": oauth_url,
            "permission_mode": self.permission_mode(provider, agent_id),
            "last_verified_at": _iso(last_verified) if connected else None,
            "account_label": row.get("account_label") if connected else None,
            "domain": domain_for(provider),
        }

    def _from_vault(self, provider: str, agent_id: str | None) -> dict[str, Any]:
        spec = SITE_PLUGINS.get(provider) or {"name": provider, "domain": domain_for(provider), "auth_type": "credentials"}
        entry = None
        try:
            loaded = self.vault.load(provider, agent_id)
            entry = loaded
        except VaultError:
            entry = None
        public = self.vault.public_entry(entry) if entry else None
        connected = bool(public and public.get("connected"))
        return {
            "provider": provider,
            "name": spec.get("name") or provider,
            "connected": connected,
            "status": "connected" if connected else "disconnected",
            "auth_type": (public or {}).get("auth_type") or spec.get("auth_type"),
            "oauth_url": None,
            "permission_mode": (public or {}).get("permission_mode") or self.vault.permission_mode(provider, agent_id),
            "last_verified_at": (public or {}).get("last_verified_at") if connected else None,
            "account_label": (public or {}).get("account_label") if connected else None,
            "domain": spec.get("domain"),
        }

    def _absent(self, provider: str) -> dict[str, Any]:
        return {
            "provider": provider,
            "name": SITE_PLUGINS.get(provider, {}).get("name") or provider,
            "connected": False,
            "status": "disconnected",
            "auth_type": _default_auth(provider),
            "oauth_url": None,
            "permission_mode": "ask",
            "last_verified_at": None,
            "account_label": None,
            "domain": domain_for(provider),
        }

    def _challenge(self, challenge_id: str) -> dict[str, Any]:
        row = self.challenges.get(challenge_id)
        if not row:
            raise VaultError("заявката за вход е изтекла или вече е използвана", 404)
        return row

    def _use_saved(self, row: dict[str, Any], body: dict[str, Any]) -> dict[str, Any]:
        agent_id = row.get("agent_id")
        domain = str(row.get("domain") or "")
        provider = _provider_for_domain(domain) or domain
        mode = self.permission_mode(provider, agent_id) if provider else "ask"
        if mode == "blocked":
            raise VaultError("запазеният вход за този сайт е блокиран", 403)
        confirmed = bool(body.get("confirm_saved_login") or body.get("approval_token") or body.get("confirmed"))
        if mode != "always_allow" and not confirmed:
            challenge = self.open_challenge(
                domain=domain,
                url=str(row.get("url") or ""),
                session_id=row.get("session_id"),
                agent_id=agent_id,
                challenge_type="confirm_saved_login",
                fields=["confirm_saved_login"],
                title=f"Да използвам ли запазения вход в {domain}?",
            )
            return {"ok": False, "status": "confirm_saved_login", "domain": domain, "url": row.get("url"), "site_login_required": challenge}
        creds = self.vault.credentials_of(domain, agent_id) or self.vault.credentials_of(provider, agent_id)
        if not creds:
            raise VaultError("няма запазен вход за този сайт", 404)
        self._inject(agent_id, creds)
        self.challenges.drop(row["challenge_id"])
        return self._after_submit(row, saved=False)

    def _inject(self, agent_id: str | None, creds: dict[str, Any]) -> None:
        computer = self.computer
        if computer is None:
            raise VaultError("облачният компютър не е наличен", 503)
        controls = []
        try:
            controls = list((computer.action("read_controls", {}, agent_id=agent_id) or {}).get("controls") or [])
        except Exception:  # noqa: BLE001
            controls = []
        fill = getattr(computer, "fill_secret", None)
        try:
            if creds.get("code"):
                selector = field_selector(controls, "code")
                if fill:
                    fill(selector, str(creds["code"]), agent_id=agent_id)
                else:
                    computer.action("type_text", {"selector": selector, "text": str(creds["code"])}, agent_id=agent_id)
            else:
                user = str(creds.get("username") or creds.get("email") or creds.get("token") or "")
                password = str(creds.get("password") or creds.get("token") or "")
                if user:
                    selector = field_selector(controls, "username")
                    if fill:
                        fill(selector, user, agent_id=agent_id)
                    else:
                        computer.action("type_text", {"selector": selector, "text": user}, agent_id=agent_id)
                if password:
                    selector = field_selector(controls, "password")
                    if fill:
                        fill(selector, password, agent_id=agent_id)
                    else:
                        computer.action("type_text", {"selector": selector, "text": password}, agent_id=agent_id)
            try:
                computer.action("press_key", {"key": "Enter"}, agent_id=agent_id)
            except Exception:  # noqa: BLE001
                pass
        except VaultError:
            raise
        except Exception as exc:  # noqa: BLE001
            log.warning("site login inject failed: %s", type(exc).__name__)
            raise VaultError("входът не можа да се попълни в браузъра", 400) from exc

    def _after_submit(self, row: dict[str, Any], saved: bool) -> dict[str, Any]:
        self.challenges.drop(row["challenge_id"])
        agent_id = row.get("agent_id")
        nxt = self.inspect_page(agent_id)
        status = "submitted"
        payload: dict[str, Any] = {
            "ok": True,
            "status": status,
            "domain": row.get("domain"),
            "url": row.get("url"),
            "saved": saved,
        }
        if nxt and nxt.get("challenge_type") == "otp_2fa":
            payload["status"] = "otp_required"
            payload["site_login_required"] = nxt
            payload["challenge_id"] = nxt["challenge_id"]
        elif not nxt:
            payload["status"] = "logged_in"
            if self.computer is not None:
                seen = self.computer.status(agent_id=agent_id)
                payload["url"] = seen.get("url") or payload["url"]
        elif nxt:
            payload["status"] = "submitted"
            payload["site_login_required"] = nxt
        return payload

    def _persist_challenge(self, row: dict[str, Any]) -> None:
        rows = self.rows
        if rows is None or not getattr(rows, "_use_db", lambda: False)():
            return
        try:
            db = rows.db
            with db.pool.connection() as conn:
                conn.execute(
                    """
                    INSERT INTO site_login_challenges
                        (challenge_id, session_id, agent_id, domain, url, challenge_type, fields_json, expires_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s::jsonb, to_timestamp(%s))
                    ON CONFLICT (challenge_id) DO NOTHING
                    """,
                    (
                        row["challenge_id"],
                        str(row.get("session_id") or ""),
                        str(row.get("agent_id") or ""),
                        row.get("domain") or "",
                        row.get("url") or "",
                        row.get("challenge_type") or "login",
                        json.dumps(row.get("fields") or []),
                        float(row.get("expires_at") or time.time() + CHALLENGE_TTL_S),
                    ),
                )
        except Exception as exc:  # noqa: BLE001 - memory still holds the challenge
            log.warning("challenge persist skipped: %s", type(exc).__name__)


def build_plugins_router(settings: Any, chat: Any = None) -> APIRouter:
    router = APIRouter()

    def hub() -> PluginHub:
        bound = hub_for(settings)
        if chat is not None:
            stores = getattr(chat, "_m10", {}) or {}
            bound.bind(
                connectors=stores.get("connectors") or getattr(chat, "connectors", None),
                computer=getattr(chat, "_cmp_runtime", None) or (chat._cmp() if hasattr(chat, "_cmp") else None),
                permissions=stores.get("permissions"),
                rows=stores.get("rows"),
            )
        return bound

    def allowed(request: Request, authorization: str | None) -> bool:
        given = (authorization or "").removeprefix("Bearer ").strip()
        tokens = [getattr(settings, "onyx_site_token", ""), getattr(settings, "onyx_api_token", "")]
        if given and any(token and token != "CHANGE_ME" and secrets.compare_digest(given.encode(), token.encode()) for token in tokens):
            return True
        cookie = request.cookies.get("onyx_session") or request.cookies.get("session")
        return bool(cookie)

    def guard(request: Request, authorization: str | None) -> None:
        if not allowed(request, authorization):
            raise HTTPException(status_code=401, detail="Невалиден ключ за Onyx.")

    def fail(exc: Exception) -> JSONResponse:
        if isinstance(exc, VaultError):
            body: dict[str, Any] = {"ok": False, "detail": str(exc)}
            if exc.fields:
                body["fields"] = exc.fields
            return JSONResponse(body, status_code=exc.status)
        if isinstance(exc, ConnectorError):
            return JSONResponse({"ok": False, "detail": str(exc)}, status_code=400)
        log.warning("plugin api failed: %s", type(exc).__name__)
        return JSONResponse({"ok": False, "detail": "заявката не можа да се изпълни"}, status_code=400)

    @router.get("/api/dot/plugins")
    async def list_dot_plugins(request: Request, agent_id: str | None = None, authorization: str | None = Header(default=None)) -> Any:
        guard(request, authorization)
        return {"ok": True, "plugins": hub().list_plugins(agent_id)}

    @router.post("/api/dot/plugins/{provider}/connect")
    async def connect_dot_plugin(provider: str, request: Request, authorization: str | None = Header(default=None)) -> Any:
        guard(request, authorization)
        try:
            body = await request.json()
        except Exception:  # noqa: BLE001
            body = {}
        try:
            return hub().connect(provider, body if isinstance(body, dict) else {}, (body or {}).get("agent_id") if isinstance(body, dict) else None)
        except Exception as exc:  # noqa: BLE001
            return fail(exc)

    @router.post("/api/dot/plugins/{provider}/disconnect")
    async def disconnect_dot_plugin(
        provider: str, request: Request, agent_id: str | None = None, authorization: str | None = Header(default=None)
    ) -> Any:
        guard(request, authorization)
        try:
            return hub().disconnect(provider, agent_id)
        except Exception as exc:  # noqa: BLE001
            return fail(exc)

    @router.patch("/api/dot/plugins/{provider}/permission")
    async def permission_dot_plugin(provider: str, request: Request, authorization: str | None = Header(default=None)) -> Any:
        guard(request, authorization)
        try:
            body = await request.json()
        except Exception:  # noqa: BLE001
            body = {}
        mode = str((body or {}).get("permission_mode") or (body or {}).get("mode") or "")
        try:
            return hub().set_permission(provider, mode, (body or {}).get("agent_id"))
        except Exception as exc:  # noqa: BLE001
            return fail(exc)

    @router.post("/api/dot/site-login/{challenge_id}/submit")
    async def submit_site_login(challenge_id: str, request: Request, authorization: str | None = Header(default=None)) -> Any:
        guard(request, authorization)
        try:
            body = await request.json()
        except Exception:  # noqa: BLE001
            body = {}
        try:
            return hub().submit(challenge_id, body if isinstance(body, dict) else {})
        except Exception as exc:  # noqa: BLE001
            return fail(exc)

    @router.post("/api/dot/site-login/{challenge_id}/cancel")
    async def cancel_site_login(challenge_id: str, request: Request, authorization: str | None = Header(default=None)) -> Any:
        guard(request, authorization)
        try:
            return hub().cancel(challenge_id)
        except Exception as exc:  # noqa: BLE001
            return fail(exc)

    @router.post("/api/dot/computer/take-control")
    async def take_control(request: Request, authorization: str | None = Header(default=None)) -> Any:
        guard(request, authorization)
        try:
            body = await request.json()
        except Exception:  # noqa: BLE001
            body = {}
        try:
            return hub().take_control((body or {}).get("session_id"), (body or {}).get("agent_id"))
        except Exception as exc:  # noqa: BLE001
            return fail(exc)

    @router.post("/api/dot/computer/return")
    async def return_control(request: Request, authorization: str | None = Header(default=None)) -> Any:
        guard(request, authorization)
        try:
            body = await request.json()
        except Exception:  # noqa: BLE001
            body = {}
        try:
            return hub().return_control((body or {}).get("session_id"), (body or {}).get("agent_id"))
        except Exception as exc:  # noqa: BLE001
            return fail(exc)

    return router


def domain_for(provider: str) -> str:
    if provider in SITE_PLUGINS:
        return str(SITE_PLUGINS[provider]["domain"])
    return CONNECTOR_DOMAINS.get(provider, "")


def _provider_for_domain(domain: str) -> str:
    host = domain_of(domain)
    for name, spec in SITE_PLUGINS.items():
        if spec["domain"] == host:
            return name
    for name, item in CONNECTOR_DOMAINS.items():
        if item and item == host:
            return name
    return ""


def _credentials_from(body: dict[str, Any]) -> dict[str, Any]:
    creds = dict(body.get("credentials") or {})
    for name in ("token", "username", "email", "password", "code", "client_id", "client_secret", "repo", "channel", "phone"):
        if body.get(name) not in (None, "") and name not in creds:
            creds[name] = body[name]
    return {str(k): v for k, v in creds.items() if v not in (None, "")}


def _has_secret(creds: dict[str, Any]) -> bool:
    return any(str(creds.get(name) or "").strip() for name in ("password", "token", "access_token", "refresh_token", "secret", "code", "url"))


def _label_of(creds: dict[str, Any]) -> str | None:
    for name in ("email", "username", "account", "account_label", "repo", "channel"):
        value = str(creds.get(name) or "").strip()
        if value and name != "password":
            return value[:200]
    return None


def _default_auth(provider: str) -> str:
    if provider in SITE_PLUGINS:
        return str(SITE_PLUGINS[provider]["auth_type"])
    ways = [way.get("auth_type") for way in CATALOG.get(provider, {}).get("ways") or []]
    if "oauth2" in ways:
        return "oauth"
    if "pat" in ways:
        return "api_key"
    return "credentials"


def _iso(value: Any) -> str | None:
    if value is None:
        return None
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return str(value)


def _public_connector(row: dict[str, Any]) -> dict[str, Any]:
    hidden = {"secret_ciphertext", "token", "password", "credentials", "ciphertext"}
    return {key: value for key, value in row.items() if key not in hidden}


# Keep provider_of imported for callers that normalize through this module.
__all__ = [
    "ALIASES",
    "PluginHub",
    "SITE_PLUGINS",
    "SitePluginVault",
    "VaultError",
    "build_plugins_router",
    "canonical_provider",
    "hub_for",
    "provider_of",
    "vault_path",
]
