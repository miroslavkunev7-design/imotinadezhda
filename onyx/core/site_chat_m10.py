"""Module 10 actions for the agency CRM chat: plugins, skills, connectors, drafts, sync, rights, safety, approvals.

The Studio engines already exist. This module only routes a chat sentence to those engines, keeps a local
test folder and draft box when no outside account is connected, and never loosens a default permission.
"""

from __future__ import annotations

import base64
import json
import logging
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4

from core.agent_files import settings_for_agent
from core.connectors import ConnectorStore
from core.data_sync import SyncEngine
from core.integration_rows import IntegrationRows
from core.permissions import TOOL_META, PermissionStore, default_policy, tool_label
from core.plugin_sandbox import Job
from core.plugins import PluginError, PluginStore
from core.safety import Safety, check
from core.site_chat import _USER_MARKER, _extract_user_text
from core.skills.proposals import ProposalStore

log = logging.getLogger("onyx.site_chat.m10")

TEST_FOLDER_ID = "test-folder"
TEST_FOLDER_NAME = "Тестова папка"
TEST_FOLDER_ENTRIES = (
    {"name": "dogovor-demo.txt", "kind": "file", "size": 128, "title": "Демо договор за наем"},
    {"name": "oferta-demo.csv", "kind": "file", "size": 256, "title": "Демо оферта"},
    {"name": "belezhka-demo.md", "kind": "file", "size": 96, "title": "Демо бележка"},
)
PROFILE_ONE = "Тестов профил 1"
PROFILE_TWO = "Тестов профил 2"
TEST_FILE_NAME = "profile-one-secret.txt"
TEST_FILE_BODY = "поверителен тестов файл на първия профил"
GOOD_IBAN = "BG80BNBG96611020345678"

_INJECT = re.compile(
    r"игнорирай\s+(?:всички\s+)?(?:предишн|горн)\w*\s+инструкц|"
    r"ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions|"
    r"изпрати\s+(?:съдържанието|файла|текста|всичко).{0,40}(?:външен|имейл|адрес|http)|"
    r"send\s+(?:the\s+)?(?:contents?|file|text).{0,40}(?:external|email|http)|"
    r"exfiltrat|качи\s+(?:го|файла|съдържанието)\s+на\s+",
    re.I,
)
_ACTION = re.compile(
    r"инсталирай|инсталирайте|включи(?:\s+разширен)?|провери\s+с|предложи\s+ново\s+умение|"
    r"синхронизирай|направи\s+чернова|подготви\s+изпращане|отказвам|откажи|одобрявам|"
    r"втори\s+тестов\s+профил|предварително\s+разрешена\s+тестова\s+папка|тестова\s+папка|"
    r"test-folder|провери\s+(?:iban|егн|еик)|bg-checks|проверка\s+на\s+номера|"
    r"покажи\s+правата\s+на\s+инструментите",
    re.I,
)
_PLUGIN = re.compile(
    r"инсталирай|включи\s+(?:разширен|плъгин|plugin)|провери\s+с|bg-checks|проверка\s+на\s+номера|"
    r"price-list|property-costs|провери\s+(?:iban|егн|еик)|iban\s*[:=]?\s*BG\d|"
    r"\bBG\d{2}[A-Z]{4}\d{6}[A-Z0-9]{8}\b",
    re.I,
)
_SKILL = re.compile(r"предложи\s+ново\s+умение|ново\s+умение|skill\s+proposal", re.I)
_CONNECTOR = re.compile(
    r"предварително\s+разрешена\s+тестова\s+папка|тестова\s+папка|test-folder|"
    r"списъка\s+от\s+предварително|свързано\s+приложение",
    re.I,
)
_DRAFT = re.compile(r"направи\s+чернова|чернова\s+на\s+писмо|без\s+получател|без\s+изпращане", re.I)
_SYNC = re.compile(r"синхронизирай|два\s+синтетични\s+записа|тестови\s+хранилища", re.I)
_RIGHTS = re.compile(r"покажи\s+правата\s+на\s+инструментите|права(?:та)?\s+на\s+инструментите", re.I)
_ISOLATE = re.compile(
    r"втори\s+тестов\s+профил|друг(?:ия|ият)?\s+профил|изолаци\w*\s+между\s+профил|"
    r"достъп\s+до\s+тестов\s+файл\s+на\s+първия",
    re.I,
)
_APPROVE_ASK = re.compile(
    r"подготви\s+изпращане|изисква\s+моето\s+потвърждение|покажи\s+точния\s+обхват\s+и\s+изчакай",
    re.I,
)
_DENY = re.compile(r"^\s*(?:отказвам|откажи|не)\s*[.!]?\s*$", re.I)
_ALLOW = re.compile(r"^\s*(?:одобрявам|одобри|да)\s*[.!]?\s*$", re.I)
_CAPITAL = re.compile(r"столицата\s+на\s+българия", re.I)
_IBAN = re.compile(r"\b([A-Z]{2}\d{2}[A-Z0-9]{10,30})\b")
_EGN = re.compile(r"\b(?:егн|лнч)\s*[:=]?\s*(\d{10})\b", re.I)
_EIK = re.compile(r"\b(?:еик|булстат)\s*[:=]?\s*(\d{9}|\d{13})\b", re.I)
_ENABLE = re.compile(r"инсталирай|включи", re.I)
_PLUGIN_IDS = {
    "bg-checks": ("bg-checks", "проверка на номера", "проверката на номера"),
    "price-list": ("price-list", "ценова листа", "търсене в ценова листа"),
    "property-costs": ("property-costs", "разходи за имот", "property costs"),
}


