"""Self-hosted LiveKit tokens and status. No LiveKit Cloud."""

from __future__ import annotations

import re
import socket
import time
from collections.abc import Callable
from typing import Any
from uuid import uuid4

import jwt

from core.config import Settings


class LiveKitError(RuntimeError):
    pass


_ROOM = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")


def public_livekit_url(settings: Settings) -> str:
    if settings.onyx_livekit_url:
        return settings.onyx_livekit_url
    if settings.onyx_domain:
        return f"wss://{settings.onyx_domain}/livekit"
    return local_livekit_url(settings)


def local_livekit_url(settings: Settings) -> str:
    """For programs on this server. The public address goes through the domain and its certificate for nothing."""
    return f"ws://{settings.onyx_livekit_host}:{settings.onyx_livekit_port}"


def room_service_token(settings: Settings) -> str:
    """A minute long, only for the list of open rooms."""
    now = int(time.time())
    claims = {"iss": settings.livekit_api_key, "sub": "onyx-agent", "nbf": now - 5, "exp": now + 60, "video": {"roomList": True}}
    return jwt.encode(claims, settings.livekit_api_secret, algorithm="HS256")


class WorkerWatch:
    """The last sign of life of the call worker, which is a separate service."""

    ALIVE_SECONDS = 40

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._seen: float | None = None
        self.calls = 0
        self.problem = ""

    def beat(self, calls: int, problem: str = "") -> None:
        self._seen, self.calls, self.problem = self._clock(), calls, problem[:200]

    def state(self) -> dict[str, Any]:
        alive = self._seen is not None and self._clock() - self._seen < self.ALIVE_SECONDS
        return {"alive": alive, "calls": self.calls if alive else 0, "problem": self.problem if alive else ""}


def call_readiness(status: dict[str, Any], worker: dict[str, Any], hears: bool, speaks: bool) -> tuple[bool, str]:
    """Whether a call would really be answered, and if not, the first thing that is missing in plain words."""
    checks = (
        (status["configured"], "Разговорите на живо още не са настроени на сървъра."),
        (status["reachable"], "Сървърът за разговори не отговаря."),
        (worker["alive"], "Агентът още не може да се включва в разговори, защото частта за тях не работи."),
        (not worker["problem"], f"{worker['problem'][:1].upper()}{worker['problem'][1:]}."),
        (hears, "Разпознаването на реч още не е инсталирано на сървъра."),
        (speaks, "Гласът на агента не работи в момента."),
    )
    return next(((False, reason) for good, reason in checks if not good), (True, ""))


def issue_livekit_token(
    settings: Settings,
    *,
    identity: str,
    room: str,
    agent_id: str | None = None,
    ttl_seconds: int = 3600,
) -> dict[str, Any]:
    api_key = settings.livekit_api_key
    api_secret = settings.livekit_api_secret
    if not api_key or not api_secret:
        raise LiveKitError("разговорите на живо още не са настроени на сървъра")
    if not _ROOM.fullmatch(room or ""):
        raise LiveKitError("името на стаята за разговор не се приема")
    now = int(time.time())
    payload = {
        "iss": api_key,
        "sub": identity,
        "nbf": now - 5,
        "exp": now + ttl_seconds,
        "name": identity,
        "metadata": agent_id or "",
        "video": {
            "roomJoin": True,
            "room": room,
            "canPublish": True,
            "canSubscribe": True,
            "canPublishData": True,
        },
    }
    token = jwt.encode(payload, api_secret, algorithm="HS256")
    return {
        "token": token,
        "url": public_livekit_url(settings),
        "room": room,
        "agent_id": agent_id,
    }


def livekit_status(settings: Settings) -> dict[str, Any]:
    reachable = False
    try:
        with socket.create_connection(
            (settings.onyx_livekit_host, settings.onyx_livekit_port),
            timeout=0.4,
        ):
            reachable = True
    except OSError:
        reachable = False
    configured = bool(settings.livekit_api_key and settings.livekit_api_secret)
    return {
        "configured": configured,
        "reachable": reachable,
        "url": public_livekit_url(settings),
        "host": settings.onyx_livekit_host,
        "port": settings.onyx_livekit_port,
        "cloud": False,
    }


def default_room(agent_id: str | None) -> str:
    suffix = (agent_id or "default").replace("-", "")[:12]
    return f"onyx-{suffix}-{uuid4().hex[:8]}"
