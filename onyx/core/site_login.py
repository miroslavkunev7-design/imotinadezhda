"""Detect a site login or 2FA wall and fill it without putting secrets in chat, history or logs."""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import urlsplit

from core.computer.guards import detect_block
from core.computer.site import site_of

OTP_SIGNS = (
    "verification code",
    "one-time code",
    "one time code",
    "two-factor",
    "two factor",
    "2fa",
    "authenticator",
    "enter the code",
    "security code",
    "код за потвърждение",
    "код за потвърждаване",
    "еднократен код",
    "код от приложението",
    "код от sms",
    "въведете кода",
    "въведи кода",
)
OTP_TITLE = re.compile(r"\b(?:2fa|otp|verification|потвържд|двуфактор)\b", re.I)
PASSWORD_SEL = ("password", "парола", "passwort")
USER_SEL = ("username", "email", "login", "user", "потребител", "имейл", "телефон", "phone")
CODE_SEL = ("code", "otp", "totp", "2fa", "код")


def domain_of(url_or_host: str) -> str:
    text = str(url_or_host or "").strip()
    if not text:
        return ""
    if "://" not in text and "/" not in text and "." in text:
        return site_of(text) or text.lower()
    return site_of(text) or (urlsplit(text if "://" in text else f"//{text}").hostname or "").lower()


def detect_challenge(
    url: str = "",
    title: str = "",
    text: str = "",
    controls: list[dict[str, Any]] | None = None,
    blocked: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    """A login wall or an OTP prompt. None when the page is ordinary content."""
    body = " ".join((text or "").split())
    head = " ".join((title or "").split())
    kinds = [_kind_of(row) for row in (controls or [])]
    labels = " ".join(_label_of(row) for row in (controls or [])).casefold()
    blob = f"{head} {body} {labels}".casefold()
    has_password = "password" in kinds or any(word in blob for word in ("password", "парола", "passwort"))
    has_otp_field = any(token in labels for token in CODE_SEL) or "one-time-code" in labels
    asks_otp = has_otp_field or any(sign in blob for sign in OTP_SIGNS) or (bool(OTP_TITLE.search(head)) and (has_otp_field or len(body) < 400))
    if asks_otp and not has_password:
        return {"challenge_type": "otp_2fa", "fields": ["code"], "title": f"Код за {domain_of(url) or 'сайта'}"}
    wall = blocked if blocked and blocked.get("kind") == "login" else detect_block(None, head, body)
    login_wall = bool(wall and wall.get("kind") == "login") or has_password
    if login_wall:
        fields = ["username", "password"]
        return {"challenge_type": "login", "fields": fields, "title": f"Вход в {domain_of(url) or 'сайта'}"}
    if asks_otp:
        return {"challenge_type": "otp_2fa", "fields": ["code"], "title": f"Код за {domain_of(url) or 'сайта'}"}
    return None


def field_selector(controls: list[dict[str, Any]] | None, wanted: str) -> str:
    """Best selector for username, password or code. Falls back to a stable guess."""
    rows = list(controls or [])
    if wanted == "password":
        for row in rows:
            if _kind_of(row) == "password":
                return _pick(row) or "password"
        return "password"
    if wanted == "code":
        for row in rows:
            label = _label_of(row)
            if any(token in label for token in CODE_SEL) or "one-time-code" in label:
                return _pick(row) or "code"
        return "code"
    for row in rows:
        kind = _kind_of(row)
        label = _label_of(row)
        if kind in {"email", "text", "tel", "textbox"} and any(token in label for token in USER_SEL):
            return _pick(row) or "username"
    for row in rows:
        if _kind_of(row) in {"email", "text", "tel"}:
            return _pick(row) or "username"
    return "username"


def public_challenge(row: dict[str, Any]) -> dict[str, Any]:
    """What the chat card may see. Secrets never belong here."""
    return {
        "type": "site_login_required",
        "challenge_id": row["challenge_id"],
        "session_id": row.get("session_id"),
        "domain": row.get("domain"),
        "url": row.get("url"),
        "challenge_type": row.get("challenge_type"),
        "title": row.get("title") or f"Вход в {row.get('domain') or 'сайта'}",
        "fields": list(row.get("fields") or []),
        "has_saved_login": bool(row.get("has_saved_login")),
        "can_take_control": True,
        "take_control_url": row.get("take_control_url") or "/api/dot/computer/take-control",
        "return_url": "/api/dot/computer/return",
    }


def _kind_of(row: dict[str, Any]) -> str:
    return " ".join(str(row.get(key) or "") for key in ("type", "kind", "role")).casefold()


def _label_of(row: dict[str, Any]) -> str:
    return " ".join(str(row.get(key) or "") for key in ("name", "label", "placeholder", "text", "autocomplete", "id")).casefold()


def _pick(row: dict[str, Any]) -> str:
    for key in ("selector", "name", "id", "placeholder", "label"):
        value = str(row.get(key) or "").strip()
        if value:
            return value
    return ""
