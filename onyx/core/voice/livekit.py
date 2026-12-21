"""Self-hosted LiveKit tokens and status. No LiveKit Cloud."""

from __future__ import annotations

import socket
import time
from typing import Any
from uuid import uuid4

import jwt

from core.config import Settings


class LiveKitError(RuntimeError):
    pass


def public_livekit_url(settings: Settings) -> str:
    if settings.onyx_livekit_url:
        return settings.onyx_livekit_url
    if settings.onyx_domain:
        return f"wss://{settings.onyx_domain}/livekit"
    return "ws://127.0.0.1:7880"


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
        raise LiveKitError("липсват LIVEKIT_API_KEY/SECRET")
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
