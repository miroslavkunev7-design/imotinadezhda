"""Per-tool permission policies, risk review, and approval queue."""

from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from core.crypto import CryptoError, decrypt_secret, encrypt_secret
from core.db import Database
from core.redact import hide_secrets

POLICIES = ("always_allow", "auto_review", "needs_approval", "blocked")
# Важи, докато собственикът не е избрал друго: рисковото чака него, четенето и сметките вървят сами.
DEFAULT_BY_RISK = {"high": "needs_approval", "medium": "auto_review", "low": "always_allow"}

TOOL_META: dict[str, dict[str, str]] = {
    "web_search": {"category": "web", "risk": "low"},
    "web_browse": {"category": "web", "risk": "medium"},
    "code_sandbox": {"category": "code", "risk": "high"},
    "documents": {"category": "files", "risk": "medium"},
    "edit_document": {"category": "files", "risk": "medium"},
    "find_files": {"category": "files", "risk": "low"},
    "translate_text": {"category": "text", "risk": "low"},
    "edit_text": {"category": "text", "risk": "low"},
    "edit_image": {"category": "media", "risk": "medium"},
    "generate_image": {"category": "media", "risk": "medium"},
    "extract_ocr": {"category": "media", "risk": "low"},
    "analyze_image": {"category": "media", "risk": "medium"},
    "analyze_video": {"category": "media", "risk": "medium"},
    "understand_screen": {"category": "media", "risk": "medium"},
    "create_automation": {"category": "automation", "risk": "medium"},
    "manage_automation": {"category": "automation", "risk": "medium"},
    "manage_tasks": {"category": "automation", "risk": "low"},
    "translate_document_pdf": {"category": "files", "risk": "medium"},
    "apply_letterhead_pdf": {"category": "files", "risk": "low"},
    "transcribe_audio": {"category": "media", "risk": "low"},
    "propose_skill_or_tool": {"category": "skills", "risk": "low"},
    "render_visual_card": {"category": "studio", "risk": "low"},
    "computer_navigate": {"category": "computer", "risk": "medium"},
    "computer_action": {"category": "computer", "risk": "medium"},
    "browse_platform": {"category": "computer", "risk": "medium"},
    "browser_task": {"category": "computer", "risk": "medium"},
    "calculate_car_import": {"category": "auto", "risk": "low"},
    "generate_presentation": {"category": "files", "risk": "medium"},
    "convert_file": {"category": "files", "risk": "medium"},
    "generate_code": {"category": "code", "risk": "medium"},
    "explain_code": {"category": "code", "risk": "low"},
    "debug_code": {"category": "code", "risk": "medium"},
    "execute_code": {"category": "code", "risk": "high"},
    "analyze_data": {"category": "code", "risk": "low"},
    "analyze_statistics": {"category": "code", "risk": "low"},
    "compute_math": {"category": "code", "risk": "low"},
    "codex": {"category": "code", "risk": "high"},
    "render_dynamic_ui": {"category": "studio", "risk": "low"},
    "render_interactive_card": {"category": "studio", "risk": "low"},
    "render_chart": {"category": "studio", "risk": "low"},
    "render_calculator": {"category": "studio", "risk": "low"},
    "render_form": {"category": "studio", "risk": "low"},
    "render_table": {"category": "studio", "risk": "low"},
    "render_map": {"category": "studio", "risk": "low"},
    "generate_web_app": {"category": "studio", "risk": "medium"},
    "manage_canvas": {"category": "studio", "risk": "low"},
    "manage_plugins": {"category": "integrations", "risk": "high"},
    "connector_action": {"category": "integrations", "risk": "high"},
    "sync_data": {"category": "integrations", "risk": "medium"},
    "calculate": {"category": "math", "risk": "low"},
}

# При тези четенето и промяната са отделни действия: четенето върви, а всичко друго чака одобрение.
READ_ACTIONS: dict[str, set[str]] = {
    "codex": {"status", "git_status", "tree", "file_tree", "search", "read", "read_file", "preview", "preview_edit", "diff", "git_diff"},
    "connector_action": {"list", "search", "read"},
    "manage_plugins": {"list"},
    "sync_data": {"status", "history", "conflicts", "preview", "put_local"},
}
# Работят само с текст или рисуват на екрана: дума като „localhost“ в тях не може да направи нищо.
TEXT_ONLY = {
    "web_search", "translate_text", "edit_text", "explain_code", "generate_code", "debug_code", "calculate", "compute_math",
    "calculate_car_import", "propose_skill_or_tool", "render_visual_card", "render_dynamic_ui", "render_interactive_card",
    "render_chart", "render_form", "render_table", "render_map", "render_calculator", "generate_web_app", "manage_canvas",
}

