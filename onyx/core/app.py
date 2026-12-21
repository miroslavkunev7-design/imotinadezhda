"""FastAPI agent core bound to localhost."""

from __future__ import annotations

import json
import secrets
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any, Literal
from uuid import UUID

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from core.automation.engine import AutomationEngine
from core.automation.runner import AutomationRunner
from core.automation.store import AutomationStore
from core.automation.webhooks import verify_webhook

from core.cognitive.loop import PlanActReflectLoop
from core.cognitive.modes import list_modes, mode_system_prompt, normalize_mode
from core.cognitive.router import CognitiveRouter
from core.cognitive.skills import SkillRegistry, skills_prompt
from core.config import Settings, get_settings
from core.db import Database
from core.llm import OllamaClient
from core.memory.embeddings import EmbeddingClient
from core.memory.manager import MemoryManager
from core.tools.registry import ToolRegistry


class ChatRequest(BaseModel):
    message: str = Field(min_length=1)
    session_id: UUID | None = None
    stream: bool = False
    mode: str = "ops"
    title: str | None = None
    depth: Literal["auto", "fast", "deep"] = "auto"
    include_reasoning: bool = False


class MemoryAddRequest(BaseModel):
    content: str = Field(min_length=1)
    category: str = "fact"
    importance: int = Field(default=3, ge=1, le=5)
    source_session_id: UUID | None = None


class ToolRunRequest(BaseModel):
    name: str = Field(min_length=1)
    arguments: dict[str, Any] = Field(default_factory=dict)


class AutomationCreateRequest(BaseModel):
    name: str | None = None
    slug: str | None = None
    text: str | None = None
    enabled: bool = True
    trigger_type: str | None = None
    trigger_config: dict[str, Any] = Field(default_factory=dict)
    prompt: str | None = None
    prompt_template: str | None = None
    description: str | None = None
    mode: str = "ops"
    max_retries: int = 3
    webhook_slug: str | None = None
    webhook_secret: str | None = None


class AutomationPatchRequest(BaseModel):
    name: str | None = None
    enabled: bool | None = None
    trigger_type: str | None = None
    trigger_config: dict[str, Any] | None = None
    prompt: str | None = None
    mode: str | None = None
    depth: str | None = None
    max_retries: int | None = None
    webhook_secret: str | None = None