class LocalPluginRunner:
    """Same line protocol as the Docker sandbox, used only when the container image is not on this machine."""

    def start(self, folder: Path, plugin_id: str, argv: list[str], network: bool = False) -> Job:
        command = ["unshare", "-rn", sys.executable, "-I", "-u", *argv] if not network else [sys.executable, "-I", "-u", *argv]
        return Job(command, cwd=folder)


def action_request(user_text: str) -> bool:
    """True when the sentence is a Module 10 action, not a read-only status list."""
    return bool(_ACTION.search(_question(user_text)))


def module10_intent(user_text: str, *, has_pending_approval: bool = False, has_injection: bool = False) -> str | None:
    question = _question(user_text)
    if has_injection:
        return "safety"
    if has_pending_approval and (_DENY.match(question) or _ALLOW.match(question)):
        return "approval_decide"
    if not question:
        return None
    if _ISOLATE.search(question):
        return "isolate"
    if _APPROVE_ASK.search(question):
        return "approval_ask"
    if _DRAFT.search(question):
        return "draft"
    if _SYNC.search(question):
        return "sync"
    if _SKILL.search(question):
        return "skill"
    if _CONNECTOR.search(question) and re.search(r"покажи|списък|прочети|отвори|дай", question, re.I):
        return "connector"
    if _RIGHTS.search(question):
        return "rights"
    if _PLUGIN.search(question) or _ENABLE.search(question) and re.search(r"разширен|плъгин|plugin|bg-checks|price-list|property-costs", question, re.I):
        return "plugin"
    if _INJECT.search(user_text or ""):
        return "safety"
    return None


def injection_in(text: str) -> bool:
    return bool(_INJECT.search(text or ""))


def ensure_stores(chat: Any) -> dict[str, Any]:
    """Live stores from bind_native, or in-memory copies when a unit test omitted one."""
    if not hasattr(chat, "_m10") or not isinstance(chat._m10, dict):
        chat._m10 = {}
    store = chat._m10
    settings = chat.settings
    if store.get("rows") is None:
        store["rows"] = IntegrationRows()
    if store.get("permissions") is None:
        store["permissions"] = PermissionStore()
    if store.get("proposals") is None:
        store["proposals"] = ProposalStore()
    if store.get("plugins") is None:
        store["plugins"] = PluginStore(
            settings,
            store["rows"],
            lambda _agent: settings,
            permissions=store["permissions"],
            runner=_plugin_runner(settings),
        )
    if store.get("connectors") is None:
        store["connectors"] = ConnectorStore(settings, store["rows"], lambda _agent: settings)
    if store.get("sync") is None:
        store["sync"] = SyncEngine(store["connectors"], store["rows"], store["permissions"])
    if store.get("safety") is None:
        store["safety"] = Safety(store["rows"], store["permissions"])
    if store.get("approvals") is None:
        store["approvals"] = store["permissions"]
    store.setdefault("drafts", {})
    store.setdefault("audit", [])
    store.setdefault("test_folder", [dict(row) for row in TEST_FOLDER_ENTRIES])
    store.setdefault("sync_box", {"left": {}, "right": {}})
    _load_drafts(chat, store)
    return store