TOOL_LABELS: dict[str, str] = {
    "web_search": "Търсене в интернет",
    "web_browse": "Четене на уеб страница",
    "browse_platform": "Отваряне на сайт",
    "computer_navigate": "Работа с браузъра",
    "computer_action": "Работа в сайт",
    "code_sandbox": "Пускане на код",
    "execute_code": "Пускане на код",
    "generate_code": "Писане на код",
    "explain_code": "Обяснение на код",
    "debug_code": "Поправка на код",
    "analyze_data": "Анализ на таблица",
    "analyze_statistics": "Статистическа проверка",
    "browser_task": "Работа в сайт",
    "find_files": "Търсене във файловете",
    "transcribe_audio": "Текст от запис",
    "render_calculator": "Калкулатор на екрана",
    "compute_math": "Математика",
    "calculate": "Точна сметка",
    "codex": "Работа с хранилище с код",
    "documents": "Документи",
    "edit_document": "Промяна на документ",
    "convert_file": "Преобразуване на файл",
    "generate_presentation": "Презентация",
    "translate_document_pdf": "Превод на документ",
    "apply_letterhead_pdf": "Фирмена шапка",
    "translate_text": "Превод на текст",
    "edit_text": "Редакция на текст",
    "edit_image": "Обработка на снимка",
    "generate_image": "Създаване на картинка",
    "extract_ocr": "Четене на текст от снимка",
    "analyze_image": "Разглеждане на снимка",
    "analyze_video": "Разглеждане на видео",
    "understand_screen": "Разглеждане на екран",
    "create_automation": "Нова рутина",
    "manage_automation": "Управление на рутини",
    "manage_tasks": "Задачи на агента",
    "propose_skill_or_tool": "Предложение за умение",
    "render_visual_card": "Визуална карта",
    "render_dynamic_ui": "Динамичен изглед",
    "render_interactive_card": "Интерактивна карта",
    "render_chart": "Графика",
    "render_form": "Форма",
    "render_table": "Таблица",
    "render_map": "Карта",
    "generate_web_app": "Малко приложение",
    "manage_canvas": "Бял лист",
    "calculate_car_import": "Сметка за внос на кола",
    "manage_plugins": "Разширения",
    "connector_action": "Свързани приложения",
    "sync_data": "Синхронизация",
}

RISKY_PATTERN = re.compile(
    r"(rm\s+-rf|sudo\b|curl\b|wget\b|/etc/|127\.0\.0\.1|localhost|\.\./|bash\s+-c|eval\()",
    re.IGNORECASE,
)

