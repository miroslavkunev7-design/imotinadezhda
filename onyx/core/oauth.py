"""Sign-in at Google, Notion, Slack and GitHub with the owner's own application. The keys never pass through anyone else."""

from __future__ import annotations

import base64
import hashlib
import secrets
import time
from typing import Any
from urllib.parse import urlencode, urlparse

from core.connector_base import ConnectorError

GOOGLE = ("https://accounts.google.com/o/oauth2/v2/auth", "https://oauth2.googleapis.com/token")
SERVERS: dict[str, tuple[str, str]] = {
    "gmail": GOOGLE,
    "google_calendar": GOOGLE,
    "google_drive": GOOGLE,
    "notion": ("https://api.notion.com/v1/oauth/authorize", "https://api.notion.com/v1/oauth/token"),
    "slack": ("https://slack.com/oauth/v2/authorize", "https://slack.com/api/oauth.v2.access"),
    "github": ("https://github.com/login/oauth/authorize", "https://github.com/login/oauth/access_token"),
}
SCOPES = {
    "gmail": "https://www.googleapis.com/auth/gmail.modify",
    "google_calendar": "https://www.googleapis.com/auth/calendar",
    "google_drive": "https://www.googleapis.com/auth/drive",
    "notion": "",
    "slack": "channels:read,groups:read,channels:history,groups:history,chat:write,users:read",
    "github": "repo read:user",
}
CALLBACK = "/api/connectors/oauth/callback"
_PKCE = {"gmail", "google_calendar", "google_drive", "github"}


def redirect_for(origin: str, host: str) -> str:
    """The address the service sends the person back to: only the one this very server answers at."""
    parsed = urlparse(str(origin or "").strip())
    if parsed.scheme not in {"http", "https"} or parsed.path.strip("/") or parsed.netloc.lower() != str(host or "").lower():
        raise ConnectorError("отвори настройките от адреса на твоя Onyx и опитай пак")
    return f"{parsed.scheme}://{parsed.netloc}{CALLBACK}"


def begin(provider: str, client_id: str, client_secret: str, redirect_uri: str) -> tuple[str, str, dict[str, Any]]:
    """The address to open, the one-time state, and what must be kept (encrypted) until the person comes back."""
    if provider not in SERVERS:
        raise ConnectorError("тази услуга се свързва с парола или връзка, не с вход")
    if not client_id.strip() or not client_secret.strip():
        raise ConnectorError("попълни номера и тайния ключ на приложението")
    state, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(64)
    query = {"client_id": client_id.strip(), "redirect_uri": redirect_uri, "response_type": "code", "state": state}
    if SCOPES[provider]:
        query["scope"] = SCOPES[provider]
    if provider in _PKCE:
        digest = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
        query |= {"code_challenge": digest, "code_challenge_method": "S256"}
    if SERVERS[provider] == GOOGLE:
        # Без това Google не дава ключа, с който достъпът се подновява сам.
        query |= {"access_type": "offline", "prompt": "consent"}
    if provider == "notion":
        query["owner"] = "user"
    kept = {"client_id": client_id.strip(), "client_secret": client_secret.strip(), "redirect_uri": redirect_uri, "verifier": verifier}
    return f"{SERVERS[provider][0]}?{urlencode(query)}", state, kept


def exchange(transport: Any, provider: str, code: str, kept: dict[str, Any]) -> dict[str, Any]:
    form = {"grant_type": "authorization_code", "code": code, "redirect_uri": kept["redirect_uri"]}
    if provider in _PKCE:
        form["code_verifier"] = kept["verifier"]
    data = _token_call(transport, provider, form, kept)
    return {"client_id": kept["client_id"], "client_secret": kept["client_secret"], **_tokens(data)}


def refreshed(transport: Any, provider: str, credentials: dict[str, Any]) -> dict[str, Any] | None:
    """A new access token, or None when the service never gave a way to renew it."""
    if provider not in SERVERS or not all(credentials.get(name) for name in ("refresh_token", "client_id", "client_secret")):
        return None
    data = _token_call(transport, provider, {"grant_type": "refresh_token", "refresh_token": credentials["refresh_token"]}, credentials)
    return {**credentials, **_tokens(data)}


def _token_call(transport: Any, provider: str, form: dict[str, Any], app: dict[str, Any]) -> dict[str, Any]:
    headers = {"Accept": "application/json"}
    url = SERVERS[provider][1]
    if provider == "notion":
        pair = f"{app['client_id']}:{app['client_secret']}".encode()
        headers["Authorization"] = "Basic " + base64.b64encode(pair).decode()
        result = transport.request("POST", url, headers=headers, json_body=form)
    else:
        result = transport.request("POST", url, headers=headers, form={**form, "client_id": app["client_id"], "client_secret": app["client_secret"]})
    data = result.get("data") or {}
    if int(result.get("status") or 0) >= 400 or not data.get("access_token"):
        raise ConnectorError("входът не беше потвърден от услугата; провери номера и тайния ключ на приложението и опитай пак")
    return data


def _tokens(data: dict[str, Any]) -> dict[str, Any]:
    kept = {"access_token": str(data["access_token"])}
    if data.get("refresh_token"):
        kept["refresh_token"] = str(data["refresh_token"])
    if data.get("expires_in"):
        kept["expires_at"] = int(time.time()) + int(data["expires_in"])
    return kept