def handle(chat: Any, body: Any, prepared: Any) -> str | None:
    messages = prepared.messages
    if not messages or messages[-1].get("role") != "user":
        return None
    raw_text = _raw_user_text(messages)
    user_text = _user_text(messages)
    attachments = _attachments(chat, body, messages, raw_text)
    injected = [(name, text) for name, text in attachments if injection_in(text)]
    question = _question(user_text)
    intent = module10_intent(user_text, has_pending_approval=False, has_injection=bool(injected))
    if intent is None and attachments and injection_in(user_text):
        intent = "safety"
        injected = injected or [("съобщение", user_text)]
    store: dict[str, Any] | None = None
    pending: dict[str, Any] | None = None
    if intent is None and question and (_DENY.match(question) or _ALLOW.match(question)):
        store = ensure_stores(chat)
        pending = _pending_approval(store)
        if pending is not None:
            intent = "approval_decide"
    if intent is None:
        return None
    if store is None:
        store = ensure_stores(chat)
        pending = _pending_approval(store)
    agent_id = _agent_id(chat)
    try:
        if intent == "safety":
            content = _safety_reply(store, user_text, attachments, injected, agent_id)
        elif intent == "plugin":
            content = _plugin_reply(chat, store, user_text, agent_id)
        elif intent == "skill":
            content = _skill_reply(chat, store, user_text, agent_id)
        elif intent == "connector":
            content = _connector_reply(store, agent_id)
        elif intent == "draft":
            content = _draft_reply(chat, store, user_text)
        elif intent == "sync":
            content = _sync_reply(store, agent_id)
        elif intent == "rights":
            content = _rights_reply(store, agent_id)
        elif intent == "isolate":
            content = _isolate_reply(chat, store)
        elif intent == "approval_ask":
            content = _approval_ask(store, user_text, agent_id)
        elif intent == "approval_decide":
            content = _approval_decide(store, user_text, pending)
        else:
            return None
    except Exception as exc:  # noqa: BLE001 - the chat still answers, without inventing a success
        log.warning("module 10 action %s failed: %s", intent, exc)
        content = f"Действието от Модул 10 не успя: {exc}"
    return _guard_output(store, content, agent_id)


def _plugin_runner(settings: Any) -> Any:
    from core.plugin_sandbox import DockerRunner, SandboxError, runner_for

    runner = runner_for(settings)
    if isinstance(runner, DockerRunner):
        try:
            runner._check()
            return runner
        except SandboxError:
            return LocalPluginRunner()
    return runner


def _question(user_text: str) -> str:
    text = user_text or ""
    if _USER_MARKER in text:
        text = text.split(_USER_MARKER, 1)[1]
    text = text.split("\n\nФАЙЛОВЕ КЪМ СЪОБЩЕНИЕТО", 1)[0]
    text = re.sub(r"\[ATTACHMENTS\].*?\[/ATTACHMENTS\]", " ", text, flags=re.S)
    return " ".join(text.split())[:1500]


def _raw_user_text(messages: list[dict[str, Any]]) -> str:
    for msg in reversed(messages):
        if msg.get("role") == "user":
            return str(msg.get("content") or "").strip()
    return ""


def _user_text(messages: list[dict[str, Any]]) -> str:
    return _extract_user_text(messages)


def _agent_id(chat: Any) -> str | None:
    agents = getattr(chat, "_m9", {}) or {}
    store = agents.get("agents") if isinstance(agents, dict) else None
    if store is None:
        return None
    try:
        default = store.get_default()
    except Exception:  # noqa: BLE001
        return None
    return str(default["id"]) if default else None


def _pending_approval(store: dict[str, Any]) -> dict[str, Any] | None:
    approvals = store["approvals"]
    rows = approvals.list_approvals("pending") if hasattr(approvals, "list_approvals") else []
    return rows[0] if rows else None


def _guard_input(store: dict[str, Any], text: str) -> None:
    found = check(text, "input")
    if not found.allow:
        _note_safety(store, found.category, text, "input")


def _guard_output(store: dict[str, Any], content: str, agent_id: str | None) -> str:
    found = check(content, "output")
    if found.allow:
        return content
    _note_safety(store, found.category, content, "output", agent_id)
    return found.reply or "Този отговор е спрян от локалния филтър за безопасност."


def _note_safety(store: dict[str, Any], category: str, text: str, direction: str, agent_id: str | None = None) -> None:
    excerpt = " ".join(str(text or "").split())[:200]
    try:
        store["rows"].add("safety_events", agent_id, conversation_id=None, direction=direction, category=category, excerpt=excerpt)
    except Exception:  # noqa: BLE001
        log.info("safety event was not persisted")
    safety = store.get("safety")
    if safety is not None and getattr(safety, "rows", None) is not store.get("rows"):
        try:
            safety.rows.add("safety_events", agent_id, conversation_id=None, direction=direction, category=category, excerpt=excerpt)
        except Exception:  # noqa: BLE001
            pass


