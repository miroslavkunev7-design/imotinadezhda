"""Carry an agent: clone it, export it to one JSON file, import it back. Secrets never leave the server."""

from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from core.agents import agent_prompt, is_isolated
from core.auto_learn import AutoLearner, is_official, public_row, topic_key_for
from core.memory.markdown_sync import atomic_write
from core.permissions import POLICIES, TOOL_META
from core.tools.registry import TOOL_SCHEMAS

FORMAT = "onyx-agent"
FORMAT_VERSION = 1
LIMITS = {"teachings": 500, "learned": 500, "memories": 2000, "skills": 50, "routines": 100}
PART_NAMES = {"teachings": "уроци", "learned": "научено", "memories": "спомени", "skills": "умения", "routines": "рутини"}
PARTS = ("teachings", "learned", "memories", "permissions", "skills", "routines")
HIDDEN = "[премахнато]"

_SECRETS = (
    re.compile(
        r"(?i)((?:парола\w*|password|passwd|pwd|token|токен|api[ _-]?key|api ключ|secret|секретен ключ|jwt)\s*(?:е|is)?\s*[:=]\s*)\S+"
    ),
    re.compile(r"(?i)(\bbearer\s+)[A-Za-z0-9._~+/=-]{12,}"),
    re.compile(r"()\b(?:sk|pk|rk|ghp|gho|ghs|github_pat|xox[abpr]|glpat|AIza|AKIA|hf)[-_A-Za-z0-9]{16,}"),
    re.compile(r"()\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*"),
    re.compile(r"(\w+://[^\s:/@]+:)[^\s@/]+(?=@)"),
)


class ProfileError(ValueError):
    pass


def hide_secrets(value: Any) -> Any:
    if isinstance(value, str):
        for pattern in _SECRETS:
            value = pattern.sub(rf"\g<1>{HIDDEN}", value)
        return value
    if isinstance(value, list):
        return [hide_secrets(item) for item in value]
    if isinstance(value, dict):
        return {key: hide_secrets(item) for key, item in value.items()}
    return value


