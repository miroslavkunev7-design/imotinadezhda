"""Computer-specific URL guards on top of the shared SSRF checker."""

from __future__ import annotations

from urllib.parse import urlparse

from core.tools.ssrf import SSRFError, as_ip, assert_safe_url, is_public_ip

BLOCKED_SCHEMES = {"file", "javascript", "data", "about", "blob"}


def assert_computer_url(url: str) -> str:
    raw = (url or "").strip()
    parsed = urlparse(raw)
    scheme = (parsed.scheme or "").lower()
    if scheme in BLOCKED_SCHEMES or raw.lower().startswith(("file:", "javascript:", "data:")):
        raise SSRFError("file/javascript/data URL са блокирани")
    host = (parsed.hostname or "").lower()
    if host in {"127.0.0.1", "localhost", "::1"}:
        raise SSRFError("localhost е блокиран")
    literal = as_ip(host)
    if literal is not None and not is_public_ip(literal):
        raise SSRFError(f"вътрешен или reserved адрес е блокиран: {literal}")
    return assert_safe_url(raw)
