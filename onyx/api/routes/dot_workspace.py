"""Per-Dot recurring tasks, lists, instructions and rules."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field

from core.dot_access import authorize_dot, owned_dot_id
from core.dot_tasks import DEFAULT_TZ, RULE_TYPES, SCHEDULE_TYPES, DotWorkspace, DotWorkspaceError


class TaskCreate(BaseModel):
    title: str = Field(min_length=1)
    criteria: str = Field(min_length=1)
    schedule_type: str
    schedule_expr: str = Field(min_length=1)
    timezone: str = DEFAULT_TZ
    enabled: bool = True


class TaskPatch(BaseModel):
    title: str | None = None
    criteria: str | None = None
    schedule_type: str | None = None
    schedule_expr: str | None = None
    timezone: str | None = None
    enabled: bool | None = None


class ListCreate(BaseModel):
    title: str = Field(min_length=1)
    description: str = ""
    icon: str = ""


class ListPatch(BaseModel):
    title: str | None = None
    description: str | None = None
    icon: str | None = None


class ItemCreate(BaseModel):
    text: str = Field(min_length=1)
    priority: int = 0
    notes: str = ""
    due_date: str | None = None


class ItemPatch(BaseModel):
    text: str | None = None
    checked: bool | None = None
    priority: int | None = None
    notes: str | None = None
    due_date: str | None = None


class InstructionsPut(BaseModel):
    instructions_text: str = ""
    tone: str = ""
    language: str = "bg"


class RuleCreate(BaseModel):
    rule_text: str = Field(min_length=1)
    rule_type: str = "always"
    priority: int = 0
    enabled: bool = True


class RulePatch(BaseModel):
    rule_text: str | None = None
    rule_type: str | None = None
    priority: int | None = None
    enabled: bool | None = None


def _tenant(header: str | None) -> str:
    value = (header or "").strip()
    return value or "default"


def _fail(exc: Exception) -> None:
    if isinstance(exc, DotWorkspaceError):
        raise HTTPException(status_code=exc.status, detail=exc.detail) from exc
    raise exc


def build_dot_workspace_router(
    workspace: DotWorkspace,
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

    def owned(dot_id: str) -> str:
        agent = need_agent(dot_id)
        return str(agent["id"])

    def owned_task_dot(dot_id: str, kind: str) -> str:
        return owned_dot_id(dot_id, kind=kind, agent_store=agent_store, settings=settings, need_agent=need_agent)

    @router.get("/api/dot/{dot_id}/tasks")
    async def list_tasks(
        dot_id: str,
        request: Request,
        x_onyx_tenant: str | None = Header(default=None),
        authorization: str | None = Header(default=None),
    ) -> dict[str, Any]:
        kind = kind_of(request, authorization)
        try:
            return workspace.list_tasks(owned_task_dot(dot_id, kind), tenant_id=_tenant(x_onyx_tenant))
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.post("/api/dot/{dot_id}/tasks")
    async def create_task(
        dot_id: str,
        body: TaskCreate,
        request: Request,
        x_onyx_tenant: str | None = Header(default=None),
        authorization: str | None = Header(default=None),
    ) -> dict[str, Any]:
        kind = kind_of(request, authorization)
        if body.schedule_type not in SCHEDULE_TYPES:
            raise HTTPException(status_code=400, detail="schedule_type трябва да е daily, weekly, interval или cron")
        try:
            return workspace.create_task(
                owned_task_dot(dot_id, kind),
                title=body.title,
                criteria=body.criteria,
                schedule_type=body.schedule_type,
                schedule_expr=body.schedule_expr,
                timezone_name=body.timezone,
                enabled=body.enabled,
                tenant_id=_tenant(x_onyx_tenant),
            )
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.get("/api/dot/{dot_id}/tasks/{task_id}")
    async def get_task(
        dot_id: str,
        task_id: str,
        request: Request,
        x_onyx_tenant: str | None = Header(default=None),
        authorization: str | None = Header(default=None),
    ) -> dict[str, Any]:
        kind = kind_of(request, authorization)
        try:
            return workspace.get_task(owned_task_dot(dot_id, kind), task_id, tenant_id=_tenant(x_onyx_tenant))
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.patch("/api/dot/{dot_id}/tasks/{task_id}")
    async def patch_task(
        dot_id: str,
        task_id: str,
        body: TaskPatch,
        request: Request,
        x_onyx_tenant: str | None = Header(default=None),
        authorization: str | None = Header(default=None),
    ) -> dict[str, Any]:
        kind = kind_of(request, authorization)
        try:
            return workspace.update_task(
                owned_task_dot(dot_id, kind),
                task_id,
                title=body.title,
                criteria=body.criteria,
                schedule_type=body.schedule_type,
                schedule_expr=body.schedule_expr,
                timezone_name=body.timezone,
                enabled=body.enabled,
                tenant_id=_tenant(x_onyx_tenant),
            )
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.post("/api/dot/{dot_id}/tasks/{task_id}/pause")
    async def pause_task(
        dot_id: str,
        task_id: str,
        request: Request,
        x_onyx_tenant: str | None = Header(default=None),
        authorization: str | None = Header(default=None),
    ) -> dict[str, Any]:
        kind = kind_of(request, authorization)
        try:
            return workspace.update_task(
                owned_task_dot(dot_id, kind),
                task_id,
                enabled=False,
                tenant_id=_tenant(x_onyx_tenant),
            )
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.post("/api/dot/{dot_id}/tasks/{task_id}/resume")
    async def resume_task(
        dot_id: str,
        task_id: str,
        request: Request,
        x_onyx_tenant: str | None = Header(default=None),
        authorization: str | None = Header(default=None),
    ) -> dict[str, Any]:
        kind = kind_of(request, authorization)
        try:
            return workspace.update_task(
                owned_task_dot(dot_id, kind),
                task_id,
                enabled=True,
                tenant_id=_tenant(x_onyx_tenant),
            )
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.delete("/api/dot/{dot_id}/tasks/{task_id}")
    async def delete_task(
        dot_id: str,
        task_id: str,
        request: Request,
        x_onyx_tenant: str | None = Header(default=None),
        authorization: str | None = Header(default=None),
    ) -> dict[str, Any]:
        kind = kind_of(request, authorization)
        try:
            return workspace.delete_task(owned_task_dot(dot_id, kind), task_id, tenant_id=_tenant(x_onyx_tenant))
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.post("/api/dot/{dot_id}/tasks/{task_id}/run")
    async def run_task(
        dot_id: str,
        task_id: str,
        request: Request,
        x_onyx_tenant: str | None = Header(default=None),
        authorization: str | None = Header(default=None),
    ) -> dict[str, Any]:
        kind = kind_of(request, authorization)
        try:
            result = await workspace.run_task(
                owned_task_dot(dot_id, kind), task_id, tenant_id=_tenant(x_onyx_tenant), trigger="manual"
            )
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise
        run = result.get("run") or {}
        return {"ok": result.get("ok", True), "run": run, "task": result.get("task")}

    @router.get("/api/dot/{dot_id}/tasks/{task_id}/runs")
    async def list_runs(
        dot_id: str,
        task_id: str,
        request: Request,
        x_onyx_tenant: str | None = Header(default=None),
        authorization: str | None = Header(default=None),
    ) -> dict[str, Any]:
        kind = kind_of(request, authorization)
        try:
            return workspace.list_runs(owned_task_dot(dot_id, kind), task_id, tenant_id=_tenant(x_onyx_tenant))
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.get("/api/dot/{dot_id}/tasks/{task_id}/timeline")
    async def task_timeline(
        dot_id: str,
        task_id: str,
        request: Request,
        x_onyx_tenant: str | None = Header(default=None),
        authorization: str | None = Header(default=None),
    ) -> dict[str, Any]:
        kind = kind_of(request, authorization)
        try:
            packed = workspace.list_runs(owned_task_dot(dot_id, kind), task_id, tenant_id=_tenant(x_onyx_tenant))
            return {
                "ok": True,
                "task_id": packed["task_id"],
                "runs": packed["runs"],
                "timeline": packed.get("timeline") or packed["runs"],
            }
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.get("/api/dot/{dot_id}/lists", dependencies=[Depends(require_auth)])
    async def list_lists(dot_id: str, x_onyx_tenant: str | None = Header(default=None)) -> dict[str, Any]:
        try:
            return workspace.list_lists(owned(dot_id), tenant_id=_tenant(x_onyx_tenant))
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.post("/api/dot/{dot_id}/lists", dependencies=[Depends(require_auth)])
    async def create_list(dot_id: str, body: ListCreate, x_onyx_tenant: str | None = Header(default=None)) -> dict[str, Any]:
        try:
            return workspace.create_list(
                owned(dot_id),
                title=body.title,
                description=body.description,
                icon=body.icon,
                tenant_id=_tenant(x_onyx_tenant),
            )
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.patch("/api/dot/{dot_id}/lists/{list_id}", dependencies=[Depends(require_auth)])
    async def patch_list(
        dot_id: str,
        list_id: str,
        body: ListPatch,
        x_onyx_tenant: str | None = Header(default=None),
    ) -> dict[str, Any]:
        try:
            return workspace.update_list(
                owned(dot_id),
                list_id,
                title=body.title,
                description=body.description,
                icon=body.icon,
                tenant_id=_tenant(x_onyx_tenant),
            )
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.delete("/api/dot/{dot_id}/lists/{list_id}", dependencies=[Depends(require_auth)])
    async def delete_list(dot_id: str, list_id: str, x_onyx_tenant: str | None = Header(default=None)) -> dict[str, Any]:
        try:
            return workspace.delete_list(owned(dot_id), list_id, tenant_id=_tenant(x_onyx_tenant))
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.post("/api/dot/{dot_id}/lists/{list_id}/items", dependencies=[Depends(require_auth)])
    async def create_item(
        dot_id: str,
        list_id: str,
        body: ItemCreate,
        x_onyx_tenant: str | None = Header(default=None),
    ) -> dict[str, Any]:
        try:
            return workspace.create_item(
                owned(dot_id),
                list_id,
                text=body.text,
                priority=body.priority,
                notes=body.notes,
                due_date=body.due_date,
                tenant_id=_tenant(x_onyx_tenant),
            )
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.patch("/api/dot/{dot_id}/lists/{list_id}/items/{item_id}", dependencies=[Depends(require_auth)])
    async def patch_item(
        dot_id: str,
        list_id: str,
        item_id: str,
        body: ItemPatch,
        x_onyx_tenant: str | None = Header(default=None),
    ) -> dict[str, Any]:
        try:
            return workspace.update_item(
                owned(dot_id),
                list_id,
                item_id,
                text=body.text,
                checked=body.checked,
                priority=body.priority,
                notes=body.notes,
                due_date=body.due_date,
                tenant_id=_tenant(x_onyx_tenant),
            )
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.delete("/api/dot/{dot_id}/lists/{list_id}/items/{item_id}", dependencies=[Depends(require_auth)])
    async def delete_item(
        dot_id: str,
        list_id: str,
        item_id: str,
        x_onyx_tenant: str | None = Header(default=None),
    ) -> dict[str, Any]:
        try:
            return workspace.delete_item(owned(dot_id), list_id, item_id, tenant_id=_tenant(x_onyx_tenant))
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.get("/api/dot/{dot_id}/instructions", dependencies=[Depends(require_auth)])
    async def get_instructions(dot_id: str, x_onyx_tenant: str | None = Header(default=None)) -> dict[str, Any]:
        try:
            return workspace.instructions_view(owned(dot_id), tenant_id=_tenant(x_onyx_tenant))
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.put("/api/dot/{dot_id}/instructions", dependencies=[Depends(require_auth)])
    async def put_instructions(
        dot_id: str,
        body: InstructionsPut,
        x_onyx_tenant: str | None = Header(default=None),
    ) -> dict[str, Any]:
        try:
            return workspace.put_instructions(
                owned(dot_id),
                instructions_text=body.instructions_text,
                tone=body.tone,
                language=body.language,
                tenant_id=_tenant(x_onyx_tenant),
            )
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.get("/api/dot/{dot_id}/rules", dependencies=[Depends(require_auth)])
    async def list_rules(dot_id: str, x_onyx_tenant: str | None = Header(default=None)) -> dict[str, Any]:
        try:
            return workspace.list_rules(owned(dot_id), tenant_id=_tenant(x_onyx_tenant))
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.post("/api/dot/{dot_id}/rules", dependencies=[Depends(require_auth)])
    async def create_rule(dot_id: str, body: RuleCreate, x_onyx_tenant: str | None = Header(default=None)) -> dict[str, Any]:
        if body.rule_type not in RULE_TYPES:
            raise HTTPException(status_code=400, detail="rule_type трябва да е always, never или condition")
        try:
            return workspace.create_rule(
                owned(dot_id),
                rule_text=body.rule_text,
                rule_type=body.rule_type,
                priority=body.priority,
                enabled=body.enabled,
                tenant_id=_tenant(x_onyx_tenant),
            )
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.patch("/api/dot/{dot_id}/rules/{rule_id}", dependencies=[Depends(require_auth)])
    async def patch_rule(
        dot_id: str,
        rule_id: str,
        body: RulePatch,
        x_onyx_tenant: str | None = Header(default=None),
    ) -> dict[str, Any]:
        if body.rule_type is not None and body.rule_type not in RULE_TYPES:
            raise HTTPException(status_code=400, detail="rule_type трябва да е always, never или condition")
        try:
            return workspace.update_rule(
                owned(dot_id),
                rule_id,
                rule_text=body.rule_text,
                rule_type=body.rule_type,
                priority=body.priority,
                enabled=body.enabled,
                tenant_id=_tenant(x_onyx_tenant),
            )
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    @router.delete("/api/dot/{dot_id}/rules/{rule_id}", dependencies=[Depends(require_auth)])
    async def delete_rule(dot_id: str, rule_id: str, x_onyx_tenant: str | None = Header(default=None)) -> dict[str, Any]:
        try:
            return workspace.delete_rule(owned(dot_id), rule_id, tenant_id=_tenant(x_onyx_tenant))
        except Exception as exc:  # noqa: BLE001
            _fail(exc)
            raise

    return router