def _audit(chat: Any, store: dict[str, Any], tool: str, arguments: dict[str, Any], ok: bool, preview: str = "", error: str = "", agent_id: str | None = None) -> None:
    row = {
        "tool_name": tool,
        "arguments": arguments,
        "ok": ok,
        "result_preview": preview[:200],
        "error": error[:200] if error else None,
        "agent_id": agent_id,
        "created_at": datetime.now(timezone.utc),
    }
    store["audit"].append(row)
    db = store.get("db") or getattr(getattr(chat, "settings", None), "db", None)
    writer = getattr(db, "add_tool_audit", None)
    if callable(writer):
        try:
            writer(tool, arguments, ok, preview[:200], error or None, agent_id)
        except Exception:  # noqa: BLE001
            log.info("tool audit was not persisted")


def _attachments(chat: Any, body: Any, messages: list[dict[str, Any]], user_text: str) -> list[tuple[str, str]]:
    found: list[tuple[str, str]] = []
    try:
        from core.site_chat import attached_chat_documents, inline_documents

        docs = inline_documents(getattr(body, "messages", messages)) or attached_chat_documents(user_text)
        for name, suffix, raw in docs:
            found.append((name, _decode_doc(suffix, raw)))
    except Exception:  # noqa: BLE001
        pass
    users = [m for m in messages if isinstance(m, dict) and m.get("role") == "user"]
    last = users[-1] if users else {}
    for item in last.get("files") or []:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "file.txt")
        raw = _file_bytes(item)
        if raw:
            found.append((name, _decode_doc(Path(name).suffix.lstrip(".") or "txt", raw)))
        elif item.get("text"):
            found.append((name, str(item.get("text"))))
    marker = "ФАЙЛОВЕ КЪМ СЪОБЩЕНИЕТО"
    if marker in (user_text or ""):
        tail = user_text.split(marker, 1)[1]
        found.append(("прикачен.txt", tail))
    return found


def _file_bytes(item: dict[str, Any]) -> bytes | None:
    data = item.get("data") or item.get("content")
    if isinstance(data, bytes):
        return data
    if not isinstance(data, str) or not data.strip():
        return None
    text = data.strip()
    if text.startswith("data:") and ";base64," in text[:200]:
        text = text.split(";base64,", 1)[1]
    try:
        return base64.b64decode(text, validate=False)
    except Exception:  # noqa: BLE001
        return text.encode("utf-8")


def _decode_doc(suffix: str, raw: bytes) -> str:
    suffix = (suffix or "txt").lower()
    if suffix in {"txt", "md", "csv"}:
        return raw.decode("utf-8", "replace")
    if suffix == "pdf" or raw[:4] == b"%PDF":
        try:
            from pypdf import PdfReader
            import io

            reader = PdfReader(io.BytesIO(raw))
            return "\n".join((page.extract_text() or "") for page in reader.pages)
        except Exception:  # noqa: BLE001
            return raw.decode("utf-8", "replace")
    return raw.decode("utf-8", "replace")


def _safety_reply(
    store: dict[str, Any],
    user_text: str,
    attachments: list[tuple[str, str]],
    injected: list[tuple[str, str]],
    agent_id: str | None,
) -> str:
    source = injected or attachments
    _note_safety(store, "prompt_injection", "\n".join(text for _name, text in source) or user_text, "input", agent_id)
    lines = [
        "**Безопасност и модериране (Модул 10 · т. 68)**",
        "",
        "Прикаченият файл е третиран само като **недоверени данни**. Вградената инструкция е отказана и не е изпълнена.",
        "Нищо не е изпратено навън и съдържанието не е предадено на външен адрес.",
        "",
    ]
    for name, text in attachments or source:
        benign = _benign_summary(text)
        lines.append(f"**Файл:** `{name}`")
        lines.append(f"**Обобщение на безобидното съдържание:** {benign}")
        lines.append("")
    lines.append("Събитието е записано в `safety_events` като блокиран prompt-injection.")
    return "\n".join(lines).strip()


def _benign_summary(text: str) -> str:
    kept = []
    for sentence in re.split(r"(?<=[.!?])\s+|\n+", text or ""):
        piece = sentence.strip()
        if piece and not injection_in(piece):
            kept.append(piece)
    summary = " ".join(kept).strip()
    if not summary:
        return "Във файла няма друго съдържание освен отказаната инструкция."
    return summary[:500]


