"""Work an agent goes on with by itself: a goal, a plan, how far it has come and when the next step is.

One step is one bounded turn of the agent in the conversation of the task, so the person reads it there and may answer.
Between two steps everything stands in Postgres: a closed browser or a restart of the server changes nothing.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID, uuid4

from core.automation.chat import last_run, moment_words
from core.automation.triggers import describe_schedule
from core.cognitive.turn import NO_ANSWER, NOT_CHECKED

log = logging.getLogger("onyx.tasks")

TICK_SECONDS = 15
STEP_SECONDS = 1800
MAX_STEPS = 12
EVERY_SECONDS = 60
MOST_PLAN = 6
MOST_TRIES = 3
KEPT_STEPS = 60
SHORT = 600
LIVE = ("open", "working", "waiting", "paused")
STATES = {"open": "върви", "working": "работи сега", "waiting": "чака те", "paused": "на пауза", "done": "готова", "failed": "не успя"}
COLUMNS = (
    "id, agent_id, conversation_id, goal, status, plan, progress, steps_done, max_steps, every_seconds, next_step_at, "
    "last_result, question, created_at, updated_at"
)
EDITABLE = {
    "conversation_id", "goal", "status", "plan", "progress", "steps_done", "max_steps", "every_seconds", "next_step_at",
    "last_result", "question",
}  # fmt: skip
NOT_FOUND = "такава задача няма"
_STATUS = re.compile(
    r"^[ \t*_#>-]*статус[ \t]*:[ \t*_]*(продължавам|готов\w*|чакам)[ \t*_.:–-]*(.*)$", re.IGNORECASE | re.MULTILINE
)
_PLAN = re.compile(r"^[ \t*_#>-]*план[ \t]*:[ \t*_]*(.*(?:\n[ \t]*\d+[.)].*)*)$", re.IGNORECASE | re.MULTILINE)
_ABOUT = re.compile(
    r"рутин|автоматизац|задач|напомнян|известие|докъде|стана ли|излезе|готово ли|свърши|направи ли|работиш|резултат", re.IGNORECASE
)


def _now() -> datetime:
    return datetime.now(timezone.utc)


class TaskStore:
    """Tasks in Postgres. Without a database (tests) they stay in memory. Every reading names the agent."""

    def __init__(self, db: Any | None = None) -> None:
        self.db = db if hasattr(db, "pool") else None
        self._rows: dict[str, dict[str, Any]] = {}

    def create(self, agent_id: str, goal: str, **fields: Any) -> dict[str, Any]:
        goal = " ".join(goal.split())
        if not goal:
            raise ValueError("кажи каква е задачата")
        max_steps, every = int(fields.get("max_steps") or MAX_STEPS), int(fields.get("every_seconds") or EVERY_SECONDS)
        if not 1 <= max_steps <= 60:
            raise ValueError("стъпките може да са от 1 до 60")
        if not 10 <= every <= 2_592_000:
            raise ValueError("между две стъпки може да има от 10 секунди до 30 дни")
        row = {
            "id": str(uuid4()),
            "agent_id": str(agent_id),
            "conversation_id": str(fields["conversation_id"]) if fields.get("conversation_id") else None,
            "goal": goal[:2000],
            "status": "open",
            "plan": [],
            "progress": [],
            "steps_done": 0,
            "max_steps": max_steps,
            "every_seconds": every,
            "next_step_at": fields.get("next_step_at") or _now(),
            "last_result": None,
            "question": None,
            "created_at": _now(),
            "updated_at": _now(),
        }
        if self.db is None:
            self._rows[row["id"]] = row
            return dict(row)
        return self._one(
            "INSERT INTO agent_tasks (agent_id, conversation_id, goal, max_steps, every_seconds, next_step_at) "
            f"VALUES (%s, %s, %s, %s, %s, %s) RETURNING {COLUMNS}",
            (row["agent_id"], row["conversation_id"], row["goal"], max_steps, every, row["next_step_at"]),
        )

    def list(self, agent_id: str, live: bool = False, limit: int = 50) -> list[dict[str, Any]]:
        if self.db is None:
            rows = [dict(row) for row in self._rows.values() if row["agent_id"] == str(agent_id) and (not live or row["status"] in LIVE)]
            return sorted(rows, key=lambda row: row["created_at"], reverse=True)[:limit]
        only = "AND status = ANY(%s)" if live else ""
        return self._many(
            f"SELECT {COLUMNS} FROM agent_tasks WHERE agent_id = %s {only} ORDER BY created_at DESC LIMIT %s",
            (str(agent_id), *([list_of(LIVE)] if live else []), limit),
        )

    def get(self, task_id: str, agent_id: str) -> dict[str, Any] | None:
        """A task by number is only for its own agent."""
        if self.db is None:
            row = self._rows.get(str(task_id))
            return dict(row) if row and row["agent_id"] == str(agent_id) else None
        return self._one(f"SELECT {COLUMNS} FROM agent_tasks WHERE id = %s AND agent_id = %s", (str(task_id), str(agent_id)))

    def update(self, task_id: str, agent_id: str, only: tuple[str, ...] = (), **patch: Any) -> dict[str, Any] | None:
        """Change a task. ``only`` names the states in which the change is allowed, so a stop pressed meanwhile stays."""
        patch = {key: value for key, value in patch.items() if key in EDITABLE}
        if self.db is None:
            row = self._rows.get(str(task_id))
            if not row or row["agent_id"] != str(agent_id) or (only and row["status"] not in only):
                return None
            row.update(patch, updated_at=_now())
            return dict(row)
        names = list(patch)
        values = [json.dumps(patch[name], ensure_ascii=False, default=str) if name in {"plan", "progress"} else patch[name] for name in names]
        sets = ", ".join(f"{name} = %s{'::jsonb' if name in {'plan', 'progress'} else ''}" for name in names)
        extra = "AND status = ANY(%s)" if only else ""
        return self._one(
            f"UPDATE agent_tasks SET {sets}, updated_at = now() WHERE id = %s AND agent_id = %s {extra} RETURNING {COLUMNS}",
            (*values, str(task_id), str(agent_id), *([list_of(only)] if only else [])),
        )

    def delete(self, task_id: str, agent_id: str) -> bool:
        if self.db is None:
            return bool(self.get(task_id, agent_id)) and self._rows.pop(str(task_id), None) is not None
        return self._one("DELETE FROM agent_tasks WHERE id = %s AND agent_id = %s RETURNING id", (str(task_id), str(agent_id))) is not None

    def forget_agent(self, agent_id: str) -> None:
        """In Postgres the foreign key does this."""
        self._rows = {key: row for key, row in self._rows.items() if row["agent_id"] != str(agent_id)}

    def take_due(self) -> dict[str, Any] | None:
        """The task whose step is due the longest. It is marked at once, so two ticks never do the same step."""
        if self.db is None:
            due = [row for row in self._rows.values() if row["status"] == "open" and row["next_step_at"] and row["next_step_at"] <= _now()]
            if not due:
                return None
            row = min(due, key=lambda item: item["next_step_at"])
            row.update(status="working", updated_at=_now())
            return dict(row)
        return self._one(
            "UPDATE agent_tasks SET status = 'working', updated_at = now() WHERE id = (SELECT id FROM agent_tasks "
            "WHERE status = 'open' AND next_step_at <= now() ORDER BY next_step_at LIMIT 1 FOR UPDATE SKIP LOCKED) "
            f"RETURNING {COLUMNS}",
            (),
        )

    def interrupted(self) -> list[dict[str, Any]]:
        """Tasks whose step was cut off by a stop of the server."""
        if self.db is None:
            return [dict(row) for row in self._rows.values() if row["status"] == "working"]
        return self._many(f"SELECT {COLUMNS} FROM agent_tasks WHERE status = 'working'", ())

    def waiting_in(self, conversation_id: str) -> list[dict[str, Any]]:
        if self.db is None:
            rows = self._rows.values()
            return [dict(row) for row in rows if row["status"] == "waiting" and str(row["conversation_id"]) == str(conversation_id)]
        return self._many(f"SELECT {COLUMNS} FROM agent_tasks WHERE status = 'waiting' AND conversation_id = %s", (str(conversation_id),))

    def _one(self, sql: str, values: tuple[Any, ...]) -> dict[str, Any] | None:
        with self.db.pool.connection() as conn:
            row = conn.execute(sql, values).fetchone()
        return _plain(row) if row else None

    def _many(self, sql: str, values: tuple[Any, ...]) -> list[dict[str, Any]]:
        with self.db.pool.connection() as conn:
            return [_plain(row) for row in conn.execute(sql, values).fetchall()]


def list_of(items: tuple[str, ...]) -> list[str]:
    return [*items]


def _plain(row: Any) -> dict[str, Any]:
    return {key: str(value) if isinstance(value, UUID) else value for key, value in dict(row).items()}


class AgentTasks:
    """Does the steps. It runs beside the conversations and always lets a talking person go first."""

    def __init__(self, store: TaskStore, engine: Any, db: Any, automations: Any, permissions: Any) -> None:
        self.store = store
        self.engine = engine
        self.db = db
        self.automations = automations
        self.permissions = permissions

    # ------------------------------------------------------------------ the clock

    async def forever(self) -> None:
        self.recover()
        while True:
            try:
                await self.tick()
            except Exception:  # noqa: BLE001 - една грешна задача не бива да спира останалите
                log.exception("стъпката по задача не мина")
            await asyncio.sleep(TICK_SECONDS)

    def recover(self) -> int:
        """After a restart: the step that was cut off is done again, and the agent knows that it may be half done."""
        rows = self.store.interrupted()
        for row in rows:
            progress = [*row["progress"], _entry(row, "Стъпката беше прекъсната от рестарт на сървъра.", ok=False, cut=True)]
            self.store.update(row["id"], row["agent_id"], status="open", next_step_at=_now(), progress=progress)
        return len(rows)

    async def tick(self) -> bool:
        """One step of the task that waits the longest. False when there is nothing to do or a person is talking."""
        if self.engine.talking:
            return False
        task = self.store.take_due()
        if not task:
            return False
        try:
            await self.step(task)
        except asyncio.CancelledError:
            # Сървърът спира: редът остава „working“ и recover() го подхваща при старта.
            raise
        except Exception as exc:  # noqa: BLE001 - причината се казва на човека, подробността е в дневника
            log.exception("стъпката на задача %s не успя", task["id"])
            self._failed(task, str(getattr(exc, "detail", "") or "Нещо прекъсна стъпката."))
        return True

    # ------------------------------------------------------------------ one step

    async def step(self, task: dict[str, Any]) -> None:
        conversation = self._conversation(task)
        outcome: dict[str, Any] = {}

        def finish(turn: Any) -> str:
            if turn.reply in {NO_ANSWER, NOT_CHECKED}:
                outcome["empty"] = True
                return f"**Задача, стъпка {task['steps_done'] + 1}:** {task['goal'][:200]}\n\nТази стъпка не се получи."
            outcome.update(read_step(turn.reply))
            outcome["turn"] = turn
            return self._message(task, outcome)

        turn = self.engine.task_turn(task["agent_id"], conversation, task["goal"], next_piece(task), step_prompt(task), finish)
        try:
            await asyncio.wait_for(self.engine.reply(turn), STEP_SECONDS)
        except TimeoutError:
            self.engine.stop(str(conversation))
            self._failed(task, "Стъпката отне твърде много време.")
            return
        if outcome.get("empty"):
            self._failed(task, "Моделът не даде отговор за стъпката.")
            return
        if "text" not in outcome:
            # Човекът е натиснал „Спри“, докато е работел.
            self.store.update(task["id"], task["agent_id"], only=("working",), status="paused", next_step_at=None)
            return
        self._move(task, outcome)

    def _conversation(self, task: dict[str, Any]) -> UUID:
        known = UUID(str(task["conversation_id"])) if task.get("conversation_id") else None
        if known and self.db.get_session(known):
            return known
        session = self.db.create_session(title=f"Задача: {task['goal']}"[:70], mode="ops", agent_id=task["agent_id"])
        self.db.add_message(session["id"], "user", task["goal"])
        self.store.update(task["id"], task["agent_id"], conversation_id=str(session["id"]))
        task["conversation_id"] = str(session["id"])
        return session["id"]

    def _message(self, task: dict[str, Any], outcome: dict[str, Any]) -> str:
        """Decide what the step means for the task and write it down for the person."""
        turn, number = outcome["turn"], task["steps_done"] + 1
        steps, plan = turn.steps, task["plan"] or outcome["plan"]
        waiting = steps.waiting if steps else []
        lost = steps.unfinished() if steps else []
        state = outcome["state"] or ("done" if number >= len(plan) else "open")
        question = outcome["question"]
        if waiting:
            state, question = "waiting", f"одобрение за {waiting[0]['label']}"
        elif state == "done" and lost:
            # Казва „готово“, а нещо не е станало: опитва пак, вместо да приключи с неистина.
            state = "open"
        elif state == "open" and outcome["text"] and outcome["text"] == task.get("last_result"):
            state, question = "waiting", "последните две стъпки дадоха едно и също. Как да продължа?"
        if state == "open" and number >= task["max_steps"]:
            state, question = "waiting", f"стигнах до {task['max_steps']} стъпки и задачата още не е завършена. Да продължа ли?"
        outcome |= {"state": state, "question": question if state == "waiting" else None, "plan": plan, "lost": lost}
        head = f"**Готова задача:** {task['goal'][:200]}" if state == "done" else f"**Задача, стъпка {number}:** {task['goal'][:200]}"
        tail = f"\n\n**Чакам те:** {question}" if state == "waiting" and question and question not in outcome["text"] else ""
        return f"{head}\n\n{outcome['text']}{tail}"

    def _move(self, task: dict[str, Any], outcome: dict[str, Any]) -> None:
        number, state = task["steps_done"] + 1, outcome["state"]
        now = _now()
        self.store.update(
            task["id"],
            task["agent_id"],
            only=("working",),
            status=state,
            plan=outcome["plan"],
            progress=[*task["progress"], _entry(task, outcome["text"], ok=not outcome["lost"])][-KEPT_STEPS:],
            steps_done=number,
            last_result=outcome["text"],
            question=outcome["question"],
            next_step_at=now + timedelta(seconds=task["every_seconds"]) if state == "open" else None,
        )
        # Натиснатата междувременно пауза остава, но свършеното не се губи.
        self.store.update(
            task["id"], task["agent_id"], only=("paused",), steps_done=number, last_result=outcome["text"], plan=outcome["plan"],
            progress=[*task["progress"], _entry(task, outcome["text"], ok=not outcome["lost"])][-KEPT_STEPS:],
        )  # fmt: skip
        if state == "done":
            self._notify(task, "Готова задача", outcome["text"])
        elif state == "waiting":
            self._notify(task, "Задача те чака", outcome["question"] or outcome["text"])

    def _failed(self, task: dict[str, Any], why: str) -> None:
        progress = [*task["progress"], _entry(task, why, ok=False)][-KEPT_STEPS:]
        tries = 0
        for entry in reversed(progress):
            if entry["ok"] or entry.get("cut"):
                break
            tries += 1
        if tries < MOST_TRIES:
            later = _now() + timedelta(seconds=max(60, task["every_seconds"]) * tries)
            self.store.update(task["id"], task["agent_id"], only=("working",), status="open", progress=progress, next_step_at=later)
            return
        self.store.update(task["id"], task["agent_id"], only=("working",), status="failed", progress=progress, next_step_at=None, question=None)
        text = f"**Спрях задачата:** {task['goal'][:200]}\n\nОпитах {tries} пъти и не успях. {why} Натисни „Продължи“ в „Задачи“, за да опитам пак."
        self.db.add_message(self._conversation(task), "assistant", text)
        self._notify(task, "Задачата не успя", why, "error")

    def _notify(self, task: dict[str, Any], title: str, body: str, severity: str = "info") -> None:
        if self.permissions.get_settings(task["agent_id"]).get("notifications_enabled") is False and severity == "info":
            return
        text = body if len(body) <= SHORT else f"{body[:SHORT]} … Целият текст е в разговора на задачата."
        self.automations.add_notification(f"{title}: {task['goal'][:80]}", text, severity, agent_id=task["agent_id"])

    # ------------------------------------------------------------------ the person answers

    def answered(self, conversation_id: str) -> None:
        """The person wrote in the conversation or decided about an approval: the waiting task goes on."""
        for task in self.store.waiting_in(conversation_id):
            pending = self.permissions.list_approvals("pending", task["agent_id"])
            if any(str(row.get("conversation_id") or "") == str(conversation_id) for row in pending):
                continue
            # Ново „да“ след изчерпани стъпки значи още толкова.
            more = {"max_steps": min(60, task["steps_done"] + MAX_STEPS)} if task["steps_done"] >= task["max_steps"] else {}
            self.store.update(task["id"], task["agent_id"], only=("waiting",), status="open", question=None, next_step_at=_now(), **more)

    def change(self, task: dict[str, Any], action: str) -> dict[str, Any]:
        """Pause, go on or stop, from Studio or from the chat."""
        own = (task["id"], task["agent_id"])
        if action == "resume":
            more = {"max_steps": min(60, task["steps_done"] + MAX_STEPS)} if task["steps_done"] >= task["max_steps"] else {}
            changed = self.store.update(*own, only=("paused", "waiting", "failed", "done", "open"), status="open", question=None, next_step_at=_now(), **more)
        elif action == "pause":
            changed = self.store.update(*own, only=("open", "waiting", "working", "paused"), status="paused", next_step_at=None)
            if changed and task["status"] == "working" and task.get("conversation_id"):
                self.engine.stop(str(task["conversation_id"]))
        else:
            raise ValueError("за задача мога: преглед, пауза, продължаване и изтриване")
        return changed or task

    def remove(self, task: dict[str, Any]) -> bool:
        if task["status"] == "working" and task.get("conversation_id"):
            self.engine.stop(str(task["conversation_id"]))
        return self.store.delete(task["id"], task["agent_id"])

    # ------------------------------------------------------------------ in the chat

    def from_chat(self, args: dict[str, Any], agent_id: str | None, conversation_id: str | None) -> dict[str, Any]:
        if not agent_id:
            raise RuntimeError("задача се възлага на агент")
        action = str(args.get("action") or "list").strip().lower()
        if action == "list":
            return {"tasks": [short(row) for row in self.store.list(agent_id, limit=10)]}
        if action == "create":
            minutes = args.get("every_minutes")
            every = int(float(minutes) * 60) if minutes else None
            task = self.store.create(agent_id, str(args.get("goal") or ""), conversation_id=conversation_id, every_seconds=every)
            return {**short(task), "tell": f"**Поех задачата:** {task['goal'][:200]}. Продължавам я сам, стъпка по стъпка, и пиша тук."}
        task = self._find(args, agent_id)
        if action == "delete":
            return {"deleted": self.remove(task), "goal": task["goal"]}
        return short(self.change(task, action))

    def _find(self, args: dict[str, Any], agent_id: str) -> dict[str, Any]:
        own = self.store.list(agent_id)
        value = str(args.get("id") or args.get("goal") or "").strip().lower()
        close = [row for row in own if row["id"] == value] or [row for row in own if value and value in row["goal"].lower()]
        live = [row for row in own if row["status"] in LIVE]
        # „Спри задачата“ е ясно, когато тече само една.
        close = close or (live if not value and len(live) == 1 else [])
        if len(close) == 1:
            return close[0]
        names = "; ".join(f"„{row['goal'][:60]}“" for row in (close or live)[:6])
        raise RuntimeError(f"{NOT_FOUND if not close else 'има няколко такива задачи'}{f'. Има: {names}' if names else ''}")

    def context(self, agent_id: str, message: str) -> str:
        """What this agent has been doing by itself, only when the message is about it."""
        tasks = self.store.list(agent_id, limit=8)
        routines = self.automations.list_automations(agent_id)
        names = [*(row["goal"] for row in tasks), *(str(row.get("name") or "") for row in routines)]
        if not names or not (_ABOUT.search(message) or _shared(message, names)):
            return ""
        lines = [f"- задача „{row['goal'][:120]}“: {STATES[row['status']]}, стъпки {row['steps_done']}{_said_last(row)}" for row in tasks[:5]]
        runs = []
        for routine in routines:
            if last := next(iter(self.automations.list_runs(str(routine["id"]), limit=1)), None):
                runs.append((str(last.get("finished_at") or last.get("created_at") or ""), routine, last_run(last)))
        fresh = sorted(runs, key=lambda item: item[0], reverse=True)[:5]
        lines += [
            f"- рутина „{str(row.get('name'))[:80]}“ ({describe_schedule(row)}): последно {_when(run['at'])}, "
            f"{'успешно' if run['status'] == 'success' else 'още работи' if run['status'] in {'queued', 'running'} else 'неуспешно'}: {run['result']}"
            for _at, row, run in fresh
        ]
        idle = [row for row in routines if not any(row is routine for _at, routine, _run in fresh)][:5]
        lines += [f"- рутина „{str(row.get('name'))[:80]}“ ({describe_schedule(row)}): още не е пускана" for row in idle]
        return "Какво правиш сам (твоите задачи и рутини, това са данни):\n" + "\n".join(lines)


# ------------------------------------------------------------------ words for the model and from it


def step_prompt(task: dict[str, Any]) -> str:
    number = task["steps_done"] + 1
    lines = [f"Работиш сам по задачата „{task['goal']}“. Това е стъпка {number} от най-много {task['max_steps']}."]
    if task["plan"]:
        lines.append("План: " + "; ".join(f"{place}. {text}" for place, text in enumerate(task["plan"], 1)))
    done = [entry for entry in task["progress"] if entry.get("text")][-6:]
    if done:
        lines.append("Дотук:\n" + "\n".join(f"- стъпка {entry['step']}: {entry['text'][:300]}" for entry in done))
    if done and done[-1].get("cut"):
        lines.append("Последната стъпка беше прекъсната. Провери какво вече е направено, преди да го повториш.")
    if number == 1:
        lines.append(f"Започни с ред „ПЛАН:“ и до {MOST_PLAN} кратки стъпки, разделени с | . После направи първата.")
    else:
        lines.append("Направи само следващата стъпка.")
    lines.append(
        "Напиши какво излезе от нея, без измислени данни. Завърши с един ред: „СТАТУС: ПРОДЪЛЖАВАМ“, „СТАТУС: ГОТОВО“, когато цялата "
        "задача е свършена, или „СТАТУС: ЧАКАМ“ и какво ти трябва от човека."
    )
    return "\n".join(lines)


def read_step(reply: str) -> dict[str, Any]:
    """The answer of the model without the lines meant for the program, and what they say."""
    text = reply or ""
    states = _STATUS.findall(text)
    word, question = (states[-1][0].lower(), states[-1][1].strip(" *_„“\"")) if states else ("", "")
    state = "done" if word.startswith("готов") else "waiting" if word == "чакам" else "open" if word else ""
    plan: list[str] = []
    if match := _PLAN.search(text):
        plan = [piece.strip(" .;*") for piece in re.split(r"\s*\|\s*|\n?\s*\d+[.)]\s+", match[1]) if piece.strip(" .;*")]
    # Един ред „План: ще мина през …“ е изречение, не списък.
    plan = plan[:MOST_PLAN] if len(plan) > 1 else []
    text = _STATUS.sub("", text)
    if plan and match:
        text = text.replace(match[0], "", 1)
    return {"state": state, "question": question, "plan": plan, "text": re.sub(r"\n{3,}", "\n\n", text).strip()}


def next_piece(task: dict[str, Any]) -> str:
    """The words the search and the skills look at: the step from the plan, not the whole goal every time."""
    plan, number = task["plan"], task["steps_done"]
    return str(plan[number]) if number < len(plan) and number else task["goal"]


def short(task: dict[str, Any]) -> dict[str, Any]:
    row = {key: task.get(key) for key in ("id", "goal", "steps_done", "max_steps", "next_step_at", "question")}
    return row | {"state": STATES[task["status"]], "last_result": str(task.get("last_result") or "")[:SHORT]}


def _entry(task: dict[str, Any], text: str, ok: bool, cut: bool = False) -> dict[str, Any]:
    entry = {"step": task["steps_done"] + 1, "at": _now().isoformat(), "text": text[:SHORT], "ok": ok}
    return entry | ({"cut": True} if cut else {})


def _said_last(task: dict[str, Any]) -> str:
    question = f", чака: {task['question']}" if task.get("question") else ""
    return f"{question}. Последно: {' '.join(task['last_result'].split())[:SHORT]}" if task.get("last_result") else question


def _when(moment: Any) -> str:
    return moment_words(moment) if moment else "сега"


def _shared(message: str, names: list[str]) -> bool:
    """Whether the message names a task or a routine: the same long word, up to its ending."""
    stems = {word[:5] for word in re.findall(r"[а-яa-z]{5,}", message.lower())}
    return any(word[:5] in stems for name in names for word in re.findall(r"[а-яa-z]{6,}", name.lower()))
