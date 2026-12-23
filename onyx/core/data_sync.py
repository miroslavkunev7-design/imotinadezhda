"""#66 Two-way sync between the notes of an agent and one connected service.

Three texts are compared: ours, theirs and the one both had last time. Only the side that changed moves, and a conflict
is only when both did. What came from one service never goes to another, and a note goes out only where the owner sent it.
"""

from __future__ import annotations

import hashlib
import logging
import re
import threading
from collections import defaultdict
from collections.abc import Callable
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID

from core.connector_base import SYNC_LIMIT, BaseAdapter, Changes, ConnectorError
from core.connectors import ADAPTERS, ConnectorStore, name_of, provider_of
from core.integration_rows import IntegrationRows
from core.safety import check
from core.when import SOFIA, WhenError, parse_when, to_utc

log = logging.getLogger(__name__)
POLICIES = ("local_wins", "remote_wins", "newest_wins", "manual_review")
MIN_SECONDS = 60
KEPT_VERSIONS = 5
KEPT_DELETED = timedelta(days=30)
PLACES = ("start", "end", "location")


class SyncError(ValueError):
    pass


def content_hash(record: dict[str, Any]) -> str:
    """The same text and the same hour give the same hash, whatever spaces and time zone the service writes them with."""
    parts = ["".join(str(record.get(name) or "").split()) for name in ("title", "body")]
    if record.get("start"):
        parts += [_moment(record.get("start")), _moment(record.get("end")), "".join(str(record.get("location") or "").split())]
    return hashlib.sha256("\x1f".join(parts).encode()).hexdigest()


def _moment(value: Any) -> str:
    text = str(value or "")
    if len(text) == 10:
        # Цял ден: само дата, без час и без пояс.
        return text
    moment = to_utc(text)
    if moment and moment.astimezone(SOFIA).strftime("%H:%M:%S") == "00:00:00":
        return moment.astimezone(SOFIA).strftime("%Y-%m-%d")
    return moment.isoformat() if moment else ""


