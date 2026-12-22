"""FastAPI agent core bound to localhost."""

from __future__ import annotations

import base64
import json
import re
import secrets
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any, Literal
from uuid import UUID, uuid4

from fastapi import Depends, FastAPI, File, Header, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from core.agents import AgentStore
from core.auth import COOKIE_NAME, AuthService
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
from core.files import resolve_download, save_upload
from core.llm import OllamaClient
from core.memory.embeddings import EmbeddingClient
from core.memory.manager import MemoryManager
from core.system import system_stats
from core.tools.documents import DocumentError
from core.tools.registry import ToolRegistry
from core.car_import import calculate_turnkey_import
from core.computer.session import ComputerError, ComputerRuntime
from core.domain.auto_import import analyze_listing, listing_context
from core.tools.ssrf import SSRFError
from core.domain.property_auctions import PropertyWatchStore, auction_prompt, extract_auction, remind_due_auctions
from core.permissions import PRESETS, PermissionStore
from core.skills.proposals import ProposalError, ProposalStore, decline_proposal, install_proposal, workspace_skills_dir
from core.visual_cards import VisualCardError, VisualCardStore, toggle_subtask, validate_card
from core.teachings import TeachingStore, parse_teach_command, teachings_prompt
from core.sleep.consolidate import NightConsolidator
from core.voice.livekit import LiveKitError, default_room, issue_livekit_token, livekit_status
from core.voice.stt import SpeechToText, VoiceError
from core.voice.tts import TextToSpeech
from ops.watchdog import Watchdog


class ChatRequest(BaseModel):
    message: str = Field(min_length=1)
    session_id: UUID | None = None
    stream: bool = False
    mode: str | None = None
    title: str | None = None
    depth: Literal["auto", "fast", "deep"] | None = None
    include_reasoning: bool = False
    agent_id: UUID | None = None


class MemoryAddRequest(BaseModel):
    content: str = Field(min_length=1)
    category: str = "fact"
    importance: int = Field(default=3, ge=1, le=5)
    source_session_id: UUID | None = None


class ToolRunRequest(BaseModel):
    name: str = Field(min_length=1)
    arguments: dict[str, Any] = Field(default_factory=dict)
    agent_id: UUID | None = None


class PermissionUpdateRequest(BaseModel):
    tool_name: str | None = None
    policy: str | None = None
    agent_id: UUID | None = None
    updates: list[dict[str, Any]] = Field(default_factory=list)
    preset: str | None = None


class SkillProposalRequest(BaseModel):
    kind: str = "skill"
    slug: str = Field(min_length=1)
    title: str = Field(min_length=1)
    description: str = Field(min_length=1)
    skill_markdown: str | None = None
    tool_name: str | None = None
    agent_id: UUID | None = None
    conversation_id: UUID | None = None


class VisualCardCreateRequest(BaseModel):
    topic: str = "Onyx план"
    card_type: str = "composite"
    conversation_id: UUID | None = None
    payload: dict[str, Any] | None = None


class VisualSubtaskRequest(BaseModel):
    subtask_id: str = Field(min_length=1)
    done: bool


class AgentSettingsRequest(BaseModel):
    skills: list[str] | None = None
    notifications_enabled: bool | None = None
    piper_voice: str | None = None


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


class LoginRequest(BaseModel):
    password: str = Field(min_length=1)


class AgentCreateRequest(BaseModel):
    name: str = Field(min_length=1)
    slug: str | None = None
    icon: str | None = None
    role: str | None = None
    system_prompt: str | None = None
    default_mode: str = "ops"
    default_depth: str = "auto"
    allowed_tools: list[str] = Field(default_factory=list)
    memory_scope: Literal["shared", "isolated"] = "shared"


class AgentPatchRequest(BaseModel):
    name: str | None = None
    slug: str | None = None
    icon: str | None = None
    role: str | None = None
    system_prompt: str | None = None
    default_mode: str | None = None
    default_depth: str | None = None
    allowed_tools: list[str] | None = None
    memory_scope: Literal["shared", "isolated"] | None = None


class DelegateRequest(BaseModel):
    message: str = Field(min_length=1)
    stream: bool = False


class TtsRequest(BaseModel):
    text: str = Field(min_length=1)


