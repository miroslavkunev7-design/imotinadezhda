"""Site Dot agents, user sections, and opt-in teammate links.

The live CRM talks to these routes with the site key. Agents start unlinked:
they may pass work only after Miro adds a teammate or puts them in the same
section. Seeded agents can be deleted and stay gone after restart.
"""

from __future__ import annotations

import json
import logging
import re
import secrets
import tempfile
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, Header, HTTPException, Request
from fastapi.responses import JSONResponse

log = logging.getLogger("onyx.site_dot_agents")

STORE_NAME = "site_dot_agents.json"
_STORES: dict[str, "DotAgentStore"] = {}
_LOCK = threading.Lock()
_MENTION = re.compile(r"@([^\s@]{1,80})")

SEED_AGENTS = (
    {
        "id": "dot",
        "name": "DOT",
        "description": "Личният DOT на агенцията",
        "system_prompt": "Ти си DOT, личният асистент на агенцията Имоти Надежда.",
        "avatar_color": "#0C48FF",
        "avatar_shape": "robot",
        "seeded": True,
    },
)


class DotAgentError(Exception):
    def __init__(self, status: int, detail: str) -> None:
        super().__init__(detail)
        self.status = status
        self.detail = detail


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def store_path(settings: Any) -> Path:
    explicit = getattr(settings, "onyx_site_dot_agents", None)
    if explicit:
        return Path(explicit)
    workspace = Path(getattr(settings, "onyx_workspace_dir", "/opt/onyx/workspace"))
    preferred = (
        Path("/opt/onyx/data") / STORE_NAME
        if str(workspace).startswith("/opt/onyx")
        else workspace.parent / "data" / STORE_NAME
    )
    try:
        preferred.parent.mkdir(parents=True, exist_ok=True)
        probe = preferred.parent / ".write_check"
        probe.write_text("ok", encoding="utf-8")
        probe.unlink(missing_ok=True)
        return preferred
    except OSError:
        fallback = Path(tempfile.gettempdir()) / "onyx-data" / STORE_NAME
        fallback.parent.mkdir(parents=True, exist_ok=True)
        return fallback


def _empty() -> dict[str, Any]:
    return {"agents": [], "sections": [], "deleted_seed_ids": [], "messages": []}


def _as_id_list(value: Any) -> list[str]:
    if value in (None, "", "all", "*"):
        return []
    if isinstance(value, str):
        text = value.strip()
        if text.lower() in {"all", "*"}:
            return []
        return [text] if text else []
    if isinstance(value, (list, tuple, set)):
        out: list[str] = []
        for item in value:
            ident = str(item or "").strip()
            if ident and ident.lower() not in {"all", "*"} and ident not in out:
                out.append(ident)
        return out
    return []


def _needs_migrate(raw: Any) -> bool:
    return raw in ("all", "*") or (isinstance(raw, str) and raw.strip().lower() in {"all", "*"})


