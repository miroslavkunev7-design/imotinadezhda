"""Site-token access and studio mapping for live DOT agents.

Site DOT ids are names such as ``dot`` or ``translator``. Studio memory, history
and activity rows live on UUID agents. This module maps one to the other and
lets a valid site key open only the site-owned DOT routes.
"""

from __future__ import annotations

import secrets
from typing import Any
from uuid import UUID

from fastapi import HTTPException, Request

SITE_DOT_PATHS = (
    "/history",
    "/memory",
    "/activity",
    "/activity/mark-read",
    "/proactivity",
    "/tasks",
)


def is_uuid(value: Any) -> bool:
    try:
        UUID(str(value))
    except (TypeError, ValueError, AttributeError):
        return False
    return True


def same_token(given: str, expected: str) -> bool:
    token = str(expected or "")
    if not given or not token or token == "CHANGE_ME" or len(given) != len(token):
        return False
    return secrets.compare_digest(given.encode(), token.encode())


def presented_token(request: Request | None, authorization: str | None) -> str:
    header = (authorization or "").strip()
    if header.lower().startswith("bearer "):
        return header[7:].strip()
    if header:
        return header
    if request is None:
        return ""
    return str(request.headers.get("x-site-key") or request.headers.get("X-Site-Key") or "").strip()


def token_kind(settings: Any, request: Request | None, authorization: str | None) -> str | None:
    given = presented_token(request, authorization)
    api = str(getattr(settings, "onyx_api_token", "") or "")
    site = str(getattr(settings, "onyx_site_token", "") or "")
    if same_token(given, api):
        return "api"
    if same_token(given, site):
        return "site"
    return None


def authorize_dot(
    settings: Any,
    request: Request,
    authorization: str | None,
    require_auth: Any,
) -> str:
    """Admin bearer, session cookie, or the site key. Returns ``api`` or ``site``."""
    kind = token_kind(settings, request, authorization)
    if kind:
        return kind
    require_auth(request, authorization)
    return "api"


def _site_store(settings: Any) -> Any:
    from core.site_dot_agents import get_store

    return get_store(settings)


def find_site_dot(settings: Any, dot_id: str) -> dict[str, Any] | None:
    wanted = str(dot_id or "").strip()
    if not wanted:
        return None
    try:
        store = _site_store(settings)
    except Exception:  # noqa: BLE001
        return None
    found = store.get_agent(wanted)
    if found:
        return found
    if is_uuid(wanted):
        for row in store.list_agents():
            if str(row.get("studio_id") or "") == wanted:
                return row
    return None


def _studio_by_slug_or_name(agent_store: Any, ident: str) -> dict[str, Any] | None:
    wanted = str(ident or "").strip()
    if not wanted or agent_store is None:
        return None
    if is_uuid(wanted):
        found = agent_store.get_agent(wanted)
        if found:
            return found
    lowered = wanted.lower()
    slug = wanted.lower().replace(" ", "-")
    for row in agent_store.list_agents():
        if str(row.get("id")) == wanted:
            return row
        if str(row.get("slug") or "").lower() in {lowered, slug}:
            return row
        if str(row.get("name") or "").lower() == lowered:
            return row
        if str(row.get("site_dot_id") or "") == wanted:
            return row
    return None


def ensure_studio_agent(agent_store: Any, site_agent: dict[str, Any], settings: Any | None = None) -> dict[str, Any]:
    """A studio UUID agent for this site DOT, with the full tool set unless a toggle blocked one."""
    if agent_store is None:
        raise HTTPException(status_code=404, detail="агентът не е намерен")
    studio_id = str(site_agent.get("studio_id") or "").strip()
    if studio_id:
        found = agent_store.get_agent(studio_id)
        if found:
            return found
    ident = str(site_agent.get("id") or "").strip()
    found = _studio_by_slug_or_name(agent_store, ident) or _studio_by_slug_or_name(
        agent_store, str(site_agent.get("name") or "")
    )
    if found is None:
        slug = ident.lower().replace(" ", "-") or str(site_agent.get("name") or "dot").lower().replace(" ", "-")
        found = agent_store.create_agent(
            {
                "name": str(site_agent.get("name") or ident or "DOT"),
                "slug": slug,
                "role": "site-dot",
                "system_prompt": str(site_agent.get("system_prompt") or f"Ти си {site_agent.get('name') or 'DOT'}."),
                "memory_scope": "isolated",
                "allowed_tools": list(site_agent.get("allowed_tools") or []),
            }
        )
    if settings is not None and ident:
        try:
            store = _site_store(settings)
            if str(site_agent.get("studio_id") or "") != str(found["id"]):
                store.update_agent(ident, {"studio_id": str(found["id"])})
        except Exception:  # noqa: BLE001 - history still works from the studio row
            pass
    return found


def resolve_studio_dot(
    dot_id: str,
    *,
    agent_store: Any,
    settings: Any,
    site_only: bool,
) -> dict[str, Any]:
    """Studio agent for a UUID, slug, site id or site name."""
    wanted = str(dot_id or "").strip()
    site_agent = find_site_dot(settings, wanted) if settings is not None else None
    if site_only:
        if site_agent is None:
            raise HTTPException(status_code=404, detail="агентът не е намерен")
        return ensure_studio_agent(agent_store, site_agent, settings)
    if site_agent is not None:
        return ensure_studio_agent(agent_store, site_agent, settings)
    found = _studio_by_slug_or_name(agent_store, wanted)
    if not found:
        raise HTTPException(status_code=404, detail="агентът не е намерен")
    return found


def site_activity_ids(settings: Any, agent_store: Any) -> list[str]:
    """UUID ids Postgres can store. Site slugs such as ``dot`` are mapped first."""
    ids: list[str] = []
    try:
        store = _site_store(settings)
        rows = store.list_agents()
    except Exception:  # noqa: BLE001
        return []
    for row in rows:
        ident = str(row.get("id") or "").strip()
        try:
            studio = ensure_studio_agent(agent_store, row, settings)
        except Exception:  # noqa: BLE001
            studio = None
        for candidate in (str((studio or {}).get("id") or ""), ident, str(row.get("studio_id") or "")):
            if candidate and is_uuid(candidate) and candidate not in ids:
                ids.append(candidate)
    return ids


def owned_dot_id(
    dot_id: str,
    *,
    kind: str,
    agent_store: Any,
    settings: Any,
    need_agent: Any,
) -> str:
    if kind == "site":
        return str(resolve_studio_dot(dot_id, agent_store=agent_store, settings=settings, site_only=True)["id"])
    try:
        return str(resolve_studio_dot(dot_id, agent_store=agent_store, settings=settings, site_only=False)["id"])
    except HTTPException:
        agent = need_agent(dot_id)
        return str(agent["id"])
