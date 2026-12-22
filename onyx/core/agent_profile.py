"""Carry an agent: clone it, export it to one JSON file, import it back. Secrets never leave the server."""

from __future__ import annotations

import math
import re
import shutil
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from psycopg import DataError

from core.agents import agent_prompt, is_isolated
from core.auto_learn import AutoLearner, is_official, public_row, topic_key_for
from core.claims import measures
from core.memory.markdown_sync import atomic_write
from core.memory.preferences import canonical_key, clean_value
from core.permissions import POLICIES, TOOL_META
from core.projects import status_code
from core.skills.proposals import free_slug
from core.tools.page_date import read_date
from core.tools.registry import TOOL_SCHEMAS

FORMAT = "onyx-agent"
FORMAT_VERSION = 1
LIMITS = {"teachings": 500, "learned": 500, "memories": 2000, "skills": 50, "routines": 100, "preferences": 50, "projects": 100, "decisions": 500}
PART_NAMES = {
    "teachings": "уроци", "learned": "научено", "memories": "спомени", "skills": "умения", "routines": "рутини",
    "preferences": "предпочитания", "projects": "проекти", "decisions": "решения",
}
# Вървят заедно със спомените и не се избират отделно.
WITH_MEMORIES = ("preferences", "projects", "decisions")
PARTS = ("teachings", "learned", "memories", "permissions", "skills", "routines")
HIDDEN = "[премахнато]"

