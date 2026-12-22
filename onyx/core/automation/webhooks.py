"""Webhook auth: Bearer constant-time compare or HMAC-SHA256 signature."""

from __future__ import annotations

import hashlib
import hmac
import secrets


def verify_webhook(
    *,
    expected_token: str,
    authorization: str | None,
    signature: str | None,
    body: bytes,
    webhook_secret: str | None = None,
) -> bool:
    if authorization and authorization.startswith("Bearer "):
        # Сравняват се байтове: с текст на кирилица compare_digest гърми.
        provided = authorization.removeprefix("Bearer ").strip().encode("utf-8")
        if expected_token and secrets.compare_digest(provided, expected_token.encode("utf-8")):
            return True
        if webhook_secret and secrets.compare_digest(provided, webhook_secret.encode("utf-8")):
            return True
    secret = webhook_secret or expected_token
    if signature and secret:
        digest = hmac.new(secret.encode("utf-8"), body, hashlib.sha256).hexdigest()
        candidate = signature.removeprefix("sha256=").strip()
        if hmac.compare_digest(candidate.encode("utf-8"), digest.encode("ascii")):
            return True
    return False