def create_app(
    settings: Settings | None = None,
    db: Any | None = None,
    llm: Any | None = None,
    embeddings: Any | None = None,
    memory: MemoryManager | None = None,
    run_migrations: bool = True,
    router: CognitiveRouter | None = None,
    skills: SkillRegistry | None = None,
    loop: PlanActReflectLoop | None = None,
    tools: ToolRegistry | None = None,
    automation_store: AutomationStore | None = None,
    automation_runner: AutomationRunner | None = None,
    automation_engine: AutomationEngine | None = None,
    start_scheduler: bool = True,
) -> FastAPI:
    settings = settings or get_settings()
    db = db or Database(settings)
    llm = llm or OllamaClient(settings)
    embeddings = embeddings or EmbeddingClient(settings)
    memory = memory or MemoryManager(settings, db, llm, embeddings)
    router = router or CognitiveRouter(settings)
    skills = skills or SkillRegistry(settings.onyx_skills_dir)
    automation_store = automation_store or AutomationStore(db)
    automation_runner = automation_runner or AutomationRunner(automation_store, llm, tools=None, loop=None)
    automation_engine = automation_engine or AutomationEngine(settings, automation_store, automation_runner)
    tools = tools or ToolRegistry(
        settings,
        db=db,
        llm=llm,
        automation_store=automation_store,
        automation_runner=automation_runner,
        automation_engine=automation_engine,
    )
    automation_runner.tools = tools
    loop = loop or PlanActReflectLoop(llm, tools=tools)
    automation_runner.loop = loop

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        if hasattr(db, "open"):
            db.open()
        if run_migrations and hasattr(db, "apply_migrations"):
            db.apply_migrations()
        settings.onyx_memory_dir.mkdir(parents=True, exist_ok=True)
        settings.onyx_skills_dir.mkdir(parents=True, exist_ok=True)
        settings.onyx_workspace_dir.mkdir(parents=True, exist_ok=True)
        settings.onyx_inbox_dir.mkdir(parents=True, exist_ok=True)
        if start_scheduler:
            automation_engine.start()
        yield
        automation_engine.shutdown()
        if hasattr(db, "close"):
            db.close()

    app = FastAPI(title=settings.onyx_agent_name, version=settings.onyx_agent_version, lifespan=lifespan)
    app.state.settings = settings
    app.state.db = db
    app.state.llm = llm
    app.state.embeddings = embeddings
    app.state.memory = memory
    app.state.router = router
    app.state.skills = skills
    app.state.loop = loop
    app.state.tools = tools
    app.state.automation_store = automation_store
    app.state.automation_runner = automation_runner
    app.state.automation_engine = automation_engine

    def require_token(authorization: str | None = Header(default=None)) -> None:
        expected = settings.onyx_api_token
        if not authorization or not authorization.startswith("Bearer "):
            raise HTTPException(status_code=401, detail="липсва Bearer token")
        provided = authorization.removeprefix("Bearer ").strip()
        if not expected or not secrets.compare_digest(provided, expected):
            raise HTTPException(status_code=401, detail="невалиден token")

    @app.get("/api/health")
    async def health() -> JSONResponse:
        db_ok = False
        ollama_ok = False
        try:
            db_ok = bool(db.ping())
        except Exception:
            db_ok = False
        try:
            ollama_ok = bool(await llm.ping())
        except Exception:
            ollama_ok = False
        payload = {
            "status": "ok" if db_ok and ollama_ok else "degraded",
            "db": db_ok,
            "ollama": ollama_ok,
            "bind": f"{settings.onyx_api_host}:{settings.onyx_api_port}",
            "version": settings.onyx_agent_version,
            "agent_name": settings.onyx_agent_name,
        }
        return JSONResponse(payload, status_code=200 if db_ok and ollama_ok else 503)

    @app.get("/api/modes", dependencies=[Depends(require_token)])
    async def modes() -> dict[str, Any]:
        return {"ok": True, "modes": list_modes()}

    @app.get("/api/skills", dependencies=[Depends(require_token)])
    async def list_loaded_skills() -> dict[str, Any]:
        return {"ok": True, "skills": skills.list_skills()}

    @app.get("/api/tools", dependencies=[Depends(require_token)])
    async def list_tools() -> dict[str, Any]:
        return {"ok": True, "tools": tools.list_tools()}

    @app.post("/api/tools/run", dependencies=[Depends(require_token)])
    async def run_tool(body: ToolRunRequest) -> dict[str, Any]:
        return await tools.run(body.name, body.arguments)

    @app.get("/api/automations", dependencies=[Depends(require_token)])
    async def list_automations() -> dict[str, Any]:
        return {"ok": True, "automations": [_jsonable(row) for row in automation_store.list_automations()]}

    @app.post("/api/automations", dependencies=[Depends(require_token)])
    async def create_automation(body: AutomationCreateRequest) -> dict[str, Any]:
        from core.automation.nl_compiler import compile_nl_routine

        payload = body.model_dump()
        if body.text and not body.prompt and not body.prompt_template:
            compiled = compile_nl_routine(body.text)
            compiled.update({k: v for k, v in payload.items() if v not in (None, {}, [])})
            payload = compiled
        if not payload.get("prompt_template"):
            payload["prompt_template"] = payload.get("prompt")
        if not payload.get("webhook_slug"):
            payload["webhook_slug"] = payload.get("slug")
        if not payload.get("name") or not payload.get("prompt_template") or not payload.get("trigger_type"):
            raise HTTPException(status_code=400, detail="нужни са name, prompt_template и trigger_type или text")
        if not payload.get("webhook_slug"):
            payload["webhook_slug"] = str(payload["name"]).lower().replace(" ", "-")
        created = automation_store.create_automation(payload)
        if created.get("enabled"):
            automation_engine.schedule(created)
        return {"ok": True, "automation": _jsonable(created)}

    @app.patch("/api/automations/{automation_id}", dependencies=[Depends(require_token)])
    async def patch_automation(automation_id: str, body: AutomationPatchRequest) -> dict[str, Any]:
        updated = automation_store.update_automation(automation_id, body.model_dump())
        if not updated:
            raise HTTPException(status_code=404, detail="автоматизацията не е намерена")
        if updated.get("enabled"):
            automation_engine.schedule(updated)
        else:
            automation_engine.unschedule(automation_id)
        return {"ok": True, "automation": _jsonable(updated)}

    @app.delete("/api/automations/{automation_id}", dependencies=[Depends(require_token)])
    async def delete_automation(automation_id: str) -> dict[str, Any]:
        automation_engine.unschedule(automation_id)
        deleted = automation_store.delete_automation(automation_id)
        if not deleted:
            raise HTTPException(status_code=404, detail="автоматизацията не е намерена")
        return {"ok": True, "deleted": True}

    @app.post("/api/automations/{automation_id}/run", dependencies=[Depends(require_token)])
    async def run_automation(automation_id: str) -> dict[str, Any]:
        if not automation_store.get_automation(automation_id):
            raise HTTPException(status_code=404, detail="автоматизацията не е намерена")
        run = await automation_runner.run(automation_id, trigger_source="manual")
        return {"ok": True, "run": _jsonable(run)}

    @app.get("/api/automations/{automation_id}/runs", dependencies=[Depends(require_token)])
    async def list_automation_runs(automation_id: str) -> dict[str, Any]:
        return {"ok": True, "runs": [_jsonable(row) for row in automation_store.list_runs(automation_id)]}

    @app.get("/api/notifications", dependencies=[Depends(require_token)])
    async def list_notifications(unread_only: bool = False) -> dict[str, Any]:
        rows = automation_store.list_notifications(unread_only=unread_only)
        return {"ok": True, "notifications": [_jsonable(row) for row in rows]}

    @app.post("/api/notifications/{notification_id}/read", dependencies=[Depends(require_token)])
    async def read_notification(notification_id: str) -> dict[str, Any]:
        row = automation_store.mark_notification_read(notification_id)
        if not row:
            raise HTTPException(status_code=404, detail="известието не е намерено")
        return {"ok": True, "notification": _jsonable(row)}

    @app.post("/api/hooks/{slug}")
    async def automation_hook(
        slug: str,
        request: Request,
        authorization: str | None = Header(default=None),
        x_onyx_signature: str | None = Header(default=None, alias="X-Onyx-Signature"),
    ) -> dict[str, Any]:
        automation = automation_store.get_by_slug(slug)
        if not automation or automation.get("trigger_type") != "webhook" or not automation.get("enabled", True):
            raise HTTPException(status_code=404, detail="webhook автоматизацията не е намерена")
        body = await request.body()
        if not verify_webhook(
            expected_token=settings.onyx_api_token,
            authorization=authorization,
            signature=x_onyx_signature,
            body=body,
            webhook_secret=automation.get("webhook_secret"),
        ):
            raise HTTPException(status_code=401, detail="невалиден webhook подпис")
        payload = {}
        if body:
            try:
                payload = json.loads(body.decode("utf-8"))
            except json.JSONDecodeError:
                payload = {"raw": body.decode("utf-8", errors="replace")}
        run = await automation_runner.run(str(automation["id"]), trigger_source="webhook", payload=payload)
        return {"ok": True, "run": _jsonable(run)}

    @app.post("/api/memory/add", dependencies=[Depends(require_token)])
    async def memory_add(body: MemoryAddRequest) -> dict[str, Any]:
        row = await memory.add_memory(
            content=body.content,
            category=body.category,
            importance=body.importance,
            source_session_id=body.source_session_id,
        )
        return {"ok": True, "memory": _jsonable(row)}

    @app.get("/api/memory/search", dependencies=[Depends(require_token)])
    async def memory_search(
        q: str = Query(min_length=1),
        limit: int = Query(default=5, ge=1, le=20),
    ) -> dict[str, Any]:
        rows = await memory.search(q, limit=limit)
        return {"ok": True, "query": q, "results": [_jsonable(row) for row in rows]}

    @app.post("/api/chat", dependencies=[Depends(require_token)])
    async def chat(body: ChatRequest) -> Any:
        session = _resolve_session(db, body)
        session_id = session["id"]
        mode = normalize_mode(body.mode)
        decision = router.classify(body.message, mode=mode, depth=body.depth)
        matched = skills.match(body.message)
        db.add_message(session_id, "user", body.message)
        history = memory.session_history(session_id)
        relevant = await memory.search(body.message, limit=5)
        messages = _build_messages(
            memory.memory_context(relevant),
            history,
            mode=mode,
            skills_block=skills_prompt(matched),
            tools_block=tools.tools_prompt(),
        )

        if body.stream:
            return StreamingResponse(
                _stream_chat(
                    db,
                    llm,
                    memory,
                    session_id,
                    body.message,
                    messages,
                    decision.model,
                ),
                media_type="text/event-stream",
            )

        reasoning = None
        loop_result: dict[str, Any] = {}
        if decision.route == "deep":
            loop_result = await loop.run(
                messages,
                model=decision.model,
                include_reasoning=body.include_reasoning,
            )
            reply = str(loop_result.get("reply") or "")
            reasoning = loop_result.get("reasoning")
        else:
            reply = str(await llm.chat(messages, model=decision.model, stream=False))

        db.add_message(session_id, "assistant", reply, model_used=decision.model)
        extract = await memory.extract_after_chat(session_id, body.message, reply)
        payload: dict[str, Any] = {
            "ok": True,
            "session_id": str(session_id),
            "reply": reply,
            "model": decision.model,
            "route": decision.route,
            "mode": mode,
            "skills_used": [skill.slug for skill in matched],
            "tools_used": loop_result.get("tools_used", []) if decision.route == "deep" else [],
            "memory_used": [_jsonable(item) for item in relevant],
            "extract": extract,
        }
        if body.include_reasoning and reasoning is not None:
            payload["reasoning"] = reasoning
        return payload

    return app


