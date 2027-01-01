"""FastAPI agent core bound to localhost."""

from __future__ import annotations

import asyncio
import base64
import json
import logging
import re
import secrets
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress
from pathlib import Path
from typing import Any, Literal
from uuid import UUID, uuid4

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response, StreamingResponse
from psycopg.errors import InvalidTextRepresentation
from pydantic import BaseModel, Field

from core.agent_files import agents_root, retire_files, scope_note, settings_for_agent
from core.agent_profile import AgentProfiles, ProfileError
from core.agent_tasks import AgentTasks, TaskStore
from core.agents import AgentStore, is_isolated
from core.auth import COOKIE_NAME, AuthService
from core.auto_learn import AutoLearner, LearnedStore, by_query, page_from_tool, public_row
from core.automation.engine import AutomationEngine
from core.automation.runner import AutomationRunner
from core.automation.store import AutomationStore
from core.automation.webhooks import verify_webhook
from core.cognitive import media
from core.cognitive.loop import PlanActReflectLoop
from core.cognitive.modes import list_modes
from core.cognitive.router import CognitiveRouter
from core.cognitive.skills import SkillRegistry
from core.cognitive.turn import ChatEngine, TurnError, TurnRequest
from core.cognitive.turn import build_messages as _build_messages
from core.cognitive.turn import jsonable as _jsonable
from core.config import Settings, get_settings
from core.db import Database
from core.effort import EffortId, level_id, levels_status, pick_level
from core.files import resolve_download, save_upload
from core.files_api import files_router, folder_entries
from core.library import FileLibrary
from core.llm import OllamaClient
from core.memory.embeddings import EmbeddingClient
from core.memory.manager import MemoryManager
from core.memory.payload import shown_again
from core.memory_api import memory_router
from core.naming import PUBLIC_MODEL
from core.projects import Projects
from core.system import system_stats
from core.tools.documents import DocumentError
from core.tools.registry import ToolRegistry
from core.branding import read_branding
from core.computer.session import ComputerError, ComputerRuntime
from core.tools.ssrf import SSRFError
from core.domain.property_auctions import PropertyWatchStore, extract_auction, remind_due_auctions
from core.permissions import PRESETS, PermissionStore
from core.approvals import card, denied_text, outcome_text, readable
from core.site_chat import SiteChat, build_router
from core.skills.proposals import ProposalError, ProposalStore, decline_proposal, install_proposal, skill_registry
from core.visual_cards import VisualCardError, VisualCardStore, card_from, toggle_subtask
from core.canvas import CanvasConflict, CanvasError, CanvasStore, move_old_files
from core.crypto import CryptoError
from core.dot_activity import DotActivity, bind_activity
from core.dot_memory import DotMemory
from core.dot_tasks import DotTaskScheduler, DotWorkspace
from core.dot_hands import build_dot_hands_router, mount_ted
from core.dot_turn import DotTurns, build_dot_turn_router
from core.forms import FormStore
from core.ui_api import brief_versions, build_ui_router
from core.web_apps import WebAppStore
from core.connectors import ConnectorError, ConnectorStore, name_of, oauth_page
from core.data_sync import SyncEngine, SyncError
from core.integration_rows import IntegrationRows
from core.oauth import CALLBACK, redirect_for
from core.old_integrations import move_old_integrations
from core.plugins import PluginError, PluginStore
from core.redact import hide_secrets
from core.research import LEARN_SECONDS
from core.safety import Safety
from core.sync_learning import SyncLearner
from core.teachings import TeachingStore, with_use
from core.sleep.consolidate import NightConsolidator
from core.glossary import TermStore
from core.jobs import JobRunner, JobStore
from core.language import LanguageTools, job_message
from core.language_api import build_language_router
from core.voice.livekit import LiveKitError, WorkerWatch, default_room, issue_livekit_token
from core.voice.stt import SpeechToText, VoiceError
from core.voice.tts import TextToSpeech
from ops.watchdog import Watchdog

log = logging.getLogger("onyx.app")


class ChatRequest(BaseModel):
    message: str = Field(min_length=1)
    session_id: UUID | None = None
    stream: bool = False
    mode: str | None = None
    title: str | None = None
    effort: EffortId | None = None
    depth: Literal["auto", "fast", "deep"] | None = None
    include_reasoning: bool = False
    agent_id: UUID | None = None
    # Празен низ изважда разговора от проекта му.
    project_id: UUID | Literal[""] | None = None
    # Черновата, която е отворена до разговора.
    draft_id: UUID | None = None


class MemoryAddRequest(BaseModel):
    content: str = Field(min_length=1)
    category: str = "fact"
    importance: int = Field(default=3, ge=1, le=5)
    source_session_id: UUID | None = None
    agent_id: UUID | None = None


class ToolRunRequest(BaseModel):
    name: str = Field(min_length=1)
    arguments: dict[str, Any] = Field(default_factory=dict)
    agent_id: UUID | None = None


class FileConvertRequest(BaseModel):
    # Списък е само от снимки: те стават един PDF.
    path: str | list[str] = Field(min_length=1)
    target: str = Field(min_length=1)
    output_name: str | None = None
    page: int | None = None
    agent_id: UUID | None = None


class VisionAnalyzeRequest(BaseModel):
    path: str = Field(min_length=1)
    mode: str = "describe"
    prompt: str | None = None
    agent_id: UUID | None = None


class VisionVideoRequest(BaseModel):
    path: str = Field(min_length=1)
    prompt: str | None = None
    interval: float | None = Field(default=None, gt=0)
    max_frames: int | None = Field(default=None, ge=1, le=12)
    transcribe: bool = True
    agent_id: UUID | None = None


class VisionScreenRequest(BaseModel):
    path: str | None = None
    source: str = "computer"
    prompt: str | None = None
    agent_id: UUID | None = None


class VisionOcrRequest(BaseModel):
    path: str = Field(min_length=1)
    prefer: str = "auto"
    agent_id: UUID | None = None


class CodexOpenRequest(BaseModel):
    name: str | None = None
    source: str | None = None
    branch: str | None = None
    agent_id: UUID | None = None


class CodexSearchRequest(BaseModel):
    query: str = Field(min_length=1)
    repo: str | None = None
    glob: str | None = None
    agent_id: UUID | None = None


class CodexPatchRequest(BaseModel):
    path: str = Field(min_length=1)
    old: str = ""
    new: str = ""
    repo: str | None = None
    preview: bool = True
    agent_id: UUID | None = None


class CodexBranchRequest(BaseModel):
    branch: str = Field(min_length=1)
    create: bool = False
    repo: str | None = None
    agent_id: UUID | None = None


class CodexCommitRequest(BaseModel):
    message: str = Field(min_length=1)
    repo: str | None = None
    paths: list[str] = Field(default_factory=list)
    agent_id: UUID | None = None


class CodexFileRequest(BaseModel):
    action: Literal["create", "delete", "rename"]
    path: str = Field(min_length=1)
    content: str = ""
    to: str | None = None
    repo: str | None = None
    agent_id: UUID | None = None


class CodexResetRequest(BaseModel):
    repo: str | None = None
    agent_id: UUID | None = None


class CodexTestRequest(BaseModel):
    repo: str | None = None
    suite: str = "auto"
    timeout: int = 60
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
    topic: str = ""
    steps: list[Any] | None = None
    stages: list[Any] | None = None
    conversation_id: UUID | None = None
    agent_id: UUID | None = None
    payload: dict[str, Any] | None = None


class VisualSubtaskRequest(BaseModel):
    subtask_id: str = Field(min_length=1)
    done: bool


class CanvasWriteRequest(BaseModel):
    title: str = "Бележка"
    content: str = ""
    kind: str = "markdown"
    conversation_id: UUID | None = None
    agent_id: UUID | None = None
    # Версията, върху която е писано. По-нова на сървъра значи, че някой друг е записал междувременно.
    version: int | None = None


class PluginInstallRequest(BaseModel):
    plugin_id: str | None = None
    manifest: dict[str, Any] | None = None
    upload_id: str | None = None
    agent_id: UUID | None = None


class PluginCallRequest(BaseModel):
    tool: str = Field(min_length=1)
    arguments: dict[str, Any] = Field(default_factory=dict)
    agent_id: UUID | None = None


class ConnectorConnectRequest(BaseModel):
    provider: str = Field(min_length=1)
    auth_type: str = "pat"
    token: str | None = None
    credentials: dict[str, Any] = Field(default_factory=dict)
    account_label: str | None = None
    agent_id: UUID | None = None


class ConnectorSignInRequest(BaseModel):
    fields: dict[str, Any] = Field(default_factory=dict)
    origin: str = Field(min_length=1)
    agent_id: UUID | None = None


class ConnectorActionRequest(BaseModel):
    action: str = "list"
    arguments: dict[str, Any] = Field(default_factory=dict)
    agent_id: UUID | None = None


class SyncRunRequest(BaseModel):
    provider: str = Field(min_length=1)
    policy: str | None = None
    dry_run: bool = False
    agent_id: UUID | None = None


class SyncConfigRequest(BaseModel):
    provider: str = Field(min_length=1)
    policy: str | None = None
    schedule_seconds: int | None = None
    agent_id: UUID | None = None


class SyncLocalRequest(BaseModel):
    title: str = "Бележка"
    body: str = ""
    kind: str = "note"
    id: str | None = None
    share_with: list[str] | None = None
    start: str | None = None
    end: str | None = None
    location: str | None = None
    agent_id: UUID | None = None


class SyncShareRequest(BaseModel):
    share_with: list[str] = Field(default_factory=list)
    agent_id: UUID | None = None


class SyncResolveRequest(BaseModel):
    winner: str = Field(min_length=1)
    agent_id: UUID | None = None


class AgentSettingsRequest(BaseModel):
    skills: list[str] | None = None
    notifications_enabled: bool | None = None
    piper_voice: str | None = None
    safety_level: Literal["standard", "strict"] | None = None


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
    agent_id: UUID | None = None


class TaskRequest(BaseModel):
    goal: str = Field(min_length=1, max_length=2000)
    max_steps: int | None = None
    every_seconds: int | None = None


class TaskPatch(BaseModel):
    action: Literal["pause", "resume"]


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
    # Ново изречение: задачата и часът се четат от него наново.
    text: str | None = None
    # Нов ключ за външните системи; старият спира да важи веднага.
    new_secret: bool = False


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
    default_effort: EffortId | None = None
    allowed_tools: list[str] = Field(default_factory=list)
    memory_scope: Literal["shared", "isolated"] = "isolated"


class AgentPatchRequest(BaseModel):
    name: str | None = None
    slug: str | None = None
    icon: str | None = None
    role: str | None = None
    system_prompt: str | None = None
    default_mode: str | None = None
    default_depth: str | None = None
    # Празен текст маха собствения избор на агента.
    default_effort: EffortId | Literal[""] | None = None
    allowed_tools: list[str] | None = None
    memory_scope: Literal["shared", "isolated"] | None = None


class DelegateRequest(BaseModel):
    message: str = Field(min_length=1)
    stream: bool = False


class TtsRequest(BaseModel):
    text: str = Field(min_length=1)
    agent_id: UUID | None = None
    language: str | None = None


class CloneRequest(BaseModel):
    name: str | None = Field(default=None, max_length=120)
    include: dict[str, bool] = Field(default_factory=dict)


class ProfileImportRequest(BaseModel):
    profile: dict[str, Any]
    name: str | None = Field(default=None, max_length=120)


class LearnRequest(BaseModel):
    query: str = Field(min_length=3, max_length=500)
    # „deep“ е задълбочено проучване: няколко търсения и проверка какво остава без отговор.
    depth: str | None = None