class SyncEngine:
    def __init__(
        self,
        connectors: ConnectorStore,
        rows: IntegrationRows,
        permissions: Any | None = None,
        notify: Callable[[str | None, str, str], None] | None = None,
        learn: Callable[[str | None, list[dict[str, Any]], list[str]], None] | None = None,
    ) -> None:
        self.connectors = connectors
        self.rows = rows
        self.permissions = permissions
        self.notify = notify or (lambda _agent, _title, _body: None)
        self.learn = learn or (lambda _agent, _changed, _gone: None)
        self.scheduler: Any = None
        self._locks: dict[tuple[str | None, str], threading.Lock] = defaultdict(threading.Lock)
        self._told: dict[tuple[str | None, str], str] = {}
        connectors.on_disconnect = self.stop

    # ------------------------------------------------------------------ the notes of the agent

    def put_local(
        self,
        agent_id: str | None,
        title: str,
        body: str,
        kind: str = "note",
        record_id: str | None = None,
        share_with: list[str] | None = None,
        **place: Any,
    ) -> dict[str, Any]:
        """A new note, or a new text of an old one. The last few texts are kept."""
        title = " ".join(str(title or "").split())[:300]
        if not title:
            raise SyncError("сложи заглавие на бележката")
        old = self._record(agent_id, record_id) if record_id else None
        kept = {**(old or {}).get("meta", {}), **_places(place, (old or {}).get("meta", {}))}
        values: dict[str, Any] = {"title": title, "body": str(body or "").strip(), "meta": {name: value for name, value in kept.items() if value != ""}}
        if share_with is not None:
            values["share_with"] = self._shares(agent_id, share_with, old)
        if old is None:
            row = self.rows.add("agent_sync_records", agent_id, kind=str(kind or "note")[:40], content_hash=content_hash({**values, **values["meta"]}), **values)
        else:
            row = self._write(agent_id, old, **values)
        return self._public(row)

    def _write(self, agent_id: str | None, old: dict[str, Any], updated_at: Any = None, **values: Any) -> dict[str, Any]:
        merged = {**old, **values}
        digest = content_hash({**merged, **merged["meta"]})
        if digest != old["content_hash"]:
            earlier = {"title": old["title"], "body": old["body"], "meta": old["meta"], "at": str(old["updated_at"])}
            values |= {"previous": [earlier, *old["previous"]][:KEPT_VERSIONS], "updated_at": to_utc(updated_at) or datetime.now(timezone.utc)}
        return self.rows.change("agent_sync_records", agent_id, {"id": str(old["id"])}, content_hash=digest, **values)[0]

    def _shares(self, agent_id: str | None, wanted: list[str], old: dict[str, Any] | None) -> list[str]:
        chosen = list(dict.fromkeys(provider_of(name) for name in wanted))
        if old and old["origin"] != "local" and chosen:
            raise SyncError(f"това дойде от {name_of(old['origin'])} и не може да се праща другаде")
        for provider in chosen:
            if not self._two_way(agent_id, provider):
                raise SyncError(f"в {name_of(provider)} синхронизацията само чете; там не може да се праща")
        return chosen

    def _two_way(self, agent_id: str | None, provider: str) -> bool:
        cls = ADAPTERS[provider]
        if isinstance(cls.two_way, bool):
            return cls.two_way
        row = self.rows.one("agent_connectors", agent_id, provider=provider)
        return not row or row["auth_type"] != "ics"

    def _record(self, agent_id: str | None, record_id: Any) -> dict[str, Any]:
        try:
            row = self.rows.one("agent_sync_records", agent_id, id=str(UUID(str(record_id))))
        except ValueError:
            row = None
        if not row or row["deleted_at"]:
            raise SyncError("няма такава бележка при този агент")
        return row

    def list_local(self, agent_id: str | None) -> list[dict[str, Any]]:
        return [self._public(row) for row in self.rows.find("agent_sync_records", agent_id, order="updated_at", deleted_at=None)]

    @staticmethod
    def _public(row: dict[str, Any]) -> dict[str, Any]:
        shown = ("id", "kind", "title", "body", "origin", "share_with", "updated_at")
        meta = {name: row["meta"].get(name) for name in (*PLACES, "url", "from") if row["meta"].get(name)}
        origin = row["origin"]
        return {**{name: row[name] for name in shown}, **meta, "origin_name": "тук" if origin == "local" else name_of(origin), "versions": len(row["previous"])}

    def share(self, agent_id: str | None, record_id: str, share_with: list[str]) -> dict[str, Any]:
        old = self._record(agent_id, record_id)
        return self._public(self._write(agent_id, old, share_with=self._shares(agent_id, share_with, old)))

    def restore(self, agent_id: str | None, record_id: str) -> dict[str, Any]:
        """Bring back the text from before the last change."""
        old = self._record(agent_id, record_id)
        if not old["previous"]:
            raise SyncError("няма по-стара версия")
        earlier = old["previous"][0]
        row = self._write(agent_id, old, title=earlier["title"], body=earlier["body"], meta=earlier["meta"])
        return self._public(row)

    def delete_local(self, agent_id: str | None, record_id: str) -> dict[str, Any]:
        """Out of our list. A record from the service stays there, and it is remembered so that it does not come back."""
        old = self._record(agent_id, record_id)
        if self.rows.find("agent_sync_links", agent_id, order="id", record_id=str(old["id"]), limit=1):
            self.rows.change("agent_sync_records", agent_id, {"id": str(old["id"])}, deleted_at=datetime.now(timezone.utc))
        else:
            self.rows.drop("agent_sync_records", agent_id, id=str(old["id"]))
        self.learn(agent_id, [], [str(old["id"])])
        return {"ok": True, "deleted": str(old["id"])}

    # ------------------------------------------------------------------ settings and history

    def state(self, agent_id: str | None, provider: str) -> dict[str, Any]:
        row = self.rows.one("agent_sync_state", agent_id, provider=provider, resource="default") or {}
        return {
            "provider": provider,
            "name": name_of(provider),
            "cursor": row.get("cursor"),
            "policy": row.get("policy") or "newest_wins",
            "schedule_seconds": row.get("schedule_seconds"),
            "last_sync_at": row.get("last_sync_at"),
            "two_way": self._two_way(agent_id, provider),
        }

    def configure(self, agent_id: str | None, provider: str, policy: str | None = None, schedule_seconds: int | None = None) -> dict[str, Any]:
        """None leaves the interval as it is, 0 stops it."""
        provider = provider_of(provider)
        if policy and policy not in POLICIES:
            raise SyncError("избери кой печели: по-новото, моето, отсрещното или да питам")
        values: dict[str, Any] = {"policy": policy} if policy else {}
        if schedule_seconds is not None:
            seconds = int(schedule_seconds)
            if seconds and seconds < MIN_SECONDS:
                raise SyncError("най-краткият интервал е една минута")
            if seconds and provider not in self.connectors.connected(agent_id):
                raise SyncError(f"{name_of(provider)} не е свързано с този агент")
            values["schedule_seconds"] = seconds or None
        self._keep_state(agent_id, provider, **values)
        if schedule_seconds is not None:
            self._schedule(agent_id, provider, int(schedule_seconds))
        return self.state(agent_id, provider)

    def _keep_state(self, agent_id: str | None, provider: str, **values: Any) -> None:
        self.rows.put("agent_sync_state", agent_id, provider=provider, resource="default", **{"policy": self.state(agent_id, provider)["policy"], **values})

    def history(self, agent_id: str | None, limit: int = 20) -> list[dict[str, Any]]:
        return [
            {**{name: row[name] for name in ("id", "provider", "dry_run", "policy", "created_at")}, "name": name_of(row["provider"]), "summary": row["summary_json"]}
            for row in self.rows.find("agent_sync_runs", agent_id, limit=limit)
        ]

    def conflicts(self, agent_id: str | None, status: str = "open") -> list[dict[str, Any]]:
        return [
            {
                **{name: row[name] for name in ("id", "provider", "record_id", "status", "created_at")},
                "name": name_of(row["provider"]),
                "local": row["local_json"],
                "remote": row["remote_json"],
            }
            for row in self.rows.find("agent_sync_conflicts", agent_id, status=status)
        ]

    def status(self, agent_id: str | None) -> dict[str, Any]:
        return {
            "ok": True,
            "local": self.list_local(agent_id),
            "states": [self.state(agent_id, provider) for provider in self.connectors.connected(agent_id)],
            "history": self.history(agent_id, 10),
            "conflicts": self.conflicts(agent_id),
        }

    # ------------------------------------------------------------------ one run

    @contextmanager
    def _alone(self, agent_id: str | None, provider: str) -> Any:
        lock = self._locks[(self.rows.owner(agent_id), provider)]
        if not lock.acquire(blocking=False):
            raise SyncError("тази синхронизация вече върви")
        try:
            yield
        finally:
            lock.release()

    def run(self, agent_id: str | None, provider: str, policy: str | None = None, dry_run: bool = False) -> dict[str, Any]:
        provider = provider_of(provider)
        provider = self.connectors.choose(agent_id, provider)
        policy = policy or self.state(agent_id, provider)["policy"]
        if policy not in POLICIES:
            raise SyncError("избери кой печели: по-новото, моето, отсрещното или да питам")
        with self._alone(agent_id, provider):
            try:
                summary = _Run(self, agent_id, provider, policy, dry_run).go()
            except ConnectorError as exc:
                raise SyncError(str(exc)) from exc
            row = self.rows.add("agent_sync_runs", agent_id, provider=provider, dry_run=dry_run, policy=policy, summary_json=summary)
        return {"ok": True, "run_id": row["id"], "provider": provider, "name": name_of(provider), **summary, "message": _said(summary, name_of(provider))}

    def resolve_conflict(self, agent_id: str | None, conflict_id: str, winner: str) -> dict[str, Any]:
        """The owner has read both texts and chosen one. It goes to the other side too."""
        if winner not in {"local", "remote"}:
            raise SyncError("избери моето или отсрещното")
        try:
            row = self.rows.one("agent_sync_conflicts", agent_id, id=str(UUID(str(conflict_id))), status="open")
        except ValueError:
            row = None
        if not row:
            raise SyncError("този конфликт вече е решен или го няма")
        provider = row["provider"]
        message = "Записано е отсрещното."
        with self._alone(agent_id, provider):
            record = self.rows.one("agent_sync_records", agent_id, id=row["record_id"])
            assert record is not None
            work = _Run(self, agent_id, provider, "local_wins" if winner == "local" else "remote_wins", False)
            try:
                if winner == "remote":
                    work.take(record, row["remote_id"], row["remote_json"])
                else:
                    message = work.give(record, row["remote_id"], row["remote_json"])
            except ConnectorError as exc:
                raise SyncError(str(exc)) from exc
            self.rows.change("agent_sync_conflicts", agent_id, {"id": row["id"]}, status=f"resolved_{winner}", resolved_at=datetime.now(timezone.utc))
            self.learn(agent_id, work.changed, work.gone)
        return {"ok": True, "id": row["id"], "winner": winner, "message": message}

    # ------------------------------------------------------------------ by itself, on a clock

    def attach_scheduler(self, scheduler: Any) -> None:
        self.scheduler = scheduler

    def restore_schedules(self, agent_ids: list[str | None]) -> None:
        for agent_id in agent_ids:
            here = self.connectors.connected(agent_id)
            for row in self.rows.find("agent_sync_state", agent_id, order="provider"):
                if row["schedule_seconds"] and row["provider"] in here:
                    self._schedule(agent_id, row["provider"], int(row["schedule_seconds"]))

    def _job(self, agent_id: str | None, provider: str) -> str:
        return f"onyx-sync-{self.rows.owner(agent_id) or 'main'}-{provider}"

    def _schedule(self, agent_id: str | None, provider: str, seconds: int) -> None:
        if self.scheduler is None:
            return
        job_id = self._job(agent_id, provider)
        if self.scheduler.get_job(job_id):
            self.scheduler.remove_job(job_id)
        if seconds >= MIN_SECONDS:
            self.scheduler.add_job(
                self.run_scheduled, "interval", args=[self.rows.owner(agent_id), provider], seconds=seconds,
                id=job_id, replace_existing=True, max_instances=1, coalesce=True,
            )  # fmt: skip

    def stop(self, agent_id: str | None, provider: str) -> None:
        """The connection is gone or leads to another account: its clock and its links go, the texts stay."""
        self._schedule(agent_id, provider, 0)
        self.rows.change("agent_sync_conflicts", agent_id, {"provider": provider, "status": "open"}, status="dropped", resolved_at=datetime.now(timezone.utc))
        self.rows.drop("agent_sync_links", agent_id, provider=provider)
        self.rows.drop("agent_sync_state", agent_id, provider=provider)

    def forget_agent(self, agent_id: str) -> None:
        for provider in ADAPTERS:
            self._schedule(agent_id, provider, 0)

    def run_scheduled(self, agent_id: str | None, provider: str) -> dict[str, Any] | None:
        """The owner has set the clock, but a right he has taken away since then is stronger than the clock."""
        name = name_of(provider)
        refused = self.refused(agent_id)
        if refused == "blocked":
            self._tell(agent_id, provider, f"Синхронизацията с {name} не тръгна", "Правото за това е спряно за този агент. Пусни го от „Права“ или спри интервала.")
            return None
        if refused == "needs_approval":
            args = {"action": "run", "provider": provider}
            waiting = self.permissions.list_approvals("pending", agent_id)
            if not any(row["tool_name"] == "sync_data" and row["arguments"] == args for row in waiting):
                self.permissions.queue_approval("sync_data", args, "needs_approval", "Дойде време за синхронизация по твоя график", agent_id)
            return None
        try:
            result = self.run(agent_id, provider)
        except SyncError as exc:
            self._tell(agent_id, provider, f"Синхронизацията с {name} спря", str(exc))
            return None
        except Exception:
            log.exception("синхронизацията с %s се провали", provider)
            self._tell(agent_id, provider, f"Синхронизацията с {name} спря", "Нещо не се получи. Опитай ръчно от „Връзки“.")
            return None
        if result["conflicts"]:
            self._tell(agent_id, provider, f"{name}: избери коя версия да остане", f"Чакат те {result['conflicts']} записа, променени и тук, и там.")
        else:
            self._told.pop((agent_id, provider), None)
        return result

    def refused(self, agent_id: str | None) -> str | None:
        """Only what the owner has said himself. The safe default is already answered by him setting the clock."""
        if self.permissions is None:
            return None
        said = {self.permissions.choice(tool, agent_id) for tool in ("sync_data", "connector_action")}
        return "blocked" if "blocked" in said else "needs_approval" if "needs_approval" in said else None

    def _tell(self, agent_id: str | None, provider: str, title: str, body: str) -> None:
        """The same trouble is told once, not every time the clock rings."""
        if self._told.get((agent_id, provider)) != body:
            self._told[(agent_id, provider)] = body
            self.notify(agent_id, title, body)

    # ------------------------------------------------------------------ the model

    def dispatch(self, args: dict[str, Any], agent_id: str | None) -> dict[str, Any]:
        action, provider = str(args.get("action") or "status"), str(args.get("provider") or "")
        if action == "status":
            return self.status(agent_id)
        if action == "history":
            return {"history": self.history(agent_id)}
        if action == "conflicts":
            return {"conflicts": self.conflicts(agent_id)}
        if action == "put_local":
            # Къде да се праща избира само собственикът, затова моделът не може да го каже тук.
            place = {name: args.get(name) for name in PLACES}
            return self.put_local(agent_id, str(args.get("title") or ""), str(args.get("body") or args.get("content") or ""), record_id=args.get("id"), **place)
        if action in {"run", "sync", "preview"}:
            return self.run(agent_id, provider, args.get("policy"), dry_run=action == "preview" or bool(args.get("dry_run")))
        if action == "configure":
            return self.configure(agent_id, provider, args.get("policy"), args.get("schedule_seconds"))
        if action == "resolve":
            return self.resolve_conflict(agent_id, str(args.get("id") or ""), str(args.get("winner") or ""))
        raise SyncError("за синхронизацията мога: състояние, преглед, пускане, история и конфликти")