# „Паролата за рутера“, „ПИН кодът“, „код за сейфа“: след тях човек пише самата тайна с обикновени думи.
_WORD = (
    r"\b(?:парол\w{0,8}|password\w?|passwd|passphrase|pwd|пин(?:-?ът|а)?(?:[ -]?код\w{0,4})?|pin(?:[ -]?(?:code|код)\w{0,4})?|cv[vc]"
    r"|код\w{0,4} (?:[^\W\d]{1,15} ){0,2}(?:за|на|от) (?:[^\W\d]{1,15} )?(?:сейф|врат|вход|аларм|карт|домофон|портал|гараж|достъп|влизан|sim|сим)\w{0,8}"
    r"|(?:таен|тайни\w{0,2}|секретн\w{0,3}|секретен) код\w{0,4})\b"
)
_KEY = (
    r"(?:\b[\w.-]{0,40}(?:password|passwd|token|secret|credential|api[ _-]?key|access[ _-]?key|private[ _-]?key)\w{0,20}"
    r"|\b[A-Z][A-Z0-9_]{0,40}_(?:KEY|PASS|PWD)|\b(?:токен\w{0,4}|(?:api|апи|секрет\w{0,5})[ -]ключ\w{0,4}|ключ\w{0,4} за (?:api|апи)|jwt|pass|authorization))\b"
)
_GAP = r"(?:[ \t]+[^\s:=!?,;]{0,40}[^\s:=!?,;.]){0,5}?"
# „Паролата, която ползвам за банката, е …“
_ASIDE = r"(?:,[ \t]+ко(?:я|й|и)то[^,\n]{1,60},)?"
_IS = r"[ \t]+(?:[еe]|са|is|are|беше|бяха|бъде)[ \t]+"
# „Паролата е сменена вчера“ е обикновено изречение, а „сменена на X“ казва тайната.
_PLAIN = (
    r"(?!(?:не|поне|най-малко|в|във|при|под)[ \t])"
    r"(?!(?:таен|тайн|сменен|забравен|изтекл|важе?н|нуже?н|задължителе?н|различн|еднакв|валиде?н)\w{0,2}\b(?![ \t]+(?:на|с|за)\b))"
)
# В кавички или до края на израза: „зелен кон 77“ е една парола.
_VALUE = r"""(?:"[^"\n]{1,200}"|'[^'\n]{1,200}'|„[^“”"\n]{1,200}[“”"]|\S+(?:(?<![.!?,;])[ \t]+(?!(?:и|а|но|или|and|or|but)\b)\S+){0,5})"""
_SECRETS = (
    re.compile(r"()-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|\Z)"),
    # Няколко пароли в едно изречение: „паролите са X и Y“.
    re.compile(rf"(?i)(\b(?:пароли\w{{0,4}}|passwords){_GAP}(?:\s*[:=]\s*|{_IS}{_PLAIN}))[^.!?;\n]{{1,160}}"),
    re.compile(rf"(?i)({_WORD}{_GAP}{_ASIDE}[\"'“]?(?:\s*[:=]\s*|[ \t]+[–—-]+>?[ \t]+|{_IS}{_PLAIN})){_VALUE}"),
    re.compile(rf"(?im)({_WORD}{_GAP}[ \t]*\n[ \t]*)\S+[ \t]*$"),
    re.compile(rf"(?i)({_KEY}{_GAP}[\"'“]?\s*[:=]\s*){_VALUE}"),
    re.compile(rf"(?i)({_KEY}{_GAP}{_IS})(?=\S*\d)[\w.~+/=-]{{6,}}"),
    re.compile(rf"(?i)({_WORD}[ \t]+(?:[^\s\"'„]{{1,20}}[ \t]+)?)(?:\"[^\"\n]{{1,200}}\"|„[^“”\"\n]{{1,200}}[“”\"])"),
    re.compile(rf"(?i)({_WORD}(?:[ \t]+[^\s\d]{{1,20}}){{0,3}}[ \t]+)\d[\d-]{{2,11}}\b"),
    re.compile(rf"(?i)()(?<!\S)(?!(?:това|тази|тя|той|тук|ето|каква|коя|какъв|кой|не|това|this|what|here)\b)\S{{1,64}}(?=[ \t]+(?:[еe]|is)[ \t]+(?:my |the )?{_WORD})"),
    re.compile(r"(?i)(\bbearer\s+)[A-Za-z0-9._~+/=-]{12,}"),
    re.compile(r"()\b(?:sk|pk|rk|ghp|gho|ghs|github_pat|xox[abpr]|glpat|AIza|AKIA|hf)[-_A-Za-z0-9]{16,}"),
    re.compile(r"()\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*"),
    re.compile(r"()\b\d{8,10}:[A-Za-z0-9_-]{30,}"),
    re.compile(r"(://[^\s:/@]{1,100}:)[^\s@/]{1,200}(?=@)"),
)
# Дума с букви и цифри малко след „парола“ или „токен“, без знак между тях. Адресите не са тайни.
_NEAR = re.compile(rf"(?i){_WORD}|{_KEY}|\b(?:логин|login)")
_MIXED = re.compile(r"(?<!\S)(?=\S*\d)(?=\S*[^\W\d_]{2})(?!\S*(?:://|@|www\.))\S{5,}")
_SECRET_NAME = re.compile(
    r"(?i)passw|passphrase|парол|secret|token|credential|authorization|cookie|jwt|(?:api|access|private)[ _-]?key|(?:^|[_-])(?:auth|pass|pwd|pin)(?:$|[_-])"
)


class ProfileError(ValueError):
    pass