class AgentProfiles:
    def __init__(
        self,
        *,
        db: Any,
        agents: Any,
        permissions: Any,
        teachings: Any,
        learner: AutoLearner,
        skills: Any,
        automations: Any,
        skills_dir: Any,
    ) -> None:
        self.db = db
        self.agents = agents
        self.permissions = permissions
        self.teachings = teachings
        self.learner = learner
        self.skills = skills
        self.automations = automations
        self.skills_dir = skills_dir

    # ------------------------------------------------------------------ export

    def export(self, agent_id: str, memories: bool = True) -> dict[str, Any]:
        agent = self._agent(agent_id)
        settings = self.permissions.get_settings(agent_id)
        installed = set(settings.get("skills") or [])
        profile = {
            "format": FORMAT,
            "format_version": FORMAT_VERSION,
            "exported_at": datetime.now(timezone.utc).isoformat(),
            "agent": {
                key: agent.get(key)
                for key in ("name", "icon", "role", "default_mode", "default_depth", "allowed_tools", "memory_scope")
            }
            | {"system_prompt": agent_prompt(agent)},
            "settings": {
                "notifications_enabled": bool(settings.get("notifications_enabled", True)),
                "piper_voice": settings.get("piper_voice"),
            },
            "permissions": self.permissions.agent_policies(agent_id),
            "teachings": [
                {"title": row["title"], "content": row["content"]} for row in reversed(self.teachings.list_teachings(agent_id))
            ],
            "learned": [
                {
                    key: value
                    for key, value in public_row(row).items()
                    if key not in {"id", "stale", "history"}
                }
                for row in self.learner.store.list(agent_id)
            ],
            "memories": [
                {"category": row["category"], "content": row["content"], "importance": row["importance"]}
                for row in (self._memories(agent_id) if memories else [])
            ],
            "skills": [
                {"slug": skill.slug, "title": skill.title}
                | ({"markdown": skill.content} if skill.path.endswith("SKILL.md") else {})
                for skill in self.skills.load_all()
                if skill.slug in installed
            ],
            "routines": [
                {
                    key: row.get(key)
                    for key in ("name", "description", "trigger_type", "trigger_config", "prompt_template", "mode", "max_retries")
                }
                for row in self.automations.list_automations(agent_id)
            ],
        }
        return hide_secrets(profile)

    # ------------------------------------------------------------------ clone

    async def clone(self, agent_id: str, name: str | None = None, include: dict[str, bool] | None = None) -> dict[str, Any]:
        source = self._agent(agent_id)
        wanted = {part: bool((include or {}).get(part, part != "routines")) for part in PARTS}
        created = self.agents.create_agent(
            {
                **{
                    key: source.get(key)
                    for key in ("icon", "role", "default_mode", "default_depth", "allowed_tools", "memory_scope")
                },
                "system_prompt": agent_prompt(source),
                "name": (name or "").strip() or self._free_name(f"{source['name']} (копие)"),
            }
        )
        target = str(created["id"])
        copied = dict.fromkeys(PARTS, 0)
        settings = self.permissions.get_settings(agent_id)
        self.permissions.save_settings(
            target,
            {
                "skills": list(settings.get("skills") or []) if wanted["skills"] else [],
                "notifications_enabled": settings.get("notifications_enabled", True),
                "piper_voice": settings.get("piper_voice"),
            },
        )
        copied["skills"] = len(settings.get("skills") or []) if wanted["skills"] else 0
        if wanted["permissions"]:
            for tool, policy in self.permissions.agent_policies(agent_id).items():
                self.permissions.set_policy(tool, policy, target)
                copied["permissions"] += 1
        if wanted["teachings"]:
            for row in reversed(self.teachings.list_teachings(agent_id)):
                self.teachings.upsert(target, row["title"], row["content"])
                copied["teachings"] += 1
        if wanted["learned"]:
            for row in self.learner.store.list(agent_id):
                values = {key: value for key, value in row.items() if key not in {"id", "agent_id", "topic_key"}}
                await self._save_learned(target, row["topic_key"], values)
                copied["learned"] += 1
        if wanted["memories"] and is_isolated(source):
            # Агент с обща памет вече вижда същите спомени, затова там няма какво да се копира.
            for row in self._memories(agent_id):
                await self._save_memory(target, row)
                copied["memories"] += 1
        if wanted["routines"]:
            for row in self.automations.list_automations(agent_id):
                self._save_routine(target, row)
                copied["routines"] += 1
        return {"agent": created, "copied": copied}

    # ------------------------------------------------------------------ import

    async def load(self, profile: Any, name: str | None = None) -> dict[str, Any]:
        if not isinstance(profile, dict) or profile.get("format") != FORMAT:
            raise ProfileError("това не е файл с агент на Onyx")
        if int(profile.get("format_version") or 0) > FORMAT_VERSION:
            raise ProfileError("файлът е от по-нова версия на Onyx")
        described = profile.get("agent") if isinstance(profile.get("agent"), dict) else {}
        title = (name or str(described.get("name") or "")).strip()[:120]
        if not title:
            raise ProfileError("във файла липсва име на агент")
        skipped: list[str] = []
        created = self.agents.create_agent(
            {
                "name": self._free_name(title),
                "icon": _icon(described.get("icon")),
                "role": _text(described.get("role"), 60) or "custom",
                "system_prompt": _text(described.get("system_prompt"), 20000),
                "default_mode": described.get("default_mode") if described.get("default_mode") in {"ops", "strategist", "builder"} else "ops",
                "default_depth": described.get("default_depth") if described.get("default_depth") in {"auto", "fast", "deep"} else "auto",
                "allowed_tools": [tool for tool in _list(described.get("allowed_tools")) if tool in TOOL_SCHEMAS],
                # Чужд файл не получава достъп до общата памет, освен ако изрично е бил с нея.
                "memory_scope": "shared" if described.get("memory_scope") == "shared" else "isolated",
            }
        )
        target = str(created["id"])
        try:
            counts = await self._fill(target, profile, skipped)
        except Exception:
            self.agents.delete_agent(target)
            raise
        return {"agent": created, "imported": counts, "skipped": skipped}

    async def _fill(self, target: str, profile: dict[str, Any], skipped: list[str]) -> dict[str, int]:
        counts = dict.fromkeys(PARTS, 0)
        for part, limit in LIMITS.items():
            if len(_list(profile.get(part))) > limit:
                skipped.append(f"{PART_NAMES[part]}: взети са първите {limit}")
        settings = profile.get("settings") if isinstance(profile.get("settings"), dict) else {}
        slugs = self._load_skills(_rows(profile, "skills"), skipped)
        counts["skills"] = len(slugs)
        self.permissions.save_settings(
            target,
            {
                "skills": slugs,
                "notifications_enabled": bool(settings.get("notifications_enabled", True)),
                "piper_voice": _text(settings.get("piper_voice"), 80) or None,
            },
        )
        policies = profile.get("permissions") if isinstance(profile.get("permissions"), dict) else {}
        for tool, policy in policies.items():
            if tool not in TOOL_SCHEMAS or policy not in POLICIES:
                skipped.append(f"разрешение за непознат инструмент: {str(tool)[:60]}")
                continue
            if policy == "always_allow" and TOOL_META.get(tool, {}).get("risk") == "high":
                # Файл отвън не може сам да си даде право за рисково действие.
                policy = "needs_approval"
                skipped.append(f"{tool}: сменено на „иска одобрение“")
            self.permissions.set_policy(tool, policy, target)
            counts["permissions"] += 1
        for row in _rows(profile, "teachings"):
            title, content = _text(row.get("title"), 200), _text(row.get("content"), 8000)
            if content:
                self.teachings.upsert(target, title or content[:80], content)
                counts["teachings"] += 1
        for row in _rows(profile, "learned"):
            values = _learned_values(row)
            if values is None:
                skipped.append("научено без валиден източник")
                continue
            await self._save_learned(target, topic_key_for(str(row.get("topic_key") or values["topic"])), values)
            counts["learned"] += 1
        for row in _rows(profile, "memories"):
            if _text(row.get("content"), 4000):
                await self._save_memory(target, row)
                counts["memories"] += 1
        for row in _rows(profile, "routines"):
            try:
                self._save_routine(target, row)
                counts["routines"] += 1
            except ValueError:
                skipped.append("непълна рутина")
        if counts["routines"]:
            skipped.append("рутините са добавени на пауза")
        return counts

    # ------------------------------------------------------------------ parts

    def _agent(self, agent_id: str) -> dict[str, Any]:
        agent = self.agents.get_agent(agent_id)
        if not agent:
            raise KeyError("агентът не е намерен")
        return agent

    def _free_name(self, name: str) -> str:
        taken = {str(row["name"]).lower() for row in self.agents.list_agents()}
        candidate, number = name, 2
        while candidate.lower() in taken:
            candidate = f"{name} {number}"
            number += 1
        return candidate

    def _memories(self, agent_id: str) -> list[dict[str, Any]]:
        return self.db.list_own_memories(agent_id) if hasattr(self.db, "list_own_memories") else []

    async def _save_memory(self, target: str, row: dict[str, Any]) -> None:
        content = _text(row.get("content"), 4000)
        category = str(row.get("category") or "fact")
        self.db.add_memory(
            category=category if category in {"fact", "preference", "project", "ops"} else "fact",
            content=content,
            importance=max(1, min(5, int(row.get("importance") or 3))),
            embedding=await self.learner.embed(content),
            agent_id=target,
        )

    async def _save_learned(self, target: str, topic_key: str, values: dict[str, Any]) -> None:
        vector = await self.learner.embed(f"{values.get('topic')}. {values['summary']}")
        self.learner.store.save(target, topic_key, lambda _current: {**values, "embedding": vector})

    def _save_routine(self, target: str, row: dict[str, Any]) -> None:
        name = _text(row.get("name"), 120)
        config = row.get("trigger_config") if isinstance(row.get("trigger_config"), dict) else {}
        kind = row.get("trigger_type")
        self.automations.create_automation(
            {
                "name": name,
                "description": _text(row.get("description"), 1000) or None,
                "trigger_type": kind if kind in {"cron", "interval", "webhook", "file_watch"} else "",
                "trigger_config": {key: value for key, value in config.items() if "secret" not in key and "token" not in key},
                "prompt_template": _text(row.get("prompt_template"), 8000),
                "mode": row.get("mode") or "ops",
                "max_retries": max(0, min(5, int(row.get("max_retries") or 0))),
                "webhook_slug": f"r-{uuid4().hex[:12]}",
                "enabled": False,
                "agent_id": target,
            }
        )

    def _load_skills(self, rows: list[dict[str, Any]], skipped: list[str]) -> list[str]:
        known = {skill.slug: skill for skill in self.skills.load_all()}
        slugs: list[str] = []
        for row in rows:
            slug = re.sub(r"[^a-z0-9]+", "-", str(row.get("slug") or "").lower()).strip("-")[:60]
            markdown = _text(row.get("markdown"), 40000)
            present = known.get(slug)
            if not slug or (not markdown and not present):
                skipped.append(f"умение без съдържание: {slug or '?'}")
                continue
            if markdown and not (present and present.content == markdown):
                slug = free_slug(self.skills_dir, slug, set(known))
                atomic_write(self.skills_dir / slug / "SKILL.md", markdown)
            slugs.append(slug)
        return slugs


