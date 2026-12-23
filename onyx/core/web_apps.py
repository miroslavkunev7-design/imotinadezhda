"""Small web apps made by the local coder model on request: kept with every version, changed by telling what to change.

The app runs in a frame without network (core/tools/dynamic_ui.wrap_web_app). It starts empty: the model is told not to
put example records in it, and code that does not pass the check is given back to it once with the reason.
"""

from __future__ import annotations

import asyncio
import inspect
import logging
import re
from typing import Any

from core.canvas import is_uuid, plain_row
from core.llm import parse_json_object
from core.tools.dynamic_ui import WEB_APP_SHAPE, DynamicUIError, validate_web_app

log = logging.getLogger("onyx.web_apps")

WRITE_SECONDS = 600
WRITE_TOKENS = 3500
MAX_CODE = 24_000
RULES = (
    "Ти си програмист. Напиши едно малко работещо уеб приложение по молбата: един цял HTML документ на български със "
    "<style> и <script> вътре в него.\n"
    "- Без интернет: никакви външни адреси, библиотеки, шрифтове и картинки. Без fetch, alert, confirm, prompt и без "
    "<form action>.\n"
    "- Приложението започва празно: никакви примерни записи, имена, цени и дати. Празният списък казва какво да се въведе.\n"
    "- Всяко поле има <label>, бутоните работят, Enter добавя, въведеното се показва с textContent.\n"
    "- Тъмен фон #0d1016, светъл текст #e8ecf4, акцент #8aa4ff, полета и бутони високи поне 44px, събира се на екран 360px.\n"
    "Отговори само с кода между ```html и ```."
)
_FENCE = re.compile(r"```[ \t]*(?P<lang>\w*)[^\n]*\n(?P<code>[\s\S]*?)(?:```|\Z)")
_TITLE = re.compile(r"<title[^>]*>([^<]{1,120})</title", re.IGNORECASE)


class WebAppError(RuntimeError):
    pass


class WebAppStore:
    """An app belongs to the agent that made it. Every change is a new version, the old ones can be brought back."""

    def __init__(self, db: Any) -> None:
        self.db = db

    def list(self, agent_id: str | None = None, conversation_id: str | None = None) -> list[dict[str, Any]]:
        return [plain_row(row) for row in self.db.list_web_apps(agent_id, conversation_id)]

    def find(self, app_id: Any, agent_id: str | None = None) -> dict[str, Any] | None:
        row = self.db.get_web_app(str(app_id)) if is_uuid(app_id) else None
        if not row or (agent_id and str(row.get("agent_id") or "") not in {"", str(agent_id)}):
            return None
        return plain_row(row)

    def current(self, agent_id: str | None, conversation_id: str | None) -> dict[str, Any] | None:
        rows = self.db.list_web_apps(agent_id, str(conversation_id), limit=1) if conversation_id else []
        return plain_row(rows[0]) if rows else None

    def code(self, app: dict[str, Any], version: int | None = None) -> dict[str, Any] | None:
        row = self.db.get_web_app_version(app["id"], int(version or app["version"]))
        return plain_row(row) if row else None

    def versions(self, app: dict[str, Any]) -> list[dict[str, Any]]:
        return [plain_row(row) for row in self.db.list_web_app_versions(app["id"])]

    def save(
        self, spec: dict[str, Any], request: str = "", agent_id: str | None = None, conversation_id: str | None = None, app_id: str | None = None
    ) -> dict[str, Any]:
        """The checked spec with the id and the version it got."""
        row = {
            "agent_id": agent_id,
            "conversation_id": conversation_id,
            "title": spec["title"],
            "request": request[:2000],
            "html": spec["html"],
            "css": spec["css"],
            "js": spec["js"],
        }
        saved = self.db.save_web_app(row, app_id)
        if not saved:
            raise WebAppError("приложението не е намерено")
        return {**spec, "app_id": str(saved["id"]), "version": int(saved["version"])}

    def spec(self, app: dict[str, Any], version: int | None = None) -> dict[str, Any] | None:
        """The app as the Studio shows it."""
        code = self.code(app, version)
        if not code:
            return None
        checked = validate_web_app({"title": app["title"], "html": code["html"], "css": code["css"], "js": code["js"]})
        return {**checked, "app_id": app["id"], "version": int(code["version"]), "latest": int(app["version"])}

    def restore(self, app: dict[str, Any], version: int) -> dict[str, Any] | None:
        code = self.code(app, version)
        if not code:
            return None
        spec = validate_web_app({"title": app["title"], "html": code["html"], "css": code["css"], "js": code["js"]})
        return self.save(spec, request=f"Върната версия {version}", app_id=app["id"])

    def delete(self, app_id: Any, agent_id: str | None = None) -> bool:
        return bool(self.find(app_id, agent_id)) and self.db.delete_web_app(str(app_id))