class _Run:
    """One pass over one service. With dry_run it only says what it would do."""

    def __init__(self, engine: SyncEngine, agent_id: str | None, provider: str, policy: str, dry_run: bool) -> None:
        self.engine = engine
        self.rows = engine.rows
        self.agent_id = agent_id
        self.provider = provider
        self.policy = policy
        self.dry_run = dry_run
        self.adapter: BaseAdapter = engine.connectors.adapter(agent_id, provider)
        self.planned: list[dict[str, Any]] = []
        self.counts = {"pulled": 0, "pushed": 0, "skipped": 0, "conflicts": 0, "deleted": 0, "failed": 0}
        self.changed: list[dict[str, Any]] = []
        self.gone: list[str] = []

    def go(self) -> dict[str, Any]:
        state = self.engine.state(self.agent_id, self.provider)
        records = {str(row["id"]): row for row in self.rows.find("agent_sync_records", self.agent_id, order="created_at", newest=False)}
        links = {row["remote_id"]: row for row in self.rows.find("agent_sync_links", self.agent_id, order="id", provider=self.provider) if row["record_id"] in records}
        waiting = {row["record_id"]: row for row in self.rows.find("agent_sync_conflicts", self.agent_id, provider=self.provider, status="open")}
        found = self.adapter.changes(state["cursor"], set(links))
        done: set[str] = set()
        for remote in found.items:
            link = links.get(remote["id"])
            record = records[link["record_id"]] if link else self._twin(records, links, remote)
            if record is None:
                self._pull_new(remote)
                continue
            done.add(str(record["id"]))
            self._compare(record, remote, link["content_hash"] if link else "", waiting.get(str(record["id"])))
        for remote_id in self._deleted(found, links):
            record = records[links[remote_id]["record_id"]]
            done.add(str(record["id"]))
            self._remote_deleted(record, links[remote_id], waiting.get(str(record["id"])))
        by_record = {row["record_id"]: row for row in links.values()}
        for record in records.values():
            if str(record["id"]) not in done and str(record["id"]) not in waiting:
                self._push(record, by_record.get(str(record["id"])))
        if not self.dry_run:
            self.engine._keep_state(self.agent_id, self.provider, cursor=found.cursor, last_sync_at=datetime.now(timezone.utc))
            self._purge(records)
            self.engine.learn(self.agent_id, self.changed, self.gone)
        return {**self.counts, "planned": self.planned[:SYNC_LIMIT], "dry_run": self.dry_run, "policy": self.policy, "two_way": self.adapter.two_way}

    def _plan(self, op: str, title: str, count: str, **more: Any) -> None:
        self.planned.append({"op": op, "title": title, **{name: value for name, value in more.items() if value not in (None, "")}})
        self.counts[count] += 1

    # ------------------------------------------------------------------ from there to here

    def _twin(self, records: dict[str, dict[str, Any]], links: dict[str, dict[str, Any]], remote: dict[str, Any]) -> dict[str, Any] | None:
        """The same thing without a link: a run that stopped in the middle, or the same account connected again.

        It must not come back as a second one.
        """
        linked = {row["record_id"] for row in links.values()}
        digest = content_hash(remote)
        for key, row in records.items():
            if key in linked or row["deleted_at"] or not (row["origin"] == self.provider or self.provider in row["share_with"]):
                continue
            if row["content_hash"] == digest or (remote.get("url") and row["meta"].get("url") == remote["url"]):
                linked.add(key)
                links[remote["id"]] = {"remote_id": remote["id"], "record_id": key, "content_hash": ""}
                return row
        return None

    def _pull_new(self, remote: dict[str, Any]) -> None:
        self._plan("pull", remote["title"], "pulled", after=_text(remote))
        if self.dry_run:
            return
        row = self.rows.add(
            "agent_sync_records", self.agent_id, kind=remote["kind"], title=remote["title"], body=remote["body"], meta=_meta(remote),
            origin=self.provider, content_hash=content_hash(remote), updated_at=to_utc(remote["updated_at"]) or datetime.now(timezone.utc),
        )  # fmt: skip
        self._link(row, remote["id"], row["content_hash"])
        self.changed.append({**row, "provider": self.provider})

    def _link(self, record: dict[str, Any], remote_id: str, digest: str) -> None:
        self.rows.put("agent_sync_links", self.agent_id, provider=self.provider, record_id=str(record["id"]), remote_id=remote_id, content_hash=digest)

    def _compare(self, record: dict[str, Any], remote: dict[str, Any], agreed: str, conflict: dict[str, Any] | None) -> None:
        if not remote.get("complete", True):
            # Дойде само част от текста, а с част не се сравнява и не се презаписва цял.
            remote = {**remote, "body": record["body"]}
        theirs, ours = content_hash(remote), record["content_hash"]
        if conflict:
            self._still_open(record, remote, conflict)
        elif record["deleted_at"]:
            # Изтрито тук: не се връща само. Направеното от нас се маха и отсреща, чуждото остава там.
            self._push(record, {"remote_id": remote["id"], "content_hash": agreed})
        elif theirs == ours:
            self.counts["skipped"] += 1
            if not self.dry_run and agreed != theirs:
                self._link(record, remote["id"], theirs)
        elif ours == agreed:
            self._plan("pull", remote["title"], "pulled", before=_text(record), after=_text(remote))
            if not self.dry_run:
                self.take(record, remote["id"], remote)
        elif theirs == agreed:
            self._push(record, {"remote_id": remote["id"], "content_hash": agreed})
        else:
            self._both_changed(record, remote)

    def _both_changed(self, record: dict[str, Any], remote: dict[str, Any]) -> None:
        winner = {"local_wins": "local", "remote_wins": "remote", "manual_review": None}.get(self.policy, self._newer(record, remote))
        if winner is None:
            self._conflict(record, remote["id"], remote)
        elif winner == "remote":
            self._plan("pull", remote["title"], "pulled", before=_text(record), after=_text(remote), reason="отсрещното печели")
            if not self.dry_run:
                self.take(record, remote["id"], remote)
        else:
            self._push(record, {"remote_id": remote["id"], "content_hash": content_hash(remote)}, before=_text(remote))

    @staticmethod
    def _newer(record: dict[str, Any], remote: dict[str, Any]) -> str:
        there = to_utc(remote.get("updated_at"))
        return "remote" if there and there > to_utc(record["updated_at"]) else "local"

    def take(self, record: dict[str, Any], remote_id: str, remote: dict[str, Any]) -> None:
        """Their text becomes ours. The old one stays among the previous versions."""
        if remote.get("deleted"):
            self._forget(record, remote_id)
            return
        meta = {**{name: value for name, value in record["meta"].items() if name not in PLACES}, **_meta(remote)}
        row = self.engine._write(self.agent_id, record, updated_at=remote.get("updated_at"), title=remote["title"], body=remote["body"], meta=meta)
        self._link(row, remote_id, content_hash(remote))
        self.changed.append({**row, "provider": self.provider})

    def _conflict(self, record: dict[str, Any], remote_id: str, remote: dict[str, Any]) -> None:
        self._plan("conflict", record["title"], "conflicts", before=_text(record), after=_text(remote))
        if not self.dry_run:
            self.rows.add(
                "agent_sync_conflicts", self.agent_id, provider=self.provider, record_id=str(record["id"]), remote_id=remote_id,
                local_json=_side(record), remote_json=remote,
            )  # fmt: skip

    def _still_open(self, record: dict[str, Any], remote: dict[str, Any], conflict: dict[str, Any]) -> None:
        """One question for one record: the open one gets the latest texts instead of a second one."""
        self._plan("conflict", record["title"], "conflicts", before=_text(record), after=_text(remote))
        if not self.dry_run:
            self.rows.change("agent_sync_conflicts", self.agent_id, {"id": conflict["id"]}, local_json=_side(record), remote_json=remote)

    # ------------------------------------------------------------------ deleted there

    def _deleted(self, found: Changes, links: dict[str, dict[str, Any]]) -> list[str]:
        back = {remote["id"] for remote in found.items}
        sure = [remote_id for remote_id in found.deleted if remote_id in links and remote_id not in back]
        missing = [remote_id for remote_id in links if found.seen is not None and remote_id not in found.seen and remote_id not in back]
        # Липсата от списъка не е доказателство: старата среща излиза от прозореца, но още я има.
        return list(dict.fromkeys([*sure, *(remote_id for remote_id in missing[:50] if self.adapter.gone(remote_id))]))

    def _remote_deleted(self, record: dict[str, Any], link: dict[str, Any], conflict: dict[str, Any] | None) -> None:
        remote = {"id": link["remote_id"], "deleted": True, "title": record["title"], "body": ""}
        if conflict:
            self._still_open(record, remote, conflict)
        elif record["deleted_at"] or record["content_hash"] == link["content_hash"]:
            self._plan("delete", record["title"], "deleted", before=_text(record), reason="изтрито е отсреща")
            if not self.dry_run:
                self._forget(record, link["remote_id"])
        elif self.policy == "remote_wins":
            self._plan("delete", record["title"], "deleted", before=_text(record), reason="изтрито е отсреща")
            if not self.dry_run:
                self._forget(record, link["remote_id"])
        else:
            # Променено тук, изтрито там: това решава само човек.
            self._conflict(record, link["remote_id"], remote)

    def _forget(self, record: dict[str, Any], remote_id: str) -> None:
        self.rows.change("agent_sync_records", self.agent_id, {"id": str(record["id"])}, deleted_at=datetime.now(timezone.utc))
        self.rows.drop("agent_sync_links", self.agent_id, provider=self.provider, remote_id=remote_id)
        self.gone.append(str(record["id"]))

    def _purge(self, records: dict[str, dict[str, Any]]) -> None:
        """What was deleted on both sides stays for a month, in case it was a mistake."""
        linked = {row["record_id"] for row in self.rows.find("agent_sync_links", self.agent_id, order="id")}
        for key, record in records.items():
            old = to_utc(record["deleted_at"])
            if old and key not in linked and datetime.now(timezone.utc) - old > KEPT_DELETED:
                self.rows.drop("agent_sync_records", self.agent_id, id=key)

    # ------------------------------------------------------------------ from here to there

    def _push(self, record: dict[str, Any], link: dict[str, Any] | None, before: str | None = None) -> None:
        """Only what was made here for this service, or came from it. Everything else stays home."""
        ours = record["origin"] == self.provider
        if record["deleted_at"] and link and not ours and self.adapter.two_way and "delete" in self.adapter.writes:
            self._delete_there(record, link)
            return
        if record["deleted_at"] or not (ours or self.provider in record["share_with"]) or (ours and not link):
            return
        if link and link["content_hash"] == record["content_hash"]:
            self.counts["skipped"] += 1
            return
        if refusal := self._cannot(record) or check(f"{record['title']}\n{record['body']}", "send").reply:
            self._plan("skip", record["title"], "skipped", reason=refusal)
            return
        self._plan("push", record["title"], "pushed", before=before, after=_text(record))
        if self.dry_run:
            return
        try:
            self._send(record, link["remote_id"] if link else None)
        except ConnectorError as exc:
            self.counts["pushed"] -= 1
            self.counts["failed"] += 1
            self.planned[-1] |= {"op": "failed", "reason": str(exc)}

    def _delete_there(self, record: dict[str, Any], link: dict[str, Any]) -> None:
        """A meeting made here and deleted here goes out of the calendar too. What others made there is never deleted."""
        self._plan("delete", record["title"], "deleted", before=_text(record), reason="изтрито е тук")
        if self.dry_run:
            return
        try:
            self.adapter.run("delete", {"id": link["remote_id"]})
        except ConnectorError as exc:
            self.counts["deleted"] -= 1
            self.counts["failed"] += 1
            self.planned[-1] |= {"op": "failed", "reason": str(exc)}
            return
        self.rows.drop("agent_sync_links", self.agent_id, provider=self.provider, remote_id=link["remote_id"])

    def _cannot(self, record: dict[str, Any]) -> str | None:
        if not self.adapter.two_way:
            return f"в {self.adapter.name} синхронизацията само чете, промяната остава тук"
        if self.adapter.rich and record["origin"] == self.provider:
            return f"промяната остава тук: ако я пратя, текстът в {self.adapter.name} ще загуби оформлението си"
        return None

    def _send(self, record: dict[str, Any], remote_id: str | None) -> None:
        side = _side(record)
        if remote_id:
            self.adapter.update_item(remote_id, side)
        else:
            remote_id = str(self.adapter.create_item(side).get("id") or "")
            if not remote_id:
                raise ConnectorError(f"{self.adapter.name} не каза номера на новия запис; провери дали го има там")
        self._link(record, remote_id, record["content_hash"])

    def give(self, record: dict[str, Any], remote_id: str, remote: dict[str, Any]) -> str:
        """Our text wins. If it cannot be sent, that is said and it stays only here."""
        if remote.get("deleted"):
            self.rows.drop("agent_sync_links", self.agent_id, provider=self.provider, remote_id=remote_id)
            if self._cannot(record):
                self.rows.change("agent_sync_records", self.agent_id, {"id": str(record["id"])}, origin="local")
                return "Остава твоето, но само тук."
            self._send(record, None)
            return "Остава твоето и е върнато и отсреща."
        if self._cannot(record):
            self._link(record, remote_id, content_hash(remote))
            return "Остава твоето, но само тук: отсреща не може да се запише."
        self._send(record, remote_id)
        return "Остава твоето и е записано и отсреща."


