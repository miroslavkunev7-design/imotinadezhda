"""Routes for preferences, projects and search in old conversations."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from psycopg.errors import UniqueViolation
from pydantic import BaseModel, Field

from core.agents import is_isolated
from core.memory.history_search import snippet
from core.memory.preferences import KEYS, canonical_key, clean_value
from core.projects import STATUSES, ProjectError, relative_path, status_code, status_word
from core.textmatch import stems
from core.tools.documents import DocumentError


class PreferenceRequest(BaseModel):
    value: str = Field(min_length=1, max_length=300)


class ProjectRequest(BaseModel):
    agent_id: UUID | None = None
    name: str = Field(min_length=1, max_length=160)
    status: str = Field(default="active", max_length=40)
    summary: str | None = Field(default=None, max_length=4000)
    next_steps: str | None = Field(default=None, max_length=4000)
    instructions: str | None = Field(default=None, max_length=4000)


class ProjectPatch(BaseModel):
    agent_id: UUID | None = None
    name: str | None = Field(default=None, min_length=1, max_length=160)
    status: str | None = Field(default=None, max_length=40)
    summary: str | None = Field(default=None, max_length=4000)
    next_steps: str | None = Field(default=None, max_length=4000)
    instructions: str | None = Field(default=None, max_length=4000)


class ProjectFileRequest(BaseModel):
    agent_id: UUID | None = None
    path: str = Field(min_length=1, max_length=500)


class DecisionRequest(BaseModel):
    agent_id: UUID | None = None
    project_id: UUID | None = None
    topic: str = Field(min_length=1, max_length=200)
    decision: str = Field(min_length=1, max_length=2000)
    rationale: str | None = Field(default=None, max_length=2000)


def memory_router(
    require_auth: Callable[..., Any],
    *,
    engine: Any,
    db: Any,
    memory: Any,
    projects: Any,
    need_agent: Callable[[Any], dict[str, Any]],
    main_agent: Callable[[], dict[str, Any] | None],
    files_for: Callable[[Any], Any],
    jsonable: Callable[[Any], Any],
) -> APIRouter:
    router = APIRouter(dependencies=[Depends(require_auth)])

    def scope(agent_id: Any) -> tuple[str, bool]:
        """(agent id, has a private memory). Without an id the main agent is meant."""
        agent = need_agent(agent_id) if agent_id else main_agent()
        if not agent:
            raise HTTPException(status_code=404, detail="агентът не е намерен")
        return str(agent["id"]), is_isolated(agent)

    def written(isolated: bool) -> None:
        """The readable copy of the common memory follows every change made by hand."""
        if not isolated:
            memory.sync_files()

    def need_project(project_id: UUID, agent_id: Any) -> tuple[dict[str, Any], str, bool]:
        own, isolated = scope(agent_id)
        row = db.get_project(project_id, own, isolated)
        if not row:
            raise HTTPException(status_code=404, detail="проектът не е намерен")
        return row, own, isolated

    def project_view(row: dict[str, Any]) -> dict[str, Any]:
        return jsonable({**row, "status_label": status_word(row.get("status"))})

    # ------------------------------------------------------------------ preferences

    @router.get("/api/agents/{agent_id}/preferences")
    async def preferences(agent_id: UUID) -> dict[str, Any]:
        own, isolated = scope(agent_id)
        return {"ok": True, "keys": list(KEYS), "preferences": [jsonable(row) for row in db.list_preferences(own, isolated)]}

    @router.put("/api/agents/{agent_id}/preferences/{key}")
    async def set_preference(agent_id: UUID, key: str, body: PreferenceRequest) -> dict[str, Any]:
        own, isolated = scope(agent_id)
        name, value = canonical_key(key), clean_value(body.value)
        if not name or not value:
            raise HTTPException(status_code=400, detail="предпочитанието трябва да има име и стойност")
        row = db.upsert_preference(name, value, own, isolated)
        written(isolated)
        return {"ok": True, "preference": jsonable(row)}

    @router.delete("/api/agents/{agent_id}/preferences/{key}")
    async def forget_preference(agent_id: UUID, key: str) -> dict[str, Any]:
        own, isolated = scope(agent_id)
        if not db.delete_preference(key, own, isolated):
            raise HTTPException(status_code=404, detail="предпочитанието не е намерено")
        written(isolated)
        return {"ok": True, "deleted": True}

    # ------------------------------------------------------------------ old conversations

    @router.get("/api/sessions/search")
    async def search_sessions(
        q: str = Query(min_length=2, max_length=200),
        agent_id: UUID | None = None,
        limit: int = Query(default=20, ge=1, le=50),
    ) -> dict[str, Any]:
        """Conversations of one agent by title or by what was said in them, one row for each."""
        agent = need_agent(agent_id) if agent_id else main_agent()
        if not agent:
            return {"ok": True, "query": q, "results": []}
        own, unowned = str(agent["id"]), bool(agent.get("is_default"))
        text, terms = q.strip(), sorted(stems(q))
        found: dict[str, dict[str, Any]] = {}
        for row in db.list_sessions(own, include_unowned=unowned, limit=200):
            title = str(row.get("title") or "").lower()
            if text.lower() in title or (terms and set(terms) <= stems(title)):
                found[str(row["id"])] = {
                    "session_id": row["id"], "title": row.get("title"), "at": row.get("updated_at") or row.get("created_at"), "snippet": "", "role": None,
                }
        rows = db.search_messages(text, await memory.embed(text), agent_id=own, include_unowned=unowned, limit=limit * 5, terms=terms)
        for row in rows:
            # Търсене с няколко думи: съобщение само с една от тях не е намереното, освен ако е близко по смисъл.
            if not row["whole"] and row["cosine"] < 0.55 and row["hits"] < len(terms):
                continue
            view = found.setdefault(
                str(row["session_id"]),
                {"session_id": row["session_id"], "title": row.get("title"), "at": row["created_at"], "snippet": "", "role": None},
            )
            if not view["snippet"]:
                view.update(snippet=snippet(row["content"], terms, text, 180), role=row["role"], at=row["created_at"])
        return {"ok": True, "query": q, "results": [jsonable(row) for row in list(found.values())[:limit]]}

    # ------------------------------------------------------------------ projects

    @router.get("/api/projects")
    async def list_projects(agent_id: UUID | None = None) -> dict[str, Any]:
        return {"ok": True, "statuses": STATUSES, "projects": [project_view(row) for row in db.list_projects(*scope(agent_id))]}

    @router.post("/api/projects")
    async def create_project(body: ProjectRequest) -> dict[str, Any]:
        own, isolated = scope(body.agent_id)
        name = body.name.strip()
        if not name:
            raise HTTPException(status_code=400, detail="проектът трябва да има име")
        if any(row["name"].lower() == name.lower() for row in db.list_projects(own, isolated)):
            raise HTTPException(status_code=409, detail="вече има проект с това име")
        row = db.upsert_project(
            name=name, status=status_code(body.status), summary=body.summary, next_steps=body.next_steps,
            agent_id=own, isolated=isolated, instructions=body.instructions,
        )
        written(isolated)
        return {"ok": True, "project": project_view(row)}

    @router.get("/api/projects/{project_id}")
    async def project_details(project_id: UUID, agent_id: UUID | None = None) -> dict[str, Any]:
        row, own, isolated = need_project(project_id, agent_id)
        sessions = db.list_sessions(own, include_unowned=False, limit=50, project_id=project_id)
        return {
            "ok": True,
            "project": project_view(row),
            "decisions": [jsonable(item) for item in db.list_decisions(100, own, isolated, project_id=project_id)],
            "files": [jsonable(item) for item in db.list_project_files(project_id)],
            "sessions": [jsonable(item) for item in sessions],
        }

    @router.patch("/api/projects/{project_id}")
    async def change_project(project_id: UUID, body: ProjectPatch) -> dict[str, Any]:
        _row, _own, isolated = need_project(project_id, body.agent_id)
        patch = body.model_dump(exclude_unset=True, exclude={"agent_id"})
        if "name" in patch:
            patch["name"] = str(patch["name"] or "").strip()
            if not patch["name"]:
                raise HTTPException(status_code=400, detail="проектът трябва да има име")
        if "status" in patch:
            patch["status"] = status_code(patch["status"])
        if not patch:
            raise HTTPException(status_code=400, detail="няма какво да променя")
        try:
            row = db.update_project(project_id, patch)
        except UniqueViolation as exc:
            raise HTTPException(status_code=409, detail="вече има проект с това име") from exc
        written(isolated)
        return {"ok": True, "project": project_view(row)}

    @router.delete("/api/projects/{project_id}")
    async def delete_project(project_id: UUID, agent_id: UUID | None = None) -> dict[str, Any]:
        """The conversations and the files in the folder stay; only the project goes."""
        _row, _own, isolated = need_project(project_id, agent_id)
        db.delete_project(project_id)
        written(isolated)
        return {"ok": True, "deleted": True}

    @router.post("/api/projects/{project_id}/files")
    async def add_file(project_id: UUID, body: ProjectFileRequest) -> dict[str, Any]:
        row, own, _isolated = need_project(project_id, body.agent_id)
        try:
            path, title = relative_path(files_for(own), body.path)
        except (ProjectError, DocumentError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        file = db.add_project_file(project_id, path, title)
        engine.background(projects.read_file(file, str(row["agent_id"]) if row.get("agent_id") else own))
        return {"ok": True, "file": jsonable(file)}

    @router.delete("/api/projects/{project_id}/files/{file_id}")
    async def remove_file(project_id: UUID, file_id: UUID, agent_id: UUID | None = None) -> dict[str, Any]:
        need_project(project_id, agent_id)
        if not db.delete_project_file(project_id, file_id):
            raise HTTPException(status_code=404, detail="файлът не е намерен")
        return {"ok": True, "deleted": True}

    # ------------------------------------------------------------------ decisions

    @router.get("/api/decisions")
    async def decisions(agent_id: UUID | None = None, limit: int = Query(default=100, ge=1, le=500)) -> dict[str, Any]:
        return {"ok": True, "decisions": [jsonable(row) for row in db.list_decisions(limit, *scope(agent_id))]}

    @router.post("/api/decisions")
    async def add_decision(body: DecisionRequest) -> dict[str, Any]:
        own, isolated = scope(body.agent_id)
        if body.project_id:
            need_project(body.project_id, own)
        row = db.add_decision(
            topic=body.topic.strip(), decision=body.decision.strip(), rationale=body.rationale, agent_id=own, project_id=body.project_id
        )
        written(isolated)
        return {"ok": True, "decision": jsonable(row)}

    @router.delete("/api/decisions/{decision_id}")
    async def delete_decision(decision_id: UUID, agent_id: UUID | None = None) -> dict[str, Any]:
        own, isolated = scope(agent_id)
        if not db.delete_decision(decision_id, own, isolated):
            raise HTTPException(status_code=404, detail="решението не е намерено")
        written(isolated)
        return {"ok": True, "deleted": True}

    return router