class LivekitTokenRequest(BaseModel):
    room: str | None = None
    agent_id: UUID | None = None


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
    agent_store: AgentStore | None = None,
    stt: SpeechToText | None = None,
    tts: TextToSpeech | None = None,
    computer: ComputerRuntime | None = None,
    start_scheduler: bool = True,
) -> FastAPI:
    settings = settings or get_settings()
    db = db or Database(settings)
    llm = llm or OllamaClient(settings)
    embeddings = embeddings or EmbeddingClient(settings)
    memory = memory or MemoryManager(settings, db, llm, embeddings)
    router = router or CognitiveRouter(settings)
    skills = skills or SkillRegistry(
        settings.onyx_skills_dir,
        extra_dirs=[settings.onyx_workspace_dir / "skills"],
    )
    automation_store = automation_store or AutomationStore(db)
    automation_runner = automation_runner or AutomationRunner(automation_store, llm, tools=None, loop=None)
    automation_engine = automation_engine or AutomationEngine(settings, automation_store, automation_runner)
    permissions = PermissionStore(db)
    proposals = ProposalStore(db)
    visual_cards = VisualCardStore(db)
    teachings = TeachingStore(db)
    watches = PropertyWatchStore(db)
    tools = tools or ToolRegistry(
        settings,
        db=db,
        llm=llm,
        automation_store=automation_store,
        automation_runner=automation_runner,
        automation_engine=automation_engine,
        permissions=permissions,
        proposals=proposals,
        visual_cards=visual_cards,
    )
    computer = computer or ComputerRuntime(settings)
    tools.permissions = permissions
    tools.proposals = proposals
    tools.visual_cards = visual_cards
    tools.computer = computer
    automation_runner.tools = tools
    loop = loop or PlanActReflectLoop(llm, tools=tools)
    automation_runner.loop = loop
    agent_store = agent_store or AgentStore(db)
    stt = stt or SpeechToText(settings)
    tts = tts or TextToSpeech(settings)
    consolidator = NightConsolidator(settings, db, llm, automation_store)
    watchdog = Watchdog(settings, automation_store)
    automation_engine.sleep_runner = consolidator.run
    auth = AuthService(settings)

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
    app.state.agent_store = agent_store
    app.state.stt = stt
    app.state.tts = tts
    app.state.consolidator = consolidator
    app.state.watchdog = watchdog
    app.state.permissions = permissions
    app.state.proposals = proposals
    app.state.visual_cards = visual_cards
    app.state.teachings = teachings
    app.state.watches = watches
    app.state.computer = computer
    app.state.auth = auth

    def require_auth(
        request: Request,
        authorization: str | None = Header(default=None),
    ) -> None:
        expected = settings.onyx_api_token
        if authorization and authorization.startswith("Bearer "):
            provided = authorization.removeprefix("Bearer ").strip()
            if expected and secrets.compare_digest(provided, expected):
                return
            raise HTTPException(status_code=401, detail="невалиден token")
        cookie = request.cookies.get(COOKIE_NAME)
        if auth.read_token(cookie):
            return
        raise HTTPException(status_code=401, detail="липсва Bearer token или сесия")

    def _client_key(request: Request) -> str:
        if request.client and request.client.host:
            return request.client.host
        return "unknown"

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

    @app.post("/api/auth/login")
    async def login(body: LoginRequest, request: Request) -> JSONResponse:
        key = _client_key(request)
        if auth.too_many_failures(key):
            raise HTTPException(status_code=429, detail="твърде много неуспешни входове")
        if not auth.password_ok(body.password):
            auth.record_failure(key)
            raise HTTPException(status_code=401, detail="грешна парола")
        auth.clear_failures(key)
        token = auth.issue_token()
        response = JSONResponse({"ok": True, "user": "miro"})
        response.set_cookie(
            COOKIE_NAME,
            token,
            httponly=True,
            samesite="lax",
            secure=bool(settings.onyx_cookie_secure),
            path="/",
            max_age=12 * 3600,
        )
        return response

    @app.post("/api/auth/logout", dependencies=[Depends(require_auth)])
    async def logout() -> JSONResponse:
        response = JSONResponse({"ok": True})
        response.delete_cookie(COOKIE_NAME, path="/")
        return response

    @app.get("/api/auth/me", dependencies=[Depends(require_auth)])
    async def me() -> dict[str, Any]:
        return {"ok": True, "user": "miro"}

    @app.get("/api/modes", dependencies=[Depends(require_auth)])
    async def modes() -> dict[str, Any]:
        return {"ok": True, "modes": list_modes()}

    @app.get("/api/skills", dependencies=[Depends(require_auth)])
    async def list_loaded_skills(agent_id: str | None = None) -> dict[str, Any]:
        rows = skills.list_skills()
        if agent_id:
            enabled = set(permissions.get_settings(agent_id).get("skills") or [])
            if enabled:
                rows = [row for row in rows if row.get("slug") in enabled or not str(row.get("path") or "").endswith("SKILL.md")]
                installed = [row for row in skills.list_skills() if row.get("slug") in enabled]
                known = {row["slug"] for row in rows}
                for row in installed:
                    if row["slug"] not in known:
                        rows.append(row)
        return {"ok": True, "skills": rows}

    @app.get("/api/tools", dependencies=[Depends(require_auth)])
    async def list_tools() -> dict[str, Any]:
        return {"ok": True, "tools": tools.list_tools()}

    @app.post("/api/tools/run", dependencies=[Depends(require_auth)])
    async def run_tool(body: ToolRunRequest) -> dict[str, Any]:
        previous = tools.current_agent_id
        tools.current_agent_id = str(body.agent_id) if body.agent_id else None
        try:
            return await tools.run(body.name, body.arguments, agent_id=str(body.agent_id) if body.agent_id else None)
        finally:
            tools.current_agent_id = previous

    @app.get("/api/computer/status", dependencies=[Depends(require_auth)])
    async def computer_status() -> dict[str, Any]:
        return computer.status()

    @app.post("/api/computer/navigate", dependencies=[Depends(require_auth)])
    async def computer_navigate(body: dict[str, Any]) -> dict[str, Any]:
        try:
            return computer.navigate(str(body.get("url") or ""))
        except (SSRFError, ComputerError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/computer/action", dependencies=[Depends(require_auth)])
    async def computer_action(body: dict[str, Any]) -> dict[str, Any]:
        try:
            return computer.action(str(body.get("action") or ""), body)
        except (SSRFError, ComputerError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.get("/api/computer/screenshot", dependencies=[Depends(require_auth)])
    async def computer_screenshot(name: str | None = None) -> FileResponse:
        try:
            path = computer.screenshot_path(name)
        except ComputerError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return FileResponse(path)

    @app.post("/api/computer/stop", dependencies=[Depends(require_auth)])
    async def computer_stop() -> dict[str, Any]:
        return computer.stop()

    @app.get("/api/computer/history", dependencies=[Depends(require_auth)])
    async def computer_history() -> dict[str, Any]:
        return {"ok": True, "history": computer.history}

    @app.get("/api/system/stats", dependencies=[Depends(require_auth)])
    async def stats() -> dict[str, Any]:
        payload = await system_stats(settings)
        return {"ok": True, **payload}

    @app.post("/api/sleep/run", dependencies=[Depends(require_auth)])
    async def sleep_run() -> dict[str, Any]:
        return await consolidator.run()

    @app.get("/api/system/watchdog", dependencies=[Depends(require_auth)])
    async def watchdog_status() -> dict[str, Any]:
        return {"ok": True, "report": watchdog.last_or_live()}

    @app.post("/api/files/upload", dependencies=[Depends(require_auth)])
    async def upload_file(file: UploadFile = File(...)) -> dict[str, Any]:
        try:
            saved = save_upload(settings, file.filename or "upload.bin", await file.read())
        except DocumentError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"ok": True, **saved}

    @app.get("/api/files/outputs/{filename}", dependencies=[Depends(require_auth)])
    async def download_output(filename: str) -> FileResponse:
        try:
            target = resolve_download(settings, f"outputs/{filename}")
        except DocumentError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        media = "application/pdf" if target.suffix.lower() == ".pdf" else None
        return FileResponse(target, media_type=media, filename=target.name)

    @app.get("/api/files/download", dependencies=[Depends(require_auth)])
    async def download_file(path: str = Query(min_length=1)) -> FileResponse:
        try:
            target = resolve_download(settings, path)
        except DocumentError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return FileResponse(target)

    @app.get("/api/agents", dependencies=[Depends(require_auth)])
    async def list_agents() -> dict[str, Any]:
        return {"ok": True, "agents": [_jsonable(row) for row in agent_store.list_agents()]}

    @app.post("/api/agents", dependencies=[Depends(require_auth)])
    async def create_agent(body: AgentCreateRequest) -> dict[str, Any]:
        try:
            created = agent_store.create_agent(body.model_dump())
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"ok": True, "agent": _jsonable(created)}

    @app.patch("/api/agents/{agent_id}", dependencies=[Depends(require_auth)])
    async def patch_agent(agent_id: str, body: AgentPatchRequest) -> dict[str, Any]:
        updated = agent_store.update_agent(agent_id, body.model_dump())
        if not updated:
            raise HTTPException(status_code=404, detail="агентът не е намерен")
        return {"ok": True, "agent": _jsonable(updated)}

    @app.delete("/api/agents/{agent_id}", dependencies=[Depends(require_auth)])
    async def delete_agent(agent_id: str) -> dict[str, Any]:
        try:
            deleted = agent_store.delete_agent(agent_id)
        except PermissionError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from exc
        if not deleted:
            raise HTTPException(status_code=404, detail="агентът не е намерен")
        return {"ok": True, "deleted": True}

    @app.post("/api/agents/{agent_id}/delegate", dependencies=[Depends(require_auth)])
    async def delegate_agent(agent_id: str, body: DelegateRequest) -> Any:
        agent = agent_store.get_agent(agent_id)
        if not agent:
            raise HTTPException(status_code=404, detail="агентът не е намерен")
        chat_body = ChatRequest(
            message=body.message,
            stream=body.stream,
            agent_id=UUID(str(agent["id"])),
        )
        return await _handle_chat(chat_body)

    @app.get("/api/automations", dependencies=[Depends(require_auth)])
    async def list_automations() -> dict[str, Any]:
        return {"ok": True, "automations": [_jsonable(row) for row in automation_store.list_automations()]}

    @app.post("/api/automations", dependencies=[Depends(require_auth)])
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

    @app.patch("/api/automations/{automation_id}", dependencies=[Depends(require_auth)])
    async def patch_automation(automation_id: str, body: AutomationPatchRequest) -> dict[str, Any]:
        updated = automation_store.update_automation(automation_id, body.model_dump())
        if not updated:
            raise HTTPException(status_code=404, detail="автоматизацията не е намерена")
        if updated.get("enabled"):
            automation_engine.schedule(updated)
        else:
            automation_engine.unschedule(automation_id)
        return {"ok": True, "automation": _jsonable(updated)}

    @app.delete("/api/automations/{automation_id}", dependencies=[Depends(require_auth)])
    async def delete_automation(automation_id: str) -> dict[str, Any]:
        automation_engine.unschedule(automation_id)
        deleted = automation_store.delete_automation(automation_id)
        if not deleted:
            raise HTTPException(status_code=404, detail="автоматизацията не е намерена")
        return {"ok": True, "deleted": True}

    @app.post("/api/automations/{automation_id}/run", dependencies=[Depends(require_auth)])
    async def run_automation(automation_id: str) -> dict[str, Any]:
        if not automation_store.get_automation(automation_id):
            raise HTTPException(status_code=404, detail="автоматизацията не е намерена")
        run = await automation_runner.run(automation_id, trigger_source="manual")
        return {"ok": True, "run": _jsonable(run)}

    @app.get("/api/automations/{automation_id}/runs", dependencies=[Depends(require_auth)])
    async def list_automation_runs(automation_id: str) -> dict[str, Any]:
        return {"ok": True, "runs": [_jsonable(row) for row in automation_store.list_runs(automation_id)]}

    @app.get("/api/notifications", dependencies=[Depends(require_auth)])
    async def list_notifications(unread_only: bool = False) -> dict[str, Any]:
        rows = automation_store.list_notifications(unread_only=unread_only)
        return {"ok": True, "notifications": [_jsonable(row) for row in rows]}

    @app.post("/api/notifications/{notification_id}/read", dependencies=[Depends(require_auth)])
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

    @app.post("/api/memory/add", dependencies=[Depends(require_auth)])
    async def memory_add(body: MemoryAddRequest) -> dict[str, Any]:
        row = await memory.add_memory(
            content=body.content,
            category=body.category,
            importance=body.importance,
            source_session_id=body.source_session_id,
        )
        return {"ok": True, "memory": _jsonable(row)}

    @app.get("/api/memory", dependencies=[Depends(require_auth)])
    async def memory_list(limit: int = Query(default=50, ge=1, le=200)) -> dict[str, Any]:
        if hasattr(db, "list_memories"):
            rows = db.list_memories(limit=limit)
        else:
            rows = []
        return {"ok": True, "memories": [_jsonable(row) for row in rows]}

    @app.get("/api/memory/search", dependencies=[Depends(require_auth)])
    async def memory_search(
        q: str = Query(min_length=1),
        limit: int = Query(default=5, ge=1, le=20),
    ) -> dict[str, Any]:
        rows = await memory.search(q, limit=limit)
        return {"ok": True, "query": q, "results": [_jsonable(row) for row in rows]}

    @app.post("/api/voice/stt", dependencies=[Depends(require_auth)])
    async def voice_stt(file: UploadFile = File(...)) -> dict[str, Any]:
        try:
            result = stt.transcribe_bytes(file.filename, await file.read())
        except VoiceError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"ok": True, **result}

    @app.post("/api/voice/tts", dependencies=[Depends(require_auth)])
    async def voice_tts(body: TtsRequest) -> dict[str, Any]:
        try:
            spoken = tts.speak(body.text)
        except VoiceError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        audio = spoken["audio"]
        voice_dir = settings.onyx_workspace_dir / "voice"
        voice_dir.mkdir(parents=True, exist_ok=True)
        filename = f"{uuid4()}.wav"
        target = voice_dir / filename
        target.write_bytes(audio)
        return {
            "ok": True,
            "text": spoken["text"],
            "engine": spoken["engine"],
            "audio_base64": base64.b64encode(audio).decode("ascii"),
            "audio_url": f"/api/files/download?path=voice/{filename}",
        }

    @app.post("/api/voice/converse", dependencies=[Depends(require_auth)])
    async def voice_converse(
        file: UploadFile = File(...),
        session_id: str | None = None,
        agent_id: str | None = None,
        mode: str | None = None,
        depth: str | None = None,
    ) -> dict[str, Any]:
        try:
            transcript = stt.transcribe_bytes(file.filename, await file.read())
        except VoiceError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if not transcript["text"]:
            raise HTTPException(status_code=400, detail="няма разпознат текст")
        try:
            parsed_session = UUID(session_id) if session_id else None
            parsed_agent = UUID(agent_id) if agent_id else None
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="невалиден идентификатор") from exc
        chat_body = ChatRequest(
            message=transcript["text"],
            session_id=parsed_session,
            agent_id=parsed_agent,
            mode=mode,
            depth=depth if depth in {"auto", "fast", "deep"} else None,
            stream=False,
        )
        chat_result = await _handle_chat(chat_body)
        try:
            spoken = tts.speak(str(chat_result.get("reply") or ""))
        except VoiceError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        audio = spoken["audio"]
        voice_dir = settings.onyx_workspace_dir / "voice"
        voice_dir.mkdir(parents=True, exist_ok=True)
        filename = f"{uuid4()}.wav"
        (voice_dir / filename).write_bytes(audio)
        return {
            "ok": True,
            "transcript": transcript["text"],
            "reply": chat_result.get("reply"),
            "session_id": chat_result.get("session_id"),
            "agent_id": chat_result.get("agent_id"),
            "mode": chat_result.get("mode"),
            "audio_base64": base64.b64encode(audio).decode("ascii"),
            "audio_url": f"/api/files/download?path=voice/{filename}",
        }

    @app.post("/api/voice/livekit/token", dependencies=[Depends(require_auth)])
    async def livekit_token(body: LivekitTokenRequest) -> dict[str, Any]:
        agent_id = str(body.agent_id) if body.agent_id else None
        if agent_id and not agent_store.get_agent(agent_id):
            raise HTTPException(status_code=404, detail="агентът не е намерен")
        room = (body.room or "").strip() or default_room(agent_id)
        try:
            issued = issue_livekit_token(
                settings,
                identity="miro",
                room=room,
                agent_id=agent_id,
            )
        except LiveKitError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        return {"ok": True, **issued}

    @app.get("/api/voice/livekit/status", dependencies=[Depends(require_auth)])
    async def livekit_status_endpoint() -> dict[str, Any]:
        return {"ok": True, **livekit_status(settings)}

    @app.get("/api/permissions/tools", dependencies=[Depends(require_auth)])
    async def list_tool_permissions(agent_id: str | None = None) -> dict[str, Any]:
        return {"ok": True, "tools": permissions.list_effective(tools.list_tools(), agent_id)}

    @app.put("/api/permissions/tools", dependencies=[Depends(require_auth)])
    async def update_tool_permissions(body: PermissionUpdateRequest) -> dict[str, Any]:
        agent = str(body.agent_id) if body.agent_id else None
        changed: list[dict[str, Any]] = []
        try:
            if body.preset:
                preset = PRESETS.get(body.preset)
                if not preset:
                    raise HTTPException(status_code=400, detail="непознат preset")
                for name, policy in preset.items():
                    changed.append(permissions.set_policy(name, policy, agent))
            updates = list(body.updates)
            if body.tool_name and body.policy:
                updates.append({"tool_name": body.tool_name, "policy": body.policy, "agent_id": agent})
            for item in updates:
                changed.append(
                    permissions.set_policy(
                        str(item.get("tool_name") or ""),
                        str(item.get("policy") or ""),
                        str(item["agent_id"]) if item.get("agent_id") else agent,
                    )
                )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"ok": True, "updated": [_jsonable(row) for row in changed]}

    @app.get("/api/approvals", dependencies=[Depends(require_auth)])
    async def list_approvals(status: str | None = "pending") -> dict[str, Any]:
        return {"ok": True, "approvals": [_jsonable(row) for row in permissions.list_approvals(status)]}

    @app.post("/api/approvals/{approval_id}/approve", dependencies=[Depends(require_auth)])
    async def approve_tool(approval_id: str) -> dict[str, Any]:
        row = permissions.get_approval(approval_id)
        if not row or row.get("status") != "pending":
            raise HTTPException(status_code=404, detail="одобрението не е намерено")
        result = await tools.run(
            str(row["tool_name"]),
            dict(row.get("arguments") or {}),
            agent_id=str(row["agent_id"]) if row.get("agent_id") else None,
            bypass_policy=True,
        )
        decided = permissions.decide(approval_id, "executed" if result.get("ok") else "approved", result)
        return {"ok": True, "approval": _jsonable(decided or row), "result": result}

    @app.post("/api/approvals/{approval_id}/deny", dependencies=[Depends(require_auth)])
    async def deny_tool(approval_id: str) -> dict[str, Any]:
        row = permissions.get_approval(approval_id)
        if not row or row.get("status") != "pending":
            raise HTTPException(status_code=404, detail="одобрението не е намерено")
        decided = permissions.decide(approval_id, "denied", {"ok": False, "error": "отказано от Studio"})
        return {"ok": True, "approval": _jsonable(decided or row)}

    @app.get("/api/agents/{agent_id}/settings", dependencies=[Depends(require_auth)])
    async def get_agent_settings(agent_id: str) -> dict[str, Any]:
        if not agent_store.get_agent(agent_id):
            raise HTTPException(status_code=404, detail="агентът не е намерен")
        return {"ok": True, "settings": _jsonable(permissions.get_settings(agent_id))}

    @app.put("/api/agents/{agent_id}/settings", dependencies=[Depends(require_auth)])
    async def put_agent_settings(agent_id: str, body: AgentSettingsRequest) -> dict[str, Any]:
        if not agent_store.get_agent(agent_id):
            raise HTTPException(status_code=404, detail="агентът не е намерен")
        saved = permissions.save_settings(agent_id, body.model_dump())
        return {"ok": True, "settings": _jsonable(saved)}

    @app.get("/api/skill-proposals", dependencies=[Depends(require_auth)])
    async def list_skill_proposals(agent_id: str | None = None, status: str | None = None) -> dict[str, Any]:
        return {"ok": True, "proposals": [_jsonable(row) for row in proposals.list(agent_id, status)]}

    @app.post("/api/skill-proposals", dependencies=[Depends(require_auth)])
    async def create_skill_proposal(body: SkillProposalRequest) -> dict[str, Any]:
        try:
            created = proposals.create(body.model_dump())
        except ProposalError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"ok": True, "proposal": _jsonable(created), "skill_proposal": _jsonable(created)}

    @app.post("/api/skill-proposals/{proposal_id}/install", dependencies=[Depends(require_auth)])
    async def install_skill_proposal(proposal_id: str) -> dict[str, Any]:
        try:
            return install_proposal(settings, proposals, permissions, proposal_id)
        except (ProposalError, DocumentError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/skill-proposals/{proposal_id}/decline", dependencies=[Depends(require_auth)])
    async def decline_skill_proposal(proposal_id: str) -> dict[str, Any]:
        try:
            return decline_proposal(proposals, proposal_id)
        except ProposalError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.get("/api/agents/{agent_id}/teachings", dependencies=[Depends(require_auth)])
    async def list_agent_teachings(agent_id: str) -> dict[str, Any]:
        if not agent_store.get_agent(agent_id):
            raise HTTPException(status_code=404, detail="агентът не е намерен")
        return {"ok": True, "teachings": [_jsonable(row) for row in teachings.list_teachings(agent_id)]}

    @app.post("/api/agents/{agent_id}/teachings", dependencies=[Depends(require_auth)])
    async def create_agent_teaching(agent_id: str, body: dict[str, Any]) -> dict[str, Any]:
        agent = agent_store.get_agent(agent_id)
        if not agent:
            raise HTTPException(status_code=404, detail="агентът не е намерен")
        try:
            saved = teachings.upsert(agent_id, str(body.get("topic") or body.get("title") or ""), str(body.get("content") or body.get("lesson") or ""))
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"ok": True, "teaching": _jsonable(saved), "badge": teachings.badge(str(agent.get("name") or "агента"), saved)}

    @app.delete("/api/agents/{agent_id}/teachings/{teaching_id}", dependencies=[Depends(require_auth)])
    async def delete_agent_teaching(agent_id: str, teaching_id: str) -> dict[str, Any]:
        deleted = teachings.delete(agent_id, teaching_id)
        if not deleted:
            raise HTTPException(status_code=404, detail="урокът не е намерен")
        return {"ok": True, "deleted": True}

    @app.get("/api/agents/{agent_id}/auctions", dependencies=[Depends(require_auth)])
    async def list_agent_auctions(agent_id: str) -> dict[str, Any]:
        if not agent_store.get_agent(agent_id):
            raise HTTPException(status_code=404, detail="агентът не е намерен")
        return {"ok": True, "auctions": [_jsonable(row) for row in watches.list_watches(agent_id)]}

    @app.post("/api/agents/{agent_id}/auctions", dependencies=[Depends(require_auth)])
    async def create_agent_auction(agent_id: str, body: dict[str, Any]) -> dict[str, Any]:
        if not agent_store.get_agent(agent_id):
            raise HTTPException(status_code=404, detail="агентът не е намерен")
        parsed = extract_auction(str(body.get("url") or ""), html=body.get("html"))
        if not parsed.get("ok"):
            raise HTTPException(status_code=400, detail=str(parsed.get("error") or "невалиден търг"))
        saved = watches.create_watch(agent_id, parsed)
        remind_due_auctions(watches, automation_store, agent_id)
        return {"ok": True, "auction": _jsonable(saved)}

    @app.delete("/api/agents/{agent_id}/auctions/{watch_id}", dependencies=[Depends(require_auth)])
    async def delete_agent_auction(agent_id: str, watch_id: str) -> dict[str, Any]:
        deleted = watches.delete_watch(agent_id, watch_id)
        if not deleted:
            raise HTTPException(status_code=404, detail="следенето не е намерено")
        return {"ok": True, "deleted": True}

    @app.get("/api/files/list", dependencies=[Depends(require_auth)])
    async def list_files(path: str = Query(default="")) -> dict[str, Any]:
        from core.tools.documents import DocumentError, resolve_inside

        root = settings.onyx_workspace_dir.resolve()
        root.mkdir(parents=True, exist_ok=True)
        try:
            target = resolve_inside(root, path or ".")
        except DocumentError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if not target.exists():
            return {"ok": True, "path": path, "entries": []}
        if target.is_file():
            return {"ok": True, "path": path, "entries": [{"name": target.name, "type": "file"}]}
        entries = []
        for child in sorted(target.iterdir(), key=lambda item: item.name):
            entries.append({"name": child.name, "type": "dir" if child.is_dir() else "file"})
        return {"ok": True, "path": str(target.relative_to(root)), "entries": entries}

    @app.get("/api/visual-cards", dependencies=[Depends(require_auth)])
    async def list_visual_cards(conversation_id: str | None = None) -> dict[str, Any]:
        return {"ok": True, "cards": [_jsonable_card(row) for row in visual_cards.list(conversation_id)]}

    @app.get("/api/visual-cards/{card_id}", dependencies=[Depends(require_auth)])
    async def get_visual_card(card_id: str) -> dict[str, Any]:
        row = visual_cards.get(card_id)
        if not row:
            raise HTTPException(status_code=404, detail="картата не е намерена")
        return {"ok": True, "card": _jsonable_card(row)}

    @app.post("/api/visual-cards", dependencies=[Depends(require_auth)])
    async def create_visual_card(body: VisualCardCreateRequest) -> dict[str, Any]:
        from core.visual_cards import build_card

        try:
            payload = body.payload or build_card(body.topic, body.card_type)
            validate_card(payload)
        except VisualCardError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        row = visual_cards.create(
            payload,
            conversation_id=str(body.conversation_id) if body.conversation_id else None,
            topic=body.topic,
        )
        return {"ok": True, "card": _jsonable_card(row)}

    @app.patch("/api/visual-cards/{card_id}/subtask", dependencies=[Depends(require_auth)])
    async def patch_visual_subtask(card_id: str, body: VisualSubtaskRequest) -> dict[str, Any]:
        row = visual_cards.get(card_id)
        if not row:
            raise HTTPException(status_code=404, detail="картата не е намерена")
        payload = dict(row.get("payload") or {})
        try:
            updated = toggle_subtask(payload, body.subtask_id, body.done)
        except VisualCardError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        saved = visual_cards.save_payload(card_id, updated)
        return {"ok": True, "card": _jsonable_card(saved or row)}

    @app.post("/api/chat", dependencies=[Depends(require_auth)])
    async def chat(body: ChatRequest) -> Any:
        return await _handle_chat(body)

    async def _handle_chat(body: ChatRequest) -> Any:
        if body.message.strip().lower().startswith("/graphics-card"):
            return await _graphics_card_chat(body)
        agent = None
        if body.agent_id:
            agent = agent_store.get_agent(str(body.agent_id))
            if not agent:
                raise HTTPException(status_code=404, detail="агентът не е намерен")
        else:
            agent = agent_store.get_default()
        mode = normalize_mode(body.mode or (agent or {}).get("default_mode") or "ops")
        depth = body.depth or (agent or {}).get("default_depth") or "auto"
        if depth not in {"auto", "fast", "deep"}:
            depth = "auto"
        session = _resolve_session(db, body, mode=mode, agent_id=(agent or {}).get("id"))
        session_id = session["id"]
        tools.current_agent_id = str(agent["id"]) if agent else None
        tools.current_conversation_id = str(session_id)
        tools.last_proposal = None
        decision = router.classify(body.message, mode=mode, depth=depth)
        matched = skills.match(body.message)
        if agent:
            enabled = set(permissions.get_settings(str(agent["id"])).get("skills") or [])
            if enabled:
                matched = [skill for skill in matched if skill.slug in enabled or not skill.path.endswith("SKILL.md")]
                for skill in skills.load_all():
                    if skill.slug in enabled and skill not in matched:
                        matched.append(skill)
        db.add_message(session_id, "user", body.message)
        history = memory.session_history(session_id)
        relevant: list[dict[str, Any]] = []
        if not agent or agent.get("memory_scope") != "isolated":
            relevant = await memory.search(body.message, limit=5)
        allowed = list((agent or {}).get("allowed_tools") or [])
        agent_key = str(agent["id"]) if agent else ""
        teach = parse_teach_command(body.message)
        if teach and agent_key:
            if teach["action"] == "list":
                rows = teachings.list_teachings(agent_key)
                reply = "Няма записани уроци." if not rows else "\n".join(
                    f"- {row['title']} (v{row['version']}): {row['content']}" for row in rows
                )
                db.add_message(session_id, "assistant", reply)
                return {"ok": True, "session_id": str(session_id), "reply": reply, "teachings": [_jsonable(row) for row in rows]}
            saved = teachings.upsert(agent_key, teach.get("topic") or "", teach.get("lesson") or "")
            badge = teachings.badge(str(agent.get("name") or "агента"), saved)
            db.add_message(session_id, "assistant", badge)
            return {
                "ok": True,
                "session_id": str(session_id),
                "reply": badge,
                "badge": badge,
                "teaching": _jsonable(saved),
            }
        domain_bits = []
        url_match = re.search(r"https?://\S+", body.message)
        if url_match:
            listing_url = url_match.group(0).rstrip(").,;")
            listing = analyze_listing(listing_url)
            browse = await tools.run(
                "browse_platform",
                {"url": listing_url, "steps": 2},
                agent_id=agent_key or None,
            )
            if browse.get("ok"):
                listing["computer"] = browse.get("result")
            if listing.get("price") and listing.get("source"):
                try:
                    listing["turnkey"] = calculate_turnkey_import(
                        "eu",
                        float(listing["price"]),
                        platform=str(listing.get("source")),
                    )
                except ValueError:
                    pass
            if listing.get("source") or listing.get("ok") or browse.get("ok"):
                domain_bits.append(listing_context(listing))
        if agent_key:
            remind_due_auctions(watches, automation_store, agent_key)
            domain_bits.append(auction_prompt(watches.upcoming(agent_key)))
            domain_bits.append(teachings_prompt(teachings.list_teachings(agent_key)))
        messages = _build_messages(
            memory.memory_context(relevant),
            history,
            mode=mode,
            skills_block=skills_prompt(matched),
            tools_block=tools.tools_prompt(allowed or None),
            agent_prompt=str((agent or {}).get("system_prompt") or ""),
            teachings_block="\n\n".join(bit for bit in domain_bits if bit),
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
                    loop=loop,
                    include_reasoning=body.include_reasoning,
                    route=decision.route,
                    allowed_tools=allowed or None,
                    agent_id=str(agent["id"]) if agent else None,
                    tools=tools,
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
                allowed_tools=allowed or None,
                agent_id=str(agent["id"]) if agent else None,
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
            "agent_id": str(agent["id"]) if agent else None,
            "skills_used": [skill.slug for skill in matched],
            "tools_used": loop_result.get("tools_used", []) if decision.route == "deep" else [],
            "memory_used": [_jsonable(item) for item in relevant],
            "extract": extract,
        }
        if body.include_reasoning and reasoning is not None:
            payload["reasoning"] = reasoning
        if tools.last_proposal:
            payload["skill_proposal"] = _jsonable(tools.last_proposal)
        return payload

    async def _graphics_card_chat(body: ChatRequest) -> dict[str, Any]:
        agent = agent_store.get_agent(str(body.agent_id)) if body.agent_id else agent_store.get_default()
        session = _resolve_session(db, body, mode="ops", agent_id=(agent or {}).get("id"))
        topic = body.message.strip()[len("/graphics-card") :].strip() or "Onyx план"
        result = await tools.run(
            "render_visual_card",
            {"topic": topic, "card_type": "composite", "conversation_id": str(session["id"])},
            agent_id=str(agent["id"]) if agent else None,
        )
        if not result.get("ok"):
            raise HTTPException(status_code=400, detail=str(result.get("error") or "картата не беше създадена"))
        card = result.get("result") or {}
        reply = f"Готова е визуална карта за {topic}."
        db.add_message(session["id"], "user", body.message)
        db.add_message(session["id"], "assistant", reply)
        return {
            "ok": True,
            "session_id": str(session["id"]),
            "reply": reply,
            "visual_card": _jsonable_card(card),
            "route": "graphics-card",
        }

    return app


