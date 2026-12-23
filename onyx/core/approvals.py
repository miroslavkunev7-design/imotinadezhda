"""An action that waits for the person, and what became of it, in plain words for whoever has to decide."""

from __future__ import annotations

from pathlib import PurePath
from typing import Any

from core.connector_base import ACTION_NAMES, ConnectorError
from core.connectors import ConnectorStore, name_of
from core.permissions import tool_label
from core.plugins import PluginStore
from core.when import shown

SHOWN = 1500
# Как се казват нещата в едно писмо, среща или бележка. „id“ е за програмата и човекът не го вижда.
_FIELDS = {
    "to": "До", "cc": "Копие", "title": "Заглавие", "subject": "Тема", "text": "Текст", "body": "Текст", "content": "Текст",
    "start": "Начало", "end": "Край", "location": "Място", "attendees": "Гости", "channel": "Канал", "file": "Файл", "query": "Търсене", "state": "Състояние",
}  # fmt: skip
_PLUGIN_ACTIONS = {"install": "Добавяне на разширение", "uninstall": "Махане на разширение", "enable": "Включване на разширение", "disable": "Изключване на разширение", "list": "Списък с разширения"}
_SYNC_ACTIONS = {
    "run": "Синхронизация", "sync": "Синхронизация", "preview": "Преглед на синхронизация", "put_local": "Бележка", "configure": "Настройка на синхронизация",
    "resolve": "Избор на версия", "status": "Състояние на синхронизацията", "history": "История на синхронизацията", "conflicts": "Разминавания",
}  # fmt: skip
_RESULT = {
    "valid": "Вярно", "note": "Бележка", "iban": "IBAN", "bank": "Банка", "kind": "Вид", "born": "Роден на", "sex": "Пол",
    "costs_eur": "Разходи в евро", "total_eur": "Общо в евро", "base_eur": "Смятано върху, в евро",
    "found": "Намерени", "rows": "Редове", "prices": "Цени", "column": "Колона", "lowest": "Най-ниска", "average": "Средна", "highest": "Най-висока",
}  # fmt: skip


def card(row: dict[str, Any], plugins: PluginStore, connectors: ConnectorStore) -> dict[str, Any]:
    """What exactly will happen: the name of the action, and its content under Bulgarian names. Only for the three roads outside."""
    tool, args = str(row.get("tool_name") or ""), row.get("arguments") or {}
    agent = str(row["agent_id"]) if row.get("agent_id") else None
    inner = args.get("arguments") if isinstance(args.get("arguments"), dict) else {}
    action = str(args.get("action") or "").strip().lower()
    if tool == "manage_plugins":
        return _plugin_card(plugins, agent, str(args.get("plugin_id") or ""), action, str(args.get("tool") or ""), inner)
    if tool == "connector_action":
        given = {**{name: value for name, value in args.items() if name not in {"provider", "action", "arguments"}}, **inner}
        return {"title": f"{_service(connectors, agent, args.get('provider'))}: {ACTION_NAMES.get(action or 'list', 'действие')}", "details": _details(given)}
    if tool == "sync_data":
        service = f": {_service(connectors, agent, args.get('provider'))}" if args.get("provider") else ""
        return {"title": f"{_SYNC_ACTIONS.get(action, 'Синхронизация')}{service}", "details": _details(args)}
    return {}


def _plugin_card(plugins: PluginStore, agent: str | None, plugin_id: str, action: str, name: str, given: dict[str, Any]) -> dict[str, Any]:
    known = [*plugins.list_plugins(agent), *plugins.catalog()]
    plugin = next((item for item in known if item["id"] == plugin_id), None)
    called = plugin["name"] if plugin else "непознато разширение"
    if action != "call":
        return {"title": f"{_PLUGIN_ACTIONS.get(action, 'Разширения')}: „{called}“", "details": []}
    tool = next((item for item in (plugin or {}).get("tools", []) if item["name"] == name), {})
    fields = tool.get("parameters") or {}
    details = [{"label": _capital(str(fields.get(key, {}).get("label") or fields.get(key, {}).get("description") or key)), "text": readable(value)} for key, value in given.items()]
    return {"title": f"{called}: {str(tool.get('label') or 'действие').lower()}", "details": details}