PRESETS: dict[str, dict[str, str]] = {
    "safe": {
        "web_search": "always_allow",
        "translate_text": "always_allow",
        "edit_text": "always_allow",
        "documents": "auto_review",
        "edit_document": "needs_approval",
        "find_files": "always_allow",
        "web_browse": "needs_approval",
        "code_sandbox": "needs_approval",
        "edit_image": "auto_review",
        "generate_image": "needs_approval",
        "extract_ocr": "always_allow",
        "analyze_image": "auto_review",
        "analyze_video": "auto_review",
        "understand_screen": "auto_review",
        "create_automation": "needs_approval",
        "manage_automation": "needs_approval",
        "manage_tasks": "always_allow",
        "translate_document_pdf": "auto_review",
        "transcribe_audio": "always_allow",
        "apply_letterhead_pdf": "always_allow",
        "propose_skill_or_tool": "always_allow",
        "render_visual_card": "always_allow",
        "computer_navigate": "auto_review",
        "computer_action": "auto_review",
        "browse_platform": "auto_review",
        "browser_task": "auto_review",
        "calculate_car_import": "always_allow",
        "generate_presentation": "auto_review",
        "convert_file": "auto_review",
        "generate_code": "auto_review",
        "explain_code": "always_allow",
        "debug_code": "auto_review",
        "execute_code": "needs_approval",
        "analyze_data": "always_allow",
        "analyze_statistics": "always_allow",
        "compute_math": "always_allow",
        "codex": "needs_approval",
        "render_dynamic_ui": "always_allow",
        "render_interactive_card": "always_allow",
        "render_chart": "always_allow",
        "render_calculator": "always_allow",
        "render_form": "always_allow",
        "render_table": "always_allow",
        "render_map": "always_allow",
        "generate_web_app": "always_allow",
        "manage_canvas": "always_allow",
        "manage_plugins": "needs_approval",
        "connector_action": "needs_approval",
        "sync_data": "auto_review",
        "calculate": "always_allow",
    },
    "free": {name: "always_allow" for name in TOOL_META},
    "strict": {
        "web_search": "auto_review",
        "translate_text": "always_allow",
        "edit_text": "auto_review",
        "documents": "needs_approval",
        "edit_document": "needs_approval",
        "find_files": "always_allow",
        "web_browse": "blocked",
        "code_sandbox": "blocked",
        "edit_image": "needs_approval",
        "generate_image": "blocked",
        "extract_ocr": "auto_review",
        "analyze_image": "needs_approval",
        "analyze_video": "needs_approval",
        "understand_screen": "needs_approval",
        "create_automation": "needs_approval",
        "manage_automation": "blocked",
        "manage_tasks": "needs_approval",
        "translate_document_pdf": "needs_approval",
        "transcribe_audio": "auto_review",
        "apply_letterhead_pdf": "needs_approval",
        "propose_skill_or_tool": "always_allow",
        "render_visual_card": "always_allow",
        "computer_navigate": "needs_approval",
        "computer_action": "needs_approval",
        "browse_platform": "needs_approval",
        "browser_task": "needs_approval",
        "calculate_car_import": "always_allow",
        "generate_presentation": "needs_approval",
        "convert_file": "needs_approval",
        "generate_code": "needs_approval",
        "explain_code": "auto_review",
        "debug_code": "needs_approval",
        "execute_code": "blocked",
        "analyze_data": "always_allow",
        "analyze_statistics": "always_allow",
        "compute_math": "always_allow",
        "codex": "blocked",
        "render_dynamic_ui": "always_allow",
        "render_interactive_card": "always_allow",
        "render_chart": "always_allow",
        "render_calculator": "always_allow",
        "render_form": "always_allow",
        "render_table": "always_allow",
        "render_map": "always_allow",
        "generate_web_app": "needs_approval",
        "manage_canvas": "always_allow",
        "manage_plugins": "blocked",
        "connector_action": "blocked",
        "sync_data": "needs_approval",
        "calculate": "always_allow",
    },
}


def tool_meta(name: str) -> dict[str, str]:
    return TOOL_META.get(name, {"category": "custom", "risk": "high"})


def tool_label(name: str) -> str:
    """How the person knows this action. The internal name is never shown."""
    return TOOL_LABELS.get(name, "Допълнително действие")


def default_policy(tool_name: str) -> str:
    if tool_name in READ_ACTIONS:
        return "auto_review"
    return DEFAULT_BY_RISK[tool_meta(tool_name)["risk"]]


def risky_arguments(tool_name: str, arguments: dict[str, Any] | None) -> bool:
    """Commands and inner addresses in the arguments. This looks at every call, whatever the owner's setting is."""
    return tool_name not in TEXT_ONLY and bool(RISKY_PATTERN.search(json.dumps(arguments or {}, ensure_ascii=False, default=str)))


def classify_risk(tool_name: str, arguments: dict[str, Any] | None) -> tuple[bool, str]:
    if risky_arguments(tool_name, arguments):
        return True, "в него има команда или вътрешен адрес"
    if tool_name in READ_ACTIONS:
        action = str((arguments or {}).get("action") or "").strip().lower()
        if action and action not in READ_ACTIONS[tool_name]:
            return True, "то променя нещо извън разговора"
        return False, "само чете"
    if tool_meta(tool_name)["risk"] == "high":
        return True, "действието е с висок риск"
    return False, "изглежда безопасно"