def hide_secrets(value: Any) -> Any:
    if isinstance(value, str):
        for pattern in _SECRETS:
            value = pattern.sub(rf"\g<1>{HIDDEN}", value)
        return _MIXED.sub(lambda found: HIDDEN if _NEAR.search(value, max(0, found.start() - 120), found.end()) else found[0], value)
    if isinstance(value, list):
        return [hide_secrets(item) for item in value]
    if isinstance(value, dict):
        return {key: HIDDEN if item and _SECRET_NAME.search(str(key)) else hide_secrets(item) for key, item in value.items()}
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
    ) -> None:
        self.db = db
        self.agents = agents
        self.permissions = permissions
        self.teachings = teachings
        self.learner = learner
        self.skills = skills
        self.automations = automations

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
                for key in (
                    "name", "icon", "role", "default_mode", "default_depth", "default_effort", "min_effort", "allowed_tools", "memory_scope"
                )
            }
            | {"system_prompt": agent_prompt(agent)},
            "settings": {
                "notifications_enabled": bool(settings.get("notifications_enabled", True)),
                "piper_voice": settings.get("piper_voice"),
            },
            "permissions": self.permissions.agent_policies(agent_id),
            "teachings": [_lesson(row) for row in reversed(self.teachings.list_teachings(agent_id))],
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
                # Най-новите са първи: ако файлът е по-дълъг, отколкото се приема, отпадат най-старите.
                for row in reversed(self._memories(agent_id) if memories else [])
            ],
            **(self._notes(agent_id) if memories else {}),
            "skills": [
                {"slug": skill.slug, "title": skill.title}
                | ({"markdown": skill.raw} if skill.made else {})
                for skill in self.skills.load_all(agent_id)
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
                    for key in ("icon", "role", "default_mode", "default_depth", "default_effort", "min_effort", "allowed_tools", "memory_scope")
                },
                "system_prompt": agent_prompt(source),
                "name": (name or "").strip() or self._free_name(f"{source['name']} (копие)"),
            }
        )
        target = str(created["id"])
        try:
            copied = await self._copy(source, target, wanted)
        except BaseException:
            self._discard(target)
            raise
        return {"agent": created, "copied": copied}

    async def _copy(self, source: dict[str, Any], target: str, wanted: dict[str, bool]) -> dict[str, int]:
        agent_id = str(source["id"])
        copied = dict.fromkeys(PARTS, 0)
        settings = self.permissions.get_settings(agent_id)
        slugs = self._copy_skills(agent_id, target, settings.get("skills") or []) if wanted["skills"] else []
        copied["skills"] = len(slugs)
        self.permissions.save_settings(
            target,
            {
                "skills": slugs,
                "notifications_enabled": settings.get("notifications_enabled", True),
                "piper_voice": settings.get("piper_voice"),
            },
        )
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
                await self._save_memory(target, row, row.get("embedding"))
                copied["memories"] += 1
            self._save_notes(target, self._notes(agent_id))
        if wanted["routines"]:
            for row in self.automations.list_automations(agent_id):
                self._save_routine(target, row)
                copied["routines"] += 1
        return copied

    # ------------------------------------------------------------------ import

    async def load(self, profile: Any, name: str | None = None) -> dict[str, Any]:
        if not isinstance(profile, dict) or profile.get("format") != FORMAT:
            raise ProfileError("това не е файл с агент на Onyx")
        if _number(profile.get("format_version"), 0, 0, 1000) > FORMAT_VERSION:
            raise ProfileError("файлът е от по-нова версия на Onyx")
        described = profile.get("agent") if isinstance(profile.get("agent"), dict) else {}
        title = _text(name or described.get("name"), 120)
        if not title:
            raise ProfileError("във файла липсва име на агент")
        skipped: list[str] = []
        tools = [_text(tool, 80) for tool in _list(described.get("allowed_tools"))]
        known = [tool for tool in tools if tool in TOOL_SCHEMAS]
        if len(known) < len(tools):
            skipped.append("част от позволените действия не съществуват тук и не са взети")
        if described.get("memory_scope") == "shared":
            skipped.append("агентът започва с отделна памет; ако искаш да ползва общата, смени я в профила му")
        created = self.agents.create_agent(
            {
                "name": self._free_name(title),
                "icon": _icon(described.get("icon")),
                "role": _text(described.get("role"), 60) or "custom",
                "system_prompt": _text(described.get("system_prompt"), 20000),
                "default_mode": described.get("default_mode") if described.get("default_mode") in {"ops", "strategist", "builder"} else "ops",
                "default_depth": described.get("default_depth") if described.get("default_depth") in {"auto", "fast", "deep"} else "auto",
                "default_effort": described.get("default_effort"),
                "min_effort": described.get("min_effort"),
                # Празен списък значи „всичко е позволено“, затова ограничение само с непознати имена остава.
                "allowed_tools": known or tools[:1],
                # Чужд файл не си избира сам общата памет: иначе чете всичко в нея и добавя свое.
                "memory_scope": "isolated",
            }
        )
        target = str(created["id"])
        try:
            counts = await self._fill(target, profile, skipped)
        except BaseException as exc:
            self._discard(target)
            if isinstance(exc, DataError):
                raise ProfileError("файлът с агента е повреден") from exc
            raise
        return {"agent": created, "imported": counts, "skipped": list(dict.fromkeys(skipped))}

    async def _fill(self, target: str, profile: dict[str, Any], skipped: list[str]) -> dict[str, int]:
        counts = dict.fromkeys(PARTS, 0)
        for part, limit in LIMITS.items():
            found = len(_list(profile.get(part)))
            if found > limit:
                skipped.append(f"{PART_NAMES[part]}: взети са {limit} от {found}")
        settings = profile.get("settings") if isinstance(profile.get("settings"), dict) else {}
        slugs = self._load_skills(target, _rows(profile, "skills"), skipped)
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
        counts["permissions"] = self._load_permissions(target, policies, skipped)
        for row in _rows(profile, "teachings"):
            title, content = _text(row.get("title"), 200), _text(row.get("content"), 8000)
            if content:
                self.teachings.upsert(target, title or content[:80], content)
                counts["teachings"] += 1
        for row in _rows(profile, "learned"):
            values = _learned_values(row)
            if values is None:
                skipped.append("научено без източник в интернет")
                continue
            await self._save_learned(target, topic_key_for(str(row.get("topic_key") or values["topic"])), values)
            counts["learned"] += 1
        for row in reversed(_rows(profile, "memories")):
            if _text(row.get("content"), 4000):
                await self._save_memory(target, row)
                counts["memories"] += 1
        self._save_notes(target, {part: _rows(profile, part) for part in WITH_MEMORIES})
        for row in _rows(profile, "routines"):
            try:
                self._save_routine(target, row)
                counts["routines"] += 1
            except ValueError:
                skipped.append("непълна рутина: липсва задача или кога да тръгва")
        if counts["routines"]:
            skipped.append("рутините са добавени на пауза; прегледай ги, преди да ги пуснеш")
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

    def _notes(self, agent_id: str) -> dict[str, list[dict[str, Any]]]:
        """Own preferences, projects and decisions, the oldest first. The files of a project stay in the folder of the agent."""
        if not hasattr(self.db, "list_projects"):
            return {}
        # Отделният обхват дава само редовете на самия агент, също и когато паметта му е обща.
        projects = self.db.list_projects(agent_id, True)
        names = {str(row["id"]): row["name"] for row in projects}
        return {
            "preferences": [{key: row[key] for key in ("key", "value")} for row in self.db.list_preferences(agent_id, True)],
            "projects": [{key: row.get(key) for key in ("name", "status", "summary", "next_steps", "instructions")} for row in reversed(projects)],
            "decisions": [
                {**{key: row.get(key) for key in ("topic", "decision", "rationale")}, "project": names.get(str(row.get("project_id")))}
                for row in reversed(self.db.list_decisions(LIMITS["decisions"], agent_id, True))
            ],
        }

    def _forget_notes(self, agent_id: str) -> None:
        if not hasattr(self.db, "list_projects"):
            return
        for row in self.db.list_preferences(agent_id, True):
            self.db.delete_preference(row["key"], agent_id, True)
        for row in self.db.list_decisions(LIMITS["decisions"], agent_id, True):
            self.db.delete_decision(row["id"], agent_id, True)
        for row in self.db.list_projects(agent_id, True):
            self.db.delete_project(row["id"])

    def _save_notes(self, target: str, notes: dict[str, list[dict[str, Any]]]) -> None:
        projects: dict[str, Any] = {}
        for row in notes.get("preferences") or []:
            key, value = canonical_key(_text(row.get("key"), 60)), clean_value(row.get("value"))
            if key and value:
                self.db.upsert_preference(key, value, target, True)
        for row in notes.get("projects") or []:
            if name := _text(row.get("name"), 160):
                rest = {key: _text(row.get(key), 4000) or None for key in ("summary", "next_steps", "instructions")}
                projects[name] = self.db.upsert_project(name=name, status=status_code(row.get("status")), agent_id=target, isolated=True, **rest)["id"]
        for row in notes.get("decisions") or []:
            topic, decision = _text(row.get("topic"), 200), _text(row.get("decision"), 2000)
            if topic and decision:
                self.db.add_decision(
                    topic=topic, decision=decision, rationale=_text(row.get("rationale"), 2000) or None,
                    agent_id=target, project_id=projects.get(_text(row.get("project"), 160)),
                )

    async def _save_memory(self, target: str, row: dict[str, Any], vector: Any = None) -> None:
        content = _text(row.get("content"), 4000)
        category = str(row.get("category") or "fact")
        self.db.add_memory(
            category=category if category in {"fact", "preference", "project", "ops"} else "fact",
            content=content,
            importance=int(_number(row.get("importance"), 3, 1, 5)),
            embedding=await self.learner.embed(content) if vector is None else vector,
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
                "trigger_config": {
                    key: _text(value, 500) if isinstance(value, str) else value
                    for key, value in config.items()
                    if isinstance(value, (str, int, float)) and not _SECRET_NAME.search(key)
                },
                "prompt_template": _text(row.get("prompt_template"), 8000),
                "mode": _text(row.get("mode"), 40) or "ops",
                "max_retries": int(_number(row.get("max_retries"), 0, 0, 5)),
                "webhook_slug": f"r-{uuid4().hex[:12]}",
                "enabled": False,
                "agent_id": target,
            }
        )

    def _load_permissions(self, target: str, given: dict[str, Any], skipped: list[str]) -> int:
        """A file may make its agent more careful than a new agent here, never freer."""
        known = {tool: policy for tool, policy in given.items() if tool in TOOL_SCHEMAS and policy in POLICIES}
        if len(known) < len(given):
            skipped.append("част от разрешенията са за действия, които тук не съществуват")
        for tool in TOOL_SCHEMAS:
            usual = self.permissions.global_policy(tool)
            risky = TOOL_META.get(tool, {}).get("risk") == "high"
            floor = max(usual, "needs_approval", key=POLICIES.index) if risky else usual
            wanted = known.get(tool, usual)
            policy = max(wanted, floor, key=POLICIES.index)
            if policy != wanted:
                skipped.append(
                    "за рискови действия агентът ще иска твоето одобрение"
                    if risky
                    else "част от разрешенията са по-строги, отколкото иска файлът, защото такива са общите ти правила"
                )
            if policy != usual:
                self.permissions.set_policy(tool, policy, target)
        return len(known)

    def _load_skills(self, target: str, rows: list[dict[str, Any]], skipped: list[str]) -> list[str]:
        """The text goes into the agent's own folder. A name without a text can mean only a common skill."""
        common = {skill.slug: skill for skill in self.skills.load_all()}
        slugs: list[str] = []
        for row in rows:
            slug = re.sub(r"[^a-z0-9]+", "-", str(row.get("slug") or "").lower())[:60].strip("-") or "umenie"
            markdown = _text(row.get("markdown"), 40000)
            if not markdown and slug not in common:
                skipped.append(f"умението „{_text(row.get('title'), 80) or slug}“ не е взето: във файла липсва текстът му")
                continue
            if markdown and not (slug in common and common[slug].raw == markdown):
                slug = free_slug(slug, {*common, *slugs})
                atomic_write(self.skills.own_dir(target) / slug / "SKILL.md", markdown)
            if slug not in slugs:
                slugs.append(slug)
        return slugs

    def _copy_skills(self, source: str, target: str, enabled: list[str]) -> list[str]:
        """The copy gets its own text, so a later change in one of the two agents does not reach the other."""
        known = {skill.slug: skill for skill in self.skills.load_all(source)}
        slugs = [slug for slug in enabled if slug in known]
        for slug in slugs:
            if known[slug].own:
                atomic_write(self.skills.own_dir(target) / slug / "SKILL.md", known[slug].raw)
        return slugs

    def _discard(self, target: str) -> None:
        """Remove a half-made agent with everything written for it. In Postgres most rows go with the agent itself."""
        shutil.rmtree(self.skills.own_dir(target).parent, ignore_errors=True)
        for row in self._memories(target):
            self.db.delete_memory(row["id"])
        self._forget_notes(target)
        for row in self.automations.list_automations(target):
            self.automations.delete_automation(str(row["id"]))
        for row in self.teachings.list_teachings(target):
            self.teachings.delete(target, str(row["id"]))
        self.permissions.forget_agent(target)
        self.learner.store.forget_agent(target)
        self.agents.delete_agent(target)