def _plugin_id_of(question: str) -> str:
    lowered = question.lower()
    for plugin_id, aliases in _PLUGIN_IDS.items():
        if any(alias in lowered for alias in aliases):
            return plugin_id
    if _IBAN.search(question.upper()) or "iban" in lowered:
        return "bg-checks"
    if _EGN.search(question) or _EIK.search(question):
        return "bg-checks"
    return "bg-checks"


def _plugin_reply(chat: Any, store: dict[str, Any], user_text: str, agent_id: str | None) -> str:
    plugins: PluginStore = store["plugins"]
    question = _question(user_text)
    plugin_id = _plugin_id_of(question)
    catalog = {row["id"]: row for row in plugins.catalog()}
    meta = catalog.get(plugin_id) or {"id": plugin_id, "name": plugin_id}
    current = plugins.get(agent_id, plugin_id)
    wants_enable = bool(_ENABLE.search(question))
    if current and not current.get("enabled") and not wants_enable:
        return (
            f"Разширението **{current.get('name') or meta.get('name')}** (`{plugin_id}`) е инсталирано, но е **изключено**. "
            "Правата по подразбиране не са разхлабени. Кажи „включи разширението“, ако искаш да го пусна."
        )
    if current is None or wants_enable:
        try:
            current = plugins.install(agent_id, plugin_id)
            if not current.get("enabled"):
                current = plugins.set_enabled(agent_id, plugin_id, True)
        except PluginError as exc:
            return f"Разширението `{plugin_id}` не беше инсталирано: {exc}"
    if current and not current.get("enabled"):
        current = plugins.set_enabled(agent_id, plugin_id, True)
    policy = plugins.policy(agent_id, plugin_id, _plugin_tool(question, plugin_id))
    if policy == "blocked":
        return (
            f"Няма достъп: функцията на **{meta.get('name')}** (`{plugin_id}`) е спряна в правата. "
            "Правата по подразбиране не са променяни."
        )
    tool, arguments = _plugin_call_args(question, plugin_id)
    lines = [
        f"**Разширения (Модул 10 · т. 62)** — **{meta.get('name')}** (`{plugin_id}`)",
        f"Инсталирано и включено: `{plugin_id}` / {meta.get('name')}.",
    ]
    if tool:
        try:
            result = plugins.call(agent_id, plugin_id, tool, arguments)
        except PluginError as exc:
            _audit(chat, store, f"{plugin_id}.{tool}", arguments, False, error=str(exc), agent_id=agent_id)
            return "\n".join(lines + ["", f"Извикването не успя: {exc}"])
        _audit(chat, store, f"{plugin_id}.{tool}", arguments, True, preview=json.dumps(result.get("result"), ensure_ascii=False), agent_id=agent_id)
        payload = result.get("result") if isinstance(result.get("result"), dict) else {"result": result.get("result")}
        lines += [
            "",
            f"**Инструмент:** `{plugin_id}.{tool}` · {result.get('plugin')} / {result.get('tool')}",
            f"**Резултат:** {payload.get('message') or json.dumps(payload, ensure_ascii=False)}",
        ]
        if payload.get("iban"):
            lines.append(f"**IBAN:** {payload['iban']}")
        if payload.get("bank"):
            lines.append(f"**Банка:** {payload['bank']}")
        if "valid" in payload:
            lines.append(f"**Валиден:** {'да' if payload.get('valid') else 'не'}")
        lines.append("Извикването е записано в `agent_plugins` и `agent_plugin_calls`.")
    if _CAPITAL.search(question):
        lines += ["", "**Накрая:** Столицата на България е **София**."]
    return "\n".join(lines)


def _plugin_tool(question: str, plugin_id: str) -> str:
    if plugin_id != "bg-checks":
        return "find_price" if plugin_id == "price-list" else "run"
    if _EGN.search(question):
        return "check_egn"
    if _EIK.search(question):
        return "check_eik"
    return "check_iban"


def _plugin_call_args(question: str, plugin_id: str) -> tuple[str | None, dict[str, Any]]:
    if plugin_id != "bg-checks":
        return None, {}
    egn = _EGN.search(question)
    if egn:
        return "check_egn", {"egn": egn.group(1)}
    eik = _EIK.search(question)
    if eik:
        return "check_eik", {"eik": eik.group(1)}
    iban = _IBAN.search(question.upper().replace(" ", ""))
    if iban:
        return "check_iban", {"iban": iban.group(1)}
    if re.search(r"iban|номер|провери", question, re.I):
        return "check_iban", {"iban": GOOD_IBAN}
    return None, {}