def free_slug(folder: Any, slug: str, taken: set[str]) -> str:
    candidate, number = slug, 2
    while candidate in taken or (folder / candidate).exists():
        candidate = f"{slug}-{number}"
        number += 1
    return candidate


def _learned_values(row: dict[str, Any]) -> dict[str, Any] | None:
    url = _text(row.get("source_url"), 2000)
    summary = _text(row.get("summary"), 2000)
    if not re.match(r"https?://", url) or not summary:
        return None
    facts = [
        {key: _text(fact.get(key), 600) for key in ("text", "quote", "url") if _text(fact.get(key), 600)}
        for fact in _list(row.get("facts"))[:20]
        if isinstance(fact, dict) and _text(fact.get("text"), 600)
    ]
    now = datetime.now(timezone.utc)

    def moment(value: Any) -> datetime:
        try:
            parsed = datetime.fromisoformat(str(value))
        except ValueError:
            return now
        parsed = parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
        return min(parsed, now)

    return {
        "topic": _text(row.get("topic"), 200) or summary[:80],
        "summary": summary,
        "facts_json": facts,
        "source_url": url,
        "source_title": _text(row.get("source_title"), 300),
        "confidence": max(0.0, min(0.95 if is_official(url) else 0.8, float(row.get("confidence") or 0.6))),
        "version": max(1, int(row.get("version") or 1)),
        "history_json": [],
        "origin": "import",
        "ttl_days": max(1, min(365, int(row.get("ttl_days") or 30))),
        "learned_at": moment(row.get("learned_at")),
        "verified_at": moment(row.get("verified_at")),
        "updated_at": moment(row.get("updated_at")),
    }


def _text(value: Any, limit: int) -> str:
    return str(value).replace("\x00", "").strip()[:limit] if value is not None else ""


def _list(value: Any) -> list[Any]:
    return value if isinstance(value, list) else []


def _rows(profile: dict[str, Any], part: str) -> list[dict[str, Any]]:
    return [row for row in _list(profile.get(part))[: LIMITS[part]] if isinstance(row, dict)]


def _icon(value: Any) -> str:
    icon = _text(value, 200)
    return icon if re.fullmatch(r"/avatars/[\w./-]+|[^/\\<>]{1,24}", icon) and ".." not in icon else "agent"