async def write_app(llm: Any, model: str, request: str, title: str = "", current: dict[str, Any] | None = None, error: str = "") -> dict[str, Any]:
    """The code from the local coder model, checked. A failed check goes back to the model once with its reason."""
    wanted = request.strip()[:3000]
    if current:
        code = "\n".join(part for part in (current["html"], f"<style>{current['css']}</style>" if current["css"] else "", f"<script>{current['js']}</script>" if current["js"] else "") if part)
        if len(code) > MAX_CODE:
            raise WebAppError("приложението е станало твърде голямо за промяна наведнъж. Опиши го наново по-просто.")
        wanted = f"Това е сегашното приложение:\n```html\n{code}\n```\nПромени само това и върни целия нов код: {wanted}"
    if error:
        wanted += f"\nПри работа приложението даде грешка: {error[:400]}. Поправи я."
    messages = [{"role": "system", "content": RULES}, {"role": "user", "content": wanted}]
    problem = ""
    for _attempt in range(2):
        raw = await _code_from(llm, model, messages)
        try:
            spec = read_app(raw)
            spec["title"] = title or (current or {}).get("title") or _title_in(spec) or "Приложение"
            return validate_web_app(spec)
        except DynamicUIError as exc:
            problem = str(exc)
            log.info("кодът на приложението не мина проверката: %s", problem)
            messages = [*messages[:2], {"role": "assistant", "content": raw[:MAX_CODE]}, {"role": "user", "content": f"Това не става: {problem}. Върни целия поправен код."}]
    raise WebAppError(f"не се получи работещо приложение: {problem}. Опиши го по-просто, с едно действие, и опитвам пак.")


async def _code_from(llm: Any, model: str, messages: list[dict[str, str]]) -> str:
    extra = {"options": {"temperature": 0.2, "num_predict": WRITE_TOKENS}} if "options" in inspect.signature(llm.chat).parameters else {}
    try:
        return str(await asyncio.wait_for(llm.chat(messages, model=model, stream=False, **extra), WRITE_SECONDS))
    except TimeoutError as exc:
        raise WebAppError("писането на приложението отне твърде дълго. Опиши го по-просто.") from exc


def read_app(raw: str) -> dict[str, Any]:
    """The code in the answer: fenced blocks by language, one whole document, or the JSON spec."""
    parts = {"html": "", "css": "", "js": ""}
    names = {"javascript": "js", "": "html", "htm": "html"}
    for match in _FENCE.finditer(raw or ""):
        lang = names.get(match["lang"].lower(), match["lang"].lower())
        if lang == "json" and (data := parse_json_object(match["code"])):
            return dict(data)
        if lang in parts:
            parts[lang] = parts[lang] or match["code"].strip()
    if not any(parts.values()):
        data = parse_json_object(raw or "") if (raw or "").lstrip().startswith("{") else None
        if data:
            return dict(data)
        opened = re.search(r"<(?:!doctype|html|main|div|section|body)\b", raw or "", re.IGNORECASE)
        parts["html"] = raw[opened.start() :].strip() if opened else ""
    if not re.search(r"<\w+[^>]*>", parts["html"]):
        raise DynamicUIError("липсва кодът на приложението", WEB_APP_SHAPE)
    return dict(parts)


def _title_in(spec: dict[str, Any]) -> str:
    found = _TITLE.search(str(spec.get("html") or ""))
    return found[1].strip() if found else ""