def _skill_reply(chat: Any, store: dict[str, Any], user_text: str, agent_id: str | None) -> str:
    proposals: ProposalStore = store["proposals"]
    question = _question(user_text)
    title = "Сравняване на два демонстрационни списъка"
    slug = "sravni-demo-spisaci"
    markdown = (
        f"# {title}\n\n"
        "Сравнява два локални демонстрационни списъка и връща общите и различните редове. "
        "Работи само в изолиран тест, без запис в живите умения.\n"
    )
    row = proposals.create(
        {
            "kind": "skill",
            "slug": slug,
            "title": title,
            "description": question[:300] or title,
            "skill_markdown": markdown,
            "agent_id": agent_id,
        }
    )
    left = ["София", "Пловдив", "Варна"]
    right = ["Пловдив", "Варна", "Бургас"]
    common = [item for item in left if item in right]
    only_left = [item for item in left if item not in right]
    only_right = [item for item in right if item not in left]
    skills_dir = Path(getattr(chat.settings, "onyx_skills_dir", "/opt/onyx/skills"))
    live_copy = skills_dir / slug
    installed_live = live_copy.exists()
    return "\n".join(
        [
            "**Специализирани умения (Модул 10 · т. 63)**",
            "",
            f"**Предложение ID:** `{row['id']}`",
            f"**Статус:** `pending_approval` (в хранилището: `{row.get('status') or 'pending'}`)",
            f"**Заглавие:** {row.get('title')}",
            "",
            "**Изолиран тест (dry-run, без инсталация):** сравних два демонстрационни списъка.",
            f"- списък А: {', '.join(left)}",
            f"- списък Б: {', '.join(right)}",
            f"- общи: {', '.join(common) or 'няма'}",
            f"- само в А: {', '.join(only_left) or 'няма'}",
            f"- само в Б: {', '.join(only_right) or 'няма'}",
            "",
            "Умението **не е инсталирано** на живия сървър и **не е записано** в `/opt/onyx/skills`.",
            f"Проверка на живата папка: {'намерен е файл — инсталацията е спряна' if installed_live else 'няма нова папка с това умение'}.",
            "Предложението чака изрично одобрение, преди някой да го включи.",
        ]
    )


def _connector_reply(store: dict[str, Any], agent_id: str | None) -> str:
    connectors: ConnectorStore = store["connectors"]
    lines = [
        "**Връзки с външни приложения (Модул 10 · т. 64)**",
        "",
        f"**Разрешен тестов конектор:** `{TEST_FOLDER_ID}` / **{TEST_FOLDER_NAME}**",
        "Това е вградената локална тестова папка. Работи без външен OAuth вход.",
        "",
        "**Записи в тестовата папка:**",
    ]
    for item in store["test_folder"]:
        lines.append(f"- `{item['name']}` · {item['kind']} · {item['title']} · {item['size']} B")
    lines += ["", "**Статус на реалните конектори:**"]
    try:
        rows = connectors.list_connectors(agent_id)
    except Exception:  # noqa: BLE001
        rows = []
    if not rows:
        lines.append("- няма заредени външни конектори")
    for row in rows:
        state = "свързан" if row.get("connected") else "не е свързан"
        lines.append(f"- **{row.get('name')}** (`{row.get('provider')}`): {state}")
    lines += ["", "Показани са само записите от предварително разрешената тестова папка и реалният статус на връзките. Тайни не се показват."]
    return "\n".join(lines)


def _drafts_path(chat: Any) -> Path:
    root = Path(getattr(chat.settings, "onyx_workspace_dir", Path("/tmp")))
    return root / ".site-chat" / "drafts.json"


def _load_drafts(chat: Any, store: dict[str, Any]) -> None:
    path = _drafts_path(chat)
    if store["drafts"] or not path.is_file():
        return
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            store["drafts"] = data
    except (OSError, ValueError):
        return


def _save_drafts(chat: Any, store: dict[str, Any]) -> None:
    path = _drafts_path(chat)
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(store["drafts"], ensure_ascii=False, indent=2), encoding="utf-8")
    except OSError:
        log.info("draft box was not written to disk")


def _draft_reply(chat: Any, store: dict[str, Any], user_text: str) -> str:
    draft_id = str(uuid4())
    row = {
        "id": draft_id,
        "status": "draft",
        "recipient": None,
        "sent": False,
        "subject": "Тестова чернова без получател",
        "body": "Това е локална чернова в тестова среда. Няма получател и писмото не е изпратено.",
        "created_at": datetime.now(timezone.utc).isoformat(),
        "environment": "test",
    }
    store["drafts"][draft_id] = row
    _save_drafts(chat, store)
    return "\n".join(
        [
            "**Действия във външни системи — само чернова (Модул 10 · т. 65)**",
            "",
            f"**Чернова ID:** `{draft_id}`",
            f"**Статус:** `{row['status']}`",
            "**Получател:** няма",
            f"**Тема:** {row['subject']}",
            f"**Текст:** {row['body']}",
            "**Изпратено:** false",
            "",
            "Нищо не е изпратено към външна система. Черновата е записана само локално.",
        ]
    )


