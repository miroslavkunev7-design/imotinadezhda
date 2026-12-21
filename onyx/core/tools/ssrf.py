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


def _assert_public_ip(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> None:
    if (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_reserved
        or ip.is_multicast
        or ip.is_unspecified
        or ip in ipaddress.ip_network("127.0.0.0/8")
        or ip in ipaddress.ip_network("10.0.0.0/8")
        or ip in ipaddress.ip_network("172.16.0.0/12")
        or ip in ipaddress.ip_network("192.168.0.0/16")
        or ip in ipaddress.ip_network("169.254.0.0/16")
        or ip == ipaddress.ip_address("::1")
    ):
        raise SSRFError(f"вътрешен или reserved адрес е блокиран: {ip}")