def _places(given: dict[str, Any], old: dict[str, Any]) -> dict[str, Any]:
    """The hours as the calendars take them. A meeting that only moves keeps its length, and an empty place is erased."""
    place = {name: str(value).strip() for name, value in given.items() if name in PLACES and value is not None}
    place = {name: value for name, value in place.items() if value or name == "location"}
    for name in ("start", "end"):
        if name in place and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", place[name]):
            try:
                place[name] = parse_when(place[name]).isoformat()
            except WhenError as exc:
                raise SyncError(str(exc)) from exc
    was, until = to_utc(old.get("start")), to_utc(old.get("end"))
    if "start" in place and "end" not in place and was and until:
        moved = to_utc(place["start"]) + (until - was)
        place["end"] = moved.date().isoformat() if len(place["start"]) == 10 else moved.astimezone(SOFIA).isoformat()
    start, end = to_utc(place.get("start") or old.get("start")), to_utc(place.get("end") or old.get("end"))
    if start and end and end < start and ("start" in place or "end" in place):
        raise SyncError("краят на срещата е преди началото ѝ")
    return place


def _side(record: dict[str, Any]) -> dict[str, Any]:
    places = {name: record["meta"].get(name) for name in PLACES if record["meta"].get(name)}
    return {"id": str(record["id"]), "title": record["title"], "body": record["body"], "updated_at": str(record["updated_at"]), "kind": record["kind"], **places}


def _meta(remote: dict[str, Any]) -> dict[str, Any]:
    return {name: remote[name] for name in (*PLACES, "url", "from", "state") if remote.get(name)}


def _text(record: dict[str, Any]) -> str:
    """A short view of one side for the preview."""
    if record.get("deleted"):
        return "изтрито"
    where = {**record.get("meta", {}), **record}
    times = " до ".join(moment.astimezone(SOFIA).strftime("%d.%m.%Y %H:%M") for name in ("start", "end") if (moment := to_utc(where.get(name))))
    return " · ".join(part for part in (record["title"], times, str(where.get("location") or ""), " ".join(str(record.get("body") or "").split())[:200]) if part)


def _said(summary: dict[str, Any], name: str) -> str:
    parts = [
        f"{word} {summary[key]}"
        for key, word in (("pulled", "взети"), ("pushed", "изпратени"), ("deleted", "махнати"), ("conflicts", "за избор"), ("failed", "неуспешни"))
        if summary[key]
    ]
    start = f"{name}, преглед без промяна" if summary["dry_run"] else name
    return f"{start}: {', '.join(parts)}." if parts else f"{start}: няма нищо ново."
