"""Computer-specific URL guards on top of the shared SSRF checker."""

from __future__ import annotations

import ipaddress
from urllib.parse import urlparse

from core.tools.ssrf import SSRFError, assert_safe_url

BLOCKED_SCHEMES = {"file", "javascript", "data", "about", "blob"}
_NAT64 = ipaddress.ip_network("64:ff9b::/96")

IPAddress = ipaddress.IPv4Address | ipaddress.IPv6Address


def assert_computer_url(url: str) -> str:
    raw = (url or "").strip()
    parsed = urlparse(raw)
    scheme = (parsed.scheme or "").lower()
    if scheme in BLOCKED_SCHEMES or raw.lower().startswith(("file:", "javascript:", "data:")):
        raise SSRFError("file/javascript/data URL са блокирани")
    host = (parsed.hostname or "").lower()
    if host in {"127.0.0.1", "localhost", "::1"}:
        raise SSRFError("localhost е блокиран")
    literal = _as_ip(host)
    if literal is not None and not is_public_ip(literal):
        raise SSRFError(f"вътрешен или reserved адрес е блокиран: {literal}")
    return assert_safe_url(raw)


def is_public_ip(value: str | IPAddress) -> bool:
    """True only for addresses on the open internet, also when an IPv4 is wrapped in IPv6."""
    ip = _as_ip(value) if isinstance(value, str) else value
    if ip is None:
        return False
    if isinstance(ip, ipaddress.IPv6Address):
        if ip.ipv4_mapped is not None:
            return is_public_ip(ip.ipv4_mapped)
        if ip in _NAT64:
            return is_public_ip(ipaddress.IPv4Address(int(ip) & 0xFFFFFFFF))
        if ip.sixtofour is not None and not is_public_ip(ip.sixtofour):
            return False
        if ip.is_site_local:
            return False
    # is_global also rules out 100.64.0.0/10, which VPNs such as Tailscale use.
    return ip.is_global and not (ip.is_multicast or ip.is_reserved or ip.is_unspecified or ip.is_loopback)


def _as_ip(value: str) -> IPAddress | None:
    try:
        return ipaddress.ip_address(value.split("%", 1)[0])
    except ValueError:
        return None