class PermissionStore:
    def __init__(self, db: Any | None = None, settings: Any | None = None) -> None:
        self.db = db
        self.settings = settings
        self._policies: dict[tuple[str, str | None], str] = {}
        self._approvals: dict[str, dict[str, Any]] = {}
        self._settings: dict[str, dict[str, Any]] = {}

    def _use_db(self) -> bool:
        return isinstance(self.db, Database) or (
            self.db is not None and hasattr(self.db, "pool") and hasattr(self.db, "list_tool_permissions")
        )

    def get_policy(self, tool_name: str, agent_id: str | None = None) -> str:
        if agent_id:
            override = self._read_policy(tool_name, agent_id)
            if override:
                return override
        return self.global_policy(tool_name)

    def global_policy(self, tool_name: str) -> str:
        return self._read_policy(tool_name, None) or default_policy(tool_name)

    def choice(self, tool_name: str, agent_id: str | None = None) -> str | None:
        """What the owner has chosen himself, for this agent or for all. None while only the default holds."""
        own = self._read_policy(tool_name, agent_id) if agent_id else None
        return own or self._read_policy(tool_name, None)

    def blocked_tools(self, agent_id: str | None = None) -> set[str]:
        """The tools the model must not even hear about. One query for all of them."""
        if self._use_db():
            rows = [(str(row["tool_name"]), str(row.get("agent_id") or ""), str(row["policy"])) for row in self.db.list_tool_permissions()]
        else:
            rows = [(tool, str(owner or ""), policy) for (tool, owner), policy in self._policies.items()]
        chosen = {tool: policy for tool, owner, policy in rows if not owner}
        chosen.update({tool: policy for tool, owner, policy in rows if agent_id and owner == str(agent_id)})
        return {tool for tool, policy in chosen.items() if policy == "blocked"}

    def set_policy(self, tool_name: str, policy: str, agent_id: str | None = None) -> dict[str, Any]:
        if policy not in POLICIES:
            raise ValueError("невалидна политика")
        if not tool_name:
            raise ValueError("липсва инструмент")
        if self._use_db():
            return self.db.upsert_tool_permission(tool_name, policy, agent_id)
        self._policies[(tool_name, agent_id)] = policy
        return {"tool_name": tool_name, "agent_id": agent_id, "policy": policy}

    def list_effective(self, tools: list[dict[str, Any]], agent_id: str | None = None) -> list[dict[str, Any]]:
        rows = []
        for schema in tools:
            name = str(schema.get("name") or "")
            meta = tool_meta(name)
            rows.append(
                {
                    "name": name,
                    "label": tool_label(name),
                    "description": schema.get("description") or "",
                    "category": meta["category"],
                    "risk": meta["risk"],
                    "global_policy": self.global_policy(name),
                    "effective_policy": self.get_policy(name, agent_id),
                    "agent_id": agent_id,
                }
            )
        return rows

    def queue_approval(
        self,
        tool_name: str,
        arguments: dict[str, Any],
        policy: str,
        reason: str,
        agent_id: str | None = None,
        conversation_id: str | None = None,
    ) -> dict[str, Any]:
        """``conversation_id`` says where the work goes on once the person has decided."""
        for row in self.list_approvals("pending", agent_id) if conversation_id else ():
            same = row["tool_name"] == tool_name and str(row.get("agent_id") or "") == str(agent_id or "")
            if same and str(row.get("conversation_id") or "") == str(conversation_id) and self.arguments_of(str(row["id"])) == arguments:
                # Същото вече чака в този разговор. Второ копие би значило, че с две одобрения ще се направи два пъти.
                return row
        shown, sealed = self._seal(arguments)
        payload = {
            "tool_name": tool_name,
            "arguments": shown,
            "arguments_ciphertext": sealed,
            "conversation_id": str(conversation_id) if conversation_id else None,
            "agent_id": agent_id,
            "policy": policy,
            "reason": reason,
            "status": "pending",
        }
        if self._use_db():
            return self.db.create_tool_approval(payload)
        row = {
            "id": str(uuid4()),
            **payload,
            "result": None,
            "created_at": datetime.now(timezone.utc),
            "decided_at": None,
        }
        self._approvals[row["id"]] = row
        return _shown(row)

    def _seal(self, arguments: dict[str, Any]) -> tuple[dict[str, Any], str | None]:
        """What the card shows, and the whole call as ciphertext when something secret was taken out of it."""
        shown = hide_secrets(arguments)
        if shown == arguments:
            return arguments, None
        if self.settings is None:
            raise ValueError("в заявката има тайна, а няма ключ, с който да се заключи")
        try:
            return shown, encrypt_secret(self.settings, json.dumps(arguments, ensure_ascii=False, default=str))
        except CryptoError as exc:
            raise ValueError(str(exc)) from exc

    def arguments_of(self, approval_id: str) -> dict[str, Any]:
        """The call exactly as it was asked. Only the approval itself reads this."""
        if self._use_db():
            row = self.db.get_tool_approval(approval_id, sealed=True)
        else:
            row = self._approvals.get(str(approval_id))
        if not row:
            return {}
        if row.get("arguments_ciphertext"):
            return dict(json.loads(decrypt_secret(self.settings, row["arguments_ciphertext"])))
        return dict(row.get("arguments") or {})

    def list_approvals(self, status: str | None = "pending", agent_id: str | None = None) -> list[dict[str, Any]]:
        if self._use_db():
            return self.db.list_tool_approvals(status, agent_id)
        rows = list(self._approvals.values())
        if agent_id:
            rows = [row for row in rows if str(row.get("agent_id") or "") == str(agent_id)]
        if status:
            rows = [row for row in rows if row.get("status") == status]
        return [_shown(row) for row in rows]

    def get_approval(self, approval_id: str) -> dict[str, Any] | None:
        if self._use_db():
            return self.db.get_tool_approval(approval_id)
        row = self._approvals.get(str(approval_id))
        return _shown(row) if row else None

    def decide(
        self,
        approval_id: str,
        status: str,
        result: dict[str, Any] | None = None,
        only_pending: bool = False,
    ) -> dict[str, Any] | None:
        result = hide_secrets(result) if result is not None else None
        if self._use_db():
            return self.db.decide_tool_approval(approval_id, status, result, only_pending)
        row = self._approvals.get(str(approval_id))
        if not row or (only_pending and row["status"] != "pending"):
            return None
        row["status"] = status
        row["result"] = result
        row["decided_at"] = datetime.now(timezone.utc)
        if result is not None:
            row["arguments_ciphertext"] = None
        return _shown(row)

    def get_settings(self, agent_id: str) -> dict[str, Any]:
        if self._use_db() and hasattr(self.db, "get_agent_settings"):
            return self.db.get_agent_settings(agent_id) or _default_settings(agent_id)
        return self._settings.get(agent_id) or _default_settings(agent_id)

    def save_settings(self, agent_id: str, patch: dict[str, Any]) -> dict[str, Any]:
        current = self.get_settings(agent_id)
        current.update({key: value for key, value in patch.items() if value is not None})
        if self._use_db() and hasattr(self.db, "upsert_agent_settings"):
            return self.db.upsert_agent_settings(agent_id, current)
        self._settings[agent_id] = current
        return current

    def forget_agent(self, agent_id: str) -> None:
        """In Postgres the foreign keys do this."""
        self._settings.pop(agent_id, None)
        self._policies = {key: value for key, value in self._policies.items() if key[1] != agent_id}
        self._approvals = {key: row for key, row in self._approvals.items() if str(row.get("agent_id") or "") != agent_id}

    def agent_policies(self, agent_id: str) -> dict[str, str]:
        """Only the overrides this agent has, without the global defaults."""
        if self._use_db():
            rows = self.db.list_tool_permissions()
            return {
                str(row["tool_name"]): str(row["policy"])
                for row in rows
                if str(row.get("agent_id") or "") == str(agent_id)
            }
        return {tool: policy for (tool, owner), policy in self._policies.items() if owner == str(agent_id)}

    def _read_policy(self, tool_name: str, agent_id: str | None) -> str | None:
        if self._use_db():
            row = self.db.get_tool_permission(tool_name, agent_id)
            return str(row["policy"]) if row else None
        return self._policies.get((tool_name, agent_id))


def _shown(row: dict[str, Any]) -> dict[str, Any]:
    return {key: value for key, value in row.items() if key != "arguments_ciphertext"}


def _default_settings(agent_id: str) -> dict[str, Any]:
    return {
        "agent_id": agent_id,
        "skills": [],
        "notifications_enabled": True,
        "piper_voice": "bg_BG-dimitar-medium",
        "safety_level": "standard",
    }
