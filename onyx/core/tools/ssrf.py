"""SSRF guards for outbound browse/search fetches."""

from __future__ import annotations

import ipaddress
import socket
from urllib.parse import urlparse

BLOCKED_HOSTS = {
    "localhost",
    "localhost.localdomain",
    "ip6-localhost",
    "metadata.google.internal",
}
IPAddress = ipaddress.IPv4Address | ipaddress.IPv6Address
_NAT64 = ipaddress.ip_network("64:ff9b::/96")


class SSRFError(ValueError):
    pass


def assert_safe_url(url: str) -> str:
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"}:
        raise SSRFError("разрешени са само http/https URL адреси")
    host = (parsed.hostname or "").strip().lower().rstrip(".")
    if not host:
        raise SSRFError("липсва hostname")
    if host in BLOCKED_HOSTS or host.endswith(".localhost"):
        raise SSRFError("localhost е блокиран")
    _assert_public_host(host)
    return url


def _assert_public_host(host: str) -> None:
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        ip = None
    if ip is not None:
        _assert_public_ip(ip)
        return

    try:
        infos = socket.getaddrinfo(host, None)
    except socket.gaierror as exc:
        raise SSRFError(f"DNS грешка за {host}") from exc
    if not infos:
        raise SSRFError(f"няма DNS запис за {host}")
    for info in infos:
        address = info[4][0]
        _assert_public_ip(ipaddress.ip_address(address))


def _assert_public_ip(ip: IPAddress) -> None:
    if not is_public_ip(ip):
        raise SSRFError(f"вътрешен или reserved адрес е блокиран: {ip}")


def is_public_ip(value: str | IPAddress) -> bool:
    """True only for addresses on the open internet, also when an IPv4 is wrapped in IPv6."""
    ip = as_ip(value) if isinstance(value, str) else value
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


def as_ip(value: str) -> IPAddress | None:
    try:
        return ipaddress.ip_address(value.split("%", 1)[0])
    except ValueError:
        return None
