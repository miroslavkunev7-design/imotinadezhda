"""Per-Dot activity feed and proactivity preferences."""

from __future__ import annotations

from typing import Any

import secrets

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from pydantic import BaseModel, Field

from core.dot_activity import LEVELS, PAGE_LIMIT, DotActivity, DotActivityError


class MarkRead(BaseModel):
    event_ids: list[str] | None = None


class ProactivityPut(BaseModel):
    proactivity_level: str | None = None
    quiet_hours_start: str | None = None
    quiet_hours_end: str | None = None
    timezone: str | None = None
    allow_task_alerts: bool | None = None
    allow_handoff_alerts: bool | None = None
    allow_suggestions: bool | None = None
    daily_cap: int | None = Field(default=None, ge=0)


class ProactivityCheck(BaseModel):
    emit: bool = True
    kind: str = "checkin"


def _tenant(header: str | None) -> str:
    value = (header or "").strip()
    return value or "default"


def _fail(exc: Exception) -> None:
    if isinstance(exc, DotActivityError):
        raise HTTPException(status_code=exc.status, detail=exc.detail) from exc
    raise exc


def _flag(value: str | bool | None) -> bool:
    if isinstance(value, bool):
        return value
    return str(value or "").strip().lower() in {"1", "true", "yes", "on"}


def _site_dot_ids(settings: Any) -> list[str]:
    try:
        from core.site_dot_agents import get_store

        return get_store(settings).site_ids()
    except Exception:  # noqa: BLE001 - an empty site scope is safer than leaking studio events
        return []


def _same_token(given: str, expected: str) -> bool:
    if not given or not expected or expected == "CHANGE_ME" or len(given) != len(expected):
        return False
    return secrets.compare_digest(given.encode(), expected.encode())


def _token_kind(settings: Any, request: Request, authorization: str | None) -> str | None:
    given = (authorization or "").removeprefix("Bearer ").strip()
    site = str(getattr(settings, "onyx_site_token", "") or "")
    api = str(getattr(settings, "onyx_api_token", "") or "")
    # The studio key keeps the full tenant feed. A distinct site key is accepted and scoped.
    if _same_token(given, api):
        return "api"
    if _same_token(given, site):
        return "site"
    return None


def build_dot_activity_router(
    activity: DotActivity,
    require_auth: Any,
    need_agent: Any,
    settings: Any = None,
) -> APIRouter:
    router = APIRouter()

    def owned(dot_id: str) -> str:
        agent = need_agent(dot_id)
        return str(agent["id"])

    @router.get("/api/dot/activity/all")
    async def activity_all(
        request: Request,
        limit: int = Query(default=PAGE_LIMIT, ge=1, le=200),
        unread_only: str | bool = Query(default=False),
        x_onyx_tenant: str | None = Header(default=None),
        authorization: str | None = Header(default=None),
    ) -> dict[str, Any]:
        kind = _token_kind(settings, request, authorization) if settings is not None else None
        if kind is None:
            require_auth(request, authorization)
            kind = "api"
        try:
            scope = _site_dot_ids(settings) if kind == "site" else None
            return activity.list_all(
                tenant_id=_tenant(x_onyx_tenant),
                limit=limit,
                unread_only=_flag(unread_only),
                dot_ids=scope,
            )
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.get("/api/dot/{dot_id}/activity", dependencies=[Depends(require_auth)])
    async def activity_feed(
        dot_id: str,
        limit: int = Query(default=PAGE_LIMIT, ge=1, le=200),
        unread_only: str | bool = Query(default=False),
        x_onyx_tenant: str | None = Header(default=None),
    ) -> dict[str, Any]:
        try:
            return activity.list_events(
                owned(dot_id),
                tenant_id=_tenant(x_onyx_tenant),
                limit=limit,
                unread_only=_flag(unread_only),
            )
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.post("/api/dot/{dot_id}/activity/mark-read", dependencies=[Depends(require_auth)])
    async def mark_read(
        dot_id: str,
        body: MarkRead | None = None,
        x_onyx_tenant: str | None = Header(default=None),
    ) -> dict[str, Any]:
        payload = body or MarkRead()
        try:
            return activity.mark_read(owned(dot_id), event_ids=payload.event_ids, tenant_id=_tenant(x_onyx_tenant))
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.get("/api/dot/{dot_id}/proactivity", dependencies=[Depends(require_auth)])
    async def get_proactivity(dot_id: str, x_onyx_tenant: str | None = Header(default=None)) -> dict[str, Any]:
        try:
            return activity.get_prefs(owned(dot_id), tenant_id=_tenant(x_onyx_tenant))
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.put("/api/dot/{dot_id}/proactivity", dependencies=[Depends(require_auth)])
    async def put_proactivity(
        dot_id: str,
        body: ProactivityPut,
        x_onyx_tenant: str | None = Header(default=None),
    ) -> dict[str, Any]:
        if body.proactivity_level is not None and body.proactivity_level not in LEVELS:
            raise HTTPException(status_code=400, detail="proactivity_level трябва да е off, low, balanced или high")
        try:
            return activity.put_prefs(
                owned(dot_id),
                tenant_id=_tenant(x_onyx_tenant),
                proactivity_level=body.proactivity_level,
                quiet_hours_start=body.quiet_hours_start,
                quiet_hours_end=body.quiet_hours_end,
                timezone_name=body.timezone,
                allow_task_alerts=body.allow_task_alerts,
                allow_handoff_alerts=body.allow_handoff_alerts,
                allow_suggestions=body.allow_suggestions,
                daily_cap=body.daily_cap,
            )
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.post("/api/dot/{dot_id}/proactivity/check", dependencies=[Depends(require_auth)])
    async def check_proactivity(
        dot_id: str,
        body: ProactivityCheck | None = None,
        x_onyx_tenant: str | None = Header(default=None),
    ) -> dict[str, Any]:
        payload = body or ProactivityCheck()
        try:
            return activity.check_proactivity(
                owned(dot_id),
                tenant_id=_tenant(x_onyx_tenant),
                emit=payload.emit,
                kind=payload.kind or "checkin",
            )
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    return router