def _lesson(row: dict[str, Any]) -> dict[str, str]:
    title, content = str(row["title"]), str(row["content"])
    if _NEAR.search(title):
        # „Парола за рутера“ в заглавието: тайната е в текста под него, без да е назована там.
        content = HIDDEN if len(content.split()) < 4 else hide_secrets(f"парола {content}").removeprefix("парола ")
    return {"title": title, "content": content}


def _source_marks(fact: dict[str, Any]) -> dict[str, Any]:
    """The date of the page and which sites agree or not. Without them a disputed fact would come back as undisputed."""

    def link(value: Any) -> str:
        url = _text(value, 2000)
        return url if re.fullmatch(r"https?://[^\s<>\"]+", url) else ""

    marks: dict[str, Any] = {"published": read_date(_text(fact.get("published"), 40))}
    marks["agrees"] = [link(url) for url in _list(fact.get("agrees"))[:4] if link(url)]
    marks["conflicts"] = [
        {"url": link(item["url"]), "value": _text(item.get("value"), 40)}
        for item in _list(fact.get("conflicts"))[:4]
        if isinstance(item, dict) and link(item.get("url")) and measures(_text(item.get("value"), 40))
    ]
    return {key: value for key, value in marks.items() if value}


def _learned_values(row: dict[str, Any]) -> dict[str, Any] | None:
    url = _text(row.get("source_url"), 2000)
    summary = _text(row.get("summary"), 2000)
    if not re.match(r"https?://", url) or not summary:
        return None
    facts = [
        {key: _text(fact.get(key), 600) for key in ("text", "quote", "url") if _text(fact.get(key), 600)} | _source_marks(fact)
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
        # Година 1 се записва в базата, но после не може да се прочете.
        return min(parsed, now) if parsed.year >= 2000 else now

    return {
        "topic": _text(row.get("topic"), 200) or summary[:80],
        "summary": summary,
        "facts_json": facts,
        "source_url": url,
        "source_title": _text(row.get("source_title"), 300),
        "confidence": _number(row.get("confidence"), 0.6, 0.0, 0.95 if is_official(url) else 0.8),
        "version": int(_number(row.get("version"), 1, 1, 10_000)),
        "history_json": [],
        "origin": "import",
        "ttl_days": int(_number(row.get("ttl_days"), 30, 1, 365)),
        "learned_at": moment(row.get("learned_at")),
        "verified_at": moment(row.get("verified_at")),
        "updated_at": moment(row.get("updated_at")),
    }


def _text(value: Any, limit: int) -> str:
    return str(value).replace("\x00", "").strip()[:limit] if value is not None else ""


def _number(value: Any, default: float, low: float, high: float) -> float:
    """A foreign file may hold a word, a list or infinity where a number belongs."""
    try:
        number = float(value)
    except (TypeError, ValueError, OverflowError):
        return default
    return default if math.isnan(number) else max(low, min(high, number))


def _list(value: Any) -> list[Any]:
    return value if isinstance(value, list) else []


def _rows(profile: dict[str, Any], part: str) -> list[dict[str, Any]]:
    return [row for row in _list(profile.get(part))[: LIMITS[part]] if isinstance(row, dict)]


def _icon(value: Any) -> str:
    icon = _text(value, 200)
    return icon if re.fullmatch(r"/avatars/[\w./-]+|[^/\\<>]{1,24}", icon) and ".." not in icon else "agent"