def _resolve_session(db: Any, body: ChatRequest) -> dict[str, Any]:
    if body.session_id:
        session = db.get_session(body.session_id)
        if not session:
            raise HTTPException(status_code=404, detail="сесията не е намерена")
        return session
    return db.create_session(title=body.title, mode=normalize_mode(body.mode))


def _build_messages(
    memory_block: str,
    history: list[dict[str, Any]],
    mode: str = "ops",
    skills_block: str = "",
    tools_block: str = "",
) -> list[dict[str, str]]:
    messages = [
        {
            "role": "system",
            "content": (
                f"{mode_system_prompt(mode)}\n\n"
                "Използвай локалната памет, уменията и инструментите по-долу, ако са релевантни. "
                "Не измисляй факти.\n\n"
                f"Памет:\n{memory_block}\n\n"
                f"Умения:\n{skills_block}\n\n"
                f"Инструменти:\n{tools_block}"
            ),
        }
    ]
    for item in history:
        role = item.get("role") or "user"
        if role not in {"user", "assistant", "system"}:
            role = "user"
        messages.append({"role": role, "content": str(item.get("content") or "")})
    return messages


async def _stream_chat(
    db: Any,
    llm: Any,
    memory: MemoryManager,
    session_id: UUID,
    user_text: str,
    messages: list[dict[str, str]],
    model: str,
) -> AsyncIterator[str]:
    chunks: list[str] = []
    stream = llm.chat_stream(messages, model=model)
    async for token in stream:
        chunks.append(token)
        yield f"data: {json.dumps({'token': token}, ensure_ascii=False)}\n\n"
    reply = "".join(chunks).strip()
    if reply:
        db.add_message(session_id, "assistant", reply, model_used=model)
        await memory.extract_after_chat(session_id, user_text, reply)
    yield "data: {\"done\": true, \"session_id\": \"%s\"}\n\n" % session_id


def _jsonable(row: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for key, value in row.items():
        if isinstance(value, UUID):
            out[key] = str(value)
        else:
            out[key] = value if not hasattr(value, "isoformat") else value.isoformat()
    return out


app = create_app()


def main() -> None:
    import uvicorn

    settings = get_settings()
    uvicorn.run(
        "core.app:app",
        host=settings.onyx_api_host,
        port=settings.onyx_api_port,
        reload=False,
    )