def _jsonable_card(row: dict[str, Any]) -> dict[str, Any]:
    payload = row.get("payload")
    if isinstance(payload, str):
        payload = json.loads(payload)
    out = _jsonable(row)
    out["payload"] = payload
    return out


def _resolve_session(
    db: Any,
    body: ChatRequest,
    mode: str = "ops",
    agent_id: Any = None,
) -> dict[str, Any]:
    if body.session_id:
        session = db.get_session(body.session_id)
        if not session:
            raise HTTPException(status_code=404, detail="сесията не е намерена")
        return session
    try:
        return db.create_session(title=body.title, mode=mode, agent_id=agent_id)
    except TypeError:
        return db.create_session(title=body.title, mode=mode)


def _build_messages(
    memory_block: str,
    history: list[dict[str, Any]],
    mode: str = "ops",
    skills_block: str = "",
    tools_block: str = "",
    agent_prompt: str = "",
    teachings_block: str = "",
) -> list[dict[str, str]]:
    prompt = agent_prompt.strip() or "Ти си Onyx 7.3 — локалният оперативен мозък на Миро."
    extra = f"\n\n{teachings_block}" if teachings_block else ""
    messages = [
        {
            "role": "system",
            "content": (
                f"{prompt}\n\n"
                f"{mode_system_prompt(mode)}\n\n"
                "Използвай локалната памет, уменията и инструментите по-долу, ако са релевантни. "
                "Не измисляй факти. Ако липсва умение или инструмент, предложи го чрез propose_skill_or_tool "
                "вместо само да кажеш, че не можеш.\n\n"
                f"Памет:\n{memory_block}\n\n"
                f"Умения:\n{skills_block}\n\n"
                f"Инструменти:\n{tools_block}"
                f"{extra}"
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
    loop: PlanActReflectLoop | None = None,
    include_reasoning: bool = False,
    route: str = "fast",
    allowed_tools: list[str] | None = None,
    agent_id: str | None = None,
    tools: Any | None = None,
) -> AsyncIterator[str]:
    reasoning = None
    tools_used: list[Any] = []
    if route == "deep" and loop is not None:
        loop_result = await loop.run(
            messages,
            model=model,
            include_reasoning=include_reasoning,
            allowed_tools=allowed_tools,
            agent_id=agent_id,
        )
        reply = str(loop_result.get("reply") or "")
        reasoning = loop_result.get("reasoning")
        tools_used = loop_result.get("tools_used") or []
        if include_reasoning and reasoning is not None:
            yield f"data: {json.dumps({'reasoning': reasoning}, ensure_ascii=False)}\n\n"
        if tools_used:
            yield f"data: {json.dumps({'tools_used': tools_used}, ensure_ascii=False)}\n\n"
        yield f"data: {json.dumps({'token': reply}, ensure_ascii=False)}\n\n"
    else:
        chunks: list[str] = []
        stream = llm.chat_stream(messages, model=model)
        async for token in stream:
            chunks.append(token)
            yield f"data: {json.dumps({'token': token}, ensure_ascii=False)}\n\n"
        reply = "".join(chunks).strip()
    if reply:
        db.add_message(session_id, "assistant", reply, model_used=model)
        await memory.extract_after_chat(session_id, user_text, reply)
    if tools is not None and getattr(tools, "last_proposal", None):
        proposal = tools.last_proposal
        safe = {}
        for key, value in proposal.items():
            safe[key] = str(value) if isinstance(value, UUID) else value
            if hasattr(value, "isoformat"):
                safe[key] = value.isoformat()
        yield f"data: {json.dumps({'skill_proposal': safe}, ensure_ascii=False, default=str)}\n\n"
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
