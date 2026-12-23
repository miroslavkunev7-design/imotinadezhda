"""Whose an address is, and the error a person can read."""

from __future__ import annotations

from urllib.parse import urlsplit

_SECOND_LEVEL = {"co", "com", "org", "net", "gov", "edu", "ac"}
# Под тези имена всеки може да има свой сайт, затова се сравнява цялото име.
_SHARED_HOSTS = {"github.io", "blogspot.com", "wordpress.com", "netlify.app", "vercel.app", "web.app", "pages.dev", "wixsite.com"}


def site_of(address: str) -> str:
    """„www.imot.bg/x“ → „imot.bg“: the part of the address that belongs to one owner."""
    try:
        host = (urlsplit(address if "://" in address else f"//{address}").hostname or "").lower().rstrip(".")
    except ValueError:
        return ""
    parts = host.split(".")
    if len(parts) <= 2 or parts[-1].isdigit() or ":" in host:
        return host
    if ".".join(parts[-2:]) in _SHARED_HOSTS:
        return host
    return ".".join(parts[-3 if parts[-2] in _SECOND_LEVEL and len(parts[-1]) == 2 else -2 :])


class ComputerError(RuntimeError):
    """Message in plain Bulgarian; `kind` is a block kind when the site is the cause."""

    def __init__(self, message: str, kind: str | None = None) -> None:
        super().__init__(message)
        self.kind = kind
