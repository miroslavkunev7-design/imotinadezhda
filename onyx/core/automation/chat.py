"""Routines from the conversation: the agent creates, finds, changes and runs them, and says exactly what was scheduled."""

from __future__ import annotations

from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

from core.automation.nl_compiler import compile_nl_routine
from core.automation.triggers import DAYS, TIMEZONE, UNCLEAR, describe_schedule

NOT_FOUND = "такава рутина няма"
LAST_CHARS = 600
# Без това графикът на готова рутина не е казан и не бива да се предполага.
NEEDED = {"interval": ("seconds", "days", "weeks", "months"), "cron": ("cron",), "once": ("at",)}


def create_routine(store: Any, engine: Any | None, args: dict[str, Any], agent_id: str | None) -> dict[str, Any]:
    """A new routine from a sentence or from a ready description. A time that is not said is asked for, never guessed."""
    given = args.get("routine")
    text = str(args.get("text") or "").strip()
    if isinstance(given, dict) and given.get("trigger_type") and _has_schedule(given):
        routine = given
    else:
        # Моделът понякога слага тук изречението или измислено име, а не готова рутина.
        ready = given if isinstance(given, dict) else {}
        said = text or (given if isinstance(given, str) and " " in given else "") or _words(ready)
        routine = compile_nl_routine(said)
        routine |= {key: ready[key] for key in ("name", "prompt_template", "prompt", "enabled") if ready.get(key) not in (None, "")}
    created = store.create_automation({**routine, "agent_id": agent_id})
    if engine is not None and created.get("enabled"):
        engine.schedule(created)
    row = _view(engine, created)
    return {**row, "tell": _scheduled(row)} if created.get("enabled") else row


async def manage_routine(store: Any, engine: Any | None, runner: Any | None, args: dict[str, Any], agent_id: str | None) -> dict[str, Any]:
    action = str(args.get("action") or "list").strip().lower()
    if action == "list":
        return {"automations": [_short(store, engine, row) for row in store.list_automations(agent_id)]}
    automation = _find(store, args, agent_id)
    automation_id, name = str(automation["id"]), str(automation.get("name") or "")
    if action == "run":
        if engine is None and runner is None:
            raise RuntimeError("рутините не работят в момента")
        run = engine.run_soon(automation_id, "tool") if engine is not None else await runner.run(automation_id, trigger_source="tool")
        return {"run_id": str(run.get("id") or ""), "name": name, "status": run.get("status"), "tell": f"Пуснах „{name}“. Резултатът идва в известията."}
    if action == "delete":
        if engine is not None:
            engine.unschedule(automation_id)
        return {"deleted": store.delete_automation(automation_id), "name": name}
    patch: dict[str, Any]
    if action == "update":
        patch = read_again(automation, str(args.get("text") or ""))
    elif action in {"pause", "resume"}:
        patch = {"enabled": action == "resume"}
    else:
        raise RuntimeError("за рутина мога: преглед, пускане, спиране, включване, промяна и изтриване")
    updated = store.update_automation(automation_id, patch) or automation
    if engine is not None:
        (engine.schedule if updated.get("enabled") else engine.unschedule)(updated if updated.get("enabled") else automation_id)
    row = _view(engine, updated)
    return {**row, "tell": _scheduled(row)} if action in {"update", "resume"} and updated.get("enabled") else row


def read_again(automation: dict[str, Any], text: str) -> dict[str, Any]:
    """The hour and the task from a new sentence. A name chosen by the person stays."""
    compiled = compile_nl_routine(text)
    patch = {key: compiled[key] for key in ("description", "prompt_template", "trigger_type", "trigger_config")}
    from_words = str(automation.get("name") or "") == str(automation.get("description") or "")[:80]
    if automation.get("trigger_type") == "once":
        # Еднократната се спира сама, щом мине. Нов час значи, че пак се чака.
        patch["enabled"] = True
    return patch | ({"name": compiled["name"]} if from_words else {})


def _has_schedule(routine: dict[str, Any]) -> bool:
    kind, config = str(routine["trigger_type"]), routine.get("trigger_config")
    if kind not in NEEDED:
        return True
    return isinstance(config, dict) and any(config.get(key) for key in NEEDED[kind])


def _words(routine: dict[str, Any]) -> str:
    """What is said in a routine without a schedule: perhaps the hour stands in its name or in its task."""
    for key in ("schedule", "description", "prompt_template", "prompt", "name"):
        if text := str(routine.get(key) or "").strip():
            try:
                compile_nl_routine(text)
            except ValueError:
                continue
            return text
    raise ValueError(UNCLEAR)


def _find(store: Any, args: dict[str, Any], agent_id: str | None) -> dict[str, Any]:
    """The routine by number, address or name, always among those of this agent."""
    own = store.list_automations(agent_id)
    wanted = [str(args.get(key) or "").strip().lower() for key in ("id", "slug", "name")]
    for value in filter(None, wanted):
        for key in ("id", "webhook_slug", "name"):
            if match := next((row for row in own if str(row.get(key) or "").lower() == value), None):
                return match
        close = [row for row in own if value in str(row.get("name") or "").lower()]
        if len(close) == 1:
            return close[0]
        if close:
            raise RuntimeError(f"има няколко такива рутини: {_names(close)}. Коя точно?")
    if not own:
        raise RuntimeError(f"{NOT_FOUND}: този агент няма нито една")
    raise RuntimeError(f"{NOT_FOUND}. Има: {_names(own)}")


def _names(rows: list[dict[str, Any]]) -> str:
    return ", ".join(f"„{row.get('name')}“" for row in rows[:8])


def _view(engine: Any | None, automation: dict[str, Any]) -> dict[str, Any]:
    if engine is not None and hasattr(engine, "view"):
        return engine.view(automation)
    return {key: value for key, value in automation.items() if key != "webhook_secret"} | {"schedule": describe_schedule(automation)}


def _short(store: Any, engine: Any | None, automation: dict[str, Any]) -> dict[str, Any]:
    row = _view(engine, automation)
    short = {key: row.get(key) for key in ("id", "name", "enabled", "schedule", "next_run_at", "trigger_type", "webhook_slug")}
    if last := next(iter(store.list_runs(str(automation["id"]), limit=1)), None):
        short["last_run"] = last_run(last)
    return short


def last_run(run: dict[str, Any]) -> dict[str, Any]:
    text = " ".join(str(run.get("output") or run.get("error") or "").split())
    said = f"{text[:LAST_CHARS]} … (само началото от {len(text)} знака)" if len(text) > LAST_CHARS else text
    return {"status": run.get("status"), "at": run.get("finished_at") or run.get("started_at"), "result": said}


def _scheduled(row: dict[str, Any]) -> str:
    """One line for the person: what was understood, so a wrong hour is seen now and not tomorrow."""
    line = f"**Насрочено:** {str(row['schedule']).rstrip('.')}."
    if row.get("trigger_type") == "webhook":
        return f"{line} Адресът и ключът за нея са в „Автоматизации“."
    if row.get("trigger_type") in {"cron", "interval"} and (moment := row.get("next_run_at")):
        return f"{line} Следващо пускане: {moment_words(moment)}"
    return line


def moment_words(value: datetime | str) -> str:
    moment = (datetime.fromisoformat(value) if isinstance(value, str) else value).astimezone(ZoneInfo(TIMEZONE))
    return f"{DAYS[(moment.weekday() + 1) % 7]}, {moment:%d.%m.%Y} г. в {moment.hour}:{moment.minute:02d} ч."