class StopRequest(BaseModel):
    session_id: UUID


class SessionPatchRequest(BaseModel):
    title: str = Field(min_length=1, max_length=120)


VOICE_KEEP_SECONDS = 7 * 24 * 3600
IDLE_CHECK_SECONDS = 30
MEGABYTE = 1024 * 1024
# Само тези се отварят направо в браузъра. HTML, SVG и подобни биха се изпълнили с правата на влезлия човек.
VIEWABLE = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".bmp": "image/bmp",
    ".avif": "image/avif",
    ".wav": "audio/wav",
    ".mp3": "audio/mpeg",
    ".ogg": "audio/ogg",
    ".oga": "audio/ogg",
    ".webm": "audio/webm",
    ".m4a": "audio/mp4",
}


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
    skills = skills or skill_registry(settings)
    automation_store = automation_store or AutomationStore(db)
    automation_runner = automation_runner or AutomationRunner(automation_store, llm, tools=None, loop=None)
    automation_engine = automation_engine or AutomationEngine(settings, automation_store, automation_runner)
    permissions = PermissionStore(db, settings)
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

    def files_of(agent_id: str | None) -> Settings:
        agent = agent_store.get_agent(agent_id) if agent_id else None
        if agent_id and not agent:
            # Без агент остава общата папка, а изтритият агент може да е бил отделен.
            raise LookupError("агентът вече е изтрит")
        return settings_for_agent(settings, agent)

    tools.settings_for = files_of
    library = FileLibrary(settings, db, embeddings, files_of)
    tools.library = library
    canvas = CanvasStore(db)
    web_apps = WebAppStore(db)
    tools.canvas = canvas
    tools.web_apps = web_apps
    rows = IntegrationRows(db, main_agent=lambda: str((agent_store.get_default() or {}).get("id") or "") or None)
    plugins = PluginStore(settings, rows, files_of, permissions=permissions)
    connectors = ConnectorStore(settings, rows, files_of)
    learned = LearnedStore(db)
    sync_learner = SyncLearner(learned, embeddings)
    sync = SyncEngine(
        connectors,
        rows,
        permissions,
        notify=lambda agent_id, title, body: automation_store.add_notification(title=title, body=body, severity="warning", agent_id=rows.owner(agent_id)),
        learn=lambda agent_id, changed, gone: sync_learner(rows.owner(agent_id), changed, gone),
    )
    safety = Safety(rows, permissions, llm, settings.onyx_core_model)
    tools.plugins = plugins
    tools.connectors = connectors
    tools.sync = sync
    tools.safety = safety
    tools.allowed_for = lambda agent_id: list(((agent_store.get_agent(agent_id) if agent_id else None) or {}).get("allowed_tools") or [])
    learner = AutoLearner(settings, learned, llm, embeddings, tools)
    projects = Projects(db, memory.embed, files_of)
    engine = ChatEngine(
        settings=settings,
        db=db,
        llm=llm,
        memory=memory,
        router=router,
        skills=skills,
        loop=loop,
        tools=tools,
        permissions=permissions,
        agents=agent_store,
        teachings=teachings,
        learner=learner,
        watches=watches,
        notifications=automation_store,
        projects=projects,
        safety=safety,
    )
    dot_memory = DotMemory(settings, db=db, embeddings=embeddings, agents=agent_store)
    engine.dot_memory = dot_memory
    dot_workspace = DotWorkspace(settings, db=db, agents=agent_store, memory=dot_memory, llm=llm)
    dot_scheduler = DotTaskScheduler(dot_workspace)
    engine.dot_workspace = dot_workspace
    dot_activity = DotActivity(settings, db=db, agents=agent_store, workspace=dot_workspace)
    bind_activity(dot_activity)
    profiles = AgentProfiles(
        db=db,
        agents=agent_store,
        permissions=permissions,
        teachings=teachings,
        learner=learner,
        skills=skills,
        automations=automation_store,
    )
    automation_runner.executor = engine.run_task
    agent_tasks = AgentTasks(TaskStore(db), engine, db, automation_store, permissions)
    engine.tasks = tools.tasks = agent_tasks
    automation_engine.settings_for = files_of
    automation_runner.notify_success = lambda agent_id: (
        not agent_id or permissions.get_settings(str(agent_id)).get("notifications_enabled") is not False
    )

    def remind_all_auctions() -> None:
        for agent in agent_store.list_agents():
            remind_due_auctions(watches, automation_store, str(agent["id"]))

    automation_engine.auction_reminder = remind_all_auctions
    stt = stt or SpeechToText(settings)
    tts = tts or TextToSpeech(settings)

    def tell_finished(job: dict[str, Any]) -> None:
        """A long translation or transcription is over: a notification, and a message in its own conversation."""
        title, text = job_message(job)
        owner = job["agent_id"]
        if job["status"] != "done" or automation_runner.notify_success(owner):
            automation_store.add_notification(title, text, "info" if job["status"] == "done" else "warning", agent_id=owner)
        if job["session_id"]:
            db.add_message(UUID(str(job["session_id"])), "assistant", text)

    jobs = JobRunner(JobStore(db), busy=lambda: bool(engine._running), finished=tell_finished)
    terms = TermStore(db)
    worker_watch = WorkerWatch()
    tools.language = LanguageTools(llm, stt, terms, jobs)
    tools.language.settings_for = files_of
    consolidator = NightConsolidator(settings, db, llm, automation_store, memory=memory)
    watchdog = Watchdog(settings, automation_store)
    automation_engine.sleep_runner = consolidator.run
    auth = AuthService(settings)

    def move_old_drafts() -> None:
        """Drafts used to be a file in the folder of each agent. They go into Postgres once, with their history."""
        agents = {str(agent["id"]): agent for agent in agent_store.list_agents()}
        folders = {settings.onyx_workspace_dir, *(settings_for_agent(settings, agent).onyx_workspace_dir for agent in agents.values())}
        move_old_files(canvas, sorted(folders), lambda agent_id: agent_id in agents)

    def move_old_connections() -> None:
        """Once per agent: the file with the keys leaves the folder that can be downloaded."""
        aside = agents_root(settings) / ".old-integrations"
        for agent in sorted(agent_store.list_agents(), key=lambda row: not row.get("is_default")):
            with suppress(Exception):
                move_old_integrations(settings_for_agent(settings, agent).onyx_workspace_dir, aside, str(agent["id"]), connectors, sync)

    async def close_idle_browsers() -> None:
        while True:
            await asyncio.sleep(IDLE_CHECK_SECONDS)
            with suppress(Exception):
                await computer.aclose_idle()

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
        await asyncio.to_thread(tools.move_old_audit)
        await asyncio.to_thread(move_old_drafts)
        await asyncio.to_thread(move_old_connections)
        if start_scheduler:
            automation_engine.start()
            if automation_engine.scheduler is not None:
                sync.attach_scheduler(automation_engine.scheduler)
                sync.restore_schedules([str(agent["id"]) for agent in agent_store.list_agents()] or [None])
        reaper = asyncio.create_task(close_idle_browsers())
        ticker = asyncio.create_task(agent_tasks.forever()) if start_scheduler else None
        dot_ticker = asyncio.create_task(dot_scheduler.forever()) if start_scheduler else None
        engine.background(engine.warm())
        # Записаното, докато моделът за вграждане не е отговарял, и файлове, чието четене рестартът е прекъснал.
        engine.background(memory.fill_vectors(("memories", "project_chunks")))
        engine.background(projects.resume())
        jobs.start()
        engine.background(library.keep_up([None, *(str(agent["id"]) for agent in agent_store.list_agents() if is_isolated(agent))]))
        try:
            yield
        finally:
            if ticker:
                # Преди разговорите: започнатата стъпка остава „работи“ и след рестарта се подхваща пак.
                ticker.cancel()
                with suppress(asyncio.CancelledError):
                    await ticker
            if dot_ticker:
                dot_ticker.cancel()
                with suppress(asyncio.CancelledError):
                    await dot_ticker
            reaper.cancel()
            with suppress(asyncio.CancelledError):
                await reaper
            automation_engine.shutdown()
            await jobs.close()
            await engine.close()
            await computer.ashutdown()
            if hasattr(dot_memory, "close"):
                dot_memory.close()
            if hasattr(dot_workspace, "close"):
                dot_workspace.close()
            if hasattr(dot_activity, "close"):
                dot_activity.close()
            bind_activity(None)
        if hasattr(db, "close"):
            db.close()

    app = FastAPI(title=settings.onyx_agent_name, version=settings.onyx_agent_version, lifespan=lifespan)
    app.add_middleware(BodyLimit, megabytes=settings.onyx_upload_max_mb)

    @app.exception_handler(InvalidTextRepresentation)
    async def no_such_id(_request: Request, _error: InvalidTextRepresentation) -> JSONResponse:
        # Адрес с номер, който базата не може да прочете, е адрес на нещо, което го няма.
        return JSONResponse({"detail": "няма такъв запис"}, status_code=404)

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
    app.state.jobs = jobs
    app.state.terms = terms
    app.state.consolidator = consolidator
    app.state.watchdog = watchdog
    app.state.permissions = permissions
    app.state.proposals = proposals
    app.state.visual_cards = visual_cards
    app.state.canvas = canvas
    app.state.plugins = plugins
    app.state.connectors = connectors
    app.state.sync = sync
    app.state.safety = safety
    app.state.teachings = teachings
    app.state.watches = watches
    app.state.computer = computer
    app.state.learner = learner
    app.state.engine = engine
    app.state.dot_memory = dot_memory
    app.state.dot_workspace = dot_workspace
    app.state.dot_scheduler = dot_scheduler
    app.state.dot_activity = dot_activity
    app.state.projects = projects
    app.state.library = library
    app.state.agent_tasks = agent_tasks
    app.state.profiles = profiles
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

    def need_agent(agent_id: Any) -> dict[str, Any]:
        """Every per-agent endpoint goes through here, so a wrong id can never fall back to another agent."""
        try:
            agent = agent_store.get_agent(str(UUID(str(agent_id))))
        except ValueError:
            agent = None
        if not agent:
            raise HTTPException(status_code=404, detail="агентът не е намерен")
        return agent

    def main_agent_id() -> str | None:
        agent = agent_store.get_default()
        return str(agent["id"]) if agent else None

    def agent_scope(agent_id: Any) -> tuple[str | None, bool]:
        """(agent id, has a private memory). Without an id the shared library of the main agent is used."""
        if not agent_id:
            return None, False
        agent = need_agent(agent_id)
        return str(agent["id"]), is_isolated(agent)

    def need_row(row: dict[str, Any] | None, agent_id: Any, missing: str) -> dict[str, Any]:
        """A row by id is only for its own agent. Without agent_id the rows of isolated agents do not exist."""
        own = agent_scope(agent_id)[0]
        owner = str((row or {}).get("agent_id") or "")
        foreign = bool(owner) and (owner != own if own else is_isolated(agent_store.get_agent(owner)))
        if not row or foreign:
            raise HTTPException(status_code=404, detail=missing)
        return row

    def listed(rows: list[dict[str, Any]], own: str | None) -> list[dict[str, Any]]:
        """A list for nobody in particular leaves the isolated agents out."""
        if own:
            return rows
        private = {str(agent["id"]) for agent in agent_store.list_agents() if is_isolated(agent)}
        return [row for row in rows if str(row.get("agent_id") or "") not in private]

    def files_for(agent_id: Any) -> Settings:
        return settings_for_agent(settings, need_agent(agent_id) if agent_id else None)

    def save_voice(scoped: Settings, audio: bytes, agent_id: str | None) -> str:
        folder = scoped.onyx_workspace_dir / "voice"
        folder.mkdir(parents=True, exist_ok=True)
        old = time.time() - VOICE_KEEP_SECONDS
        for path in folder.glob("*.wav"):
            with suppress(OSError):
                if path.stat().st_mtime < old:
                    path.unlink()
        filename = f"{uuid4()}.wav"
        (folder / filename).write_bytes(audio)
        return f"/api/files/download?path=voice/{filename}" + (f"&agent_id={agent_id}" if agent_id else "")

    async def speak(text: str, agent_id: str | None, language: str | None = None) -> dict[str, Any]:
        voice = permissions.get_settings(agent_id).get("piper_voice") if agent_id else None
        try:
            return await asyncio.to_thread(tts.speak, text, voice, language)
        except VoiceError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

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
        own, _private = agent_scope(agent_id)
        enabled = set(permissions.get_settings(own).get("skills") or []) if own else set()
        rows = [skill.public_dict() | {"installed": skill.slug in enabled} for skill in skills.load_all(own)]
        return {"ok": True, "skills": rows}

    @app.get("/api/tools", dependencies=[Depends(require_auth)])
    async def list_tools() -> dict[str, Any]:
        return {"ok": True, "tools": tools.list_tools()}

    @app.post("/api/tools/run", dependencies=[Depends(require_auth)])
    async def run_tool(body: ToolRunRequest) -> dict[str, Any]:
        own, _private = agent_scope(body.agent_id)
        return await tools.run(body.name, body.arguments, agent_id=own)

    @app.get("/api/computer/status", dependencies=[Depends(require_auth)])
    async def computer_status(agent_id: str | None = None) -> dict[str, Any]:
        return computer.status(agent_id=agent_scope(agent_id)[0])

    @app.post("/api/computer/navigate", dependencies=[Depends(require_auth)])
    async def computer_navigate(body: dict[str, Any]) -> dict[str, Any]:
        own, _private = agent_scope(body.get("agent_id"))
        try:
            return await computer.anavigate(str(body.get("url") or ""), agent_id=own)
        except (SSRFError, ComputerError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/computer/action", dependencies=[Depends(require_auth)])
    async def computer_action(body: dict[str, Any]) -> dict[str, Any]:
        own, _private = agent_scope(body.get("agent_id"))
        if str(body.get("action")) in {"click", "type_text", "press_key"} and permissions.get_policy("computer_action", own) == "blocked":
            raise HTTPException(status_code=403, detail="Работата в сайтове е забранена за този агент. Разреши я в правата му.")
        try:
            return await computer.aaction(str(body.get("action") or ""), body, agent_id=own)
        except (SSRFError, ComputerError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.get("/api/computer/screenshot", dependencies=[Depends(require_auth)])
    async def computer_screenshot(name: str | None = None, agent_id: str | None = None) -> FileResponse:
        try:
            path = computer.screenshot_path(name, agent_id=agent_scope(agent_id)[0])
        except ComputerError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return FileResponse(path)

    @app.post("/api/computer/stop", dependencies=[Depends(require_auth)])
    async def computer_stop(body: dict[str, Any] | None = None) -> dict[str, Any]:
        return await computer.astop(agent_id=agent_scope((body or {}).get("agent_id"))[0])

    @app.get("/api/computer/history", dependencies=[Depends(require_auth)])
    async def computer_history(agent_id: str | None = None) -> dict[str, Any]:
        return {"ok": True, "history": computer.history_for(agent_scope(agent_id)[0])}

    @app.get("/api/branding")
    async def branding() -> dict[str, Any]:
        """Names of public static files only: the login screen shows the logo before anyone has signed in."""
        return {"ok": True, **await asyncio.to_thread(read_branding)}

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
    async def upload_file(
        file: UploadFile = File(...),
        agent_id: str | None = None,
        form_agent_id: str | None = Form(default=None, alias="agent_id"),
        folder: Literal["uploads", "inbox"] = "uploads",
    ) -> dict[str, Any]:
        """The folder "inbox" is the one that starts the routines waiting for a new file."""
        scoped = files_for(agent_id or form_agent_id)
        if (file.size or 0) > settings.onyx_upload_max_mb * MEGABYTE:
            raise HTTPException(status_code=413, detail=too_big(settings.onyx_upload_max_mb))
        try:
            target = automation_engine.inbox_for(agent_id or form_agent_id) if folder == "inbox" else None
            saved = await asyncio.to_thread(save_upload, scoped, file.filename or "upload.bin", file.file, target)
        except DocumentError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        engine.background(library.keep_up([agent_id or form_agent_id]))
        return {"ok": True, **saved}

    @app.get("/api/files/outputs/{filename}", dependencies=[Depends(require_auth)])
    async def download_output(filename: str, agent_id: str | None = None) -> FileResponse:
        try:
            target = resolve_download(files_for(agent_id), f"outputs/{filename}")
        except DocumentError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return send_file(target, "attachment")

    @app.get("/api/files/download", dependencies=[Depends(require_auth)])
    async def download_file(path: str = Query(min_length=1), agent_id: str | None = None) -> FileResponse:
        try:
            target = resolve_download(files_for(agent_id), path)
        except DocumentError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return send_file(target, "inline" if target.suffix.lower() in VIEWABLE else "attachment")

    @app.post("/api/files/convert", dependencies=[Depends(require_auth)])
    async def convert_workspace_file(body: FileConvertRequest, agent_id: str | None = None) -> dict[str, Any]:
        from core.tools.file_convert import ConvertError, convert_file

        scoped = files_for(agent_id or (str(body.agent_id) if body.agent_id else None))
        try:
            result = await asyncio.to_thread(
                convert_file,
                scoped,
                body.path,
                body.target,
                body.output_name,
                body.page,
            )
        except ConvertError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except DocumentError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"ok": True, **result}

    @app.get("/api/vision/status", dependencies=[Depends(require_auth)])
    async def vision_status() -> dict[str, Any]:
        return await asyncio.to_thread(media.readiness, settings)

    @app.post("/api/vision/analyze", dependencies=[Depends(require_auth)])
    async def vision_analyze(body: VisionAnalyzeRequest, agent_id: str | None = None) -> dict[str, Any]:
        own, _private = agent_scope(agent_id or (str(body.agent_id) if body.agent_id else None))
        result = await tools.run(
            "analyze_image",
            {"path": body.path, "mode": body.mode, "prompt": body.prompt},
            agent_id=own,
        )
        if not result.get("ok"):
            raise HTTPException(status_code=400, detail=media.refusal(result))
        return {"ok": True, **(result.get("result") or {})}

    @app.post("/api/vision/video", dependencies=[Depends(require_auth)])
    async def vision_video(body: VisionVideoRequest, agent_id: str | None = None) -> dict[str, Any]:
        own, _private = agent_scope(agent_id or (str(body.agent_id) if body.agent_id else None))
        result = await tools.run(
            "analyze_video",
            {
                "path": body.path,
                "prompt": body.prompt,
                "interval": body.interval,
                "max_frames": body.max_frames,
                "transcribe": body.transcribe,
            },
            agent_id=own,
        )
        if not result.get("ok"):
            raise HTTPException(status_code=400, detail=media.refusal(result))
        return {"ok": True, **(result.get("result") or {})}

    @app.post("/api/vision/screen", dependencies=[Depends(require_auth)])
    async def vision_screen(body: VisionScreenRequest, agent_id: str | None = None) -> dict[str, Any]:
        own, _private = agent_scope(agent_id or (str(body.agent_id) if body.agent_id else None))
        result = await tools.run(
            "understand_screen",
            {"path": body.path, "source": body.source, "prompt": body.prompt},
            agent_id=own,
        )
        if not result.get("ok"):
            raise HTTPException(status_code=400, detail=media.refusal(result))
        return {"ok": True, **(result.get("result") or {})}

    @app.post("/api/vision/ocr", dependencies=[Depends(require_auth)])
    async def vision_ocr(body: VisionOcrRequest, agent_id: str | None = None) -> dict[str, Any]:
        own, _private = agent_scope(agent_id or (str(body.agent_id) if body.agent_id else None))
        result = await tools.run(
            "extract_ocr",
            {"path": body.path, "prefer": body.prefer},
            agent_id=own,
        )
        if not result.get("ok"):
            raise HTTPException(status_code=400, detail=media.refusal(result))
        return {"ok": True, **(result.get("result") or {})}

    async def _codex_call(action: str, args: dict[str, Any], agent_id: Any, body_agent: Any = None) -> dict[str, Any]:
        """The same road as the chat: permissions, approvals and the log. 202 means that the person still has to approve."""
        own, _private = agent_scope(agent_id or (str(body_agent) if body_agent else None))
        given = {key: value for key, value in args.items() if value not in (None, "")}
        # Път извън проекта не е действие за одобрение: отказва се веднага, без да се пита човекът.
        from core.tools.codex import refused_glob, refused_path

        for key in ("path", "to"):
            if why := refused_path(str(given.get(key) or "")):
                raise HTTPException(status_code=400, detail=why)
        for item in given.get("paths") or []:
            if why := refused_path(str(item)):
                raise HTTPException(status_code=400, detail=why)
        if why := refused_glob(str(given.get("glob") or "")):
            raise HTTPException(status_code=400, detail=why)
        result = await tools.run("codex", {"action": action, **given}, agent_id=own)
        if result.get("ok"):
            return {"ok": True, **(result.get("result") or {})}
        if result.get("queued"):
            waits = {"ok": False, "queued": True, "approval_id": result["approval_id"], "error": "Действието чака твоето одобрение."}
            return JSONResponse(waits, status_code=202)  # type: ignore[return-value]
        if result.get("decision") == "block":
            raise HTTPException(status_code=403, detail="работата с проекти е забранена за този агент")
        raise HTTPException(status_code=400, detail=str(result.get("error") or "действието не успя"))

    @app.get("/api/codex/status", dependencies=[Depends(require_auth)])
    async def codex_status(agent_id: str | None = None, repo: str | None = None) -> dict[str, Any]:
        try:
            return await _codex_call("status", {"repo": repo}, agent_id)
        except HTTPException as exc:
            if exc.status_code != 400 or "няма отворен" not in str(exc.detail):
                raise
        return {"ok": True, "repo": None, "changed_files": [], "diff": "", "repos": [], "branches": [], "log": [], "tests": None, "empty": True}

    @app.get("/api/codex/tree", dependencies=[Depends(require_auth)])
    async def codex_tree(agent_id: str | None = None, repo: str | None = None, path: str = "") -> dict[str, Any]:
        return await _codex_call("tree", {"repo": repo, "path": path}, agent_id)

    @app.get("/api/codex/file", dependencies=[Depends(require_auth)])
    async def codex_file(
        path: str = Query(min_length=1),
        agent_id: str | None = None,
        repo: str | None = None,
        start: int = 1,
        end: int | None = None,
    ) -> dict[str, Any]:
        return await _codex_call("read", {"repo": repo, "path": path, "start": start, "end": end}, agent_id)

    @app.post("/api/codex/file", dependencies=[Depends(require_auth)])
    async def codex_change_file(body: CodexFileRequest, agent_id: str | None = None) -> dict[str, Any]:
        args = {"path": body.path, "content": body.content, "to": body.to, "repo": body.repo}
        return await _codex_call(body.action, args, agent_id, body.agent_id)

    @app.get("/api/codex/diff", dependencies=[Depends(require_auth)])
    async def codex_diff(agent_id: str | None = None, repo: str | None = None, path: str | None = None) -> dict[str, Any]:
        return await _codex_call("diff", {"repo": repo, "path": path}, agent_id)

    @app.post("/api/codex/open", dependencies=[Depends(require_auth)])
    async def codex_open(body: CodexOpenRequest, agent_id: str | None = None) -> dict[str, Any]:
        args = {"repo": body.name, "source": body.source, "branch": body.branch}
        return await _codex_call("clone" if body.source else "open", args, agent_id, body.agent_id)

    @app.post("/api/codex/search", dependencies=[Depends(require_auth)])
    async def codex_search(body: CodexSearchRequest, agent_id: str | None = None) -> dict[str, Any]:
        return await _codex_call("search", {"query": body.query, "repo": body.repo, "glob": body.glob}, agent_id, body.agent_id)

    @app.post("/api/codex/patch", dependencies=[Depends(require_auth)])
    async def codex_patch(body: CodexPatchRequest, agent_id: str | None = None) -> dict[str, Any]:
        args = {"path": body.path, "old": body.old, "new": body.new, "repo": body.repo}
        return await _codex_call("preview" if body.preview else "edit", args, agent_id, body.agent_id)

    @app.post("/api/codex/branch", dependencies=[Depends(require_auth)])
    async def codex_branch(body: CodexBranchRequest, agent_id: str | None = None) -> dict[str, Any]:
        return await _codex_call("branch", {"branch": body.branch, "create": body.create, "repo": body.repo}, agent_id, body.agent_id)

    @app.post("/api/codex/commit", dependencies=[Depends(require_auth)])
    async def codex_commit(body: CodexCommitRequest, agent_id: str | None = None) -> dict[str, Any]:
        args = {"message": body.message, "repo": body.repo, "paths": body.paths or None}
        return await _codex_call("commit", args, agent_id, body.agent_id)

    @app.post("/api/codex/tests", dependencies=[Depends(require_auth)])
    async def codex_tests(body: CodexTestRequest, agent_id: str | None = None) -> dict[str, Any]:
        return await _codex_call("tests", {"repo": body.repo, "suite": body.suite, "timeout": body.timeout}, agent_id, body.agent_id)

    @app.post("/api/codex/reset", dependencies=[Depends(require_auth)])
    async def codex_reset(body: CodexResetRequest, agent_id: str | None = None) -> dict[str, Any]:
        return await _codex_call("reset", {"repo": body.repo}, agent_id, body.agent_id)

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
        before = need_agent(agent_id)["memory_scope"]
        updated = agent_store.update_agent(agent_id, body.model_dump())
        if not updated:
            raise HTTPException(status_code=404, detail="агентът не е намерен")
        return {"ok": True, "agent": _jsonable(updated), "note": scope_note(before, updated["memory_scope"])}

    @app.delete("/api/agents/{agent_id}", dependencies=[Depends(require_auth)])
    async def delete_agent(agent_id: str) -> dict[str, Any]:
        agent = need_agent(agent_id)
        agent_id = str(agent["id"])
        if agent.get("is_default"):
            raise HTTPException(status_code=403, detail="подразбиращият се агент не може да се трие")
        for row in automation_store.list_automations(agent_id):
            automation_engine.unschedule(str(row["id"]))
        # Започнатото спира преди изтриването, иначе продължава без правилата на агента.
        if any([engine.stop(str(row["id"])) for row in db.list_sessions(agent_id, limit=200)]):
            await asyncio.sleep(0.2)
        automation_runner.stop_agent(agent_id)
        sync.forget_agent(agent_id)
        agent_store.delete_agent(agent_id)
        # В Postgres това го правят външните ключове. Тук се чистят и копията в паметта.
        for row in automation_store.list_automations(agent_id):
            automation_store.delete_automation(str(row["id"]))
        for row in teachings.list_teachings(agent_id):
            teachings.delete(agent_id, str(row["id"]))
        for row in watches.list_watches(agent_id):
            watches.delete_watch(agent_id, str(row["id"]))
        permissions.forget_agent(agent_id)
        rows.forget_agent(agent_id)
        await asyncio.to_thread(plugins.forget_agent, agent_id)
        agent_tasks.store.forget_agent(agent_id)
        learner.store.forget_agent(agent_id)
        await computer.aforget_agent(agent_id)
        await asyncio.to_thread(tools.forget_agent, agent_id)
        trash = await asyncio.to_thread(retire_files, settings, agent_id)
        return {"ok": True, "deleted": True, "files_kept": bool(trash)}

    @app.post("/api/agents/{agent_id}/clone", dependencies=[Depends(require_auth)])
    async def clone_agent(agent_id: str, body: CloneRequest | None = None) -> dict[str, Any]:
        need_agent(agent_id)
        wanted = body or CloneRequest()
        result = await profiles.clone(agent_id, wanted.name, wanted.include)
        return {"ok": True, "agent": _jsonable(result["agent"]), "copied": result["copied"]}

    @app.get("/api/agents/{agent_id}/export", dependencies=[Depends(require_auth)])
    async def export_agent(agent_id: str, memories: bool = True) -> dict[str, Any]:
        agent = need_agent(agent_id)
        profile = await asyncio.to_thread(profiles.export, agent_id, memories)
        name = re.sub(r"[^\w-]+", "-", str(agent["name"])).strip("-") or "agent"
        return {"ok": True, "filename": f"onyx-{name}.json", "profile": profile}

    @app.post("/api/agents/import", dependencies=[Depends(require_auth)])
    async def import_agent(body: ProfileImportRequest) -> dict[str, Any]:
        try:
            result = await profiles.load(body.profile, body.name)
        except (ProfileError, ValueError, TypeError) as exc:
            detail = str(exc) if isinstance(exc, ProfileError) else "файлът с агента е повреден"
            raise HTTPException(status_code=400, detail=detail) from exc
        return {
            "ok": True,
            "agent": _jsonable(result["agent"]),
            "imported": result["imported"],
            "skipped": result["skipped"],
        }

    @app.get("/api/agents/{agent_id}/learned", dependencies=[Depends(require_auth)])
    async def list_learned(agent_id: str) -> dict[str, Any]:
        need_agent(agent_id)
        rows = [public_row(row) for row in learner.store.list(agent_id)]
        return {"ok": True, "learned": rows, "stats": {"total": len(rows), "stale": sum(row["stale"] for row in rows)}}

    @app.delete("/api/agents/{agent_id}/learned/{knowledge_id}", dependencies=[Depends(require_auth)])
    async def delete_learned(agent_id: str, knowledge_id: UUID) -> dict[str, Any]:
        need_agent(agent_id)
        if not learner.store.delete(agent_id, str(knowledge_id)):
            raise HTTPException(status_code=404, detail="записът не е намерен")
        return {"ok": True, "deleted": True}

    @app.post("/api/agents/{agent_id}/learned/research", dependencies=[Depends(require_auth)])
    async def research_topic(agent_id: str, body: LearnRequest) -> dict[str, Any]:
        agent = need_agent(agent_id)
        end = time.monotonic() + LEARN_SECONDS
        search = learner.deep_research if body.depth == "deep" else learner.research
        research = await search(agent_id, body.query, list(agent.get("allowed_tools") or []) or None)
        topics = by_query(research) if body.depth == "deep" else [(body.query, research.pages)]
        # Прочетеното след крайния срок не се губи тихо: източниците се връщат, но нови записи не се правят.
        outcomes = [await learner.learn(agent_id, topic, pages) for topic, pages in topics[:5] if pages and time.monotonic() < end]
        rows = {str(outcome["row"]["id"]): public_row(outcome["row"]) for outcome in outcomes if outcome}
        message = "Записано с източник и дата." if rows else research.message
        if research.pages and not rows:
            message = "Източниците са прочетени, но в тях няма ясно потвърден факт по въпроса."
        if research.pages and research.missing:
            message += f" Без отговор остана: {'; '.join(research.missing[:3])}."
        return {
            "ok": True,
            "learned": list(rows.values()),
            "sources": research.sources,
            "message": message,
        }

    @app.post("/api/agents/{agent_id}/learned/page", dependencies=[Depends(require_auth)])
    async def learn_open_page(agent_id: str) -> dict[str, Any]:
        """Remember what the page now open in this agent's browser says."""
        need_agent(agent_id)
        try:
            payload = await computer.aaction("extract_page", {}, agent_id=agent_id)
        except (SSRFError, ComputerError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        page = page_from_tool(str(payload.get("url") or ""), payload)
        if not page.usable or not page.url:
            raise HTTPException(status_code=400, detail=page.note or "на отворената страница няма достатъчно текст")
        outcome = await learner.learn(agent_id, page.title or page.url, [page], origin="browser")
        return {
            "ok": True,
            "learned": [public_row(outcome["row"])] if outcome else [],
            "message": "Записано с източник и дата." if outcome else "На страницата няма ясно потвърден факт за запомняне.",
        }

    @app.post("/api/agents/{agent_id}/learned/{knowledge_id}/refresh", dependencies=[Depends(require_auth)])
    async def refresh_learned(agent_id: str, knowledge_id: UUID) -> dict[str, Any]:
        need_agent(agent_id)
        outcome = await learner.refresh(agent_id, str(knowledge_id))
        if not outcome:
            raise HTTPException(status_code=404, detail="записът не е намерен")
        return {
            "ok": True,
            "action": outcome["action"],
            "learned": public_row(outcome["row"]),
            "message": outcome["message"],
        }

    @app.post("/api/agents/{agent_id}/delegate", dependencies=[Depends(require_auth)])
    async def delegate_agent(agent_id: str, body: DelegateRequest) -> Any:
        agent = need_agent(agent_id)
        chat_body = ChatRequest(
            message=body.message,
            stream=body.stream,
            agent_id=UUID(str(agent["id"])),
        )
        return await _handle_chat(chat_body)

    @app.get("/api/agents/{agent_id}/tasks", dependencies=[Depends(require_auth)])
    async def list_agent_tasks(agent_id: str) -> dict[str, Any]:
        own = str(need_agent(agent_id)["id"])
        return {"ok": True, "tasks": [_jsonable(row) for row in agent_tasks.store.list(own)]}

    @app.post("/api/agents/{agent_id}/tasks", dependencies=[Depends(require_auth)])
    async def create_agent_task(agent_id: str, body: TaskRequest) -> dict[str, Any]:
        own = str(need_agent(agent_id)["id"])
        try:
            task = agent_tasks.store.create(own, body.goal, max_steps=body.max_steps, every_seconds=body.every_seconds)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"ok": True, "task": _jsonable(task)}

    def need_task(agent_id: str, task_id: str) -> dict[str, Any]:
        task = agent_tasks.store.get(task_id, str(need_agent(agent_id)["id"]))
        if not task:
            raise HTTPException(status_code=404, detail="задачата не е намерена")
        return task

    @app.patch("/api/agents/{agent_id}/tasks/{task_id}", dependencies=[Depends(require_auth)])
    async def change_agent_task(agent_id: str, task_id: str, body: TaskPatch) -> dict[str, Any]:
        return {"ok": True, "task": _jsonable(agent_tasks.change(need_task(agent_id, task_id), body.action))}

    @app.delete("/api/agents/{agent_id}/tasks/{task_id}", dependencies=[Depends(require_auth)])
    async def delete_agent_task(agent_id: str, task_id: str) -> dict[str, Any]:
        return {"ok": True, "deleted": agent_tasks.remove(need_task(agent_id, task_id))}

    @app.get("/api/automations", dependencies=[Depends(require_auth)])
    async def list_automations(agent_id: str | None = None) -> dict[str, Any]:
        own, _private = agent_scope(agent_id)
        rows = listed(automation_store.list_automations(own), own)
        return {"ok": True, "automations": [_jsonable(automation_engine.view(row)) for row in rows]}

    @app.post("/api/automations", dependencies=[Depends(require_auth)])
    async def create_automation(body: AutomationCreateRequest) -> dict[str, Any]:
        from core.automation.nl_compiler import compile_nl_routine

        payload = body.model_dump()
        payload["agent_id"] = agent_scope(body.agent_id)[0] or main_agent_id()
        try:
            if body.text and not body.prompt and not body.prompt_template:
                compiled = compile_nl_routine(body.text)
                # Само това, което е казано изрично: режимът по подразбиране не замества прочетения.
                given = body.model_fields_set | {"agent_id"}
                compiled.update({k: v for k, v in payload.items() if k in given and v not in (None, {}, [])})
                payload = compiled
            if not payload.get("prompt_template"):
                payload["prompt_template"] = payload.get("prompt")
            if not payload.get("webhook_slug"):
                payload["webhook_slug"] = payload.get("slug") or str(payload.get("name")).lower().replace(" ", "-")
            created = automation_store.create_automation(payload)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if created.get("enabled"):
            automation_engine.schedule(created)
        # Ключът за външни системи се показва само сега.
        once = {"webhook_secret": created["webhook_secret"]} if created.get("trigger_type") == "webhook" else {}
        return {"ok": True, "automation": _jsonable(automation_engine.view(created) | once)}

    @app.patch("/api/automations/{automation_id}", dependencies=[Depends(require_auth)])
    async def patch_automation(
        automation_id: str, body: AutomationPatchRequest, agent_id: str | None = None
    ) -> dict[str, Any]:
        from core.automation.chat import read_again

        row = need_row(automation_store.get_automation(automation_id), agent_id, "автоматизацията не е намерена")
        patch = body.model_dump(exclude={"new_secret", "text"})
        try:
            if body.text:
                patch |= read_again(row, body.text)
            hook = (patch.get("trigger_type") or row.get("trigger_type")) == "webhook"
            unprotected = hook and not (row.get("webhook_secret") or body.webhook_secret)
            fresh = secrets.token_urlsafe(24) if body.new_secret or (unprotected and patch.get("trigger_type")) else None
            updated = automation_store.update_automation(automation_id, patch | ({"webhook_secret": fresh} if fresh else {}))
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if not updated:
            raise HTTPException(status_code=404, detail="автоматизацията не е намерена")
        if updated.get("enabled"):
            automation_engine.schedule(updated)
        else:
            automation_engine.unschedule(automation_id)
        once = {"webhook_secret": fresh} if fresh else {}
        return {"ok": True, "automation": _jsonable(automation_engine.view(updated) | once)}

    @app.delete("/api/automations/{automation_id}", dependencies=[Depends(require_auth)])
    async def delete_automation(automation_id: str, agent_id: str | None = None) -> dict[str, Any]:
        need_row(automation_store.get_automation(automation_id), agent_id, "автоматизацията не е намерена")
        automation_engine.unschedule(automation_id)
        deleted = automation_store.delete_automation(automation_id)
        if not deleted:
            raise HTTPException(status_code=404, detail="автоматизацията не е намерена")
        return {"ok": True, "deleted": True}

    @app.post("/api/automations/{automation_id}/run", dependencies=[Depends(require_auth)])
    async def run_automation(automation_id: str, agent_id: str | None = None, wait: bool = True) -> dict[str, Any]:
        """With wait=false the answer comes at once with the number of the run, and the work goes on without the browser."""
        need_row(automation_store.get_automation(automation_id), agent_id, "автоматизацията не е намерена")
        if not wait:
            return {"ok": True, "run": _jsonable(automation_engine.run_soon(automation_id, "manual"))}
        try:
            run = await automation_runner.run(automation_id, trigger_source="manual")
        except KeyError as exc:
            raise HTTPException(status_code=404, detail="автоматизацията беше изтрита, докато работеше") from exc
        return {"ok": True, "run": _jsonable(run)}

    @app.get("/api/automations/{automation_id}/runs", dependencies=[Depends(require_auth)])
    async def list_automation_runs(automation_id: str, agent_id: str | None = None) -> dict[str, Any]:
        need_row(automation_store.get_automation(automation_id), agent_id, "автоматизацията не е намерена")
        return {"ok": True, "runs": [_jsonable(row) for row in automation_store.list_runs(automation_id)]}

    @app.get("/api/automation-runs/{run_id}", dependencies=[Depends(require_auth)])
    async def get_automation_run(run_id: str, agent_id: str | None = None) -> dict[str, Any]:
        """One run with its whole result. The notification shows only the start of a long one."""
        run = automation_store.get_run(run_id)
        owner = automation_store.get_automation(str(run["automation_id"])) if run else None
        automation = need_row(owner, agent_id, "изпълнението не е намерено")
        return {"ok": True, "run": _jsonable(run or {}), "automation": _jsonable(automation_engine.view(automation))}

    @app.get("/api/notifications", dependencies=[Depends(require_auth)])
    async def list_notifications(unread_only: bool = False, agent_id: str | None = None) -> dict[str, Any]:
        own, _private = agent_scope(agent_id)
        rows = automation_store.list_notifications(unread_only=unread_only, limit=50 if own else 500, agent_id=own)
        return {"ok": True, "notifications": [_jsonable(row) for row in listed(rows, own)[:50]]}

    @app.post("/api/notifications/{notification_id}/read", dependencies=[Depends(require_auth)])
    async def read_notification(notification_id: str, agent_id: str | None = None) -> dict[str, Any]:
        row = need_row(automation_store.get_notification(notification_id), agent_id, "известието не е намерено")
        return {"ok": True, "notification": _jsonable(automation_store.mark_notification_read(notification_id) or row)}

    @app.post("/api/hooks/{slug}")
    async def automation_hook(
        slug: str,
        request: Request,
        wait: bool = True,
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
        if not isinstance(payload, dict):
            payload = {"data": payload}
        if not wait:
            run = automation_engine.run_soon(str(automation["id"]), "webhook", payload)
            return {"ok": True, "run": _jsonable({key: run[key] for key in ("id", "status", "created_at")})}
        try:
            run = await automation_runner.run(str(automation["id"]), trigger_source="webhook", payload=payload)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail="автоматизацията беше изтрита, докато работеше") from exc
        return {"ok": True, "run": _jsonable(run)}

    @app.post("/api/memory/add", dependencies=[Depends(require_auth)])
    async def memory_add(body: MemoryAddRequest) -> dict[str, Any]:
        own, private = agent_scope(body.agent_id)
        row = await memory.add_memory(
            content=body.content,
            category=body.category,
            importance=body.importance,
            source_session_id=body.source_session_id,
            agent_id=own,
            isolated=private,
        )
        return {"ok": True, "memory": _jsonable(row)}

    @app.get("/api/memory", dependencies=[Depends(require_auth)])
    async def memory_list(
        limit: int = Query(default=50, ge=1, le=200),
        agent_id: str | None = None,
    ) -> dict[str, Any]:
        own, private = agent_scope(agent_id)
        rows = db.list_memories(limit=limit, agent_id=own, isolated=private)
        return {"ok": True, "memories": [_jsonable(row) for row in rows]}

    @app.get("/api/memory/search", dependencies=[Depends(require_auth)])
    async def memory_search(
        q: str = Query(min_length=1),
        limit: int = Query(default=5, ge=1, le=20),
        agent_id: str | None = None,
    ) -> dict[str, Any]:
        own, private = agent_scope(agent_id)
        rows = await memory.search(q, limit=limit, agent_id=own, isolated=private)
        return {"ok": True, "query": q, "results": [_jsonable(row) for row in rows]}

    @app.delete("/api/memory/{memory_id}", dependencies=[Depends(require_auth)])
    async def memory_delete(memory_id: UUID, agent_id: str | None = None) -> dict[str, Any]:
        own, private = agent_scope(agent_id)
        row = db.get_memory(memory_id)
        owner = str((row or {}).get("agent_id") or "")
        owner_agent = agent_store.get_agent(owner) if owner else None
        # Отделен агент трие само своето. Общите агенти не виждат и не трият спомени на отделен агент.
        allowed = owner == own if private else not is_isolated(owner_agent)
        if not row or not allowed:
            raise HTTPException(status_code=404, detail="споменът не е намерен")
        db.delete_memory(memory_id)
        memory.sync_files()
        return {"ok": True, "deleted": True}

    # Преди „/api/sessions/{session_id}“, иначе „search“ би се прочело като номер на разговор.
    app.include_router(
        memory_router(
            require_auth, engine=engine, db=db, memory=memory, projects=projects,
            need_agent=need_agent, main_agent=agent_store.get_default, files_for=files_for, jsonable=_jsonable,
        )
    )

    @app.get("/api/sessions", dependencies=[Depends(require_auth)])
    async def list_sessions(agent_id: str | None = None, limit: int = Query(default=50, ge=1, le=200)) -> dict[str, Any]:
        agent = need_agent(agent_id) if agent_id else agent_store.get_default()
        if not agent:
            return {"ok": True, "sessions": []}
        rows = db.list_sessions(str(agent["id"]), include_unowned=bool(agent.get("is_default")), limit=limit)
        return {"ok": True, "sessions": [_jsonable(row) for row in rows]}

    def need_session(session_id: UUID, agent_id: str | None) -> dict[str, Any]:
        row = db.get_session(session_id)
        agent = need_agent(agent_id) if agent_id else None
        owner = str((row or {}).get("agent_id") or "")
        if agent:
            mine = owner == str(agent["id"]) or (not owner and agent.get("is_default"))
        else:
            mine = not owner or not is_isolated(agent_store.get_agent(owner))
        if not row or not mine:
            raise HTTPException(status_code=404, detail="разговорът не е намерен")
        return row

    @app.get("/api/sessions/{session_id}/messages", dependencies=[Depends(require_auth)])
    async def session_messages(
        session_id: UUID,
        agent_id: str | None = None,
        limit: int = Query(default=200, ge=1, le=1000),
    ) -> dict[str, Any]:
        row = need_session(session_id, agent_id)
        rows = db.list_messages(session_id, limit=limit)
        return {
            "ok": True,
            "session": _jsonable(row),
            "busy": engine.busy(str(session_id)),
            "continues": engine.going_on(str(session_id)),
            "messages": [_jsonable({**item, "payload": shown_again(item.get("payload"))}) for item in rows],
        }

    @app.patch("/api/sessions/{session_id}", dependencies=[Depends(require_auth)])
    async def rename_session(session_id: UUID, body: SessionPatchRequest, agent_id: str | None = None) -> dict[str, Any]:
        need_session(session_id, agent_id)
        db.set_session_title(session_id, body.title.strip())
        return {"ok": True}

    @app.delete("/api/sessions/{session_id}", dependencies=[Depends(require_auth)])
    async def delete_session(session_id: UUID, agent_id: str | None = None) -> dict[str, Any]:
        need_session(session_id, agent_id)
        engine.stop(str(session_id))
        db.delete_session(session_id)
        return {"ok": True, "deleted": True}

    @app.get("/api/voice/voices", dependencies=[Depends(require_auth)])
    async def list_voices() -> dict[str, Any]:
        return {"ok": True, "voices": tts.voices()}

    @app.post("/api/voice/stt", dependencies=[Depends(require_auth)])
    async def voice_stt(file: UploadFile = File(...), language: str | None = Query(default=None)) -> dict[str, Any]:
        try:
            result = await asyncio.to_thread(stt.transcribe_bytes, file.filename, await file.read(), language or "auto")
        except VoiceError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"ok": True, **result}

    @app.post("/api/voice/tts", dependencies=[Depends(require_auth)])
    async def voice_tts(body: TtsRequest, raw: bool = False) -> Any:
        own, _private = agent_scope(body.agent_id)
        spoken = await speak(body.text, own, body.language)
        if raw:
            # За живия разговор: само звукът, без файл за всяко изречение.
            return Response(spoken["audio"], media_type="audio/wav")
        return {
            "ok": True,
            "text": spoken["text"],
            "engine": spoken["engine"],
            "fallback": spoken["fallback"],
            "language": spoken.get("language") or "bg",
            "audio_base64": base64.b64encode(spoken["audio"]).decode("ascii"),
            "audio_url": save_voice(files_for(own), spoken["audio"], own),
        }

    @app.post("/api/voice/converse", dependencies=[Depends(require_auth)])
    async def voice_converse(
        file: UploadFile = File(...),
        session_id: str | None = None,
        agent_id: str | None = None,
        mode: str | None = None,
        depth: str | None = None,
        effort: str | None = None,
        project_id: str | None = None,
        language: str | None = None,
    ) -> dict[str, Any]:
        try:
            transcript = await asyncio.to_thread(stt.transcribe_bytes, file.filename, await file.read(), language or "auto")
        except VoiceError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if not transcript["text"]:
            raise HTTPException(status_code=400, detail="няма разпознат текст")
        try:
            parsed_session = UUID(session_id) if session_id else None
            parsed_agent = UUID(agent_id) if agent_id else None
            parsed_project = UUID(project_id) if project_id else project_id
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="невалиден идентификатор") from exc
        chat_body = ChatRequest(
            message=transcript["text"],
            session_id=parsed_session,
            agent_id=parsed_agent,
            mode=mode,
            effort=level_id(effort) or None,
            depth=depth if depth in {"auto", "fast", "deep"} else None,
            stream=False,
            project_id=parsed_project,
        )
        chat_result = await _handle_chat(chat_body, wait_for_learning=False)
        own = str(chat_result.get("agent_id") or "") or None
        spoken = await speak(str(chat_result.get("reply") or ""), own)
        audio = spoken["audio"]
        return {
            "ok": True,
            "transcript": transcript["text"],
            "reply": chat_result.get("reply"),
            "session_id": chat_result.get("session_id"),
            "agent_id": chat_result.get("agent_id"),
            "mode": chat_result.get("mode"),
            "effort": chat_result.get("effort"),
            "sources": chat_result.get("sources") or [],
            "engine": spoken["engine"],
            "fallback": spoken["fallback"],
            "audio_base64": base64.b64encode(audio).decode("ascii"),
            "audio_url": save_voice(files_for(own), audio, own),
        }

    @app.post("/api/voice/livekit/token", dependencies=[Depends(require_auth)])
    async def livekit_token(body: LivekitTokenRequest) -> dict[str, Any]:
        agent_id = str(body.agent_id) if body.agent_id else None
        if agent_id:
            need_agent(agent_id)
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

    app.include_router(
        build_language_router(
            settings=settings,
            tools=tools,
            jobs=jobs,
            terms=terms,
            stt=stt,
            tts=tts,
            worker=worker_watch,
            require_auth=require_auth,
            agent_scope=agent_scope,
            main_agent_id=main_agent_id,
        )
    )

    @app.get("/api/permissions/tools", dependencies=[Depends(require_auth)])
    async def list_tool_permissions(agent_id: str | None = None) -> dict[str, Any]:
        agent_scope(agent_id)
        return {"ok": True, "tools": permissions.list_effective(tools.list_tools(), agent_id)}

    @app.put("/api/permissions/tools", dependencies=[Depends(require_auth)])
    async def update_tool_permissions(body: PermissionUpdateRequest) -> dict[str, Any]:
        agent = agent_scope(body.agent_id)[0]
        changed: list[dict[str, Any]] = []
        try:
            if body.preset:
                preset = PRESETS.get(body.preset)
                if not preset:
                    raise HTTPException(status_code=400, detail="няма такъв готов набор от права")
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
                        agent_scope(item.get("agent_id"))[0] or agent,
                    )
                )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"ok": True, "updated": [_jsonable(row) for row in changed]}

    @app.get("/api/approvals", dependencies=[Depends(require_auth)])
    async def list_approvals(status: str | None = "pending", agent_id: str | None = None) -> dict[str, Any]:
        own, _private = agent_scope(agent_id)
        rows = listed(permissions.list_approvals(status, own), own)
        return {"ok": True, "approvals": [{**_jsonable(row), **card(row, plugins, connectors)} for row in rows]}

    @app.post("/api/approvals/{approval_id}/approve", dependencies=[Depends(require_auth)])
    async def approve_tool(approval_id: str, agent_id: str | None = None) -> dict[str, Any]:
        need_row(permissions.get_approval(approval_id), agent_id, "одобрението не е намерено")
        # Първото натискане взима реда. Второто, дори от друг телефон, вече не го намира и нищо не се изпълнява два пъти.
        row = permissions.decide(approval_id, "approved", only_pending=True)
        if not row:
            raise HTTPException(status_code=404, detail="одобрението не е намерено")
        try:
            arguments = permissions.arguments_of(approval_id)
        except CryptoError as exc:
            permissions.decide(approval_id, "approved", {"ok": False, "error": str(exc)})
            raise HTTPException(status_code=409, detail="заявката вече не може да се отключи; поискай я отново") from exc
        result = await tools.run(
            str(row["tool_name"]),
            arguments,
            agent_id=str(row["agent_id"]) if row.get("agent_id") else None,
            bypass_policy=True,
            conversation_id=str(row["conversation_id"]) if row.get("conversation_id") else None,
        )
        decided = permissions.decide(approval_id, "executed" if result.get("ok") else "approved", result)
        text = outcome_text(str(row["tool_name"]), result)
        # Разговорът продължава сам от резултата. Съобщението за изход се пише само ако няма кой да продължи.
        continued = engine.go_on(row, result)
        if not continued:
            _tell_conversation(row, text)
        return {
            "ok": True,
            "approval": _jsonable(decided or row),
            "result": hide_secrets(_jsonable(result)),
            "continues": continued,
            "text": text,
        }

    def _tell_conversation(row: dict[str, Any], text: str) -> None:
        """The conversation that asked for the action hears what became of it."""
        if not row.get("conversation_id"):
            return
        try:
            if db.get_session(UUID(str(row["conversation_id"]))):
                db.add_message(UUID(str(row["conversation_id"])), "assistant", text)
        except Exception:
            log.exception("изходът от одобрението не се записа в разговора")

    @app.post("/api/approvals/{approval_id}/deny", dependencies=[Depends(require_auth)])
    async def deny_tool(approval_id: str, agent_id: str | None = None) -> dict[str, Any]:
        need_row(permissions.get_approval(approval_id), agent_id, "одобрението не е намерено")
        decided = permissions.decide(approval_id, "denied", {"ok": False, "error": "отказано от теб"}, only_pending=True)
        if not decided:
            raise HTTPException(status_code=404, detail="одобрението не е намерено")
        text = denied_text(str(decided["tool_name"]))
        continued = engine.go_on(decided, None)
        if not continued:
            _tell_conversation(decided, text)
        return {"ok": True, "approval": _jsonable(decided), "continues": continued, "text": text}

    @app.get("/api/agents/{agent_id}/safety", dependencies=[Depends(require_auth)])
    async def list_safety_events(agent_id: str) -> dict[str, Any]:
        need_agent(agent_id)
        return {"ok": True, "level": safety.level(agent_id), "events": [_jsonable(row) for row in safety.events(agent_id)]}

    @app.get("/api/agents/{agent_id}/settings", dependencies=[Depends(require_auth)])
    async def get_agent_settings(agent_id: str) -> dict[str, Any]:
        need_agent(agent_id)
        return {"ok": True, "settings": _jsonable(permissions.get_settings(agent_id))}

    @app.put("/api/agents/{agent_id}/settings", dependencies=[Depends(require_auth)])
    async def put_agent_settings(agent_id: str, body: AgentSettingsRequest) -> dict[str, Any]:
        need_agent(agent_id)
        saved = permissions.save_settings(agent_id, body.model_dump())
        return {"ok": True, "settings": _jsonable(saved)}

    @app.get("/api/skill-proposals", dependencies=[Depends(require_auth)])
    async def list_skill_proposals(agent_id: str | None = None, status: str | None = None) -> dict[str, Any]:
        own, _private = agent_scope(agent_id)
        return {"ok": True, "proposals": [_jsonable(row) for row in listed(proposals.list(own, status), own)]}

    @app.post("/api/skill-proposals", dependencies=[Depends(require_auth)])
    async def create_skill_proposal(body: SkillProposalRequest) -> dict[str, Any]:
        agent_scope(body.agent_id)
        try:
            created = proposals.create(body.model_dump())
        except ProposalError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"ok": True, "proposal": _jsonable(created), "skill_proposal": _jsonable(created)}

    def allow_tool(agent_id: str, tool_name: str) -> None:
        allowed = list((agent_store.get_agent(agent_id) or {}).get("allowed_tools") or [])
        if allowed and tool_name not in allowed:
            agent_store.update_agent(agent_id, {"allowed_tools": [*allowed, tool_name]})

    @app.post("/api/skill-proposals/{proposal_id}/install", dependencies=[Depends(require_auth)])
    async def install_skill_proposal(proposal_id: str, agent_id: str | None = None) -> dict[str, Any]:
        need_row(proposals.get(proposal_id), agent_id, "предложението не е намерено")
        try:
            return install_proposal(settings, proposals, permissions, proposal_id, main_agent_id(), allow=allow_tool)
        except (ProposalError, DocumentError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/skill-proposals/{proposal_id}/decline", dependencies=[Depends(require_auth)])
    async def decline_skill_proposal(proposal_id: str, agent_id: str | None = None) -> dict[str, Any]:
        need_row(proposals.get(proposal_id), agent_id, "предложението не е намерено")
        try:
            return decline_proposal(proposals, proposal_id)
        except ProposalError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.get("/api/agents/{agent_id}/teachings", dependencies=[Depends(require_auth)])
    async def list_agent_teachings(agent_id: str) -> dict[str, Any]:
        need_agent(agent_id)
        return {"ok": True, "teachings": [_jsonable(row) for row in with_use(teachings.list_teachings(agent_id))]}

    @app.post("/api/agents/{agent_id}/teachings", dependencies=[Depends(require_auth)])
    async def create_agent_teaching(agent_id: str, body: dict[str, Any]) -> dict[str, Any]:
        agent = need_agent(agent_id)
        try:
            saved = teachings.upsert(agent_id, str(body.get("topic") or body.get("title") or ""), str(body.get("content") or body.get("lesson") or ""))
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"ok": True, "teaching": _jsonable(saved), "badge": teachings.badge(str(agent.get("name") or "агента"), saved)}

    @app.delete("/api/agents/{agent_id}/teachings/{teaching_id}", dependencies=[Depends(require_auth)])
    async def delete_agent_teaching(agent_id: str, teaching_id: str) -> dict[str, Any]:
        need_agent(agent_id)
        deleted = teachings.delete(agent_id, teaching_id)
        if not deleted:
            raise HTTPException(status_code=404, detail="урокът не е намерен")
        return {"ok": True, "deleted": True}

    @app.get("/api/agents/{agent_id}/auctions", dependencies=[Depends(require_auth)])
    async def list_agent_auctions(agent_id: str) -> dict[str, Any]:
        need_agent(agent_id)
        return {"ok": True, "auctions": [_jsonable(row) for row in watches.list_watches(agent_id)]}

    @app.post("/api/agents/{agent_id}/auctions", dependencies=[Depends(require_auth)])
    async def create_agent_auction(agent_id: str, body: dict[str, Any]) -> dict[str, Any]:
        need_agent(agent_id)
        parsed = await asyncio.to_thread(extract_auction, str(body.get("url") or ""), html=body.get("html"))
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
    async def list_files(path: str = Query(default=""), agent_id: str | None = None) -> dict[str, Any]:
        from core.tools.documents import DocumentError, resolve_inside

        root = files_for(agent_id).onyx_workspace_dir.resolve()
        root.mkdir(parents=True, exist_ok=True)
        try:
            target = resolve_inside(root, path or ".")
        except DocumentError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if not target.exists():
            return {"ok": True, "path": path, "entries": []}
        if target.is_file():
            return {"ok": True, "path": path, "entries": [{"name": target.name, "type": "file"}]}
        entries = await asyncio.to_thread(folder_entries, target)
        return {"ok": True, "path": str(target.relative_to(root)), "entries": entries}

    @app.get("/api/visual-cards", dependencies=[Depends(require_auth)])
    async def list_visual_cards(conversation_id: str | None = None, agent_id: str | None = None) -> dict[str, Any]:
        own, _private = agent_scope(agent_id)
        return {"ok": True, "cards": [_jsonable_card(row) for row in listed(visual_cards.list(conversation_id, own), own)]}

    @app.get("/api/visual-cards/{card_id}", dependencies=[Depends(require_auth)])
    async def get_visual_card(card_id: str, agent_id: str | None = None) -> dict[str, Any]:
        row = need_row(visual_cards.get(card_id), agent_id, "картата не е намерена")
        return {"ok": True, "card": _jsonable_card(row)}

    @app.post("/api/visual-cards", dependencies=[Depends(require_auth)])
    async def create_visual_card(body: VisualCardCreateRequest) -> dict[str, Any]:
        try:
            payload = card_from(body.model_dump(include={"topic", "steps", "stages", "payload"}))
        except VisualCardError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        row = visual_cards.create(
            payload,
            conversation_id=str(body.conversation_id) if body.conversation_id else None,
            topic=body.topic or payload["title"],
            agent_id=agent_scope(body.agent_id)[0],
        )
        return {"ok": True, "card": _jsonable_card(row)}

    @app.patch("/api/visual-cards/{card_id}/subtask", dependencies=[Depends(require_auth)])
    async def patch_visual_subtask(
        card_id: str, body: VisualSubtaskRequest, agent_id: str | None = None
    ) -> dict[str, Any]:
        row = need_row(visual_cards.get(card_id), agent_id, "картата не е намерена")
        payload = dict(row.get("payload") or {})
        try:
            updated = toggle_subtask(payload, body.subtask_id, body.done)
        except VisualCardError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        saved = visual_cards.save_payload(card_id, updated)
        return {"ok": True, "card": _jsonable_card(saved or row)}

    @app.get("/api/canvas", dependencies=[Depends(require_auth)])
    async def list_canvas(conversation_id: str | None = None, agent_id: str | None = None) -> dict[str, Any]:
        own, _private = agent_scope(agent_id)
        rows = canvas.list(own, conversation_id)
        return {"ok": True, "documents": listed(rows, own)}

    @app.post("/api/canvas", dependencies=[Depends(require_auth)])
    async def create_canvas(body: CanvasWriteRequest) -> dict[str, Any]:
        own = agent_scope(body.agent_id)[0]
        try:
            document = canvas.create(
                title=body.title,
                content=body.content,
                kind=body.kind,
                agent_id=own,
                conversation_id=str(body.conversation_id) if body.conversation_id else None,
            )
        except CanvasError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"ok": True, "document": document}

    @app.get("/api/canvas/{doc_id}", dependencies=[Depends(require_auth)])
    async def get_canvas(doc_id: str, agent_id: str | None = None) -> dict[str, Any]:
        row = need_row(canvas.get(doc_id), agent_id, "черновата не е намерена")
        return {"ok": True, "document": row, "versions": brief_versions(canvas.versions(doc_id))}

    @app.put("/api/canvas/{doc_id}", dependencies=[Depends(require_auth)])
    async def update_canvas(doc_id: str, body: CanvasWriteRequest) -> dict[str, Any]:
        need_row(canvas.get(doc_id), body.agent_id, "черновата не е намерена")
        try:
            saved = canvas.update(doc_id, title=body.title, content=body.content, kind=body.kind, expected=body.version)
        except CanvasConflict as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        except CanvasError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"ok": True, "document": saved}

    @app.delete("/api/canvas/{doc_id}", dependencies=[Depends(require_auth)])
    async def delete_canvas(doc_id: str, agent_id: str | None = None) -> dict[str, Any]:
        need_row(canvas.get(doc_id), agent_id, "черновата не е намерена")
        canvas.delete(doc_id)
        return {"ok": True, "deleted": doc_id}

    app.include_router(
        build_ui_router(
            settings=settings,
            llm=llm,
            canvas=canvas,
            web_apps=web_apps,
            forms=FormStore(db),
            require_auth=require_auth,
            agent_scope=agent_scope,
            need_row=need_row,
            listed=listed,
        )
    )

    def _integrations_error(exc: Exception) -> HTTPException:
        return HTTPException(status_code=400, detail=str(exc))

    async def _run_for_person(tool: str, arguments: dict[str, Any], own: str | None, agreed: bool = False) -> Any:
        """The API goes through the same rights and the same log as the chat. What waits for approval answers 202."""
        result = await tools.run(tool, arguments, agent_id=own, bypass_policy=agreed)
        if result.get("queued"):
            return JSONResponse({"ok": False, "queued": True, "approval_id": result["approval_id"], "detail": result["error"]}, status_code=202)
        if not result["ok"]:
            raise HTTPException(status_code=403 if result.get("decision") == "block" else 400, detail=str(result["error"]))
        return {"ok": True, **_jsonable(result["result"])} if isinstance(result.get("result"), dict) else {"ok": True, "result": result.get("result")}

    @app.get("/api/plugins", dependencies=[Depends(require_auth)])
    async def list_plugins(agent_id: str | None = None) -> dict[str, Any]:
        own, _private = agent_scope(agent_id)
        return {"ok": True, "plugins": plugins.list_plugins(own), "catalog": plugins.catalog()}

    @app.post("/api/plugins/upload", dependencies=[Depends(require_auth)])
    async def upload_plugin(files: list[UploadFile] = File(...), agent_id: str | None = Form(default=None)) -> dict[str, Any]:
        """A zip or a folder. The answer says what it is and what it asks for; nothing runs before the person installs it."""
        own, _private = agent_scope(agent_id)
        content = {str(item.filename or ""): await item.read() for item in files[:200]}
        try:
            review = await asyncio.to_thread(plugins.review_upload, own, content)
        except PluginError as exc:
            raise _integrations_error(exc) from exc
        return {"ok": True, "review": review}

    @app.post("/api/plugins/install", dependencies=[Depends(require_auth)])
    async def install_plugin(body: PluginInstallRequest) -> dict[str, Any]:
        own, _private = agent_scope(body.agent_id)
        try:
            row = await asyncio.to_thread(plugins.install, own, body.plugin_id, body.manifest, body.upload_id)
        except PluginError as exc:
            raise _integrations_error(exc) from exc
        return {"ok": True, "plugin": row}

    @app.post("/api/plugins/{plugin_id}/enable", dependencies=[Depends(require_auth)])
    async def enable_plugin(plugin_id: str, agent_id: str | None = None) -> dict[str, Any]:
        own, _private = agent_scope(agent_id)
        try:
            row = plugins.set_enabled(own, plugin_id, True)
        except PluginError as exc:
            raise _integrations_error(exc) from exc
        return {"ok": True, "plugin": row}

    @app.post("/api/plugins/{plugin_id}/disable", dependencies=[Depends(require_auth)])
    async def disable_plugin(plugin_id: str, agent_id: str | None = None) -> dict[str, Any]:
        own, _private = agent_scope(agent_id)
        try:
            row = plugins.set_enabled(own, plugin_id, False)
        except PluginError as exc:
            raise _integrations_error(exc) from exc
        return {"ok": True, "plugin": row}

    @app.delete("/api/plugins/{plugin_id}", dependencies=[Depends(require_auth)])
    async def uninstall_plugin(plugin_id: str, agent_id: str | None = None) -> dict[str, Any]:
        own, _private = agent_scope(agent_id)
        try:
            result = plugins.uninstall(own, plugin_id)
        except PluginError as exc:
            raise _integrations_error(exc) from exc
        return result

    @app.post("/api/plugins/{plugin_id}/discover", dependencies=[Depends(require_auth)])
    async def discover_plugin(plugin_id: str, agent_id: str | None = None) -> dict[str, Any]:
        own, _private = agent_scope(agent_id)
        try:
            row = await asyncio.to_thread(plugins.discover, own, plugin_id)
        except PluginError as exc:
            raise _integrations_error(exc) from exc
        return {"ok": True, "plugin": row}

    @app.post("/api/plugins/{plugin_id}/call", dependencies=[Depends(require_auth)])
    async def call_plugin(plugin_id: str, body: PluginCallRequest) -> dict[str, Any]:
        own, _private = agent_scope(body.agent_id)
        try:
            plugins.tool_of(own, plugin_id, body.tool)
        except PluginError as exc:
            raise _integrations_error(exc) from exc
        done = await _run_for_person("manage_plugins", {"action": "call", "plugin_id": plugin_id, "tool": body.tool, "arguments": body.arguments}, own)
        return {**done, "text": readable(done.get("result"))} if isinstance(done, dict) else done

    @app.get("/api/connectors", dependencies=[Depends(require_auth)])
    async def list_connectors(agent_id: str | None = None) -> dict[str, Any]:
        own, _private = agent_scope(agent_id)
        return {"ok": True, "connectors": connectors.list_connectors(own), "catalog": connectors.catalog()}

    @app.post("/api/connectors/connect", dependencies=[Depends(require_auth)])
    async def connect_connector(body: ConnectorConnectRequest) -> dict[str, Any]:
        own, _private = agent_scope(body.agent_id)
        creds = dict(body.credentials)
        if body.token:
            creds.setdefault("token", body.token)
        try:
            row = await asyncio.to_thread(connectors.connect, own, body.provider, body.auth_type, creds, body.account_label)
        except ConnectorError as exc:
            raise _integrations_error(exc) from exc
        return {"ok": True, "connector": row}

    @app.post("/api/connectors/{provider}/oauth/start", dependencies=[Depends(require_auth)])
    async def start_sign_in(provider: str, body: ConnectorSignInRequest, request: Request) -> dict[str, Any]:
        own, _private = agent_scope(body.agent_id)
        try:
            back = redirect_for(body.origin, request.headers.get("host") or "")
            url = connectors.oauth_start(own, provider, body.fields, back)
        except ConnectorError as exc:
            raise _integrations_error(exc) from exc
        return {"ok": True, "url": url, "redirect_uri": back}

    @app.get(CALLBACK)
    async def finish_sign_in(state: str = "", code: str = "", error: str = "") -> HTMLResponse:
        """The service sends the person here without our token. The one-time state is the only key that opens it."""
        headers = {"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"}
        if error:
            return HTMLResponse(oauth_page("Не е свързано", "Достъпът не беше разрешен. Затвори прозореца и опитай пак, ако искаш."), 400, headers)
        try:
            row = await asyncio.to_thread(connectors.oauth_finish, state, code)
        except ConnectorError as exc:
            return HTMLResponse(oauth_page("Не е свързано", f"Причина: {exc}."), 400, headers)
        return HTMLResponse(oauth_page("Свързано", f"{name_of(row['provider'])} е свързано. Затвори този прозорец и се върни в настройките."), headers=headers)

    @app.post("/api/connectors/{provider}/test", dependencies=[Depends(require_auth)])
    async def test_connector(provider: str, agent_id: str | None = None) -> dict[str, Any]:
        own, _private = agent_scope(agent_id)
        try:
            row = await asyncio.to_thread(connectors.test, own, provider)
        except ConnectorError as exc:
            raise _integrations_error(exc) from exc
        return {"ok": True, "connector": row}

    @app.post("/api/connectors/{provider}/disconnect", dependencies=[Depends(require_auth)])
    async def disconnect_connector(provider: str, agent_id: str | None = None) -> dict[str, Any]:
        own, _private = agent_scope(agent_id)
        try:
            result = connectors.disconnect(own, provider)
        except ConnectorError as exc:
            raise _integrations_error(exc) from exc
        return result

    @app.post("/api/connectors/{provider}/action", dependencies=[Depends(require_auth)])
    async def connector_action(provider: str, body: ConnectorActionRequest) -> dict[str, Any]:
        own, _private = agent_scope(body.agent_id)
        try:
            connectors.adapter(own, connectors.choose(own, provider))
        except ConnectorError as exc:
            raise _integrations_error(exc) from exc
        return await _run_for_person("connector_action", {"provider": provider, "action": body.action, "arguments": body.arguments}, own)

    @app.get("/api/sync/status", dependencies=[Depends(require_auth)])
    async def sync_status(agent_id: str | None = None) -> dict[str, Any]:
        own, _private = agent_scope(agent_id)
        return sync.status(own)

    @app.post("/api/sync/local", dependencies=[Depends(require_auth)])
    async def sync_local(body: SyncLocalRequest) -> dict[str, Any]:
        own, _private = agent_scope(body.agent_id)
        place = {"start": body.start, "end": body.end, "location": body.location}
        try:
            row = sync.put_local(own, body.title, body.body, body.kind, body.id, body.share_with, **place)
        except (SyncError, ConnectorError) as exc:
            raise _integrations_error(exc) from exc
        return {"ok": True, "record": row}

    @app.get("/api/sync/local", dependencies=[Depends(require_auth)])
    async def sync_records(agent_id: str | None = None) -> dict[str, Any]:
        own, _private = agent_scope(agent_id)
        return {"ok": True, "records": sync.list_local(own)}

    @app.put("/api/sync/local/{record_id}/share", dependencies=[Depends(require_auth)])
    async def sync_share(record_id: str, body: SyncShareRequest) -> dict[str, Any]:
        own, _private = agent_scope(body.agent_id)
        try:
            return {"ok": True, "record": sync.share(own, record_id, body.share_with)}
        except (SyncError, ConnectorError) as exc:
            raise _integrations_error(exc) from exc

    @app.post("/api/sync/local/{record_id}/restore", dependencies=[Depends(require_auth)])
    async def sync_restore(record_id: str, agent_id: str | None = None) -> dict[str, Any]:
        own, _private = agent_scope(agent_id)
        try:
            return {"ok": True, "record": sync.restore(own, record_id)}
        except SyncError as exc:
            raise _integrations_error(exc) from exc

    @app.delete("/api/sync/local/{record_id}", dependencies=[Depends(require_auth)])
    async def sync_delete(record_id: str, agent_id: str | None = None) -> dict[str, Any]:
        own, _private = agent_scope(agent_id)
        try:
            return {"ok": True, **sync.delete_local(own, record_id)}
        except SyncError as exc:
            raise _integrations_error(exc) from exc

    @app.put("/api/sync/config", dependencies=[Depends(require_auth)])
    async def sync_config(body: SyncConfigRequest) -> dict[str, Any]:
        own, _private = agent_scope(body.agent_id)
        try:
            state = sync.configure(own, body.provider, body.policy, body.schedule_seconds)
        except (SyncError, ConnectorError) as exc:
            raise _integrations_error(exc) from exc
        return {"ok": True, "state": state}

    @app.post("/api/sync/run", dependencies=[Depends(require_auth)])
    async def sync_run(body: SyncRunRequest) -> dict[str, Any]:
        own, _private = agent_scope(body.agent_id)
        try:
            connectors.adapter(own, body.provider)
        except (SyncError, ConnectorError) as exc:
            raise _integrations_error(exc) from exc
        action = {"action": "preview" if body.dry_run else "run", "provider": body.provider, **({"policy": body.policy} if body.policy else {})}
        chosen = tools.allowed_for(own)
        # Натиснатият бутон е самото съгласие. Изричното „пита ме“ или „спряно“ в правата остава по-силно от него.
        agreed = sync.refused(own) is None and (not chosen or "sync_data" in chosen)
        return await _run_for_person("sync_data", action, own, agreed)

    @app.get("/api/sync/history", dependencies=[Depends(require_auth)])
    async def sync_history(agent_id: str | None = None) -> dict[str, Any]:
        own, _private = agent_scope(agent_id)
        return {"ok": True, "history": sync.history(own)}

    @app.get("/api/sync/conflicts", dependencies=[Depends(require_auth)])
    async def sync_conflicts(agent_id: str | None = None) -> dict[str, Any]:
        own, _private = agent_scope(agent_id)
        return {"ok": True, "conflicts": sync.conflicts(own)}

    @app.post("/api/sync/conflicts/{conflict_id}/resolve", dependencies=[Depends(require_auth)])
    async def sync_resolve(conflict_id: str, body: SyncResolveRequest) -> dict[str, Any]:
        own, _private = agent_scope(body.agent_id)
        try:
            result = await asyncio.to_thread(sync.resolve_conflict, own, conflict_id, body.winner)
        except (SyncError, ConnectorError) as exc:
            raise _integrations_error(exc) from exc
        return result

    @app.post("/api/chat", dependencies=[Depends(require_auth)])
    async def chat(body: ChatRequest) -> Any:
        return await _handle_chat(body)

    @app.post("/api/chat/warm", dependencies=[Depends(require_auth)])
    async def warm_chat(agent_id: str | None = None, effort: str | None = None) -> dict[str, Any]:
        """Studio calls this when a chat opens. The answer comes at once, the reading goes on in the background."""
        engine.background(engine.warm(agent_scope(agent_id)[0], effort))
        return {"ok": True}

    @app.get("/api/effort", dependencies=[Depends(require_auth)])
    async def effort_levels(agent_id: str | None = None) -> dict[str, Any]:
        """The levels for the menu: which are ready on this server, which one this agent starts with and its floor."""
        agent = need_agent(agent_id) if agent_id else agent_store.get_default()
        installed = await llm.installed() if hasattr(llm, "installed") else None
        return {
            "ok": True,
            "name": PUBLIC_MODEL,
            "levels": levels_status(settings, installed),
            "default": pick_level(agent=agent).id,
            "minimum": level_id((agent or {}).get("min_effort")),
        }

    @app.post("/api/chat/stop", dependencies=[Depends(require_auth)])
    async def stop_chat(body: StopRequest) -> dict[str, Any]:
        return {"ok": True, "stopped": engine.stop(str(body.session_id))}

    async def _handle_chat(body: ChatRequest, wait_for_learning: bool = True) -> Any:
        try:
            turn = engine.prepare(
                TurnRequest(
                    message=body.message,
                    session_id=body.session_id,
                    agent_id=str(body.agent_id) if body.agent_id else None,
                    mode=body.mode,
                    effort=body.effort,
                    depth=body.depth,
                    title=body.title,
                    include_reasoning=body.include_reasoning,
                    stream=body.stream,
                    project_id=None if body.project_id is None else str(body.project_id),
                    draft_id=str(body.draft_id) if body.draft_id else None,
                )
            )
            if not body.stream:
                return await engine.reply(turn, wait_for_learning)
        except TurnError as exc:
            raise HTTPException(status_code=exc.status, detail=exc.detail) from exc

        async def events() -> AsyncIterator[str]:
            async for event in engine.stream(turn):
                yield f"data: {json.dumps(event, ensure_ascii=False, default=str)}\n\n"

        return StreamingResponse(
            events(),
            media_type="text/event-stream",
            # Без това прокси пред сървъра може да задържи думите до края на отговора.
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    site_chat = SiteChat(settings, llm)
    # Module 9: personal agents, one-time tasks and routines use the same Postgres stores and live scheduler as Studio.
    site_chat.bind_native(
        agents=agent_store,
        automations=automation_store,
        engine=automation_engine,
        tasks=agent_tasks.store,
        plugins=plugins,
        proposals=proposals,
        connectors=connectors,
        sync=sync,
        permissions=permissions,
        safety=safety,
        approvals=permissions,
        rows=rows,
        db=db,
        chat_engine=engine,
        tools=tools,
        skills=skills,
    )
    site_chat.bind_computer(computer, permissions)
    from core.site_plugin_vault import hub_for

    hub = hub_for(settings, connectors=connectors, computer=computer, permissions=permissions, rows=rows)
    app.state.plugin_hub = hub
    app.state.site_plugin_vault = hub.vault
    app.state.site_chat = site_chat
    app.include_router(build_router(settings, site_chat))
    # Dot: програмата пита както е свикнала, а Onyx се нагажда към нея. Един модел, една опашка със сайта.
    dot_turns = DotTurns(settings, llm, lock=site_chat._turn)
    app.state.dot_turns = dot_turns
    def signed_in(request: Request) -> bool:
        return bool(auth.read_token(request.cookies.get(COOKIE_NAME)))

    app.include_router(build_dot_turn_router(settings, dot_turns, signed_in))
    app.include_router(build_dot_hands_router(settings, signed_in))
    mount_ted(app, settings.onyx_ted_dir)
    app.include_router(files_router(library, files_for, require_auth))
    from api.routes.dot_activity import build_dot_activity_router
    from api.routes.dot_memory import build_dot_memory_router
    from api.routes.dot_workspace import build_dot_workspace_router

    # /api/dot/activity/all is registered before /api/dot/{dot_id}/… so the feed is never shadowed.
    app.include_router(build_dot_activity_router(dot_activity, require_auth, need_agent, settings, agent_store))
    app.include_router(build_dot_memory_router(dot_memory, require_auth, need_agent, settings, agent_store))
    app.include_router(build_dot_workspace_router(dot_workspace, require_auth, need_agent, settings, agent_store))
    return app


def send_file(target: Path, disposition: str) -> FileResponse:
    return FileResponse(
        target,
        media_type=VIEWABLE.get(target.suffix.lower()),
        filename=target.name,
        content_disposition_type=disposition,
        headers={"X-Content-Type-Options": "nosniff"},
    )


def too_big(megabytes: int) -> str:
    return f"файлът е твърде голям: най-много {megabytes} MB"


class BodyLimit:
    """Refuse a huge request before it is read. A plain ASGI layer, so the streamed answers of the chat stay untouched."""

    def __init__(self, app: Any, megabytes: int) -> None:
        self.app = app
        self.megabytes = megabytes

    async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
        length = dict(scope.get("headers") or []).get(b"content-length", b"0")
        # Един мегабайт отгоре е за обвивката около самия файл.
        limit, received = (self.megabytes + 1) * MEGABYTE, 0
        if scope["type"] == "http" and length.isdigit() and int(length) > limit:
            await JSONResponse({"detail": too_big(self.megabytes)}, status_code=413)(scope, receive, send)
            return

        async def counted() -> Any:
            # Заявка на части не казва колко е голяма, затова се брои, докато пристига.
            nonlocal received
            message = await receive()
            received += len(message.get("body") or b"")
            if received > limit:
                raise HTTPException(status_code=413, detail=too_big(self.megabytes))
            return message

        await self.app(scope, counted, send)


def _jsonable_card(row: dict[str, Any]) -> dict[str, Any]:
    payload = row.get("payload")
    if isinstance(payload, str):
        payload = json.loads(payload)
    out = _jsonable(row)
    out["payload"] = payload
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
