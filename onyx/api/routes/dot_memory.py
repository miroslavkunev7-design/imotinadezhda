"""Infinite chat history and editable long-term memory for every Dot."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from pydantic import BaseModel, Field

from core.dot_access import authorize_dot, owned_dot_id
from core.dot_memory import CATEGORIES, PAGE_LIMIT, DotMemory, DotMemoryError


class FactCreate(BaseModel):
    content: str = Field(min_length=1)
    category: str = "fact"
    pinned: bool = False


class FactPatch(BaseModel):
    content: str | None = None
    category: str | None = None
    pinned: bool | None = None


class MemorySearch(BaseModel):
    query: str = Field(min_length=1)
    limit: int = Field(default=10, ge=1, le=50)


class AgentHandoff(BaseModel):
    message: str | None = None
    content: str | None = None
    from_dot_id: str | None = None
    from_agent_id: str | None = None
    facts: list[dict[str, Any]] | None = None
    share_facts: bool = True


def _tenant(header: str | None) -> str:
    value = (header or "").strip()
    return value or "default"


def _fail(exc: Exception) -> None:
    if isinstance(exc, DotMemoryError):
        raise HTTPException(status_code=exc.status, detail=exc.detail) from exc
    raise exc


def build_dot_memory_router(
    memory: DotMemory,
    require_auth: Any,
    need_agent: Any,
    settings: Any = None,
    agent_store: Any = None,
) -> APIRouter:
    router = APIRouter()

    def kind_of(request: Request, authorization: str | None) -> str:
        if settings is None:
            require_auth(request, authorization)
            return "api"
        return authorize_dot(settings, request, authorization, require_auth)

    def owned(dot_id: str, kind: str) -> str:
        return owned_dot_id(dot_id, kind=kind, agent_store=agent_store, settings=settings, need_agent=need_agent)

    def owned_admin(dot_id: str) -> str:
        agent = need_agent(dot_id)
        return str(agent["id"])

    @router.get("/api/dot/{dot_id}/history")
    async def dot_history(
        dot_id: str,
        request: Request,
        before_id: str | None = None,
        limit: int = Query(default=PAGE_LIMIT, ge=1, le=200),
        x_onyx_tenant: str | None = Header(default=None),
        authorization: str | None = Header(default=None),
    ) -> dict[str, Any]:
        kind = kind_of(request, authorization)
        try:
            return memory.history(owned(dot_id, kind), before_id=before_id, limit=limit, tenant_id=_tenant(x_onyx_tenant))
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.get("/api/dot/{dot_id}/memory")
    async def get_dot_memory(
        dot_id: str,
        request: Request,
        x_onyx_tenant: str | None = Header(default=None),
        authorization: str | None = Header(default=None),
    ) -> dict[str, Any]:
        kind = kind_of(request, authorization)
        try:
            return memory.memory_view(owned(dot_id, kind), tenant_id=_tenant(x_onyx_tenant))
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.post("/api/dot/{dot_id}/memory")
    async def add_dot_memory(
        dot_id: str,
        body: FactCreate,
        request: Request,
        x_onyx_tenant: str | None = Header(default=None),
        authorization: str | None = Header(default=None),
    ) -> dict[str, Any]:
        kind = kind_of(request, authorization)
        if body.category not in CATEGORIES:
            raise HTTPException(status_code=400, detail="непозната категория")
        try:
            fact = memory.add_fact(
                owned(dot_id, kind),
                body.content,
                body.category,
                pinned=body.pinned,
                tenant_id=_tenant(x_onyx_tenant),
                embedding=await memory.aembed(body.content),
            )
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise
        return {"ok": True, "fact": fact}

    @router.patch("/api/dot/{dot_id}/memory/{fact_id}")
    async def patch_dot_memory(
        dot_id: str,
        fact_id: str,
        body: FactPatch,
        request: Request,
        x_onyx_tenant: str | None = Header(default=None),
        authorization: str | None = Header(default=None),
    ) -> dict[str, Any]:
        kind = kind_of(request, authorization)
        if body.category is not None and body.category not in CATEGORIES:
            raise HTTPException(status_code=400, detail="непозната категория")
        try:
            fact = memory.update_fact(
                owned(dot_id, kind),
                fact_id,
                content=body.content,
                category=body.category,
                pinned=body.pinned,
                tenant_id=_tenant(x_onyx_tenant),
            )
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise
        return {"ok": True, "fact": fact}

    @router.delete("/api/dot/{dot_id}/memory/{fact_id}")
    async def delete_dot_memory(
        dot_id: str,
        fact_id: str,
        request: Request,
        x_onyx_tenant: str | None = Header(default=None),
        authorization: str | None = Header(default=None),
    ) -> dict[str, Any]:
        kind = kind_of(request, authorization)
        try:
            return memory.delete_fact(owned(dot_id, kind), fact_id, tenant_id=_tenant(x_onyx_tenant))
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.post("/api/dot/{dot_id}/memory/compact")
    async def compact_dot_memory(
        dot_id: str,
        request: Request,
        x_onyx_tenant: str | None = Header(default=None),
        authorization: str | None = Header(default=None),
    ) -> dict[str, Any]:
        kind = kind_of(request, authorization)
        try:
            return memory.compact(owned(dot_id, kind), tenant_id=_tenant(x_onyx_tenant))
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.post("/api/dot/{dot_id}/memory/search")
    async def search_dot_memory(
        dot_id: str,
        body: MemorySearch,
        request: Request,
        x_onyx_tenant: str | None = Header(default=None),
        authorization: str | None = Header(default=None),
    ) -> dict[str, Any]:
        kind = kind_of(request, authorization)
        try:
            return memory.search(
                owned(dot_id, kind),
                body.query,
                limit=body.limit,
                tenant_id=_tenant(x_onyx_tenant),
                query_vec=await memory.aembed(body.query),
            )
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.post("/api/agents/{agent_id}/message", dependencies=[Depends(require_auth)])
    async def agent_message(
        agent_id: str,
        body: AgentHandoff,
        x_onyx_tenant: str | None = Header(default=None),
    ) -> dict[str, Any]:
        target = owned_admin(agent_id)
        source = body.from_dot_id or body.from_agent_id
        if not source:
            raise HTTPException(status_code=400, detail="липсва from_dot_id")
        source_id = owned_admin(source)
        text = (body.content or body.message or "").strip()
        if not text:
            raise HTTPException(status_code=400, detail="липсва съобщение")
        try:
            return memory.handoff(
                source_id,
                target,
                text,
                facts=body.facts,
                share_facts=body.share_facts,
                tenant_id=_tenant(x_onyx_tenant),
            )
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    return router