def _service(connectors: ConnectorStore, agent: str | None, provider: Any) -> str:
    try:
        return name_of(connectors.choose(agent, str(provider or "")))
    except ConnectorError:
        return "Свързано приложение"


def _details(given: dict[str, Any]) -> list[dict[str, str]]:
    return [
        {"label": _FIELDS[name], "text": shown(value) if name in {"start", "end"} else readable(value)}
        for name, value in given.items()
        if name in _FIELDS and value not in (None, "", [])
    ]


def outcome_text(tool: str, result: dict[str, Any]) -> str:
    """Said from the result only: „готово“ stands here when the action answered that it is done."""
    if not result.get("ok"):
        return f"„{tool_label(tool)}“ не стана: {result.get('error') or 'няма обяснение защо'}."
    payload = result.get("result") if isinstance(result.get("result"), dict) else {}
    # Външното приложение връща своя отговор един слой по-навътре.
    inner = payload.get("result") if isinstance(payload.get("result"), dict) else payload
    if tool == "manage_plugins" and payload.get("plugin") and payload.get("tool"):
        return _cut(f"{payload['plugin']}, {str(payload['tool']).lower()}:\n{readable(payload.get('result'))}")
    if tool == "connector_action" and not inner.get("done"):
        return _cut(f"{payload.get('service') or tool_label(tool)}:\n{_items(inner)}")
    # Какво е отговорил сайтът след изпратена форма е по-важно от това, че бутонът е натиснат.
    if tool in {"sync_data", "browser_task"} and inner.get("message"):
        return str(inner["message"])
    done = str(inner.get("done") or "").strip()
    text = f"{_capital(done)}" if done else f"Готово: {tool_label(tool).lower()}"
    if name := inner.get("title") or PurePath(str(inner.get("filename") or inner.get("path") or "")).name:
        text += f": „{name}“"
    if inner.get("to"):
        text += f", до {inner['to']}"
    if inner.get("when"):
        text += f", {inner['when']}"
    text += "."
    if inner.get("warning"):
        text += f" {inner['warning']}."
    if inner.get("refused"):
        text += f" Не е прието за: {', '.join(map(str, inner['refused']))}."
    return f"{text}\n{inner['url']}" if str(inner.get("url") or "").startswith("http") else text


def denied_text(tool: str) -> str:
    return f"„{tool_label(tool)}“ е отказано и не е направено нищо."


def _items(found: dict[str, Any]) -> str:
    """Letters, meetings and tasks as short lines."""
    rows = found.get("items") if isinstance(found.get("items"), list) else [found["item"]] if isinstance(found.get("item"), dict) else None
    if rows is None:
        return readable({name: value for name, value in found.items() if name != "ok"})
    lines = []
    for row in rows[:20]:
        when = shown(row.get("start") or row.get("updated_at") or "")
        text = " ".join(str(row.get("body") or "").split())[: 160 if len(rows) > 1 else SHOWN]
        lines.append("• " + " · ".join(part for part in (str(row.get("title") or ""), when, str(row.get("from") or ""), text) if part))
    return "\n".join(lines) or "Няма нищо."


def readable(value: Any, depth: int = 0) -> str:
    """Any answer as lines a person reads: names with values, no braces."""
    if value is None or value == "" or value == [] or value == {}:
        return "няма"
    if isinstance(value, bool):
        return "да" if value else "не"
    if isinstance(value, (int, float)):
        whole = float(value).is_integer()
        return (f"{int(value):,}" if whole else f"{value:,.2f}").replace(",", " ").replace(".", ",")
    pad = "  " * depth
    if isinstance(value, list):
        return "\n".join(f"{pad}• {readable(item, depth + 1).strip()}" for item in value)
    if not isinstance(value, dict):
        return str(value)
    lines = []
    for name, item in value.items():
        nested = isinstance(item, (dict, list)) and bool(item)
        text = readable(item, depth + 1 if nested else depth)
        label = "" if name in {"message", "text", "result"} else _RESULT.get(name) or str(name).replace("_", " ")
        lines.append(f"{pad}{label}:{chr(10) if nested else ' '}{text}" if label else f"{pad}{text}")
    return "\n".join(lines)


def _capital(text: str) -> str:
    return text[:1].upper() + text[1:]


def _cut(text: str) -> str:
    return text if len(text) <= SHOWN else f"{text[:SHOWN].rstrip()}…"