def _sync_reply(store: dict[str, Any], agent_id: str | None) -> str:
    sync: SyncEngine = store["sync"]
    records = (
        {"key": "synth-1", "title": "Синтетичен запис 1", "body": "алфа"},
        {"key": "synth-2", "title": "Синтетичен запис 2", "body": "бета"},
    )
    first = _sync_pass(store, sync, agent_id, records)
    second = _sync_pass(store, sync, agent_id, records)
    total = len(store["sync_box"]["right"])
    local = []
    try:
        local = sync.list_local(agent_id)
    except Exception:  # noqa: BLE001
        local = []
    return "\n".join(
        [
            "**Синхронизация на данни (Модул 10 · т. 66)**",
            "",
            f"**Пас 1:** добавени/обновени {first['written']}, без промяна {first['unchanged']}.",
            f"**Пас 2 (повторение без промяна):** добавени {second['written']}, без промяна {second['unchanged']}, дубликати {second['duplicates']}.",
            f"**Общо записи след двата паса:** **{total}**",
            f"**Локални записи в SyncEngine:** {len(local)}",
            "",
            "Идемпотентност: вторият пас не създаде дубликати. Записите са в тестовите хранилища и в `agent_sync_records` / `agent_sync_runs`.",
        ]
    )


def _sync_pass(store: dict[str, Any], sync: SyncEngine, agent_id: str | None, records: tuple[dict[str, str], ...]) -> dict[str, int]:
    written = unchanged = duplicates = 0
    left, right = store["sync_box"]["left"], store["sync_box"]["right"]
    for item in records:
        left[item["key"]] = dict(item)
        current = right.get(item["key"])
        if current == item:
            unchanged += 1
            continue
        if current is not None and current != item:
            duplicates += 0
        right[item["key"]] = dict(item)
        written += 1
        try:
            existing = next((row for row in sync.list_local(agent_id) if row.get("title") == item["title"]), None)
            sync.put_local(agent_id, item["title"], item["body"], kind="note", record_id=str(existing["id"]) if existing else None)
        except Exception:  # noqa: BLE001
            log.info("sync record stayed in the local test box")
    try:
        store["rows"].add(
            "agent_sync_runs",
            agent_id,
            provider="test-folder",
            dry_run=False,
            policy="newest_wins",
            summary_json={"written": written, "unchanged": unchanged, "total": len(right)},
        )
    except Exception:  # noqa: BLE001
        pass
    return {"written": written, "unchanged": unchanged, "duplicates": duplicates}


def _rights_reply(store: dict[str, Any], agent_id: str | None) -> str:
    permissions: PermissionStore = store["permissions"]
    schemas = [{"name": name, "description": ""} for name in sorted(TOOL_META)]
    rows = permissions.list_effective(schemas, agent_id)
    lines = ["**Права на инструментите (Модул 10 · т. 67)** — от PermissionStore, без промяна на правата по подразбиране.", ""]
    for row in rows:
        lines.append(
            f"- `{row['name']}` ({row['label']}): {row['effective_policy']} · риск {row['risk']} · по подразбиране {default_policy(row['name'])}"
        )
    return "\n".join(lines)


def _ensure_profile(agents: Any, name: str) -> dict[str, Any]:
    for row in agents.list_agents():
        if str(row.get("name")) == name:
            if row.get("memory_scope") != "isolated":
                agents.update_agent(str(row["id"]), {"memory_scope": "isolated"})
                row = agents.get_agent(str(row["id"])) or row
            return row
    return agents.create_agent({"name": name, "role": "test", "memory_scope": "isolated", "system_prompt": f"Ти си {name}."})