class DotAgentStore:
    def __init__(self, path: Path) -> None:
        self.path = Path(path)
        self._lock = threading.Lock()
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.seed_agents()

    def _read(self) -> dict[str, Any]:
        if not self.path.is_file():
            return _empty()
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return _empty()
        if not isinstance(data, dict):
            return _empty()
        data.setdefault("agents", [])
        data.setdefault("sections", [])
        data.setdefault("deleted_seed_ids", [])
        data.setdefault("messages", [])
        return data

    def _write(self, data: dict[str, Any]) -> None:
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(self.path)

    def seed_agents(self) -> None:
        with self._lock:
            data = self._read()
            changed = self._migrate(data)
            known = {str(row.get("id")) for row in data["agents"] if isinstance(row, dict)}
            deleted = {str(item) for item in data.get("deleted_seed_ids") or []}
            for seed in SEED_AGENTS:
                if seed["id"] in known or seed["id"] in deleted:
                    continue
                data["agents"].append(self._blank_agent(seed, seeded=True))
                changed = True
            if changed or not self.path.is_file():
                self._write(data)

    def _migrate(self, data: dict[str, Any]) -> bool:
        changed = False
        for row in data.get("agents") or []:
            if not isinstance(row, dict):
                continue
            raw = row.get("teammate_ids")
            if raw is None:
                raw = row.get("linked_ids")
            linked_all = isinstance(raw, (list, tuple, set)) and any(str(item).strip().lower() in {"all", "*"} for item in raw)
            if _needs_migrate(raw) or linked_all or row.get("link_all") is True:
                row["teammate_ids"] = []
                row["linked_ids"] = []
                row["link_all"] = False
                changed = True
            else:
                cleaned = _as_id_list(raw)
                if row.get("teammate_ids") != cleaned or row.get("linked_ids") != cleaned or row.get("link_all"):
                    row["teammate_ids"] = cleaned
                    row["linked_ids"] = cleaned
                    row["link_all"] = False
                    changed = True
            if "section_id" not in row:
                row["section_id"] = None
                changed = True
            if "seeded" not in row:
                row["seeded"] = str(row.get("id")) in {seed["id"] for seed in SEED_AGENTS}
                changed = True
        return changed

    def _blank_agent(self, payload: dict[str, Any], *, seeded: bool = False) -> dict[str, Any]:
        name = str(payload.get("name") or "").strip()
        if not name:
            raise DotAgentError(400, "Въведете име на DOT.")
        ident = str(payload.get("id") or "").strip() or str(uuid4())
        teammates = _as_id_list(payload.get("teammate_ids", payload.get("linked_ids")))
        section_id = str(payload.get("section_id") or "").strip() or None
        return {
            "id": ident,
            "name": name[:80],
            "description": str(payload.get("description") or "")[:400],
            "system_prompt": str(payload.get("system_prompt") or payload.get("prompt") or f"Ти си {name}.")[:4000],
            "avatar_color": str(payload.get("avatar_color") or payload.get("color") or "#0C48FF")[:24],
            "avatar_shape": str(payload.get("avatar_shape") or payload.get("shape") or "robot")[:24],
            "avatar_icon": str(payload.get("avatar_icon") or payload.get("avatar") or "")[:80],
            "avatar": str(payload.get("avatar") or payload.get("avatar_icon") or "")[:80],
            "avatar_url": str(payload.get("avatar_url") or "")[:200],
            "notifications": bool(payload.get("notifications", True)),
            "hidden": bool(payload.get("hidden", False)),
            "teammate_ids": teammates,
            "linked_ids": teammates,
            "link_all": False,
            "section_id": section_id,
            "seeded": bool(seeded or payload.get("seeded")),
            "studio_id": str(payload.get("studio_id") or "") or None,
            "allowed_tools": list(payload.get("allowed_tools") or []),
            "created_at": _now(),
            "updated_at": _now(),
        }

    def public_agent(self, row: dict[str, Any]) -> dict[str, Any]:
        teammates = _as_id_list(row.get("teammate_ids", row.get("linked_ids")))
        return {
            **row,
            "teammate_ids": teammates,
            "linked_ids": teammates,
            "link_all": False,
            "section_id": row.get("section_id") or None,
            "seeded": bool(row.get("seeded")),
        }

    def list_agents(self) -> list[dict[str, Any]]:
        self.seed_agents()
        with self._lock:
            return [self.public_agent(row) for row in self._read()["agents"] if isinstance(row, dict)]

    def get_agent(self, agent_id: str) -> dict[str, Any] | None:
        wanted = str(agent_id or "").strip()
        for row in self.list_agents():
            if row["id"] == wanted or row["name"].lower() == wanted.lower():
                return row
        return None

    def site_ids(self) -> list[str]:
        return [row["id"] for row in self.list_agents()]

    def create_agent(self, payload: dict[str, Any]) -> dict[str, Any]:
        self.seed_agents()
        with self._lock:
            data = self._read()
            row = self._blank_agent(payload, seeded=False)
            if any(str(item.get("id")) == row["id"] for item in data["agents"]):
                raise DotAgentError(409, "Този DOT вече съществува.")
            if row["section_id"] and not self._section_exists(data, row["section_id"]):
                raise DotAgentError(404, "Графата не е намерена.")
            row["teammate_ids"] = [item for item in row["teammate_ids"] if item != row["id"]]
            row["linked_ids"] = list(row["teammate_ids"])
            data["agents"].append(row)
            self._write(data)
            return self.public_agent(row)

    def update_agent(self, agent_id: str, patch: dict[str, Any]) -> dict[str, Any]:
        self.seed_agents()
        with self._lock:
            data = self._read()
            row = self._find(data, agent_id)
            if row is None:
                raise DotAgentError(404, "DOT агентът не е намерен.")
            for key in (
                "name",
                "description",
                "system_prompt",
                "avatar_color",
                "avatar_shape",
                "avatar_icon",
                "avatar",
                "avatar_url",
            ):
                if patch.get(key) not in (None, ""):
                    row[key] = str(patch[key]).strip()
            if "prompt" in patch and patch.get("prompt") not in (None, ""):
                row["system_prompt"] = str(patch["prompt"]).strip()[:4000]
            if "notifications" in patch and patch["notifications"] is not None:
                row["notifications"] = bool(patch["notifications"])
            if "hidden" in patch and patch["hidden"] is not None:
                row["hidden"] = bool(patch["hidden"])
            if "studio_id" in patch:
                row["studio_id"] = str(patch.get("studio_id") or "") or None
            if "allowed_tools" in patch:
                tools = patch.get("allowed_tools")
                row["allowed_tools"] = [str(item) for item in tools] if isinstance(tools, (list, tuple)) else []
            if "section_id" in patch:
                section_id = str(patch.get("section_id") or "").strip() or None
                if section_id and not self._section_exists(data, section_id):
                    raise DotAgentError(404, "Графата не е намерена.")
                row["section_id"] = section_id
            if "teammate_ids" in patch or "linked_ids" in patch:
                teammates = _as_id_list(patch.get("teammate_ids", patch.get("linked_ids")))
                row["teammate_ids"] = [item for item in teammates if item != row["id"]]
                row["linked_ids"] = list(row["teammate_ids"])
            row["link_all"] = False
            row["updated_at"] = _now()
            self._write(data)
            return self.public_agent(row)

    def delete_agent(self, agent_id: str) -> str:
        self.seed_agents()
        with self._lock:
            data = self._read()
            row = self._find(data, agent_id)
            if row is None:
                raise DotAgentError(404, "DOT агентът не е намерен.")
            gone = str(row["id"])
            data["agents"] = [item for item in data["agents"] if str(item.get("id")) != gone]
            if row.get("seeded") and gone not in data["deleted_seed_ids"]:
                data["deleted_seed_ids"].append(gone)
            for item in data["agents"]:
                mates = [peer for peer in _as_id_list(item.get("teammate_ids")) if peer != gone]
                item["teammate_ids"] = mates
                item["linked_ids"] = mates
            self._write(data)
            return gone

    def list_sections(self) -> list[dict[str, Any]]:
        self.seed_agents()
        with self._lock:
            rows = [row for row in self._read()["sections"] if isinstance(row, dict)]
            return sorted(rows, key=lambda row: (int(row.get("order") or 0), str(row.get("name") or "")))

    def create_section(self, payload: dict[str, Any]) -> dict[str, Any]:
        name = str(payload.get("name") or "").strip()
        if not name:
            raise DotAgentError(400, "Въведете име на графа.")
        with self._lock:
            data = self._read()
            order = payload.get("order")
            if order is None:
                order = (max((int(row.get("order") or 0) for row in data["sections"]), default=0) + 1) if data["sections"] else 1
            row = {"id": str(uuid4()), "name": name[:80], "order": int(order)}
            data["sections"].append(row)
            self._write(data)
            return row

    def update_section(self, section_id: str, patch: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            data = self._read()
            row = next((item for item in data["sections"] if str(item.get("id")) == str(section_id)), None)
            if row is None:
                raise DotAgentError(404, "Графата не е намерена.")
            if patch.get("name") not in (None, ""):
                row["name"] = str(patch["name"]).strip()[:80]
            if patch.get("order") is not None:
                row["order"] = int(patch["order"])
            self._write(data)
            return row

    def delete_section(self, section_id: str) -> dict[str, Any]:
        with self._lock:
            data = self._read()
            before = len(data["sections"])
            data["sections"] = [item for item in data["sections"] if str(item.get("id")) != str(section_id)]
            if len(data["sections"]) == before:
                raise DotAgentError(404, "Графата не е намерена.")
            unassigned = 0
            for agent in data["agents"]:
                if str(agent.get("section_id") or "") == str(section_id):
                    agent["section_id"] = None
                    unassigned += 1
            self._write(data)
            return {"ok": True, "deleted": str(section_id), "unassigned": unassigned}

    def can_talk(self, from_id: str, to_id: str) -> bool:
        source = self.get_agent(from_id)
        target = self.get_agent(to_id)
        if not source or not target or source["id"] == target["id"]:
            return False
        if target["id"] in source["teammate_ids"] or source["id"] in target["teammate_ids"]:
            return True
        section = source.get("section_id")
        return bool(section) and section == target.get("section_id")

    def record_message(self, payload: dict[str, Any]) -> dict[str, Any]:
        source = self.get_agent(str(payload.get("from_id") or payload.get("from_agent_id") or ""))
        target = self.get_agent(str(payload.get("to_id") or payload.get("to_agent_id") or payload.get("agent_id") or ""))
        text = str(payload.get("text") or payload.get("message") or "").strip()
        if not target:
            raise DotAgentError(404, "Целевият DOT не е намерен.")
        if not text:
            raise DotAgentError(400, "Липсва текст към DOT.")
        if source and not self.can_talk(source["id"], target["id"]):
            raise DotAgentError(403, "Този DOT не е свързан. Добавете го като колега или в същата графа.")
        reply = f"{target['name']} прие задачата."
        note = {
            "id": str(uuid4()),
            "from_id": source["id"] if source else "",
            "to_id": target["id"],
            "text": text[:4000],
            "reply": reply,
            "created_at": _now(),
        }
        with self._lock:
            data = self._read()
            data["messages"].append(note)
            data["messages"] = data["messages"][-200:]
            self._write(data)
        return {"ok": True, "reply": reply, "message": note, "agent": target}

    def _find(self, data: dict[str, Any], agent_id: str) -> dict[str, Any] | None:
        wanted = str(agent_id or "").strip()
        for row in data.get("agents") or []:
            if isinstance(row, dict) and (str(row.get("id")) == wanted or str(row.get("name") or "").lower() == wanted.lower()):
                return row
        return None

    def _section_exists(self, data: dict[str, Any], section_id: str) -> bool:
        return any(str(row.get("id")) == str(section_id) for row in data.get("sections") or [])


def get_store(settings: Any) -> DotAgentStore:
    path = store_path(settings)
    key = str(path)
    with _LOCK:
        store = _STORES.get(key)
        if store is None:
            store = DotAgentStore(path)
            _STORES[key] = store
        else:
            store.seed_agents()
        return store


def reset_stores() -> None:
    with _LOCK:
        _STORES.clear()


async def relay_mentions(
    store: DotAgentStore,
    llm: Any,
    user_text: str,
    *,
    runner: Any = None,
    tools_block: str = "",
    skills_block: str = "",
) -> dict[str, Any] | None:
    names = _MENTION.findall(user_text or "")
    if not names:
        return None
    agents = store.list_agents()
    by_name = {row["name"].lower(): row for row in agents}
    mentioned = []
    for name in names:
        hit = by_name.get(name.lower()) or store.get_agent(name)
        if hit and hit not in mentioned:
            mentioned.append(hit)
    if not mentioned:
        return None
    target = mentioned[0]
    prompt = str(target.get("system_prompt") or f"Ти си {target['name']}.")
    extra = "\n\n".join(part for part in (skills_block, tools_block) if part)
    if extra:
        prompt = f"{prompt}\n\n{extra}"
    content = ""
    if runner is not None:
        try:
            content = str(await runner(target, user_text) or "").strip()
        except Exception as exc:  # noqa: BLE001
            log.warning("dot mention runner failed: %s", type(exc).__name__)
            content = ""
    if not content:
        try:
            data = await llm.complete(
                [{"role": "system", "content": prompt}, {"role": "user", "content": user_text}],
                options={"temperature": 0.3, "num_predict": 400},
            )
            content = str((data.get("message") or {}).get("content") or "").strip()
        except Exception as exc:  # noqa: BLE001
            log.warning("dot mention reply failed: %s", type(exc).__name__)
            content = ""
    if not content:
        content = f"{target['name']} получи съобщението."
    return {"content": content, "agent": target}


def _same_token(given: str, expected: str) -> bool:
    token = str(expected or "")
    if not given or not token or token == "CHANGE_ME" or len(given) != len(token):
        return False
    return secrets.compare_digest(given.encode(), token.encode())


def _allowed(settings: Any, request: Request, authorization: str | None) -> bool:
    given = (authorization or "").removeprefix("Bearer ").strip()
    if not given:
        given = str(request.headers.get("x-site-key") or "").strip()
    tokens = [getattr(settings, "onyx_site_token", ""), getattr(settings, "onyx_api_token", "")]
    return any(_same_token(given, str(token or "")) for token in tokens)


def build_dot_agents_router(settings: Any, chat: Any = None) -> APIRouter:
    router = APIRouter()

    def store() -> DotAgentStore:
        return get_store(settings)

    def guard(request: Request, authorization: str | None) -> None:
        if not _allowed(settings, request, authorization):
            raise HTTPException(status_code=401, detail="Невалиден ключ за Onyx.")

    def fail(exc: Exception) -> JSONResponse:
        if isinstance(exc, DotAgentError):
            return JSONResponse({"ok": False, "detail": exc.detail, "error": exc.detail}, status_code=exc.status)
        log.warning("dot agents api failed: %s", type(exc).__name__)
        return JSONResponse({"ok": False, "detail": "заявката не можа да се изпълни"}, status_code=400)

    async def body_of(request: Request) -> dict[str, Any]:
        try:
            payload = await request.json()
        except Exception:  # noqa: BLE001
            payload = {}
        return payload if isinstance(payload, dict) else {}

    @router.get("/api/site-chat/agents")
    async def list_site_agents(request: Request, authorization: str | None = Header(default=None)) -> Any:
        guard(request, authorization)
        bound = store()
        return {"ok": True, "agents": bound.list_agents(), "sections": bound.list_sections()}

    @router.post("/api/site-chat/agents/create")
    async def create_site_agent(request: Request, authorization: str | None = Header(default=None)) -> Any:
        guard(request, authorization)
        try:
            agent = store().create_agent(await body_of(request))
            return {"ok": True, "agent": agent}
        except Exception as exc:  # noqa: BLE001
            return fail(exc)

    @router.post("/api/site-chat/agents/update")
    async def update_site_agent(request: Request, authorization: str | None = Header(default=None)) -> Any:
        guard(request, authorization)
        payload = await body_of(request)
        ident = str(payload.get("id") or payload.get("agent_id") or "")
        try:
            return {"ok": True, "agent": store().update_agent(ident, payload)}
        except Exception as exc:  # noqa: BLE001
            return fail(exc)

    @router.post("/api/site-chat/agents/delete")
    async def delete_site_agent(request: Request, authorization: str | None = Header(default=None)) -> Any:
        guard(request, authorization)
        payload = await body_of(request)
        ident = str(payload.get("id") or payload.get("agent_id") or "")
        try:
            gone = store().delete_agent(ident)
            return {"ok": True, "deleted": gone}
        except Exception as exc:  # noqa: BLE001
            return fail(exc)

    @router.post("/api/site-chat/agents/message")
    async def message_site_agent(request: Request, authorization: str | None = Header(default=None)) -> Any:
        guard(request, authorization)
        try:
            return store().record_message(await body_of(request))
        except Exception as exc:  # noqa: BLE001
            return fail(exc)

    @router.get("/api/dot/sections")
    async def list_sections(request: Request, authorization: str | None = Header(default=None)) -> Any:
        guard(request, authorization)
        return {"ok": True, "sections": store().list_sections()}

    @router.post("/api/dot/sections")
    async def create_section(request: Request, authorization: str | None = Header(default=None)) -> Any:
        guard(request, authorization)
        try:
            return {"ok": True, "section": store().create_section(await body_of(request))}
        except Exception as exc:  # noqa: BLE001
            return fail(exc)

    @router.patch("/api/dot/sections/{section_id}")
    async def patch_section(section_id: str, request: Request, authorization: str | None = Header(default=None)) -> Any:
        guard(request, authorization)
        try:
            return {"ok": True, "section": store().update_section(section_id, await body_of(request))}
        except Exception as exc:  # noqa: BLE001
            return fail(exc)

    @router.delete("/api/dot/sections/{section_id}")
    async def delete_section(section_id: str, request: Request, authorization: str | None = Header(default=None)) -> Any:
        guard(request, authorization)
        try:
            return store().delete_section(section_id)
        except Exception as exc:  # noqa: BLE001
            return fail(exc)

    return router