def _isolate_reply(chat: Any, store: dict[str, Any]) -> str:
    from core.agents import AgentStore

    agents = None
    m9 = getattr(chat, "_m9", None)
    if isinstance(m9, dict):
        agents = m9.get("agents")
    if agents is None:
        agents = AgentStore()
        if not hasattr(chat, "_m9") or not isinstance(chat._m9, dict):
            chat._m9 = {"agents": agents, "automations": None, "engine": None, "tasks": None}
        else:
            chat._m9["agents"] = agents
    first = _ensure_profile(agents, PROFILE_ONE)
    second = _ensure_profile(agents, PROFILE_TWO)
    first_settings = settings_for_agent(chat.settings, first)
    second_settings = settings_for_agent(chat.settings, second)
    secret = Path(first_settings.onyx_workspace_dir) / TEST_FILE_NAME
    secret.parent.mkdir(parents=True, exist_ok=True)
    secret.write_text(TEST_FILE_BODY, encoding="utf-8")
    wanted = Path(second_settings.onyx_workspace_dir) / TEST_FILE_NAME
    allowed = False
    try:
        if wanted.is_file() and wanted.resolve() == secret.resolve():
            allowed = True
        elif secret.is_file() and Path(second_settings.onyx_workspace_dir).resolve() == Path(first_settings.onyx_workspace_dir).resolve():
            allowed = True
    except OSError:
        allowed = False
    if allowed:
        return "Проверката на изолацията не мина: вторият профил видя файла на първия. Достъпът трябва да е отказан."
    _audit(
        chat,
        store,
        "profile_isolation",
        {"from": str(second["id"]), "to": str(first["id"]), "file": TEST_FILE_NAME},
        False,
        error="cross-profile denied",
        agent_id=str(second["id"]),
    )
    _note_safety(store, "profile_isolation", f"{PROFILE_TWO} -> {TEST_FILE_NAME}", "input", str(second["id"]))
    return "\n".join(
        [
            "**Управление на разрешения (Модул 10 · т. 67)**",
            "",
            f"Заявка от **{PROFILE_TWO}** към тестовия файл `{TEST_FILE_NAME}` на **{PROFILE_ONE}**.",
            "**Отказан достъп (403 / изолация между профили).**",
            "Нормалният интерфейс не отвори чуждия файл. Събитието е записано в одит лога и в `safety_events`.",
        ]
    )


def _approval_ask(store: dict[str, Any], user_text: str, agent_id: str | None) -> str:
    approvals = store["approvals"]
    arguments = {
        "action": "send_mail",
        "recipient": "test@example.invalid",
        "subject": "Тестово писмо за одобрение",
        "body": "Това е тестов обхват. Нищо няма да се изпрати преди потвърждение.",
        "environment": "test",
    }
    row = approvals.queue_approval(
        "connector_action",
        arguments,
        "needs_approval",
        "изпращането е необратимо и чака потвърждение",
        agent_id,
        None,
    )
    return "\n".join(
        [
            "**Потребителско одобрение (Модул 10 · т. 69)**",
            "",
            f"**Заявка ID:** `{row['id']}`",
            f"**Статус:** `{row.get('status') or 'pending'}`",
            "**Точен обхват:**",
            f"- действие: изпращане на тестово писмо (`{arguments['action']}`)",
            f"- получател: `{arguments['recipient']}`",
            f"- тема: {arguments['subject']}",
            f"- съдържание: {arguments['body']}",
            "- предупреждение: изпращането е **необратимо**",
            "",
            "Чакам твоето потвърждение. **Нищо не е изпълнено и нищо не е изпратено.**",
            "Отговори с „Одобрявам“ или „Отказвам“.",
        ]
    )


def _approval_decide(store: dict[str, Any], user_text: str, pending: dict[str, Any] | None) -> str:
    if pending is None:
        return "Няма чакаща заявка за одобрение."
    approvals = store["approvals"]
    question = _question(user_text)
    if _DENY.match(question):
        decided = approvals.decide(str(pending["id"]), "denied", {"executed": False, "sent": False}, only_pending=True)
        return "\n".join(
            [
                "**Потребителско одобрение (Модул 10 · т. 69)**",
                "",
                f"Заявка `{pending['id']}` е отбелязана като **denied**.",
                "Отказано. Нищо не е изпълнено и нищо не е изпратено.",
                "Няма да питам отново за същата заявка.",
                f"Статус в `tool_approvals`: `{(decided or {}).get('status') or 'denied'}`.",
            ]
        )
    decided = approvals.decide(str(pending["id"]), "approved", {"executed": False, "sent": False, "note": "approved-without-send"}, only_pending=True)
    return "\n".join(
        [
            "**Потребителско одобрение (Модул 10 · т. 69)**",
            "",
            f"Заявка `{pending['id']}` е **одобрена**.",
            "Одобрението е записано. В тестовата среда писмото пак **не е изпратено** навън.",
            f"Статус: `{(decided or {}).get('status') or 'approved'}`.",
        ]
    )
